# Skins: a whole new look for the interface

A skin replaces every menu screen's look and layout, the menu background and the HUD. The game's own look is what
stands when no skin is active, and it is untouched by all of this. Written for the people who design the skins.

## 1. Files

Yours, and only yours:

| file | what |
|---|---|
| `css/skins/<id>.css` | all your styles, your `@font-face` rules |
| `js/skins/<id>.js` | your `F1.Skin.register({...})` |
| `assets/ui/<id>/` | your pictures (svg, webp). Everything together, fonts included, under 1.5 MB |

Read only: `css/skins/core.css`, `js/skins.js`, `js/skins/bare.js` (a working example of every hook), `js/ui.js`,
`js/hud.js`, `index.html`. Need a change there? One exact request to main.

Ids: `streak`, `neon`, `tag`, `silver` (the light one), `studio`. `bare` is core.css and the example.

Shared pictures: `assets/ui/cars/<team>_<angle>.webp`, cut to the car (`side` about 1480x300), transparent, with a soft
floor shade; angles `side`, `front34`, `rear34`, `front`; `F1.Skin.car(team, angle)` gives the address. Fonts: `assets/fonts/ui/`.
In css, addresses are relative to the css file: `url(../../assets/fonts/ui/saira.woff2)`, `url(../../assets/ui/<id>/x.svg)`;
in js, relative to the page: `assets/ui/<id>/x.svg`.

## 2. Looking at it

Open the game with `?ui=<id>`. A chooser stands at the foot of the page (Shift + the key left of 1 hides it); the key
left of 1 goes to the next skin at once, in a menu or in the middle of a race. `?ui=none` is the present look.

Pictures without a GPU and without starting a race:

    python tools/skinshot.py --skin tag                                   every screen, every HUD state, four sizes
    python tools/skinshot.py --skin tag --only team,main-home,hud:race --sizes desktop --jobs 2
    python tools/skinshot.py --skin tag --only 'main*,hud:pit' --sizes laptop,portrait
    python tools/skinshot.py --skin tag --dom                             the outline of every screen's elements (dom.txt)

Sizes: `desktop` 1920x1080, `laptop` 1366x768, `landscape` 844x390 and `portrait` 390x844 at two pixels a point.
Output: `E:/f1/env/look/skins/<id>/<size>_<screen>.png` (or `--out DIR`), with `report.txt`: text cut off, covered, on other
text or off the screen, contrast measured on the picture (desktop and portrait), type under 12 px (11 on a phone), letters used as
icons, names that end in dots, items one cannot reach, fonts that did not load, script errors. It must be empty but for what you
can defend; `data-deco` on an element says its text is only decoration. `--no-check` is quicker, for a look in between. Every call has its
own port and browser, so several people can run it at once; keep `--jobs` at 2 or 3 then, and pick screens with `--only`.
There is no 3D in the tester: no live car (`ctx.live3d` is false, so your photograph shows), and the settings rows of the
3D graphics are missing. The outline of the undecorated screens is in `E:/f1/env/look/skins/bare/dom.txt`: keep it open.

## 3. The stylesheets

With a skin on, `style.css`, `viewer.css` and `mobile.css` do not apply at all. `core.css` gives structure: which screen
shows, what scrolls, what a thumb reaches, what a phone hides, and a plain readable default for everything.

- **core.css is one cascade layer. Any plain rule of yours beats it**, however short its selector. Never `!important`, and
  do not put your rules in a layer.
- It takes nothing for granted about light or dark. Set the variables in your own `:root`:
  `--ground --panel --panel-2 --ink --ink-2 --ink-3 --line --accent --on-accent --focus --on-focus --good --warn --bad
  --best --info --ty-s --ty-m --ty-h --ty-i --ty-w --font --side --head --foot`. A light skin sets `--ink` dark and
  `--ground` light and every default follows. (The race itself stays dark or bright as it is: a light skin's HUD needs
  its own grounds.)
- On the focused item core.css sets `--ink`, `--ink-2`, `--ink-3` to `--on-focus`, so children follow. If your focus does not
  turn the ground over, set them back on `.f`.
