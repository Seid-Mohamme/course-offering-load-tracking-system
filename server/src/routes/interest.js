// Course interest (up to 3 courses per instructor, before a deadline), automatic offering, committee approval, experience and track.
import express from 'express';
import { q, one, tx } from '../db/db.js';
import { fail, num, text, audit, getPeriod, periodName } from '../common.js';
import { allow } from '../middleware/auth.js';
import { MAX_PICKS, courseKey, matchInterests } from '../services/matching.js';
import { loadExperience, fmtDate } from '../services/experience.js';
import { reopen } from '../services/review.js';
import { toStaff, toDeptHead } from '../services/notify.js';

export const interest = express.Router();
const committee = allow('committee');
const managers = allow('committee', 'department_head', 'school_dean');
const deptList = async (v) => {
  if (!v || v === 'ALL') return (await q('SELECT code FROM departments ORDER BY sort')).map((d) => d.code);
  const d = await one('SELECT code FROM departments WHERE code=$1', [String(v).toUpperCase()]);
  return d ? [d.code] : fail(400, 'Choose a department');
};
const when = (v, name) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? fail(400, `${name} is not a valid date and time`) : d; };
const notifyInstructors = (depts, message, link, extraWhere = '') => q(
  `INSERT INTO notifications (user_id, message, link) SELECT u.id, $2, $3 FROM users u JOIN staff s ON s.id = u.staff_id
   WHERE u.active AND s.status IN ('active','requested') AND s.dept_code = ANY($1::text[]) ${extraWhere}`, [depts, message, link]);

// ---- deadline per department
interest.get('/periods/:id/interest/windows', async (req, res) => {
  const period = await getPeriod(req.params.id);
  res.json(await q('SELECT * FROM interest_windows WHERE period_id=$1 ORDER BY dept_code', [period.id]));
});
interest.put('/periods/:id/interest/windows', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const depts = await deptList(req.body.dept);
  const opens = req.body.opens_at ? when(req.body.opens_at, 'Opening') : new Date();
  const deadline = when(req.body.deadline, 'Deadline');
  if (deadline <= opens) fail(400, 'The deadline must be after the opening');
  if (deadline <= new Date()) fail(400, 'The deadline is already past. Choose a later date');
  for (const d of depts) {
    await q(`INSERT INTO interest_windows (period_id, dept_code, opens_at, deadline, created_by) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (period_id, dept_code) DO UPDATE SET opens_at=$3, deadline=$4, created_by=$5`, [period.id, d, opens, deadline, req.user.username]);
  }
  await notifyInstructors(depts, `Choose up to ${MAX_PICKS} courses for ${periodName(period)} by ${fmtDate(deadline)}.`, 'interest');
  await toDeptHead_all(depts, `Course interest for ${periodName(period)} is open until ${fmtDate(deadline)}.`);
  await audit(req, 'Set course interest deadline', `${periodName(period)} ${depts.join(',')} until ${deadline.toISOString()}`);
  res.json({ ok: true });
});
const toDeptHead_all = async (depts, message) => { for (const d of depts) await toDeptHead(d, message, 'interest'); };
interest.post('/periods/:id/interest/remind', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const open = await q('SELECT * FROM interest_windows WHERE period_id=$1 AND opens_at <= now() AND deadline > now()', [period.id]);
  if (!open.length) fail(400, 'No department has course interest open now');
  let sent = 0;
  for (const w of open) {
    const r = await q(`INSERT INTO notifications (user_id, message, link) SELECT u.id, $3, 'interest' FROM users u JOIN staff s ON s.id = u.staff_id
      WHERE u.active AND s.status IN ('active','requested') AND s.dept_code=$2
      AND NOT EXISTS (SELECT 1 FROM course_interests ci WHERE ci.staff_id = s.id AND ci.period_id=$1) RETURNING 1`,
    [period.id, w.dept_code, `Reminder: you have not chosen your courses for ${periodName(period)}. Deadline ${fmtDate(w.deadline)}.`]);
    sent += r.length;
  }
  res.json({ sent });
});

