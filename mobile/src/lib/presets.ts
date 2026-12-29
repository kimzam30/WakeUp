// University presets on the phone (v4 Phase 7). The rules and MMU's preset are shared with the desktop
// (src/shared/presets.js); more universities come from the cloud once Kim approves them.
/* eslint-disable @typescript-eslint/no-require-imports */
import { useEffect, useState } from 'react';
import { Cloud } from './shared';
import type { Settings, WebApp } from './types';

export type SignInRule = { page: string; click: string; docs?: string | null };
export type Preset = {
  id: string; name: string; short: string; country: string; hosts: string[];
  lms: { name: string; url: string; color: string; type?: 'moodle'; signIn?: SignInRule } | null;
  apps: { name: string; url: string; color: string }[]; microsoft: boolean; suite?: 'microsoft' | 'google' | 'custom'; defaultApps?: string[]; term: string;
  timetable?: import('./shared').OcrHints; // hints for reading a timetable screenshot (v4, 8d)
};
export type CatalogApp = { name: string; url: string; color: string; cat: 'suite' | 'study' | 'ai'; ai?: boolean; mic?: boolean };
export const P: {
  MMU: Preset; OTHER: string; BUILT_IN: Preset[]; DEFAULT_ID: string;
  GOOGLE_APPS: WebApp[]; STUDENT_CATALOG: CatalogApp[];
  cleanPreset: (raw: unknown) => Preset | null;
  presetFor: (id?: string, saved?: unknown) => Preset;
  cleanChoice: (id?: unknown, saved?: unknown) => { university: string; universityPreset: Preset | null };
  fetchPresets: (f: typeof fetch, cfg: { url: string; key: string }) => Promise<Preset[]>;
  submission: (d: { name: string; lmsName?: string; lmsUrl?: string; apps?: { name: string; url: string }[]; note?: string }) => { name: string; data: unknown; note: string | null };
} = require('../../../src/shared/presets.js');

export const presetOf = (s: Settings) => P.presetFor(s.university, s.universityPreset);

// The university's apps on this phone: its learning site runs as 'ebwise' (whatever it's called), the rest as uni-1…
export function uniApps(p: Preset): WebApp[] {
  return [
    ...(p.lms ? [{ id: 'ebwise', name: p.lms.name, url: p.lms.url, color: p.lms.color }] : []),
    ...p.apps.map((a, i) => ({ id: `uni-${i + 1}`, name: a.name, url: a.url, color: a.color })),
  ];
}
export const lmsName = (s: Settings) => presetOf(s).lms?.name ?? 'your learning site';

// The approved universities, fetched once per run of the app
let cache: { list: Preset[]; at: number } | null = null;
export function usePresets() {
  const [st, setSt] = useState<{ list: Preset[]; loading: boolean; error: string }>(() => ({ list: cache?.list ?? [], loading: !cache, error: '' }));
  useEffect(() => {
    if (cache && Date.now() - cache.at < 3600e3) return;
    let live = true;
    P.fetchPresets(fetch, Cloud).then((list) => { cache = { list, at: Date.now() }; if (live) setSt({ list, loading: false, error: '' }); })
      .catch(() => { if (live) setSt((x) => ({ ...x, loading: false, error: 'Couldn’t load more universities. Check your connection.' })); });
    return () => { live = false; };
  }, []);
  const builtInUnis = P.BUILT_IN.filter((b) => b.id !== P.OTHER);
  const seen = new Set(builtInUnis.map((b) => b.id));
  const all = [...builtInUnis, ...st.list.filter((c) => !seen.has(c.id)), ...P.BUILT_IN.filter((b) => b.id === P.OTHER)];
  return { ...st, all };
}
export const presetLabel = (p: Preset) => (p.short && p.short !== p.name ? `${p.name} (${p.short})` : p.name);
