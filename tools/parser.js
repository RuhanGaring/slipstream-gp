// The parser for the tools that read our code: the copy of acorn inside Node itself, so that no package is needed.
// Node hands it out only when started with a flag; a tool that is run by hand calls restart() first, which starts it
// again with that flag.
'use strict';
const { spawnSync } = require('child_process');

const FLAG = '--expose-internals';
const OPTIONS = { ecmaVersion: 'latest', locations: true, allowHashBang: true };

function restart(file) {
  if (process.execArgv.includes(FLAG)) return;
  const run = spawnSync(process.execPath, [FLAG, '--no-warnings', file, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(run.status === null ? 2 : run.status);
}

let acorn = null;
function load() {
  try {
    return require('internal/deps/acorn/acorn/dist/acorn');
  } catch (e) {
    console.error(`This Node (${process.version}) does not hand out its parser (it needs ${FLAG}).`);
    return process.exit(2);
  }
}

// a script of the page, or a module of the room server
function parse(source, options = {}) {
  acorn = acorn || load();
  try {
    return acorn.parse(source, { ...OPTIONS, allowReturnOutsideFunction: true, sourceType: 'script', ...options });
  } catch (e) {
    return acorn.parse(source, { ...OPTIONS, sourceType: 'module', ...options });
  }
}

module.exports = { restart, parse };
