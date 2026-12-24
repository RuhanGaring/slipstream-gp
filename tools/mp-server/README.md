# Slipstream rooms

A small Cloudflare Worker with one Durable Object per room. It lets friends join with a six letter room code instead of a
link and an answer code. It only passes the messages with which two browsers find each other. The race never goes through
it, so it cannot make a race slower, and it does not help players whose router blocks direct connections.

**It has not been uploaded, and the game does not use it** (`CFG.cloud` in `js/net.js` is empty).

## Try it on this computer

    npx wrangler dev --local --port 8970 --ip 127.0.0.1 --var ORIGINS:http://localhost:8961
    node test.mjs

`--local` needs no account and touches nothing outside this computer. Versions before 4.105 may refuse the
`compatibility_date`.

## Upload it from the browser, a phone will do (the owner does this)

1. dash.cloudflare.com, signed in to the account the server belongs to: Workers & Pages, Create application, GitHub, and
   pick this repository.
2. Project name `slipstream-rooms` (it must match `name` in `wrangler.jsonc`), no build command, deploy command
   `npx wrangler deploy`, root directory `tools/mp-server`. Save and deploy.
3. Settings, Build, Build watch paths: include `tools/mp-server/*`, so that a push of the game does not build it again.
4. The address goes into `CFG.cloud` in `js/net.js`, with `wss://` in front.

## Or from this computer

1. See which account this computer is signed in to. It may be the one of another project:

       npx wrangler whoami

2. If it is the wrong one, sign out and in again, and pick the right account in the browser:

       npx wrangler logout
       npx wrangler login

3. Put that account's id into `wrangler.jsonc` as `account_id`. From then on wrangler refuses to upload to any other one.
4. Check `ORIGINS` in `wrangler.jsonc`: the address of the game's page, without a path. Other pages are refused.
5. Upload, and note the address it prints:

       npx wrangler deploy

6. Put the address into `CFG.cloud` in `js/net.js`, with `wss://` in front, and publish the game. The part of the screen
   that shows and takes a room code has still to be built.
7. If this computer should go back to the other account, repeat step 2.

## Limits

One host and at most 24 connections in a room, 6 messages from each guest, 1500 letters a message. A room closes when its
host leaves or after three hours. The sockets hibernate, and the sign of life is answered without waking the object, so
an open lobby uses next to nothing of the free plan. The free plan's daily limits apply to the whole account.
