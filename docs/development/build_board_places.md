# Build: boards add rooms (places stage 2)

Status: planned 2026-12-02. The outline is [build_places.md](build_places.md)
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
   another board's rooms; portals between them wait for stage 3.
2. **Hosted by the hub, so up while the board is down.** The rooms are
   records the hub has read; they stay open while the board is offline,
   as its listing does. A record withdrawn closes its room; anyone in it
   is moved to the room's door, or, if that went too, to the place the
   door stood in, and told.
3. **The permission, at first in the settings.** `space.boardPlaces`
   names each board that may and how: `{ "test2": "free" }` or
   `"approve"` (each room waits for an admin); a board not named may not
   (`none`), and its records are read but not shown. As live objects'
   `owners` are now. Setting it at registration, and changing it from the
   admin page, come later (§4).
4. **Ids.** A board's room is the place `<board>.<id>` (its own id
   `[a-z0-9-]{1,24}`, as the hub's places), so two boards' rooms never
   clash, and the hub's own ids (which have no dot) never do either. Its
   chat room is `#b-<board>-<id>`, created when the room opens.
5. **Limits.** At most `space.boardPlaceMax` rooms a board (12), titles
   80 characters, descriptions 1000, ten exits a room. Rated as a
   listing is (the board's rating, and the room's own words checked as
   its listing's are), reportable, blockable by the admin as art is.
6. **Its owner.** A board's sysop is its rooms' owner: they may move
   people within them and block people from them, like a moderator
   there (moderation.ts), and are told of reports about them. Their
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

`door` on one room only, its way in: the name its door has in the hub's
place. `exits` only to the board's own room ids; each is joined back the
other way, as the hub's places are. Added to the boards' permission set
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
4. **Approving:** `hubctl world rooms` lists them, `approve` / `refuse`
   for a board on `approve`, `door <room> <place>` moves a door.
5. **The owner's powers**, and ratings, reports and blocks.
6. **Views:** nothing new for the map, chat page and door beyond
   showing whose a room is ("test2's"); the map's list of places groups
   a board's rooms under it.
7. **Walked through** on test2.

## 4. Later

- The permission at registration, and on the admin page.
- A board's own landmarks in its rooms (a fountain to stand by).
- Stage 3: portals, worlds a board runs, text-only worlds in a terminal.
