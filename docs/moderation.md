# Moderation of the open races

Only open races are moderated. A private room sends nothing about anybody, cannot be reported from, and works on when all of this is down.

- `js/netmod.js`: in the game. Who this browser is, the game's own record of a race, reports, what a warned or banned player is told. Data and actions; `js/netui.js` draws.
- `tools/mp-server/src/mod.js`: the server. One Durable Object (`Mod`) with everything in SQLite. `modcheck.js` looks at what comes in, `modlogin.js` and `modgithub.js` at who is at the admin site, `live.js` leads to the directory of open races.
- `tools/mp-server/admin/`: the admin site, at `/admin` of the room server.
- `tools/mp-server/test-mod/`: `node run.mjs`, `github.mjs` and `door.mjs` test it on this computer; `node seed.mjs` runs it with made up data to look at.

## Setting up the login (once, by the owner)

Until this is done `/admin` answers "Closed" to everybody. There are two ways; choose **one**. The one whose settings are there is the one that works. Settings of both, or none: closed. No password is made for either. Both lists can be done on a phone, in the browser.

### Way A: GitHub

Cost: nothing, and no card. Risk: whoever gets into the GitHub account gets in here; that account can already change the game and the server, so switch on its two-factor login.

1. Open `https://api.github.com/users/YOURNAME` (your GitHub name) and note the number after `"id"`.
2. GitHub: your picture, **Settings, Developer settings, OAuth apps, New OAuth app** (the first time "Register a new application"). Name: `Slipstream admin`. Homepage: `https://slipstream-rooms.ruhanopogi.workers.dev`. Callback URL: `https://slipstream-rooms.ruhanopogi.workers.dev/admin/back`. Leave "Device Flow" off. **Register application**.
3. On the app's page: note the **Client ID**, tap **Generate a new client secret** and copy it. It is shown once. It goes into step 4 and nowhere else, not into a chat and not into a file.
4. Cloudflare: **Workers & Pages, slipstream-rooms, Settings, Variables and Secrets, Add**: each with the type **Secret**: `GITHUB_ADMINS` (the number), `GITHUB_ID` (the client ID), `GITHUB_SECRET` (the client secret). **Deploy**.
5. Open `https://slipstream-rooms.ruhanopogi.workers.dev/admin` and sign in.

Somebody else as a moderator: add their number to `GITHUB_ADMINS` after a comma. The first number is always the owner. They sign in once and wait; let them in under Controls, Admins. (Whoever is not on the list is told their own number, which they can send you.)

A phone is lost: More, **Sign out everywhere**, on another device. Or generate a new client secret and put it in `GITHUB_SECRET`: that signs everybody out.

### Way B: Cloudflare Access

Cost: nothing, but Cloudflare asks for a card or another way to pay before it gives the free plan. Risk: whoever can read the mailbox gets in, since the code to sign in is sent there; and the first to sign in becomes the owner, so do step 5 at once.

1. Cloudflare: **Zero Trust**. The first time: a team name (any), the plan **Free**, payment details.
2. **Access controls, Applications, Create new application, Self-hosted**. Public hostname: `slipstream-rooms.ruhanopogi.workers.dev`, path `admin`. Policy: Allow, Include, Emails, your own address. Save.
3. Note two things: the application's **Application Audience (AUD) tag**, and the team's address, `https://<team>.cloudflareaccess.com`.
4. **Workers & Pages, slipstream-rooms, Settings, Variables and Secrets, Add**: both with the type **Secret**: `ACCESS_TEAM` (the address) and `ACCESS_AUD` (the tag). **Deploy**.
5. Open `/admin` at once and sign in. **The first person in becomes the owner.**

Do not use the switch on the Worker's own Access tab: it locks the whole server, and nobody could play.

Somebody else as a moderator: add their address to the policy (step 2); they sign in once and wait; let them in under Controls, Admins.

The names of menus change now and then. To change from one way to the other, delete the old way's settings and enter the new ones; players, cases and bans stay.

### What protects it

**Both ways.** Any host name but the one: not there. A write must also come from the page itself (origin, same site, a header, JSON, a size, a rate). What players have written goes on the page as text only, and the page's policy allows no script but its own.

**GitHub** (`modgithub.js`). The app asks for no rights at all, only who somebody is. What counts is the account's number: a name can be given up and taken by a stranger. The way there and back is bound to one browser (state, signed in a cookie, ten minutes) and to one code (PKCE). GitHub's token is thrown away and voided at once. After that a cookie counts that scripts cannot read and other sites cannot send (HttpOnly, Secure, SameSite Strict, this host only). The server keeps a hash of it, for a week, and can void it; the list is looked at again with every request.

