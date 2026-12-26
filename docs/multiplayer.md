# Multiplayer (Beta)

Private races for up to eight players. One hosts, the others join with a link and an answer code, AI drivers fill the
grid. There is no server: the browsers connect directly to each other, with the host in the middle. Files:

| File | What it does |
| --- | --- |
| `js/netsim.js` | Everything inside the race: who owns which car, how other people's cars move here, contact, events. Runs on the race's thread. |
| `js/net.js` | Connections, codes, the lobby, the shared clock, the circuit check, and one race of a session on the page's side (`RaceNet`). |
| `js/netui.js`, `css/net.css` | The Multiplayer screen: every page of it, drawn from what the session and `NP.room()` say, in all five themes and on phones. |
| `js/netplayui.js`, `css/netplay.css` | The lobby's vote, messages, standings and last race; and what lies over the race: messages, the watcher's bar, who is still loading. |
| `tools/netshot.py`, `tools/netshot_page.js` | Pictures of all these pages with stand-in rooms, without a connection or a graphics card. |
| `js/netplay.js` | What a room does between and beside its races: the vote, the rematch, watching. |
| `js/netchat.js`, `js/networds.js` | Messages in one's own words: sending and handing on, and the check of what may be said. |
| `tools/playtest.js` | Tests of that in Node: whole sessions over a made up connection, in made up time. |
| `tools/nettest.js` | Tests in Node: several machines over a made up network. |
| `tools/lightstest.js` | The same for the lights that wait for slow computers. |
| `tools/turnstest.js` | The same for a load that comes and goes: how often the AI takes the wheel. |
| `tools/slowhosttest.js` | A host whose computer is too slow for the race, on a made up clock. |
| `tools/netpages.js` | The pages of that test: js/net.js twice, and threads that only count steps. |
| `tools/mp-server` | A room server for short room codes. Written and tested locally; the game uses it when `CFG.cloud` holds its address. |

A race without a session has no `race.net`, and none of this runs in it.

## Who is right about what

- Each player's own car is simulated on that player's machine with the full physics, and that machine is always right
  about it. Nothing from the network moves, slows or corrects it, contact with another car aside. `nettest own` holds the
  two paths against each other, bit for bit.
- The host's machine drives the AI cars and is right about them, the lights, flags, safety car, weather, order,
  penalties and results. AI drivers see the guests as human drivers.
- A guest's machine makes no AI decisions. It only moves the cars it does not own.

All machines step the same race from the same settings, seed and car list. States go out 30 times a second on a channel
that does not repeat what is lost (38 bytes a car). What must arrive goes over a second, reliable channel: lap times, pit
stops, damage, retirements, penalties, contact, results.

## How another car is shown

At the race time of now, not in the past, so that a car beside you is where it is. Its newest state is carried forward:
speed, yaw rate, steering and pedals first, and from about a fifth of a second on it follows the road and the speed plan.
What a newer state shows to have been wrong is taken out by a damped spring with limited speed and acceleration. A new
state never moves a car; it only changes where the spring is heading. If nothing comes, the car
goes on along the road. After 15 seconds of silence in a race the other side is given up: the host's AI takes a guest's car
over, and a guest whose host is silent is told that the connection is lost and is back in the menu a few seconds later. From
3 seconds on the guest reads that the connection to the host is weak. (`node tools/nettest.js silent`, in real
time.) While a page itself stands still, only the first second of that counts as the other side's silence, so on a very busy
computer both come later (`node tools/nettest.js weak`, on a made up clock).

Where a car stands along the road is looked for on from its last place, downhill to the nearest point. After a silence of more
than 0.6 s, or when it is put somewhere else, the whole circuit is looked at instead, or it could end on a road that runs
beside its own, thousands of metres out in the order (`GEN2=1 IDS=a,b node tools/nettest.js road` for the circuits named,
`place` in a race with silences of 3 to 12 s). While a car is drawn more than 25 m from its place, the whole circuit is
looked at with every state that comes in.

How far a car has come, and with that the order, is its owner's word carried on; where it is drawn counts within 5 m of that.
After a long silence a car is drawn far from its place and comes back in a straight line, and its place in the order must not
follow it across the infield. The finish goes by the owners' line times and never by the place. A penalty for passing under
the safety car needs both cars to have been heard of for the last second: when a car is heard of again it may be put before
or behind another one that nobody has passed. Whoever really passes during a silence is therefore not punished
(`node tools/lasting.js sc` and `end`: what a silence can leave behind).

Cars within 60 m of a player's own are sent to that player 60 times a second, others 30 times, and those far round the
lap 10 times. A machine that stood still for a moment takes in each state at the step it belongs to. Name tags, lights and
wheels are drawn from the same pose as the car in the same frame.

## Contact between two players

Each machine works out the hit for its own car only, against the other car as shown there. The other car gives way by its
speed, never by its place. Both sides then tell each other the momentum they gave (`imp`), and each goes to the mean as a
push over 18 steps (75 ms). A bump that only one side felt is taken over by the other, but only if the two cars were
within 15 cm of each other on that screen. Nobody is hit by a car that is seen to be further away. One bump gives a car at
most 8 m/s before the two sides have compared notes. Damage is worked out by each car's owner.

