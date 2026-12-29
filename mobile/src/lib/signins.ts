// Saved sign-ins on Android (v4 Phase 4): a list of accounts, kept in SecureStore (Android Keystore encryption),
// never synced. The rules and the fill script are shared with the desktop (src/shared/signin-fill.js), so both
// apps behave the same. A password is typed only into a sign-in page the account is set up for, in the apps you
// picked, and WakeUp never presses Sign in for you.
/* eslint-disable @typescript-eslint/no-require-imports */
import * as SecureStore from 'expo-secure-store';

export type AccountApps = 'all' | string[];
type Account = { id: string; label: string; email: string; password: string; apps: AccountApps; hosts: string[] };
export type PublicAccount = { id: string; label: string; email: string; hasPassword: boolean; apps: AccountApps; hosts: string[] };
export type AccountDraft = { id?: string; label: string; email: string; password: string; apps: AccountApps; hosts: string };

const F: {
  MS_HOSTS: string[]; MAX_ACCOUNTS: number;
  cleanAccount: (raw: unknown, old?: Account) => Account;
  migrate: (stored: unknown) => Account[];
  matching: (accounts: Account[], appId: string, url: string) => Account[];
  fillScript: (accounts: Account[]) => string | null;
  publicView: (a: Account) => PublicAccount;
} = require('../../../src/shared/signin-fill.js');

export const SIGNIN_HOSTS = F.MS_HOSTS;
export const MAX_ACCOUNTS = F.MAX_ACCOUNTS;
const KEY = 'signin.accounts';
const OLD_KEY = 'signin.microsoft'; // v3: one Microsoft account
const CHUNK = 1800; // Android SecureStore keys have a ~2 KB limit
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

async function clearChunked() {
  const n = Number(await SecureStore.getItemAsync(`${KEY}.n`, OPTS).catch(() => null)) || 0;
  for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(`${KEY}.${i}`, OPTS).catch(() => {});
  await SecureStore.deleteItemAsync(`${KEY}.n`, OPTS).catch(() => {});
  await SecureStore.deleteItemAsync(KEY, OPTS).catch(() => {});
}
async function readRaw(): Promise<string | null> {
  const n = Number(await SecureStore.getItemAsync(`${KEY}.n`, OPTS)) || 0;
  if (n > 0 && n <= 20) {
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await SecureStore.getItemAsync(`${KEY}.${i}`, OPTS);
      if (p == null) throw new Error('incomplete');
      parts.push(p);
    }
    return parts.join('');
  }
  return SecureStore.getItemAsync(KEY, OPTS);
}
// locked = something is stored but the phone couldn't decrypt it (for example after a lock-screen reset)
async function read(): Promise<{ accounts: Account[]; locked: boolean }> {
  try {
    const v = await readRaw();
    if (v) return { accounts: F.migrate(JSON.parse(v)), locked: false };
    const old = await SecureStore.getItemAsync(OLD_KEY, OPTS);
    if (!old) return { accounts: [], locked: false };
    const accounts = F.migrate(JSON.parse(old));
    await write(accounts); await SecureStore.deleteItemAsync(OLD_KEY, OPTS);
    return { accounts, locked: false };
  } catch { return { accounts: [], locked: true }; }
}
async function write(accounts: Account[]) {
  await clearChunked();
  if (!accounts.length) return;
  const raw = JSON.stringify({ v: 2, accounts });
  if (raw.length <= CHUNK) { await SecureStore.setItemAsync(KEY, raw, OPTS); return; }
  const n = Math.ceil(raw.length / CHUNK);
  for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${KEY}.${i}`, raw.slice(i * CHUNK, (i + 1) * CHUNK), OPTS);
  await SecureStore.setItemAsync(`${KEY}.n`, String(n), OPTS);
}

export async function listSignIns(): Promise<{ locked: boolean; accounts: PublicAccount[] }> {
  const st = await read();
  return { locked: st.locked, accounts: st.accounts.map(F.publicView) };
}
export async function saveSignIn(draft: AccountDraft) {
  const st = await read();
  if (st.locked) throw new Error('WakeUp can’t open your saved sign-ins on this phone. Remove them and add them again.');
  const old = st.accounts.find((a) => a.id === draft.id);
  if (!old && st.accounts.length >= MAX_ACCOUNTS) throw new Error(`You can save up to ${MAX_ACCOUNTS} accounts.`);
  const a = F.cleanAccount(draft, old);
  if (!old && !a.password) throw new Error('Type the password for this account.');
  await write(old ? st.accounts.map((x) => (x.id === old.id ? a : x)) : [...st.accounts, a]);
}
// '*' removes every account, also when they can't be read any more
export async function forgetSignIn(id: string) {
  if (id === '*') { await clearChunked(); await SecureStore.deleteItemAsync(OLD_KEY, OPTS).catch(() => {}); return; }
  const st = await read(); if (st.locked) return;
  await write(st.accounts.filter((a) => a.id !== id));
}

// The script for a sign-in page in this app, or null when no saved account is set up for it
export async function signInScript(url: string, appId: string): Promise<string | null> {
  if (!/^https:/.test(url)) return null;
  const st = await read(); if (st.locked) return null;
  return F.fillScript(F.matching(st.accounts, appId, url));
}
