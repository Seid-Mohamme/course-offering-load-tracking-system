// Everything the public pages show. No sign-in needed. Only offerings that the committee prepared AND the department head approved are shown.
import express from 'express';
import { q, one } from '../db/db.js';
import { periodName, getSettings } from '../common.js';
import { eligible, RANKS, courseLoad, round2 } from '../services/calc.js';
import { rankInstructors } from '../services/ranking.js';
import { rankingData } from '../services/loads.js';
import { fullyApproved } from '../services/review.js';
import { DAYS } from './schedule.js';
import { courseKey } from '../services/matching.js';

export const site = express.Router();

const approved = `JOIN offering_reviews r ON r.period_id=o.period_id AND r.dept_code=o.school_dept AND r.status='approved'`;
const latest = (program) => one(`SELECT p.* FROM periods p WHERE p.program=$1 AND EXISTS (SELECT 1 FROM offering_reviews r WHERE r.period_id=p.id AND r.status='approved')
  ORDER BY p.year DESC, p.term DESC LIMIT 1`, [program]);

async function track(period, settings) {
  const courses = await q(`SELECT o.title, o.school_dept AS dept, o.class_year, o.semr, o.cr_hr, o.lec_hr, o.lab_hr, o.tut_hr, o.lec_sec, o.lab_sec, o.tut_sec, s.name AS instructor
    FROM offerings o ${approved} LEFT JOIN staff s ON s.id=o.staff_id WHERE o.period_id=$1 ORDER BY o.school_dept, o.title`, [period.id]);
  const out = { period: { id: period.id, name: periodName(period), program: period.program }, complete: await fullyApproved(period.id),
    courses: courses.map((c) => ({ title: c.title, dept: c.dept, class_year: c.class_year, semr: c.semr, cr_hr: c.cr_hr, instructor: c.instructor, load: round2(courseLoad(c, settings)) })), ranking: [], terms: [], schedule: [] };
  const slots = await q(`SELECT c.* FROM class_schedule c JOIN offering_reviews r ON r.period_id=c.period_id AND r.dept_code=c.dept_code AND r.status='approved' WHERE c.period_id=$1 ORDER BY c.dept_code, c.class_year NULLS LAST, c.day, c.start_time`, [period.id]);
  const byKey = new Map(courses.map((c) => [`${c.dept}|${courseKey(c.title)}`, c.instructor]));
  out.schedule = slots.map((x) => ({ dept: x.dept_code, class_year: x.class_year, course: x.course_title, section: x.section, kind: x.kind, day: x.day, day_name: DAYS[x.day - 1], start: x.start_time, end: x.end_time, room: x.room, instructor: byKey.get(`${x.dept_code}|${x.course_key}`) ?? null }));
  if (period.program !== 'regular' && out.complete) { // the track and priority are published once every department has approved
    const records = (await rankingData(period, settings)).filter((x) => eligible(x.staff, period.program, settings));
    const ranked = rankInstructors(records);
    out.terms = ranked[0]?.terms.map((t) => `${t.year} ${t.term === 3 ? 'Summer' : `Sem ${t.term}`}`) ?? [];
    out.ranking = ranked.map((r) => ({ position: r.position, name: `${r.staff.title}${r.staff.name}`, dept: r.staff.dept_code, rank: RANKS[r.staff.rank] ?? '',
      terms: r.terms.map((t) => t.load), past: r.pastLoad, current: r.currentAdditional, total: round2(r.pastLoad + r.currentAdditional) }));
  }
  return out;
}

const periodsList = async () => (await q(`SELECT p.id, p.year, p.term, p.program FROM periods p WHERE EXISTS (SELECT 1 FROM offering_reviews r WHERE r.period_id=p.id AND r.status='approved')
  ORDER BY p.year DESC, p.term DESC`)).map((p) => ({ id: p.id, name: periodName(p), program: p.program, year: p.year, term: p.term }));

site.get('/public/period/:id', async (req, res) => {
  const p = await one(`SELECT p.* FROM periods p WHERE p.id=$1 AND EXISTS (SELECT 1 FROM offering_reviews r WHERE r.period_id=p.id AND r.status='approved')`, [Number(req.params.id)]);
  if (!p) return res.status(404).json({ error: 'Not published' });
  res.set('Cache-Control', 'public, max-age=30');
  res.json(await track(p, await getSettings()));
});

site.get('/public/site', async (req, res) => {
  const settings = await getSettings();
  const departments = await q(`SELECT d.code, d.name,
      (SELECT count(*)::int FROM staff s WHERE s.dept_code = d.code AND s.status IN ('active','requested')) AS instructors
    FROM departments d ORDER BY d.sort`);
  const current = await one(`SELECT * FROM periods WHERE program='regular' ORDER BY is_current DESC, year DESC, term DESC LIMIT 1`);
  const windows = current ? await q('SELECT dept_code, opens_at, deadline FROM interest_windows WHERE period_id=$1', [current.id]) : [];
  const published = {};
  for (const program of ['regular', 'extension', 'summer']) {
    const p = await latest(program);
    if (p) published[program] = await track(p, settings);
  }
  const announcements = await q('SELECT id, title, body, pinned, published_on FROM announcements ORDER BY pinned DESC, published_on DESC, id DESC LIMIT 12');
  const catalog = await q(`SELECT school_dept AS dept, class_year, semr, title, code, cr_hr FROM courses WHERE active ORDER BY school_dept, class_year NULLS LAST, semr, title`);
  const calendar = await q(`SELECT id, title, start_date, end_date, category, note FROM calendar_events ORDER BY start_date, id`);
  res.set('Cache-Control', 'public, max-age=30');
  res.json({ now: new Date(), period: current && { id: current.id, name: periodName(current) }, departments, windows, published, periods: await periodsList(), catalog, calendar, announcements });
});
