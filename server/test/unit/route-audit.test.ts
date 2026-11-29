import { describe, it, expect } from 'vitest';
import express, { Router } from 'express';
import { extractMountedApiRoutes } from '../helpers/routeAudit.js';

describe('F-02 Route Audit Helper (unit)', () => {
  it('extracts and deduplicates top-level and nested /api/* routes while ignoring non-API routes', () => {
    const app = express();
    const eventsRouter = Router();
    const regsRouter = Router();

    app.get('/api/health', (_req, res) => res.sendStatus(200));
    app.get('*', (_req, res) => res.sendStatus(200));

    eventsRouter.get('/', (_req, res) => res.sendStatus(200));
    eventsRouter.post('/:id/publish', (_req, res) => res.sendStatus(200));
    eventsRouter.patch('/:id', (_req, res) => res.sendStatus(200));
    eventsRouter.delete('/:id', (_req, res) => res.sendStatus(200));

    // Duplicate registration route mounted on two routers (mirrors app.ts)
    eventsRouter.post('/:id/registrations', (_req, res) => res.sendStatus(201));
    regsRouter.post('/:id/registrations', (_req, res) => res.sendStatus(201));

    app.use('/api/events', regsRouter);
    app.use('/api/events', eventsRouter);

    const routes = extractMountedApiRoutes(app).map((r) => `${r.method} ${r.path}`);
    expect(routes).toEqual([
      'DELETE /api/events/:id',
      'GET /api/events',
      'GET /api/health',
      'PATCH /api/events/:id',
      'POST /api/events/:id/publish',
      'POST /api/events/:id/registrations'
    ]);
  });
});
