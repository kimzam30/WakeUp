'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Schema = require('../src/shared/planner-schema.js');
const Planner = require('../src/ui/planner-core.js');

test('exams support optional end time and drop end <= start', () => {
  const cleaned = Schema.cleanPlanner({
    tasks: [
      { id: 't1', text: 'Algorithms Midterm', due: '2026-03-14', exam: true, at: '14:00', end: '16:00', venue: 'DK2' },
      { id: 't2', text: 'Bad End Exam', due: '2026-03-15', exam: true, at: '14:00', end: '13:00', venue: 'DK1' },
    ],
  });
  assert.equal(cleaned.tasks[0].end, '16:00');
  assert.equal(cleaned.tasks[1].end, undefined);
});

test('standalone quiz/test on a non-class day appears in dayItems and not in to-do list', () => {
  const cleaned = Schema.cleanPlanner({
    classes: [{ id: 'k1', code: 'CS204', name: 'Data Structures', sessions: [{ id: 's1', day: 1, start: '09:00', end: '11:00' }] }],
    tasks: [{ id: 't1', text: 'Quiz: Chapter 1-3', due: '2026-03-14', classId: 'k1', event: true, at: '14:00', end: '15:00', venue: 'DK2' }],
  });
  const items = Planner.dayItems('2026-03-14', cleaned);
  assert.equal(items.length, 1);
  assert.equal(items[0].text, 'Quiz: Chapter 1-3');
  assert.equal(items[0].end, '15:00');
  assert.equal(Planner.isTodo(items[0]), false);
});
