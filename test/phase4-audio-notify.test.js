'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('web-preload.js is sandbox-safe and hooks Notification + 0-200% GainNode volume', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/web-preload.js'), 'utf8');
  assert.match(src, /__wakeupNotify/);
  assert.match(src, /__wakeupSetVolume/);
  assert.match(src, /createGain\(\)/);
  assert.match(src, /createMediaStreamSource/);
  assert.match(src, /Math\.min\(200,/);
  assert.doesNotMatch(src, /contextBridge\.exposeInMainWorld/);
});

test('main.js wires web-preload, Focus DND, set-volume 0-200%, and web-notify click focus', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  assert.match(src, /web-preload\.js/);
  assert.match(src, /ipcMain\.handle\('set-volume'/);
  assert.match(src, /ipcMain\.on\('web-notify'/);
  // Regression guard: focusNow is always an object ({ phase: 'idle' }), so DND must check active focus phase
  assert.match(src, /focusNow\?\.phase === 'focus' && focusNow\.left == null/);
  assert.doesNotMatch(src, /notificationsEnabled === false \|\| focusNow\)/);
  // Regression guard: Electron 45 audio-state-changed passes single (event) arg with event.audible
  assert.match(src, /audio-state-changed', \(e\) =>/);
  assert.doesNotMatch(src, /audio-state-changed', \(_e, \{ audible \}\)/);
});

test('web-preload.js avoids squared gain and resumes suspended AudioContext on first boost', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/web-preload.js'), 'utf8');
  assert.match(src, /origConnect\.call\(g, ctx\.destination\)/, 'must bypass monkey-patched connect to avoid squared gain');
  assert.match(src, /if \(ctx\.state === 'suspended'\) ctx\.resume\(\)/, 'must resume AudioContext on first boost');
  assert.match(src, /function getSharedCtx\(\)/, 'must reuse shared AudioContext instead of leaking per element');
});
