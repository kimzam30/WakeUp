'use strict';
// Saved sign-ins, shared by the desktop app (src/signins.js, safeStorage) and the phone (mobile/src/lib/signins.ts,
// SecureStore), so the two never drift apart. v4 Phase 4: a list of accounts instead of one.
//
// An account: { id, label, email, password, apps, hosts }
//   apps:  'all', or the app ids it fills (ebwise, mail, calendar, teams, todo, or a custom app's id)
//   hosts: extra sign-in pages on top of Microsoft's, for example a university's own ADFS login page
// Never synced. WakeUp's own pages only ever get publicView() back: no password.
// The fill script types the email and the password into a sign-in page and, on Microsoft's "Pick an account" page,
// picks the saved account. It never presses Sign in: you do that, and approve any code or app prompt yourself.

const MS_HOSTS = ['login.microsoftonline.com', 'login.microsoft.com', 'login.live.com'];
const MAX_ACCOUNTS = 8;
const MAX_HOSTS = 5;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const HOST = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const APP_ID = /^[a-z0-9_-]{1,40}$/i;

const newId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// A typed host or a pasted address → a bare host name, or null
function cleanHost(v) {
  let s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  try { if (/^[a-z]+:\/\//.test(s)) s = new URL(s).hostname; } catch { return null; }
  s = s.replace(/\/.*$/, '');
  return HOST.test(s) ? s : null;
}

// Check what Settings sent before saving it. `old` is the saved account being edited, if any: leaving the password
// empty while editing keeps the saved one. Throws an Error with words for the person on a problem.
function cleanAccount(raw, old) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const email = String(r.email ?? '').trim();
  if (!EMAIL.test(email)) throw new Error('That doesn’t look like an email address.');
  let password = r.password == null ? '' : String(r.password);
  if (password.length > 256) throw new Error('That password is too long.');
  if (!password && old?.password) password = old.password;
  const label = String(r.label ?? '').trim().slice(0, 40) || email;
  const apps = r.apps === 'all' || r.apps == null ? 'all' : Array.isArray(r.apps) ? [...new Set(r.apps.map(String).filter((x) => APP_ID.test(x)))].slice(0, 40) : 'all';
  if (Array.isArray(apps) && !apps.length) throw new Error('Pick at least one app, or All apps.');
  const typed = Array.isArray(r.hosts) ? r.hosts : String(r.hosts ?? '').split(/[\s,]+/);
  const hosts = [];
  for (const t of typed) {
    if (!String(t).trim()) continue;
    const h = cleanHost(t);
    if (!h) throw new Error(`“${String(t).trim().slice(0, 60)}” isn’t a web address WakeUp can use.`);
    if (!MS_HOSTS.includes(h) && !hosts.includes(h)) hosts.push(h);
  }
  if (hosts.length > MAX_HOSTS) throw new Error(`Add up to ${MAX_HOSTS} sign-in pages.`);
  return { id: old?.id || (typeof r.id === 'string' && /^[a-z0-9]{1,40}$/i.test(r.id) ? r.id : newId()), label, email, password, apps, hosts };
}

// Whatever was stored → a list of accounts. Reads the old single-account shapes too:
// desktop { microsoft: { email, password } } and phone { email, password }.
function migrate(stored) {
  if (!stored || typeof stored !== 'object') return [];
  let list = Array.isArray(stored) ? stored : Array.isArray(stored.accounts) ? stored.accounts : null;
  if (!list) {
    const one = stored.microsoft || (stored.email ? stored : null);
    list = one ? [{ id: 'microsoft', label: 'Microsoft account', email: one.email, password: one.password, apps: 'all', hosts: [] }] : [];
  }
  const out = [];
  for (const a of list) {
    try { out.push(cleanAccount(a, a && typeof a.id === 'string' ? { id: a.id, password: '' } : undefined)); } catch { /* drop what can't be read */ }
    if (out.length >= MAX_ACCOUNTS) break;
  }
  return out;
}

const hostsOf = (a) => [...MS_HOSTS, ...(a.hosts || [])];
const forApp = (a, appId) => a.apps === 'all' || (Array.isArray(a.apps) && a.apps.includes(appId));

// The accounts that may fill this page in this app. Ones set for this app come before "All apps" ones.
function matching(accounts, appId, url) {
  let u; try { u = new URL(url); } catch { return []; }
  if (u.protocol !== 'https:') return [];
  return (accounts || []).filter((a) => forApp(a, appId) && hostsOf(a).includes(u.hostname))
    .sort((a, b) => (a.apps === 'all' ? 1 : 0) - (b.apps === 'all' ? 1 : 0));
}

const isSignInPage = (accounts, url) => {
  let u; try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && (MS_HOSTS.includes(u.hostname) || (accounts || []).some((a) => (a.hosts || []).includes(u.hostname)));
};

// The script for a sign-in page, or null. Run it again on every page load: a new page gets a fresh start, and on
// the same page it only swaps in the new list. It checks the host again inside the page.
// - email step: the first matching account's email, into an empty box
// - password step: the password of the account the page names (Microsoft shows it above the box), else the one typed
// - "Pick an account": clicks the tile of a saved account, once
// - a wrong password: the page empties the box, and WakeUp types it once more (two tries per box)
function fillScript(accounts) {
  const A = (accounts || []).map((a) => ({ e: a.email, p: a.password || '', h: hostsOf(a) }));
  if (!A.length) return null;
  return `(() => {
  const mine = ${JSON.stringify(A)}.filter((a) => a.h.includes(location.hostname)); if (!mine.length) return;
  const S = window.__wakeupFillState || (window.__wakeupFillState = { tries: new WeakMap(), picked: false, gen: 0 });
  const gen = ++S.gen;
  const until = Date.now() + 120000;
  let last = null;
  const wipe = () => { for (const a of mine) { a.p = ''; a.e = ''; } mine.length = 0; last = null; };
  const low = (s) => String(s || '').trim().toLowerCase();
  const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const shown = (el) => el && el.offsetParent !== null && !el.disabled && !el.readOnly;
  const first = (sel) => Array.from(document.querySelectorAll(sel)).find(shown);
  const canFill = (el) => el && !el.value && (S.tries.get(el) || 0) < 2;
  const filled = (el) => S.tries.set(el, (S.tries.get(el) || 0) + 1);
  const USER = 'input[name="loginfmt"],#userNameInput,input[name="UserName"],input[name="username"],input[type="email"]';
  const PASS = 'input[name="passwd"],#passwordInput,input[type="password"]';
  const who = () => { const el = document.querySelector('#displayName,.identity,[data-bind*="displayName"]'); return low(el && el.textContent); };
  const pick = () => {
    if (S.picked) return;
    for (const t of document.querySelectorAll('#tilesHolder [role="button"],#tilesHolder [data-test-id],[data-test-id][role="button"]')) {
      if (t.offsetParent === null) continue;
      const text = low((t.getAttribute('data-test-id') || '') + ' ' + t.textContent);
      const a = mine.find((x) => text.includes(low(x.e)));
      if (a) { S.picked = true; last = a; t.click(); return; }
    }
  };
  const tick = () => {
    if (S.gen !== gen || Date.now() >= until) { wipe(); return; }
    try {
      pick();
      const u = first(USER); if (canFill(u)) { const a = mine[0]; set(u, a.e); filled(u); last = a; }
      const p = first(PASS);
      if (canFill(p)) {
        const name = who();
        const a = (name && mine.find((x) => low(x.e) === name)) || last || (mine.length === 1 ? mine[0] : null);
        if (a && a.p) { set(p, a.p); filled(p); }
      }
    } catch (e) { /* the page changed under us; try again next tick */ }
    if (S.gen === gen && Date.now() < until) setTimeout(tick, 400);
    else wipe();
  };
  tick();
})(); true;`;
}

const publicView = (a) => ({ id: a.id, label: a.label, email: a.email, hasPassword: !!a.password, apps: a.apps, hosts: a.hosts || [] });

module.exports = { MS_HOSTS, MAX_ACCOUNTS, cleanHost, cleanAccount, migrate, matching, isSignInPage, fillScript, publicView, hostsOf };