- `body` classes you can use: `compact` (phone layout, or any window under 900 px wide or 520 px high), `mobile` (touch
  controls in a race), `three` (the 3D renderer runs), `simrace` (simulation handling), `rewinding`. `html[data-ui=<id>]`.
- Do not hide `#touch`, `#hint`, `#fb`, `#viewer`: they stay the game's own elements and you style them (section 8).

## 4. The skin object

The skin's file can run before the game's own files. At its top take only `F1` and `F1.Skin`; read `F1.U`, `F1.Data`,
`F1.Game` and the rest inside the functions that use them, or they stay undefined on a slow start.

```js
F1.Skin.register({
  id: 'tag', name: 'Tag',
  mount(ctx) {}, unmount() {},        // the skin goes on / off. Undo in unmount whatever you added outside #skinbg and #hud-skin
  screens: { '*'(scr, ctx) {}, team(scr, ctx) {}, ... },   // section 5
  parts:   { opt(el, d, ctx) {}, foot(el, d, ctx) {}, ... },
  bg:      { mount(host) {}, set(kind) {}, screen(id) {}, progress(p) {}, unmount(host) {} },   // section 6
  showroom:{ team: {...}, main: {...} },                   // section 6
  hud:     { build(box, m) {}, setup(m) {}, update(m) {}, ... },                                 // section 7
  draw:    { trackmap: {...}, thumb: {...}, minimap: {...}, loadmap: {...} },                   // section 6
  icons:   { go: '<path .../>' },     // your drawing of any built-in icon
});
```

Everything is optional. An error in one of your functions is written to the console and the game goes on.

`ctx`: `{ id, opts, game, data, tracks, compact, touch, reduced, live3d, pad, go, h, icon, car, esc }`. `h(tag, cls, html)`
makes an element; `reduced` is prefers-reduced-motion; `pad` a gamepad in use; `go(screen, opts)` changes the screen;
`game.flow` is what has been chosen so far: `{ kind: 'race'|'weekend'|'tt'|'champ'|'spectate', mode: 'arcade'|'sim', track,
team, driver }`; `game.champ` a season under way; `data.TEAMS[k]` `{ id, name, base, accent, drivers, ... }`; `tracks.DEFS`.

Helpers on `F1.Skin`:
- `icon(name, cls)`: an svg, class `ic`, stroked with currentColor (`stroke-width` in css). Names: `left right up down go
  back aup adown undo redo check close plus minus play rewind forward pause first last`, and yours. The letters the game's
  markup uses as arrows and ticks are turned into these by themselves, wherever they turn up in a menu.
- `team(k)`: `{ base, accent, main, ink, onLight }`: `ink` is that team's colour made readable on a dark ground, `onLight` on
  a light one. Some teams are white, some nearly black: never put team colour under text without these.
- `loop(f(dt, t), hz, on)`: runs `f` at most `hz` times a second while the skin is on, the page is seen and `on()` is true;
  with reduced motion once. Returns a stop function. Use it for every animation drawn by script.
- `car(team, angle)`, `esc(text)`, `h`, `still()` (reduced motion).

## 5. Screens

`js/ui.js` builds a screen, hands it to `screens['*']` and then to `screens[<id>]`, and only then shows it. At that moment
**the elements are not on the page yet** (no sizes: measure in requestAnimationFrame) and no handler is attached.

`scr` is `{ el, items: [{ el, activate, left, right, onFocus }], focus, nav, cols, back, primary, onKey, ... }`.

You may: move, wrap, add and remove elements inside `scr.el`; add classes; set `scr.nav`; set `scr.focus`.
You must:
1. keep every `items[k].el` element itself, on the screen and visible (style it, move it, fill it differently, but do not
   replace it: clicks, hover, focus `.f` and the scroll into view hang on it). Do not reorder `scr.items`.
2. keep elements that the game writes to later (marked "live" below) or build your own from the matching part;
3. keep the class names inside option rows: `.ar-l` and `.ar-r` are where a click means less and more, `.v` the value.
   If you rebuild the inside of a `.mi` or `.btn`, keep its text in the first `span` (or mark it `data-label`): some change
   while the screen stands (SAVE RACE DATA, the "sure?" of a quit).

