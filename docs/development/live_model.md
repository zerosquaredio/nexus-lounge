# The live model, version 1 (draft)

The hub's live model of its common space (hub plan H16,
[vision](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/vision.md)
§8.3): who is there, where, and who is together, sent as a stream, never as
AT records. Views render it: the hub's map (H17), the BBS door (F19), and
later others. This is the first draft of the small core every hub serves.
Its messages are named `nexus.cyberspace.space.*` (the development
`nexus.cyberspace.dev.space.*` before 5 December 2026, and still on a hub
set to the draft names). They are no records, so no Lexicon is published
for them, and a hub names them after its own prefix: a view takes the name
from the snapshot's `$type`.

## Connecting

A WebSocket to `/space/live` on the hub's own address, from the hub's own
pages, with the person signed in. The hub accepts it only for someone the
join rule lets into the space, and closes it with code **4403** when that
stops being true (signed out, or no longer a member). A client shouldn't
reconnect after 4403.

A BBS can open the same stream for one of its members, to show the space
inside the BBS (its door): a WebSocket to `/api/bbs/live?bbs=<name>&did=<did>`
(or `&user=<name>` for a member with no AT account), with
`Authorization: Bearer <its tunnel token>` and no `Origin`. The hub accepts
it for a member the BBS reported, on a BBS that is up and shown on this hub,
who may join; `you` is how the model knows that member, which is their DID
only once they confirmed that BBS at the hub.

A browser may send one kind of message, saying which board the viewer has
opened from the hub's page (or `null` when they close it):

```json
{ "$type": "nexus.cyberspace.space.at", "place": "leaf:coolbbs" }
```

The hub shows them there (`source` `hub`, below) while their presence is
on, the board is online, and the connection stays open. It is the viewer's
own word about themselves. Anything else a client sends is ignored, and so
is more than 20 messages a minute.

## Messages

JSON text frames. Every message has `$type`, `version` (1) and `seq`, which
counts up across the hub's messages.

**Snapshot,** first, and only once per connection:

```json
{
  "$type": "nexus.cyberspace.space.snapshot",
  "version": 1,
  "seq": 12,
  "you": "person:did:plc:...",
  "entities": [],
  "presence": [],
  "groups": [],
  "links": []
}
```

`you` is the id of the viewer's own person. It is in `entities` only while
they are shown (not with their presence off, for example).

**Change,** whenever something changes:

```json
{
  "$type": "nexus.cyberspace.space.change",
  "version": 1,
  "seq": 13,
  "put": { "presence": [] },
  "remove": { "entities": ["person:..."] }
}
```

`put` holds whole items, new or replacing the item with the same `id`;
`remove` holds ids. Only collections that changed appear. Applying changes
in order to the snapshot gives the current state. A client that falls far
behind is disconnected, and a new connection starts with a fresh snapshot.

## The state

Four collections, each a list of items with an `id`. Unknown fields and
unknown types must be ignored, never treated as an error: the core only
grows within a version.

**entities**

