// The database tables. Kept as JavaScript (not a .sql file) so it is bundled into the Netlify function.
// Every statement is safe to run again: it only adds what is missing.
export default `CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY, staff_no TEXT UNIQUE NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT 'Information Technology', qualification TEXT NOT NULL DEFAULT '',
  specialization TEXT NOT NULL DEFAULT '', rank TEXT,
  position TEXT NOT NULL DEFAULT 'none' CHECK (position IN ('none','dept_head','coordinator','school_dean')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','requested','study_leave','maternity_leave','inactive'))
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('department_head','school_dean','instructor')),
  staff_id INT REFERENCES staff(id) ON DELETE CASCADE, must_change BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS periods (
  id SERIAL PRIMARY KEY, year INT NOT NULL, term INT NOT NULL CHECK (term IN (1,2,3)),
  program TEXT NOT NULL CHECK (program IN ('regular','extension','summer')),
  is_current BOOLEAN NOT NULL DEFAULT FALSE, UNIQUE (year, term, program),
  CHECK ((program = 'summer') = (term = 3))
);
CREATE TABLE IF NOT EXISTS offerings (
  id SERIAL PRIMARY KEY, period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  staff_id INT REFERENCES staff(id) ON DELETE SET NULL, title TEXT NOT NULL, dept TEXT NOT NULL DEFAULT 'IT',
  class_year INT, semr TEXT, size INT,
  cr_hr NUMERIC NOT NULL DEFAULT 0, lec_hr NUMERIC NOT NULL DEFAULT 0, lab_hr NUMERIC NOT NULL DEFAULT 0,
  tut_hr NUMERIC NOT NULL DEFAULT 0, lec_sec NUMERIC NOT NULL DEFAULT 0, lab_sec NUMERIC NOT NULL DEFAULT 0,
  tut_sec NUMERIC NOT NULL DEFAULT 0, start_date DATE
);
-- one row per instructor per period: non-course loads and department head adjustments
CREATE TABLE IF NOT EXISTS staff_period (
  staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  normal_load NUMERIC, position_load NUMERIC, hdp NUMERIC NOT NULL DEFAULT 0, project NUMERIC NOT NULL DEFAULT 0,
  batch NUMERIC NOT NULL DEFAULT 0, qa NUMERIC NOT NULL DEFAULT 0, other NUMERIC NOT NULL DEFAULT 0,
  override_total NUMERIC, override_agreement_hours NUMERIC, note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (staff_id, period_id)
);
-- extension/summer load taught before the system was in use (feeds the priority ranking)
CREATE TABLE IF NOT EXISTS past_loads (
  id SERIAL PRIMARY KEY, staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  year INT NOT NULL, term INT NOT NULL CHECK (term IN (1,2,3)),
  load NUMERIC NOT NULL, courses INT NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS applications (
  offering_id INT NOT NULL REFERENCES offerings(id) ON DELETE CASCADE,
  staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE, PRIMARY KEY (offering_id, staff_id)
);
CREATE TABLE IF NOT EXISTS settings (id INT PRIMARY KEY CHECK (id = 1), data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS agreements (
  id SERIAL PRIMARY KEY, period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  snapshot JSONB NOT NULL, hours NUMERIC NOT NULL, amount NUMERIC NOT NULL, version INT NOT NULL DEFAULT 1,
  signatures JSONB NOT NULL DEFAULT '{}', payment_status TEXT NOT NULL DEFAULT 'awaiting_grades',
  deduction NUMERIC NOT NULL DEFAULT 0, comment TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (period_id, staff_id)
);
CREATE TABLE IF NOT EXISTS submissions (
  id SERIAL PRIMARY KEY, agreement_id INT NOT NULL REFERENCES agreements(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL, mime TEXT NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY, username TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- login by email (optional)
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));

-- version 2: course catalog, contacts, account control, notifications
CREATE TABLE IF NOT EXISTS courses (
  id SERIAL PRIMARY KEY, code TEXT UNIQUE, title TEXT NOT NULL, dept TEXT NOT NULL DEFAULT 'IT',
  cr_hr NUMERIC NOT NULL DEFAULT 3, ects NUMERIC, lec_hr NUMERIC NOT NULL DEFAULT 0, lab_hr NUMERIC NOT NULL DEFAULT 0,
  tut_hr NUMERIC NOT NULL DEFAULT 0, class_year INT, semr TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT TRUE
);
ALTER TABLE offerings ADD COLUMN IF NOT EXISTS course_id INT REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, message TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '', is_read BOOLEAN NOT NULL DEFAULT FALSE, at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- fill the catalog from courses already offered (only while it is empty)
INSERT INTO courses (title, dept, cr_hr, lec_hr, lab_hr, tut_hr, class_year, semr)
  SELECT DISTINCT ON (lower(title)) title, dept, cr_hr, lec_hr, lab_hr, tut_hr, class_year, COALESCE(semr, '')
  FROM offerings WHERE NOT EXISTS (SELECT 1 FROM courses) ORDER BY lower(title), id;

-- version 3: school-level course offering for three departments
CREATE TABLE IF NOT EXISTS departments (code TEXT PRIMARY KEY, name TEXT NOT NULL, sort INT NOT NULL DEFAULT 0);
INSERT INTO departments (code, name, sort) VALUES
  ('IT', 'Information Technology', 1), ('CS', 'Computer Science', 2), ('SE', 'Software Engineering', 3)
  ON CONFLICT (code) DO NOTHING;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS dept_code TEXT NOT NULL DEFAULT 'IT' REFERENCES departments(code);
ALTER TABLE users ADD COLUMN IF NOT EXISTS dept_code TEXT REFERENCES departments(code);
UPDATE users SET dept_code = 'IT' WHERE role = 'department_head' AND dept_code IS NULL;
ALTER TABLE offerings ADD COLUMN IF NOT EXISTS school_dept TEXT NOT NULL DEFAULT 'IT' REFERENCES departments(code);
ALTER TABLE courses ADD COLUMN IF NOT EXISTS school_dept TEXT NOT NULL DEFAULT 'IT' REFERENCES departments(code);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','department_head','school_dean','finance','committee','registrar','deputy_director','director','instructor'));
CREATE INDEX IF NOT EXISTS offerings_period_dept ON offerings (period_id, school_dept);
CREATE TABLE IF NOT EXISTS schema_meta (id INT PRIMARY KEY CHECK (id = 1), version INT NOT NULL);
INSERT INTO schema_meta (id, version) VALUES (1, 3) ON CONFLICT (id) DO NOTHING;

-- version 4: course interest with deadlines, experience-based automatic offering, committee approval, rank history
-- The third department is Software Engineering (SE). Databases made with the earlier version had "IS": move everything over.
INSERT INTO departments (code, name, sort) VALUES ('SE', 'Software Engineering', 3) ON CONFLICT (code) DO NOTHING;
UPDATE staff SET dept_code = 'SE', department = 'Software Engineering' WHERE dept_code = 'IS';
UPDATE users SET dept_code = 'SE' WHERE dept_code = 'IS';
UPDATE offerings SET school_dept = 'SE' WHERE school_dept = 'IS';
UPDATE courses SET school_dept = 'SE' WHERE school_dept = 'IS';
UPDATE users SET username = 'head.se', email = CASE WHEN email = 'head.is@ddu.edu.et' THEN 'head.se@ddu.edu.et' ELSE email END
  WHERE username = 'head.is' AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.username = 'head.se');
UPDATE staff SET staff_no = replace(staff_no, 'IS-', 'SE-'), name = replace(name, 'IS Instructor', 'SE Instructor')
  WHERE qualification = 'Demo data' AND staff_no LIKE 'IS-%' AND NOT EXISTS (SELECT 1 FROM staff s2 WHERE s2.staff_no = replace(staff.staff_no, 'IS-', 'SE-'));
DELETE FROM departments d WHERE d.code = 'IS'
  AND NOT EXISTS (SELECT 1 FROM staff WHERE dept_code = 'IS') AND NOT EXISTS (SELECT 1 FROM users WHERE dept_code = 'IS')
  AND NOT EXISTS (SELECT 1 FROM offerings WHERE school_dept = 'IS') AND NOT EXISTS (SELECT 1 FROM courses WHERE school_dept = 'IS');

-- the days when instructors of a department may choose their courses
CREATE TABLE IF NOT EXISTS interest_windows (
  period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE, dept_code TEXT NOT NULL REFERENCES departments(code),
  opens_at TIMESTAMPTZ NOT NULL DEFAULT now(), deadline TIMESTAMPTZ NOT NULL, created_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (period_id, dept_code), CHECK (deadline > opens_at)
);
-- up to three offered courses chosen by each instructor, in order of preference (1 = first choice)
CREATE TABLE IF NOT EXISTS course_interests (
  period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE, staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  offering_id INT NOT NULL REFERENCES offerings(id) ON DELETE CASCADE, choice INT NOT NULL CHECK (choice BETWEEN 1 AND 3),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (period_id, staff_id, offering_id), UNIQUE (period_id, staff_id, choice)
);
-- semesters an instructor taught a course before the system was in use (the system adds the semesters it recorded itself)
CREATE TABLE IF NOT EXISTS teaching_experience (
  id SERIAL PRIMARY KEY, staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE, course_key TEXT NOT NULL, course_title TEXT NOT NULL,
  semesters INT NOT NULL CHECK (semesters BETWEEN 0 AND 60), note TEXT NOT NULL DEFAULT '', entered_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE (staff_id, course_key)
);
-- the instructor suggested by the system or changed by the committee; it becomes the real assignment only when the committee approves
ALTER TABLE offerings ADD COLUMN IF NOT EXISTS proposed_staff_id INT REFERENCES staff(id) ON DELETE SET NULL;
ALTER TABLE offerings ADD COLUMN IF NOT EXISTS proposal_reason TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS offering_approvals (
  id SERIAL PRIMARY KEY, period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE, dept_code TEXT REFERENCES departments(code),
  approved_by TEXT NOT NULL, courses INT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rank_history (
  id SERIAL PRIMARY KEY, staff_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE, rank TEXT, effective_year INT,
  note TEXT NOT NULL DEFAULT '', changed_by TEXT NOT NULL DEFAULT '', at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO rank_history (staff_id, rank, note, changed_by)
  SELECT id, rank, 'Rank when the history started', 'system' FROM staff s
  WHERE rank IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rank_history r WHERE r.staff_id = s.id);
CREATE INDEX IF NOT EXISTS interests_by_offering ON course_interests (offering_id);

COMMENT ON TABLE departments IS 'The three departments of the school: IT, CS and SE';
COMMENT ON TABLE staff IS 'Every instructor; dept_code is the home department';
COMMENT ON TABLE periods IS 'One row per year, semester and program (regular, extension, summer)';
COMMENT ON TABLE offerings IS 'The school course offering: one row per course per period; staff_id is the approved instructor, proposed_staff_id the suggestion waiting for approval';
COMMENT ON TABLE interest_windows IS 'Opening and deadline of course interest selection, per period and department';
COMMENT ON TABLE course_interests IS 'The up to 3 courses each instructor chose, with preference order';
COMMENT ON TABLE teaching_experience IS 'Semesters taught before the system; added to what the system recorded from past offerings';
COMMENT ON TABLE offering_approvals IS 'Log of every time the committee approved and published an offering';
COMMENT ON TABLE rank_history IS 'Academic rank of each instructor over time';
UPDATE schema_meta SET version = 4;

-- version 5: announcements shown on the public front page
CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', pinned BOOLEAN NOT NULL DEFAULT false,
  published_on DATE NOT NULL DEFAULT CURRENT_DATE, created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE announcements IS 'News and notices published on the public front page by the committee or a department head';
UPDATE schema_meta SET version = 5;

-- version 6: System Administrator role; display name for office accounts; settings row always present
ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','department_head','school_dean','finance','committee','registrar','deputy_director','director','instructor'));
INSERT INTO settings (id, data) VALUES (1, '{}') ON CONFLICT (id) DO NOTHING;
CREATE UNIQUE INDEX IF NOT EXISTS users_one_account_per_staff ON users (staff_id) WHERE staff_id IS NOT NULL;
COMMENT ON TABLE users IS 'Sign-in accounts. Created only by the System Administrator (role admin), except the first administrator, who is created by the first-run setup';
UPDATE schema_meta SET version = 6;

-- version 7: review and approval of the course offering (committee -> department head -> published)
CREATE TABLE IF NOT EXISTS offering_reviews (
  period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  dept_code TEXT NOT NULL REFERENCES departments(code),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','returned')),
  submitted_by TEXT, submitted_at TIMESTAMPTZ, reviewed_by TEXT, reviewed_at TIMESTAMPTZ, note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (period_id, dept_code)
);
ALTER TABLE past_loads ADD COLUMN IF NOT EXISTS entered_by TEXT NOT NULL DEFAULT '';
-- databases made before version 7 keep what was already assigned: it counts as approved
INSERT INTO offering_reviews (period_id, dept_code, status, reviewed_by, reviewed_at, note)
  SELECT DISTINCT o.period_id, o.school_dept, 'approved', 'upgrade', now(), 'Approved before review was introduced'
  FROM offerings o WHERE o.staff_id IS NOT NULL AND (SELECT version FROM schema_meta WHERE id=1) < 7
  ON CONFLICT DO NOTHING;
COMMENT ON TABLE offering_reviews IS 'Per period and department: draft -> submitted by the committee -> approved or returned by the department head. Only approved offerings are visible to instructors and the public';
UPDATE schema_meta SET version = 7;

-- version 8: school dean approval, academic calendar, class schedule
ALTER TABLE offering_reviews DROP CONSTRAINT IF EXISTS offering_reviews_status_check;
ALTER TABLE offering_reviews ADD CONSTRAINT offering_reviews_status_check CHECK (status IN ('draft','submitted','head_approved','approved','returned'));
ALTER TABLE offering_reviews ADD COLUMN IF NOT EXISTS dean_by TEXT;
ALTER TABLE offering_reviews ADD COLUMN IF NOT EXISTS dean_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS calendar_events (
  id SERIAL PRIMARY KEY, title TEXT NOT NULL, start_date DATE NOT NULL, end_date DATE, category TEXT NOT NULL DEFAULT 'General',
  note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS class_schedule (
  id SERIAL PRIMARY KEY, period_id INT NOT NULL REFERENCES periods(id) ON DELETE CASCADE, dept_code TEXT NOT NULL REFERENCES departments(code),
  course_title TEXT NOT NULL, course_key TEXT NOT NULL, class_year INT, section TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'lecture' CHECK (kind IN ('lecture','lab','tutorial')), day INT NOT NULL CHECK (day BETWEEN 1 AND 7),
  start_time TEXT NOT NULL, end_time TEXT NOT NULL, room TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS class_schedule_period ON class_schedule (period_id, dept_code);
COMMENT ON TABLE calendar_events IS 'University academic calendar, uploaded by department heads or the committee from the CSV template';
COMMENT ON TABLE class_schedule IS 'Weekly class schedule per period and department (1 = Monday). Matched to offerings by course_key';
UPDATE schema_meta SET version = 8;

-- version 9: registrar role (uploads the academic calendar and class schedule)
UPDATE schema_meta SET version = 9;

-- version 10: the dean's approval returns to the committee, which publishes
ALTER TABLE offering_reviews DROP CONSTRAINT IF EXISTS offering_reviews_status_check;
ALTER TABLE offering_reviews ADD CONSTRAINT offering_reviews_status_check CHECK (status IN ('draft','submitted','head_approved','dean_approved','approved','returned'));
UPDATE schema_meta SET version = 10;

-- version 11: Deputy Scientific Director and Scientific Director sign agreements and view offerings, loads and the catalog
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','department_head','school_dean','finance','committee','registrar','deputy_director','director','instructor'));
UPDATE schema_meta SET version = 11;
`;