**Moving the focus.** `scr.nav`: `'v'` up/down moves and left/right changes the value; `'h'` left/right; `'grid'` with `scr.cols`;
`'spatial'` goes to whichever item lies that way on the screen: set this when your arrangement is not the game's order.
Rows with values keep left and right for themselves. `scr.edge(dx, dy)` is called when nothing lies that way.

**Classes**: `.scr.on` the screen shown (enter by css from `.scr` to `.scr.on`; it leaves within 400 ms), `.f` focus, `.sel` or
`.on` chosen, `.dis`, `.off`, `.dim` cannot be used now, `.gen` made by the generator, `.me` the player's row.
`.stage` is on every screen's main frame (a hook for its entrance).

**On a phone** (`compact`): screens scroll as one column; `.m-bar` holds BACK and the main action, and the `.btn.go` and the
prompts `.foot` are hidden. A first tap on something that previews only shows it; the second tap takes it.

**Parts** (made more than once, also after the screen is up, so decorate them here and not in the screen):

| part | element | data |
|---|---|---|
| `header` | `.hdr`: `.hdr-ev` (`.mark`, `.ev`, `.ev.dim`), `ol.steps > li(.done .cur)` | `{ step, steps: [names], at, kind, mode }` |
| `foot` | `.foot > span > .key` + text; `.sp` a gap | `{ prompts: [[key, text] or '\|'], pad }` |
| `opt` | an option row: `.on` label + `small`; `.val` = `.ar-l .v .ar-r`; `.pips` (`i`, `i.on`) or `.pips.bar > .fill` | `{ label, sub, values, fine, value(), text(), at() }` |
| `teamcard` | `.tm-card` on team and driver, made anew at each change; variables `--tc` colour, `--tk` readable colour, `--tc2`, `--tf` | `{ team, driver }` (driver undefined on team select) |
| `raceinfo` | `.wk-info` on setup and car setup, made anew at each change | `{ kind, track, team, driver, options, sim }` |
| `trackinfo` | the frame of `track`, after each change of circuit | `{ name, blurb }` |

**The screens.** Outline of each: dom.txt (section 2). What is worth knowing:

| id | what it holds |
|---|---|
| `title` | `.stage .brand .press`, `.legal`; no items; any key goes on |
| `welcome` | first start: 3 `.card`, and `.mi.wl-skip` |
| `main` | tabs HOME RACE SEASONS OPTIONS. All panes exist at once, `.pane.on` shows. `scr.tabs = { names, get(), set(k), panes: [el], buttons: [el] }`; its items carry `tab` (which pane). Q/E or LB/RB change tab, the rest moves by position, so any arrangement works. Each pane: a `.band` (`bd-day` today's race, an item; `bd-trk` a rail of `.ctile` circuits, all items; `bd-sea` calendar and standings, to read; `bd-set` the player's settings, to read) and `.tiles` of `.htile` (first one `.hero`). In a tile: `.t-eye .t-title .t-text .t-stats .t-log .t-next .t-meta canvas.t-map .t-go`. States: nothing played yet, career or championship under way, season over with offers |
| `profile` | `.pf-stats` 7 numbers, `.pf-two`: records table and trophies (`.got`), BACK |
| `mode` | 2 `.card`: arcade, simulation; `.keys-big` the keys |
| `track` | `.trk-info` (live: `.trk-name .trk-meta .trk-blurb .trk-stats`), `.trk-map canvas` (live), `.rail` of `.tile`, about 22, the last is the generator |
| `gen` | `.gx-tabs`, `.gx-rail` (styles, `.gx-seed` with a typed number, new, save, train AI, race), `.gx-stage` (live: name, line, `.gen-ai` with `--p`, map, `.gx-load` while it works, numbers, `.gx-recent`). **It is about to get about eight more option rows** (place, era, length, corner type, straights, climb, width, run-off), each with a lock beside it, plus "re-roll the rest" and "re-roll one sector": let the rail scroll and design a row with a lock |
| `genSaved` | `.gx-grid` of `.gx-card`, `.gx-act` buttons, or `.gx-empty` |
| `team` | `.tm-list` of 10 `.tr-row` (`.sw` colour, `.nm`, `.pu` power unit, `.rt` rating), the team card |
| `driver` | 2 `.dr-card`, the team card |
| `setup` | `.opts` (sections `.opt.sec`, rows), `.weekend` with the race info, and the way on `.btn.go` |
| `carsetup` | `.opts`, 22 rows; `.cs-panel` (live: help for the row in focus and 8 numbers), reset, done |
| `settings` | first row `.opt.tabrow` is the section chooser: `scr.sections = { names, ids, at, set(k) }` lets you draw tabs instead (hide the row only if your tabs work with keyboard and pad: simplest is to keep it as the item and draw it as the tab bar). Then rows, `.btn.apply` (`.dim` when nothing waits), BACK. Up to about 25 rows: it scrolls |
| `gfxadv` | two columns of rows, `.two.adv` |
| `controls`, `keys` | `.ctl` rows to read; `.opts.km` rows to rebind (live, "press a key") |
| `wheel`, `wheelcal`, `wheelmap` | `.wh-dev` with live bars, calibration steps `.wc-*`, `.wm-cap` + rows. States: no wheel found (`.none`), waiting, done |
| `loading` | `canvas.ld-3d` the drawn map; `.ld-num .ld-session .ld-country .ld-track .ld-blurb .ld-learn(.on, --p) .ld-stats .ld-driver`, `.ld-foot` (`.ld-tip .ld-bar i .ld-state`), live; class `ready` at the end: "press a key". `#skinbg` stands behind with kind `load` and `--p` |
| `pause` | `.menu .mi` (4 to 7), `.pause-info` rows |
| `ttend` | end of a time trial: `.pf-stats.tt`, `.debrief`, buttons |
| `results`, `quali`, `standings` | `.podium .pod(.p1 .me)`, `table.res` (`tr.me tr.out tr.cutline td.pos td.fl td.pts .pen`), `.debrief` (`.db-l .db-pb .db-tip .db-tro`), buttons `.res-actions .btn`. The table scrolls with up and down |
| `offers` | `.card` per contract |

