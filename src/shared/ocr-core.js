'use strict';
// Timetable from a screenshot (v4 Phase 8d), shared by both apps. The text recognition runs on the device
// (desktop: tesseract.js, phone: Google ML Kit); this file only turns the words it found into classes. Nothing is
// saved from here: the app shows what was found on a review screen, where each row can be fixed or left out.
//
// Input: words with their boxes, [{ text, x, y, w, h }] (pixels, any scale). Two layouts are understood:
//   list:  one class per line, "Mon 08:00-10:00 TCP1101 Lecture CQAR1004" (a day on its own line covers the lines below)
//   grid:  day names down one side and times along the other (or the other way round), each class's code in its cell
// The preset's `timetable` hints (codePattern, dayNames, typeWords) make it fit a university; without them the generic
// rules run, and the review screen does more of the work.
//
// Output: [{ day (0 = Sunday), start, end, code, kind, venue, section, line }]
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OcrCore = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const DAYS = {
    sun: 0, sunday: 0, ahad: 0, mon: 1, monday: 1, isnin: 1, tue: 2, tues: 2, tuesday: 2, selasa: 2, wed: 3, wednesday: 3, rabu: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4, khamis: 4, fri: 5, friday: 5, jumaat: 5, sat: 6, saturday: 6, sabtu: 6,
  };
  const TYPE_WORDS = { lecture: 'lecture', lec: 'lecture', l: 'lecture', kuliah: 'lecture', tutorial: 'tutorial', tut: 'tutorial', t: 'tutorial', tutoran: 'tutorial', lab: 'lab', laboratory: 'lab', makmal: 'lab', amali: 'lab', practical: 'lab', p: 'lab' };
  const CODE = /\b[A-Z]{2,4}\s?\d{3,4}[A-Z]?\b/;
  const ROOM = /\b(?:[A-Z]{1,5}\d{3,5}[A-Z]?|[A-Z]{2,}\s?\d\.\d{2,3}|DTC\w*|ONLINE|Online|Hall\s?\w*|Dewan\s?\w*|Bilik\s?\w*|Room\s?\w+)\b/;
  const RANGE = /(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?\s*(?:-|–|—|to|hingga)\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap]\.?m\.?)?/i;
  const ONE_TIME = /^(\d{1,2})(?:[:.]?(\d{2}))\s*([ap]\.?m\.?)?$|^(\d{1,2})\s*([ap]\.?m\.?)$/i;
  const pad = (n) => String(n).padStart(2, '0');

  // hints from a preset → the patterns to use
  function rulesFrom(hints = {}) {
    let code = CODE;
    try { if (hints.codePattern && hints.codePattern.length <= 80) code = new RegExp(`\\b(?:${hints.codePattern})\\b`); } catch { /* bad pattern: generic */ }
    const days = { ...DAYS };
    (Array.isArray(hints.dayNames) ? hints.dayNames : []).forEach((n, i) => { if (typeof n === 'string' && n) days[n.toLowerCase().replace(/\.$/, '')] = (i % 7 + 1) % 7; }); // Mon-first, wraps for BM after EN
    const types = { ...TYPE_WORDS };
    for (const [k, v] of Object.entries(hints.typeWords || {})) { const t = String(v).toLowerCase(); types[k.toLowerCase()] = t.startsWith('tut') ? 'tutorial' : t.startsWith('lab') || t.startsWith('prac') ? 'lab' : 'lecture'; }
    return { code, days, types };
  }

  // "8", "00", "pm" → "20:00"; hours 1–7 without am/pm are taken as afternoon (nobody has class at 3 am)
  function hm(h, m, ap, fallbackAp) {
    let H = Number(h); const M = Number(m || 0);
    if (!Number.isFinite(H) || H > 23 || M > 59) return null;
    const a = (ap || fallbackAp || '').toLowerCase();
    if (a.startsWith('p') && H < 12) H += 12;
    if (a.startsWith('a') && H === 12) H = 0;
    if (!a && H >= 1 && H <= 7) H += 12;
    return `${pad(H)}:${pad(M)}`;
  }
  function range(s) {
    const m = RANGE.exec(s); if (!m) return null;
    const end = hm(m[4], m[5], m[6]);
    const start = hm(m[1], m[2], m[3], m[6] && !m[3] && Number(m[1]) <= Number(m[4]) ? m[6] : '');
    return start && end && end > start ? { start, end, index: m.index, length: m[0].length } : null;
  }
  const dayOf = (word, rules) => { const k = String(word).toLowerCase().replace(/[^a-z]/g, ''); return k in rules.days ? rules.days[k] : null; };
  const timeOf = (word) => { const m = ONE_TIME.exec(String(word).trim()); if (!m) return null; return m[4] != null ? hm(m[4], '00', m[5]) : hm(m[1], m[2], m[3]); };

  // the rest of a class's text: its kind, room and section
  function details(text, code, rules) {
    const rest = text.replace(code, ' ');
    let kind = 'lecture'; let section = '';
    for (const w of rest.split(/[\s,/()[\]|-]+/)) {
      const k = rules.types[w.toLowerCase()]; if (k && w.length > 1) { kind = k; break; }
    }
    const sec = /\b(T[CT]\d{1,2}[A-Z]?|[LTP]\d{1,2}[A-Z]?|(?:LEC|TUT|LAB)\s?\d{1,2})\b/i.exec(rest);
    if (sec) {
      section = sec[1].toUpperCase().replace(/\s/g, '');
      if (/^TT/.test(section) || /^T\d|^TUT/.test(section)) kind = kind === 'lecture' ? 'tutorial' : kind;
      if (/^P\d|^LAB/.test(section)) kind = 'lab';
    }
    const room = ROOM.exec(rest.replace(RANGE, ' ').replace(sec ? sec[0] : '\u0000', ' '));
    return { kind, section, venue: room ? room[0].trim() : '' };
  }

  // words → lines (same baseline), each with its words left to right
  function linesOf(words) {
    const ws = words.filter((w) => w && String(w.text || '').trim()).map((w) => ({ ...w, text: String(w.text).trim(), cy: w.y + w.h / 2 })).sort((a, b) => a.cy - b.cy);
    const lines = [];
    for (const w of ws) {
      const l = lines.find((x) => Math.abs(x.cy - w.cy) < Math.max(4, Math.min(x.h, w.h) * 0.6));
      if (l) { l.words.push(w); l.cy = (l.cy * (l.words.length - 1) + w.cy) / l.words.length; } else lines.push({ cy: w.cy, h: w.h, words: [w] });
    }
    for (const l of lines) { l.words.sort((a, b) => a.x - b.x); l.text = l.words.map((w) => w.text).join(' '); }
    return lines.sort((a, b) => a.cy - b.cy);
  }

  function parseList(lines, rules) {
    const out = []; let day = null;
    for (const l of lines) {
      const first = dayOf(l.words[0].text, rules);
      if (first != null) day = first;
      const r = range(l.text); const code = rules.code.exec(l.text);
      if (!r || !code || day == null) continue;
      out.push({ day, start: r.start, end: r.end, code: code[0].replace(/\s/g, ''), ...details(l.text.replace(RANGE, ' '), code[0], rules), line: l.text });
    }
    return out;
  }

  // Grid: find the day labels and the time labels, then put each class code in its row and column
  function parseGrid(words, lines, rules) {
    const dayLabels = words.filter((w) => dayOf(w.text, rules) != null && /^[A-Za-z.]+$/.test(w.text)).map((w) => ({ ...w, day: dayOf(w.text, rules), cx: w.x + w.w / 2, cy: w.y + w.h / 2 }));
    const timeLabels = []; // single times, or a range in one cell ("8:00-9:00" → its start)
    for (const w of words) {
      const t = timeOf(w.text) || (range(w.text) && range(w.text).start);
      if (t) timeLabels.push({ ...w, t, cx: w.x + w.w / 2, cy: w.y + w.h / 2 });
    }
    if (dayLabels.length < 2 || timeLabels.length < 2) return [];
    const spread = (list, k) => Math.max(...list.map((w) => w[k])) - Math.min(...list.map((w) => w[k]));
    // days down the side (they differ in y, share x) or along the top (differ in x)
    const daysDown = spread(dayLabels, 'cy') > spread(dayLabels, 'cx');
    const along = daysDown ? 'cx' : 'cy'; const across = daysDown ? 'cy' : 'cx';
    const times = [...new Map(timeLabels.sort((a, b) => a[along] - b[along]).map((t) => [t.t, t])).values()].sort((a, b) => a[along] - b[along]);
    const days = dayLabels.sort((a, b) => a[across] - b[across]);
    if (times.length < 2) return [];
    const step = (times[times.length - 1][along] - times[0][along]) / (times.length - 1);
    const out = []; const used = new Set();
    // top to bottom, so a room under a class code (CQAR1004 looks like a code too) is taken as that class's room
    for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const m = rules.code.exec(w.text); if (!m || used.has(w)) continue;
      const cx = w.x + w.w / 2; const cy = w.y + w.h / 2; const pos = { cx, cy };
      const d = days.reduce((a, b) => (Math.abs(b[across] - pos[across]) < Math.abs(a[across] - pos[across]) ? b : a));
      // the cell's start: the last time label at or before the word's leading edge
      const lead = daysDown ? w.x : w.y;
      let si = 0; for (let i = 0; i < times.length; i++) if (times[i][along] - step / 2 <= lead) si = i;
      const start = times[si].t;
      const slotMins = si + 1 < times.length ? toMins(times[si + 1].t) - toMins(start) : 60;
      const end = fromMins(toMins(start) + (slotMins > 0 && slotMins <= 180 ? slotMins : 60));
      // the words in the same cell: near the code, below it (days down) or beside it
      // a cell is one time slot wide (days down) or one day column wide (days along the top)
      const colW = daysDown ? step : (days.length > 1 ? (days[days.length - 1].cx - days[0].cx) / (days.length - 1) : step);
      const below = daysDown ? w.h * 4 : Math.min(w.h * 4, step * 0.9);
      const cell = words.filter((o) => o !== w && Math.abs(o.x - w.x) < colW * 0.6 && (o.y + o.h / 2) - cy > -w.h * 0.6 && (o.y + o.h / 2) - cy < below && dayOf(o.text, rules) == null && !timeOf(o.text));
      cell.forEach((o) => used.add(o));
      const text = [w.text, ...cell.map((o) => o.text)].join(' ');
      out.push({ day: d.day, start, end, code: m[0].replace(/\s/g, ''), ...details(text, m[0], rules), line: text });
    }
    return out;
  }
  const toMins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const fromMins = (m) => { const x = Math.min(m, 23 * 60 + 59); return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`; };

  // words (with boxes) or plain text → the classes found, one per meeting, without duplicates
  function parse(input, hints) {
    const rules = rulesFrom(hints || {});
    const words = typeof input === 'string'
      ? input.split(/\r?\n/).flatMap((line, i) => line.split(/\s+/).filter(Boolean).map((t, j) => ({ text: t, x: j * 60, y: i * 20, w: 50, h: 14 })))
      : (Array.isArray(input) ? input : []).filter((w) => w && typeof w.text === 'string' && [w.x, w.y, w.w, w.h].every(Number.isFinite));
    const lines = linesOf(words);
    let found = parseList(lines, rules);
    if (!found.length) found = parseGrid(words, lines, rules);
    const seen = new Set();
    return found.filter((c) => { const k = `${c.code}|${c.day}|${c.start}|${c.kind}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7) || a.start.localeCompare(b.start));
  }

  // The rows you ticked on the review screen → the planner with them added. A class with the same code gets the new
  // meeting (unless it already has one on that day and time); a new code becomes a new class named after its code.
  function addToPlanner(p, rows, newId) {
    const classes = (p.classes || []).map((c) => ({ ...c, sessions: [...c.sessions] }));
    let added = 0;
    for (const r of rows) {
      if (!r || !r.code || r.day == null || !r.start || !r.end || r.end <= r.start) continue;
      let c = classes.find((k) => k.code && k.code.toUpperCase() === r.code.toUpperCase());
      if (!c) { c = { id: newId('k'), code: r.code.toUpperCase(), name: r.name || r.code.toUpperCase(), color: '', icon: '', sessions: [] }; classes.push(c); }
      if (c.sessions.some((s) => s.day === r.day && s.start === r.start)) continue;
      c.sessions.push({ id: newId('s'), kind: r.kind || 'lecture', section: r.section || '', day: r.day, start: r.start, end: r.end, venue: r.venue || '', mode: /online/i.test(r.venue || '') ? 'online' : 'campus', link: '' });
      added++;
    }
    return { planner: { ...p, classes }, added };
  }

  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return { parse, addToPlanner, rulesFrom, range, linesOf, DAY_NAMES };
}));