After a silence a car can be drawn many metres from its true place, and it slides back there. Drawn more than 1 m off
(`P.wayMax`) and touching this car on another side than it truly is, it is only on its way: it goes through without a hit,
what its owner's machine felt meanwhile is not taken over, and it is solid again once the two are free of each other
(`node tools/nettest.js stood`: no solid car inside the guest's own, no push by one).

What it cannot do: with 150 to 200 ms between two players, each sees the other up to half a metre from where they truly
are in a hard shove. The hit is then felt a little late or softer, and sometimes by one of the two first.

### Penalties for causing a collision

Off, normal (the lobby's default) or strict (`collisions`); in simulation races only, not in qualifying or a time attack. The
host rules (`js/stewards.js`). Two cars never touch in quite the same way on two machines, so nobody is punished on one
machine's word. Better a penalty too few than one that is unjust:

- The owner of each car tells of a hit when it is over (`imp`). A matter is opened once both owners have told, with their
  first touch at most 0.3 s apart. A hit that only one of them felt costs nothing.
- How hard it was is the mean of the hardest bump each of the two tells of, but never more than twice the smaller one.
- What is judged is how the two drove up to the touch, from the record, not where they are when the accounts arrive.
- Each owner's machine judges the hit by its own picture and sends the car it holds at fault with its account. There is a
  penalty only when both owners' machines and the host's own judgement blame the same car.
- A machine that cannot tell blames nobody, and then there is no penalty: the AI had the wheel of its player's car in the
  2 s before because the computer had time to make up, the other car was drawn more than 1 m off its place, or its owner
  had been silent in the second before. A car on its way back to its place is not hit at all.
- Opening the menu or leaving the window does not excuse at once, or anybody could get out of a penalty that way. For the
  first 2 s of the AI's driving the hit is still the player's, however often the menu is opened and shut meanwhile. It is
  not when the AI has brought the car more than 0.5 m sideways or 2 m along the road nearer to the other one than its speed
  at that moment would have (`LetGo` in js/netsim.js). After those 2 s the AI answers for nobody, as above, until 2 s after
  its last help.
- Whoever a third car had hit in the 2 s before is not to blame, also when the word of that comes late: the ruling waits
  5.5 s from the touch, also when both cars run on the host's machine and only the third is a guest's. What happens to the two after a third car hits them is not counted either.
- A player who leaves before both have told of the hit is not punished. After that the penalty stays with the car.
- After the ruling neither side can bring the same hit up again. An account for a car that is not the sender's is refused.
- The ruling goes to everybody (`rul`), and before it that the hit is under investigation (`rul` with -2), the seconds with the host's other penalties (`pen`).

What it cannot do: a changed game that never tells of its hits, or blames nobody, is never punished. That is a matter for
reports. With a high ping more hits go without a penalty, because the two pictures differ more. Tests: `node
tools/nettest.js steward` and `node tools/stewardtest.js`.

## The clock

The guest asks the host for the time and takes the quickest answers of the last three seconds, or of the last 1.3 while the
host is seen to lose time. Up to the lights nobody can
move, so there the guest's clock is simply set: it stands still for a moment or is put on. After them the difference is
taken out slowly, by running at most 2 % faster or slower up to a tenth of a second, growing evenly to 5 % at half a second.
Only from half a second on the clock is set during a race too:
who is behind makes up for it, who is ahead waits once. Answers that had to wait in a page that stood still are left out.
When the host's race itself runs slower than time, for two seconds and for the three before them alike, the guest's runs
that much slower as well. (`node tools/nettest.js clock`, 39 cases on a made up clock.)
Where the host slows his race down on purpose (see "A host whose computer is too slow" below) he says how fast it runs
with every answer, and the guests take that pace over at once instead of finding it out.

## The lights wait for slow computers

A computer is slowest while it runs everything for the first time, and that was in the first seconds after the lights:
the race stood still, or the AI had the wheel. Now those seconds pass on the grid. Every player's machine tells the host
once it has kept up for a second (`RaceNet.fits`: under 3.75 ms a step, nothing owed, its clock level; message `fit`).
When all have, the host says at which step the lights may begin (`lit`), 0.4 s ahead, and they begin at that step
everywhere. When the word comes late, that machine goes on where the others are (`lightsLate` in js/race.js).

- Quick computers: the word comes within the 2 s that every start has, so nothing changes.
- After 20 s they begin in any case (`CFG.LIGHTS`). Whoever leaves, only watches or has a window that is not to be seen
  holds nobody up.
- After 5 s every screen says that the lights wait, and whether for this computer or for another player's.
- Test: `node tools/lightstest.js`.

## When somebody's game stands still

A window dragged, a texture loaded, a laptop waking: a page can stand still for seconds. The one who stood still makes up
for it, and nobody else sees a slower race (`RaceNet.due`):

- The missed time is run as fast as the computer can, at most 240 steps a frame. States that came meanwhile wait for the
  step they belong to (`early` in js/netsim.js).
- From half a second on the AI drives that player's car until the race has run at its own pace for 0.4 s, and the screen
  says that the race is catching up. Then the player has the wheel, and the AI still helps for 1.5 s, less and less, so
  that nobody lands in a corner at 250 km/h with the wheel straight (`blend`).
- The race's own thread can stand still alone, or be slow for a moment, while the page's frames go on. The steps owed then
  pile up, and all of them stay owed, on a guest's machine up to 4 s (the host's: see below). They are made up as fast
  as the thread goes, about 60 ms of work at a time, so that the picture goes on. Until 25 December three slow requests
  in a row (more than 3.9 ms a step, 4.17 is all there is) made it give up what it owed, and a third of a second was
  lost for good right after the lights.
- The AI takes the wheel for that only while the thread is quick, that is while the race really rushes: from half a second
  owed after a standstill, from a whole second on a computer that is only slow. It gives the wheel back when the race is
  level, when it has gained less than 0.4 s in 2 s, or after 3 to 4 s. Then the player keeps it for 20 s, whatever happens,
  and what is still owed is made up at 1.4 times real time, faster only when it is more than a second (`WheelTurns` in
  js/net.js, its numbers in `TURN`). A computer that was slow every few seconds used to change the driver up to 24 times
  a minute, at times for a tenth of a second. (`node tools/turnstest.js`, `node tools/nettest.js halt`)
- Where the race runs in the page itself, a computer that has not made it after 12 s of trying gives up, and everybody waits for
  it once, with a message.
- A guest whose computer is always too slow falls behind by up to 4 s and then loses time. Nothing changes for the
  others.

A host whose computer is too slow. What the host tells is where his race ought to stand, not where it does, and
everything he owes the others see as guesswork. Until 25 December he could owe 4 s, and for as long as he was slow the
races were 4 to 5 s apart while the guests stood still again and again. Now a slow host may owe little, and what is over that
is given up by everybody together (`HostSpeed` in js/net.js, its numbers in `SLOW`):

- A thread that only stood still is no slow computer: it may owe up to 4 s as before, makes all of it up, and nobody's race
  slows down or stands. Slowing the race for it kept the two closer together, but the guest stood for 0.9 s where he had not
  stood at all.
- Who has owed more than 0.3 s for 0.8 s, with three slow requests in a row, counts as slow, and may
  owe 1.3 s, the last half of which slows the race down to a stand. It then runs for
  everybody as fast as his thread could drive in its last 4 s of work, by the time each step took it and not by how many
  it was asked for: a race that has been slowed down asks for few, and would stay slow for good. It is a little slower
  while he owes more than 0.2 s and a little quicker while he owes less. The pace changes by at most 0.55 of real time in
  a second and comes back slower than it went, so nobody's picture jumps or stops. Under 3.2 ms a step he counts as quick
  again.
- As long as he owes more than a tenth of a second his thread gets its next steps the moment it is done
  (`Game.netMore`), not with the next picture. Waiting for that cost 6 per cent of its time at 60 pictures a second and
  13 at 25: a host at 0.97 of real time gave a race at 0.85.
- While the pace is under 0.93 a line says so on every screen, but not on a phone held sideways, where it would lie over
  the PIT button. It comes after 2.5 s and goes 2.5 s after the pace is over 0.96. "Waiting for the host" comes only
  while a guest's race stands or nearly does: every 2.3 s for as long as it lasts, and after it has gone on not again for
  10 s.
- His thread is asked for at most 250 ms of work at once, however long a picture takes. With pictures of 240 ms it was
  asked for 170 steps, and nobody knew for almost 2 s that it was slow.
- A guest who is ahead of a host that slows down brakes by up to 24 per cent instead of 5. Otherwise he would have to
  stand still at once.
- A slow host keeps the wheel, because nothing rushes.
- The race's own clock counts, not the one on the wall. So lap times, time limits, qualifying and penalties by time stay
  right, and they last longer.

Measured with `node tools/slowhosttest.js` (made up clock, ping 40 and 200, 25 and 60 pictures a second), how far the
two races are apart at most:

| The host's computer | before | now | the race's pace |
|---|---|---|---|
| at 0.4 of real time for 20 s | 5.4 s | 1.4 s, from 8 s on 0.85 and less | 0.24 for a moment, then 0.36 |
| at 0.6 | 5.1 s | 1.0 s, then 0.5 | 0.47 for a moment, then 0.59 |
| at 0.9 for a minute | 4.7 s | 0.5 s, then 0.3 | 0.82 for a moment, then 0.90 |
| at 0.97 for a minute | 4.6 s | 0.4 s | 0.92 for a moment, then 0.97 |
| good and at 0.5 in turn, a second each | 2.7 s | 0.65 s | 1 |
| stands still once for 3 s | not measured | 3.0 s, as long as it stood | 1, nothing is lost |
| at 0.4 for 20 s, and a picture takes him 0.2 s | 2.9 to 3.5 s without the last two rules | 2.5 s, from 8 s on 1.5 | stands for up to 3.0 s, then 0.28 |

And in the browser, host and guest on the Potato preset on one computer, new code and the one before it in turn:

| The host's computer | the races apart, before | now | the guest's race stood, before | now |
|---|---|---|---|---|
| its thread at 0.4 for 22 s, its page slowed 3 times | 5.2 s | 1.7 s, from 8 s on 1.05 | 8.6 s | 0.2 s |
| its thread at 0.9 for 20 s | 3.5 s | 0.6 s, from 8 s on 0.4 | 0 | 0 |
| its thread stands still once for 2.8 s | 2.8 s | 2.8 s | 0 | 0 |

What it costs: a race that is slowed down lasts longer. At 0.9 it used to go on at full speed with the races 3.5 s apart; now
it runs at 0.88 for everybody.

Known: a host who is suddenly very slow is up to 1.5 s ahead of himself for some seconds, until the race has slowed
down. Where his pictures take 0.2 s as well it is 2.5 s, and the guest's picture jerks by up to 22 cm at 80 m/s (2 cm is
the limit everywhere else).