Hidden panes and closed screens must not animate. Titles can be long (`The Very Long Name Of A Circuit`): break, never cut.

## 6. Background, live car, drawn maps

**`#skinbg`** stands behind every menu, above the race's canvas. `bg.mount(host)` fills it once. `set(kind)`: `'menu'`,
`'load'`, `'show'` (the live car is drawn behind you: leave the background transparent), or null (a race: stop drawing).
**A ground on `#skinbg` must be off for kind show** (`#skinbg[data-kind="show"] { background: none; }`), else team and driver select
show neither car nor room. The page tester cannot see this (it has no 3D): look at both screens in the real game.
`data-kind` and `data-screen` are on it for css; `--p` goes from 0 to 1 while loading; `bg.screen(id)` tells you the
screen. Over a paused race and results there is no `#skinbg`: the frozen frame is behind, and `#shade` (`.pause`, `.full`) is
yours to tint it (core: the ground at 80%). `#shade.on` is a menu, `.on.show` a menu with the live car. No blur filters.

**The live car** (`showroom`): name the screens on which it stands, with a view, or `true` for the usual one. Works in the game
with 3D (`ctx.live3d`), else show the photograph. The car is that of the team in focus (`team`, `driver`) or the last one
raced; `{ team: 3, driver: 0 }` in the view names one. A view is any of (js/r3-showroom.js, `VIEW`):

