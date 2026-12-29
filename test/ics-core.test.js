'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const Ics = require('../src/shared/ics-core.js');
const { cleanPlanner } = require('../src/shared/planner-schema.js');

const base = () => cleanPlanner({
  semester: { name: 'T1', start: '2025-07-01', end: '2025-07-31', breaks: [{ start: '2025-07-21', end: '2025-07-27', label: 'Mid-term break' }] },
  classes: [{ id: 'ds', code: 'TCP1101', name: 'Data Structures', sessions: [{ id: 's1', day: 2, start: '08:00', end: '10:00', venue: 'CQAR1004' }] }],
  changes: [
    { id: 'c1', type: 'cancelled', sessionId: 's1', date: '2025-07-08' },
    { id: 'm1', type: 'moved', sessionId: 's1', date: '2025-07-15', toDate: '2025-07-17', start: '14:00', end: '16:00' },
    { id: 'r1', type: 'replacement', classId: 'ds', date: '2025-07-19', start: '09:00', end: '11:00', venue: 'Online', link: 'https://teams.microsoft.com/l/x' },
    { id: 'n1', type: 'note', classId: 'ds', ref: 's1', date: '2025-07-29', tag: 'quiz', note: 'Chapter 3' },
  ],
  tasks: [
    { id: 'e1', text: 'Final exam', exam: true, due: '2025-08-10', at: '09:00', venue: 'Hall A', classId: 'ds' },
    { id: 't1', text: 'Lab report, part 1; part 2', due: '2025-07-12', classId: 'ds' },
  ],
});
const uids = (s) => [...s.matchAll(/^UID:(.+)$/gm)].map((m) => m[1]);

test('build: one event per meeting that takes place, on its real day', () => {
  const s = Ics.build(base(), { tz: 'Asia/Kuala_Lumpur', now: 0 });
  // Tue 1, (8 cancelled), (15 moved to 17), (22 break), 29 + the move + the replacement + the exam
  assert.deepStrictEqual(uids(s).sort(), ['e1', 'm1@2025-07-17', 'r1@2025-07-19', 's1@2025-07-01', 's1@2025-07-29'].map((u) => `${u.replace(/^e1$/, 'te1')}@wakeup`).sort());
  assert.match(s, /DTSTART;TZID=Asia\/Kuala_Lumpur:20250717T140000/);
  assert.match(s, /SUMMARY:Quiz: TCP1101 Data Structures \(Lecture\)/);
  assert.match(s, /SUMMARY:Exam: Final exam \(TCP1101\)\r\n/);
  assert.match(s, /URL:https:\/\/teams.microsoft.com\/l\/x/);
  assert.ok(!/Lab report/.test(s), 'tasks only when asked');
  const withTasks = Ics.build(base(), { tasks: true, now: 0 });
  assert.match(withTasks, /SUMMARY:Due: Lab report\\, part 1\\; part 2 \(TCP1101\)/);
  assert.match(withTasks, /DTSTART;VALUE=DATE:20250712/);
  assert.ok(s.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lines are folded');
});

test('parse: reads a learning-site feed (folded lines, UTC and all-day dates)', () => {
  const feed = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1234@ebwise.mmu.edu.my', 'SUMMARY:Lab 3 is due', 'CATEGORIES:TCP1101_2510',
    'DTSTART:20251001T155900Z', 'DESCRIPTION:Submit the\\, report', ' here', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:99', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20251002', 'END:VEVENT', 'BEGIN:VEVENT', 'SUMMARY:no uid', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const evs = Ics.parse(feed);
  assert.strictEqual(evs.length, 2);
  assert.strictEqual(evs[0].description, 'Submit the, reporthere');
  assert.strictEqual(evs[0].categories, 'TCP1101_2510');
  const local = new Date(Date.UTC(2025, 9, 1, 15, 59));
  assert.strictEqual(evs[0].time, `${String(local.getHours()).padStart(2, '0')}:59`);
  assert.deepStrictEqual([evs[1].date, evs[1].allDay], ['2025-10-02', true]);
  // round trip
  assert.strictEqual(Ics.parse(Ics.build(base(), { now: 0 })).length, 5);
});

test('the Edge Function has the current shared code', () => {
  const { body, out } = require('../scripts/build-ics-function.js');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  assert.strictEqual(norm(fs.readFileSync(out, 'utf8')), norm(body()), 'run: node scripts/build-ics-function.js');
});
