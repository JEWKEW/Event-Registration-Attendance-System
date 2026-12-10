import { PrismaClient, UserRole, EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const prisma = new PrismaClient();

const DEMO_USERS = {
  org1: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'org1@demo.kmutt.test',
    displayName: 'Organizer One',
    role: UserRole.ORGANIZER,
    studentNo: null
  },
  org2: {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'org2@demo.kmutt.test',
    displayName: 'Organizer Two',
    role: UserRole.ORGANIZER,
    studentNo: null
  },
  stu1: {
    id: '33333333-3333-4333-8333-333333333331',
    email: 'stu1@demo.kmutt.test',
    displayName: 'Student One',
    role: UserRole.STUDENT,
    studentNo: '65000001'
  },
  stu2: {
    id: '33333333-3333-4333-8333-333333333332',
    email: 'stu2@demo.kmutt.test',
    displayName: 'Student Two',
    role: UserRole.STUDENT,
    studentNo: '65000002'
  },
  stu3: {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'stu3@demo.kmutt.test',
    displayName: 'Student Three',
    role: UserRole.STUDENT,
    studentNo: '65000003'
  },
  stu4: {
    id: '33333333-3333-4333-8333-333333333334',
    email: 'stu4@demo.kmutt.test',
    displayName: 'Student Four',
    role: UserRole.STUDENT,
    studentNo: '65000004'
  }
};

const DEMO_EVENTS = {
  e01: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000001',
    title: 'Intro to Git Workshop',
    description: 'Learn modern Git workflows, branching and team collaboration.',
    category: EventCategory.WORKSHOP,
    location: 'CB2-301 Computer Lab',
    capacity: 30
  },
  e02: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000002',
    title: 'Robotics Lab Tour',
    description: 'Exclusive tour of FIBO advanced robotics laboratory.',
    category: EventCategory.OTHER,
    location: 'FIBO Building 4th Floor',
    capacity: 1
  },
  e03: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000003',
    title: 'Volunteer Day',
    description: 'Campus tree planting and green space enhancement.',
    category: EventCategory.VOLUNTEER,
    location: 'Learning Garden',
    capacity: 50
  },
  e04: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000004',
    title: 'Past Seminar',
    description: 'Tech trends and engineering career navigation.',
    category: EventCategory.SEMINAR,
    location: 'Auditorium Hall',
    capacity: 40
  },
  e05: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000005',
    title: 'Badminton Night',
    description: 'Evening sports session for physical wellness.',
    category: EventCategory.SPORTS,
    location: 'KMUTT Sports Complex',
    capacity: 20
  },
  e06: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000006',
    title: 'AI Design Draft Meetup',
    description: 'Unpublished draft workshop for Sprint 2 lifecycle testing.',
    category: EventCategory.WORKSHOP,
    location: 'LX Building 11th Floor',
    capacity: 25
  },
  e07: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000007',
    title: 'Cloud Check-In Clinic',
    description: 'Live session inside the check-in window for F-13 testing.',
    category: EventCategory.WORKSHOP,
    location: 'SIT Auditorium',
    capacity: 30
  },
  e08: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000008',
    title: 'Outdoor Movie Night',
    description: 'Cancelled campus activity for F-10 verification.',
    category: EventCategory.OTHER,
    location: 'KMUTT Lawn',
    capacity: 60
  },
  e09: {
    id: 'eeeeeeee-eeee-4eee-8eee-000000000009',
    title: 'Completed DevOps Talk',
    description: 'Ended event with mixed attendance outcomes for F-14 summary testing.',
    category: EventCategory.SEMINAR,
    location: 'CB2-201',
    capacity: 40
  }
};

/**
 * Non-destructive production demo refresh helper.
 * Preserves all existing user-created and Lab 5-7 persisted records (NFR-06),
 * while upserting deterministic demo accounts and events E-01..E-09 + R-01..R-07
 * with current relative dates so live UAT, demo video, and grading stay accurate.
 */
