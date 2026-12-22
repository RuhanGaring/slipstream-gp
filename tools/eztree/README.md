# The trees, third set (2026-12-22)

Makes `assets/trees3.bin`, `assets/trees3_c.webp` and `assets/trees3_n.webp`, the trees `js/r3-eztree.js` draws. Working
copy with the downloaded scans and node_modules: E:/f1/tools/eztree.

1. `python atlas8.py [cells]`: the atlas. Each cell is a small branch grown in three dimensions from scanned leaves of
   their real size, projected flat: colour and coverage (`out/t8_c.png`), leaf normal, occlusion and thickness
   (`out/t8_n.png`), and each cell's outline (`out/t8_hull.json`).
2. `node gen3.mjs TAG`: sixteen variants, three of them palms (`out/treesTAG.bin`). Species, sizes and budgets are the tables near the end.
3. `python pack3.py TAG ROOT`: into a game folder's assets, then stamp. Changed contents need new file names (FILES in
   `js/r3-eztree.js`): the browser keeps BC7 copies of the pictures by name.

The palm's leaf and trunk are drawn by atlas8.py itself. Sources: SOURCES2.txt, plus ambientCG LeafSet014 (CC0). The sections below describe the earlier sets.

# Trees (gen2)

Makes `assets/eztrees.bin`, `assets/eztrees.webp` and `assets/eztrees_n.webp`, the trees `js/r3-eztree.js` draws.
Since 2026-12-18 the trees are grown by our own generator; the EZ-Tree bake below is kept for reference.

Work in `E:/f1/tools/eztree` (the scripts use relative paths: `out/`, `src_dl/`, `src_dl2/`; texture sources in `SOURCES2.txt`).

1. `python atlas6.py`: the frond atlas (`out/eztrees6.webp`, `out/eztrees6_atlas.png`, `out/eztrees6_n.png`). Each leaf cell is a whole leafy branch end (a frond) painted from scanned leaves; four bark strips. Uses `atlas5.py`'s leaf cutting helpers.
2. `python soft_n.py 6 10`: the leaf normal map with the leaf rims flattened and their thickness raised (`out/eztrees10_n.webp`).
3. `node gen2.mjs TAG`: the ten variants (`out/eztreesTAG.bin`, gzipped, and `out/prevTAG/*.json`). Species, sizes and budgets are the `SP` / `FIR` tables at the end.
4. Optional: `blender -b -P blender_prev.py -- TAG line|close|mid|far|grove|midline [names]` renders previews (`out/prevTAG_*.jpg`; copy the atlas png to `out/eztreesTAG_atlas.png` first).
5. Copy the bin, `eztrees6.webp` and the soft normal map into `assets/` as `eztrees.bin`, `eztrees.webp`, `eztrees_n.webp`, then stamp.

Limits: under 65536 vertices per variant (uint16 indices); the aW byte 89 marks inner crown volumes (the generator never writes it).

# EZ-Tree bake (before 2026-12-18)


Makes `assets/eztrees.bin` and `assets/eztrees.webp`, the trees `js/r3-eztree.js` draws.

1. In a working folder (the scripts expect `E:/f1/tools/eztree`): `npm i @dgreenheck/ez-tree three`, and copy these four files in.
2. `python atlas.py`: the leaf and bark atlas (`out/eztrees.webp`).
3. `python bake.py preview`: previews of every variant (full, mid and far) in `out/`.
4. `python bake.py export`: `out/eztrees.bin`, gzipped.
5. Copy both files from `out/` into `assets/`, then stamp.

The variants are in `specs.py`: EZ-Tree presets with denser crowns and lighter twigs. `bake.html` bends the leaf normals to each crown's volume and bakes occlusion and a per-cluster tint into the vertex colour. It also builds the mid and far models: a spread-out share of the leaf cards, grown to keep the crown's mass.
