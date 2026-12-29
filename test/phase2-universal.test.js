'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/shared/presets.js');

test('all 14 Malaysian universities + custom preset are built-in and valid', () => {
  assert.equal(P.BUILT_IN.length, 15);
  for (const p of P.BUILT_IN) {
    const cleaned = P.cleanPreset(p);
    assert.ok(cleaned, `preset ${p.id} should pass cleanPreset`);
    assert.equal(cleaned.id, p.id);
    if (p.id !== P.OTHER) {
      assert.ok(cleaned.lms && cleaned.lms.url.startsWith('https://'), `${p.id} needs https LMS`);
    }
  }
});

test('UiTM uses Google Workspace with Google Classroom in defaults', () => {
  const uitm = P.presetFor('uitm');
  assert.equal(uitm.id, 'uitm');
  assert.equal(uitm.suite, 'google');
  assert.equal(uitm.microsoft, false);
  assert.ok(uitm.defaultApps.includes('gclassroom'));
  assert.ok(P.GOOGLE_APPS.some((a) => a.id === 'gclassroom' && a.url === 'https://classroom.google.com/'));
  assert.ok(P.STUDENT_CATALOG.some((a) => a.name === 'Google Classroom'));
});

test('Google Workspace vs Microsoft 365 vs Custom suites are cleanly separated', () => {
  assert.equal(P.presetFor('um').suite, 'google');
  assert.equal(P.presetFor('mmu').suite, 'microsoft');
  assert.equal(P.presetFor('sunway').suite, 'microsoft');
  assert.equal(P.presetFor('other').suite, 'custom');
  assert.equal(P.presetFor('other').microsoft, false);
});
