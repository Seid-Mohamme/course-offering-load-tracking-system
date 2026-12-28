// The school-level course offering: one committee for three departments. Needs the demo database (skipped when it is unreachable).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DEMO_MODE = 'true';
await import('../src/env.js');
const { app } = await import('../src/app.js');
const { ensureReady } = await import('../src/db/bootstrap.js');
const { closePool, q } = await import('../src/db/db.js');

let server, base, ok = true;
before(async () => {
  try { await ensureReady(); } catch { ok = false; return; }
  server = app.listen(0); base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server?.close(); await closePool(); });

const call = async (path, token, method = 'GET', body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (u, p) => (await call('/auth/login', null, 'POST', { username: u, password: p })).body.token;
const course = (dept, title) => ({ title, school_dept: dept, cr_hr: 3, lec_hr: 2, lab_hr: 3, lec_sec: 1, lab_sec: 1 });

test('committee offers courses for all three departments; heads only assign their own', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const committee = await login('committee', 'committee@1234');
  const headIT = await login('head', 'head@1234');
  const headCS = await login('head.cs', 'head@1234');
  const inst = await login('it-001', 'staff@1234');
  const [period] = await q("SELECT id FROM periods WHERE year=2019 AND term=1 AND program='regular'");
  const added = {};
  for (const d of ['IT', 'CS', 'SE']) {
    const r = await call(`/periods/${period.id}/offerings`, committee, 'POST', course(d, `Test ${d} course`));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    added[d] = (await q('SELECT id FROM offerings WHERE title=$1 ORDER BY id DESC LIMIT 1', [`Test ${d} course`]))[0].id;
  }
  // a department head cannot add or delete offerings, and neither can an instructor
  assert.equal((await call(`/periods/${period.id}/offerings`, headCS, 'POST', course('CS', 'x'))).status, 403);
  assert.equal((await call(`/offerings/${added.CS}`, headCS, 'DELETE')).status, 403);
  assert.equal((await call(`/offerings/${added.CS}/assign`, inst, 'PATCH', { staff_id: 1 })).status, 403);
  // everyone sees all three departments in the same list
  const list = (await call(`/periods/${period.id}/offerings`, headCS)).body;
  assert.deepEqual(['CS', 'IT', 'SE'], [...new Set(list.map((o) => o.school_dept))].sort());
  // only the committee assigns instructors; heads review and approve
  const [cs] = await q("SELECT id FROM staff WHERE dept_code='CS' LIMIT 1");
  assert.equal((await call(`/offerings/${added.CS}/assign`, headCS, 'PATCH', { staff_id: cs.id })).status, 403);
  assert.equal((await call(`/offerings/${added.CS}/assign`, committee, 'PATCH', { staff_id: cs.id })).status, 200);
  assert.equal((await call(`/offerings/${added.IT}/assign`, committee, 'PATCH', { staff_id: cs.id })).status, 200);
  assert.equal((await call(`/offerings/${added.SE}/assign`, committee, 'PATCH', { staff_id: null })).status, 200);
  // review: draft -> sent to the head -> approved; only then do the instructor and the public see it
  const [{ id: other }] = await q("SELECT id FROM users WHERE username='cs-001'");
  const csInst = await login('cs-001', 'staff@1234');
  const mineBefore = (await call('/my-offered', csInst)).body.filter((o) => o.title === 'Test CS course');
  assert.equal(mineBefore.length, 0, 'not visible before approval');
  assert.equal((await call(`/periods/${period.id}/review/decision`, headCS, 'POST', { decision: 'approve' })).status, 400, 'nothing sent yet');
  const sent = await call(`/periods/${period.id}/review/submit`, committee, 'POST', { dept: 'CS', force: true });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal((await call(`/periods/${period.id}/review/decision`, headIT, 'POST', { decision: 'approve' })).status, 400, 'another department head cannot approve CS');
  assert.equal((await call(`/periods/${period.id}/review/decision`, headCS, 'POST', { decision: 'return' })).status, 400, 'a reason is needed');
  const returned = await call(`/periods/${period.id}/review/decision`, headCS, 'POST', { decision: 'return', note: 'Check the sections' });
  assert.equal(returned.status, 200);
  assert.equal((await call(`/periods/${period.id}/review/submit`, committee, 'POST', { dept: 'CS', force: true })).status, 200);
  assert.equal((await call(`/periods/${period.id}/review/decision`, headCS, 'POST', { decision: 'approve' })).status, 200);
  assert.equal((await call(`/periods/${period.id}/review/decision`, headCS, 'POST', { decision: 'approve' })).status, 400, 'already decided');
  // approved by the head only: not yet public, instructors see nothing; the dean decides last
  const dean = await login('dean', 'dean@1234');
  assert.ok(!((await call('/public/site')).body.published.regular?.courses ?? []).some((c) => c.title === 'Test CS course'), 'not public before the dean');
  assert.equal((await call('/my-offered', csInst)).body.filter((o) => o.title === 'Test CS course').length, 0);
  assert.equal((await call(`/periods/${period.id}/review/dean`, dean, 'POST', { decision: 'approve' })).status, 400, 'IT and SE heads have not approved');
  await q("UPDATE offering_reviews SET status='head_approved' WHERE period_id=$1 AND dept_code IN ('IT','SE')", [period.id]); // the other departments, for this test
  assert.equal((await call(`/periods/${period.id}/review/dean`, headCS, 'POST', { decision: 'approve' })).status, 403, 'only the dean');
  assert.ok((await call('/approvals', dean)).body.pending.some((p) => p.period.id === period.id), 'waiting on the dean dashboard');
  assert.equal((await call(`/periods/${period.id}/review/dean`, dean, 'POST', { decision: 'return' })).status, 400, 'a reason is needed');
  const deanOk = await call(`/periods/${period.id}/review/dean`, dean, 'POST', { decision: 'approve' });
  assert.equal(deanOk.status, 200, JSON.stringify(deanOk.body));
  assert.equal(deanOk.body.status, 'dean_approved');
  assert.ok(!((await call('/public/site')).body.published.regular?.courses ?? []).some((c) => c.title === 'Test CS course'), 'still not public: the committee publishes');
  assert.equal((await call(`/periods/${period.id}/review/publish`, headCS, 'POST', {})).status, 403, 'only the committee publishes');
  const pubd = await call(`/periods/${period.id}/review/publish`, committee, 'POST', {});
  assert.equal(pubd.status, 200, JSON.stringify(pubd.body));
  assert.equal(pubd.body.telegram.sent, false, 'telegram is optional and not set up here');
  assert.ok((await q("SELECT 1 FROM offerings o JOIN staff s ON s.id=o.staff_id WHERE o.title='Test CS course' AND s.id=$1", [cs.id])).length);
  const pub = (await call('/public/site')).body.published.regular.courses;
  assert.ok(pub.some((c) => c.title === 'Test CS course'), 'approved courses are public');
  // a change by the committee takes it back to draft
  assert.equal((await call(`/offerings/${added.CS}/assign`, committee, 'PATCH', { staff_id: null })).status, 200);
  assert.equal((await q("SELECT status FROM offering_reviews WHERE period_id=$1 AND dept_code='CS'", [period.id]))[0].status, 'draft');
  assert.ok(!((await call('/public/site')).body.published.regular?.courses ?? []).some((c) => c.title === 'Test CS course'));
  assert.equal((await call(`/periods/${period.id}/offerings`, csInst)).status, 403, 'instructors use My offered courses');
  for (const id of Object.values(added)) assert.equal((await call(`/offerings/${id}`, committee, 'DELETE')).status, 200);
});

