import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/clock.js';
import { CreateEventInput } from './events.schemas.js';
import {
  assertTransition,
  deriveEffectiveStatus,
  validateSchedule
} from './events.validator.js';
import { EventStatus, RegistrationStatus, UserRole } from '@prisma/client';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

export class EventsService {
  async getUpcomingEvents() {
    const now = clock.now();

    const events = await prisma.event.findMany({
      where: {
        status: EventStatus.PUBLISHED,
        end_at: {
          gt: now
        }
      },
      include: {
        organizer: {
          select: { display_name: true }
        },
        registrations: {
          where: {
            status: RegistrationStatus.ACTIVE
          },
          select: { id: true }
        }
      },
      orderBy: { start_at: 'asc' }
    });

    return events.map((event) => {
      const activeCount = event.registrations.length;
      const remainingSeats = Math.max(0, event.capacity - activeCount);
      const effectiveStatus = deriveEffectiveStatus(event, now);
      const registrationOpen =
        effectiveStatus === 'PUBLISHED' &&
        now.getTime() <= event.registration_deadline.getTime() &&
        remainingSeats > 0;

      return {
        id: event.id,
        title: event.title,
        category: event.category,
        location: event.location,
        startAt: event.start_at.toISOString(),
        endAt: event.end_at.toISOString(),
        registrationDeadline: event.registration_deadline.toISOString(),
        capacity: event.capacity,
        activeCount,
        remainingSeats,
        registrationOpen,
        organizerName: event.organizer.display_name
      };
    });
  }

  async getEventById(id: string, user?: { id: string; role: string }) {
    if (!isValidUuid(id)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    const now = clock.now();

    const event = await prisma.event.findUnique({
      where: { id },
      include: {
        organizer: {
          select: { display_name: true }
        },
        registrations: {
          where: {
            status: RegistrationStatus.ACTIVE
          },
          select: { id: true, student_id: true, status: true, registered_at: true }
        }
      }
    });

    if (!event) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    // BR-09: DRAFT events are visible ONLY to their owning organizer (404 to everyone else)
    if (event.status === EventStatus.DRAFT) {
      const isOwner = user && user.role === UserRole.ORGANIZER && event.organizer_id === user.id;
      if (!isOwner) {
        throw new AppError(404, 'NOT_FOUND', 'Event not found.');
      }
    }

    const activeCount = event.registrations.length;
    const remainingSeats = Math.max(0, event.capacity - activeCount);
    const effectiveStatus = deriveEffectiveStatus(event, now);
    const registrationOpen =
      effectiveStatus === 'PUBLISHED' &&
      now.getTime() <= event.registration_deadline.getTime() &&
      remainingSeats > 0;

    let myRegistration = null;
    if (user && user.role === UserRole.STUDENT) {
      const studentReg = event.registrations.find((r) => r.student_id === user.id);
      if (studentReg) {
        myRegistration = {
          id: studentReg.id,
          status: studentReg.status,
          registeredAt: studentReg.registered_at.toISOString()
        };
      }
    }

    return {
      event: {
        id: event.id,
        title: event.title,
        description: event.description,
        category: event.category,
        location: event.location,
        startAt: event.start_at.toISOString(),
        endAt: event.end_at.toISOString(),
        registrationDeadline: event.registration_deadline.toISOString(),
        capacity: event.capacity,
        status: event.status,
        effectiveStatus,
        publishedAt: event.published_at?.toISOString() || null,
        cancelReason: event.cancel_reason,
        cancelledAt: event.cancelled_at?.toISOString() || null,
        activeCount,
        remainingSeats,
        registrationOpen,
        organizerName: event.organizer.display_name
      },
      myRegistration
    };
  }

  async createEvent(organizerId: string, data: CreateEventInput) {
    const now = clock.now();
    const shouldPublish = data.publish !== false;

    // BR-02 Schedule validation (past startAt allowed when saving DRAFT per F-08 AC-36)
    const scheduleIssues = validateSchedule(
      {
        startAt: data.startAt,
        endAt: data.endAt,
        registrationDeadline: data.registrationDeadline
      },
      now,
      { requireFutureStart: shouldPublish }
    );

    if (scheduleIssues.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Schedule validation failed', scheduleIssues);
    }

    const created = await prisma.event.create({
      data: {
        organizer_id: organizerId,
        title: data.title,
        description: data.description || '',
        category: data.category,
        location: data.location,
        start_at: new Date(data.startAt),
        end_at: new Date(data.endAt),
        registration_deadline: new Date(data.registrationDeadline),
        capacity: data.capacity,
        status: shouldPublish ? EventStatus.PUBLISHED : EventStatus.DRAFT,
        published_at: shouldPublish ? now : null
      }
    });

    const effectiveStatus = deriveEffectiveStatus(created, now);
    const registrationOpen =
      effectiveStatus === 'PUBLISHED' &&
      now.getTime() <= created.registration_deadline.getTime() &&
      created.capacity > 0;

    return {
      id: created.id,
      organizerId: created.organizer_id,
      title: created.title,
      description: created.description,
      category: created.category,
      location: created.location,
      startAt: created.start_at.toISOString(),
      endAt: created.end_at.toISOString(),
      registrationDeadline: created.registration_deadline.toISOString(),
      capacity: created.capacity,
      status: created.status,
      effectiveStatus,
      publishedAt: created.published_at?.toISOString() || null,
      activeCount: 0,
      remainingSeats: created.capacity,
      registrationOpen
    };
  }

  /**
   * Transitions an organizer's own DRAFT event to PUBLISHED (F-08, BR-02, BR-10).
   */
  async publishEvent(eventId: string, organizerId: string) {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    const now = clock.now();
    const event = await prisma.event.findUnique({ where: { id: eventId } });
    if (!event) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    if (event.organizer_id !== organizerId) {
      throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own this event.');
    }

    const effectiveStatus = deriveEffectiveStatus(event, now);
    const transition = assertTransition(event.status, effectiveStatus, 'PUBLISH');
    if (!transition.ok) {
      throw new AppError(409, transition.code, transition.message);
    }

    // Re-check BR-02 including startAt > now at publish time
    const scheduleIssues = validateSchedule(
      {
        startAt: event.start_at,
        endAt: event.end_at,
        registrationDeadline: event.registration_deadline
      },
      now,
      { requireFutureStart: true }
    );
    if (scheduleIssues.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Schedule validation failed', scheduleIssues);
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        status: EventStatus.PUBLISHED,
        published_at: now,
        updated_at: now
      }
    });

