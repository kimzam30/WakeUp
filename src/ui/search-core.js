'use strict';
// Global search (v4 Phase 8c), shared by both apps. Everything runs on the device: a small index is built from the
// planner whenever it changes (classes, their notes, tasks, exams, events and notes on a class meeting), plus any
// extra items the app adds (desktop: apps, files and actions). Nothing is stored.
//
// Scoring, best first: the field starts with what you typed → a word in it starts with it → it's somewhere inside →
// the letters appear in order (fuzzy, 3+ letters). Every word you type has to match something. Titles count more
// than the small print.
//
// Date words work too, through the quick-add parser: "tomorrow", "fri", "next week", "25/11", "in 3 days", plus
// "week 7" (the semester's week 7). They add a Dates group with that day's classes, tasks, exams and events.
//
// Loaded as a plain script by the desktop page (needs Planner and QuickAdd first) and with require() elsewhere.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./planner-core.js'), require('./quickadd-core.js'));
  else root.Search = factory(root.Planner, root.QuickAdd);
}(typeof self !== 'undefined' ? self : this, (Planner, QuickAdd) => {
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const GROUPS = [['dates', 'Dates'], ['classes', 'Classes'], ['tasks', 'Tasks'], ['notes', 'Notes']];
  const KIND_GROUP = { class: 'classes', task: 'tasks', exam: 'tasks', event: 'tasks', note: 'notes', classnote: 'notes', meeting: 'dates' };
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayLabel = (d) => { const p = Planner.parse(d); return `${DAY[p.getDay()]} ${p.getDate()} ${MON[p.getMonth()]}`; };

  // fields: [[text, weight]]; weight 3 = the title, 2 = a code or tag, 1 = the small print
  const item = (o, fields) => ({ ...o, fields: fields.filter(([t]) => t).map(([t, w]) => [fold(t), w]) });

  // The index: one entry per thing you can find. Built again whenever the planner changes (it's small and quick).
  function build(planner) {
    const p = planner || {}; const out = [];
    const byId = new Map((p.classes || []).map((c) => [c.id, c]));
    for (const c of p.classes || []) {
      const venues = [...new Set((c.sessions || []).map((s) => s.venue).filter(Boolean))];
      out.push(item({ kind: 'class', id: c.id, classId: c.id, title: c.name, sub: [c.code, ...venues].filter(Boolean).join(' · '), color: c.color },
        [[c.name, 3], [c.code, 3], [venues.join(' '), 1], [(c.sessions || []).map((s) => s.section).join(' '), 1]]));
      if (c.notes) {
        out.push(item({ kind: 'classnote', id: `notes:${c.id}`, classId: c.id, title: `Notes · ${c.code || c.name}`, sub: c.notes.replace(/\s+/g, ' ').slice(0, 90), color: c.color, text: c.notes },
          [[c.notes, 1], [c.code, 2], [c.name, 1]]));
      }
    }
    for (const t of p.tasks || []) {
      const c = t.classId ? byId.get(t.classId) : null;
      const kind = t.exam ? 'exam' : t.event ? 'event' : 'task';
      out.push(item({ kind, id: t.id, classId: t.classId || null, title: t.text, date: t.due || null, done: !!t.done, at: t.at || null,
        sub: [kind === 'exam' ? 'Exam' : kind === 'event' ? 'Event' : t.done ? 'Done' : '', c?.code || c?.name, t.venue].filter(Boolean).join(' · '), color: c?.color },
        [[t.text, 3], [c?.code, 2], [c?.name, 1], [t.venue, 1], [kind === 'exam' ? 'exam test' : kind === 'event' ? 'event' : '', 1]]));
    }
    for (const n of p.changes || []) {
      if (n.type !== 'note') continue;
      const c = byId.get(n.classId); const tag = Planner.NOTE_TAGS?.[n.tag]?.[0] || '';
      out.push(item({ kind: 'note', id: n.id, classId: n.classId, title: Planner.noteText ? Planner.noteText(n) : n.note || tag, date: n.date,
        sub: [c?.code || c?.name, dayLabel(n.date)].filter(Boolean).join(' · '), color: c?.color },
        [[n.note, 3], [tag, 2], [c?.code, 2], [c?.name, 1]]));
    }
    return out;
  }

  // how well one typed word matches one field (0 = not at all)
  function wordScore(w, f) {
    const i = f.indexOf(w);
    if (i === 0) return 10;
    if (i > 0) {
      // a word inside starts with it?
      let j = i;
      while (j >= 0) { if (j === 0 || /[^a-z0-9]/.test(f[j - 1])) return 7; j = f.indexOf(w, j + 1); }
      return 4;
    }
    if (w.length < 3) return 0;
    // the letters in order, close together
    let at = f.indexOf(w[0]); if (at < 0) return 0;
    const from = at;
    for (let k = 1; k < w.length; k++) { at = f.indexOf(w[k], at + 1); if (at < 0) return 0; }
    return at - from < w.length * 3 ? 1 : 0;
  }
  function score(it, words) {
    let total = 0;
    for (const w of words) {
      let best = 0;
      for (const [f, weight] of it.fields) best = Math.max(best, wordScore(w, f) * weight);
      if (!best) return 0;
      total += best;
    }
    if (it.fields[0] && it.fields[0][0] === words.join(' ')) total += 20; // typed the whole title
    if (it.done) total -= 3;
    return total;
  }

  // the day a query names, if it names one: { date, label, rest } (rest = what's left to search for on that day)
  function dateOf(q, opts) {
    const today = opts.today || Planner.today();
    const wk = /^\s*(?:week|wk|minggu)\s*(\d{1,2})\s*$/i.exec(q);
    if (wk && opts.semester?.start && Planner.weekOf) {
      const n = Number(wk[1]); let d = opts.semester.start; const end = opts.semester.end || Planner.addDays(d, 140);
      for (let i = 0; i < 200 && d <= end; i++, d = Planner.addDays(d, 1)) {
        const w = Planner.weekOf(d, opts.semester, opts.weekStart); if (w && w.week === n) return { date: d, label: `Week ${n} · ${dayLabel(d)}`, rest: '', week: n };
      }
      return null;
    }
    if (!QuickAdd) return null;
    const r = QuickAdd.parse(q, { today, weekStart: opts.weekStart });
    const due = r.found.find((f) => f.kind === 'due');
    if (!r.due || !due) return null;
    const left = fold(r.text).trim();
    const pure = left === fold(q).trim(); // the parser gives the whole input back when nothing else is left
    return { date: r.due, label: `${due.label === dayLabel(r.due) ? '' : `${due.label} · `}${dayLabel(r.due)}`, rest: pure ? '' : left };
  }

  // What's on a day: class meetings, then exams, events and tasks due.
  function onDay(date, planner, index) {
    const out = [];
    for (const o of (Planner.occurrencesOn ? Planner.occurrencesOn(date, planner) : [])) {
      if (o.status === 'cancelled' || o.status === 'moved') continue;
      out.push({ kind: 'meeting', id: `${o.key}@${date}`, classId: o.cls.id, title: o.cls.name, date, at: o.start,
        sub: [`${o.start}–${o.end}`, o.mode === 'online' ? 'Online' : o.venue].filter(Boolean).join(' · '), color: o.cls.color, key: o.key });
    }
    for (const it of index) if (it.date === date && (it.kind === 'exam' || it.kind === 'event' || it.kind === 'task')) out.push(it);
    return out.sort((a, b) => (a.at || '99').localeCompare(b.at || '99'));
  }

  // → { date: {date, label} | null, groups: [{ key, label, items }] }. Extra items may name their own `group` and
  // `groupLabel` (desktop: 'apps' / 'Apps', 'actions' / 'Actions'); those groups come after the planner's.
  function search(index, query, opts = {}) {
    const q = String(query || '').trim();
    const limit = opts.limit || 6;
    const words = fold(q).split(/[\s,]+/).filter(Boolean);
    const all = opts.extra ? index.concat(opts.extra.map((e) => (e.fields ? e : item(e, [[e.title, 3], [e.sub, 1], [e.keywords, 1]])))) : index;
    if (!words.length) return { date: null, groups: [] };
    const scored = all.map((it) => ({ it, s: score(it, words) })).filter((x) => x.s > 0);
    const today = opts.today || Planner.today();
    // ties: things coming up soon first, then things not done
    scored.sort((a, b) => b.s - a.s || near(a.it, today) - near(b.it, today));
    const groups = new Map();
    const day = opts.planner ? dateOf(q, { ...opts, today }) : null;
    if (day) {
      const restWords = day.rest ? day.rest.split(/\s+/).filter(Boolean) : [];
      const list = onDay(day.date, opts.planner, index).filter((it) => !restWords.length || score(it.fields ? it : item(it, [[it.title, 3], [it.sub, 1]]), restWords) > 0);
      groups.set('dates', { key: 'dates', label: 'Dates', items: [{ kind: 'day', id: `day:${day.date}`, title: day.label, sub: list.length ? `${list.length} thing${list.length === 1 ? '' : 's'} on this day` : 'Nothing on this day yet', date: day.date }, ...list.slice(0, limit)] });
    }
    for (const { it, s } of scored) {
      const key = it.group || KIND_GROUP[it.kind] || 'other';
      if (!groups.has(key)) groups.set(key, { key, label: it.groupLabel || GROUPS.find(([k]) => k === key)?.[1] || 'More', items: [] });
      const g = groups.get(key);
      if (g.items.length < limit && !g.items.some((x) => x.id === it.id)) g.items.push({ ...it, score: s });
    }
    // Dates first (you typed a day), then the group whose best match is best; ties keep the usual order
    const order = GROUPS.map(([k]) => k);
    const top = (g) => (g.key === 'dates' ? Infinity : g.items[0]?.score || 0);
    const out = [...groups.values()].sort((a, b) => rankOf(a.key, opts.first) - rankOf(b.key, opts.first) || top(b) - top(a) || order.indexOf(a.key) - order.indexOf(b.key));
    return { date: day ? { date: day.date, label: day.label } : null, groups: out };
  }
  const rankOf = (k, first) => (first && first.includes(k) ? first.indexOf(k) - 10 : 0);
  function near(it, today) {
    if (!it.date) return 1e6;
    const d = Planner.daysBetween(today, it.date);
    return d >= 0 ? d : 1e5 - d; // past dates after future ones
  }

  return { build, search, dateOf, fold, wordScore };
}));
