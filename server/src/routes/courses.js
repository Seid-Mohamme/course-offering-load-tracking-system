// Course catalog, course offering, applications and Excel import.
import express from 'express';
import { q, one, tx } from '../db/db.js';
import { fail, num, text, audit, getSettings, getPeriod, periodName } from '../common.js';
import { committee, allow } from '../middleware/auth.js';
import { courseLoad, round2, eligible, regularLoad } from '../services/calc.js';
import { rankInstructors } from '../services/ranking.js';
import { rankingData } from '../services/loads.js';
import { parseOffering } from '../services/excel.js';
import { toDeptHead } from '../services/notify.js';
import { parseCsv } from './schedule.js';
import { reopen, fullyApproved } from '../services/review.js';
import { courseKey } from '../services/matching.js';
import { DAYS } from './schedule.js';

export const courses = express.Router();
const allowAssign = allow('committee');

// The three departments of the school share one course offering, managed by the school-level committee.
const deptOf = async (v) => (await one('SELECT code FROM departments WHERE code=$1', [String(v ?? '').toUpperCase()]))?.code ?? fail(400, 'Choose a department');
courses.get('/departments', async (req, res) => res.json(await q('SELECT * FROM departments ORDER BY sort')));

// ---- catalog
const catalogFields = async (b) => [
  text(b.code, 'Code', { max: 20 }) || null, text(b.title, 'Course title', { required: true }), text(b.dept, 'Offered by') || 'IT',
  num(b.cr_hr, 'Credit hours'), num(b.ects, 'ECTS', { nullable: true }), num(b.lec_hr, 'Lecture hours'), num(b.lab_hr, 'Lab hours'),
  num(b.tut_hr, 'Tutorial hours'), num(b.class_year, 'Class year', { nullable: true }), text(b.semr, 'Semester', { max: 4 }),
  !(b.active === false || b.active === 'false'), await deptOf(b.school_dept ?? 'IT'),
];
const CAT = 'code,title,dept,cr_hr,ects,lec_hr,lab_hr,tut_hr,class_year,semr,active,school_dept';
courses.get('/courses', async (req, res) => res.json(await q('SELECT * FROM courses ORDER BY school_dept, title')));
// Only a department head adds or uploads the courses of the own department (the central catalog, by batch and semester).
const headOnly = allow('department_head');
const ownDept = (req, b) => ({ ...b, school_dept: req.user.dept_code, dept: b.dept || req.user.dept_code });
courses.post('/courses', headOnly, async (req, res) => {
  const f = await catalogFields(ownDept(req, req.body));
  await q(`INSERT INTO courses (${CAT}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, f);
  await audit(req, 'Added course to catalog', f[1]);
  res.json({ ok: true });
});
courses.put('/courses/:id', headOnly, async (req, res) => {
  const old = (await one('SELECT school_dept FROM courses WHERE id=$1', [Number(req.params.id)])) ?? fail(404, 'Course not found');
  if (old.school_dept !== req.user.dept_code) fail(403, `Only the ${old.school_dept} department head can change this course`);
  const f = await catalogFields(ownDept(req, req.body));
  await q(`UPDATE courses SET (${CAT}) = ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) WHERE id=$13`, [...f, Number(req.params.id)]);
  await audit(req, 'Updated catalog course', f[1]);
  res.json({ ok: true });
});
courses.get('/templates/courses', headOnly, (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="courses-template.csv"' });
  res.send('code,title,class_year,semr,cr_hr,ects,lec_hr,lab_hr,tut_hr\nCoSc3041,Database Systems,3,I,3,5,2,3,0\nCoSc3052,Computer Networks,3,II,3,5,2,3,0\n# class_year is the batch (1 to 5). semr is I or II. ects may be empty. Courses are added to your own department; a title that already exists is updated. Delete the example rows and this line.\n');
});
courses.post('/courses/import', headOnly, async (req, res) => {
  const rows = parseCsv(req.body.csv).filter((r) => !String(r[0]).startsWith('#'));
  if (/^code$/i.test(rows[0]?.[0])) rows.shift();
  if (rows.length > 1000) fail(400, 'At most 1000 courses at a time');
  const out = { added: 0, updated: 0, skipped: [] };
  await tx(async (run) => {
    for (const [i, [code = '', title = '', year = '', semr = '', cr = '3', ects = '', lec = '2', lab = '0', tut = '0']] of rows.entries()) {
      const where = `Row ${i + 1} (${title || 'no title'})`;
      const n = (v) => (v === '' ? NaN : Number(v));
      if (!title) { out.skipped.push(`${where}: title is empty`); continue; }
      const sem = semr.toUpperCase();
      if (semr && !['I', 'II'].includes(sem)) { out.skipped.push(`${where}: semester must be I or II`); continue; }
      if (year && !(n(year) >= 1 && n(year) <= 7)) { out.skipped.push(`${where}: class year must be 1 to 7`); continue; }
      if ([cr, lec, lab, tut].some((v) => !(n(v) >= 0))) { out.skipped.push(`${where}: hours must be numbers`); continue; }
      const vals = [code.slice(0, 20) || null, title.slice(0, 200), req.user.dept_code, n(cr), ects === '' ? null : n(ects), n(lec), n(lab), n(tut), year === '' ? null : n(year), sem, true, req.user.dept_code];
      const old = await run('SELECT id FROM courses WHERE school_dept=$1 AND lower(title)=lower($2)', [req.user.dept_code, title]);
      if (old.length) { await run(`UPDATE courses SET (${CAT}) = ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) WHERE id=$13`, [...vals, old[0].id]); out.updated++; }
      else { await run(`INSERT INTO courses (${CAT}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, vals); out.added++; }
    }
  });
  await audit(req, 'Uploaded courses', `${req.user.dept_code}: ${out.added} added, ${out.updated} updated, ${out.skipped.length} skipped`);
  res.json(out);
});

