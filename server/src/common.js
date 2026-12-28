// Small helpers shared by the routes.
import { q, one } from './db/db.js';
import { DEFAULT_SETTINGS } from './services/calc.js';

export const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
export const num = (v, name, { nullable = false } = {}) => {
  if (v === '' || v === null || v === undefined) return nullable ? null : 0;
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0 || x > 100000) fail(400, `${name} must be a number of 0 or more`);
  return x;
};
export const oneOf = (v, list, name) => (list.includes(v) ? v : fail(400, `Invalid ${name}`));
export const text = (v, name, { required = false, max = 200 } = {}) => {
  const s = String(v ?? '').trim().slice(0, max);
  if (required && !s) fail(400, `${name} is required`);
  return s;
};
export const emailOf = (v) => {
  const e = String(v ?? '').trim().toLowerCase();
  return !e ? null : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : fail(400, 'Enter a valid email');
};
export const newPassword = (v) => (String(v ?? '').length >= 8 ? String(v) : fail(400, 'Temporary password needs 8+ characters'));
export const audit = (req, action, detail = '') => q('INSERT INTO audit_log (username, action, detail) VALUES ($1,$2,$3)',
  [req.user?.username ?? '-', action, typeof detail === 'string' ? detail : JSON.stringify(detail)]);
export const getSettings = async () => ({ ...DEFAULT_SETTINGS, ...(await one('SELECT data FROM settings WHERE id=1'))?.data });
export const getPeriod = async (id) => (await one('SELECT * FROM periods WHERE id=$1', [Number(id) || 0])) ?? fail(404, 'Period not found');
export const periodName = (p) => `${p.year} ${p.term === 3 ? 'Summer' : `Semester ${p.term}`} ${p.program}`;
