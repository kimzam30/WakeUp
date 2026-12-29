// Links that open the app from outside. The Google sign-in reply (wakeup://auth-callback?code=…) is read by the
// sign-in code itself (sync.ts); the browser also hands it to the app as an ordinary link, which must not turn
// into a page ("Unmatched route"). Ignore it, or start on Today if it's what launched the app.
// wakeup://join?url=… is a widget's Join button: open the meeting the same way the app's own Join does (lib/open.ts).
import { openJoin } from '../lib/open';

const ALLOWED = new Set(['/', '/timetable', '/tasks', '/apps', '/settings', '/focus', '/search']);

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (/^(?:wakeup:\/\/|\/)?auth-callback(?:[?#]|$)/.test(path)) return initial ? '/' : null;
  const join = /^(?:wakeup:\/\/|\/)?join\?(.*)$/.exec(path);
  if (join) {
    const url = new URLSearchParams(join[1]).get('url');
    if (url && /^https:\/\//i.test(url)) setTimeout(() => { openJoin(url).catch(() => {}); }, initial ? 600 : 0); // after the app has mounted
    return initial ? '/' : null;
  }
  const clean = path.replace(/^wakeup:\/\//i, '/').split(/[?#]/)[0] || '/';
  return ALLOWED.has(clean) ? clean : '/';
}
