# Credits

## Car models

The eleven teams race nine 2026 car models by **Dave Love SketchFab (@Tyler_Dave)**, each listed on Sketchfab
under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/):

| File | Model | Source |
|---|---|---|
| `js/assets/cars/sf26.js` | 2026 Ferrari SF-26 | https://sketchfab.com/3d-models/e5ca6cecdc42449283f4bed27360f2a7 |
| `js/assets/cars/w17.js` | 2026 Mercedes W17 | https://sketchfab.com/3d-models/b806f1e70aa343219e7158169549b97b |
| `js/assets/cars/mcl40.js` | 2026 McLaren MCL40 | https://sketchfab.com/3d-models/96214ad5624f42a0861f77008f8d29e7 |
| `js/assets/cars/rb22.js` | 2026 Redbull RB22 | https://sketchfab.com/3d-models/0a3d24a58e0549d591a5a48c22eec383 |
| `js/assets/cars/amr26.js` | 2026 Aston Martin AMR26 | https://sketchfab.com/3d-models/a50d1c7bc086455c9412470d93fc3fc7 |
| `js/assets/cars/r26.js` | 2026 Audi R26 | https://sketchfab.com/3d-models/32bf228264b047669b100b0f1b8769ac |
| `js/assets/cars/mac26.js` | 2026 Cadillac MAC-26 | https://sketchfab.com/3d-models/95bcd37aa7c649779efc33b90b6c023e |
| `js/assets/cars/vf26.js` | 2026 Haas VF-26 | https://sketchfab.com/3d-models/1f41e03886724bc6acd16c92402989bc |
| `js/assets/cars/fw48.js` | 2026 Williams FW48 | https://sketchfab.com/3d-models/4efa51e6d64a4192a83418f1b715c671 |

Changes made for this game (`tools/car_prep26.mjs`, packed into script files by `tools/car_pack.py`): re-axed and placed so each car's steering wheel sits at
the driver's hands, wheels and steering wheel split out so they turn, simplified into two levels of detail
plus a far mesh with baked colours, the models' race numbers removed (the game draws its own), and textures
resized and re-encoded as WebP. The teams' and sponsors' names and logos were replaced with the game's own
(2026-12-19); the models' materials and textures are otherwise kept as made. Two teams run another model with
its bodywork unwrapped anew and a paint job of our own, new rims and steering wheel lettering, and its original decals removed:
Mistral (`js/assets/cars/mis26.js`) the AMR26, and Tessera (`js/assets/cars/tes26.js`) the RB22, with covers added to its wheels.

The cars are modelled on real 2026 cars. The game is not affiliated with or endorsed by any team, manufacturer or
sponsor. The source files' texture names suggest parts of them came from earlier community mods, so check the
provenance before any commercial use. The teams, drivers and circuits in the game are fictional.


## Safety car

`js/assets/safetycar.js` is "CarConcept" by **Eric Chadwick, Darmstadt Graphics Group GmbH** (from a public domain
model by Unity Fan), one of the Khronos glTF Sample Assets, under
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/):
https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept

Changes made for this game (`tools/sc_prep.js`): turned into the game's axes and placed on the ground; the engine,
pedals, floor mats, axles and the licence plate (which carries the Khronos logos) removed; every texture dropped and
each part given a plain material; the front wheels straightened; repainted in the game's own safety car livery with a
roof light bar and lettering.

## Textures, skies and foliage (CC0, no attribution required, credited with thanks)

