# Build: the MUD trial, through the browser

Status: planned 2026-12-02. **The trial's browser path is done** (2026-12-03): steps 1 to 5 walked through, open to test2's members, in the nightly backup. Next, when wanted: MUD clients (§5). **Step 1 done** the same day: built and
running beside test2 (`boards/awakemud/`, run by `deploy.sh mud`). The
board answers at `awakemud:4000`; the other board can't resolve it; the
MUD can't reach the internet; nothing is published. MySQL uses about
290 MB of its 384, the MUD about 70 MB. Departures:
- **No compose file.** The server has no `docker compose`, and the boards
  run under plain `docker run`, so `mud.sh` starts the containers itself.
- **`deploy.sh board` now carries other networks over**, or replacing
  test2's container would have cut it off from the MUD.
- The database runs as its own user, read-only too, besides the MUD.

**Step 2 done** 2026-12-02: walked through from test2's terminal: login,
echo, the hidden password, backspace, and quitting back to the doors menu.
The first character, Mux, is staff (`mud.sh staff`; `Rank` needs
backquotes in MySQL 8). How it got there: the door (`AWAKE` in test2's doors menu, sysops only)
is in test2's config. Tried from the terminal: the login worked, but what
was typed didn't show. A BBS terminal never echoes locally, and AwakeMUD,
like most MUDs, expects its client to, taking echo over only around its
password prompt. The fork's `telnet_bridge` gained `localEcho` (fork
`4b651539`): the bridge echoes the caller's typing while the remote isn't
echoing, and answers the remote's echo negotiation itself, keeping it from
the caller's client. The door sets it; test2 runs that image.

**Step 5 walked through** 2026-12-03: cnx-tester1 went through the room's
portal on the map and landed straight at AwakeMUD's login (hub log "signed
in at test2 through awakemud"; test2 "Web sign-in: through a portal").
The first try went to test2's usual login: cnx-tester1 had "Signing in to
boards" off at `/me`, which the hub honours, as designed. Two things found
on the way, both fixed in the hub and deployed 2026-12-03 (`6331709`): the person's walk
up to the portal happened behind the new window (`9265ef8`: the window now
waits for the walk), and suspending a board forgot its rooms' approvals
(`8e43cf5`, in known_bugs.md). Not yet tried: someone outside the room's
`enter` list.

**Step 3 built** 2026-12-02 (hub `ceaae50` and fork `18d65bf0`, with
tests), and **step 4 deployed** 2026-12-03: both, and test2's room "The
Shadowrun Terminal" (from the Reading Room's `curtain` exit; its `enter` the
hub's admins and cnx-tester1; its portal `awakemud` names the `awakeMud`
door). Its rooms wait for an admin's approval. Step 3's changes:
- **Hub:** a portal's terminal link on the map is
  `/signon/<board>?portal=<name>` where the board takes sign-on. The ticket
  keeps the portal only if the map has it among that board's portals
  (`portalOf`), and `/api/bbs/signon` returns it.
- **Fork:** a portal in `atProto.publishing.places` may name a `menu`
  (not published). Someone signed on through it starts there, past the
  login sequence, and leaving it goes to the web sign-in menu's
  `portalReturn` (default `mainMenu`), which isn't drawn until then
  (`MenuStack.returnTo()`).
- Departures:
  - **Someone with a second factor (OTP) goes the usual way**, through
    their code and the login sequence, and lands in the main menu. A
    portal mustn't skip the second factor.
  - **The door's own access check is the real gate.** A hand-made
    `/signon/test2?portal=…` link skips the room, but the board still
    checks the door's `acs`, and anyone the door refuses goes the usual
    way.

The staff contact address the game shows (compiled in, a placeholder in
the source) is set on the server, `STAFF_EMAIL` in
`/srv/test2mud/settings.env`.

The first step of
[mud_research.md](mud_research.md)'s direction: a board hosts a MUD, and
the people it lets in reach the MUD's own login through a portal on the
map. MUD clients (Mudlet, TinTin++) come later, through a TLS gate (§5).

The trial runs **AwakeMUD CE** (Shadowrun, C++) beside **test2**, on the
hub's server, which hosts test2.

## 1. Decisions

1. **The MUD keeps its own login and characters.** Nothing in its code
   changes for the trial. The board decides who reaches the login.
2. **Only the board reaches it.** The MUD and its database are on a Docker
   network of their own, marked `internal`: no published ports, and no way
   out to the internet. test2's container joins that network, and nothing
   else does. This is the "listens only inside the board's machine" of the
   direction, done with containers.
3. **In through a door.** test2 gets a door, ENiGMA's `telnet_bridge` to
   the MUD at `awakemud:4000`, shown in its doors menu. Someone logged in
   to test2 picks it and gets AwakeMUD's login screen. Quitting the MUD
   brings them back to test2's menu.
4. **Straight in from the map.** A portal goes to the MUD's door, not
   test2's main menu:
   - The hub's sign-on ticket carries the portal's name: `/signon/<board>?portal=<name>`.
     The hub only accepts a portal that the board's rooms list.
   - The board maps a portal's name to one of its menus in its own config
     (`atProto.publishing.places`, beside the portal it publishes). That
     mapping isn't published.
   - After sign-on, a ticket naming a mapped portal goes to that menu in
     place of the usual first menu. Without sign-on (it's off, or the
     person opted out), they log in as usual and land in the main menu,
     with the door one choice away.
