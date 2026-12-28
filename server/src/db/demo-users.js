// Gives every account a known demo password. For demonstrations and training only.
//   npm run db:demo-users                 set the demo passwords
//   npm run db:demo-users -- --remove     lock them again (back to ADMIN_PASSWORD, must be changed)
//   add --force to overwrite passwords that people have already chosen
import '../env.js';
import bcrypt from 'bcryptjs';
import { closePool, describeDbError, q, tx } from './db.js';
import { setupDatabase } from './bootstrap.js';
import { DEMO_PASSWORDS, demoEmail } from '../services/demo.js';

const remove = process.argv.includes('--remove');
const stop = async (message) => { console.error(message); await closePool(); process.exit(1); };
try {
  if (remove && !(process.env.ADMIN_PASSWORD?.length >= 8)) await stop('Set ADMIN_PASSWORD in .env first.');
  await setupDatabase({ demo: false, seed: false });
  const chosen = await q('SELECT username FROM users WHERE NOT must_change');
  if (!remove && chosen.length && !process.argv.includes('--force')) {
    await stop(`These accounts already have their own password: ${chosen.map((u) => u.username).join(', ')}.\n`
      + 'Nothing changed. To overwrite them run: npm run db:demo-users -- --force');
  }
  if (!remove) await setupDatabase({ demo: true, seed: false });
  await tx(async (run) => {
    for (const [role, password] of Object.entries(DEMO_PASSWORDS)) {
      const next = remove ? process.env.ADMIN_PASSWORD : password;
      await run('UPDATE users SET password_hash=$1, must_change=$2, active=TRUE WHERE role=$3', [bcrypt.hashSync(next, 10), remove, role]);
    }
    for (const u of await run('SELECT id, username, role, email FROM users')) {
      if (!remove && (u.role !== 'instructor' || !u.email)) await run('UPDATE users SET email=$1 WHERE id=$2', [demoEmail(u.username), u.id]);
      if (remove && u.email === demoEmail(u.username)) {
        const real = u.username === 'head' ? process.env.ADMIN_EMAIL?.trim().toLowerCase() || null : null;
        await run('UPDATE users SET email=$1 WHERE id=$2', [real, u.id]);
      }
    }
  });
  if (remove) console.log('Demo passwords removed. All accounts use ADMIN_PASSWORD and must change it at next sign-in.');
  else console.table((await q(`SELECT u.username, u.email, u.role, s.title || s.name AS name FROM users u LEFT JOIN staff s ON s.id = u.staff_id
    ORDER BY (u.role = 'instructor'), u.username`)).map((u) => ({ email: u.email, password: DEMO_PASSWORDS[u.role], role: u.role, name: u.name ?? '' })));
} catch (e) {
  const d = describeDbError(e);
  console.error(d ? `\nCannot reach the database: ${d[0]}.\n${d[1]}\n` : e);
  process.exitCode = 1;
} finally { await closePool(); }
