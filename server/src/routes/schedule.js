// Academic calendar and class schedule: CSV templates, upload by department heads (or the committee), public display.
import express from 'express';
import { q, one, tx } from '../db/db.js';
import { fail, audit, getPeriod } from '../common.js';
import { allow } from '../middleware/auth.js';
import { courseKey } from '../services/matching.js';

export const schedule = express.Router();
const uploaders = allow('registrar'); // only the registrar uploads the calendar and the class schedule
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = { lecture: 'lecture', lec: 'lecture', lab: 'lab', laboratory: 'lab', tutorial: 'tutorial', tut: 'tutorial' };
const CATEGORIES = ['Registration', 'Classes', 'Exam', 'Holiday', 'Deadline', 'Break', 'General'];

export function parseCsv(textIn) {
  const lines = String(textIn ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) fail(400, 'The file is empty');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  return lines.map((l) => {
    const cells = []; let cur = '', quoted = false;
    for (const ch of l) { if (ch === '"') quoted = !quoted; else if (ch === sep && !quoted) { cells.push(cur.trim()); cur = ''; } else cur += ch; }
    cells.push(cur.trim()); return cells;
  });
}
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const time = (v) => { const m = /^(\d{1,2})[:.](\d{2})$/.exec(v); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null; };
const dayNo = (v) => { const i = DAYS.findIndex((d) => d.toLowerCase().startsWith(String(v).toLowerCase().slice(0, 3)) && String(v).length >= 3); return i < 0 ? null : i + 1; };

schedule.get('/templates/calendar', (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="academic-calendar-template.csv"' });
  res.send(`title,start_date,end_date,category,note\nRegistration for Semester 1,2026-09-07,2026-09-18,Registration,Late registration with a fee afterwards\nClasses begin,2026-09-21,,Classes,\nMid-semester exams,2026-11-09,2026-11-20,Exam,\n# category is one of: ${CATEGORIES.join(', ')}. Dates are YYYY-MM-DD. end_date and note may be empty. Delete the example rows and this line.\n`);
});
schedule.get('/templates/schedule', (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="class-schedule-template.csv"' });
  res.send(`course,class_year,section,type,day,start,end,room\nDatabase Systems,3,A,Lecture,Monday,08:30,10:30,B201\nDatabase Systems,3,A,Lab,Wednesday,14:00,17:00,Lab 3\n# type: Lecture, Lab or Tutorial. day: Monday to Sunday. Times are 24-hour HH:MM. The course name must match the course offered in that period. Delete the example rows and this line.\n`);
});

schedule.post('/calendar/import', uploaders, async (req, res) => {
  const rows = parseCsv(req.body.csv).filter((r) => !String(r[0]).startsWith('#'));
  if (/^title$/i.test(rows[0]?.[0])) rows.shift();
  if (rows.length > 500) fail(400, 'At most 500 events at a time');
  const out = { added: 0, skipped: [] };
  await tx(async (run) => {
    if (req.body.replace) await run('DELETE FROM calendar_events');
    for (const [i, [title, start, end = '', cat = 'General', note = '']] of rows.entries()) {
      if (!title) { out.skipped.push(`Row ${i + 1}: title is empty`); continue; }
      if (!isDate(start)) { out.skipped.push(`Row ${i + 1} (${title}): start date must be YYYY-MM-DD`); continue; }
      if (end && (!isDate(end) || end < start)) { out.skipped.push(`Row ${i + 1} (${title}): end date is not valid`); continue; }
      const category = CATEGORIES.find((c) => c.toLowerCase() === cat.toLowerCase()) ?? 'General';
      await run('INSERT INTO calendar_events (title, start_date, end_date, category, note, created_by) VALUES ($1,$2,$3,$4,$5,$6)', [title.slice(0, 160), start, end || null, category, note.slice(0, 300), req.user.username]);
      out.added++;
    }
  });
  await audit(req, 'Uploaded academic calendar', `${out.added} events, ${out.skipped.length} skipped`);
  res.json(out);
});
schedule.get('/calendar', async (req, res) => res.json(await q('SELECT * FROM calendar_events ORDER BY start_date, id')));
schedule.delete('/calendar/:id', uploaders, async (req, res) => {
  await q('DELETE FROM calendar_events WHERE id=$1', [Number(req.params.id)]);
  await audit(req, 'Deleted calendar event', `#${req.params.id}`);
  res.json({ ok: true });
});

