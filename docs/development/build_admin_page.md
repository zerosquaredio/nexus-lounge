# Build: the admin page

Status: planned 2026-12-02. From the hub plan's open question "an admin
page for moderation, in place of the command line" (H18). **Stage 1
built** the same day (`admin_page.ts`, 9 new tests): the settings are
`admins.page` and `admins.freshHours`, beside the root and group. Two
small departures:
- A room decision made on the page is logged as `room` (approve or
  refuse), not `room-say`. The hub applies it at once, and a `room-say`
  entry would have it applied twice.
- A waiting program shows the `hubctl program check` command rather than
  its check's result, which needs the programs' files.

Admins find the page linked from their profile.

**Deployed and walked through** on 2026-12-02 (hub `6fdc7ff`, `admins.page`
on). The page worked for the root admin and for an admin in the group,
and showed "Not found" to a board's sysop who isn't a hub admin. A test
report was closed from the page and logged as `web:<DID>`.

**Stage 2 built** the same day (4 new tests): `/admin/boards` and
`/admin/people`, with links between the three pages. Departures:
- Boards are listed as items, not a table, so they fit a phone.
- "Hidden directory listings" and "blocked art" are on the people page
  (titled Blocks), beside blocks on people.
- `directory hide` and `unhide` are now written to the moderation log,
  from hubctl too; they weren't before.
- The page refuses to block, or refuse the art of, one of the hub's
  admins, as the map's who panel already does. hubctl doesn't check.
- `artDirs` moved from `cli.ts` to `asset_blocks.ts`, so the page resolves
  a short hash the same way the command does.

**Stage 2 deployed and walked through** on 2026-12-02/03 (hub `77433c9`).
Suspending test2 from the page cut its tunnel within 18 seconds, and the
hub let go of its art and objects. Its members couldn't join the space
while it was offline. Resuming brought it back. A 1-day block on its sysop
from the page showed them "The admin of hub.cyberspace.nexus has blocked
you from its common space until … UTC: Testing."

**Stage 3 built** 2026-12-03 (3 new tests): `/admin/log`, the moderation
log newest first, 50 a page with "Older" links (`Moderation.latest`), each
entry saying who did it, and the usage totals of the last two weeks, as
`hubctl usage` reads them, in tables that scroll sideways on a phone.
Read-only. Alongside it, outside the admin page: `/space` now says why
someone is kept out where the hub knows more than "not a member"
(`Presence.joinHint`): a BBS of theirs suspended, one that admits anyone
(where the hub leaves those out), or the days of membership still to wait.

Today almost every decision an admin makes is `hubctl` over SSH:
- boards' applications;
- rooms waiting;
- programs and types waiting;
- reports;
- blocks.

The DMs to admins say something waits, but acting on it means a terminal
on the server. This page lets the hub's admins see what waits and act on
it from a browser, signed in at the hub as themselves. It is also where
access requests (hub plan, open questions) will land later.

## 1. Decisions

1. **Who: the hub's admins.** The page is for the root admin and members
   of the `admins` group, as the hub already counts them (`isAdmin`).
   Anyone else gets a 404, so the page doesn't advertise itself. It's at
   `/admin` on the hub's own host only, never at a board's address.
2. **Off unless turned on.** `admins.page` in hub.json is off by default.
   A hub that wants SSH only keeps it that way, and everything stays in
   `hubctl` either way.
3. **A fresh sign-in.** Admin power in a browser is a bigger target than
   an SSH key, which is why the DMs deliberately carried no links
   (build_admin_notices.md). So the page asks for a hub sign-in made in the
   last 12 hours (`admins.freshHours`). An older session gets "Sign in
   again to use the admin page". With Bluesky's sign-in page remembering
   the browser, that's usually one approval. The fresh sign-in covers
   looking as well as acting, since reports hold what people said.
4. **Forms only, from the hub's own pages.** Every action is a POST
   checked as the hub's other forms are (`Origin` is the hub's address),
   plus `Sec-Fetch-Site: same-origin` where the browser sends it. There
   are no GET links that change anything. The pages have the hub's
   strict CSP and are never cached.
5. **The same actions as `hubctl`, in the running hub.** Each button calls
   the code the matching command uses, so the page and the command line
   can't drift apart. A page inside the hub also acts on its live state
   directly: an approved room opens at once, with no log entry to pass it
   on. The moderation log records each change as `web:<DID>`, beside
   `hubctl:<login>`.
