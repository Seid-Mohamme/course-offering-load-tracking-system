# COALTS: Course Offering and Academic Load Tracking (DDUIOT School of Computing)

## Folders
    client/     React screens (what people see)
      src/pages/        one file per screen (Home.jsx is the public front page)
      src/site.js       school name and contact details shown on the front page
      src/components/   shared table, form, dialog, logo and icons
      public/           DDU logo
    server/     Node + Express API and PostgreSQL
      src/routes/       auth, people, courses, loads, agreements
      src/services/     calculation, ranking, agreements, Excel, payment package
      src/middleware/   sign-in, roles, errors
      src/db/           tables (schema.js), automatic setup, demo accounts and the 2019 data
      test/             checks against your sheet and agreements
    api/, netlify/      small entry files that Vercel and Netlify require
    docs/               database tables and relations
    .data/              built-in database (created when you start; safe to delete)

## Quick start (VS Code, nothing else to install)
You only need **Node 22** (20.10 or newer). No Docker, no PostgreSQL, no `.env` file.
```
npm install
npm run dev
```
Open http://localhost:5173. The public front page opens first; choose **Sign in** and pick one of the demo accounts listed on the sign-in page.

With no `DATABASE_URL`, the app uses a **built-in PostgreSQL database** stored in the folder `.data` (created on first start, with the tables and demo accounts).
To start from scratch, stop the app and delete the `.data` folder. Everything else, including deployment, uses a normal PostgreSQL server.

Optional `.env` (copy `.env.example`): `JWT_SECRET`, `DEMO_MODE`, `DATABASE_URL`. On your own computer none of them is required: a missing `JWT_SECRET` is replaced automatically.
The `.env` file must be named exactly `.env` and sit in the project folder next to `package.json`.

### Use PostgreSQL instead of the built-in database
Set `DATABASE_URL` in `.env` (then restart):
- Docker: `docker compose up -d`, then `DATABASE_URL=postgresql://ddu:ddu@localhost:5432/coalts`
- Installed PostgreSQL: `CREATE USER ddu WITH PASSWORD 'ddu' CREATEDB; CREATE DATABASE coalts OWNER ddu;` and the same URL
- Neon or Supabase: paste the pooled connection string

### If something does not start
| Message | Fix |
|---|---|
| Port 5000 is already in use | An earlier `npm run dev` is still running. Close it (Ctrl+C), or on Windows: `netstat -ano \| findstr :5000`, then `taskkill /PID <number> /F` |
| PostgreSQL is not running at localhost:5432 | You set `DATABASE_URL` but no server is there. Start it, or delete the `DATABASE_URL` line to use the built-in database |
| The database refused the user name or password | Fix USER:PASSWORD in `DATABASE_URL` |
| That database does not exist | `createdb coalts`, or fix the name at the end of `DATABASE_URL` |
| SSL connection failed / does not use SSL | SSL is automatic (off for localhost, on for Neon and Supabase). Force it with `DB_SSL=true` or `false` |
| DATABASE_URL is not set (on Netlify) | Add it under Site settings, Environment variables |
| JWT_SECRET is missing or too short | Only on a hosted site with `DEMO_MODE=false`: set `JWT_SECRET` |

Open http://localhost:5173/api/health at any time. It shows `database: connected` and the engine (built-in or PostgreSQL), or the exact problem.

## The public website
The front page (before sign-in) works like a university site: header with navigation, the current semester with each department's course-interest deadline, the list of courses offered (instructors appear after committee approval),
departments, how the offering is decided, announcements and a footer. It shows no accounts, emails or unapproved proposals.
- Announcements: the committee and department heads write them under **Announcements** in the portal.
- Contact details in the footer: edit `client/src/site.js` (office, phone, email, website). Empty lines are not shown.
- Sign-in is behind the **Sign in** button; signed-in users reach the front page from **Public website** in the menu.

## One course offering for three departments
Course offering is done at school level, not per department.

- The **Course offering committee** (account `committee`) offers the courses of **IT, CS and SE** in one list for each period.
  It adds, edits and deletes courses, picks from the catalog, copies a previous period (one department or all three), imports an Excel sheet
  (one department at a time: the other two stay untouched), keeps the course catalog and opens new periods.
- Each **department head** (`head` for IT, `head.cs`, `head.se`) sees the whole offering and assigns instructors **only for the courses of their own department**.
  The head is notified when the committee offers courses for the department.
