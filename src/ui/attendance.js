'use strict';
/* global plannerListeners, $, esc, btnSvg, PL, savePlanner, Planner, Attendance, fmtDate, fmtTime, classLabel, DAYS, NOTICES, dismissNotice */
/* eslint-disable no-unused-vars */
// Attendance on the desktop (v4 Phase 8a; the maths is attendance-core.js): the section on the class page, the
// Were-you-there buttons (meeting panel, Today, the notice after class) and the Today warning. Kim approved the draft
// in docs/design/v4-attendance.html.

const ATT_ICON = { present: 'check', late: 'clock', absent: 'close', excused: 'info' };
const ATT_ORDER = ['present', 'late', 'absent', 'excused'];
const attWord = (s) => Attendance.WORD[s || 'none'];
// the meeting a button points at: data-ref, data-date, data-class
const attTarget = (b) => ({ ref: b.dataset.ref, date: b.dataset.date, classId: b.dataset.class });
const attData = (o) => `data-ref="${esc(o.ref)}" data-date="${esc(o.date)}" data-class="${esc(o.classId)}"`;

function markMeeting(o, status) {
  savePlanner({ changes: Attendance.setMark(PL, o, status).changes });
  if (typeof dismissNotice === 'function') dismissNotice(`att:${o.ref}@${o.date}`); // the notice for it, if still up
}

// Yes / Late / Missed (+ Excused and Clear when `full`), the current one pressed
function attChooser(o, full = false) {
  const cur = Attendance.markFor(PL, o.ref, o.date)?.status || null;
  const list = full ? ATT_ORDER : ['present', 'late', 'absent'];
  const label = { present: full ? 'There' : 'Yes', late: 'Late', absent: 'Missed', excused: 'Excused' };
  return `<div class="att-pick" role="group" aria-label="Were you there?">${list.map((s) => `<button type="button" class="btn small att-${s}" data-act="att-mark" data-s="${s}" ${attData(o)} aria-pressed="${cur === s}">${btnSvg(ATT_ICON[s])}${label[s]}</button>`).join('')}${full && cur ? `<button type="button" class="btn small ghost" data-act="att-mark" data-s="" ${attData(o)}>Clear</button>` : ''}</div>`;
}

const attEnabled = () => (typeof SET === 'undefined' ? true : SET.attendanceEnabled === true);
// the small mark on a past class in the week grid
function attBadge(o, now = Date.now()) {
  if (!attEnabled() || !o.live || !Attendance.isOver(o, now)) return '';
  const m = Attendance.markFor(PL, o.ref, o.date)?.status;
  if (!m && !Attendance.settingsOf(o.cls).ask) return '';
  return `<span class="b-att ${m || 'none'}" title="${esc(attWord(m))}">${m ? btnSvg(ATT_ICON[m]) : ''}</span>`;
}

// The class page's Attendance section. `ui`: { all: show every meeting, edit: the meeting being changed, set: settings open }
function attSectionHtml(c, ui = {}) {
  if (!attEnabled()) return '';
  const s = Attendance.stats(PL, c.id);
  const past = [...s.past].reverse();
  const shown = ui.all ? past : past.slice(0, 4);
  const dots = s.list.map((m) => `<i class="att-dot ${!m.live ? 'cancel' : !Attendance.isOver(m.o, Date.now()) ? 'future' : m.mark || 'none'}" title="${esc(`${fmtDate(m.date)}: ${!m.live ? 'Cancelled' : Attendance.isOver(m.o, Date.now()) ? attWord(m.mark) : 'Coming up'}`)}"></i>`).join('');
  const row = (m) => `<li class="att-row"><span class="grow">${esc(fmtDate(m.date, true))}<small>${fmtTime(m.start)}</small></span>
    ${ui.edit === m.key ? attChooser({ ref: m.ref, date: m.date, classId: c.id }, true)
      : `<button class="chip att-chip ${m.mark || 'none'}" data-act="att-edit" data-key="${esc(m.key)}" aria-label="${esc(`${fmtDate(m.date, true)}: ${attWord(m.mark)}. Change`)}">${m.mark ? btnSvg(ATT_ICON[m.mark]) : ''}${esc(attWord(m.mark))}</button>`}</li>`;
  const settings = ui.set ? `<div class="att-set">
      <div class="att-set-row"><span class="grow">Attendance rule<small>You need at least this much. Each course sets its own; 80% is common.</small></span>
        <span class="stepper"><button class="hbtn" data-act="att-rule" data-d="-5" data-class="${esc(c.id)}" aria-label="Lower the rule">−</button><b>${s.rule}%</b><button class="hbtn" data-act="att-rule" data-d="5" data-class="${esc(c.id)}" aria-label="Raise the rule">+</button></span></div>
      <label class="att-set-row"><span class="grow">Late counts as there<small>Turn off if your lecturer counts late as missed.</small></span><input type="checkbox" data-act="att-opt" data-k="late" data-class="${esc(c.id)}"${s.late ? ' checked' : ''}></label>
      <label class="att-set-row"><span class="grow">Ask when the class ends<small>One notice with Yes, Late or Missed.</small></span><input type="checkbox" data-act="att-opt" data-k="ask" data-class="${esc(c.id)}"${s.ask ? ' checked' : ''}></label>
    </div>` : '';
  return `<div class="hub-sec att"><div class="att-h"><h4>Attendance</h4><button class="link" data-act="att-settings" aria-expanded="${!!ui.set}">Rule ${s.rule}%</button></div>
    <p class="att-head ${s.tone}">${esc(Attendance.headline(s))}</p>
    <p class="muted small">${esc(Attendance.detail(s))}</p>
    ${s.list.length ? `<div class="att-dots" aria-hidden="true">${dots}</div>` : '<p class="muted small">No meetings yet this semester.</p>'}
    ${settings}
    ${shown.length ? `<ul class="rows att-list">${shown.map(row).join('')}</ul>` : ''}
    ${past.length > 4 ? `<button class="link" data-act="att-all">${ui.all ? 'Show fewer' : `See all ${past.length}`}</button>` : ''}
  </div>`;
}