- Poly Haven (https://polyhaven.com): asphalt_track, asphalt_pit_lane, gravel_floor_02, concrete_wall_008,
  coast_sand_01, pavement_02, painted_concrete, metal_plate, painted_plaster_wall, the leaf and twig atlases
  of island_tree_01, tree_small_02 and fir_tree_01, and the HDR skies overcast_soil_puresky,
  citrus_orchard_road_puresky, kloofendal_48d_partly_cloudy_puresky, sunflowers_puresky and
  industrial_sunset_puresky.
- Poly Haven 3D models (CC0), baked into 8-view tree impostors by tools/assets_trees.py: island_tree_01,
  island_tree_02, tree_small_02, fir_sapling_medium and quiver_tree_01.
- Trees (assets/trees3.bin, assets/trees3_c.webp, assets/trees3_n.webp): grown for the game by
  tools/eztree/gen3.mjs, their leaf and bark atlas made by tools/eztree/atlas8.py, from CC0 scans:
  ambientCG (https://ambientcg.com) LeafSet014, LeafSet016, LeafSet022, LeafSet023, LeafSet024, Bark001,
  Bark004, Bark009; Poly Haven (https://polyhaven.com) fir_tree_01 and pine_tree_01 leaf textures;
  texturecan pine bark.
- Grass (assets/ktx/grass*.ktx2): modelled blade by blade and rendered for the game with Blender by tools/grass_sward.py
  and tools/grass_pack.py; no photographs or scans.
- ambientCG (https://ambientcg.com): Rubber004, Facade001, Facade002, Facade006, CorrugatedSteel005 (venue buildings, via tools/assets_venue.py).
- Background terrain: Terrain Tiles on AWS Open Data (https://registry.opendata.aws/terrain-tiles/, Mapzen terrarium format), via tools/terrain_prep.py. Contains SRTM (NASA), GMTED2010 (USGS), NED / 3DEP (USGS), ETOPO1 (NOAA) and other open elevation data; full attribution: https://github.com/tilezen/joerd/blob/master/docs/attribution.md. Places: Hakone caldera, Serrania de Ronda, Monaco and the Maritime Alps, the Eifel, Interlagos, Montreal, Silverstone, Imola, the Liwa dunes, Austin.
- Spa-Francorchamps land (`js/real/spa_dem.js`): Copernicus DEM GLO-30, (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. Registered to the circuit with its raceway geometry and forest outlines from OpenStreetMap, (c) OpenStreetMap contributors, ODbL (https://www.openstreetmap.org/copyright). The surface model's forest canopy taken out, filtered and resampled (25 m around the circuit, 200 m beyond) by E:/f1/kit/spaterrain/tools (register.py, build_dem.py).
- Real circuit elevation (calibration of the circuit generator, Track Lab reference profiles): circuit centrelines from bacinger/f1-circuits (MIT, Copyright (c) 2019-2025 Tomislav Bacinger, https://github.com/bacinger/f1-circuits), heights from the same Terrain Tiles on AWS Open Data at zoom 14, via tools/f1elev_prep.py.
- ambientCG (https://ambientcg.com): Fence003 (chain-link catch fences), Facade018A, Facade019A, Facade020A (city mid-rise fronts), Bricks105 (paddock buildings), Concrete046 (grandstands), via tools/assets_scenery.py. All CC0.
- ambientCG (https://ambientcg.com): Plaster001 and PaintedPlaster017 (harbour-town stucco fronts and retaining walls), RoofingTiles013A (clay roofs), Tiles107 (tunnel wall tiles), with facades drawn over them by tools/assets_city.py. All CC0.

## Models

- Driver's arms and gloves: the MakeHuman base mesh with its default skeleton and skin weights
  (https://github.com/makehumancommunity/makehuman), CC0 1.0. The right arm is cut out, dressed in a glove
  with a long cuff and a suit sleeve, and closed on each car's own grips off line. Its two
  pictures (assets/glove_n_1024.webp, assets/glove_m_1024.webp) are painted by formula;
  the team words and numbers on them are the game's own, set in Titillium Web (see Libraries).

## Libraries

- three.js r158 (MIT), vendored in `js/vendor/`.
- three.js r158 KTX2Loader with its ktx-parse (MIT), zstddec (MIT) and Basis Universal transcoder (Apache 2.0), vendored in `js/vendor/ktx2/`. The KTX2 textures in `assets/ktx/` were encoded with the Khronos KTX-Software tools (`tools/ktx_prep.py`).

Titillium Web is licensed under the SIL Open Font License 1.1 (Accademia di Belle Arti di Urbino), bundled in assets/fonts for offline play.

The interface designs in css/skins use Encode Sans, Saira, Archivo, Barlow, Barlow Semi Condensed and Exo 2, all under the SIL Open Font License 1.1, taken from the Fontsource packages (5.3.1). The files and their licences are in assets/fonts/ui.

- Driver suit cloth relief, and the glove's fine knit: ambientCG Fabric066, Fabric061, Leather039 (CC0), https://ambientcg.com