- The **dean** and **instructors** see the whole offering. Instructors apply for open extension and summer courses; the application goes to the head of that department.
- Priority ranking and approval for a head show only the open courses of that department.
- Departments are listed in the `departments` table (IT, CS, IS). Staff, courses and offerings each carry a department.

Not changed: teaching load, agreements, staff and user administration are still open to every department head (not limited to their own department).

## Course interest, automatic offering and committee approval
The yearly flow, for all three departments (IT, CS and SE) together:

1. **Course list.** The committee puts the courses of every batch (class year) into the course offering of the period (add, catalog, copy a previous period or Excel import).
2. **Deadline.** The committee sets the course interest deadline (all departments, or one). Instructors are notified, and the committee can send a reminder to those who have not chosen.
3. **Interest.** Each instructor chooses **up to 3 courses**, from their own or other departments, **each from a different batch**, before the deadline (page *Course interest*). After the deadline the choices are locked.
4. **Earlier experience.** Instructors (or the committee and heads on their behalf) record the semesters they already taught a course (page *Teaching experience*). The system adds the semesters it recorded itself from earlier approved offerings.
5. **Automatic offering.** The committee runs it (page *Course Offering → Automatic Offering*). For each course, even when two or three instructors chose it:
   - the instructor with the **most earlier semesters of that course** is proposed;
   - equal experience: the higher choice (1st beats 3rd), then the instructor with fewer courses so far, then the higher academic rank;
   - nobody gets more than 3 courses; a course nobody chose stays open.
   Every proposal shows its reason (for example "3 earlier semesters of this course (2 recorded, 1 declared); 1st choice; chosen over 2 other instructors").
6. **Committee review.** The committee changes any proposed instructor, then **Approve and publish**. Only then do assignments become real (teaching load, agreements) and the instructors are notified. Every approval is logged.
7. **Track.** The *Instructor track* page lists every instructor of the school: courses taught, different courses, semesters, declared semesters. It grows with each approved offering.

**Academic rank history**: Staff, *Rank history*. A rank change is recorded automatically; the head can add earlier ranks with their start year.

**Notifications** (inside the system, bell icon and Notifications page): deadline opened or changed, reminders, saved choices, proposal approved (to each assigned instructor, to the other instructors who chose courses, and to the department heads), experience recorded on your behalf, courses offered to a department. They are not sent by email.

The demo database includes **2019 Semester 2** with course interest open for 14 days, invented experience and choices for most instructors, so you can press *Run automatic offering* straight away (it asks to confirm because the deadline has not passed).

Database: see `docs/DATABASE.md` (tables, relations and example queries).

## Screens
| Screen | Committee | Department head | Dean | Finance | Instructor |
|---|---|---|---|---|---|
| Dashboard, notifications | yes | yes | yes | yes | own |
| Course interest (choose 3 courses) | set deadline, overview | view | view | | choose |
| Automatic offering and approval | run, change, approve | view | view | | |
| Course offering (all 3 departments) | edit | assign own department | view | | apply |
| Teaching experience / instructor track | track, add | track, add | track | | own |
| Course catalog | edit | view | view | | |
| Teaching load (+ Excel export) | | edit | view | view | own |
| Extension and summer priority | | approve (own department) | view | | own rank |
| Agreements, grades, payment package | | manage | view | finance steps | own, upload grades |
| Staff, calculation settings, audit log | | edit | view | | |
| Reports | | yes | yes | yes | |
| User accounts | | yes | | | |
| My profile | | | | | yes |

## Demo logins (demonstration and training only)
Used when `DEMO_MODE=true` (the default on your own computer when no `DATABASE_URL` is set). They are listed on the sign-in page **only in demo mode**.
On a real deployment (`DEMO_MODE=false`) the list is not sent by the server at all.

| Email | Password | Role |
|---|---|---|
| admin@ddu.edu.et | admin@1234 | System Administrator (creates all accounts) |
| committee@ddu.edu.et | committee@1234 | Course offering committee (school level) |
| deputy@ddu.edu.et | deputy@1234 | Deputy Scientific Director (signs agreements, view only elsewhere) |
| director@ddu.edu.et | director@1234 | Scientific Director (signs agreements, view only elsewhere) |
| registrar@ddu.edu.et | registrar@1234 | Registrar (uploads the academic calendar and class schedule) |
| head@ddu.edu.et | head@1234 | Department head, IT |
| head.cs@ddu.edu.et | head@1234 | Department head, CS |
| head.se@ddu.edu.et | head@1234 | Department head, SE |
| dean@ddu.edu.et | dean@1234 | School dean |
| finance@ddu.edu.et | finance@1234 | Finance |
| it-001@ddu.edu.et … it-014@ddu.edu.et, cs-001…004, se-001…004 | staff@1234 | Instructors |

