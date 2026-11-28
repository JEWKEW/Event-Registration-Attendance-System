import { EventStatus } from '@prisma/client';
import { ValidationErrorDetail } from '../../lib/errors.js';

export interface ScheduleInput {
  startAt: string | Date;
  endAt: string | Date;
  registrationDeadline: string | Date;
}

export interface ValidateScheduleOptions {
  requireFutureStart?: boolean;
}

export type EffectiveEventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED';
export type EventLifecycleAction = 'PUBLISH' | 'DELETE' | 'CANCEL' | 'EDIT';

export type TransitionCheckResult =
  | { ok: true }
  | { ok: false; code: 'INVALID_TRANSITION'; message: string };

/**
 * Pure function validating event schedule ordering and future-start rules (BR-02).
 * Boundary rules:
 * - registrationDeadline <= startAt (deadline = start is valid, deadline > start is invalid)
 * - startAt < endAt (end = start or end < start is invalid)
 * - startAt > now when requireFutureStart is true (default true; false for DRAFT save per F-08 AC-36)
 */
export function validateSchedule(
  schedule: ScheduleInput,
  now: Date,
  options: ValidateScheduleOptions = {}
): ValidationErrorDetail[] {
  const { requireFutureStart = true } = options;
  const issues: ValidationErrorDetail[] = [];

  const start = new Date(schedule.startAt);
  const end = new Date(schedule.endAt);
  const deadline = new Date(schedule.registrationDeadline);
  const nowTime = now.getTime();

  // BR-02: startAt must be in the future when creating a published event or publishing a draft
  if (requireFutureStart && start.getTime() <= nowTime) {
    issues.push({
      field: 'startAt',
      issue: 'startAt must be in the future'
    });
  }

  // BR-02: startAt < endAt
  if (end.getTime() <= start.getTime()) {
    issues.push({
      field: 'endAt',
      issue: 'endAt must be after startAt'
    });
  }

  // BR-02: registrationDeadline <= startAt
  if (deadline.getTime() > start.getTime()) {
    issues.push({
      field: 'registrationDeadline',
      issue: 'registrationDeadline must be before or equal to startAt'
    });
  }

  return issues;
}

/**
 * Derives effective event status from stored status and server clock (FR-23, DEC-03).
 * PUBLISHED becomes COMPLETED strictly when now > endAt (now === endAt stays PUBLISHED).
 */
export function deriveEffectiveStatus(
  event: { status: EventStatus | string; endAt?: Date | string; end_at?: Date | string },
  now: Date
): EffectiveEventStatus {
  const endSource = event.endAt ?? event.end_at;
  if (event.status === EventStatus.PUBLISHED && endSource !== undefined) {
    const endTime = new Date(endSource).getTime();
    if (now.getTime() > endTime) {
      return 'COMPLETED';
    }
  }
  return event.status as EffectiveEventStatus;
}

/**
 * Exhaustive lifecycle transition guard (BR-10, F-08 AC-41).
 * Allowed transitions:
 * - PUBLISH: DRAFT -> PUBLISHED
 * - DELETE:  DRAFT -> deleted
 * - CANCEL:  PUBLISHED (not COMPLETED) -> CANCELLED
 * - EDIT:    DRAFT or PUBLISHED (not COMPLETED, not CANCELLED)
 * No transition leaves CANCELLED or COMPLETED.
 */
export function assertTransition(
  currentStoredStatus: EventStatus | string,
  effectiveStatus: EffectiveEventStatus | string,
  action: EventLifecycleAction
): TransitionCheckResult {
  if (effectiveStatus === 'COMPLETED' || currentStoredStatus === EventStatus.CANCELLED) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot ${action.toLowerCase()} an event in ${effectiveStatus} state.`
    };
  }

  switch (action) {
    case 'PUBLISH':
      if (currentStoredStatus === EventStatus.DRAFT) {
        return { ok: true };
      }
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        message: 'Only DRAFT events can be published.'
      };

    case 'DELETE':
      if (currentStoredStatus === EventStatus.DRAFT) {
        return { ok: true };
      }
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        message: 'Only DRAFT events can be deleted.'
      };

    case 'CANCEL':
      if (currentStoredStatus === EventStatus.PUBLISHED && effectiveStatus === 'PUBLISHED') {
        return { ok: true };
      }
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        message: 'Only active PUBLISHED events can be cancelled.'
      };

    case 'EDIT':
      if (currentStoredStatus === EventStatus.DRAFT || effectiveStatus === 'PUBLISHED') {
        return { ok: true };
      }
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        message: `Cannot edit an event in ${effectiveStatus} state.`
      };
  }
}
