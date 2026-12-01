'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Search = require('../src/ui/search-core.js');
const { cleanPlanner } = require('../src/shared/planner-schema.js');

const TODAY = '2026-12-01'; // a Tuesday
const P = cleanPlanner({
  semester: { name: 'Trimester 2', start: '2026-11-02', end: '2027-02-07' },
  classes: [
    { id: 'ds', code: 'TCP1101', name: 'Data Structures', notes: 'Bring the lab sheet for linked lists', sessions: [{ id: 's1', day: 2, start: '08:00', end: '10:00', venue: 'CQAR1004' }] },
    { id: 'calc', code: 'TMA1101', name: 'Calculus', sessions: [{ id: 's2', day: 1, start: '10:00', end: '12:00', venue: 'CNMX1001' }] },
  ],
  changes: [{ id: 'n1', type: 'note', classId: 'calc', ref: 's2', date: '2026-12-07', tag: 'quiz', note: 'chapter 4 integrals' }],
  tasks: [
    { id: 't1', text: 'Lab report 3', due: '2026-12-04', classId: 'ds', done: false, created: 1 },
    { id: 't2', text: 'Midterm', due: '2026-12-02', classId: 'calc', exam: true, at: '14:00', venue: 'DTC', done: false, created: 1 },
    { id: 't3', text: 'Old lab report 1', due: '2026-11-10', classId: 'ds', done: true, created: 1, doneAt: 2 },
    { id: 't4', text: 'Club fair', due: '2026-12-04', event: true, at: '12:00', done: false, created: 1 },
  ],
});
const idx = Search.build(P);
const run = (q, extra) => Search.search(idx, q, { planner: P, today: TODAY, semester: P.semester, weekStart: 1, extra });
const ids = (r, key) => (r.groups.find((g) => g.key === key)?.items || []).map((i) => i.id);

test('finds classes by name, code, room and fuzzy letters', () => {
  assert.deepStrictEqual(ids(run('data'), 'classes'), ['ds']);
  assert.deepStrictEqual(ids(run('tma1101'), 'classes'), ['calc']);
  assert.deepStrictEqual(ids(run('cqar'), 'classes'), ['ds']);
  assert.deepStrictEqual(ids(run('calcls'), 'classes'), ['calc']); // fuzzy
  assert.strictEqual(run('zzz').groups.length, 0);
});

test('every word has to match, and titles beat the small print', () => {
  assert.deepStrictEqual(ids(run('lab report'), 'tasks'), ['t1', 't3']); // not done before done
  assert.deepStrictEqual(ids(run('lab tma'), 'tasks'), []);
  const notes = ids(run('lab'), 'notes');
  assert.deepStrictEqual(notes, ['notes:ds']); // class notes count, in their own group
});

test('exams, events and meeting notes are found, with their class', () => {
  assert.deepStrictEqual(ids(run('midterm'), 'tasks'), ['t2']);
  assert.deepStrictEqual(ids(run('exam'), 'tasks'), ['t2']);
  assert.deepStrictEqual(ids(run('quiz'), 'notes'), ['n1']);
  assert.deepStrictEqual(ids(run('integrals'), 'notes'), ['n1']);
  assert.deepStrictEqual(ids(run('calculus quiz'), 'notes'), ['n1']);
});

test('date words open a day with what is on it', () => {
  const r = run('tomorrow');
  assert.strictEqual(r.date.date, '2026-12-02');
  assert.strictEqual(r.groups[0].key, 'dates');
  assert.deepStrictEqual(r.groups[0].items.map((i) => i.kind), ['day', 'exam']);
  const fri = run('fri');
  assert.strictEqual(fri.date.date, '2026-12-04');
  assert.deepStrictEqual(fri.groups[0].items.slice(1).map((i) => i.id), ['t4', 't1']); // by time, then untimed
  const tue = run('next tue');
  assert.strictEqual(tue.date.date, '2026-12-08');
  assert.deepStrictEqual(tue.groups[0].items.slice(1).map((i) => i.kind), ['meeting']);
  // a date plus words: only that day's matching things
  const labFri = run('lab fri');
  assert.deepStrictEqual(labFri.groups[0].items.slice(1).map((i) => i.id), ['t1']);
});

test('"week 7" is the semester week', () => {
  const r = run('week 5');
  assert.strictEqual(r.date.date, '2026-11-30');
  assert.match(r.date.label, /^Week 5/);
  assert.strictEqual(run('week 40').date, null);
});

test('extra items (apps, actions) are searched and grouped as asked', () => {
  const extra = [{ kind: 'app', id: 'teams', title: 'Teams', sub: 'App', group: 'apps', groupLabel: 'Apps' },
    { kind: 'action', id: 'focus', title: 'Start focus', sub: 'Action', keywords: 'timer pomodoro', group: 'actions', groupLabel: 'Actions' }];
  assert.deepStrictEqual(ids(run('teams', extra), 'apps'), ['teams']);
  assert.deepStrictEqual(ids(run('pomodoro', extra), 'actions'), ['focus']);
  const r = Search.search(idx, 'a', { planner: P, today: TODAY, extra, first: ['apps', 'actions'] });
  assert.strictEqual(r.groups[0].key, 'apps');
  assert.deepStrictEqual(run('').groups, []);
});

test('accents and case do not matter', () => {
  const p = cleanPlanner({ classes: [{ id: 'k', code: 'BM101', name: 'Bahasa Melayu Café', sessions: [] }] });
  assert.deepStrictEqual(ids(Search.search(Search.build(p), 'CAFE', { today: TODAY }), 'classes'), ['k']);
});
