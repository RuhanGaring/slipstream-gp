// Multiplayer: what may be said in one's own words (docs/multiplayer.md). The same check runs at the sender, at the host and
// at everybody who receives a line: players' games talk to each other directly, so there is no one place that could do it.
// It knows words of English, Tagalog and some other languages, and undoes the usual disguises: gaps and dots between the
// letters, letters repeated, digits and signs in the place of letters, stars, accents. No list is ever complete. The lists
// are turned by 13 letters, so that nobody has to read them.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const MAX = 80; // characters in a line
  const DIGITS = 7; // in one row: a telephone number, not a lap or a gap
  const SPELLED = 6; // the same, with the digits written as words

  // ---------- the words ----------
  const turn = s => s.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97));
  // bad wherever they stand, also inside a longer word
  const PART = turn('shpx fuvg ovgpu avttre avttn phag nffubyr nefrubyr snttbg juber fyhg cbeauho cbeab oybjwbo unaqwbo ' +
    'znfgheong zbgures pbpxfhpx qvpxurnq qhzonff wnpxnff sngnff chffl cravf intvan qvyqb uragnv ergneq uvgyre ' +
    'jrgonpx gbjryurnq chgnat gnatvan gnenagnq cnxfurg cnxfuvg uvanlhcnx cbxcbx xnagbg chalrg uvwbqrchg ' +
    'uherafbua nefpuybpu inssnaphy fpuynzcr').split(' ');
  // bad as a word of their own: inside other words they are harmless
  const WORD = turn('nff nffrf nmm nffung nffjvcr nefr pbpx pbpxf qvpx qvpxf cevpx cevpxf gjng gjngf jnax jnaxre jnaxref ' +
    'jnaxvat onfgneq onfgneqf gvgf gvggvrf gvggl obbo obbof obbovrf phz phzzvat wvmm zvys gubg nany nahf ' +
    'obare ubeal cbea frk frkl ahqr ahqrf encr encrq encvfg encvat crqb crqbcuvyr cnrqb zbyrfg vaprfg betnfz ' +
    'snt sntbg qlxr genaal genaavrf puvax tbbx fcvp xvxr pbba ornare anmv fxnax qbhpur qbhpuront ovngpu ' +
    'orlbgpu zbsb xlf sh shp shx shxva shxvat shd spx spxre spxvat sphx cuhpx cuhx shk srpx sipx fug fulg ' +
    'fuvm ogpu opu pag qpx attn avtt jgs fgsh tgsb bzst ssf zsre xphs gnatran gnatvanzb gatvan gatn chgn ' +
    'cbgnatvan cbgn chgentvf chgrx tntb tnth tnthuna btnt hyby byby hyhy obob obobu gnatn vahgvy xhcny furg ' +
    'flrg furgg oheng gvgv gvgr rgvgf orgybt onlnt chxv chxvatvanzb crxcrx xrclnf xnaghg xnaghgna vlbg vlhgna ' +
    'wnxby wnxhy fnyfny gnzbq uvaqbg uvaqhg cnxlh cnxlb cnxlbh snxlh snxlbh snxfurg hgbat ovyng bgva lnjn ' +
    'cvfgrat hxvavanz hxvanz nzchgn nzcbgn fvenhyb zvreqn craqrwb pnoeba pnoebarf wbqre znevpba znevpbarf ' +
    'iretn puvatn puvatne puvatnqn phyreb tvyvcbyynf pnenyub cbeen ohprgn ivnqb sbqre zreqn zreqr chgnva ' +
    'pbaaneq pbaanffr fnybcr raphyr ongneq fpurvffr fpurvff sbgmr jvpufre zvfftroheg svpxra svpx pnmmb ' +
    'fgebamb chggnan zvapuvn pbtyvbar plxn oylng oylnq cvmqrp cvqbe cvqbenf anuhv zhqnx xhejn').split(' ');
  const PHRASE = turn('xvyy lbhefrys, xvyy hefrys, xvyy lbhe frys, xvyy he frys, tb qvr, ubcr lbh qvr, fhpx zl, cvff bss, wrex bss, ' +
    'wnpx bss, oybj wbo, unaq wbo, gnat van, gat van, fvrt urvy, chxr at van, chxv at van, chxvat van, fven hyb, ' +
    'cnx lbh, cnx h, snx lbh, snx h').split(', ');
  // harmless, though something from the lists is in them
  const FINE = new RegExp('\\b(?:shii?takes?|mis-?hits?|scunthorpe|sniggers?|sniggering|penistone|retardants?|assess\\w*|sheets?|' +
    'rapp(?:ed|ing)|fodder|bonner|en retard|kung fu|moby dick|maine coons?|cum laude|cock[ -]pits?)\\b', 'g');
  // Two letters that are a word: "an us team" is not one word with a gap in it
  const SHORT = new Set(('ab ah ai al am an as at aw ay ba be by da di do eh ex fr go ha he hi hm if im in is it ka ko la ' +
    'lo ma me mo mr ms my na ng ni no of oh ok on oo or ow oy pa po sa si so to uh um un up us we ya ye yo').split(' '));
  const NUMBER = 'zero|one|two|three|four|five|six|seven|eight|nine|sero|isa|dalawa|tatlo|apat|lima|anim|pito|walo|siyam';
  // thumbs, hands, faces, fire, flag, cup
  const EMOJI = '\u{1F44D}\u{1F44E}\u{1F44F}\u{1F64F}\u{1F4AA}\u{1F600}\u{1F602}\u{1F605}\u{1F609}\u{1F60E}\u{1F622}\u{1F62E}\u{1F621}' +
    '\u{1F525}\u{1F3C1}\u{1F3C6}\u{1F389}';

  // ---------- from a word to what finds its disguises ----------
  // the signs that are read as a letter
  const LIKE = { a: 'a4@', b: 'b8', c: 'c', e: 'e3', g: 'g69', i: 'i1!|', l: 'l1|', o: 'o0', s: 's5$', t: 't7+', u: 'uv' };
  const cls = c => `[${LIKE[c] || c}]`;
  // (each letter as often as one likes, but a double one at least twice: one letter less may be a harmless word)
  const loose = w => w.replace(/(.)\1*/g, (run, c) => cls(c) + (run.length > 1 ? `{${run.length},}` : '+'));
  const anyOf = L => L.map(loose).join('|');
  // (a plural, and the small words Tagalog hangs on; a short word takes less, or it would become another)
  const bare = WORD.filter(w => w.length < 3 || w.endsWith('s')), more = WORD.filter(w => !bare.includes(w));
  const long = more.filter(w => w.length > 3), short = more.filter(w => w.length === 3);
  const INSIDE = new RegExp(anyOf(PART));
  const WHOLE = new RegExp(`^(?:(?:${anyOf(PART.concat(long))})(?:[s5$z]+|ng|ka|mo|ko)?|(?:${anyOf(short)})[s5$z]*|(?:${anyOf(bare)}))$`);
  const signed = w => [...w].map(c => new RegExp(cls(c)));
  const STARRED = PART.concat(WORD.filter(w => w.length > 2)).map(signed);

  // ---------- reading a line ----------
  // the letters without their accents. What is left beyond a to z is of a script the lists know nothing of
  const PLAIN = new Map([['\u00df', 'ss'], ['\u00e6', 'ae'], ['\u0153', 'oe'], ['\u00f8', 'o'], ['\u0142', 'l'], ['\u0111', 'd'],
    ['\u0127', 'h'], ['\u0131', 'i'], ['\u00fe', 'th'], ['\u00f0', 'd']]);
  // (a capital I between small letters is there to be taken for an l)
  function fold(t) {
    const letters = t.replace(/([a-z])I(?=[a-z])/g, '$1l').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
    return letters.replace(/[^\x00-\x7f]/gu, c => PLAIN.get(c) || c);
  }
  // what is shown of a line, and what the check reads: no control, invisible or drawing characters, no accents piled up
  const DROP = new RegExp(`[^\\p{L}\\p{N} .,!?'":;()\\-+/&%*#@$=<>|~^_${EMOJI}]`, 'gu');
  function tidy(t) {
    if (typeof t !== 'string') return '';
    const s = t.slice(0, 4 * MAX).normalize('NFKC').replace(/\s+/gu, ' ').replace(DROP, '').replace(/(.)\1{3,}/gu, '$1$1$1');
    return [...s.replace(/ +/g, ' ').trim()].slice(0, MAX).join('').trim();
  }

  // ---------- swearing ----------
  // (a letter and digits alone is a car, a corner or a road)
  const reads = (re, w) => /[a-z]/.test(w) && !/^[a-z]\d+$/.test(w) && re.test(w);
  // f**k, f***: every sign stands for its own letter, and what is left are the letters of a word
  function starred(w) {
    if (!/^[a-z].*[*#%]/.test(w)) return false;
    if (/^[a-z]{1,2}[*#]{2,}/.test(w)) return true;
    const fits = L => w.length >= L.length && L.every((re, k) => /[*#%]/.test(w[k]) || re.test(w[k]));
    return STARRED.some((L, k) => fits(L) && (w.length === L.length || k < PART.length));
  }
  // a piece that is no word by itself: s, ck, fu
  const scrap = p => p.length < 3 && /[a-z]/.test(p) && (!/[aeiou]/.test(p) || p.length === 2 && !SHORT.has(p));
  // s h i t, fu ck, s hit: from one gap to another, and never without a scrap, or "put a wheel" would be a word
  function pieced(P) {
    for (let i = 0; i < P.length; i++) {
      let w = P[i], small = w.length < 3, scraps = scrap(w);
      for (let j = i + 1; j < P.length && j < i + 12; j++) {
        w += P[j];
        small = small && P[j].length < 3;
        scraps = scraps || scrap(P[j]);
        if (!small && j > i + 2) break;
        if (scraps && reads(WHOLE, w)) return true;
      }
    }
    return false;
  }
  function swears(line) {
    const t = line.replace(FINE, ' . ').replace(/['"]/g, ''), P = t.split(/[^a-z0-9$@]+/).filter(Boolean), said = ` ${P.join(' ')} `;
    if (PHRASE.some(w => said.includes(` ${w} `)) || P.some(p => reads(WHOLE, p)) || pieced(P)) return true;
    return t.split(' ').some(raw => {
      const w = raw.replace(/^[^a-z0-9$@]+|[^a-z0-9$@*#]+$/g, '');
      return reads(INSIDE, w) || reads(WHOLE, w) || reads(WHOLE, w.replace(/[^a-z0-9$@]/g, '')) || starred(w);
    });
  }

  // ---------- links, addresses, numbers ----------
  const LINK = [
    /https?:|www\.|\/\/|\S@\S+\.\S|(?:^|\s)@\w{3,}/,
    /[a-z0-9]\s*[.,]\s*(?:com|net|org|xyz|ph|io|tv|ly|ru)\b/,
    /[a-z0-9-]+\.[a-z]{2,}\/\S/,
    /\bdiscord\s*[.,]?\s*gg\b|\b(?:gmail|yahoo|hotmail|outlook)\b/,
    /\bdot\W*(?:com|net|org|gg|ph|io)\b/,
    /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
  ];
  const TIME = /\b\d{1,2}:\d{2}(?:[.:]\d{1,3})?\b/g; // (a lap time is no telephone number)
  const ROW = new RegExp(`(?:\\d[\\s.()/+-]*){${DIGITS},}`);
  const ROW_SAID = new RegExp(`(?:\\b(?:\\d|${NUMBER})\\b[\\s.,-]*){${SPELLED},}`);
  function numbers(line) {
    const t = line.replace(TIME, ' x ');
    return ROW.test(t) || ROW_SAID.test(t) || /\w#\d{4}\b/.test(t);
  }

  // Why a line may not be said: '' when it may, else 'empty', 'script', 'swear', 'link' or 'number'. t: as tidy() gave it
  function why(t) {
    const line = fold(t);
    if (!/[\p{L}\p{N}]/u.test(line) && ![...line].some(c => EMOJI.includes(c) && c.trim())) return /[?!]/.test(line) ? '' : 'empty';
    if (/[^\x00-\x7f]/u.test(line.replace(new RegExp(`[${EMOJI}]`, 'gu'), ''))) return 'script';
    if (swears(line)) return 'swear';
    if (LINK.some(re => re.test(line))) return 'link';
    return numbers(line) ? 'number' : '';
  }
  why('good race, box 1'); // (the browser builds the lists' patterns at the first use, 30 ms: not in the middle of a race)
  F1.NetWords = { MAX, tidy, why };
})(typeof window !== 'undefined' ? window : globalThis);
