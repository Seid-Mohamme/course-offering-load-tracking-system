# Test plan (VS Code, demo mode)

Start: `npm install` then `npm run dev`, open http://localhost:5173, press **Sign in**. Click a demo account on the login page, then **Sign in**.
Tick each box. Sign out between roles.

## 1. Public site and login
- [ ] Front page shows announcements, no personal data. "Sign in" opens the login.
- [ ] Wrong password shows an error. Demo accounts are listed (demo mode only).

## 2. System Administrator (`admin@ddu.edu.et` / `admin@1234`)
- [ ] Dashboard is "System overview": account counts, warnings, recent activity.
- [ ] **User accounts**: Add account (committee, head with department, dean, finance, another admin). It appears in the list.
- [ ] **Reset password** shows a one-time password. **Disable / Enable** works. You cannot disable yourself.
- [ ] **Import staff list**: paste `DDU-9001,Test One,SE,Mr.,,lecturer` and tick "create logins". Shows added count and temporary passwords; Download CSV works.
- [ ] **Create logins for all staff** is disabled when everyone has a login.
- [ ] **Staff**: Add / Edit an instructor (password field is visible only to admin). **Audit log** shows your actions.

## 3. Department heads (`head@` IT, `head.cs@`, `head.se@`; `head@1234`)
- [ ] Teaching load, Staff of own department (add/edit), Calculation settings, Course interest (see own department's picks).
- [ ] Course offering: tab for own department, assign instructors for own department only.
- [ ] Rank history of an instructor; Announcements: post one, check it on the public page.
- [ ] No "User accounts" menu (only the administrator has it).

## 4. Course offering committee (`committee@ddu.edu.et` / `committee@1234`)
- [ ] Course interest: window is open (2019 Semester 2). Change the deadline.
- [ ] Course Offering → Automatic Offering: run the matching. Instructors with more experience of the same course are proposed first, maximum 3 courses each.
- [ ] Edit a proposed instructor, approve. Offering shows all three department tabs.
- [ ] Instructor track shows experience per instructor.

## 5. Instructor (`it-001@ddu.edu.et`, `cs-001@`, `se-001@`; `staff@1234`)
- [ ] Course interest: choose up to 3 courses from different batches; the 4th is refused. Save.
- [ ] Teaching experience: declare previous courses. Notifications show offering results after approval.
- [ ] Teaching load, Agreements, My profile show their own data only.

## 5b. Review and approval (new)
- [ ] Committee: Course offering, period 2019 Semester 2: assign, then **Send to the CS head**. Instructor `cs-001` still sees nothing in My offered courses.
- [ ] `head.cs@`: Course offering shows "Waiting for the department head". **Return** without a reason is refused; with a reason it goes back. Send again, then **Approve**.
- [ ] When all three heads have approved, `dean@` sees **Offering approval** (and a banner on the dashboard). Return needs a reason; **Approve and publish** publishes.
- [ ] `cs-001@`: notification arrives only after the dean approves; My offered courses lists only their own courses. The public website (signed out) now lists the courses.
- [ ] Extension period, committee: Extension Summer Priority shows 3 earlier terms; **Upload earlier loads (CSV)**; **Offer automatically**; send all; all three heads approve.
- [ ] Signed-out public page: "Extension and summer: load and priority" shows courses, total load and priority.

## 5c. Calendar Class Schedule (Registrar: `registrar@ddu.edu.et` / `registrar@1234`)
- [ ] Registrar: Calendar Class Schedule: download both templates, upload them (choose the department for the schedule). Heads, committee, dean and instructors can only view. Rows that do not match an offered course are flagged.
- [ ] Public page: Academic calendar and Class schedule appear; `it-001@` sees the slots beside the own courses.

## 6. Dean and finance (`dean@`, `finance@`)
- [ ] Dean menu has one offering item, *Course Offering* (Offered Courses, Offering Approval) (view the offering, approve or return). No Course offering / Automatic offering pages.
- [ ] Calculation settings: only `admin@` sees the menu item; heads get no access.
- [ ] Dean: dashboard, loads of the school, audit log, approve agreements.
- [ ] Finance: agreements and payment tracking, reports.

## 7. Automatic tests
`npm test` should end with `# pass 32  # fail 0`.

## 9. Course Offering v10
- [ ] Head CS: Courses → Upload courses (CSV) with the template; New period button visible only for heads.
- [ ] Committee: Course Offering → Offer courses from the catalog; per-instructor Approve; send to heads.
- [ ] Heads approve; dean approves; committee sees *Publish on the website and Telegram*; only then is it public.

## 10. Directors (v11)
- [ ] `deputy@ddu.edu.et` / `deputy@1234` and `director@ddu.edu.et` / `director@1234`: menu has Instructor Loads, Course Offering (Offered Courses only), Agreements and Courses, with no add or edit buttons.
- [ ] Head records the employee, head and dean signatures: both directors get a notification. Before that, *Sign* is refused.
- [ ] Each director can sign only their own line. Submitting to finance needs all five signatures.