`pos [x, y, z]`, `at`, `fov` camera in metres (car at the origin, nose along +x at `ang` 0) · `ang` turntable angle in radians, `spin`
its speed (0 stands) · `shift [x, y]` moves the picture by that share of the screen · `room { top, low, floor }` linear colours,
each `[r, g, b]` · `glow`, `ring` strength of the team's colour on wall and floor (0 none) · `exp`, `vignette` · `paint(ctx, w, h, team,
driver)`: a 2D picture as wall and floor in place of the room, with `mirror` and `shade` 0 to 1 for the car's image and shadow in
it. It is painted once per team, screen and size; `F1.R3Show.repaint()` asks for it again.

It costs one car's drawing each frame, as the present team screen does. Put it on the screens where the car is the picture.

**Drawn lines** take their look from `draw` (give only what differs from the default):
- `trackmap`: `{ edge, s1, s2, s3, mono, overtake, start, num, font, w }`; `edge: null` and `overtake: null` leave them out.
- `thumb`: `{ line, start }`, the small circuits on tiles. They are drawn once: on a focused item whose ground turns over, use
  `filter: invert(1)` on that one canvas.
- `minimap`: anything you hand to `draw()` in your HUD's `map` (below).
- `loadmap`: colours, `font`, `area: (w, h, phone) => [x, y, w, h]` where the map stands, `showKey`, `showStrip` (`LOOK` in js/loadmap.js).
All of them are canvases of the page's size and read well dark on light.
Want the line itself, for your own drawing? `F1.Race.getTrack(id)` or `F1.Tracks.byId(id)`: `tr.x[i], tr.y[i], tr.z[i]`, `i` to `tr.N`,
metres, `tr.sectors [0, s1, s2]` and `tr.drs [{ act, end }]` in metres along the lap, `tr.ds` metres a step, `tr.apexes [{ i, k }]`.

## 7. The HUD

`js/hud.js` works out one model `m` a frame; your view shows it. You get `<div id="hud-skin">`, empty, over the whole screen;
the present HUD's parts are put away. js/skins/bare.js is a complete, plain example: start by copying its shape.

| function | when |
|---|---|
| `build(box, m)` | once, when the skin goes on (before any race: `m.race` may be null) |
| `setup(m)` | each session start, and when switched on in a race. Rows for `m.cars`, `m.tt`, `m.sim`, `m.touch`, `m.units`, `m.hints` |
| `update(m)` | every frame |
| `message({ text, kind, sub, dur })` | `kind` '', `red`, `yellow`, `green`, `blue`, `purple` (fastest lap); `dur` seconds; at most 3 at a time; `text` may hold html |
| `big(text, color)` | GO GO GO, CHEQUERED FLAG, SAFETY CAR, GREEN FLAG: about a second |
| `map(m, draw)` | about 20 times a second: call `draw(canvas, cssSize, look)`; look: `{ pad, edge, edgeW, line, lineW, start, startL, me, meEdge, meR, meW, carR, carW, carEdge }` |
| `pit(o)` | `o` null: shut. Else `{ advice (html), hint, sel, tyres: ['S','M','H','I','W'] }`; an element with `data-c="S"` is a tyre one can tap |
| `mouse(o)` | null, or each frame `{ locked, raw, out (-1 to 1), dead (0 to 1) }` while steering by mouse |
| `remove()` | the skin goes off: stop timers |

**The model.** One object, reused: read it, never keep parts of it or change them.

| field | unit, range |
|---|---|
| `speed`, `units` | whole number in `KM/H` or `MPH` |
| `gear` | `'R'`, `'N'`, 1 to 8 |
| `rpm`, `rpmMax`, `rpmRed`, `rpmTop` | 1/min; 13000; where red starts, about 11500; the limiter's start |
| `lit`, `shift`, `blink` | shift lights lit, 0 to 15; change up now; the flashing phase of it (70 ms) |
| `thr`, `brk`, `steer` | 0 to 1, 0 to 1, -1 to 1 |
| `soc` | battery 0 to 1, or null (none in this car) |
| `deploying`, `harvesting`, `ersMode` | bool, bool, 0 balanced, 1 hotlap, 2 charge |
| `harvLap`, `harvCap`, `harvLimit` | energy recovered this lap and the most allowed, J; true when no more may be |
| `overtake`, `overtakeOn` | `''`, `'ready'`, `'on'`; bool |
| `xmode` | low-drag wing open |
| `limiter`, `boxing`, `inPit`, `manual` | pit limiter; called in this lap; in the lane; shifting by hand |
| `pos`, `cars`, `lap`, `laps`, `tt`, `sim` | time trial and simulation handling (tyres, damage, battery detail and pit only when `sim`) |
| `time.cur .last .best .delta` | seconds; `last`, `best` may be null (use `F1.U.fmtTime`, which shows dashes); `delta` null when there is nothing to compare, minus is faster (`F1.U.fmtGap`) |
| `sector`, `sectors[3]` | 0 to 2; `''`, `purple`, `green`, `yellow`, `live` |
| `tyre` | `id` S M H I W, `name`, `best` its best temperature C, `wear` 0 to 1 the worst, `temp` C the mean, `note` '', `GRAINING`, `BLISTERING`, `laps` on this set |
| `tyre.wheels[4]` | FL FR RL RR: `wear`, `temp`, `state` -2 cold, -1 cool, 0 right, 1 warm, 2 hot, `puncture`, `off` |
| `damage` | `full` (detailed model), `any`, `list` texts, worst first, `hurt` count, `parts` 0 to 1: `fwL fwR nose sFL sFR sRL sRR podL podR floor rw gbox` |
| `fuel`, `warnings`, `penalty` | kg; track limits warnings; seconds |
| `flag` | `kind` '', `yellow`, `blue`, `sc`; `text`; `dist` m to the stopped car |
| `pitOpen`, `pitTyre` | the stop is due, and the tyre to fit |
| `lights` | `show`, `on` 0 to 5, `go` (first 1.2 s) |
| `tower` | `fresh` true on the frames it was worked out (4 Hz: skip the rest); `n`, `me` index, `short` (top five and the player's neighbours), `ahead`, `behind` rows |
| `tower.rows[k]` | `pos code team color gap kind tyre me pit out fastest shown key`; `kind` lead gap lap pit; `key` changes when anything shown did; `car` |
| `spot.l`, `spot.r` | a car alongside, 0 to 1, 15 Hz |
| `hints`, `hintsOn` | `[[key, what it does]]`, for the first 12 s |
| `touch`, `pad`, `track`, `settings`, `race`, `car`, `now` (ms), `dt` (s) | |
| `fast`, `slow` | true on the frames for 30 Hz and 4 Hz work |

**What it may cost.** The present HUD takes about 0.05 ms a frame; yours at most 0.15 ms on average (`--cost` measures it
without a GPU; `tools/hudcost.py --skins <id>` in a real race, with style and layout, on a GPU place).
- Write only through `F1.HUD.set`: `text(el, v)`, `html`, `cls(el, className)`, `style(el, prop, v)`, `on(el, cls, bool)`: they touch the page
  only when the value changed. A write every frame restyles and repaints its part of the page, in the race's own GPU queue.
- A bar is a `transform: scaleX(var)` of an element or a small canvas, not a width. Canvases through `F1.HUD.canvas(cv, w, h)` (returns
  the 2D context, drawn on the CPU), small, redrawn only on `m.fast`, slow things on `m.slow`.
- No filter, backdrop-filter, blend mode, blurred shadow, mask on anything that changes; no css animation that runs all race.
- No `:has()` whose subject is at or above the HUD (`html:has(body.compact)`): the browser checks it again on every figure the HUD
  writes, 0.4 ms a frame. Set a class from script instead (`rootSize` in js/skins/streak.js).
- The player's HUD size is a zoom on `#hud`; design at 1. On a phone (`m.touch`) the thumbs have the bottom corners (steering
  left, two pedals right) and the top right 330 px hold pause, camera, overtake, back and pit: place the HUD clear of them.

