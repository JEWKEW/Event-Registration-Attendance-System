import { describe, it, expect } from 'vitest';
import {
  checkCheckInEligibility,
  type CheckInAction
} from '../../src/modules/registrations/registrations.validator.js';

describe('F-13 Check-in & undo window pure rules', () => {
  const startAt = new Date('2026-12-01T09:00:00.000Z');
  const endAt = new Date('2026-12-01T12:00:00.000Z');
  const windowStart = new Date(startAt.getTime() - 60 * 60 * 1000); // 08:00:00Z

  it('TEST-59: (AC-51, AC-53, AC-54) checkCheckInEligibility enforces status, active reg, inclusive 60m window, and double/undo transitions', () => {
    const cases: Array<{
      name: string;
      eventStatus: string;
      regStatus: string;
      checkedInAt: Date | null;
      action: CheckInAction;
      now: Date;
      expectedOk: boolean;
      expectedCode?: string;
    }> = [
      {
        name: 'CHECK_IN at exact windowStart (startAt - 60m) -> OK',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: windowStart,
        expectedOk: true
      },
      {
        name: 'CHECK_IN at windowStart - 1s -> CHECKIN_WINDOW_CLOSED',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: new Date(windowStart.getTime() - 1000),
        expectedOk: false,
        expectedCode: 'CHECKIN_WINDOW_CLOSED'
      },
      {
        name: 'CHECK_IN at exact endAt -> OK',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: endAt,
        expectedOk: true
      },
      {
        name: 'CHECK_IN at endAt + 1s -> CHECKIN_WINDOW_CLOSED',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: new Date(endAt.getTime() + 1000),
        expectedOk: false,
        expectedCode: 'CHECKIN_WINDOW_CLOSED'
      },
      {
        name: 'CHECK_IN when already checked in -> ALREADY_CHECKED_IN',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: startAt,
        action: 'CHECK_IN',
        now: startAt,
        expectedOk: false,
        expectedCode: 'ALREADY_CHECKED_IN'
      },
      {
        name: 'CHECK_IN on CANCELLED event -> EVENT_NOT_OPEN',
        eventStatus: 'CANCELLED',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: startAt,
        expectedOk: false,
        expectedCode: 'EVENT_NOT_OPEN'
      },
      {
        name: 'CHECK_IN on DRAFT event -> EVENT_NOT_OPEN',
        eventStatus: 'DRAFT',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: startAt,
        expectedOk: false,
        expectedCode: 'EVENT_NOT_OPEN'
      },
      {
        name: 'CHECK_IN on CANCELLED registration -> INVALID_TRANSITION',
        eventStatus: 'PUBLISHED',
        regStatus: 'CANCELLED',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: startAt,
        expectedOk: false,
        expectedCode: 'INVALID_TRANSITION'
      },
      {
        name: 'CHECK_IN on CANCELLED_BY_EVENT registration -> INVALID_TRANSITION',
        eventStatus: 'PUBLISHED',
        regStatus: 'CANCELLED_BY_EVENT',
        checkedInAt: null,
        action: 'CHECK_IN',
        now: startAt,
        expectedOk: false,
        expectedCode: 'INVALID_TRANSITION'
      },
      {
        name: 'UNDO checked-in inside window -> OK',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: windowStart,
        action: 'UNDO',
        now: endAt,
        expectedOk: true
      },
      {
        name: 'UNDO after endAt + 1s -> CHECKIN_WINDOW_CLOSED',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: windowStart,
        action: 'UNDO',
        now: new Date(endAt.getTime() + 1000),
        expectedOk: false,
        expectedCode: 'CHECKIN_WINDOW_CLOSED'
      },
      {
        name: 'UNDO when not checked in -> INVALID_TRANSITION',
        eventStatus: 'PUBLISHED',
        regStatus: 'ACTIVE',
        checkedInAt: null,
        action: 'UNDO',
        now: startAt,
        expectedOk: false,
        expectedCode: 'INVALID_TRANSITION'
      }
    ];

    for (const c of cases) {
      const res = checkCheckInEligibility(
        { status: c.eventStatus, startAt, endAt },
        { status: c.regStatus, checkedInAt: c.checkedInAt },
        c.action,
        c.now
      );
      expect(res.ok, c.name).toBe(c.expectedOk);
      if (!res.ok) {
        expect(res.code, c.name).toBe(c.expectedCode);
      }
    }
  });
});
