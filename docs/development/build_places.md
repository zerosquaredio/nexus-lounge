# Places and the MUD view (hub plan H23)

Status: Stage 1 built, deployed (2026-11-29; the hub has an entryway, a garden, a cellar and `#trade`) and walked through (2026-11-30: talk, `/look`, `/who`, moving, `/me`, `#trade`); stages 2 and 3 outlined
Last updated: 2026-11-30

The hub's common space grows from one room into places joined by exits,
each with its own talk, as [One World at Every Level](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md)
§3, §4 and §9 step 2 plan: the world's text level is a MUD, and the map,
the BBS door and later 3D views all draw the same places. This document
records the decisions and specifies stage 1; stages 2 and 3 are outlined
so stage 1 doesn't close them off.

## 1. Decisions (2026-11-29)

1. **Who builds places: in stages.** Stage 1, the hub's admin, in the
   hub's settings. Stage 2, boards add rooms to a hub as records from
   their own accounts; stage 3, boards bring whole MUDs. A board may do so
   only with a permission the hub gives it (§5).
2. **Boards propose, the hub places.** A board's record describes a room
   and the door into it; only the hub decides where that door appears in
   the hub's own spaces. New doors and portals appear in the **entryway**,
   the hub's first place; the hub's admins can move them to other places.
3. **Each place is its own map:** its own floor, with exits to other
   places. Today's map becomes the entryway, with the hub's boards around
   it as now.
4. **Talk is by place, plus global channels.** `say` is heard only in the
   place you are in, as in most MUDs. Global channels (trading, finding
   people to team up with) can be joined from anywhere; the hub's admin
   chooses which exist. Today's chat room becomes the entryway's own.
