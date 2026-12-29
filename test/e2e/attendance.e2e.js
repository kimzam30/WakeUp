'use strict';
// Attendance on the desktop (v4 Phase 8a): the "just ended" card on Today and the notice after class, the meeting
// panel's Were-you-there buttons, the class page's headroom line, its list and the rule setting.
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch, planner } = require('./harness');

const PANE = '.pane[aria-label="Timetable"]';
const marks = async (p) => (await planner(p)).changes.filter((x) => x.type === 'attendance').map((x) => `${x.date}:${x.status}`);

test('attendance: ask after class, mark from Today and the timetable, see what you can miss', async () => {
  const w = await launch({ width: 1280, height: 860 });
  try {
    const p = w.page;
    // a class today that ended a minute ago (or, just after midnight, at 00:00–00:01), every week this semester
    const { today, recent } = await p.evaluate(() => {
      const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const now = new Date(); const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
      const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const mins = now.getHours() * 60 + now.getMinutes();
      const start = mins >= 32 ? hm(new Date(now - 31 * 60e3)) : '00:00'; const end = mins >= 32 ? hm(new Date(now - 60e3)) : '00:01';
      hub.setPlanner({
        semester: { name: 'Trimester 2', start: day(-21), end: day(77), breaks: [] }, changes: [], tasks: [],
        classes: [{ id: 'ds', code: 'TCP1101', name: 'Data Structures', sessions: [{ id: 's1', day: now.getDay(), start, end, venue: 'CQAR1004' }] }],
      });
      return { today: ymd(now), recent: mins >= 32 };
    });
    await p.waitForFunction(() => PL.classes.length === 1);

    // v3.0.0: attendance tracking is OFF by default until the user turns it on
    assert.equal(await p.isVisible('#home .att-ask'), false, 'attendance ask card is hidden when attendanceEnabled is off');
    await p.evaluate(() => hub.setSettings({ attendanceEnabled: true }));

    // Today: "just ended", three buttons; Yes marks it and the card goes
    await p.waitForSelector('#home .att-ask');
    // the notice after class (main asks when a class ends; not tested just after midnight)
    if (recent) {
      await p.waitForSelector('#notices .notice:has-text("TCP1101 just ended")');
      assert.match(await p.textContent('#notices'), /Were you there\?/);
    }
    assert.match(await p.textContent('#home .att-ask'), /TCP1101 just ended/);
    await p.click('#home .att-ask [data-s="present"]');
    await p.waitForFunction(() => !document.querySelector('#home .att-ask'));
    await p.waitForFunction(() => !document.querySelector('#notices')?.textContent.includes('just ended'), null, { timeout: 5000 });
    assert.deepEqual(await marks(p), [`${today}:present`]);

    // the meeting panel: change it to Missed
    await p.click('#sidebar button[aria-label="Timetable"]');
    await p.click(`${PANE} [data-key="s1@${today}"]`);
    await p.waitForSelector(`${PANE} .att-occ`);
    assert.equal(await p.getAttribute(`${PANE} .att-occ [data-s="present"]`, 'aria-pressed'), 'true');
    await p.click(`${PANE} .att-occ [data-s="absent"]`);
    await p.waitForFunction((d) => hub.planner().then((x) => x.changes.some((c) => c.type === 'attendance' && c.date === d && c.status === 'absent')), today);
    assert.equal((await marks(p)).length, 1, 'one mark per meeting');
    assert.ok(await p.isVisible(`${PANE} [data-key="s1@${today}"] .b-att.absent`), 'the badge on the class block');

    // the class page: 15 meetings at 80% → 3 can be missed, 1 already
    await p.click(`${PANE} [data-act="class-page"]`);
    await p.waitForSelector(`${PANE} .hub .att-head`);
    assert.equal(await p.textContent(`${PANE} .hub .att-head`), 'You can miss 2 more classes');
    assert.match(await p.textContent(`${PANE} .hub .att`), /0 of 1 · 0%/);
    // the rule: up to 90% → only 1 of 15 can be missed → none left
    await p.click(`${PANE} .hub [data-act="att-settings"]`);
    await p.click(`${PANE} .hub [data-act="att-rule"][data-d="5"]`);
    await p.click(`${PANE} .hub [data-act="att-rule"][data-d="5"]`);
    await p.waitForFunction(() => hub.planner().then((x) => x.classes[0].attendance?.rule === 90));
    await p.waitForFunction(() => document.querySelector('.pane[aria-label="Timetable"] .hub .att-head')?.textContent === 'Don’t miss any more classes');
    // late doesn't count off: stored as a change from the default
    await p.click(`${PANE} .hub [data-k="late"]`);
    await p.waitForFunction(() => hub.planner().then((x) => x.classes[0].attendance?.late === false));
    // changing a past meeting from the list
    await p.click(`${PANE} .hub .att-chip`);
    await p.click(`${PANE} .hub .att-list [data-s="excused"]`);
    await p.waitForFunction(() => hub.planner().then((x) => x.changes.some((c) => c.type === 'attendance' && c.status === 'excused')));
    await p.waitForFunction(() => /You can miss/.test(document.querySelector('.pane[aria-label="Timetable"] .hub .att-head')?.textContent || ''));

    // Today: warns when none are left
    await p.click(`${PANE} .hub [data-act="att-rule"][data-d="5"]`); // 95%: 0 allowed
    await p.waitForFunction(() => hub.planner().then((x) => x.classes[0].attendance?.rule === 95));
    await p.click(`${PANE} .hub .att-chip`);
    await p.click(`${PANE} .hub .att-list [data-s="absent"]`);
    await p.waitForFunction(() => hub.planner().then((x) => x.changes.some((c) => c.type === 'attendance' && c.status === 'absent')));
    await p.evaluate(() => showToday());
    await p.waitForSelector('#home .att-warn.bad');
    assert.match(await p.textContent('#home .att-warn'), /You’re below 95% in TCP1101/);
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});
