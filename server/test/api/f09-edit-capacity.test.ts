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

describe('F-09 Edit Event & Capacity Change API', () => {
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

  it('TEST-71: (AC-58) org1 edits title, description, category, location, deadline -> 200 persisted and updatedAt advances', async () => {
    const t0 = new Date('2026-11-28T10:00:00.000Z');
    const t1 = new Date('2026-11-28T10:05:00.000Z');
    clock.setNow(t0);

    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Old Title',
      location: 'Old Room',
      startAt: new Date('2026-12-10T09:00:00.000Z'),
      endAt: new Date('2026-12-10T12:00:00.000Z'),
      registrationDeadline: new Date('2026-12-08T12:00:00.000Z')
    });

    clock.setNow(t1);
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const res = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({
        title: 'Updated Workshop Title',
        description: 'New description',
        category: 'SEMINAR',
        location: 'CB2-305',
        registrationDeadline: '2026-12-09T12:00:00.000Z'
      });

    expect(res.status).toBe(200);
    expect(res.body.event.title).toBe('Updated Workshop Title');
    expect(res.body.event.location).toBe('CB2-305');
    expect(res.body.event.category).toBe('SEMINAR');
    expect(res.body.event.updatedAt).toBe(t1.toISOString());

    const dbRow = await prisma.event.findUnique({ where: { id: event.id } });
    expect(dbRow?.title).toBe('Updated Workshop Title');
    expect(dbRow?.updated_at.toISOString()).toBe(t1.toISOString());
  });

  it('TEST-72: (AC-59) capacity increase OK, decrease to activeCount OK, below activeCount -> 409 CAPACITY_BELOW_REGISTERED, 0/1001 -> 400', async () => {
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, capacity: 5 });
    await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });
    await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu2.id });
    await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu3.id });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    expect((await request(app).patch(`/api/events/${event.id}`).set('Cookie', org1Cookie).send({ capacity: 10 })).status).toBe(200);
    expect((await request(app).patch(`/api/events/${event.id}`).set('Cookie', org1Cookie).send({ capacity: 3 })).status).toBe(200);

    const below = await request(app).patch(`/api/events/${event.id}`).set('Cookie', org1Cookie).send({ capacity: 2 });
    expect(below.status).toBe(409);
    expect(below.body.error.code).toBe('CAPACITY_BELOW_REGISTERED');

    const zero = await request(app).patch(`/api/events/${event.id}`).set('Cookie', org1Cookie).send({ capacity: 0 });
    expect(zero.status).toBe(400);
    expect(zero.body.error.code).toBe('VALIDATION_ERROR');

    const over = await request(app).patch(`/api/events/${event.id}`).set('Cookie', org1Cookie).send({ capacity: 1001 });
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TEST-73: (AC-60) with >=1 ACTIVE registration, changing startAt or endAt returns 409 FIELD_LOCKED, unchanged timestamps accepted', async () => {
    clock.setNow(new Date('2026-11-28T10:00:00.000Z'));
    const startAt = new Date('2026-12-10T09:00:00.000Z');
    const endAt = new Date('2026-12-10T12:00:00.000Z');
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      registrationDeadline: new Date('2026-12-09T12:00:00.000Z'),
      startAt,
      endAt
    });
    await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const changeStart = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({ startAt: '2026-12-11T09:00:00.000Z' });
    expect(changeStart.status).toBe(409);
    expect(changeStart.body.error.code).toBe('FIELD_LOCKED');

    const changeEnd = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({ endAt: '2026-12-10T13:00:00.000Z' });
    expect(changeEnd.status).toBe(409);
    expect(changeEnd.body.error.code).toBe('FIELD_LOCKED');

    // Sending identical unchanged startAt & endAt with a new title succeeds (Hazard #3)
    const sameTimes = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({
        title: 'Title Updated Safely',
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString()
      });
    expect(sameTimes.status).toBe(200);
    expect(sameTimes.body.event.title).toBe('Title Updated Safely');
  });

  it('TEST-74: (AC-60) with 0 ACTIVE registrations (only CANCELLED), changing startAt & endAt succeeds', async () => {
    clock.setNow(new Date('2026-11-28T10:00:00.000Z'));
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id });
    await makeRegistration({
      eventId: event.id,
      studentId: TEST_USERS.stu1.id,
      status: RegistrationStatus.CANCELLED
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const res = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({
        registrationDeadline: '2026-12-14T12:00:00.000Z',
        startAt: '2026-12-15T09:00:00.000Z',
        endAt: '2026-12-15T12:00:00.000Z'
      });
    expect(res.status).toBe(200);
    expect(res.body.event.startAt).toBe('2026-12-15T09:00:00.000Z');
  });

  it('TEST-75: (AC-61) merged ordering violation (deadline > startAt) returns 400 VALIDATION_ERROR', async () => {
    clock.setNow(new Date('2026-11-28T10:00:00.000Z'));
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      registrationDeadline: new Date('2026-12-09T12:00:00.000Z'),
      startAt: new Date('2026-12-10T09:00:00.000Z'),
      endAt: new Date('2026-12-10T12:00:00.000Z')
    });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const res = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({ registrationDeadline: '2026-12-10T10:00:00.000Z' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TEST-76: (AC-62) editing CANCELLED or COMPLETED event returns 409 INVALID_TRANSITION', async () => {
    const startAt = new Date('2026-12-01T09:00:00.000Z');
    const endAt = new Date('2026-12-01T12:00:00.000Z');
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

    const rCanc = await request(app).patch(`/api/events/${cancelled.id}`).set('Cookie', org1Cookie).send({ title: 'Nope' });
    expect(rCanc.status).toBe(409);
    expect(rCanc.body.error.code).toBe('INVALID_TRANSITION');

    const rComp = await request(app).patch(`/api/events/${completed.id}`).set('Cookie', org1Cookie).send({ title: 'Nope' });
    expect(rComp.status).toBe(409);
    expect(rComp.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('TEST-77: (AC-63) PATCH enforces 401 anon, 403 FORBIDDEN student, 403 NOT_EVENT_OWNER org2, and 400 spoofed status/organizerId', async () => {
    const event = await makeEvent({ organizerId: TEST_USERS.org1.id, title: 'Original' });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const org2Cookie = await loginAs(TEST_USERS.org2.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    expect((await request(app).patch(`/api/events/${event.id}`).send({ title: 'Hack' })).status).toBe(401);

    const stuRes = await request(app).patch(`/api/events/${event.id}`).set('Cookie', stu1Cookie).send({ title: 'Hack' });
    expect(stuRes.status).toBe(403);
    expect(stuRes.body.error.code).toBe('FORBIDDEN');

    const org2Res = await request(app).patch(`/api/events/${event.id}`).set('Cookie', org2Cookie).send({ title: 'Hack' });
    expect(org2Res.status).toBe(403);
    expect(org2Res.body.error.code).toBe('NOT_EVENT_OWNER');

    const spoofRes = await request(app)
      .patch(`/api/events/${event.id}`)
      .set('Cookie', org1Cookie)
      .send({ title: 'Valid', status: 'CANCELLED', organizerId: TEST_USERS.org2.id });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe('VALIDATION_ERROR');

    expect((await prisma.event.findUnique({ where: { id: event.id } }))?.title).toBe('Original');
  });

  it('TEST-78: (AC-64) Concurrency: capacity decrease racing with 5 student registrations always satisfies activeCount <= capacity', async () => {
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const stuCookies = await Promise.all([
      loginAs(TEST_USERS.stu2.email),
      loginAs(TEST_USERS.stu3.email),
      loginAs(TEST_USERS.stu4.email),
      loginAs(TEST_USERS.stu5.email),
      loginAs(TEST_USERS.stu6.email)
    ]);

    for (let round = 0; round < 5; round++) {
      const event = await makeEvent({ organizerId: TEST_USERS.org1.id, capacity: 6 });
      await makeRegistration({ eventId: event.id, studentId: TEST_USERS.stu1.id });

      const [patchRes, ...regResponses] = await Promise.all([
        request(app).patch(`/api/events/${event.id}`).set('Cookie', org1Cookie).send({ capacity: 3 }),
        ...stuCookies.map((cookie) =>
          request(app).post(`/api/events/${event.id}/registrations`).set('Cookie', cookie).send({})
        )
      ]);

      expect([200, 409]).toContain(patchRes.status);
      const dbEvent = await prisma.event.findUnique({ where: { id: event.id } });
      const finalActiveCount = await prisma.registration.count({
        where: { event_id: event.id, status: RegistrationStatus.ACTIVE }
      });

      expect(dbEvent).not.toBeNull();
      expect(finalActiveCount).toBeLessThanOrEqual(dbEvent!.capacity);
      const reg201Count = regResponses.filter((r) => r.status === 201).length;
      expect(finalActiveCount).toBe(1 + reg201Count);
    }
  });
});
