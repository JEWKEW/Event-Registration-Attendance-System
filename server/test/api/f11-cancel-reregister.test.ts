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

describe('F-11 Student Self-Cancel & Re-Register API', () => {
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

  it('TEST-52: (AC-44) stu1 cancels own ACTIVE registration before deadline -> 200 CANCELLED, seat released', async () => {
    const fixedNow = new Date('2026-11-28T10:00:00.000Z');
    clock.setNow(fixedNow);

    const event = await makeEvent({ capacity: 2 });
    const reg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const res = await request(app)
      .post(`/api/registrations/${reg.id}/cancel`)
      .set('Cookie', stu1Cookie)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.registration.id).toBe(reg.id);
    expect(res.body.registration.status).toBe('CANCELLED');
    expect(res.body.registration.cancelledAt).toBe(fixedNow.toISOString());
    expect(res.body.event.activeCount).toBe(0);
    expect(res.body.event.remainingSeats).toBe(2);

    const dbRow = await prisma.registration.findUnique({ where: { id: reg.id } });
    expect(dbRow?.status).toBe(RegistrationStatus.CANCELLED);
    expect(dbRow?.cancelled_at?.toISOString()).toBe(fixedNow.toISOString());
  });

  it('TEST-53: (AC-45) deadline boundary: now === D succeeds (200), now === D + 1s returns 409 CANCELLATION_CLOSED', async () => {
    const deadline = new Date('2026-12-01T12:00:00.000Z');
    const event = await makeEvent({
      registrationDeadline: deadline,
      startAt: new Date('2026-12-02T09:00:00.000Z'),
      endAt: new Date('2026-12-02T12:00:00.000Z'),
      capacity: 10
    });
    const r1 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    const r2 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu2.id });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);

    // Exactly at deadline -> 200
    clock.setNow(deadline);
    const resAt = await request(app)
      .post(`/api/registrations/${r1.id}/cancel`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(resAt.status).toBe(200);

    // 1 second after deadline -> 409 CANCELLATION_CLOSED
    clock.setNow(new Date(deadline.getTime() + 1000));
    const resAfter = await request(app)
      .post(`/api/registrations/${r2.id}/cancel`)
      .set('Cookie', stu2Cookie)
      .send({});
    expect(resAfter.status).toBe(409);
    expect(resAfter.body.error.code).toBe('CANCELLATION_CLOSED');

    const dbR2 = await prisma.registration.findUnique({ where: { id: r2.id } });
    expect(dbR2?.status).toBe(RegistrationStatus.ACTIVE);
  });

  it('TEST-54: (AC-46) cancelling CANCELLED, CANCELLED_BY_EVENT, or checked-in registration is rejected', async () => {
    const event = await makeEvent({ capacity: 10 });
    const cancelledReg = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.CANCELLED
    });
    const byEventReg = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.CANCELLED_BY_EVENT
    });
    const checkedInReg = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu3.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date(),
      checkedInBy: TEST_USERS.org1.id
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);
    const stu3Cookie = await loginAs(TEST_USERS.stu3.email);

    const res1 = await request(app).post(`/api/registrations/${cancelledReg.id}/cancel`).set('Cookie', stu1Cookie).send({});
    expect(res1.status).toBe(409);
    expect(res1.body.error.code).toBe('INVALID_TRANSITION');

    const res2 = await request(app).post(`/api/registrations/${byEventReg.id}/cancel`).set('Cookie', stu2Cookie).send({});
    expect(res2.status).toBe(409);
    expect(res2.body.error.code).toBe('INVALID_TRANSITION');

    const res3 = await request(app).post(`/api/registrations/${checkedInReg.id}/cancel`).set('Cookie', stu3Cookie).send({});
    expect(res3.status).toBe(409);
    expect(res3.body.error.code).toBe('ALREADY_CHECKED_IN');

    expect((await prisma.registration.findUnique({ where: { id: checkedInReg.id } }))?.status).toBe(RegistrationStatus.ACTIVE);
  });

  it('TEST-55: (AC-47) cross-student cancel returns 404, organizer returns 403, anon returns 401, spoofed body returns 400', async () => {
    const event = await makeEvent({ capacity: 10 });
    const stu2Reg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu2.id });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // Anonymous -> 401
    expect((await request(app).post(`/api/registrations/${stu2Reg.id}/cancel`).send({})).status).toBe(401);

    // Organizer -> 403 FORBIDDEN
    const orgRes = await request(app).post(`/api/registrations/${stu2Reg.id}/cancel`).set('Cookie', org1Cookie).send({});
    expect(orgRes.status).toBe(403);
    expect(orgRes.body.error.code).toBe('FORBIDDEN');

    // Another student -> 404 NOT_FOUND
    const stu1Res = await request(app).post(`/api/registrations/${stu2Reg.id}/cancel`).set('Cookie', stu1Cookie).send({});
    expect(stu1Res.status).toBe(404);
    expect(stu1Res.body.error.code).toBe('NOT_FOUND');

    // Spoofed body -> 400 VALIDATION_ERROR
    const spoofRes = await request(app)
      .post(`/api/registrations/${stu2Reg.id}/cancel`)
      .set('Cookie', stu2Cookie)
      .send({ studentId: TEST_USERS.stu1.id });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe('VALIDATION_ERROR');

    // Row untouched
    expect((await prisma.registration.findUnique({ where: { id: stu2Reg.id } }))?.status).toBe(RegistrationStatus.ACTIVE);
  });

  it('TEST-56: (AC-48) re-register after self-cancel creates a new ACTIVE row while preserving CANCELLED history; respects full/closed rules', async () => {
    const deadline = new Date('2026-12-05T12:00:00.000Z');
    clock.setNow(new Date('2026-11-28T10:00:00.000Z'));

    const openEvent = await makeEvent({
      capacity: 1,
      registrationDeadline: deadline,
      startAt: new Date('2026-12-06T09:00:00.000Z'),
      endAt: new Date('2026-12-06T12:00:00.000Z')
    });
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);

    // 1. Register -> cancel -> re-register -> 2 distinct rows (CANCELLED + ACTIVE)
    const reg1 = await request(app).post(`/api/events/${openEvent.id}/registrations`).set('Cookie', stu1Cookie).send({});
    expect(reg1.status).toBe(201);
    const reg1Id = reg1.body.registration.id;

    const canc1 = await request(app).post(`/api/registrations/${reg1Id}/cancel`).set('Cookie', stu1Cookie).send({});
    expect(canc1.status).toBe(200);

    const reg2 = await request(app).post(`/api/events/${openEvent.id}/registrations`).set('Cookie', stu1Cookie).send({});
    expect(reg2.status).toBe(201);
    expect(reg2.body.registration.id).not.toBe(reg1Id);

    const rows = await prisma.registration.findMany({
      where: { event_id: openEvent.id, student_id: TEST_USERS.stu1.id },
      orderBy: { registered_at: 'asc' }
    });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.status).sort()).toEqual([RegistrationStatus.ACTIVE, RegistrationStatus.CANCELLED]);

    // 2. Cancel again, stu2 takes the single seat -> stu1 re-register gets 409 EVENT_FULL
    await request(app).post(`/api/registrations/${reg2.body.registration.id}/cancel`).set('Cookie', stu1Cookie).send({});
    const stu2Reg = await request(app).post(`/api/events/${openEvent.id}/registrations`).set('Cookie', stu2Cookie).send({});
    expect(stu2Reg.status).toBe(201);

    const fullReReg = await request(app).post(`/api/events/${openEvent.id}/registrations`).set('Cookie', stu1Cookie).send({});
    expect(fullReReg.status).toBe(409);
    expect(fullReReg.body.error.code).toBe('EVENT_FULL');

    // 3. After deadline -> re-register gets 409 REGISTRATION_CLOSED
    await request(app).post(`/api/registrations/${stu2Reg.body.registration.id}/cancel`).set('Cookie', stu2Cookie).send({});
    clock.setNow(new Date(deadline.getTime() + 1000));
    const closedReReg = await request(app).post(`/api/events/${openEvent.id}/registrations`).set('Cookie', stu1Cookie).send({});
    expect(closedReReg.status).toBe(409);
    expect(closedReReg.body.error.code).toBe('REGISTRATION_CLOSED');
  });

  it('TEST-57: (AC-49) Concurrency: cancel freeing last seat while 5 students register guarantees activeCount <= capacity', async () => {
    const stuCookies = await Promise.all([
      loginAs(TEST_USERS.stu1.email),
      loginAs(TEST_USERS.stu2.email),
      loginAs(TEST_USERS.stu3.email),
      loginAs(TEST_USERS.stu4.email),
      loginAs(TEST_USERS.stu5.email),
      loginAs(TEST_USERS.stu6.email)
    ]);

    for (let round = 0; round < 5; round++) {
      const event = await makeEvent({ capacity: 1, status: EventStatus.PUBLISHED });
      const activeReg = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });

      const [cancelRes, ...registerResponses] = await Promise.all([
        request(app).post(`/api/registrations/${activeReg.id}/cancel`).set('Cookie', stuCookies[0]).send({}),
        ...stuCookies.slice(1).map((cookie) =>
          request(app).post(`/api/events/${event.id}/registrations`).set('Cookie', cookie).send({})
        )
      ]);

      expect(cancelRes.status).toBe(200);
      const successes = registerResponses.filter((r) => r.status === 201);
      const fullRejects = registerResponses.filter((r) => r.status === 409 && r.body.error.code === 'EVENT_FULL');
      expect(successes.length).toBeLessThanOrEqual(1);
      expect(successes.length + fullRejects.length).toBe(5);

      const finalActiveCount = await prisma.registration.count({
        where: { event_id: event.id, status: RegistrationStatus.ACTIVE }
      });
      expect(finalActiveCount).toBeLessThanOrEqual(1);
      expect(finalActiveCount).toBe(successes.length);
    }
  });
});
