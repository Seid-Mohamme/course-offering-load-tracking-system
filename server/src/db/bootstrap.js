// Creates and upgrades the tables, loads the 2019 data, and (in demo mode) the demo accounts.
// Used by "npm run db:setup" and, in demo mode, automatically the first time the API runs.
import bcrypt from 'bcryptjs';
import { one, tx } from './db.js';
import SCHEMA from './schema.js';
import seedData from './seed-data.json' with { type: 'json' };
import { DEFAULT_SETTINGS } from '../services/calc.js';
import { DEMO_PASSWORDS, DEMO_OFFICE, demoEmail, demoMode } from '../services/demo.js';

export const SCHEMA_VERSION = 11;

const DEMO_STAFF = {
  CS: ['CS Instructor 1', 'CS Instructor 2', 'CS Instructor 3', 'CS Instructor 4'],
  SE: ['SE Instructor 1', 'SE Instructor 2', 'SE Instructor 3', 'SE Instructor 4'],
};
const DEPT_NAMES = { IT: 'Information Technology', CS: 'Computer Science', SE: 'Software Engineering' };
// [title, class year, semester, cr.hr, lec, lab, tut, lec sections, lab sections, instructor index or null]
const DEMO_COURSES = {
  CS: [['Data Structures and Algorithms', 2, 'I', 3, 2, 3, 0, 2, 2, 0], ['Operating Systems', 3, 'I', 3, 2, 3, 0, 2, 2, 1],
    ['Compiler Design', 4, 'I', 3, 2, 3, 0, 1, 1, 2], ['Artificial Intelligence', 4, 'I', 3, 2, 3, 0, 1, 2, null],
    ['Computer Graphics', 4, 'I', 3, 2, 3, 0, 1, 1, null], ['Theory of Computation', 3, 'I', 3, 3, 0, 0, 2, 0, null]],
  SE: [['Software Engineering Principles', 2, 'I', 3, 2, 3, 0, 2, 2, 0], ['Software Testing and Quality Assurance', 3, 'I', 3, 2, 3, 0, 2, 2, 1],
    ['Software Architecture', 4, 'I', 3, 2, 3, 0, 1, 1, 2], ['Software Project Management', 4, 'I', 3, 3, 0, 0, 1, 0, null],
    ['Requirements Engineering', 3, 'I', 3, 3, 0, 0, 1, 0, null], ['Mobile Application Development', 3, 'I', 3, 2, 3, 0, 1, 2, null]],
};
// Semester II course lists for the demo of course interest: [title, class year, cr.hr, lec, lab, lec sections, lab sections]
const DEMO_NEXT = {
  CS: [['Algorithms Analysis', 2, 3, 2, 3, 1, 2], ['Computer Architecture', 2, 3, 3, 0, 1, 0], ['Database Systems', 3, 3, 2, 3, 2, 2], ['Computer Networks', 3, 3, 2, 3, 1, 2],
    ['Machine Learning', 4, 3, 2, 3, 1, 1], ['Distributed Systems', 4, 3, 3, 0, 1, 0], ['Operating Systems', 3, 3, 2, 3, 2, 2]],
  SE: [['Object Oriented Software Design', 2, 3, 2, 3, 1, 2], ['Web Engineering', 3, 3, 2, 3, 2, 2], ['Database Systems', 3, 3, 2, 3, 2, 2], ['Software Maintenance and Evolution', 4, 3, 3, 0, 1, 0],
    ['DevOps and Continuous Delivery', 4, 3, 2, 3, 1, 1], ['Human Computer Interaction', 3, 3, 3, 0, 1, 0], ['Software Testing and Quality Assurance', 3, 3, 2, 3, 2, 2]],
};

const hashes = () => Object.fromEntries(Object.entries(DEMO_PASSWORDS).map(([role, pw]) => [role, bcrypt.hashSync(pw, 8)]));

/** Demo logins for every account that still has the ADMIN_PASSWORD (or none). Safe to repeat. */
async function demoAccounts(run, { force = false } = {}) {
  const h = hashes();
  for (const [username, role, dept] of DEMO_OFFICE) {
    await run(`INSERT INTO users (username, password_hash, role, dept_code, email, must_change) VALUES ($1,$2,$3,$4,$5,false)
      ON CONFLICT DO NOTHING`, [username, h[role], role, dept, demoEmail(username)]);
  }
  await run(`INSERT INTO users (username, password_hash, role, staff_id, email, must_change)
    SELECT lower(staff_no), $1, 'instructor', id, lower(staff_no) || '@ddu.edu.et', false FROM staff s
    WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.staff_id = s.id) ON CONFLICT DO NOTHING`, [h.instructor]);
  if (force) {
    for (const [role, hash] of Object.entries(h)) await run('UPDATE users SET password_hash=$1, must_change=false, active=true WHERE role=$2', [hash, role]);
    await run(`UPDATE users SET email = username || '@ddu.edu.et' WHERE role <> 'instructor' OR email IS NULL`);
  }
}