5. **Closed during the trial.** The portal's room lets in the hub's admins
   and cnx-tester1 only (its `enter` list), and the door is limited to
   test2's sysops in its menu. Opening it is a later decision (§4).
6. **Contained, since it's old C code facing players.** The MUD runs as
   an unprivileged user, with all capabilities dropped,
   `no-new-privileges`, limits on memory (512 MB) and processes, and a
   read-only filesystem apart from its world and player files. MySQL is
   limited to 384 MB.
7. **Its licences, kept.** AwakeMUD CE's, AwakeMUD's, CircleMUD's and
   DikuMUD's terms:
   - **No paid perks, no material profit.** The hub has none.
   - **The login screen and `credits` stay as they are.** They credit
     AwakeMUD CE (Lucien Sadi and Finster), AwakeMUD (Che, Rift, Flynn and
     Fastjack), CircleMUD and DikuMUD.
   - **The source is public.** The trial builds an unmodified pinned
     commit. If we change the code, our changes go in a public fork.
   - The portal's description also says it's AwakeMUD CE.
8. **Built on the server, from a pinned commit.** The trial uses commit
   `26aad8d` (2026-11-20), with MySQL 8.4 (supported; 5.7 isn't). The
   database password is compiled into the MUD's binary (its
   `mysql_config.cpp`), so the image is built on the server and never
   pushed anywhere. The password is kept in `/srv/test2mud/secrets.env`,
   not in the repo.

## 2. What's added

**In the hub's repo** (`boards/awakemud/`):
- `Dockerfile`: builds the pinned commit, without the GitHub integration,
  and runs it from a slim image as a plain user. The timezone is
  America/Los_Angeles, which its game clock needs.
- `compose.yaml`: the MUD and MySQL on the internal network, with the
  limits from decision 6.
- `README.md`: how to build, start, back up (`mysqldump`, and the `lib/`
  player files) and update it, and how to make the first staff character
  (its rank set to 10 in the database).
- `scripts/deploy.sh mud`, to build and start it on the server.

**In the fork:**
- `atProto.publishing.places`: a portal may name a `menu`, which stays on
  the board.
- Hub sign-on: the redeemed identity carries the portal, and a mapped
  portal goes to its menu. Tests.

**In the hub:**
- `/signon/<board>?portal=<name>`: the ticket keeps the portal, and
  `/api/bbs/signon` returns it.
- A portal's terminal link goes by way of it. Tests.

**On test2** (its config, not the code):
- The `awakeMud` menu (`telnet_bridge`), in its doors menu for sysops.
- A room for the portal: "The Shadowrun Terminal", reached from the
  Reading Room, with its `enter` list.

## 3. Steps

1. **The MUD on the server:**
   - The Dockerfile and compose file.
   - Build, start, and check from inside test2's container that
     `awakemud:4000` answers, while nothing outside it can reach it.
   - Then the first staff character.
2. **The door on test2.** Check from the board's terminal that AwakeMUD's
   login screen works: colour, its password prompt (which turns echo off),
   and quitting back to the menu.
3. **The portal straight in:** the hub and fork changes, with tests.
4. **The room on test2**, and deploy the hub and fork.
5. **Walk through** as cnx-tester1: go into the room on the map, through
   the portal, straight to AwakeMUD's login. Make a character, play a
   little, quit back to test2. Someone not on the `enter` list can't go in.

## 4. Open questions, after the trial

- **Opening it up: decided 2026-12-03, test2's members only**, as it's
  part of test2. The room's `enter` is `board:test2`, and the door's `acs`
  is `GM[users]`. The doors menu lists it (`AWAKE`), from test2's own copy
  of the theme's art (`config/art/TEST2DOORS.ANS`).
- **Someone the room keeps out** (found 2026-12-03, as zerosquaredio, who
  isn't a test2 member): the room's list kept them out, but its portal,
  seen on the map from outside, still opened test2, at its screen for
  linking an account or applying. Since then (hub and fork `b7ee029a`)
  every portal link goes by way of the hub's `/signon/<board>`, which
  checks the room first, and a portal says what outsiders get:
  `"outsiders": "join"`, a page saying "The Shadowrun Terminal is open only
  to members of BBS test2." with a link to test2's front door; or
  `"refuse"` (the default), the page alone. test2's portal says `join`.
  Deployed 2026-12-03 (hub `4b5e30c`, test2 on `b7ee029a`), and walked
  through: zerosquaredio got the page and its front-door link, and
  cnx-tester1 still went straight to AwakeMUD's login.
- **Telling DikuMUD's authors: not yet** (decided 2026-12-03). It's under
  development, not public, and may change a lot before it opens. Their
  licence asks to be told of a new MUD on its code; that's for when it
  opens to the public.
- **Backups: in the nightly backup** since 2026-12-03 (the database dump
  and the `lib/` volume).
- **Privacy:** the MUD keeps its own accounts and logs. That's the
  board's, under the board's privacy notice. The hub's notice doesn't
  change, since nothing about the MUD reaches the hub.
- **Memory:** the server has about 2.5 GB free. If the MUD and MySQL use
  more than planned, the trial moves to a board on its own machine.

## 5. Later: MUD clients

As in [mud_research.md](mud_research.md): telnet over TLS through a gate
on the board, which asks for a personal MUD key before passing the
connection to the MUD's login. That needs a public TLS port through the
hub. Its own plan, once the browser path works.
