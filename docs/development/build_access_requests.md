# Build: access requests

Status: planned 2026-12-03; decisions accepted, and **stage 1 built** the
same day, deployed (`1cc185f`) and walked through on the public hub
(step 6 below). **Stage 2 built** 2026-12-05, deployed (`e0eb9ad`, schema
26) and walked through the same day (below). From the hub plan's open question "Access
requests, approved where they land", with its rules against floods (agreed
2026-12-02). Builds on the admin page (H27) and sets of people
(build_groups.md).

Today everything a board or an object gets on the hub is said in files or
commands: `hub.json` (which boards may add rooms, run live objects, use
sign-on, show art and models; which mobs a place lets in), and `hubctl`
(`compute board`, `world approve`). Nothing can **ask**. A sysop who wants
rooms writes to the hub's admin, who edits `hub.json` on the server and
restarts the hub; a mob that wants to visit a place simply can't.

This plan adds requests: a board, or an object's keeper, asks an area for
something; that area's admins see the request with what they need to
decide, and approve or decline it from a page. Approvals are kept as data,
with who gave them and when, and can be taken back. The files stay as
defaults.

## 1. Decisions

1. **Two kinds, in two stages.**
   - **Stage 1, a board asks the hub** for what `hub.json` grants a board
     today: rooms (with free or approve, and while offline), live objects,
     its own object types, sign-on, and art and models. The sysop asks
     from their board's page at the hub (`/bbs`); the hub's admins decide
     on the admin page. This is the one outside boards need first: it's
     how a new board gets going without the hub's admin editing files.
   - **Stage 2, an object asks a place:** a mob asks to visit or roam a
     place whose `mobs.visitors` keeps it out. Its keeper sends the
     request (the mob's program may suggest one, never send it). The
     place's admins decide: the hub's admins for the hub's places, the
     board's sysop for a board's rooms, on a new sysop page beside
     `/space/reports`.
2. **Approvals are data, over the files.** A grant is kept in the hub's
   database with what, for whom, who approved and when. What `hub.json`
   says still holds, as a default: the page shows a grant from the file as
   "set in hub.json" and can't take it back (that stays an edit). A grant
   from the page can be taken back from the page. No restart either way:
   the running hub reads both.
3. **Against floods** (as agreed):
   - only someone who may speak for the asker sends a request: a board's
     sysop for the board, a mob's keeper for the mob;
   - one open request per asker, per area, per thing asked: asking again
     while one is open changes nothing;
   - after a decline, that asker waits **7 days** before asking that area
     for that thing again, unless the area's admins invite it (a button on
     the declined request);
   - an unanswered request **lapses after 30 days**;
   - **at most 10 open requests** per owner across all they keep.
4. **Each request says what it is and why.** The asker picks what they
   want from a fixed list (no free-form permissions) and may add a note
   (up to 500 characters) for the admins. The admins see the board or
   object, its keeper, its rating and record, and the note; a decline may
   give a reason, which the asker sees.
5. **Telling the admins.** The hub's admins get the existing DMs (no
   links, as now): "a board asks for rooms", counted with the other things
   waiting. Sysops get no DMs in stage 2: their page shows a count, and
   the who panel in their rooms links to it, as reports do now.
6. **Logged.** Every request, decision, invitation and taking back goes
   in the moderation log, as `web:<DID>` or `hubctl:<login>`, and shows on
   the admin page's Log.
7. **Also in hubctl.** `hubctl requests` lists what's open;
   `hubctl requests approve|decline ID [--reason TEXT]` decides; `hubctl
   grants` lists grants from the page, and `hubctl grants revoke ID` takes
   one back. The page and the commands share the code, as elsewhere.

## 2. Stage 1: a board asks the hub

**What a board may ask for** (each matching a `hub.json` setting today):

