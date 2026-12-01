'use strict';
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/shared/ocr-core.js');
const { cleanPlanner, newId } = require('../src/shared/planner-schema.js');

const brief = (list) => list.map((c) => `${c.day} ${c.start}-${c.end} ${c.code} ${c.kind}${c.section ? ` ${c.section}` : ''}${c.venue ? ` @${c.venue}` : ''}`);

test('list layout: day headings, times in either format, kind, section and room', () => {
  const text = ['My timetable', 'Monday', '8:00 AM - 10:00 AM TCP1101 Lecture TC1L CQAR1004', '2.00-4.00 pm TMA1101 Tutorial TT3L CNMX1001',
    'Tuesday', '10:00-11:00 CSP1123 Lab DTC', 'Isnin 9:00 - 10:00 TMA1101 Kuliah'].join('\n');
  assert.deepStrictEqual(brief(O.parse(text)), [
    '1 08:00-10:00 TCP1101 lecture TC1L @CQAR1004', '1 09:00-10:00 TMA1101 lecture', '1 14:00-16:00 TMA1101 tutorial TT3L @CNMX1001', '2 10:00-11:00 CSP1123 lab @DTC']);
});

// a grid: days down the left, hours along the top (60 px per hour from 08:00)
const word = (text, x, y) => ({ text, x, y, w: text.length * 7, h: 12 });
const gridDaysDown = [
  word('08:00', 100, 10), word('09:00', 160, 10), word('10:00', 220, 10), word('11:00', 280, 10), word('12:00', 340, 10),
  word('Mon', 10, 60), word('Tue', 10, 120), word('Wed', 10, 180),
  word('TCP1101', 104, 55), word('Lecture', 104, 70), word('CQAR1004', 104, 84),
  word('TMA1101', 224, 115), word('TT2L', 224, 130),
  word('CSP1123', 284, 175), word('Lab', 284, 190),
];
test('grid layout, days down the side', () => {
  assert.deepStrictEqual(brief(O.parse(gridDaysDown)), ['1 08:00-09:00 TCP1101 lecture @CQAR1004', '2 10:00-11:00 TMA1101 tutorial TT2L', '3 11:00-12:00 CSP1123 lab']);
});
test('grid layout, days along the top', () => {
  // days as columns 120 px apart, hours down the left 60 px apart from 08:00
  const grid = [
    word('Monday', 100, 10), word('Tuesday', 220, 10), word('Wednesday', 340, 10),
    word('8:00', 10, 60), word('9:00', 10, 120), word('10:00', 10, 180), word('11:00', 10, 240),
    word('TCP1101', 102, 62), word('Lecture', 102, 76), word('CQAR1004', 102, 90),
    word('TMA1101', 222, 182), word('TT2L', 222, 196),
    word('CSP1123', 342, 242), word('Lab', 342, 256),
  ];
  assert.deepStrictEqual(brief(O.parse(grid)), ['1 08:00-09:00 TCP1101 lecture @CQAR1004', '2 10:00-11:00 TMA1101 tutorial TT2L', '3 11:00-12:00 CSP1123 lab']);
});

test('a preset’s hints: its own course codes and day names', () => {
  const text = 'Khamis 08:00-10:00 ABC12345 Kuliah';
  assert.deepStrictEqual(O.parse(text), []);
  assert.deepStrictEqual(brief(O.parse(text, { codePattern: '[A-Z]{3}\\d{5}', typeWords: { Kuliah: 'Lecture' } })), ['4 08:00-10:00 ABC12345 lecture']);
});

test('adding the ticked rows: joins classes with the same code, skips meetings it already has', () => {
  const p = cleanPlanner({ classes: [{ id: 'ds', code: 'TCP1101', name: 'Data Structures', sessions: [{ id: 's1', day: 1, start: '08:00', end: '10:00' }] }], changes: [], tasks: [] });
  const rows = O.parse('Monday\n8:00-10:00 TCP1101 Lecture\n14:00-16:00 TCP1101 Tutorial\nTuesday\n10:00-11:00 CSP1123 Lab');
  const r = O.addToPlanner(p, rows, newId);
  assert.strictEqual(r.added, 2);
  const q = cleanPlanner(r.planner);
  assert.deepStrictEqual(q.classes.map((c) => `${c.code}:${c.sessions.length}`), ['TCP1101:2', 'CSP1123:1']);
  assert.strictEqual(q.classes[1].sessions[0].kind, 'lab');
});
