import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventStatus, RegistrationStatus } from '@prisma/client';
import { app } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { clock } from '../../src/lib/clock.js';
import { eventsService } from '../../src/modules/events/events.service.js';
import {
  truncateTables,
  seedTestFixtures,
  disconnectDb,
  TEST_USERS
} from '../helpers/db.js';
import { loginAs } from '../helpers/auth.js';
import { makeEvent, makeRegistration } from '../helpers/factories.js';

describe('F-10 Cancel Event & Atomic Cascade API', () => {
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

  it('TEST-81: (AC-65) org1 cancels PUBLISHED event -> CANCELLED, cascades ACTIVE to CANCELLED_BY_EVENT, preserves self-CANCELLED', async () => {
    const fixedNow = new Date('2026-11-28T11:00:00.000Z');
    clock.setNow(fixedNow);

    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    const rActive1 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id, status: RegistrationStatus.ACTIVE });
    const rActive2 = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      checkedInAt: new Date('2026-11-28T10:30:00.000Z'),
      checkedInBy: TEST_USERS.org1.id
    });
    const rSelfCancelled = await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu3.id,
      status: RegistrationStatus.CANCELLED
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const res = await request(app)
      .post(`/api/events/${event.id}/cancel`)
      .set('Cookie', org1Cookie)
      .send({ reason: '  Venue closed due to heavy rain  ' });

    expect(res.status).toBe(200);
    expect(res.body.affectedRegistrations).toBe(2);
    expect(res.body.event.status).toBe('CANCELLED');
    expect(res.body.event.effectiveStatus).toBe('CANCELLED');
    expect(res.body.event.cancelReason).toBe('Venue closed due to heavy rain');
    expect(res.body.event.cancelledAt).toBe(fixedNow.toISOString());
    expect(res.body.event.activeCount).toBe(0);
    expect(res.body.event.registrationOpen).toBe(false);

    const dbEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(dbEvent?.status).toBe(EventStatus.CANCELLED);
    expect(dbEvent?.cancel_reason).toBe('Venue closed due to heavy rain');

    const dbR1 = await prisma.registration.findUnique({ where: { id: rActive1.id } });
    const dbR2 = await prisma.registration.findUnique({ where: { id: rActive2.id } });
    const dbR3 = await prisma.registration.findUnique({ where: { id: rSelfCancelled.id } });

    expect(dbR1?.status).toBe(RegistrationStatus.CANCELLED_BY_EVENT);
    expect(dbR1?.cancelled_at?.toISOString()).toBe(fixedNow.toISOString());
    expect(dbR2?.status).toBe(RegistrationStatus.CANCELLED_BY_EVENT);
    expect(dbR2?.checked_in_at).toBeNull();
    expect(dbR3?.status).toBe(RegistrationStatus.CANCELLED);
  });

  it('TEST-82: (AC-66) invalid reasons (missing, empty, whitespace, 501 chars) return 400; 500-char reason succeeds', async () => {
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    for (const badBody of [{}, { reason: '' }, { reason: '   ' }, { reason: 'x'.repeat(501) }]) {
      const res = await request(app)
        .post(`/api/events/${event.id}/cancel`)
        .set('Cookie', org1Cookie)
        .send(badBody);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    expect((await prisma.event.findUnique({ where: { id: event.id } }))?.status).toBe(EventStatus.PUBLISHED);

    const okRes = await request(app)
      .post(`/api/events/${event.id}/cancel`)
      .set('Cookie', org1Cookie)
      .send({ reason: 'x'.repeat(500) });
    expect(okRes.status).toBe(200);
    expect(okRes.body.event.cancelReason).toHaveLength(500);
  });

  it('TEST-83: (AC-67) Atomicity: fault during cascade rolls back both event status and all registrations', async () => {
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    const r1 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id, status: RegistrationStatus.ACTIVE });
    const r2 = await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu2.id, status: RegistrationStatus.ACTIVE });

    await expect(
      eventsService.cancelEvent(event.id, TEST_USERS.org1.id, 'Simulated DB failure', {
        beforeCascade: () => {
          throw new Error('Injected cascade failure');
        }
      })
    ).rejects.toThrow('Injected cascade failure');

    // Verify full transaction rollback in PostgreSQL
    const dbEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(dbEvent?.status).toBe(EventStatus.PUBLISHED);
    expect(dbEvent?.cancel_reason).toBeNull();
    expect(dbEvent?.cancelled_at).toBeNull();

    const activeAfter = await prisma.registration.count({
      where: { event_id: event.id, status: RegistrationStatus.ACTIVE }
    });
    expect(activeAfter).toBe(2);
    expect((await prisma.registration.findUnique({ where: { id: r1.id } }))?.status).toBe(RegistrationStatus.ACTIVE);
    expect((await prisma.registration.findUnique({ where: { id: r2.id } }))?.status).toBe(RegistrationStatus.ACTIVE);
  });

  it('TEST-84: (AC-68) cancelling DRAFT, already CANCELLED, or COMPLETED event returns 409 INVALID_TRANSITION', async () => {
    const startAt = new Date('2026-12-01T09:00:00.000Z');
    const endAt = new Date('2026-12-01T12:00:00.000Z');
    const draft = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.DRAFT });
    const cancelled = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.CANCELLED });
    const completed = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });

    clock.setNow(new Date(endAt.getTime() + 1000));
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    for (const target of [draft, cancelled, completed]) {
      const res = await request(app)
        .post(`/api/events/${target.id}/cancel`)
        .set('Cookie', org1Cookie)
        .send({ reason: 'Cannot cancel this state' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
    }
  });

  it('TEST-85: (AC-69) cancel enforces 401 anon, 403 FORBIDDEN student, 403 NOT_EVENT_OWNER org2, and 400 extra keys', async () => {
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const org2Cookie = await loginAs(TEST_USERS.org2.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    expect((await request(app).post(`/api/events/${event.id}/cancel`).send({ reason: 'Anon' })).status).toBe(401);

    const stuRes = await request(app).post(`/api/events/${event.id}/cancel`).set('Cookie', stu1Cookie).send({ reason: 'Student' });
    expect(stuRes.status).toBe(403);
    expect(stuRes.body.error.code).toBe('FORBIDDEN');

    const org2Res = await request(app).post(`/api/events/${event.id}/cancel`).set('Cookie', org2Cookie).send({ reason: 'Other org' });
    expect(org2Res.status).toBe(403);
    expect(org2Res.body.error.code).toBe('NOT_EVENT_OWNER');

    const extraRes = await request(app)
      .post(`/api/events/${event.id}/cancel`)
      .set('Cookie', org1Cookie)
      .send({ reason: 'Valid', organizerId: TEST_USERS.org2.id });
    expect(extraRes.status).toBe(400);
    expect(extraRes.body.error.code).toBe('VALIDATION_ERROR');

    expect((await prisma.event.findUnique({ where: { id: event.id } }))?.status).toBe(EventStatus.PUBLISHED);
  });

  it('TEST-86: (AC-70) after cancellation, event leaves upcoming list, student sees CANCELLED_BY_EVENT + reason, and register returns 409 EVENT_NOT_OPEN', async () => {
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id, status: RegistrationStatus.ACTIVE });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const stu2Cookie = await loginAs(TEST_USERS.stu2.email);

    const cancelRes = await request(app)
      .post(`/api/events/${event.id}/cancel`)
      .set('Cookie', org1Cookie)
      .send({ reason: 'Speaker illness' });
    expect(cancelRes.status).toBe(200);

    // Omitted from upcoming list
    const listRes = await request(app).get('/api/events').set('Cookie', stu1Cookie);
    expect(listRes.body.events.map((e: any) => e.id)).not.toContain(event.id);

    // Event detail shows CANCELLED + reason
    const detailRes = await request(app).get(`/api/events/${event.id}`).set('Cookie', stu1Cookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.event.status).toBe('CANCELLED');
    expect(detailRes.body.event.cancelReason).toBe('Speaker illness');
    expect(detailRes.body.event.registrationOpen).toBe(false);

    // Student's My Registrations shows CANCELLED_BY_EVENT + reason
    const myRegs = await request(app).get('/api/me/registrations').set('Cookie', stu1Cookie);
    const affected = myRegs.body.registrations.find((r: any) => r.event.id === event.id);
    expect(affected).toBeDefined();
    expect(affected.status).toBe('CANCELLED_BY_EVENT');
    expect(affected.event.cancelReason).toBe('Speaker illness');

    // New registration attempt -> 409 EVENT_NOT_OPEN
    const regAttempt = await request(app).post(`/api/events/${event.id}/registrations`).set('Cookie', stu2Cookie).send({});
    expect(regAttempt.status).toBe(409);
    expect(regAttempt.body.error.code).toBe('EVENT_NOT_OPEN');
  });
});