test('the committee has a limited menu of permissions', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const committee = await login('committee', 'committee@1234');
  assert.equal((await call('/users', committee)).status, 403);
  assert.equal((await call('/audit', committee)).status, 403);
  const me = (await call('/me', committee)).body;
  assert.equal(me.role, 'committee');
  assert.equal(me.departments.length, 3);
});

test('importing a sheet replaces only the chosen department', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const { readFileSync } = await import('node:fs');
  const committee = await login('committee', 'committee@1234');
  const [period] = await q("SELECT id FROM periods WHERE year=2019 AND term=1 AND program='regular'");
  const count = async (d) => (await q('SELECT count(*)::int AS c FROM offerings WHERE period_id=$1 AND school_dept=$2', [period.id, d]))[0].c;
  const [itBefore, seBefore] = [await count('IT'), await count('SE')];
  const data = readFileSync(new URL('./fixtures/offering-2019-s1.xlsx', import.meta.url)).toString('base64');
  assert.equal((await call(`/periods/${period.id}/import`, committee, 'POST', { data, commit: true })).status, 400, 'a department is required');
  const r = await call(`/periods/${period.id}/import`, committee, 'POST', { data, commit: true, school_dept: 'CS' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.imported > 10);
  assert.equal(await count('CS'), r.body.imported);
  assert.equal(await count('IT'), itBefore);
  assert.equal(await count('SE'), seBefore);
  const newStaff = await q("SELECT staff_no FROM staff WHERE dept_code='CS' AND staff_no ~ '^CS-\\d+$' ORDER BY id DESC LIMIT 1");
  assert.ok(newStaff.length);
});

