# Slipstream rooms

A small Cloudflare Worker with one Durable Object per room. It lets friends join with a six letter room code instead of a
link and an answer code. It only passes the messages with which two browsers find each other. The race never goes through
it, so it cannot make a race slower, and it does not help players whose router blocks direct connections.

The game uses it only when `CFG.cloud` in `js/net.js` holds its address. Without it, or when it cannot be reached, players
join with a link and an answer code.

It also holds the list of open races (next section). That part is off until the owner has put in two secrets.

## Open races

A host can make a race open to everybody. `src/open.js` keeps the list: one Durable Object with a sleeping WebSocket of
everybody who looks at it and of every host. An entry hangs on its host's socket and is gone with it. The private rooms
have an object each, as before, and go on working when the list is off, full or out of order.

The players are strangers, so they must not learn each other's address. All traffic of an open race goes through
Cloudflare's relay (Realtime TURN). Without the relay there are no open races: the server refuses to list any while one of
the two secrets below is missing.

### Switching them on (the owner does this)

1. Cloudflare dashboard, in the account that has `slipstream-rooms`: Realtime, TURN Server, Create. Any name will do.
   Note the Turn Token ID and the API Token. The API Token is shown once.
2. Workers & Pages, `slipstream-rooms`, Settings, Variables and Secrets, Add, type Secret, twice:
   `TURN_KEY_ID` (the Turn Token ID) and `TURN_KEY_API_TOKEN` (the API Token). Deploy.

Never put either of them into the repository or into a chat. To switch the open races off again, delete one of the two, or
add a variable `OPEN_RACES` with the value `off`.

`OPEN_RACES` also stands in `wrangler.jsonc`. While it says `off` there, no open race can be made whatever the switch on
the admin site says; private rooms and the admin site work. With `on` the admin site's switch decides (on, until somebody
turns it off). The file wins at every deploy: a value typed into the dashboard holds only until the next push to `main`,
while the secrets and all values that the file does not name stay (`keep_vars`). For good, change it in the file.

### What the relay costs

It is free up to 1,000 GB a month for the whole account. Past that:

- With a payment method on the account, each further GB costs $0.05 and goes on its bill. Cloudflare has no limit that stops
  the relay by itself. A budget alert under Billing sends a mail and stops nothing.
- Without one, Cloudflare's pages do not say what happens: not whether the relay stops, nor whether a payment method is
  needed to create the key at all (looked up in December 2026).

Only what goes from Cloudflare to the players counts. Measured on the game's own messages, with an estimate for what the connection adds around them:

| Race | GB per hour of racing | GB per 1,000 hours of one player |
| --- | --- | --- |
| 2 players, 10 cars | 0.09 | 43 |
| 4 players, 10 cars | 0.27 | 68 |
| 8 players, 10 cars | 0.65 | 81 |

So that it does not come to that, this server keeps an account (`RELAY` in `src/open.js`): each login
it hands out is booked with its whole life of 50 minutes at the most a player uses, 0.29 GB for a host and 0.08 GB for a
guest. At 600 GB booked in a month, or 1,500 logins in a day, it hands out no more. Races that are on go on, new ones are
refused in plain words until the next month or day. Logins are renewed only for whoever is still in the race, and made void
when a player leaves or the race ends. What was left of them then comes off the account.

### What one stolen login could cost

The account counts honest use. A login is written for the relay, not for the game, so somebody who takes theirs out of the
browser can send anything through it until it ends. Cloudflare says that packets may be dropped above 50 to 100 Mbit/s on
one connection. That is 19 to 38 GB in 50 minutes, about $1 to $2 once the free 1,000 GB are used up. It names no limit for
the number of connections with one login, so this is not a firm upper bound, and this server would not see it. What holds it
down: a login needs a place in a race whose host answered, there are 15 tries and then one every 40 seconds from one
address, 1,500 logins a day for all, and leaving makes the login void. The dashboard shows the relay's real traffic. If it is
far above what `openUsage` reports, delete the TURN key: that ends every login at once.

