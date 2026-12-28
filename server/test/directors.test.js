// Deputy Scientific Director and Scientific Director: sign agreements, view only elsewhere. Needs the demo database.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DEMO_MODE = 'true';
await import('../src/env.js');
const { app } = await import('../src/app.js');
const { ensureReady } = await import('../src/db/bootstrap.js');
const { closePool, q, one } = await import('../src/db/db.js');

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

test('directors sign after the employee, head and dean, and are notified when it arrives', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const period = await one('SELECT * FROM periods ORDER BY is_current DESC, year DESC, term DESC LIMIT 1');
  const staff = await one('SELECT id FROM staff ORDER BY id LIMIT 1');
  await q('DELETE FROM agreements WHERE period_id=$1 AND staff_id=$2', [period.id, staff.id]);
  const snap = { staff: { title: '', name: 'Test Staff' }, period: { program: 'regular', term: 1, year: 2019 }, hours: 1, weeks: 1, rate: 1, amount: 1, courses: [], summary: [], signatures: {} };
  const a = await one('INSERT INTO agreements (period_id,staff_id,snapshot,hours,amount) VALUES ($1,$2,$3,1,1) RETURNING id', [period.id, staff.id, snap]);
  const head = await login('head', 'head@1234'), deputy = await login('deputy', 'deputy@1234'), director = await login('director', 'director@1234');
  assert.ok(deputy && director, 'both directors can sign in');
  const patch = (tok, body) => call(`/agreements/${a.id}`, tok, 'PATCH', body);
  assert.equal((await patch(deputy, { sign: 'deputy_director' })).status, 409, 'too early');
  assert.equal((await patch(head, { sign: 'director' })).status, 403, 'the head cannot sign for a director');
  for (const k of ['employee', 'dept_head']) assert.equal((await patch(head, { sign: k })).status, 200);
  const before = (await one("SELECT count(*)::int c FROM notifications n JOIN users u ON u.id=n.user_id WHERE u.role IN ('deputy_director','director')")).c;
  assert.equal((await patch(head, { sign: 'school_dean' })).status, 200);
  const after = (await one("SELECT count(*)::int c FROM notifications n JOIN users u ON u.id=n.user_id WHERE u.role IN ('deputy_director','director')")).c;
  assert.equal(after - before, 2, 'both directors are notified');
  assert.equal((await patch(deputy, { sign: 'director' })).status, 403, 'only the own post');
  assert.equal((await patch(deputy, { status: 'verified' })).status, 403, 'sign only');
  assert.equal((await patch(deputy, { sign: 'deputy_director' })).status, 200);
  assert.equal((await patch(director, { sign: 'director' })).status, 200);
  const list = (await call(`/periods/${period.id}/agreements`, director)).body;
  assert.ok(list.find((x) => x.id === a.id).signatures.director);
});

test('directors view offerings, loads and the catalog but change nothing', async (t) => {
  if (!ok) return t.skip('database not reachable');
  const period = await one('SELECT * FROM periods ORDER BY is_current DESC, year DESC, term DESC LIMIT 1');
  const d = await login('director', 'director@1234');
  assert.equal((await call(`/periods/${period.id}/offerings`, d)).status, 200);
  assert.equal((await call(`/periods/${period.id}/load`, d)).status, 200);
  assert.equal((await call('/courses', d)).status, 200);
  assert.equal((await call('/courses', d, 'POST', { title: 'X', cr_hr: 3 })).status, 403);
  assert.equal((await call('/periods', d, 'POST', { year: 2030, term: 1, program: 'regular' })).status, 403);
  assert.equal((await call('/settings', d)).status, 403);
  const rows = (await call(`/periods/${period.id}/offerings`, d)).body;
  assert.ok(rows.every((o) => o.review_status === 'approved'), 'only the published offering is shown');
});
