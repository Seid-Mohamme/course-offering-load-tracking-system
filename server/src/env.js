// Loads the .env file at the project root for local runs. Netlify and Vercel set variables themselves.
// Everything has a safe default for a demo on your own computer, so the app starts even with no .env at all.
import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// When the host bundles the code as CommonJS (Netlify), import.meta.url does not exist: there is no .env file there anyway.
const envFile = import.meta.url ? fileURLToPath(new URL('../../.env', import.meta.url)) : join(process.cwd(), '.env');
config({ path: envFile, quiet: true });
export const envFileFound = existsSync(envFile);

const hosted = !!(process.env.NETLIFY || process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const production = process.env.NODE_ENV === 'production';
const local = !hosted && !production;
const blank = (k) => !process.env[k]?.trim();

// No DATABASE_URL on your own computer: the built-in database (folder ".data") is used and the demo is switched on.
if (local && blank('DATABASE_URL') && blank('DEMO_MODE')) process.env.DEMO_MODE = 'true';

// A missing or short JWT_SECRET is replaced on your own computer, and on a demo site, by a stable secret derived from the database address.
// For real data set your own JWT_SECRET.
if ((process.env.JWT_SECRET ?? '').trim().length < 16 && (local || process.env.DEMO_MODE === 'true')) {
  const seed = process.env.DATABASE_URL?.trim() || (local ? `embedded:${envFile}` : '');
  if (seed) {
    process.env.JWT_SECRET = createHash('sha256').update(`coalts:${seed}`).digest('hex');
    if (local && !envFileFound && !globalThis.__coaltsNoticed) { globalThis.__coaltsNoticed = true; console.log(`No .env file at ${envFile}: using the built-in demo settings.`); }
  }
}