After 15 seconds without a word from the host the race is over for a guest, and a guest not heard for so long loses the
car to the AI. From 3 seconds on the guest reads that the connection is weak.

Known limits. While a machine is silent the others show its cars going on along the road at racing speed, which is wrong
when they really slow down. Measured with three players (`node tools/nettest.js stood`): 2 to 31 m out after 1 to 7 s of
racing, 67 m when a pit stop fell into 7 s of silence, and 218 m when the safety car came out just before them. The cars are
then brought back without a jump, by less than 1 m a frame, which took up to 18 s in that last case and more than 20 s for
one car. Letting the guess slow down after 3 s would make the ordinary case worse, as the field mostly does race on.

## Who was first

Every crossing of the line is timed inside the step (`passedAt` in js/race.js), from where the car was before and after, to
a tenth of a millisecond, by the machine that owns the car. That number is sent and kept as it is, so it is the same
everywhere. A step is 4.2 ms, or 35 cm at 300 km/h. At the same tenth, the car that was further on at the step after the line is
first, then the one with the better place on the grid. Who hosts and whose message came first does not matter. The same
timing counts in a race alone; the field's pace still adapts to whole steps, so the driving is what it was.

## The same circuit for all

The lobby checks as soon as the host picks a circuit: does this machine have it, and does it come out the same?

- Built in, generated and saved circuits: a fingerprint of the finished circuit. Browsers may differ in the last digit of
  a sine, so if the fingerprints differ the guest asks for the circuit in numbers (8 to 16 kB) and compares them: the
  road to 3 cm, everything else to 3 cm in 99 of 100 places.
- Imported tracks: only the id, the name and a SHA-256 of what the importer stored are sent. No file, and nothing made
  from one, ever goes to another player. Everybody has to import the same mod themselves.

The circuit is then loaded on every machine while the players are in the lobby. The race can start when all have it, or
after 150 seconds without those who do not.

## Joining

1. The host presses Invite a player and sends the link. It holds a code of about 130 letters.
2. The guest opens it, presses Join and sends back the answer code.
3. The host pastes the answer. Each invitation works once.

No connection is opened before somebody presses Host or Join.

