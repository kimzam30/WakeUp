'use strict';
// University presets (v4 Phase 7), shared by the desktop app and the phone.
//
// A preset says which university you're at: its learning site (Ebwise at MMU), the sites that belong to it (they open
// inside WakeUp instead of your browser), up to four more of its web apps, and whether it uses Microsoft 365.
// MMU is built in. Other universities come from the cloud (Supabase table wakeup_presets): only presets Kim has
// approved can be read, and every one is checked here again before the app uses it, because it came over the network.
// Anyone signed in can send their own setup as a suggestion (wakeup_preset_submissions); nobody else can read it.
//
// The learning site always takes the app id 'ebwise', whatever its name, so the sidebar order, the hidden list, class
// course links and the auto sign-in keep working when you switch university.
//
// A preset: { id, name, short, country, hosts[], lms: { name, url, color, type?: 'moodle', signIn? } | null, apps: [{ name, url, color }],
//             microsoft, term }
//   signIn: the learning site's login page ({ page: '/login/index.php', click: CSS selector of its Microsoft button,
//           docs: the path its files live under }). WakeUp presses that button for you when the page shows.

const MAX_APPS = 4;
const MAX_HOSTS = 6;
const HOST = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const OTHER = 'other'; // "Another university": Microsoft 365 apps only, no learning site

const MMU = {
  id: 'mmu', name: 'Multimedia University', short: 'MMU', country: 'MY', hosts: ['mmu.edu.my'],
  lms: {
    name: 'Ebwise', url: 'https://ebwise.mmu.edu.my/my/courses.php', color: '#e8590c', type: 'moodle',
    signIn: { page: '/login/index.php', click: 'a[href*="/auth/oidc/"]', docs: '/pluginfile.php' },
  },
  // MMU course codes: three letters and four digits (TCP1101, CSP1123); TC1L = lecture section, TT1L = tutorial
  timetable: { codePattern: '[A-Z]{3}\\d{4}', typeWords: { Lecture: 'Lecture', Tutorial: 'Tutorial', Lab: 'Lab' } },
  apps: [], microsoft: true, term: 'Trimester',
};
const OTHER_PRESET = { id: OTHER, name: 'Another university', short: '', country: '', hosts: [], lms: null, apps: [], microsoft: true, term: 'Semester' };
const BUILT_IN = [MMU, OTHER_PRESET];
const DEFAULT_ID = 'mmu'; // everyone before v4 was at MMU

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
const under = (host, hosts) => hosts.some((h) => host === h || host.endsWith('.' + h));
function httpsUrl(v) {
  try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password && HOST.test(u.hostname) ? u : null; } catch { return null; }
}
const path_ = (v) => { const s = str(v, 120); return /^\/[\w\-./%]*$/.test(s) ? s : ''; };

