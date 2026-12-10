import { EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';

export type StudentHistoryOutcome =
  | 'ATTENDED'
  | 'ABSENT'
  | 'CANCELLED'
  | 'CANCELLED_BY_EVENT';

export interface StudentHistoryRowInput {
  id: string;
  status: RegistrationStatus;
  registeredAt: Date;
  checkedInAt: Date | null;
  cancelledAt: Date | null;
  event: {
    id: string;
    title: string;
    category: EventCategory;
    location: string;
    startAt: Date;
    endAt: Date;
    status: EventStatus;
    cancelReason: string | null;
  };
}

export interface StudentHistoryItem {
  registrationId: string;
  registrationStatus: RegistrationStatus;
  attendanceOutcome: StudentHistoryOutcome;
  registeredAt: string;
  checkedInAt: string | null;
  cancelledAt: string | null;
  event: {
    id: string;
    title: string;
    category: EventCategory;
    location: string;
    startAt: string;
    endAt: string;
    effectiveStatus: string;
    cancelReason: string | null;
  };
}

export interface StudentHistoryResponse {
  summary: {
    attended: number;
    absent: number;
    cancelled: number;
    total: number;
  };
  history: StudentHistoryItem[];
}

/**
 * Builds a student's chronological attendance history across past and cancelled events
 * (F-16, FR-22, BR-08, BR-18).
 */
export function buildStudentHistory(
  _rows: StudentHistoryRowInput[],
  _now: Date
): StudentHistoryResponse {
  throw new Error('Not implemented: buildStudentHistory (TDD RED stub)');
}
