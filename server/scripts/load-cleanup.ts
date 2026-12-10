import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const prisma = new PrismaClient();
const LOAD_TITLE_PREFIX = '[LOAD-TEST]';

/**
 * Deletes only synthetic [LOAD-TEST] events, registrations, and @load.kmutt.test users
 * created by server/scripts/load-seed.ts. Demo and user records remain untouched.
 */
async function main() {
  console.log('🧹 Cleaning up isolated NFR-07 [LOAD-TEST] dataset...');

  const deletedRegs = await prisma.registration.deleteMany({
    where: {
      OR: [
        { event: { title: { startsWith: LOAD_TITLE_PREFIX } } },
        { student: { email: { endsWith: '@load.kmutt.test' } } }
      ]
    }
  });

  const deletedEvents = await prisma.event.deleteMany({
    where: { title: { startsWith: LOAD_TITLE_PREFIX } }
  });

  const deletedUsers = await prisma.user.deleteMany({
    where: { email: { endsWith: '@load.kmutt.test' } }
  });

  console.log(
    `✅ Cleanup complete: removed ${deletedRegs.count} registrations, ${deletedEvents.count} events, ${deletedUsers.count} load-test users.`
  );
}

main()
  .catch((err) => {
    console.error('❌ load-cleanup failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