async function main() {
  console.log('🔄 Running non-destructive demo seed refresh (preserving all user records)...');

  const rawPassword = process.env.SEED_DEMO_PASSWORD || process.env.DEMO_USER_PASSWORD || 'local-demo-only';
  const bcryptRounds = parseInt(process.env.BCRYPT_ROUNDS || '12', 10);
  const passwordHash = await bcrypt.hash(rawPassword, bcryptRounds);

  for (const user of Object.values(DEMO_USERS)) {
    await prisma.user.upsert({
      where: { id: user.id },
      update: {},
      create: {
        id: user.id,
        email: user.email.toLowerCase(),
        password_hash: passwordHash,
        display_name: user.displayName,
        role: user.role,
        student_no: user.studentNo
      }
    });
  }

  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const hourMs = 60 * 60 * 1000;
  const minMs = 60 * 1000;

  const demoEvents = [
    {
      ...DEMO_EVENTS.e01,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - dayMs),
      registration_deadline: new Date(now.getTime() + 7 * dayMs),
      start_at: new Date(now.getTime() + 8 * dayMs),
      end_at: new Date(now.getTime() + 8 * dayMs + 3 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e02,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - dayMs),
      registration_deadline: new Date(now.getTime() + 3 * dayMs),
      start_at: new Date(now.getTime() + 4 * dayMs),
      end_at: new Date(now.getTime() + 4 * dayMs + 2 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e03,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - 3 * dayMs),
      registration_deadline: new Date(now.getTime() - dayMs),
      start_at: new Date(now.getTime() + dayMs),
      end_at: new Date(now.getTime() + dayMs + 4 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e04,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - 5 * dayMs),
      registration_deadline: new Date(now.getTime() - 3 * dayMs),
      start_at: new Date(now.getTime() - 2 * dayMs),
      end_at: new Date(now.getTime() - dayMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e05,
      organizer_id: DEMO_USERS.org2.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - dayMs),
      registration_deadline: new Date(now.getTime() + 5 * dayMs),
      start_at: new Date(now.getTime() + 6 * dayMs),
      end_at: new Date(now.getTime() + 6 * dayMs + 3 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e06,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.DRAFT,
      published_at: null,
      registration_deadline: new Date(now.getTime() + 9 * dayMs),
      start_at: new Date(now.getTime() + 10 * dayMs),
      end_at: new Date(now.getTime() + 10 * dayMs + 2 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e07,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - 2 * dayMs),
      registration_deadline: new Date(now.getTime() + 10 * minMs),
      start_at: new Date(now.getTime() + 30 * minMs),
      end_at: new Date(now.getTime() + 3 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    },
    {
      ...DEMO_EVENTS.e08,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.CANCELLED,
      published_at: new Date(now.getTime() - 4 * dayMs),
      cancel_reason: 'Venue unavailable due to heavy rain forecast.',
      cancelled_at: new Date(now.getTime() - 6 * hourMs),
      registration_deadline: new Date(now.getTime() + 2 * dayMs),
      start_at: new Date(now.getTime() + 3 * dayMs),
      end_at: new Date(now.getTime() + 3 * dayMs + 2 * hourMs)
    },
    {
      ...DEMO_EVENTS.e09,
      organizer_id: DEMO_USERS.org1.id,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - 10 * dayMs),
      registration_deadline: new Date(now.getTime() - 4 * dayMs),
      start_at: new Date(now.getTime() - 3 * dayMs),
      end_at: new Date(now.getTime() - 3 * dayMs + 2 * hourMs),
      cancel_reason: null,
      cancelled_at: null
    }
  ];

  for (const evt of demoEvents) {
    await prisma.event.upsert({
      where: { id: evt.id },
      update: {
        registration_deadline: evt.registration_deadline,
        start_at: evt.start_at,
        end_at: evt.end_at,
        status: evt.status,
        published_at: evt.published_at,
        cancel_reason: evt.cancel_reason,
        cancelled_at: evt.cancelled_at
      },
      create: evt
    });
  }

  const demoRegs = [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
      event_id: DEMO_EVENTS.e05.id,
      student_id: DEMO_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      registered_at: new Date(now.getTime() - 12 * hourMs),
      checked_in_at: null,
      checked_in_by: null,
      cancelled_at: null
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002',
      event_id: DEMO_EVENTS.e07.id,
      student_id: DEMO_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      registered_at: new Date(now.getTime() - 24 * hourMs),
      checked_in_at: null,
      checked_in_by: null,
      cancelled_at: null
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003',
      event_id: DEMO_EVENTS.e07.id,
      student_id: DEMO_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      registered_at: new Date(now.getTime() - 20 * hourMs),
      checked_in_at: null,
      checked_in_by: null,
      cancelled_at: null
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004',
      event_id: DEMO_EVENTS.e08.id,
      student_id: DEMO_USERS.stu3.id,
      status: RegistrationStatus.CANCELLED_BY_EVENT,
      registered_at: new Date(now.getTime() - 2 * dayMs),
      checked_in_at: null,
      checked_in_by: null,
      cancelled_at: new Date(now.getTime() - 6 * hourMs)
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000005',
      event_id: DEMO_EVENTS.e09.id,
      student_id: DEMO_USERS.stu1.id,
      status: RegistrationStatus.ACTIVE,
      registered_at: new Date(now.getTime() - 6 * dayMs),
      checked_in_at: new Date(now.getTime() - 3 * dayMs + 10 * minMs),
      checked_in_by: DEMO_USERS.org1.id,
      cancelled_at: null
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000006',
      event_id: DEMO_EVENTS.e09.id,
      student_id: DEMO_USERS.stu2.id,
      status: RegistrationStatus.ACTIVE,
      registered_at: new Date(now.getTime() - 5 * dayMs),
      checked_in_at: null,
      checked_in_by: null,
      cancelled_at: null
    },
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000007',
      event_id: DEMO_EVENTS.e09.id,
      student_id: DEMO_USERS.stu3.id,
      status: RegistrationStatus.CANCELLED,
      registered_at: new Date(now.getTime() - 5 * dayMs),
      checked_in_at: null,
      checked_in_by: null,
      cancelled_at: new Date(now.getTime() - 4 * dayMs - hourMs)
    }
  ];

  for (const reg of demoRegs) {
    await prisma.registration.upsert({
      where: { id: reg.id },
      update: {},
      create: reg
    });
  }

  console.log('✅ Non-destructive demo refresh complete (E-01..E-09 & R-01..R-07 ensured; user data preserved).');
}

main()
  .catch((err) => {
    console.error('❌ refresh-demo-events failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
