// Review of the course offering: the committee prepares it, the department head approves it, then it is published.
import { q } from '../db/db.js';

/** A change by the committee takes the department's offering back to draft, so nothing unreviewed stays published. */
export async function reopen(periodId, dept, run = q) {
  if (!periodId || !dept) return;
  await run("UPDATE offering_reviews SET status='draft', note='Changed after review' WHERE period_id=$1 AND dept_code=$2 AND status IN ('submitted','head_approved','dean_approved','approved')", [periodId, dept]);
}

/** Departments of a period with their review state and course counts. */
export async function reviewState(periodId) {
  return q(`SELECT d.code AS dept_code, d.name, COALESCE(r.status,'draft') AS status, r.note, r.submitted_at, r.reviewed_at, r.reviewed_by,
      count(o.id)::int AS courses, count(o.id) FILTER (WHERE o.staff_id IS NOT NULL)::int AS assigned,
      count(o.id) FILTER (WHERE o.staff_id IS NULL AND o.proposed_staff_id IS NOT NULL)::int AS proposed
    FROM departments d LEFT JOIN offering_reviews r ON r.period_id=$1 AND r.dept_code=d.code
    LEFT JOIN offerings o ON o.period_id=$1 AND o.school_dept=d.code GROUP BY d.code, d.name, d.sort, r.status, r.note, r.submitted_at, r.reviewed_at, r.reviewed_by ORDER BY d.sort`, [periodId]);
}

/** True when every department that has courses in the period is approved. */
export async function fullyApproved(periodId) {
  const rows = (await reviewState(periodId)).filter((r) => r.courses > 0);
  return rows.length > 0 && rows.every((r) => r.status === 'approved');
}

/** True when every department with courses has its head's approval and the dean has not decided yet. */
export async function waitingForDean(periodId) {
  const rows = (await reviewState(periodId)).filter((r) => r.courses > 0);
  return rows.length > 0 && rows.every((r) => r.status === 'head_approved');
}

/** True when the dean approved every department with courses and the committee has not published yet. */
export async function readyToPublish(periodId) {
  const rows = (await reviewState(periodId)).filter((r) => r.courses > 0);
  return rows.length > 0 && rows.every((r) => r.status === 'dean_approved');
}
