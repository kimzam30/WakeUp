'use strict';
// The audit pass: every main screen at small, laptop and big window sizes in light and dark, with real-looking data
// in several languages; nothing may spill sideways, throw an error, or lose keyboard focus. Screenshots go to
// WAKEUP_AUDIT_DIR when it's set (used for the audit report), otherwise nowhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch, planner } = require('./harness');

const OUT = process.env.WAKEUP_AUDIT_DIR;
const SIZES = [[900, 600], [1024, 640], [1280, 800], [1920, 1080], [2560, 1440]]; // 2560 only where the screen is that big
const PANE = (name) => `.pane[aria-label="${name}"]`;
const TEXTS = ['Siapkan laporan makmal minggu ini', '复习第三章 数据库', 'Submit 📚✅ assignment',
  'Prepare slides for the group presentation on database normalisation with examples from the mini IT project and send them to everyone before Friday'];

async function shot(page, name) { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); } }
// anything wider than the window shows a sideways scrollbar or gets cut off
const overflow = (page) => page.evaluate(() => [...document.querySelectorAll('#stage *')]
  .filter((el) => el.offsetParent && el.getBoundingClientRect().right > window.innerWidth + 1 && getComputedStyle(el).position !== 'fixed')
  .slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent || '').trim().slice(0, 30)}"`));

// v4 Phase 6: controls you click need a 24×24 px target (WCAG 2.2; an invisible ::after or the surrounding label
// counts), and text needs AA contrast (4.5:1, or 3:1 when large). Decorative marks are aria-hidden and skipped;
// so is anything covered by an overlay.
const UX = (page) => page.evaluate(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && !el.closest('[hidden],[aria-hidden="true"]'); };
  function onTop(el) { const r = el.getBoundingClientRect(); const h = document.elementFromPoint(Math.min(innerWidth - 1, r.left + r.width / 2), Math.min(innerHeight - 1, r.top + r.height / 2)); return h && (el.contains(h) || h.contains(el)); }
  const name = (el) => `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((c) => '.' + c).join('')} "${(el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28)}"`;
  function hit(el) {
    const r = el.getBoundingClientRect(); const a = getComputedStyle(el, '::after'); let w = r.width; let h = r.height;
    if (a.content !== 'none' && a.position === 'absolute') { w = Math.max(w, w - parseFloat(a.left) - parseFloat(a.right)); h = Math.max(h, h - parseFloat(a.top) - parseFloat(a.bottom)); }
    const lab = el.closest('label'); if (lab) { const lr = lab.getBoundingClientRect(); w = Math.max(w, lr.width); h = Math.max(h, lr.height); }
    return [w, h];
  }
  const small = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, [role=button], [role=switch], [role=tab], [role=radio], [role=checkbox]')]
    .filter((el) => vis(el) && !el.disabled && onTop(el)).filter((el) => { const [w, h] = hit(el); return w < 23.5 || h < 23.5; }).map((el) => `${name(el)} ${hit(el).map(Math.round).join('x')}`);
  const rgb = (c) => { if (c.startsWith('color(srgb')) { const m = c.slice(10).match(/[\d.]+/g).map(Number); return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1]; } return c.startsWith('rgb') ? c.match(/[\d.]+/g).map(Number) : null; };
  const lum = (v) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(v[0]) + 0.7152 * f(v[1]) + 0.0722 * f(v[2]); };
  const bgOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const st = getComputedStyle(e); if (st.backgroundImage !== 'none') return null; const c = rgb(st.backgroundColor); if (!c) return null; const a = c[3] ?? 1; if (a > 0) { layers.push([...c.slice(0, 3), a]); if (a >= 1) break; } }
    let out = [255, 255, 255]; for (const l of layers.reverse()) out = out.map((v, i) => v * (1 - l[3]) + l[i] * l[3]); return out;
  };
  const low = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.closest('svg, [disabled], [aria-disabled="true"]') || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !onTop(el)) continue;
    const st = getComputedStyle(el); if (parseFloat(st.opacity) < 1) continue;
    const bg = bgOf(el); const fg = rgb(st.color); if (!bg || !fg) continue;
    const a = fg[3] ?? 1; const f = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
    const ratio = (Math.max(lum(f), lum(bg)) + 0.05) / (Math.min(lum(f), lum(bg)) + 0.05);
    const big = parseFloat(st.fontSize) >= 24 || (parseFloat(st.fontSize) >= 18.66 && +st.fontWeight >= 700);
    if (ratio < (big ? 3 : 4.5)) low.push(`${name(el)} ${ratio.toFixed(2)}`);
  }
  return { small: [...new Set(small)], low: [...new Set(low)] };
});

