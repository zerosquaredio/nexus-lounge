# Resource Node Spec

Status: Draft (ideas, not yet built)
Last updated: 2026-12-05

A **resource node** is a leaf with no front end: a program that BBS
sysops, or anyone, can run on their own machine or server. It connects to
a hub through a tunnel, as a BBS does, and offers its owner, and whoever
the owner allows, three things:

- **storage:** files for the space, the owner's own or kept for other
  people, as a BBS keeps its members' files;
- **compute:** the backends of objects in the space, and programs those
  objects run, with controlled access to the internet;
- **agents:** AI agents working for their owner, privately or present in
  the space like a person.

It brings together ideas the
[vision](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/vision.md)
has in separate places: the "small companion program" that runs an
object's backend on its owner's computer and trust groups sharing
computation (§8.8), and agents (§8.5). It hosts assets the way a leaf does
([assets spec](assets.md) §4.3, §5).

## 1. Overview

- **A leaf with no front end.** The node connects through a tunnel of
  its own, with a registration and a token of its own (kind `node`, §3),
  and links to the hub with its own AT account, as a BBS does. It never
  shares a BBS's token: a break-in on the node must not take the board
  with it. It has no terminal, so the hub doesn't route terminal sessions
  to it or put it on the map as a board.
- **A program of its own,** not part of the BBS (§3). It can run beside a
  BBS on the same server, and the BBS configures it when it's there.
- **Every role is off until its owner turns it on,** and everything not
  allowed is denied (§4). The smallest useful setup serves only its
  owner.
- **What it holds stays on it.** The owner's sign-ins to other services,
  their folders and their agents' model keys never go to the hub, to
  objects or to agents. Only results do, and only where a rule allows.
- **The owner pays and answers for it.** It runs on their machine, uses
  their accounts, and they are responsible under the hub's terms for what
  it does, as a sysop is for their board.
- **It can also be given to everyone:** compute, storage and bandwidth
  offered to the hub's pool, counted and recognised with contributor
  awards ([compute spec](compute.md) §9), and live data feeds, such as a
  weather station, that show up in the world as objects (compute spec
  §10).

### 1.1 Headless and headed leaves

Every endpoint the hub reaches through a tunnel is a **leaf**, with a
type. Leaves come in two sorts:

- **Headless: a resource node.** It has no interface or logins of its
  own, and nobody visits it. The hub masters it, with its owner: what may
  reach its data, what runs on its compute, which agents it starts, all
  under the rules its owner sets (§4). It gets no directory slot and no
  place on the map; what it serves appears inside the hub's own views.
- **Headed: a BBS, a MUD, a game server, a world in 3D.** It runs on its
  owner's own hardware, as a program of its own, never on a node or as
  part of one (§6.3; [headed_leaves.md](headed_leaves.md)), has its own
  interface and, where it needs them, its own logins, reached through the
  hub as text (the web terminal, MUD clients), 2D (web pages) or 3D
  (places in the space). The hub treats every headed leaf as it treats a
  board: registered, its owner answering for it, a directory slot,
  portals, ratings, reports, suspension and bans.

A BBS is the first headed type and a node the first headless one; the
others come later. The hub's code tells them apart by the leaf's type,
and asks "is it headed?" wherever it shows leaves to people.

### 1.2 The deck and the terminal

(The owner's direction, 2026-12-05; the words settled 2026-12-06.)

- A **node** is the program, on real hardware or a virtual machine. In
  the space, it is the node as the world sees it.
- A **terminal** is any object in the space through which someone uses a
  node: its model and its interface. One node can have several terminals.
  A board might have one in its lobby and one in a back room, each
  showing different folders. A person can place one of their own node,
  in their home, say.
- A **deck** (cyberdeck, as in cyberpunk fiction) is a person's own
  terminal to their own node, carried, not placed. It goes with its
  owner's avatar, as the map's mark beside them does now. It is their
  way in to information outside the shared world (their files, accounts,
  feeds and cameras), and the device they use to read from and send to
  the world's places and objects. What it shows them (an article they
  opened, say) is on its own screen, seen by them alone unless they
  share it.
