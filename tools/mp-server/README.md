# Slipstream rooms

A small Cloudflare Worker with one Durable Object per room. It lets friends join with a six letter room code instead of a
link and an answer code. It only passes the messages with which two browsers find each other. The race never goes through
it, so it cannot make a race slower, and it does not help players whose router blocks direct connections.

The game uses it only when `CFG.cloud` in `js/net.js` holds its address. Without it, or when it cannot be reached, players
join with a link and an answer code.

## Try it on this computer

    npm install
    npm run dev
    npm test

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

## Moderation and the admin site

`/mod/...` takes reports from the open races, `/admin` is the site for dealing with them. What it does, what it keeps and
how the owner sets up the login (Cloudflare Access) stands in `docs/moderation.md`. Until that is set up `/admin` is closed.
`node test-mod/run.mjs` tests it, `node test-mod/seed.mjs` runs it with made up data; both only on this computer.

## Limits

One host and at most 24 connections in a room, 6 messages from each guest, 1500 letters a message. The host opens a room
with a key of its own and can come back with it when its connection breaks. During a race the room lets nobody in. A room closes when its
host leaves or after three hours. The sockets hibernate, and the sign of life is answered without waking the object, so
an open lobby uses next to nothing of the free plan. The free plan's daily limits apply to the whole account.
