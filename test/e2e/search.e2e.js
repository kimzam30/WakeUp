'use strict';
// Global search on the desktop (v4 Phase 8c): Ctrl+K or "/" finds classes, tasks, exams, notes and dates as well as
// apps and actions, grouped, and Enter opens the thing (the class page, the task, the day).
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('./harness');

const INPUT = '#overlay input[aria-label="Search"]';
const PANE = (n) => `.pane[aria-label="${n}"]`;
const groups = (p) => p.$$eval('#overlay .sw-group', (l) => l.map((x) => x.textContent));
const labels = (p) => p.$$eval('#overlay li[data-n] .sw-label', (l) => l.map((x) => x.textContent));

test('search: classes, tasks, notes, dates and actions, and Enter opens them', async () => {
  const w = await launch({ width: 1280, height: 800 });
  try {
    const p = w.page;
    await p.evaluate(() => {
      const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
      return hub.setPlanner({
        semester: { name: 'Trimester 2', start: day(-20), end: day(80), breaks: [] },
        classes: [
          { id: 'ds', code: 'TCP1101', name: 'Data Structures', notes: 'Bring the lab sheet', sessions: [{ id: 's1', day: tomorrow.getDay(), start: '08:00', end: '10:00', venue: 'CQAR1004' }] },
          { id: 'calc', code: 'TMA1101', name: 'Calculus', sessions: [{ id: 's2', day: (tomorrow.getDay() + 2) % 7, start: '10:00', end: '12:00', venue: 'CNMX1001' }] },
        ],
        changes: [],
        tasks: [
          { id: 't1', text: 'Lab report 3', due: day(3), classId: 'ds', done: false, created: 1 },
          { id: 't2', text: 'Midterm', due: day(1), classId: 'calc', exam: true, at: '14:00', venue: 'DTC', done: false, created: 1 },
        ],
      });
    });
    await p.waitForFunction(() => PL.classes.length === 2);

    // "/" opens it (not while typing), a class code finds the class, Enter opens its class page
    await p.click('#sidebar button[aria-label="Timetable"]');
    await p.waitForSelector(`${PANE('Timetable')}:not([hidden])`);
    await p.keyboard.press('/');
    await p.waitForSelector(INPUT);
    await p.fill(INPUT, 'tcp1101');
    assert.deepEqual(await groups(p), ['Classes', 'Tasks', 'Notes'], 'the class first, then its tasks and notes');
    assert.equal((await labels(p))[0], 'Data Structures');
    await p.press(INPUT, 'Enter');
    await p.waitForSelector(`${PANE('Timetable')} .tt-sheet:not([hidden])`);
    assert.match(await p.textContent(`${PANE('Timetable')} .tt-sheet`), /Data Structures/);
    await p.keyboard.press('Escape');

    // words from the task, its class, and the class notes
    await p.click('#sidebar button[aria-label="Search"]');
    await p.fill(INPUT, 'lab');
    assert.deepEqual(await groups(p), ['Tasks', 'Notes']);
    assert.deepEqual(await labels(p), ['Lab report 3', 'Notes · TCP1101']);
    await p.press(INPUT, 'Enter');
    await p.waitForSelector(`${PANE('Tasks')}:not([hidden]) li.task[data-id="t1"]`);

    // a date word: the day first, with that day's exam and class
    await p.click('#sidebar button[aria-label="Search"]');
    await p.fill(INPUT, 'tomorrow');
    assert.equal((await groups(p))[0], 'Dates');
    const day = await labels(p);
    assert.match(day[0], /^Tomorrow · /);
    assert.ok(day.includes('Data Structures') && day.includes('Midterm'), day.join(' | '));
    await p.press(INPUT, 'Enter');
    await p.waitForSelector(`${PANE('Timetable')}:not([hidden])`);

    // actions and settings sections
    await p.click('#sidebar button[aria-label="Search"]');
    await p.fill(INPUT, 'updates');
    assert.deepEqual(await labels(p), ['Settings: Updates']);
    await p.press(INPUT, 'Enter');
    await p.waitForSelector('#settings:not([hidden]) .set-nav [data-tab="updates"]');
    await p.keyboard.press('Escape');
    await p.click('#sidebar button[aria-label="Search"]');
    await p.fill(INPUT, 'qqqzzz');
    assert.match(await p.textContent('#overlay .sw-none'), /Nothing matches/);
    await p.keyboard.press('Escape');
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});
