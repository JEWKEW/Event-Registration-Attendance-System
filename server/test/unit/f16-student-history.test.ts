import { describe, it, expect } from 'vitest';
import { EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';
import { buildStudentHistory, StudentHistoryRowInput } from '../../src/modules/registrations/history.builder.js';

describe('F-16 Student Attendance History Builder (Unit)', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;

  it('TEST-110: (AC-87) derives ATTENDED/ABSENT/CANCELLED/CANCELLED_BY_EVENT, excludes upcoming active events, orders startAt DESC, and totals summary accurately', () => {
    const rows: StudentHistoryRowInput[] = [
      // 1. Upcoming ACTIVE on non-ended PUBLISHED event -> MUST BE EXCLUDED
      {
        id: 'reg-upcoming',
        status: RegistrationStatus.ACTIVE,
        registeredAt: new Date(now.getTime() - dayMs),
        checkedInAt: null,
        cancelledAt: null,
        event: {
          id: 'evt-upcoming',
          title: 'Future AI Workshop',
          category: EventCategory.WORKSHOP,
          location: 'CB2-301',
          startAt: new Date(now.getTime() + 3 * dayMs),
          endAt: new Date(now.getTime() + 3 * dayMs + 2 * hourMs),
          status: EventStatus.PUBLISHED,
          cancelReason: null
        }
      },
      // 2. Ended ACTIVE + checkedIn -> ATTENDED (start -2d)
      {
        id: 'reg-attended',
        status: RegistrationStatus.ACTIVE,
        registeredAt: new Date(now.getTime() - 5 * dayMs),
        checkedInAt: new Date(now.getTime() - 2 * dayMs + 10 * 60 * 1000),
        cancelledAt: null,
        event: {
          id: 'evt-attended',
          title: 'Past DevOps Talk',
          category: EventCategory.SEMINAR,
          location: 'Auditorium',
          startAt: new Date(now.getTime() - 2 * dayMs),
          endAt: new Date(now.getTime() - 2 * dayMs + 2 * hourMs),
          status: EventStatus.PUBLISHED,
          cancelReason: null
        }
      },
      // 3. Ended ACTIVE + not checked in -> ABSENT (start -4d)
      {
        id: 'reg-absent',
        status: RegistrationStatus.ACTIVE,
        registeredAt: new Date(now.getTime() - 6 * dayMs),
        checkedInAt: null,
        cancelledAt: null,
        event: {
          id: 'evt-absent',
          title: 'Missed Robotics Tour',
          category: EventCategory.OTHER,
          location: 'FIBO 4F',
          startAt: new Date(now.getTime() - 4 * dayMs),
          endAt: new Date(now.getTime() - 4 * dayMs + 2 * hourMs),
          status: EventStatus.PUBLISHED,
          cancelReason: null
        }
      },
      // 4. Self-cancelled on future event -> INCLUDED as CANCELLED (start +2d -> most recent!)
      {
        id: 'reg-self-cancel',
        status: RegistrationStatus.CANCELLED,
        registeredAt: new Date(now.getTime() - 2 * dayMs),
        checkedInAt: null,
        cancelledAt: new Date(now.getTime() - dayMs),
        event: {
          id: 'evt-self-cancel',
          title: 'Badminton Night',
          category: EventCategory.SPORTS,
          location: 'Sports Complex',
          startAt: new Date(now.getTime() + 2 * dayMs),
          endAt: new Date(now.getTime() + 2 * dayMs + 2 * hourMs),
          status: EventStatus.PUBLISHED,
          cancelReason: null
        }
      },
      // 5. CANCELLED_BY_EVENT -> INCLUDED with cancelReason (start +1d)
      {
        id: 'reg-event-cancel',
        status: RegistrationStatus.CANCELLED_BY_EVENT,
        registeredAt: new Date(now.getTime() - 3 * dayMs),
        checkedInAt: null,
        cancelledAt: new Date(now.getTime() - 6 * hourMs),
        event: {
          id: 'evt-event-cancel',
          title: 'Outdoor Movie Night',
          category: EventCategory.OTHER,
          location: 'KMUTT Lawn',
          startAt: new Date(now.getTime() + 1 * dayMs),
          endAt: new Date(now.getTime() + 1 * dayMs + 2 * hourMs),
          status: EventStatus.CANCELLED,
          cancelReason: 'Heavy rain forecast.'
        }
      }
    ];

    const result = buildStudentHistory(rows, now);

    expect(result.summary).toEqual({
      attended: 1,
      absent: 1,
      cancelled: 2,
      total: 4
    });

    // Ordered by event.startAt DESC and excludes reg-upcoming
    expect(result.history.map((h) => h.registrationId)).toEqual([
      'reg-self-cancel',
      'reg-event-cancel',
      'reg-attended',
      'reg-absent'
    ]);
    expect(result.history.map((h) => h.attendanceOutcome)).toEqual([
      'CANCELLED',
      'CANCELLED_BY_EVENT',
      'ATTENDED',
      'ABSENT'
    ]);
    expect(result.history[1].event.cancelReason).toBe('Heavy rain forecast.');
    expect(result.history[2].checkedInAt).not.toBeNull();
    expect(result.history[2].event.effectiveStatus).toBe('COMPLETED');
    expect(result.history[3].event.effectiveStatus).toBe('COMPLETED');
  });
});
