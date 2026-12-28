// Creates a starter .env the first time you run "npm run dev". Never overwrites an existing .env.
// With no DATABASE_URL the app uses its built-in database (folder .data), so nothing else has to be installed.
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const file = new URL('../.env', import.meta.url);
if (!existsSync(file)) {
  writeFileSync(file, `# Local demo settings (created automatically). Every line is optional.
JWT_SECRET=${randomBytes(32).toString('hex')}
DEMO_MODE=true

# Leave DATABASE_URL out to use the built-in database (data in the folder .data, nothing to install).
# To use PostgreSQL (Docker, an installed server, Neon or Supabase) remove the # and fill it in:
# DATABASE_URL=postgresql://ddu:ddu@localhost:5432/coalts
# SSL is automatic: off for localhost, on for hosted databases. Force it with DB_SSL=true or DB_SSL=false.
`);
  console.log('Created .env (built-in database, demo mode).');
}
