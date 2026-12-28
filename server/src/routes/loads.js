// Periods, settings, teaching loads, priority ranking, dashboard and reports.
import express from 'express';
import { q, one, tx } from '../db/db.js';
import { fail, num, oneOf, text, audit, getSettings, getPeriod, periodName } from '../common.js';
import { head, management, allow, admin } from '../middleware/auth.js';
import { RANKS, eligible, round2 } from '../services/calc.js';
import { rankInstructors, proposeAllocation } from '../services/ranking.js';
import { periodLoads, rankingData, loadHistory } from '../services/loads.js';
import { exportPeriod } from '../services/excel.js';
import { reopen, fullyApproved } from '../services/review.js';

export const loads = express.Router();

loads.get('/settings', admin, async (req, res) => res.json(await getSettings()));
loads.put('/settings', admin, async (req, res) => {
  const b = req.body ?? {};
  const map = (src, keys, name, nullable) => Object.fromEntries(keys.map((k) => [k, num(src?.[k], `${name} ${k}`, { nullable })]));
  const ranks = Object.keys(RANKS);
  const data = {
    labFactor: num(b.labFactor, 'Lab factor'), tutFactor: num(b.tutFactor, 'Tutorial factor'),
    weeks: map(b.weeks, ['regular', 'extension', 'summer'], 'weeks'),
    normalLoadByRank: map(b.normalLoadByRank, ranks, 'normal load'),
    positionLoad: map(b.positionLoad, ['none', 'dept_head', 'coordinator', 'school_dean'], 'position load'),
    rates: Object.fromEntries(['regular', 'extension', 'summer'].map((p) => [p, map(b.rates?.[p], ranks, `${p} rate`, true)])),
    additionalHoursBasis: oneOf(b.additionalHoursBasis, ['load', 'credit'], 'hours basis'),
    lookbackTerms: Math.min(12, Math.max(1, Math.round(num(b.lookbackTerms, 'Look-back terms')))),
    rankingBasis: oneOf(b.rankingBasis, ['additional', 'all'], 'ranking basis'),
  };
  await q('INSERT INTO settings (id, data) VALUES (1,$1) ON CONFLICT (id) DO UPDATE SET data=$1', [data]);
  await audit(req, 'Changed calculation settings', data);
  res.json(data);
});

loads.get('/periods', async (req, res) => res.json(await q('SELECT * FROM periods ORDER BY year DESC, term DESC, program')));
loads.post('/periods', allow('department_head'), async (req, res) => {
  const program = oneOf(req.body.program, ['regular', 'extension', 'summer'], 'program');
  const year = Math.round(num(req.body.year, 'Year'));
  const term = program === 'summer' ? 3 : Number(oneOf(Number(req.body.term), [1, 2], 'semester'));
  if (year < 2000 || year > 2100) fail(400, 'Enter the Ethiopian calendar year, for example 2019');
  const p = await tx(async (run) => {
    await run('UPDATE periods SET is_current=false WHERE program=$1', [program]);
    return (await run('INSERT INTO periods (year, term, program, is_current) VALUES ($1,$2,$3,true) RETURNING *', [year, term, program]))[0];
  });
  await audit(req, 'Opened period', periodName(p));
  res.json(p);
});

loads.get('/periods/:id/load', async (req, res) => {
  const period = await getPeriod(req.params.id);
  const rows = await periodLoads(period, await getSettings());
  if (['deputy_director', 'director'].includes(req.user.role)) { // only published courses are shown, as for the instructors
    const pub = new Set((await q("SELECT dept_code FROM offering_reviews WHERE period_id=$1 AND status='approved'", [period.id])).map((r) => r.dept_code));
    return res.json(rows.map((x) => ({ ...x, courses: x.courses.filter((c) => pub.has(c.school_dept)) })));
  }
  if (req.user.role !== 'instructor') return res.json(rows);
  // an instructor sees a load only for the departments whose offering the head has approved
  const ok = new Set((await q("SELECT dept_code FROM offering_reviews WHERE period_id=$1 AND status='approved'", [period.id])).map((r) => r.dept_code));
  res.json(rows.filter((x) => x.staff.id === req.user.staff_id).map((x) => ({ ...x, courses: x.courses.filter((c) => ok.has(c.school_dept)) })));
});
loads.put('/periods/:id/staff/:staffId', head, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const b = req.body;
  const opt = (k) => num(b[k], k, { nullable: true });
  const values = [Number(req.params.staffId), period.id, opt('normal_load'), opt('position_load'), num(b.hdp, 'HDP'),
    num(b.project, 'Project'), num(b.batch, 'Batch'), num(b.qa, 'QA'), num(b.other, 'Other'),
    opt('override_total'), opt('override_agreement_hours'), text(b.note, 'Note', { max: 1000 })];
  if ((values[9] != null || values[10] != null) && !values[11]) fail(400, 'Write a reason when you override a figure');
  await q(`INSERT INTO staff_period (staff_id,period_id,normal_load,position_load,hdp,project,batch,qa,other,override_total,override_agreement_hours,note)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (staff_id,period_id) DO UPDATE SET normal_load=$3,position_load=$4,hdp=$5,
    project=$6,batch=$7,qa=$8,other=$9,override_total=$10,override_agreement_hours=$11,note=$12`, values);
  await audit(req, 'Adjusted load', values);
  res.json({ ok: true });
});
loads.get('/periods/:id/export', async (req, res) => {
  if (req.user.role === 'instructor') fail(403, 'Not allowed');
  const period = await getPeriod(req.params.id);
  const settings = await getSettings();
  const unassigned = await q('SELECT * FROM offerings WHERE period_id=$1 AND staff_id IS NULL ORDER BY id', [period.id]);
  const buf = await exportPeriod(period, await periodLoads(period, settings), settings, `${periodName(period)} course offering`, unassigned);
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="Course offering.xlsx"' });
  res.send(buf);
});

