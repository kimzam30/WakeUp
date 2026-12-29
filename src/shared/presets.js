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
const OTHER = 'other'; // "Any university (Custom)": blank canvas, pick your own apps

const MMU = {
  id: 'mmu', name: 'Multimedia University', short: 'MMU', country: 'MY', hosts: ['mmu.edu.my'],
  lms: {
    name: 'Ebwise', url: 'https://ebwise.mmu.edu.my/my/courses.php', color: '#e8590c', type: 'moodle',
    signIn: { page: '/login/index.php', click: 'a[href*="/auth/oidc/"]', docs: '/pluginfile.php' },
  },
  // MMU course codes: three letters and four digits (TCP1101, CSP1123); TC1L = lecture section, TT1L = tutorial
  timetable: { codePattern: '[A-Z]{3}\\d{4}', typeWords: { Lecture: 'Lecture', Tutorial: 'Tutorial', Lab: 'Lab' } },
  apps: [], microsoft: true, suite: 'microsoft', term: 'Trimester',
};
const MALAYSIA_PRESETS = [
  {
    id: 'um', name: 'Universiti Malaya', short: 'UM', country: 'MY', hosts: ['um.edu.my'],
    lms: { name: 'SPeCTRUM', url: 'https://spectrum.um.edu.my/', color: '#1b365d', type: 'moodle' },
    apps: [], microsoft: false, suite: 'google', term: 'Semester',
  },
  {
    id: 'utm', name: 'Universiti Teknologi Malaysia', short: 'UTM', country: 'MY', hosts: ['utm.my'],
    lms: { name: 'e-Learning UTM', url: 'https://elearning.utm.my/', color: '#7a1c24', type: 'moodle' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
  {
    id: 'ukm', name: 'Universiti Kebangsaan Malaysia', short: 'UKM', country: 'MY', hosts: ['ukm.my'],
    lms: { name: 'UKMfolio', url: 'https://ukmfolio.ukm.my/', color: '#b71c1c', type: 'moodle' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
  {
    id: 'usm', name: 'Universiti Sains Malaysia', short: 'USM', country: 'MY', hosts: ['usm.my'],
    lms: { name: 'eLearn USM', url: 'https://elearn.usm.my/', color: '#6a1b9a', type: 'moodle' },
    apps: [], microsoft: false, suite: 'google', term: 'Semester',
  },
  {
    id: 'upm', name: 'Universiti Putra Malaysia', short: 'UPM', country: 'MY', hosts: ['upm.edu.my'],
    lms: { name: 'PutraBLAST', url: 'https://putrablast.upm.edu.my/', color: '#880e4f', type: 'moodle' },
    apps: [], microsoft: false, suite: 'google', term: 'Semester',
  },
  {
    id: 'uitm', name: 'Universiti Teknologi MARA', short: 'UiTM', country: 'MY', hosts: ['uitm.edu.my'],
    lms: { name: 'uFuture', url: 'https://ufuture.uitm.edu.my/', color: '#4a148c', type: 'moodle' },
    apps: [], microsoft: false, suite: 'google', defaultApps: ['ebwise', 'gmail', 'gclassroom', 'gcal'], term: 'Semester',
  },
  {
    id: 'iium', name: 'International Islamic University Malaysia', short: 'IIUM', country: 'MY', hosts: ['iium.edu.my'],
    lms: { name: "iTa'leem", url: 'https://italeem.iium.edu.my/', color: '#00695c', type: 'moodle' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
  MMU,
  {
    id: 'sunway', name: 'Sunway University', short: 'Sunway', country: 'MY', hosts: ['sunway.edu.my'],
    lms: { name: 'eLearn', url: 'https://elearn.sunway.edu.my/', color: '#ef6c00' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
  {
    id: 'taylors', name: "Taylor's University", short: "Taylor's", country: 'MY', hosts: ['taylors.edu.my'],
    lms: { name: 'myTIMeS', url: 'https://mytimes.taylors.edu.my/', color: '#c62828', type: 'moodle' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
  {
    id: 'apu', name: 'Asia Pacific University', short: 'APU', country: 'MY', hosts: ['apu.edu.my'],
    lms: { name: 'APSpace', url: 'https://apspace.apu.edu.my/', color: '#1565c0' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
  {
    id: 'utar', name: 'Universiti Tunku Abdul Rahman', short: 'UTAR', country: 'MY', hosts: ['utar.edu.my'],
    lms: { name: 'WBLE', url: 'https://wble.utar.edu.my/', color: '#004d99' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Trimester',
  },
  {
    id: 'monash-my', name: 'Monash University Malaysia', short: 'Monash MY', country: 'MY', hosts: ['monash.edu'],
    lms: { name: 'Monash Moodle', url: 'https://learning.monash.edu/', color: '#006dae', type: 'moodle' },
    apps: [], microsoft: false, suite: 'google', term: 'Semester',
  },
  {
    id: 'uniten', name: 'Universiti Tenaga Nasional', short: 'UNITEN', country: 'MY', hosts: ['uniten.edu.my'],
    lms: { name: 'Brighten', url: 'https://brighten.uniten.edu.my/', color: '#1e3a8a', type: 'moodle' },
    apps: [], microsoft: true, suite: 'microsoft', term: 'Semester',
  },
];
const OTHER_PRESET = { id: OTHER, name: 'Any university (Custom)', short: '', country: '', hosts: [], lms: null, apps: [], microsoft: false, suite: 'custom', term: 'Semester' };
const BUILT_IN = [...MALAYSIA_PRESETS, OTHER_PRESET];
const DEFAULT_ID = 'mmu'; // existing pre-v3 profiles without a university field stay on MMU

// Shared Google Workspace built-in apps (used when preset.suite === 'google')
const GOOGLE_APPS = [
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/', partition: 'persist:google', color: '#d93025', media: false, keepAlive: true },
  { id: 'gclassroom', name: 'Google Classroom', url: 'https://classroom.google.com/', partition: 'persist:google', color: '#1e8e3e', media: false },
  { id: 'gcal', name: 'Google Calendar', url: 'https://calendar.google.com/', partition: 'persist:google', color: '#1a73e8', media: false },
  { id: 'gmeet', name: 'Google Meet', url: 'https://meet.google.com/', partition: 'persist:google', color: '#00897b', media: true, mediaHosts: ['meet.google.com'] },
];

// 1-click catalog of popular student & AI apps for onboarding and Settings -> Apps
const STUDENT_CATALOG = [
  { name: 'Google Classroom', url: 'https://classroom.google.com/', color: '#1e8e3e', cat: 'study' },
  { name: 'Gmail', url: 'https://mail.google.com/', color: '#d93025', cat: 'suite' },
  { name: 'Google Drive', url: 'https://drive.google.com/', color: '#1a73e8', cat: 'study' },
  { name: 'Google Meet', url: 'https://meet.google.com/', color: '#00897b', cat: 'suite', mic: true },
  { name: 'Outlook', url: 'https://outlook.office.com/mail/', color: '#0f6cbd', cat: 'suite' },
  { name: 'Microsoft Teams', url: 'https://teams.microsoft.com/v2/', color: '#5b5fc7', cat: 'suite', mic: true },
  { name: 'Notion', url: 'https://www.notion.so/', color: '#2f3437', cat: 'study' },
  { name: 'NotebookLM', url: 'https://notebooklm.google.com/', color: '#4285f4', cat: 'study' },
  { name: 'ChatGPT', url: 'https://chatgpt.com/', color: '#10a37f', cat: 'ai', ai: true },
  { name: 'Claude', url: 'https://claude.ai/', color: '#d97757', cat: 'ai', ai: true },
  { name: 'Gemini', url: 'https://gemini.google.com/', color: '#4285f4', cat: 'ai', ai: true },
  { name: 'Perplexity', url: 'https://www.perplexity.ai/', color: '#20808d', cat: 'ai', ai: true },
];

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
  const microsoft = d.microsoft !== false;
  const suite = ['microsoft', 'google', 'custom'].includes(d.suite) ? d.suite : microsoft ? 'microsoft' : 'google';
  return {
    id, name, short: str(d.short, 12), country: /^[A-Z]{2}$/.test(d.country) ? d.country : '',
    hosts, lms, apps, microsoft, suite, term: str(d.term, 20) || 'Semester',
    ...(timetableHints(d.timetable) ? { timetable: timetableHints(d.timetable) } : null),
  };
}

// Hints for reading a timetable screenshot (v4, 8d; src/shared/ocr-core.js): the course-code pattern, day names
// (English then Malay), and the words for lecture / tutorial / lab. Only plain, short values are kept.
function timetableHints(t) {
  if (!t || typeof t !== 'object') return null;
  const out = {};
  const code = str(t.codePattern, 80);
  // Reject nested quantifiers (ReDoS) such as (a+)+ or ([A-Z]*)*
  const NESTED_QUANT = /(\([^)]*[+*?][^)]*\)|\[[^\]]*\][+*?]|[+*?}])\s*[+*?{]/;
  if (code && /^[A-Za-z0-9\\[\]{}(),|?:+*-]+$/.test(code) && !NESTED_QUANT.test(code)) { try { new RegExp(code); out.codePattern = code; } catch { /* left out */ } }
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

module.exports = { timetableHints, MMU, OTHER, BUILT_IN, DEFAULT_ID, MAX_APPS, GOOGLE_APPS, STUDENT_CATALOG, cleanPreset, presetFor, cleanChoice, fetchPresets, submission, isUniHost };
