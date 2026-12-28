import express from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { q, one, tx } from '../db/db.js';
import { fail, text, oneOf, emailOf, newPassword, audit } from '../common.js';
import { head, admin, staffEditors } from '../middleware/auth.js';
import { RANKS } from '../services/calc.js';

export const people = express.Router();

people.get('/staff', async (req, res) => {
  const all = await q('SELECT s.*, u.email, u.id AS user_id FROM staff s LEFT JOIN users u ON u.staff_id=s.id ORDER BY s.id');
  res.json(req.user.role === 'instructor' ? all.filter((s) => s.id === req.user.staff_id) : all);
});
const staffFields = (b) => [
  text(b.staff_no, 'Staff ID', { required: true }), text(b.name, 'Name', { required: true }), String(b.title ?? ''),
  text(b.department, 'Department') || 'Information Technology', text(b.qualification, 'Qualification'), text(b.specialization, 'Specialization'),
  b.rank ? oneOf(b.rank, Object.keys(RANKS), 'rank') : null,
  oneOf(b.position ?? 'none', ['none', 'dept_head', 'coordinator', 'school_dean'], 'position'),
  oneOf(b.status ?? 'active', ['active', 'requested', 'study_leave', 'maternity_leave', 'inactive'], 'status'),
  text(b.phone, 'Phone', { max: 30 }), String(b.dept_code || 'IT').toUpperCase(),
];
const COLS = 'staff_no,name,title,department,qualification,specialization,rank,position,status,phone,dept_code';
const withDeptName = async (f) => { f[3] = (await one('SELECT name FROM departments WHERE code=$1', [f[10]]))?.name ?? fail(400, 'Choose a department'); return f; };

