// Checks the engine against the figures in the 2019 first semester sheet and overload agreement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS as S, regularLoad, payment, round2 } from '../src/services/calc.js';
import { buildHistory, rankInstructors, proposeAllocation } from '../src/services/ranking.js';

const data = JSON.parse(readFileSync(new URL('../src/db/seed-data.json', import.meta.url)));
const results = Object.fromEntries(data.map((s) => {
  const courses = s.courses.map((c) => ({ lec_hr: c.lecHr, lab_hr: c.labHr, tut_hr: c.tutHr, lec_sec: c.lecSec, lab_sec: c.labSec, tut_sec: c.tutSec }));
  const adj = { normal_load: s.normalLoad, position_load: s.positionLoad, hdp: s.hdp, project: s.project, batch: s.batch, qa: s.qa,
    other: s.other, override_total: s.overrideTotal, override_agreement_hours: s.overrideAgreementHours };
  return [s.name, { ...regularLoad(s, courses, adj, S), rank: s.rank }];
}));

test('totals and overload match the course offering sheet', () => {
  const sheet = { 'Alebachew Destaw': [25.06, 16.06], 'Mekdes Getachew': [20.04, 11.04], 'Girum Dagnaw': [14, 2], 'Fowzi Elias': [16.03, 4.03],
    'Yahya A.': [6.02, 0], 'Seid Mohammed': [17.37, 5.37], 'Kumkumo Kussia': [22.73, 13.73], 'Tsega Endeshaw': [8.04, 0],
    'Asnake Girma': [22.05, 13.05], 'Abraham Yerom': [19.38, 7.38], 'Mustekima Abdullahi': [1, 0], 'Ayane Bulo': [6.02, 0] };
  for (const [name, [total, overload]] of Object.entries(sheet)) {
    assert.deepEqual([results[name].total, results[name].overload], [total, overload], name);
  }
});

test('payments match the signed overload agreement', () => {
  const agreement = { 'Seid Mohammed': 14176.8, 'Alebachew Destaw': 42398.4, 'Mekdes Getachew': 29145.6, 'Fowzi Elias': 10639.2,
    'Kumkumo Kussia': 34478.4, 'Girum Dagnaw': 6400, 'Asnake Girma': 20880, 'Abraham Yerom': 11808 };
  let sum = 0;
  for (const [name, amount] of Object.entries(agreement)) {
    const r = results[name];
    assert.equal(payment(r.agreementHours, r.rank, 'regular', S).amount, amount, name);
    sum += amount;
  }
  assert.equal(round2(sum), 169926.4);
  assert.equal(Object.values(results).filter((r) => r.agreementHours > 0).length, 8);
});

test('position load comes from the position when not set for the period', () => {
  for (const [position, value] of [['dept_head', 6], ['coordinator', 6], ['school_dean', 7]]) {
    assert.equal(regularLoad({ position, status: 'active' }, [], null, S).total, value);
  }
});

test('summer uses the break-time rate', () => {
  assert.equal(payment(3, 'lecturer', 'summer', S).rate, 175);
  assert.equal(payment(3, 'lecturer', 'extension', S).rate, 165);
  assert.equal(payment(3, 'ta', 'extension', S).amount, null);
});

test('priority favours the least load in the previous 3 terms and spreads new courses', () => {
  const staff = ['A', 'B', 'C'].map((name, i) => ({ id: i + 1, name, rank: 'lecturer', status: 'active' }));
  const entry = (staff_id, year, term, load) => ({ staff_id, year, term, program: 'extension', load, courses: 1 });
  const entries = [entry(1, 2018, 1, 6), entry(1, 2018, 2, 6), entry(2, 2018, 2, 3), entry(3, 2017, 3, 50)]; // the last is too old to count
  const records = buildHistory(staff, entries, { year: 2019, term: 1 }, S);
  assert.deepEqual(rankInstructors(records).map((r) => r.staff.name), ['C', 'B', 'A']);
  const course = (id) => ({ id, title: `c${id}`, lec_hr: 2, lec_sec: 1 });
  assert.deepEqual(proposeAllocation(records, [course(1), course(2), course(3)], [], 'extension', S).map((p) => p.name), ['C', 'C', 'B']);
});