| Ask | Grants | Same as in hub.json |
|---|---|---|
| Rooms | add rooms, each waiting for an admin | `space.boardPlaces.<bbs>.rooms: approve` |
| Rooms, open at once | rooms open without waiting | `rooms: free` |
| Rooms while offline | its rooms stay open while it's offline | `whileOffline: true` |
| Live objects | run live objects | `compute.owners` (or the board's `--objects on`) |
| Its own object types | name types, each waiting for an admin | `compute.boardTypes.<bbs>: approve` |
| Sign-on | the hub signs people in at it | `signOn.boards` |
| Art | its emblem, splash and art on the hub | `assets.boardArt` |

Models need art and the hub's own `assets.models.enabled`, so they come
with art.

**For the sysop, on `/bbs`:** each of their boards lists what it has
(and from where: the file, or approved on date), what it may ask for, and
any request open or declined (with the reason, and when it may ask again).
"Ask" opens a short form: what, and a note.

**For the hub's admins:** requests join "What waits" on the admin page:
the board, its sysop, its rating and listing, how long it has been on the
hub, what it asks, and the note. Approve, or decline with a reason. The
Boards view shows each board's grants, with "Take back" on those from the
page.

**Data:** `access_request` (id, kind, area, asker, owner DID, what, note,
asked, status open, approved, declined, lapsed or withdrawn, decided by
and when, reason, invited) and `access_grant` (area, subject, what, by,
when, taken back by and when). Registry schema bump, with a backup before.

**Where the hub reads grants:** beside each setting it reads today
(`ComputeGrants.objectsFor` and `boardTypes`, `BoardPlaces.setting`,
`SignOn.allows`, the art check): the file's answer, or a grant's.

## 3. Stage 2: an object asks a place

**What a mob may ask:** to visit a place (come in when its program walks
it there), or to roam it (make it one of its `roams`, where its record
allows). A grant covers that mob only, by its record (board and rkey),
and lasts until taken back or the mob is withdrawn.

**Who asks:** the mob's keeper, from its panel on the map ("Ask to visit
this place", shown where `visitors` keeps it out). The mob's program may
suggest a request (`ask` beside `go`); the keeper is shown the suggestion
and sends it or not.

**Who decides:** the place's admins. For the hub's places, the hub's
admins on the admin page. For a board's room, its sysop, on a new page,
`/space/requests`, with the same approve and decline, linked from their
rooms' who panel with a count.

**Where the hub reads grants:** `Mobs.takes`, beside `visitors`.

## 4. Steps

Stage 1:
1. The tables and `access.ts` (requests, grants, the flood rules, lapsing),
   with tests.
2. The reads: each setting's check takes grants too, with tests that a
   grant opens what the file would and taking it back shuts it.
3. `/bbs` for sysops, and the admin page (What waits; Boards), with tests.
4. `hubctl requests` and `grants`; the DMs; the log.
5. Docs: running_a_hub.md, hubctl.md, joining_a_hub.md (how a board
   asks).
6. Deploy (schema bump, database backed up first), and walk through:
   test2's sysop asks for sign-on as if new (after its file grant is
   moved out), an admin approves; a decline, the wait, and an invite.

Stage 2 follows once stage 1 is in use.

### As built (stage 1)

