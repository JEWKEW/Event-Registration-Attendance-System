import { describe, it, expect } from 'vitest';
import { validateEventPatch } from '../../src/modules/events/events.validator.js';

describe('F-09 Edit event & capacity pure rules', () => {
  const now = new Date('2026-11-28T10:00:00.000Z');
  const baseEvent = {
    status: 'PUBLISHED',
    registrationDeadline: new Date('2026-12-05T12:00:00.000Z'),
    startAt: new Date('2026-12-06T09:00:00.000Z'),
    endAt: new Date('2026-12-06T12:00:00.000Z'),
    capacity: 20
  };

  it('TEST-70: (AC-59, AC-60, AC-61, AC-62) validateEventPatch enforces locked fields, capacity floor, lifecycle, and merged ordering', () => {
    // 1. Valid capacity increase and decrease to exact activeCount
    expect(validateEventPatch(baseEvent, { capacity: 50 }, 5, now).ok).toBe(true);
    expect(validateEventPatch(baseEvent, { capacity: 5 }, 5, now).ok).toBe(true);

    // 2. Capacity below activeCount -> 409 CAPACITY_BELOW_REGISTERED
    const belowCap = validateEventPatch(baseEvent, { capacity: 4 }, 5, now);
    expect(belowCap.ok).toBe(false);
    if (!belowCap.ok) {
      expect(belowCap.statusCode).toBe(409);
      expect(belowCap.code).toBe('CAPACITY_BELOW_REGISTERED');
    }

    // 3. Capacity out of BR-01 bounds -> 400 VALIDATION_ERROR
    const capZero = validateEventPatch(baseEvent, { capacity: 0 }, 0, now);
    expect(capZero.ok).toBe(false);
    if (!capZero.ok) expect(capZero.code).toBe('VALIDATION_ERROR');

    // 4. Locked startAt/endAt when activeCount >= 1 -> 409 FIELD_LOCKED
    const lockedStart = validateEventPatch(
      baseEvent,
      { startAt: '2026-12-07T09:00:00.000Z' },
      1,
      now
    );
    expect(lockedStart.ok).toBe(false);
    if (!lockedStart.ok) {
      expect(lockedStart.statusCode).toBe(409);
      expect(lockedStart.code).toBe('FIELD_LOCKED');
    }

    // 5. Hazard #3: sending unchanged startAt/endAt when activeCount >= 1 is accepted
    expect(
      validateEventPatch(
        baseEvent,
        { startAt: baseEvent.startAt.toISOString(), endAt: baseEvent.endAt.toISOString() },
        3,
        now
      ).ok
    ).toBe(true);

    // 6. Changing startAt/endAt when activeCount === 0 is allowed
    expect(
      validateEventPatch(
        baseEvent,
        {
          startAt: '2026-12-07T09:00:00.000Z',
          endAt: '2026-12-07T12:00:00.000Z'
        },
        0,
        now
      ).ok
    ).toBe(true);

    // 7. Merged schedule violation (deadline after startAt) -> 400 VALIDATION_ERROR
    const badOrder = validateEventPatch(
      baseEvent,
      { registrationDeadline: '2026-12-06T10:00:00.000Z' },
      0,
      now
    );
    expect(badOrder.ok).toBe(false);
    if (!badOrder.ok) {
      expect(badOrder.statusCode).toBe(400);
      expect(badOrder.code).toBe('VALIDATION_ERROR');
    }

    // 8. CANCELLED or COMPLETED -> 409 INVALID_TRANSITION
    const canc = validateEventPatch({ ...baseEvent, status: 'CANCELLED' }, { capacity: 25 }, 0, now);
    expect(canc.ok).toBe(false);
    if (!canc.ok) expect(canc.code).toBe('INVALID_TRANSITION');

    const comp = validateEventPatch(
      baseEvent,
      { capacity: 25 },
      0,
      new Date(baseEvent.endAt.getTime() + 1000)
    );
    expect(comp.ok).toBe(false);
    if (!comp.ok) expect(comp.code).toBe('INVALID_TRANSITION');
  });
});
