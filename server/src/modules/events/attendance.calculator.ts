import { EventStatus, RegistrationStatus } from '@prisma/client';

export type DerivedAttendanceStatus =
  | 'ATTENDED'
  | 'ABSENT'
  | 'REGISTERED'
  | 'CANCELLED'
  | 'CANCELLED_BY_EVENT';

export interface AttendanceRegistrationInput {
  status: RegistrationStatus;
  checkedInAt: Date | null;
}

export interface AttendanceEventInput {
  status: EventStatus;
  endAt: Date;
  capacity: number;
}

export interface AttendanceSummary {
  capacity: number;
  activeRegistrations: number;
  cancellations: {
    self: number;
    byEvent: number;
    total: number;
  };
  checkedIn: number;
  attended: number;
  absent: number;
  isFinalized: boolean;
  attendanceRate: number | null;
  attendanceRateDisplay: string;
}

/**
 * Derives a single registration's attendance status per BR-18:
 * - CANCELLED / CANCELLED_BY_EVENT remain cancelled (excluded from attendance rate denominator)
 * - ACTIVE with checkedInAt !== null -> ATTENDED
 * - ACTIVE with checkedInAt === null and now > event.endAt -> ABSENT
 * - ACTIVE with checkedInAt === null and now <= event.endAt -> REGISTERED
 */
export function deriveAttendanceStatus(
  registration: AttendanceRegistrationInput,
  event: Pick<AttendanceEventInput, 'endAt'>,
  now: Date
): DerivedAttendanceStatus {
  if (registration.status === RegistrationStatus.CANCELLED) {
    return 'CANCELLED';
  }
  if (registration.status === RegistrationStatus.CANCELLED_BY_EVENT) {
    return 'CANCELLED_BY_EVENT';
  }
  if (registration.checkedInAt !== null) {
    return 'ATTENDED';
  }
  if (now.getTime() > event.endAt.getTime()) {
    return 'ABSENT';
  }
  return 'REGISTERED';
}

/**
 * Calculates per-event attendance summary per F-14 & BR-18.
 * - Finalized only when event.status === 'PUBLISHED' && now > event.endAt.
 * - Cancelled registrations are always excluded from the attendance-rate denominator.
 * - Returns attendanceRate: null / attendanceRateDisplay: "N/A" when not finalized or denominator is 0.
 */
export function calculateAttendanceSummary(
  event: AttendanceEventInput,
  registrations: AttendanceRegistrationInput[],
  now: Date
): AttendanceSummary {
  const isFinalized =
    event.status === EventStatus.PUBLISHED && now.getTime() > event.endAt.getTime();

  let activeRegistrations = 0;
  let selfCancelled = 0;
  let cancelledByEvent = 0;
  let checkedIn = 0;
  let uncheckedActive = 0;

  for (const reg of registrations) {
    if (reg.status === RegistrationStatus.CANCELLED) {
      selfCancelled += 1;
    } else if (reg.status === RegistrationStatus.CANCELLED_BY_EVENT) {
      cancelledByEvent += 1;
    } else if (reg.status === RegistrationStatus.ACTIVE) {
      activeRegistrations += 1;
      if (reg.checkedInAt !== null) {
        checkedIn += 1;
      } else {
        uncheckedActive += 1;
      }
    }
  }

  const attended = checkedIn;
  const absent = isFinalized ? uncheckedActive : 0;
  const denominator = isFinalized ? attended + absent : 0;

  let attendanceRate: number | null = null;
  let attendanceRateDisplay = 'N/A';

  if (isFinalized && denominator > 0) {
    attendanceRate = Number(((attended / denominator) * 100).toFixed(1));
    attendanceRateDisplay = `${attendanceRate.toFixed(1)}%`;
  }

  return {
    capacity: event.capacity,
    activeRegistrations,
    cancellations: {
      self: selfCancelled,
      byEvent: cancelledByEvent,
      total: selfCancelled + cancelledByEvent
    },
    checkedIn,
    attended,
    absent,
    isFinalized,
    attendanceRate,
    attendanceRateDisplay
  };
}

export interface DashboardEventInput {
  id: string;
  title: string;
  status: EventStatus;
  startAt: Date;
  endAt: Date;
  capacity: number;
  registrations: AttendanceRegistrationInput[];
}

export interface OrganizerDashboardSummary {
  eventsByStatus: {
    draft: number;
    published: number;
    completed: number;
    cancelled: number;
    total: number;
  };
  registrations: {
    active: number;
    cancelled: number;
  };
  attendance: {
    completedEventsCount: number;
    attended: number;
    absent: number;
    overallAttendanceRate: number | null;
    overallAttendanceRateDisplay: string;
  };
  recentEvents: Array<{
    id: string;
    title: string;
    effectiveStatus: string;
    startAt: string;
    activeCount: number;
    attendanceRateDisplay: string;
  }>;
}

/**
 * Aggregates cross-event status counts, registration totals, and pooled BR-18
 * attendance rate for an organizer's own events (F-15, FR-21, BR-18).
 */
export function buildOrganizerDashboard(
  _events: DashboardEventInput[],
  _now: Date
): OrganizerDashboardSummary {
  throw new Error('Not implemented: buildOrganizerDashboard (TDD RED stub)');
}
