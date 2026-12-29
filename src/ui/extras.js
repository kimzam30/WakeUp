'use strict';
/* global hub, $, esc, btnSvg, row, group, SET, META, APPS, SYNC, setTab:writable, settingsOpen, renderSettings, toggleSettings, showNotice, OcrCore */
// v4 Phase 8 in Settings: Timetable → "In other calendars" (8b), "Deadlines from Ebwise" and "From a screenshot" (8d);
// Help & feedback (8e). Main does the work (src/extras.js); this draws it. Own controls use data-x, so the settings
// page's handlers (data-k, data-act) never see them.

let CAL = null; // { link, tasks, signedIn, error, busy, copied }
let LMSS = null; // { connected, label, site, last, error, moodle, hasLms, busy, paste }
let OCR = null; // { rows: [{...row, on}], file, busy, added }
let FB = null; // the form: { kind, message, email, includeDetails, shot, details, showDetails, busy, sent, queued, error }
let REPORTS = null; // { list, error } your reports (signed in)
const xsw = (name, on, label) => `<button class="switch" role="switch" aria-checked="${!!on}" data-x="toggle" data-name="${name}" aria-label="${esc(label)}"><span></span></button>`;
const xbtn = (x, label, cls = '', extra = '') => `<button class="btn small ${cls}" data-x="${x}"${extra}>${label}</button>`;
const reload = (tab) => { if (settingsOpen && setTab === tab) renderSettings(); };
const xago = (ts) => { if (!ts) return 'never'; const m = Math.round((Date.now() - ts) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(ts).toLocaleDateString(); };

// ---- Timetable tab ------------------------------------------------------------------------------------------------
function calendarGroup() {
  if (!CAL) { CAL = { busy: true }; hub.calendar('status').then((r) => { CAL = r; reload('timetable'); }); }
  const c = CAL;
  const live = c.signedIn === false
    ? row('Show in Google Calendar', 'Sign in with Google first (Settings → General → Sync). The link shows your timetable from the cloud, so it stays up to date.')
    : c.link
      ? row('Your calendar link', `Google Calendar, Apple Calendar and Outlook can all subscribe to it. Google refreshes it every few hours, so new changes can take a while to appear. Anyone with the link can see your timetable.${c.copied ? ' <b>Copied.</b>' : ''}`,
        `${xbtn('cal-google', 'Open Google Calendar', 'primary')}${xbtn('cal-copy', 'Copy link')}`)
        + row('Include tasks with a due date', 'Exams and events are always in it.', xsw('cal-tasks', c.tasks, 'Include tasks'))
        + row('Stop sharing', 'The link stops working everywhere. You can make a new one any time.', xbtn('cal-stop', 'Stop sharing', 'danger'))
      : row('Show in Google Calendar', 'Get a private link your calendar app subscribes to: every class, cancellation, replacement, quiz and exam, kept up to date.', xbtn('cal-create', c.busy ? 'Working…' : 'Get my link', 'primary', c.busy ? ' disabled' : ''));
  return group('In other calendars', live
    + row('Download a calendar file', 'A one-time copy (.ics) for any calendar app. It doesn’t update by itself.', xbtn('cal-download', 'Download .ics'))
    + (c.error ? `<p class="form-error" role="alert">${esc(c.error)}</p>` : ''));
}

function deadlinesGroup() {
  if (!LMSS) { LMSS = { busy: true }; hub.lms('status').then((r) => { LMSS = r; reload('timetable'); }); }
  const s = LMSS; const site = esc(s.site || 'your learning site');
  if (s.busy && !s.site) return '';
  if (!s.hasLms && !s.connected && !s.paste) {
    return group('Deadlines', row('Deadlines from a calendar link', 'If your learning site gives you a calendar link, paste it and WakeUp adds the deadlines to Tasks.', xbtn('lms-paste-open', 'Paste a link')));
  }
  let body;
  if (s.connected) {
    body = row(`Connected to ${site}`, `Checked ${xago(s.last)} (${esc(s.label)}). WakeUp checks again when it starts and every 6 hours. Tasks you change or delete stay the way you left them.`,
      `${xbtn('lms-refresh', s.busy ? 'Checking…' : 'Check now', '', s.busy ? ' disabled' : '')}${xbtn('lms-disconnect', 'Disconnect')}`);
  } else if (s.paste) {
    body = `<form class="app-form" data-form="x-lms" novalidate><div class="fields"><label class="wide"><span>Calendar link</span><input name="xFeed" type="url" placeholder="https://… or webcal://…" required></label></div>
      <p class="set-desc">${s.moodle ? `In ${site}: Calendar → Import or export calendars → Export calendar → All courses, Recent and upcoming → Get calendar URL.` : 'Look for “Export calendar”, “Subscribe” or “iCal” on your learning site.'} The link is kept encrypted on this computer.</p>
      <div class="actions left"><button class="btn small primary" type="submit"${s.busy ? ' disabled' : ''}>${s.busy ? 'Connecting…' : 'Connect'}</button>${xbtn('lms-paste-close', 'Cancel', '', ' type="button"')}</div></form>`;
  } else {
    body = row(`Connect ${site} deadlines`, s.moodle ? `WakeUp asks ${site} for your calendar link, using the sign-in you already have in WakeUp, and adds assignments and quizzes to Tasks, linked to their class.` : 'Paste your learning site’s calendar link and WakeUp adds the deadlines to Tasks.',
      `${s.moodle ? xbtn('lms-connect', s.busy ? 'Connecting…' : `Connect ${site} deadlines`, 'primary', s.busy ? ' disabled' : '') : ''}${xbtn('lms-paste-open', s.moodle ? 'Paste a link instead' : 'Paste a calendar link')}`);
  }
  return group('Deadlines', body + (s.error ? `<p class="form-error" role="alert">${esc(s.error)}</p>` : ''));
}

const DAY_OPTS = [1, 2, 3, 4, 5, 6, 0];
function screenshotGroup() {
  if (!OCR || (!OCR.rows && !OCR.busy)) {
    return group('From a screenshot', row('Read your timetable from a picture', `Pick a screenshot of your timetable. WakeUp reads it on this computer${OCR?.added != null ? ` (last time: ${OCR.added} added)` : ''} and shows what it found before adding anything.`, xbtn('ocr-pick', 'Pick a screenshot…')));
  }
  if (OCR.busy) return group('From a screenshot', row('Reading your timetable…', 'The first time downloads text recognition (about 10 MB). After that it works offline.'));
  const rows = OCR.rows;
  if (!rows.length) return group('From a screenshot', row('No classes found', 'Try a sharper or larger screenshot, or add classes by hand in the timetable.', `${xbtn('ocr-pick', 'Try another…')}${xbtn('ocr-close', 'Close')}`));
  const opt = (v, list) => list.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${l}</option>`).join('');
  const days = DAY_OPTS.map((d) => [d, OcrCore.DAY_NAMES[d].slice(0, 3)]);
  const n = rows.filter((r) => r.on).length;
  return group('From a screenshot', `<div class="ocr-review"><p class="set-desc">Found in ${esc(OCR.file || 'the picture')}. Fix anything that’s wrong and untick what isn’t yours. Nothing is added until you press Add.</p>
    <table class="ocr-table"><thead><tr><th><span class="sr-only">Add</span></th><th>Code</th><th>Day</th><th>From</th><th>To</th><th>Kind</th><th>Room</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr data-i="${i}"${r.on ? '' : ' class="off"'}>
      <td><input type="checkbox" data-ocr="on"${r.on ? ' checked' : ''} aria-label="Add this one"></td>
      <td><input data-ocr="code" value="${esc(r.code)}" maxlength="20" aria-label="Course code"></td>
      <td><select data-ocr="day" aria-label="Day">${opt(r.day, days)}</select></td>
      <td><input type="time" data-ocr="start" value="${esc(r.start)}" aria-label="Starts"></td>
      <td><input type="time" data-ocr="end" value="${esc(r.end)}" aria-label="Ends"></td>
      <td><select data-ocr="kind" aria-label="Kind">${opt(r.kind, [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']])}</select></td>
      <td><input data-ocr="venue" value="${esc(r.venue)}" maxlength="80" aria-label="Room"></td></tr>`).join('')}
    </tbody></table>
    <div class="actions left">${xbtn('ocr-add', `Add ${n} class meeting${n === 1 ? '' : 's'}`, 'primary', n ? '' : ' disabled')}${xbtn('ocr-close', 'Cancel')}</div></div>`);
}
const timetableExtras = () => calendarGroup() + deadlinesGroup() + screenshotGroup();

// ---- Help & feedback ------------------------------------------------------------------------------------------------
const KIND_WORDS = [['bug', 'Something’s broken'], ['idea', 'I have an idea'], ['question', 'Question']];
const STATUS_WORDS = { new: ['Sent', ''], seen: ['Kim has seen it', 'info'], fixed: ['Fixed', 'good'], wontfix: ['Not planned', ''] };
function openFeedback(prefill = {}) {
  FB = { kind: 'bug', message: '', email: '', includeDetails: true, shot: null, ...prefill };
  hub.feedback('details').then((d) => { if (!FB) return; FB.details = d.details; FB.signedIn = d.signedIn; if (!FB.emailTouched) FB.email = d.email || ''; reload('help'); });
  setTab = 'help';
  if (!settingsOpen) toggleSettings(true); else renderSettings();
  setTimeout(() => $('#settings [data-fb="message"]')?.focus(), 50);
}
function feedbackForm() {
  const f = FB;
  if (f.sent) return group('', row(f.queued ? 'Saved. It goes out when you’re back online' : 'Thanks, it’s sent', f.kind === 'bug' ? 'Kim reads every report. If it gets fixed, What’s new says so.' : 'Kim reads every one.', xbtn('fb-new', 'Send another')));
  const seg = KIND_WORDS.map(([k, l]) => `<button type="button" role="radio" aria-checked="${f.kind === k}" data-x="fb-kind" data-v="${k}">${l}</button>`).join('');
  return `<section class="set-group"><h2>Tell Kim</h2><div class="set-card pad"><form class="app-form fb-form" data-form="x-fb" novalidate>
    <div class="seg" role="radiogroup" aria-label="What is it">${seg}</div>
    <label class="wide"><span>${f.kind === 'bug' ? 'What happened, and what did you expect?' : f.kind === 'idea' ? 'What would help you?' : 'Your question'}</span>
      <textarea data-fb="message" rows="5" maxlength="4000" required>${esc(f.message)}</textarea></label>
    <div class="fb-shot">${f.shot ? `<img src="${f.shot}" alt="Your screenshot">${xbtn('fb-shot-remove', 'Remove screenshot', '', ' type="button"')}` : xbtn('fb-shot', 'Attach a screenshot…', '', ' type="button"')}</div>
    <div class="set-row tight"><div class="set-text"><div class="set-title">Include app details</div><div class="set-desc">Version, system, your university and the last 50 lines of WakeUp’s log (emails and keys hidden). <button class="linkish" type="button" data-x="fb-details">${f.showDetails ? 'Hide' : 'See exactly what’s sent'}</button></div></div><div class="set-ctl">${xsw('fb-include', f.includeDetails, 'Include app details')}</div></div>
    ${f.showDetails ? `<pre class="fb-details">${esc(JSON.stringify(f.includeDetails ? f.details || {} : { version: META.version, app: 'desktop' }, null, 2))}</pre>` : ''}
    <label class="wide"><span>Email for a reply (optional)</span><input data-fb="email" type="email" maxlength="254" value="${esc(f.email)}" placeholder="you@example.com"></label>
    <p class="set-desc">${f.signedIn === false ? 'You’re not signed in: that’s fine, it’s sent without your account (up to 3 a day).' : 'Sent with your account, so you can see its status below.'}</p>
    <p class="form-error" role="alert">${esc(f.error || '')}</p>
    <div class="actions left"><button class="btn small primary" type="submit"${f.busy ? ' disabled' : ''}>${f.busy ? 'Sending…' : 'Send'}</button></div></form></div></section>`;
}
function reportsGroup() {
  if (SYNC && !SYNC.signedIn) return '';
  if (!REPORTS) { REPORTS = { busy: true }; hub.feedback('reports').then((r) => { REPORTS = r; reload('help'); reload('updates'); }); }
  if (!REPORTS.list?.length) return REPORTS.error ? group('Your reports', row('Couldn’t load them', esc(REPORTS.error))) : '';
  return group('Your reports', REPORTS.list.map((r) => {
    const [word, tone] = STATUS_WORDS[r.status] || STATUS_WORDS.new;
    return row(`<span class="fb-status ${tone}">${r.status === 'fixed' && r.fixed_in ? `Fixed in ${esc(r.fixed_in)}` : word}</span> ${esc(KIND_WORDS.find(([k]) => k === r.kind)?.[1] || '')}`,
      `${esc(r.message.slice(0, 160))}${r.message.length > 160 ? '…' : ''}${r.reply ? `<br><b>Kim:</b> ${esc(r.reply)}` : ''} · ${new Date(r.created_at).toLocaleDateString()}`);
  }).join(''));
}
function helpSection() {
  if (!FB) openFeedbackSilently();
  return feedbackForm() + reportsGroup();
}
function openFeedbackSilently() { FB = { kind: 'bug', message: '', email: '', includeDetails: true, shot: null }; hub.feedback('details').then((d) => { if (!FB) return; FB.details = d.details; FB.signedIn = d.signedIn; if (!FB.emailTouched) FB.email = d.email || ''; reload('help'); }); }
// Updates tab: "Fixed: the bug you reported", once this version has the fix
const newer = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function fixedForYou() {
  if (!REPORTS) reportsGroup();
  const fixed = (REPORTS?.list || []).filter((r) => r.status === 'fixed' && r.fixed_in && META.version && !newer(r.fixed_in, META.version));
  return fixed.length ? group('What’s new for you', fixed.slice(0, 3).map((r) => row(`Fixed in ${esc(r.fixed_in)}: the ${r.kind === 'bug' ? 'bug' : 'thing'} you reported`, esc(r.message.slice(0, 140)))).join('')) : '';
}

// a picture → WebP (smaller), at most 2 MB
function toWebp(dataUrl) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
      let q = 0.8; let out = c.toDataURL('image/webp', q);
      while (out.length > 2.6e6 && q > 0.3) { q -= 0.2; out = c.toDataURL('image/webp', q); }
      res(out.length <= 2.6e6 ? out : null);
    };
    img.onerror = () => res(null);
    img.src = dataUrl;
  });
}

