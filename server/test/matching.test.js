import test from 'node:test';
import assert from 'node:assert/strict';
import { matchInterests, courseKey } from '../src/services/matching.js';

const staff = new Map([[1, { rank: 'lecturer' }], [2, { rank: 'lecturer' }], [3, { rank: 'asst_professor' }]]);
const offerings = [{ id: 10, title: 'Database Systems' }, { id: 11, title: 'Operating Systems' }, { id: 12, title: 'Networks' }, { id: 13, title: 'AI' }];
const exp = (table) => (s, k) => ({ recorded: table[`${s}|${k}`]?.[0] ?? 0, declared: table[`${s}|${k}`]?.[1] ?? 0 });

test('the instructor with the most earlier semesters gets a course that several chose', () => {
  const r = matchInterests({ offerings, staff,
    interests: [{ staff_id: 1, offering_id: 10, choice: 1 }, { staff_id: 2, offering_id: 10, choice: 1 }, { staff_id: 3, offering_id: 10, choice: 1 }],
    experience: exp({ '2|database systems': [2, 1], '1|database systems': [1, 0] }) });
  assert.equal(r.assignments.length, 1);
  assert.equal(r.assignments[0].staff_id, 2);
  assert.equal(r.assignments[0].experience, 3);
  assert.equal(r.assignments[0].contested, 2);
  assert.match(r.assignments[0].reason, /3 earlier semesters.*chosen over 2 other instructors/);
  assert.deepEqual(r.open.sort(), [11, 12, 13]);
});
test('without experience the higher choice wins, then fewer courses, then rank', () => {
  const r = matchInterests({ offerings, staff, experience: exp({}),
    interests: [{ staff_id: 1, offering_id: 11, choice: 3 }, { staff_id: 2, offering_id: 11, choice: 1 }] });
  assert.equal(r.assignments[0].staff_id, 2);
  const tie = matchInterests({ offerings, staff, experience: exp({}),
    interests: [{ staff_id: 1, offering_id: 12, choice: 1 }, { staff_id: 3, offering_id: 12, choice: 1 }] });
  assert.equal(tie.assignments[0].staff_id, 3, 'higher rank breaks a full tie');
});
test('an instructor loses a course to a more experienced one and still gets the others', () => {
  const r = matchInterests({ offerings, staff, experience: exp({ '1|database systems': [3, 0] }),
    interests: [{ staff_id: 1, offering_id: 10, choice: 2 }, { staff_id: 2, offering_id: 10, choice: 1 }, { staff_id: 2, offering_id: 11, choice: 2 }] });
  const won = Object.fromEntries(r.assignments.map((a) => [a.offering_id, a.staff_id]));
  assert.deepEqual(won, { 10: 1, 11: 2 });
});
test('the cap limits how many courses one instructor receives, and balance is kept', () => {
  const four = [10, 11, 12, 13].map((id, i) => ({ staff_id: 1, offering_id: id, choice: Math.min(i + 1, 3) }));
  const r = matchInterests({ offerings, staff, experience: exp({}), interests: four, maxPerInstructor: 3 });
  assert.equal(r.assignments.length, 3);
  assert.equal(r.open.length, 1);
});
test('the same course is recognised however it is typed', () => {
  assert.equal(courseKey('Database  Systems.'), courseKey('database systems'));
  assert.equal(courseKey('Probability & Statistics'), courseKey('probability and statistics'));
});
