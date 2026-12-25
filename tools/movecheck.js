#!/usr/bin/env node
// Was code only moved? For commits that cut a large file into parts: compares every function and every declaration at the
// top level of the changed files, before and after, by its text. Comments are compared too, line by line.
//   node tools/movecheck.js [REF]     the working copy against REF (HEAD if left out); exit code 1 when anything was
//                                     lost, changed or written twice
// What it lists as new are the lines a new file needs around the moved code (what it takes from others, what it hands out).
// It proves that the text is the same, not that a name still means the same: tools/codecheck.js (undefined names) and
// tools/racehash.js (the race) do that.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const parser = require('./parser.js');

const ROOT = path.join(__dirname, '..');
const SHOWN = 100; // characters of a unit in the report

const GIT_OPTIONS = { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] };
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], GIT_OPTIONS);

function changedFiles(ref) {
  const tracked = git('diff', '--name-only', ref, '--', 'js').split('\n');
  const added = git('ls-files', '--others', '--exclude-standard', '--', 'js').split('\n');
  return [...new Set([...tracked, ...added])].filter(file => /^js\/[^/]+\.js$/.test(file));
}

function sourceAt(ref, file) {
  try {
    return git('show', `${ref}:${file}`);
  } catch (e) {
    return ''; // (not there yet)
  }
}

function sourceNow(file) {
  const full = path.join(ROOT, file);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
}

// the statements inside the function each of our files is wrapped in
function topLevel(ast) {
  return ast.body.flatMap(statement => {
    const call = statement.type === 'ExpressionStatement' && statement.expression.type === 'CallExpression' ? statement.expression : null;
    const isWrapper = call && /Function/.test(call.callee.type) && call.callee.body.type === 'BlockStatement';
    return isWrapper ? call.callee.body.body : [statement];
  });
}

// (moved code may be indented differently)
const flat = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).join('\n');

function nameOf(statement) {
  if (statement.id) return statement.id.name;
  if (statement.type !== 'VariableDeclaration') return null;
  const names = statement.declarations.map(d => d.id.name).filter(Boolean);
  return names.length ? names.join(', ') : null;
}

// { units: [{ name, text, file }], comments: [text] } of all files together
function readAll(files, sourceOf) {
  const units = [], comments = [];
  for (const file of files) {
    const source = sourceOf(file);
    const onComment = (isBlock, text) => comments.push(...text.split(/\r?\n/).map(line => line.trim()).filter(Boolean));
    for (const statement of topLevel(parser.parse(source, { onComment }))) {
      units.push({ file, name: nameOf(statement), text: flat(source.slice(statement.start, statement.end)) });
    }
  }
  return { units, comments };
}

// what stands in "from" more often than in "other"
function surplus(from, other) {
  const left = new Map();
  other.forEach(text => left.set(text, (left.get(text) || 0) + 1));
  return from.filter(text => {
    const count = left.get(text) || 0;
    left.set(text, count - 1);
    return count <= 0;
  });
}

function main() {
  const ref = process.argv[2] || 'HEAD';
  const files = changedFiles(ref);
  const before = readAll(files, file => sourceAt(ref, file)), after = readAll(files, sourceNow);
  const textsBefore = before.units.map(unit => unit.text), textsAfter = after.units.map(unit => unit.text);
  const lost = surplus(textsBefore, textsAfter), added = surplus(textsAfter, textsBefore);
  const lostComments = surplus(before.comments, after.comments);
  const unitOf = (list, text) => list.find(unit => unit.text === text);
  const say = (word, text) => console.log(`  ${word}  ${text.replace(/\s+/g, ' ').slice(0, SHOWN)}`);
  const namesAdded = new Set(added.map(text => unitOf(after.units, text).name).filter(Boolean));
  for (const text of lost) {
    const name = unitOf(before.units, text).name;
    say(name && namesAdded.has(name) ? 'CHANGED' : 'LOST   ', text);
  }
  lostComments.forEach(text => say('COMMENT LOST', text));
  // (the heads of the files, "const F1 = G.F1" and the like, are the same in every file)
  const isCode = text => /^function |=>/.test(text);
  const twice = added.filter(text => textsBefore.includes(text) && isCode(text));
  twice.forEach(text => say('TWICE  ', text));
  added.filter(text => !twice.includes(text)).forEach(text => say('new    ', text));

  const faults = lost.length + lostComments.length + twice.length;
  console.log(`movecheck: ${files.length} files changed since ${ref}, ${textsBefore.length - lost.length} parts the same, ` +
    `${lost.length} changed or lost, ${lostComments.length} comment lines lost, ${twice.length} written twice, ` +
    `${added.length - twice.length} new`);
  process.exit(faults ? 1 : 0);
}

parser.restart(__filename);
main();
