import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import {
  truncateTables,
  seedTestFixtures,
  TEST_USERS,
  TEST_EVENTS,
  TEST_REGISTRATIONS,
  TEST_SEED_PASSWORD,
  disconnectDb
} from '../helpers/db.js';
import { makeEvent, makeRegistration } from '../helpers/factories.js';
import { extractMountedApiRoutes } from '../helpers/routeAudit.js';

const PUBLIC_API_ROUTES = new Set([
  'GET /api/health',
  'GET /api/ready',
  'POST /api/auth/login',
  'POST /api/auth/logout'
]);

interface ProtectedEndpointSpec {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  routePattern: string;
  sampleUrl: string;
  body?: Record<string, unknown>;
}

const PROTECTED_ENDPOINTS: ProtectedEndpointSpec[] = [
  // Sprint 1 protected endpoints (9)
  { method: 'GET', routePattern: '/api/auth/me', sampleUrl: '/api/auth/me' },
  { method: 'GET', routePattern: '/api/events', sampleUrl: '/api/events' },
  { method: 'GET', routePattern: '/api/events/:id', sampleUrl: `/api/events/${TEST_EVENTS.e01.id}` },
  { method: 'POST', routePattern: '/api/events', sampleUrl: '/api/events', body: {} },
  {
    method: 'GET',
    routePattern: '/api/events/:id/registrations',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}/registrations`
  },
  {
    method: 'POST',
    routePattern: '/api/events/:id/registrations',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}/registrations`,
    body: {}
  },
  { method: 'GET', routePattern: '/api/organizer/events', sampleUrl: '/api/organizer/events' },
  { method: 'GET', routePattern: '/api/me/registrations', sampleUrl: '/api/me/registrations' },
  {
    method: 'GET',
    routePattern: '/api/registrations/:id',
    sampleUrl: `/api/registrations/${TEST_REGISTRATIONS.r01.id}`
  },
  // Sprint 2 protected endpoints (7)
  {
    method: 'POST',
    routePattern: '/api/events/:id/publish',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}/publish`,
    body: {}
  },
  {
    method: 'POST',
    routePattern: '/api/events/:id/cancel',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}/cancel`,
    body: { reason: 'Weather' }
  },
  {
    method: 'PATCH',
    routePattern: '/api/events/:id',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}`,
    body: { title: 'Updated' }
  },
  {
    method: 'DELETE',
    routePattern: '/api/events/:id',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}`
  },
  {
    method: 'POST',
    routePattern: '/api/registrations/:id/cancel',
    sampleUrl: `/api/registrations/${TEST_REGISTRATIONS.r01.id}/cancel`,
    body: {}
  },
  {
    method: 'POST',
    routePattern: '/api/registrations/:id/check-in',
    sampleUrl: `/api/registrations/${TEST_REGISTRATIONS.r01.id}/check-in`,
    body: {}
  },
  {
    method: 'DELETE',
    routePattern: '/api/registrations/:id/check-in',
    sampleUrl: `/api/registrations/${TEST_REGISTRATIONS.r01.id}/check-in`
  },
  // Sprint 3 protected endpoints (F-14 TEST-103, F-15 TEST-108, F-16 TEST-113)
  {
    method: 'GET',
    routePattern: '/api/events/:id/summary',
    sampleUrl: `/api/events/${TEST_EVENTS.e01.id}/summary`
  },
  {
    method: 'GET',
    routePattern: '/api/organizer/dashboard',
    sampleUrl: '/api/organizer/dashboard'
  },
  {
    method: 'GET',
    routePattern: '/api/me/history',
    sampleUrl: '/api/me/history'
  }
];

