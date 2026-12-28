import { RANK_ORDER, round2, courseLoad, eligible } from './calc.js';

export const termIndex = (year, term) => year * 3 + (term - 1);

/**
 * Build one record per instructor from history.
 * entries: [{staff_id, year, term, program, load, courses}]
 */
export function buildHistory(staff, entries, period, settings) {
  const now = termIndex(period.year, period.term);
  return staff.map((s) => {
    const mine = entries.filter((e) => e.staff_id === s.id);
    const counted = (e) => settings.rankingBasis === 'all' || e.program !== 'regular';
    const terms = [];
    for (let i = settings.lookbackTerms; i >= 1; i--) {
      const idx = now - i;
      const inTerm = mine.filter((e) => termIndex(e.year, e.term) === idx && counted(e));
      terms.push({ year: Math.floor(idx / 3), term: (idx % 3) + 1, load: round2(inTerm.reduce((t, e) => t + e.load, 0)),
        courses: inTerm.reduce((t, e) => t + e.courses, 0) });
    }
    const earlier = mine.filter((e) => e.program !== 'regular' && termIndex(e.year, e.term) < now);
    const last = earlier.length ? Math.max(...earlier.map((e) => termIndex(e.year, e.term))) : null;
    const here = mine.filter((e) => termIndex(e.year, e.term) === now);
    const current = here.filter((e) => e.program !== 'regular');
    return {
      staff: s, terms,
      pastLoad: round2(terms.reduce((t, x) => t + x.load, 0)),
      pastCourses: terms.reduce((t, x) => t + x.courses, 0),
      waited: last == null ? null : now - last, // null = never had an additional course
      currentAdditional: round2(current.reduce((t, e) => t + e.load, 0)),
      currentCourses: current.reduce((t, e) => t + e.courses, 0),
      regularLoad: round2(here.filter((e) => e.program === 'regular').reduce((t, e) => t + e.load, 0)),
    };
  });
}

const rankPos = (r) => RANK_ORDER.indexOf(r.staff.rank);
const waitedValue = (r) => (r.waited == null ? Number.MAX_SAFE_INTEGER : r.waited);
const compare = (a, b) =>
  a.pastLoad + a.currentAdditional - (b.pastLoad + b.currentAdditional) ||
  a.pastCourses + a.currentCourses - (b.pastCourses + b.currentCourses) ||
  waitedValue(b) - waitedValue(a) ||
  a.regularLoad - b.regularLoad ||
  rankPos(b) - rankPos(a) ||
  a.staff.name.localeCompare(b.staff.name);

export const rankInstructors = (records) => [...records].sort(compare).map((r, i) => ({ ...r, position: i + 1 }));

/** Propose who takes each unassigned course, re-ranking after every pick so load spreads out. */
export function proposeAllocation(records, openCourses, applications, program, settings) {
  const pool = records.filter((r) => eligible(r.staff, program, settings)).map((r) => ({ ...r }));
  return openCourses.map((c) => {
    const applicants = new Set(applications.filter((a) => a.offering_id === c.id).map((a) => a.staff_id));
    const candidates = applicants.size ? pool.filter((r) => applicants.has(r.staff.id)) : pool;
    const [first, second] = rankInstructors(candidates);
    if (!first) return { offeringId: c.id, title: c.title, staffId: null, reason: 'No eligible instructor' };
    const reason = `${first.pastLoad} load in the previous ${settings.lookbackTerms} terms, ${first.currentAdditional} already this term` +
      (applicants.size ? ', chosen among applicants' : '');
    const target = pool.find((r) => r.staff.id === first.staff.id);
    target.currentAdditional = round2(target.currentAdditional + courseLoad(c, settings));
    target.currentCourses += 1;
    return { offeringId: c.id, title: c.title, staffId: first.staff.id, name: first.staff.name,
      second: second?.staff.name ?? null, reason };
  });
}
