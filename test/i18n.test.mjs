// Every text exists in every language, with the same {placeholders}, and every key used in the code exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { STRINGS, LANGUAGES, resolve, translate } = createRequire(import.meta.url)('../src/i18n.js');
const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();

test('all languages have the same keys and placeholders', () => {
  assert.deepEqual(Object.keys(LANGUAGES).sort(), Object.keys(STRINGS).sort());
  for (const [lang, texts] of Object.entries(STRINGS)) {
    assert.deepEqual(Object.keys(texts).sort(), Object.keys(STRINGS.en).sort(), lang);
    for (const key of Object.keys(texts)) assert.equal(holes(texts[key]), holes(STRINGS.en[key]), `${lang}.${key}`);
  }
});

test('every key used in the code exists', () => {
  const used = new Set();
  for (const f of ['main.js', 'renderer/app.js', 'renderer/team.js']) for (const m of read(f).matchAll(/\bt\('(\w+)'/g)) used.add(m[1]);
  for (const m of read('renderer/index.html').matchAll(/data-i18n(?:-\w+)?="(\w+)"/g)) used.add(m[1]);
  assert.ok(used.size > 80);
  for (const key of used) assert.ok(key in STRINGS.en, key);
});

test('language choice', () => {
  assert.equal(resolve('auto', 'de-AT'), 'de');
  assert.equal(resolve('auto', 'fr-FR'), 'en');
  assert.equal(resolve('en', 'de-DE'), 'en');
  assert.equal(translate('de', 'pane', { id: 3 }), 'Pane 3');
  assert.equal(translate('en', 'endsOne', { folder: '$& {n}' }), 'The Claude session in “$& {n}” will be ended.');
});