/** Invented CS and SE staff and courses, so the school-level offering shows all three departments. */
async function demoDepartments(run) {
  if ((await run("SELECT 1 FROM staff WHERE dept_code='CS' LIMIT 1")).length) return false;
  const [period] = await run("SELECT id FROM periods WHERE program='regular' ORDER BY is_current DESC, year DESC, term DESC LIMIT 1");
  if (!period) return false;
  for (const dept of ['CS', 'SE']) {
    const ids = [];
    for (const [i, name] of DEMO_STAFF[dept].entries()) {
      const [{ id }] = await run(`INSERT INTO staff (staff_no, name, title, department, dept_code, rank, qualification, status)
        VALUES ($1,$2,'',$3,$4,$5,'Demo data','active') RETURNING id`, [`${dept}-00${i + 1}`, name, DEPT_NAMES[dept], dept, ['lecturer', 'asst_lecturer', 'lecturer', 'asst_professor'][i]]);
      ids.push(id);
    }
    for (const [title, year, semr, cr, lec, lab, tut, ls, bs, who] of DEMO_COURSES[dept]) {
      await run(`INSERT INTO offerings (period_id, staff_id, title, dept, school_dept, class_year, semr, cr_hr, lec_hr, lab_hr, tut_hr, lec_sec, lab_sec, tut_sec)
        VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11,$12,0)`, [period.id, who == null ? null : ids[who], title, dept, year, semr, cr, lec, lab, tut, ls, bs]);
    }
  }
  return true;
}

/** Semester II of 2019 with open course interest, earlier experience and some choices already made, to try the automatic offering. */
// Extension and summer sample data: 3 earlier terms of load for every instructor, and courses waiting to be offered.
const DEMO_EXT = [
  ['IT', 'Database Systems', 3, 4, 2, 3, 0, 1, 1, 0], ['IT', 'Computer Networks', 3, 4, 2, 3, 0, 1, 1, 0], ['IT', 'Web Programming', 3, 3, 2, 3, 0, 1, 1, 0],
  ['CS', 'Data Structures and Algorithms', 2, 3, 2, 3, 0, 1, 1, 0], ['CS', 'Operating Systems', 3, 4, 2, 3, 0, 1, 1, 0],
  ['SE', 'Software Testing', 4, 3, 2, 3, 0, 1, 1, 0], ['SE', 'Software Project Management', 4, 3, 3, 0, 0, 1, 0, 0],
];
async function demoTracks(run) {
  if ((await run("SELECT 1 FROM past_loads WHERE note='DEMO' LIMIT 1")).length) return false;
  const staff = await run("SELECT id FROM staff WHERE status IN ('active','requested') ORDER BY id");
  for (const [i, s] of staff.entries()) for (const [j, [y, t]] of [[2018, 1], [2018, 2], [2018, 3]].entries()) {
    if ((i + j) % 3 === 0) continue;
    await run("INSERT INTO past_loads (staff_id, year, term, load, courses, note, entered_by) VALUES ($1,$2,$3,$4,1,'DEMO','demo')", [s.id, y, t, [4.01, 6.02, 2][(i * 2 + j) % 3]]);
  }
  const [ext] = await run("SELECT id FROM periods WHERE year=2019 AND term=1 AND program='extension'");
  const [sum] = await run("SELECT id FROM periods WHERE year=2018 AND term=3 AND program='summer'");
  for (const [pid, list] of [[ext?.id, DEMO_EXT], [sum?.id, DEMO_EXT.slice(0, 4)]]) {
    if (!pid || (await run('SELECT 1 FROM offerings WHERE period_id=$1 LIMIT 1', [pid])).length) continue;
    for (const [d, title, yr, cr, lec, lab, tut, ls, bs, ts] of list) {
      await run(`INSERT INTO offerings (period_id, title, dept, school_dept, class_year, semr, cr_hr, lec_hr, lab_hr, tut_hr, lec_sec, lab_sec, tut_sec)
        VALUES ($1,$2,$3,$3,$4,'II',$5,$6,$7,$8,$9,$10,$11)`, [pid, title, d, yr, cr, lec, lab, tut, ls, bs, ts]);
    }
  }
  // the 2019 first semester sheet is real, published data
  await run(`INSERT INTO offering_reviews (period_id, dept_code, status, reviewed_by, reviewed_at, note)
    SELECT DISTINCT o.period_id, o.school_dept, 'approved', 'demo', now(), 'Demo data' FROM offerings o WHERE o.staff_id IS NOT NULL ON CONFLICT DO NOTHING`);
  return true;
}

