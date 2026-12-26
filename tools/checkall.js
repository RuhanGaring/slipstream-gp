#!/usr/bin/env node
// Every check that needs neither a browser nor a graphics card, side by side, one line each; the output of those that
// fail follows. Exit code 1 when any of them fails.
//   node tools/checkall.js            the quick ones
//   node tools/checkall.js --full     the slower ones as well
//   node tools/checkall.js net fla    only those whose name holds one of these words
//   JOBS=2 node tools/checkall.js     how many run at once (half the processor's threads otherwise)
'use strict';
const { spawn } = require('child_process'), os = require('os'), path = require('path');
// name, what it answers, script, arguments, slow, and what is known to fail in it with the reason (shown, not counted: take
// it out when it is settled)
const CHECKS = [
  ['code', 'names, load order, unused functions, sizes', 'codecheck.js', []],
  ['graphics', 'every difference between the graphics levels has its row, and old saves keep their picture', 'gfxtest.js', []],
  ['setup', 'each car setup field does what it does on a real car', 'setuptest.js', []],
  ['camber', 'neither end of the front camber wins everywhere, and more of it costs tyre', 'cambertest.js', [], true],
  ['flashback', 'a race put back is the race it was', 'fbtest.js', [], false, [/snapshot under 2 ms/, 'a time, which says something on an idle computer only']],
  ['hurt', 'a broken front wing costs an AI car what it should', 'hurttest.js', [], true],
  ['race', 'the same races come out the same twice', 'racehash.js', ['--twice'], true],
  ['physics', 'the car against real figures', 'physsuite.js', [], false, [/step cost/, 'a time, which says something on an idle computer only']],
  ['pictures', 'every kind of picture in an imported track is unpacked right', 'picstest.js', []],
  ['ghost', 'the time trial ghost stays on its lap', 'ghosttest.js', []],
  ['tunnel', 'the tunnel takes good laps and refuses broken ones', 'tunneltest.js', []],
  ['shore', 'the harbour\'s water finds the land where it stands', 'shoretest.js', []],
  ['net', 'multiplayer: a player\'s own car is never touched', 'nettest.js', ['own']],
  ['rewind', 'a crash, a flashback, and the race as if nothing had been', 'rewindtest.js', [], true],
  ['netall', 'multiplayer, everything', 'nettest.js', [], true],
];
const LIMIT = 15 * 60e3; // (ms: one that hangs is a failure)

const args = process.argv.slice(2), full = args.includes('--full'), words = args.filter(a => !a.startsWith('-'));
const todo = CHECKS.filter(c => (words.length ? words.some(w => c[0].includes(w)) : full || !c[4]));
if (!todo.length) { console.error('no check of that name; there are: ' + CHECKS.map(c => c[0]).join(' ')); process.exit(2); }
const jobs = Math.max(1, +process.env.JOBS || Math.floor(os.cpus().length / 2)), queue = todo.slice(), bad = [], held = [], t0 = Date.now();
const secs = t => ((Date.now() - t) / 1000).toFixed(1) + ' s';
let running = 0;

function next() {
  while (running < jobs && queue.length) start(queue.shift());
  if (running || queue.length) return;
  for (const [name, out] of bad) console.log(`\n===== ${name} =====\n${out.trim().split('\n').slice(-40).join('\n')}`);
  console.log(`\n${todo.length - bad.length - held.length} of ${todo.length} checks passed, ${held.length} with known faults only, ${bad.length} failed, ${secs(t0)}`);
  process.exit(bad.length ? 1 : 0);
}
function start([name, what, script, argv, , known]) {
  running++;
  const t = Date.now(), p = spawn(process.execPath, [path.join(__dirname, script), ...argv], { stdio: ['ignore', 'pipe', 'pipe'] });
  try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* gone already */ }
  let out = '', late = false;
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  const clock = setTimeout(() => { late = true; p.kill(); }, LIMIT);
  p.on('close', code => {
    clearTimeout(clock); running--;
    if (late) out += `\nstopped after ${LIMIT / 60e3} minutes`;
    const fails = out.split('\n').filter(l => /^FAIL /.test(l)), old = code === 1 && known && !/^Node\.js v\d/m.test(out) && fails.length && fails.every(l => known[0].test(l));
    if (old) held.push(name);
    if (code !== 0 && !old) bad.push([name, out]);
    console.log(`${code === 0 ? 'ok   ' : old ? 'known' : 'FAIL '}  ${name.padEnd(10)} ${secs(t).padStart(8)}  ${what}${old ? `\n                          (${fails.length} known: ${known[1]})` : ''}`);
    next();
  });
}
next();