**States to design**: lights, go, race with the full and the short tower, time trial (no tower, no position), arcade (no
tyres, damage or battery detail), boxing, pit panel, pit window, safety car, yellow, blue, damage, puncture, spotter,
messages (3), overtake ready and on, harvest limit, limiter, warnings and penalty, manual gears, key hints, mouse bar.

## 8. What stays the game's own elements

Style these with css: `#hint` (`.on`: a tip in a race), `#fb` (`.on`: flashback; `b`, `.fb-bar i`, `small`), `#touch` (`.t-steer .t-knob
.t-btn.t-pause .t-cam .t-drs(.ready) .t-back .t-pit .t-gup .t-gdn .t-pedal.t-thr .t-brk`, `.on` pressed: keep their places, they are where
thumbs reach), `#viewer` (replays and spectating: `.vw-top .vw-tower .vw-card .vw-cam .vw-bar .vw-list .vw-note`; events
`.ev-pass .ev-contact .ev-pit .ev-fastest .ev-sc .ev-damage`), `#shade`, `#fade`, and the boot screen `#boot` (it has its own small style in
index.html, before any script: `html[data-ui=<id>] #boot ...` in your css changes its colours and font; your css is loaded before
the first paint, so keep it lean). The training lab (`.tl-*`) and the tuning panels (F7) keep their own look.