### What the free plan holds

A visitor costs one request of the Worker and one of the object when they open the list. What the server sends them after
that is free, and so are the signs of life. Messages to the server count one twentieth each. 100 open races and 1,000 people
who look at them stay within the plan's 100,000 requests a day as long as there are fewer than 30,000 new connections a day,
and there the list closes by itself until midnight UTC (`LIMIT.stop`), so that the private rooms keep the rest. From 15,000
on browsers wait a minute before they try again.

## Try it on this computer

    npm install
    npm run dev
    npm run test:rooms   (the private rooms, against npm run dev)
    npm test             (the open races: starts servers of its own, with a stand-in for the relay)

`npm test` has to pass before anything here is pushed, because a push to main uploads it. Its part "door" fails for as long as
`src/gate.js` or `src/live.js` is a stand-in: a banned player, a banned host and a closed switch must be refused by the Worker
as it will be uploaded. The stand-in of `src/gate.js` also keeps the open races off by itself, whatever secrets are there.

`--local` in the dev script needs no account and touches nothing outside this computer. The wrangler version is fixed in
`package.json`.

## Upload it (the owner does this)

Either from the Cloudflare dashboard, connected to the GitHub repository: root directory `tools/mp-server`, no build
command, deploy command `npx wrangler deploy`. Or from this computer:

1. See which account this computer is signed in to. It may be the one of another project:

       npx wrangler whoami

2. If it is the wrong one, sign out and in again, and pick the right account in the browser:

       npx wrangler logout
       npx wrangler login

3. Put that account's id into `wrangler.jsonc` as `account_id`. From then on wrangler refuses to upload to any other one.
4. Check `ORIGINS` in `wrangler.jsonc`: the address of the game's page, without a path. Other pages are refused.
5. Upload, and note the address it prints:

       npx wrangler deploy

6. Put the address into `CFG.cloud` in `js/net.js`, with `wss://` in front, and publish the game.
7. If this computer should go back to the other account, repeat step 2.

## Going back

The open races and the moderation brought two new Durable Object classes, `Open` and `Mod` (migrations `v2` and `v3`).
Cloudflare does not let a Worker go back to a version from before a migration, neither with the dashboard's rollback nor
with `wrangler rollback`. Never take `v2` or `v3` out of `wrangler.jsonc`, and never revert this folder as a whole. From
the smallest step to the largest:

1. Only the open races are the trouble: switch them off on the admin site, or set `OPEN_RACES` to `off` in the dashboard
   (and in `wrangler.jsonc`, or the next deploy undoes it).
   Private rooms go on.
2. The game is the trouble: revert the game and leave `tools/mp-server` as it is. Older pages work with this server, their
   rooms are the same as before.
3. The server itself is the trouble: put back only the old `src/index.js`, and add `export { Open } from './open.js';`
   and `export { Mod } from './mod.js';` to it. `wrangler.jsonc` and everything stored stay as they are, and the same way
   leads forward again.

## Moderation and the admin site

`/mod/...` takes reports from the open races, `/admin` is the site for dealing with them. What it does, what it keeps and
how the owner sets up the login (GitHub or Cloudflare Access) stands in `docs/moderation.md`. Until that is set up `/admin` is closed.
`node test-mod/run.mjs` tests it, `node test-mod/github.mjs` the sign-in with GitHub, `node test-mod/door.mjs` tests it together with the open races, `node test-mod/game.mjs`
the game's side of it, and `node test-mod/seed.mjs` runs it with made up data; all of them only on this computer.

## Limits

One host and at most 24 connections in a room, 6 messages from each guest, 1500 letters a message. The host opens a room
with a key of its own and can come back with it when its connection breaks. During a race the room lets nobody in. A room closes when its
host leaves or after three hours. The sockets hibernate, and the sign of life is answered without waking the object, so
an open lobby uses next to nothing of the free plan. The free plan's daily limits apply to the whole account.
