'use strict';
// Saved sign-ins (v4 Phase 4), shared by both apps: the account rules, the old single-account shapes, which
// accounts fill which page, and the fill script itself on a small fake sign-in page.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const F = require('../src/shared/signin-fill.js');

const MS = 'https://login.microsoftonline.com/common/oauth2/authorize';

test('an account is checked before it is saved', () => {
  const a = F.cleanAccount({ label: ' MMU ', email: ' me@student.mmu.edu.my ', password: 'pw', apps: ['teams', 'mail', 'bad id!', 'teams'], hosts: 'https://adfs.mmu.edu.my/adfs/ls, login.microsoftonline.com' });
  assert.equal(a.label, 'MMU');
  assert.equal(a.email, 'me@student.mmu.edu.my');
  assert.deepEqual(a.apps, ['teams', 'mail'], 'bad and repeated app ids go');
  assert.deepEqual(a.hosts, ['adfs.mmu.edu.my'], 'an address becomes its host; Microsoft’s own are already included');
  assert.match(a.id, /^a[a-z0-9]+$/);
  assert.equal(F.cleanAccount({ email: 'x@y.com', password: 'p' }).label, 'x@y.com', 'no name: the email');
  assert.equal(F.cleanAccount({ email: 'x@y.com', password: 'p' }).apps, 'all');
  assert.throws(() => F.cleanAccount({ email: 'nope', password: 'p' }), /email address/);
  assert.throws(() => F.cleanAccount({ email: 'x@y.com', apps: [] }), /at least one app/);
  assert.throws(() => F.cleanAccount({ email: 'x@y.com', hosts: 'not a host' }), /isn’t a web address/);
  assert.throws(() => F.cleanAccount({ email: 'x@y.com', hosts: 'a.com b.com c.com d.com e.com f.com' }), /up to 5/);
});

test('editing without a password keeps the saved one', () => {
  const old = F.cleanAccount({ email: 'x@y.com', password: 'secret' });
  const ed = F.cleanAccount({ id: old.id, email: 'x@y.com', password: '', label: 'Work' }, old);
  assert.equal(ed.id, old.id);
  assert.equal(ed.password, 'secret');
  assert.equal(F.cleanAccount({ email: 'x@y.com', password: 'new' }, old).password, 'new');
  assert.equal('password' in F.publicView(ed), false, 'WakeUp’s pages never get a password');
  assert.equal(F.publicView(ed).hasPassword, true);
});

test('the old one-account shapes still read', () => {
  const desk = F.migrate({ microsoft: { email: 'me@student.mmu.edu.my', password: 'pw', saved: 1 } });
  assert.equal(desk.length, 1);
  assert.deepEqual([desk[0].id, desk[0].email, desk[0].password, desk[0].apps], ['microsoft', 'me@student.mmu.edu.my', 'pw', 'all']);
  const phone = F.migrate({ email: 'me@student.mmu.edu.my', password: 'pw' });
  assert.equal(phone[0].password, 'pw');
  const v2 = F.migrate({ v: 2, accounts: [{ id: 'k1', email: 'a@b.com', password: 'p', apps: ['teams'] }, { email: 'broken' }] });
  assert.deepEqual(v2.map((a) => a.id), ['k1'], 'a broken entry is dropped, ids are kept');
  assert.deepEqual(F.migrate(null), []);
  assert.equal(F.migrate({ accounts: Array.from({ length: 20 }, (_, i) => ({ email: `u${i}@b.com`, password: 'p' })) }).length, F.MAX_ACCOUNTS);
});