// The committee offers the catalog courses of the semester for the period: all departments, every batch. Already offered courses are kept.
courses.post('/periods/:id/offer-from-catalog', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const dept = req.body.dept && req.body.dept !== 'ALL' ? await deptOf(req.body.dept) : null;
  const semr = period.term === 1 ? 'I' : period.term === 2 ? 'II' : null; // summer: every semester
  const done = await q(`INSERT INTO offerings (period_id,title,dept,school_dept,class_year,semr,cr_hr,lec_hr,lab_hr,tut_hr,lec_sec,lab_sec,tut_sec,course_id)
    SELECT $1, c.title, c.dept, c.school_dept, c.class_year, c.semr, c.cr_hr, c.lec_hr, c.lab_hr, c.tut_hr, 1, CASE WHEN c.lab_hr > 0 THEN 1 ELSE 0 END, CASE WHEN c.tut_hr > 0 THEN 1 ELSE 0 END, c.id
    FROM courses c WHERE c.active AND ($2::text IS NULL OR c.school_dept=$2) AND ($3::text IS NULL OR c.semr=$3 OR c.semr='')
      AND NOT EXISTS (SELECT 1 FROM offerings o WHERE o.period_id=$1 AND o.school_dept=c.school_dept AND lower(o.title)=lower(c.title))
    RETURNING id, school_dept`, [period.id, dept, semr]);
  for (const d of new Set(done.map((r) => r.school_dept))) await reopen(period.id, d);
  await audit(req, 'Offered courses from the catalog', `${periodName(period)} ${dept ?? 'all'}: ${done.length}`);
  res.json({ added: done.length });
});

