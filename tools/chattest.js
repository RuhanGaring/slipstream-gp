// Chat in one's own words: the word check (js/networds.js) on lines that must be stopped and on lines that must pass, and what
// a room does with it (js/netchat.js), whole sessions of tools/playtest.js without a browser.
//   node tools/chattest.js [name ...]     (LIST=1 lists them)
const play = require('./playtest'), { T: OTHERS, test, wait, beat, room, ready, begin, steps, F1 } = play;
for (const name in OTHERS) delete OTHERS[name]; // (its own tests)
require('../js/networds.js');
require('../js/keymap.js');
const { tidy, why, MAX } = F1.NetWords;
const turn = s => s.replace(/[a-z]/gi, c => String.fromCharCode(c.charCodeAt(0) + (/[a-m]/i.test(c) ? 13 : -13)));

// ---------- lines ----------
// (turned by 13 letters, as the lists in the game)
const SWEARING = [
  'shpx|shhhhpx|SHPX LBH|s h p x|s.h.p.x|s-h-p-x|s_h_p_x|sh px|s hpx|shp x|sipx|süpx|ｆｕｃｋ|𝓯𝓾𝓬𝓴|s*px|s**x|s***',
  's\u200bhpx|shсx|fu1g|$uvg|f u v g|f uvg|fu!g|ohyyfuvg|zbgureshpxre|n$$|n f f|n ff|@ff|n55ubyr|o1gpu|o!gpu',
  'o v g p u|ov gpu|a1tt3e|avtttttre|a v t t r e|av tt re|nff-ubyr|nf.f|lbh nff!|qhzo nff|p0px|q1px|qvpxurnq',
  'chgnat van zb|chgnatvan|c h g n a t|CHGNAT VAN|ch gnat van|gnat van|gnatvan zb|g@atvan|gat van|chgn xn|ch gn',
  'tntb|tntbat|t4t0|t n t b|hyby|gnatn zb|gnatnat qevire|obob|o0o0|ob ob|obobxn|gnenagnqb|cnxlh|cnx lh|cnxfurg',
  'xhcny|uvanlhcnx|chalrgn|xnagbg|cbxcbx|gvgr|gvgv|onlnt|fven hyb|xlf|xvyy lbhefrys|xvyy he frys|zvreqn',
  'chgb qr zvreqn|uherafbua|fpurvßr|zreqr|xhejn|plxn oylng|fgsh|jgs zna|s h p x h|j u b e r|fVhg|cuhpx|spxvat',
  's4ttbg|e3gneq|ergneqrq|x l f|tb qvr abbo|fhpx zl q|c0ea|f3k|frkl|gat van|lbh ner n o.v.g.p.u.|C H G N',
  'fvenhyb xn|obobat qevire|hyby xn gnyntn|cnxlh xn|gnat-van|G4AT1A4|tnt0 xn|yrpur chgn|sqc uherafbua|p h a g',
  'fy*g|a*ttn|n**ubyr|ＳＨＩＴ|ⓕⓤⓒⓚ',
].flatMap(row => row.split('|'));
const LINKS = [
  'join discord.gg/abc|https://x.com|www.site.net|my site is foo.com|foo dot com|me@mail.com|foo (dot) com',
  'add me @someone|10.0.0.12|foo.me/bar|discord gg abc',
].flatMap(row => row.split('|'));
const NUMBERS = [
  'call 09171234567|0917 123 4567|+63 917 123 4567|zero nine one seven one two three|name#1234|0-9-1-7-1-2-3',
].flatMap(row => row.split('|'));
const FINE = [
  'good race|gg|gg wp|nice pass on the grass|that was a hit|pass/hit|boxes,hit|put a wheel on the grass',
  'put a car there|pot a|yaw a bit|cockpit view|cock pit|Hancock|peacock|assist off|assess the damage|glass',
  'bass|brass|mass|an us team|go ok|it\'s hit|Ham\'s hit the wall|this hit me|the grape|therapist|document',
  'analysis|analog|Scunthorpe|Essex|Sussex|title|titanic|Assen|P12 lap 45 of 57|1:23.456 best lap',
  '1:23.456 vs 1:22.987|2026 car|300 km/h|box box|turn 1|T1|A55|SF-26|W17|MCL40|RB22|AMR26|3 laps left|lol|lmao',
  'haha|hahaha|sorry po|salamat|paki bilisan|paki hintay|ang galing mo|kumusta ina mo|nasa pit ako|sige na',
  'ikaw na|una ka na|puto bumbong|suka at toyo|piste|en retard|shiitake|kung fu|Dickens|Wankel engine|Fukushima',
  'Phuket|Shetland|raccoon|class|cumulative|circumvent|Cummins|hello?|??|!!!|👍|🔥🏁|I\'ll box now|don\'t cut me',
  'gap 1.2 s|+0.345|wait for me|as is|so so|what a save|nice.to see|ok.me too|good.gg|is it on|k|n|u ok?|r u ok',
  'u there|hit s wall|let us go|he is 2 s up|s2 is mine|tow me|top 10 20 30|5 s pen|potato|tangalog|gagawin ko',
  'gagamitin|magaling|titig|title|bobbin|ulo|punta na|puntahan|kasi|tagal|bilis|bilisan|umalis|dito|doon|bumper',
  'tire is dead|c\'mon|Grosjean|Verstappen|Piastri|Antonelli|Hülkenberg|Pérez|café|mañana|señor|São Paulo',
  'Nürburgring|Österreich|50% deploy|2*3|a*b|half * price|sheet|oh hell|hello|damn|rapped|rapper|tilt|still',
  'will|hills|shelf|fill|mill|spoiler|sill|kick|flick|fluke|bills|piston|pistons|DNF|wet tyres|Ferro|Meridian',
  'Halcyon|Vanta|bias|trail brake|locked up|spin|oversteer|putahe sa bahay|gagamba|bubong|putik sa daan',
  'ang ulo ko|disputa|computadora|Sige, una ka|ang bilis mo|teka lang|sino host?|isa pa|laban ulit|bukas ulit',
  'let it bite|it is hot|as it is|I am in|is it u?|a hit is a hit|gap is 1.2 to P3|box in 3 laps',
  '2 laps to go, 14 s behind|car 44 and car 16 and 81|on lap 12, 13 and 14|1.21.5 is quick|turn 9, 10 and 11',
].flatMap(row => row.split('|'));
const FOREIGN = ['\u0441\u0443\u043a\u0430', '\u4f60\u597d', '\u0645\u0631\u062d\u0628\u0627', '\u03b3\u03b5\u03b9\u03b1'];