The IT data is the real 2019 sheet. The CS and SE staff and courses ("CS Instructor 1", ...) are invented. Passwords cannot be changed in demo mode.
Step-by-step checks for every role are in **docs/TEST-PLAN.md**.

## How the offering is published (regular, extension and summer)
1. **Committee** (school level, all three departments) lists courses, runs the automatic offering (or edits), and assigns instructors.
2. **Send to the department head**: the committee sends each department (IT, CS, SE). Heads cannot assign; they review.
3. **Each head approves or returns** (with a reason). Any later change by the committee puts the department back to draft.
4. **School dean**: when every department with courses is approved by its head, the offering appears on the dean's dashboard under **Offering approval**. The dean approves (or returns it with a reason).
5. **After the dean approves:** instructors are notified and see their own courses (with the class schedule and, for extension and summer, their priority) under **My offered courses**; the committee and heads are notified; the offering appears on the **public website**; and it is posted to **Telegram** when configured.
6. **Extension and summer priority:** the window is **3 consecutive terms = the 2 previous terms + the current term**. Lowest total load comes first (ties: fewer courses, longest wait, lower regular load, higher academic rank).
   When the next semester is opened the window slides: the oldest term drops out but stays in the history (Reports). The committee feeds earlier terms (add, or upload CSV `staff_no,year,term,load,courses,note`; sample data is marked DEMO).
   After all approvals the public website shows each instructor's previous terms, this term, total and priority.
7. **Public website**: program tabs (Regular, Extension, Summer), a semester selector, department tabs, courses grouped by batch and semester, the class schedule with the instructor, the academic calendar, and the curriculum by batch and semester.
8. **Academic calendar and class schedule**: only the **Registrar** downloads the CSV templates under **Calendar Class Schedule**, fills them, and uploads (the schedule per department). Everyone else views them. Schedule rows are matched to the offered courses; the public website shows calendar and schedule, and each instructor sees the slots beside their own courses.
9. **Instructors by upload:** under **Staff**, a department head (or the administrator) downloads the template, fills it from Excel (save as CSV) and presses **Upload instructors (CSV)**. A head adds only the own department; the administrator can also create their logins.
10. **Roles:** the School Dean only views the offered courses and approves (one menu item, *Offered courses & approval*); only the committee and the department heads prepare the offering. **Calculation settings** are for the System Administrator only.

### Telegram (optional)
Create a bot with @BotFather, add it as an administrator of your channel or group, then set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (for example `@ddu_soc`) and optionally `PUBLIC_URL`. The dean's approval posts the offering. The committee and dean also have a **Share on Telegram** button. The public page has a Telegram share link as well.

## Step 1. Test in VS Code (demo)
```
npm install
npm run dev          # http://localhost:5173
npm test             # 32 automatic tests
npm run db:check     # prints database engine, schema version and accounts
```
Open the site, press **Sign in**, click a demo account on the login page, and follow docs/TEST-PLAN.md.
Want to test against PostgreSQL (what the hosted site uses)? Put `DATABASE_URL=...` in `.env`, run `npm run db:setup`, `npm run db:check`.

## Step 2. Deploy for school use (Netlify or Vercel + Neon/Supabase)
The deployed site has **no demo accounts**. It starts empty; the System Administrator creates everyone else.

1. **Database.** Create a free PostgreSQL database at Neon or Supabase. Copy the **pooled** connection string.
   The tables are created automatically on the first request. To prepare them yourself first: paste `docs/schema.sql` in the SQL editor,
   or run `npm run db:setup` with that `DATABASE_URL` in `.env`. Check with `npm run db:check` (it should say `Schema version: 11 ... OK`).
2. **Rehearse against the hosted database from VS Code.** Put in `.env`: `DATABASE_URL`, `DEMO_MODE=false`, `JWT_SECRET`, `SETUP_KEY`.
   Run `npm run dev` and do the first-run setup below. Test, then clear the test rows or use a fresh database for the real launch.
3. **Host.**
   - **Netlify:** push to GitHub, Add new site, Import from Git. Settings come from `netlify.toml`.
   - **Vercel:** import the repo. Settings come from `vercel.json`.
