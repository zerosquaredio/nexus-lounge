# Build: boards add rooms (places stage 2)

Status: planned 2026-12-02, its decisions confirmed the same day; steps
1 to 4 and the views' part of 6 built the same day (fork `9bf6d925`); the
owner's powers and ratings (step 5) built the same day: the sysop sends
people out of the board's rooms and keeps them out from the who panel;
rooms show only where the board's rating may; reports in a room reach the
hub's admin with its lines, as any report; since the same day each
report keeps its place and board (schema 20), and the sysop reads those
in its rooms at `/space/reports`, with its rooms' lines and without who
reported. **Walked through
on test2 the same day** (step 7): its Reading Room and Workshop
published, waited, were looked round by an admin while hidden from
everyone else, approved with hubctl, and then shown to and entered by
a member. On the way, the hub gained a root admin and an admins group
(admins.root), as admins couldn't join the common space before. The outline is [build_places.md](build_places.md)
§5; this is how it is built. Stage 3 (whole worlds a board runs itself,
text-only ones opened in a terminal) comes after.

A board describes rooms in records from its own account; the hub, if the
board may, hosts them as places of its own: laid out, drawn by every view
(the map, the chat page, the door, later 3D), with talk, mobs and objects
as in the hub's own places. The board decides what its rooms are; the hub
decides whether they appear and where their door is.

## 1. Decisions

1. **A board's rooms are one area with one way in.** A board's door
   stands in one of the hub's places (the entryway, until an admin moves
   it); behind it, the board's rooms, joined by exits among themselves.
   An exit may lead only to another of the same board's rooms, or back
   out through its door. No board links into the hub's places or
   another board's rooms; portals between them wait for stage 3, and
   other doors straight into a board's rooms may come later. One door
   makes a plain start for a board newly connected.
2. **Hosted by the hub; up while the board is down if the hub says.**
   The rooms are records the hub has read, so it can keep them open
   while the board is offline, as its listing is; whether it does is
   the hub's choice, board by board (`whileOffline`, §1.3), and later
   part of what a board and hub agree on when it registers. Closed
   while offline, its door is shown shut. A record withdrawn closes its
   room; anyone in it is moved to the room's door, or, if that went
   too, to the place the door stood in, and told.
3. **The permission, at first in the settings.** `space.boardPlaces`
   names each board that may and how:
   `{ "test2": { "rooms": "approve", "whileOffline": true, "max": 12 } }`:
   `rooms` `free`, or `approve` (each room waits for an admin); a board
   not named may not (`none`), and its records are read but not shown.
   As live objects' `owners` are now. Setting it at registration, and
   changing it from the admin page, come later (§4). **A room waiting
   is open to the hub's admins alone,** so they can go in and look
   round before they approve it.
4. **Ids.** A board's room is the place `<board>.<id>` (its own id
   `[a-z0-9-]{1,24}`, as the hub's places), so two boards' rooms never
   clash, and the hub's own ids (which have no dot) never do either. Its
   chat room is `#b-<board>-<id>`, created when the room opens.
5. **Limits, the hub's to set.** At most `max` rooms a board
   (`space.boardPlaceLimits.rooms`, 12, unless the board's own entry
   says), titles of `title` characters (80), descriptions of
   `description` (1000), `exits` a room (10). Rated as a
   listing is (the board's rating, and the room's own words checked as
   its listing's are), reportable, blockable by the admin as art is.
6. **Its owner, under the hub's rules.** A board's sysop is its rooms'
   owner: they may send people out of them and keep people out of them
   for a time or for good (never the hub's admins), like a moderator
   there; later, be told of reports about them. The rooms stay subject to the hub's permissions: a room, or all
   of a board's, that breaks them is **suspended** by an admin (`hubctl
   world suspend`): closed to everyone but the hub's admins, its owner
   told, those inside moved out; or the board's permission is taken
   away (`none`), which closes them all. Their
   mobs may live there (`home`) without the admin naming the board in
   `space.ownMobsFrom`.
7. **Laid out as the hub's.** A room record may give its size and spots
   (`size`, `spots`), within the same limits; else the hub's default
   layout. The board's door, in the hub's place, is a door like any
   other: on a wall by its name, or where the admin puts it.

## 2. The record

`<nsidPrefix>.world.place`, one per room, its record key the room's id:

```json
{
  "$type": "nexus.cyberspace.dev.world.place",
  "title": "The Reading Room",
  "description": "Shelves of old disks, a terminal in the corner.",
  "size": [20, 14],
  "exits": [ { "name": "east", "to": "hall" } ],
  "door": { "name": "the reading room" },
  "createdAt": "2026-12-02T12:00:00.000Z"
}
```

`portals` (optional, up to 5): ways into the board's text worlds, each
`{ name, title, description }`, opening the board's terminal
([build_places.md](build_places.md) §5, stage 3). `enter` (optional): who may go in, up to 10 sets of people
([build_groups.md](build_groups.md)); its sysop and the hub's admins
always may. `door` on one room only, its way in: the name its door has in the hub's
place (the hub adds its way back, `out`). `exits` only to the board's own
room ids, one way each: a room lists its own, so the way back is the
other room's exit. The hub keeps only rooms reached from the way in. Added to the boards' permission set
(AT Protocol review §2.1), so publishing it needs no new login.

## 3. Steps

1. **The fork** publishes `world.place` records from its config
   (`atProto.publishing.places`), as its objects and assets are; the
   lexicon in the repository's lexicons.
2. **The hub reads them** (`board_places.ts`): from the boards
   `space.boardPlaces` names, linked to their accounts, as board_objects
   reads objects: checked, limited, withdrawn when gone.
3. **The world takes them:** `World` gains places that come and go (the
   hub's own stay fixed); doors in the hub's places; chat rooms created
   and closed with them; those inside moved out when one closes.
4. **Approving and suspending:** `hubctl world rooms` lists them;
   `approve`, `refuse`, `suspend`, `restore`; `door <board> <place>`
   moves a board's door. Kept in `data/board-places.json`.
5. **The owner's powers**, and ratings, reports and blocks.
6. **Views:** nothing new for the map, chat page and door beyond
   showing whose a room is ("test2's"); the map's list of places groups
   a board's rooms under it.
7. **Walked through** on test2.

## 4. Later

- The permission at registration, and on the admin page.
- A board's own landmarks in its rooms (a fountain to stand by).
- Stage 3: portals, worlds a board runs, text-only worlds in a terminal.
