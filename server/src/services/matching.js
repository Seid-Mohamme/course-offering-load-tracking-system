// Automatic course offering from the instructors' interest. No database access, so it is easy to test.
import { RANK_ORDER } from './calc.js';

/** Same course, however it is typed: "Database Systems", "database  systems." and "DATABASE SYSTEMS" match. */
export const courseKey = (title) => String(title ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

export const MAX_PICKS = 3;

/**
 * Who gets which course.
 *  1. More earlier semesters of the same course wins (recorded by the system + declared by the instructor),
 *     even when two or three instructors chose the same course.
 *  2. Then the higher choice (1st beats 3rd).
 *  3. Then the instructor with fewer courses already offered in this run, then the higher academic rank, then the lower staff number.
 * An instructor never receives more than `maxPerInstructor` courses. A course nobody chose stays open.
 *
 *  offerings   [{ id, title }]   the open courses
 *  interests   [{ staff_id, offering_id, choice }]
 *  experience  (staff_id, courseKey) => { recorded, declared }
 *  staff       Map staff_id => { rank, already }  (already = courses the instructor already has in this period)
 */
export function matchInterests({ offerings, interests, experience, staff, maxPerInstructor = MAX_PICKS }) {
  const byId = new Map(offerings.map((o) => [o.id, o]));
  const pairs = interests.filter((i) => byId.has(i.offering_id)).map((i) => {
    const e = experience(i.staff_id, courseKey(byId.get(i.offering_id).title));
    return { ...i, recorded: e.recorded, declared: e.declared, total: e.recorded + e.declared };
  });
  const rankOf = (id) => RANK_ORDER.indexOf(staff.get(id)?.rank ?? '');
  const given = new Map([...staff].map(([id, s]) => [id, s.already ?? 0]));
  const taken = new Set();
  const assignments = [];
  // Re-sorted after every award, so the "fewer courses so far" rule really balances the load.
  const pending = [...pairs];
  while (pending.length) {
    pending.sort((a, b) => b.total - a.total || a.choice - b.choice || (given.get(a.staff_id) ?? 0) - (given.get(b.staff_id) ?? 0)
      || rankOf(b.staff_id) - rankOf(a.staff_id) || a.staff_id - b.staff_id);
    const win = pending.shift();
    if (taken.has(win.offering_id) || (given.get(win.staff_id) ?? 0) - (staff.get(win.staff_id)?.already ?? 0) >= maxPerInstructor) continue;
    taken.add(win.offering_id);
    given.set(win.staff_id, (given.get(win.staff_id) ?? 0) + 1);
    const others = pairs.filter((p) => p.offering_id === win.offering_id && p.staff_id !== win.staff_id).length;
    assignments.push({ offering_id: win.offering_id, staff_id: win.staff_id, choice: win.choice, experience: win.total, contested: others,
      reason: reason(win, others) });
  }
  return { assignments, open: offerings.filter((o) => !taken.has(o.id)).map((o) => o.id) };
}

const ordinal = (n) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;
function reason(w, others) {
  const sem = (n) => `${n} earlier semester${n === 1 ? '' : 's'}`;
  const exp = w.total > 0 ? `${sem(w.total)} of this course (${w.recorded} recorded, ${w.declared} declared)` : 'no earlier experience of this course';
  return `${exp[0].toUpperCase()}${exp.slice(1)}; ${ordinal(w.choice)} choice${others ? `; chosen over ${others} other instructor${others === 1 ? '' : 's'}` : ''}`;
}
