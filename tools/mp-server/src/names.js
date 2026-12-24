// Names of strangers. The part between the two marks stands word for word in js/netopen.js too: the game checks what the
// server has let through, and what comes from another player directly. node test-open.mjs compares the two.
/* names:begin */
// What a name may not hold, turned by 13 letters so that nobody has to read it: IN anywhere in the name, WORD as a word of
// its own (inside longer ones these are harmless). Kept short on purpose; compared after plain() has undone the disguises.
const turned = s => s.split(' ').map(w => w.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)));
const IN = turned('avttre avttn snttbg genaal ergneq jrgonpx gbjryurnq uvgyre'), WORD = turned('xxx snt sntf puvax puvaxf fcvp fcvpf anmv anmvf cnxv cnxvf phag phagf encvfg');
// letters of other scripts and digits that are read as Latin ones
const LIKE = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's', к: 'k', м: 'm', т: 't', н: 'h', в: 'b', г: 'r', α: 'a', ε: 'e', ο: 'o', ι: 'i', ν: 'v', ρ: 'p', τ: 't', κ: 'k', υ: 'u', η: 'n', χ: 'x', ı: 'i', ł: 'l', ø: 'o' };
const plain = (t, digits) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/gu, c => LIKE[c] || (digits && '01345789'.includes(c) ? 'oieastbg'['01345789'.indexOf(c)] : c)).replace(/(.)\1{2,}/gu, '$1$1');
// what may be shown of a name: no control, invisible or drawing characters, one script where two are mixed to deceive, 16 letters
function tidyName(t) {
  if (typeof t !== 'string') return '';
  t = t.slice(0, 200).normalize('NFKC').replace(/[\u115f\u1160\u3164\uffa0]/g, '').replace(/[^\p{L}\p{N} ._'-]/gu, '');
  if (/[a-z]/i.test(t)) t = t.replace(/[^\x00-\x7f]/gu, c => { const l = LIKE[c.toLowerCase()]; return !l ? c : c === c.toLowerCase() ? l : l.toUpperCase(); });
  return [...t.replace(/'/g, '\u2019').replace(/\s+/g, ' ').trim()].slice(0, 16).join('').trim();
}
function badName(t) {
  for (const digits of [false, true]) { const p = plain(t, digits), all = p.replace(/[^a-z]/g, '').replace(/(.)\1{2,}/g, '$1$1'); if (IN.some(w => all.includes(w)) || WORD.includes(all) || p.split(/[^a-z]+/).some(w => WORD.includes(w))) return true; }
  return false;
}
// a name fit to be shown to strangers. One that is not becomes "Driver" and a number, always the same one for it
function openName(t) {
  const n = tidyName(t); if (n && !badName(n)) return n;
  let h = 7; for (const c of String(t || '')) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return 'Driver ' + (2 + h % 97);
}
/* names:end */
export { tidyName, badName, openName };
