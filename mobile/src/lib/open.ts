// Links WakeUp opens for a class: Join (the class page, a reminder and its Join button) and the Ebwise course.
// Teams meeting links (2.11.0 device test, 2026-11-20): an https://teams.microsoft.com link goes to Android's chooser,
// because Teams isn't the verified handler for its own domain; the Tab S9 picked Samsung Internet, which Teams turns
// away. The msteams: form of the same link (what Teams' own web launcher opens) goes straight to the Teams app.
// Without the Teams app it opens in WakeUp's Teams pane; without that, in the browser.
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { allApps, getState, newTab, openApp } from './store';

const TEAMS_HOST = /(^|\.)(teams\.microsoft\.com|teams\.cloud\.microsoft|teams\.live\.com)$/;
const MAX_EXTRA_TABS = 4; // an app's own page plus four tabs (MAX_TABS in lib/store.ts)
const parse = (url: string) => { try { return new URL(url); } catch { return null; } };

// Opens `url` in WakeUp's own app `id` (a tab of it, reused if one shows that page) and goes to Apps.
// false: that app is off, the link isn't on its site, or it already has its five pages.
export function openInApp(id: string, url: string, sameSite: (u: URL, app: URL) => boolean = (u, a) => u.host === a.host): boolean {
  const s = getState();
  const app = allApps(s.settings).find((a) => a.id === id);
  const u = parse(url); const home = app ? parse(app.url) : null;
  if (!u || !home || !sameSite(u, home)) return false;
  const tabs = s.tabs[id] ?? [];
  const tab = tabs.find((t) => t.url === url);
  if (tab) openApp(tab.id);
  else if (tabs.length < MAX_EXTRA_TABS) newTab(id, url);
  else return false;
  router.navigate('/apps');
  return true;
}

// The msteams: form of a teams.microsoft.com link, or null for any other link
export function teamsAppLink(url: string): string | null {
  const u = parse(url);
  if (!u || u.protocol !== 'https:' || !/(^|\.)teams\.microsoft\.com$/.test(u.hostname) || u.pathname === '/') return null;
  return `msteams:${u.pathname}${u.search}${u.hash}`;
}

// Join a class: Teams links in the Teams app, else WakeUp's Teams pane; any other link in the app Android picks.
// Rejects only when nothing could open it.
export async function openJoin(url: string): Promise<void> {
  const u = parse(url);
  if (u && TEAMS_HOST.test(u.hostname)) {
    const app = teamsAppLink(url);
    // Android starts the app without WakeUp having to see it installed; with no Teams app this throws
    if (app) { try { await Linking.openURL(app); return; } catch { /* no Teams app */ } }
    if (openInApp('teams', url, (x, home) => TEAMS_HOST.test(x.hostname) && TEAMS_HOST.test(home.hostname))) return;
  }
  await Linking.openURL(url);
}
