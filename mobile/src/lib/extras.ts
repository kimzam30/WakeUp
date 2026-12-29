// v4 Phase 8 on the phone: deadlines from the learning site (8d), feedback with its offline queue and the local
// error log (8e). The calendar link (8b) is in sync.ts; the screens are src/app/{connect-lms,scan,feedback}.tsx.
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { useSyncExternalStore } from 'react';
import { getState, kv, setPlanner } from './store';
import { Cloud, IcsCore, LmsCore, Planner } from './shared';
import { presetOf } from './presets';
import { myReports, sendFeedbackSigned, type Report } from './sync';

// ---- a tiny store for these screens ---------------------------------------------------------------------------------
type LmsState = { connected: boolean; label: string; site: string; last: number; seen: string[]; error: string; busy: boolean };
let lms: LmsState = { connected: false, label: '', site: '', last: 0, seen: [], error: '', busy: false, ...kv.get<Partial<LmsState>>('lms', {}) };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
function setLms(p: Partial<LmsState>) {
  lms = { ...lms, ...p };
  const { busy: _busy, ...keep } = lms; kv.set('lms', keep);
  emit();
}
export const useLms = () => useSyncExternalStore(subscribe, () => lms);

// ---- 8d: deadlines ---------------------------------------------------------------------------------------------------
// the link is a secret: kept in SecureStore (Android Keystore), never synced
const FEED_KEY = 'wakeup.lms.feed';
const siteName = () => presetOf(getState().settings).lms?.name ?? 'your learning site';
export const lmsPreset = () => presetOf(getState().settings);
let running: Promise<void> | null = null;
export function refreshDeadlines({ quiet = true }: { quiet?: boolean } = {}): Promise<void> {
  if (running) return running;
  running = (async () => {
    const url = await SecureStore.getItemAsync(FEED_KEY).catch(() => null);
    if (!url) return;
    setLms({ busy: true });
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
      const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'text/calendar, */*' } }).finally(() => clearTimeout(t));
      const body = await res.text();
      if (!res.ok || !/BEGIN:VCALENDAR/.test(body)) throw new Error(res.status === 403 || res.status === 404 ? 'The link stopped working. Connect again.' : `The site answered ${res.status}.`);
      const site = lms.site || siteName();
      const r = LmsCore.importFeed(getState().planner, IcsCore.parse(body.slice(0, 2e6)), { site, today: Planner.today(), seen: lms.seen });
      if (r.planner !== getState().planner) setPlanner({ tasks: r.planner.tasks });
      setLms({ seen: r.seen, last: Date.now(), error: '', busy: false });
      const msg = LmsCore.summary(r, site);
      if (msg || !quiet) lastSummary = msg || `${site} deadlines are up to date`;
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setLms({ busy: false, error: /^(The link|The site)/.test(m) ? m : 'Couldn’t reach the site. WakeUp tries again later.' });
      noteError(`deadline import failed: ${m}`);
    }
  })().finally(() => { running = null; });
  return running;
}
export let lastSummary = '';
export const takeSummary = () => { const s = lastSummary; lastSummary = ''; return s; };
export async function connectFeed(raw: string, site?: string) {
  const url = LmsCore.cleanFeedUrl(raw);
  if (!url) throw new Error('That isn’t a calendar link. It should start with https:// or webcal://');
  await SecureStore.setItemAsync(FEED_KEY, url, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  setLms({ connected: true, label: LmsCore.feedLabel(url), site: site || siteName(), last: 0, seen: [], error: '' });
  await refreshDeadlines({ quiet: false });
}
export async function disconnectFeed() {
  await SecureStore.deleteItemAsync(FEED_KEY).catch(() => {});
  setLms({ connected: false, label: '', last: 0, error: '' });
}
// on start and when you come back to the app, at most every 6 hours (no timer running in the background)
function deadlinesIfDue() { if (lms.connected && LmsCore.due(lms.last)) refreshDeadlines().catch(() => {}); }

// ---- 8e: the local error log (200 entries, on this phone only; attached to a report only if you choose) ----------------
type LogLine = { at: number; msg: string };
let LOG: LogLine[] = kv.get<LogLine[]>('errlog', []).slice(-200);
let saveTimer: ReturnType<typeof setTimeout> | null = null;
export const redact = (s: string) => s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>').replace(/(token|authtoken|key|code|password)=[^&\s]+/gi, '$1=<hidden>').replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>');
export function noteError(msg: string) {
  LOG = [...LOG, { at: Date.now(), msg: redact(String(msg)).slice(0, 400) }].slice(-200);
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; kv.set('errlog', LOG); }, 2000);
}
export const errorLog = (n = 50) => LOG.slice(-n).map((l) => `${new Date(l.at).toISOString()} ${l.msg}`);
let started = false;
export function startExtras() {
  if (started) return; started = true;
  // uncaught errors and warnings (failed syncs log a warning) go to the log too
  const EU = (globalThis as unknown as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (EU) { const prev = EU.getGlobalHandler(); EU.setGlobalHandler((e, fatal) => { noteError(`${fatal ? 'fatal' : 'uncaught'}: ${e instanceof Error ? `${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}` : String(e)}`); prev(e, fatal); }); }
  for (const k of ['warn', 'error'] as const) {
    const orig = console[k].bind(console);
    console[k] = (...a: unknown[]) => {
      noteError(`${k}: ${a.map((x) => {
        if (x instanceof Error) return x.message;
        if (typeof x === 'string') return x;
        try { return JSON.stringify(x); } catch { return String(x); }
      }).join(' ')}`);
      orig(...a);
    };
  }
  if (lms.connected) SecureStore.getItemAsync(FEED_KEY).then((u) => { if (!u) setLms({ connected: false }); }).catch(() => {});
  setTimeout(() => { deadlinesIfDue(); flushFeedback().catch(() => {}); }, 8000);
  AppState.addEventListener('change', (st) => { if (st === 'active') { deadlinesIfDue(); flushFeedback().catch(() => {}); } });
}

// ---- 8e: feedback ------------------------------------------------------------------------------------------------------
export type FbKind = 'bug' | 'idea' | 'question';
export type FbShot = { base64: string; ext: 'webp' | 'jpg' };
export const appDetails = () => ({
  version: Constants.expoConfig?.version ?? '', app: 'phone', platform: `${Platform.OS} ${Platform.Version}`,
  device: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || 'unknown', university: getState().settings.university, log: errorLog(50),
});
type Queued = { kind: FbKind; message: string; email: string | null; details: unknown; at: number };
let queue: Queued[] = kv.get<Queued[]>('feedback.queue', []).slice(-10);
const saveQueue = () => kv.set('feedback.queue', queue);
const isOffline = (e: unknown) => { const m = e instanceof Error ? e.message : String(e); return m === 'offline' || /network|fetch|timed? ?out|abort/i.test(m); };
const b64ToBytes = (b64: string) => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, ''); const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (chars.indexOf(clean[i]) << 18) | (chars.indexOf(clean[i + 1]) << 12) | ((chars.indexOf(clean[i + 2]) & 63) << 6) | (chars.indexOf(clean[i + 3]) & 63);
    if (o < out.length) out[o++] = (n >> 16) & 255; if (o < out.length) out[o++] = (n >> 8) & 255; if (o < out.length) out[o++] = n & 255;
  }
  return out;
};
async function deliver(item: Queued, shot: FbShot | null) {
  const row = { kind: item.kind, message: item.message, details: item.details, email: item.email };
  if (getState().sync.signedIn) {
    const bytes = shot ? b64ToBytes(shot.base64) : null;
    return sendFeedbackSigned(row, shot && bytes ? { ext: shot.ext, type: shot.ext === 'webp' ? 'image/webp' : 'image/jpeg', bytes: bytes.buffer as ArrayBuffer } : null);
  }
  const res = await fetch(`${Cloud.url}/functions/v1/wakeup-feedback`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: Cloud.key },
    body: JSON.stringify({ ...row, shot: shot ? `data:image/${shot.ext === 'webp' ? 'webp' : 'jpeg'};base64,${shot.base64}` : null }),
  });
  const out = await res.json().catch(() => ({} as { error?: string }));
  if (!res.ok) throw new Error(res.status >= 500 ? 'offline' : out.error || 'It didn’t go through.');
}
export async function flushFeedback() {
  while (queue.length) {
    try { await deliver(queue[0], null); queue = queue.slice(1); saveQueue(); } catch (e) { if (!isOffline(e)) { queue = queue.slice(1); saveQueue(); } break; }
  }
}
// → 'sent' | 'queued' (offline: it goes when you're back); throws with words for the person
export async function sendFeedback(f: { kind: FbKind; message: string; email: string; includeDetails: boolean; shot: FbShot | null }): Promise<'sent' | 'queued'> {
  const message = f.message.trim().slice(0, 4000);
  if (!message) throw new Error('Say what happened first.');
  const email = /^[^@\s]+@[^@\s]+$/.test(f.email.trim()) ? f.email.trim().slice(0, 254) : null;
  const item: Queued = { kind: f.kind, message, email, details: f.includeDetails ? appDetails() : { version: Constants.expoConfig?.version ?? '', app: 'phone' }, at: Date.now() };
  try { await deliver(item, f.shot); flushFeedback().catch(() => {}); return 'sent'; } catch (e) {
    if (isOffline(e)) { queue = [...queue, item].slice(-10); saveQueue(); return 'queued'; }
    throw e instanceof Error ? e : new Error(String(e));
  }
}
let reports: { list: Report[] | null; at: number } = { list: kv.get<Report[] | null>('feedback.reports', null), at: 0 };
export async function loadReports(force = false) {
  if (!force && Date.now() - reports.at < 60e3) return reports.list;
  const list = await myReports();
  reports = { list, at: Date.now() }; if (list) kv.set('feedback.reports', list); emit();
  return list;
}
export const useReports = () => useSyncExternalStore(subscribe, () => reports.list);
// "Fixed: the bug you reported", once this version has the fix
const newer = (a: string, b: string) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
export const fixedForYou = (list: Report[] | null) => (list || []).filter((r) => r.status === 'fixed' && r.fixed_in && !newer(r.fixed_in, Constants.expoConfig?.version ?? '0.0.0'));
