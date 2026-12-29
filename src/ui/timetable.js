'use strict';
/* global attSectionHtml, attChooser, attBadge, attClick, attChange, openPopover, closePopover, hub, PL, WEEK_START, Planner, savePlanner, esc, h, $, $$, paint, newId, fmtDate, fmtTime, classLabel, classSub, classFull, classIcon, classSvg, emptyArt, KIND, DAYS, DAYS_LONG, MONTHS, btnSvg, Focus */
/* eslint-disable no-unused-vars */
// Timetable: the semester's weekly classes, with one-off changes (cancelled, online, moved, replacement), notes on a
// class meeting (quiz, test…), exams and events. Week, List and Month views; "Add" offers each kind in plain words.

const CLASS_ICONS = Planner.ICON_KEYS;
const CLASS_COLORS = Planner.CLASS_COLORS;
const STATUS_CHIP = Planner.STATUS;
let HOUR = 56; // px per hour in the week grid; follows the UI scale (layoutWeek)

function weekLabel(first, sem) {
  const last = Planner.addDays(first, 6); const a = Planner.parse(first); const b = Planner.parse(last);
  const range = a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}` : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
  const probe = sem.start && sem.start > first && sem.start <= last ? sem.start : first;
  const w = Planner.weekOf(probe, sem, WEEK_START);
  const tag = !w ? '' : w.before ? `Semester starts in ${w.days} day${w.days === 1 ? '' : 's'}` : w.after ? 'Semester over' : w.break ? w.break : `Week ${w.week}`;
  return { range, tag };
}

function TimetableView(root) {
  const st = { first: Planner.startOfWeek(Planner.today(), WEEK_START), view: 'week', sheet: null };
  root.classList.add('lv', 'tt-view');
  root.innerHTML = `
    <header class="lv-head">
      <div class="lv-title"><h2>Timetable</h2><span class="lv-sub"></span></div>
      <div class="tt-tools">
        <div class="tt-nav"><button class="hbtn" data-act="prev" aria-label="Previous week" title="Previous week">${btnSvg('chevL')}</button><button class="btn small" data-act="this" title="Go back to today">Today</button><button class="hbtn" data-act="next" aria-label="Next week" title="Next week">${btnSvg('chevR')}</button></div>
        <div class="seg" role="radiogroup" aria-label="View"><button role="radio" data-view="week">Week</button><button role="radio" data-view="list">List</button><button role="radio" data-view="month">Month</button></div>
        <button class="btn small ghost" data-act="semester" title="Semester dates and breaks">Semester</button>
        <button class="btn small primary" data-act="add" aria-haspopup="menu">${btnSvg('plus')}Add</button>
      </div>
    </header>
    <div class="tt-away" hidden></div>
    <div class="tt-body"></div>
    <div class="tt-sheet" hidden></div>`;
  const body = $('.tt-body', root); const sheet = $('.tt-sheet', root); const away = $('.tt-away', root);
  const thisWeek = () => Planner.startOfWeek(Planner.today(), WEEK_START);
  const monthOf = (d) => `${d.slice(0, 7)}-01`;
  const addMonths = (m, n) => { const p = Planner.parse(m); return Planner.ymd(new Date(p.getFullYear(), p.getMonth() + n, 1)); };
  // the exams and events on a day, as small chips (week header, list, month)
  const itemChip = (t) => `<button class="tt-item ${t.exam ? 'exam' : 'event'}" data-act="edit-item" data-id="${esc(t.id)}" title="${esc([t.exam ? 'Exam' : 'Event', t.text, t.at ? fmtTime(t.at) : '', t.venue].filter(Boolean).join(' · '))}">${btnSvg(t.exam ? 'exam' : 'cal')}<span>${t.at ? `${fmtTime(t.at)} ` : ''}${esc(t.text)}</span></button>`;

  // ---------- week grid ----------
  function weekHtml() {
    const days = Array.from({ length: 7 }, (_, i) => Planner.addDays(st.first, i));
    const occ = Object.fromEntries(days.map((d) => [d, Planner.occurrencesOn(d, PL)]));
    const usedDays = new Set(PL.classes.flatMap((c) => c.sessions.map((s) => s.day)));
    const show = days.filter((d) => { const w = Planner.weekday(d); return (w !== 0 && w !== 6) || occ[d].length || usedDays.has(w); });
    const all = show.flatMap((d) => occ[d]);
    const from = Math.min(8, ...all.map((o) => Math.floor(Planner.mins(o.start) / 60)));
    const to = Math.max(18, ...all.map((o) => Math.ceil(Planner.mins(o.end) / 60)));
    const today = Planner.today();
    const hours = Array.from({ length: to - from }, (_, i) => from + i);
    const head = show.map((d) => { const p = Planner.parse(d); const br = Planner.inBreak(d, PL.semester); return `<div class="tt-dh${d === today ? ' today' : ''}${br ? ' break' : ''}"><span>${DAYS[p.getDay()]}</span><b>${p.getDate()}</b></div>`; }).join('');
    const cols = show.map((d) => {
      const list = occ[d]; const lanes = []; // simple lane packing for overlapping classes
      for (const o of list) { let i = lanes.findIndex((end) => end <= Planner.mins(o.start)); if (i < 0) { i = lanes.length; lanes.push(0); } lanes[i] = Planner.mins(o.end); o.lane = i; }
      const br = Planner.inBreak(d, PL.semester);
      return `<div class="tt-col${d === today ? ' today' : ''}${br ? ' break' : ''}" data-date="${d}" data-lanes="${lanes.length || 1}">${br ? `<span class="br-tag">${esc(br.label)}</span>` : ''}${list.map((o) => blockHtml(o, from)).join('')}</div>`;
    }).join('');
    const items = show.map((d) => Planner.dayItems(d, PL));
    const itemRow = items.some((x) => x.length) ? `<div class="tt-days tt-items"><div class="tt-corner"></div>${items.map((x) => `<div class="tt-ic">${x.map(itemChip).join('')}</div>`).join('')}</div>` : '';
    return `<div class="tt-week" data-cols="${show.length}" data-from="${from}">
      <div class="tt-days"><div class="tt-corner"></div>${head}</div>${itemRow}
      <div class="tt-scroll"><div class="tt-grid" data-hours="${hours.length}"><div class="tt-times">${hours.map((x) => `<span>${fmtTime(`${String(x).padStart(2, '0')}:00`)}</span>`).join('')}</div>${cols}<i class="tt-now" hidden></i></div></div></div>`;
  }
  function blockHtml(o, from) {
    const chip = STATUS_CHIP[o.status];
    return `<button class="tt-block st-${o.status}${o.mode === 'online' ? ' online' : ''}" data-key="${esc(o.key)}" data-date="${o.date}" data-c="${esc(o.cls.color)}"
      data-top="${(Planner.mins(o.start) - from * 60) / 60}" data-len="${(Planner.mins(o.end) - Planner.mins(o.start)) / 60}" data-lane="${o.lane}"
      title="${esc(`${classFull(o.cls)} · ${fmtTime(o.start)}–${fmtTime(o.end)}`)}">
      <span class="b-top"><span class="b-ico">${classIcon(o.cls)}</span><b>${esc(classLabel(o.cls))}</b></span>
      ${classSub(o.cls) ? `<em class="b-name">${esc(classSub(o.cls))}</em>` : ''}
      <span class="b-sub">${esc([KIND[o.kind], o.section].filter(Boolean).join(' · '))}</span>
      <span class="b-sub">${esc(o.mode === 'online' ? 'Online' : o.venue || '')}</span>
      ${o.notes?.length ? `<span class="b-notes" title="${esc(Planner.notesLine(o.notes))}">${o.notes.map((n) => esc(Planner.NOTE_TAGS[n.tag]?.[0] || 'Note')).join(' · ')}</span>` : ''}
      ${chip ? `<span class="chip ${chip[1]}">${chip[0]}</span>` : ''}${attBadge(o)}</button>`;
  }
  function layoutWeek() {
    const wk = $('.tt-week', body); if (!wk) return;
    HOUR = scaled(56); $('.tt-grid', wk).style.setProperty('--hour', `${HOUR}px`);
    wk.style.setProperty('--cols', wk.dataset.cols);
    $('.tt-grid', wk).style.setProperty('--hours', $('.tt-grid', wk).dataset.hours);
    for (const col of $$('.tt-col', wk)) {
      const n = Number(col.dataset.lanes);
      for (const b of $$('.tt-block', col)) {
        b.style.top = `${Number(b.dataset.top) * HOUR}px`; b.style.height = `${Math.max(0.5, Number(b.dataset.len)) * HOUR - 3}px`;
        b.style.left = `calc(${(Number(b.dataset.lane) * 100) / n}% + 2px)`; b.style.width = `calc(${100 / n}% - 4px)`;
        b.classList.toggle('short', Number(b.dataset.len) < 1.1);
      }
      for (let i = 1; i < Number($('.tt-grid', wk).dataset.hours); i++) { const r = h('i', { class: 'hr' }); r.style.top = `${i * HOUR}px`; col.prepend(r); } // hour rules
    }
    paint(wk); tick();
  }
  function tick() { // the "now" line in today's column
    const line = $('.tt-now', body); const col = $('.tt-col.today', body); if (!line) return;
    const from = Number($('.tt-week', body).dataset.from); const now = new Date(); const y = (now.getHours() + now.getMinutes() / 60 - from) * HOUR;
    line.hidden = !col || y < 0 || y > Number($('.tt-grid', body).dataset.hours) * HOUR;
    if (!line.hidden) { if (line.parentElement !== col) col.append(line); line.style.top = `${y}px`; } // lives in today's column, so it needs no measuring
  }

  // ---------- list ----------
  function listHtml() {
    const today = Planner.today(); let html = '';
    for (let i = 0; i < 14; i++) {
      const d = Planner.addDays(st.first, i); const list = Planner.occurrencesOn(d, PL); const items = Planner.dayItems(d, PL);
      const br = Planner.inBreak(d, PL.semester);
      if (!list.length && !items.length && !(br && Planner.weekday(d) === WEEK_START)) continue;
      html += `<section class="ag-day${d === today ? ' today' : ''}${d < today ? ' past' : ''}"><h3>${d === today ? 'Today · ' : ''}${fmtDate(d, true)}${br ? ` <span class="chip warn">${esc(br.label)}</span>` : ''}</h3>
        ${items.length ? `<div class="ag-items">${items.map(itemChip).join('')}</div>` : ''}
        ${list.map((o) => { const chip = STATUS_CHIP[o.status]; return `<button class="ag-row st-${o.status}" data-key="${esc(o.key)}" data-date="${d}" data-c="${esc(o.cls.color)}">
          <span class="ag-time">${fmtTime(o.start)}<small>${fmtTime(o.end)}</small></span><span class="ag-ico">${classIcon(o.cls)}</span>
          <span class="ag-main"><b>${esc(classLabel(o.cls))}</b> ${esc(classSub(o.cls))}<small>${esc([KIND[o.kind], o.section, o.mode === 'online' ? 'Online' : o.venue].filter(Boolean).join(' · '))}</small>${o.notes?.length ? `<small class="ag-notes">${esc(Planner.notesLine(o.notes))}</small>` : ''}</span>
          ${chip ? `<span class="chip ${chip[1]}">${chip[0]}</span>` : ''}${attBadge(o)}</button>`; }).join('')}</section>`;
    }
    return html || `<div class="empty small">${emptyArt('cal')}<h3>No classes in these two weeks</h3><p>Nothing is scheduled. Use the arrows to look further ahead.</p></div>`;
  }

  // ---------- month ----------
  // A whole month at a glance: each day shows its classes as coloured dots, then quizzes, tests, exams and events.
  // Click a day to open its week.
  function monthHtml() {
    const m = st.month; const p = Planner.parse(m); const today = Planner.today();
    const start = Planner.startOfWeek(m, WEEK_START); const next = addMonths(m, 1);
    const weeks = Math.ceil(Planner.daysBetween(start, next) / 7);
    const names = Array.from({ length: 7 }, (_, i) => DAYS[(WEEK_START + i) % 7]);
    let cells = '';
    for (let i = 0; i < weeks * 7; i++) {
      const d = Planner.addDays(start, i); const inMonth = d >= m && d < next;
      const occ = Planner.occurrencesOn(d, PL).filter((o) => o.live);
      const notes = occ.flatMap((o) => (o.notes || []).filter((n) => n.tag !== 'other' && n.tag !== 'bring').map((n) => ({ o, n })));
      const items = Planner.dayItems(d, PL); const reps = occ.filter((o) => o.status === 'replacement' || o.status === 'moved-in');
      const chips = [
        ...items.map((t) => `<span class="mc-chip ${t.exam ? 'exam' : 'event'}">${esc(t.text)}</span>`),
        ...notes.map(({ o, n }) => `<span class="mc-chip ${Planner.NOTE_TAGS[n.tag]?.[1] || ''}">${esc(`${Planner.NOTE_TAGS[n.tag]?.[0]} · ${classLabel(o.cls)}`)}</span>`),
        ...reps.map((o) => `<span class="mc-chip good">${esc(`Replacement · ${classLabel(o.cls)}`)}</span>`),
      ];
      const br = Planner.inBreak(d, PL.semester);
      const label = `${fmtDate(d, true)}: ${occ.length} class${occ.length === 1 ? '' : 'es'}${chips.length ? `, ${chips.length} more` : ''}`;
      cells += `<button class="mc${inMonth ? '' : ' out'}${d === today ? ' today' : ''}${br ? ' break' : ''}" data-act="open-day" data-date="${d}" aria-label="${esc(label)}">
        <span class="mc-n">${Planner.parse(d).getDate()}</span>
        ${occ.length ? `<span class="mc-dots">${occ.slice(0, 6).map((o) => `<i data-c="${esc(o.cls.color)}"></i>`).join('')}</span>` : ''}
        ${chips.slice(0, 3).join('')}${chips.length > 3 ? `<span class="mc-more">+${chips.length - 3} more</span>` : ''}</button>`;
    }
    return `<div class="tt-month"><div class="mh">${names.map((n) => `<span>${n}</span>`).join('')}</div><div class="mg" data-weeks="${weeks}">${cells}</div></div>`;
  }

  // ---------- Add: one button for everything you can put in the timetable ----------
  const ADD_KINDS = [
    ['class', 'A class', 'Every week, like a lecture or a tutorial', 'cal'],
    ['quiz', 'A quiz or test', 'In one of your classes, on a day', 'exam'],
    ['replacement', 'A replacement class', 'An extra class on a day', 'undo'],
    ['exam', 'An exam', 'With a countdown on Today', 'exam'],
    ['event', 'Something else on a day', 'A talk, a club meeting, a deadline…', 'plus'],
  ];
  function openAddMenu(anchor) {
    if (typeof openPopover !== 'function') { openAdd('event'); return; }
    openPopover(anchor, `<h4>Add to your timetable</h4><div class="pick-list add-list">${ADD_KINDS.map(([k, l, d, i]) => `<button data-pick="${k}">${btnSvg(i)}<span><b>${l}</b><small>${d}</small></span></button>`).join('')}</div>`,
      (k) => { closePopover(); if (k === 'class') editClass(null); else openAdd(k); });
  }
  // the day new things go on: today in this week, else the first day you're looking at
  const addDay = () => (st.view === 'month' ? (monthOf(Planner.today()) === st.month ? Planner.today() : st.month) : st.first === thisWeek() ? Planner.today() : st.first);
  function openAdd(what, date = addDay()) {
    const live = (d) => Planner.occurrencesOn(d, PL).filter((o) => o.live);
    const firstClass = PL.classes[0]?.id || '';
    const form = { date, title: '', at: '', end: '', venue: '', link: '', note: '', tag: what === 'quiz' ? 'quiz' : '', classId: what === 'quiz' ? '' : '', kind: 'lecture', occ: live(date)[0]?.key || '' };
    if (what === 'replacement') { form.classId = firstClass; form.at = '09:00'; form.end = '11:00'; }
    openSheet({ type: 'add', what, form });
  }
  function editItem(id) {
    const t = PL.tasks.find((x) => x.id === id); if (!t) return;
    openSheet({ type: 'add', what: t.exam ? 'exam' : 'event', editId: id, form: { date: t.due || Planner.today(), title: t.text, at: t.at || '', end: t.end || '', venue: t.venue || '', classId: t.classId || '' } });
  }
  function addHtml(s) {
    const f = s.form; const w = s.what;
    const classOpts = (opt) => `${opt ? '<option value="">None</option>' : ''}${PL.classes.map((c) => `<option value="${esc(c.id)}"${f.classId === c.id ? ' selected' : ''}>${esc(classFull(c))}</option>`).join('')}`;
    const title = { quiz: 'Add a quiz or test', replacement: s.editChangeId ? 'Edit replacement class' : 'Add a replacement class', exam: s.editId ? 'Exam' : 'Add an exam', event: s.editId ? 'Event' : 'Add something on a day' }[w];
    let fields = '';
    if (w === 'quiz') {
      const occ = Planner.occurrencesOn(f.date, PL).filter((o) => o.live);
      const standalone = !occ.length || f.occ === '__standalone__';
      fields = `${field('Day', inp('date', f.date, 'type="date"'))}
        <div class="pick-row"><span class="lbl">What</span><div class="chips" role="radiogroup" aria-label="What">${Object.entries(Planner.NOTE_TAGS).filter(([k]) => k !== 'other').map(([k, [l]]) => `<button type="button" role="radio" aria-checked="${k === f.tag}" data-act="add-tag" data-tag="${k}">${l}</button>`).join('')}</div></div>
        <div class="pick-row"><span class="lbl">Attach to</span><div class="chips" role="radiogroup" aria-label="Class">
          ${occ.map((o) => `<button type="button" role="radio" aria-checked="${o.key === f.occ}" data-act="add-occ" data-k="${esc(o.key)}">${esc(`${classLabel(o.cls)} · ${fmtTime(o.start)}`)}</button>`).join('')}
          <button type="button" role="radio" aria-checked="${standalone}" data-act="add-occ" data-k="__standalone__">Any day / custom time</button>
        </div></div>
        ${standalone ? `<div class="row3">${field('Class (optional)', `<select data-f="classId">${classOpts(true)}</select>`)}${field('Starts (optional)', inp('at', f.at, 'type="time"'))}${field('Ends (optional)', inp('end', f.end, 'type="time"'))}</div>
          ${field('Place (optional)', inp('venue', f.venue, 'maxlength="80" list="tt-venues" autocomplete="off"'), 'wide')}
          <datalist id="tt-venues">${Planner.venues(PL).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}
        ${field(standalone ? 'Title / details' : 'Details (optional)', inp('note', f.note, `maxlength="200" placeholder="${f.tag === 'bring' ? 'e.g. calculator, printed notes' : 'e.g. Midterm Quiz 1 (chapters 1-3)'}"`), 'wide')}`;
    } else if (w === 'replacement') {
      fields = `${PL.classes.length ? field('Class', `<select data-f="classId">${classOpts(false)}</select>`, 'wide') : '<p class="occ-note">Add a class first before scheduling a replacement.</p>'}
        <div class="row3">${field('Day', inp('date', f.date, 'type="date"'))}${field('Starts', inp('at', f.at, 'type="time"'))}${field('Ends', inp('end', f.end, 'type="time"'))}</div>
        <div class="pick-row"><span class="lbl">Kind</span>${kindSeg(f.kind, 'add-kind')}</div>
        <div class="row2">${field('Place', inp('venue', f.venue, 'placeholder="Same as usual" list="tt-venues" autocomplete="off"'))}${field('Meeting link (if online)', inp('link', f.link, 'type="url" placeholder="https://…"'))}</div>
        <datalist id="tt-venues">${Planner.venues(PL).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
    } else {
      fields = `${field(w === 'exam' ? 'Which exam' : 'What', inp('title', f.title, `maxlength="300" placeholder="${w === 'exam' ? 'e.g. Calculus final' : 'e.g. Career fair'}"`), 'wide')}
        <div class="row3">${field('Day', inp('date', f.date, 'type="date"'))}${field(w === 'exam' ? 'Starts' : 'Starts (optional)', inp('at', f.at, 'type="time"'))}${field('Ends (optional)', inp('end', f.end, 'type="time"'))}</div>
        <div class="row2">${field('Place (optional)', inp('venue', f.venue, 'maxlength="80" list="tt-venues" autocomplete="off"'))}${field('Class (optional)', `<select data-f="classId">${classOpts(true)}</select>`)}</div>
        <datalist id="tt-venues">${Planner.venues(PL).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
    }
    return `<form class="sheet-card editor" novalidate role="dialog" aria-label="${esc(title)}" data-add>
      <div class="ed-head"><h3>${esc(title)}</h3><button type="button" class="hbtn" data-act="close" aria-label="Close">${btnSvg('close')}</button></div>
      ${fields}
      <p class="form-error" role="alert">${esc(s.error || '')}</p>
      <div class="actions left"><button type="submit" class="btn primary">${s.editId || s.editChangeId ? 'Save' : 'Add'}</button><button type="button" class="btn" data-act="close">Cancel</button>${s.editId ? '<span class="grow"></span><button type="button" class="btn danger" data-act="del-item">Delete</button>' : ''}</div></form>`;
  }
  function saveAdd(s) {
    const f = s.form; const w = s.what;
    const err = (m) => { s.error = m; renderSheet(); return false; };
    if (!f.date) return err('Pick a day.');
    if (w === 'quiz') {
      if (!f.tag) return err('Pick what it is: a quiz, a test…');
      const occs = Planner.occurrencesOn(f.date, PL).filter((x) => x.live);
      const o = f.occ !== '__standalone__' ? occs.find((x) => x.key === f.occ) : null;
      if (o) {
        savePlanner({ changes: [...PL.changes, { id: newId('x'), type: 'note', classId: o.classId, ref: o.ref, date: o.date, tag: f.tag, note: f.note.trim() }] });
        globalThis.showNotice?.({ kind: 'success', title: `${Planner.NOTE_TAGS[f.tag][0]} added to ${classLabel(o.cls)}`, detail: fmtDate(o.date, true) });
      } else {
        if (f.at && f.end && f.end <= f.at) return err('The end time has to be after the start.');
        const tagLabel = Planner.NOTE_TAGS[f.tag]?.[0] || 'Event';
        const detail = f.note.trim();
        const text = detail ? `${tagLabel}: ${detail}` : tagLabel;
        savePlanner({ tasks: [{ id: newId('t'), done: false, created: Date.now(), doneAt: null, text, due: f.date, classId: f.classId || null, event: true, at: f.at || null, end: f.at && f.end ? f.end : null, venue: (f.venue || '').trim() }, ...PL.tasks] });
        globalThis.showNotice?.({ kind: 'success', title: `${text} added`, detail: fmtDate(f.date, true) });
      }
    } else if (w === 'replacement') {
      if (!f.classId) return err('Pick the class.');
      if (!f.at || !f.end || f.end <= f.at) return err('The end time has to be after the start.');
      if (f.link && !isLink(f.link)) return err('Use a full https:// meeting link.');
      if (s.editChangeId) {
        savePlanner({ changes: PL.changes.map((x) => (x.id === s.editChangeId ? { ...x, classId: f.classId, date: f.date, start: f.at, end: f.end, venue: f.venue, link: f.link, kind: f.kind || 'lecture' } : x)) });
      } else {
        savePlanner({ changes: [...PL.changes, { id: newId('x'), type: 'replacement', classId: f.classId, date: f.date, start: f.at, end: f.end, venue: f.venue, link: f.link, note: '', kind: f.kind || 'lecture', section: '' }] });
      }
    } else {
      if (!f.title.trim()) return err(w === 'exam' ? 'Name the exam, e.g. Calculus final.' : 'Say what it is.');
      if (f.at && f.end && f.end <= f.at) return err('The end time has to be after the start.');
      const fields = w === 'exam' ? { exam: true, at: f.at || null, end: f.at && f.end ? f.end : null, venue: f.venue.trim() } : { event: true, at: f.at || null, end: f.at && f.end ? f.end : null, venue: f.venue.trim() };
      const base = { text: f.title.trim(), due: f.date, classId: f.classId || null, ...fields };
      if (s.editId) savePlanner({ tasks: PL.tasks.map((t) => { if (t.id !== s.editId) return t; const { exam: _e, event: _v, at: _a, end: _n, venue: _p, ...rest } = t; return { ...rest, ...base }; }) });
      else savePlanner({ tasks: [{ id: newId('t'), done: false, created: Date.now(), doneAt: null, ...base }, ...PL.tasks] });
    }
    return true;
  }

  function emptyHtml() {
    return `<div class="empty">${emptyArt('cal')}<h3>Set up your semester</h3>
      <p>Add each class once with its lecture and tutorial times. WakeUp repeats them every week until the semester ends, skipping breaks.</p>
      <div class="actions"><button class="btn primary" data-act="add-class">${btnSvg('plus')}Add your first class</button><button class="btn" data-act="semester">Set semester dates</button><button class="btn" data-act="import">Import a file</button></div></div>`;
  }

  // ---------- sheets (editors inside the pane) ----------
  const findOcc = (key, date) => Planner.occurrencesOn(date, PL).find((o) => o.key === key);
  function openSheet(s) { st.sheet = s; st.att = {}; renderSheet(); requestAnimationFrame(() => $('input:not([type=hidden]), button.primary', sheet)?.focus()); }
  function closeSheet() { st.sheet = null; renderSheet(); }
  const field = (label, html, cls = '') => `<label class="fld ${cls}"><span>${label}</span>${html}</label>`;
  const inp = (f, v, attrs = '') => `<input data-f="${f}" value="${esc(v ?? '')}" ${attrs}>`;

  // "Clashes with OS 2pm–4pm" for the date and time in the move/replace form (the class being moved doesn't count)
  function clashText(o, s) {
    const f = s.form;
    const hit = Planner.clashes(PL, f.date, f.start, f.end, s.sub === 'move' ? o.key : null).filter((x) => !(s.sub === 'replace' && x.key === o.key && f.date === o.date));
    return hit.length ? `Clashes with ${hit.map((x) => `${classLabel(x.cls)} ${fmtTime(x.start)}–${fmtTime(x.end)}`).join(', ')}` : '';
  }
  const kindSeg = (v, act) => `<div class="seg" role="radiogroup" aria-label="Kind">${Object.entries(KIND).map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === v}" data-act="${act}" data-k="${k}">${l}</button>`).join('')}</div>`;
  // what's on in this class meeting (quiz, test…) or what to bring, and a row to add one, here or at the next class
  function classNotes(o, s) {
    const tag = s.noteTag || 'quiz'; const forNext = s.noteFor === 'next';
    const next = nextOcc(o);
    return `<div class="occ-notes"><div class="ot-head"><span>Quizzes, tests and notes for this class</span></div>
      ${(o.notes || []).map((n) => `<div class="on-row"><span class="chip ${Planner.NOTE_TAGS[n.tag]?.[1] || ''}">${esc(Planner.NOTE_TAGS[n.tag]?.[0] || 'Note')}</span><span class="on-text">${esc(n.note || '')}</span><button class="hbtn" data-act="note-del" data-id="${esc(n.id)}" aria-label="Remove note" title="Remove">${btnSvg('close')}</button></div>`).join('')}
      <div class="on-add"><div class="chips" role="radiogroup" aria-label="What">${Object.entries(Planner.NOTE_TAGS).map(([k, [l]]) => `<button type="button" role="radio" aria-checked="${k === tag}" data-act="note-tag" data-tag="${k}">${l}</button>`).join('')}</div>
        <div class="on-line"><input class="on-input" maxlength="200" placeholder="${tag === 'bring' ? 'What to bring or do, e.g. calculator, printed notes' : tag === 'other' ? 'e.g. read chapter 3 before class' : 'Details (optional), e.g. chapters 1–3'}" aria-label="Note">
          ${next ? `<div class="seg small" role="radiogroup" aria-label="For"><button type="button" role="radio" aria-checked="${!forNext}" data-act="note-for" data-v="this">This class</button><button type="button" role="radio" aria-checked="${forNext}" data-act="note-for" data-v="next" title="${esc(fmtDate(next.date, true))}">Next class</button></div>` : ''}
          <button class="btn small primary" data-act="note-add">Add</button></div></div></div>`;
  }
  // the same class's next meeting after this one (for "remind me next class")
  function nextOcc(o) {
    for (let i = 1; i <= 28; i++) { const d = Planner.addDays(o.date, i); const hit = Planner.occurrencesOn(d, PL).find((x) => x.classId === o.classId && x.live); if (hit) return hit; }
    return null;
  }
  // the class's open tasks, with a box to add one due at its next meeting
  function classTasks(c) {
    const open = PL.tasks.filter((t) => t.classId === c.id && !t.done && !t.event).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1);
    const next = Planner.nextMeeting(PL, c.id, Planner.today());
    return `<div class="occ-tasks"><div class="ot-head"><span>Tasks for this class</span><span class="n">${open.length || ''}</span></div>
      ${open.slice(0, 6).map((t) => `<div class="ot-row"><button class="check" data-act="task-done" data-id="${esc(t.id)}" aria-label="Mark done">${btnSvg('check')}</button><span class="ot-text">${esc(t.text)}</span>${t.due ? `<span class="ot-due${t.due < Planner.today() ? ' late' : ''}">${esc(fmtDate(t.due))}</span>` : ''}</div>`).join('')}
      ${open.length > 6 ? `<p class="ot-more">and ${open.length - 6} more in Tasks</p>` : ''}
      <input class="ot-add" data-task-for="${esc(c.id)}" data-due="${esc(next || '')}" maxlength="300" placeholder="Add a task${next ? `, due next class (${esc(fmtDate(next))})` : ''}" aria-label="Add a task for this class"></div>`;
  }

  // The class page (v3, I5, option A): next meeting, Join / Ebwise / Focus, what's due (with quick add), your notes, the
  // weekly sessions and this week's focus. One-off changes to a date stay in the date's panel (type 'occ').
  function classPageHtml(c) {
    if (!c) return '';
    const today = Planner.today();
    const next = Planner.upcoming(PL, new Date(), 28).find((o) => o.classId === c.id);
    const join = next?.mode === 'online' && next.link ? next.link : c.sessions.find((x) => x.mode === 'online' && x.link)?.link;
    const when = next ? (next.date === today ? 'Today' : next.date === Planner.addDays(today, 1) ? 'Tomorrow' : fmtDate(next.date, true)) : '';
    const wk = typeof Focus === 'undefined' ? null : Focus.week().byClass.find(([k]) => k === c.id)?.[1];
    const mins = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
    const order = (d) => (d - WEEK_START + 7) % 7;
    const sessions = [...c.sessions].sort((a, b) => order(a.day) - order(b.day) || (a.start < b.start ? -1 : 1));
    return `<div class="sheet-card occ hub" data-c="${esc(c.color)}" role="dialog" aria-label="${esc(classLabel(c))}, class page">
      <div class="occ-hero"><span class="occ-ico">${classIcon(c)}</span><div class="occ-title"><h3>${esc(classLabel(c))}${classSub(c) ? ` <span>${esc(classSub(c))}</span>` : ''}</h3><p>${esc(c.code && c.name !== c.code ? c.name : '')}</p></div>
        <button class="hbtn" data-act="close" aria-label="Close">${btnSvg('close')}</button></div>
      <div class="hub-next">${next ? `<span class="lbl">Next · ${esc(when)}</span><b>${fmtTime(next.start)} – ${fmtTime(next.end)}</b><span>${esc([KIND[next.kind], next.section, next.mode === 'online' ? 'Online' : next.venue || 'No venue set'].filter(Boolean).join(' · '))}</span>${next.notes?.length ? `<span class="warn">${esc(Planner.notesLine(next.notes))}</span>` : ''}` : '<span class="muted">No meetings in the next four weeks.</span>'}</div>
      <div class="hub-acts">
        ${join ? `<button class="btn small primary" data-act="join" data-link="${esc(join)}">${btnSvg('video')}Join</button>` : ''}
        ${c.course ? `<button class="btn small" data-act="join" data-link="${esc(c.course)}">${btnSvg('link')}Open in ${esc(lmsName())}</button>` : ''}
        <button class="btn small" data-act="focus-class" data-id="${esc(c.id)}">${btnSvg('target')}Focus</button>
        <span class="grow"></span><button class="btn small" data-act="edit-class" data-id="${esc(c.id)}">${btnSvg('edit')}Edit class</button>
      </div>
      ${attSectionHtml(c, st.att || {})}
      ${classTasks(c)}
      <div class="hub-sec"><h4>Notes</h4>${c.notes ? `<p class="hub-notes">${esc(c.notes)}</p>` : '<p class="muted small">Group members, lecturer, room… Add notes in Edit class.</p>'}</div>
      <div class="hub-sec"><h4>Every week</h4><ul class="rows">${sessions.map((x) => `<li><span class="hub-day">${DAYS[x.day]}</span><span class="grow">${esc(KIND[x.kind])} · ${fmtTime(x.start)} – ${fmtTime(x.end)}<small>${esc([x.section, x.mode === 'online' ? 'Online' : x.venue || 'No venue set'].filter(Boolean).join(' · '))}</small></span>${x.mode === 'online' && x.link ? `<button class="btn small" data-act="join" data-link="${esc(x.link)}">Join</button>` : ''}</li>`).join('')}</ul></div>
      <p class="muted small">${wk ? `Focus this week: ${mins(wk.mins)} in ${wk.sessions} session${wk.sessions === 1 ? '' : 's'}` : 'No focus on this class yet this week.'}${c.course ? '' : ` Paste its ${esc(lmsName())} course link in Edit class.`}</p>
    </div>`;
  }

  function sheetHtml() {
    const s = st.sheet;
    if (s.type === 'occ') {
      const o = findOcc(s.key, s.date); if (!o) return '';
      const c = o.cls; const chip = STATUS_CHIP[o.status];
      const note = o.status === 'cancelled' ? 'This class is cancelled on this date.'
        : o.status === 'moved' ? `Moved to ${fmtDate(o.toDate, true)}${o.change.start ? `, ${fmtTime(o.change.start)}` : ''}.`
          : o.status === 'moved-in' ? `Moved here from ${fmtDate(o.fromDate, true)}.`
            : o.status === 'replacement' ? `Replacement class${o.note ? `: ${o.note}` : '.'}` : o.status === 'online' ? 'Online for this date only.' : '';
      const sub = s.sub;
      let form = '';
      if (sub === 'online') form = `<div class="subform">${field('Meeting link', inp('link', s.form.link, 'type="url" placeholder="https://teams.microsoft.com/…"'), 'wide')}<div class="actions left"><button class="btn primary small" data-act="do-online">Make it online</button><button class="btn small" data-act="sub-cancel">Cancel</button></div></div>`;
      if (sub === 'move' || sub === 'replace') {
        const same = c.sessions.length ? `<div class="sess-pick"><span class="lbl">Same as</span>${c.sessions.map((x, i) => `<button type="button" class="btn small" data-act="use-sess" data-i="${i}" title="Use this session's time, venue and link">${DAYS[x.day]} ${fmtTime(x.start)}–${fmtTime(x.end)} · ${KIND[x.kind]}</button>`).join('')}</div>` : '';
        form = `<div class="subform">${same}<div class="row3">${field(sub === 'move' ? 'New date' : 'Date', inp('date', s.form.date, 'type="date"'))}${field('Starts', inp('start', s.form.start, 'type="time"'))}${field('Ends', inp('end', s.form.end, 'type="time"'))}</div>
          <p class="clash" role="status">${esc(clashText(o, s))}</p>
          <div class="row2">${field('Venue', inp('venue', s.form.venue, 'placeholder="Same as usual" list="tt-venues" autocomplete="off"'))}${field('Meeting link (if online)', inp('link', s.form.link, 'type="url" placeholder="https://…"'))}</div>
          <datalist id="tt-venues">${Planner.venues(PL).map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
          ${sub === 'replace' ? `<div class="pick-row"><span class="lbl">Kind</span>${kindSeg(s.form.kind, 'form-kind')}</div>${field('Note', inp('note', s.form.note, 'maxlength="200" placeholder="e.g. replaces the cancelled lecture on Tuesday"'), 'wide')}` : ''}
          <p class="form-error" role="alert">${esc(s.error || '')}</p>
          <div class="actions left"><button class="btn primary small" data-act="${sub === 'move' ? 'do-move' : 'do-replace'}">${sub === 'move' ? 'Move class' : 'Add replacement'}</button><button class="btn small" data-act="sub-cancel">Cancel</button></div></div>`;
      }
      const changeable = o.status === 'normal' || o.status === 'online';
      return `<div class="sheet-card occ" data-c="${esc(c.color)}" role="dialog" aria-label="${esc(c.name)}">
        <div class="occ-hero"><span class="occ-ico">${classIcon(c)}</span><div class="occ-title"><h3>${esc(classLabel(c))}${classSub(c) ? ` <span>${esc(classSub(c))}</span>` : ''}</h3><p>${esc([KIND[o.kind], o.section].filter(Boolean).join(' · '))}${chip ? ` <span class="chip ${chip[1]}">${chip[0]}</span>` : ''}</p></div>
          <button class="hbtn" data-act="close" aria-label="Close">${btnSvg('close')}</button></div>
        <div class="facts">
          <div>${btnSvg('clock')}<span>${fmtDate(o.date, true)}, ${fmtTime(o.start)} – ${fmtTime(o.end)}</span></div>
          <div>${btnSvg(o.mode === 'online' ? 'video' : 'pin')}<span>${esc(o.mode === 'online' ? 'Online' : o.venue || 'No venue set')}</span></div>
          ${o.link ? `<div>${btnSvg('link')}<button class="btn small primary" data-act="join" data-link="${esc(o.link)}">Join meeting</button></div>` : ''}
        </div>
        ${note ? `<p class="occ-note">${esc(note)}</p>` : ''}
        ${!form && o.live && Planner.at(o.date, o.start) <= Date.now() && (typeof attEnabled !== 'function' || attEnabled()) ? `<div class="att-occ"><span class="lbl">Were you there?</span>${attChooser(o, true)}</div>` : ''}
        ${!form && o.status === 'replacement' ? `<div class="pick-row occ-kind"><span class="lbl">Kind</span>${kindSeg(o.kind, 'rep-kind')}</div>` : ''}
        ${form ? '' : classNotes(o, s)}
        ${form ? '' : classTasks(c)}
        ${form || `<div class="occ-actions">
          ${o.change && o.status !== 'replacement' && o.status !== 'moved-in' ? `<button class="btn small" data-act="undo">Undo this change</button>` : ''}
          ${o.status === 'replacement' ? '<button class="btn small" data-act="edit-rep">Edit replacement…</button><button class="btn small danger" data-act="undo">Remove replacement</button>' : ''}
          ${o.status === 'moved-in' ? '<button class="btn small" data-act="undo">Undo move</button>' : ''}
          ${changeable ? `<span class="lbl">Just this date</span><button class="btn small" data-act="cancel-occ">Cancelled</button>${o.status === 'normal' ? '<button class="btn small" data-act="sub-online">Online</button>' : ''}<button class="btn small" data-act="sub-move">Postpone / move…</button>` : ''}
          <span class="grow"></span><button class="btn small" data-act="sub-replace">Add replacement…</button><button class="btn small primary" data-act="class-page" data-id="${esc(c.id)}">${btnSvg('cal')}Class page</button><button class="btn small" data-act="edit-class" data-id="${esc(c.id)}">${btnSvg('edit')}Edit class</button>
        </div>`}</div>`;
    }
    if (s.type === 'add') return addHtml(s);
    if (s.type === 'hub') return classPageHtml(PL.classes.find((k) => k.id === s.id));
    if (s.type === 'class') {
      const d = s.draft;
      const tab = s.clsTab || 'details';
      const tabBar = `<div class="seg cls-tabs" role="tablist" aria-label="Class sections">
        <button type="button" role="tab" data-act="cls-tab" data-v="details" aria-selected="${tab === 'details'}" aria-checked="${tab === 'details'}">Details</button>
        <button type="button" role="tab" data-act="cls-tab" data-v="schedule" aria-selected="${tab === 'schedule'}" aria-checked="${tab === 'schedule'}">Schedule (${d.sessions.length})</button>
        <button type="button" role="tab" data-act="cls-tab" data-v="more" aria-selected="${tab === 'more'}" aria-checked="${tab === 'more'}">Notes &amp; Link</button>
      </div>`;
      const body = tab === 'details' ? `
        <div class="row2">${field('Code', inp('code', d.code, 'maxlength="20" placeholder="e.g. CS204"'))}${field('Name', inp('name', d.name, 'maxlength="80" placeholder="e.g. Data Structures"'))}</div>
        <div class="pick-row"><span class="lbl">Colour</span><div class="colors">${CLASS_COLORS.map((col) => `<button type="button" data-color="${col}" data-c="${col}" aria-pressed="${d.color === col}" aria-label="Colour ${col}"></button>`).join('')}</div></div>
        <div class="pick-row"><span class="lbl">Icon</span><div class="icons" data-c="${esc(d.color)}">${CLASS_ICONS.map((i) => `<button type="button" data-icon="${i}" aria-pressed="${d.icon === i}" aria-label="Icon: ${i}" title="${i}">${classSvg(i)}</button>`).join('')}</div></div>`
      : tab === 'schedule' ? `
        <div class="sessions">${d.sessions.map((x, i) => `<div class="sess">
          <div class="sess-row">
            <select data-f="s.${i}.kind" aria-label="Type">${Object.entries(KIND).map(([k, l]) => `<option value="${k}"${x.kind === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
            ${inp(`s.${i}.section`, x.section, 'maxlength="20" placeholder="Section (G1)" aria-label="Section"')}
            <select data-f="s.${i}.day" aria-label="Day">${[1, 2, 3, 4, 5, 6, 0].map((k) => `<option value="${k}"${x.day === k ? ' selected' : ''}>${DAYS_LONG[k]}</option>`).join('')}</select>
            ${inp(`s.${i}.start`, x.start, 'type="time" aria-label="Starts"')}<span class="to">to</span>${inp(`s.${i}.end`, x.end, 'type="time" aria-label="Ends"')}
            <button type="button" class="hbtn del" data-act="del-sess" data-i="${i}" aria-label="Remove session" title="Remove">${btnSvg('trash')}</button>
          </div>
          <div class="sess-row">
            <div class="seg" role="radiogroup" aria-label="Where"><button type="button" role="radio" data-mode="${i}:campus" aria-checked="${x.mode === 'campus'}">On campus</button><button type="button" role="radio" data-mode="${i}:online" aria-checked="${x.mode === 'online'}">Online</button></div>
            ${x.mode === 'online' ? inp(`s.${i}.link`, x.link, 'type="url" class="grow" placeholder="Meeting link, e.g. https://teams.microsoft.com/…" aria-label="Meeting link"') : inp(`s.${i}.venue`, x.venue, 'class="grow" maxlength="80" placeholder="Venue, e.g. DK2 / Lab 4B" aria-label="Venue"')}
          </div></div>`).join('')}</div>
        <button type="button" class="btn small" data-act="add-sess">${btnSvg('plus')}Add a lecture, tutorial or lab</button>`
      : `
        ${field(`${esc(lmsName())} course (optional)`, inp('course', d.course, 'type="url" maxlength="2000" placeholder="Paste the course page\'s link"'), 'wide')}
        ${field('Notes (optional)', `<textarea data-f="notes" maxlength="2000" rows="4" placeholder="Group members, lecturer, room, anything to remember">${esc(d.notes || '')}</textarea>`, 'wide')}`;
      return `<form class="sheet-card editor" data-c="${esc(d.color)}" novalidate role="dialog" aria-label="${s.isNew ? 'New class' : 'Edit class'}">
        <div class="ed-head"><h3>${s.isNew ? 'New class' : 'Edit class'}</h3><button type="button" class="hbtn" data-act="close" aria-label="Close">${btnSvg('close')}</button></div>
        ${tabBar}
        ${body}
        <p class="form-error" role="alert">${esc(s.error || '')}</p>
        <div class="actions left"><button type="submit" class="btn primary">${s.isNew ? 'Add class' : 'Save'}</button><button type="button" class="btn" data-act="close">Cancel</button>
          <span class="grow"></span>${s.isNew ? '' : s.confirmDel ? '<span class="lbl">Delete this class and its changes?</span><button type="button" class="btn small danger" data-act="del-yes">Delete</button><button type="button" class="btn small" data-act="del-no">Keep</button>' : '<button type="button" class="btn small danger" data-act="del-class">Delete class</button>'}</div>
      </form>`;
    }
    if (s.type === 'semester') {
      const d = s.draft;
      return `<form class="sheet-card editor" novalidate role="dialog" aria-label="Semester">
        <div class="ed-head"><h3>Semester</h3><button type="button" class="hbtn" data-act="close" aria-label="Close">${btnSvg('close')}</button></div>
        ${field('Name', inp('name', d.name, 'maxlength="60" placeholder="e.g. Semester 1, 2026/27"'), 'wide')}
        <div class="row2">${field('First day of classes', inp('start', d.start, 'type="date"'))}${field('Last day', inp('end', d.end, 'type="date"'))}</div>
        <h4>Breaks <small>No classes on these days; week numbers skip them.</small></h4>
        <div class="breaks">${d.breaks.map((b, i) => `<div class="sess-row">${inp(`b.${i}.label`, b.label, 'maxlength="40" placeholder="Mid-semester break" aria-label="Break name" class="grow"')}${inp(`b.${i}.start`, b.start, 'type="date" aria-label="From"')}<span class="to">to</span>${inp(`b.${i}.end`, b.end, 'type="date" aria-label="To"')}<button type="button" class="hbtn del" data-act="del-break" data-i="${i}" aria-label="Remove break">${btnSvg('trash')}</button></div>`).join('')}</div>
        <button type="button" class="btn small" data-act="add-break">${btnSvg('plus')}Add a break</button>
        <h4>Weeks start on</h4>
        <div class="seg" role="radiogroup" aria-label="Weeks start on"><button type="button" role="radio" data-ws="1" aria-checked="${WEEK_START === 1}">Monday</button><button type="button" role="radio" data-ws="0" aria-checked="${WEEK_START === 0}">Sunday</button></div>
        <h4>Backup and sharing</h4>
        <div class="actions left"><button type="button" class="btn small" data-act="export">Export to a file…</button><button type="button" class="btn small" data-act="import">Import from a file…</button></div>
        <p class="form-error" role="alert">${esc(s.error || '')}</p>
        <div class="actions left"><button type="submit" class="btn primary">Save</button><button type="button" class="btn" data-act="close">Cancel</button></div>
      </form>`;
    }
    return '';
  }
  function renderSheet() {
    sheet.hidden = !st.sheet;
    if (!st.sheet) { sheet.innerHTML = ''; return; }
    const a = document.activeElement; const key = a && sheet.contains(a) ? a.dataset.f : null;
    sheet.innerHTML = `<div class="sheet-back" data-act="close"></div>${sheetHtml()}`;
    if (!$('.sheet-card', sheet)) { st.sheet = null; sheet.hidden = true; return; }
    paint(sheet);
    if (key) { const el = $(`[data-f="${key}"]`, sheet); el?.focus(); }
  }

  // ---------- actions ----------
  const setChange = (o, change) => { // one change per class session per date
    const rest = PL.changes.filter((x) => x !== o.change && !(x.sessionId && x.sessionId === o.sessionId && x.date === o.date && x.type !== 'replacement'));
    return savePlanner({ changes: change ? [...rest, { id: newId('x'), ...change }] : rest });
  };
  const plusHour = (hm) => `${String(Math.min(23, Number(hm.slice(0, 2)) + 1)).padStart(2, '0')}:${hm.slice(3)}`;
  const blankSession = (last) => (last
    ? { id: newId('s'), kind: 'tutorial', section: '', day: last.day, start: last.end, end: plusHour(last.end), venue: '', mode: 'campus', link: '' }
    : { id: newId('s'), kind: 'lecture', section: '', day: 1, start: '09:00', end: '11:00', venue: '', mode: 'campus', link: '' });
  function editClass(id) {
    const c = PL.classes.find((k) => k.id === id);
    openSheet(c ? { type: 'class', draft: structuredClone(c) } : { type: 'class', isNew: true, draft: { id: newId('k'), code: '', name: '', icon: CLASS_ICONS[PL.classes.length % CLASS_ICONS.length], color: CLASS_COLORS[PL.classes.length % CLASS_COLORS.length], sessions: [blankSession()] } });
  }
  const isLink = (v) => { try { return new URL(v).protocol === 'https:'; } catch { return false; } };

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act],[data-view],[data-key],[data-icon],[data-color],[data-mode],[data-ws]'); if (!t || !root.contains(t)) return;
    const s = st.sheet; const act = t.dataset.act;
    if (t.dataset.view) {
      const v = t.dataset.view;
      if (v === 'month' && st.view !== 'month') st.month = monthOf(st.first === thisWeek() ? Planner.today() : st.first);
      if (v !== 'month' && st.view === 'month') st.first = Planner.startOfWeek(st.month === monthOf(Planner.today()) ? Planner.today() : st.month, WEEK_START);
      st.view = v; render(); return;
    }
    if (t.dataset.key && !act) { const o = findOcc(t.dataset.key, t.dataset.date); if (o) openSheet({ type: 'occ', key: o.key, date: o.date }); return; }
    if (t.dataset.icon) { s.draft.icon = s.draft.icon === t.dataset.icon ? '' : t.dataset.icon; renderSheet(); return; }
    if (t.dataset.color) { s.draft.color = t.dataset.color; renderSheet(); return; }
    if (t.dataset.mode) { const [i, m] = t.dataset.mode.split(':'); s.draft.sessions[i].mode = m; renderSheet(); return; }
    if (t.dataset.ws) { hub.setSettings({ weekStart: Number(t.dataset.ws) }); return; }
    if (act?.startsWith('att-')) { if (attClick(t, st.att || (st.att = {}))) renderSheet(); return; }
    const o = s?.type === 'occ' ? findOcc(s.key, s.date) : null;
    switch (act) {
      case 'prev': if (st.view === 'month') st.month = addMonths(st.month, -1); else st.first = Planner.addDays(st.first, st.view === 'list' ? -14 : -7); render(); break;
      case 'next': if (st.view === 'month') st.month = addMonths(st.month, 1); else st.first = Planner.addDays(st.first, st.view === 'list' ? 14 : 7); render(); break;
      case 'this': st.first = thisWeek(); st.month = monthOf(Planner.today()); render(); break;
      case 'open-day': st.first = Planner.startOfWeek(t.dataset.date, WEEK_START); st.view = 'week'; render(); break;
      case 'add': e.stopPropagation(); openAddMenu(t); break;
      case 'add-class': editClass(null); break;
      case 'edit-item': editItem(t.dataset.id); break;
      case 'add-occ': s.form.occ = t.dataset.k; renderSheet(); break;
      case 'add-tag': s.form.tag = t.dataset.tag; renderSheet(); $('[data-f="note"]', sheet)?.focus(); break;
      case 'add-kind': s.form.kind = t.dataset.k; renderSheet(); break;
      case 'add-as-event': s.what = 'event'; s.error = ''; renderSheet(); $('[data-f="title"]', sheet)?.focus(); break;
      case 'del-item': { const id = s.editId; const at = PL.tasks.findIndex((x) => x.id === id); const was = PL.tasks[at];
        savePlanner({ tasks: PL.tasks.filter((x) => x.id !== id) }); closeSheet();
        if (was) globalThis.showNotice?.({ kind: 'success', title: `Deleted: ${was.text}`, actions: [{ label: 'Undo', run: () => { if (PL.tasks.some((x) => x.id === id)) return; const tasks = [...PL.tasks]; tasks.splice(Math.min(at, tasks.length), 0, was); savePlanner({ tasks }); } }] });
        break; }
      case 'edit-class': editClass(t.dataset.id); break;
      case 'class-page': openSheet({ type: 'hub', id: t.dataset.id }); break;
      case 'focus-class': if (typeof Focus !== 'undefined') Focus.act('start', null, t.dataset.id); closeSheet(); globalThis.showNotice?.({ id: 'focus', kind: 'info', title: 'Focus started', detail: 'It shows in Tasks and in the tray.' }); break;
      case 'semester': openSheet({ type: 'semester', draft: structuredClone(PL.semester) }); break;
      case 'close': closeSheet(); break;
      case 'join': hub.openLink(t.dataset.link); break;
      case 'cancel-occ': setChange(o, { type: 'cancelled', sessionId: o.sessionId, date: o.date }); break;
      case 'undo': {
        const dropNotes = o.status === 'replacement' || o.status === 'moved-in';
        const next = PL.changes.filter((x) => x.id !== o.change?.id && !(dropNotes && x.type === 'note' && x.ref === o.ref));
        savePlanner({ changes: next }).then(() => { if (dropNotes) closeSheet(); else renderSheet(); });
        break;
      }
      case 'sub-online': s.sub = 'online'; s.form = { link: o.link || '' }; renderSheet(); $('[data-f="link"]', sheet)?.focus(); break;
      case 'sub-move': s.sub = 'move'; s.form = { date: Planner.addDays(o.date, 7), start: o.start, end: o.end, venue: '', link: '' }; renderSheet(); break;
      case 'sub-replace': s.sub = 'replace'; s.form = { date: Planner.addDays(o.date, 1), start: o.start, end: o.end, venue: o.venue, link: '', note: '', kind: o.kind, section: o.section || '' }; renderSheet(); break;
      case 'sub-cancel': s.sub = null; s.error = ''; renderSheet(); break;
      case 'use-sess': { // copy a regular session's time, venue and link into the form (keeps the user's chosen date!)
        const x = o.cls.sessions[Number(t.dataset.i)]; if (!x) break;
        Object.assign(s.form, { start: x.start, end: x.end, venue: x.venue || '', link: x.link || '', kind: x.kind, section: x.section || '' });
        renderSheet(); break;
      }
      case 'edit-rep': {
        if (!o?.change) break;
        const ch = o.change;
        openSheet({ type: 'add', what: 'replacement', editChangeId: ch.id, form: { date: ch.date, classId: ch.classId, at: ch.start || '09:00', end: ch.end || '11:00', venue: ch.venue || '', link: ch.link || '', kind: ch.kind || 'lecture', title: '', note: '', tag: '', occ: '' } });
        break;
      }
      case 'rep-kind': savePlanner({ changes: PL.changes.map((x) => (x.id === o.change.id ? { ...x, kind: t.dataset.k } : x)) }); renderSheet(); break;
      case 'form-kind': s.form.kind = t.dataset.k; renderSheet(); break;
      case 'cls-tab': s.clsTab = t.dataset.v; renderSheet(); break;
      case 'note-tag': s.noteTag = t.dataset.tag; renderSheet(); $('.on-input', sheet)?.focus(); break;
      case 'note-for': s.noteFor = t.dataset.v; { const v = $('.on-input', sheet)?.value; renderSheet(); const i = $('.on-input', sheet); if (i) { i.value = v || ''; i.focus(); } } break;
      case 'note-del': savePlanner({ changes: PL.changes.filter((x) => x.id !== t.dataset.id) }); renderSheet(); break;
      case 'note-add': addNote(o, s); break;
      case 'task-done': savePlanner({ tasks: PL.tasks.map((k) => (k.id === t.dataset.id ? { ...k, done: true, doneAt: Date.now() } : k)) }); renderSheet(); break;
      case 'do-online':
        if (s.form.link && !isLink(s.form.link)) { s.error = 'Use a full https:// meeting link.'; renderSheet(); break; }
        s.sub = null; setChange(o, { type: 'online', sessionId: o.sessionId, date: o.date, link: s.form.link }); break;
      case 'do-move': case 'do-replace': {
        const f = s.form;
        s.error = !f.date ? 'Pick a date.' : !f.start || !f.end || f.end <= f.start ? 'The end time has to be after the start.' : f.link && !isLink(f.link) ? 'Use a full https:// meeting link.' : '';
        if (s.error) { renderSheet(); break; }
        if (act === 'do-move') { setChange(o, { type: 'moved', sessionId: o.sessionId, date: o.date, toDate: f.date, start: f.start, end: f.end, venue: f.venue, link: f.link }); s.sub = null; } else {
          savePlanner({ changes: [...PL.changes, { id: newId('x'), type: 'replacement', classId: o.classId, date: f.date, start: f.start, end: f.end, venue: f.venue, link: f.link, note: f.note, kind: f.kind || 'lecture', section: f.section || '' }] });
          closeSheet();
        }
        break;
      }
      case 'add-sess': s.draft.sessions.push(blankSession(s.draft.sessions.at(-1))); renderSheet(); break;
      case 'del-sess': s.draft.sessions.splice(Number(t.dataset.i), 1); renderSheet(); break;
      case 'del-class': s.confirmDel = true; renderSheet(); break;
      case 'del-no': s.confirmDel = false; renderSheet(); break;
      case 'del-yes': {
        const id = s.draft.id; const sids = new Set((PL.classes.find((c) => c.id === id)?.sessions || []).map((x) => x.id));
        savePlanner({ classes: PL.classes.filter((c) => c.id !== id), changes: PL.changes.filter((x) => x.classId !== id && !sids.has(x.sessionId)), tasks: PL.tasks.map((x) => (x.classId === id ? { ...x, classId: null } : x)) });
        closeSheet(); break;
      }
      case 'add-break': { const b = s.draft.breaks.at(-1); s.draft.breaks.push({ label: 'Mid-semester break', start: b ? Planner.addDays(b.end, 7) : s.draft.start || Planner.today(), end: b ? Planner.addDays(b.end, 13) : Planner.addDays(s.draft.start || Planner.today(), 6) }); renderSheet(); break; }
      case 'del-break': s.draft.breaks.splice(Number(t.dataset.i), 1); renderSheet(); break;
      case 'export': hub.exportPlanner(); break;
      case 'import': {
        if (PL.classes.length && !(s?.type === 'semester' && s.confirmImport)) { if (s?.type === 'semester') { s.confirmImport = true; s.error = 'Importing replaces your current timetable (your tasks stay). Click Import again to go ahead.'; renderSheet(); } else openSheet({ type: 'semester', draft: structuredClone(PL.semester), confirmImport: true, error: 'Importing replaces your current timetable (your tasks stay). Click Import again to go ahead.' }); break; }
        const r = await hub.importPlanner();
        if (r?.error) { if (st.sheet) { st.sheet.error = r.error; renderSheet(); } else openSheet({ type: 'semester', draft: structuredClone(PL.semester), error: r.error }); } else if (r?.planner) closeSheet(); // main broadcasts the new planner
        break;
      }
      default: break;
    }
  });
  root.addEventListener('input', (e) => {
    const f = e.target.dataset.f; const s = st.sheet; if (!f || !s) return;
    const v = e.target.value;
    if (s.type === 'add') {
      s.form[f] = v;
      if (s.what === 'quiz' && f === 'date') { s.form.occ = Planner.occurrencesOn(v, PL).find((o) => o.live)?.key || ''; renderSheet(); } // that day's classes
      return;
    }
    if (s.type === 'occ') { s.form[f] = v; const cl = $('.clash', sheet); const o = findOcc(s.key, s.date); if (cl && o && ['date', 'start', 'end'].includes(f)) cl.textContent = clashText(o, s); return; }
    const parts = f.split('.');
    if (parts[0] === 's') s.draft.sessions[parts[1]][parts[2]] = parts[2] === 'day' ? Number(v) : v;
    else if (parts[0] === 'b') s.draft.breaks[parts[1]][parts[2]] = v;
    else s.draft[f] = v;
  });
  root.addEventListener('change', (e) => { if (attChange(e.target)) return; if (e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const s = st.sheet; if (!s) return;
    if (s.type === 'add') { if (saveAdd(s)) closeSheet(); return; }
    if (s.type === 'class') {
      const d = s.draft;
      s.error = !d.code.trim() && !d.name.trim() ? 'Give the class a code or a name.'
        : d.sessions.some((x) => !x.start || !x.end || x.end <= x.start) ? 'Each session needs an end time after its start time.'
          : d.sessions.some((x) => x.mode === 'online' && x.link && !isLink(x.link)) ? 'Meeting links need to be full https:// addresses.'
            : (d.course || '').trim() && !isLink(d.course.trim()) ? `The ${lmsName()} link has to start with https://` : '';
      if (s.error) { renderSheet(); return; }
      const { course, notes, ...rest } = d; const co = (course || '').trim(); const no = (notes || '').trim(); // empty ones aren't kept
      const clean = { ...rest, code: d.code.trim(), name: d.name.trim() || d.code.trim(), ...(co ? { course: co } : null), ...(no ? { notes: no } : null) };
      savePlanner({ classes: s.isNew ? [...PL.classes, clean] : PL.classes.map((c) => (c.id === d.id ? clean : c)) });
      if (s.isNew && !PL.semester.start) { openSheet({ type: 'semester', draft: structuredClone(PL.semester), error: '' }); return; } // first class: next, the semester dates
      closeSheet();
    } else if (s.type === 'semester') {
      const d = s.draft;
      s.error = d.start && d.end && d.end < d.start ? 'The last day has to be after the first.' : d.breaks.some((b) => !b.start || !b.end || b.end < b.start) ? 'Each break needs a start and an end date.' : '';
      if (s.error) { renderSheet(); return; }
      savePlanner({ semester: { ...d, start: d.start || null, end: d.end || null } });
      if (d.start && Planner.today() < d.start) st.first = Planner.startOfWeek(d.start, WEEK_START);
      closeSheet();
    }
  });
  function addNote(o, s) {
    const i = $('.on-input', sheet); const text = (i?.value || '').trim(); const tag = s.noteTag || 'quiz';
    if (!text && (tag === 'other' || tag === 'bring')) { i?.focus(); return; }
    const at = s.noteFor === 'next' ? nextOcc(o) || o : o;
    savePlanner({ changes: [...PL.changes, { id: newId('x'), type: 'note', classId: o.classId, ref: at.ref, date: at.date, tag, note: text }] });
    if (at !== o) globalThis.showNotice?.({ kind: 'success', title: `Added to ${classLabel(o.cls)} on ${fmtDate(at.date, true)}` });
    s.noteFor = 'this'; renderSheet();
  }
  root.addEventListener('keydown', (e) => {
    if (e.target.classList?.contains('on-input') && e.key === 'Enter') { e.preventDefault(); const s = st.sheet; const o = s && findOcc(s.key, s.date); if (o) addNote(o, s); return; }
    const box = e.target.closest?.('.ot-add'); if (!box || e.key !== 'Enter') return;
    e.preventDefault(); const text = box.value.trim(); if (!text) return;
    savePlanner({ tasks: [{ id: newId('t'), text, done: false, due: box.dataset.due || null, classId: box.dataset.taskFor, created: Date.now(), doneAt: null }, ...PL.tasks] });
    box.value = ''; renderSheet(); $('.ot-add', sheet)?.focus();
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st.sheet) { e.stopPropagation(); if (st.sheet.sub) { st.sheet.sub = null; renderSheet(); } else closeSheet(); } });

  const tooNarrow = () => root.clientWidth > 0 && root.clientWidth < scaled(470);
  let lastWeekStart = WEEK_START;
  function render() {
    if (lastWeekStart !== WEEK_START) { lastWeekStart = WEEK_START; st.first = Planner.startOfWeek(st.first, WEEK_START); }
    const { range, tag } = weekLabel(st.first, PL.semester);
    if (!st.month) st.month = monthOf(Planner.today());
    const monthName = (m) => { const p = Planner.parse(m); return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][p.getMonth()]} ${p.getFullYear()}`; };
    $('.lv-sub', root).textContent = !PL.classes.length ? 'Your weekly classes'
      : st.view === 'month' ? [monthName(st.month), PL.semester.name].filter(Boolean).join(' · ')
        : [tag, st.view === 'list' ? `from ${range.split(/–| – /)[0]}` : range, PL.semester.name].filter(Boolean).join(' · ');
    // Looking at another week or month: say so, with a way back (it's easy to miss that you scrolled away)
    const wks = Math.round(Planner.daysBetween(thisWeek(), st.first) / 7);
    const mos = (() => { const a = Planner.parse(monthOf(Planner.today())); const b = Planner.parse(st.month); return (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth(); })();
    const off = !PL.classes.length ? 0 : st.view === 'month' ? mos : wks;
    away.hidden = !off;
    if (!off) away.replaceChildren();
    else {
      const unit = st.view === 'month' ? 'month' : 'week'; const n = Math.abs(off);
      const rel = off === 1 ? `next ${unit}` : off === -1 ? `last ${unit}` : off > 0 ? `in ${n} ${unit}s` : `${n} ${unit}s ago`;
      away.innerHTML = `${btnSvg('cal')}<span>You’re looking at <b>${esc(st.view === 'month' ? monthName(st.month) : range)}</b> (${rel})</span><button class="btn small" data-act="this">Back to this ${unit}</button>`;
    }
    $('.tt-nav [data-act="prev"]', root).setAttribute('aria-label', st.view === 'month' ? 'Previous month' : 'Previous week');
    $('.tt-nav [data-act="next"]', root).setAttribute('aria-label', st.view === 'month' ? 'Next month' : 'Next week');
    $('.tt-nav [data-act="prev"]', root).title = $('.tt-nav [data-act="prev"]', root).getAttribute('aria-label');
    $('.tt-nav [data-act="next"]', root).title = $('.tt-nav [data-act="next"]', root).getAttribute('aria-label');
    $$('[data-view]', root).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === st.view)));
    $('.tt-tools', root).classList.toggle('bare', !PL.classes.length);
    const scroll = $('.tt-scroll', body)?.scrollTop;
    const view = st.view === 'week' && tooNarrow() ? 'list' : st.view; // a week grid doesn't fit a narrow pane (a month does, with dots only)
    $$('[data-view]', root).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === view)));
    body.innerHTML = !PL.classes.length ? emptyHtml() : view === 'week' ? weekHtml() : view === 'month' ? monthHtml() : listHtml();
    body.className = `tt-body ${PL.classes.length ? view : 'none'}`;
    if (view === 'week') {
      layoutWeek();
      const sc = $('.tt-scroll', body);
      if (sc) sc.scrollTop = scroll ?? Math.max(0, (Math.min(...$$('.tt-block', body).map((b) => Number(b.dataset.top)), 1) - 0.5) * HOUR);
    } else { paint(body); const mg = $('.mg', body); if (mg) mg.style.setProperty('--weeks', mg.dataset.weeks); } // the page's CSP allows no style attributes
    if (st.sheet) renderSheet();
  }
  // re-draw when the pane gets narrow or wide enough to switch between week and list, or when the UI scale changes
  let shape = '';
  new ResizeObserver(() => { const s = `${tooNarrow()}:${scaled(56)}`; if (s !== shape) { const first = !shape; shape = s; if (!first) render(); } }).observe(root);
  render();
  // Search (Ctrl+K) opens things here: a day's week, a class page, one meeting, an exam or event
  const show = (date) => { st.first = Planner.startOfWeek(date, WEEK_START); st.month = monthOf(date); if (st.view === 'list') st.view = 'week'; render(); };
  return {
    render, tick, show,
    openClass: (id) => { if (PL.classes.some((c) => c.id === id)) openSheet({ type: 'hub', id }); },
    openOcc: (key, date) => { show(date); const o = findOcc(key, date); if (o) openSheet({ type: 'occ', key: o.key, date: o.date }); },
    editItem: (id) => { const t = PL.tasks.find((x) => x.id === id); if (t?.due) show(t.due); editItem(id); },
  };
}