4. **Environment variables** (Netlify: Site settings; Vercel: Project settings):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | pooled connection string |
   | `JWT_SECRET` | 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
   | `DEMO_MODE` | `false` |
   | `SETUP_KEY` | a private word of 8+ characters, used once |
   | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `PUBLIC_URL` | optional, for posting the approved offering to Telegram |

5. **Check** `https://YOUR-SITE/api/health` says `database: connected`.
6. **First-run setup.** Open the site, press Sign in. A **First-time setup** screen asks for the setup key, name, username, email and a 10+ character password.
   It creates the System Administrator and then never appears again (also impossible to repeat). Afterwards you may delete `SETUP_KEY`.
   Alternative without the screen: `ADMIN_PASSWORD=... npm run db:setup` against the hosted `DATABASE_URL`.
7. **Create the accounts (System Administrator, "User accounts" page):**
   - Add the committee, department heads (choose the department), dean and finance accounts.
   - Add instructors: **Import staff list** (paste columns `staff_no, name, dept, title, email, rank` from Excel, tick "create logins"), or add one by one under Staff.
   - **Create logins for all staff** makes accounts for instructors that have none.
   - Temporary passwords are shown **once**: download the CSV and hand them out. Everyone must choose their own password at first sign-in.
   - **Reset password** gives a new one-time password; **Disable** blocks a person who left.
8. The committee or a department head then opens the first academic period, and the course-interest window.

Never set `DEMO_MODE=true` on a database that holds real data.

## Upgrading
Keep your database. Run `npm install`, then `npm run db:setup` once (or just open the site: tables are upgraded on the first request). Data is kept.

## Calculation rules (the department head can change them under Calculation settings)
- Course load = lecture hrs × sections + 0.67 × lab hrs × sections + 0.67 × tutorial hrs × sections
- Total = courses + position (head/coordinator 6, dean 7) + HDP + project + batch advisor + QA + other
- Overload = total − normal load. None for "Requested" or on-leave staff.
- Payment = hours × 16 weeks × rank rate. Extension uses the overload rate; summer uses the break-time rate.
- Priority: lowest extension + summer load over the previous 3 terms (plus this term) first.

## Confirm before real use
- Kumkumo Kussia: sheet overload 13.73, agreement 13.06. The agreement figure is used.
- Girum Dagnaw: the sheet total 14 leaves out System Analysis and Design. Full total 13.01 (overload 1.01, not 2).
- Normal load is 9 for some lecturers and 12 for others, copied from the sheet.
- Six instructors have no academic rank, so no payment is calculated for them.
- There is no extension rate in the rate table, and summer is paid for 16 weeks. Confirm both.

## Excel import
Use the department course offering layout (.xlsx). Course hours go in columns H to N and duties in O to S.
The committee chooses the department, and importing replaces the courses of **that department** in the selected period (the others stay).
It is blocked once a signed agreement exists for that department and period.

## Not included yet
Email notifications, electronic signatures, committee meeting minutes and voting, application deadlines,
academic rank history, and automatic backups (use your database provider's).

## Tests
`npm test` runs on the built-in database. To test against PostgreSQL: `DATABASE_URL=postgresql://... npm test` (use an empty test database).


## Course Offering module (v10)

One menu item, **Course Offering**, with three tabs:

- **Automatic Offering** (committee): offer the catalog courses uploaded by each department head, run the matching, check each instructor's interests and press *Approve* per instructor (or *Approve all*).
- **Offered Courses**: the list of offered courses (CSV upload of an offering, committee only).
- **Offering Approval**: committee sends to the department heads, then the school dean approves, then it returns to the committee, who presses **Publish on the website and Telegram**.

Other changes: **Courses** is a department-head-only module (add or upload CSV); only department heads can create a **New period**; menus renamed *Extension Summer Priority* and *Agreements*.

Upload templates (download button in each upload dialog): `/templates/calendar`, `schedule` (registrar), `staff`, `courses` (heads), `offerings`, `past-loads` (committee).


## Deputy Scientific Director and Scientific Director (v11)

Two new roles, created by the system administrator under *User accounts*. They sign the regular overload, extension and summer agreements digitally, and otherwise only view:

- **Instructor Loads**: the loads and the courses each instructor takes in every period and program (regular, extension, summer). Only published courses are shown.
- **Course Offering**: the *Offered Courses* tab only (published offering, view only).
- **Courses**: the course catalog, view only.
- **Agreements**: *Sign* on their own line. They can sign only after the employee, department head and school dean have signed. Both get a notification at that moment, and again when finance approves.
- An agreement can go to the payment package only when all five signatures (employee, head, dean, deputy director, director) are recorded.