// Staff records are added by the System Administrator (with a login) or by a department head (record only; the administrator adds the login later).
people.post('/staff', staffEditors, async (req, res) => {
  const f = await withDeptName(staffFields(req.body));
  const email = emailOf(req.body.email);
  const makeLogin = req.user.role === 'admin' && req.body.password;
  const password = makeLogin ? newPassword(req.body.password) : null;
  await tx(async (run) => {
    const [s] = await run(`INSERT INTO staff (${COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, f);
    if (f[6]) await run("INSERT INTO rank_history (staff_id, rank, note, changed_by) VALUES ($1,$2,'Rank when added',$3)", [s.id, f[6], req.user.username]);
    if (makeLogin) await run("INSERT INTO users (username,password_hash,role,staff_id,email) VALUES ($1,$2,'instructor',$3,$4)",
      [f[0].toLowerCase(), bcrypt.hashSync(password, 10), s.id, email]);
  });
  await audit(req, 'Added staff', f[1]);
  res.json({ ok: true });
});
people.put('/staff/:id', staffEditors, async (req, res) => {
  const f = await withDeptName(staffFields(req.body));
  const email = emailOf(req.body.email);
  const before = await one('SELECT rank FROM staff WHERE id=$1', [Number(req.params.id)]);
  await tx(async (run) => {
    if (before && (before.rank ?? null) !== (f[6] ?? null)) {
      await run('INSERT INTO rank_history (staff_id, rank, effective_year, note, changed_by) VALUES ($1,$2,$3,$4,$5)', [Number(req.params.id), f[6], new Date().getFullYear(), 'Rank changed', req.user.username]);
    }
    await run('UPDATE users SET email=$1 WHERE staff_id=$2', [email, Number(req.params.id)]);
    await run(`UPDATE staff SET (${COLS}) = ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) WHERE id=$12`, [...f, Number(req.params.id)]);
  });
  await audit(req, 'Updated staff', f.join(' | '));
  res.json({ ok: true });
});

// ---- sign-in accounts
people.get('/users', admin, async (req, res) => res.json(await q(`SELECT u.id, u.username, u.email, u.role, u.active, u.must_change, u.dept_code, u.full_name,
  s.title || s.name AS name FROM users u LEFT JOIN staff s ON s.id=u.staff_id ORDER BY (u.role='instructor'), u.username`)));
people.post('/users', admin, async (req, res) => {
  const b = req.body;
  const password = newPassword(b.password);
  let username, role, staffId = null, dept = null;
  if (b.staff_id) { // account for an instructor who has none yet
    const s = (await one('SELECT * FROM staff WHERE id=$1', [Number(b.staff_id)])) ?? fail(404, 'Instructor not found');
    if (await one('SELECT 1 FROM users WHERE staff_id=$1', [s.id])) fail(409, 'This instructor already has an account');
    [username, role, staffId] = [s.staff_no.toLowerCase(), 'instructor', s.id];
  } else {
    username = text(b.username, 'Username', { required: true }).toLowerCase();
    role = oneOf(b.role, ['admin', 'department_head', 'school_dean', 'finance', 'committee', 'registrar', 'deputy_director', 'director'], 'role');
    if (role === 'department_head') dept = (await one('SELECT code FROM departments WHERE code=$1', [String(b.dept_code ?? '').toUpperCase()]))?.code ?? fail(400, 'Choose the department of this head');
  }
  await q('INSERT INTO users (username,password_hash,role,staff_id,email,dept_code,full_name) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [username, bcrypt.hashSync(password, 10), role, staffId, emailOf(b.email), dept, text(b.full_name, 'Name', { max: 100 })]);
  await audit(req, 'Created account', `${username} (${role})`);
  res.json({ ok: true });
});
export const tempPassword = () => { // 10 characters, no look-alikes (0/O, 1/l/I)
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return [...randomBytes(10)].map((x) => chars[x % chars.length]).join('');
};
people.patch('/users/:id', admin, async (req, res) => {
  const id = Number(req.params.id);
  const user = (await one('SELECT * FROM users WHERE id=$1', [id])) ?? fail(404, 'Account not found');
  const out = { ok: true };
  if (req.body.reset || req.body.password !== undefined) {
    if (id === req.user.id) fail(400, 'Use "Password" to change your own password');
    const password = req.body.reset ? tempPassword() : newPassword(req.body.password);
    await q('UPDATE users SET password_hash=$1, must_change=true WHERE id=$2', [bcrypt.hashSync(password, 10), id]);
    await audit(req, 'Reset password', user.username);
    if (req.body.reset) out.password = password; // shown once to the administrator
  }
  if (req.body.active !== undefined) {
    if (id === req.user.id) fail(400, 'You cannot disable your own account');
    await q('UPDATE users SET active=$1 WHERE id=$2', [!!req.body.active, id]);
    await audit(req, req.body.active ? 'Enabled account' : 'Disabled account', user.username);
  }
  if (req.body.full_name !== undefined || req.body.email !== undefined) {
    await q('UPDATE users SET full_name=$1, email=$2 WHERE id=$3', [text(req.body.full_name ?? user.full_name, 'Name', { max: 100 }), req.body.email !== undefined ? emailOf(req.body.email) : user.email, id]);
    await audit(req, 'Updated account', user.username);
  }
  res.json(out);
});

// ---- academic rank history
people.get('/staff/:id/ranks', async (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role === 'instructor' && req.user.staff_id !== id) fail(403, 'Not allowed');
  res.json(await q('SELECT * FROM rank_history WHERE staff_id=$1 ORDER BY COALESCE(effective_year, 0) DESC, id DESC', [id]));
});
people.post('/staff/:id/ranks', head, async (req, res) => {
  const id = Number(req.params.id);
  const rank = oneOf(req.body.rank, Object.keys(RANKS), 'rank');
  const year = Math.round(Number(req.body.effective_year));
  if (!(year >= 1990 && year <= 2100)) fail(400, 'Enter the year the rank started (Gregorian, for example 2017)');
  await q('INSERT INTO rank_history (staff_id, rank, effective_year, note, changed_by) VALUES ($1,$2,$3,$4,$5)', [id, rank, year, text(req.body.note, 'Note', { max: 300 }), req.user.username]);
  await audit(req, 'Added rank history', `staff ${id}: ${rank} from ${year}`);
  res.json({ ok: true });
});
