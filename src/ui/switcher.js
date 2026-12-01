'use strict';
/* global $, $$, esc, glyph, btnSvg, svg, MARK, MARK_VB, SV, FILES, L, leaves, BY, openPane, showToday, toggleSettings, toggleDownloads, takeShot, popOut, openSplitMenu, closeOverlay, showOverlay, KEYS_HTML, visible,
   Search, Planner, PL, WEEK_START, Focus, SECTIONS, setTab, paneEls, classIcon, fmtDate, plannerListeners, pickArea */
/* eslint-disable no-unused-vars */
// Ctrl+K (or /): search everything. With nothing typed: apps, splits, files and actions. Typing also searches the
// planner (classes, tasks, exams, events, notes, dates) through search-core.js, grouped. Arrows + Enter to go.

const splitTitle = (s) => leaves(s.tile).map((id) => BY[id]?.name || '').filter(Boolean).join(' + ');
// Apps, splits, files and actions: listed as they are with nothing typed, and searched with the planner once you type
function switcherItems() {
  const items = [{ k: 'today', label: 'Today', hint: 'Start screen', icon: svg(MARK, MARK_VB, 'none'), run: showToday, group: 'apps' }];
  for (const s of SV) items.push({ k: s.id, label: s.name, hint: s.kind === 'local' ? 'Built in' : 'App', icon: glyph(s), color: s.color, run: () => openPane(s.id), group: 'apps', keywords: 'open' });
  L.splits.forEach((s) => items.push({ k: `split:${splitTitle(s)}`, label: splitTitle(s), hint: 'Split', icon: btnSvg('split'), run: () => openPane(s.focused), group: 'apps', keywords: 'open' }));
  for (const f of FILES) items.push({ k: f.id, label: f.name, hint: 'Open file', icon: glyph(f), color: f.color, run: () => openPane(f.id), group: 'apps', keywords: 'open document' });
  const focused = L.focused && visible().includes(L.focused) ? BY[L.focused] : null;
  const focusOn = Focus.state().phase !== 'idle';
  items.push(
    { k: 'shot-all', label: 'Take a screenshot of everything', hint: 'Ctrl+Shift+S', icon: btnSvg('camera'), run: () => takeShot('all') },
    { k: 'shot-area', label: 'Screenshot an area you select', hint: 'Action', icon: btnSvg('crop'), run: () => pickArea() },
    ...(focused ? [
      { k: 'shot-app', label: `Screenshot ${focused.name}`, hint: 'Action', icon: btnSvg('camera'), run: () => takeShot('app') },
      { k: 'split-with', label: `Split ${focused.name} with…`, hint: 'Action', icon: btnSvg('split'), run: () => openSplitMenu(focused.id) },
      { k: 'pop', label: `Pop out ${focused.name}`, hint: 'Ctrl+Shift+O', icon: btnSvg('popout'), run: () => popOut(focused.id) },
    ] : []),
    focusOn ? { k: 'focus-stop', label: 'Stop focus', hint: 'Action', icon: btnSvg('target'), run: () => Focus.act('stop'), keywords: 'timer pomodoro' }
      : { k: 'focus-start', label: 'Start focus', hint: `${Focus.lengths().focus} min`, icon: btnSvg('target'), run: () => Focus.act('start'), keywords: 'timer pomodoro study' },
    { k: 'downloads', label: 'Activity and downloads', hint: 'Ctrl+J', icon: btnSvg('download'), run: () => toggleDownloads(true) },
    { k: 'settings', label: 'Settings', hint: 'Ctrl+,', icon: btnSvg('settings'), run: () => toggleSettings(true) },
    { k: 'help', label: 'Keyboard shortcuts', hint: 'Ctrl+/', icon: btnSvg('help'), run: openHelp },
  );
  // every settings section, found by typing ("updates", "settings appearance"); not listed with nothing typed
  for (const [tab, name] of SECTIONS) items.push({ k: `set:${tab}`, label: `Settings: ${name}`, hint: 'Settings', icon: btnSvg('settings'), run: () => { setTab = tab; toggleSettings(true); }, hidden: true });
  return items;
}

