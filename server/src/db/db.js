import pg from 'pg';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const inTransaction = new AsyncLocalStorage(); // the built-in database has one connection: queries made inside a transaction must reuse it

pg.types.setTypeParser(1700, Number); // NUMERIC -> number
pg.types.setTypeParser(1082, (v) => v); // DATE stays 'YYYY-MM-DD'

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0|host\.docker\.internal|postgres|db)$/i;
const flag = (v) => (v === undefined || v === '' ? null : /^(1|true|yes|on)$/i.test(String(v).trim()));

/**
 * Works out the connection settings from DATABASE_URL and DB_SSL.
 *  - SSL is off for a database on your own computer and on for every other host (Neon, Supabase, ...).
 *  - DB_SSL=true or DB_SSL=false overrides that guess.
 *  - "sslmode=..." in the URL is removed, because we set SSL ourselves.
 */
export function connectionSettings(env = process.env) {
  const raw = (env.DATABASE_URL ?? '').trim();
  if (!raw) throw Object.assign(new Error('DATABASE_URL is not set'), { code: 'NO_DATABASE_URL' });
  let url;
  try { url = new URL(raw); } catch { throw Object.assign(new Error('DATABASE_URL is not a valid address'), { code: 'BAD_DATABASE_URL' }); }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw Object.assign(new Error('DATABASE_URL must start with postgresql://'), { code: 'BAD_DATABASE_URL' });
  ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat', 'channel_binding'].forEach((k) => url.searchParams.delete(k));
  const local = LOCAL_HOST.test(url.hostname);
  const forced = flag(env.DB_SSL);
  const ssl = forced ?? !local;
  return { connectionString: url.toString(), ssl: ssl ? { rejectUnauthorized: false } : false, host: url.hostname, port: url.port || '5432', database: url.pathname.slice(1), local, useSsl: ssl };
}

/** Turns a connection failure into words a person can act on. Returns null when it is not a database problem. */
export function describeDbError(err, env = process.env) {
  const first = err?.errors?.[0] ?? err;
  const code = err?.code ?? first?.code;
  const text = `${err?.message ?? ''} ${first?.message ?? ''}`;
  let where = '';
  try { const c = connectionSettings(env); where = `${c.host}:${c.port}`; } catch { /* reported below */ }
  const at = where ? ` at ${where}` : '';
  if (code === 'EMBEDDED_FAILED' || /pglite|wasm/i.test(text)) return ['The built-in database could not start', 'Delete the folder ".data" next to package.json and start again, or set DATABASE_URL to use PostgreSQL.'];
  if (code === 'NO_DATABASE_URL') return ['DATABASE_URL is not set', 'Add DATABASE_URL to your .env file (or to the Netlify environment variables).'];
  if (code === 'BAD_DATABASE_URL') return [err.message, 'Use the form postgresql://USER:PASSWORD@HOST:5432/DATABASE. Encode special characters in the password.'];
  if (code === 'ECONNREFUSED') return [`PostgreSQL is not running${at}`, 'Start it with "docker compose up -d" (or start your local PostgreSQL service), then try again.'];
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return [`The database host${at} was not found`, 'Check the host name in DATABASE_URL.'];
  if (code === 'ETIMEDOUT' || /timeout/i.test(text)) return [`The database${at} did not answer in time`, 'Check the host and port, and that your database allows connections from this network.'];
  if (code === 'ECONNRESET') return [`The database${at} closed the connection`, 'If it is Neon or Supabase, set DB_SSL=true. If it is on your computer, set DB_SSL=false.'];
  if (code === '28P01' || code === '28000') return ['The database refused the user name or password', 'Check USER and PASSWORD in DATABASE_URL.'];
  if (code === '3D000') return ['That database does not exist', 'Create it (for example: createdb coalts), or fix the name at the end of DATABASE_URL.'];
  if (/does not support SSL/i.test(text)) return ['The database does not use SSL', 'Set DB_SSL=false.'];
  if (/ssl|tls|certificate|self.signed/i.test(text)) return ['The SSL connection to the database failed', 'Hosted databases (Neon, Supabase) need DB_SSL=true. A database on your computer needs DB_SSL=false.'];
  if (code === '57P03' || /starting up|terminating connection|too many (clients|connections)/i.test(text)) return ['The database is busy or starting', 'Wait a moment and reload. On Neon use the pooled connection string.'];
  return null;
}

/** True when no DATABASE_URL is set on a computer that runs the app itself: the data then lives in the folder ".data" (no installation needed). */
export const embedded = (env = process.env) => !(env.DATABASE_URL ?? '').trim() && !env.NETLIFY && !env.VERCEL && !env.AWS_LAMBDA_FUNCTION_NAME;

// ---- embedded database (PGlite: PostgreSQL running inside Node). Same SQL, same tables, one connection at a time.
async function embeddedPool() {
  const driver = '@electric-sql/pglite'; // a variable, so Netlify's bundler leaves it out of the hosted function
  const { PGlite } = await import(driver);
  const dir = process.env.DATA_DIR || (import.meta.url ? fileURLToPath(new URL('../../../.data/coalts', import.meta.url)) : join(process.cwd(), '.data', 'coalts'));
  mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir, { parsers: { 1700: Number, 20: Number, 1082: (v) => v } });
  await db.waitReady;
  let tail = Promise.resolve();
  const lock = () => { let release; const before = tail; tail = new Promise((r) => { release = r; }); return before.then(() => release); };
  const run = async (text, params) => {
    if (!params?.length && /;\s*\S/.test(text)) { const out = await db.exec(text); return { rows: out.at(-1)?.rows ?? [] }; } // several statements (the table definitions)
    return db.query(text, params);
  };
  return {
    kind: 'embedded', on() {},
    async query(text, params) {
      const open = inTransaction.getStore();
      if (open) return run(text, params);
      const release = await lock(); try { return await run(text, params); } finally { release(); } },
    async connect() { const release = await lock(); return { query: run, release }; },
    async end() { await tail; await db.close(); },
  };
}

let pool;
async function getPool() {
  if (!pool) {
    pool = (async () => {
      if (embedded()) return embeddedPool();
      const c = connectionSettings();
      const p = new pg.Pool({
        connectionString: c.connectionString, ssl: c.ssl,
        max: Number(process.env.DB_POOL_MAX || 3), connectionTimeoutMillis: 10000, idleTimeoutMillis: 20000,
      });
      p.on('error', (e) => console.error('Idle database connection error:', e.message));
      return p;
    })();
    pool.catch(() => { pool = undefined; });
  }
  return pool;
}
export const closePool = async () => { if (pool) { const p = await pool; pool = undefined; await p.end(); } };
export const q = async (text, params) => (await (await getPool()).query(text, params)).rows;
export const one = async (text, params) => (await q(text, params))[0];
export async function tx(fn) {
  const pooled = await getPool();
  const client = await pooled.connect();
  const run = async (text, params) => (await client.query(text, params)).rows;
  try {
    await client.query('BEGIN');
    const out = await (pooled.kind === 'embedded' ? inTransaction.run(true, () => fn(run)) : fn(run));
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
