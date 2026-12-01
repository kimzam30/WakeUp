'use strict';
// Attendance (v4 Phase 8a), shared by both apps. All worked out from the planner on the device, no network.
//
// A mark is a class change of type 'attendance' on one meeting: { type, classId, ref, date, status } where `ref` is
// the meeting's session id (or the replacement / move that made it) and status is present | late | absent | excused.
// Its id comes from the meeting, so marking the same class on two devices updates one row instead of adding two.
// No mark = "Not marked", which never counts against you. Older versions of WakeUp drop the unknown change type when
// they clean the planner, and never had it in their own copy, so they never delete it (test/attendance-core.test.js).
//
// Per class, optional (only stored when changed): attendance: { rule: 50–100 (%), late: counts as there, ask: notify }
//
//   counted = the semester's meetings − cancelled − moved away − excused
//   allowed = floor(counted × (100 − rule) / 100)
//   missed  = Missed (+ Late when late doesn't count)
//   left    = allowed − missed        → "You can miss N more"
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./planner-core.js'));
  else root.Attendance = factory(root.Planner);
}(typeof self !== 'undefined' ? self : this, (Planner) => {
  const STATUSES = ['present', 'late', 'absent', 'excused'];
  const WORD = { present: 'There', late: 'Late', absent: 'Missed', excused: 'Excused', none: 'Not marked' };
  const DEFAULTS = { rule: 80, late: true, ask: true };
  const MAX_DAYS = 200; // a semester is about 14 weeks; this caps the walk if the dates are odd

  // a class's settings, with the defaults filled in
  const settingsOf = (cls) => {
    const a = cls && cls.attendance && typeof cls.attendance === 'object' ? cls.attendance : {};
    const rule = Number.isFinite(Number(a.rule)) ? Math.min(100, Math.max(50, Math.round(Number(a.rule) / 5) * 5)) : DEFAULTS.rule;
    return { rule, late: a.late !== false, ask: a.ask !== false };
  };
  // only what differs from the defaults, so an untouched class keeps its shape (and doesn't re-sync)
  const cleanSettings = (raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const s = settingsOf({ attendance: raw }); const out = {};
    if (s.rule !== DEFAULTS.rule) out.rule = s.rule;
    if (!s.late) out.late = false;
    if (!s.ask) out.ask = false;
    return Object.keys(out).length ? out : null;
  };

  // the mark's id: one per meeting
  const markId = (ref, date) => `a${String(ref).replace(/[^a-z0-9]/g, '').slice(0, 24)}${String(date).replace(/-/g, '')}`;
  const marksOf = (p) => (p.changes || []).filter((x) => x.type === 'attendance');
  const markFor = (p, ref, date) => (p.changes || []).find((x) => x.type === 'attendance' && x.ref === ref && x.date === date) || null;
  const isOver = (o, now) => Planner.at(o.date, o.end) <= now;

  // The planner with this meeting marked (status null = take the mark away)
  function setMark(p, o, status) {
    const id = markId(o.ref, o.date);
    const rest = (p.changes || []).filter((x) => !(x.type === 'attendance' && (x.id === id || (x.ref === o.ref && x.date === o.date))));
    if (!status) return { ...p, changes: rest };
    if (!STATUSES.includes(status)) throw new Error(`unknown attendance status ${status}`);
    return { ...p, changes: [...rest, { id, type: 'attendance', classId: o.classId, ref: o.ref, date: o.date, status, sessionId: null }] };
  }

  // Every meeting of one class this semester, in date order, with its mark. Needs the semester's dates; without
  // them it looks back 10 weeks and ahead 4, and `total` is null (the app can't know how many there will be).
  function meetings(p, classId, today = Planner.today()) {
    const sem = p.semester || {};
    const from = sem.start || Planner.addDays(today, -70);
    const to = sem.end || Planner.addDays(today, 28);
    const out = [];
    for (let d = from, n = 0; d <= to && n < MAX_DAYS; d = Planner.addDays(d, 1), n++) {
      for (const o of Planner.occurrencesOn(d, p)) {
        if (o.classId !== classId) continue;
        const m = markFor(p, o.ref, o.date);
        out.push({ key: o.key, ref: o.ref, date: o.date, start: o.start, end: o.end, kind: o.kind, classId, status: o.status, live: o.live, mark: m ? m.status : null, o });
      }
    }
    return out;
  }

  // The numbers for one class
  function stats(p, classId, today = Planner.today(), now = Date.now()) {
    const cls = (p.classes || []).find((c) => c.id === classId);
    const set = settingsOf(cls);
    const list = meetings(p, classId, today);
    const live = list.filter((m) => m.live);
    const counted = live.filter((m) => m.mark !== 'excused');
    const missedOf = (m) => m.mark === 'absent' || (m.mark === 'late' && !set.late);
    const thereOf = (m) => m.mark === 'present' || (m.mark === 'late' && set.late);
    const missed = counted.filter(missedOf).length;
    const there = counted.filter(thereOf).length;
    const past = live.filter((m) => isOver(m.o, now));
    const hasDates = !!(p.semester && p.semester.start && p.semester.end);
    const total = hasDates ? counted.length : null;
    const allowed = total == null ? null : Math.floor(total * (100 - set.rule) / 100);
    const left = allowed == null ? null : allowed - missed;
    return {
      rule: set.rule, late: set.late, ask: set.ask, total, allowed, missed, there, marked: there + missed, left,
      pct: there + missed ? Math.round((there / (there + missed)) * 100) : null,
      unmarked: past.filter((m) => !m.mark).length, lateCount: live.filter((m) => m.mark === 'late').length,
      excused: live.filter((m) => m.mark === 'excused').length, cancelled: list.filter((m) => !m.live).length,
      list, past,
      tone: left == null ? '' : left < 0 ? 'bad' : left === 0 ? 'warn' : '',
    };
  }

  // "You can miss 2 more classes" — the line that matters most
  function headline(s) {
    if (s.left == null) return s.marked ? `${s.pct}% there` : 'Nothing marked yet'; // no semester dates: the share only
    if (s.left < 0) return `You’re below ${s.rule}%`;
    if (s.left === 0) return 'Don’t miss any more classes';
    return `You can miss ${s.left} more class${s.left === 1 ? '' : 'es'}`;
  }
  function detail(s) {
    const parts = [];
    if (s.pct != null) parts.push(`${s.there} of ${s.marked} · ${s.pct}%`);
    else parts.push('Nothing marked yet');
    parts.push(s.total == null ? `rule ${s.rule}% · set the semester dates to see what you can miss` : `rule ${s.rule}% of ${s.total}`);
    return parts.join(' · ');
  }

  // Meetings that ended today (by `now`), aren't marked, and whose class asks: the "Were you there?" cards
  function toAsk(p, today = Planner.today(), now = Date.now()) {
    const out = [];
    for (const o of Planner.occurrencesOn(today, p)) {
      if (!o.live || !isOver(o, now) || !settingsOf(o.cls).ask || markFor(p, o.ref, o.date)) continue;
      out.push(o);
    }
    return out;
  }
  // Classes at or below their limit: the Today warning cards (amber at 0 left, red below the rule)
  function warnings(p, today = Planner.today(), now = Date.now()) {
    const out = [];
    for (const c of p.classes || []) {
      const s = stats(p, c.id, today, now);
      if (s.left != null && s.left <= 0 && s.missed) out.push({ cls: c, s }); // only once you've missed one: a 100% rule doesn't warn all term
    }
    return out.sort((a, b) => a.s.left - b.s.left);
  }

  return { STATUSES, WORD, DEFAULTS, settingsOf, cleanSettings, markId, marksOf, markFor, setMark, meetings, stats, headline, detail, toAsk, warnings, isOver };
}));