**Access** (`modlogin.js`). Access stands in front of `/admin` and signs a token. The Worker checks that token again by itself: signed by the one team's keys, issued by that team, for this one application, in its time. All of these are fixed values, since anybody can have a team of their own and sign tokens with it.

## Who somebody is, without accounts

The game makes a random key in the browser and sends it once a week or so; the server turns it into an id (HMAC with a secret the server made itself) and signs that. It keeps the id, never the key.

The address is never kept. A salted hash of it is, for two weeks at most: the salt changes every week and the one before the last is deleted, after which nobody can tell which address a hash came from, the owner neither. Of an IPv6 address only the household's part counts.

**What a ban stops:** the same browser, for as long as the ban lasts; and with "also everybody at the same address" anybody at that address, for an hour, a day or a week.

**What it cannot stop:** somebody who clears the browser's data or takes another browser *and* comes from another address (a phone's network is enough). They come back as a new player with no history. That is why there is a limit on new players from one address, why several independent reports hide a player quickly, and why "linked devices" is shown, as a hint only. Without accounts nothing better can be had honestly.

**Why address bans are short:** a school, a family or a whole phone network shares one address. They end by themselves and are off unless chosen.

## A report

Six reasons to choose from. One for each player and race, ten a day. The game adds its own record: bumps harder than a touch with who drove into whom and how fast, driving the wrong way, standing on the road, quick messages by their number, the last 20 lines players wrote in their own words, names, places, versions.

After every race every player's game asks the server whether a record of it is wanted, reported or not, so being asked says nothing. So the host and the others are heard too, and the case shows for every line who has it and who has not. A record is somebody's word, not proof: a changed game can send what it likes. One that stands alone against the others is shown as that.

For cheating the record holds what no car of the game can do (`js/netfair.js`): too much speed gained, too hard a corner, a jump, too short a lap. The host's game watches the guests' cars and the guests' games the host's. A row is only written after several separate cases. Nothing happens by itself because of it. No row means only that nothing was noticed: it speaks neither for the reported player nor against the reporter. Of a guest's car **only the host** has such rows, so the page says at such a line that it is one player's word, and a host's own report is never counted as borne out by it.

A case weighs more by independent reporters (one person or one address counts once), by what is said, by whether the others bear it out, by earlier warnings and bans; less by reporters who have mostly been wrong. The weight is the order of the queue and nothing else: it is shown as a priority, beside a plain sentence that says whether others' records confirm the reports. A reporter who was in the contact is marked as such: that is a party, not a witness.

**Chat.** Players may write to each other in their own words (docs/multiplayer.md). Every game checks each line against lists of swear words before it sends, hands on or shows it. No list catches everything, so there is the reason "Chat": the case then shows what the reported player wrote, line by line, with whose records have it. A line in the record of the reporter alone may be made up. Whether it is bad somebody has to read; the page never counts it as borne out. Controls has a switch "Chat" that turns it off for all open races: hosts ask every five minutes, so races that run follow a little later. Private rooms are not touched by any of it, and what is said there is never sent to the server.

What the game does by itself: more than twelve quick messages of one player in a minute and this browser stops showing them. Three independent reporters within a day hide a player from open races until somebody has looked, a day at most. Nothing automatic lasts longer, and nothing automatic is a ban.

The reported player is never told who reported them.

## What is kept, and how long

| What | How long |
| --- | --- |
| Evidence, with what was written in the chat | 30 days |
| Who was in which room | 2 days |
| Address hashes | 2 weeks at most |
| An admin's sign-in with GitHub | 1 week |
| A closed case with names, reports, appeal | 30 days, or as long as its ban runs; then only the reason and how it ended |
| A player with no case and no ban | 90 days after the last open race |
| The log | 1 year, names taken out with the case |

"Delete everything" on a player's page removes all of it at once, also from other people's records. Bans go with it.

## When something is down

Moderation does not answer: open races close (nobody new gets in), races that run go on, private rooms notice nothing. The free plan's daily limit is reached: the same, until 00:00 UTC. The Today page warns from 70 %.

## Limits

Measured with `test-mod/run.mjs`, for the free plan (Durable Objects: 100,000 requests, 100,000 rows written and 5 million rows read a day, looked up in December 2026):

| | One player with five races a day | 1000 such players |
| --- | --- | --- |
| Requests | 16 | 16 % of a day |
| Rows written | 24 | 24 % |
| Rows read | 46 | 1 % |

So moderation alone would carry about 4000 players a day. The list of open races and the rooms use the same allowance. The plain Worker requests (100,000 a day) are the same 16 for each player plus the connections.

The limits a player meets: 60 questions at once from one address and one a second after that, ten reports a day, one appeal for each decision, 40 new players a day from one address (Controls).
