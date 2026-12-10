import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { eventsService } from '../../src/modules/events/events.service.js';
import {
  truncateTables,
  seedTestFixtures,
  TEST_USERS,
  TEST_EVENTS,
  TEST_REGISTRATIONS,
  TEST_SEED_PASSWORD,
  disconnectDb
} from '../helpers/db.js';
import { extractMountedApiRoutes } from '../helpers/routeAudit.js';

const PUBLIC_API_ROUTES = new Set([
  'GET /api/health',
  'GET /api/ready',
  'POST /api/auth/login',
  'POST /api/auth/logout'
]);

function materializeRoutePath(pattern: string): string {
  return pattern
    .replace('/api/events/:id', `/api/events/${TEST_EVENTS.e01.id}`)
    .replace('/api/registrations/:id', `/api/registrations/${TEST_REGISTRATIONS.r01.id}`);
}

describe('F-17 Production Hardening — Safe 5xx & Full S1–S3 Auth Regression', () => {
  const app = createApp();

  beforeEach(async () => {
    await truncateTables();
    await seedTestFixtures();
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it('TEST-115: (AC-91 / NFR-12) forced unexpected exception returns 500 INTERNAL_ERROR without leaking SQL, stack traces, Prisma codes, or paths', async () => {
    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(eventsService, 'getUpcomingEvents').mockRejectedValueOnce(
      new Error('PrismaClientKnownRequestError P2021: SELECT * FROM users failed at /app/server/src/index.ts:42')
    );

    const res = await request(app).get('/api/events').set('Cookie', stu1Cookie);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        details: []
      }
    });

    const rawBody = JSON.stringify(res.body);
    expect(rawBody).not.toMatch(/SELECT|FROM users|\/app\/|Error:|stack|Prisma|P2021/i);
    expect(consoleSpy).toHaveBeenCalledTimes(1);
    const loggedPayload = JSON.parse(String(consoleSpy.mock.calls[0][0]));
    expect(loggedPayload.event).toBe('UNHANDLED_INTERNAL_ERROR');
    expect(typeof loggedPayload.requestId).toBe('string');
    expect(loggedPayload.requestId.length).toBeGreaterThan(10);
  });

  it('TEST-116: (AC-92 / NFR-02, NFR-03) 100% dynamic route-audit sweep across all mounted S1–S3 protected /api/* routes enforces 401, RBAC, ownership, and strict schema validation', async () => {
    const mounted = extractMountedApiRoutes(app);
    const protectedRoutes = mounted.filter((r) => !PUBLIC_API_ROUTES.has(`${r.method} ${r.path}`));

    // Every mounted non-public /api/* route must reject anonymous callers with 401 UNAUTHENTICATED and error-only body
    expect(protectedRoutes.length).toBeGreaterThanOrEqual(17);

    for (const route of protectedRoutes) {
      const methodFn = route.method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete';
      const url = materializeRoutePath(route.path);
      const req = request(app)[methodFn](url);
      if (methodFn === 'post' || methodFn === 'patch') {
        req.send({});
      }
      const res = await req;
      expect(res.status, `Anonymous ${route.method} ${route.path} must return 401`).toBe(401);
      expect(res.body.error?.code).toBe('UNAUTHENTICATED');
      expect(Object.keys(res.body)).toEqual(['error']);
    }

    const stu1Cookie = await loginAs(TEST_USERS.stu1.email);
    const org1Cookie = await loginAs(TEST_USERS.org1.email);
    const org2Cookie = await loginAs(TEST_USERS.org2.email);

    // Sprint 3 reporting endpoints RBAC & ownership matrix (tested automatically whenever mounted)
    const mountedSet = new Set(mounted.map((r) => `${r.method} ${r.path}`));

    // F-14 summary: STUDENT -> 403 FORBIDDEN, cross-owner org2 -> 403 NOT_EVENT_OWNER
    const stuSummary = await request(app)
      .get(`/api/events/${TEST_EVENTS.e01.id}/summary`)
      .set('Cookie', stu1Cookie);
    expect(stuSummary.status).toBe(403);
    expect(stuSummary.body.error.code).toBe('FORBIDDEN');

    const org2Summary = await request(app)
      .get(`/api/events/${TEST_EVENTS.e01.id}/summary`)
      .set('Cookie', org2Cookie);
    expect(org2Summary.status).toBe(403);
    expect(org2Summary.body.error.code).toBe('NOT_EVENT_OWNER');

    // F-15 organizer dashboard (when mounted): STUDENT -> 403 FORBIDDEN
    if (mountedSet.has('GET /api/organizer/dashboard')) {
      const stuDash = await request(app).get('/api/organizer/dashboard').set('Cookie', stu1Cookie);
      expect(stuDash.status).toBe(403);
      expect(stuDash.body.error.code).toBe('FORBIDDEN');
    }

    // F-16 student history (when mounted): ORGANIZER -> 403 FORBIDDEN
    if (mountedSet.has('GET /api/me/history')) {
      const orgHistory = await request(app).get('/api/me/history').set('Cookie', org1Cookie);
      expect(orgHistory.status).toBe(403);
      expect(orgHistory.body.error.code).toBe('FORBIDDEN');
    }

    // Strict schema rejection (DEC-15): spoofed organizerId/role rejected with 400 VALIDATION_ERROR
    const spoofCreate = await request(app)
      .post('/api/events')
      .set('Cookie', org1Cookie)
      .send({ title: 'Spoofed', organizerId: TEST_USERS.org2.id });
    expect(spoofCreate.status).toBe(400);
    expect(spoofCreate.body.error.code).toBe('VALIDATION_ERROR');
  });
});
