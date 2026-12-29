'use strict';
// Deadlines from the learning site (v4 Phase 8d), shared by the desktop app and the phone.
//
// Moodle sites (Ebwise at MMU, and other universities' presets with lms.type 'moodle') give every student a calendar
// link: /calendar/export.php → "All courses", "Recent and next 60 days" → Get calendar URL. WakeUp opens that page
// with the learning site's own sign-in (EXPORT_SCRIPT runs in it), keeps the link it shows as a secret on this
// device, and fetches it on start and every 6 hours. Any other site that has a calendar link works by pasting it.
//
// importFeed() turns the feed's events into tasks:
//   - one task per event, its id worked out from the event's UID, so two devices importing the same feed make the
//     same task (never a duplicate), and importing twice changes nothing;
//   - `lms: { uid, site, t, d, at, gone }` remembers what was imported (t = text, d = due); a task whose text or date
//     you changed, or that you ticked off, is never overwritten;
//   - a task you deleted doesn't come back (`seen` lists every UID already offered);
//   - a deadline that disappears from the feed while it's still ahead is marked gone ("removed on Ebwise"), not deleted;
//   - each is linked to the class whose code appears in its course (CATEGORIES) or its title.
// Older versions drop the `lms` field; the task itself (text, due date, class) syncs as a normal task.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LmsCore = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const MAX_SEEN = 2000;
  // Moodle's export page, run inside the signed-in learning site. Returns what it found:
  //   { state: 'url', url } the link is on the page · 'submitted' it asked Moodle for one (the page reloads)
  //   'login' the site wants you to sign in · 'unknown' not a Moodle export page
  const EXPORT_SCRIPT = `(() => {
    const out = document.querySelector('#calendarexporturl, input[id*="calendarexporturl"]');
    if (out && out.value) return { state: 'url', url: out.value };
    if (document.querySelector('form#login, #login, input[name="username"], a[href*="/auth/oidc/"]') && !document.querySelector('input[name="events[exportevents]"]')) return { state: 'login' };
    const all = document.querySelector('input[name="events[exportevents]"][value="all"]');
    const period = document.querySelector('input[name="period[timeperiod]"][value="recentupcoming"]');
    const go = document.querySelector('input[name="generateurl"], button[name="generateurl"], #id_generateurl');
    if (!all || !go) return { state: 'unknown' };
    all.click(); if (period) period.click();
    go.click();
    return { state: 'submitted' };
  })()`;

  const exportPage = (lmsUrl) => { try { const u = new URL(lmsUrl); return `${u.origin}/calendar/export.php`; } catch { return null; } };
  const isMoodle = (preset) => !!(preset && preset.lms && preset.lms.type === 'moodle');

  // Reject loopback, link-local, and RFC1918 private hosts to prevent SSRF on pasted feed links
  const PRIVATE_HOST = /^(localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[?::1\]?|\[?fe80:.*|\[?f[cd][0-9a-f]{2}:.*)$/i;
  // A pasted or found link → a clean https link, or null. webcal:// is the same thing as https://.
  function cleanFeedUrl(raw) {
    const s = String(raw || '').trim().replace(/^webcal:\/\//i, 'https://');
    try {
      const u = new URL(s);
      const h = u.hostname.toLowerCase();
      if (u.protocol !== 'https:' || u.username || u.password || !h.includes('.')) return null;
      if (PRIVATE_HOST.test(h) || /\.(local|internal|localhost)$/i.test(h)) return null;
      return u.href.slice(0, 2000);
    } catch { return null; }
  }
  // what the person sees of the link: the site, never the secret part
  const feedLabel = (url) => { try { return new URL(url).hostname; } catch { return ''; } };

  // FNV-1a, twice with different seeds: a short stable id from a UID
  const fnv = (s, h) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
  const taskId = (uid) => `l${fnv(String(uid), 2166136261)}${fnv(String(uid), 84696351)}`.slice(0, 40);

  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function classFor(classes, ev) {
    const hay = norm(`${ev.categories} ${ev.summary}`);
    let best = null;
    for (const c of classes || []) {
      const code = norm(c.code);
      if (code.length >= 4 && hay.includes(code) && (!best || code.length > norm(best.code).length)) best = c;
    }
    return best ? best.id : null;
  }
  // Moodle's titles: "Lab 3 is due", "Quiz 2 closes", "Assignment 1 opens" (an opening isn't a deadline)
  const isDeadline = (ev) => !/\s(opens|starts)$/i.test(ev.summary || '');
  const titleOf = (ev) => String(ev.summary || '').replace(/\s+(is due|closes|due)$/i, '').trim().slice(0, 300) || 'Deadline';

  // planner + events → { planner, added, updated, gone, seen }
  function importFeed(planner, events, { site = 'Ebwise', today, seen = [], now = Date.now() } = {}) {
    const tasks = [...(planner.tasks || [])];
    const byId = new Map(tasks.map((t, i) => [t.id, i]));
    const seenSet = new Set(seen);
    const inFeed = new Set();
    let added = 0; let updated = 0; let gone = 0;
    for (const ev of events || []) {
      if (!ev || !ev.uid || !ev.date || !isDeadline(ev)) continue;
      const id = taskId(ev.uid); inFeed.add(id);
      const snap = { uid: String(ev.uid).slice(0, 200), site, t: titleOf(ev), d: ev.date, at: ev.time || null, gone: false };
      const classId = classFor(planner.classes, ev);
      const i = byId.get(id);
      if (i == null) {
        if (seenSet.has(snap.uid)) continue; // you deleted it: it stays deleted
        if (ev.date < today) { seenSet.add(snap.uid); continue; } // already over when first seen
        tasks.push({ id, text: snap.t, done: false, due: snap.d, classId, created: now, doneAt: null, lms: snap });
        byId.set(id, tasks.length - 1); seenSet.add(snap.uid); added++;
        continue;
      }
      seenSet.add(snap.uid);
      const t = tasks[i]; const was = t.lms;
      const untouched = was && !t.done && t.text === was.t && t.due === was.d;
      const next = untouched ? { ...t, text: snap.t, due: snap.d, classId: t.classId || classId, lms: snap } : { ...t, lms: { ...snap, t: was ? was.t : t.text, d: was ? was.d : t.due } };
      if (JSON.stringify(next) !== JSON.stringify(t)) { tasks[i] = next; updated++; }
    }
    // imported deadlines still ahead that the site no longer lists
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      if (t.lms && t.lms.site === site && !t.lms.gone && !inFeed.has(t.id) && !t.done && t.due && t.due >= today) {
        tasks[i] = { ...t, lms: { ...t.lms, gone: true } }; gone++;
      }
    }
    const seenOut = [...seenSet].slice(-MAX_SEEN);
    return { planner: added || updated || gone ? { ...planner, tasks } : planner, added, updated, gone, seen: seenOut };
  }

  // the line under an imported task
  const lmsNote = (t) => (t && t.lms ? (t.lms.gone ? `Removed on ${t.lms.site}` : `From ${t.lms.site}${t.lms.at ? ` · due ${t.lms.at}` : ''}`) : '');
  // when to fetch again: on start, then every 6 hours
  const EVERY = 6 * 3600e3;
  const due = (last, now = Date.now()) => !last || now - last >= EVERY;
  // "Ebwise deadlines: 3 new, 1 changed" (or '' when nothing changed)
  const summary = (r, site) => {
    const parts = [r.added && `${r.added} new`, r.updated && `${r.updated} changed`, r.gone && `${r.gone} removed on ${site}`].filter(Boolean);
    return parts.length ? `${site} deadlines: ${parts.join(', ')}` : '';
  };

  return { EXPORT_SCRIPT, exportPage, isMoodle, cleanFeedUrl, feedLabel, taskId, classFor, titleOf, importFeed, lmsNote, EVERY, due, summary };
}));
