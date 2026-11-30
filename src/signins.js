'use strict';
// Saved sign-ins (v4 Phase 4): a list of accounts, encrypted with the operating system's keyring (Electron
// safeStorage) in its own file on this computer, never synced. The rules and the fill script are shared with the
// phone (src/shared/signin-fill.js). WakeUp's own pages can list (no passwords), save and forget accounts; a password
// is typed only into a sign-in page the account is set up for, and WakeUp never presses Sign in for you.
const fs = require('fs');
const path = require('path');
const F = require('./shared/signin-fill.js');

const LOCKED = 'Unlock your keyring to use saved sign-ins.';

module.exports = function createSignIns({ app, safeStorage, log, onLocked }) {
  const FILE = path.join(app.getPath('userData'), 'signins.bin');
  // Linux without a keyring falls back to "basic_text", which isn't real encryption: don't keep passwords there.
  // Asked again every time, so unlocking the keyring later works without a restart.
  const strong = () => {
    try { return safeStorage.isEncryptionAvailable() && (safeStorage.getSelectedStorageBackend?.() || '') !== 'basic_text'; } catch { return false; }
  };
  // { accounts, locked }: locked = the file is there but couldn't be decrypted (keyring locked or changed)
  const read = () => {
    let buf; try { buf = fs.readFileSync(FILE); } catch { return { accounts: [], locked: false }; }
    try { return { accounts: F.migrate(JSON.parse(safeStorage.decryptString(buf))), locked: false }; } catch (e) {
      log('saved sign-ins could not be decrypted:', e.message);
      return { accounts: [], locked: true };
    }
  };
  const write = (accounts) => {
    if (!accounts.length) { try { fs.rmSync(FILE, { force: true }); } catch { /* already gone */ } return; }
    fs.writeFileSync(FILE, safeStorage.encryptString(JSON.stringify({ v: 2, accounts })), { mode: 0o600 });
  };
  const ready = () => {
    if (!strong()) throw new Error('WakeUp can’t keep a password safe here: this computer has no password store (keyring). ' + (process.platform === 'linux' ? 'Install and unlock GNOME Keyring or KWallet, then try again.' : 'Try again after signing in to your computer again.'));
    const st = read(); if (st.locked) throw new Error(LOCKED);
    return st.accounts;
  };

  function list() {
    const st = read();
    return { strong: strong(), locked: st.locked, max: F.MAX_ACCOUNTS, accounts: st.accounts.map(F.publicView) };
  }
  function save(data = {}) {
    const all = ready();
    const old = all.find((a) => a.id === data.id);
    if (!old && all.length >= F.MAX_ACCOUNTS) throw new Error(`You can save up to ${F.MAX_ACCOUNTS} accounts.`);
    const a = F.cleanAccount(data, old);
    if (!old && !a.password) throw new Error('Type the password for this account.');
    write(old ? all.map((x) => (x.id === old.id ? a : x)) : [...all, a]);
    return list();
  }
  function forget(id) {
    const st = read();
    if (st.locked) { if (id === '*') { write([]); return list(); } throw new Error(LOCKED); }
    write(id === '*' ? [] : st.accounts.filter((a) => a.id !== id));
    return list();
  }

  // Fill the page if it's a sign-in page one of the accounts is set up for, in this app
  let lockedTold = false;
  function fill(wc, appId) {
    const url = wc.getURL();
    if (!/^https:/.test(url)) return;
    const st = read();
    if (st.locked) { if (!lockedTold && F.isSignInPage([], url)) { lockedTold = true; onLocked?.(); } return; }
    const js = F.fillScript(F.matching(st.accounts, appId, url));
    if (js) wc.executeJavaScript(js, true).catch((e) => log('sign-in fill failed:', e.message));
  }
  return { list, save, forget, fill, HOSTS: F.MS_HOSTS };
};
