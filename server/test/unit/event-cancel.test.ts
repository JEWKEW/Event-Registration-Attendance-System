import { describe, it, expect } from 'vitest';
import { cancelEventSchema } from '../../src/modules/events/events.schemas.js';

describe('F-10 Cancel event reason validation (BR-13)', () => {
  it('TEST-80: (AC-66) cancelEventSchema rejects missing, empty, whitespace, >500 chars, unknown keys; accepts trimmed 1..500 chars', () => {
    expect(cancelEventSchema.safeParse({}).success).toBe(false);
    expect(cancelEventSchema.safeParse({ reason: '' }).success).toBe(false);
    expect(cancelEventSchema.safeParse({ reason: '    ' }).success).toBe(false);
    expect(cancelEventSchema.safeParse({ reason: 'a'.repeat(501) }).success).toBe(false);
    expect(cancelEventSchema.safeParse({ reason: 'Valid', organizerId: 'spoof' }).success).toBe(false);

    const exact500 = cancelEventSchema.safeParse({ reason: 'a'.repeat(500) });
    expect(exact500.success).toBe(true);

    const trimmed = cancelEventSchema.safeParse({ reason: '  Venue closed due to rain  ' });
    expect(trimmed.success).toBe(true);
    if (trimmed.success) {
      expect(trimmed.data.reason).toBe('Venue closed due to rain');
    }
  });
});
