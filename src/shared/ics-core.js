'use strict';
// iCalendar (.ics) for WakeUp (v4 Phase 8b, 8d). Shared by the desktop app, the Android app and the `wakeup-ics`
// Edge Function (which bundles a copy: supabase/functions/wakeup-ics/). No dependencies but planner-core.
//
// build(planner, opts) → the timetable as a calendar file: one event per class meeting that actually takes place
// (cancelled and moved-away meetings are left out, moves and replacements are on their new day), plus exams, events
// and, if asked, tasks with a due date. One event per meeting rather than a weekly RRULE, so breaks, moves and
// online days come out exactly as the app shows them. Times are wall-clock times in the user's time zone (TZID).
//
// parse(text) → the VEVENTs of a calendar file (a learning site's deadline feed): { uid, summary, description,
// categories, url, date, time, allDay }, with UTC times turned into the device's local date and time.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../ui/planner-core.js'));
  else root.IcsCore = factory(root.Planner);
}(typeof self !== 'undefined' ? self : this, (Planner) => {
  const MAX_DAYS = 400;
  const esc = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);
  // lines are folded at 75 octets (RFC 5545 3.1); counted in UTF-8 bytes, never splitting a character
  function fold(line) {
    const out = []; let cur = ''; let bytes = 0;
    for (const ch of line) {
      const cp = ch.codePointAt(0);
      const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
      cur += ch; bytes += n;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  const safeUrl = (v) => { const s = String(v ?? '').replace(/[\r\n\u0000-\u001f\u007f]/g, '').trim(); return /^https?:\/\//i.test(s) ? s : ''; };
  const day = (d) => d.replace(/-/g, '');
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const local = (d, hm) => `${day(d)}T${hm.replace(':', '')}00`;
  const uidPart = (s) => String(s).replace(/[^A-Za-z0-9@.-]/g, '');
  const KIND = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };

  function event(lines, { uid, summary, date, start, end, location, description, url, tz, now, allDay }) {
    lines.push('BEGIN:VEVENT', `UID:${uidPart(uid)}@wakeup`, `DTSTAMP:${stamp(now)}`);
    if (allDay) lines.push(`DTSTART;VALUE=DATE:${day(date)}`, `DTEND;VALUE=DATE:${day(Planner.addDays(date, 1))}`);
    else {
      const z = tz ? `;TZID=${tz}` : '';
      lines.push(`DTSTART${z}:${local(date, start)}`, `DTEND${z}:${local(date, end && end > start ? end : addHour(start))}`);
    }
    lines.push(`SUMMARY:${esc(summary)}`);
    if (location) lines.push(`LOCATION:${esc(location)}`);
    if (description) lines.push(`DESCRIPTION:${esc(description)}`);
    const cleanUrl = url ? safeUrl(url) : '';
    if (cleanUrl) lines.push(`URL:${cleanUrl}`);
    lines.push('END:VEVENT');
  }
  const addHour = (hm) => { const m = Math.min(Planner.mins(hm) + 60, 23 * 60 + 59); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

  // the days to cover: the semester, or (no dates set) 2 weeks back to 16 weeks ahead
  function range(p, today) {
    const sem = p.semester || {};
    let from = sem.start || Planner.addDays(today, -14);
    const to = sem.end || Planner.addDays(today, 16 * 7);
    if (Planner.daysBetween(from, to) > MAX_DAYS) from = Planner.addDays(to, -MAX_DAYS);
    return { from, to };
  }

  function build(p, { tz = '', name = 'WakeUp timetable', tasks = false, today = Planner.today(), now = Date.now() } = {}) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WakeUp//Timetable//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc(name)}`, 'X-PUBLISHED-TTL:PT6H', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H'];
    if (tz) lines.push(`X-WR-TIMEZONE:${tz}`);
    const { from, to } = range(p, today);
    for (let d = from, n = 0; d <= to && n <= MAX_DAYS; d = Planner.addDays(d, 1), n++) {
      for (const o of Planner.occurrencesOn(d, p)) {
        if (!o.live) continue;
        const what = [o.cls.code, o.cls.name !== o.cls.code ? o.cls.name : ''].filter(Boolean).join(' ');
        const kind = KIND[o.kind] || '';
        const notes = Planner.notesLine(o.notes);
        const extra = o.status === 'replacement' ? 'Replacement class' : o.status === 'moved-in' ? `Moved from ${o.fromDate}` : o.status === 'online' ? 'Online today' : '';
        event(lines, {
          uid: o.key, tz, now, date: d, start: o.start, end: o.end,
          summary: `${notes && /^(Quiz|Test)/.test(notes) ? `${notes.split(' · ')[0].split(':')[0]}: ` : ''}${what}${kind ? ` (${kind}${o.section ? ` ${o.section}` : ''})` : ''}`,
          location: o.mode === 'online' ? 'Online' : o.venue,
          description: [extra, notes, o.link].filter(Boolean).join('\n'),
          url: o.mode === 'online' && o.link ? o.link : '',
        });
      }
    }
    const classes = Object.fromEntries((p.classes || []).map((c) => [c.id, c]));
    for (const t of p.tasks || []) {
      if (!t.due || (!t.exam && !t.event && (!tasks || t.done))) continue;
      const c = classes[t.classId];
      const label = t.exam ? 'Exam: ' : t.event ? '' : 'Due: ';
      event(lines, {
        uid: `t${t.id}`, tz, now, date: t.due, start: t.at, end: t.end, allDay: !t.at,
        summary: `${label}${t.text}${c && !t.text.includes(c.code) && c.code ? ` (${c.code})` : ''}`,
        location: t.venue || '',
      });
    }
    lines.push('END:VCALENDAR');
    return `${lines.map(fold).join('\r\n')}\r\n`;
  }

  // ---- reading a feed ------------------------------------------------------------------------------------------
  const unesc = (v) => String(v).replace(/\\([nN])/g, '\n').replace(/\\([\\,;:])/g, '$1');
  const pad = (n) => String(n).padStart(2, '0');
  // "20251001T235900Z" / "20251001T235900" / "20251001" → { date, time, allDay }
  function when(value, params) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(String(value).trim());
    if (!m) return null;
    const [, y, mo, d, h, mi, , z] = m;
    if (h == null || /VALUE=DATE(?!-)/i.test(params)) return { date: `${y}-${mo}-${d}`, time: null, allDay: true };
    if (z) { const t = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi)); return { date: Planner.ymd(t), time: `${pad(t.getHours())}:${pad(t.getMinutes())}`, allDay: false }; }
    return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}`, allDay: false }; // floating or TZID: taken as local
  }

  function parse(text) {
    const raw = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const out = []; let ev = null;
    for (const line of raw) {
      if (/^BEGIN:VEVENT$/i.test(line)) { ev = {}; continue; }
      if (/^END:VEVENT$/i.test(line)) {
        if (ev && ev.uid && ev.start) {
          out.push({ uid: ev.uid, summary: ev.summary || '', description: ev.description || '', categories: ev.categories || '', url: ev.url || '', ...ev.start });
        }
        ev = null; continue;
      }
      if (!ev) continue;
      const i = line.indexOf(':'); if (i < 0) continue;
      const head = line.slice(0, i); const value = line.slice(i + 1);
      const [nameRaw, ...ps] = head.split(';'); const name = nameRaw.toUpperCase(); const params = ps.join(';');
      if (name === 'UID') ev.uid = value.trim().slice(0, 200);
      else if (name === 'SUMMARY') ev.summary = unesc(value).trim().slice(0, 300);
      else if (name === 'DESCRIPTION') ev.description = unesc(value).trim().slice(0, 2000);
      else if (name === 'CATEGORIES') ev.categories = unesc(value).trim().slice(0, 200);
      else if (name === 'URL') ev.url = value.trim();
      else if (name === 'DTSTART') ev.start = when(value, params);
    }
    return out;
  }

  return { build, parse, fold, esc };
}));