test('which accounts fill which page', () => {
  const all = F.cleanAccount({ id: 'all', email: 'me@student.mmu.edu.my', password: 'a' });
  const work = F.cleanAccount({ id: 'work', email: 'me@work.com', password: 'w', apps: ['teams', 'mail'] });
  const uni = F.cleanAccount({ id: 'uni', email: 'me@uni.edu', password: 'u', apps: ['ebwise'], hosts: 'adfs.uni.edu' });
  const L = [all, work, uni];
  assert.deepEqual(F.matching(L, 'teams', MS).map((a) => a.id), ['work', 'all'], 'set for this app first, then All apps');
  assert.deepEqual(F.matching(L, 'calendar', MS).map((a) => a.id), ['all']);
  assert.deepEqual(F.matching(L, 'ebwise', 'https://adfs.uni.edu/adfs/ls').map((a) => a.id), ['uni'], 'a university’s own page');
  assert.deepEqual(F.matching(L, 'teams', 'https://adfs.uni.edu/adfs/ls'), [], 'not for other apps');
  assert.deepEqual(F.matching(L, 'teams', 'http://login.microsoftonline.com/'), [], 'https only');
  assert.deepEqual(F.matching(L, 'teams', 'https://evil.example/login.microsoftonline.com'), []);
  assert.equal(F.fillScript([]), null);
  assert.equal(F.isSignInPage([], MS), true);
  assert.equal(F.isSignInPage([uni], 'https://adfs.uni.edu/'), true);
  assert.equal(F.isSignInPage([], 'https://adfs.uni.edu/'), false);
});