async function seed(page) {
  await page.evaluate(() => {
    const d = new Date(); const ymd = (x) => x.toISOString().slice(0, 10);
    return hub.setPlanner({ semester: { name: 'Trimester 2510', start: ymd(new Date(d - 30 * 864e5)), end: ymd(new Date(+d + 60 * 864e5)), breaks: [] },
      classes: [{ code: 'CSP1123', name: 'Mini IT Project', color: '#2b63d9', sessions: [{ kind: 'lecture', day: 1, start: '09:00', end: '11:00', venue: 'CQAR1001' }, { kind: 'lab', day: 3, start: '14:00', end: '16:00', venue: 'Lab 3' }] },
        { code: 'TMA1101', name: 'Calculus', color: '#e8590c', sessions: [{ kind: 'tutorial', day: 2, start: '10:00', end: '11:00', venue: 'FCI CNMX1005' }] }] });
  });
  await page.click('#sidebar button[aria-label="Tasks"]');
  for (const t of TEXTS) { await page.fill(`${PANE('Tasks')} input[name=text]`, t); await page.press(`${PANE('Tasks')} input[name=text]`, 'Enter'); }
  await page.waitForFunction((n) => hub.planner().then((p) => p.tasks.length === n), TEXTS.length);
}

test('audit: every screen, 900 to 2560 wide, light and dark: no sideways spill, 24 px targets, AA contrast, no errors', async () => {
  const w = await launch();
  const problems = [];
  try {
    await seed(w.page);
    const p = await planner(w.page);
    // quick add reads "before Friday" as the due date (v3, A2) and takes it out of the title; every other word stays
    const saved = TEXTS.map((t) => t.replace(/ before Friday$/, ''));
    assert.deepEqual(p.tasks.map((t) => t.text || t.title).sort(), saved.sort(), 'every language and emoji saved as typed');
    const slides = p.tasks.find((t) => t.text.startsWith('Prepare slides'));
    assert.equal(new Date(`${slides.due}T12:00`).getDay(), 5, '"before Friday" makes it due on a Friday');
    for (const theme of ['light', 'dark']) {
      if (!(await w.page.isVisible('#settings .set-nav'))) await w.page.click('#sidebar button[aria-label="Settings"]');
      await w.page.click('#settings [data-tab="appearance"]');
      await w.page.click(`#settings [data-k="theme"][data-v="${theme}"]`);
      for (const [width, height] of SIZES) {
        const fits = await w.app.evaluate(({ screen }, [a, b]) => { const s = screen.getPrimaryDisplay().workAreaSize; return s.width >= a && s.height >= b; }, [width, height]);
        if (!fits) continue;
        await w.app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0].setSize(a, b), [width, height]);
        await w.page.waitForTimeout(250);
        for (const name of ['Today', 'Timetable', 'Month', 'Tasks', 'Settings']) {
          if (name === 'Month') await w.page.click(`${PANE('Timetable')} [data-view="month"]`);
          else await w.page.click(`#sidebar button[aria-label="${name}"]`);
          await w.page.waitForTimeout(200);
          const spill = await overflow(w.page);
          if (spill.length) problems.push(`${name} ${width}x${height} ${theme}: ${spill.join(', ')}`);
          const ux = await UX(w.page);
          if (ux.small.length) problems.push(`${name} ${width}x${height} ${theme} small targets: ${ux.small.join(', ')}`);
          if (ux.low.length) problems.push(`${name} ${width}x${height} ${theme} low contrast: ${ux.low.join(', ')}`);
          await shot(w.page, `${theme}-${width}-${name.toLowerCase()}`);
          if (name === 'Month') await w.page.click(`${PANE('Timetable')} [data-view="week"]`);
        }
      }
    }
    assert.deepEqual(w.errors, []);
    assert.deepEqual(problems, []);
  } finally { await w.close(); }
});

// Today's quick-add box had no focus ring (audit 2026-11-19); the v3 redesign gives it one
test('audit: keyboard only: Tab moves through the sidebar and every stop shows where focus is', async () => {
  const w = await launch();
  try {
    const stops = [];
    for (let i = 0; i < 25; i++) {
      await w.page.keyboard.press('Tab');
      stops.push(await w.page.evaluate(() => {
        const el = document.activeElement; if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
        return { what: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 20) || el.tagName, ring };
      }));
    }
    const reached = stops.filter(Boolean);
    assert.ok(reached.length >= 5, 'Tab reaches the controls');
    const noRing = reached.filter((s) => !s.ring).map((s) => s.what);
    assert.deepEqual([...new Set(noRing)], [], 'each focused control shows a focus ring');
  } finally { await w.close(); }
});

test('audit: resource use with three apps loaded stays reasonable', async () => {
  const w = await launch();
  try {
    for (const name of ['Ebwise', 'Outlook', 'Teams']) {
      if (await w.page.locator(`#sidebar button[aria-label="${name}"]`).count()) await w.page.click(`#sidebar button[aria-label="${name}"]`);
    }
    await w.page.waitForTimeout(8000);
    const m = await w.app.evaluate(({ app }) => app.getAppMetrics().map((x) => ({ type: x.type, mb: Math.round(x.memory.workingSetSize / 1024), cpu: x.cpu.percentCPUUsage })));
    const total = m.reduce((a, x) => a + x.mb, 0);
    if (OUT) fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify({ total, m }, null, 2));
    assert.ok(total < 1500, `memory ${total} MB with three apps`);
  } finally { await w.close(); }
});
