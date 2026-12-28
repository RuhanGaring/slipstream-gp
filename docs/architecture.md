# How the code is put together

For somebody who opens this repository for the first time. Every file says at its top what it does and why; this page says
how they fit. Multiplayer has a page of its own (`docs/multiplayer.md`), so do the menu themes and HUDs (`SKINS.md`).

There is no build step. `index.html` loads plain scripts in a fixed order; each is a function that runs at once and puts one
or a few names on the shared object `F1` (`F1.Race`, `F1.R3`, `F1.UI` ...). three.js is the only library.
`node tools/codecheck.js --map` prints which file defines each `F1.*` name and who reads it.

## The parts

| Part | Files | Owns |
|---|---|---|
| Tools for all | `util.js` | maths, random numbers, time formats |
| Circuits | `tracks.js` (builder), `trackgen3.js` (front door of the generator), `trackgen2.js`, `trackopen.js`, `trackcity.js`, `trackharbour.js`, `circuitkit.js`, `surround*.js`, `realtracks.js`, `defaults.js` | the track object `tr`: centre line, widths, barriers, kerbs, heights, pit lane |
| Car | `car.js`, `setup.js`, `damage.js`, `softbody.js` | one car's physics and its state `c` |
| Drivers | `raceline.js`, `ai.js` and its parts `ai-*.js`, `gripmodel.js`, `learncore.js`, `bonn.js`, `aimem.js` | the racing line, the plan and the decisions `c.brain` |
| Race | `race.js`, `stewards.js`, `netsim.js` | the race object: cars, clock, flags, pit stops, contact, who caused a collision, result |
| Threads | `simworker.js`, `thinkpool.js`, `softworker.js`, `gen2pool.js`, `learnjob.js` | nothing: they carry the parts above to other threads |
| Game control | `game.js` | the frame loop, settings, saves, which state the game is in |
| Start | `startup.js`, `shadercount.js` | what is made before the menu and what under it, the shaders counted as they are built |
| Input | `keyboard.js`, `keymap.js`, `touch.js`, `mousesteer.js`, `pads.js`, `controls.js` | the player's devices; `controls.js` turns them into the car's `ctl` |
| 3D picture | `render3d.js` and `r3-*.js` | the scene, the cars' models, light, weather, cameras, post-processing |
| 2D picture | `render.js`, `sprites.js` | the circuit's 2D world (`Game.world`, which the 3D scenery is placed from too) and the renderer for machines without WebGL |
| Screens | `ui.js`, `netui.js`, `genmenu.js`, `trainlab.js`, `loadmap.js`, `menubg.js`, `skins.js`, `skins/`, `hud.js`, `huds/` | the page |
| Sound, wheel | `audio*.js`, `ffb.js`, `wheel.js` | |
| Records | `replay.js`, `flashback.js`, `rewind.js`, `profile.js` | recordings of a race, the flashback, the player's career |
| Files and offline | `offline.js`, `sw.js`, `perf.js` | the download cache, the frame time overlay (F8) |

Written by tools, never by hand: `lines.js`, `limits.js`, `default-*.js`, `premade.js`, `gripmodel-data.js`, `js/real/`,
`js/assets/`. Frozen on purpose: `trackgen2-fixed.js` and `trackgen2-fixed2.js` are copies of older generators,
kept so that saved circuits come out exactly the same. Do not tidy, fix or share code with them.

## One frame, from input to picture

`frame` in `game.js` runs once per screen refresh and calls `tick(dt)`:

1. **Input.** `pads.poll`, `pads.pollWheel`; keys and touch come in as events. `controls.apply` turns them into the player's `c.ctl`.
2. **Physics.** The race moves in fixed steps of 1/240 s (`Race.step`, which calls `Car.step` for each car). `tick` works out
   how many steps the frame owes. Normally it asks the race thread for them and carries on at once with the answer to the
   frame before; without a worker it steps the race itself.
3. **What follows from it.** The replay recorder, the flashback ring, smoke and sparks, race messages, the camera, the HUD, sound.
4. **Picture.** `blendPoses` puts each car where it is between two steps, `R3.render` draws, `restorePoses` puts the true
   positions back. Nothing may change a car between those two calls.

`Game.state` says what the frame is about: `menu`, `loading`, `race`, `rewind` (a flashback), `replay`, `results`.
Only `setState` in `game.js` writes it, and once `net.js`, when a session ends while the race is still loading.

## The start

`startup.js` works through two lists. `beforeMenu` is what the menu itself needs, behind the boot screen. `behindMenu` is what the
next race needs: textures, cars, the circuit it will most likely be on, its shaders. That second list runs while the menu is
used, so everything in it is a generator (`R3.stepG`) or a chain of short tasks: nothing may hold the page for long. A race that
is started early calls `standAside`. It waits for the part that cannot be left half done (`busy`) and makes the rest itself.

## Threads