// ---- priority ranking
loads.get('/periods/:id/ranking', async (req, res) => {
  const period = await getPeriod(req.params.id);
  if (period.program === 'regular') fail(400, 'Ranking applies to extension and summer only');
  if (req.user.role === 'finance') fail(403, 'Your role cannot do this');
  const settings = await getSettings();
  const records = await rankingData(period, settings);
  const pool = records.filter((x) => eligible(x.staff, period.program, settings));
  const ranking = rankInstructors(pool);
  if (req.user.role === 'instructor' && !(await fullyApproved(period.id))) return res.json({ ranking: [], proposal: [], excluded: [], waiting: true });
  if (req.user.role === 'instructor') return res.json({ ranking: ranking.filter((x) => x.staff.id === req.user.staff_id), proposal: [], excluded: [] });
  const dept = req.user.role === 'department_head' ? req.user.dept_code : null; // a head sees only the department's own courses
  const open = await q('SELECT * FROM offerings WHERE period_id=$1 AND staff_id IS NULL AND ($2::text IS NULL OR school_dept=$2) ORDER BY id', [period.id, dept]);
  const apps = await q('SELECT * FROM applications');
  res.json({ ranking, proposal: proposeAllocation(records, open, apps, period.program, settings),
    excluded: records.filter((x) => !pool.includes(x)).map((x) => x.staff.name) });
});
loads.post('/periods/:id/allocate', allow('committee'), async (req, res) => {
  const period = await getPeriod(req.params.id);
  const items = Array.isArray(req.body.items) ? req.body.items : fail(400, 'Nothing to assign');
  await tx(async (run) => {
    for (const i of items) {
      const done = await run(`UPDATE offerings SET staff_id=$1 WHERE id=$2 AND period_id=$3 AND staff_id IS NULL
        AND ($4::text IS NULL OR school_dept=$4) RETURNING title, school_dept`, [Number(i.staffId), Number(i.offeringId), period.id, null]);
      if (!done.length) fail(409, 'A course was already assigned. Reload and try again.');
      await reopen(period.id, done[0].school_dept, run);
    }
  });
  await audit(req, 'Approved allocation', items);
  res.json({ ok: true });
});
loads.get('/past-loads', allow('committee', 'department_head', 'school_dean'), async (req, res) => res.json(await q(
  'SELECT p.*, s.name FROM past_loads p JOIN staff s ON s.id=p.staff_id ORDER BY year DESC, term DESC, s.name')));
