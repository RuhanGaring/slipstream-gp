# Multiplayer (Beta)

Private races for up to eight players. One hosts, the others join with a link and an answer code, AI drivers fill the
grid. There is no server: the browsers connect directly to each other, with the host in the middle. Files:

| File | What it does |
| --- | --- |
| `js/netsim.js` | Everything inside the race: who owns which car, how other people's cars move here, contact, events. Runs on the race's thread. |
| `js/net.js` | Connections, codes, the lobby, the shared clock, the circuit check, and one race of a session on the page's side (`RaceNet`). |
| `js/netui.js`, `css/net.css` | The Multiplayer screen. |
| `js/netplay.js`, `css/netplay.css` | What a room does between and beside its races: the vote, the rematch, watching. |
| `tools/playtest.js` | Tests of that in Node: whole sessions over a made up connection, in made up time. |
| `tools/nettest.js` | Tests in Node: several machines over a made up network. |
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
state never moves a car; it only changes where the spring is heading. If nothing comes for 2.5 seconds, the host's AI
takes the car over.

## Contact between two players

Each machine works out the hit for its own car only, against the other car as shown there. The other car gives way by its
speed, never by its place. Both sides then tell each other the momentum they gave (`imp`), and each goes to the mean as a
push over 18 steps (75 ms). A bump that only one side felt is taken over by the other, but only if the two cars were
within 15 cm of each other on that screen. Nobody is hit by a car that is seen to be further away. One bump gives a car at
most 8 m/s before the two sides have compared notes. Damage is worked out by each car's owner.

What it cannot do: with 150 to 200 ms between two players, each sees the other up to half a metre from where they truly
are in a hard shove. The hit is then felt a little late or softer, and sometimes by one of the two first.

## The clock

The guest asks the host for the time and takes the quickest answers. The difference is taken out slowly, by running a
little faster or slower, never by a jump.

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
connection stands. Opening the link connects nothing. If the server does not answer within three seconds the lobby says
so in one sentence and the links and answer codes remain. If the host's line to the server breaks, the room is opened
again by itself with the same code. During a race people come in only to watch (below). Showing somebody out changes the code. What the
server says is checked by the table `FROM_ROOM`, like everything else from outside.

How these messages travel is separate from the rest: a "wire" is anything that can pass small messages. `localWire` (two
windows of one browser, for tests) and `cloudWire` (the room server) are there; open races have a wire of their own
and a relay (below). Private rooms have none, so players whose routers allow no direct connection cannot join one.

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
modified game can still do: drive its own car as it likes, faster than the car could go for instance. It is a game among
friends, not a league.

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
- The host's page reloads: guests are disconnected, and the race that was running is lost. The table, the settings, the
  circuit and the room's code with its key are in the host's browser (`slip_net_room`, 12 hours), so that "Continue the
  championship" opens the same room again. Guests who came in by a code have "Join the same room again" on their first page.
- After each race the host names the fastest lap, the most places gained, and among the people the cleanest driver: the
  fewest contacts, warnings and penalties, as each car's own machine tells them in the race (`after`).
- Wins against each friend are counted in the player's own browser only (`slip_net_wins`), by the name the friend had.

## Quick messages and watching

There is no free text anywhere: somebody in the room may be a stranger with the code, and nobody watches over what is
said. A message is a number, 0 to 7, from the list `SAY` in js/netplay.js; the host checks it, limits each player to three
at once and one more every 2.5 seconds, and hands it on with the number of the player who sent it. It stands at the
player's name in the lobby and over the car's name tag in the race. A player can be muted, on one's own page only. Keys in
the race: B, then 1 to 8 or the arrows and Enter; on a gamepad left and right on the D-pad, then down.

Five seconds after one's own finish or retirement the page changes to the viewer (js/viewer.js) with all its cameras: left
and right change the car, C the camera. When the race is done the page is the driver's own again, for the results.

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

Two kinds need nothing of the race itself and live in js/netplay.js alone:

- Team race (`kind: 'teams'`): two teams of two cars or more. A player asks for a seat (`side`), the host gives it while the
  team has not more than half of the players; AI drivers fill the empty seats when the race starts, and the host tells whose
  team each car is in (`sides`). The points of a team's cars are added, over a championship too.
- Two against the AI (`kind: 'coop'`): exactly two players, always in one team of the game (the host's), over a championship.

A championship keeps the kind of race it began with.

## What is not in it

Rewinds, pausing, moving the host to another player, driving in a race that is running already, qualifying, voice chat, messages in one's own words.

## Open races

`js/netopen.js` (`F1.NetOpen`) and `tools/mp-server/src/open.js`. A host makes a race open, it stands in a list, and
anybody with the same version of the game can join it without a code. "Quick join" picks a race: in the lobby, with a free
place, near, with people in it. When there is none it opens one, and two who did so at the same moment find each other: the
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
  shown, such a guest is refused, and a guest leaves when one of them is in the lobby. The mark goes by the internet
  connection until the moderation's own takes its place, so it holds for a whole home.
- **Ghosts** among strangers are the room's own setting (`ghosts`), which an open race keeps on.

The race starts by itself: 60 seconds after there are two, 15 when two are ready, 5 when all are, and the vote for the next
circuit comes first. Whoever has not loaded the circuit by then watches. So a host who has gone away holds nobody up. Races
are short (10 laps or 12 minutes at most), so that a login lasts for them. An open race takes no new start after 2 hours 40.

## Tests

    node tools/nettest.js race own drop beside hit strangers pits safety same alike lobby lapped wreck guard quit meet
    TRACK=montaurele V=1 node tools/nettest.js race
    node tools/playtest.js         (the room: votes, championship, keys, messages)
    node tools/opentest.js         (open races, against the server's own code)
    node tools/modetest.js         (js/netrules.js, over whole races)
