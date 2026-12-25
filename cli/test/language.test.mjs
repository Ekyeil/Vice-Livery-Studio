import test from 'node:test';
import assert from 'node:assert/strict';
import { T, displayName, language } from '../../ui/i18n.js';

test('Chinese locales select Simplified Chinese unless a language was saved', () => {
  for (const tag of ['zh-CN','zh-TW','zh-HK','zh-Hant-MO','zh']) {
    assert.equal(language('', tag), 'zh');
    assert.equal(language('fr', tag), 'fr');
    assert.equal(language('en', tag), 'en');
  }
  assert.equal(language('zh', 'en-US'), 'zh');
  assert.equal(language('', 'fr-CA'), 'fr');
  assert.equal(language('invalid', 'de-DE'), 'en');
});

test('catalogue labels support Chinese and older English/French entries', () => {
  const item = { en: 'Race', fr: 'Course' };
  assert.equal(displayName(item, 'zh'), 'Race');
  assert.equal(displayName({ ...item, zh: '  ' }, 'zh'), 'Race');
  assert.equal(displayName({ ...item, zh: '竞速' }, 'zh'), '竞速');
  assert.equal(displayName(item, 'fr'), 'Course');
});

test('translations cover controls, workshop names, guide labels and interpolation fields', () => {
  function compare(base, translation) {
    assert.deepEqual(Object.keys(translation).sort(), Object.keys(base).sort());
    for (const [key, text] of Object.entries(base)) {
      if (typeof text === 'object') compare(text, translation[key]);
      else {
        assert.ok(translation[key].trim(), key);
        const fields = s => (s.match(/\{\w+\}/g) || []).sort();
        assert.deepEqual(fields(translation[key]), fields(text), key);
      }
    }
  }
  compare(T.en, T.zh);
  compare(T.en, T.fr);
});
