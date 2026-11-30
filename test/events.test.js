'use strict';
// Events (v4): tasks with event: true are dated things, not to-dos. The schema keeps their fields only on events,
// an exam stays an exam, and the planner helpers keep them out of task lists.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanPlanner } = require('../src/shared/planner-schema.js');
const Planner = require('../src/ui/planner-core.js');

const task = (x) => ({ id: 't1', text: 'Career fair', done: false, due: '2026-12-01', classId: null, created: 1, doneAt: null, ...x });

test('an event keeps its time, end and place', () => {
  const [t] = cleanPlanner({ tasks: [task({ event: true, at: '10:00', end: '12:00', venue: 'Main hall' })] }).tasks;
  assert.deepEqual({ event: t.event, at: t.at, end: t.end, venue: t.venue }, { event: true, at: '10:00', end: '12:00', venue: 'Main hall' });
});

test('an end before the start, or without a start, is dropped', () => {
  assert.equal(cleanPlanner({ tasks: [task({ event: true, at: '12:00', end: '10:00' })] }).tasks[0].end, null);
  assert.equal(cleanPlanner({ tasks: [task({ event: true, at: null, end: '10:00' })] }).tasks[0].end, null);
});

test('an ordinary task gets no event fields, and an exam stays an exam', () => {
  assert.equal('event' in cleanPlanner({ tasks: [task({})] }).tasks[0], false);
  const [t] = cleanPlanner({ tasks: [task({ exam: true, event: true, at: '09:00' })] }).tasks;
  assert.equal(t.exam, true); assert.equal('event' in t, false);
});

test('isTodo and dayItems: events and exams are on the day, not in the to-do list', () => {
  const p = cleanPlanner({ tasks: [task({ id: 'a', event: true, at: '14:00' }), task({ id: 'b', exam: true, at: '09:00' }), task({ id: 'c' })] });
  assert.deepEqual(p.tasks.filter(Planner.isTodo).map((t) => t.id), ['c']);
  assert.deepEqual(Planner.dayItems('2026-12-01', p).map((t) => t.id), ['b', 'a']);
  assert.deepEqual(Planner.dayItems('2026-12-02', p), []);
});