// Whatever came from the cloud (or a synced setting) → a preset, or null when anything about it is off.
// Every web address must be https and inside the preset's own sites, so a preset can't send WakeUp anywhere else.
function cleanPreset(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = str(raw.id, 40).toLowerCase();
  if (!ID.test(id)) return null;
  if (id === OTHER) return OTHER_PRESET;
  const name = str(raw.name, 80); if (!name) return null;
  const d = raw.data && typeof raw.data === 'object' ? { ...raw.data, ...raw } : raw; // a table row keeps the details in `data`
  const hosts = [...new Set((Array.isArray(d.hosts) ? d.hosts : []).map((h) => str(h, 253).toLowerCase()).filter((h) => HOST.test(h) && h.includes('.')))].slice(0, MAX_HOSTS);
  if (!hosts.length) return null;
  const app = (a, fallback) => {
    if (!a || typeof a !== 'object') return null;
    const u = httpsUrl(a.url); if (!u || !under(u.hostname, hosts)) return null;
    return { name: str(a.name, 32) || fallback, url: u.href, color: COLOR.test(a.color) ? a.color.toLowerCase() : '#5e6ad2' };
  };
  let lms = app(d.lms, 'Learning site');
  // 'moodle': deadlines can be connected from its calendar export page (v4, 8d); anything else: paste a calendar link
  if (lms && d.lms.type === 'moodle') lms = { ...lms, type: 'moodle' };
  if (lms && d.lms.signIn && typeof d.lms.signIn === 'object') {
    const s = d.lms.signIn; const click = str(s.click, 120);
    const page = path_(s.page);
    if (page && click && !/[<>{}`\\]/.test(click)) lms = { ...lms, signIn: { page, click, docs: path_(s.docs) || null } };
  }
  const apps = (Array.isArray(d.apps) ? d.apps : []).map((a) => app(a, 'University app')).filter(Boolean).slice(0, MAX_APPS);
  return {
    id, name, short: str(d.short, 12), country: /^[A-Z]{2}$/.test(d.country) ? d.country : '',
    hosts, lms, apps, microsoft: d.microsoft !== false, term: str(d.term, 20) || 'Semester',
    ...(timetableHints(d.timetable) ? { timetable: timetableHints(d.timetable) } : null),
  };
}

// Hints for reading a timetable screenshot (v4, 8d; src/shared/ocr-core.js): the course-code pattern, day names
// (English then Malay), and the words for lecture / tutorial / lab. Only plain, short values are kept.
function timetableHints(t) {
  if (!t || typeof t !== 'object') return null;
  const out = {};
  const code = str(t.codePattern, 80);
  if (code && /^[A-Za-z0-9\\[\]{}(),|?:+*-]+$/.test(code)) { try { new RegExp(code); out.codePattern = code; } catch { /* left out */ } }
  const days = (Array.isArray(t.dayNames) ? t.dayNames : []).map((n) => str(n, 12)).filter((n) => /^[A-Za-z.]+$/.test(n)).slice(0, 21);
  if (days.length) out.dayNames = days;
  const words = Object.entries(t.typeWords && typeof t.typeWords === 'object' ? t.typeWords : {}).slice(0, 20)
    .filter(([k, v]) => /^[A-Za-z]{1,16}$/.test(k) && /^(Lecture|Tutorial|Lab)$/i.test(String(v)));
  if (words.length) out.typeWords = Object.fromEntries(words.map(([k, v]) => [k, String(v)]));
  if (['grid', 'list'].includes(t.layout)) out.layout = t.layout;
  return Object.keys(out).length ? out : null;
}

// The preset for a saved choice: the built-in one, or the copy saved when it was picked (works offline)
function presetFor(id, saved) {
  const b = BUILT_IN.find((p) => p.id === id);
  if (b) return b;
  const c = cleanPreset(saved);
  return c && c.id === id ? c : MMU;
}
// A saved choice, checked: { university, universityPreset } as the settings keep it
function cleanChoice(id, saved) {
  const p = presetFor(typeof id === 'string' ? id : DEFAULT_ID, saved);
  return { university: p.id, universityPreset: BUILT_IN.includes(p) ? null : p };
}

// The approved presets in the cloud, checked. `fetchImpl` is fetch (Electron's net.fetch or React Native's).
async function fetchPresets(fetchImpl, cfg, { timeout = 8000 } = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl && setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetchImpl(`${cfg.url}/rest/v1/wakeup_presets?select=id,name,data&status=eq.approved&order=name`, {
      headers: { apikey: cfg.key, Accept: 'application/json' }, ...(ctl ? { signal: ctl.signal } : {}),
    });
    if (!r.ok) throw new Error(`error ${r.status}`);
    const rows = await r.json();
    const out = []; const seen = new Set(BUILT_IN.map((p) => p.id));
    for (const row of Array.isArray(rows) ? rows.slice(0, 200) : []) {
      const p = cleanPreset(row);
      if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p); }
    }
    return out;
  } finally { if (t) clearTimeout(t); }
}

// "Suggest my university": what you typed plus your setup, checked, as one row for wakeup_preset_submissions.
// Throws an Error with words for the person.
function submission({ name, lmsName, lmsUrl, apps, note } = {}) {
  const n = str(name, 80);
  if (n.length < 3) throw new Error('Type your university’s name.');
  const lms = httpsUrl(lmsUrl);
  if (lmsUrl && !lms) throw new Error('The learning site’s address has to start with https://');
  const list = (Array.isArray(apps) ? apps : []).map((a) => ({ name: str(a?.name, 32), url: httpsUrl(a?.url)?.href })).filter((a) => a.name && a.url).slice(0, 8);
  if (!lms && !list.length) throw new Error('Add your learning site’s address, or add your university’s apps first.');
  return {
    name: n,
    data: { lms: lms ? { name: str(lmsName, 32) || 'Learning site', url: lms.href } : null, apps: list },
    note: str(note, 500) || null,
  };
}

// Is this address one of the university's own sites?
const isUniHost = (preset, url) => { try { return under(new URL(url).hostname, preset?.hosts || []); } catch { return false; } };

module.exports = { timetableHints, MMU, OTHER, BUILT_IN, DEFAULT_ID, MAX_APPS, cleanPreset, presetFor, cleanChoice, fetchPresets, submission, isUniHost };
