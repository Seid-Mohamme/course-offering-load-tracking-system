// The importer must read the department's own 2019 first semester sheet correctly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOffering } from '../src/services/excel.js';

test('reads every instructor and course, and stops before the batch advisor list', async () => {
  const people = await parseOffering(readFileSync(new URL('./fixtures/offering-2019-s1.xlsx', import.meta.url)));
  assert.equal(people.length, 14);
  assert.equal(people.at(-1).name, 'Wubrist Bekele');
  assert.equal(people.reduce((t, p) => t + p.courses.length, 0), 24);
  assert.equal(people[0].name, 'Alebachew Destaw');
  assert.equal(people[0].normal, 9);
  assert.equal(people[0].position, 6);
  assert.equal(people.find((p) => p.name === 'Girum Dagnaw').other, 6);
  assert.equal(people.find((p) => p.name === 'Wubrist Bekele').status, 'maternity_leave');
});
