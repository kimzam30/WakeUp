'use strict';
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/ui/attendance-core.js');
const Planner = require('../src/ui/planner-core.js');
const Sync = require('../src/shared/sync-core.js');
const { cleanPlanner } = require('../src/shared/planner-schema.js');

// 14 weeks from Tue 1 Jul 2025: Data Structures every Tuesday 8-10 → 14 meetings
const base = () => cleanPlanner({
  semester: { name: 'T1', start: '2025-07-01', end: '2025-10-06' },
  classes: [{ id: 'ds', code: 'TCP1101', name: 'Data Structures', sessions: [{ id: 's1', day: 2, start: '08:00', end: '10:00' }] }],
  changes: [], tasks: [],
});
const TODAY = '2025-09-23'; // week 13, a Tuesday
const NOW = new Date(2025, 8, 23, 10, 2).getTime(); // 10:02, just after the class
const meet = (p, date) => Planner.occurrencesOn(date, p).find((o) => o.classId === 'ds');
const mark = (p, date, s) => A.setMark(p, meet(p, date), s);
const week = (n) => Planner.addDays('2025-07-01', (n - 1) * 7);

test('nothing marked: 14 meetings, 2 can be missed at 80%', () => {
  const s = A.stats(base(), 'ds', TODAY, NOW);
  assert.strictEqual(s.total, 14);
  assert.strictEqual(s.allowed, 2);
  assert.strictEqual(s.left, 2);
  assert.strictEqual(s.pct, null);
  assert.strictEqual(s.unmarked, 13); // weeks 1-13 are over
  assert.strictEqual(A.headline(s), 'You can miss 2 more classes');
});

test('marks count as the rule says: missed, late, excused, cancelled', () => {
  let p = base();
  for (let w = 1; w <= 12; w++) p = mark(p, week(w), 'present');
  p = mark(p, week(6), 'absent');
  p = mark(p, week(5), 'late');
  let s = A.stats(p, 'ds', TODAY, NOW);
  assert.deepStrictEqual([s.there, s.missed, s.pct, s.left], [11, 1, 92, 1]);
  assert.strictEqual(A.headline(s), 'You can miss 1 more class');
  // late counts as missed when the class says so
  p = cleanPlanner({ ...p, classes: p.classes.map((c) => ({ ...c, attendance: { late: false } })) });
  s = A.stats(p, 'ds', TODAY, NOW);
  assert.deepStrictEqual([s.missed, s.left, s.tone], [2, 0, 'warn']);
  assert.strictEqual(A.headline(s), 'Don’t miss any more classes');
  // excused leaves the total; a cancelled meeting doesn't count either
  p = mark(p, week(3), 'excused');
  p = cleanPlanner({ ...p, changes: [...p.changes, { id: 'c1', type: 'cancelled', sessionId: 's1', date: week(10) }] });
  s = A.stats(p, 'ds', TODAY, NOW);
  assert.strictEqual(s.total, 12);
  assert.strictEqual(s.allowed, 2);
  // a stricter rule: below it
  p = cleanPlanner({ ...p, classes: p.classes.map((c) => ({ ...c, attendance: { late: false, rule: 90 } })) });
  s = A.stats(p, 'ds', TODAY, NOW);
  assert.deepStrictEqual([s.allowed, s.left, s.tone], [1, -1, 'bad']);
  assert.strictEqual(A.headline(s), 'You’re below 90%');
  assert.strictEqual(A.warnings(p, TODAY, NOW).length, 1);
});

test('one mark per meeting: marking again replaces it, null takes it away', () => {
  let p = mark(base(), week(2), 'present');
  p = mark(p, week(2), 'absent');
  assert.strictEqual(A.marksOf(p).length, 1);
  assert.strictEqual(A.markFor(p, 's1', week(2)).status, 'absent');
  assert.strictEqual(A.marksOf(p)[0].id, A.markId('s1', week(2)));
  p = mark(p, week(2), null);
  assert.strictEqual(A.marksOf(p).length, 0);
  assert.throws(() => mark(p, week(2), 'maybe'));
});

test('the schema keeps marks and changed settings, and drops broken ones', () => {
  const p = cleanPlanner({
    ...mark(base(), week(1), 'late'),
    classes: [{ ...base().classes[0], attendance: { rule: 83, late: true, ask: false, junk: 1 } }],
  });
  assert.deepStrictEqual(p.classes[0].attendance, { rule: 85, ask: false }); // rounded to 5%, defaults left out
  assert.strictEqual(A.marksOf(p)[0].status, 'late');
  const bad = cleanPlanner({ ...p, changes: [{ id: 'x1', type: 'attendance', classId: 'ds', ref: 's1', date: week(2), status: 'maybe' }, { id: 'x2', type: 'attendance', classId: 'ds', date: week(2), status: 'present' }] });
  assert.strictEqual(A.marksOf(bad).length, 0);
  // an untouched class has no attendance field (so it doesn't re-sync)
  assert.strictEqual('attendance' in base().classes[0], false);
});

test('ask after class: only ended, unmarked meetings of classes that ask', () => {
  let p = base();
  assert.deepStrictEqual(A.toAsk(p, TODAY, NOW).map((o) => o.key), [`s1@${TODAY}`]);
  assert.deepStrictEqual(A.toAsk(p, TODAY, new Date(2025, 8, 23, 9, 0).getTime()), []); // not over yet
  p = mark(p, TODAY, 'present');
  assert.deepStrictEqual(A.toAsk(p, TODAY, NOW), []);
  p = cleanPlanner({ ...base(), classes: base().classes.map((c) => ({ ...c, attendance: { ask: false } })) });
  assert.deepStrictEqual(A.toAsk(p, TODAY, NOW), []);
});

test('no semester dates: percentages only, no "can miss"', () => {
  const p = cleanPlanner({ ...mark(base(), week(12), 'present'), semester: { name: '', start: null, end: null } });
  const s = A.stats(p, 'ds', TODAY, NOW);
  assert.strictEqual(s.total, null);
  assert.strictEqual(s.left, null);
  assert.strictEqual(A.headline(s), '100% there');
  assert.match(A.detail(s), /set the semester dates/);
});

test('an older version (no attendance type) never deletes marks when it syncs', () => {
  // what 2.12's schema did: unknown change types are dropped
  const oldClean = (p) => cleanPlanner({ ...p, changes: p.changes.filter((x) => x.type !== 'attendance') });
  const marked = mark(base(), week(1), 'present');
  const rows = [...Sync.explode(marked).values()];
  // the old device pulls the rows, cleans its planner, then edits something and diffs
  const pulled = oldClean(Sync.apply(base(), rows).planner);
  const edited = { ...pulled, tasks: [{ id: 't1', text: 'Lab', done: false, due: null, classId: null, created: 1, doneAt: null }] };
  const d = Sync.diff(pulled, oldClean(edited));
  assert.deepStrictEqual(d.deletes, []);
  // and a first sign-in on an old device sends no tombstone for it either
  const first = Sync.firstOutbox(rows, oldClean(Sync.mergeFirst(base(), rows)));
  assert.ok(first.every((r) => !r.deleted));
});