A direct connection shows the players each other's internet address; the screen says so. To find out how it can be
reached from outside, a browser asks a STUN server (`CFG.stun`, Cloudflare's and Google's by default). That server sees
the player's address and nothing of the race. Some routers, mostly in offices and on some mobile networks, do not allow
direct connections; those players need a relay (TURN), which does not exist yet.

With a room server (`CFG.cloud`) the host's lobby shows a code of six letters and digits, and a link with `?room=CODE`.
The guest types the code or opens the link and presses Join; the offer and the answer then travel through the room
(`Session.openRoom` for the host, `Session.enterRoom` for a guest) and the guest leaves the server as soon as the direct
connection stands. Opening the link connects nothing. If the server does not answer a host within three seconds, or a
guest within eight seconds and then once more, the screen says so in one sentence; the links and answer codes remain. (A
computer that is just building a circuit answers late.) If the host's line to the server breaks, the room is opened
again by itself with the same code. During a race people come in only to watch (below). Showing somebody out changes the code. What the
server says is checked by the table `FROM_ROOM`, like everything else from outside.

How these messages travel is separate from the rest: a "wire" is anything that can pass small messages. `localWire` (two
windows of one browser, for tests) and `cloudWire` (the room server) are there; open races have a wire of their own
and a relay (below). Private rooms have none, so players whose routers allow no direct connection cannot join one.

## The same race for all (js/netprint.js, js/netsame.js)

Nothing that decides how a race drives may come from one player's own settings.

* **One place builds the race.** `RaceNet.cfg` throws away what js/game.js has put together from the player's settings and
  takes `NetSame.cfg`: the session's settings (the start message) and fixed values. Of the player's own only what is on
  the lists `OWN` and `OWN_AIDS` / `OWN_HELP` comes in: car setup, the tyre at the start, driving aids. A new setting
  of a race is therefore *not* in a room until it is put into the session's settings and into `NetSame.cfg`.
* **A print of the finished race.** `NetPrint.of(race)` reads weather, clock, rules, grid, physics (every F7 value), fuel
  and tyres, the circuit, its line, kerbs and speed plan, the AI drivers, the changes of the weather and the safety car
  from the race where it runs (the race's own thread, which sends it with 'ready'). Words are compared exactly, numbers
  within a small margin, because browsers may differ in the last digit of a sine. `PARTS` has the order, the margins and
  the words a player reads.
* **Before the start.** A guest sends its print with 'loaded'. If a part differs from the host's, that machine is told to
  build the race again from the host's start message ('again'). If it still differs, the race does not start: all go back to
  the lobby, which says "Ana's game has different rain." (`NetPlay.differs`). The host may start all the same; then it is
  shown to all as the race begins. Somebody who only watches is never a reason to stop.
* **The host's racing line.** The AI drivers learn a generated or imported circuit on the host's machine only. Line and
  grip decide where the road rubbers in and dries, how high the kerbs are, the expected lap time and with it when the rain
  comes. So the lobby carries a sum of them, and a guest whose own differ asks for them ('line', in pieces of 12 kB). They
  are checked like everything from others (length, on the road, range), stand in the place of the player's own while the
  circuit is in the room, and are never stored.
* **What stays each player's own** is shown in the lobby: `NetPlay.kit(player, mode)`: own car setup, aids.

`node tools/printtest.js` reads all settings out of js/game.js and js/ui.js, gives three players different values for every
one of them, and compares prints and results. `node tools/playtest.js odd` plays the start of a race that differs.

## The rules of a race (js/netset.js)

* `RULES` has every rule a host can set, once: its values, the one it has by itself, which values go with the rest of the
  set (`can`), when it matters (`on`), its name and the words of its values. What single player's race setup offers too
  comes from the list both use, `Data.OPTIONS` in js/data.js, so values and wording cannot drift apart.
* `clean(set)` makes a set that can be raced out of anything, old saved sets included. `change(set, choice, notes)` is what
  the host's choice goes through: a rule that stood at its usual value follows the kind of race and the handling, anything
  else that has to change is told in a sentence, shown in the lobby (`ses.said`).
* `NetPlay.rules(ses)` gives the lobby its rows: `{ key, group, name, say, vals, words, value, word, usual, other }`, those
  that matter in this set, with the values that can be chosen now. `other`: a guest must see it before pressing Ready.
* A new rule: a line in `RULES`, its place in `NetSame.cfg`, and if it changes the race in a way no part of the print
  shows, a part of its own there. `node tools/settest.js` then tests each of its values, `random` 300 sets.
* Ready-made sets: `NetSet.READY` names only what differs from the usual values. `NetPlay.sets(ses)` lists them and the
  host's own three (`slip_net_sets` in this browser, cleaned when read), `useSet(ses, id)` puts one in through `setup` like any
  choice of the host's, so a championship under way keeps what it has fixed, and `keepSet(ses, n)` keeps the present rules.
* From single player: weather with cloud cover and rain intensity, time of day, safety car (also
  always), mandatory pit stop (simulation, 5 laps or more), damage, crash physics (full damage). Not here: match my pace
  (it follows one player), flashbacks (they turn back the time of all).

## The same physics for all

What a player has changed in the F7 panel is kept in the browser and holds in races of their own. In a room every car and
the world have the values the game comes with (`applyTuneAll` in js/car.js, before a car is made and again when all are):
of a player's own only the feel of the wheel (FFBK) and how keys and stick turn it (SIN) stay. The race built last says
which holds, so a value changed while a room's race loads or runs waits for the next race of one's own. The race thread
does the same for itself. `node tools/fairtest.js` changes every value at once and compares the races as they are built.

## Strangers' data

Everything another player sends is held against a table of what that kind of message looks like, item by item, before
anything is read from it (`EVENTS` in js/netsim.js for the race, `FROM_GUEST` and `FROM_HOST` in js/net.js for the
session). A new kind of message has to be entered there or it is dropped. What fits is then judged by the race:

- A guest can only speak about their own car.
- A lap counts if it is the next one, comes at least half a usual lap after the one before, and its time is the time in
  between.
- Hits are taken in at eight a second at most and never more than four at once in one car, as each has to be worked out.
- One state of a car in a packet; states older than 4 seconds are dropped, and none is carried forward by more than 1.5.
- Messages are counted before they are read, long ones several times. Who goes far beyond the limit is shown out.
- What the host passes on for guests has a smaller queue than the host's own word; results are never dropped.
- The lobby goes out five times a second at most. A guest's machine builds a circuit only when the host has stopped at it
  for half a second, after the third one every five seconds at most, and keeps the last two.
- A race given up while it loads: its world is built to the end, and the next race waits for that, so it can never get the
  wrong circuit.
- An error while using a message costs that message only. If the race's thread ends all the same, the session ends and
  says so.

Names are cut to 16 letters and only ever shown as text. Nothing received is run. The host can remove a player. What a
modified game can still do: drive its own car as it likes, faster than the car could go for instance. In a private room
nobody looks at that: it is a game among friends, not a league. In an open race the others' machines do ("A changed game",
below).

