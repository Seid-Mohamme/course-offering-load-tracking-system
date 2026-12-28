// Reads a period from the database and applies the calculation and ranking rules.
import { q } from '../db/db.js';
import { RANKS, round2, courseLoad, regularLoad, additionalHours, payment } from './calc.js';
import { buildHistory } from './ranking.js';

/** Loads, hours and money per instructor for one period. */
export async function periodLoads(period, settings) {
  const [staff, offerings, adjustments] = await Promise.all([
    q('SELECT * FROM staff ORDER BY id'),
    q('SELECT * FROM offerings WHERE period_id=$1 ORDER BY id', [period.id]),
    q('SELECT * FROM staff_period WHERE period_id=$1', [period.id]),
  ]);
  return staff.map((s) => {
    const mine = offerings.filter((o) => o.staff_id === s.id);
    const courses = mine.map((c) => ({ ...c, load: round2(courseLoad(c, settings)) }));
    const adj = adjustments.find((a) => a.staff_id === s.id);
    const load = period.program === 'regular'
      ? regularLoad(s, mine, adj, settings)
      : { total: additionalHours(courses, settings), courseCount: courses.length };
    const hours = period.program === 'regular' ? load.agreementHours : load.total;
    return { staff: s, courses, adjustment: adj ?? null, ...load, hours, ...payment(hours, s.rank, period.program, settings) };
  });
}

/** Total load of every instructor in every period, plus earlier loads typed in by the head. */
export async function loadHistory(settings) {
  const [staff, periods, offerings, adjustments, past] = await Promise.all([
    q('SELECT * FROM staff ORDER BY id'), q('SELECT * FROM periods'), q('SELECT * FROM offerings'),
    q('SELECT * FROM staff_period'), q('SELECT * FROM past_loads'),
  ]);
  const entries = past.map((p) => ({ ...p, program: 'past' }));
  for (const p of periods) {
    for (const s of staff) {
      const courses = offerings.filter((o) => o.period_id === p.id && o.staff_id === s.id);
      const adj = adjustments.find((a) => a.period_id === p.id && a.staff_id === s.id);
      if (!courses.length && !adj) continue;
      const load = p.program === 'regular' ? regularLoad(s, courses, adj, settings).total : additionalHours(courses, settings);
      entries.push({ staff_id: s.id, year: p.year, term: p.term, program: p.program, load, courses: courses.length });
    }
  }
  return { staff, entries };
}

export async function rankingData(period, settings) {
  const { staff, entries } = await loadHistory(settings);
  return buildHistory(staff.filter((s) => s.status !== 'inactive'), entries, period, settings);
}

export function snapshotFor(row, period, settings) {
  const summary = period.program === 'regular'
    ? [['Teaching load', row.teaching],
      ...[['HDP', row.hdp], ['Position load', row.position], ['Project advising', row.project], ['Batch advisor', row.batch],
        ['Quality assurance committee', row.qa], ['Other load', row.other]].filter(([, v]) => v > 0),
      ['Total load', row.total], ['Normal load', row.normal], ['Overload', row.overload],
      ...(row.hours !== row.overload ? [['Hours stated in agreement', row.hours]] : [])]
    : [['Total hours', row.hours]];
  return { staff: { title: row.staff.title, name: row.staff.name, staff_no: row.staff.staff_no, rank: RANKS[row.staff.rank] },
    period, hours: row.hours, weeks: row.weeks, rate: row.rate, amount: row.amount,
    courses: row.courses.map(({ title, dept, class_year, cr_hr, load, start_date }) => ({ title, dept, class_year, cr_hr, load, start_date })),
    summary, settings: { labFactor: settings.labFactor, tutFactor: settings.tutFactor } };
}
