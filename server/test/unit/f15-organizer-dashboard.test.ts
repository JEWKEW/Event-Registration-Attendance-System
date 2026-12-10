import { describe, it, expect } from 'vitest';
import { EventStatus, RegistrationStatus } from '@prisma/client';
import { buildOrganizerDashboard } from '../../src/modules/events/attendance.calculator.js';

describe('F-15 Organizer Dashboard Aggregation (Unit)', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const hourMs = 60 * 60 * 1000;
  const dayMs = 24 * hourMs;

  it('TEST-105a: (AC-83) computes status breakdown, registration totals, and pooled BR-18 overall attendance rate (not unweighted average)', () => {
    const events = [
      // Draft event
      {
        id: 'evt-draft',
        title: 'Upcoming Draft',
        status: EventStatus.DRAFT,
        startAt: new Date(now.getTime() + 5 * dayMs),
        endAt: new Date(now.getTime() + 5 * dayMs + 2 * hourMs),
        capacity: 20,
        registrations: []
      },
      // Published active upcoming event (not yet ended -> excluded from attendance rate denominator)
      {
        id: 'evt-pub',
        title: 'Active Workshop',
        status: EventStatus.PUBLISHED,
        startAt: new Date(now.getTime() + 2 * dayMs),
        endAt: new Date(now.getTime() + 2 * dayMs + 2 * hourMs),
        capacity: 30,
        registrations: [
          { status: RegistrationStatus.ACTIVE, checkedInAt: null },
          { status: RegistrationStatus.ACTIVE, checkedInAt: null },
          { status: RegistrationStatus.CANCELLED, checkedInAt: null }
        ]
      },
      // Completed Event A: 1 attended, 0 absent (per-event = 100.0%)
      {
        id: 'evt-comp-a',
        title: 'Small Completed Lab',
        status: EventStatus.PUBLISHED,
        startAt: new Date(now.getTime() - 2 * dayMs),
        endAt: new Date(now.getTime() - 2 * dayMs + 2 * hourMs),
        capacity: 10,
        registrations: [
          { status: RegistrationStatus.ACTIVE, checkedInAt: new Date(now.getTime() - 2 * dayMs) }
        ]
      },
      // Completed Event B: 2 attended, 1 absent, 1 self-cancelled (per-event = 66.7%)
      // Pooled rate across A + B = (1 + 2) / (1 + 3) = 3 / 4 = 75.0% (NOT avg(100, 66.7) = 83.3%)
      {
        id: 'evt-comp-b',
        title: 'Larger Completed Seminar',
        status: EventStatus.PUBLISHED,
        startAt: new Date(now.getTime() - 4 * dayMs),
        endAt: new Date(now.getTime() - 4 * dayMs + 2 * hourMs),
        capacity: 40,
        registrations: [
          { status: RegistrationStatus.ACTIVE, checkedInAt: new Date(now.getTime() - 4 * dayMs) },
          { status: RegistrationStatus.ACTIVE, checkedInAt: new Date(now.getTime() - 4 * dayMs) },
          { status: RegistrationStatus.ACTIVE, checkedInAt: null },
          { status: RegistrationStatus.CANCELLED, checkedInAt: null }
        ]
      },
      // Cancelled event with cascaded CANCELLED_BY_EVENT registration
      {
        id: 'evt-cancelled',
        title: 'Rained-Out Outdoor Talk',
        status: EventStatus.CANCELLED,
        startAt: new Date(now.getTime() - 1 * dayMs),
        endAt: new Date(now.getTime() - 1 * dayMs + 2 * hourMs),
        capacity: 50,
        registrations: [
          { status: RegistrationStatus.CANCELLED_BY_EVENT, checkedInAt: null }
        ]
      }
    ];

    const result = buildOrganizerDashboard(events, now);

    expect(result.eventsByStatus).toEqual({
      draft: 1,
      published: 1,
      completed: 2,
      cancelled: 1,
      total: 5
    });
    expect(result.registrations).toEqual({
      active: 6, // 2 on evt-pub + 1 on evt-comp-a + 3 on evt-comp-b
      cancelled: 3 // 1 on evt-pub + 1 on evt-comp-b + 1 CANCELLED_BY_EVENT on evt-cancelled
    });
    expect(result.attendance).toEqual({
      completedEventsCount: 2,
      attended: 3,
      absent: 1,
      overallAttendanceRate: 75.0,
      overallAttendanceRateDisplay: '75.0%'
    });
    // recentEvents ordered by startAt DESC
    expect(result.recentEvents.map((e) => e.id)).toEqual([
      'evt-draft',
      'evt-pub',
      'evt-cancelled',
      'evt-comp-a',
      'evt-comp-b'
    ]);
    expect(result.recentEvents[3]).toMatchObject({
      id: 'evt-comp-a',
      effectiveStatus: 'COMPLETED',
      activeCount: 1,
      attendanceRateDisplay: '100.0%'
    });
    expect(result.recentEvents[4]).toMatchObject({
      id: 'evt-comp-b',
      effectiveStatus: 'COMPLETED',
      activeCount: 3,
      attendanceRateDisplay: '66.7%'
    });
  });

  it('TEST-105b: (AC-84) returns zero counts and overallAttendanceRate null / "N/A" when organizer has 0 events or 0 completed active registrations', () => {
    const emptyResult = buildOrganizerDashboard([], now);
    expect(emptyResult).toEqual({
      eventsByStatus: { draft: 0, published: 0, completed: 0, cancelled: 0, total: 0 },
      registrations: { active: 0, cancelled: 0 },
      attendance: {
        completedEventsCount: 0,
        attended: 0,
        absent: 0,
        overallAttendanceRate: null,
        overallAttendanceRateDisplay: 'N/A'
      },
      recentEvents: []
    });

    const completedWithOnlyCancelled = buildOrganizerDashboard(
      [
        {
          id: 'evt-comp-zero',
          title: 'Completed With Zero Active',
          status: EventStatus.PUBLISHED,
          startAt: new Date(now.getTime() - 3 * dayMs),
          endAt: new Date(now.getTime() - 3 * dayMs + hourMs),
          capacity: 15,
          registrations: [{ status: RegistrationStatus.CANCELLED, checkedInAt: null }]
        }
      ],
      now
    );

    expect(completedWithOnlyCancelled.eventsByStatus.completed).toBe(1);
    expect(completedWithOnlyCancelled.attendance).toEqual({
      completedEventsCount: 1,
      attended: 0,
      absent: 0,
      overallAttendanceRate: null,
      overallAttendanceRateDisplay: 'N/A'
    });
  });
});
