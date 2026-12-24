// The lock on the F7 panel: node tools/f7key.js asks for a new password (nothing is shown while you type), or takes it
// from a pipe, and writes its scrambled form into js/r3-tyretune.js. The password itself is not kept anywhere.
const { pbkdf2Sync, createHash, randomBytes } = require('crypto'), fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, '..', 'js', 'r3-tyretune.js'), ITER = 1000000;
function lock(pw) {
  if (pw.length < 12) { console.error('Too short: twelve characters or more, since anybody can read the scrambled form.'); process.exit(1); }
  const salt = randomBytes(16), key = pbkdf2Sync(pw.normalize('NFC'), salt, ITER, 32, 'sha256');
  const line = `const LOCK = { salt: '${salt.toString('base64')}', iter: ${ITER}, is: '${createHash('sha256').update(key).digest('base64')}' };`;
  const s = fs.readFileSync(FILE, 'utf8'), re = /const LOCK = \{[^}]*\};/;
  if (!re.test(s)) { console.error('No lock line in js/r3-tyretune.js'); process.exit(1); }
  fs.writeFileSync(FILE, s.replace(re, () => line)); console.log('New password set. It works once this version is live.');
}
if (process.stdin.isTTY) {
  let pw = ''; process.stdout.write('New F7 password: '); process.stdin.setRawMode(true); process.stdin.setEncoding('utf8');
  process.stdin.on('data', d => { for (const c of d) { if (c === '\r' || c === '\n') { process.stdin.setRawMode(false); process.stdin.pause(); console.log(); return lock(pw); } if (c === '\u0003') process.exit(1); pw = c === '\u007f' || c === '\b' ? pw.slice(0, -1) : pw + c; } });
} else lock(fs.readFileSync(0, 'utf8').replace(/\r?\n$/, ''));
