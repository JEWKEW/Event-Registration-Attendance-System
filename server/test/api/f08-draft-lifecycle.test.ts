import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventStatus } from '@prisma/client';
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
import { makeEvent } from '../helpers/factories.js';

describe('F-08 Draft & Event Lifecycle API', () => {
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

  it('TEST-44: (AC-36) org1 saves event as DRAFT with publish:false (including past startAt), ordering still enforced', async () => {
    const fixedNow = new Date('2026-11-28T10:00:00.000Z');
    clock.setNow(fixedNow);
    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    // Future draft
    const resFuture = await request(app)
      .post('/api/events')
      .set('Cookie', org1Cookie)
      .send({
        title: 'Future Draft Event',
        description: 'Saved as draft',
        category: 'WORKSHOP',
        location: 'CB2-301',
        startAt: '2026-12-05T09:00:00+07:00',
        endAt: '2026-12-05T12:00:00+07:00',
        registrationDeadline: '2026-12-04T23:59:00+07:00',
        capacity: 25,
        publish: false
      });

    expect(resFuture.status).toBe(201);
    expect(resFuture.body.event.status).toBe('DRAFT');
    expect(resFuture.body.event.effectiveStatus).toBe('DRAFT');
    expect(resFuture.body.event.publishedAt).toBeNull();
    expect(resFuture.body.event.registrationOpen).toBe(false);

    const dbRow = await prisma.event.findUnique({ where: { id: resFuture.body.event.id } });
    expect(dbRow?.status).toBe(EventStatus.DRAFT);
    expect(dbRow?.published_at).toBeNull();

    // Past startAt accepted for DRAFT
    const resPast = await request(app)
      .post('/api/events')
      .set('Cookie', org1Cookie)
      .send({
        title: 'Past Start Draft',
        description: 'Allowed while draft',
        category: 'SEMINAR',
        location: 'Room 101',
        startAt: '2026-11-20T09:00:00+07:00',
        endAt: '2026-11-20T12:00:00+07:00',
        registrationDeadline: '2026-11-19T23:59:00+07:00',
        capacity: 15,
        publish: false
      });
    expect(resPast.status).toBe(201);
    expect(resPast.body.event.status).toBe('DRAFT');

    // Invalid ordering still rejected on DRAFT
    const resBadOrder = await request(app)
      .post('/api/events')
      .set('Cookie', org1Cookie)
      .send({
        title: 'Bad Order Draft',
        description: 'Invalid schedule',
        category: 'SEMINAR',
        location: 'Room 101',
        startAt: '2026-12-05T12:00:00+07:00',
        endAt: '2026-12-05T09:00:00+07:00',
        registrationDeadline: '2026-12-06T00:00:00+07:00',
        capacity: 15,
        publish: false
      });
    expect(resBadOrder.status).toBe(400);
    expect(resBadOrder.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('TEST-45: (AC-37) org1 publishes own future DRAFT -> PUBLISHED and visible in GET /api/events', async () => {
    const fixedNow = new Date('2026-11-28T10:00:00.000Z');
    clock.setNow(fixedNow);
    const draft = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Publishable Draft',
      status: EventStatus.DRAFT,
      startAt: new Date('2026-12-10T09:00:00.000Z'),
      endAt: new Date('2026-12-10T12:00:00.000Z'),
      registrationDeadline: new Date('2026-12-09T09:00:00.000Z')
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    const pubRes = await request(app)
      .post(`/api/events/${draft.id}/publish`)
      .set('Cookie', org1Cookie)
      .send({});

    expect(pubRes.status).toBe(200);
    expect(pubRes.body.event.status).toBe('PUBLISHED');
    expect(pubRes.body.event.effectiveStatus).toBe('PUBLISHED');
    expect(pubRes.body.event.publishedAt).toBe(fixedNow.toISOString());

    const listRes = await request(app).get('/api/events').set('Cookie', stu1Cookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.events.map((e: any) => e.id)).toContain(draft.id);
  });

  it('TEST-46: (AC-38) DRAFT is hidden from student list, 200 to owner, 404 to stu1 & org2, and stu1 register returns 404 with 0 rows', async () => {
    const draft = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      title: 'Secret Draft',
      status: EventStatus.DRAFT
    });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const org2Cookie = await loginAs(TEST_USERS.org2.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    // Absent from upcoming student list
    const listRes = await request(app).get('/api/events').set('Cookie', stu1Cookie);
    expect(listRes.status).toBe(200);
    expect(listRes.body.events.map((e: any) => e.id)).not.toContain(draft.id);

    // Owner sees 200
    const ownerRes = await request(app).get(`/api/events/${draft.id}`).set('Cookie', org1Cookie);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.event.status).toBe('DRAFT');

    // Student gets 404
    const stuRes = await request(app).get(`/api/events/${draft.id}`).set('Cookie', stu1Cookie);
    expect(stuRes.status).toBe(404);
    expect(stuRes.body.error.code).toBe('NOT_FOUND');

    // Other organizer gets 404
    const org2Res = await request(app).get(`/api/events/${draft.id}`).set('Cookie', org2Cookie);
    expect(org2Res.status).toBe(404);
    expect(org2Res.body.error.code).toBe('NOT_FOUND');

    // Student attempting to register on DRAFT gets 404 (Hazard #1 / F-06 v1.1) and creates 0 rows
    const regRes = await request(app)
      .post(`/api/events/${draft.id}/registrations`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(regRes.status).toBe(404);
    expect(regRes.body.error.code).toBe('NOT_FOUND');
    expect(await prisma.registration.count({ where: { event_id: draft.id } })).toBe(0);
  });

  it('TEST-47: (AC-39) org1 deletes own DRAFT (204), while deleting PUBLISHED or CANCELLED returns 409 INVALID_TRANSITION', async () => {
    const draft = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.DRAFT });
    const published = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    const cancelled = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.CANCELLED });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const delDraft = await request(app).delete(`/api/events/${draft.id}`).set('Cookie', org1Cookie);
    expect(delDraft.status).toBe(204);
    expect(await prisma.event.findUnique({ where: { id: draft.id } })).toBeNull();

    const delPub = await request(app).delete(`/api/events/${published.id}`).set('Cookie', org1Cookie);
    expect(delPub.status).toBe(409);
    expect(delPub.body.error.code).toBe('INVALID_TRANSITION');
    expect(await prisma.event.findUnique({ where: { id: published.id } })).not.toBeNull();

    const delCanc = await request(app).delete(`/api/events/${cancelled.id}`).set('Cookie', org1Cookie);
    expect(delCanc.status).toBe(409);
    expect(delCanc.body.error.code).toBe('INVALID_TRANSITION');
    expect(await prisma.event.findUnique({ where: { id: cancelled.id } })).not.toBeNull();
  });

  it('TEST-48: (AC-40) publishing past-start DRAFT returns 400 startAt, and publishing PUBLISHED/CANCELLED returns 409 INVALID_TRANSITION', async () => {
    const fixedNow = new Date('2026-11-28T10:00:00.000Z');
    clock.setNow(fixedNow);

    const pastDraft = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.DRAFT,
      registrationDeadline: new Date('2026-11-27T08:00:00.000Z'),
      startAt: new Date('2026-11-28T09:00:00.000Z'),
      endAt: new Date('2026-11-28T12:00:00.000Z')
    });
    const published = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.PUBLISHED });
    const cancelled = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.CANCELLED });

    const org1Cookie = await loginAs(TEST_USERS.org1.email);

    const resPast = await request(app)
      .post(`/api/events/${pastDraft.id}/publish`)
      .set('Cookie', org1Cookie)
      .send({});
    expect(resPast.status).toBe(400);
    expect(resPast.body.error.code).toBe('VALIDATION_ERROR');
    expect(resPast.body.error.details.some((d: any) => d.field === 'startAt')).toBe(true);
    expect((await prisma.event.findUnique({ where: { id: pastDraft.id } }))?.status).toBe(EventStatus.DRAFT);

    const resPub = await request(app)
      .post(`/api/events/${published.id}/publish`)
      .set('Cookie', org1Cookie)
      .send({});
    expect(resPub.status).toBe(409);
    expect(resPub.body.error.code).toBe('INVALID_TRANSITION');

    const resCanc = await request(app)
      .post(`/api/events/${cancelled.id}/publish`)
      .set('Cookie', org1Cookie)
      .send({});
    expect(resCanc.status).toBe(409);
    expect(resCanc.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('TEST-49: (AC-42) effectiveStatus is PUBLISHED at endAt and COMPLETED at endAt + 1s blocking registration', async () => {
    const startAt = new Date('2026-11-28T09:00:00.000Z');
    const endAt = new Date('2026-11-28T12:00:00.000Z');
    const event = await makeEvent({
      organizerId: TEST_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      registrationDeadline: startAt,
      startAt,
      endAt
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    clock.setNow(endAt);
    const resAtEnd = await request(app).get(`/api/events/${event.id}`).set('Cookie', stu1Cookie);
    expect(resAtEnd.status).toBe(200);
    expect(resAtEnd.body.event.effectiveStatus).toBe('PUBLISHED');

    clock.setNow(new Date(endAt.getTime() + 1000));
    const resAfterEnd = await request(app).get(`/api/events/${event.id}`).set('Cookie', stu1Cookie);
    expect(resAfterEnd.status).toBe(200);
    expect(resAfterEnd.body.event.effectiveStatus).toBe('COMPLETED');
    expect(resAfterEnd.body.event.registrationOpen).toBe(false);

    const regRes = await request(app)
      .post(`/api/events/${event.id}/registrations`)
      .set('Cookie', stu1Cookie)
      .send({});
    expect(regRes.status).toBe(409);
    expect(regRes.body.error.code).toBe('EVENT_NOT_OPEN');
  });

  it('TEST-50: (AC-43) publish/delete enforce 401 anon, 403 FORBIDDEN student, 403 NOT_EVENT_OWNER org2, and 400 spoofed body', async () => {
    const draft = await makeEvent({ organizerId: TEST_USERS.org1.id, status: EventStatus.DRAFT });
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const org2Cookie = await loginAs(TEST_USERS.org2.email);
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    // Anonymous -> 401
    expect((await request(app).post(`/api/events/${draft.id}/publish`).send({})).status).toBe(401);
    expect((await request(app).delete(`/api/events/${draft.id}`)).status).toBe(401);

    // Student -> 403 FORBIDDEN
    const stuPub = await request(app).post(`/api/events/${draft.id}/publish`).set('Cookie', stu1Cookie).send({});
    expect(stuPub.status).toBe(403);
    expect(stuPub.body.error.code).toBe('FORBIDDEN');

    const stuDel = await request(app).delete(`/api/events/${draft.id}`).set('Cookie', stu1Cookie);
    expect(stuDel.status).toBe(403);
    expect(stuDel.body.error.code).toBe('FORBIDDEN');

    // Non-owner organizer -> 403 NOT_EVENT_OWNER
    const org2Pub = await request(app).post(`/api/events/${draft.id}/publish`).set('Cookie', org2Cookie).send({});
    expect(org2Pub.status).toBe(403);
    expect(org2Pub.body.error.code).toBe('NOT_EVENT_OWNER');

    const org2Del = await request(app).delete(`/api/events/${draft.id}`).set('Cookie', org2Cookie);
    expect(org2Del.status).toBe(403);
    expect(org2Del.body.error.code).toBe('NOT_EVENT_OWNER');

    // Spoofed key in body -> 400 VALIDATION_ERROR
    const spoofPub = await request(app)
      .post(`/api/events/${draft.id}/publish`)
      .set('Cookie', org1Cookie)
      .send({ organizerId: TEST_USERS.org2.id });
    expect(spoofPub.status).toBe(400);
    expect(spoofPub.body.error.code).toBe('VALIDATION_ERROR');

    // Draft still intact
    expect((await prisma.event.findUnique({ where: { id: draft.id } }))?.status).toBe(EventStatus.DRAFT);
  });
});