test('course interest: window, 3 picks from different batches, automatic offering, committee edit and approval', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const committee = await login('committee', 'committee@1234');
  const headCS = await login('head.cs', 'head@1234');
  const [next] = await q("SELECT id FROM periods WHERE year=2019 AND term=2 AND program='regular'");
  const inst = await login('cs-001', 'staff@1234');
  const view = (await call(`/periods/${next.id}/interest`, inst)).body;
  assert.equal(view.windows.length, 1);
  assert.ok(view.offerings.length >= 20);
  const open = view.offerings;
  const sameYear = open.filter((o) => o.class_year === 2).slice(0, 2).map((o) => o.id);
  const diff = ['1', '2', '3', '4'].flatMap((y) => open.filter((o) => String(o.class_year) === y).slice(0, 1)).slice(0, 3).map((o) => o.id);
  assert.equal((await call(`/periods/${next.id}/interest/mine`, inst, 'PUT', { offering_ids: sameYear })).status, 400, 'same batch refused');
  assert.equal((await call(`/periods/${next.id}/interest/mine`, inst, 'PUT', { offering_ids: [...diff, open[0].id, open[1].id] })).status, 400, 'more than 3 refused');
  assert.equal((await call(`/periods/${next.id}/interest/mine`, inst, 'PUT', { offering_ids: diff })).status, 200);
  assert.equal((await call(`/periods/${next.id}/interest/mine`, headCS, 'PUT', { offering_ids: diff })).status, 403, 'only instructors choose');
  // after the deadline an instructor can no longer change the choices
  await q("UPDATE interest_windows SET opens_at = now() - interval '2 days', deadline = now() - interval '1 hour' WHERE period_id=$1", [next.id]);
  assert.equal((await call(`/periods/${next.id}/interest/mine`, inst, 'PUT', { offering_ids: diff })).status, 403);
  // experience decides: give cs-002 declared experience of cs-001's first choice
  const first = open.find((o) => o.id === diff[0]);
  const [two] = await q("SELECT id FROM staff WHERE staff_no='CS-002'");
  const inst2 = await login('cs-002', 'staff@1234');
  await q('UPDATE interest_windows SET deadline = now() + interval \'1 day\' WHERE period_id=$1', [next.id]);
  assert.equal((await call(`/periods/${next.id}/interest/mine`, inst2, 'PUT', { offering_ids: [diff[0]] })).status, 200);
  await q("UPDATE interest_windows SET deadline = now() - interval '1 hour' WHERE period_id=$1", [next.id]);
  assert.equal((await call('/experience', inst2, 'PUT', { course_title: first.title, semesters: 5 })).status, 200);
  assert.equal((await call(`/periods/${next.id}/auto-offer`, headCS, 'POST', {})).status, 403, 'only the committee runs it');
  const run1 = await call(`/periods/${next.id}/auto-offer`, committee, 'POST', {});
  assert.equal(run1.status, 200, JSON.stringify(run1.body));
  const row = (await call(`/periods/${next.id}/interest`, committee)).body.offerings.find((o) => o.id === diff[0]);
  assert.equal(row.proposed_staff_id, two.id, 'the more experienced instructor is proposed');
  assert.match(row.proposal_reason, /5 earlier semesters/);
  assert.equal(row.staff_id, null, 'nothing is assigned until approval');
  // instructors cannot see proposals
  assert.equal((await call(`/periods/${next.id}/offerings`, inst)).status, 403);
  assert.equal((await call(`/periods/${next.id}/offerings`, await login('finance', 'finance@1234'))).body.find((o) => o.id === diff[0]).proposed_staff_id, null);
  // the committee changes one proposal, then approves
  const [one1] = await q("SELECT id FROM staff WHERE staff_no='CS-001'");
  assert.equal((await call(`/offerings/${diff[0]}/proposal`, committee, 'PATCH', { staff_id: one1.id })).status, 200);
  const ok1 = await call(`/periods/${next.id}/approve`, committee, 'POST', { dept: 'ALL' });
  assert.equal(ok1.status, 200, JSON.stringify(ok1.body));
  assert.equal((await q('SELECT staff_id FROM offerings WHERE id=$1', [diff[0]]))[0].staff_id, one1.id);
  assert.equal((await call(`/periods/${next.id}/approve`, committee, 'POST', { dept: 'ALL' })).status, 400, 'nothing left to approve');
  // the track now counts the semester
  const track = (await call('/track', committee)).body;
  assert.ok(track.find((s) => s.name === 'CS Instructor 1').courses_taught >= 1);
});

