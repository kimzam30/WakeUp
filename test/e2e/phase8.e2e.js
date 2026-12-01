'use strict';
// v4 Phase 8 (b, d, e) on the desktop: the calendar file, deadlines from the learning site (imported twice, then one
// removed on the site), the timetable from a screenshot (real text recognition on test/fixtures/timetable-grid.png),
// and feedback from an error notice. Dialogs and the network are stubbed in main; nothing leaves this computer
// except the one-time download of the text-recognition model.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch, planner, ROOT } = require('./harness');

const SET = '#settings';
const feed = (events) => ['BEGIN:VCALENDAR', ...events.flatMap(([uid, summary, cat, date]) => ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${summary}`, `CATEGORIES:${cat}`, `DTSTART:${date}T155900Z`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };

test('phase 8: calendar file, deadlines, timetable from a screenshot, feedback', { timeout: 240e3 }, async () => {
  const w = await launch({ width: 1280, height: 900 });
  try {
    const p = w.page;
    const out = path.join(w.profile, 'timetable.ics');
    // stubs in main: file dialogs, the learning site's feed, the feedback function
    await w.app.evaluate(({ dialog, net }, [ics, png]) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: ics });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [png] });
      globalThis.__feed = ''; globalThis.__sent = [];
      const real = net.fetch.bind(net);
      net.fetch = async (url, o) => {
        if (String(url).includes('export_execute.php')) return new Response(globalThis.__feed, { status: 200 });
        if (String(url).includes('wakeup-feedback')) { globalThis.__sent.push(JSON.parse(o.body)); return new Response('{"ok":true}', { status: 200 }); }
        return real(url, o);
      };
    }, [out, path.join(ROOT, 'test/fixtures/timetable-grid.png')]);
    await p.evaluate(() => hub.setPlanner({
      semester: { name: 'T1', start: null, end: null, breaks: [] }, changes: [], tasks: [],
      classes: [{ id: 'ds', code: 'TCP1101', name: 'Data Structures', sessions: [{ id: 's1', day: 2, start: '08:00', end: '10:00', venue: 'CQAR1004' }] }],
    }));

    // ---- 8b: Settings → Timetable → In other calendars
    await p.evaluate(() => { toggleSettings(true); });
    await p.click(`${SET} [data-tab="timetable"]`);
    await p.waitForSelector(`${SET} h2:has-text("In other calendars")`);
    assert.match(await p.textContent(SET), /Sign in with Google first/); // not signed in: no live link
    await p.click(`${SET} [data-x="cal-download"]`);
    await p.waitForFunction((f) => hub && f, out);
    await new Promise((r) => setTimeout(r, 500));
    const ics = fs.readFileSync(out, 'utf8');
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /SUMMARY:TCP1101 Data Structures \(Lecture\)/);

    // ---- 8d: deadlines. Ebwise is a Moodle site: connect, or paste the link
    assert.ok(await p.isVisible(`${SET} [data-x="lms-connect"]`));
    await w.app.evaluate((_e, f) => { globalThis.__feed = f; }, feed([['a1@ebwise', 'Lab 3 is due', 'TCP1101_2510', inDays(5)], ['a2@ebwise', 'Essay is due', 'OTHER', inDays(9)]]));
    await p.click(`${SET} [data-x="lms-paste-open"]`);
    await p.fill(`${SET} [name="xFeed"]`, 'webcal://ebwise.mmu.edu.my/calendar/export_execute.php?userid=1&authtoken=secret');
    await p.click(`${SET} [data-form="x-lms"] [type="submit"]`);
    await p.waitForSelector(`${SET} [data-x="lms-disconnect"]`);
    assert.match(await p.textContent(SET), /Connected to Ebwise/);
    assert.doesNotMatch(await p.textContent(SET), /secret/, 'the link’s secret part never shows');
    let tasks = (await planner(p)).tasks;
    assert.deepEqual(tasks.map((t) => `${t.text}:${t.classId}`).sort(), ['Essay:null', 'Lab 3:ds']);
    // again: nothing new; then the essay is taken off the site
    await p.click(`${SET} [data-x="lms-refresh"]`);
    await p.waitForSelector(`${SET} [data-x="lms-refresh"]:not([disabled])`);
    assert.equal((await planner(p)).tasks.length, 2);
    await w.app.evaluate((_e, f) => { globalThis.__feed = f; }, feed([['a1@ebwise', 'Lab 3 is due', 'TCP1101_2510', inDays(5)]]));
    await p.click(`${SET} [data-x="lms-refresh"]`);
    await p.waitForFunction(() => hub.planner().then((x) => x.tasks.some((t) => t.lms?.gone)));
    tasks = (await planner(p)).tasks;
    assert.equal(tasks.length, 2, 'removed on the site: marked, not deleted');

    // ---- 8d: the timetable from a screenshot (real OCR; the model downloads once)
    await p.click(`${SET} [data-x="ocr-pick"]`);
    await p.waitForSelector(`${SET} .ocr-table`, { timeout: 180e3 });
    const rows = await p.$$eval(`${SET} .ocr-table tbody tr`, (trs) => trs.map((tr) => [...tr.querySelectorAll('input:not([type=checkbox]), select')].map((i) => i.value).join(' ')));
    assert.deepEqual(rows, ['TCP1101 1 08:00 09:00 lecture CQAR1004', 'TMA1101 2 10:00 11:00 tutorial ', 'CSP1123 3 11:00 12:00 lab ']);
    await p.click(`${SET} .ocr-table tbody tr:nth-child(3) [data-ocr="on"]`); // not mine
    await p.selectOption(`${SET} .ocr-table tbody tr:nth-child(2) [data-ocr="kind"]`, 'lecture'); // fixed by hand
    assert.equal(await p.textContent(`${SET} [data-x="ocr-add"]`), 'Add 2 class meetings');
    await p.click(`${SET} [data-x="ocr-add"]`);
    await p.waitForFunction(() => hub.planner().then((x) => x.classes.length === 2));
    const pl = await planner(p);
    assert.deepEqual(pl.classes.map((c) => `${c.code}:${c.sessions.map((s) => `${s.day}${s.start}${s.kind}`).join(',')}`),
      ['TCP1101:208:00lecture,108:00lecture', 'TMA1101:210:00lecture']);

    // ---- 8e: an error notice offers Report, which opens the form filled in
    await p.evaluate(() => showNotice({ id: 'x-err', kind: 'error', title: 'Your timetable didn’t save', detail: 'Try again.' }));
    await p.click('#notices .notice:has-text("didn’t save") button:has-text("Report")');
    await p.waitForSelector(`${SET} .fb-form`);
    assert.match(await p.inputValue(`${SET} [data-fb="message"]`), /Your timetable didn’t save/);
    await p.click(`${SET} [data-x="fb-details"]`);
    await p.waitForFunction(() => /"version"/.test(document.querySelector('#settings .fb-details')?.textContent || ''));
    await p.click(`${SET} [data-x="fb-kind"][data-v="idea"]`);
    await p.fill(`${SET} [data-fb="message"]`, 'Let me colour tasks');
    await p.click(`${SET} .fb-form [type="submit"]`);
    await p.waitForSelector(`${SET} :text("Thanks, it’s sent")`);
    const sent = await w.app.evaluate(() => globalThis.__sent);
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].kind, sent[0].message, !!sent[0].details.log], ['idea', 'Let me colour tasks', true]);
    // the tray's Help & feedback opens the same page
    await w.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('cmd', { name: 'feedback' }));
    await p.waitForSelector(`${SET} [data-tab="help"][aria-current]`);
    assert.deepEqual(w.errors, []);
  } finally { await w.close(); }
});