// Today: the warning (0 left or below the rule) and "X just ended, were you there?"
function attTodayHtml() {
  if (!attEnabled()) return '';
  const today = Planner.today(); const now = Date.now();
  const warn = Attendance.warnings(PL, today, now).map(({ cls, s }) => `<div class="att-warn ${s.tone}" role="status">${btnSvg('warn')}<div><b>${esc(s.left < 0 ? `You’re below ${s.rule}% in ${classLabel(cls)}` : `Careful: you can miss 0 more ${classLabel(cls)} classes`)}</b><span>${esc(`${s.missed} missed of ${s.total}, rule ${s.rule}%.`)}</span></div></div>`);
  const ask = Attendance.toAsk(PL, today, now).map((o) => `<div class="att-ask" data-c="${esc(o.cls.color)}"><span class="bar"></span><div class="grow"><b>${esc(classLabel(o.cls))} just ended</b><span class="muted">Were you there? · ${fmtTime(o.start)} – ${fmtTime(o.end)}</span></div>${attChooser(o)}</div>`);
  return warn.length || ask.length ? `<div class="att-today">${warn.join('')}${ask.join('')}</div>` : '';
}

// Clicks shared by the class page, the meeting panel and Today. Returns true when it handled the click.
function attClick(t, ui) {
  const act = t.dataset.act;
  if (act === 'att-mark') { markMeeting(attTarget(t), t.dataset.s || null); if (ui) ui.edit = null; return true; }
  if (!ui) return false;
  if (act === 'att-edit') { ui.edit = ui.edit === t.dataset.key ? null : t.dataset.key; return true; }
  if (act === 'att-all') { ui.all = !ui.all; return true; }
  if (act === 'att-settings') { ui.set = !ui.set; return true; }
  if (act === 'att-rule') { const c = PL.classes.find((k) => k.id === t.dataset.class); if (c) setAttSetting(c, 'rule', Attendance.settingsOf(c).rule + Number(t.dataset.d)); return true; }
  return false;
}
function setAttSetting(c, k, v) {
  const next = Attendance.cleanSettings({ ...Attendance.settingsOf(c), [k]: v });
  savePlanner({ classes: PL.classes.map((x) => { if (x.id !== c.id) return x; const { attendance: _a, ...rest } = x; return next ? { ...rest, attendance: next } : rest; }) });
}
// checkboxes (change events)
function attChange(t) {
  if (t.dataset.act !== 'att-opt') return false;
  const c = PL.classes.find((k) => k.id === t.dataset.class); if (c) setAttSetting(c, t.dataset.k, t.checked);
  return true;
}

// marked somewhere else (Today, the class page, another device): the notice asking about it goes away
if (typeof plannerListeners !== 'undefined') {
  plannerListeners.add(() => {
    if (typeof NOTICES === 'undefined') return;
    for (const id of [...NOTICES.keys()]) {
      if (!id.startsWith('att:')) continue;
      const [ref, date] = id.slice(4).split('@');
      if (Attendance.markFor(PL, ref, date)) dismissNotice(id);
    }
  });
}
