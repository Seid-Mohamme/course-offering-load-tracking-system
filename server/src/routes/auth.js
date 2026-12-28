import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { q, one, tx, embedded } from '../db/db.js';
import { createAdmin } from '../db/bootstrap.js';
import { fail, text, emailOf } from '../common.js';
import { secret } from '../middleware/auth.js';
import { DEMO_PASSWORDS, demoMode } from '../services/demo.js';
import { RANKS } from '../services/calc.js';
import { SIGNERS, TERM_NAMES } from '../services/agreement.js';

export const publicAuth = express.Router();
const attempts = new Map(); // slows password guessing (per server instance)

publicAuth.post('/auth/login', async (req, res) => {
  const { username = '', password = '' } = req.body ?? {};
  secret(); // fail early, with a clear message, when the server is not configured
  const key = String(username).trim().toLowerCase();
  const a = attempts.get(key);
  if (a && a.count >= 5 && Date.now() - a.at < 60_000) fail(429, 'Too many attempts. Wait one minute.');
  const user = await one('SELECT * FROM users WHERE username=$1 OR lower(email)=$1 ORDER BY (username=$1) DESC LIMIT 1', [key]);
  if (!user || !user.active || !bcrypt.compareSync(String(password), user.password_hash)) {
    attempts.set(key, { count: (a && Date.now() - a.at < 60_000 ? a.count : 0) + 1, at: Date.now() });
    fail(401, 'Wrong email / staff ID or password');
  }
  attempts.delete(key);
  res.json({ token: jwt.sign({ id: user.id }, secret(), { expiresIn: '8h' }) });
});

// Filled only when DEMO_MODE=true. Usernames and roles only, never staff names.
// First-run setup of a real (non-demo) installation: the first System Administrator, protected by SETUP_KEY.
publicAuth.get('/auth/setup', async (req, res) => {
  const needsSetup = !demoMode() && !(await one("SELECT 1 AS ok FROM users WHERE role='admin' LIMIT 1"));
  res.json({ needsSetup, demo: demoMode(), keyConfigured: (process.env.SETUP_KEY ?? '').length >= 8 });
});
const sameKey = (a, b) => { const [x, y] = [a, b].map((v) => createHash('sha256').update(String(v)).digest()); return timingSafeEqual(x, y); };
publicAuth.post('/auth/setup', async (req, res) => {
  if (demoMode()) fail(403, 'This is a demo: the demo accounts already exist');
  const key = process.env.SETUP_KEY ?? '';
  if (key.length < 8) fail(403, 'SETUP_KEY is not set on the server (8+ characters). Add it to the environment variables, redeploy, and try again.');
  const a = attempts.get('setup');
  if (a && a.count >= 5 && Date.now() - a.at < 60_000) fail(429, 'Too many attempts. Wait one minute.');
  const b = req.body ?? {};
  if (!sameKey(b.setup_key ?? '', key)) {
    attempts.set('setup', { count: (a && Date.now() - a.at < 60_000 ? a.count : 0) + 1, at: Date.now() });
    fail(403, 'The setup key is wrong');
  }
  const username = text(b.username, 'Username', { required: true, max: 60 }).toLowerCase();
  const email = emailOf(b.email);
  if (String(b.password ?? '').length < 10) fail(400, 'Choose a password of 10 or more characters');
  const created = await tx(async (run) => {
    await run('SELECT pg_advisory_xact_lock(727002)');
    return createAdmin(run, { username, email, password: String(b.password), full_name: text(b.full_name, 'Name', { max: 100 }) });
  });
  if (!created) fail(409, 'A System Administrator already exists. Sign in instead.');
  const user = await one('SELECT id FROM users WHERE username=$1', [username]);
  await q("INSERT INTO audit_log (username, action, detail) VALUES ($1,'First-run setup','System Administrator created')", [username]);
  res.json({ token: jwt.sign({ id: user.id }, secret(), { expiresIn: '8h' }) });
});

publicAuth.get('/auth/demo', async (req, res) => {
  if (!demoMode()) return res.json([]);
  const users = await q(`SELECT COALESCE(email, username) AS username, role, dept_code FROM users WHERE active AND NOT must_change
    ORDER BY array_position(ARRAY['admin','committee','department_head','school_dean','finance','registrar','deputy_director','director','instructor'], role), users.username`);
  const seen = {};
  res.json(users.filter((u) => (seen[u.role] = (seen[u.role] ?? 0) + 1) <= (u.role === 'instructor' ? 3 : 5)).map((u) => ({ ...u, password: DEMO_PASSWORDS[u.role] })));
});

export const account = express.Router();

account.get('/me', async (req, res) => {
  const staff = req.user.staff_id ? await one('SELECT * FROM staff WHERE id=$1', [req.user.staff_id]) : null;
  const unread = (await one('SELECT count(*)::int AS c FROM notifications WHERE user_id=$1 AND NOT is_read', [req.user.id])).c;
  const departments = await q('SELECT * FROM departments ORDER BY sort');
  res.json({ ...req.user, staff, unread, departments, demo: demoMode(), ranks: RANKS, signers: SIGNERS, terms: TERM_NAMES });
});
account.post('/auth/password', async (req, res) => {
  if (demoMode()) fail(403, 'Passwords cannot be changed in demo mode');
  const { current = '', next = '' } = req.body ?? {};
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!bcrypt.compareSync(String(current), u.password_hash)) fail(400, 'Current password is wrong');
  if (String(next).length < 8 || next === current) fail(400, 'New password needs 8+ characters and must differ');
  await q('UPDATE users SET password_hash=$1, must_change=false WHERE id=$2', [bcrypt.hashSync(String(next), 10), req.user.id]);
  res.json({ ok: true });
});
account.put('/profile', async (req, res) => {
  if (!req.user.staff_id) fail(400, 'This account has no staff profile');
  const b = req.body ?? {};
  await q('UPDATE staff SET phone=$1, qualification=$2, specialization=$3 WHERE id=$4',
    [text(b.phone, 'Phone', { max: 30 }), text(b.qualification, 'Qualification'), text(b.specialization, 'Specialization'), req.user.staff_id]);
  res.json({ ok: true });
});
account.get('/notifications', async (req, res) => res.json(await q('SELECT * FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [req.user.id])));
account.post('/notifications/read', async (req, res) => {
  await q('UPDATE notifications SET is_read=true WHERE user_id=$1', [req.user.id]);
  res.json({ ok: true });
});
