import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/clock.js';
import { isValidUuid } from '../events/events.service.js';
import { deriveEffectiveStatus } from '../events/events.validator.js';
import { RegistrationStatus, EventStatus, Prisma } from '@prisma/client';
import {
  checkCancellationEligibility,
  checkCheckInEligibility,
  checkRegistrationEligibility
} from './registrations.validator.js';
import { buildStudentHistory } from './history.builder.js';

export function formatRegistrationDto(
  reg: {
    id: string;
    status: RegistrationStatus;
    registered_at: Date;
    cancelled_at?: Date | null;
    checked_in_at?: Date | null;
    event: {
      id: string;
      title: string;
      start_at: Date;
      end_at: Date;
      registration_deadline?: Date;
      location: string;
      status: EventStatus;
      cancel_reason?: string | null;
    };
  },
  now: Date
) {
  const event = reg.event;
  const effectiveStatus = deriveEffectiveStatus(event, now);

  return {
    id: reg.id,
    status: reg.status,
    registeredAt: reg.registered_at.toISOString(),
    cancelledAt: reg.cancelled_at?.toISOString() ?? null,
    checkedInAt: reg.checked_in_at?.toISOString() ?? null,
    event: {
      id: event.id,
      title: event.title,
      startAt: event.start_at.toISOString(),
      endAt: event.end_at.toISOString(),
      ...(event.registration_deadline
        ? { registrationDeadline: event.registration_deadline.toISOString() }
        : {}),
      location: event.location,
      effectiveStatus,
      cancelReason: event.cancel_reason ?? null
    }
  };
}

export class RegistrationsService {
  async getMyRegistrations(studentId: string) {
    const registrations = await prisma.registration.findMany({
      where: {
        student_id: studentId
      },
      include: {
        event: true
      },
      orderBy: {
        event: {
          start_at: 'asc'
        }
      }
    });

    const now = clock.now();
    return registrations.map((r) => formatRegistrationDto(r, now));
  }

  /**
   * Student attendance history across ended and cancelled registrations (F-16, FR-22, BR-08, BR-18).
   * Strictly scoped to registrations.student_id = authenticated student.
   */
  async getStudentHistory(studentId: string) {
    const registrations = await prisma.registration.findMany({
      where: {
        student_id: studentId
      },
      select: {
        id: true,
        status: true,
        registered_at: true,
        checked_in_at: true,
        cancelled_at: true,
        event: {
          select: {
            id: true,
            title: true,
            category: true,
            location: true,
            start_at: true,
            end_at: true,
            status: true,
            cancel_reason: true
          }
        }
      },
      orderBy: {
        event: {
          start_at: 'desc'
        }
      }
    });

    const now = clock.now();
    return buildStudentHistory(
      registrations.map((r) => ({
        id: r.id,
        status: r.status,
        registeredAt: r.registered_at,
        checkedInAt: r.checked_in_at,
        cancelledAt: r.cancelled_at,
        event: {
          id: r.event.id,
          title: r.event.title,
          category: r.event.category,
          location: r.event.location,
          startAt: r.event.start_at,
          endAt: r.event.end_at,
          status: r.event.status,
          cancelReason: r.event.cancel_reason
        }
      })),
      now
    );
  }

  /**
   * Scoped registration query (DEC-14):
   * Accessing another student's registration returns 404 NOT_FOUND to prevent data discovery.
   */
  async getRegistrationById(id: string, studentId: string) {
    if (!isValidUuid(id)) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    const registration = await prisma.registration.findFirst({
      where: {
        id,
        student_id: studentId
      },
      include: {
        event: true
      }
    });

    if (!registration) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    const now = clock.now();
    return formatRegistrationDto(registration, now);
  }

