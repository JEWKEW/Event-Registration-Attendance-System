import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { EventCategory, EventStatus } from '@prisma/client';
import { app } from '../../src/app.js';
import { clock } from '../../src/lib/clock.js';
import {
  truncateTables,
  seedTestFixtures,
  disconnectDb,
  TEST_USERS
} from '../helpers/db.js';
import { loginAs } from '../helpers/auth.js';
import { makeEvent, makeRegistration } from '../helpers/factories.js';

describe('F-12 Search & Filter Events API', () => {
  const fixedNow = new Date('2026-12-01T00:00:00.000Z');

  beforeEach(async () => {
    await truncateTables();
    await seedTestFixtures();
    clock.setNow(fixedNow);
  });

  afterEach(() => {
    clock.reset();
  });

  afterAll(async () => {
    await disconnectDb();
  });

  it('TEST-89: (AC-71) keyword search matches title/description case-insensitively, escapes % and _ literally, excludes draft/cancelled/ended', async () => {
    const special = await makeEvent({
      title: '100% Git_Lab Mastery',
      description: 'Hands-on CI training',
      category: EventCategory.WORKSHOP,
      startAt: new Date('2026-12-10T09:00:00+07:00'),
      endAt: new Date('2026-12-10T12:00:00+07:00')
    });
    const decoy = await makeEvent({
      title: '1000 GitXLab Intro',
      description: 'Python bootcamp for beginners',
      category: EventCategory.WORKSHOP,
      startAt: new Date('2026-12-11T09:00:00+07:00'),
      endAt: new Date('2026-12-11T12:00:00+07:00')
    });
    const draft = await makeEvent({
      title: '100% Git_Lab Draft',
      status: EventStatus.DRAFT,
      startAt: new Date('2026-12-12T09:00:00+07:00'),
      endAt: new Date('2026-12-12T12:00:00+07:00')
    });
    const cancelled = await makeEvent({
      title: '100% Git_Lab Cancelled',
      status: EventStatus.CANCELLED,
      startAt: new Date('2026-12-12T09:00:00+07:00'),
      endAt: new Date('2026-12-12T12:00:00+07:00')
    });
    const ended = await makeEvent({
      title: '100% Git_Lab Ended',
      status: EventStatus.PUBLISHED,
      registrationDeadline: new Date('2026-11-28T09:00:00+07:00'),
      startAt: new Date('2026-11-29T09:00:00+07:00'),
      endAt: new Date('2026-11-29T12:00:00+07:00')
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    // Match by description case-insensitively
    const byDesc = await request(app).get('/api/events?q=PYTHON').set('Cookie', stu1Cookie);
    expect(byDesc.status).toBe(200);
    expect(byDesc.body.events.map((e: any) => e.id)).toEqual([decoy.id]);

    // Literal % matches '100%' but NOT '1000'
    const byPercent = await request(app).get('/api/events?q=100%25').set('Cookie', stu1Cookie);
    expect(byPercent.status).toBe(200);
    const percentIds = byPercent.body.events.map((e: any) => e.id);
    expect(percentIds).toEqual([special.id]);
    expect(percentIds).not.toContain(decoy.id);
    expect(percentIds).not.toContain(draft.id);
    expect(percentIds).not.toContain(cancelled.id);
    expect(percentIds).not.toContain(ended.id);

    // Literal _ matches 'Git_Lab' but NOT 'GitXLab'
    const byUnderscore = await request(app).get('/api/events?q=git_lab').set('Cookie', stu1Cookie);
    expect(byUnderscore.status).toBe(200);
    expect(byUnderscore.body.events.map((e: any) => e.id)).toEqual([special.id]);
  });

  it('TEST-90: (AC-72) category, inclusive Bangkok date range (from/to), and combined filters return sorted matches', async () => {
    const eEarly = await makeEvent({
      title: 'Dec 5 Robotics Workshop',
      category: EventCategory.WORKSHOP,
      startAt: new Date('2026-12-05T00:00:00+07:00'),
      endAt: new Date('2026-12-05T02:00:00+07:00'),
      registrationDeadline: new Date('2026-12-04T12:00:00+07:00')
    });
    const eMid = await makeEvent({
      title: 'Dec 10 Robotics Seminar',
      category: EventCategory.SEMINAR,
      startAt: new Date('2026-12-10T23:59:00+07:00'),
      endAt: new Date('2026-12-11T01:00:00+07:00'),
      registrationDeadline: new Date('2026-12-09T12:00:00+07:00')
    });
    const eLate = await makeEvent({
      title: 'Dec 20 Robotics Workshop',
      category: EventCategory.WORKSHOP,
      startAt: new Date('2026-12-20T09:00:00+07:00'),
      endAt: new Date('2026-12-20T12:00:00+07:00'),
      registrationDeadline: new Date('2026-12-19T12:00:00+07:00')
    });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    // Date range inclusive on Bangkok boundaries (Dec 5..Dec 10)
    const rangeRes = await request(app)
      .get('/api/events?q=robotics&from=2026-12-05&to=2026-12-10')
      .set('Cookie', stu1Cookie);
    expect(rangeRes.status).toBe(200);
    expect(rangeRes.body.events.map((e: any) => e.id)).toEqual([eEarly.id, eMid.id]);

    // Combined q + category + date range
    const combinedRes = await request(app)
      .get('/api/events?q=robotics&category=WORKSHOP&from=2026-12-05&to=2026-12-20')
      .set('Cookie', stu1Cookie);
    expect(combinedRes.status).toBe(200);
    expect(combinedRes.body.events.map((e: any) => e.id)).toEqual([eEarly.id, eLate.id]);
  });

  it('TEST-91: (AC-73) invalid query params return 400 VALIDATION_ERROR', async () => {
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    const badUrls = [
      '/api/events?category=FAKE',
      '/api/events?from=2026-12-10&to=2026-12-01',
      `/api/events?q=${'x'.repeat(101)}`,
      '/api/events?from=not-a-date',
      '/api/events?foo=bar'
    ];

    for (const url of badUrls) {
      const res = await request(app).get(url).set('Cookie', stu1Cookie);
      expect(res.status, url).toBe(400);
      expect(res.body.error.code, url).toBe('VALIDATION_ERROR');
    }
  });

  it('TEST-92: (AC-71) search results never expose other registrants PII (BR-08)', async () => {
    const evt = await makeEvent({
      title: 'Private Search Check',
      startAt: new Date('2026-12-15T09:00:00+07:00'),
      endAt: new Date('2026-12-15T12:00:00+07:00')
    });
    await makeRegistration({ eventId: evt.id, studentId: TEST_USERS.stu2.id });

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const res = await request(app).get('/api/events?q=Private%20Search').set('Cookie', stu1Cookie);
    expect(res.status).toBe(200);
    expect(res.body.events).toHaveLength(1);
    const bodyStr = JSON.stringify(res.body);
    expect(bodyStr).not.toContain(TEST_USERS.stu2.id);
    expect(bodyStr).not.toContain(TEST_USERS.stu2.email);
    expect(bodyStr).not.toContain(TEST_USERS.stu2.displayName);
  });

  it('TEST-93: (AC-73) unauthenticated GET /api/events?q=git returns 401 UNAUTHENTICATED', async () => {
    const res = await request(app).get('/api/events?q=git');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
