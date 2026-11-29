# EZ-Tree bake

Makes `assets/eztrees.bin` and `assets/eztrees.webp`, the trees `js/r3-eztree.js` draws.

1. In a working folder (the scripts expect `E:/f1/tools/eztree`): `npm i @dgreenheck/ez-tree three`, and copy these four files in.
2. `python atlas.py`: the leaf and bark atlas (`out/eztrees.webp`).
3. `python bake.py preview`: previews of every variant (full, mid and far) in `out/`.
4. `python bake.py export`: `out/eztrees.bin`, gzipped.
5. Copy both files from `out/` into `assets/`, then stamp.

The variants are in `specs.py`: EZ-Tree presets with denser crowns and lighter twigs. `bake.html` bends the leaf normals to each crown's volume and bakes occlusion and a per-cluster tint into the vertex colour. It also builds the mid and far models: a spread-out share of the leaf cards, grown to keep the crown's mass.
