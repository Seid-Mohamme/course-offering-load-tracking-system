// System Administrator tools: overview, accounts for all staff at once, staff list import.
import express from 'express';
import bcrypt from 'bcryptjs';
import { q, one, tx, embedded } from '../db/db.js';
import { fail, emailOf, audit } from '../common.js';
import { admin, staffEditors } from '../middleware/auth.js';
import { demoMode } from '../services/demo.js';
import { RANKS } from '../services/calc.js';
import { tempPassword } from './people.js';

export const adminTools = express.Router();

adminTools.get('/admin/overview', admin, async (req, res) => {
  const roles = await q('SELECT role, count(*)::int AS accounts, count(*) FILTER (WHERE active)::int AS active FROM users GROUP BY role ORDER BY role');
  const staff = await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.staff_id = staff.id))::int AS without_login FROM staff WHERE status <> 'inactive'`);
  const warnings = [];
  if (demoMode()) warnings.push('DEMO_MODE is on: the demo accounts and their public passwords exist. Set DEMO_MODE=false before real use.');
  if (embedded()) warnings.push('The built-in database is in use. It is meant for testing on one computer. A hosted site needs DATABASE_URL (Neon, Supabase, ...).');
  if ((process.env.JWT_SECRET ?? '').length < 32) warnings.push('JWT_SECRET is short or derived. Set a long random JWT_SECRET.');
  if (staff.without_login > 0) warnings.push(`${staff.without_login} instructor(s) have no login yet. Use "Create logins for all staff" on User accounts.`);
  res.json({ roles, staff, engine: embedded() ? 'Built-in database' : 'PostgreSQL', demo: demoMode(), warnings,
    schema: (await one('SELECT version FROM schema_meta WHERE id=1'))?.version,
    recent: await q('SELECT username, action, detail, at FROM audit_log ORDER BY id DESC LIMIT 8') });
});

// One login for every instructor who has none. The temporary passwords are returned once, to hand out.
adminTools.post('/users/bulk-staff', admin, async (req, res) => {
  const made = await tx(async (run) => {
    const list = await run(`SELECT s.id, s.staff_no, s.name FROM staff s WHERE s.status <> 'inactive' AND NOT EXISTS (SELECT 1 FROM users u WHERE u.staff_id = s.id)
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.username = lower(s.staff_no)) ORDER BY s.staff_no`);
    const out = [];
    for (const s of list) {
      const password = tempPassword();
      await run("INSERT INTO users (username, password_hash, role, staff_id, must_change) VALUES ($1,$2,'instructor',$3,true)", [s.staff_no.toLowerCase(), bcrypt.hashSync(password, 8), s.id]);
      out.push({ staff_no: s.staff_no, name: s.name, username: s.staff_no.toLowerCase(), password });
    }
    return out;
  });
  await audit(req, 'Created logins for staff', `${made.length} accounts`);
  res.json({ created: made });
});

// Staff list from a spreadsheet saved as CSV: staff_no, name, dept (IT / CS / SE), title, email, rank.
adminTools.get('/templates/staff', staffEditors, (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="instructors-template.csv"' });
  res.send(`staff_no,name,dept,title,email,rank\nDDU-0101,Abebe Kebede,CS,Mr.,abebe@ddu.edu.et,lecturer\nDDU-0102,Sara Tesfaye,CS,Ms.,,asst_lecturer\n# dept: IT, CS or SE (a department head can only add the own department). rank (optional): ${Object.keys(RANKS).join(', ')}. title and email may be empty. Delete the example rows and this line.\n`);
});

// Instructors from a spreadsheet saved as CSV. The administrator may add any department (and create logins);
// a department head adds only the own department's instructors.
adminTools.post('/staff/import', staffEditors, async (req, res) => {
  const lines = String(req.body.csv ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!lines.length) fail(400, 'Paste the staff list first');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const rows = lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')));
  if (/^staff/i.test(rows[0][0])) rows.shift(); // header row
  if (rows.length > 500) fail(400, 'At most 500 rows at a time');
  const depts = new Map((await q('SELECT code, name FROM departments')).map((d) => [d.code, d.name]));
  const result = { created: [], skipped: [], accounts: [] };
  await tx(async (run) => {
    for (const [i, [no, name, dept = 'IT', title = '', email = '', rank = '']] of rows.entries()) {
      const where = `Row ${i + 1}`;
      const code = (dept || (req.user.dept_code ?? 'IT')).toUpperCase();
      if (req.user.role === 'department_head' && code !== req.user.dept_code) { result.skipped.push(`${where} (${no}): you can only add ${req.user.dept_code} instructors`); continue; }
      if (!no || !name) { result.skipped.push(`${where}: staff ID and name are required`); continue; }
      if (!depts.has(code)) { result.skipped.push(`${where} (${no}): department must be IT, CS or SE`); continue; }
      if (rank && !RANKS[rank]) { result.skipped.push(`${where} (${no}): unknown rank "${rank}"`); continue; }
      if ((await run('SELECT 1 FROM staff WHERE staff_no=$1', [no])).length) { result.skipped.push(`${where} (${no}): already exists`); continue; }
      let mail = null; try { mail = emailOf(email); } catch { result.skipped.push(`${where} (${no}): email is not valid`); continue; }
      const [s] = await run(`INSERT INTO staff (staff_no, name, title, department, dept_code, rank) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [no, name, title, depts.get(code), code, rank || null]);
      if (rank) await run("INSERT INTO rank_history (staff_id, rank, note, changed_by) VALUES ($1,$2,'Rank when added',$3)", [s.id, rank, req.user.username]);
      result.created.push(no);
      if (req.body.create_accounts && req.user.role === 'admin') {
        if ((await run('SELECT 1 FROM users WHERE username=$1 OR ($2::text IS NOT NULL AND lower(email)=$2)', [no.toLowerCase(), mail])).length) {
          result.skipped.push(`${where} (${no}): staff added, but the login name or email is already used`); continue;
        }
        const password = tempPassword();
        await run("INSERT INTO users (username, password_hash, role, staff_id, email, must_change) VALUES ($1,$2,'instructor',$3,$4,true)", [no.toLowerCase(), bcrypt.hashSync(password, 8), s.id, mail]);
        result.accounts.push({ staff_no: no, name, username: no.toLowerCase(), password });
      }
    }
  });
  await audit(req, 'Imported staff', `${result.created.length} added, ${result.skipped.length} skipped`);
  res.json(result);
});