// Sample academic calendar and class schedule (invented), so the public page and the instructors' pages have something to show.
async function demoCalendar(run) {
  if ((await run('SELECT 1 FROM calendar_events LIMIT 1')).length) return false;
  const ev = [['Registration for Semester 2', '2027-02-01', '2027-02-12', 'Registration'], ['Classes begin', '2027-02-15', null, 'Classes'], ['Course interest deadline', '2027-02-26', null, 'Deadline'],
    ['Mid-semester examinations', '2027-04-05', '2027-04-16', 'Exam'], ['Ethiopian Good Friday', '2027-04-30', null, 'Holiday'], ['Final examinations', '2027-06-14', '2027-06-25', 'Exam'],
    ['Summer break', '2027-07-05', '2027-08-27', 'Break']];
  for (const [t, a, b, c] of ev) await run("INSERT INTO calendar_events (title, start_date, end_date, category, created_by) VALUES ($1,$2,$3,$4,'demo')", [t, a, b, c]);
  const [p1] = await run("SELECT id FROM periods WHERE year=2019 AND term=1 AND program='regular'");
  if (p1 && !(await run('SELECT 1 FROM class_schedule LIMIT 1')).length) {
    const key = (t) => t.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
    const offs = await run('SELECT title, school_dept, class_year FROM offerings WHERE period_id=$1 AND staff_id IS NOT NULL ORDER BY school_dept, id', [p1.id]);
    const perDept = {};
    for (const o of offs) {
      const i = perDept[o.school_dept] = (perDept[o.school_dept] ?? 0) + 1;
      if (i > 8) continue;
      const day = ((i - 1) % 5) + 1; const h = 8 + ((i * 2) % 8);
      const at = (hh) => `${String(hh).padStart(2, '0')}:30`;
      await run("INSERT INTO class_schedule (period_id, dept_code, course_title, course_key, class_year, section, kind, day, start_time, end_time, room, created_by) VALUES ($1,$2,$3,$4,$5,'A','lecture',$6,$7,$8,$9,'demo')",
        [p1.id, o.school_dept, o.title, key(o.title), o.class_year, day, at(h), at(h + 2), `B${100 + i}`]);
      await run("INSERT INTO class_schedule (period_id, dept_code, course_title, course_key, class_year, section, kind, day, start_time, end_time, room, created_by) VALUES ($1,$2,$3,$4,$5,'A','lab',$6,$7,$8,$9,'demo')",
        [p1.id, o.school_dept, o.title, key(o.title), o.class_year, (day % 5) + 1, at(h + 1), at(h + 4), `Lab ${i % 4 + 1}`]);
    }
  }
  return true;
}

