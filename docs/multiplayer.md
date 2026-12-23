# Multiplayer (Beta)

Private races for up to eight players. One hosts, the others join with a link and an answer code, AI drivers fill the
grid. There is no server: the browsers connect directly to each other, with the host in the middle. Files:

| File | What it does |
| --- | --- |
| `js/netsim.js` | Everything inside the race: who owns which car, how other people's cars move here, contact, events. Runs on the race's thread. |
| `js/net.js` | Connections, codes, the lobby, the shared clock, the circuit check, and one race of a session on the page's side (`RaceNet`). |
| `js/netui.js`, `css/net.css` | The Multiplayer screen. |
| `tools/nettest.js` | Tests in Node: several machines over a made up network. |
| `tools/mp-server` | A room server for short room codes. Written and tested locally, not uploaded, switched off (`CFG.cloud`). |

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
most 8 m/s. Damage is worked out by each car's owner.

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

How the first messages travel is separate from the rest: `Session.room(code, wireOf)` takes anything that can pass small
messages. `localWire` (two windows of one browser, for tests) and `cloudWire` (the room server) are there; a relay would
be a third.

## Strangers' data

Everything another player sends is checked for type, length, range and rate before it is used; what does not fit is
dropped and counted, and a flood ends the connection. A guest can only speak about their own car. Names are cut to 16
letters and only ever shown as text. Nothing received is run. The host can remove a player.

## What is not in it

Rewinds, pausing, moving the host to another player, joining a race that is running, qualifying, voice or text chat.

## Tests

    node tools/nettest.js race own drop beside hit strangers pits safety same alike lobby
    TRACK=montaurele V=1 node tools/nettest.js race
