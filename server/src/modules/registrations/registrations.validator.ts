export type RegistrationDecision =
  | { ok: true }
  | {
      ok: false;
      code: 'EVENT_NOT_OPEN' | 'REGISTRATION_CLOSED' | 'ALREADY_REGISTERED' | 'EVENT_FULL';
      message: string;
    };

export interface EventForEligibility {
  status: string;
  startAt: Date;
  endAt: Date;
  registrationDeadline: Date;
  capacity: number;
}

/**
 * Pure rule function for registration eligibility (BR-03, BR-04, BR-05).
 * Order of evaluation:
 * 1. event.status != PUBLISHED or now > endAt -> EVENT_NOT_OPEN
 * 2. now > registrationDeadline -> REGISTRATION_CLOSED (inclusive deadline)
 * 3. alreadyRegistered -> ALREADY_REGISTERED (checked before EVENT_FULL)
 * 4. activeCount >= capacity -> EVENT_FULL
 * otherwise -> OK
 */
export function checkRegistrationEligibility(
  event: EventForEligibility,
  activeCount: number,
  alreadyRegistered: boolean,
  now: Date
): RegistrationDecision {
  // 1. Status != PUBLISHED or now > endAt
  if (event.status !== 'PUBLISHED' || now.getTime() > event.endAt.getTime()) {
    return {
      ok: false,
      code: 'EVENT_NOT_OPEN',
      message: 'Event is not open for registration.'
    };
  }

  // 2. now > registrationDeadline (inclusive deadline: now <= deadline is accepted)
  if (now.getTime() > event.registrationDeadline.getTime()) {
    return {
      ok: false,
      code: 'REGISTRATION_CLOSED',
      message: 'Registration is closed for this event.'
    };
  }

  // 3. alreadyRegistered (BR-05) - checked before full
  if (alreadyRegistered) {
    return {
      ok: false,
      code: 'ALREADY_REGISTERED',
      message: 'You are already registered for this event.'
    };
  }

  // 4. activeCount >= capacity (BR-04)
  if (activeCount >= event.capacity) {
    return {
      ok: false,
      code: 'EVENT_FULL',
      message: 'This event is full.'
    };
  }

  return { ok: true };
}

export type CancellationDecision =
  | { ok: true }
  | {
      ok: false;
      code: 'INVALID_TRANSITION' | 'ALREADY_CHECKED_IN' | 'CANCELLATION_CLOSED';
      message: string;
    };

/**
 * Pure rule function for student self-cancellation eligibility (F-11, BR-14, Hazard #4).
 * Order of evaluation (first failure wins):
 * 1. registration.status != ACTIVE -> INVALID_TRANSITION
 * 2. registration.checkedInAt != null -> ALREADY_CHECKED_IN
 * 3. now > event.registrationDeadline -> CANCELLATION_CLOSED (inclusive at deadline)
 * otherwise -> OK
 */
export function checkCancellationEligibility(
  registration: { status: string; checkedInAt: Date | null },
  event: { registrationDeadline: Date },
  now: Date
): CancellationDecision {
  if (registration.status !== 'ACTIVE') {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: 'Only active registrations can be cancelled.'
    };
  }

  if (registration.checkedInAt !== null) {
    return {
      ok: false,
      code: 'ALREADY_CHECKED_IN',
      message: 'You have already been checked in and cannot cancel.'
    };
  }

  if (now.getTime() > event.registrationDeadline.getTime()) {
    return {
      ok: false,
      code: 'CANCELLATION_CLOSED',
      message: 'Cancellation deadline has passed.'
    };
  }

  return { ok: true };
}

export type CheckInAction = 'CHECK_IN' | 'UNDO';
export type CheckInDecision =
  | { ok: true }
  | {
      ok: false;
      code: 'EVENT_NOT_OPEN' | 'INVALID_TRANSITION' | 'CHECKIN_WINDOW_CLOSED' | 'ALREADY_CHECKED_IN';
      message: string;
    };

/**
 * Pure rule function for organizer check-in & undo eligibility (F-13, BR-16, BR-17, Hazard #5).
 * Order of evaluation (first failure wins):
 * 1. event.status !== 'PUBLISHED' -> EVENT_NOT_OPEN
 * 2. registration.status !== 'ACTIVE' -> INVALID_TRANSITION
 * 3. now < startAt - 60 min || now > endAt -> CHECKIN_WINDOW_CLOSED (inclusive boundaries)
 * 4. action === 'CHECK_IN' && checkedInAt !== null -> ALREADY_CHECKED_IN
 * 5. action === 'UNDO' && checkedInAt === null -> INVALID_TRANSITION
 */
export function checkCheckInEligibility(
  event: { status: string; startAt: Date; endAt: Date },
  registration: { status: string; checkedInAt: Date | null },
  action: CheckInAction,
  now: Date
): CheckInDecision {
  if (event.status !== 'PUBLISHED') {
    return {
      ok: false,
      code: 'EVENT_NOT_OPEN',
      message: 'Check-in is only allowed for published events.'
    };
  }

  if (registration.status !== 'ACTIVE') {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: 'Check-in is only allowed for active registrations.'
    };
  }

  const windowStartMs = event.startAt.getTime() - 60 * 60 * 1000;
  const windowEndMs = event.endAt.getTime();
  const nowMs = now.getTime();

  if (nowMs < windowStartMs || nowMs > windowEndMs) {
    return {
      ok: false,
      code: 'CHECKIN_WINDOW_CLOSED',
      message: 'Check-in is only available from 60 minutes before event start until event end.'
    };
  }

  if (action === 'CHECK_IN' && registration.checkedInAt !== null) {
    return {
      ok: false,
      code: 'ALREADY_CHECKED_IN',
      message: 'This registration is already checked in.'
    };
  }

  if (action === 'UNDO' && registration.checkedInAt === null) {
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: 'This registration is not currently checked in.'
    };
  }

  return { ok: true };
}
