import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventStatus, RegistrationStatus } from '@prisma/client';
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

describe('F-15 Organizer Dashboard API', () => {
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

  it('TEST-106: (AC-83) returns org1 status breakdown, registration totals, and pooled BR-18 rate strictly isolated from org2', async () => {
    // Clear seeded events so we control the exact dataset for org1 vs org2
    await prisma.registration.deleteMany();
    await prisma.event.deleteMany();

    const now = new Date();
    const hourMs = 60 * 60 * 1000;
    const dayMs = 24 * hourMs;

    // org1 owns 4 statuses: 1 draft, 1 upcoming published, 2 completed, 1 cancelled
    await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Draft Plan',
      status: EventStatus.DRAFT,
      startAt: new Date(now.getTime() + 6 * dayMs),
      endAt: new Date(now.getTime() + 6 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(now.getTime() + 5 * dayMs)
    });

    const org1Pub = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Live Upcoming',
      status: EventStatus.PUBLISHED,
      startAt: new Date(now.getTime() + 2 * dayMs),
      endAt: new Date(now.getTime() + 2 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(now.getTime() + 1 * dayMs)
    });
    await makeRegistration({
      eventId: org1Pub.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE
    });

    const org1Comp1 = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Completed Alpha',
      status: EventStatus.PUBLISHED,
      startAt: new Date(now.getTime() - 2 * dayMs),
      endAt: new Date(now.getTime() - 2 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(now.getTime() - 3 * dayMs)
    });
    await makeRegistration({
      eventId: org1Comp1.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(now.getTime() - 2 * dayMs + 5 * 60 * 1000),
      checkedInBy: TEST_USERS.org1.id
    });

    const org1Comp2 = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Completed Beta',
      status: EventStatus.PUBLISHED,
      startAt: new Date(now.getTime() - 4 * dayMs),
      endAt: new Date(now.getTime() - 4 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(now.getTime() - 5 * dayMs)
    });
    await makeRegistration({
      eventId: org1Comp2.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(now.getTime() - 4 * dayMs + 5 * 60 * 1000),
      checkedInBy: TEST_USERS.org1.id
    });
    await makeRegistration({
      eventId: org1Comp2.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(now.getTime() - 4 * dayMs + 10 * 60 * 1000),
      checkedInBy: TEST_USERS.org1.id
    });
    await makeRegistration({
      eventId: org1Comp2.id,
      studentId: TEST_USERS.stu3.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: null
    });
    await makeRegistration({
      eventId: org1Comp2.id,
      studentId: TEST_USERS.stu4.id,
      status: RegistrationStatus.CANCELLED
    });

    const org1Cancelled = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Cancelled Session',
      status: EventStatus.CANCELLED,
      cancelReason: 'Speaker illness',
      startAt: new Date(now.getTime() - 1 * dayMs),
      endAt: new Date(now.getTime() - 1 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(now.getTime() - 2 * dayMs)
    });
    await makeRegistration({
      eventId: org1Cancelled.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.CANCELLED_BY_EVENT
    });

    // org2 owns separate completed & upcoming events that MUST NOT leak into org1's dashboard (BR-07)
    const org2Secret = await makeEvent({
      organizerId: TEST_USERS.org2.id,
      title: 'ORG2_PRIVATE_SEMINAR',
      status: EventStatus.PUBLISHED,
      startAt: new Date(now.getTime() - 3 * dayMs),
      endAt: new Date(now.getTime() - 3 * dayMs + 2 * hourMs),
      registrationDeadline: new Date(now.getTime() - 4 * dayMs)
    });
    await makeRegistration({
      eventId: org2Secret.id,
      studentId: TEST_USERS.stu5.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: null
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const res = await request(app)
      .get('/api/organizer/dashboard')
      .set('Cookie', org1Cookie);

    expect(res.status).toBe(200);
    expect(res.body.eventsByStatus).toEqual({
      draft: 1,
      published: 1,
      completed: 2,
      cancelled: 1,
      total: 5
    });
    expect(res.body.registrations).toEqual({
      active: 5,
      cancelled: 2
    });
    expect(res.body.attendance).toEqual({
      completedEventsCount: 2,
      attended: 3,
      absent: 1,
      overallAttendanceRate: 75,
      overallAttendanceRateDisplay: '75.0%'
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(org2Secret.id);
    expect(serialized).not.toContain('ORG2_PRIVATE_SEMINAR');
  });

  it('TEST-107: (AC-84) organizer with zero events or only drafts receives 200, zeros, and "N/A" rate', async () => {
    await prisma.registration.deleteMany();
    await prisma.event.deleteMany();

    const org2Cookie = await loginAs(TEST_USERS.org2.email);
    const resEmpty = await request(app)
      .get('/api/organizer/dashboard')
      .set('Cookie', org2Cookie);

    expect(resEmpty.status).toBe(200);
    expect(resEmpty.body).toEqual({
      eventsByStatus: { draft: 0, published: 0, completed: 0, cancelled: 0, total: 0 },
      registrations: { active: 0, cancelled: 0 },
      attendance: {
        completedEventsCount: 0,
        attended: 0,
        absent: 0,
        overallAttendanceRate: null,
        overallAttendanceRateDisplay: 'N/A'
      },
      recentEvents: []
    });

    await makeEvent({
      organizerId: TEST_USERS.org2.id,
      title: 'Org2 Only Draft',
      status: EventStatus.DRAFT
    });

    const resDraftOnly = await request(app)
      .get('/api/organizer/dashboard')
      .set('Cookie', org2Cookie);
    expect(resDraftOnly.status).toBe(200);
    expect(resDraftOnly.body.eventsByStatus).toEqual({
      draft: 1,
      published: 0,
      completed: 0,
      cancelled: 0,
      total: 1
    });
    expect(resDraftOnly.body.attendance.overallAttendanceRate).toBeNull();
    expect(resDraftOnly.body.attendance.overallAttendanceRateDisplay).toBe('N/A');
  });

  it('TEST-108: (AC-85) rejects STUDENT with 403 FORBIDDEN and anonymous caller with 401 UNAUTHENTICATED', async () => {
    const anonRes = await request(app).get('/api/organizer/dashboard');
    expect(anonRes.status).toBe(401);
    expect(anonRes.body.error.code).toBe('UNAUTHENTICATED');

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stuRes = await request(app)
      .get('/api/organizer/dashboard')
      .set('Cookie', stu1Cookie);
    expect(stuRes.status).toBe(403);
    expect(stuRes.body.error.code).toBe('FORBIDDEN');
  });
});
