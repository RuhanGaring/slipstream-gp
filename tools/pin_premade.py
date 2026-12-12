"""Freezes the circuit generator for the premade circuits made with it.

A premade circuit is a seed and candidate of js/trackgen2.js, with a racing line and AI limits
learned on exactly that geometry (js/lines.js, js/limits.js). Any later change to the generator
would move the circuit under that data, so the premade ones run on this frozen copy of it:
js/trackgen2-fixed.js, the same code under the name F1.TrackGenFixed.

Run this only when a premade circuit is being rebuilt on purpose, then learn it again:
  python tools/pin_premade.py [2]
  WRITE=1 node tools/learnpar.js <id>
  node tools/premade_preview.js

There are two frozen copies. js/trackgen2-fixed.js (F1.TrackGenFixed) builds the town circuits
(def.fixed without v) and holds rehydrate(), added by hand, for building them on a worker: pinning
it again would drop that. js/trackgen2-fixed2.js (F1.TrackGenFixed2, "python tools/pin_premade.py 2")
is layout version 6 and builds the open circuits (def.fixed.v === 2). A def's look, trees and landmark,
when it has them, replace the ones the generator drew, so a premade keeps its venue's sky and scenery.
"""
import pathlib, sys
V2 = len(sys.argv) > 1 and sys.argv[1] == '2'
NAME = 'TrackGenFixed2' if V2 else 'TrackGenFixed'
FILE = 'js/trackgen2-fixed2.js' if V2 else 'js/trackgen2-fixed.js'
ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'js/trackgen2.js').read_text(encoding='utf-8')
head = """// FROZEN COPY of js/trackgen2.js, made by tools/pin_premade.py. Do not edit: the premade circuits
// in js/tracks.js (def.fixed) are built by this code, and their racing lines and AI limits were
// learned on exactly what it makes. Work on the generator goes in js/trackgen2.js.
//
"""
tail = """  // a premade circuit: one candidate of one seed, under its own id and name
  function premade(def) {
    const f = def.fixed, a = attempt(f.seed, f.style, f.cand);
    if (!a.ok) throw new Error('premade circuit ' + def.id + ' does not build: ' + a.why.join(', '));
    const d = a.res.def, tr = a.res.tr;
    Object.assign(d, { id: def.id, name: def.name, country: def.country, flag: def.flag, blurb: def.blurb });
    if (def.look) d.look = def.look;
    if (def.trees) d.trees = def.trees;
    if (def.landmark) d.landmark = def.landmark; // (the scenery's landmark: drawn only, the road never sees it)
    delete d.gen;
    tr.id = def.id; tr.name = def.name;
    return tr;
  }
"""
a = '  F1.TrackGen2 = { _city:'
assert src.count(a) == 1
out = head + src.replace(a, tail + '  F1.' + NAME + ' = { premade, _city:')
(ROOT / FILE).write_text(out, encoding='utf-8')
print('wrote', FILE)
