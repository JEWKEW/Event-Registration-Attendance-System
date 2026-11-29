import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventStatus, RegistrationStatus } from '@prisma/client';
import { app } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { clock } from '../../src/lib/clock.js';
import {
  truncateTables,
  seedTestFixtures,
  disconnectDb,
  TEST_USERS
} from '../helpers/db.js';
import { loginAs } from '../helpers/auth.js';
import { makeEvent, makeRegistration } from '../helpers/factories.js';

describe('F-13 Organizer Check-In & Undo API', () => {
  const startAt = new Date('2026-12-01T09:00:00.000Z');
  const endAt = new Date('2026-12-01T12:00:00.000Z');
  const windowStart = new Date(startAt.getTime() - 60 * 60 * 1000);

  beforeEach(async () => {
    await truncateTables();
    await seedTestFixtures();
  });

  afterEach(() => {
    clock.reset();
  });

  afterAll(async () => {
    await disconnectDb();
  });

  it('TEST-60: (AC-50) org1 checks in ACTIVE registration inside window -> 200, DB updated, roster reflects checkedInAt', async () => {
    const checkInNow = new Date('2026-12-01T09:05:00.000Z');
    clock.setNow(checkInNow);

    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });
    const reg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const res = await request(app)
      .post(`/api/registrations/${reg.id}/check-in`)
      .set('Cookie', org1Cookie)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.registration.id).toBe(reg.id);
    expect(res.body.registration.checkedInAt).toBe(checkInNow.toISOString());
    expect(res.body.registration.checkedInBy).toBe(TEST_USERS.org1.id);

    const dbRow = await prisma.registration.findUnique({ where: { id: reg.id } });
    expect(dbRow?.checked_in_at?.toISOString()).toBe(checkInNow.toISOString());
    expect(dbRow?.checked_in_by).toBe(TEST_USERS.org1.id);

    const rosterRes = await request(app)
      .get(`/api/events/${event.id}/registrations`)
      .set('Cookie', org1Cookie);
    expect(rosterRes.status).toBe(200);
    expect(rosterRes.body.registrations[0].checkedInAt).toBe(checkInNow.toISOString());
  });

  it('TEST-61: (AC-51) check-in window boundaries: -60m and endAt succeed, -60m-1s and endAt+1s return 409 CHECKIN_WINDOW_CLOSED', async () => {
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });
    const r1 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const r2 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu2.id });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // 1s before window opens -> 409
    clock.setNow(new Date(windowStart.getTime() - 1000));
    const resBefore = await request(app).post(`/api/registrations/${r1.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(resBefore.status).toBe(409);
    expect(resBefore.body.error.code).toBe('CHECKIN_WINDOW_CLOSED');

    // Exactly at windowStart -> 200
    clock.setNow(windowStart);
    const resAtStart = await request(app).post(`/api/registrations/${r1.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(resAtStart.status).toBe(200);

    // 1s after endAt -> 409
    clock.setNow(new Date(endAt.getTime() + 1000));
    const resAfterEnd = await request(app).post(`/api/registrations/${r2.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(resAfterEnd.status).toBe(409);
    expect(resAfterEnd.body.error.code).toBe('CHECKIN_WINDOW_CLOSED');

    // Exactly at endAt -> 200
    clock.setNow(endAt);
    const resAtEnd = await request(app).post(`/api/registrations/${r2.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(resAtEnd.status).toBe(200);
  });

  it('TEST-62: (AC-52) duplicate sequential and concurrent check-ins produce exactly one 200 and one 409 ALREADY_CHECKED_IN', async () => {
    clock.setNow(startAt);
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });
    const rSeq = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const rConc = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu2.id });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // Sequential
    expect((await request(app).post(`/api/registrations/${rSeq.id}/check-in`).set('Cookie', org1Cookie).send({})).status).toBe(200);
    const second = await request(app).post(`/api/registrations/${rSeq.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ALREADY_CHECKED_IN');

    // Concurrent
    const [c1, c2] = await Promise.all([
      request(app).post(`/api/registrations/${rConc.id}/check-in`).set('Cookie', org1Cookie).send({}),
      request(app).post(`/api/registrations/${rConc.id}/check-in`).set('Cookie', org1Cookie).send({})
    ]);
    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const conflict = c1.status === 409 ? c1 : c2;
    expect(conflict.body.error.code).toBe('ALREADY_CHECKED_IN');
  });

  it('TEST-63: (AC-53) check-in rejected on CANCELLED/CANCELLED_BY_EVENT registration or CANCELLED/DRAFT event', async () => {
    clock.setNow(startAt);
    const pubEvent = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED, registrationDeadline: startAt, startAt, endAt });
    const cancEvent = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.CANCELLED, registrationDeadline: startAt, startAt, endAt });
    const draftEvent = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.DRAFT, registrationDeadline: startAt, startAt, endAt });

    const rCanc = await makeRegistration({ eventId: pubEvent.id, studentId: TEST_USERS.stu1.id, status: RegistrationStatus.CANCELLED });
    const rByEvent = await makeRegistration({ eventId: pubEvent.id, studentId: TEST_USERS.stu2.id, status: RegistrationStatus.CANCELLED_BY_EVENT });
    const rOnCancEvent = await makeRegistration({ eventId: cancEvent.id, studentId: TEST_USERS.stu3.id, status: RegistrationStatus.ACTIVE });
    const rOnDraft = await makeRegistration({ eventId: draftEvent.id, studentId: TEST_USERS.stu4.id, status: RegistrationStatus.ACTIVE });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const res1 = await request(app).post(`/api/registrations/${rCanc.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(res1.status).toBe(409);
    expect(res1.body.error.code).toBe('INVALID_TRANSITION');

    const res2 = await request(app).post(`/api/registrations/${rByEvent.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(res2.status).toBe(409);
    expect(res2.body.error.code).toBe('INVALID_TRANSITION');

    const res3 = await request(app).post(`/api/registrations/${rOnCancEvent.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(res3.status).toBe(409);
    expect(res3.body.error.code).toBe('EVENT_NOT_OPEN');

    const res4 = await request(app).post(`/api/registrations/${rOnDraft.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(res4.status).toBe(409);
    expect(res4.body.error.code).toBe('EVENT_NOT_OPEN');

    expect((await prisma.registration.findUnique({ where: { id: rOnCancEvent.id } }))?.checked_in_at).toBeNull();
  });

  it('TEST-64: (AC-54) undo clears check-in inside window, rejects after endAt + 1s (CHECKIN_WINDOW_CLOSED), rejects when unchecked (INVALID_TRANSITION)', async () => {
    clock.setNow(startAt);
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });
    const reg = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu1.id,
      checkedInAt: startAt,
      checkedInBy: TEST_USERS.org1.id
    });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // Undo after endAt + 1s -> 409 CHECKIN_WINDOW_CLOSED
    clock.setNow(new Date(endAt.getTime() + 1000));
    const undoLate = await request(app).delete(`/api/registrations/${reg.id}/check-in`).set('Cookie', org1Cookie);
    expect(undoLate.status).toBe(409);
    expect(undoLate.body.error.code).toBe('CHECKIN_WINDOW_CLOSED');
    expect((await prisma.registration.findUnique({ where: { id: reg.id } }))?.checked_in_at).not.toBeNull();

    // Undo inside window -> 200 and fields cleared
    clock.setNow(endAt);
    const undoOk = await request(app).delete(`/api/registrations/${reg.id}/check-in`).set('Cookie', org1Cookie);
    expect(undoOk.status).toBe(200);
    expect(undoOk.body.registration.checkedInAt).toBeNull();
    expect(undoOk.body.registration.checkedInBy).toBeNull();

    const dbAfter = await prisma.registration.findUnique({ where: { id: reg.id } });
    expect(dbAfter?.checked_in_at).toBeNull();
    expect(dbAfter?.checked_in_by).toBeNull();

    // Undo again when not checked in -> 409 INVALID_TRANSITION
    const undoAgain = await request(app).delete(`/api/registrations/${reg.id}/check-in`).set('Cookie', org1Cookie);
    expect(undoAgain.status).toBe(409);
    expect(undoAgain.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('TEST-65: (AC-55) student gets 403 FORBIDDEN, anonymous gets 401, unknown UUID gets 404 on check-in and undo', async () => {
    clock.setNow(startAt);
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED, registrationDeadline: startAt, startAt, endAt });
    const reg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // Anon -> 401
    expect((await request(app).post(`/api/registrations/${reg.id}/check-in`).send({})).status).toBe(401);
    expect((await request(app).delete(`/api/registrations/${reg.id}/check-in`)).status).toBe(401);

    // Student -> 403 FORBIDDEN
    const stuPost = await request(app).post(`/api/registrations/${reg.id}/check-in`).set('Cookie', stu1Cookie).send({});
    expect(stuPost.status).toBe(403);
    expect(stuPost.body.error.code).toBe('FORBIDDEN');

    const stuDel = await request(app).delete(`/api/registrations/${reg.id}/check-in`).set('Cookie', stu1Cookie);
    expect(stuDel.status).toBe(403);
    expect(stuDel.body.error.code).toBe('FORBIDDEN');

    // Unknown UUID -> 404
    const missingId = '99999999-9999-4999-8999-999999999999';
    expect((await request(app).post(`/api/registrations/${missingId}/check-in`).set('Cookie', org1Cookie).send({})).status).toBe(404);
    expect((await request(app).delete(`/api/registrations/${missingId}/check-in`).set('Cookie', org1Cookie)).status).toBe(404);
  });

  it('TEST-66: (AC-55) cross-organizer check-in and undo return 403 NOT_EVENT_OWNER with DB state unchanged', async () => {
    clock.setNow(startAt);
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });
    const uncheckedReg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const checkedReg = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu2.id,
      checkedInAt: startAt,
      checkedInBy: TEST_USERS.org1.id
    });

    const org2Cookie = await loginAs(TEST_USERS.org2.email);

    // org2 attempts check-in on org1's event -> 403 NOT_EVENT_OWNER
    const postRes = await request(app)
      .post(`/api/registrations/${uncheckedReg.id}/check-in`)
      .set('Cookie', org2Cookie)
      .send({});
    expect(postRes.status).toBe(403);
    expect(postRes.body.error.code).toBe('NOT_EVENT_OWNER');
    expect((await prisma.registration.findUnique({ where: { id: uncheckedReg.id } }))?.checked_in_at).toBeNull();

    // org2 attempts undo on org1's event -> 403 NOT_EVENT_OWNER
    const delRes = await request(app)
      .delete(`/api/registrations/${checkedReg.id}/check-in`)
      .set('Cookie', org2Cookie);
    expect(delRes.status).toBe(403);
    expect(delRes.body.error.code).toBe('NOT_EVENT_OWNER');
    expect((await prisma.registration.findUnique({ where: { id: checkedReg.id } }))?.checked_in_at?.toISOString()).toBe(startAt.toISOString());
  });

  it('TEST-67: (AC-56) spoofed checkedInBy or checkedInAt in check-in body returns 400 VALIDATION_ERROR', async () => {
    clock.setNow(startAt);
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED, registrationDeadline: startAt, startAt, endAt });
    const reg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const res = await request(app)
      .post(`/api/registrations/${reg.id}/check-in`)
      .set('Cookie', org1Cookie)
      .send({ checkedInBy: TEST_USERS.org2.id, checkedInAt: startAt.toISOString() });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect((await prisma.registration.findUnique({ where: { id: reg.id } }))?.checked_in_at).toBeNull();
  });

  it('TEST-68: (AC-50, AC-46) Cross-feature: once org1 checks in stu1 before deadline, stu1 self-cancel is rejected with 409 ALREADY_CHECKED_IN', async () => {
    clock.setNow(windowStart);
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });
    const reg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    const checkInRes = await request(app).post(`/api/registrations/${reg.id}/check-in`).set('Cookie', org1Cookie).send({});
    expect(checkInRes.status).toBe(200);

    const cancelRes = await request(app).post(`/api/registrations/${reg.id}/cancel`).set('Cookie', stu1Cookie).send({});
    expect(cancelRes.status).toBe(409);
    expect(cancelRes.body.error.code).toBe('ALREADY_CHECKED_IN');
  });
});
