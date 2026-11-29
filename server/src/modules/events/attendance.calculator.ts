import type { EventStatus, RegistrationStatus } from '@prisma/client';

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

export function deriveAttendanceStatus(
  _registration: AttendanceRegistrationInput,
  _event: Pick<AttendanceEventInput, 'endAt'>,
  _now: Date
): DerivedAttendanceStatus {
  throw new Error('NOT_IMPLEMENTED');
}

export function calculateAttendanceSummary(
  _event: AttendanceEventInput,
  _registrations: AttendanceRegistrationInput[],
  _now: Date
): AttendanceSummary {
  throw new Error('NOT_IMPLEMENTED');
}
