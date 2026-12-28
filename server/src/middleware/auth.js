import jwt from 'jsonwebtoken';
import { one } from '../db/db.js';
import { fail } from '../common.js';

export const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) fail(500, 'JWT_SECRET is missing or too short (it needs 16+ characters). Add a line JWT_SECRET=<long random text> to the .env file in the project folder (next to package.json), or set DEMO_MODE=true for a demo, then restart.');
  return s;
};

export async function authenticate(req, res, next) {
  let payload;
  try { payload = jwt.verify((req.headers.authorization ?? '').replace('Bearer ', ''), secret()); }
  catch (e) { if (e.status) throw e; fail(401, 'Please sign in'); }
  req.user = await one('SELECT id, username, role, staff_id, must_change, dept_code, full_name FROM users WHERE id=$1 AND active', [payload.id]);
  if (!req.user) fail(401, 'Please sign in');
  if (req.user.must_change && !['/me', '/auth/password'].includes(req.path)) fail(403, 'Change your password first');
  next();
}

export const allow = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : fail(403, 'Your role cannot do this'));
export const head = allow('department_head');
export const admin = allow('admin');
export const staffEditors = allow('admin', 'department_head');
export const committee = allow('committee');
export const offeringStaff = allow('committee', 'department_head');
export const management = allow('department_head', 'school_dean');
export const own = (req, staffId) => (req.user.role !== 'instructor' || req.user.staff_id === staffId || fail(403, 'Not allowed'));
