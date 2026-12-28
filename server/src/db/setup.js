// Creates or upgrades the tables. Safe to re-run: it never overwrites data.
//   npm run db:setup                     tables only (a real database starts empty)
//   ADMIN_PASSWORD=... npm run db:setup  also creates the System Administrator (ADMIN_USERNAME, default "admin", and ADMIN_EMAIL)
//   npm run db:setup -- --sample         also loads the 2019 first semester sheet as sample data (all sample accounts use ADMIN_PASSWORD)
import '../env.js';
import { closePool, describeDbError, embedded } from './db.js';
import { setupDatabase } from './bootstrap.js';
import { demoMode } from '../services/demo.js';

try {
  const demo = demoMode();
  const password = process.env.ADMIN_PASSWORD;
  const sample = process.argv.includes('--sample');
  if (password && password.length < 8) throw Object.assign(new Error('ADMIN_PASSWORD needs 8 or more characters'), { friendly: true });
  if (sample && !demo && !password) throw Object.assign(new Error('--sample needs ADMIN_PASSWORD (the first password of the sample accounts)'), { friendly: true });
  const r = await setupDatabase({
    password, demo, seed: demo || sample, log: console.log,
    admin: password && !demo ? { username: process.env.ADMIN_USERNAME || 'admin', email: process.env.ADMIN_EMAIL, password, full_name: 'System Administrator' } : null,
  });
  console.log(`Database ready (${embedded() ? 'built-in' : 'PostgreSQL'}). ${r.loaded ? `Loaded ${r.loaded} sample instructors.` : 'Tables are up to date.'}`);
  if (!demo && !password) console.log('No administrator created here. Open the site and use the first-run setup (needs SETUP_KEY), or run again with ADMIN_PASSWORD set.');
} catch (e) {
  const d = describeDbError(e);
  console.error(d ? `\nCannot set up the database: ${d[0]}.\n${d[1]}\n` : e.friendly ? `\n${e.message}\n` : e);
  process.exitCode = 1;
} finally {
  await closePool();
}