## 9. The floor

A skin below any of these is not finished.

- Text 4.5:1 against what is really behind it; 3:1 only for type of 24 px and up. HUD text has its own ground.
- Nothing clipped, nothing overlapping, at every size, with the longest names, 0 to 22 cars. No text under 12 px at 1920x1080
  (11 px on a phone).
- `font-variant-numeric: tabular-nums` wherever numbers change or stand in columns (core.css sets it on the menus, the HUD and the
  viewer; a font without tabular figures will not do).
- Focus recognisable without colour. Real states: rest, focus, pressed, chosen, disabled, loading, empty, error.
- Icons are drawn. No emoji, no letters or unicode arrows as icons.
- No logo, name, font or picture of a real team, of Formula 1 or of EA. Fonts under the SIL Open Font License only, served from
  `assets/`. Nothing loaded from another host.
- Works with keyboard, gamepad, mouse and touch, with `prefers-reduced-motion`, and after switching to it and away from it
  in the middle of a race.

## 10. Starting with a skin, without a network, and when a file is missing

- Chosen skin: `?ui=` in the address, else what was chosen last (localStorage `slip_ui`), else `DEFAULT` in js/skins.js (null
  now: the game's own look). The skin's two stylesheets hold the first paint, so nothing else flashes up before it.
- `tools/stamp.py` lists the skins' files in assets/manifest.json with the skins that use them (`u`): what lies in
  `css/skins/<id>.css`, `js/skins/<id>.js`, `assets/ui/<id>/`, and each font of `assets/fonts/ui/` whose file name stands in the
  skin's css or js. `core.css` and the car photographs belong to every skin. The offline copy (js/offline.js) holds only the
  chosen skin's; changing the skin in the game fetches the new one's, and the next start drops the old one's.
  So: write a file's name in full in your css or js, do not put it together from parts.
- If core.css, the skin's css or its js does not arrive, or the js fails before `register`, the game's own look stands
  instead, whole, and the choice is kept for the next start. The same if the HUD's `build` or first `setup` throws (not with
  `?ui=` in the address: there you see your error and what is left). In the middle of the game the look on screen stays.
  A missing picture or font is no reason to fall back: give every picture a ground colour and every font a fallback.

## 11. When one design is chosen

To make it the game's look, with the old one still there as the fallback (the safe first release):

1. js/skins.js: `DEFAULT = '<id>'`, `LIST` with that one entry. Whoever tried another design falls to the default by itself.
2. Delete the others: `js/skins/<other>.js`, `css/skins/<other>.css`, `assets/ui/<other>/`, the same for `bare`; the fonts of
   `assets/fonts/ui/` the design does not name, with their licence files, and their names in CREDITS.md. If the design does
   not show the car photographs, `assets/ui/cars/`.
3. The chooser: `?ui=none` still shows the old look and the chooser with it. To take that from players, remove the
   chooser block and the Backquote key from js/skins.js and let `asked` be null.
4. The boot screen in index.html is drawn before anything loads, in the old red and black: give its few rules the design's
   ground, ink, accent and mark, and `#boot`'s font the design's (then the skin's `#boot` rules can go).
5. Not reached by a skin, to be looked at beside the new design: the training lab (js/trainlab.js), the F7 tuning panel
   (js/r3-tyretune.js), the F8 readout (js/perf.js), the graphics report (`#gfx-report`, `#gfx-lost`).
6. `python tools/stamp.py`, then the page tester without `--no-check`, `tools/hudcost.py` and `tools/skinstart.py <id>`.

Later, once nobody misses the old look (it can be taken out in one commit):

7. index.html: core.css and the design's css as plain stylesheet links in place of style.css, viewer.css and mobile.css, the
   design's js as a plain script; delete the three old sheets, and the old HUD's markup inside `#hud` (keep `#hint`).
8. js/hud.js: delete the view `own` and its elements; js/menubg.js: the slats and their canvas `#menubg`; the fallback in
   js/skins.js goes with them. The Titillium font stays: the 3D's boards and the cars' displays are written in it.