## Between the races

`js/netplay.js` keeps the state of a room on the session (`ses.play`) and adds one kind of message to it, `play`, through
`Net.plug` (js/net.js). The host has the truth and sends it to all, at most five times a second; guests ask. None of it
uses the channel the cars travel on.

After a race that was run to its end the host opens a vote: the same circuit again, or one of three others that every
copy of the game has. It lasts 25 seconds, a little longer for whoever comes back from the results late, and ends as soon
as everybody has voted. Most votes win, a draw is decided by lot, no votes at all means the same again. A vote also counts
as "ready". The host can end it at any time with a rematch or by choosing a circuit. The results screen goes back to the
lobby by itself after a minute, so that nobody is waited for without end.

Whoever comes in during a race waits in the lobby until their circuit is ready. Then they get the race's own `start`
message with `watch` in it, build the same race without a car of their own, and run it at full speed to where the host's
stands. Only then do they ask for the race itself (`here`), and the host's race adds them (`{ join }`, js/netsim.js). In
the next race they drive. This is on only when `F1.NetSim.WATCH` is set.

## A championship

The setting `champ` makes the next 2 to 10 races one championship. The host's page keeps the table (`ses.play.champ`): a
row for each player and one for each AI driver, 25 18 15 12 10 8 6 4 2 1 points by place, none for a car that is not
home, no extra point for the fastest lap. Equal points are decided by the better places. When the first race is over the
length stands; the host can end the championship early. All machines get the finished table (`champ`).

- A player is known by a key, not by the name: the host makes a random one for each player of the room, the guest's
  browser keeps it (`slip_net_keys`, the last twenty rooms) and shows it when it comes back (`claim`). Nobody else is
  told it. If the old connection still talks after four seconds, the key counts as a copy and is ignored.
- A car that the AI drives on for a player who has left still scores for that player.
- The host is gone in the middle of a race (`ses.cut`, set by js/net.js before the race is closed): the race ends as it
  stood. From three quarters of it on (`P.share`, the leader's distance, or the time gone of a time attack) it counts,
  for the championship and for the wins against friends. Below that it does not, and the round is driven again. `after.cut` tells everybody.
- The host's page reloads: the room (settings, circuit, code with its key, players' keys, the table, and every five seconds
  how the race stands) is in the host's browser (`slip_net_room`). The same tab opens it again by itself when the page
  went less than `CFG.back` ago (`comeback`, `slip_net_tab`), as soon as the menus are there. The game itself loads for a
  minute or more after that: the guests come in meanwhile and are told so (`room.load`); the race that was on is treated like one cut short, as it stood
  up to five seconds before. Otherwise a championship can be continued from the first page for 12 hours, any other room
  for a quarter of an hour (`saved`, `kept`). Leaving on purpose forgets the room, but not a championship under way.
- Wins against each friend are counted in the player's own browser only (`slip_net_wins`), by the name the friend had.

## Quick messages and watching

A quick message is a number, 0 to 7, from the list `SAY` in js/netplay.js; the host checks it, limits each player to three
at once and one more every 2.5 seconds, and hands it on with the number of the player who sent it. It stands at the
player's name in the lobby and over the car's name tag in the race. A player can be muted, on one's own page only. Keys in
the race: B, then 1 to 8 or the arrows and Enter; on a gamepad left and right on the D-pad, then down.

Five seconds after one's own finish or retirement the page changes to the viewer (js/viewer.js) with all its cameras: left
and right change the car, C the camera. When the race is done the page is the driver's own again, for the results.

### In one's own words

A line of at most 80 characters, in the lobby on the page Messages, in the race with Enter (Controls has the key) or
Message and then Write on a phone. The box has the keyboard only while it is open. Pedals held down before stay down until
they are let go, a wheel and a gamepad go on working. js/netchat.js sends the line to the host, who hands it on; there is no
server in between that could look at it. So the same check (js/networds.js) runs at the sender, who is told why a line was
not sent, at the host and at every receiver, who drop it without a word: a changed game gets nothing past the others.

- `tidy` takes out control, invisible and drawing characters and piled up accents, and shortens what is repeated. What it
  returns is what is sent, shown and checked. A line that `tidy` would change does not come from an unchanged game.
- `why` looks for swearing in English, Tagalog and some other languages. `PART` is bad anywhere in a word, `WORD` only as a
  whole word, `PHRASE` as whole words in a row, `FINE` is harmless though something of the others is in it. Undone before:
  gaps, dots and lines between the letters, repeated letters, digits and signs for letters, stars, accents. The lists are
  turned by 13 letters.
- It also refuses links, addresses, telephone numbers (seven digits in a row, or six written as words) and every script but
  the Latin one, which the lists cannot judge.
- Three lines at once, then one every four seconds; not the same twice within 20 seconds; after three tries with swearing
  one minute without chat.
- Muting a player covers it. Settings, Display, Chat switches it off for oneself: nothing is shown and nothing can be
  written. The admins can switch it off for open races (docs/moderation.md); the host tells the guests.
- Everything goes on the page as text (`textContent`), never as markup.
- In the race the lines stand in the column of the running order, in the first free stretch under it (`HUD.place` and
  `HUD.room` in js/hud.js measure, `place` in js/netplayui.js puts them there), and the box under them. As many of the
  newest lines as fit, four at most. Without room for the box: beside the order. A phone has the box in its upper half.