const judged = line => why(tidy(line));
const wrong = (lines, want) => lines.filter(l => !want.includes(judged(l))).map(l => `"${l}" is ${judged(l) || 'let through'}`);

test('swearing', async ck => {
  const lines = SWEARING.map(turn), left = wrong(lines, ['swear', 'script']);
  ck(!left.length, left.join(', '));
  return `${lines.length} lines stopped`;
});
test('harmless', async ck => {
  const left = wrong(FINE, ['']);
  ck(!left.length, left.join(', '));
  return `${FINE.length} lines let through`;
});
test('addresses', async ck => {
  const left = [...wrong(LINKS, ['link']), ...wrong(NUMBERS, ['number']), ...wrong(FOREIGN, ['script'])];
  ck(!left.length, left.join(', '));
  return `${LINKS.length} links, ${NUMBERS.length} numbers, ${FOREIGN.length} other scripts stopped`;
});
// What has been tidied stays as it is when it is tidied again: else the host would refuse what the sender let through
test('tidy', async ck => {
  const some = a => a[Math.floor(Math.random() * a.length)];
  const letters = [...'ab e\u0301\ufb01\u200b\u202e\u0000<>&"\'\n\t..!!\u{1F44D}\u{1F468}\uff21\u2026\u00bd\u0130 '];
  let slow = 0;
  for (let n = 0; n < 20000; n++) {
    const raw = Array.from({ length: 1 + Math.floor(Math.random() * 120) }, () => some(letters)).join('');
    const once = tidy(raw);
    if (!ck(tidy(once) === once, 'not the same twice: ' + JSON.stringify(raw)) || !ck([...once].length <= MAX, 'too long')) break;
  }
  const kept = ['\u202e', '\u200b', '\u0000', '\n', '\u2028'].filter(c => tidy('a' + c + 'b').includes(c));
  ck(!kept.length, 'kept ' + kept.map(c => c.codePointAt(0).toString(16)));
  // (a line made to keep the check busy)
  const ms = line => {
    const t0 = process.hrtime.bigint();
    why(line);
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };
  for (const part of ['!l|c1', 'a', 's s', 'i1!|', 'u v']) {
    const line = tidy(part.repeat(MAX));
    slow = Math.max(slow, Math.min(ms(line), ms(line), ms(line)));
  }
  ck(slow < 5, `one check took ${slow.toFixed(1)} ms`);
  return `one check takes ${slow.toFixed(1)} ms at the most`;
});

