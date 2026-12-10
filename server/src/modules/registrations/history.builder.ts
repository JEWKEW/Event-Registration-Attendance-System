import { EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';
import { deriveAttendanceStatus } from '../events/attendance.calculator.js';
import { deriveEffectiveStatus } from '../events/events.validator.js';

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
 * - Includes registrations where event has ended (now > event.endAt) OR registration
 *   status is CANCELLED / CANCELLED_BY_EVENT.
 * - Excludes upcoming ACTIVE registrations for non-ended PUBLISHED events.
 * - Orders by event.startAt DESC (most recent first).
 */
export function buildStudentHistory(
  rows: StudentHistoryRowInput[],
  now: Date
): StudentHistoryResponse {
  let attended = 0;
  let absent = 0;
  let cancelled = 0;

  const historicalRows: Array<{ startAtMs: number; item: StudentHistoryItem }> = [];

  for (const row of rows) {
    const isCancelled =
      row.status === RegistrationStatus.CANCELLED ||
      row.status === RegistrationStatus.CANCELLED_BY_EVENT;
    const hasEventEnded = now.getTime() > row.event.endAt.getTime();

    if (!isCancelled && !hasEventEnded) {
      // Upcoming ACTIVE registration stays in /me/registrations, not past history
      continue;
    }

    const derived = deriveAttendanceStatus(
      { status: row.status, checkedInAt: row.checkedInAt },
      { endAt: row.event.endAt },
      now
    );

    if (derived === 'REGISTERED') {
      continue;
    }

    const attendanceOutcome: StudentHistoryOutcome = derived;

    if (attendanceOutcome === 'ATTENDED') {
      attended += 1;
    } else if (attendanceOutcome === 'ABSENT') {
      absent += 1;
    } else {
      cancelled += 1;
    }

    const effectiveStatus = deriveEffectiveStatus(
      { status: row.event.status, end_at: row.event.endAt },
      now
    );

    historicalRows.push({
      startAtMs: row.event.startAt.getTime(),
      item: {
        registrationId: row.id,
        registrationStatus: row.status,
        attendanceOutcome,
        registeredAt: row.registeredAt.toISOString(),
        checkedInAt: row.checkedInAt?.toISOString() ?? null,
        cancelledAt: row.cancelledAt?.toISOString() ?? null,
        event: {
          id: row.event.id,
          title: row.event.title,
          category: row.event.category,
          location: row.event.location,
          startAt: row.event.startAt.toISOString(),
          endAt: row.event.endAt.toISOString(),
          effectiveStatus,
          cancelReason: row.event.cancelReason ?? null
        }
      }
    });
  }

  historicalRows.sort((a, b) => b.startAtMs - a.startAtMs);
  const history = historicalRows.map((entry) => entry.item);

  return {
    summary: {
      attended,
      absent,
      cancelled,
      total: history.length
    },
    history
  };
}