test('rank history is kept when the rank changes', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const headIT = await login('head', 'head@1234');
  const [s] = await q("SELECT * FROM staff WHERE staff_no='IT-001'");
  const before = (await call(`/staff/${s.id}/ranks`, headIT)).body.length;
  const body = { ...s, email: '', rank: 'asst_professor', password: undefined };
  assert.equal((await call(`/staff/${s.id}`, headIT, 'PUT', body)).status, 200);
  const after = (await call(`/staff/${s.id}/ranks`, headIT)).body;
  assert.equal(after.length, before + 1);
  assert.equal(after[0].rank, 'asst_professor');
  assert.equal((await call(`/staff/${s.id}/ranks`, headIT, 'POST', { rank: 'lecturer', effective_year: 2015, note: 'earlier' })).status, 200);
});

test('the public front page needs no sign-in and shows no personal data', async (t) => {
  if (!ok) return t.skip('database not reachable');
  await q("UPDATE offering_reviews SET status='approved' WHERE period_id=(SELECT id FROM periods WHERE year=2019 AND term=1 AND program='regular')"); // earlier tests reopened it
  const r = await call('/public/site');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.departments.map((d) => d.code), ['IT', 'CS', 'SE']);
  assert.ok(r.body.published.regular.courses.length > 0);
  assert.ok(r.body.announcements.length > 0);
  const keys = new Set(r.body.published.regular.courses.flatMap(Object.keys));
  for (const k of ['proposed_staff_id', 'proposal_reason', 'staff_id', 'email', 'password_hash']) assert.ok(!keys.has(k), `${k} must not be public`);
});
test('announcements: only the committee and department heads publish', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const committee = await login('committee', 'committee@1234');
  const inst = await login('it-001', 'staff@1234');
  assert.equal((await call('/announcements', inst, 'POST', { title: 'x' })).status, 403);
  assert.equal((await call('/announcements', committee, 'POST', { title: '' })).status, 400);
  assert.equal((await call('/announcements', committee, 'POST', { title: 'Test notice', body: 'Hello', pinned: true })).status, 200);
  assert.ok((await call('/public/site')).body.announcements.some((a) => a.title === 'Test notice'));
  const [a] = await q("SELECT id FROM announcements WHERE title='Test notice'");
  assert.equal((await call(`/announcements/${a.id}`, committee, 'DELETE')).status, 200);
});