// ---- what the signed-in person needs on the interest page
interest.get('/periods/:id/interest', async (req, res) => {
  const period = await getPeriod(req.params.id);
  const windows = await q('SELECT * FROM interest_windows WHERE period_id=$1 ORDER BY dept_code', [period.id]);
  const exp = await loadExperience(period);
  const offerings = await q(`SELECT o.id, o.title, o.school_dept, o.class_year, o.semr, o.cr_hr, o.staff_id, o.proposed_staff_id, o.proposal_reason,
    s.name AS staff_name, ps.name AS proposed_name FROM offerings o LEFT JOIN staff s ON s.id=o.staff_id LEFT JOIN staff ps ON ps.id=o.proposed_staff_id
    WHERE o.period_id=$1 ORDER BY o.school_dept, o.class_year NULLS LAST, o.title`, [period.id]);
  if (req.user.role === 'instructor') {
    const me = req.user.staff_id;
    const picks = await q('SELECT offering_id, choice FROM course_interests WHERE period_id=$1 AND staff_id=$2 ORDER BY choice', [period.id, me]);
    const mine = await one('SELECT dept_code FROM staff WHERE id=$1', [me]);
    return res.json({ windows: windows.filter((w) => w.dept_code === mine?.dept_code), picks, max: MAX_PICKS, now: new Date(),
      offerings: offerings.filter((o) => !o.staff_id).map(({ proposed_staff_id, proposed_name, proposal_reason, staff_id, staff_name, ...o }) =>
        ({ ...o, experience: exp(me, courseKey(o.title)) })) });
  }
  const interests = await q(`SELECT ci.offering_id, ci.staff_id, ci.choice, s.name, s.dept_code FROM course_interests ci JOIN staff s ON s.id=ci.staff_id
    WHERE ci.period_id=$1 ORDER BY ci.choice`, [period.id]);
  const staff = await q("SELECT id, name, dept_code FROM staff WHERE status IN ('active','requested') ORDER BY dept_code, name");
  const submitted = new Set(interests.map((i) => i.staff_id));
  res.json({ windows, max: MAX_PICKS, now: new Date(),
    offerings: offerings.map((o) => ({ ...o, interested: interests.filter((i) => i.offering_id === o.id).map((i) => {
      const e = exp(i.staff_id, courseKey(o.title));
      return { staff_id: i.staff_id, name: i.name, dept_code: i.dept_code, choice: i.choice, ...e, total: e.recorded + e.declared };
    }).sort((a, b) => b.total - a.total || a.choice - b.choice) })),
    instructors: staff.map((s) => ({ ...s, submitted: submitted.has(s.id), picks: interests.filter((i) => i.staff_id === s.id).length })) });
});

// ---- an instructor chooses up to 3 courses, from the same or different departments, from different batches
interest.put('/periods/:id/interest/mine', allow('instructor'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  const me = (await one('SELECT * FROM staff WHERE id=$1', [req.user.staff_id])) ?? fail(400, 'This account has no staff profile');
  if (!['active', 'requested'].includes(me.status)) fail(403, 'Instructors on leave do not choose courses');
  const w = await one('SELECT * FROM interest_windows WHERE period_id=$1 AND dept_code=$2', [period.id, me.dept_code]);
  if (!w) fail(403, 'Course interest is not open for your department yet');
  if (new Date(w.opens_at) > new Date()) fail(403, `Course interest opens on ${fmtDate(w.opens_at)}`);
  if (new Date(w.deadline) <= new Date()) fail(403, `The deadline was ${fmtDate(w.deadline)}. Ask the committee if you need a change`);
  const ids = [...new Set((Array.isArray(req.body.offering_ids) ? req.body.offering_ids : []).map(Number))];
  if (ids.length > MAX_PICKS) fail(400, `Choose at most ${MAX_PICKS} courses`);
  const rows = ids.length ? await q('SELECT id, title, class_year, staff_id FROM offerings WHERE period_id=$1 AND id = ANY($2::int[])', [period.id, ids]) : [];
  if (rows.length !== ids.length) fail(400, 'One of the courses is not offered in this period');
  if (rows.some((o) => o.staff_id)) fail(400, 'One of the courses already has an instructor');
  const years = rows.map((o) => o.class_year).filter((y) => y != null);
  if (new Set(years).size !== years.length) fail(400, 'Choose courses from different batches (different class years)');
  await tx(async (run) => {
    await run('DELETE FROM course_interests WHERE period_id=$1 AND staff_id=$2', [period.id, me.id]);
    for (const [i, id] of ids.entries()) await run('INSERT INTO course_interests (period_id, staff_id, offering_id, choice) VALUES ($1,$2,$3,$4)', [period.id, me.id, id, i + 1]);
  });
  await toStaff(me.id, ids.length ? `Your ${ids.length} course choice(s) for ${periodName(period)} are saved. You can change them until ${fmtDate(w.deadline)}.` : `Your course choices for ${periodName(period)} were cleared.`, 'interest');
  res.json({ ok: true });
});

