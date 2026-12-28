import './env.js'; // also on Netlify / Vercel: fills in safe defaults for demo mode
import express from 'express';
import { q, describeDbError, embedded } from './db/db.js';
import { ensureReady } from './db/bootstrap.js';
import { demoMode } from './services/demo.js';
import { authenticate } from './middleware/auth.js';
import { errors } from './middleware/errors.js';
import { publicAuth, account } from './routes/auth.js';
import { people } from './routes/people.js';
import { courses } from './routes/courses.js';
import { loads } from './routes/loads.js';
import { agreements } from './routes/agreements.js';
import { interest } from './routes/interest.js';
import { site } from './routes/public.js';
import { announcements } from './routes/announcements.js';
import { review } from './routes/review.js';
import { schedule } from './routes/schedule.js';
import { adminTools } from './routes/admin.js';

const api = express.Router();
api.get('/health', async (req, res) => {
  try { await ensureReady(); await q('SELECT 1'); res.json({ ok: true, database: 'connected', engine: embedded() ? 'built-in (folder .data)' : 'PostgreSQL', demo: demoMode() }); }
  catch (e) {
    const d = describeDbError(e);
    res.status(503).json({ ok: false, database: 'unreachable', error: d ? `${d[0]}. ${d[1]}` : e.message });
  }
});
api.use(async (req, res, next) => { await ensureReady(); next(); }); // demo mode builds the database on first use
api.use(publicAuth, site);
api.use(authenticate); // everything below needs a signed-in user
api.use(account, people, courses, interest, loads, agreements, announcements, adminTools, review, schedule);
api.use((req, res) => res.status(404).json({ error: 'Not found' }));

export const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
  next();
});
app.use(express.json({ limit: '5mb' }));
app.use(['/api', '/.netlify/functions/api'], api);
app.use(errors);