    const newEffectiveStatus = deriveEffectiveStatus(updated, now);
    return {
      id: updated.id,
      organizerId: updated.organizer_id,
      title: updated.title,
      description: updated.description,
      category: updated.category,
      location: updated.location,
      startAt: updated.start_at.toISOString(),
      endAt: updated.end_at.toISOString(),
      registrationDeadline: updated.registration_deadline.toISOString(),
      capacity: updated.capacity,
      status: updated.status,
      effectiveStatus: newEffectiveStatus,
      publishedAt: updated.published_at?.toISOString() || null,
      activeCount: 0,
      remainingSeats: updated.capacity,
      registrationOpen:
        newEffectiveStatus === 'PUBLISHED' &&
        now.getTime() <= updated.registration_deadline.getTime() &&
        updated.capacity > 0
    };
  }

  /**
   * Deletes an organizer's own DRAFT event (F-08, BR-10).
   */
  async deleteEvent(eventId: string, organizerId: string): Promise<void> {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    const now = clock.now();
    const event = await prisma.event.findUnique({ where: { id: eventId } });
    if (!event) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    if (event.organizer_id !== organizerId) {
      throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own this event.');
    }

    const effectiveStatus = deriveEffectiveStatus(event, now);
    const transition = assertTransition(event.status, effectiveStatus, 'DELETE');
    if (!transition.ok) {
      throw new AppError(409, transition.code, transition.message);
    }

    await prisma.event.delete({ where: { id: eventId } });
  }

  async getOrganizerEvents(organizerId: string) {
    const now = clock.now();

    const events = await prisma.event.findMany({
      where: { organizer_id: organizerId },
      include: {
        registrations: {
          where: { status: RegistrationStatus.ACTIVE },
          select: { id: true }
        }
      },
      orderBy: { start_at: 'asc' }
    });

    return events.map((event) => {
      const activeCount = event.registrations.length;
      const remainingSeats = Math.max(0, event.capacity - activeCount);
      const effectiveStatus = deriveEffectiveStatus(event, now);

      return {
        id: event.id,
        organizerId: event.organizer_id,
        title: event.title,
        description: event.description,
        category: event.category,
        location: event.location,
        startAt: event.start_at.toISOString(),
        endAt: event.end_at.toISOString(),
        registrationDeadline: event.registration_deadline.toISOString(),
        capacity: event.capacity,
        status: event.status,
        effectiveStatus,
        publishedAt: event.published_at?.toISOString() || null,
        activeCount,
        remainingSeats
      };
    });
  }

  async getEventRoster(eventId: string, organizerId: string) {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    const now = clock.now();
    const event = await prisma.event.findUnique({
      where: { id: eventId }
    });

    if (!event) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    // Ownership check (BR-07)
    if (event.organizer_id !== organizerId) {
      throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own this event.');
    }

    const registrations = await prisma.registration.findMany({
      where: {
        event_id: eventId,
        status: RegistrationStatus.ACTIVE
      },
      include: {
        student: {
          select: {
            id: true,
            display_name: true,
            student_no: true,
            email: true
          }
        }
      },
      orderBy: { registered_at: 'asc' }
    });

    const effectiveStatus = deriveEffectiveStatus(event, now);

    return {
      event: {
        id: event.id,
        title: event.title,
        capacity: event.capacity,
        activeCount: registrations.length,
        status: event.status,
        effectiveStatus,
        startAt: event.start_at.toISOString(),
        endAt: event.end_at.toISOString(),
        cancelReason: event.cancel_reason
      },
      registrations: registrations.map((r) => ({
        id: r.id,
        status: r.status,
        registeredAt: r.registered_at.toISOString(),
        checkedInAt: r.checked_in_at?.toISOString() ?? null,
        student: {
          id: r.student.id,
          displayName: r.student.display_name,
          studentNo: r.student.student_no,
          email: r.student.email
        }
      }))
    };
  }
}

export const eventsService = new EventsService();
