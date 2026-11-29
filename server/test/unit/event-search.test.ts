import { describe, it, expect } from 'vitest';
import { listEventsQuerySchema } from '../../src/modules/events/events.schemas.js';

describe('F-12 Search & filter query validation', () => {
  it('TEST-88: (AC-73) listEventsQuerySchema validates q, category, from/to bounds and rejects invalid or unknown keys', () => {
    // Valid empty & full
    expect(listEventsQuerySchema.safeParse({}).success).toBe(true);
    expect(listEventsQuerySchema.safeParse({ q: '', category: '', from: '', to: '' }).success).toBe(true);

    const validFull = listEventsQuerySchema.safeParse({
      q: '  Git Workshop  ',
      category: 'WORKSHOP',
      from: '2026-12-01',
      to: '2026-12-31'
    });
    expect(validFull.success).toBe(true);
    if (validFull.success) {
      expect(validFull.data.q).toBe('Git Workshop');
      expect(validFull.data.category).toBe('WORKSHOP');
      expect(validFull.data.fromDate?.toISOString()).toBe('2026-11-30T17:00:00.000Z');
      expect(validFull.data.toDate?.toISOString()).toBe('2026-12-31T16:59:59.999Z');
    }

    // Exact 100 chars valid, 101 chars invalid
    expect(listEventsQuerySchema.safeParse({ q: 'a'.repeat(100) }).success).toBe(true);
    expect(listEventsQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false);

    // Invalid category, bad date, from > to, unknown key
    expect(listEventsQuerySchema.safeParse({ category: 'UNKNOWN' }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ from: '2026-02-31' }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ to: 'not-a-date' }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-01' }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ foo: 'bar' }).success).toBe(false);
  });
});
