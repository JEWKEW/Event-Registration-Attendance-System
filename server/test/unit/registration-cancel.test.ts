import { describe, it, expect } from 'vitest';
import { checkCancellationEligibility } from '../../src/modules/registrations/registrations.validator.js';

describe('F-11 Student self-cancellation pure rules', () => {
  const deadline = new Date('2026-12-01T12:00:00.000Z');

  it('TEST-51: (AC-45, AC-46) checkCancellationEligibility enforces status, check-in, and inclusive deadline precedence', () => {
    const cases: Array<{
      name: string;
      status: string;
      checkedInAt: Date | null;
      now: Date;
      expectedOk: boolean;
      expectedCode?: string;
    }> = [
      {
        name: 'ACTIVE before deadline -> OK',
        status: 'ACTIVE',
        checkedInAt: null,
        now: new Date(deadline.getTime() - 1000),
        expectedOk: true
      },
      {
        name: 'ACTIVE at exact deadline (inclusive) -> OK',
        status: 'ACTIVE',
        checkedInAt: null,
        now: deadline,
        expectedOk: true
      },
      {
        name: 'ACTIVE at deadline + 1s -> CANCELLATION_CLOSED',
        status: 'ACTIVE',
        checkedInAt: null,
        now: new Date(deadline.getTime() + 1000),
        expectedOk: false,
        expectedCode: 'CANCELLATION_CLOSED'
      },
      {
        name: 'ACTIVE already checked in (even before deadline) -> ALREADY_CHECKED_IN',
        status: 'ACTIVE',
        checkedInAt: new Date(deadline.getTime() - 5000),
        now: new Date(deadline.getTime() - 1000),
        expectedOk: false,
        expectedCode: 'ALREADY_CHECKED_IN'
      },
      {
        name: 'ACTIVE checked in after deadline -> ALREADY_CHECKED_IN precedes CANCELLATION_CLOSED',
        status: 'ACTIVE',
        checkedInAt: new Date(deadline.getTime() - 5000),
        now: new Date(deadline.getTime() + 1000),
        expectedOk: false,
        expectedCode: 'ALREADY_CHECKED_IN'
      },
      {
        name: 'already CANCELLED -> INVALID_TRANSITION',
        status: 'CANCELLED',
        checkedInAt: null,
        now: new Date(deadline.getTime() - 1000),
        expectedOk: false,
        expectedCode: 'INVALID_TRANSITION'
      },
      {
        name: 'CANCELLED_BY_EVENT -> INVALID_TRANSITION',
        status: 'CANCELLED_BY_EVENT',
        checkedInAt: null,
        now: new Date(deadline.getTime() + 1000),
        expectedOk: false,
        expectedCode: 'INVALID_TRANSITION'
      }
    ];

    for (const c of cases) {
      const res = checkCancellationEligibility(
        { status: c.status, checkedInAt: c.checkedInAt },
        { registrationDeadline: deadline },
        c.now
      );
      expect(res.ok, c.name).toBe(c.expectedOk);
      if (!res.ok) {
        expect(res.code, c.name).toBe(c.expectedCode);
      }
    }
  });
});
