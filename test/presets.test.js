'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/shared/presets.js');

const row = (data, extra = {}) => ({ id: 'unimas', name: 'Universiti Malaysia Sarawak', data: { hosts: ['unimas.my'], ...data }, ...extra });

test('MMU is built in and the default', () => {
  assert.equal(P.presetFor(undefined).id, 'mmu');
  assert.equal(P.presetFor('mmu').lms.name, 'Ebwise');
  assert.equal(P.presetFor('nope').id, 'mmu', 'an unknown id without a saved copy falls back to MMU');
  assert.deepEqual(P.cleanChoice('other', null), { university: 'other', universityPreset: null });
  assert.equal(P.presetFor('other').lms, null);
});

test('a cloud preset is checked: https only, every address inside its own sites', () => {
  const ok = P.cleanPreset(row({ lms: { name: 'eLEAP', url: 'https://eleap.unimas.my/', color: '#6A1B9A' }, apps: [{ name: 'Portal', url: 'https://portal.unimas.my/' }] }));
  assert.equal(ok.lms.url, 'https://eleap.unimas.my/');
  assert.equal(ok.lms.color, '#6a1b9a');
  assert.equal(ok.apps.length, 1);
  assert.equal(P.cleanPreset(row({ lms: { url: 'http://eleap.unimas.my/' } })).lms, null, 'no plain http');
  assert.equal(P.cleanPreset(row({ lms: { url: 'https://evil.example.com/' } })).lms, null, 'no sites outside the preset');
  assert.equal(P.cleanPreset(row({ apps: [{ name: 'x', url: 'https://unimas.my.evil.com/' }] })).apps.length, 0, 'a look-alike host is not inside');
  assert.equal(P.cleanPreset(row({ hosts: [] })), null, 'needs its own sites');
  assert.equal(P.cleanPreset({ id: 'Bad Id!', name: 'x', data: { hosts: ['a.my'] } }), null);
  assert.equal(P.cleanPreset({ ...row({}), name: '' }), null);
});

test('the sign-in button rule is kept only when it looks safe', () => {
  const s = (signIn) => P.cleanPreset(row({ lms: { url: 'https://eleap.unimas.my/', signIn } })).lms.signIn;
  assert.deepEqual(s({ page: '/login/index.php', click: 'a.btn-ms', docs: '/pluginfile.php' }), { page: '/login/index.php', click: 'a.btn-ms', docs: '/pluginfile.php' });
  assert.equal(s({ page: 'login', click: 'a' }), undefined, 'page must be a path');
  assert.equal(s({ page: '/login', click: 'a`);alert(1)//' }), undefined, 'no script-looking selectors');
});

test('a saved cloud choice works offline and a tampered one falls back', () => {
  const p = P.cleanPreset(row({ lms: { name: 'eLEAP', url: 'https://eleap.unimas.my/' } }));
  assert.equal(P.cleanChoice('unimas', p).universityPreset.lms.name, 'eLEAP');
  assert.equal(P.cleanChoice('unimas', { ...p, id: 'ums' }).university, 'mmu', 'the saved copy must be the one picked');
  assert.equal(P.cleanChoice('unimas', { ...p, hosts: [] }).university, 'mmu');
});

test('fetchPresets asks for approved rows only and drops bad or duplicate ones', async () => {
  let asked = '';
  const rows = [row({ lms: { url: 'https://eleap.unimas.my/' } }), { id: 'mmu', name: 'Fake MMU', data: { hosts: ['evil.com'] } }, { id: 'x', name: 'Broken' }];
  const list = await P.fetchPresets(async (u, o) => { asked = u; assert.equal(o.headers.apikey, 'k'); return { ok: true, json: async () => rows }; }, { url: 'https://db', key: 'k' });
  assert.match(asked, /status=eq\.approved/);
  assert.deepEqual(list.map((p) => p.id), ['unimas'], 'the built-in presets can’t be replaced from the cloud');
  await assert.rejects(P.fetchPresets(async () => ({ ok: false, status: 500 }), { url: 'https://db', key: 'k' }));
});

test('a suggestion needs a name and something to set up, and never more than it should carry', () => {
  assert.throws(() => P.submission({ name: 'X' }), /name/);
  assert.throws(() => P.submission({ name: 'Uni Test' }), /learning site/);
  assert.throws(() => P.submission({ name: 'Uni Test', lmsUrl: 'http://x.edu' }), /https/);
  const s = P.submission({ name: 'Uni Test', lmsName: 'Moodle', lmsUrl: 'https://moodle.uni.edu/', apps: [{ name: 'Portal', url: 'https://portal.uni.edu/', password: 'no' }], note: '' });
  assert.deepEqual(s, { name: 'Uni Test', data: { lms: { name: 'Moodle', url: 'https://moodle.uni.edu/' }, apps: [{ name: 'Portal', url: 'https://portal.uni.edu/' }] }, note: null });
});