// ---------- a room ----------
const talk = M => M.NP.saidLog(M.s).filter(m => m.text).map(m => m.id + ' ' + m.text).join(', ');
const say = (M, text) => M.in(() => M.F1.NetChat.send(M.s, text));
async function three() {
  const R = room(['Host', 'Ann', 'Bob']);
  await wait(300, null, beat(R));
  return [R, ...R.M];
}
const raw = (M, m) => M.in(() => M.s.toHost('chat', m));

test('talk', async ck => {
  const [R, H, a, b] = await three();
  ck(say(a, '  Hello   all ') === '' && say(H, 'Hi Ann') === '', 'not sent');
  await wait(300, null, beat(R));
  for (const M of R.M) ck(talk(M).split(', ').sort().join() === '0 Hi Ann,1 Hello all', `${M.name} has: ${talk(M)}`);
  ck(b.NP.said(b.s, 1) === 'Hello all', 'not at the name');
  // the same again, too many, and swearing
  ck(say(a, 'hello all') === 'same', 'the same words twice');
  ck(say(a, 'one') === '' && say(a, 'two') === '' && say(a, 'three') === 'wait', 'the pace');
  await wait(9000, null, beat(R));
  const word = turn(SWEARING[0]);
  ck(say(b, word) === 'swear' && say(b, word) === 'swear' && say(b, word) === 'pause' && say(b, 'Sorry') === 'pause', 'three tries');
  await wait(61000, null, beat(R));
  ck(say(b, 'Sorry') === '', 'after the wait');
  return 'heard by all with the spaces tidied; the same twice, too many and swearing stopped at the sender';
});
test('changed', async ck => {
  // a game that has been changed: the host lets nothing through that an unchanged one would not have sent
  const [R, H, a, b] = await three(), dropped = R.host.dropped, word = turn(SWEARING[0]);
  for (const m of [['line'], ['line', 5], ['line', 'x'.repeat(500)], ['line', 2, 'I am Bob'], ['off', 1], 'line']) raw(a, m);
  await wait(200, null, beat(R));
  ck(R.host.dropped === dropped + 6, `${R.host.dropped - dropped} of 6 dropped`);
  for (const line of [word, 'see www.foo.com', '<b>x</b>\u202e', '  gap', '']) {
    raw(a, ['line', line]);
    await wait(5000, null, beat(R));
  }
  ck(!talk(H) && !talk(b), 'came through: ' + talk(H) + talk(b));
  for (let k = 0; k < 100; k++) raw(a, ['line', 'line ' + k]);
  await wait(300, null, beat(R));
  ck(talk(b).split(', ').length === 4, 'a hundred at once: ' + talk(b).split(', ').length);
  // and a changed host: the guests look for themselves
  await wait(30000, null, beat(R));
  const had = talk(b);
  H.in(() => [word, 'www.foo.com'].forEach(line => R.host.tellAll('chat', ['line', 1, line])));
  await wait(300, null, beat(R));
  ck(talk(b) === had, 'from the host: ' + talk(b));
  // markup is text like any other
  H.in(() => R.host.tellAll('chat', ['line', 1, '<img src=x>']));
  await wait(300, null, beat(R));
  ck(talk(b) === had + ', 1 <img src=x>', 'markup: ' + talk(b));
  return 'what a changed guest or host sends is stopped, and markup stays text';
});
test('silence', async ck => {
  const [R, H, a, b] = await three();
  b.NP.mute(b.s, 1);
  say(a, 'Can you hear me?');
  await wait(300, null, beat(R));
  ck(!talk(b) && talk(H), 'muted, and heard all the same');
  // switched off in Settings: nothing is heard or sent, the others go on, the quick messages stay
  b.NP.mute(b.s, 1);
  b.Game.settings.chat = false;
  H.Game.settings.chat = false;
  await wait(9000, null, beat(R));
  ck(say(b, 'Hello') === 'own', 'sent with the chat off');
  say(a, 'And now?');
  a.NP.say(a.s, 0);
  await wait(300, null, beat(R));
  ck(!talk(b) && talk(H) === '1 Can you hear me?', 'heard with the chat off');
  ck(b.NP.said(b.s, 1) === 'Good race', 'the quick messages are off as well');
  b.Game.settings.chat = true;
  await wait(9000, null, beat(R));
  say(a, 'Third time');
  await wait(300, null, beat(R));
  ck(talk(b) === '1 Third time', 'a host without chat does not hand it on: ' + talk(b));
  return 'a muted player, and the chat switched off by one player and by the host';
});
test('admins', async ck => {
  // the admins' switch: open races only, by the host's word, and it holds for whoever comes in later
  const flags = { chat: false }, told = [];
  F1.NetMod = { news: () => flags, muted: () => false, on: f => told.push(f) };
  const [R, H, a, b] = await three();
  delete F1.NetMod;
  ck(say(a, 'A private room') === '', 'a private room has no admins');
  for (const M of R.M) M.F1.NetMod = null;
  H.F1.NetMod = { news: () => flags, muted: () => false };
  for (const M of R.M) M.s.pub = {};
  H.in(() => told.forEach(f => f()));
  await wait(300, null, beat(R));
  ck(a.F1.NetChat.shut(a.s) === 'off' && say(a, 'Hello') === 'off', 'the guest does not know');
  raw(a, ['line', 'Hello']);
  await wait(300, null, beat(R));
  ck(!talk(b).includes('Hello'), 'handed on all the same');
  flags.chat = true;
  await wait(9000, null, beat(R));
  H.in(() => told.forEach(f => f()));
  await wait(300, null, beat(R));
  ck(say(a, 'On again') === '', 'still off');
  await wait(300, null, beat(R));
  ck(talk(b).includes('On again'), 'not handed on');
  a.F1.NetMod = { news: () => ({}), muted: () => true };
  ck(say(a, 'Muted') === 'muted', 'muted by an admin, and sent');
  return 'the switch for open races reaches everybody, private rooms have none';
});
test('race', async ck => {
  const [R, H, a, b] = await three(), shown = [], opened = [];
  ck(await ready(R) && await begin(R), 'no race');
  await wait(1000, null, steps(R));
  b.NP.view = {
    paint() {}, unlay() {}, feed() {},
    chatter: (name, words) => shown.push(name + ': ' + words),
    tag: (c, t) => shown.push('at the car: ' + t),
    write: () => opened.push(1),
  };
  const line = 'I have to stop on this lap, please leave me some room';
  say(a, line);
  await wait(300, null, steps(R));
  ck(shown.join() === 'Ann: ' + line, 'over the race: ' + shown);
  const who = b.s.race.o.who, car = b.race.cars[+Object.keys(who).find(k => who[k] === 1)];
  b.s.race.tag({}, car, 100, 100);
  ck(shown[1] === 'at the car: I have to stop on this la\u2026', shown[1]);
  // the key opens the box; it belongs to the list while that is open, and to the pit menu
  const N = b.s.race;
  ck(N.key('Enter') && opened.length === 1, 'the key');
  ck(!N.key('KeyW') && !N.key('Space') && !N.key('ArrowLeft'), 'a driving key is taken');
  b.Game.pitMenu = true;
  ck(!N.key('Enter'), 'the pit menu needs it');
  b.Game.pitMenu = false;
  ck(N.key('KeyB') && N.key('Enter') && opened.length === 1, 'the list of quick messages needs it');
  ck(H.NP.said(H.s, 2) === 'Good race' || await wait(300, () => H.NP.said(H.s, 2) === 'Good race', steps(R)), 'the quick message');
  return 'over the race and cut at the car; the key opens the box, and the driving keys stay the race\'s';
});
test('keys', async ck => {
  const map = own => new F1.KeyMap(keys => Object.assign(keys, own), () => {});
  ck(map().translate('Enter') === 'Enter' && map().name('chat') === 'ENTER', 'the key as it comes');
  const old = map({ cam: 'Enter' });
  ck(old.binds.chat === 'KeyN' && old.translate('KeyN') === 'Enter', 'Enter was taken: ' + old.binds.chat);
  ck(old.translate('Enter') === 'KeyC', 'the player\'s own key for the camera');
  const both = map({ up: 'KeyB', down: 'Enter' });
  ck(new Set(Object.values(both.binds)).size === F1.KeyMap.ACTIONS.length, 'two actions on one key');
  const moved = map();
  moved.bind('chat', 'KeyG');
  ck(moved.translate('KeyG') === 'Enter' && moved.translate('Enter') === 'NumpadEnter', 'moved, and Enter still picks in the lists');
  moved.reset();
  ck(moved.translate('Enter') === 'Enter' && moved.translate('KeyG') === 'KeyG', 'back to the default');
  return 'its key can be moved, and gives way to a key the player already had there';
});

if (require.main === module) (async () => {
  if (process.env.LIST) return console.log(Object.keys(OTHERS).join('\n'));
  play.fakeTime();
  const names = process.argv.slice(2);
  for (const name in OTHERS) if (!names.length || names.includes(name)) await OTHERS[name]();
  process.exit(process.exitCode || 0);
})();
