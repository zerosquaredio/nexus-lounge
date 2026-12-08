# Facing

Which way people and mobs face, in the live model and every view that can
show it. From the owner (2026-12-08): people should be able to face each
other while talking, turn on the spot in 2D as in 3D, and strafe; mobs
face where they move by default, and their programs may turn them.

## What other worlds do

Facing is ordinary in social 3D: in VRChat, Second Life and Rec Room an
avatar turns as its person turns (in VR its head follows where they
look), and 2D spaces show which way a sprite faces. Text views (the door,
MUD clients) don't show it.

## As built (2026-12-08)

**The live model.** A standing's `facing` (degrees clockwise from north,
whole degrees) was set only from the way someone headed with keys. Now
every walk sets it (`World.facingFor`): walking up to someone or
something (a click on them, `approach`), one faces them once there;
otherwise the way one walked; coming in by a door, gate or portal, into
the room; standing still, as one faced, in the same place. This is the
same for people and mobs, since both walk through `standingAt` and
`standingOn`.

**Turning on the spot.** A new message, `space.face`, with `facing`
(degrees) or `toward` (someone or something here, or a door, gate or
portal), turns a person where they stand, as the same walk with a new
facing; rounded to one of 32 ways (`FaceSteps`, 11.25 degrees), at most
one every 100 ms per person as headings are, and within the moves a
second (`MaxMovesPerSecond`).

**Strafing.** `space.head` gains an optional `facing`: a view with a
forward of its own (the 3D view) sends it, so moving sideways or backing
up keeps one facing forward. Without it (the 2D map, whose keys are the
compass's), one faces the way one goes. *Changed the same day: keys never turn one (see "Go and use" below).*

**The views.**
- **3D:** one's own figure turns with the camera at once; others' and
  mobs' turn smoothly to the facing the hub gives; anything with none,
  the way it walks. The 3D view sends one's facing as one turns (only
  when it changes by a step) and with each heading. Q and R turn, as the
  arrows do.
- **2D map:** a small point at the edge of each person's and mob's
  marker shows the way they face. Q and R turn on the spot (and a
  controller's turn axis, its right stick by default), at about a third
  of a turn a second.
- **Controls:** `turnLeft` and `turnRight` among the keys, `turn` among
  a controller's axes; controls saved before them get their defaults.
- **Text:** the chat page's `/face NAME` or `/face north` (`/turn`
  too). The door and MUD clients don't show facing.

**Mobs.** Their program may ask `{ "face": <degrees> }` or
`{ "face": "<id>" }`, turning it where it stands until its next move;
its view gains its own `facing` and that of each person and mob here
([build_mobs.md](build_mobs.md) §3). The live stream's mob entities carry
`facing`.

**Lexicons** (vision repo, protocol drafts): `space.face`; `facing` on
`space.head` and on the object entity in `space.defs`.

Tests: the live stream's turning, strafing and approaching
(places_live), mobs' facing and their program's turning (mobs), arrivals
facing into the room (world, mobs), saved controls without the turn
keys (controls).

## Turning first, walking straight, and clicks (2026-12-08, later)

From the owner, after the first build:

- **Turn, then go.** A walk that sets off another way than one faces
  starts once one has turned, at 540 degrees a second (a third of a
  second to turn round): its `since` is that much later, and every view
  already holds a walker at its start until `since`.
- **Straight to the near side.** Walking up to someone or something,
  one stands at the nearest free spot on the straight way from where one
  was (`spotBy`'s `from`), not on the side toward the room's middle. Going
  round what's in the way (routing) is for later.
- **Clicks, the same in 2D and 3D** (*replaced the same day by "Go and use" below*): shift-click moves one to what one
  clicks (a spot, someone, a mob, a board, a door); a plain click opens or
  uses it (a mob's panel, a board, through a door), and on someone, who
  has nothing to open, turns one to face them. On a phone or with a pen
  (no shift to hold; the owner's idea), **holding the finger down** for
  450 ms moves, and a quick tap opens or faces; the floor, with nothing
  to open, walks on any tap. The long press's menu and text selection
  are turned off on the map and the 3D view. In 3D a plain click on the
  floor no longer walks.

## Go and use, after Minecraft (2026-12-08, the scheme now)

Tried on the owner's phone, shift-click and hold-to-move didn't work out:
the 3D view sent the camera's direction as one's facing at every turn and
stop, undoing what the hub set (a tap to face someone, or walking up to
them). The owner chose instead (the clicks above are replaced):

- **One faces where one looks.** In 3D the camera's direction is one's
  facing (as in Minecraft). When the hub turns one (walking up to
  someone, a door), the camera turns with it, at the hub's 540 degrees a
  second, sending nothing back meanwhile (`followFacing`).
- **Keys and the left stick move one without turning one:** in 3D
  relative to where one looks (A and D strafe), on the map by the
  compass. `space.head` without a `facing` keeps one's facing (before,
  it faced one the way one went). One turns by looking (dragging, the
  arrows in 3D), with Q and R, or the right stick (the map's `turn` axis).
- **A quick click or tap goes:** one turns to what it's on and walks
  there: a spot, someone, a mob, a board, a portal; a door or gate is
  walked to and gone through.
- **Using:** a click or finger held 450 ms (acted on when it lifts, so a
  board's window may open on a phone), a right-click, or Enter on what
  has focus, uses what it's on: a mob's panel, a board opened (and walked
  up to), a portal entered, a door gone through, someone faced. **E**, or
  a controller's use button, uses what one stands by (a door, gate or
  portal as before; now a board or a mob too).

## Open

- **Routing.** One walks in a straight line, through whatever stands
  between; going round people, objects and walls comes later.

- **Mobs' sight.** A mob's program is told everything in its room:
  each person, mob, object and thing, where it stands and which way it
  faces. Nothing limits that yet: no field of view, distance, walls or
  things hidden from it. How a mob "sees" (and whether it may know who is
  behind it) is to be designed, with what its program is told and how
  often.
- **Heads.** A figure turns whole; a head that turns before the body, or
  looks up and down, waits for looks with heads (and for VR).
- **The robot dog and cat** could turn toward whoever pets them; that's
  a new version of each program, approved again.

## Walkthrough

**2026-12-08, on the owner's phone** (hub `358510b`), in its browsers, on
the 2D map and in 3D: go and use working as above (a quick tap turns and
walks, through a door; a held finger opens a board or the dog's panel,
or faces someone; the 3D camera turning with one). Still to see: two
accounts facing each other from two browsers, and the keys and
right-click on a computer.
