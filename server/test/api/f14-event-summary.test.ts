import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventStatus, RegistrationStatus } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { clock } from '../../src/lib/clock.js';
import {
  truncateTables,
  seedTestFixtures,
  TEST_USERS,
  TEST_SEED_PASSWORD,
  disconnectDb
} from '../helpers/db.js';
import { makeEvent, makeRegistration } from '../helpers/factories.js';

describe('F-14 Event Attendance Summary API', () => {
  const app = createApp();

  beforeEach(async () => {
    clock.reset();
    await truncateTables();
    await seedTestFixtures();
  });

  afterEach(() => {
    clock.reset();
  });

  afterAll(async () => {
    clock.reset();
    await disconnectDb();
  });

  async function loginAs(email: string) {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: TEST_SEED_PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'];
  }

  it('TEST-99: (AC-78) ended event with 1 attended, 1 absent, and 1 self-cancelled returns 50.0% excluding cancelled from denominator', async () => {
    const now = new Date();
    const hourMs = 60 * 60 * 1000;
    const e09 = await makeEvent({
      id: 'eeeeeeee-eeee-4eee-8eee-000000000009',
      organizerId: TEST_USERS.org1.id,
      title: 'Past Seminar (E-09)',
      status: EventStatus.PUBLISHED,
      capacity: 30,
      startAt: new Date(now.getTime() - 4 * hourMs),
      endAt: new Date(now.getTime() - 2 * hourMs),
      registrationDeadline: new Date(now.getTime() - 5 * hourMs),
      publishedAt: new Date(now.getTime() - 24 * hourMs)
    });

    await makeRegistration({
      eventId: e09.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(now.getTime() - 3 * hourMs),
      checkedInBy: TEST_USERS.org1.id
    });
    await makeRegistration({
      eventId: e09.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: null
    });
    await makeRegistration({
      eventId: e09.id,
      studentId: TEST_USERS.stu3.id,
      status: RegistrationStatus.CANCELLED,
      cancelledAt: new Date(now.getTime() - 6 * hourMs)
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const res = await request(app)
      .get(`/api/events/${e09.id}/summary`)
      .set('Cookie', org1Cookie);

    expect(res.status).toBe(200);
    expect(res.body.event.id).toBe(e09.id);
    expect(res.body.event.effectiveStatus).toBe('COMPLETED');
    expect(res.body.summary).toEqual({
      capacity: 30,
      activeRegistrations: 2,
      cancellations: { self: 1, byEvent: 0, total: 1 },
      checkedIn: 1,
      attended: 1,
      absent: 1,
      isFinalized: true,
      attendanceRate: 50,
      attendanceRateDisplay: '50.0%'
    });
  });

  it('TEST-100: (AC-79) ended event with 0 ACTIVE registrations (only cancelled) returns attendanceRate null and N/A', async () => {
    const now = new Date();
    const hourMs = 60 * 60 * 1000;
    const endedOnlyCancelled = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Zero Active Ended Event',
      status: EventStatus.PUBLISHED,
      capacity: 15,
      startAt: new Date(now.getTime() - 5 * hourMs),
      endAt: new Date(now.getTime() - 3 * hourMs),
      registrationDeadline: new Date(now.getTime() - 6 * hourMs),
      publishedAt: new Date(now.getTime() - 24 * hourMs)
    });

    await makeRegistration({
      eventId: endedOnlyCancelled.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.CANCELLED
    });
    await makeRegistration({
      eventId: endedOnlyCancelled.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.CANCELLED
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const res = await request(app)
      .get(`/api/events/${endedOnlyCancelled.id}/summary`)
      .set('Cookie', org1Cookie);

    expect(res.status).toBe(200);
    expect(res.body.summary.isFinalized).toBe(true);
    expect(res.body.summary.activeRegistrations).toBe(0);
    expect(res.body.summary.cancellations).toEqual({ self: 2, byEvent: 0, total: 2 });
    expect(res.body.summary.attended).toBe(0);
    expect(res.body.summary.absent).toBe(0);
    expect(res.body.summary.attendanceRate).toBeNull();
    expect(res.body.summary.attendanceRateDisplay).toBe('N/A');
  });

  it('TEST-101: (AC-80) clock boundary at now = endAt vs now = endAt + 1s switches summary from live to finalized', async () => {
    const startAt = new Date('2026-12-10T09:00:00.000Z');
    const endAt = new Date('2026-12-10T11:00:00.000Z');
    const deadline = new Date('2026-12-10T08:00:00.000Z');

    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Clock Boundary Seminar',
      status: EventStatus.PUBLISHED,
      capacity: 20,
      startAt,
      endAt,
      registrationDeadline: deadline,
      publishedAt: new Date('2026-12-09T09:00:00.000Z')
    });

    await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date('2026-12-10T09:10:00.000Z'),
      checkedInBy: TEST_USERS.org1.id
    });
    await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: null
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // At exact endAt: still not finalized (now <= endAt)
    clock.setNow(endAt);
    const atEndRes = await request(app)
      .get(`/api/events/${event.id}/summary`)
      .set('Cookie', org1Cookie);
    expect(atEndRes.status).toBe(200);
    expect(atEndRes.body.summary.isFinalized).toBe(false);
    expect(atEndRes.body.summary.checkedIn).toBe(1);
    expect(atEndRes.body.summary.absent).toBe(0);
    expect(atEndRes.body.summary.attendanceRate).toBeNull();
    expect(atEndRes.body.summary.attendanceRateDisplay).toBe('N/A');

    // At endAt + 1s: finalized (now > endAt)
    clock.setNow(new Date(endAt.getTime() + 1000));
    const afterEndRes = await request(app)
      .get(`/api/events/${event.id}/summary`)
      .set('Cookie', org1Cookie);
    expect(afterEndRes.status).toBe(200);
    expect(afterEndRes.body.summary.isFinalized).toBe(true);
    expect(afterEndRes.body.summary.attended).toBe(1);
    expect(afterEndRes.body.summary.absent).toBe(1);
    expect(afterEndRes.body.summary.attendanceRate).toBe(50);
    expect(afterEndRes.body.summary.attendanceRateDisplay).toBe('50.0%');
  });

  it('TEST-102: (AC-81) enforces 401 anonymous, 403 FORBIDDEN for student, 403 NOT_EVENT_OWNER for non-owner, and 404 for unknown ID', async () => {
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Private Summary Event',
      status: EventStatus.PUBLISHED
    });

    // 1. Anonymous -> 401 error-only body
    const anonRes = await request(app).get(`/api/events/${event.id}/summary`);
    expect(anonRes.status).toBe(401);
    expect(anonRes.body.error.code).toBe('UNAUTHENTICATED');
    expect(Object.keys(anonRes.body)).toEqual(['error']);

    // 2. Student -> 403 FORBIDDEN
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stuRes = await request(app)
      .get(`/api/events/${event.id}/summary`)
      .set('Cookie', stu1Cookie);
    expect(stuRes.status).toBe(403);
    expect(stuRes.body.error.code).toBe('FORBIDDEN');
    expect(stuRes.body.summary).toBeUndefined();

    // 3. Non-owning organizer (org2) -> 403 NOT_EVENT_OWNER
    const org2Cookie = await loginAs(TEST_USERS.org2.email);
    const org2Res = await request(app)
      .get(`/api/events/${event.id}/summary`)
      .set('Cookie', org2Cookie);
    expect(org2Res.status).toBe(403);
    expect(org2Res.body.error.code).toBe('NOT_EVENT_OWNER');
    expect(org2Res.body.summary).toBeUndefined();

    // 4. Unknown UUID & malformed ID -> 404 NOT_FOUND
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const missingRes = await request(app)
      .get('/api/events/99999999-9999-4999-8999-999999999999/summary')
      .set('Cookie', org1Cookie);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const badIdRes = await request(app)
      .get('/api/events/not-a-uuid/summary')
      .set('Cookie', org1Cookie);
    expect(badIdRes.status).toBe(404);
    expect(badIdRes.body.error.code).toBe('NOT_FOUND');
  });
});