**No list catches everything.** New words, words of other languages, insults made of harmless words and pictures made of
letters get through. Muting, reports and the switch are there for that. A new word: into `WORD` or `PART`, and with a
harmless neighbour into `tools/chattest.js`, which has lines that must be stopped and lines that must pass.

## Rules of their own (js/netrules.js)

Settings that change the race itself go to it as `cfg.net.rules`, the same on every machine; js/netplay.js `rules()` makes
them out of the room's settings. A race without any has nothing of this file in it.

- Catch-up help (`help: 'on'`, off by default): each machine gives its own player's car up to 6 % more engine power, by the
  distance to the next *player* ahead: nothing up to 25 m, all of it from 300 m, coming and going over about two seconds.
  None for the first of the players, AI drivers, a car the AI drives for a player, in the pit lane or behind the safety car.
  Worth about 0.9 s a lap to a car eight seconds behind an equal one, less and less from five seconds on
  (`node tools/modetest.js gain`).
- Time attack (`kind: 'attack'`, `mins`): the players alone, for a fixed time. Every car counts as a ghost (no contact, no
  slipstream), tyres do not wear, the fuel is the same all the time, and the extra power may be used on every lap. When the
  time is up the flag falls; a lap that has begun still counts. The order is by best lap, in the race and at the end, and
  the result carries the best lap as each car's time. Whoever leaves keeps the lap they had.
- Elimination (`kind: 'knockout'`): as many laps as cars but one, ten cars at most. When all cars but one have finished lap
  n, the host waits 0.7 s for news of the line from the others, then the car with the latest time there is out (event
  `out`: car, step, place) and drives on as one that is home. A car that retires has gone out at that moment.

- Qualifying (`quali`: 0, 1 for one lap, 5 for five minutes; off by default; for every kind but the time attack, and for
  each race of a championship). It is a race of its own before the race (`o.q` in the `start` message, `k: 'quali'` here),
  with the players' cars alone: a rolling start 320 m before the line with the AI at the wheel for two seconds, no contact,
  and what qualifying alone has: 10 kg of fuel, soft tyres unless others were chosen, the extra power of a qualifying lap,
  a dry road, no safety car. A lap that leaves the road is deleted as in a race, and one with the AI at the wheel for more
  than two seconds too. One lap ends when all are home, at the latest after 1.6 laps' time and 20 s; five minutes end like
  a time attack.
  The host then makes the grid (js/netplay.js `race2`): times first, to the thousandth, equal ones by who set theirs first
  on the race's clock, a player before an AI driver; then those without one in the order they would have had, then who came
  late. Who lost the connection and is back keeps the lap the host had seen and gets no other: in a qualifying they can
  only watch, and what the AI drives in their car counts for nobody. Who has no lap then, or came in on the way (`tail`),
  stands behind everybody, the AI drivers too. The race does not wait for either longer than the grid is shown, nor for a
  machine that has said nothing for 15 s: who is not ready goes to the lobby, and the car to the back on every machine
  (`RaceNet.behind`, the third item of `go`; `node tools/playtest.js tail`, `node tools/qualitest.js behind`).
  Who has left is not in it. The AI drivers' times are those of a race weekend alone (`Game.qualiTimes`, the code of
  `aiBaseTimes` and `runSegment`), worked out by the host once and sent (`qai`). The race follows through a second `start`
  with each car's time (`best`): the circuit stands already, only the cars are built again, with full race fuel and the
  tyres each player chose. The lights wait until the grid was on screen for 6.5 s (`Net.CFG.GRID`). The result names the
  pole (`after.pole`); there are no points for it. Tests: `node tools/qualitest.js`, `node tools/playtest.js quali`.

The grid without a qualifying (`order`, js/netplay.js `ranks`): as usual (AI drivers by strength, the players together at the
front, in the middle or at the back), every car by lot, the last race from the back, or the championship from the back. Who
was not in the last race or has no points row yet stands behind the others, and the first race starts as usual. Equal cars
(`same`, `cfg.oneCar`): the power, wing and weight of one team's car for all, js/race.js `teamSpec`; the AI drivers' times in
qualifying follow. `field: 0`: the players alone, whatever places are free.

- A race by time (`time`, minutes; `len` in seconds here): when it is up, the leader's lap is the last one. The host waits
  0.7 s for news of the line, takes the first of those with the most laps that has crossed it since, and lets the flag fall
  at the time of that crossing. Fuel, wear and stops are made for `F1.NetRules.laps(length, seconds)`, the same number on
  every machine; `race.laps` then follows what is to be expected (`expect`) and never ends the race before its time.
- Driving aids (`aids`: `all`, `some` without steering and brake help, `none`): js/netrules.js `strip` takes them off where
  the race is made and in every step after it, as a player can change some of them during a race. Each machine holds its own
  player to it; it cannot be proved by another machine that has been tampered with. In arcade, ABS, traction control and
  automatic gears belong to the handling, so there is no `none`.
