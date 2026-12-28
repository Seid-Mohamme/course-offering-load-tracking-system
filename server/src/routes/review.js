import express from 'express';
import { q, one, tx } from '../db/db.js';
import { fail, text, audit, getPeriod, periodName } from '../common.js';
import { allow } from '../middleware/auth.js';
import { toStaff, toDeptHead, toRole } from '../services/notify.js';
import { reviewState, waitingForDean, readyToPublish } from '../services/review.js';
import { shareOffering, telegramReady } from '../services/telegram.js';

export const review = express.Router();

review.get('/periods/:id/review', allow('committee', 'department_head', 'school_dean', 'admin'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  const rows = await reviewState(period.id);
  res.json({ departments: req.user.role === 'department_head' ? rows.filter((r) => r.dept_code === req.user.dept_code) : rows,
    waitingForDean: await waitingForDean(period.id), readyToPublish: await readyToPublish(period.id), telegram: telegramReady() });
});

// The committee sends a department's offering to its head.
review.post('/periods/:id/review/submit', allow('committee'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  const all = (await reviewState(period.id)).filter((r) => r.courses > 0 && (!req.body.dept || r.dept_code === req.body.dept) && !['approved', 'dean_approved', 'head_approved', 'submitted'].includes(r.status));
  if (!all.length) fail(400, 'There is nothing to send: no courses, or already approved');
  const open = all.filter((r) => r.assigned < r.courses);
  if (open.length && !req.body.force) {
    return res.status(409).json({ error: `${open.map((r) => `${r.dept_code}: ${r.courses - r.assigned} course(s) without an instructor`).join('; ')}. Send anyway?`, canForce: true });
  }
  await tx(async (run) => {
    for (const r of all) {
      await run(`INSERT INTO offering_reviews (period_id, dept_code, status, submitted_by, submitted_at, note) VALUES ($1,$2,'submitted',$3,now(),'')
        ON CONFLICT (period_id, dept_code) DO UPDATE SET status='submitted', submitted_by=$3, submitted_at=now(), note='', reviewed_by=NULL, reviewed_at=NULL`, [period.id, r.dept_code, req.user.username]);
      await toDeptHead(r.dept_code, `The ${r.dept_code} course offering for ${periodName(period)} is waiting for your review and approval.`, 'offerings', run);
    }
  });
  await audit(req, 'Sent offering for approval', `${periodName(period)} ${all.map((r) => r.dept_code).join(',')}`);
  res.json({ sent: all.map((r) => r.dept_code) });
});

// The department head approves (it then waits for the school dean) or returns it to the committee with a reason.
review.post('/periods/:id/review/decision', allow('department_head'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  const dept = req.user.dept_code;
  const state = (await one("SELECT status FROM offering_reviews WHERE period_id=$1 AND dept_code=$2", [period.id, dept]))?.status;
  if (state !== 'submitted') fail(400, 'The committee has not sent this offering for approval');
  const approve = req.body.decision === 'approve';
  const note = text(req.body.note, 'Reason', { max: 500, required: !approve });
  const dean = await tx(async (run) => {
    await run('UPDATE offering_reviews SET status=$3, reviewed_by=$4, reviewed_at=now(), note=$5 WHERE period_id=$1 AND dept_code=$2', [period.id, dept, approve ? 'head_approved' : 'returned', req.user.username, note]);
    await toRole('committee', approve ? `The ${dept} head approved the course offering for ${periodName(period)}. It goes to the school dean when all departments have approved.` : `The ${dept} head returned the course offering for ${periodName(period)}: ${note}`, 'offerings', run);
    const rows = await run(`SELECT d.code, COALESCE(r.status,'draft') AS status, (SELECT count(*) FROM offerings o WHERE o.period_id=$1 AND o.school_dept=d.code)::int AS courses
      FROM departments d LEFT JOIN offering_reviews r ON r.period_id=$1 AND r.dept_code=d.code`, [period.id]);
    const all = approve && rows.filter((r) => r.courses > 0).every((r) => r.status === 'head_approved');
    if (all) await toRole('school_dean', `The ${periodName(period)} course offering is approved by the committee and all department heads. It is waiting for your approval.`, 'approvals', run);
    return all;
  });
  await audit(req, approve ? 'Head approved offering' : 'Returned offering', `${periodName(period)} ${dept} ${note}`);
  res.json({ status: approve ? 'head_approved' : 'returned', sentToDean: dean });
});