- `hub/control/src/access.ts`: requests and grants (registry schema 22,
  `access_request` and `access_grant`, each removed with its board), the
  flood rules, lapsing, and what each grant opens (`roomSettingOf`,
  `fileHas`). The running hub reads grants again every half minute and
  at once after its own changes; a change re-reads what it concerns
  (the board's rooms, art, models, objects).
- The checks: `BoardPlaces.setting`, `BoardArt.allowed` and
  `BoardModels.allowed`, `ComputeGrants.objectsFor` and `typesFor`
  (`hubctl compute board` still has the last word), `SignOn.allows`.
  The board modules now start whenever their feature is on, since a grant
  can come later; the stream follows rooms' records whenever the space is
  on.
- Sysops' asking is under "What your BBSes may do here" on `/bbs`
  (`/bbs/ask`, `/bbs/ask/withdraw`). Only what the hub has on is offered
  (rooms with the space, objects and types with compute, sign-on with
  `signOn.enabled`; art always). A sysop's note isn't put in the DMs.
- Asking again for something already granted in `hub.json` is refused;
  "rooms while offline" needs rooms, and types need live objects.
- Tests: `test/access.test.ts`.

### Walkthrough (2026-12-03, public hub)

test2 was taken out of `signOn.boards` in `hub.json`, so its sign-on
needed a request. Each of these did what it should:
- test2's sysop asked for sign-on from the hub on `/bbs`, with a note. The
  page showed it as asked, with Withdraw.
- An admin saw it under "Boards asking" on `/admin` and approved it. The
  sysop's page said "Yes … (approved …)", `hubctl show test2` said
  "allowed by this hub (granted on request)", and the AwakeMUD portal
  signed its members straight in again.
- The sysop asked for rooms that open at once; the admin declined with a
  reason. The sysop saw the reason and the date they could ask again
  (seven days on). "Let it ask again" on the Boards view lifted the wait.
- `hubctl requests --all` and `grants` showed both requests and the one
  grant, and the log has `access-ask`, `-approve`, `-decline` and
  `-invite`, each with the account that did it.

test2's sign-on now comes from the grant, not from `hub.json`.

### As built (stage 2)

- **Kept as stage 1's are,** in `access_request` and `access_grant`, with a
  `subject` column (registry schema 26): the mob's record key. A mob's
  request has kind `mob`, its board as `bbs`, the place as `area` and
  `visit` as what. `Access.askMob` takes it under the same rules against
  floods (one open per mob and place, the week after a decline, lapsing,
  ten open per sysop); `mobMay(place, bbs, rkey)` answers for the place's
  check; `grants()` stays boards' own and `mobGrants()` the mobs'.
- **The check:** `Mobs.takes` lets a mob in where the place's rule keeps it
  out if it has a grant there (`MobsDeps.granted`); the place's count and a
  shut room still hold. Taken back, the mob goes home at the next look.
- **Asking, on `/bbs`:** "Where your mobs may go", for each of the sysop's
  mobs, the places whose rule keeps it out (`Mobs.askable`): those its
  record names among its `roams`, and, for one that roams anywhere, those
  that turned it away in the last week (kept in memory). Each with **Ask
  to visit** and a note, then its state, as for boards' asks.
- **Deciding:** the hub's admins for the hub's places, on the admin page
  ("Boards and their mobs asking"), counted in the DMs; the board's sysop
  for its rooms, on `/space/requests` (let it visit, decline with a reason,
  take back, let it ask again), linked from the who panel with a count.
  `hubctl requests` and `grants` show and decide both.
- **Two departures from §3,** both simpler:
  - *Only "visit", no "roam".* Whether a mob may go to a place at all is
    its own record's `roams`, which its board writes; the place's side is
    one yes, whether its rule takes the mob, and a grant is that yes. A
    second kind would ask the same thing.
  - *Asked from the keeper's board page, not the map, and no `ask` for
    programs.* The places a mob was turned away from lately stand in for
    a program's suggestion: they're offered to its keeper on `/bbs`, which
    needs nothing new of programs or the map.
- Tests: `test/access_mobs.test.ts`.

### Walkthrough (stage 2, 2026-12-05, public hub)

For it, test2 was taken out of `space.ownMobsFrom` and the garden set to
take any mob, so test2's robot dog lived in the garden and the entryway
(its `roams`, the hub's default `own`) kept it out. Each of these did what
it should:
- test2's sysop saw the dog under "Where your mobs may go" on `/bbs`, with
  the entryway, and asked, with a note; it showed as asked, with Withdraw.
- An admin saw "The robot dog, test2's mob, asks to visit The Entryway"
  under "Boards and their mobs asking", with the note, and declined it
  with a reason. The sysop saw the reason and the date they could ask
  again; "Let it ask again" on the Boards view lifted the wait.
- Asked again and approved: the sysop's page said the dog may visit, and
  `hubctl grants` listed it.
- Called from the entryway, the dog came in, where before the grant the
  place turned it away. It moves on its own only when following its
  keeper, called, or wandering with nobody about, so it waited in the
  garden until called.

Not tried live: a mob asking into another board's room, decided by its
sysop on `/space/requests`, as only test2 has a mob.

## 5. Later

- Requests from people, not objects: to enter a room whose `enter` keeps
  them out (today they're told so, and pointed to the board's front door
  where the portal says `join`).
- Requests between boards (one board's mobs into another's rooms) need
  only stage 2 plus the room owner deciding.
- Grants with an end date, and grants to sets of people rather than one
  board or mob.