test('extension: earlier loads uploaded, offered automatically by least load, approved, then published with the priority table', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const committee = await login('committee', 'committee@1234');
  const headIT = await login('head', 'head@1234');
  const [ext] = await q("SELECT id FROM periods WHERE program='extension' AND year=2019");
  const pub0 = (await call('/public/site')).body.published.extension;
  assert.ok(!pub0 || !pub0.ranking.length, 'nothing published before approval');
  assert.equal((await call('/past-loads/import', headIT, 'POST', { csv: 'x' })).status, 403, 'only the committee feeds earlier loads');
  const up = await call('/past-loads/import', committee, 'POST', { csv: 'staff_no,year,term,load,courses\nZZZ-404,2018,1,3,1\nIT-001,2018,1,3,1' });
  assert.equal(up.status, 200);
  assert.equal(up.body.skipped.length >= 1, true);
  const rank = (await call(`/periods/${ext.id}/ranking`, committee)).body;
  assert.ok(rank.proposal.length > 0);
  const first = rank.ranking[0];
  assert.ok(first.pastLoad + first.currentAdditional <= rank.ranking.at(-1).pastLoad + rank.ranking.at(-1).currentAdditional, 'least load first');
  assert.equal((await call(`/periods/${ext.id}/allocate`, headIT, 'POST', { items: [] })).status, 403);
  const items = rank.proposal.filter((p) => p.staffId);
  assert.equal((await call(`/periods/${ext.id}/allocate`, committee, 'POST', { items })).status, 200);
  for (const d of ['IT', 'CS', 'SE']) assert.equal((await call(`/periods/${ext.id}/review/submit`, committee, 'POST', { dept: d, force: true })).status, 200);
  const heads = { IT: headIT, CS: await login('head.cs', 'head@1234'), SE: await login('head.se', 'head@1234') };
  let mid;
  for (const d of ['IT', 'CS', 'SE']) assert.equal((await call(`/periods/${ext.id}/review/decision`, heads[d], 'POST', { decision: 'approve' })).status, 200);
  mid = (await call('/public/site')).body.published.extension;
  assert.ok(!mid || mid.ranking.length === 0, 'nothing is public until the dean approves');
  const dean = await login('dean', 'dean@1234');
  assert.equal((await call(`/periods/${ext.id}/review/dean`, dean, 'POST', { decision: 'approve' })).status, 200);
  assert.ok(!(await call('/public/site')).body.published.extension?.ranking.length, 'the dean alone does not publish');
  assert.equal((await call(`/periods/${ext.id}/review/publish`, committee, 'POST', {})).status, 200);
  const done = (await call('/public/site')).body.published.extension;
  assert.equal(done.complete, true);
  assert.ok(done.ranking.length > 0 && done.terms.length === 2, '2 previous terms plus the current term');
  assert.ok(done.ranking.every((r, i) => i === 0 || done.ranking[i - 1].total <= r.total + 1e-9), 'sorted by total load');
});