// ---- the script on a fake page: inputs and tiles, with a hand-run timer
function page(host, els) {
  class Input { constructor(o) { Object.assign(this, { disabled: false, readOnly: false, offsetParent: {}, _v: '', events: 0 }, o); } dispatchEvent() { this.events++; } }
  Object.defineProperty(Input.prototype, 'value', { get() { return this._v; }, set(v) { this._v = v; }, configurable: true });
  const all = els.map((e) => (e.tile ? e : new Input(e)));
  const matches = (el, sel) => sel.split(',').some((s) => el.sels.includes(s.trim()));
  const timers = [];
  const ctx = {
    location: { hostname: host }, HTMLInputElement: Input, Event: class { constructor(t) { this.type = t; } },
    WeakMap, Date, setTimeout: (fn) => { timers.push(fn); return timers.length; },
    document: { querySelectorAll: (sel) => all.filter((e) => matches(e, sel)), querySelector: (sel) => all.find((e) => matches(e, sel)) || null },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  return { ctx, els: all, Input, run: (js) => vm.runInContext(js, ctx), tick: () => { const t = timers.splice(0); t.forEach((f) => f()); } };
}
const user = () => ({ sels: ['input[name="loginfmt"]', 'input[type="email"]'] });
const pass = () => ({ sels: ['input[name="passwd"]', 'input[type="password"]'] });

test('fill: email, then the password of the account the page names', () => {
  const a = F.cleanAccount({ email: 'me@student.mmu.edu.my', password: 'pw-mmu' });
  const b = F.cleanAccount({ email: 'me@work.com', password: 'pw-work' });
  const p = page('login.microsoftonline.com', [user(), pass(), { sels: ['#displayName'], textContent: ' ME@work.com ' }]);
  p.run(F.fillScript([a, b]));
  assert.equal(p.els[0].value, 'me@student.mmu.edu.my', 'the first account’s email');
  assert.equal(p.els[1].value, 'pw-work', 'the password for the account shown above the box');
  assert.ok(p.els[1].events >= 2, 'input and change fire, so the page notices');
});

test('fill: only on its own hosts, never into a box you typed in', () => {
  const a = F.cleanAccount({ email: 'me@x.com', password: 'pw' });
  const other = page('evil.example', [user(), pass()]);
  other.run(F.fillScript([a]));
  assert.equal(other.els[0].value, '');
  const typed = page('login.live.com', [user(), pass()]);
  typed.els[0].value = 'someone@else.com';
  typed.run(F.fillScript([a]));
  assert.equal(typed.els[0].value, 'someone@else.com');
  const hidden = page('login.live.com', [{ ...user(), offsetParent: null }]);
  hidden.run(F.fillScript([a]));
  assert.equal(hidden.els[0].value, '', 'hidden boxes are left alone');
});

test('fill: a wrong password gets one more try, then WakeUp stops', () => {
  const a = F.cleanAccount({ email: 'me@x.com', password: 'pw' });
  const p = page('login.microsoftonline.com', [pass()]);
  const js = F.fillScript([a]);
  p.run(js);
  assert.equal(p.els[0].value, 'pw');
  p.els[0].value = ''; p.tick(); // the page cleared it after a wrong password
  assert.equal(p.els[0].value, 'pw', 'typed once more');
  p.els[0].value = ''; p.tick();
  assert.equal(p.els[0].value, '', 'then left for you');
  p.run(js); // loading the script again on the same page doesn't start a second loop or reset the count
  assert.equal(p.els[0].value, '');
});

test('fill: "Pick an account" picks the saved one', () => {
  const a = F.cleanAccount({ email: 'me@work.com', password: 'pw' });
  let clicked = '';
  const tile = (email) => ({ tile: true, sels: ['#tilesHolder [role="button"]'], offsetParent: {}, textContent: `Me ${email} Signed in`, getAttribute: () => null, click: () => { clicked = email; } });
  const p = page('login.microsoftonline.com', [tile('me@student.mmu.edu.my'), tile('ME@work.com')]);
  p.run(F.fillScript([a]));
  assert.equal(clicked, 'ME@work.com');
  clicked = ''; p.tick();
  assert.equal(clicked, '', 'only once');
});

test('fill: a university page from the account’s own list', () => {
  const a = F.cleanAccount({ email: 'me@uni.edu', password: 'pw', hosts: 'adfs.uni.edu' });
  const p = page('adfs.uni.edu', [{ sels: ['#userNameInput'] }, { sels: ['#passwordInput'] }]);
  p.run(F.fillScript([a]));
  assert.deepEqual([p.els[0].value, p.els[1].value], ['me@uni.edu', 'pw']);
});

// ---- the desktop store (src/signins.js) with a pretend keyring
test('desktop: saves a list, reads the old file, and says when the keyring is locked', () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakeup-signins-'));
  const ss = { ok: true, isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (s) => Buffer.from(`enc:${s}`), decryptString: (b) => { if (!ss.ok) throw new Error('locked'); return String(b).slice(4); } };
  const notices = [];
  const make = () => require('../src/signins.js')({ app: { getPath: () => dir }, safeStorage: ss, log: () => {}, onLocked: () => notices.push(1) });
  try {
    fs.writeFileSync(path.join(dir, 'signins.bin'), ss.encryptString(JSON.stringify({ microsoft: { email: 'me@student.mmu.edu.my', password: 'pw' } })));
    const S = make();
    assert.deepEqual(S.list().accounts.map((a) => [a.id, a.email, a.hasPassword]), [['microsoft', 'me@student.mmu.edu.my', true]], 'the v3 file still reads');
    S.save({ email: 'me@work.com', password: 'w', apps: ['teams'], label: 'Work' });
    const l = S.list();
    assert.equal(l.accounts.length, 2);
    assert.equal(JSON.stringify(l).includes('"pw"') || JSON.stringify(l).includes('"w"'), false, 'no password in the list');
    assert.throws(() => S.save({ email: 'new@x.com' }), /password/, 'a new account needs one');
    S.save({ id: 'microsoft', email: 'me@student.mmu.edu.my', password: '', label: 'MMU' });
    assert.equal(S.list().accounts.find((a) => a.id === 'microsoft').hasPassword, true, 'editing keeps the password');
    let ran = ''; const wc = { getURL: () => MS, executeJavaScript: (js) => { ran = js; return Promise.resolve(); } };
    S.fill(wc, 'teams');
    assert.ok(ran.includes('me@work.com') && ran.includes('me@student.mmu.edu.my'));
    ran = ''; S.fill(wc, 'calendar');
    assert.ok(!ran.includes('me@work.com'), 'the Teams-only account stays out of Calendar');
    ss.ok = false;
    assert.equal(S.list().locked, true);
    assert.throws(() => S.save({ email: 'a@b.com', password: 'p' }), /Unlock your keyring/);
    S.fill(wc, 'teams'); S.fill(wc, 'teams');
    assert.equal(notices.length, 1, 'one notice, not one per page');
    S.forget('*');
    ss.ok = true;
    assert.deepEqual(S.list().accounts, [], 'Remove all works even when locked');
    ss.getSelectedStorageBackend = () => 'basic_text';
    assert.equal(S.list().strong, false);
    assert.throws(() => S.save({ email: 'a@b.com', password: 'p' }), /no password store/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
