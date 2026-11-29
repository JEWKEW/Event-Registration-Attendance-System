import { describe, it, expect } from 'vitest';
import { EventStatus, RegistrationStatus } from '@prisma/client';
import {
  deriveAttendanceStatus,
  calculateAttendanceSummary
} from '../../src/modules/events/attendance.calculator.js';

describe('F-14 Attendance Summary & BR-18 Calculator (Unit)', () => {
  const endAt = new Date('2026-12-01T12:00:00.000Z');
  const beforeEnd = new Date('2026-12-01T11:59:59.000Z');
  const atEnd = new Date('2026-12-01T12:00:00.000Z');
  const afterEnd = new Date('2026-12-01T12:00:01.000Z');
  const checkedAt = new Date('2026-12-01T10:05:00.000Z');

  it('TEST-98a: (AC-77) deriveAttendanceStatus classifies ACTIVE/CANCELLED rows across endAt boundary (BR-18)', () => {
    expect(
      deriveAttendanceStatus({ status: RegistrationStatus.CANCELLED, checkedInAt: null }, { endAt }, afterEnd)
    ).toBe('CANCELLED');
    expect(
      deriveAttendanceStatus(
        { status: RegistrationStatus.CANCELLED_BY_EVENT, checkedInAt: null },
        { endAt },
        afterEnd
      )
    ).toBe('CANCELLED_BY_EVENT');
    expect(
      deriveAttendanceStatus({ status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt }, { endAt }, beforeEnd)
    ).toBe('ATTENDED');
    expect(
      deriveAttendanceStatus({ status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt }, { endAt }, afterEnd)
    ).toBe('ATTENDED');
    expect(
      deriveAttendanceStatus({ status: RegistrationStatus.ACTIVE, checkedInAt: null }, { endAt }, beforeEnd)
    ).toBe('REGISTERED');
    expect(
      deriveAttendanceStatus({ status: RegistrationStatus.ACTIVE, checkedInAt: null }, { endAt }, atEnd)
    ).toBe('REGISTERED');
    expect(
      deriveAttendanceStatus({ status: RegistrationStatus.ACTIVE, checkedInAt: null }, { endAt }, afterEnd)
    ).toBe('ABSENT');
  });

  it('TEST-98b: (AC-77) calculateAttendanceSummary excludes cancelled rows, rounds to 1 decimal, and returns N/A when denominator is 0 or before endAt', () => {
    // 1. Finalized mixed event (1 attended, 1 absent, 1 self-cancelled, 1 cancelled-by-event -> 50.0%)
    const mixed = calculateAttendanceSummary(
      { status: EventStatus.PUBLISHED, endAt, capacity: 30 },
      [
        { status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt },
        { status: RegistrationStatus.ACTIVE, checkedInAt: null },
        { status: RegistrationStatus.CANCELLED, checkedInAt: null },
        { status: RegistrationStatus.CANCELLED_BY_EVENT, checkedInAt: null }
      ],
      afterEnd
    );
    expect(mixed).toEqual({
      capacity: 30,
      activeRegistrations: 2,
      cancellations: { self: 1, byEvent: 1, total: 2 },
      checkedIn: 1,
      attended: 1,
      absent: 1,
      isFinalized: true,
      attendanceRate: 50,
      attendanceRateDisplay: '50.0%'
    });

    // 2. Finalized event with 0 ACTIVE rows (only cancelled) -> null / "N/A"
    const zeroDenom = calculateAttendanceSummary(
      { status: EventStatus.PUBLISHED, endAt, capacity: 10 },
      [
        { status: RegistrationStatus.CANCELLED, checkedInAt: null },
        { status: RegistrationStatus.CANCELLED_BY_EVENT, checkedInAt: null }
      ],
      afterEnd
    );
    expect(zeroDenom.isFinalized).toBe(true);
    expect(zeroDenom.activeRegistrations).toBe(0);
    expect(zeroDenom.attended).toBe(0);
    expect(zeroDenom.absent).toBe(0);
    expect(zeroDenom.attendanceRate).toBeNull();
    expect(zeroDenom.attendanceRateDisplay).toBe('N/A');

    // 3. Finalized 100%, 0%, and 1/3 rounding (33.3%)
    const full = calculateAttendanceSummary(
      { status: EventStatus.PUBLISHED, endAt, capacity: 10 },
      [
        { status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt },
        { status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt }
      ],
      afterEnd
    );
    expect(full.attendanceRate).toBe(100);
    expect(full.attendanceRateDisplay).toBe('100.0%');

    const none = calculateAttendanceSummary(
      { status: EventStatus.PUBLISHED, endAt, capacity: 10 },
      [
        { status: RegistrationStatus.ACTIVE, checkedInAt: null },
        { status: RegistrationStatus.ACTIVE, checkedInAt: null }
      ],
      afterEnd
    );
    expect(none.attendanceRate).toBe(0);
    expect(none.attendanceRateDisplay).toBe('0.0%');

    const oneThird = calculateAttendanceSummary(
      { status: EventStatus.PUBLISHED, endAt, capacity: 10 },
      [
        { status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt },
        { status: RegistrationStatus.ACTIVE, checkedInAt: null },
        { status: RegistrationStatus.ACTIVE, checkedInAt: null }
      ],
      afterEnd
    );
    expect(oneThird.attendanceRate).toBe(33.3);
    expect(oneThird.attendanceRateDisplay).toBe('33.3%');

    // 4. Before / at endAt (not finalized): live checkedIn reported, absent = 0, rate = null / "N/A"
    const inProgress = calculateAttendanceSummary(
      { status: EventStatus.PUBLISHED, endAt, capacity: 20 },
      [
        { status: RegistrationStatus.ACTIVE, checkedInAt: checkedAt },
        { status: RegistrationStatus.ACTIVE, checkedInAt: null }
      ],
      atEnd
    );
    expect(inProgress.isFinalized).toBe(false);
    expect(inProgress.checkedIn).toBe(1);
    expect(inProgress.attended).toBe(1);
    expect(inProgress.absent).toBe(0);
    expect(inProgress.attendanceRate).toBeNull();
    expect(inProgress.attendanceRateDisplay).toBe('N/A');

    // 5. CANCELLED event after endAt is never finalized
    const cancelledEvent = calculateAttendanceSummary(
      { status: EventStatus.CANCELLED, endAt, capacity: 20 },
      [{ status: RegistrationStatus.CANCELLED_BY_EVENT, checkedInAt: null }],
      afterEnd
    );
    expect(cancelledEvent.isFinalized).toBe(false);
    expect(cancelledEvent.absent).toBe(0);
    expect(cancelledEvent.attendanceRate).toBeNull();
    expect(cancelledEvent.attendanceRateDisplay).toBe('N/A');
  });
});