test('academic calendar and class schedule: templates, upload by the head, public display, instructor view', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const headIT = await login('head', 'head@1234');
  const reg = await login('registrar', 'registrar@1234');
  const inst = await login('it-001', 'staff@1234');
  const [p1] = await q("SELECT id FROM periods WHERE year=2019 AND term=1 AND program='regular'");
  await q("UPDATE offering_reviews SET status='approved' WHERE period_id=$1", [p1.id]); // earlier tests reopened it
  const tpl = await fetch(`${base}/templates/schedule`, { headers: { Authorization: `Bearer ${reg}` } });
  assert.match(await tpl.text(), /course,class_year,section,type,day,start,end,room/);
  assert.equal((await call('/calendar/import', inst, 'POST', { csv: 'x' })).status, 403);
  assert.equal((await call('/calendar/import', headIT, 'POST', { csv: 'x' })).status, 403, 'heads no longer upload; the registrar does');
  const cal = await call('/calendar/import', reg, 'POST', { csv: 'title,start_date,end_date,category,note\nTest exam week,2027-05-03,2027-05-07,Exam,\nBad date,03/05/2027,,Exam,' });
  assert.equal(cal.body.added, 1); assert.equal(cal.body.skipped.length, 1);
  assert.ok((await call('/public/site')).body.calendar.some((e) => e.title === 'Test exam week'));
  const [mine] = await q("SELECT o.title FROM offerings o JOIN staff s ON s.id=o.staff_id WHERE s.staff_no='IT-001' AND o.period_id=$1 LIMIT 1", [p1.id]);
  const sc = await call(`/periods/${p1.id}/schedule/import`, reg, 'POST', { dept: 'IT', csv: `course,class_year,section,type,day,start,end,room\n${mine.title},2,A,Lecture,Monday,08:30,10:30,B1\nNot offered,2,A,Lab,Friday,14:00,17:00,L1\nBad,2,A,Lecture,Funday,08:00,09:00,` });
  assert.equal(sc.status, 200, JSON.stringify(sc.body));
  assert.equal(sc.body.added, 2); assert.deepEqual(sc.body.unmatched, ['Not offered']); assert.equal(sc.body.skipped.length, 1);
  const my = (await call('/my-offered', inst)).body.find((o) => o.title === mine.title);
  assert.ok(my.schedule.some((x) => x.day === 'Monday' && x.start === '08:30'), 'the instructor sees the schedule of the own course');
  const pub = (await call(`/public/period/${p1.id}`)).body;
  assert.ok(pub.schedule.some((x) => x.course === mine.title && x.instructor), 'the public schedule shows the instructor');
  assert.equal((await call('/templates/calendar', inst)).status, 200);
});

test('telegram: the approved offering is posted to the configured chat', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const { createServer } = await import('node:http');
  const { shareOffering } = await import('../src/services/telegram.js');
  const got = [];
  const fake = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ url: req.url, body: JSON.parse(b) }); res.end('{"ok":true}'); }); }).listen(0);
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: 'T0KEN', TELEGRAM_CHAT_ID: '@ddu_test', TELEGRAM_API_BASE: `http://localhost:${fake.address().port}` });
  const [p1] = await q("SELECT * FROM periods WHERE year=2019 AND term=1 AND program='regular'");
  const r = await shareOffering(p1);
  fake.close(); for (const k of ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_API_BASE']) delete process.env[k];
  assert.equal(r.sent, true, r.error);
  assert.equal(got[0].url, '/botT0KEN/sendMessage');
  assert.equal(got[0].body.chat_id, '@ddu_test');
  assert.match(got.map((g) => g.body.text).join('\n'), /Course offering approved: 2019 Semester 1 regular/);
});

test('calculation settings belong to the system administrator only', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const adm = await login('admin', 'admin@1234');
  for (const who of [['head', 'head@1234'], ['dean', 'dean@1234'], ['committee', 'committee@1234'], ['registrar', 'registrar@1234']]) {
    const tok = await login(...who);
    assert.equal((await call('/settings', tok)).status, 403, `${who[0]} cannot read`);
    assert.equal((await call('/settings', tok, 'PUT', {})).status, 403, `${who[0]} cannot change`);
  }
  const s = (await call('/settings', adm)).body;
  assert.equal((await call('/settings', adm, 'PUT', s)).status, 200);
  const reg = await login('registrar', 'registrar@1234');
  assert.equal((await call('/templates/calendar', reg)).status, 200);
});

test('a department head uploads the own department\'s instructors from a CSV', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const headCS = await login('head.cs', 'head@1234');
  const inst = await login('cs-001', 'staff@1234');
  assert.equal((await call('/staff/import', inst, 'POST', { csv: 'x' })).status, 403);
  assert.equal((await fetch(`${base}/templates/staff`, { headers: { Authorization: `Bearer ${headCS}` } })).status, 200);
  const r = await call('/staff/import', headCS, 'POST', { create_accounts: true, csv: 'staff_no,name,dept,title,email,rank\nHD-1,Head Upload One,CS,Mr.,,lecturer\nHD-2,Head Upload Two,,Dr.,,\nHD-3,Wrong Dept,SE,Mr.,,\n# comment line' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.created, ['HD-1', 'HD-2']);
  assert.equal(r.body.skipped.length, 1, 'another department is refused');
  assert.equal(r.body.accounts.length, 0, 'only the administrator creates logins');
  assert.equal((await q("SELECT count(*)::int AS n FROM staff WHERE staff_no IN ('HD-1','HD-2') AND dept_code='CS'"))[0].n, 2);
});

