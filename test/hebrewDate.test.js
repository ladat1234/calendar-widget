const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../lib/hebrewDate');

test('gematria: letters, 15/16 exceptions, geresh and gershayim', () => {
  assert.equal(H.gematria(1), 'א׳');
  assert.equal(H.gematria(10), 'י׳');
  assert.equal(H.gematria(11), 'י״א');
  assert.equal(H.gematria(15), 'ט״ו');
  assert.equal(H.gematria(16), 'ט״ז');
  assert.equal(H.gematria(30), 'ל׳');
  assert.equal(H.gematria(787), 'תשפ״ז');
  assert.equal(H.gematria(800), 'ת״ת');
  assert.equal(H.gematria(11, false), 'יא');
});

test('hebrew date of a known day (21 Dec 2026 = 11 Tevet 5787)', () => {
  const d = new Date(2026, 11, 21);
  assert.deepEqual(H.hebrewParts(d), { day: 11, month: 'טבת', year: 5787 });
  assert.equal(H.hebrewDay(d), 'י״א');
  assert.equal(H.hebrewDateLabel(d), 'י״א בטבת');
});

test('hebrewMonthRange covers the Hebrew months of a Gregorian month', () => {
  assert.equal(H.hebrewMonthRange(2026, 11), 'כסלו–טבת תשפ״ז');
  // September 2026 runs from Elul 5786 into Tishrei 5787.
  assert.equal(H.hebrewMonthRange(2026, 8), 'אלול תשפ״ו–תשרי תשפ״ז');
});