// ---- school dean: the last approval. Only then is the offering published.
async function pendingForDean() {
  const periods = await q('SELECT * FROM periods ORDER BY year DESC, term DESC, program');
  const out = [];
  for (const p of periods) {
    if (!(await waitingForDean(p.id))) continue;
    const state = (await reviewState(p.id)).filter((r) => r.courses > 0);
    const courses = await q(`SELECT o.school_dept AS dept, o.class_year, o.title, s.name AS instructor FROM offerings o LEFT JOIN staff s ON s.id=o.staff_id
      WHERE o.period_id=$1 ORDER BY o.school_dept, o.class_year NULLS LAST, o.title`, [p.id]);
    out.push({ period: { id: p.id, name: periodName(p), program: p.program }, departments: state, courses });
  }
  return out;
}
review.get('/approvals', allow('school_dean'), async (req, res) => {
  const recent = await q(`SELECT DISTINCT ON (r.period_id) r.period_id, p.year, p.term, p.program, r.dean_by, r.dean_at FROM offering_reviews r JOIN periods p ON p.id=r.period_id
    WHERE r.status IN ('approved','dean_approved') AND r.dean_at IS NOT NULL ORDER BY r.period_id, r.dean_at DESC`);
  res.json({ pending: await pendingForDean(), approved: recent.sort((a, b) => new Date(b.dean_at) - new Date(a.dean_at)).slice(0, 10).map((r) => ({ id: r.period_id, name: periodName(r), program: r.program, by: r.dean_by, at: r.dean_at })) });
});
review.post('/periods/:id/review/dean', allow('school_dean'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  if (!(await waitingForDean(period.id))) fail(400, 'This offering is not waiting for the dean. All departments need their head\'s approval first');
  const approve = req.body.decision === 'approve';
  const note = text(req.body.note, 'Reason', { max: 500, required: !approve });
  await tx(async (run) => {
    if (approve) {
      await run("UPDATE offering_reviews SET status='dean_approved', dean_by=$2, dean_at=now(), note='' WHERE period_id=$1 AND status='head_approved'", [period.id, req.user.username]);
      await toRole('committee', `The school dean approved the ${periodName(period)} course offering. Publish it on the website and Telegram.`, 'offerings', run);
    } else {
      await run("UPDATE offering_reviews SET status='returned', note=$2 WHERE period_id=$1 AND status='head_approved'", [period.id, `Dean: ${note}`]);
      await toRole('committee', `The school dean returned the ${periodName(period)} course offering: ${note}`, 'offerings', run);
      await toRole('department_head', `The school dean returned the ${periodName(period)} course offering: ${note}`, 'offerings', run);
    }
  });
  await audit(req, approve ? 'Dean approved offering' : 'Dean returned offering', `${periodName(period)} ${note}`);
  res.json({ status: approve ? 'dean_approved' : 'returned' });
});

// Back with the committee: it publishes the dean-approved offering on the public website, tells the instructors and posts it on Telegram.
review.post('/periods/:id/review/publish', allow('committee'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  if (!(await readyToPublish(period.id))) fail(400, 'The school dean has not approved the whole offering yet');
  await tx(async (run) => {
    await run("UPDATE offering_reviews SET status='approved' WHERE period_id=$1 AND status='dean_approved'", [period.id]);
    await toRole('department_head', `The ${periodName(period)} course offering is published.`, 'offerings', run);
    await toRole('school_dean', `The ${periodName(period)} course offering is published.`, 'offerings', run);
    const mine = await run('SELECT staff_id, string_agg(title, \', \' ORDER BY title) AS titles FROM offerings WHERE period_id=$1 AND staff_id IS NOT NULL GROUP BY staff_id', [period.id]);
    for (const m of mine) await toStaff(m.staff_id, `You are offered ${m.titles} for ${periodName(period)}. See My offered courses.`, 'myoffer', run);
  });
  await audit(req, 'Published offering', periodName(period));
  const telegram = await shareOffering(period);
  await audit(req, telegram.sent ? 'Shared offering on Telegram' : 'Telegram not sent', `${periodName(period)} ${telegram.error ?? ''}`);
  res.json({ status: 'approved', telegram });
});
review.post('/periods/:id/share-telegram', allow('committee', 'school_dean'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  if (!(await one("SELECT 1 AS ok FROM offering_reviews WHERE period_id=$1 AND status='approved'", [period.id]))) fail(400, 'Only an approved offering can be shared');
  const r = await shareOffering(period);
  await audit(req, r.sent ? 'Shared offering on Telegram' : 'Telegram not sent', `${periodName(period)} ${r.error ?? ''}`);
  if (!r.sent) fail(502, r.error);
  res.json(r);
});
