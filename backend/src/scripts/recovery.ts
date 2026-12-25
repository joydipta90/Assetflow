/**
 * Administrator-only CLI Recovery Script
 * Usage:
 *   node backend/dist/scripts/recovery.js reset-password <username> <newPassword>
 *   node backend/dist/scripts/recovery.js unlock <username>
 */
import '../config/env';
import { prisma } from '../db/prisma';
import { hashPassword } from '../utils/crypto';

async function main() {
  const [, , command, username, arg] = process.argv;
  if (!command || !username) {
    console.log('Usage:');
    console.log('  recovery reset-password <username> <newPassword>');
    console.log('  recovery unlock <username>');
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
  if (!user) {
    console.error(`User "${username}" not found.`);
    process.exit(1);
  }

  if (command === 'reset-password') {
    if (!arg || arg.length < 8) {
      console.error('Password must be at least 8 characters.');
      process.exit(1);
    }
    const passwordHash = await hashPassword(arg);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null, isActive: true },
      }),
      prisma.session.deleteMany({ where: { userId: user.id } }),
    ]);
    console.log(`Password reset and account unlocked for "${user.username}".`);
  } else if (command === 'unlock') {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, isActive: true },
    });
    console.log(`Account "${user.username}" unlocked and activated.`);
  } else {
    console.error(`Unknown command: ${command}`);
    process.exit(1);
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