// ---- automatic offering (a proposal the committee reviews)
interest.post('/periods/:id/auto-offer', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const depts = await deptList(req.body.dept);
  const windows = await q('SELECT * FROM interest_windows WHERE period_id=$1 AND dept_code = ANY($2::text[])', [period.id, depts]);
  const waiting = windows.filter((w) => new Date(w.deadline) > new Date());
  if (!windows.length) fail(400, 'Open course interest with a deadline first');
  if (waiting.length && !req.body.force) {
    return res.status(409).json({ error: `Course interest is still open until ${fmtDate(Math.min(...waiting.map((w) => new Date(w.deadline))))}. Run the automatic offering anyway?`, canForce: true });
  }
  const max = Math.min(MAX_PICKS, Math.max(1, Math.round(num(req.body.max ?? MAX_PICKS, 'Maximum courses'))));
  const out = await tx(async (run) => {
    const open = await run('SELECT id, title, school_dept FROM offerings WHERE period_id=$1 AND staff_id IS NULL AND school_dept = ANY($2::text[])', [period.id, depts]);
    await run('UPDATE offerings SET proposed_staff_id=NULL, proposal_reason=\'\' WHERE id = ANY($1::int[])', [open.map((o) => o.id)]);
    const interests = await run('SELECT staff_id, offering_id, choice FROM course_interests WHERE period_id=$1 AND offering_id = ANY($2::int[])', [period.id, open.map((o) => o.id)]);
    const people = await run('SELECT id, rank FROM staff');
    const already = new Map((await run('SELECT staff_id, count(*)::int AS c FROM offerings WHERE period_id=$1 AND staff_id IS NOT NULL GROUP BY staff_id', [period.id])).map((r) => [r.staff_id, r.c]));
    const result = matchInterests({ offerings: open, interests, experience: await loadExperience(period), maxPerInstructor: max,
      staff: new Map(people.map((p) => [p.id, { rank: p.rank, already: already.get(p.id) ?? 0 }])) });
    for (const a of result.assignments) await run('UPDATE offerings SET proposed_staff_id=$1, proposal_reason=$2 WHERE id=$3', [a.staff_id, a.reason, a.offering_id]);
    return { courses: open.length, assigned: result.assignments.length, open: result.open.length, contested: result.assignments.filter((a) => a.contested).length };
  });
  await audit(req, 'Ran automatic offering', `${periodName(period)} ${depts.join(',')}: ${JSON.stringify(out)}`);
  res.json(out);
});
interest.patch('/offerings/:id/proposal', committee, async (req, res) => {
  const o = (await one('SELECT * FROM offerings WHERE id=$1', [Number(req.params.id)])) ?? fail(404, 'Course not found');
  if (o.staff_id) fail(400, 'This course is already assigned. Change it on the course offering page');
  const staffId = req.body.staff_id ? Number(req.body.staff_id) : null;
  if (staffId && !(await one('SELECT 1 AS ok FROM staff WHERE id=$1', [staffId]))) fail(404, 'Instructor not found');
  await q('UPDATE offerings SET proposed_staff_id=$1, proposal_reason=$2 WHERE id=$3', [staffId, staffId ? `Set by the committee (${req.user.username})` : '', o.id]);
  await audit(req, 'Changed proposed instructor', `#${o.id} ${o.title} -> staff ${staffId}`);
  res.json({ ok: true });
});
// The committee approves: proposals become real assignments and the instructors are told.
interest.post('/periods/:id/approve', committee, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const depts = await deptList(req.body.dept);
  const done = await tx(async (run) => {
    const rows = await run(`UPDATE offerings SET staff_id=proposed_staff_id, proposed_staff_id=NULL, proposal_reason=''
      WHERE period_id=$1 AND staff_id IS NULL AND proposed_staff_id IS NOT NULL AND school_dept = ANY($2::text[]) AND ($3::int IS NULL OR proposed_staff_id=$3)
      RETURNING id, title, staff_id, school_dept`, [period.id, depts, req.body.staff_id ? Number(req.body.staff_id) : null]);
    if (!rows.length) fail(400, 'There are no proposed assignments to approve');
    await run('INSERT INTO offering_approvals (period_id, dept_code, approved_by, courses) VALUES ($1,$2,$3,$4)', [period.id, depts.length === 1 ? depts[0] : null, req.user.username, rows.length]);
    for (const d of new Set(rows.map((r) => r.school_dept))) await reopen(period.id, d, run);
    return { approved: rows.length, notifiedOthers: 0 };
  });
  await audit(req, 'Approved course offering', `${periodName(period)} ${depts.join(',')}: ${done.approved}`);
  res.json(done);
});
interest.get('/periods/:id/approvals', managers, async (req, res) => res.json(await q('SELECT * FROM offering_approvals WHERE period_id=$1 ORDER BY id DESC', [Number(req.params.id)])));

