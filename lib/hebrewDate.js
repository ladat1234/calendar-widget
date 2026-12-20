(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HebrewDate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ONES = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const TENS = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const HUNDREDS = ['', 'ק', 'ר', 'ש', 'ת'];
  const fmt = new Intl.DateTimeFormat('he-IL-u-ca-hebrew-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });

  // 1..999 in Hebrew letters; with marks: geresh after one letter, gershayim before the last of several.
  function gematria(n, marks = true) {
    let s = '';
    let rest = n % 1000;
    while (rest >= 400) { s += 'ת'; rest -= 400; }
    if (rest >= 100) { s += HUNDREDS[Math.floor(rest / 100)]; rest %= 100; }
    if (rest === 15) s += 'טו';
    else if (rest === 16) s += 'טז';
    else s += TENS[Math.floor(rest / 10)] + ONES[rest % 10];
    if (!marks) return s;
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }

  function hebrewParts(date) {
    const p = {};
    for (const { type, value } of fmt.formatToParts(date)) p[type] = value;
    return { day: parseInt(p.day, 10), month: p.month, year: parseInt(p.year, 10) };
  }

  const hebrewDay = (date) => gematria(hebrewParts(date).day);

  function hebrewDateLabel(date) {
    const h = hebrewParts(date);
    return `${gematria(h.day)} ב${h.month}`;
  }

  // "כסלו–טבת תשפ״ז", or with both years when the Gregorian month crosses Rosh Hashanah.
  function hebrewMonthRange(year, month0) {
    const a = hebrewParts(new Date(year, month0, 1));
    const b = hebrewParts(new Date(year, month0 + 1, 0));
    const y = (h) => gematria(h.year);
    if (a.year !== b.year) return `${a.month} ${y(a)}–${b.month} ${y(b)}`;
    return a.month === b.month ? `${a.month} ${y(a)}` : `${a.month}–${b.month} ${y(b)}`;
  }

  return { gematria, hebrewParts, hebrewDay, hebrewDateLabel, hebrewMonthRange };
});