| `type` | Fields | Notes |
|---|---|---|
| `person` | `label`, `did`, `kind`, `picture` | `kind`: `account` (signed in to the hub, or a BBS they confirmed), `via` (a BBS's word, unconfirmed: `label` is "name via bbs", `did` is null), `vouched` (a BBS member with no AT account: "name@bbs"). `picture` is their Bluesky profile picture as the hub serves it (`url` on the hub, `width`, `height`), for `account` people who haven't turned it off, or null (added 2026-11-26, a field a version 1 viewer may ignore). It may instead be a portrait a BBS offers for them (build_members_assets.md): for `via` and `vouched` people, the one their BBS claims; for `account` people, one they chose on `/me`. Then it also has `credit` ("portrait from coolbbs, by ana") and `description` (added 2026-12-06) |
| `leaf` | `name`, `title`, `url`, `online`, `terminal`, `emblem` | A BBS on this hub. `title` comes from its listing, if it has one; `online` is whether its tunnel is up; `terminal` is the hub's web terminal for it, or null; `emblem` is its small picture for the map (`url` on the hub, `width`, `height`, `label`), or null (added 2026-11-26, F21; a field a version 1 viewer may ignore) |
| `room` | `name`, `title` | The chat room, where the hub has no places; with places, a global channel (`title` its name), heard from anywhere, with nobody's presence in it |
| `zone` | `name`, `title`, `description`, `owner`, `open`, `exits`, `room`, `entry` | A place of the common space (hub plan H23, [build_places.md](build_places.md); [compute spec](compute.md) §4.4): `name` its id; `owner` the person or group holding it, or null for the hub's own; `open` false while its place is away; `exits` `[{ name, to }]`, `to` a zone id; `room` its chat room; `entry` true for the entryway, where people arrive and the boards are. Built 2026-11-29 (stage 1: the hub's own, always open). Since 2026-12-02 a board's room ([build_board_places.md](build_board_places.md)) has `owner` `leaf:<board>`, and `open` false while it waits for an admin, is suspended, or is shut while its board is offline; such a room, the doors into it, and who and what is in it are sent only to the hub's admins. A zone may have `portals` (since 2026-12-02, [build_places.md](build_places.md) §5 stage 3): `[{ name, title, description, board, terminal }]`, ways into a board's text worlds, `terminal` the board's web terminal or null while it is offline; someone stands by one as `portal:<name>`, laid out in `layout.spots` as doors are. *Planned:* each viewer sent only the objects, presence and signals of their own zone |
| `object` | (planned) `owner`, `title`, `kind`, `zone`, `position`, `look`, `values`, `updatedAt`, `stale`, `record` | A live object ([compute spec](compute.md) §1.1, §1.2): `owner` is a person or leaf id; `kind` its first shared value type (`weather`, `counter`, `status`, `gauge`, `price`, `chess`: [build_value_types.md](build_value_types.md) §2.1), whose values are `values`; `actions` what people may do with it, as its program's manifest declares them (name, label, args, who, confirm; [build_object_actions.md](build_object_actions.md) §2; added 2026-11-29); `kinds` all its types, first first, and `more` the other types' values, by type (§2.2; added 2026-11-28, fields a version 1 viewer may ignore); when its first type is its board's own, `kind` is that type's address and `boardType` says how to show it plainly, `{ name, version, category, fields: [{ name, label, unit? }], showsAs?, withdrawn }` ([build_board_types.md](build_board_types.md) §4; added 2026-11-29), and `boardTypes` the same for its other types that are its board's, by address; a shared type a board type shows as is in `kinds` and `more` as if the program set it (§8; added 2026-11-30); `zone` the zone it is in, or null for the common space; `look` how to draw it, `{ kind, credit }`: `kind` is `badge` or `grid` (a board drawn from its values, for a type that has one: chess; [build_object_actions.md](build_object_actions.md) §6.3; until 2026-11-29 the look was `{ badge: true, credit }`), and `credit` its data's credit; `values` its state, the settings its program sets (§5.2), checked against its record's declaration; `stale` once it has missed three updates; `record` its AT record's URI, for its page. Where its program runs is never sent. First built for the weather slice ([build_live_object_slice.md](build_live_object_slice.md)) |
| `feed` | (planned) | A live data feed from a leaf, such as the weather in a town: its type, place and current values ([compute spec](compute.md) §10). Not built yet. In the compute spec's one model of a live object (§1.1) this is an `object` whose values come from the world, so it may be carried as one |

*Planned too:* **live events** ([compute spec](compute.md) §11), such as a
market opening, which a place makes from the feeds it listens to: sent
once as their own message (`signal`, so as not to be confused with a
BBS's calendar events) to the people in that place, with their type, the
place and feed, the time and how long they stay news, never kept in the
state. A signal goes to one zone, or, for the hub's own global ones, to
everyone.

**presence:** `person`, `place` (a leaf, room or zone id), `since`, and
`source`: how the hub knows (`bbs`, the BBS's report; `hub`, a board opened
from the hub's page; `chat`, the room, where the hub has no places;
`world`, where they stand, with places). One item per person per place;
when a BBS and the hub's page both say so, the BBS's report is the one
shown. Someone in the world is in one zone, and their item has `near`:
what they stand by (`exit:<name>`, a person, leaf or object id), or null
for the place's entrance. Leaves and live objects carry `zone`: the
entryway's.

**Where exactly** (added 2026-12-01, [build_places.md](build_places.md)
§6): each zone has a `layout`, `{ size: { x, z }, spots }`: its size in
metres and where its doors (`exit:<name>`) and boards (`leaf:<name>`)
stand, each `{ x, y, z }`. The frame is Minecraft's: the origin in the
middle of the place, x east, z south, y up, a unit a metre. Someone in the
world's item also has `at` (where they stand), `from` (where they walked
from, within the place, since `since`, or null) and `speed` (metres a
second); a mob's entity has the same four. A view draws things where they
stand, scaled to fit, and animates a walk from where it last drew them;
it may move marks apart to draw them, never back to the hub. Since
2026-12-02 `at` is the truth: `near` is what is within 2 m of it, kept
until it is more than 3 m away (the hub's `space.nearBy` and
`nearUntil`).

