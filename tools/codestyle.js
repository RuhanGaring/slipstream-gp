// The style half of the code check (tools/codecheck.js): code that runs, but that the next reader has to untangle.
// This file only measures. What counts as a fault, and which ones are known already, is codecheck's business.
'use strict';

const LINE_CHARS = 140;
const PRINTING = new Set(['log', 'debug', 'trace', 'table', 'dir', 'time', 'timeEnd', 'count']);
// tables of values that are read by name (P, SIN, STOP); what the player can set stands under "settings"
const TABLE_NAME = /^[A-Z][A-Z0-9_]*$/;
const LISTING = new Set(['keys', 'values', 'entries']);
const PLAIN_NAME = /^[A-Za-z_$][\w$]*$/;
const WORDS = /[A-Za-z_$][\w$]*/g;

const isNode = value => value !== null && typeof value === 'object' && typeof value.type === 'string';
const isFunction = node => node.type.includes('Function');
const lineOf = node => node.loc.start.line;
const nameOfKey = property => (property.computed ? null : property.key.name || String(property.key.value));

// calls visit(node, parent) for every node; what visit answers false to is not entered
function walk(node, visit, parent = null) {
  if (visit(node, parent) === false) return;
  for (const key in node) {
    const value = node[key];
    if (typeof value !== 'object' || value === null || key === 'loc') continue;
    if (Array.isArray(value)) {
      for (const child of value) if (isNode(child)) walk(child, visit, node);
    } else if (isNode(value)) walk(value, visit, node);
  }
}

function wideLines(source) {
  const lines = [];
  source.split(/\r?\n/).forEach((text, k) => {
    if (text.length > LINE_CHARS) lines.push(k + 1);
  });
  return lines;
}

// the lines on which a further statement begins ("case 1: go(); break;" may stay together)
function addDense(node, lines) {
  if (node.type === 'ExpressionStatement' && node.expression.type === 'SequenceExpression') lines.add(lineOf(node));
  const statements = node.type === 'SwitchCase' ? node.consequent : node.body;
  if (!Array.isArray(statements) || node.type === 'ClassBody') return;
  for (let k = 1; k < statements.length; k++) {
    const isSameLine = lineOf(statements[k]) === statements[k - 1].loc.end.line;
    if (isSameLine && statements[k].type !== 'BreakStatement') lines.add(lineOf(statements[k]));
  }
}

// console.log and its kind, and "debugger"; console.warn and console.error may stay
function isDebug(node) {
  if (node.type === 'DebuggerStatement') return true;
  const callee = node.type === 'CallExpression' ? node.callee : null;
  return Boolean(callee) && callee.type === 'MemberExpression' && callee.object.name === 'console' && PRINTING.has(callee.property.name);
}

function addEntries(table, value, entries) {
  walk(value, node => {
    if (isFunction(node)) return false;
    const name = node.type === 'Property' ? nameOfKey(node) : null;
    if (PLAIN_NAME.test(name || '')) entries.push({ table, name, line: lineOf(node) });
    return true;
  });
}

// tables that code looks things up in (T[key], Object.keys(T)): their names are data, and no code spells them out
function addSearched(node, searched) {
  if (node.type === 'MemberExpression' && node.computed) searched.add(node.object.name);
  if (node.type === 'ForInStatement' || (node.type === 'BinaryExpression' && node.operator === 'in')) searched.add(node.right.name);
  const callee = node.type === 'CallExpression' && node.callee.type === 'MemberExpression' ? node.callee : null;
  if (callee && callee.object.name === 'Object' && LISTING.has(callee.property.name)) {
    node.arguments.forEach(argument => searched.add(argument.name));
  }
}

// Every name that is mentioned other than by giving it a value ({ name: 1 }, table.name = 1). Words inside texts count
// too, since S['a' + b] and data-key="name" read by text.
function addNamesRead(node, parent, names, given) {
  const addWords = text => (String(text).match(WORDS) || []).forEach(word => names.add(word));
  if (node.type === 'Property' && parent.type === 'ObjectExpression' && !node.computed) given.add(node.key);
  const target = node.type === 'AssignmentExpression' && node.operator === '=' ? node.left : null;
  if (target && target.type === 'MemberExpression' && !target.computed) given.add(target.property);
  if (node.type === 'TemplateElement') addWords(node.value.cooked);
  if (node.type === 'Literal' && typeof node.value === 'string') addWords(node.value);
  if (node.type === 'Identifier' && !given.has(node)) names.add(node.name);
}

// { wide, dense, debug: line numbers; entries: [{ table, name, line }]; namesRead: Set }
function measure(source, ast) {
  const dense = new Set(), debug = [], entries = [], searched = new Set(), namesRead = new Set(), given = new Set();
  walk(ast, (node, parent) => {
    addDense(node, dense);
    addSearched(node, searched);
    addNamesRead(node, parent, namesRead, given);
    if (isDebug(node)) debug.push(lineOf(node));
    const isTable = node.type === 'VariableDeclarator' && TABLE_NAME.test(node.id.name || '') && isNode(node.init);
    if (isTable) addEntries(node.id.name, node.init, entries);
    if (node.type === 'Property' && nameOfKey(node) === 'settings') addEntries('settings', node.value, entries);
  });
  return {
    wide: wideLines(source),
    dense: [...dense].sort((a, b) => a - b),
    debug,
    entries: entries.filter(entry => !searched.has(entry.table)),
    namesRead,
  };
}

module.exports = { LINE_CHARS, WORDS, measure };