6. **What stays SSH-only:** anything that hands out or takes back keys, or
   can't be undone:
   - adding or removing a board;
   - tokens and agent configs;
   - bans;
   - the hub's own account;
   - generated configs;
   - hub.json settings, including who is an admin.

   The page shows these where useful, read-only, with the command to run.

   **Amended 2026-12-05, the owner's rule:** approvals and bans belong on
   the page as well as the command line, for accessibility (not everyone
   who runs a hub can work over SSH); **anything involving keys, or the
   system's structure and configuration, stays SSH-only.** So:
   - *on the page too:* approving and refusing (applications, rooms,
     programs, requests), suspending, blocks, and **bans** (off the
     SSH-only list above since 2026-12-05: on the people page, always
     confirmed, the confirmation naming the systems the ban removes;
     lifting one is a button; both through `bans.ts`, as `hubctl ban`
     and `unban` are);
   - *SSH-only:* adding and removing boards and nodes, tokens and agent
     configs, the hub's own account, generated configs, hub.json and who
     is an admin.

   A small operating setting may be on the page too if it hands out no
   keys, is undone as easily as it's made, and has a ceiling the hub
   enforces. Such settings are kept in the registry (`hub_setting`), not
   hub.json. Everything on the page goes through the same code as a
   `hubctl` command (decision 5) and is logged as whoever did it. The first
   such setting: the most of each kind of file the hub opens from nodes
   (`hubctl node limits`, build_resource_nodes_2.md, decision 9). Each new
   one is named here when it's added.
7. **Big actions are confirmed.** Suspending a board, refusing an
   application or a room, and blocking someone for good each take a
   second step that says what will happen, with the reason the command
   would take.
8. **The DMs stay link-free.** They gain one line: "or see your hub's
   admin page". No link, so a lookalike message can't lead an admin to a
   lookalike page.

## 2. What the page shows

**Stage 1, what waits** (`/admin`): one list, oldest first, each item
with what an admin needs to decide and its buttons.
- **Applications:** the board's name, its sysop (handle and DID), its
  note and rating. Approve, or reject with a reason.
- **Rooms waiting:** the board, the room's title and description, its
  exits and portals, and a link to look round it on the map (admins see
  rooms that aren't open). Approve or refuse.
- **Programs and types waiting:** the hash, the board that named it,
  its name, and its source check if there is one. Approve with a note,
  or leave waiting.
- **Open reports**, both kinds (abuse reports, and reports in the common
  space): what was reported and where, with what was said. Close with an
  outcome.

**Stage 2, boards and people** (`/admin/boards`, `/admin/people`):
- each board's state and connection;
- each board's permissions, read-only: rooms, art, live objects,
  sign-on;
- suspend and resume a board;
- blocks in force, with lifting them and adding one;
- hidden directory listings, hiding and unhiding;
- blocked art and accounts whose art is refused.

**Stage 3, the record** (`/admin/log`): the moderation log, latest first,
and the usage totals.

## 3. Steps

1. `admins.page` and `admins.freshHours` in `config.ts`; when a session
   was made, from `web_session.created_at` (it's already kept).
2. `admin_page.ts`: the pages, drawn from the same sources `hubctl`
   reads. In `site.ts`: the routes, the admin and freshness checks, and
   the actions, each calling the command's code. Tests: non-admins get a
   404; a stale session is sent to sign in again; a form from elsewhere
   is refused; each action does what its command does and is logged as
   `web:<DID>`.
3. The DMs' extra line.
4. Docs: `running_a_hub.md` and `hubctl.md` (which actions are on the
   page, and which stay SSH-only).
5. Deploy and walk through as the root admin and as an admin in the
   group: approve a room, close a report, block and lift, and suspend
   and resume test.

Stages 2 and 3 follow the same steps once stage 1 is in use.

## 4. Later

- **Access requests:** an object's owner asks, through their object, for
  a hub, board or room; one open request per object and area, with a
  cooldown, expiry and a cap per owner; the area's admins approve here.
- **Settings the hub writes itself** (who may add rooms or use sign-on):
  hub.json written by the hub, with a backup each time. That needs its own
  stage.
- **A sysop's page in the same form**, for the board's own rooms and
  reports, beside `/space/reports`.
