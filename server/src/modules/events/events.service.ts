import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/clock.js';
import { CreateEventInput, ListEventsQuery, UpdateEventInput } from './events.schemas.js';
import {
  assertTransition,
  deriveEffectiveStatus,
  validateEventPatch,
  validateSchedule
} from './events.validator.js';
import { buildOrganizerDashboard, calculateAttendanceSummary } from './attendance.calculator.js';
import { EventStatus, Prisma, RegistrationStatus, UserRole } from '@prisma/client';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

export class EventsService {
  async getUpcomingEvents(filters: Partial<ListEventsQuery> = {}) {
    const now = clock.now();

    const where: Prisma.EventWhereInput = {
      status: EventStatus.PUBLISHED,
      end_at: {
        gt: now
      }
    };

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.fromDate || filters.toDate) {
      where.start_at = {
        ...(filters.fromDate ? { gte: filters.fromDate } : {}),
        ...(filters.toDate ? { lte: filters.toDate } : {})
      };
    }

    if (filters.q) {
      // Escape PostgreSQL ILIKE wildcards (%, _, \) so they match literally (F-12 AC-71)
      const escapedQ = filters.q.replace(/[\\%_]/g, '\\$&');
      where.OR = [
        { title: { contains: escapedQ, mode: 'insensitive' } },
        { description: { contains: escapedQ, mode: 'insensitive' } }
      ];
    }

    const events = await prisma.event.findMany({
      where,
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

  /**
   * Edits an organizer's own DRAFT or active PUBLISHED event inside a FOR UPDATE transaction
   * so capacity changes cannot race with concurrent student registrations (F-09, BR-11, BR-12).
   */
  async updateEvent(eventId: string, organizerId: string, patch: UpdateEventInput) {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          organizer_id: string;
          title: string;
          description: string;
          category: string;
          location: string;
          start_at: Date;
          end_at: Date;
          registration_deadline: Date;
          capacity: number;
          status: EventStatus;
          published_at: Date | null;
        }>
      >`SELECT id, organizer_id, title, description, category, location, start_at, end_at, registration_deadline, capacity, status, published_at FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;

      if (rows.length === 0) {
        throw new AppError(404, 'NOT_FOUND', 'Event not found.');
      }

      const event = rows[0];
      if (event.organizer_id !== organizerId) {
        throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own this event.');
      }

      const activeCount = await tx.registration.count({
        where: {
          event_id: eventId,
          status: RegistrationStatus.ACTIVE
        }
      });

      const now = clock.now();
      const validation = validateEventPatch(
        {
          status: event.status,
          startAt: event.start_at,
          endAt: event.end_at,
          registrationDeadline: event.registration_deadline,
          capacity: event.capacity
        },
        patch,
        activeCount,
        now
      );

      if (!validation.ok) {
        throw new AppError(
          validation.statusCode,
          validation.code,
          validation.message,
          validation.details ?? []
        );
      }

      const updated = await tx.event.update({
        where: { id: eventId },
        data: {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.location !== undefined ? { location: patch.location } : {}),
          ...(patch.startAt !== undefined ? { start_at: new Date(patch.startAt) } : {}),
          ...(patch.endAt !== undefined ? { end_at: new Date(patch.endAt) } : {}),
          ...(patch.registrationDeadline !== undefined
            ? { registration_deadline: new Date(patch.registrationDeadline) }
            : {}),
          ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
          updated_at: now
        }
      });

      const effectiveStatus = deriveEffectiveStatus(updated, now);
      const remainingSeats = Math.max(0, updated.capacity - activeCount);
      const registrationOpen =
        effectiveStatus === 'PUBLISHED' &&
        now.getTime() <= updated.registration_deadline.getTime() &&
        remainingSeats > 0;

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
        effectiveStatus,
        publishedAt: updated.published_at?.toISOString() ?? null,
        updatedAt: updated.updated_at.toISOString(),
        activeCount,
        remainingSeats,
        registrationOpen
      };
    });
  }

  /**
   * Cancels an organizer's own active PUBLISHED event with a required reason and
   * atomically cascades all ACTIVE registrations to CANCELLED_BY_EVENT (F-10, BR-13).
   */
  async cancelEvent(
    eventId: string,
    organizerId: string,
    reason: string,
    hooks?: { beforeCascade?: () => Promise<void> | void }
  ) {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          organizer_id: string;
          title: string;
          description: string;
          category: string;
          location: string;
          start_at: Date;
          end_at: Date;
          registration_deadline: Date;
          capacity: number;
          status: EventStatus;
          published_at: Date | null;
        }>
      >`SELECT id, organizer_id, title, description, category, location, start_at, end_at, registration_deadline, capacity, status, published_at FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;

      if (rows.length === 0) {
        throw new AppError(404, 'NOT_FOUND', 'Event not found.');
      }

      const event = rows[0];
      if (event.organizer_id !== organizerId) {
        throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own this event.');
      }

      const now = clock.now();
      const effectiveStatus = deriveEffectiveStatus(event, now);
      const transition = assertTransition(event.status, effectiveStatus, 'CANCEL');
      if (!transition.ok) {
        throw new AppError(409, transition.code, transition.message);
      }

      const trimmedReason = reason.trim();

      const updated = await tx.event.update({
        where: { id: eventId },
        data: {
          status: EventStatus.CANCELLED,
          cancel_reason: trimmedReason,
          cancelled_at: now,
          updated_at: now
        }
      });

      if (hooks?.beforeCascade) {
        await hooks.beforeCascade();
      }

      // Cascade ACTIVE registrations only (leave prior self-CANCELLED rows intact);
      // clear check-in timestamps so chk_checkin_active_only holds if cancelled in progress.
      const cascaded = await tx.registration.updateMany({
        where: {
          event_id: eventId,
          status: RegistrationStatus.ACTIVE
        },
        data: {
          status: RegistrationStatus.CANCELLED_BY_EVENT,
          cancelled_at: now,
          checked_in_at: null,
          checked_in_by: null
        }
      });

      return {
        event: {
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
          effectiveStatus: 'CANCELLED',
          publishedAt: updated.published_at?.toISOString() ?? null,
          cancelReason: updated.cancel_reason,
          cancelledAt: updated.cancelled_at?.toISOString() ?? null,
          activeCount: 0,
          remainingSeats: 0,
          registrationOpen: false
        },
        affectedRegistrations: cascaded.count
      };
    });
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