loads.post('/past-loads', allow('committee'), async (req, res) => {
  const b = req.body;
  const term = Number(oneOf(Number(b.term), [1, 2, 3], 'term'));
  await q('INSERT INTO past_loads (staff_id,year,term,load,courses,note,entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [Number(b.staff_id), num(b.year, 'Year'), term, num(b.load, 'Load'), Math.round(num(b.courses, 'Courses')), text(b.note, 'Note'), req.user.username]);
  await audit(req, 'Added past load', b);
  res.json({ ok: true });
});
loads.get('/templates/past-loads', allow('committee'), (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="earlier-loads-template.csv"' });
  res.send('staff_no,year,term,load,courses,note\nDDU-0101,2018,1,6.02,2,\nDDU-0101,2018,2,4.01,1,\n# term is 1, 2 or 3 (summer). load is the teaching load of that term. Delete the example rows and this line.\n');
});
// Earlier terms from Excel/CSV: staff_no, year, term (1/2/3), load, courses, note
loads.post('/past-loads/import', allow('committee'), async (req, res) => {
  const lines = String(req.body.csv ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!lines.length) fail(400, 'Paste the earlier loads first');
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const rows = lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')));
  if (/^staff/i.test(rows[0][0])) rows.shift();
  if (rows.length > 2000) fail(400, 'At most 2000 rows at a time');
  const staff = new Map((await q('SELECT id, lower(staff_no) AS no FROM staff')).map((x) => [x.no, x.id]));
  const out = { added: 0, skipped: [] };
  await tx(async (run) => {
    for (const [i, [no = '', year, term, load, courses = '1', note = '']] of rows.entries()) {
      const id = staff.get(no.toLowerCase());
      if (!id) { out.skipped.push(`Row ${i + 1}: staff ID "${no}" not found`); continue; }
      const y = Number(year), t = Number(term), l = Number(load);
      if (!(y > 1990 && y < 2100) || ![1, 2, 3].includes(t) || !(l >= 0)) { out.skipped.push(`Row ${i + 1} (${no}): check year, term (1, 2 or 3) and load`); continue; }
      await run('INSERT INTO past_loads (staff_id,year,term,load,courses,note,entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, y, t, l, Math.max(0, Math.round(Number(courses) || 1)), note.slice(0, 200), req.user.username]);
      out.added++;
    }
  });
  await audit(req, 'Imported earlier loads', `${out.added} added, ${out.skipped.length} skipped`);
  res.json(out);
});
loads.delete('/past-loads/demo', allow('committee'), async (req, res) => {
  await q("DELETE FROM past_loads WHERE note='DEMO'");
  await audit(req, 'Removed sample past loads', '');
  res.json({ ok: true });
});
loads.delete('/past-loads/:id', allow('committee'), async (req, res) => {
  await q('DELETE FROM past_loads WHERE id=$1', [Number(req.params.id)]);
  await audit(req, 'Deleted past load', `#${req.params.id}`);
  res.json({ ok: true });
});

// ---- dashboard and history
loads.get('/periods/:id/dashboard', async (req, res) => {
  const period = await getPeriod(req.params.id);
  const mine = req.user.role === 'instructor';
  const rows = (await periodLoads(period, await getSettings())).filter((r) => !mine || r.staff.id === req.user.staff_id);
  const offered = await one('SELECT count(*)::int AS total, count(*) FILTER (WHERE staff_id IS NULL)::int AS open FROM offerings WHERE period_id=$1', [period.id]);
  const agreements = (await q('SELECT staff_id, payment_status, signatures, amount FROM agreements WHERE period_id=$1', [period.id]))
    .filter((a) => !mine || a.staff_id === req.user.staff_id);
  const by = {};
  for (const a of agreements) by[a.payment_status] = (by[a.payment_status] ?? 0) + 1;
  res.json({
    courses: mine ? rows.reduce((t, r) => t + r.courses.length, 0) : offered.total, unassigned: mine ? 0 : offered.open,
    totalLoad: round2(rows.reduce((t, r) => t + r.total, 0)), overloaded: rows.filter((r) => r.overload > 0).length,
    gross: round2(rows.reduce((t, r) => t + (r.hours > 0 ? r.amount ?? 0 : 0), 0)),
    noRank: rows.filter((r) => r.hours > 0 && r.amount == null).map((r) => r.staff.name),
    agreements: agreements.length, unsigned: agreements.filter((a) => !['employee', 'dept_head', 'school_dean', 'deputy_director', 'director'].every((k) => a.signatures[k])).length,
    byStatus: by, chart: rows.filter((r) => r.total > 0).map((r) => ({ name: `${r.staff.title}${r.staff.name}`, total: r.total, normal: r.normal ?? null }))
      .sort((a, b) => b.total - a.total),
  });
});
loads.get('/reports/history', async (req, res) => {
  const { staff, entries } = await loadHistory(await getSettings());
  const visible = staff.filter((s) => req.user.role !== 'instructor' || s.id === req.user.staff_id);
  const columns = [...new Map(entries.map((e) => [`${e.year}-${e.term}-${e.program}`, { year: e.year, term: e.term, program: e.program }])).entries()]
    .sort((a, b) => a[1].year - b[1].year || a[1].term - b[1].term || a[1].program.localeCompare(b[1].program));
  res.json({ columns: columns.map(([key, c]) => ({ key, ...c })), rows: visible.map((s) => {
    const cells = {};
    for (const e of entries.filter((x) => x.staff_id === s.id)) cells[`${e.year}-${e.term}-${e.program}`] = round2((cells[`${e.year}-${e.term}-${e.program}`] ?? 0) + e.load);
    return { id: s.id, name: `${s.title}${s.name}`, rank: RANKS[s.rank] ?? '', cells };
  }) });
});
loads.get('/audit', allow('department_head', 'school_dean', 'admin'), async (req, res) => res.json(await q('SELECT * FROM audit_log ORDER BY id DESC LIMIT 500')));
