# Cutting the large files: the plan

Written 2026-12-24, after the measurement behind `tools/codecheck.js`. Line numbers and sizes are of that day (commit 06f29d4).

Decided order:

1. One commit once the collision penalties are in: `Game.setState`, `esc` and `inside` once each, the `F1.Wheel` trap.
2. Step 1 (a, b, c), then step 3, once the open branches have landed (feature/mp-ui, mp-admin, mp-play, mp-names, safety-car,
   perf/ready-behind-menu, perf/night-load). They all touch `ui.js`, `game.js` or `race.js`, and a moved block turns each of
   their changes into a conflict that has to be redone by hand.
3. Steps 2 and 4 only after that, if it was worth it.
4. `step` in `car.js` stays whole.

## Rules for every step

- One block per commit, moved and not rewritten: the same text apart from its first and last lines, so that git shows a move.
- After each one `tools/codecheck.js`, `tools/racehash.js` if the race's code moved, a comparison of pictures if drawing moved.

## Step 1: render3d.js, buildTrackG

2,412 lines, the longest function of the game, already a chain of blocks. Nine of its larger blocks hand nothing on to the next:
run-off 168 lines, asphalt 46, tyre marks 121, painted lines 155, kerbs 136, barriers and dress 507, pit complex 207,
grandstands 282, city blocks 149. They take in 5 to 15 values, nearly always the same (tr, W2, M, add, root, N, hwA, style).

- a. grandstands and pit complex into `js/r3-venue.js` (500 lines): the smallest risk, and the proof that the way works
- b. barriers and dress into `js/r3-barriers.js` (520)
- c. asphalt, marks, lines and kerbs into `js/r3-road.js` (460)

Afterwards the function has about 900 lines and `render3d.js` 12,300 instead of 13,800.

What the checks would not see:

- Blocks that draw from one random generator must keep their order, or every stand and tree lands elsewhere. On a circuit nobody
  pictured nobody would notice.
- Transparent things are drawn in the order they were added.
- What a block leaves for the release of memory at the end of a race.
- The stops between blocks that keep the loading picture moving: a longer freeze shows only on a slow phone.
- The Low and Rock presets and imported tracks, each with branches of its own.

So: pictures of one circuit of each kind at High and Low, and the count of meshes, triangles and materials before and after on
all circuits.

## Step 2: race.js

Contact and walls (322 to 474 and 760 to 958, about 350 lines) into `js/contact.js`; safety car and flags (1470 to 1756, about 290)
into `js/safetycar.js`. The two parts where most race faults were found can then be read by themselves, and two people can work
on the race at once.

The race hash runs 78 % of the race's step, 88 % of the contact between cars and 81 % of the walls. It does not see the end of a
race, a car put back on the road, pit walls on imported tracks, several players (`tools/nettest.js` has those), or the race
thread, which gets its files as text: a function left outside the module is missing only there (codecheck's rule `simreads`).

## Step 3: ui.js

- circuit generator and track import (745 to 1308, about 560 lines) into `js/ui-gen.js`
- settings, advanced graphics, keys and wheel (1552 to the end, about 900) into `js/ui-settings.js`
- the setup menu with its table (1309 to 1551, 240) into `js/ui-setup.js`

The file where most branches collide is cut into four. `tools/skinshot.py --compare` shows every screen before and after in all
themes. Not seen: the way through the menus with a gamepad, the wheel's calibration, and what is kept when a screen is left
without APPLY.

## Step 4: game.js

The events that become messages and sounds (2137 to 2221) into `js/messages.js`, input and touch (161 to 658, about 500) into
`js/input.js`. Before that `Game.setState`: the state of the game is written in 22 places of this file and 4 of `ui.js`, and every
"stuck in state X" fault has to be searched for in all of them. No check sees real pads and wheels, or touch on a real phone.

## Not worth it

- `step` in `car.js` (718 lines). Its first part hands on 41 values, the tyre part takes in 37 and hands on 11, the last part takes
  in 39. Cutting it means a list of 40 arguments or a state object, in code that runs 240 times a second for each of 20 cars and
  was just made 20 % cheaper. It reads well from top to bottom, has headings, and the race hash runs 97 % of it to the last bit.
- The generators' long functions (`townRoadsG` 634, `build0` in tracks 554, `build` in realtracks 578 and others): long but
  straight, each with one caller, and any change of order gives other circuits.
- `drive` (360) and `plan` (253) in `ai.js`: long for the same reason as `step`.
- The copies in the frozen generators, the 19 lines two themes share, a bundler, TypeScript, modules: the numbers give no reason.
  Load order and missing names, the usual argument for them, codecheck finds in 6 seconds.
