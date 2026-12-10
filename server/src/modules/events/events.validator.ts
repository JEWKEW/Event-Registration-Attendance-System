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

/** Minimum advance registration cutoff before startAt (BR-02 v1.1, CR #64: 15 minutes). */
export const MIN_REGISTRATION_CUTOFF_MS = 15 * 60 * 1000;

/**
 * Pure function validating event schedule ordering and future-start rules (BR-02 v1.1).
 * Boundary rules:
 * - registrationDeadline <= startAt - 15 minutes (deadline = start - 15m is valid, -14m59s or = start is invalid)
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

  // BR-02 (v1.1, CR #64): registrationDeadline <= startAt - 15 minutes
  if (start.getTime() - deadline.getTime() < MIN_REGISTRATION_CUTOFF_MS) {
    issues.push({
      field: 'registrationDeadline',
      issue: 'registrationDeadline must be at least 15 minutes before startAt'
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

export interface EventForPatchValidation {
  status: EventStatus | string;
  startAt: Date;
  endAt: Date;
  registrationDeadline: Date;
  capacity: number;
}

export interface EventPatchInput {
  startAt?: string | Date;
  endAt?: string | Date;
  registrationDeadline?: string | Date;
  capacity?: number;
}

export type PatchValidationResult =
  | { ok: true }
  | {
      ok: false;
      statusCode: 400 | 409;
      code: 'VALIDATION_ERROR' | 'INVALID_TRANSITION' | 'FIELD_LOCKED' | 'CAPACITY_BELOW_REGISTERED';
      message: string;
      details?: ValidationErrorDetail[];
    };

/**
 * Pure rule function for F-09 PATCH /api/events/:id (BR-01, BR-02, BR-11, BR-12, Hazard #3).
 */
export function validateEventPatch(
  event: EventForPatchValidation,
  patch: EventPatchInput,
  activeCount: number,
  now: Date
): PatchValidationResult {
  const effectiveStatus = deriveEffectiveStatus({ status: event.status, endAt: event.endAt }, now);
  const transition = assertTransition(event.status, effectiveStatus, 'EDIT');
  if (!transition.ok) {
    return {
      ok: false,
      statusCode: 409,
      code: 'INVALID_TRANSITION',
      message: transition.message
    };
  }

  const nextStart = patch.startAt !== undefined ? new Date(patch.startAt) : event.startAt;
  const nextEnd = patch.endAt !== undefined ? new Date(patch.endAt) : event.endAt;
  const nextDeadline =
    patch.registrationDeadline !== undefined
      ? new Date(patch.registrationDeadline)
      : event.registrationDeadline;
  const nextCapacity = patch.capacity !== undefined ? patch.capacity : event.capacity;

  const startChanged = nextStart.getTime() !== event.startAt.getTime();
  const endChanged = nextEnd.getTime() !== event.endAt.getTime();

  // BR-12 / Hazard #3: startAt & endAt are locked once >= 1 ACTIVE registration exists
  if (activeCount >= 1 && (startChanged || endChanged)) {
    return {
      ok: false,
      statusCode: 409,
      code: 'FIELD_LOCKED',
      message: 'startAt and endAt cannot be changed once students have active registrations.'
    };
  }

  // BR-01 capacity bounds
  if (!Number.isInteger(nextCapacity) || nextCapacity < 1 || nextCapacity > 1000) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Capacity validation failed',
      details: [{ field: 'capacity', issue: 'capacity must be between 1 and 1000' }]
    };
  }

  // BR-02 merged schedule ordering (+ future start if PUBLISHED and startAt changed)
  const scheduleIssues = validateSchedule(
    {
      startAt: nextStart,
      endAt: nextEnd,
      registrationDeadline: nextDeadline
    },
    now,
    { requireFutureStart: event.status === EventStatus.PUBLISHED && startChanged }
  );
  if (scheduleIssues.length > 0) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Schedule validation failed',
      details: scheduleIssues
    };
  }

  // BR-11 capacity cannot drop below active registration count
  if (nextCapacity < activeCount) {
    return {
      ok: false,
      statusCode: 409,
      code: 'CAPACITY_BELOW_REGISTERED',
      message: `Capacity cannot be less than the current active registrations (${activeCount}).`
    };
  }

  return { ok: true };
}
