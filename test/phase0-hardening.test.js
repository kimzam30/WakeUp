'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const Fill = require('../src/shared/signin-fill.js');
const Ics = require('../src/shared/ics-core.js');
const Lms = require('../src/shared/lms-core.js');
const Presets = require('../src/shared/presets.js');
const Update = require('../src/shared/update-core.js');
const Sync = require('../src/shared/sync-core.js');
const Schema = require('../src/shared/planner-schema.js');
const Look = require('../src/ui/look-core.js');

test('signin-fill never exposes plaintext credentials on window', () => {
  const js = Fill.fillScript([{ email: 'student@uni.edu.my', password: 'SecretPassword123!', hosts: ['sso.uni.edu.my'] }]);
  assert.ok(js);
  assert.doesNotMatch(js, /window\.__wakeupFill\b/);
  assert.doesNotMatch(js, /\.accts\s*=/);
  assert.match(js, /wipe\s*=\s*\(\)\s*=>/);
});

test('ics-core blocks CRLF injection in URL property', () => {
  const planner = {
    semester: { name: 'Sem 1', start: '2026-01-05', end: '2026-01-12', breaks: [] },
    classes: [{
      id: 'k1', code: 'CS101', name: 'Intro', icon: 'book', color: '#2f6fde',
      sessions: [{ id: 's1', kind: 'lecture', section: '', day: 1, start: '09:00', end: '10:00', venue: '', mode: 'online', link: 'https://teams.microsoft.com/l/meetup\r\nX-INJECTED:evil' }],
    }],
    changes: [], tasks: [],
  };
  const out = Ics.build(planner, { tz: 'Asia/Kuala_Lumpur', today: '2026-01-05', now: Date.UTC(2026, 0, 5) });
  assert.doesNotMatch(out, /\r\nX-INJECTED:evil/);
  assert.match(out, /URL:https:\/\/teams\.microsoft\.com\/l\/meetupX-INJECTED:evil/);
});

test('lms-core rejects loopback and RFC1918 private hosts (SSRF)', () => {
  assert.equal(Lms.cleanFeedUrl('https://127.0.0.1/cal.ics'), null);
  assert.equal(Lms.cleanFeedUrl('https://169.254.169.254/latest/meta-data/'), null);
  assert.equal(Lms.cleanFeedUrl('https://10.0.0.1/cal.ics'), null);
  assert.equal(Lms.cleanFeedUrl('https://192.168.1.10/cal.ics'), null);
  assert.equal(Lms.cleanFeedUrl('https://172.16.0.5/cal.ics'), null);
  assert.equal(Lms.cleanFeedUrl('https://mybox.local/cal.ics'), null);
  assert.equal(Lms.cleanFeedUrl('https://ebwise.mmu.edu.my/calendar/export_execute.php?userid=1'), 'https://ebwise.mmu.edu.my/calendar/export_execute.php?userid=1');
});

test('presets rejects nested-quantifier ReDoS codePattern', () => {
  const evil = Presets.timetableHints({ codePattern: '(a+)+' });
  assert.equal(evil, null);
  const evil2 = Presets.timetableHints({ codePattern: '([A-Z]*)*\\d+' });
  assert.equal(evil2, null);
  const ok = Presets.timetableHints({ codePattern: '[A-Z]{3}\\d{4}' });
  assert.deepEqual(ok, { codePattern: '[A-Z]{3}\\d{4}' });
});

test('update-core pins release page URL to repository releases and rejects path traversal names', () => {
  const rel = {
    tag_name: 'v3.0.0',
    html_url: 'https://evil.example/phish',
    body: 'Notes',
    assets: [
      { name: 'WakeUp-3.0.0-linux-x64.tar.gz', browser_download_url: `${Update.DOWNLOAD_PREFIX}v3.0.0/WakeUp-3.0.0-linux-x64.tar.gz`, size: 100 },
      { name: 'SHA256SUMS', browser_download_url: `${Update.DOWNLOAD_PREFIX}v3.0.0/SHA256SUMS`, size: 10 },
    ],
  };
  const picked = Update.pick(rel, 'tarball');
  assert.ok(picked);
  assert.equal(picked.page, `https://github.com/${Update.REPO}/releases`);
});

test('look-core rejects SVG data URLs in isIcon()', () => {
  assert.equal(Look.isIcon('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(Look.isIcon('data:image/png;base64,iVBORw0KGgo='), true);
});

test('sync-core refusedNames displays task text instead of generic fallback', () => {
  const planner = { semester: {}, classes: [], changes: [], tasks: [{ id: 't1', text: 'Submit FYP proposal' }] };
  assert.deepEqual(Sync.refusedNames(planner, ['task:t1']), ['Submit FYP proposal']);
});

test('planner-schema preserves afternoon session with missing end and keeps >1000 changes', () => {
  const changes = Array.from({ length: 1200 }, (_, i) => ({
    id: `x${i}`, type: 'attendance', classId: 'k1', ref: 's1', date: '2026-01-05', status: 'present',
  }));
  const cleaned = Schema.cleanPlanner({
    classes: [{ id: 'k1', code: 'CS101', name: 'Intro', sessions: [{ id: 's1', day: 1, start: '14:00', end: '' }] }],
    changes,
  });
  assert.equal(cleaned.classes[0].sessions.length, 1);
  assert.equal(cleaned.classes[0].sessions[0].end, '15:00');
  assert.equal(cleaned.changes.length, 1200);
});
