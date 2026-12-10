import { PrismaClient, UserRole, EventCategory, EventStatus, RegistrationStatus } from '@prisma/client';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const prisma = new PrismaClient();

export const LOAD_TITLE_PREFIX = '[LOAD-TEST]';
const LOAD_ORG_EMAIL = 'load_org@load.kmutt.test';
const LOAD_STUDENT_COUNT = 250;
const LOAD_EVENT_COUNT = 200;
const LOAD_TARGET_OPEN_EVENTS = 20;
const LOAD_REGISTRATION_TARGET = 5000;

/**
 * Isolated synthetic dataset seeder for F-17 / NFR-07 (200 events + 5,000 registrations).
 * Never invoked by default db:seed; all records carry [LOAD-TEST] prefix / @load.kmutt.test emails
 * so load-cleanup.ts can delete them without touching demo or user data.
 */
async function main() {
  console.log('🚀 Seeding isolated NFR-07 load dataset (200 events, 5,000 registrations)...');
  const rawPassword = process.env.SEED_DEMO_PASSWORD || 'local-demo-only';
  const passwordHash = await bcrypt.hash(rawPassword, 10);

  // Clean any prior leftover load-test data idempotently
  await prisma.registration.deleteMany({
    where: { event: { title: { startsWith: LOAD_TITLE_PREFIX } } }
  });
  await prisma.event.deleteMany({
    where: { title: { startsWith: LOAD_TITLE_PREFIX } }
  });
  await prisma.user.deleteMany({
    where: { email: { endsWith: '@load.kmutt.test' } }
  });

  // 1. Create load organizer + 250 synthetic load students
  const loadOrg = await prisma.user.create({
    data: {
      email: LOAD_ORG_EMAIL,
      password_hash: passwordHash,
      display_name: 'Load Test Organizer',
      role: UserRole.ORGANIZER,
      student_no: null
    }
  });

  const studentRows = Array.from({ length: LOAD_STUDENT_COUNT }, (_, idx) => {
    const num = String(idx + 1).padStart(3, '0');
    return {
      email: `load_stu_${num}@load.kmutt.test`,
      password_hash: passwordHash,
      display_name: `Load Student ${num}`,
      role: UserRole.STUDENT,
      student_no: `69900${num}`
    };
  });
  await prisma.user.createMany({ data: studentRows });
  const createdStudents = await prisma.user.findMany({
    where: { email: { startsWith: 'load_stu_', endsWith: '@load.kmutt.test' } },
    select: { id: true },
    orderBy: { email: 'asc' }
  });

  // 2. Create 200 synthetic events (20 open registration targets + 180 catalog events)
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const hourMs = 60 * 60 * 1000;
  const categories = [
    EventCategory.WORKSHOP,
    EventCategory.SEMINAR,
    EventCategory.CAMP,
    EventCategory.SPORTS,
    EventCategory.VOLUNTEER,
    EventCategory.OTHER
  ];

  const eventData = Array.from({ length: LOAD_EVENT_COUNT }, (_, idx) => {
    const isTarget = idx < LOAD_TARGET_OPEN_EVENTS;
    const startOffsetDays = isTarget ? 10 + (idx % 5) : 1 + (idx % 30);
    const startAt = new Date(now.getTime() + startOffsetDays * dayMs);
    const endAt = new Date(startAt.getTime() + 2 * hourMs);
    const registrationDeadline = new Date(startAt.getTime() - 2 * hourMs);
    return {
      organizer_id: loadOrg.id,
      title: isTarget
        ? `${LOAD_TITLE_PREFIX} [TARGET-${String(idx + 1).padStart(2, '0')}] Campus Activity ${idx + 1}`
        : `${LOAD_TITLE_PREFIX} Campus Activity ${idx + 1}`,
      description: `Synthetic NFR-07 load test event #${idx + 1}.`,
      category: categories[idx % categories.length],
      location: `KMUTT Room ${100 + idx}`,
      capacity: 1000,
      status: EventStatus.PUBLISHED,
      published_at: new Date(now.getTime() - dayMs),
      registration_deadline: registrationDeadline,
      start_at: startAt,
      end_at: endAt
    };
  });

  await prisma.event.createMany({ data: eventData });
  const createdEvents = await prisma.event.findMany({
    where: { title: { startsWith: LOAD_TITLE_PREFIX } },
    select: { id: true, title: true },
    orderBy: { title: 'asc' }
  });

  // 3. Create 5,000 synthetic ACTIVE registrations across the 180 non-target catalog events
  //    (keeping the 20 [TARGET-*] events empty for clean POST /registrations benchmarking)
  const catalogEvents = createdEvents.filter((e) => !e.title.includes('[TARGET-'));
  const regBatch: Array<{
    event_id: string;
    student_id: string;
    status: RegistrationStatus;
    registered_at: Date;
  }> = [];

  for (let i = 0; i < LOAD_REGISTRATION_TARGET; i++) {
    const evt = catalogEvents[i % catalogEvents.length];
    const stu = createdStudents[Math.floor(i / catalogEvents.length) % createdStudents.length];
    regBatch.push({
      event_id: evt.id,
      student_id: stu.id,
      status: RegistrationStatus.ACTIVE,
      registered_at: new Date(now.getTime() - (i % 72) * hourMs)
    });
  }

  // Insert in chunks of 1,000 for speed
  for (let offset = 0; offset < regBatch.length; offset += 1000) {
    await prisma.registration.createMany({
      data: regBatch.slice(offset, offset + 1000),
      skipDuplicates: true
    });
  }

  const [evtCount, regCount] = await Promise.all([
    prisma.event.count({ where: { title: { startsWith: LOAD_TITLE_PREFIX } } }),
    prisma.registration.count({ where: { event: { title: { startsWith: LOAD_TITLE_PREFIX } } } })
  ]);

  console.log(`✅ NFR-07 load dataset ready: ${evtCount} [LOAD-TEST] events, ${regCount} registrations, ${createdStudents.length} load students.`);
}

main()
  .catch((err) => {
    console.error('❌ load-seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