5. **Where people stand.** Someone arriving stands by the exit they came
   in by (at the entrance when they first arrive). Anyone can move within
   a place by naming what to stand near (`approach Ana`, `approach the
   chessboard`): one way of moving, the same from text, voice or a map, so
   audio-only people move the same way. People are objects in the model,
   so moving someone else is possible, but only for the hub's moderators
   (later, also a place's owner), and the person moved is always told.

## 2. Stage 1: the model

### 2.1 Places in the settings

```json
"space": {
  "places": [
    { "id": "entry", "title": "The Entryway",
      "description": "A wide hall. Doors to the boards line the walls.",
      "room": "#space",
      "exits": [{ "name": "north", "to": "garden", "back": "south" }] },
    { "id": "garden", "title": "The Garden", "description": "…",
      "exits": [] }
  ],
  "channels": [{ "room": "#trade", "title": "Trading" }]
}
```

- `id`: `[a-z0-9-]{1,24}`. The first place is the entryway, where
  everyone first arrives and where the boards are.
- `room`: the place's chat room. Optional: `#p-<id>` if not given; the
  entryway's defaults to `space.chat.room` (`#space`), so today's room
  carries on as the entryway's.
- `exits`: a `name` (a word or two, `north`, `the gate`), the place it
  leads `to`, and optionally `back`, the name of the exit it adds the
  other way, so a pair is written once. Every `to` must exist; every place
  must be reachable from the entryway.
- `title` ≤ 60 characters, `description` ≤ 1000, ≤ 12 exits a place,
  ≤ 50 places.
- `channels`: global channels, each a `room` and a `title`; ≤ 10. A room
  name is used once, among places and channels both.
- With no `places`, the hub has one: the entryway, titled "The Lounge",
  with today's room. So a hub that changes nothing looks as it does now.

### 2.2 In the live model

The live model's planned `zone` entity (live_model.md) is a place:

| `type` | Fields |
|---|---|
| `zone` | `name` (its id), `title`, `description`, `owner` (null: the hub's own), `open` (true), `exits` (`[{ name, to }]`, `to` a zone id), `room` (its chat room), `entry` (true for the entryway) |
| `room` | `name`, `title`: a global channel (as today's room was, now without presence) |

- **Where someone is** is a new presence `source`, `world`: one item per
  person in the world, `place` the zone they are in, and a new field,
  `near`: what they stand by: `exit:<name>`, an entity id (a person, a
  leaf, an object), or null (the entrance). A person in the world is in
  exactly one zone.
- **Who is together** (`groups`): one group per zone, of those in it.
- Leaves (the boards) are in the entryway: they gain `zone` (the
  entryway's id). Live objects gain their `zone` the same way, as the
  live model already plans.
- The version stays 1: these are new types, fields and sources, which a
  version 1 viewer ignores.

### 2.3 Being in the world, and moving

- **Being in the world is being in its talk,** as being in the room is
  today: someone is in the world while they have the hub's chat open, on
  the web or through a door (only those who may talk: signed in, or
  confirmed at their BBS). Others can watch the map and the door, without
  standing anywhere.
- They arrive in the entryway, at its entrance. The hub remembers where
  someone was for 10 minutes after they leave, so a dropped connection
  puts them back where they were.
- **Moving** is a message on the live stream, from the web or from a
  door (doors may now send on it, for members who may talk):

  ```json
  { "$type": "nexus.cyberspace.dev.space.go", "exit": "north" }
  { "$type": "nexus.cyberspace.dev.space.approach", "near": "person:did:plc:…" }
  ```

  `go` takes an exit of the place they are in; `approach`, anything in
  that place (a person in it, a leaf or object in it, an exit, or null for
  the entrance). Anything else is refused with a `notice`, a new message
  to that viewer alone: `{ "$type": "….space.notice", "text": "There's no
  exit called west." }`.
- **Moving someone else:** the hub's moderators, from the command line
  (`hubctl space move WHO [PLACE] [--near WHAT]`), in stage 1. The person
  gets a notice saying who moved them and where.
- Arriving by an exit puts them `near` that place's exit back, if there
  is one, otherwise at the entrance. Leaving a place, or the world, clears
  `near` on whoever stood near them.
- **Rate:** the live stream's 20 messages a minute covers moving.

### 2.4 Talk

- The hub's chat proxy keeps each connection in the rooms it may be in:
  its place's room, and the global channels it joined. When someone
  moves, the hub itself parts them from the old place's room and joins
  them to the new one (the client sees the usual JOIN and PART, and the
  live model's change); a client can't join another place's room.
- Global channels: the client joins and leaves them (`JOIN #trade`,
  `PART #trade`), any of those the settings list.
- The hub's bot joins every place's room and every channel, and holds
  operator in each, before anyone is let in (as for today's room).
- `/me` (an IRC action) is an emote, in a place's room or a channel.
- **Moderation:** a block from "the chat room" becomes a block from talk:
  every place's room and every channel. Since being in the world is being
  in its talk, a talk block also keeps someone from standing in it (they
  can still watch, and still appear at their boards); a space block keeps
  them out of everything, as now. Mutes are unchanged. A report carries
  the recent lines of the rooms the reporter was in, each line with its
  room.

## 3. Stage 1: the views

### 3.1 The map (hub page)

- Draws one place at a time: the one the viewer is in, or, for a viewer
  not in the world, the entryway, with the other places to choose from.
  The entryway has the boards around it, as now.
- Exits are doors on the edge, each named; clicking one is `go` (for
  someone in the world) or shows that place (for a watcher).
- People stand near what they're near; clicking a person, leaf, object
  or exit, for someone in the world, is `approach`.
- A list of places, with how many are in each, beside it; the text list
  below the map says the same.

### 3.2 The chat page (hub page)

- Shows the talk of the viewer's place and of the channels they joined,
  each line with where it was said (the place's talk unmarked; a
  channel's with its name).
- Commands: plain text is `say`; `/me`, `/look` (the place's title,
  description, exits and who is there) and `/look NAME`, `/go EXIT` (or
  the exit's name alone, as `/north`), `/approach NAME`, `/who` (everyone
  in the world, by place), `/channels`, `/join #room`, `/leave #room`,
  and `#room text` to talk on a channel.

### 3.3 The door (fork, F24)

The door of F19 becomes the MUD view, with the same commands as the chat
page:
- Arriving prints the place's title and description, its exits and who
  is there; moving prints the new place the same way.
- The upper part lists the people in this place and where they stand
  (near whom), then the other places with how many are in each, and the
  boards.
- Lines say who arrives and leaves, by which exit ("Ana arrives from the
  south."), and who approaches whom ("Ana walks up to you.").
- Emotes are shown (`* Ana waves`) and can be sent (`/me waves`).

## 4. Stage 1: done when

Two people in different places don't hear each other, one walks to the
other's place, and they do; one of them in a terminal (H23's own test),
plus: someone on a global channel hears both; a moderator moves someone
and they're told; a hub with no `places` looks and works as before.

## 5. Stages 2 and 3, in outline

**Stage 2: boards add rooms.**
- A record type for a place (development name
  `nexus.cyberspace.dev.world.place`): title, description, the exits
  within the board's own places, and the door into them (its name and
  look). Added to the boards' permission set, so no board reconnects
  (AT Protocol review §2.1).
- **A permission per board**, set at registration and changeable by the
  hub's admins: `none` (the default), `approve` (each door waits for an
  admin or the admins' group), or `free`. An admin can change any board's
  later; changing it to `none` closes its doors.
- A board's door first appears in the entryway; admins move it to
  another of the hub's places (`hubctl world door …`, and on an admin
  page). A board's places are its own: it is their `owner`, and its
  sysop (later, those it names) can move people within them and block
  people from them, like a moderator there.
- Rated as a listing is; a place is reportable, and blocked as art is.

**Stage 3: boards bring whole MUDs.**
- A portal in a hub place that leads into a world the board runs itself:
  the compute spec's zones run on leaves (compute §4.4). The hub shows the
  portal and hands the person over; what happens inside is the board's,
  drawn by the same views when it speaks the live model.
- The same permission as stage 2, with its own level.

## 6. Open questions

- Descriptions of people (world.md §4: a short line on arrival, a longer
  one for `look`): where a person writes theirs, and their limits. Stage 1
  shows a name, their board or account, and where they stand.
- Whether a place's room should keep a short scrollback for people
  arriving, as MUD rooms don't but chat rooms often do.
- Positions in shared coordinates (world.md §3): stage 1 says only whom
  someone stands near, which every level can show; coordinates come with
  floor plans (building, §9 step 3).