describe('F-02 Sprint 2 Authorization Matrix, Route Audit & Cross-Feature Journey', () => {
  const app = createApp();

  beforeEach(async () => {
    await truncateTables();
    await seedTestFixtures();
  });

  afterAll(async () => {
    await disconnectDb();
  });

  async function loginAs(email: string) {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: TEST_SEED_PASSWORD });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'];
  }

  it('TEST-95: (AC-75) Express route audit covers 100% of protected Sprint 1 + Sprint 2 /api/* routes and every one returns 401 UNAUTHENTICATED with error-only body', async () => {
    const mounted = extractMountedApiRoutes(app);
    const mountedProtectedKeys = mounted
      .map((r) => `${r.method} ${r.path}`)
      .filter((key) => !PUBLIC_API_ROUTES.has(key))
      .sort();

    const auditedKeys = PROTECTED_ENDPOINTS.map(
      (ep) => `${ep.method} ${ep.routePattern}`
    ).sort();

    // Fails automatically if any mounted /api/* route is omitted from PROTECTED_ENDPOINTS
    const missingFromAudit = mountedProtectedKeys.filter((k) => !auditedKeys.includes(k));
    const extraInAudit = auditedKeys.filter((k) => !mountedProtectedKeys.includes(k));
    expect(missingFromAudit).toEqual([]);
    expect(extraInAudit).toEqual([]);
    expect(mountedProtectedKeys.length).toBe(18);

    for (const ep of PROTECTED_ENDPOINTS) {
      const methodFn = ep.method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete';
      const req = request(app)[methodFn](ep.sampleUrl);
      if (ep.body !== undefined) {
        req.send(ep.body);
      }
      const res = await req;

      expect(res.status, `Unauthenticated ${ep.method} ${ep.routePattern} must return 401`).toBe(401);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(Object.keys(res.body)).toEqual(['error']);
    }
  });

  it('TEST-96: (AC-75) Sprint 2 RBAC, ownership, cross-student isolation, and strict-schema spoofing matrix keeps DB unchanged', async () => {
    const now = new Date();
    const minMs = 60 * 1000;

    const org1Draft = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Protected Draft',
      status: EventStatus.DRAFT,
      startAt: new Date(now.getTime() + 48 * 60 * minMs),
      endAt: new Date(now.getTime() + 50 * 60 * minMs),
      registrationDeadline: new Date(now.getTime() + 24 * 60 * minMs)
    });

    const org1Open = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Org1 Live Check-In Event',
      status: EventStatus.PUBLISHED,
      capacity: 10,
      startAt: new Date(now.getTime() + 30 * minMs),
      endAt: new Date(now.getTime() + 180 * minMs),
      registrationDeadline: new Date(now.getTime() + 15 * minMs)
    });

    const regStu1 = await makeRegistration({
      eventId: org1Open.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE
    });

    const regStu2Checked = await makeRegistration({
      eventId: org1Open.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: now,
      checkedInBy: TEST_USERS.org1.id
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const org2Cookie = await loginAs(TEST_USERS.org2.email);

    // 1. STUDENT forbidden from all new ORGANIZER Sprint 2 routes (403 FORBIDDEN)
    const studentForbiddenCalls = [
      request(app).post(`/api/events/${org1Draft.id}/publish`).set('Cookie', stu1Cookie).send({}),
      request(app).delete(`/api/events/${org1Draft.id}`).set('Cookie', stu1Cookie),
      request(app).patch(`/api/events/${org1Open.id}`).set('Cookie', stu1Cookie).send({ title: 'Hacked' }),
      request(app)
        .post(`/api/events/${org1Open.id}/cancel`)
        .set('Cookie', stu1Cookie)
        .send({ reason: 'Hacked cancel' }),
      request(app).post(`/api/registrations/${regStu1.id}/check-in`).set('Cookie', stu1Cookie).send({}),
      request(app).delete(`/api/registrations/${regStu2Checked.id}/check-in`).set('Cookie', stu1Cookie)
    ];

    for (const call of studentForbiddenCalls) {
      const res = await call;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }

    // 2. ORGANIZER forbidden from STUDENT self-cancel route (403 FORBIDDEN)
    const orgCancelStudentRes = await request(app)
      .post(`/api/registrations/${regStu1.id}/cancel`)
      .set('Cookie', org1Cookie)
      .send({});
    expect(orgCancelStudentRes.status).toBe(403);
    expect(orgCancelStudentRes.body.error.code).toBe('FORBIDDEN');

    // 3. Cross-owner ORGANIZER (org2) rejected on all org1 Sprint 2 routes (403 NOT_EVENT_OWNER)
    const crossOwnerCalls = [
      request(app).post(`/api/events/${org1Draft.id}/publish`).set('Cookie', org2Cookie).send({}),
      request(app).delete(`/api/events/${org1Draft.id}`).set('Cookie', org2Cookie),
      request(app).patch(`/api/events/${org1Open.id}`).set('Cookie', org2Cookie).send({ title: 'Hijacked' }),
      request(app)
        .post(`/api/events/${org1Open.id}/cancel`)
        .set('Cookie', org2Cookie)
        .send({ reason: 'Hijacked cancel' }),
      request(app).post(`/api/registrations/${regStu1.id}/check-in`).set('Cookie', org2Cookie).send({}),
      request(app).delete(`/api/registrations/${regStu2Checked.id}/check-in`).set('Cookie', org2Cookie)
    ];

    for (const call of crossOwnerCalls) {
      const res = await call;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('NOT_EVENT_OWNER');
    }

    // 4. Cross-student cancel returns 404 NOT_FOUND (DEC-14)
    const crossStudentCancel = await request(app)
      .post(`/api/registrations/${regStu1.id}/cancel`)
      .set('Cookie', stu2Cookie)
      .send({});
    expect(crossStudentCancel.status).toBe(404);
    expect(crossStudentCancel.body.error.code).toBe('NOT_FOUND');

    // 5. Spoofed identity/state keys rejected with 400 VALIDATION_ERROR (DEC-15)
    const spoofedCalls = [
      request(app)
        .post(`/api/events/${org1Draft.id}/publish`)
        .set('Cookie', org1Cookie)
        .send({ organizerId: TEST_USERS.org2.id }),
      request(app)
        .delete(`/api/events/${org1Draft.id}`)
        .set('Cookie', org1Cookie)
        .send({ organizerId: TEST_USERS.org2.id }),
      request(app)
        .patch(`/api/events/${org1Open.id}`)
        .set('Cookie', org1Cookie)
        .send({ title: 'Legit Title', organizerId: TEST_USERS.org2.id }),
      request(app)
        .patch(`/api/events/${org1Open.id}`)
        .set('Cookie', org1Cookie)
        .send({ status: 'CANCELLED' }),
      request(app)
        .post(`/api/events/${org1Open.id}/cancel`)
        .set('Cookie', org1Cookie)
        .send({ reason: 'Valid reason', organizerId: TEST_USERS.org2.id }),
      request(app)
        .post(`/api/registrations/${regStu1.id}/cancel`)
        .set('Cookie', stu1Cookie)
        .send({ studentId: TEST_USERS.stu2.id }),
      request(app)
        .post(`/api/registrations/${regStu1.id}/check-in`)
        .set('Cookie', org1Cookie)
        .send({ checkedInBy: TEST_USERS.org2.id }),
      request(app)
        .delete(`/api/registrations/${regStu2Checked.id}/check-in`)
        .set('Cookie', org1Cookie)
        .send({ checkedInBy: TEST_USERS.org2.id })
    ];

    for (const call of spoofedCalls) {
      const res = await call;
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // 6. Verify DB state completely unchanged after all unauthorized / spoofed requests
    const draftAfter = await prisma.event.findUnique({ where: { id: org1Draft.id } });
    expect(draftAfter).not.toBeNull();
    expect(draftAfter!.status).toBe(EventStatus.DRAFT);

    const openAfter = await prisma.event.findUnique({ where: { id: org1Open.id } });
    expect(openAfter!.status).toBe(EventStatus.PUBLISHED);
    expect(openAfter!.title).toBe('Org1 Live Check-In Event');
    expect(openAfter!.cancel_reason).toBeNull();

    const reg1After = await prisma.registration.findUnique({ where: { id: regStu1.id } });
    expect(reg1After!.status).toBe(RegistrationStatus.ACTIVE);
    expect(reg1After!.checked_in_at).toBeNull();
    expect(reg1After!.cancelled_at).toBeNull();

    const reg2After = await prisma.registration.findUnique({ where: { id: regStu2Checked.id } });
    expect(reg2After!.status).toBe(RegistrationStatus.ACTIVE);
    expect(reg2After!.checked_in_at).not.toBeNull();
    expect(reg2After!.checked_in_by).toBe(TEST_USERS.org1.id);
  });

  it('TEST-97: (AC-76) full Sprint 2 cross-feature integration journey (draft -> publish -> search -> register -> cancel -> re-register -> check-in -> block cancel -> undo -> edit -> cancel cascade)', async () => {
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);

    const now = Date.now();
    const minMs = 60 * 1000;
    const startAt = new Date(now + 30 * minMs).toISOString();
    const endAt = new Date(now + 180 * minMs).toISOString();
    const registrationDeadline = new Date(now + 15 * minMs).toISOString();

    // 1. Create DRAFT event (F-08)
    const createDraftRes = await request(app)
      .post('/api/events')
      .set('Cookie', org1Cookie)
      .send({
        title: 'Initial Draft Title',
        description: 'End-to-end Sprint 2 verification workshop',
        category: EventCategory.WORKSHOP,
        location: 'CB2-301',
        startAt,
        endAt,
        registrationDeadline,
        capacity: 5,
        publish: false
      });
    expect(createDraftRes.status).toBe(201);
    const eventId = createDraftRes.body.event.id as string;
    expect(createDraftRes.body.event.status).toBe('DRAFT');

    // Draft hidden from student on detail and registration (Hazard #1)
    const draftDetailForStudent = await request(app)
      .get(`/api/events/${eventId}`)
      .set('Cookie', stu1Cookie);
    expect(draftDetailForStudent.status).toBe(404);

    const draftRegisterForStudent = await request(app)
      .post(`/api/events/${eventId}/registrations`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(draftRegisterForStudent.status).toBe(404);

    // 2. Edit DRAFT freely (F-09)
    const editDraftRes = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Cookie', org1Cookie)
      .send({ title: 'S2 Journey Robotics Lab' });
    expect(editDraftRes.status).toBe(200);
    expect(editDraftRes.body.event.title).toBe('S2 Journey Robotics Lab');

    // 3. Publish DRAFT (F-08)
    const publishRes = await request(app)
      .post(`/api/events/${eventId}/publish`)
      .set('Cookie', org1Cookie)
      .send({});
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.event.status).toBe('PUBLISHED');

    // 4. Student discovers via search & filter (F-12)
    const searchRes = await request(app)
      .get('/api/events?q=Robotics&category=WORKSHOP')
      .set('Cookie', stu1Cookie);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.events.map((e: any) => e.id)).toContain(eventId);

    // 5. Student registers (F-06)
    const reg1Res = await request(app)
      .post(`/api/events/${eventId}/registrations`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(reg1Res.status).toBe(201);
    const registrationId = reg1Res.body.registration.id as string;
    expect(reg1Res.body.registration.status).toBe('ACTIVE');

    // 6. Student self-cancels (F-11)
    const selfCancelRes = await request(app)
      .post(`/api/registrations/${registrationId}/cancel`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(selfCancelRes.status).toBe(200);
    expect(selfCancelRes.body.registration.status).toBe('CANCELLED');
    expect(selfCancelRes.body.event.remainingSeats).toBe(5);

    // 7. Student re-registers creating a fresh ACTIVE row while preserving CANCELLED history (F-11)
    const reregRes = await request(app)
      .post(`/api/events/${eventId}/registrations`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(reregRes.status).toBe(201);
    const reregId = reregRes.body.registration.id as string;
    expect(reregId).not.toBe(registrationId);
    expect(reregRes.body.registration.status).toBe('ACTIVE');
    expect(reregRes.body.event.activeCount).toBe(1);
    expect(reregRes.body.event.remainingSeats).toBe(4);

    // 8. Organizer checks in student (F-13)
    const checkInRes = await request(app)
      .post(`/api/registrations/${reregId}/check-in`)
      .set('Cookie', org1Cookie)
      .send({});
    expect(checkInRes.status).toBe(200);
    expect(checkInRes.body.registration.checkedInAt).not.toBeNull();

    // 9. Checked-in student cannot self-cancel (BR-15)
    const blockedCancelRes = await request(app)
      .post(`/api/registrations/${reregId}/cancel`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(blockedCancelRes.status).toBe(409);
    expect(blockedCancelRes.body.error.code).toBe('ALREADY_CHECKED_IN');

    // 10. Organizer undoes check-in (F-13)
    const undoRes = await request(app)
      .delete(`/api/registrations/${reregId}/check-in`)
      .set('Cookie', org1Cookie);
    expect(undoRes.status).toBe(200);
    expect(undoRes.body.registration.checkedInAt).toBeNull();

    // 11. Organizer edits published event with active attendee (F-09)
    const lockedStartRes = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Cookie', org1Cookie)
      .send({ startAt: new Date(now + 60 * minMs).toISOString() });
    expect(lockedStartRes.status).toBe(409);
    expect(lockedStartRes.body.error.code).toBe('FIELD_LOCKED');

    // Unchanged startAt/endAt + valid capacity decrease allowed (Hazard #3)
    const validEditRes = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Cookie', org1Cookie)
      .send({ location: 'LX-402', capacity: 3, startAt, endAt });
    expect(validEditRes.status).toBe(200);
    expect(validEditRes.body.event.location).toBe('LX-402');
    expect(validEditRes.body.event.capacity).toBe(3);

    // 12. Organizer cancels event with atomic cascade (F-10)
    const cancelEventRes = await request(app)
      .post(`/api/events/${eventId}/cancel`)
      .set('Cookie', org1Cookie)
      .send({ reason: 'Severe weather warning on campus' });
    expect(cancelEventRes.status).toBe(200);
    expect(cancelEventRes.body.event.status).toBe('CANCELLED');
    expect(cancelEventRes.body.affectedRegistrations).toBe(1);

    // 13. Post-cancel invariants: student cannot cancel CANCELLED_BY_EVENT (Hazard #4) & stu2 cannot register
    const postCascadeCancelRes = await request(app)
      .post(`/api/registrations/${reregId}/cancel`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(postCascadeCancelRes.status).toBe(409);
    expect(postCascadeCancelRes.body.error.code).toBe('INVALID_TRANSITION');

    const stu2RegRes = await request(app)
      .post(`/api/events/${eventId}/registrations`)
      .set('Cookie', stu2Cookie)
      .send({});
    expect(stu2RegRes.status).toBe(409);
    expect(stu2RegRes.body.error.code).toBe('EVENT_NOT_OPEN');
  });
});