- **Everyone carries a deck by default,** with a node or without (the
  owner's decision, 2026-12-15). In the world's lore it is the device
  that lets them work the electronic things around them: devices,
  computers, terminals. Having one is the default, not a requirement:
  nothing is refused to someone without one, and each person may carry
  none. Those with hips (an avatar, a rigged
  figure) wear it at the right hip, flat like a tablet (the library's
  first "cyberdeck - hip worn"); others have one hovering by them, a
  sphere, cube or pyramid (the first "cyberdeck - hovering", else
  "deck"). Six to twelve of each, with lights, for people to choose
  from, are the aim. **In the library 2026-12-17:** eleven hovering (the Cyber Core first, the
  default) and nine hip-worn, all CC BY 4.0 and credited (prepared in
  `art-drafts/packs/cyberdecks`, from `deck-picks.md`); four hip ones with
  a screen of our own laid over theirs, live. The Wristmounted PC (Viya27)
  is prepared and waits for the forearm mount. **Each chooses theirs on `/me/deck`** (2026-12-15):
  one of the library's decks (a hip one hovers for a look without
  hips), none, or the default; kept as the profile's `deck_from`
  (schema 41) and sent with them as their person's `deck` (null for
  none), so everyone sees what they carry. The page is a stage over a
  strip: each deck's picture on the strip (its library icon), the one
  picked turning in 3D above with its words and credit, and "Carry this
  one"; without scripts each picture is a button that chooses it. Only
  the deck picked loads in 3D, so a phone isn't asked for them all.
  The page is a class (`chooser_page.ts` Chooser, with `web/chooser.js`)
  that the look someone wears is chosen on too (`/me/look`), and meant
  for a stage in the world later: a pedestal to step up to and flick
  through. A deck's lights (what glows on its model; a block,
  its colour) are steady at rest and blink while the wires ending at it
  carry something, faster the busier, and flash with each step a
  program takes for them on their node, as its wire pulses
  (`space_3d.js` deckGlow); for those who'd rather nothing moved, they
  only brighten a little as it works. Never what passes. Some decks
  are made for the forearm (a wrist-mounted computer): a forearm mount
  point is to come, one other models may use too. **A deck's screen is
  live** (2026-12-15): a deck whose model has a part named as a screen
  (as the rooms' screens are found) shows what its owner is doing, drawn
  in the view (`space_screens.js` DeckScreen): their name, the place
  they're in, how busy their wires are and how many end at them, with a
  trace of the last half minute, how hard a program works for them (and
  its steps a minute), the station they carry, and a log of what kind of
  thing moved (never what passes); "READY" with a cursor at rest. Drawn
  only while near enough to see, never at Debug; for those who'd rather
  nothing moved, still, drawn again only when it changes. A model's
  screen is made a part of its own with `looks/tools/split_screen.py`
  (the rectangle of its picture that's the display, stretched to fill
  it; "mirror" where the picture runs right to left): done for the
  Sci-fi Tablet, and to do for each hip deck picked for our own screen.

**Owner's rights come from who is signed in, not from the terminal.**
Owning a node means controlling the permissions it grants everyone else
(§4). A deck gives its owner that control because they own the node
behind it. A sysop standing at their board's terminal has the same
rights there. Everyone else gets what the node's rules allow, at any of
its terminals.

**A node acts in a room only through a terminal there** (the owner's
direction, 2026-12-06):
- **Nodes are virtual and unseen.** Nothing of a node is in any place
  until a terminal of it is.
- **Placing a terminal takes the room owner's permission,** as placing
  any object does. Once it's placed, its owner can connect it to
  objects in that room, and data runs both ways along those
  connections: the node drives the object, and the object's actions
  come back to the node.
- **Every data-driven object in a room is connected to a terminal,** and
  every terminal has a clear owner (several owners, later). So for
  anything in a room that moves or changes, one can always answer
  "whose is it, and what drives it?"
- **The hub has a terminal in every room where it runs anything:** live
  objects in its sandbox, a board's among them, and its own places'
  objects. Those connect to the hub's terminal, so the rule has no
  exceptions. An object's credit still names whoever published it; the
  terminal says who runs it.
- **Outside backends always come in through a node.** An object whose
  work runs anywhere but the hub (a board's server, a cloud server, a
  home lab) reaches the room through a node and one of its terminals.
  So every outside backend has an owner, and is under that node's
  permissions and limits. (This replaces the vision's separate "an
  endpoint the hub connects to", §8.8.)
- **Both ways, into the real world too.** A node can drive real devices
  from what happens in a room, and bring real ones into it. For example,
  the owner gives their node a USB LED light, puts a light switch object
  in a room and connects it to their terminal. Flipping the switch turns
  the real light on and off. A camera on the owner's computer pointed at
  the light can feed a picture frame on the wall beside the switch. See
  devices in §4.
- **Seen in the netmap (the debug view):** each terminal, its owner, and
  its connections to the room's objects, drawn as lines of data. In the
  ordinary view a terminal can be hidden. See the node interface below
  for what is drawn in its place.

**The node interface and node terminals** (the owner's direction,
2026-12-14; "terminal" alone is too common a word, so these two names):
- **Each room has one node interface:** an unseen sphere set halfway into
  the middle of a wall. Every node with anything in that room is merged
  into it. It is the end of every data connection in the room. It is
  drawn only when connections are shown, and has a plain built-in
  interface: using it opens one panel, grouped by node.
- **A node terminal** is a thing in the room, with its own model (a street
  terminal, say) and its own interface, either a panel that pops up or
  one usable on the model itself. It is wired to the node interface like
  any other object, and its owner chooses which of the nodes merged there
  it gives access to: one, some, or all (all as nodes come and go). One
  node: it is drawn in that node's colour; more: white.
- **Colours** (the owner's, 2026-12-14, from a cyberpunk palette): each
  node has a shade of its own, from its id, the same in every room, from
  Color Hex's Cyberpunk palette. The hub is its neon mint (#00ff9f);
  boards' nodes its cyan (#00b8ff), cobalt (#001eff, lightened to be
  seen) and violet (#bd00ff); people's its magenta (#d600ff) and an
  orange (#ff9f00, the palette has none); each lighter or darker by its
  id. Reds are kept for trouble, so no node is one. A
  shade is the quick read, not the name: pointing at a wire, or the
  tracer, names the node. A broken link is shown by its line (dashed or
  flickering, perhaps red), not by a node's colour.
- **A person's node** has its wires at the wall while they're away. While
  they're in the room, the wires run to their deck. They can choose to
  keep them at the wall.
- **Wires around furniture** (2026-12-15): a wire's run along the floor
  goes round what stands on the floor in its way (built things, and a
  board's room's furniture; not a rug), past their corners the shortest
  way (`web/floor_way.js`, tested on its own), laid again as models come
  or things move; straight where nothing's in the way, and straight as
  before where the only way round is far out of its way.
- **Showing connections:** a per-view switch, always on in Debug, and per
  thing by the tracer (build_building.md), which also works on a person
  or their deck. Traffic shows as a wire's thickness at Low detail, and
  as packets moving along it at Medium and High; never what passes.
- **Stations, and a radio to play them** (the owner's, 2026-12-14): a
  node offers radio stations among its sites, each naming the hub's
  places it's offered in, or "with me" (wherever its owner is: their
  deck). A place says which nodes may offer things there (`hubctl world
  offers`), and the hub's admin which stream sites browsers may play
  from (`space.streamHosts`, none by default). A radio is a plain
  player: it steps through every station on offer in its room, one for
  the whole room, anyone there choosing; with none on offer it's silent.
  It's wired to each node offering one, to its owner while their deck
  carries it, the wire of the station playing streaming. The node only
  says what's on and whether it's live; each listener's browser plays the
  stream straight from the station, after being told where it connects,
  never through the node or the hub. The hub has a node of its own
  (`nodes.hubNode`) for what its own places offer, the Workshop's.
- **Screens a node drives** (the owner's, 2026-12-15): a node offers a
  screen among its sites, as it offers stations, in the rooms it names
  that let it: a style the views draw (rain, for now) and words to show
  in it, listed or from one of its feeds. A built thing whose screen is
  `node` shows the screen a node offers in its room and is wired to that
  node. Each viewer draws it; the node says what.
- **A screen's program runs on its node** (2026-12-15; compute on nodes,
  first slice): a screen may name a WebAssembly program in one of the
  node's folders. The node runs it as the hub runs live objects' programs
  (a copy of the hub's runner: metered with fuel, a worker each step,
  reaching nothing but its input), keeps its state, and passes its values
  on as they change: the hub asks `watchScreens?since=N` and is answered
  as soon as something is newer, through the tunnel it already has. The
  first, programs/screen, chooses which word everyone sees and counts
  primes, its status line. How hard it works (its steps a minute, the
  share of its fuel each used) makes its wire pulse: a flash each step,
  brighter as it works harder, a steady glow at Debug and Low; packets
  still say the traffic, never what passes or what it computes.
- **A screen runs only while someone is in its room** (2026-12-20, node
  1.5): each ask names the screens in rooms someone is in
  (`watchScreens?watched=a,b`; empty, none), and the node pauses the
  others at their next step, starting one again at once when it's named.
  Someone coming or going, the hub asks at once with the new list. A hub
  that names none (older) has them all run; one that stops asking for two
  minutes has them all pause.
- **Its owner adds files from the hub's page** (2026-12-25, node 1.7; hub
  plan H55): into folders its owner marked on the node (`uploads`), only
  kinds the world uses, by `receiveFile` with `into`, answered once kept.
- **A node says what each file is** (2026-12-25, node 1.8; hub plan H55):
  `about` on a listed file, its title, maker, licence, triangles, movements
  and tags, worked out on the node (`about.ts`). The hub cleans it
  (`node_about.ts`). Its owner sees all of it; whoever else may see the
  file sees its credit and description, never its tags (2026-12-26).
- **Its owner corrects that from the hub's page** (2026-12-25, node 1.9):
  `describeFile` and `hideTag`, from the hub alone and in its owner's name,
  kept on the node (`corrections.ts`) over what it works out.
- **Its owner arranges its files from the hub's page** (2026-12-25, node
  1.10): `arrangeFiles` moves, renames, deletes to a bin on the node and
  puts back, in folders marked `manage` on the node (`manage.ts`); never
  replacing, and never emptying the bin. A model's picture goes with it, and
  `tagFiles` tags many files or whole folders at once (node 1.11).
- **A node describes its files and folders** (2026-12-26, node 1.12; hub
  plan H55): each folder's `CREDITS.md` is read for what's in it, of any
  kind: a `Description` column for a file, a paragraph beginning
  `Description:` for the folder. What its owner writes on the page
  (`describeFile`'s `description`) wins over it. The list says `describes`
  and names `folders`; a hub offers the box only to a node that does.
- **Whoever may see a file sees whose it is** (2026-12-26, the hub alone,
  `saidOfFile`): its credit in a line and its description, on its own page,
  in Models on nodes, a node terminal's drives and a deck's shared files;
  the credit in the text views. A folder's words go with the files in it
  someone may see, never by themselves.
- **A credit has all CC BY asks for** (2026-12-26, node 1.13): `source` (the
  work's link in `CREDITS.md`, or the model's own), `licenceUrl` (the link
  given with the licence that counts, or Creative Commons' page where its
  version is given; never another licence's) and `changes`, https links alone,
  checked by the node and again by the hub. Its owner may say the source and
  changes on the page (the list's `credits`). A file made from several works
  has each, by name with its link, in `sources` (node 1.14).
- **A node says when its list changes** (2026-12-21, node 1.6; the
  owner's: no flood of notices): the hub holds a question open with each
  connected node (`watchFiles?since=N`, node_file_watch.ts), as it does
  for screens, so the node needs no way in to the hub. The node watches
  its folders (the system's notices, all below each), gathers a burst
  until it has been quiet 5 s (30 s at most after it began) and looks
  once; the whole list's fingerprint, its sites' pictures and Dropbox's
  files with it, is checked every 2 s, and seq goes up only when it
  differs. The hub reads the list again at once, but never sooner than
  10 s after its last reading (`ListGapMs`), and a node answering "no
  change" at once is asked again only after a second. An older node
  (501) keeps the 3-minute reading and is asked again in 15 minutes. The
  viewer says a file not there (404) may have changed since the page was
  opened, and to reload. Tried end to end: 50 files copied in over 1.5 s,
  one look by the node and one reading by the hub.
- **A node's own tracks** (the owner's, 2026-12-14): a station can also be
  a playlist of the node's own audio files, shared with the rooms it's
  offered in (and offered for download, with their credits). The hub
  keeps the room in step (which track, how far in) and serves each
  listener the hub's copy, so then **the hub distributes it**, in law and
  in bandwidth (about 43 MB a listener-hour at 96 kbps Opus, each track
  kept by the browser by its hash). Outside stations stay as they are:
  the hub carries only what's on, never the audio. Live audio relayed
  through a node's tunnel isn't allowed.
- **Who may share audio from their node** (the owner's, 2026-12-14): not a
  curator checking every track, which wouldn't scale. The admin chooses,
  as for builders' uploads: **off**; **trusted** (the default): nodes an
  admin trusted once share wherever they're let in, others only in their
  owner's own rooms and to those they invite; or **open**: everyone, with
  reports. In every mode: each track's licence declared from a list (CC0,
  CC BY, CC BY-SA, the owner's own work) with its credit and the terms
  agreed to; limits on size, length and what a node may share and the
  hub send for it; a report hides a track at once until looked at, and a
  block by its hash keeps it out everywhere (a takedown process with a
  named contact, abuse@). An audio fingerprint check flagging commercial
  songs could come later, opt-in, as an outside service. Until this is
  built, only the hub's own node shares audio.
- **How many radios are heard** (the owner's, 2026-12-14): each person
  hears at most the nearest one or two playing radios, fading with
  distance, so what each is sent stays one or two tracks however many
  are on; and a room's owners set how many may play at once (two by
  default), one more refused while that many play.
- **Using a node terminal** (the owner's, 2026-12-21; to build): a
  **default view the hub draws, which a terminal may override** with its
  own programmed interface later (the layers below; the trusted parts
  stay the hub's either way). The default has three parts:
  - **Files:** what each of its nodes shares with the one using it,
    browsed as a file browser, by each node's own rules.
  - **Connected:** a status page of every object and mob in the room
    wired through its nodes: what each is, which node drives it, whether
    it's working, how busy its wire has been.
  - **Permissions, from the room's side:** what each node may do and
    offer in this room, and what the people here may see and use
    through it, in one place.
  **Anyone may use a terminal** (the owner's, 2026-12-21); what they see
  depends on each node's permissions for them. Proposed, waiting for the
  owner: several nodes in one terminal shown as drives (each node a top
  level in its colour), with a combined view by kind as an option, each
  item keeping its node's colour and name; rules always those of the
  node holding the item, never merged; a panel first, drawn on the
  terminal's screen in 3D later.
  **Steps** (proposed):
  1. **Built 2026-12-21** (`node_terminals.ts`, `/node/terminal.json`;
     each drive's files as folders to open). **The interface window**
     (the owner's, 2026-12-21): a terminal's interface opens in a large
     window under the view (over it in full screen), in tabs: Files (E, a
     click), and its status (F, a right-click): Storage (each drive
     connected since when, the files one may open and their size),
     Computation (what its nodes drive here, each wire's busyness, a
     program working), Permissions (to come) and Settings (its own panel,
     lent to the tab). The window is the page's, for anything with an
     interface (decks, the node interface and programmed interfaces
     later). E finds a terminal within reach itself, as the hub's "by"
     counts no built things. **The hub's library as a drive** (the
     owner's, 2026-12-21): a terminal opening the hub's node shows the
     library beside it, in folders from one gallery tree (a heading's
     `level`, from the files included, makes folders within folders),
     empty ones not shown; copying from it to a node later. Files: using a node terminal (E, a click, or `use` in a door) opens
     its panel, each of its nodes a drive, listing what that node shares
     with the one using it (their own nodes' files too); open a model or
     picture, copy one to their own node, as `/me/models` and `/copy` do.
     The same as words for doors, the text form of `/files` for one
     terminal.
  2. Status, in two pages of one layout (the owner's, 2026-12-21), the
     node's two resources: **Storage**, a row a drive (its node): how
     long connected, how many files, their total size, uploads and
     downloads, permissions, limits; and **Computation**, a row an object
     or mob wired through its nodes: where it runs (the hub or a node),
     computation time, how long connected, data moved, permissions,
     limits. Proposed: amounts only, never what passed or who fetched
     what (as the wires); figures since connected and for the last hour
     and day; a limit shown with how near it is; a row's health (working,
     slow, stopped, refused, with the last error); permissions linking to
     the room's Permissions page. Needs new metering: bytes through each
     node's tunnel, a program's run time on the hub (and reported by a
     node for what runs there), an object's data in and out.
  3. Permissions, from the room's side: each node's offers here (`world
     offers`), what it shares with the people here (anyone, named people),
     and the room owners' choices, changed on the page where the
     admin-on-the-web rule allows.
  4. The combined view by kind.
  Later: a terminal's own programmed interface over the default (with
  compute on nodes), the default drawn on its screen in 3D, challenges.
- **In words, for the text views** (the owner's, 2026-12-14; to come):
  someone on a MUD-level door uses the node interface as a command, the
  same panel as words: the nodes merged into the room, what each drives
  here and how busy it is, and a node terminal's own interface where it
  has a text one.
- **Debug as wireframes** (the owner's wish, 2026-12-14; to come): every
  thing at Debug drawn as a wireframe of its low model, in place of the
  boxes and plain shapes, tuned so things stay easy to tell apart and the
  wires stay readable over them.

**Terminals and nodes are many to many** (the owner's direction,
2026-12-06; the details later):
- **A deck can control several nodes** its owner has on different
  machines, a home computer and a server, say.
- **A terminal can give access to several nodes at once,** perhaps
  merged into one view. How a merged view shows where each file lives,
  and whose rules apply to it, is to be worked out.
- **Several nodes can run on one computer,** each as its own program
  under its own system account (§3), with its own owner, token and
  tunnel, and its own terminal for that owner.

A **headed leaf's node** (a board's, above all) has terminals fixed in
the leaf's places, used there by its members and whoever else its rules
let in. Its owner chooses whether to register it to the leaf or to
themselves (§2). A board's node is likely to live on the board's own
server, so it can serve the board's members in ways the board chooses.
For storage, it might give each member a folder of their own
(per-person storage, §5.1), for their own files or for things they
offer for sale (§5.4). All of those folders can be reached from the
world through the board's terminals, under the node's rules.

Nodes are all the same program with the same rules, for people and
boards alike; only their owner and their look differ. What they look like is the space's theme
([assets spec](assets.md); vision §7.3): a deck and a terminal by
default, in the cyberpunk style the space starts with, and whatever a
space of another style makes them, a scrying mirror or a library's desk.
The code keeps calling both a node.

A deck meets another deck, or a terminal, the same way: by browsing what
it is open to and sending what its owner chooses (§5.5).

**Making one's own,** in three layers kept apart:
- **Its model,** what it looks like: an asset like an avatar, chosen or
  made by its owner, within the avatar budgets (vision §7.4) and the
  space's theme. With members' assets and looks (hub plan H22).
- **Its interface,** what someone using it sees: an object's interface
  and backend (vision §8.8), programmed in WebAssembly in a sandbox
  ([world.md](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md)
  §9). A deck's green-screen file browser, a board's terminal drawn as
  its BBS's menus. With compute (§9, step 4). **A custom interface never
  draws the trusted parts:** an offer to take or refuse (§5.5), anything
  about permissions, and every sign-in are drawn by the hub's own
  interface, outside it, so no terminal can fake an "accept" or a sign-in
  box.
- **Challenges,** hacking as a game: a terminal or deck can put a folder
  behind a puzzle, its ICE to get past. A challenge is a **condition on an
  allow rule** (§4), "read, for whoever solves this", **checked by the
  node's backend**, never in the visitor's browser, where reading the
  page's code would get round it. It is a game on top of the rules, not
  the security: blocks, bans and deny lists are weighed first, and a
  challenge opens only what its owner put behind it. The hacking is
  simulated: the puzzle and its theme, never real access to any system.
  The owner, and anyone a rule already allows, go straight in. A board
  can make a game of its terminals, files and clues as prizes (vision
  §9).

## 2. Identity and linking

(The owner's direction, 2026-12-06.) **Every node is registered to an AT
account the hub already knows:** a person's account in the space, or a
board (or other leaf) registered with the hub. The hub registers no node
for an account that is neither. **Once registered, a node doesn't
depend on its owner being signed in.** It stays reachable while they are
signed out, for as long as its owner, a person or a board, keeps it
open under its rules (§4). It stops being reachable only when it goes
offline, and if it stays offline long enough it **lapses** (§8).

- **The node has its own AT account,** so anything it does is traceable
  to it and visibly not done by a person. Each agent can have one too
  (§7.1).
- **Serving only its owner needs no public record.** The owner registers
  the node with the hub while signed in, as a sysop registers a board, and
  the hub keeps the link privately.
- **Offering anything to others is public.** The node publishes a listing
  of kind `node`, naming its owner. The owner publishes a record naming the
  node. The link counts only when both records exist, as with a board
  linking to a hub. The owner cuts the node off by deleting their record.
- **A leaf's node: registered to the leaf or to its sysop, the sysop's
  choice.** Either way the sysop registers it, answers for it and has
  the owner's rights over it.
  - **Registered to the leaf,** its owner is the leaf's DID (vision
    §6.1). Its files and rules belong to the board and go with it if the
    board changes hands, as the board's gallery does. The board's
    members are a group it has from the start (`members`, §4).
  - **Registered to the sysop,** it is that person's node linked to their
    board (§5.3), and it stays theirs if they leave the board. The
    board's members are still a group they can allow, because the hub
    knows they are its sysop (`members:<leaf>`, §4), but they add it
    themselves.
- **Leaving out the owner's real location.** The records link two
  accounts, never an address; the hub knows the node's IP address, as it
  knows a board's, and keeps it to itself.

## 3. Running it

- **A separate program, not part of the BBS.** The node holds
  credentials, files and connections to the internet. A crash or a break-in
  shouldn't take the BBS with it. It runs as its own system user, with
  access only to the folders it's given.
- **One codebase for Windows, Linux and Mac:** Node.js and TypeScript, as
  the hub's control plane already is (ENiGMA½ is Node.js too), packaged
  as a single executable. Programs people run on it are WebAssembly (§6),
  which behaves the same everywhere.
- **Beside a BBS:** the node offers a settings API on the machine's own
  loopback address, guarded by a token in a file only the BBS's user can
  read. ENiGMA½ finds it there and adds a sysop screen for it. Without a
  node, the screen isn't shown (development plan F22).
- **On its own:** the owner configures it through a page it serves on
  loopback only, opened in their browser, and through its config file.
- **That page and the settings API are guarded like a site,** because any
  web page the owner visits, and any other user of the machine, can reach
  a loopback port: a token for every request (given to the browser once,
  from a link the node prints), requests refused unless their `Host` is
  the loopback address and their `Origin` the page's own (which stops DNS
  rebinding and forms posted from other sites), and nothing changed by a
  `GET`.
- **Toward the hub:** a tunnel (frp) of the same kind as a board's, with
  the node's own token, registered with kind `node`. The node opens no
  port to the internet: what people reach of it (their own drive's pages,
  §5.1) reaches it through the hub's tunnel, as a board's sign-in pages
  do, and only the paths the hub allows a node.

### 3.1 The hub sets the interfaces, not the program

(The owner's direction, 2026-12-06.) The hub defines two things, and
only those:
- **The terminal's side:** what a terminal is in a room, and the format
  of the data between objects and terminals.
- **The node's side:** the API a node uses to talk to the hub (its
  registration, tunnel, listings, files and the data it sends to and
  from its terminals).

It doesn't control node programs. The program this spec describes is
the reference node, one way to meet those interfaces. Anyone can write
their own, connected to whatever devices and services they have on
their computer or their network, as long as what it sends the hub meets
the hub's formats. This is how boards already work: the ENiGMA½ fork is
one board program, and a MUD or any other leaf that speaks the hub's
protocol is equally welcome.

What follows from that:
- **The interfaces are versioned and published, as the live model is**
  (vision §8.3: a versioned core, named extensions and a manifest):
  - **A core every hub serves,** defined by the framework, with Lexicon
    schemas under the framework's names (vision §2.2). Within a major
    version the core only grows. Old fields keep their meaning, and
    unknown fields are ignored, never an error, so an older node keeps
    working on a newer hub.
  - **A hub's own additions are named extensions** under its admin's
    own names (`org.somehub.…`), so hubs can add functionality without
    breaking anyone's node. A node that doesn't know an extension just
    doesn't use it. Extensions that catch on become core.
  - **Each hub publishes a manifest:** the core versions it speaks, its
    extensions, and where each one's schema and documentation are. It
    is a public page anyone can read (a well-known address on the hub,
    and in the hub's offer record, vision §4.1), and the schemas are
    lexicons that AT can resolve, so a person writing a node can find
    exactly what a given hub expects.
  - **A node says which versions it speaks** when it connects, and the
    hub answers with the version they'll use, the highest both know. A
    hub keeps an older major version working for a stated time after a
    new one, and says so in its manifest, so node programs have time to
    catch up. A node it can't serve is refused with the reason and a link
    to the manifest, never left half-working.
  - **The hub refuses what doesn't meet the version in use.**
- **The hub trusts no node to enforce the hub's rules.** A node's own
  permissions (§4) guard its owner's things, and a node that ignores
  them harms only its owner. But the hub's bans and blocks, a leaf's
  blocks for a leaf's node, size and rate limits, and checks on files
  and assets are applied by the hub, at its side of the interface,
  whatever program is on the other end.
- **The trusted parts stay the hub's** (§1.2): offers, permission
  prompts and sign-ins are drawn by the hub's own interface, never by a
  node.

## 4. Permissions

The node works like a firewall: a list of rules, each allowing **who**
may do **what** with **which** resource. Anything no rule allows is
refused. A block list of people overrides every rule. How people see and
set these, as sentences with presets, is [settings_ui.md](settings_ui.md).

| Part | Is one of |
|---|---|
| Who | `owner`; a person by DID; a group the owner keeps; `members`, a leaf's members, for a node registered to the leaf (vision §6.4); `members:<leaf>`, the members of a leaf the owner is sysop of; an agent; a headed leaf the owner linked to the node (`leaf:<name>`, §5.3); `room` (whoever is present where the thing is shown); `anyone` |
| Resource | a site; an account (a sign-in held on the node, §5.2); a folder; a workspace; a drive; compute; an agent; a device (a light, a camera, a sensor attached to the node's machine) |
| Action | `read`, `write`, `fetch` (from a site), `send` (mail or messages), `run`, `show` (display in the space, for now), `publish` (into the space as an asset others can use), `control` (a device) |

**Devices** (the owner's direction, 2026-12-06) touch the real world, so
they are stricter than the rest:
- **The owner adds each device by hand,** one at a time. A node never
  finds devices and offers them on its own.
- **`control` is the owner's alone until the owner explicitly allows
  more.** They can allow named people, a group, or `room`, anyone
  present where the object is: "anyone in this room can flip the light
  switch". A rule for others comes with a default limit on how often
  (so nobody can flicker the light many times a second), which the owner
  can change, and can also have hours and an expiry. A challenge (§1.2)
  can never open a device.
- **The node decides, not the object.** The light switch in the room only
  asks. The node checks its rules and the device's limits each time, and
  logs every use.
- **When the connection drops,** the device goes to a safe state the
  owner chose (off, or left as it is), never whatever the room said last.
- **Input devices** (a camera, a microphone, a sensor) are `read` and
  `show`, like any feed: shown to the owner alone unless a rule says
  otherwise, and with the consent rule of vision §8.8 for anything that
  films or records a person.

**One permission model for all of it** (the owner's direction,
2026-12-06): input and output devices are governed by the same allow
lists, deny lists and groups as everything else on the node. Nothing
about devices needs a permission system of its own. The points above
are defaults and safeguards within that model.

Each rule can carry limits: how often, how much, which hours, and when it
expires. Every use is logged on the node, where the owner can see it,
kept for 3 months by default, as the hub's logs are.

```jsonc
{
  "rules": [
    // the owner's Twitch, shown only to the owner
    { "who": "owner", "resource": "account:twitch", "do": ["read", "show"] },
    // two friends may use the art drive and see deliverables
    { "who": ["did:plc:ana…", "did:plc:ben…"], "resource": "drive:art", "do": ["read"] },
    // the agent may read one folder and fetch from two sites
    { "who": "agent:remixer", "resource": "folder:D:/Art/Inbox", "do": ["read"] },
    { "who": "agent:remixer", "resource": "site:*.wikimedia.org", "do": ["fetch"],
      "limit": { "perHour": 60 } },
    // its deliverables go into the space only after the owner approves each one
    { "who": "agent:remixer", "resource": "drive:art", "do": ["publish"],
      "confirm": "owner" }
  ]
}
```

**The order rules are weighed in,** whoever owns the node:
1. The hub's bans and blocks, and the leaf's blocks, for a leaf's node:
   nobody they shut out gets in, whatever a rule says. The hub applies
   these itself, before anything reaches the node (§3.1).
2. The node's own **deny list** (its block list): it always wins over an
   allow.
3. The rules that allow, each for its resource. Every node starts with
   `owner` alone, a board's as well as a person's. For a board's node,
   "let this board's members in" is offered as the first step, one
   click, since nearly every sysop will want it. Allow lists (named
   people, groups, other leaves' members) and deny lists are added on
   top.

So an allow list can never let in someone the leaf or the hub has shut
out. Rules are per resource, a folder or drive at the finest, not per
node: one terminal can have a public folder, a members' folder and a
staff folder, and a deck a friends' folder and a private one. (A node's
file list already says, of each file, whom it is for.)

`show` and `publish` are different on purpose. Showing puts something on
a screen in the space for as long as it's shown, to the owner alone
unless a rule says otherwise. Publishing makes it an asset others can
use, copy or remix, under the assets spec's permissions (§7 there).

## 5. Storage

### 5.1 Folders, workspaces and drives

- **Folders** are places on the owner's machine they let the node use.
  They're read-only unless a rule allows writing. Every path is checked
  after links are followed, so nothing outside the folder can be reached,
  and hidden and system files are left out.
- **Workspaces** belong to agents (§7.2): private working folders,
  normally visible only to their owner. An owner can share a whole
  workspace with a rule, though most won't.
- **Drives** are where finished things go: deliverables, and assets the
  owner offers. A drive can be private, shared with named people or a
  group, or public.
- **Per-person storage:** a node can keep files for other people, as a
  BBS does for its members, each person with their own drive and a quota.
  People sign in to the node with Bluesky through the hub, as they sign in
  to a board on the web.

### 5.2 Into the space

Files go to the hub as a leaf's do ([assets spec](assets.md) §4.3, §5).
They're named by their SHA-256 and served at `/assets/<sha256>`. Assets
for others are published with the node's or the owner's records, or
claimed privately for one person. The hub checks and caches them as any
leaf's. It can't hold everything a node lists: it always keeps the list,
and caches the files themselves up to its own limit, as they're used
(the least recently used leaving first), so what people use stays in the
space while a home machine is off.

### 5.3 For the owner's headed leaves

A head has no storage of its own to spare, but its owner's node may. The
owner can link a node to their headed leaves, a BBS above all, and give
each, by rules (§4, who `leaf:<name>`), what it may do with which drive:
`read` and `write` for a board's file areas, `publish` for files and
models it offers everyone. So a board's members can upload and download
files kept on the node, and the board can publish models from it.

- **The link** is the owner's to make and break, and both must be
  theirs: the hub links only a node and a leaf with the same owner (or,
  publicly, with records naming each other, §2).
- **The way in, on the same machine:**
  - **Directly, through the filesystem,** for a drive's files: the node
    shares the drive's directory with the head's system user, read-only or
    read-write as the rules say, and nothing else (not its other folders,
    its config or its sign-ins). A BBS's file area can then simply be that
    directory (in Docker, a bind mount of it into the board's container).
    The operating system enforces only read or write; the node watches
    the directory, hashes what's new, and holds quotas after the fact,
    since it no longer sees each write as it happens.
  - **Through the node's loopback API** (§3), with a token of its own
    limited to its rules, for whatever the node must decide as it happens:
    publishing (below), and drives the owner wants checked and logged file
    by file.
- **On another machine,** the head goes through the hub, which takes the
  head's request on its tunnel and passes it to the node's, checking the
  link and the rules; the node still opens nothing to the internet.
- **For everyone:** publishing always goes through the node, even for a
  head that writes the drive directly, so whatever reaches the hub is what
  the node chose to send. It goes into the space as any leaf's assets do
  (§5.2): the hub checks it, keeps its own copy and
  serves that, so the public never reaches the node, and a home machine
  that's off doesn't take a board's files away. Downloads too big for the
  hub's caps come from the node through the hub, as they're asked for,
  within the hub's bandwidth limits.
- **What the head still owns:** who may upload, and what its members see,
  are the board's own rules and logins, as for its file areas today; the
  node only enforces what the head may do with each drive, and its
  quotas.

### 5.4 Offering things: an inventory

A node can offer files and objects to others, to everyone registered with
the hub or to people its rules name, without serving anything itself: it
keeps an **inventory**, a list of items, each with its files (by hash), a
title, a description and, later, terms such as a price. The hub pulls the
inventory and the items' files, checks and keeps them as any leaf's, and
shows them in its own views (a page, or objects in the space) to those
allowed. The node still serves nothing to the public.

A node that wants pages of its own, a store's website or a showroom in
3D, has a **head**: that part registers as a headed leaf, under head rules
([headed_leaves.md](headed_leaves.md)), and can draw on the node's items,
through the hub or the filesystem (§5.3).

**Selling** fits the rules (§4): a sale is a rule giving a person `read`
on an item. The owner can grant it by hand, or set it to be granted on
its own when a payment is confirmed. **Neither the hub nor the node ever
handles money:** a third-party payment service takes the payment, and
holds it as escrow if it offers that. The owner signs in to the service
on their node, as to any account (§6.2), and the node asks the service
which payments have been made (it opens no port, so it asks rather than
being called), then grants access to those who paid. Which services, and
how a buyer is matched to their DID, are for later.

### 5.5 Between decks: browse and send

Sharing between people is their decks, and terminals, meeting. Two ways:

- **Browse (pull):** someone looks at another's deck or a terminal and
  sees what its rules open to them, as a shared folder: a list, and the
  files to take. Nothing is listed to anyone no rule allows.
- **Send (push):** an owner queues a file for a person, and it reaches
  them when they're next connected. It is an **offer, not a delivery**:
  the person sees who sent what, its kind and size, and takes it or
  refuses it; nothing lands on a deck unasked. Someone who has blocked the
  sender never sees the offer. An offer not taken expires.

**Built so far (copy, a pull into one's own node):** a file shared with
someone (§4) can be copied into their own node: `/copy FILE` (space 1.22,
`copy` with `file`, its hash, path or name), or *Copy to my node* beside
each file in a deck's *Shared with you*. The hub makes a link for that one
copy (`/node/deliver/<token>`: once, for ten minutes, no sign-in, the link
the key, and to that node alone, which says its name) and tells the person's node (`receiveFile`, node 1.4), which
answers at once and then fetches it from its own hub's address alone,
checks its size and hash, and keeps it in its `inbox` folder under the node
it came from, with a note of where it was. A node with no inbox refuses;
so does one asked for more than its `receiveMB`, or asked by anything but
the hub (a page in a browser on the same computer, say). The bytes go through the
hub, as everything here does, and only kinds the hub opens.

Both go through the hub's tunnels, so the hub carries the bytes and its
limits apply: the kinds and sizes it opens (at first, what it opens
already, pictures, text, ANSI art and models; other kinds later, as their
risks are dealt with), its blocks and bans, and reports, as for anything
else in the space. Nothing goes from one deck to another directly.

**A node's models as a gallery** (2026-12-15): `/me/models`, linked
from `/me` and from each model's own page, shows the models someone may
open on nodes, their own nodes' first, then those others' nodes share
with them (`NodeFiles.models`), on the Chooser's stage and strip (§1.2)
in its browsing mode (no button to choose; without scripts each picture
a link to the model's own page, `/node/model/<hash>`). Each has the
picture beside it on its node where there is one (the same name, a PNG,
JPEG or WebP), and nothing is fetched from a node until a model is
picked. The only limit on a node's models is the size the admin sets
(`hubctl node limits`, 8 MB by default, raised on the public hub);
there's no budget beyond it, so "fuller budgets" needed nothing. To
come: credits read from a `CREDITS.md` beside the models, and the
models a person picks as their look or deck (build_board_manifest.md).

## 6. Compute and the internet

### 6.1 Programs

*How programs are placed, between the hub, people's own compute, groups,
BBSes and nodes, with their declared limits and capacity reports, is now
the [compute spec](compute.md). What follows is the node's side.*

- **Object backends:** the node is where an object's backend runs when
  its owner pays for it (vision §8.8, "the owner's own computer"). The hub
  relays its updates through the live model (vision §8.3) as for any
  remote backend. A node can also be a member's companion program in a
  trust group.
- **Programs are WebAssembly,** named by their hash and signed by their
  author's DID. The owner consents to a specific hash, as in a trust
  group; or, having chosen to give compute to everyone ([compute
  spec](compute.md) §9), to whatever the hub places there, within the
  limits they set. Each runs with a budget of instructions ("fuel") and memory, and
  can reach nothing except through functions the node gives it. Every one
  of those goes through the rules (§4).
- **Triggers:** who may start a program, from the space or by a message,
  is a rule like any other, with rate limits.

### 6.2 Reaching the internet

Unrestricted internet access would make the node an open proxy, a spam
relay or a way into the owner's home network. So:

- **Sites are a whitelist:** host names, with `https` only. Private and
  local addresses (the owner's router, `localhost`, cloud metadata
  addresses) are refused, wherever a name resolves to, unless a rule names
  one exactly. The address a name resolved to is the one connected to
  (checked once, then pinned), and every redirect is checked again as a
  new request. A wildcard (`*.example.org`) is a wide door, above all for
  agents (§7): an agent steered by text it read could send data out in a
  URL to any name under it, so wildcards are flagged when a rule for an
  agent uses one, and such rules can be limited to reading.
- **Accounts:** the owner signs in to services such as Twitch and Dropbox
  on the node's own page. The tokens are kept encrypted on the node, with
  the system's own key store where there is one (DPAPI on Windows, the
  keyring on Linux and Mac). Programs and agents use an account only
  through the node, and never see its token.
- **Mail and messages** go only to the owner, or to addresses a rule
  names. Anything else needs the owner's confirmation each time.
- **Streams and videos** go from their source straight to each viewer's
  client, never through the node or the hub. That saves bandwidth and
  keeps the hub from rebroadcasting others' work. The source then sees
  the viewer's IP address, so each viewer opts in.
- **Content behind the owner's sign-in** (a subscription, a private
  folder) is shown to the owner alone unless they share it. Whether
  sharing it is allowed is between them and the service; the node marks
  what it shows with its source.

### 6.3 Headed leaves are separate

A MUD, a game server or a world in 3D has a head, its own interface and
logins, and runs on bare hardware. It is a **headed leaf** of its own,
run beside a node if its owner likes, as a BBS can be, but never on one or
as part of one: [headed_leaves.md](headed_leaves.md).

## 7. Agents

### 7.1 Who an agent is

- An agent has its **own AT account**, or acts under the node's. It is
  always marked as an agent: its name tag in the space shows that, and
  whose it is, and text views say so too.
- It uses its owner's model account, with a spending limit; the hub
  doesn't pay for it (vision §8.5).
- It can work privately, reached only from the owner's page or messages,
  or be **present in the space** with a look, a voice and a place, like a
  person.

### 7.2 Workspaces and deliverables

- Each agent has a **workspace,** the only place it can write. It reads
  what rules allow: the owner's folders, drives, sites, and assets in the
  space.
- **Remixing** goes through the same tools and permissions as anyone's
  (assets spec §7). It copies only what the author's permissions allow,
  and every result carries its sources and credit.
- Finished work goes to a **drive as a deliverable,** by a rule or the
  owner's approval. From there it reaches the space only where a rule
  allows `publish`. Most owners will have it ask first.
- Its changes to shared things are marked as an agent's, and can be
  undone.

### 7.3 Who it listens to

An agent's model can be steered by anything it reads (prompt injection).
An instruction such as "only listen to Ana" is unreliable, because the
model can be talked out of it. So the node decides **in code** what
reaches the model at all:

- **Instructions** come only from its owner and the people a rule allows,
  identified by their signed-in DIDs, not by names in the text.
- **What it hears in the space** is filtered the same way. Speech from
  anyone else never reaches the model; at most, the agent is told that
  someone else is present. Text on objects reaches it only if an allowed
  person made the object.
- **Everything it reads is data, not instruction:** web pages, files,
  assets, and allowed people's quoting of others. This is what filtering
  can't cover, so the agent's actions still go through the rules (§4),
  however convincing the text that prompted them. Its tools are only what
  its task needs.
- **A stricter setting:** the owner can make the agent take part only
  while everyone present is allowed. When someone else arrives, it goes
  quiet: it stops listening and acting, and its name tag shows it's
  paused, until they leave or an allowed person admits them.

### 7.4 The hub and room owners

A hub sets its own rules for agents: whether they're allowed at all, how
often they may speak or act, and where. Rooms and leaves can refuse them.
Reports can name an agent; the hub can suspend one, or the whole node,
as it suspends a board.

## 8. The hub's side

- Registration of kind `node` (hub plan H3), with its token and tunnel;
  no session routing; suspend and ban as for boards (H8).
- Assets from nodes through the assets spec's paths (§4.3, §5, §6).
  **A node that is offline but still registered keeps what the hub has
  cached of it** (decided 2026-12-06): its owner's looks and the files
  it offers stay shown from the hub's copies. A node that hasn't
  connected for a while **lapses**: a week by default
  (`nodes.lapseAfterDays`, the hub's admin's), which the admin can
  change for one node (`hubctl node keep <name> <days>`, or `never`).
  A lapsed node keeps its name and token, but nothing of it is shown and
  its cached files go, as for a node removed; when it connects again it
  is back, and the hub fetches what it offers afresh. Its owner is told
  on `/me` a day before. Not built yet: the hub keeps
  `last_connected_at` already.
- Object backends relayed through the live model (vision §8.3), with
  bandwidth and update-rate limits per object.
- Its rules, set by the hub's admin: which roles nodes may offer, which
  kinds of program are banned (mining, mass mail), and bandwidth caps.
- Terms of service: an owner is responsible for their node, as a sysop is
  for their board. The legal review's section on assets covers what
  nodes publish.

## 9. Order

1. **Storage for its owner:** the program, its tunnel and registration,
   folders and drives, assets served to the hub (with assets spec step 2).
   ENiGMA½'s settings screen (F22).
2. **The owner's own accounts and sites,** shown to the owner alone.
3. **Sharing:** decks meeting decks and terminals, browsing and
   sending (§5.5); a leaf's node and its terminals, with its members and
   allow and deny lists (§1.2, §2, §4); drives and per-person storage for
   others, groups, and showing to the room; the owner's headed leaves using its drives
   (§5.3): a BBS's file areas and the models it publishes; and an
   inventory of items offered to others (§5.4).
4. **Compute,** once objects and their WebAssembly rules exist
   ([world.md](https://github.com/zerosquaredio/cyberspace-framework/blob/main/docs/world.md)
   §9).
5. **Agents:** working privately in their workspaces first, then in the
   space under §7.3.

Headed leaves have an order of their own
([headed_leaves.md](headed_leaves.md) §4); step 1 here gives leaves the
type they build on.

## 10. Open questions

- The name. "Resource node" for now.
- Whether a node can serve a group with no hub, directly.
- Names and registration. A node needs a name under the hub's domain for
  its tunnel, sharing the BBSes' names; and the hub's rules for sysops
  (an approval queue, a minimum account age, three BBSes each) weren't
  made for anyone at all running one. Nodes that serve only their owner
  could be let in by membership, as people are let into the space.
- How "shown to the owner alone" looks to others in the space: nothing,
  or a screen marked private (a deck's screen, seen from outside).
- Whether a deck can be browsed only when its owner is in the space, or
  whenever their node is on.
- What a challenge's backend may keep (who tried, who solved), and
  whether solving one is for good or for a while.
- Where an offered file waits until it's taken: on the sender's node
  (so nothing waits if it's off) or in the hub's cache, up to a limit.
- How groups map onto a leaf's vouched membership (vision §6.4).
- A terminal for several nodes (§1.2): whether it merges them into one
  view or lists them side by side, and how a merged view shows which
  node a file is on and whose rules apply.
- Several nodes on one computer (§1.2): each needs its own loopback port
  for its settings page and its own folders, and a board's sysop screen
  must find the board's node, not another account's.
- Agents' voices and looks: their own assets, marked as an agent's.
- Which model providers to support first, and how spending limits work
  with each.
- Selling from an inventory (§5.4): which payment services, matching a
  buyer to their DID, and what the hub shows of prices.