  /**
   * Per-event attendance summary (F-14, FR-20, BR-07, BR-18).
   * Accessible only by the owning organizer; returns live counts before endAt
   * and finalized ATTENDED/ABSENT/attendanceRate after endAt.
   */
  async getEventSummary(eventId: string, organizerId: string) {
    if (!isValidUuid(eventId)) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId }
    });

    if (!event) {
      throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    }

    if (event.organizer_id !== organizerId) {
      throw new AppError(403, 'NOT_EVENT_OWNER', 'You do not own this event.');
    }

    const registrations = await prisma.registration.findMany({
      where: { event_id: eventId },
      select: {
        status: true,
        checked_in_at: true
      }
    });

    const now = clock.now();
    const effectiveStatus = deriveEffectiveStatus(event, now);
    const summary = calculateAttendanceSummary(
      {
        status: event.status,
        endAt: event.end_at,
        capacity: event.capacity
      },
      registrations.map((r) => ({
        status: r.status,
        checkedInAt: r.checked_in_at
      })),
      now
    );

    return {
      event: {
        id: event.id,
        title: event.title,
        effectiveStatus,
        startAt: event.start_at.toISOString(),
        endAt: event.end_at.toISOString(),
        capacity: event.capacity
      },
      summary
    };
  }

  /**
   * Organizer cross-event dashboard (F-15, FR-21, BR-07, BR-18).
   * Strictly scoped to events owned by the authenticated organizer.
   */
  async getOrganizerDashboard(organizerId: string) {
    const events = await prisma.event.findMany({
      where: { organizer_id: organizerId },
      select: {
        id: true,
        title: true,
        status: true,
        start_at: true,
        end_at: true,
        capacity: true,
        registrations: {
          select: {
            status: true,
            checked_in_at: true
          }
        }
      },
      orderBy: { start_at: 'desc' }
    });

    const now = clock.now();
    return buildOrganizerDashboard(
      events.map((e) => ({
        id: e.id,
        title: e.title,
        status: e.status,
        startAt: e.start_at,
        endAt: e.end_at,
        capacity: e.capacity,
        registrations: e.registrations.map((r) => ({
          status: r.status,
          checkedInAt: r.checked_in_at
        }))
      })),
      now
    );
  }
}

export const eventsService = new EventsService();
