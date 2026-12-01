'use strict';
/* global hub, $, h, esc, btnSvg, BY, DL, status, statusInfo, visible, renderStatus, openPane, renderDownloads */
/* eslint-disable no-unused-vars */
// Notices: one clear place for what's happening. Progress (downloads, signing in), results (saved, copied, downloaded)
// and errors (with what to do next). They live at the bottom of the sidebar, which web pages never cover.
// Progress updates in place, successes fade after a few seconds, errors stay until you close them.

const NOTICES = new Map(); // id -> {id, kind, title, detail, progress, actions, pane, ts}
const NOTICE_ICON = { info: 'info', success: 'check', error: 'warn', progress: 'download', busy: 'reload' };
const NOTICE_LIFE = { success: 4500, info: 6000 };
let noticeSeq = 0;

// showNotice({ id?, kind: 'info'|'success'|'error'|'progress'|'busy', title, detail?, progress? 0..1, actions? [{label, run}], pane? })
function showNotice(n) {
  const id = n.id || `n${++noticeSeq}`;
  const prev = NOTICES.get(id);
  clearTimeout(prev?.timer);
  const next = { ...prev, ...n, id, ts: Date.now() };
  // something went wrong: offer to report it, filled in (v4, 8e). Not for being offline, which isn't a bug.
  if (next.kind === 'error' && id !== 'net' && typeof reportAction === 'function' && !(next.actions || []).some((a) => a.label === 'Report')) next.actions = [...(next.actions || []), reportAction(next)].slice(-3);
  NOTICES.set(id, next);
  // something new started: nudge the Activity button, where it shows
  if (isLive(next) && !(prev && isLive(prev))) { const b = $('#dlBtn'); b?.classList.remove('bump'); void b?.offsetWidth; b?.classList.add('bump'); }
  // sticky ones wait for you (they ask you something)
  if (NOTICE_LIFE[next.kind] && !next.sticky) next.timer = setTimeout(() => dismissNotice(id), NOTICE_LIFE[next.kind]);
  drawNotices();
  if (next.pane && BY[next.pane]) renderStatus(next.pane);
  return id;
}
function dismissNotice(id) {
  const n = NOTICES.get(id); if (!n) return;
  clearTimeout(n.timer); NOTICES.delete(id); drawNotices();
  if (n.pane && BY[n.pane]) renderStatus(n.pane);
}
const paneNotice = (id) => [...NOTICES.values()].reverse().find((n) => n.pane === id && (n.kind === 'busy' || n.kind === 'progress' || n.kind === 'error'));

// Things still happening (downloads, signing in, an update downloading) live in Activity (the sidebar button and its
// panel, settings.js), so they don't stack up here. The sidebar shows what just happened and what needs you.
const isLive = (n) => n.kind === 'progress' || n.kind === 'busy';
const liveNotices = () => [...NOTICES.values()].filter(isLive).sort((a, b) => a.ts - b.ts);

function drawNotices() {
  const box = $('#notices');
  if (box) {
    const list = [...NOTICES.values()].filter((n) => !isLive(n)).sort((a, b) => (a.kind === 'error') - (b.kind === 'error') || a.ts - b.ts).slice(-4); // newest at the bottom, errors last
    box.hidden = !list.length;
    drawNoticeList(box, list);
  }
  if (typeof renderDownloads === 'function') renderDownloads(); // Activity: its button and, when open, its panel
}

// Draws notices as cards into `box`. Progress ticks (4 a second) only change text and bars: those are patched in place,
// so a button you're pressing isn't swapped out under the pointer. Rebuilt only when the set of notices, their kinds or
// their buttons change.
function drawNoticeList(box, list) {
  const sig = list.map((n) => `${n.id}|${n.kind}|${n.detail ? 1 : 0}|${n.progress != null ? (n.progress < 0 ? -1 : 1) : 0}|${(n.actions || []).map((a) => a.label).join(',')}`).join('\n');
  if (sig === box.dataset.sig && box.children.length === list.length) {
    list.forEach((n, i) => fillNotice(box.children[i], n));
    return;
  }
  box.dataset.sig = sig;
  box.replaceChildren(...list.map((n) => {
    const el = h('div', { class: `notice ${n.kind}`, role: n.kind === 'error' ? 'alert' : 'status' },
      `<span class="n-ico${n.kind === 'busy' ? ' spin' : ''}">${btnSvg(NOTICE_ICON[n.kind] || 'info')}</span>
       <div class="n-main"><div class="n-title"></div>${n.detail ? '<div class="n-detail"></div>' : ''}
         ${n.progress != null ? `<div class="n-bar${n.progress < 0 ? ' indeterminate' : ''}"><i></i></div>` : ''}
         ${n.actions?.length ? `<div class="n-acts">${n.actions.map((a, i) => `<button class="link" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}</div>
       <button class="n-x" aria-label="Dismiss">${btnSvg('close')}</button>`);
    fillNotice(el, n);
    el.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { const a = (NOTICES.get(n.id) || n).actions[Number(b.dataset.i)]; a.run(); if (!a.keep) dismissNotice(n.id); }));
    $('.n-x', el).onclick = () => dismissNotice(n.id);
    return el;
  }));
}
function fillNotice(el, n) {
  $('.n-title', el).textContent = n.title;
  if (n.detail) $('.n-detail', el).textContent = n.detail;
  const bar = $('.n-bar i', el); if (bar && n.progress >= 0) bar.style.width = `${Math.round(n.progress * 100)}%`;
  el.title = [n.title, n.detail].filter(Boolean).join('\n');
}