  /**
   * Registers a student for an event using a single serializable transaction (DEC-06).
   * Enforces rules BR-03, BR-04, BR-05, BR-15, and last-seat / same-student race safety.
   */
  async registerForEvent(eventId: string, studentId: string) {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    try {
      return await prisma.$transaction(async (tx) => {
        // Serialise competitors on the same event row using SELECT ... FOR UPDATE (DEC-06)
        const events = await tx.$queryRaw<
          Array<{
            id: string;
            status: string;
            start_at: Date;
            end_at: Date;
            registration_deadline: Date;
            capacity: number;
          }>
        >`SELECT id, status, start_at, end_at, registration_deadline, capacity FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;

        if (events.length === 0) {
          throw new AppError(404, 'NOT_FOUND', 'Event not found.');
        }

        const event = events[0];

        // BR-09 / F-06 v1.1 (Hazard #1): DRAFT events are invisible to students -> 404 NOT_FOUND
        if (event.status === EventStatus.DRAFT) {
          throw new AppError(404, 'NOT_FOUND', 'Event not found.');
        }

        // Active registrations count in transaction
        const activeCount = await tx.registration.count({
          where: {
            event_id: eventId,
            status: RegistrationStatus.ACTIVE
          }
        });

        // Check if caller already has active registration
        const existing = await tx.registration.findFirst({
          where: {
            event_id: eventId,
            student_id: studentId,
            status: RegistrationStatus.ACTIVE
          }
        });

        const decision = checkRegistrationEligibility(
          {
            status: event.status,
            startAt: event.start_at,
            endAt: event.end_at,
            registrationDeadline: event.registration_deadline,
            capacity: event.capacity
          },
          activeCount,
          Boolean(existing),
          clock.now()
        );

        if (!decision.ok) {
          throw new AppError(409, decision.code, decision.message);
        }

        const now = clock.now();
        const created = await tx.registration.create({
          data: {
            event_id: eventId,
            student_id: studentId,
            status: RegistrationStatus.ACTIVE,
            registered_at: now
          }
        });

        const newActiveCount = activeCount + 1;
        const remainingSeats = Math.max(0, event.capacity - newActiveCount);

        return {
          registration: {
            id: created.id,
            eventId: created.event_id,
            status: created.status,
            registeredAt: created.registered_at.toISOString()
          },
          event: {
            id: event.id,
            capacity: event.capacity,
            activeCount: newActiveCount,
            remainingSeats
          }
        };
      });
    } catch (err: any) {
      if (
        (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') ||
        err?.code === 'P2002'
      ) {
        // Unique violation on uq_active_registration partial index (same student race) -> 409
        throw new AppError(409, 'ALREADY_REGISTERED', 'You are already registered for this event.');
      }
      throw err;
    }
  }

  /**
   * Student self-cancels their own ACTIVE registration before deadline (F-11, BR-14).
   * Locks the event row FOR UPDATE to serialise seat release against concurrent registrations.
   */
  async cancelRegistration(registrationId: string, studentId: string) {
    if (!isValidUuid(registrationId)) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    return prisma.$transaction(async (tx) => {
      const initial = await tx.registration.findFirst({
        where: {
          id: registrationId,
          student_id: studentId
        },
        select: { id: true, event_id: true }
      });

      if (!initial) {
        throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
      }

      // Lock parent event row to serialise seat release with competing register calls
      const events = await tx.$queryRaw<
        Array<{
          id: string;
          registration_deadline: Date;
          capacity: number;
        }>
      >`SELECT id, registration_deadline, capacity FROM events WHERE id = ${initial.event_id}::uuid FOR UPDATE`;

      if (events.length === 0) {
        throw new AppError(404, 'NOT_FOUND', 'Event not found.');
      }
      const event = events[0];

      // Re-read registration under lock for concurrency safety
      const current = await tx.registration.findUnique({
        where: { id: registrationId }
      });
      if (!current || current.student_id !== studentId) {
        throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
      }

      const now = clock.now();
      const decision = checkCancellationEligibility(
        { status: current.status, checkedInAt: current.checked_in_at },
        { registrationDeadline: event.registration_deadline },
        now
      );

      if (!decision.ok) {
        throw new AppError(409, decision.code, decision.message);
      }

      const updated = await tx.registration.update({
        where: { id: registrationId },
        data: {
          status: RegistrationStatus.CANCELLED,
          cancelled_at: now
        }
      });

      const activeCount = await tx.registration.count({
        where: {
          event_id: event.id,
          status: RegistrationStatus.ACTIVE
        }
      });
      const remainingSeats = Math.max(0, event.capacity - activeCount);

      return {
        registration: {
          id: updated.id,
          eventId: updated.event_id,
          status: updated.status,
          registeredAt: updated.registered_at.toISOString(),
          cancelledAt: updated.cancelled_at?.toISOString() ?? null
        },
        event: {
          id: event.id,
          capacity: event.capacity,
          activeCount,
          remainingSeats
        }
      };
    });
  }

  /**
   * Organizer checks in an ACTIVE registration within the check-in window (F-13, BR-07, BR-16).
   * Uses conditional update (checked_in_at IS NULL) so concurrent check-ins succeed at most once.
   */
  async checkInRegistration(registrationId: string, organizerId: string) {
    if (!isValidUuid(registrationId)) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    const existing = await prisma.registration.findUnique({
      where: { id: registrationId },
      include: { event: true }
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    if (existing.event.organizer_id !== organizerId) {
      throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own the event for this registration.');
    }

    const now = clock.now();
    const decision = checkCheckInEligibility(
      {
        status: existing.event.status,
        startAt: existing.event.start_at,
        endAt: existing.event.end_at
      },
      {
        status: existing.status,
        checkedInAt: existing.checked_in_at
      },
      'CHECK_IN',
      now
    );

    if (!decision.ok) {
      throw new AppError(409, decision.code, decision.message);
    }

    const result = await prisma.registration.updateMany({
      where: {
        id: registrationId,
        status: RegistrationStatus.ACTIVE,
        checked_in_at: null
      },
      data: {
        checked_in_at: now,
        checked_in_by: organizerId
      }
    });

    if (result.count === 0) {
      throw new AppError(409, 'ALREADY_CHECKED_IN', 'This registration is already checked in.');
    }

    return {
      registration: {
        id: existing.id,
        eventId: existing.event_id,
        studentId: existing.student_id,
        status: existing.status,
        checkedInAt: now.toISOString(),
        checkedInBy: organizerId
      }
    };
  }

  /**
   * Organizer undoes a check-in within the check-in window (F-13, BR-07, BR-17).
   */
  async undoCheckInRegistration(registrationId: string, organizerId: string) {
    if (!isValidUuid(registrationId)) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    const existing = await prisma.registration.findUnique({
      where: { id: registrationId },
      include: { event: true }
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
    }

    if (existing.event.organizer_id !== organizerId) {
      throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own the event for this registration.');
    }

    const now = clock.now();
    const decision = checkCheckInEligibility(
      {
        status: existing.event.status,
        startAt: existing.event.start_at,
        endAt: existing.event.end_at
      },
      {
        status: existing.status,
        checkedInAt: existing.checked_in_at
      },
      'UNDO',
      now
    );

    if (!decision.ok) {
      throw new AppError(409, decision.code, decision.message);
    }

    const result = await prisma.registration.updateMany({
      where: {
        id: registrationId,
        status: RegistrationStatus.ACTIVE,
        checked_in_at: { not: null }
      },
      data: {
        checked_in_at: null,
        checked_in_by: null
      }
    });

    if (result.count === 0) {
      throw new AppError(409, 'INVALID_TRANSITION', 'This registration is not currently checked in.');
    }

    return {
      registration: {
        id: existing.id,
        eventId: existing.event_id,
        studentId: existing.student_id,
        status: existing.status,
        checkedInAt: null,
        checkedInBy: null
      }
    };
  }
}

export const registrationsService = new RegistrationsService();
