// A real (non-demo) installation: empty database, first-run setup, and the System Administrator creating every other account.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATABASE_URL = ''; // always the built-in database here, in its own folder
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'coalts-admin-'));
process.env.DEMO_MODE = 'false';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
delete process.env.SETUP_KEY;
const { app } = await import('../src/app.js');
const { closePool, q } = await import('../src/db/db.js');

let server, base;
before(() => { server = app.listen(0); base = `http://localhost:${server.address().port}/api`; });
after(async () => { server.close(); await closePool(); });
const call = async (path, token, method = 'GET', body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const login = async (u, p) => (await call('/auth/login', null, 'POST', { username: u, password: p })).body.token;
let admin;

test('a real database starts empty and shows no demo accounts', async () => {
  assert.deepEqual((await call('/auth/demo')).body, []);
  assert.equal((await call('/auth/setup')).body.needsSetup, true);
  const site = (await call('/public/site')).body;
  assert.deepEqual(site.published, {});
  assert.equal(site.departments.length, 3);
  assert.equal((await q('SELECT count(*)::int AS c FROM users'))[0].c, 0);
});
test('first-run setup needs the setup key and works once', async () => {
  const body = { username: 'admin', full_name: 'System Administrator', email: 'admin@school.example', password: 'a-long-password-1', setup_key: 'setup-key-123' };
  assert.equal((await call('/auth/setup', null, 'POST', body)).status, 403, 'no SETUP_KEY configured');
  process.env.SETUP_KEY = 'setup-key-123';
  assert.equal((await call('/auth/setup', null, 'POST', { ...body, setup_key: 'wrong-key-000' })).status, 403);
  assert.equal((await call('/auth/setup', null, 'POST', { ...body, password: 'short' })).status, 400);
  const ok = await call('/auth/setup', null, 'POST', body);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await call('/auth/setup', null, 'POST', body)).status, 409, 'only one first-run setup');
  assert.equal((await call('/auth/setup')).body.needsSetup, false);
  admin = await login('admin', 'a-long-password-1');
  const me = (await call('/me', admin)).body;
  assert.equal(me.role, 'admin');
  assert.equal(me.demo, false);
});
test('only the administrator creates accounts, for every role', async () => {
  const mk = (b) => call('/users', admin, 'POST', { password: 'Temp-pass-123', ...b });
  assert.equal((await mk({ username: 'committee', role: 'committee', full_name: 'Offering Committee' })).status, 200);
  assert.equal((await mk({ username: 'head.cs', role: 'department_head', dept_code: 'CS' })).status, 200);
  assert.equal((await mk({ username: 'head.x', role: 'department_head' })).status, 400, 'a head needs a department');
  assert.equal((await mk({ username: 'dean', role: 'school_dean' })).status, 200);
  assert.equal((await mk({ username: 'finance', role: 'finance' })).status, 200);
  const committee = await login('committee', 'Temp-pass-123');
  assert.equal((await call('/me', committee)).body.must_change, true, 'a new account must change its password first');
  assert.equal((await call('/periods', committee)).status, 403, 'blocked until the password is changed');
  assert.equal((await call('/auth/password', committee, 'POST', { current: 'Temp-pass-123', next: 'My-own-pass-9' })).status, 200);
  const c2 = await login('committee', 'My-own-pass-9');
  assert.equal((await call('/users', c2)).status, 403);
  assert.equal((await call('/users', c2, 'POST', { username: 'x', role: 'finance', password: 'Temp-pass-123' })).status, 403);
  const head = await login('head.cs', 'Temp-pass-123');
  await call('/auth/password', head, 'POST', { current: 'Temp-pass-123', next: 'Head-own-pass-9' });
  assert.equal((await call('/users', await login('head.cs', 'Head-own-pass-9'))).status, 403, 'heads do not manage accounts');
});
test('staff list import creates records and instructor logins with one-time passwords', async () => {
  const csv = 'staff_no,name,dept,title,email,rank\nDDU-001,Abebe Kebede,CS,Mr.,abebe@school.example,lecturer\nDDU-002,Hana Tesfaye,SE,Ms.,,\nDDU-003,Bad Dept,XX,,,\nDDU-001,Duplicate,IT,,,';
  const r = await call('/staff/import', admin, 'POST', { csv, create_accounts: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.created, ['DDU-001', 'DDU-002']);
  assert.equal(r.body.skipped.length, 2);
  assert.equal(r.body.accounts.length, 2);
  const acc = r.body.accounts[0];
  assert.match(acc.password, /^[A-Za-z0-9]{10}$/);
  const tok = await login(acc.username, acc.password);
  assert.ok(tok, 'the instructor signs in with the temporary password');
  assert.equal((await call('/me', tok)).body.must_change, true);
  // a staff member added without a login gets one in bulk
  await q("INSERT INTO staff (staff_no, name, dept_code, department) VALUES ('DDU-009','No Login','IT','Information Technology')");
  const bulk = await call('/users/bulk-staff', admin, 'POST');
  assert.deepEqual(bulk.body.created.map((c) => c.staff_no), ['DDU-009']);
  assert.equal((await call('/users/bulk-staff', admin, 'POST')).body.created.length, 0, 'nothing twice');
  assert.equal((await call('/staff/import', await login('dean', 'Temp-pass-123'), 'POST', { csv })).status, 403);
});
test('reset, disable, and protection of the administrator account', async () => {
  const users = (await call('/users', admin)).body;
  const u = users.find((x) => x.username === 'ddu-001');
  const reset = await call(`/users/${u.id}`, admin, 'PATCH', { reset: true });
  assert.match(reset.body.password, /^[A-Za-z0-9]{10}$/);
  assert.ok(await login('ddu-001', reset.body.password));
  assert.equal((await call(`/users/${u.id}`, admin, 'PATCH', { active: false })).status, 200);
  assert.equal(await login('ddu-001', reset.body.password), undefined, 'a disabled account cannot sign in');
  const me = users.find((x) => x.username === 'admin');
  assert.equal((await call(`/users/${me.id}`, admin, 'PATCH', { active: false })).status, 400, 'you cannot disable yourself');
  const ov = (await call('/admin/overview', admin)).body;
  assert.ok(ov.roles.find((r) => r.role === 'admin'));
  assert.ok(ov.warnings.some((w) => /built-in database/i.test(w)));
});