// ---- earlier teaching experience
const target = (req) => {
  if (req.user.role === 'instructor') return req.user.staff_id;
  if (!['committee', 'department_head', 'school_dean'].includes(req.user.role)) fail(403, 'Your role cannot do this');
  return Number(req.query.staff_id ?? req.body?.staff_id) || fail(400, 'Choose an instructor');
};
interest.get('/experience', async (req, res) => {
  const staffId = target(req);
  const recorded = await q(`SELECT o.title, p.year, p.term, p.program FROM offerings o JOIN periods p ON p.id=o.period_id
    WHERE o.staff_id=$1 ORDER BY p.year, p.term`, [staffId]);
  const groups = new Map();
  for (const r of recorded) (groups.get(courseKey(r.title)) ?? groups.set(courseKey(r.title), { title: r.title, periods: new Set() }).get(courseKey(r.title))).periods.add(`${r.year} ${r.term === 3 ? 'Summer' : `Sem ${r.term}`}`);
  res.json({ staff: await one('SELECT id, name, dept_code FROM staff WHERE id=$1', [staffId]),
    recorded: [...groups.values()].map((g) => ({ title: g.title, semesters: g.periods.size, periods: [...g.periods] })),
    declared: await q('SELECT id, course_title AS title, semesters, note, entered_by FROM teaching_experience WHERE staff_id=$1 ORDER BY course_title', [staffId]) });
});
interest.put('/experience', async (req, res) => {
  const staffId = target(req);
  const title = text(req.body.course_title, 'Course title', { required: true });
  const sem = Math.round(num(req.body.semesters, 'Semesters'));
  await q(`INSERT INTO teaching_experience (staff_id, course_key, course_title, semesters, note, entered_by) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (staff_id, course_key) DO UPDATE SET course_title=$3, semesters=$4, note=$5, entered_by=$6, updated_at=now()`,
  [staffId, courseKey(title), title, sem, text(req.body.note, 'Note', { max: 300 }), req.user.username]);
  if (req.user.role !== 'instructor') await toStaff(staffId, `${req.user.username} recorded that you taught ${title} for ${sem} semester(s).`, 'experience');
  res.json({ ok: true });
});
interest.delete('/experience/:id', async (req, res) => {
  const e = (await one('SELECT * FROM teaching_experience WHERE id=$1', [Number(req.params.id)])) ?? fail(404, 'Not found');
  if (req.user.role === 'instructor' ? e.staff_id !== req.user.staff_id : !['committee', 'department_head'].includes(req.user.role)) fail(403, 'Not allowed');
  await q('DELETE FROM teaching_experience WHERE id=$1', [e.id]);
  res.json({ ok: true });
});
// The track of every instructor of the school, built from the offerings the system made.
interest.get('/track', managers, async (req, res) => {
  const rows = await q(`SELECT s.id, s.name, s.title, s.dept_code, s.rank,
      (SELECT count(*)::int FROM offerings o WHERE o.staff_id=s.id) AS courses_taught,
      (SELECT count(DISTINCT lower(o.title))::int FROM offerings o WHERE o.staff_id=s.id) AS different_courses,
      (SELECT count(DISTINCT (p.year, p.term))::int FROM offerings o JOIN periods p ON p.id=o.period_id WHERE o.staff_id=s.id) AS semesters,
      (SELECT COALESCE(sum(semesters),0)::int FROM teaching_experience t WHERE t.staff_id=s.id) AS declared_semesters,
      (SELECT count(*)::int FROM course_interests ci WHERE ci.staff_id=s.id) AS interests
    FROM staff s WHERE s.status <> 'inactive' ORDER BY s.dept_code, s.name`);
  res.json(rows);
});