**Physics, flights, things and gates** (added 2026-12-06,
[build_places_physics.md](build_places_physics.md)): every snapshot and
change carries `now`, the hub's clock, and a view works out where each
thing is from where it set off, when and how, as the hub does: a walk
from `from` to `at` from `since` at `speed` (with height, `y`), or a
**flight**, `flight` beside them: pieces `[{ t, kind, at, v }]`, from `t`
ms after `since`, each an `arc` (y falls by the zone's `g`), a `glide`
(slowing by its `damping`: p = at + v (1 - e^-ks) / k) or `rest`. A thing
that tumbles (space 1.61, the hub's `throwing.ts`) also has `line` pieces
(on at `v`), and each piece a `turn`, a quaternion `[x, y, z, w]` from
upright and facing south, going evenly to the next piece's by its end.
The thing's `turned` `{ mid, half, turn? }` says it's turned about its own
middle: `half` above its foot as it stands, `mid` above the spot it's at;
`turn` how it lies once it has landed. A view that doesn't know these
draws it upright. Each zone has `physics` `{ mode, g, bounce, bounces, damping, fly, level,
host, height }` (`gravity` or `weightless`; level 1 on the hub), and may
have `gates` `[{ name, title, wall, at, width, height, to, toGate }]`:
walk-through openings on its walls, joined to a gate of the zone `to`;
someone stands by one as `gate:<name>`. Someone's item may have `facing`,
degrees clockwise from north. A **thing** (the hub's own, a ball for now)
is an entity `{ id: "thing:<n>", type: "thing", zone, look, by, since,
from, at, flight }`, flying, then lying at `at` for a minute or until
picked up; a thing that goes through a gate is replaced by one in the far
zone as it crosses.

**groups:** `place`, `members` (person ids). Who is together: who is in
the room, or, with places, one group per zone.

**links:** `from`, `to`, `kind`. None yet; reserved for links between
people and things. (*Planned, 2026-11-27*) The **technical view** draws
them (world.md §2.2): `kind` `fetch` (an object and a site it reads,
`to` being the site's host name), `call` (an object and one it calls),
`feed` (a feed and the zone or object following it), `event` (an object
and the zone that takes its events). Links between objects, zones and
sites go to anyone who may see both ends; a link to a **person** (the
objects or agents they use) goes only to that person unless they make it
public.

## Moving, and what the hub says to a viewer (places)

A viewer who is in the world (in its chat: signed in on the hub's page, or
a door's member who confirmed their BBS) may move by sending:

```json
{ "$type": "nexus.cyberspace.space.go", "exit": "north" }
{ "$type": "nexus.cyberspace.space.approach", "near": "person:did:plc:…" }
{ "$type": "nexus.cyberspace.space.walk", "x": 6.5, "z": -3 }
{ "$type": "nexus.cyberspace.space.head", "x": 1, "y": 0, "z": -0.5, "run": false }
{ "$type": "nexus.cyberspace.space.stop" }
{ "$type": "nexus.cyberspace.space.jump" }
```

`head` (keys and controllers, since 2026-12-06) moves them that way, its
length up to 1 the share of walking speed, until a `stop`, another
`head`, or the place's bounds; rounded to 64 ways and quarter speeds, and
taken at most every 100 ms (the latest kept, so a stop is never lost); up
and down only where one may fly (`weightless`, or `fly`). Walking into a
door or a gate takes them through it. `jump` (optionally `x`, `y`, `z`, a
way) is an arc a metre up and down, or a push that drifts to a stop when
weightless; not while in the air. `go` takes a gate's name too.

`go` takes an exit of their place (its name, or the start of only one);
from away from it, they walk up to it first and go through once there
(since 2026-12-02: two moves, the walk and then the going).
`approach` takes something in their place, an exit (`exit:<name>`), or
null for the entrance. `walk` takes a spot in their place, metres from
its middle (x east, z south), kept inside its walls; they are by
whatever is within 2 m of it, if anything. Arriving by an exit, they
stand by the way back.

What the hub can't do is answered to that viewer alone:

```json
{ "$type": "nexus.cyberspace.space.notice", "version": 1, "seq": 14, "text": "There's no exit called west." }
```

and everyone who may see the person is told who moved, so views can say
"Ana arrives from the south" or "Ana walks up to you":

```json
{ "$type": "nexus.cyberspace.space.moved", "version": 1, "seq": 14,
  "person": "person:did:plc:…",
  "from": { "zone": "zone:entry", "near": null },
  "to": { "zone": "zone:garden", "near": "exit:south" },
  "exit": "north", "moderated": false }
```

`from` is null on arriving in the world, `to` on leaving it. Neither
message changes the state; the change follows as usual.

A **mob** (a live object that moves, [build_mobs.md](build_mobs.md);
added 2026-12-01) is an `object` entity with `zone` its own place, `near`
what it stands by, and `mob` its words, `{ short, long, home }`: `short`
its line in a room, `long` what looking at it says. Its moves are sent as
people's are, with `object` and `title` in place of `person`:

```json
{ "$type": "nexus.cyberspace.space.moved", "version": 1, "seq": 15,
  "object": "object:did:plc:…/dog", "title": "The robot dog",
  "from": { "zone": "zone:garden", "near": null },
  "to": { "zone": "zone:entry", "near": "exit:north" },
  "exit": "south", "moderated": false }
```

and its emotes as an action's line (`acted`, with `by` the mob itself),
to those standing in its place. A mob has three actions the hub gives
it, for its handlers (`who: "handlers"`): `home`, `go` (`place`) and
`reset`.

## Using objects

A viewer who may move may also use a live object's action, from
anywhere in the world (added 2026-11-29, [build_object_actions.md](build_object_actions.md) §3;
since 2026-12-01, only someone in the world, but for a mob's hub
commands, `home`, `go` and `reset`):

```json
{ "$type": "nexus.cyberspace.space.use", "object": "object:did:plc:…/visitors", "action": "add", "args": { "amount": 2 } }
```

The hub checks the object, its action, who may use it (`who`: anyone,
anyone in its place, anyone near it, or its owner, who always may), and
the arguments, then runs its program. What follows reaches everyone as
a change to the object's values; a refusal, the hub's or the program's,
is a `notice` to that viewer alone. An action whose declaration has a
line (`say`) is also said to each viewer standing in the object's place,
but those who muted whoever did it (added 2026-11-29, §6.4 there):

```json
{ "$type": "nexus.cyberspace.space.acted", "version": 1, "seq": 15,
  "object": "object:did:plc:…/chessboard", "by": "person:did:plc:…",
  "text": "@ana.example plays e2e4" }
```

The hub also holds each person, and the objects of each board, to so
many actions a minute (`compute.perPerson.actions`, 20, and
`compute.perOwner.actions`, 120); beyond that the answer is a `notice`.
An object may also change when nobody acts, as its program asked to be
run (a chessboard's clock running out); it arrives as any other change.

## Who appears

The same rules as presence (hub plan H14): only people whose own setting
is on, only from BBSes that are connected, reporting, and rated for this
hub, and a BBS's unconfirmed word about a DID is never tied to that DID.
Someone in the chat room appears there only with their hub presence on.
Someone the hub's admin blocked from the space is in nobody's state
(hub plan H18). The state differs between viewers only by whom each one
muted: those people are left out of that viewer's state, from the
snapshot on, and nobody else's. A viewer who mutes or unmutes someone gets
an ordinary change. A BBS's door has mutes only for members the hub knows
as themselves (they confirmed that BBS).

When the hub closes a stream with **4403**, its reason says why:
`blocked by the admin of <hub>` if the admin blocked them, otherwise
`access ended`. `seq` still counts up, but a viewer may see gaps in it.
