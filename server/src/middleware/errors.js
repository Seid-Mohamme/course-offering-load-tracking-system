import { describeDbError } from '../db/db.js';

export function errors(err, req, res, next) {
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.code === '23505') return res.status(409).json({ error: 'That record already exists' });
  if (['23503', '23514', '22P02', '22007'].includes(err.code)) return res.status(400).json({ error: 'Invalid value' });
  console.error(err);
  const db = describeDbError(err);
  if (db) return res.status(503).json({ error: `Cannot reach the database: ${db[0]}. ${db[1]}`, database: false });
  if (err.code === '42P01' || err.code === '42703') {
    return res.status(503).json({ error: 'The database tables are missing or out of date. Run "npm run db:setup" (or set DEMO_MODE=true to create them automatically).' });
  }
  res.status(500).json({ error: 'Server error' });
}