// ---- events ---------------------------------------------------------------------------------------------------------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-x]'); if (!t || t.disabled || !t.closest('#settings')) return;
  const x = t.dataset.x;
  const cal = (action, arg) => { CAL = { ...CAL, busy: true, error: '' }; reload('timetable'); return hub.calendar(action, arg).then((r) => { CAL = r; reload('timetable'); return r; }); };
  const lms = (action, arg) => { LMSS = { ...LMSS, busy: true, error: '' }; reload('timetable'); return hub.lms(action, arg).then((r) => { LMSS = r; reload('timetable'); return r; }); };
  if (x === 'toggle') {
    const on = t.getAttribute('aria-checked') !== 'true'; const name = t.dataset.name;
    if (name === 'cal-tasks') cal('tasks', on);
    if (name === 'fb-include') { FB.includeDetails = on; renderSettings(); }
  } else if (x === 'cal-create') cal('create');
  else if (x === 'cal-stop') { if (confirm('Stop sharing your timetable? The link stops working in every calendar that uses it.')) cal('stop'); }
  else if (x === 'cal-copy') navigator.clipboard.writeText(CAL.link).then(() => { CAL.copied = true; reload('timetable'); });
  else if (x === 'cal-google') navigator.clipboard.writeText(CAL.link).then(() => { CAL.copied = true; reload('timetable'); hub.openLink('https://calendar.google.com/calendar/r/settings/addbyurl'); showNotice({ id: 'cal', kind: 'info', title: 'Your link is copied', detail: 'Paste it into “URL of calendar” in Google Calendar, then press Add calendar.' }); });
  else if (x === 'cal-download') hub.calendar('download', { tasks: !!CAL?.tasks }).then((r) => { if (r?.saved) showNotice({ kind: 'success', title: `Saved ${r.saved}`, detail: 'Open it with your calendar app to add your timetable.' }); });
  else if (x === 'lms-connect') lms('connect');
  else if (x === 'lms-refresh') lms('refresh');
  else if (x === 'lms-disconnect') lms('disconnect');
  else if (x === 'lms-paste-open') { LMSS = { ...LMSS, paste: true, error: '' }; renderSettings(); $('#settings [name="xFeed"]')?.focus(); }
  else if (x === 'lms-paste-close') { LMSS = { ...LMSS, paste: false, error: '' }; renderSettings(); }
  else if (x === 'ocr-pick') {
    OCR = { busy: true }; renderSettings();
    hub.ocr('pick').then((r) => { OCR = r && !r.error ? { rows: r.rows.map((row) => ({ ...row, on: true })), file: r.file } : { added: OCR?.added }; reload('timetable'); });
  } else if (x === 'ocr-close') { OCR = null; renderSettings(); }
  else if (x === 'ocr-add') {
    hub.ocr('add', OCR.rows.filter((r) => r.on)).then((r) => { showNotice({ kind: 'success', title: `Added ${r.added} class meeting${r.added === 1 ? '' : 's'}`, detail: 'Open the timetable to give each class its full name and colour.' }); OCR = { added: r.added }; reload('timetable'); });
  } else if (x === 'fb-kind') { FB.kind = t.dataset.v; renderSettings(); }
  else if (x === 'fb-details') { FB.showDetails = !FB.showDetails; renderSettings(); }
  else if (x === 'fb-shot') hub.feedback('shot').then(async (r) => { if (!r) return; if (r.error) { FB.error = r.error; renderSettings(); return; } FB.shot = await toWebp(r.png); if (!FB.shot) FB.error = 'That picture is too big. Try a smaller one.'; renderSettings(); });
  else if (x === 'fb-shot-remove') { FB.shot = null; renderSettings(); }
  else if (x === 'fb-new') { openFeedbackSilently(); renderSettings(); }
});
document.addEventListener('input', (e) => {
  const t = e.target; if (!t.closest?.('#settings')) return;
  if (t.dataset.fb && FB) { FB[t.dataset.fb] = t.value; if (t.dataset.fb === 'email') FB.emailTouched = true; return; }
  const k = t.dataset.ocr; const tr = t.closest('tr[data-i]');
  if (k && tr && OCR?.rows) {
    const r = OCR.rows[Number(tr.dataset.i)];
    r[k] = k === 'on' ? t.checked : k === 'day' ? Number(t.value) : t.value;
    if (k === 'on') { tr.classList.toggle('off', !t.checked); const n = OCR.rows.filter((x) => x.on).length; const b = $('#settings [data-x="ocr-add"]'); if (b) { b.textContent = `Add ${n} class meeting${n === 1 ? '' : 's'}`; b.disabled = !n; } }
  }
});
document.addEventListener('change', (e) => { if (e.target.dataset?.ocr && e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
function extrasSubmit(e) {
  e.preventDefault();
  const form = e.target.dataset.form;
  if (form === 'x-lms') {
    LMSS = { ...LMSS, busy: true, error: '' };
    const url = e.target.xFeed.value;
    renderSettings();
    hub.lms('paste', url).then((r) => { LMSS = { ...r, paste: !!r.error }; reload('timetable'); });
  } else if (form === 'x-fb') {
    const f = FB; if (f.busy) return;
    if (!f.message.trim()) { f.error = 'Say what happened first.'; renderSettings(); return; }
    f.busy = true; f.error = ''; renderSettings();
    hub.feedback('send', { kind: f.kind, message: f.message, email: f.email, includeDetails: f.includeDetails, shot: f.shot }).then((r) => {
      f.busy = false;
      if (r?.error) f.error = r.error; else { f.sent = true; f.queued = !!r.queued; REPORTS = null; }
      reload('help');
    });
  }
}
// any error notice can become a report, filled in with what it said
function reportAction(n) { return { label: 'Report', run: () => openFeedback({ kind: 'bug', message: `${n.title}${n.detail ? `\n${n.detail}` : ''}\n\nWhat I was doing: ` }) }; }
