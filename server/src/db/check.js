// "npm run db:check": says whether the database is ready for the site.
import '../env.js';
import { q, one, closePool, describeDbError, embedded } from './db.js';
import { SCHEMA_VERSION } from './bootstrap.js';

try {
  const tables = await q("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'");
  const meta = (await one("SELECT to_regclass('public.schema_meta') AS t")).t ? await one('SELECT version FROM schema_meta WHERE id=1') : null;
  const admins = meta ? (await one("SELECT count(*)::int AS n FROM users WHERE role='admin'")).n : 0;
  const users = meta ? (await one('SELECT count(*)::int AS n FROM users')).n : 0;
  const ok = meta?.version === SCHEMA_VERSION;
  console.log(`Database:        ${embedded() ? 'built-in (local test)' : 'PostgreSQL'}`);
  console.log(`Tables:          ${tables[0].n}`);
  console.log(`Schema version:  ${meta?.version ?? 'none'} (this app needs ${SCHEMA_VERSION}) ${ok ? 'OK' : '-> run: npm run db:setup'}`);
  console.log(`Accounts:        ${users} (${admins} System Administrator${admins === 1 ? '' : 's'})`);
  console.log(`DEMO_MODE:       ${process.env.DEMO_MODE === 'true' ? 'ON (demo passwords are public)' : 'off'}`);
  console.log(`SETUP_KEY:       ${(process.env.SETUP_KEY ?? '').length >= 8 ? 'set' : 'not set'}`);
  if (ok && !admins) console.log('Next: open the site and create the System Administrator on the first-run screen.');
} catch (e) {
  const d = describeDbError(e);
  console.error(d ? `\nCannot reach the database: ${d[0]}.\n${d[1]}\n` : e);
  process.exitCode = 1;
} finally { await closePool(); }
