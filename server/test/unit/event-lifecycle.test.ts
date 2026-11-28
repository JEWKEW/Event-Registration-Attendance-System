import { describe, it, expect } from 'vitest';
import {
  assertTransition,
  deriveEffectiveStatus,
  validateSchedule,
  type EffectiveEventStatus,
  type EventLifecycleAction
} from '../../src/modules/events/events.validator.js';

describe('F-08 Event lifecycle pure rules', () => {
  it('TEST-42: (AC-41) assertTransition exhaustively allows only valid lifecycle transitions', () => {
    const states: Array<{ stored: string; effective: EffectiveEventStatus }> = [
      { stored: 'DRAFT', effective: 'DRAFT' },
      { stored: 'PUBLISHED', effective: 'PUBLISHED' },
      { stored: 'PUBLISHED', effective: 'COMPLETED' },
      { stored: 'CANCELLED', effective: 'CANCELLED' }
    ];

    const actions: EventLifecycleAction[] = ['PUBLISH', 'DELETE', 'CANCEL', 'EDIT'];

    const expected: Record<string, boolean> = {
      'DRAFT:PUBLISH': true,
      'DRAFT:DELETE': true,
      'DRAFT:CANCEL': false,
      'DRAFT:EDIT': true,
      'PUBLISHED:PUBLISH': false,
      'PUBLISHED:DELETE': false,
      'PUBLISHED:CANCEL': true,
      'PUBLISHED:EDIT': true,
      'COMPLETED:PUBLISH': false,
      'COMPLETED:DELETE': false,
      'COMPLETED:CANCEL': false,
      'COMPLETED:EDIT': false,
      'CANCELLED:PUBLISH': false,
      'CANCELLED:DELETE': false,
      'CANCELLED:CANCEL': false,
      'CANCELLED:EDIT': false
    };

    for (const s of states) {
      for (const action of actions) {
        const res = assertTransition(s.stored, s.effective, action);
        const key = `${s.effective}:${action}`;
        expect(res.ok, `Case ${key}`).toBe(expected[key]);
        if (!res.ok) {
          expect(res.code).toBe('INVALID_TRANSITION');
        }
      }
    }
  });

  it('TEST-43: (AC-42, AC-36) deriveEffectiveStatus flips PUBLISHED to COMPLETED strictly after endAt and draft allows past startAt', () => {
    const endAt = new Date('2026-11-20T12:00:00.000Z');
    const atEnd = new Date('2026-11-20T12:00:00.000Z');
    const afterEnd = new Date('2026-11-20T12:00:01.000Z');

    expect(deriveEffectiveStatus({ status: 'PUBLISHED', endAt }, atEnd)).toBe('PUBLISHED');
    expect(deriveEffectiveStatus({ status: 'PUBLISHED', endAt }, afterEnd)).toBe('COMPLETED');
    expect(deriveEffectiveStatus({ status: 'DRAFT', endAt }, afterEnd)).toBe('DRAFT');
    expect(deriveEffectiveStatus({ status: 'CANCELLED', endAt }, afterEnd)).toBe('CANCELLED');

    // Draft schedule validation allows past startAt while still enforcing ordering
    const now = new Date('2026-11-25T00:00:00.000Z');
    const pastDraftOk = validateSchedule(
      {
        registrationDeadline: '2026-11-19T12:00:00.000Z',
        startAt: '2026-11-20T09:00:00.000Z',
        endAt: '2026-11-20T12:00:00.000Z'
      },
      now,
      { requireFutureStart: false }
    );
    expect(pastDraftOk).toEqual([]);

    const pastDraftBadOrder = validateSchedule(
      {
        registrationDeadline: '2026-11-20T10:00:00.000Z',
        startAt: '2026-11-20T09:00:00.000Z',
        endAt: '2026-11-20T09:00:00.000Z'
      },
      now,
      { requireFutureStart: false }
    );
    expect(pastDraftBadOrder.map((i) => i.field).sort()).toEqual(['endAt', 'registrationDeadline']);
  });
});