- Track limits (`limits`, simulation): three warnings and then 5 s each time, one, or none and no penalties
  (`cfg.limits` in js/race.js). A lap that left the road is no best lap in any case. Tyre wear (`wear`) 1, 2 or 4 times
  (`cfg.wearK`, a factor on each car's `wearRate`; the stops the AI plans follow). Fuel use is not offered: in this model fuel
  is only weight, and an empty tank stops nobody, so using more would only make the cars quicker.

Two kinds need nothing of the race itself and live in js/netplay.js alone:

- Team race (`kind: 'teams'`): two teams of two cars or more. A player asks for a seat (`side`), the host gives it while the
  team has not more than half of the players; AI drivers fill the empty seats when the race starts, and the host tells whose
  team each car is in (`sides`). The points of a team's cars are added, over a championship too.
- Two against the AI (`kind: 'coop'`): exactly two players, always in one team of the game (the host's), over a championship.

A championship keeps the kind of race it began with.

## Watching without a car

`race.net.mail({ join: id })` on the host adds a machine that has no car in the race (`F1.NetSim.WATCH`); `{ drop: id }`
lets it go, and it may come again. That machine builds the same race, runs it by itself to where the host's stands (300 s
of race in under a second) and is then sent what went before: who drives each car, laps, best times, penalties, tyres and
damage, flags. Dents in the bodywork from before are not sent. From then on it gets every car 30 times a second and sends
nothing of a car. The host answers for all it hears; what a watcher says about a car is refused.

Points in a multiplayer race are 25 18 15 12 10 8 6 4 2 1 by place, for those who came home. There is none for the
fastest lap.

## How smooth it is

    node tools/nettest.js smooth          (WAY="ping 80" for some of the links only, SEEDS=3 for one race of each)

Every change to multiplayer has to pass this. Two machines with uneven frames race for a minute over each kind of link,
each player with a pit stop and a spin on the way. That is done six times, with other gaps between frames and packets (once
without the generator's files), and the worst counts. The one frame in which this machine's own picture jumps on after
standing still is counted apart, with a limit for where the cars land. Each frame is put together the way the page draws it (`blendPoses` in
js/game.js, and `drawAt` in js/simworker.js where the race runs on its own thread and its answer sometimes comes a frame
late). Each car owned by the other machine and within 60 m is held against where it truly was at the moment drawn.
Two numbers count, both in centimetres from one drawn frame to the next, for a car beside you at your own speed:

- **Drift**: how much the difference to the true place changes. The car creeps a little ahead or back.
- **Jolt**: how much the drift itself changes. This is what the eye takes for a jerk. 2 cm is about 3 pixels at 10 m.

No car may ever move backwards. The figures are the worst situation of each link (straight, corner, braking, start, pit
stop, spin), all in `tools/smooth.json`. Pings are both ways; jitter is 20 ms and loss 2 % where nothing else is said.

| Link | Limit: drift 99 %, jolt 99 %, jolt worst | Drift 99 % (least possible) | Jolt 99 % / worst | v=202612241313: drift | jolt |
|---|---|---|---|---|---|
| ping 40, 60 Hz | 4 / 2 / 2.5 | 1.5 (0.6) | 0.8 / 1.4 | 2.0 | 0.9 / 1.2 |
| ping 80, 60 Hz | 4 / 2 / 2.5 | 3.6 (1.5) | 1.1 / 1.8 | 3.5 | 1.1 / 1.7 |
| ping 80, 75 Hz | 4 / 2 / 2.5 | 3.2 (1.1) | 0.8 / 1.2 | 3.4 | 1.0 / 1.3 |
| ping 80, 144 Hz | 2 / 0.5 / 1 | 1.5 (0.6) | 0.2 / 0.4 | 2.1 | 0.3 / 0.5 |
| ping 80, own thread | 4 / 2 / 5 | 3.3 (1.6) | 1.3 / 3.5 | 4.0 | 3.3 / 9.1 |
| ping 80, thread 144 | 2.2 / 0.6 / 2.5 | 1.6 (0.7) | 0.3 / 1.5 | 1.8 | 0.8 / 1.8 |
| ping 160 | 8 / 3 / 11.5 | 5.9 (3.6) | 2.0 / 8.6 | 6.8 | 3.1 / 8.2 |
| ping 300 | 13.5 / 3 / 10.5 | 10.3 (7.5) | 2.2 / 7.8 | 12.6 | 4.3 / 15.8 |
| ping 500 | 21 / 3.5 / 12.5 | 15.8 (12.1) | 2.6 / 9.3 | 18.3 | 4.6 / 9.5 |
| jitter 60 | 6.5 / 2.5 / 5.5 | 4.7 (1.5) | 1.8 / 4.0 | 6.8 | 3.5 / 8.7 |
| loss 8 % | 4.5 / 2 / 8 | 3.3 (1.5) | 1.4 / 6.0 | 3.9 | 2.9 / 8.9 |
| gaps of 0.5 s | 18 / 2.5 / 5 | 13.6 (1.4) | 1.6 / 3.5 | 26.6 | 4.0 / 12.0 |
| gaps of 2 s | 40.5 / 2.5 / 11.5 | 30.9 (1.7) | 1.8 / 8.5 | 32.9 | 3.1 / 11.1 |
| 30 frames a second | 9 / 7.5 / 17 | 6.7 (3.1) | 5.5 / 13.0 | 7.7 | 9.3 / 21.2 |
| stalls of 0.3 s | 9 / 5.5 / 41 | 6.7 (1.4) | 4.1 / 31.5 | 12.2 | 19.9 / 221.0 |

What cannot be reached, by any method: a drift of 2 cm at a ping of 80 while a car changes its speed. It has braked for
40 ms before the other machine can know, which alone makes 1.5 cm a frame at 60 Hz (the number in brackets), and what was
missed then has to be made up. Showing the car later would hide it, but then a car beside you would not be where it is.
The jolt stays under 2 cm in 99 of 100 frames on every link up to a ping of 80. The worst single frame is 1.8 cm, and
3.5 cm when the race's own thread answers late. The limits of the worse links are what is reached today and about a
third: they are there so that no change makes them worse, not because they are good.

The drift is mostly lengthwise. Under braking at 60 Hz and a ping of 80 it is 3.6 cm a frame along the road and 1.0 cm across
it, in the worst 1 of 100 frames.

Not in this test: contact (`hit` measures that), and a real screen.

When the host loses 0.4 or 1 s just after the start (25 December, seven races on each of four lines, against version
4c91364): bound not kept, 11 of 12, exception by the coordinator. The bound, set before the races of seeds 6 to 9: the
median of the races' largest single jerks at most 3 cm above the old version's, no race above its worst, and the usual
jerk under braking at most 0.5 cm above. One race at a ping of 80 had 12.5 cm in one frame, the old version's worst 11.6.
The other cars are much nearer to their true places than before. What is left of it is a double step: after a frame in which
the race's thread had not answered yet, the picture moves on by two frames at once.

## Telling people from AI drivers

`Net.man(c)` says whether a person drives a car now, `Net.label(c)` gives their name (an AI driver's three letters otherwise).
Every person has a code of their own for the timing board: the first three letters of the name, else its first two and
another one of it, else a digit; never one of the game's own drivers. The host gives them out (`Session.code`) and sends
them with the start, so they are the same on all machines and in every race of the room.

- The tag over the car: the name on white, seen from 700 m (an AI driver's from 140 m) and drawn first. Within 15 m it is
  the three letters, no larger than an AI driver's tag, right on top of the halo, so that it covers no corner.
- The board, in every HUD style: `js/hud.js` marks the rows with `data-man` and puts the nearest person ahead and behind
  under it, `css/nethud.css` draws the sign. A short board has all people on it and no more rows than before.
- The map: a larger dot in the team's colour with a ring. Messages, replay marks and the viewer: the name.

## What is not in it

Rewinds, pausing, moving the host to another player, driving in a race that is running already, voice chat.

## Open races

`js/netopen.js` (`F1.NetOpen`) and `tools/mp-server/src/open.js`. A host makes a race open, it stands in a list, and
anybody with the same version of the game can join it without a code. "Quick join" picks a race: in the lobby, with a free
place, near ("The ping", below), with people in it. When there is none it opens one, and two who did so at the same moment find each other: the
younger race gives way. A private room is still what a host gets, and knows nothing of all this: what is different in an open
race hangs on that one session (`ses.pub`, `hostWrap`, `guestWrap`).

The players are strangers to each other. So:

- **Addresses.** All connections go through a relay (`iceTransportPolicy: 'relay'`), with a login that the server hands out
  for 50 minutes. `Session.way()` throws rather than connect without one. No relay, no open races; the server decides that.
  The connection is changed over to new logins while it stands (`Direct.renew`), in the lobby and before a race the old ones
  would not last for. A friend who was in a private lobby when it was made open keeps their direct connection to the host.
- **Names** pass one filter on the server, on the host's machine and in every guest's browser. The word list stands in both
  files, letter for letter (`names:begin`); a test compares them. A bad name becomes "Driver 27".
- **No text of anybody's.** Circuits and settings are ids and numbers, checked at each end. Only the default circuits and
  generated ones, never an import.
- **Showing somebody out** is for good: neither the name nor the browser's storage brings them back into that race. "Do not
  meet again" is kept in one's own browser (`slip_net_avoid`, by a mark the server gives, not by name): the race of such a host is not
  shown, such a guest is refused, and a guest leaves when one of them is in the lobby. The mark belongs to
  the browser's key (`docs/moderation.md`), so it holds for one browser and not for a whole home.
- **Ghosts** among strangers are the room's own setting (`ghosts`), which an open race keeps on.
- **Collision penalties** (js/stewards.js) are always on normal (`collisions`) in simulation races: the host cannot change them,
  and a guest's game takes nothing else from a host. How they work: "Penalties for causing a collision" above.

The race starts by itself: 60 seconds after there are two, 15 when two are ready, 5 when all are, and the vote for the next
circuit comes first. Whoever has not loaded the circuit by then watches. So a host who has gone away holds nobody up. Races
are short (10 laps or 12 minutes at most, and no race by time), so that a login lasts for them. An open race takes no new
start after 2 hours 40.

### The ping

The list only knows about how far away a host is, so its figure is an estimate: the distance, plus `P.relay` for the way over
the relay. In the lobby the ping is measured, and that goes over the relay as the race will.

- Quick join takes races under 150 ms first, then those whose distance is not known, then those up to 250, never one beyond.
  Once in the lobby it measures five times, and goes on to the next race when the best of them is over 250.
- By hand anybody can join up to 250 ms. From 150 on they are told that close fights will be less exact.
- Over 250 ms for more than 20 seconds in the lobby: not on the grid, they watch, and may race again after 5 seconds below it.
- Nobody is thrown out of a running race for their ping.

The ping is told by the guest's own game, as all of its clock is. A changed game can say too little; it then races with a car
that the others see worse, which is its own loss as much as theirs.

### A changed game

`js/netfair.js` holds each car against what a car can do with these rules on this circuit. The host does so for the guests'
cars, every guest for the host's. AI drivers are never looked at, nor a car the AI has taken over. It only writes down: nobody
is slowed, shown out or banned by it. What it finds goes with a report, as `fast` in the race's evidence
(`F1.NetOpen.fair(ses)`): `[time, car, what, got, most, lap, how many cases]`.

| what | is it | got and most |
| --- | --- | --- |
| a | speed gained that engine and battery cannot give, added up over a straight | m/s too much, 0 |
| c | cornered or braked harder than the tyres hold, by more than 15 % | m/s2 |
| m | moved further than its own speed says | m too much, 0 |
| l | a lap quicker than the circuit allows | s: the lap, the least there can be |
| x | through a barrier, or a corner cut that its own game said nothing of | m gained, 0 |
| j | from one place to another further on | m moved, the most |

Several cases, at least 4 seconds apart, make a row (`P.need`); one never does. All of it counts in the owner's own race steps,
which every state carries, so late, lost and disordered packets and a clock that is put right change nothing. Left out, with
the 2.5 seconds after: a gap of more than 0.6 seconds, another car within 8 metres, a hit, a barrier at arm's length, the pit
lane and its exit, being set back on the road, the safety car, before the start and after the finish.

One bound fits all because everybody drives the same physics in every room. A setup is allowed, and each game tells the others what it does to
downforce and drag. A changed game could lie there too, but only within what a setup can do, and less drag also counts as
less downforce.

`tools/cheattest.js` shows both sides: races of honest cars that must give no case at all, and cars that are changed in one way
each. Its output says which of those are found and which are not.

The 15 % are wide on purpose. In eight recorded sessions of a person the hardest corner came to 108 % of what the check
counts, and a missed cheat does less harm than an honest player who is written down. So a car with a little more grip or power
stays unseen; a faster clock, a jump and a battery that never empties do not.

## Tests

    node tools/nettest.js race own drop beside hit steward strangers pits safety same alike lobby lapped wreck guard quit meet hit watch weak road place smooth
    TRACK=montaurele V=1 node tools/nettest.js race
    node tools/playtest.js         (the room: votes, championship, keys, messages)
    node tools/chattest.js         (one's own words: the check, and a room with it)
    node tools/opentest.js         (open races, against the server's own code)
    node tools/cheattest.js         (js/netfair.js: 20 clean races, then changed games; about an hour)
    node tools/modetest.js         (js/netrules.js, over whole races)
