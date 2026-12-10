import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { clock } from '../../src/lib/clock.js';
import {
  truncateTables,
  seedTestFixtures,
  TEST_USERS,
  TEST_SEED_PASSWORD,
  disconnectDb
} from '../helpers/db.js';
import { makeEvent, makeRegistration } from '../helpers/factories.js';

describe('F-16 Student Attendance History API', () => {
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

  it('TEST-111: (AC-87) returns all 4 historical outcomes in startAt DESC order while omitting upcoming active registrations', async () => {
    await prisma.registration.deleteMany();
    await prisma.event.deleteMany();

    const fixedNow = new Date('2026-12-10T12:00:00.000Z');
    clock.setNow(fixedNow);
    const hourMs = 60 * 60 * 1000;
    const dayMs = 24 * hourMs;

    // 1. Upcoming active -> must be omitted
    const upcomingEvt = await makeEvent({
      title: 'Upcoming Active Excluded',
      status: EventStatus.PUBLISHED,
      startAt: new Date(fixedNow.getTime() + 5 * dayMs),
      endAt: new Date(fixedNow.getTime() + 5 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() + 4 * dayMs)
    });
    await makeRegistration({
      eventId: upcomingEvt.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE
    });

    // 2. Self-cancelled on upcoming event -> CANCELLED (+2d)
    const selfCancelledEvt = await makeEvent({
      title: 'Self Cancelled Event',
      category: EventCategory.SPORTS,
      status: EventStatus.PUBLISHED,
      startAt: new Date(fixedNow.getTime() + 2 * dayMs),
      endAt: new Date(fixedNow.getTime() + 2 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() + 1 * dayMs)
    });
    await makeRegistration({
      eventId: selfCancelledEvt.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.CANCELLED,
      cancelledAt: new Date(fixedNow.getTime() - hourMs)
    });

    // 3. Cancelled by organizer -> CANCELLED_BY_EVENT (+1d)
    const orgCancelledEvt = await makeEvent({
      title: 'Organizer Cancelled Event',
      status: EventStatus.CANCELLED,
      cancelReason: 'Room maintenance',
      startAt: new Date(fixedNow.getTime() + 1 * dayMs),
      endAt: new Date(fixedNow.getTime() + 1 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() - dayMs)
    });
    await makeRegistration({
      eventId: orgCancelledEvt.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.CANCELLED_BY_EVENT,
      cancelledAt: new Date(fixedNow.getTime() - 2 * hourMs)
    });

    // 4. Ended + checked in -> ATTENDED (-2d)
    const attendedEvt = await makeEvent({
      title: 'Past Attended Seminar',
      category: EventCategory.SEMINAR,
      status: EventStatus.PUBLISHED,
      startAt: new Date(fixedNow.getTime() - 2 * dayMs),
      endAt: new Date(fixedNow.getTime() - 2 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() - 3 * dayMs)
    });
    await makeRegistration({
      eventId: attendedEvt.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(fixedNow.getTime() - 2 * dayMs + 10 * 60 * 1000),
      checkedInBy: TEST_USERS.org1.id
    });

    // 5. Ended + unchecked -> ABSENT (-4d)
    const absentEvt = await makeEvent({
      title: 'Past Absent Workshop',
      category: EventCategory.WORKSHOP,
      status: EventStatus.PUBLISHED,
      startAt: new Date(fixedNow.getTime() - 4 * dayMs),
      endAt: new Date(fixedNow.getTime() - 4 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() - 5 * dayMs)
    });
    await makeRegistration({
      eventId: absentEvt.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: null
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const res = await request(app)
      .get('/api/me/history')
      .set('Cookie', stu1Cookie);

    expect(res.status).toBe(200);
    expect(res.body.summary).toEqual({
      attended: 1,
      absent: 1,
      cancelled: 2,
      total: 4
    });
    expect(res.body.history).toHaveLength(4);
    expect(res.body.history.map((h: any) => h.attendanceOutcome)).toEqual([
      'CANCELLED',
      'CANCELLED_BY_EVENT',
      'ATTENDED',
      'ABSENT'
    ]);
    expect(res.body.history.map((h: any) => h.event.title)).toEqual([
      'Self Cancelled Event',
      'Organizer Cancelled Event',
      'Past Attended Seminar',
      'Past Absent Workshop'
    ]);
    expect(res.body.history[1].event.cancelReason).toBe('Room maintenance');
  });

  it('TEST-112: (AC-88) strictly isolates student history with zero other-student PII or registration IDs (BR-08)', async () => {
    await prisma.registration.deleteMany();
    await prisma.event.deleteMany();

    const fixedNow = new Date('2026-12-10T12:00:00.000Z');
    clock.setNow(fixedNow);
    const hourMs = 60 * 60 * 1000;
    const dayMs = 24 * hourMs;

    const sharedPastEvt = await makeEvent({
      title: 'Shared Past Seminar',
      status: EventStatus.PUBLISHED,
      startAt: new Date(fixedNow.getTime() - 2 * dayMs),
      endAt: new Date(fixedNow.getTime() - 2 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() - 3 * dayMs)
    });
    const stu2OnlyEvt = await makeEvent({
      title: 'STU2_ONLY_HISTORY_EVENT',
      status: EventStatus.PUBLISHED,
      startAt: new Date(fixedNow.getTime() - 3 * dayMs),
      endAt: new Date(fixedNow.getTime() - 3 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(fixedNow.getTime() - 4 * dayMs)
    });

    await makeRegistration({
      eventId: sharedPastEvt.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(fixedNow.getTime() - 2 * dayMs)
    });
    const stu2SharedReg = await makeRegistration({
      eventId: sharedPastEvt.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: null
    });
    const stu2PrivateReg = await makeRegistration({
      eventId: stu2OnlyEvt.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(fixedNow.getTime() - 3 * dayMs)
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const res = await request(app)
      .get('/api/me/history')
      .set('Cookie', stu1Cookie);

    expect(res.status).toBe(200);
    expect(res.body.summary.total).toBe(1);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(TEST_USERS.stu2.id);
    expect(serialized).not.toContain(TEST_USERS.stu2.email);
    expect(serialized).not.toContain(TEST_USERS.stu2.displayName);
    expect(serialized).not.toContain(stu2SharedReg.id);
    expect(serialized).not.toContain(stu2PrivateReg.id);
    expect(serialized).not.toContain('STU2_ONLY_HISTORY_EVENT');
  });

  it('TEST-113: (AC-89) rejects ORGANIZER with 403 FORBIDDEN and anonymous caller with 401 UNAUTHENTICATED', async () => {
    const anonRes = await request(app).get('/api/me/history');
    expect(anonRes.status).toBe(401);
    expect(anonRes.body.error.code).toBe('UNAUTHENTICATED');

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const orgRes = await request(app)
      .get('/api/me/history')
      .set('Cookie', org1Cookie);
    expect(orgRes.status).toBe(403);
    expect(orgRes.body.error.code).toBe('FORBIDDEN');
  });
});