// Offerings from a CSV file (the Excel sheet saved as CSV).
courses.get('/templates/offerings', committee, (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="course-offering-template.csv"' });
  res.send('title,dept,class_year,semr,cr_hr,lec_hr,lab_hr,tut_hr,lec_sec,lab_sec,tut_sec\nDatabase Systems,IT,3,I,3,2,3,0,1,2,0\nOperating Systems,CS,3,I,3,2,3,0,1,1,0\n# dept is IT, CS or SE. semr is I or II. *_sec is the number of sections. A course already offered in this period is skipped. Delete the example rows and this line.\n');
});
courses.post('/periods/:id/offerings/import-csv', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const rows = parseCsv(req.body.csv).filter((r) => !String(r[0]).startsWith('#'));
  if (/^title$/i.test(rows[0]?.[0])) rows.shift();
  if (rows.length > 1500) fail(400, 'At most 1500 rows at a time');
  const depts = new Set((await q('SELECT code FROM departments')).map((d) => d.code));
  const out = { added: 0, skipped: [] };
  await tx(async (run) => {
    for (const [i, [title = '', dept = '', year = '', semr = '', cr = '3', lec = '2', lab = '0', tut = '0', ls = '1', bs = '0', ts = '0']] of rows.entries()) {
      const where = `Row ${i + 1} (${title || 'no title'})`; const d = dept.toUpperCase(); const n = Number;
      if (!title) { out.skipped.push(`${where}: title is empty`); continue; }
      if (!depts.has(d)) { out.skipped.push(`${where}: department must be IT, CS or SE`); continue; }
      if ([cr, lec, lab, tut, ls, bs, ts].some((v) => !(n(v) >= 0))) { out.skipped.push(`${where}: hours and sections must be numbers`); continue; }
      if ((await run('SELECT 1 FROM offerings WHERE period_id=$1 AND school_dept=$2 AND lower(title)=lower($3)', [period.id, d, title])).length) { out.skipped.push(`${where}: already offered`); continue; }
      await run('INSERT INTO offerings (period_id,title,dept,school_dept,class_year,semr,cr_hr,lec_hr,lab_hr,tut_hr,lec_sec,lab_sec,tut_sec) VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [period.id, title.slice(0, 200), d, year === '' ? null : n(year), semr.toUpperCase(), n(cr), n(lec), n(lab), n(tut), n(ls), n(bs), n(ts)]);
      await reopen(period.id, d, run);
      out.added++;
    }
  });
  await audit(req, 'Uploaded course offering', `${periodName(period)}: ${out.added} added, ${out.skipped.length} skipped`);
  res.json(out);
});

// ---- the instructor's own approved courses (after the committee prepared and the department head approved)
courses.get('/my-offered', allow('instructor'), async (req, res) => {
  const settings = await getSettings();
  const rows = await q(`SELECT o.*, p.year, p.term, p.program FROM offerings o JOIN periods p ON p.id=o.period_id
    JOIN offering_reviews r ON r.period_id=o.period_id AND r.dept_code=o.school_dept AND r.status='approved'
    WHERE o.staff_id=$1 ORDER BY p.year DESC, p.term DESC, p.program, o.title`, [req.user.staff_id]);
  const slots = await q(`SELECT c.* FROM class_schedule c WHERE c.period_id = ANY($1::int[]) ORDER BY c.day, c.start_time`, [[...new Set(rows.map((o) => o.period_id))]]);
  res.json(rows.map((o) => ({ schedule: slots.filter((x) => x.period_id === o.period_id && x.dept_code === o.school_dept && x.course_key === courseKey(o.title))
      .map((x) => ({ day: DAYS[x.day - 1], start: x.start_time, end: x.end_time, kind: x.kind, section: x.section, room: x.room })),
    id: o.id, title: o.title, dept: o.school_dept, class_year: o.class_year, semr: o.semr, cr_hr: o.cr_hr,
    sections: `${o.lec_sec} / ${o.lab_sec} / ${o.tut_sec}`, load: round2(courseLoad(o, settings)), period: periodName(o), program: o.program, start_date: o.start_date })));
});

// Extension and summer: the instructor's own priority once the offering is published.
courses.get('/my-priority', allow('instructor'), async (req, res) => {
  const settings = await getSettings();
  const out = [];
  for (const program of ['extension', 'summer']) {
    const p = await one(`SELECT p.* FROM periods p WHERE p.program=$1 AND EXISTS (SELECT 1 FROM offering_reviews r WHERE r.period_id=p.id AND r.status='approved') ORDER BY p.year DESC, p.term DESC LIMIT 1`, [program]);
    if (!p || !(await fullyApproved(p.id))) continue;
    const ranked = rankInstructors((await rankingData(p, settings)).filter((x) => eligible(x.staff, p.program, settings)));
    const me = ranked.find((r) => r.staff.id === req.user.staff_id);
    if (me) out.push({ period: periodName(p), program, position: me.position, of: ranked.length, terms: me.terms.map((t) => ({ label: `${t.year} ${t.term === 3 ? 'Summer' : `Sem ${t.term}`}`, load: t.load })), current: me.currentAdditional, total: round2(me.pastLoad + me.currentAdditional) });
  }
  res.json(out);
});