- **The race thread** (`simworker.js`). It holds the race that counts while a race runs live. The page has a full copy, renewed each
  frame, and everything on the page reads that copy. Paused, in a flashback, a replay or the results, the page's copy is
  the one that counts and is sent back (`sync`) when the race goes on. So while a race runs, writing to a car on the
  page does nothing lasting: send a command with `Game.simAct('set', car, [path], value)`.
- **The look-ahead** (`thinkpool.js`): AI drivers try out futures on several workers, normally started by the race thread.
- **Others**: crash structures (`softworker.js`), circuit generation (`gen2pool.js`), teaching the AI a new circuit
  (`learnjob.js`), textures, the car reflections, imported tracks, engine sound (an audio worklet).

Workers get no script files. A file whose body is `function simModule(G)` puts itself on the list `F1simMods`, and a worker is made
from the text of those functions. That is why the game also runs from a file on disk, and it has three consequences:

- A `simModule` may only use what is inside it and what is on `F1`. A constant above the function is missing in the worker.
- It may not touch the page (`document`, `window`, `F1.UI`, `F1.R3`).
- Data that is not a `simModule` (`F1.Lines`, `F1.Limits`, `F1.AIMem` ...) must be handed over in the worker's first message.

## Rules

1. Circuits, car, drivers and race know nothing of the page, the picture or the game control. They also run in Node.
2. The picture, the HUD and the sound read the race. They do not change it.
3. One file assigns `F1.X`. Another file that needs to change something in X calls a function of X.
4. While the page loads, a file may only use what stands above it in `index.html`. Inside functions any `F1.*` name will do.
5. A saved circuit's id holds the number of the layout that made it. A change to what a generator produces is a new layout number,
   and the old number keeps its result.
6. The race repeats exactly from the same seed: random numbers come from `U.rng`, never from `Math.random`, in anything that
   decides the race.
7. No new file over 1,500 lines and no new function over 60. The present ones are on a list that only shrinks.
8. The lines themselves: `docs/code-style.md`.

Not everything keeps to these yet. The known exceptions are in `tools/codecheck-baseline.json`.

## How to

**Add a default circuit.** Generate it, take its id, add a line to the list in `js/defaults.js`, put its name in one of the calendars if it
should be raced there, then run `node tools/default_circuits.js` as its header explains. It writes the map, the routes and the
AI's line.

**Add a setting.** Its default goes into `Game.settings` in `js/game.js` (graphics: `ADV`, with a value per preset in `ADV_P`), its row
into the settings screen in `js/ui.js` with `optRow`, what it does at once into `Game.applySettings`. Read it so that a save from before it
existed still works. A theme may draw a picture for the row by its label (`PICS` in `js/skins/neon.js`): after renaming a label, look there.

**Add a theme or a HUD.** `SKINS.md`. Two files each, a line in `js/skins.js`; copy `bare.js`.

**Add a field to a car, its brain or a wheel.** If it is there from the start, set it in `makeCar`. If the race adds it later, name it in
`LATE` in `js/car.js` as well, so that all cars keep one layout in memory; without that every read in the physics gets slower.
Numbers start as `NaN` there, anything else as `undefined`. It then crosses to the page by itself; list it in `SKIP_CAR` in
`js/simworker.js` if it is large and never changes. Check with `tools/rewindtest.js`.

**Add a script.** Name it in `index.html` after everything it needs while loading. If the race needs it, write it as a `simModule`, and add
it to `tools/load.js` if the Node tools need it too.

## Testing

| Question | Command |
|---|---|
| Is the code sound? | `node tools/codecheck.js` (names, load order, unused code, sizes, style) |
| All quick checks together | `node tools/checkall.js` |
| Do the same races still come out the same, to the last bit? | `node tools/racehash.js`, or with two folders to see where they part |
| Was code only moved, not changed? | `node tools/movecheck.js` (against the last commit, or any other) |
| Did the car's handling change? | `node tools/physsuite.js` |
| Flashback, race thread | `node tools/fbtest.js`, `node tools/rewindtest.js` |
| Time trial: restart, flying start, flashback, wreck | `node tools/restarttest.js`, `node tools/flystarttest.js`, `node tools/trialrewindtest.js`, `node tools/trialwrecktest.js` |
| Damage, soft body, setup, weather | `node tools/dmgtest.js`, `softtest.js`, `setuptest.js`, `wxtest.js` |
| Who caused a collision | `node tools/stewardtest.js` (staged contacts), `node tools/stewardraces.js OUTDIR` (whole races) |
| Multiplayer | `node tools/nettest.js` (`LIST=1` lists the parts) |
| Tunnels after a generator change | `node tools/tunneltest.js` |
| Real circuits | `node tools/realcheck.js` |
| A whole race without a picture | `node tools/simrace.js [track] [laps]` |
| The player's way through the game | `python tools/playcheck.py OUTDIR` (needs a graphics card) |
| Every screen of a theme | `python tools/skinshot.py --skin <id>` |

Before a release `python tools/stamp.py` gives every script in `index.html` its new version and rewrites the list of files for offline
play. A changed file without a new stamp may not reach the player.
