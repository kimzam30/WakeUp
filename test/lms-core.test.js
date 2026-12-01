'use strict';
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/shared/lms-core.js');
const Presets = require('../src/shared/presets.js');
const { cleanPlanner } = require('../src/shared/planner-schema.js');

const planner = () => cleanPlanner({ classes: [{ id: 'ds', code: 'TCP1101', name: 'Data Structures', sessions: [] }, { id: 'mt', code: 'TMA1101', name: 'Calculus', sessions: [] }], changes: [], tasks: [] });
const feed = [
  { uid: 'a1@ebwise', summary: 'Lab 3 is due', categories: 'TCP1101_2510', date: '2025-10-01', time: '23:59' },
  { uid: 'a2@ebwise', summary: 'Tutorial 4 closes', categories: '', date: '2025-10-03', time: '12:00' },
  { uid: 'a3@ebwise', summary: 'TMA1101 Quiz 1 opens', categories: '', date: '2025-10-02', time: '08:00' },
  { uid: 'old@ebwise', summary: 'Lab 1 is due', categories: 'TCP1101', date: '2025-09-01' },
];
const TODAY = '2025-09-20';
const run = (p, events, seen) => L.importFeed(p, events, { site: 'Ebwise', today: TODAY, seen, now: 1 });

test('imports deadlines as tasks linked to their class, once', () => {
  const r = run(planner(), feed, []);
  assert.strictEqual(r.added, 2); // "opens" isn't a deadline; one already past
  const [lab, tut] = r.planner.tasks;
  assert.deepStrictEqual([lab.text, lab.due, lab.classId, lab.lms.at], ['Lab 3', '2025-10-01', 'ds', '23:59']);
  assert.deepStrictEqual([tut.text, tut.classId], ['Tutorial 4', null]);
  assert.strictEqual(lab.id, L.taskId('a1@ebwise'));
  const again = run(cleanPlanner(r.planner), feed, r.seen);
  assert.deepStrictEqual([again.added, again.updated, again.gone], [0, 0, 0]);
  assert.strictEqual(again.planner.tasks.length, 2);
  assert.strictEqual(L.lmsNote(lab), 'From Ebwise · due 23:59');
});

test('your edits stay; untouched ones follow the site; deleted ones stay deleted', () => {
  let r = run(planner(), feed, []);
  let p = cleanPlanner({ ...r.planner, tasks: r.planner.tasks.map((t) => (t.text === 'Lab 3' ? { ...t, text: 'Lab 3 (do part B first)' } : t)) });
  const moved = feed.map((e) => ({ ...e, date: e.date === '2025-10-01' || e.date === '2025-10-03' ? '2025-10-05' : e.date }));
  r = run(p, moved, r.seen);
  const lab = r.planner.tasks.find((t) => t.lms.uid === 'a1@ebwise');
  const tut = r.planner.tasks.find((t) => t.lms.uid === 'a2@ebwise');
  assert.deepStrictEqual([lab.text, lab.due], ['Lab 3 (do part B first)', '2025-10-01'], 'edited: kept as you left it');
  assert.strictEqual(tut.due, '2025-10-05', 'untouched: moved with the site');
  // a ticked-off one isn't changed either, and a deleted one doesn't return
  p = cleanPlanner({ ...r.planner, tasks: r.planner.tasks.filter((t) => t !== lab) });
  r = run(p, moved, r.seen);
  assert.ok(!r.planner.tasks.some((t) => t.lms?.uid === 'a1@ebwise'));
});

test('removed on the site: marked, not deleted (only while still ahead)', () => {
  const r = run(planner(), feed, []);
  const r2 = run(cleanPlanner(r.planner), feed.filter((e) => e.uid !== 'a2@ebwise'), r.seen);
  assert.strictEqual(r2.gone, 1);
  const t = r2.planner.tasks.find((x) => x.lms.uid === 'a2@ebwise');
  assert.strictEqual(L.lmsNote(cleanPlanner(r2.planner).tasks.find((x) => x.id === t.id)), 'Removed on Ebwise');
  assert.strictEqual(L.summary(r2, 'Ebwise'), 'Ebwise deadlines: 1 removed on Ebwise');
});

test('links: webcal works, http and junk don’t; Moodle presets know their export page', () => {
  assert.strictEqual(L.cleanFeedUrl('webcal://ebwise.mmu.edu.my/calendar/export_execute.php?userid=1&authtoken=x'), 'https://ebwise.mmu.edu.my/calendar/export_execute.php?userid=1&authtoken=x');
  assert.strictEqual(L.cleanFeedUrl('http://x.edu/cal.ics'), null);
  assert.strictEqual(L.cleanFeedUrl('nope'), null);
  assert.strictEqual(L.feedLabel('https://ebwise.mmu.edu.my/calendar/export_execute.php?authtoken=secret'), 'ebwise.mmu.edu.my');
  assert.ok(L.isMoodle(Presets.MMU));
  assert.strictEqual(L.exportPage(Presets.MMU.lms.url), 'https://ebwise.mmu.edu.my/calendar/export.php');
  const other = Presets.cleanPreset({ id: 'xu', name: 'X University', hosts: ['x.edu.my'], lms: { name: 'XLearn', url: 'https://learn.x.edu.my/', type: 'blackboard' } });
  assert.ok(!L.isMoodle(other));
  assert.strictEqual(Presets.cleanPreset({ id: 'xu', name: 'X University', hosts: ['x.edu.my'], lms: { name: 'XLearn', url: 'https://learn.x.edu.my/', type: 'moodle' } }).lms.type, 'moodle');
  assert.strictEqual(L.due(0), true);
  assert.strictEqual(L.due(Date.now() - 3600e3), false);
});
