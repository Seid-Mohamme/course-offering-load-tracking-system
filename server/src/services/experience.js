// What each instructor has already taught: semesters recorded by the system from past offerings + semesters the instructor declared.
import { q } from '../db/db.js';
import { courseKey } from './matching.js';

/** Returns (staffId, courseKey) => { recorded, declared }. Only periods before `period` count as experience. */
export async function loadExperience(period) {
  const past = await q(`SELECT o.staff_id, o.title, p.year, p.term FROM offerings o JOIN periods p ON p.id = o.period_id
    WHERE o.staff_id IS NOT NULL AND p.year * 10 + p.term < $1`, [period.year * 10 + period.term]);
  const semesters = new Map(); // "staff|key" -> Set of "year-term"
  for (const r of past) {
    const k = `${r.staff_id}|${courseKey(r.title)}`;
    (semesters.get(k) ?? semesters.set(k, new Set()).get(k)).add(`${r.year}-${r.term}`);
  }
  const declared = new Map((await q('SELECT staff_id, course_key, semesters FROM teaching_experience')).map((d) => [`${d.staff_id}|${d.course_key}`, d.semesters]));
  return (staffId, key) => ({ recorded: semesters.get(`${staffId}|${key}`)?.size ?? 0, declared: declared.get(`${staffId}|${key}`) ?? 0 });
}

export const fmtDate = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', dateStyle: 'medium', timeStyle: 'short' });