test('heads upload the course catalog; the committee offers it, approves each instructor, and others cannot add courses or open periods', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const headCS = await login('head.cs', 'head@1234');
  const committee = await login('committee', 'committee@1234');
  const inst = await login('cs-002', 'staff@1234');
  assert.equal((await call('/courses', committee, 'POST', { title: 'X', school_dept: 'CS' })).status, 403, 'the committee no longer edits the catalog');
  assert.equal((await call('/periods', committee, 'POST', { program: 'summer', year: 2030 })).status, 403, 'only heads open a period');
  assert.equal((await call('/courses/import', inst, 'POST', { csv: 'x' })).status, 403);
  assert.equal((await fetch(`${base}/templates/courses`, { headers: { Authorization: `Bearer ${headCS}` } })).status, 200);
  const up = await call('/courses/import', headCS, 'POST', { csv: 'code,title,class_year,semr,cr_hr,ects,lec_hr,lab_hr,tut_hr\nCS9001,Catalog Upload Course,2,II,3,5,2,3,0\nCS9002,Bad Semester,2,III,3,5,2,3,0\n# note' });
  assert.equal(up.status, 200, JSON.stringify(up.body)); assert.equal(up.body.added, 1); assert.equal(up.body.skipped.length, 1);
  assert.equal((await q("SELECT school_dept FROM courses WHERE code='CS9001'"))[0].school_dept, 'CS', 'always the head\'s own department');
  const headIT = await login('head', 'head@1234');
  const opened = await call('/periods', headIT, 'POST', { program: 'regular', year: 2031, term: 2 });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  const pid = opened.body.id;
  const off = await call(`/periods/${pid}/offer-from-catalog`, committee, 'POST', { dept: 'CS' });
  assert.equal(off.status, 200); assert.ok(off.body.added >= 1);
  assert.ok((await q("SELECT 1 FROM offerings WHERE period_id=$1 AND title='Catalog Upload Course'", [pid])).length, 'catalog courses of semester II are offered');
  assert.equal((await call(`/periods/${pid}/offer-from-catalog`, committee, 'POST', { dept: 'CS' })).body.added, 0, 'no duplicates');
  const csv = await call(`/periods/${pid}/offerings/import-csv`, committee, 'POST', { csv: 'title,dept,class_year,semr,cr_hr\nCsv Offered Course,SE,4,II,3\nBad,XX,1,I,3' });
  assert.equal(csv.body.added, 1); assert.equal(csv.body.skipped.length, 1);
  // each instructor's picks are approved one by one
  const [o1] = await q("SELECT id FROM offerings WHERE period_id=$1 AND title='Catalog Upload Course'", [pid]);
  const [cs2] = await q("SELECT id FROM staff WHERE staff_no='CS-002'");
  const [cs3] = await q("SELECT id FROM staff WHERE staff_no='CS-003'");
  await q('UPDATE offerings SET proposed_staff_id=$1 WHERE id=$2', [cs2.id, o1.id]);
  const [o2] = await q("SELECT id FROM offerings WHERE period_id=$1 AND title='Csv Offered Course'", [pid]);
  await q('UPDATE offerings SET proposed_staff_id=$1 WHERE id=$2', [cs3.id, o2.id]);
  const one = await call(`/periods/${pid}/approve`, committee, 'POST', { staff_id: cs2.id });
  assert.equal(one.body.approved, 1);
  assert.equal((await q('SELECT staff_id FROM offerings WHERE id=$1', [o1.id]))[0].staff_id, cs2.id);
  assert.equal((await q('SELECT staff_id FROM offerings WHERE id=$1', [o2.id]))[0].staff_id, null, 'the other instructor is not approved yet');
});
