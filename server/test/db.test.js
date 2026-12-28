// Connection settings and the messages shown when the database cannot be reached. No database needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connectionSettings, describeDbError } from '../src/db/db.js';

const env = (o) => ({ ...o });

test('SSL is off for a database on this computer and on for a hosted one', () => {
  assert.equal(connectionSettings(env({ DATABASE_URL: 'postgresql://ddu:ddu@localhost:5432/coalts' })).ssl, false);
  assert.equal(connectionSettings(env({ DATABASE_URL: 'postgresql://u:p@127.0.0.1/db' })).ssl, false);
  assert.deepEqual(connectionSettings(env({ DATABASE_URL: 'postgres://u:p@ep-x.neon.tech/db?sslmode=require' })).ssl, { rejectUnauthorized: false });
});
test('DB_SSL overrides the guess, and sslmode is removed from the address', () => {
  assert.equal(connectionSettings(env({ DATABASE_URL: 'postgresql://u:p@localhost/db', DB_SSL: 'false' })).ssl, false);
  assert.ok(connectionSettings(env({ DATABASE_URL: 'postgresql://u:p@localhost/db', DB_SSL: 'true' })).ssl);
  assert.equal(connectionSettings(env({ DATABASE_URL: 'postgres://u:p@db.supabase.co/x?sslmode=require&a=1', DB_SSL: 'false' })).ssl, false);
  assert.ok(!connectionSettings(env({ DATABASE_URL: 'postgres://u:p@db.supabase.co/x?sslmode=require&a=1' })).connectionString.includes('sslmode'));
});
test('bad addresses give a clear error', () => {
  assert.throws(() => connectionSettings(env({})), { code: 'NO_DATABASE_URL' });
  assert.throws(() => connectionSettings(env({ DATABASE_URL: 'not a url' })), { code: 'BAD_DATABASE_URL' });
  assert.throws(() => connectionSettings(env({ DATABASE_URL: 'mysql://a@b/c' })), { code: 'BAD_DATABASE_URL' });
});
test('connection failures name the real cause', () => {
  const e = env({ DATABASE_URL: 'postgresql://ddu:ddu@localhost:5432/coalts' });
  assert.match(describeDbError({ code: 'ECONNREFUSED' }, e)[0], /not running at localhost:5432/);
  assert.match(describeDbError({ errors: [{ code: 'ECONNREFUSED' }], message: '' }, e)[0], /not running/); // AggregateError
  assert.match(describeDbError({ code: '28P01' }, e)[0], /user name or password/);
  assert.match(describeDbError({ code: '3D000' }, e)[0], /does not exist/);
  assert.match(describeDbError({ message: 'The server does not support SSL connections' }, e)[1], /DB_SSL=false/);
  assert.equal(describeDbError(new Error('something else'), e), null);
});