// ---- offering
courses.get('/periods/:id/offerings', async (req, res) => {
  const period = await getPeriod(req.params.id);
  const settings = await getSettings();
  if (req.user.role === 'instructor') fail(403, 'Open My offered courses to see your courses');
  const rows = await q(`SELECT o.*, s.name AS staff_name, ps.name AS proposed_name, COALESCE(r.status,'draft') AS review_status FROM offerings o LEFT JOIN staff s ON s.id=o.staff_id
    LEFT JOIN staff ps ON ps.id=o.proposed_staff_id LEFT JOIN offering_reviews r ON r.period_id=o.period_id AND r.dept_code=o.school_dept WHERE o.period_id=$1 ORDER BY o.id`, [period.id]);
  const apps = await q('SELECT a.* FROM applications a JOIN offerings o ON o.id=a.offering_id WHERE o.period_id=$1', [period.id]);
  const viewer = ['finance', 'deputy_director', 'director'].includes(req.user.role);
  const hide = viewer; // a proposal is not public until the committee approves it
  res.json(rows.filter((o) => !['deputy_director', 'director'].includes(req.user.role) || o.review_status === 'approved').map((o) => ({ ...o, ...(hide && { proposed_staff_id: null, proposed_name: null, proposal_reason: '' }), load: round2(courseLoad(o, settings)),
    applied: apps.some((a) => a.offering_id === o.id && a.staff_id === req.user.staff_id),
    applicants: apps.filter((a) => a.offering_id === o.id).length })));
});
const offeringFields = async (b) => [
  b.staff_id ? Number(b.staff_id) : null, text(b.title, 'Course title', { required: true }), text(b.dept, 'Offered by') || String(b.school_dept ?? 'IT'),
  num(b.class_year, 'Class year', { nullable: true }), text(b.semr, 'Semester', { max: 4 }), num(b.size, 'Size', { nullable: true }),
  ...['cr_hr', 'lec_hr', 'lab_hr', 'tut_hr', 'lec_sec', 'lab_sec', 'tut_sec'].map((k) => num(b[k], k)), b.start_date || null,
  b.course_id ? Number(b.course_id) : null, await deptOf(b.school_dept),
];
const COLS = 'staff_id,title,dept,class_year,semr,size,cr_hr,lec_hr,lab_hr,tut_hr,lec_sec,lab_sec,tut_sec,start_date,course_id,school_dept';
const marks = (count, from = 1) => Array.from({ length: count }, (_, i) => `$${from + i}`).join(',');