// A head uploads the schedule of the own department; the committee may upload for any department.
schedule.post('/periods/:id/schedule/import', uploaders, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const dept = String(req.body.dept ?? '').toUpperCase();
  if (!(await one('SELECT 1 AS ok FROM departments WHERE code=$1', [dept]))) fail(400, 'Choose a department');
  const rows = parseCsv(req.body.csv).filter((r) => !String(r[0]).startsWith('#'));
  if (/^course$/i.test(rows[0]?.[0])) rows.shift();
  if (rows.length > 1500) fail(400, 'At most 1500 rows at a time');
  const offered = new Set((await q('SELECT title FROM offerings WHERE period_id=$1 AND school_dept=$2', [period.id, dept])).map((o) => courseKey(o.title)));
  const out = { added: 0, skipped: [], unmatched: [] };
  await tx(async (run) => {
    await run('DELETE FROM class_schedule WHERE period_id=$1 AND dept_code=$2', [period.id, dept]);
    for (const [i, [course, year = '', section = '', type = 'Lecture', day = '', start = '', end = '', room = '']] of rows.entries()) {
      const where = `Row ${i + 1} (${course || 'no course'})`;
      const kind = KINDS[type.toLowerCase()]; const d = dayNo(day); const s = time(start); const e = time(end);
      if (!course) { out.skipped.push(`${where}: course is empty`); continue; }
      if (!kind) { out.skipped.push(`${where}: type must be Lecture, Lab or Tutorial`); continue; }
      if (!d) { out.skipped.push(`${where}: day must be Monday to Sunday`); continue; }
      if (!s || !e || s >= e) { out.skipped.push(`${where}: times must be HH:MM and the end after the start`); continue; }
      if (!offered.has(courseKey(course)) && !out.unmatched.includes(course)) out.unmatched.push(course);
      await run('INSERT INTO class_schedule (period_id, dept_code, course_title, course_key, class_year, section, kind, day, start_time, end_time, room, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [period.id, dept, course.slice(0, 160), courseKey(course), Number(year) || null, section.slice(0, 20), kind, d, s, e, room.slice(0, 40), req.user.username]);
      out.added++;
    }
  });
  await audit(req, 'Uploaded class schedule', `${dept} ${period.year}/${period.term}/${period.program}: ${out.added} slots`);
  res.json(out);
});
// Signed-in view for everyone: the registrar and committee see all uploads; a head the own department; an instructor only the own approved courses.
schedule.get('/periods/:id/schedule', async (req, res) => {
  const period = await getPeriod(req.params.id);
  const role = req.user.role;
  if (role === 'admin') fail(403, 'Not allowed');
  const dept = role === 'department_head' ? req.user.dept_code : null;
  const rows = await q('SELECT * FROM class_schedule WHERE period_id=$1 AND ($2::text IS NULL OR dept_code=$2) ORDER BY dept_code, class_year NULLS LAST, day, start_time', [period.id, dept]);
  const offered = await q(`SELECT o.title, o.school_dept, o.staff_id, s.name, COALESCE(r.status,'draft') AS review FROM offerings o LEFT JOIN staff s ON s.id=o.staff_id
    LEFT JOIN offering_reviews r ON r.period_id=o.period_id AND r.dept_code=o.school_dept WHERE o.period_id=$1`, [period.id]);
  const out = rows.map((r) => {
    const o = offered.find((x) => x.school_dept === r.dept_code && courseKey(x.title) === r.course_key);
    return { ...r, day_name: DAYS[r.day - 1], instructor: o?.name ?? null, matched: !!o, mine: !!o && o.staff_id === req.user.staff_id, published: o?.review === 'approved' };
  });
  res.json(role === 'instructor' ? out.filter((r) => r.mine && r.published) : ['finance', 'school_dean'].includes(role) ? out.filter((r) => r.published) : out);
});
schedule.delete('/periods/:id/schedule', uploaders, async (req, res) => {
  const dept = String(req.query.dept ?? '').toUpperCase();
  await q('DELETE FROM class_schedule WHERE period_id=$1 AND dept_code=$2', [Number(req.params.id), dept]);
  await audit(req, 'Cleared class schedule', `${dept} period ${req.params.id}`);
  res.json({ ok: true });
});
