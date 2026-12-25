# How we write code

The rule of the house: **code like a careful human developer: structured, fast where it counts, nothing left behind.**
How the parts fit together stands in `docs/architecture.md`. This page is about the lines themselves.

1. **One job** for each function and each file, with a name that says it. If the name needs an "and", it is two functions.
2. **Keep to the module.** No new global state, no reaching into another module's insides: call one of its named functions,
   or give it one.
3. **Use what is there** before writing something new. The same thing a second time becomes one shared function.
4. **Readable lines.** One statement a line, at most 140 characters. A number with a meaning gets a name. A comment says why,
   not what.
5. **Leave nothing behind.** No dead code, dropped experiments, old switches, debug output or scratch files in a commit. An
   idea that is dropped leaves the code completely, its settings and texts too.
6. **Fast where it runs every frame or every step,** which also means no new objects or arrays there. Simple everywhere else.
7. **Touch only what the change is about.** A larger clean-up is a commit of its own, with proof that the race stays the
   same (`node tools/racehash.js OLD NEW`).

Before the commit: read your own diff once as a stranger would, then run `node tools/codecheck.js`. No new faults.

## Examples

**One job, one statement a line** (`onContact` in `js/ai.js`, which decided who caused a contact and also startled the drivers).

```js
// before: one loop, five decisions, one line
for (const x of [a, c]) { const b = x.brain; if (!b || !b.style || x.isPlayer && !race.autoPlayer) continue; b.knockT = ...; b.knockSteer = ...; }

// after
function startle(race, car) {
  const brain = car.brain;
  const isDrivenByHand = car.isPlayer && !race.autoPlayer;
  if (!brain || !brain.style || isDrivenByHand) return;
  brain.knockT = P.knockT0 + P.knockTs * (1 - brain.style.skill);
  brain.knockSteer = car.ctl.steerDirect || 0;
}
```

`onContact` then reads as what happens: `startle(race, a); startle(race, c);`, then `const fault = whoCaused(tr, a, c);`.

**Numbers with a name** (the same function).

```js
// before
if (Math.abs(ds) > 0.75 * a.spec.len && Math.abs(dd) < 1.7) fault = ds > 0 ? a : c;

// after: the names stand with the other tuning values in P
const isInLine = Math.abs(ahead) > P.inLineLength * a.spec.len && Math.abs(beside) < P.inLineWidth;
if (isInLine) return ahead > 0 ? a : c;
```

**Use what is there** (texts such as a player's name, written into the page).

```js
// before: the same function in js/ui.js, js/skins.js, js/trainlab.js and js/perf.js, and places that used none of them
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// after: one in js/util.js that every screen uses
row.innerHTML = `<b>${U.esc(name)}</b>`;
```

In code that runs every step, a helper may cost time. Measure before deciding that it does, and say so in a comment.

## What the check sees

`tools/codecheck.js` finds long lines, several statements in a line, functions over 60 lines, unused functions, variables and table
values, and debug output. What was there on 2026-12-25 is on its list, `tools/codecheck-baseline.json`. The list only shrinks: run
`--shrink` after cleaning something up, and never add to it. Names, comments and the right cut between functions no tool can
judge. That is what reading the diff is for.