courses.post('/periods/:id/offerings', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const f = await offeringFields(req.body);
  await q(`INSERT INTO offerings (period_id,${COLS}) VALUES (${marks(f.length + 1)})`, [period.id, ...f]);
  await reopen(period.id, f[15]);
  await audit(req, 'Added course offering', f[1]);
  res.json({ ok: true });
});
courses.put('/offerings/:id', committee, async (req, res) => {
  const id = Number(req.params.id);
  const old = (await one('SELECT o.*, p.year, p.term, p.program FROM offerings o JOIN periods p ON p.id=o.period_id WHERE o.id=$1', [id])) ?? fail(404, 'Course not found');
  const f = await offeringFields(req.body);
  await q(`UPDATE offerings SET (${COLS}) = (${marks(f.length)}) WHERE id=$${f.length + 1}`, [...f, id]);
  await reopen(old.period_id, old.school_dept); await reopen(old.period_id, f[15]);
  await audit(req, 'Updated course offering', `#${id} ${f[1]} staff=${f[0]}`);
  res.json({ ok: true });
});
courses.delete('/offerings/:id', committee, async (req, res) => {
  const old = (await one('SELECT * FROM offerings WHERE id=$1', [Number(req.params.id)])) ?? fail(404, 'Course not found');
  await q('DELETE FROM offerings WHERE id=$1', [old.id]);
  await reopen(old.period_id, old.school_dept);
  await audit(req, 'Deleted course offering', old.title);
  res.json({ ok: true });
});
// The committee decides which courses are offered. Each department head assigns instructors for the courses of their own department.
courses.patch('/offerings/:id/assign', allowAssign, async (req, res) => {
  const o = (await one('SELECT o.*, p.year, p.term, p.program FROM offerings o JOIN periods p ON p.id=o.period_id WHERE o.id=$1', [Number(req.params.id)])) ?? fail(404, 'Course not found');
  const staffId = req.body.staff_id ? Number(req.body.staff_id) : null;
  if (staffId && !(await one('SELECT 1 AS ok FROM staff WHERE id=$1', [staffId]))) fail(404, 'Instructor not found');
  await q('UPDATE offerings SET staff_id=$1 WHERE id=$2', [staffId, o.id]);
  await reopen(o.period_id, o.school_dept);
  await audit(req, 'Assigned instructor', `#${o.id} ${o.title} (${o.school_dept}) staff=${staffId}`);
  res.json({ ok: true });
});
courses.post('/periods/:id/copy', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const from = await getPeriod(req.body.from);
  if (from.id === period.id) fail(400, 'Choose a different period to copy from');
  const dept = req.body.dept && req.body.dept !== 'ALL' ? await deptOf(req.body.dept) : null; // null = all three departments
  if (await one('SELECT 1 AS ok FROM offerings WHERE period_id=$1 AND ($2::text IS NULL OR school_dept=$2) LIMIT 1', [period.id, dept])) {
    fail(409, dept ? `This period already has ${dept} courses` : 'This period already has courses');
  }
  const done = await q(`INSERT INTO offerings (period_id,title,dept,school_dept,class_year,semr,size,cr_hr,lec_hr,lab_hr,tut_hr,lec_sec,lab_sec,tut_sec,course_id)
    SELECT $1,title,dept,school_dept,class_year,semr,size,cr_hr,lec_hr,lab_hr,tut_hr,lec_sec,lab_sec,tut_sec,course_id FROM offerings
    WHERE period_id=$2 AND ($3::text IS NULL OR school_dept=$3) RETURNING id, school_dept`, [period.id, from.id, dept]);
  for (const d of new Set(done.map((r) => r.school_dept))) {
    await toDeptHead(d, `The committee offered ${done.filter((r) => r.school_dept === d).length} ${d} course(s) for ${periodName(period)}. The committee will send it to you for approval.`, 'offerings');
  }
  await audit(req, 'Copied offering', `${done.length} courses from ${periodName(from)} (${dept ?? 'all departments'})`);
  res.json({ added: done.length });
});
courses.post('/offerings/:id/apply', async (req, res) => {
  const o = (await one('SELECT o.*, p.program FROM offerings o JOIN periods p ON p.id=o.period_id WHERE o.id=$1', [Number(req.params.id)])) ?? fail(404, 'Course not found');
  if (!req.user.staff_id || o.program === 'regular' || o.staff_id) fail(400, 'This course is not open for applications');
  const me = await one('SELECT * FROM staff WHERE id=$1', [req.user.staff_id]);
  if (!eligible(me, o.program, await getSettings())) fail(400, 'You are not eligible for this program');
  if (req.body.apply === false) await q('DELETE FROM applications WHERE offering_id=$1 AND staff_id=$2', [o.id, me.id]);
  else {
    const added = await q('INSERT INTO applications VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [o.id, me.id]);
    if (added.length) await toDeptHead(o.school_dept, `${me.name} applied for ${o.title}`, 'priority');
  }
  res.json({ ok: true });
});

// ---- Excel import (preview first, then commit)
courses.post('/periods/:id/import', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const dept = await deptOf(req.body.school_dept); // one department's sheet at a time; the other departments' courses stay
  const settings = await getSettings();
  const buf = Buffer.from(String(req.body.data ?? ''), 'base64');
  if (!buf.length || buf.length > 3 * 1024 * 1024) fail(400, 'Choose an .xlsx file of 3 MB or smaller');
  const sheet = await parseOffering(buf);
  const staff = await q('SELECT * FROM staff');
  const key = (s) => s.toLowerCase().replace(/^dr\.?\s*/, '').replace(/\s+/g, ' ').trim();
  const rows = sheet.map((p) => {
    if (p.unassigned) return { ...p, name: 'Unassigned (TBA)', staffId: null, total: 0, warning: '' };
    const found = staff.find((s) => key(s.name) === key(p.name));
    const adj = { normal_load: p.normal, position_load: p.position, hdp: p.hdp, project: p.project, batch: p.batch, qa: p.qa, other: p.other };
    const calc = regularLoad(found ?? { status: p.status, position: 'none' }, p.courses, adj, settings);
    const differs = period.program === 'regular' && p.sheetTotal != null && Math.abs(p.sheetTotal - calc.computedTotal) > 0.05;
    return { ...p, staffId: found?.id ?? null, total: differs ? p.sheetTotal : calc.total,
      warning: differs ? `Sheet total is ${p.sheetTotal}, the formula gives ${calc.computedTotal}` : '' };
  });
  if (!req.body.commit) {
    return res.json({ rows: rows.map((p) => ({ name: p.name, isNew: !p.staffId && !p.unassigned, courses: p.courses.length, total: p.total, warning: p.warning })) });
  }
  await tx(async (run) => {
    const [signed] = await run(`SELECT count(*)::int AS c FROM agreements a WHERE period_id=$1 AND signatures <> '{}'::jsonb
      AND staff_id IN (SELECT staff_id FROM offerings WHERE period_id=$1 AND school_dept=$2)`, [period.id, dept]);
    if (signed.c) fail(409, 'Signed agreements exist for this department and period, so its offering cannot be replaced');
    const names = rows.map((p) => p.staffId).filter(Boolean);
    const kept = await run('SELECT * FROM staff_period WHERE period_id=$1 AND staff_id = ANY($2::int[])', [period.id, names]);
    await run('DELETE FROM offerings WHERE period_id=$1 AND school_dept=$2', [period.id, dept]);
    if (period.program === 'regular') await run('DELETE FROM staff_period WHERE period_id=$1 AND staff_id = ANY($2::int[])', [period.id, names]);
    let next = Math.max(0, ...staff.map((s) => Number(s.staff_no.match(new RegExp(`^${dept}-(\\d+)$`))?.[1] ?? 0)));
    for (const p of rows) {
      let id = p.staffId;
      if (!id && !p.unassigned) {
        [{ id }] = await run('INSERT INTO staff (staff_no, name, status, dept_code, department) SELECT $1,$2,$3,code,name FROM departments WHERE code=$4 RETURNING id',
          [`${dept}-${String(++next).padStart(3, '0')}`, p.name, p.status, dept]);
      } else if (id && p.status !== 'active') await run('UPDATE staff SET status=$1 WHERE id=$2', [p.status, id]);
      if (id && period.program === 'regular') {
        const before = kept.find((k) => k.staff_id === id);
        await run(`INSERT INTO staff_period (staff_id,period_id,normal_load,position_load,hdp,project,batch,qa,other,override_total,override_agreement_hours,note)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [id, period.id, p.normal, p.position, p.hdp, p.project, p.batch, p.qa, p.other,
          p.warning ? p.sheetTotal : null, before?.override_agreement_hours ?? null,
          before?.override_agreement_hours != null ? before.note : p.warning]);
      }
      for (const c of p.courses) {
        const f = [id, c.title, c.dept, c.class_year, c.semr, c.size, c.cr_hr, c.lec_hr, c.lab_hr, c.tut_hr, c.lec_sec, c.lab_sec, c.tut_sec, null, null, dept];
        await run(`INSERT INTO offerings (period_id,${COLS}) VALUES (${marks(f.length + 1)})`, [period.id, ...f]);
      }
    }
  });
  await audit(req, 'Imported course offering', `${dept}, ${periodName(period)}: ${rows.length} instructors`);
  await reopen(period.id, dept);
  res.json({ imported: rows.reduce((t, p) => t + p.courses.length, 0) });
});