async function demoNextSemester(run) {
  if ((await run("SELECT 1 FROM periods WHERE year=2019 AND term=2 AND program='regular'")).length) return false;
  const [prev] = await run("SELECT id FROM periods WHERE year=2019 AND term=1 AND program='regular'");
  if (!prev) return false;
  const [next] = await run("INSERT INTO periods (year, term, program, is_current) VALUES (2019,2,'regular',false) RETURNING id");
  const taught = await run(`SELECT DISTINCT ON (school_dept, lower(title)) title, school_dept, class_year, semr, cr_hr, lec_hr, lab_hr, tut_hr, lec_sec, lab_sec, tut_sec
    FROM offerings WHERE period_id=$1 AND school_dept='IT' AND dept='IT' AND staff_id IS NOT NULL ORDER BY school_dept, lower(title), id`, [prev.id]);
  const rows = taught.slice(0, 8).map((o) => ({ ...o, class_year: o.class_year ?? 2 }));
  let year = 0; // spread the IT courses over the four batches
  rows.forEach((o) => { o.class_year = (year++ % 4) + 1; });
  for (const dept of ['CS', 'SE']) for (const [title, y, cr, lec, lab, ls, bs] of DEMO_NEXT[dept]) {
    rows.push({ title, school_dept: dept, class_year: y, semr: 'II', cr_hr: cr, lec_hr: lec, lab_hr: lab, tut_hr: 0, lec_sec: ls, lab_sec: bs, tut_sec: 0 });
  }
  const ids = [];
  for (const o of rows) {
    const [{ id }] = await run(`INSERT INTO offerings (period_id, title, dept, school_dept, class_year, semr, cr_hr, lec_hr, lab_hr, tut_hr, lec_sec, lab_sec, tut_sec)
      VALUES ($1,$2,$3,$3,$4,'II',$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [next.id, o.title, o.school_dept, o.class_year, o.cr_hr, o.lec_hr, o.lab_hr, o.tut_hr, o.lec_sec, o.lab_sec, o.tut_sec]);
    ids.push({ id, title: o.title, dept: o.school_dept, year: o.class_year });
  }
  await run(`INSERT INTO courses (title, dept, school_dept, cr_hr, lec_hr, lab_hr, tut_hr, class_year, semr)
    SELECT DISTINCT ON (lower(title)) title, school_dept, school_dept, cr_hr, lec_hr, lab_hr, tut_hr, class_year, COALESCE(semr, '') FROM offerings
    WHERE period_id=$1 AND NOT EXISTS (SELECT 1 FROM courses c WHERE lower(c.title)=lower(offerings.title)) ORDER BY lower(title), id`, [next.id]);
  await run("INSERT INTO interest_windows (period_id, dept_code, opens_at, deadline, created_by) SELECT $1, code, now(), now() + interval '14 days', 'demo' FROM departments", [next.id]);
  const staff = await run("SELECT id, name, dept_code FROM staff WHERE status='active' ORDER BY dept_code, id");
  // declared earlier experience (the demo's invented history), then 3 choices from different batches for most instructors
  for (const [i, s] of staff.entries()) {
    const mine = ids.filter((o) => o.dept === s.dept_code);
    const exp = mine[i % mine.length];
    if (exp && i % 3 !== 2) await run('INSERT INTO teaching_experience (staff_id, course_key, course_title, semesters, note, entered_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
      [s.id, exp.title.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(), exp.title, 1 + (i % 4), 'Demo data', 'demo']);
    if (i % 5 === 4) continue; // a few instructors have not chosen yet
    const picks = [];
    for (let k = 0; picks.length < 3 && k < ids.length; k++) {
      const o = ids[(i * 3 + k * 2 + (i % 2)) % ids.length];
      if (!picks.some((p) => p.id === o.id || p.year === o.year)) picks.push(o);
    }
    for (const [c, o] of picks.entries()) await run('INSERT INTO course_interests (period_id, staff_id, offering_id, choice) VALUES ($1,$2,$3,$4)', [next.id, s.id, o.id, c + 1]);
  }
  await run(`INSERT INTO announcements (title, body, pinned, published_on, created_by) VALUES
    ('Course interest for 2019 Semester 2 is open', 'Instructors of IT, CS and SE choose up to three courses from different batches before the deadline. Sign in to the portal, open Course interest and save your choices.', true, CURRENT_DATE, 'demo'),
    ('How the course offering is decided', 'Where several instructors choose the same course, it is proposed to the instructor with the most earlier semesters of that course. The course offering committee reviews and approves every assignment before it is published.', false, CURRENT_DATE - 3, 'demo'),
    ('Update your teaching experience', 'Add the courses you taught before the system was in use under Teaching experience, so they count when the offering is prepared.', false, CURRENT_DATE - 7, 'demo')`);
  await run('UPDATE periods SET is_current=false WHERE program=\'regular\' AND id <> $1', [next.id]);
  await run('UPDATE periods SET is_current=true WHERE id=$1', [next.id]);
  return true;
}

async function seed(run, password, demo) {
  const data = seedData;
  const hash = bcrypt.hashSync(password, demo ? 8 : 10);
  await run('INSERT INTO settings (id, data) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET data = $1', [DEFAULT_SETTINGS]);
  const [period] = await run("INSERT INTO periods (year, term, program, is_current) VALUES (2019,1,'regular',true) RETURNING id");
  await run("INSERT INTO periods (year, term, program, is_current) VALUES (2019,1,'extension',true), (2018,3,'summer',true)");
  for (const s of data) {
    const [{ id }] = await run(
      'INSERT INTO staff (staff_no, name, title, rank, position, status) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [s.staffNo, s.name, s.title, s.rank, s.position, s.status]);
    await run(`INSERT INTO staff_period (staff_id, period_id, normal_load, position_load, hdp, project, batch, qa, other,
               override_total, override_agreement_hours, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [id, period.id, s.normalLoad, s.positionLoad, s.hdp, s.project, s.batch, s.qa, s.other, s.overrideTotal, s.overrideAgreementHours, s.note]);
    for (const c of s.courses) {
      await run(`INSERT INTO offerings (period_id, staff_id, title, dept, school_dept, class_year, semr, cr_hr, lec_hr, lab_hr, tut_hr, lec_sec, lab_sec, tut_sec)
        VALUES ($1,$2,$3,$4,'IT',$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [period.id, id, c.title, c.dept, c.classYear, c.semr, c.crHr, c.lecHr, c.labHr, c.tutHr, c.lecSec, c.labSec, c.tutSec]);
    }
    await run("INSERT INTO users (username, password_hash, role, staff_id) VALUES ($1,$2,'instructor',$3)", [s.staffNo.toLowerCase(), hash, id]);
  }
  await run(`INSERT INTO courses (title, dept, school_dept, cr_hr, lec_hr, lab_hr, tut_hr, class_year, semr)
    SELECT DISTINCT ON (lower(title)) title, dept, school_dept, cr_hr, lec_hr, lab_hr, tut_hr, class_year, COALESCE(semr, '') FROM offerings
    WHERE NOT EXISTS (SELECT 1 FROM courses) ORDER BY lower(title), id`);
  await run("INSERT INTO users (username, password_hash, role, dept_code) VALUES ('head',$1,'department_head','IT')", [hash]);
  await run("INSERT INTO users (username, password_hash, role) VALUES ('dean',$1,'school_dean')", [hash]);
  return data.length;
}

/**
 * Safe to run again at any time: it never overwrites existing data.
 *  password  first password for the loaded accounts (ignored in demo mode)
 *  demo      also create the demo accounts and demo CS / IS data
 *  seed      false = only create or upgrade the tables
 */
/** The System Administrator: the one account that creates all the others. Returns false when an administrator already exists. */
export async function createAdmin(run, { username = 'admin', email = null, password, full_name = '' }) {
  if ((await run("SELECT 1 FROM users WHERE role='admin' LIMIT 1")).length) return false;
  await run("INSERT INTO users (username, password_hash, role, email, full_name, must_change) VALUES ($1,$2,'admin',$3,$4,false)",
    [String(username).trim().toLowerCase(), bcrypt.hashSync(password, 10), email ? String(email).trim().toLowerCase() : null, full_name]);
  return true;
}

export async function setupDatabase({ password, demo = demoMode(), seed: wantSeed = true, admin = null, log = () => {} } = {}) {
  return tx(async (run) => {
    await run('SELECT pg_advisory_xact_lock(727001)'); // two cold starts must not set up at the same time
    await run(SCHEMA);
    const result = { loaded: 0, demoDepartments: false };
    if (wantSeed && (await run('SELECT count(*)::int AS c FROM staff'))[0].c === 0) {
      result.loaded = await seed(run, password || DEMO_PASSWORDS.department_head, demo);
      log(`Loaded ${result.loaded} instructors from the 2019 first semester sheet.`);
      if (demo) await demoAccounts(run, { force: true });
    }
    if (admin?.password && (await createAdmin(run, admin))) log(`System Administrator "${admin.username ?? 'admin'}" created.`);
    if (demo) {
      result.demoDepartments = await demoDepartments(run);
      result.demoNext = await demoNextSemester(run);
      await demoTracks(run);
      await demoCalendar(run);
      await demoAccounts(run);
      if (result.demoNext) log('Opened demo Semester II with course interest, so you can try the automatic offering.');
      if (result.demoDepartments) log('Added demo Computer Science and Software Engineering staff and courses.');
    }
    return result;
  });
}

export { demoAccounts, hashes };

let ready;
/** Called before every API request. The tables are always created or upgraded. Demo mode also adds the demo data;
 *  a real database stays empty until the System Administrator creates the first account. */
export function ensureReady() {
  if (process.env.AUTO_SETUP === 'false') return Promise.resolve();
  ready ??= (async () => {
    const demo = demoMode();
    const meta = (await one("SELECT to_regclass('public.schema_meta') AS t")).t ? await one('SELECT version FROM schema_meta WHERE id=1') : null;
    const staff = meta ? (await one('SELECT count(*)::int AS c FROM staff')).c : 0;
    const demoReady = !demo || !!(await one("SELECT 1 AS ok FROM users WHERE username='admin'").catch(() => null));
    if (meta?.version >= SCHEMA_VERSION && (staff > 0 || !demo) && demoReady) return;
    await setupDatabase({ demo, seed: demo, log: (m) => console.log(m) });
  })().catch((e) => { ready = undefined; throw e; });
  return ready;
}