// ---------- sources ----------
// main: signing in, clipboard, import/export, anything else it wants you to know
// notices from main can't carry functions: their actions say what to do instead
const mainAction = (a) => (a.run ? a : { ...a, run: () => { if (a.settings) hub.setSettings(a.settings).then(applyPayload); if (a.close) closePane(a.close); if (a.open) hub.openLink(a.open); if (a.mark) markMeeting(a.mark, a.mark.status); } });
hub.onNotice?.((n) => { if (n.dismiss) dismissNotice(n.dismiss); else showNotice(n.actions ? { ...n, actions: n.actions.map(mainAction) } : n); });

// downloads: progress while they run, then the result with what you can do next
const dlSeen = new Map();
hub.onDownload((d) => {
  const id = `dl:${d.id}`;
  if (d.removed) { dismissNotice(id); return; }
  const cur = { ...DL.get(d.id), ...d };
  const was = dlSeen.get(d.id); dlSeen.set(d.id, cur.state);
  if (cur.state === 'progressing' || cur.state === 'paused') {
    showNotice({ id, kind: 'progress', title: `${cur.state === 'paused' ? 'Paused' : 'Downloading'} ${cur.name || 'a file'}`,
      detail: cur.total ? `${Math.round((100 * cur.received) / cur.total)}% of ${(cur.total / 1048576).toFixed(1)} MB` : 'Starting…',
      progress: cur.total ? cur.received / cur.total : -1, actions: [{ label: 'Cancel', run: () => hub.download(d.id, 'cancel') }] });
  } else if (cur.state === 'completed' && was && was !== 'completed') {
    showNotice({ id, kind: 'success', title: `Downloaded ${cur.name}`, detail: 'Saved to your downloads folder.',
      actions: [...(cur.viewable ? [{ label: 'View', run: () => hub.viewDownload(d.id, 'beside') }] : [{ label: 'Open', run: () => hub.download(d.id, 'open') }]), { label: 'Show in folder', run: () => hub.download(d.id, 'show') }] });
  } else if (cur.state === 'interrupted' && was !== 'interrupted') {
    showNotice({ id, kind: 'error', title: `${cur.name || 'A download'} didn’t finish`, detail: 'The connection dropped, or the file is no longer there.', actions: [{ label: 'Try again', run: () => hub.download(d.id, 'retry') }] });
  } else if (cur.state === 'cancelled') dismissNotice(id);
});

// apps that fail while you're looking elsewhere (the pane itself explains it when it's on screen)
hub.onStatus(({ id, status: st }) => {
  const nid = `app:${id}`; const name = BY[id]?.name || 'An app';
  if (st === 'crashed' || st === 'error' || st === 'hung') {
    if (visible().includes(id)) return;
    showNotice({ id: nid, kind: 'error', title: st === 'hung' ? `${name} isn’t responding` : st === 'crashed' ? `${name} stopped working` : `${name} couldn’t load`,
      detail: st === 'error' ? 'It will retry by itself when it can.' : 'Reloading usually fixes it. You stay signed in.', actions: [{ label: 'Reload', run: () => hub.retry(id) }, { label: 'Show', run: () => openPane(id) }] });
  } else if (st === 'ready') dismissNotice(nid);
});

// the network
const offlineNotice = () => showNotice({ id: 'net', kind: 'error', title: 'You’re offline', detail: 'Your apps will reload by themselves when the connection is back.' });
window.addEventListener('offline', offlineNotice);
window.addEventListener('online', () => showNotice({ id: 'net', kind: 'success', title: 'Back online', detail: 'Reloading anything that didn’t load.' }));
if (!navigator.onLine) setTimeout(offlineNotice, 500);

// updates: a quiet heads-up when one is out, progress while it installs, then a restart button
let updSeen = null;
hub.onUpdate?.((u) => {
  const id = 'update';
  if (u.phase === 'available' && updSeen !== `a${u.latest}`) {
    updSeen = `a${u.latest}`;
    showNotice({ id, kind: 'info', title: `WakeUp ${u.latest} is out`, detail: (u.notes || '').split('\n').filter(Boolean).slice(0, 2).join(' · ') || 'One click to update.',
      actions: [{ label: 'Update now', run: () => hub.update('install') }, { label: 'Later', run: () => {} }] });
    clearTimeout(NOTICES.get(id)?.timer); // stays until you choose
  } else if (u.phase === 'downloading') {
    showNotice({ id, kind: 'progress', title: `Downloading WakeUp ${u.latest}`, detail: `${Math.round((u.progress || 0) * 100)}%`, progress: u.progress || 0, actions: [{ label: 'Cancel', run: () => hub.update('cancel') }] });
  } else if (u.phase === 'installing') {
    showNotice({ id, kind: 'busy', title: `Installing WakeUp ${u.latest}…` });
  } else if (u.phase === 'ready') {
    showNotice({ id, kind: 'success', title: `WakeUp ${u.latest} is ready`, detail: 'Restart to finish. Your apps and layout come back as they are.', actions: [{ label: 'Restart now', run: () => hub.update('restart') }] });
    clearTimeout(NOTICES.get(id)?.timer);
  } else if (u.phase === 'error' && NOTICES.has(id)) {
    showNotice({ id, kind: 'error', title: 'The update didn’t install', detail: `${u.error || ''} Nothing was changed.`.trim(), actions: [{ label: 'Try again', run: () => hub.update('install') }] });
  }
});
