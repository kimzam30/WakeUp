'use strict';
// v4 Phase 8 (b, d, e) in the main process: the timetable in Google Calendar, deadlines from the learning site,
// the timetable from a screenshot, and feedback. Each is one IPC handler, only for WakeUp's own pages (fromShell).
const fs = require('fs');
const os = require('os');
const path = require('path');
const Ics = require('./shared/ics-core.js');
const Lms = require('./shared/lms-core.js');
const Ocr = require('./shared/ocr-core.js');

const FEEDBACK_FN = '/functions/v1/wakeup-feedback';
const ICS_FN = '/functions/v1/wakeup-ics';
const KINDS = ['bug', 'idea', 'question'];

/**
 * @param {object} o
 * @param {Electron.IpcMain} o.ipcMain
 */
function createExtras(o) {
  const { ipcMain, app, net, safeStorage, dialog, BrowserWindow, nativeImage, state, saveState, log, cloud, fromShell } = o;
  const sync = () => o.getSync();
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
  const lmsOf = () => o.uni().lms;
  const ownerWin = (e) => BrowserWindow.fromWebContents(e.sender) || o.getWin();

  // ---- 8b: the timetable in Google Calendar ----------------------------------------------------------------------
  const cal = state.calendar = Object.assign({ link: null, tasks: false }, state.calendar);
  const feedUrl = (token) => `${cloud.url}${ICS_FN}?t=${token}`;
  ipcMain.handle('calendar', async (e, action, arg) => {
    fromShell(e);
    try {
      if (action === 'download') {
        const r = await dialog.showSaveDialog(ownerWin(e), { title: 'Save your timetable as a calendar file', defaultPath: path.join(app.getPath('downloads'), 'WakeUp timetable.ics'), filters: [{ name: 'Calendar', extensions: ['ics'] }] });
        if (r.canceled || !r.filePath) return { ...cal };
        fs.writeFileSync(r.filePath, Ics.build(state.planner, { tz: tz(), tasks: !!arg?.tasks }));
        return { ...cal, saved: path.basename(r.filePath) };
      }
      const s = sync();
      if (action === 'status') {
        if (s?.status().signedIn) { const t = await s.calendarLink('get'); cal.link = t ? feedUrl(t) : null; saveState(); }
        return { ...cal, signedIn: !!s?.status().signedIn };
      }
      if (!s) throw new Error('Sync isn’t ready yet.');
      if (action === 'create' || action === 'reset') cal.link = feedUrl(await s.calendarLink(action, { tz: tz(), tasks: cal.tasks }));
      else if (action === 'stop') { await s.calendarLink('stop'); cal.link = null; }
      else if (action === 'tasks') { cal.tasks = !!arg; if (cal.link) await s.calendarLink('create', { tz: tz(), tasks: cal.tasks }); }
      saveState();
      return { ...cal, signedIn: true };
    } catch (err) { return { ...cal, signedIn: !!sync()?.status().signedIn, error: err.message }; }
  });

  // ---- 8d: deadlines from the learning site -------------------------------------------------------------------
  // the link is a secret: only its encrypted form is kept in state.json (never synced)
  const lms = state.lms = Object.assign({ feed: null, label: '', site: '', last: 0, seen: [], error: '' }, state.lms);
  const seal = (url) => (safeStorage.isEncryptionAvailable() ? `enc:${safeStorage.encryptString(url).toString('base64')}` : `raw:${url}`);
  const open = (v) => { try { return v?.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v?.startsWith('raw:') ? v.slice(4) : null; } catch { return null; } };
  const lmsStatus = () => {
    const l = lmsOf();
    return { connected: !!lms.feed, label: lms.label, site: lms.site || l?.name || 'your learning site', last: lms.last, error: lms.error, moodle: Lms.isMoodle(o.uni()), hasLms: !!l };
  };
  let fetching = null;
  async function refresh({ quiet = true } = {}) {
    const url = open(lms.feed); if (!url) return lmsStatus();
    if (fetching) return fetching;
    fetching = (async () => {
      try {
        const res = await net.fetch(url, { signal: AbortSignal.timeout(20000), headers: { Accept: 'text/calendar, */*' } });
        const body = await res.text();
        if (!res.ok || !/BEGIN:VCALENDAR/.test(body)) throw new Error(res.status === 404 || res.status === 403 ? 'The link stopped working. Connect again.' : `The site answered ${res.status}.`);
        const r = Lms.importFeed(state.planner, Ics.parse(body.slice(0, 2e6)), { site: lms.site, today: o.today(), seen: lms.seen });
        lms.seen = r.seen; lms.last = Date.now(); lms.error = '';
        if (r.planner !== state.planner) o.setPlanner({ tasks: r.planner.tasks });
        const msg = Lms.summary(r, lms.site);
        if (msg && !quiet) o.notice({ id: 'lms', kind: 'success', title: msg });
        else if (msg) o.notice({ id: 'lms', kind: 'info', title: msg, detail: 'They’re in Tasks.' });
        else if (!quiet) o.notice({ id: 'lms', kind: 'success', title: `${lms.site} deadlines are up to date` });
        if (r.added > 0 && state.settings.notificationsEnabled !== false && state.settings.notify?.ebwise !== false) {
          try {
            const { Notification } = require('electron');
            if (Notification.isSupported()) {
              const n = new Notification({ title: msg || `${lms.site}: ${r.added} new deadline${r.added === 1 ? '' : 's'}`, body: 'Added to Tasks in WakeUp.' });
              n.show();
            }
          } catch { /* headless/test */ }
        }
      } catch (err) {
        lms.error = /^(The link|The site)/.test(err.message) ? err.message : 'Couldn’t reach the site. WakeUp tries again later.';
        log('deadline import failed', err.message);
      } finally { saveState(); fetching = null; }
      return lmsStatus();
    })();
    return fetching;
  }
  function connectFeed(url, site) {
    const clean = Lms.cleanFeedUrl(url);
    if (!clean) throw new Error('That isn’t a calendar link. It should start with https:// or webcal://');
    Object.assign(lms, { feed: seal(clean), label: Lms.feedLabel(clean), site: site || lmsOf()?.name || Lms.feedLabel(clean), last: 0, seen: [], error: '' });
    saveState();
    return refresh({ quiet: false });
  }
  // Moodle: open its export page in a hidden window with the learning site's sign-in, ask it for the link, read it
  async function connectMoodle() {
    const l = lmsOf(); const page = l && Lms.exportPage(l.url);
    if (!page) throw new Error('Your university has no learning site set.');
    const w = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { partition: 'persist:ebwise', sandbox: true, contextIsolation: true, javascript: true } });
    try {
      await w.loadURL(page);
      for (let step = 0; step < 4; step++) {
        let onLoad = null; let t = null;
        const loaded = new Promise((res) => { onLoad = () => { clearTimeout(t); res(); }; t = setTimeout(() => { w.webContents.off('did-finish-load', onLoad); res(); }, 15000); w.webContents.once('did-finish-load', onLoad); });
        const r = await w.webContents.executeJavaScript(Lms.EXPORT_SCRIPT, true).catch(() => ({ state: 'unknown' }));
        if (r?.state === 'url') { clearTimeout(t); w.webContents.off('did-finish-load', onLoad); return connectFeed(r.url, l.name); }
        if (r?.state === 'login' || !w.webContents.getURL().includes('/calendar/')) { clearTimeout(t); w.webContents.off('did-finish-load', onLoad); throw new Error(`Open ${l.name} in WakeUp and sign in first, then try again.`); }
        if (r?.state !== 'submitted') { clearTimeout(t); w.webContents.off('did-finish-load', onLoad); throw new Error(`${l.name}’s calendar page looks different. Paste its calendar link instead.`); }
        await loaded;
      }
      throw new Error(`${l.name} didn’t give a link. Paste its calendar link instead.`);
    } finally { if (!w.isDestroyed()) w.destroy(); }
  }
  ipcMain.handle('lms', async (e, action, arg) => {
    fromShell(e);
    try {
      if (action === 'connect') return await connectMoodle();
      if (action === 'paste') return await connectFeed(arg);
      if (action === 'refresh') return await refresh({ quiet: false });
      if (action === 'disconnect') { Object.assign(lms, { feed: null, label: '', last: 0, error: '' }); saveState(); }
      return lmsStatus();
    } catch (err) { return { ...lmsStatus(), error: err.message }; }
  });
  // on start, then every 6 hours while WakeUp runs (one timer, no polling)
  const tick = () => { if (lms.feed && Lms.due(lms.last)) refresh(); };
  setTimeout(tick, 20e3);
  setInterval(tick, 30 * 60e3).unref?.();

  // ---- 8d: the timetable from a screenshot --------------------------------------------------------------------
  // tesseract.js is loaded the first time you use it; its English model (~10 MB) downloads once into WakeUp's folder
  let worker = null; let workerInit = null; let workerIdle = null;
  function stopOcrWorker() {
    clearTimeout(workerIdle); workerIdle = null;
    if (worker) { const w = worker; worker = null; w.terminate().catch(() => {}); }
  }
  app.once('before-quit', stopOcrWorker);
  async function recognise(file, onProgress) {
    clearTimeout(workerIdle);
    if (!worker) {
      if (!workerInit) {
        workerInit = (async () => {
          const { createWorker } = require('tesseract.js');
          const cachePath = path.join(app.getPath('userData'), 'ocr');
          fs.mkdirSync(cachePath, { recursive: true });
          const w = await createWorker('eng', 1, { cachePath, logger: (m) => onProgress?.(m) });
          worker = w; return w;
        })().finally(() => { workerInit = null; });
      }
      await workerInit;
    }
    try {
      const { data } = await worker.recognize(file, {}, { blocks: true });
      const words = [];
      for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
        if (w.confidence < 30) continue;
        words.push({ text: w.text, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 });
      }
      return words;
    } finally {
      clearTimeout(workerIdle);
      workerIdle = setTimeout(stopOcrWorker, 60e3);
      workerIdle.unref?.();
    }
  }
  ipcMain.handle('ocr', async (e, action, arg) => {
    fromShell(e);
    if (action === 'add') {
      const rows = (Array.isArray(arg) ? arg : []).slice(0, 80);
      const r = Ocr.addToPlanner(state.planner, rows, o.newId);
      o.setPlanner({ classes: r.planner.classes });
      return { added: r.added };
    }
    const pick = await dialog.showOpenDialog(ownerWin(e), { title: 'Pick a screenshot of your timetable', defaultPath: o.shotDir(), filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }], properties: ['openFile'] });
    if (pick.canceled || !pick.filePaths[0]) return null;
    const first = !worker && !fs.existsSync(path.join(app.getPath('userData'), 'ocr', 'eng.traineddata'));
    o.notice({ id: 'ocr', kind: 'busy', title: first ? 'Getting text recognition ready…' : 'Reading your timetable…', detail: first ? 'The first time downloads about 10 MB. After that it works offline.' : 'This takes a few seconds.' });
    try {
      const words = await recognise(pick.filePaths[0], (m) => {
        if (m.status === 'recognizing text' && m.progress) o.notice({ id: 'ocr', kind: 'busy', title: 'Reading your timetable…', detail: `${Math.round(m.progress * 100)}%` });
      });
      const rows = Ocr.parse(words, o.uni().timetable || {});
      o.notice({ id: 'ocr', kind: rows.length ? 'success' : 'info', title: rows.length ? `Found ${rows.length} class meeting${rows.length === 1 ? '' : 's'}` : 'No classes found in that picture', detail: rows.length ? 'Check them before adding.' : 'Try a sharper screenshot, or add classes by hand.' });
      return { rows, file: path.basename(pick.filePaths[0]) };
    } catch (err) {
      log('ocr failed', err);
      o.notice({ id: 'ocr', kind: 'error', title: 'Couldn’t read that picture', detail: /fetch|network|ENOTFOUND/i.test(String(err.message)) ? 'The first time needs the internet to download text recognition.' : 'Try another screenshot.' });
      return { error: 'Couldn’t read that picture.' };
    }
  });

  // ---- 8e: feedback -------------------------------------------------------------------------------------------
  const redact = (s) => String(s).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>').replace(/(token|authtoken|key|code|password)=[^&\s]+/gi, '$1=<hidden>').replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>');
  function logTail(n = 50) {
    try {
      const file = path.join(app.getPath('userData'), 'logs', 'main.log');
      const fd = fs.openSync(file, 'r'); const size = fs.fstatSync(fd).size; const len = Math.min(size, 64 * 1024);
      const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
      return buf.toString('utf8').split('\n').filter(Boolean).slice(-n).map((l) => redact(l).slice(0, 400));
    } catch { return []; }
  }
  const details = () => ({
    version: app.getVersion(), platform: `${process.platform} ${os.release()} ${process.arch}`, app: 'desktop',
    device: `${os.type()} · ${Math.round(os.totalmem() / 1073741824)} GB`, university: o.uni().id, log: logTail(),
  });
  const queue = state.feedbackQueue = Array.isArray(state.feedbackQueue) ? state.feedbackQueue.slice(-10) : [];
  async function deliver(item) {
    const row = { kind: item.kind, message: item.message, details: item.details, email: item.email };
    const s = sync();
    const shot = item.shot ? (() => { const m = /^data:image\/(webp|png|jpeg);base64,(.+)$/.exec(item.shot); return m ? { ext: m[1] === 'jpeg' ? 'jpg' : m[1], type: `image/${m[1]}`, bytes: Buffer.from(m[2], 'base64') } : null; })() : null;
    if (s?.status().signedIn) return s.sendFeedback(row, shot);
    const res = await net.fetch(`${cloud.url}${FEEDBACK_FN}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cloud.key }, body: JSON.stringify({ ...row, shot: item.shot || null }), signal: AbortSignal.timeout(30000) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status >= 500 ? 'offline' : out.error || 'It didn’t go through.');
  }
  const isOffline = (err) => err.message === 'offline' || /fetch|network|ENOTFOUND|ECONN|timed? ?out|aborted/i.test(err.message);
  async function flushQueue() {
    while (queue.length) {
      try { await deliver(queue[0]); queue.shift(); saveState(); } catch (err) { if (!isOffline(err)) { queue.shift(); saveState(); } break; }
    }
  }
  setTimeout(() => flushQueue().catch(() => {}), 30e3);
  ipcMain.handle('feedback', async (e, action, arg) => {
    fromShell(e);
    if (action === 'details') return { details: details(), email: sync()?.status().email || '', signedIn: !!sync()?.status().signedIn, queued: queue.length };
    if (action === 'reports') { try { return { list: await sync()?.myReports() || null }; } catch (err) { return { error: err.message }; } }
    if (action === 'shot') {
      const pick = await dialog.showOpenDialog(ownerWin(e), { title: 'Attach a screenshot', defaultPath: o.shotDir(), filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], properties: ['openFile'] });
      if (pick.canceled || !pick.filePaths[0]) return null;
      let img = nativeImage.createFromPath(pick.filePaths[0]);
      if (img.isEmpty()) return { error: 'That file isn’t a picture WakeUp can read.' };
      const { width } = img.getSize(); if (width > 1600) img = img.resize({ width: 1600, quality: 'good' });
      return { png: img.toDataURL() }; // the page turns it into WebP (smaller) before sending
    }
    if (action === 'send') {
      const f = arg || {};
      const message = String(f.message || '').trim().slice(0, 4000);
      if (!KINDS.includes(f.kind) || !message) return { error: 'Say what happened first.' };
      const shot = typeof f.shot === 'string' && /^data:image\/(webp|png|jpeg);base64,/.test(f.shot) && f.shot.length < 2.8e6 ? f.shot : null;
      const email = typeof f.email === 'string' && /^[^@\s]+@[^@\s]+$/.test(f.email.trim()) ? f.email.trim().slice(0, 254) : null;
      const item = { kind: f.kind, message, email, details: f.includeDetails ? details() : { version: app.getVersion(), app: 'desktop' }, shot, at: Date.now() };
      try { await deliver(item); flushQueue().catch(() => {}); return { ok: true }; } catch (err) {
        if (isOffline(err)) { queue.push({ ...item, shot: null }); saveState(); return { ok: true, queued: true }; }
        return { error: err.message };
      }
    }
    return null;
  });

  return { refreshDeadlines: () => refresh({ quiet: false }) };
}

module.exports = { createExtras };