// A planner result opens the timetable or tasks, then the thing itself
function openInView(paneId, fn) {
  openPane(paneId);
  const go = (n) => { const v = paneEls.get(paneId)?._view; if (v) fn(v); else if (n) requestAnimationFrame(() => go(n - 1)); };
  go(5);
}
const SEARCH_ICON = { classnote: 'edit', note: 'edit', task: 'check', exam: 'exam', event: 'cal', day: 'cal' };
function planHit(it) {
  const cls = it.classId ? PL.classes.find((c) => c.id === it.classId) : null;
  const icon = SEARCH_ICON[it.kind] ? btnSvg(SEARCH_ICON[it.kind]) : cls ? classIcon(cls) : btnSvg('cal');
  const color = (it.kind === 'class' || it.kind === 'meeting') && cls ? cls.color : null;
  const hint = it.kind === 'day' ? it.sub : [it.sub, it.date && it.kind !== 'note' && it.kind !== 'meeting' ? fmtDate(it.date) : ''].filter(Boolean).join(' · ');
  const run = {
    class: () => openInView('timetable', (v) => v.openClass(it.classId)),
    classnote: () => openInView('timetable', (v) => v.openClass(it.classId)),
    task: () => openInView('tasks', (v) => v.reveal(it.id)),
    exam: () => openInView('timetable', (v) => v.editItem(it.id)),
    event: () => openInView('timetable', (v) => v.editItem(it.id)),
    note: () => openInView('timetable', (v) => { const n = PL.changes.find((x) => x.id === it.id); if (n) v.openOcc(`${n.ref}@${n.date}`, n.date); }),
    meeting: () => openInView('timetable', (v) => v.openOcc(it.key, it.date)),
    day: () => openInView('timetable', (v) => v.show(it.date)),
  }[it.kind];
  return { k: `p:${it.kind}:${it.id}`, label: it.title, hint, icon, color, run, done: it.done };
}

function openSwitcher() {
  const items = switcherItems(); let sel = 0; let shown = items;
  const extra = items.map((i) => ({ kind: 'app', id: i.k, title: i.label, sub: i.hint, keywords: i.keywords || '', group: i.group || 'actions', groupLabel: i.group ? 'Apps' : 'Actions', ref: i }));
  let index = Search.build(PL);
  const box = showOverlay(`<div class="switcher" role="dialog" aria-label="Search"><div class="sw-input">${btnSvg('search')}<input placeholder="Search classes, tasks, notes, dates, apps…" aria-label="Search" spellcheck="false" autocomplete="off"><kbd>Esc</kbd></div><ul class="sw-list" role="listbox"></ul><div class="sw-foot">Try a class code, “quiz”, “tomorrow” or “week 7”</div></div>`);
  const input = $('input', box); const list = $('.sw-list', box);
  const row = (i, n) => `<li role="option" aria-selected="${n === sel}" data-n="${n}"${i.done ? ' class="done"' : ''}><span class="sw-ico"${i.color ? ` data-c="${esc(i.color)}"` : ''}>${i.icon}</span><span class="sw-label">${esc(i.label)}</span><span class="sw-hint">${esc(i.hint)}</span></li>`;
  const clampSel = (n) => Math.max(0, Math.min(shown.length - 1, n));
  const draw = () => {
    const q = input.value.trim();
    let html = '';
    sel = Math.max(0, sel);
    if (!q) { shown = items.filter((i) => !i.hidden); sel = clampSel(sel); html = shown.map(row).join(''); } else {
      const r = Search.search(index, q, { planner: PL, today: Planner.today(), semester: PL.semester, weekStart: WEEK_START, extra, limit: 6 });
      shown = [];
      const hits = r.groups.map((g) => ({ label: g.label, list: g.items.map((it) => it.ref || planHit(it)) }));
      const total = hits.reduce((a, g) => a + g.list.length, 0);
      sel = Math.max(0, Math.min(total - 1, sel));
      for (const g of hits) {
        html += `<li class="sw-group" role="presentation">${esc(g.label)}</li>`;
        for (const i of g.list) { html += row(i, shown.length); shown.push(i); }
      }
      if (!shown.length) html = '<li class="sw-none">Nothing matches. Try fewer letters, a class code or a day.</li>';
    }
    list.innerHTML = html;
    for (const li of $$('[data-c]', list)) li.style.setProperty('--c', li.dataset.c);
    $('[aria-selected="true"]', list)?.scrollIntoView({ block: 'nearest' });
  };
  const go = (n) => { const i = shown[n]; if (!i) return; closeOverlay(); i.run(); };
  input.addEventListener('input', () => { sel = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = clampSel(sel + 1); draw(); } else if (e.key === 'ArrowUp') { e.preventDefault(); sel = clampSel(sel - 1); draw(); } else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
  });
  list.addEventListener('click', (e) => { const li = e.target.closest('[data-n]'); if (li) go(Number(li.dataset.n)); });
  list.addEventListener('pointermove', (e) => { const li = e.target.closest('[data-n]'); if (li && Number(li.dataset.n) !== sel) { sel = Number(li.dataset.n); draw(); } });
  // the planner changed while the box is open (sync): search the new one
  const dlg = $('.switcher', box);
  const onPlan = () => { if (!dlg.isConnected) { plannerListeners.delete(onPlan); return; } index = Search.build(PL); if (input.value.trim()) draw(); };
  plannerListeners.add(onPlan);
  draw(); input.focus();
}

function openHelp() {
  showOverlay(`<div class="help-sheet" role="dialog" aria-label="Keyboard shortcuts"><div class="ed-head"><h3>Keyboard shortcuts</h3><button class="hbtn" data-act="close-overlay" aria-label="Close">${btnSvg('close')}</button></div>${KEYS_HTML}</div>`);
}
