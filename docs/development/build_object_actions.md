# Interactive objects: actions

Status: Stage 1 built (2026-11-29): the hub, the door's `/use` (fork
`7365e07a`) and the schema (an object's `interval` now optional); the hub
deployed (2026-11-29), the door waits for the next board image. Stage 2
built and deployed (2026-11-29): the `chess` type and `programs/chess`
(§6.2), the program vetted on the public hub. Stage 3 built (2026-11-29):
the grid look, the map's object panel, and the board as text in the door
(fork `301330df`; §6.3); deployed, and test2 publishes a chessboard and a
counter (2026-11-29). Actions' lines and limits built and deployed (2026-11-29,
fork `c699098c`; §6.4), test2's chessboard and counter saying theirs.
The chessboard's game built (2026-11-29): resigning, draws and resets both
players agree to, and its moves kept and shown, and as a PGN file (fork
`4b21e2fe`; §6.5); deployed, test2's chessboard on the new program.
Timed runs and the chessboard's clocks built (2026-11-29): a program asks
to be run again at a time, and a board may have a clock (fork
`18695652`; §6.6); deployed, test2's chessboard on rapid by default
Last updated: 2026-11-29

Today a live object only changes on a timer: the hub runs its program
every so often, and the program sets its values ([live object
slice](build_live_object_slice.md); [value types](build_value_types.md)).
This document adds **actions**: people acting on an object, such as
moving a chess piece or pressing a reset button, with the object's own
program deciding what follows. The [compute spec](compute.md) §1.1 has
the parts (values, source, look, rules, joins, permissions) and §2.5
calls between objects; actions are the same idea for people.

The first example is a **chessboard**: the usual pieces, which stay on
the board and move only by legal moves, and a button to reset the game
(§7).

## 1. The idea

- **The program is the referee.** A view never changes an object: it
  asks. The hub checks the request against what the object declared, runs
  the object's program with it, and the program either applies it (new
  values, which everyone sees) or refuses it with a reason (which only the
  person who asked sees).
- **Actions are declared up front,** in the program's manifest: their
  names, their arguments, and who may use them. So every view can offer
  them (a button, a form, a door command) without knowing anything about
  chess, and the hub can refuse what doesn't fit before the program runs.
- **The look follows the values,** never the request: a chess piece is
  drawn where the position says, so it can't be dropped between squares or
  off the board. Dragging a piece in a view only asks for a move.
- **The same everywhere:** the map, the hub's chat page, a board's door,
  and later 3D views all send the same action and draw the same values.

## 2. Declaring actions

A program's manifest gains `actions`, at most 16:

```json
"actions": [
  { "name": "move", "label": "Move",
    "args": { "from": { "kind": "text", "maxLength": 2 },
              "to": { "kind": "text", "maxLength": 2 },
              "promote": { "kind": "choice", "of": ["q", "r", "b", "n"] } },
    "who": "near" },
  { "name": "sit", "label": "Sit down",
    "args": { "side": { "kind": "choice", "of": ["white", "black"] } }, "who": "near" },
  { "name": "stand", "label": "Stand up", "who": "near" },
  { "name": "reset", "label": "Reset the game", "who": "near", "confirm": "Start a new game?" }
]
```

- **`name`**: `[a-z][a-z0-9-]{0,23}`, unique among its actions.
  **`label`**: what a button says, 40 characters. **`confirm`**:
  optionally, a question a view asks first, 80 characters.
- **`args`**: at most 8, each optional to send, of the kinds value types
  already have (a number with limits, text with a length, a choice, yes or
  no), so the hub checks them as it checks values. Text arguments are
  public text, cleaned as chat is. No argument may carry more than 200
  characters, nor all of them more than 1 KB.
- **`who`**, the hub's coarse check, one of:

  | `who` | Who may |
  |---|---|
  | `anyone` | anyone in the world (§2.3 of build_places.md: someone with the chat open, who may talk), wherever they stand |
  | `here` | anyone in the object's place |
  | `near` | anyone standing near the object (`approach the chessboard`) |
  | `owner` | the object's owner (its board's sysop; later, those it names) |
  | `handlers` | a mob's keeper and those its record names as its handlers, and the hub's moderators ([build_mobs.md](build_mobs.md) §9; added 2026-12-01) |

  The hub's moderators may always, and the owner may always use any of
  its own object's actions. Finer rules (whose turn it is, who is seated)
  are the program's: it is told who acts (§3), and refuses what its rules
  don't allow.
- An object whose program declares actions may have **no interval**: it
  runs only when someone acts. With an interval as well, it also runs on
  its timer (a clock running down, say).

## 3. Acting

**From a view,** on the live stream (by those who may talk; a watcher
can't act):

```json
{ "$type": "nexus.cyberspace.dev.space.use", "object": "object:did:plc:…/chess",
  "action": "move", "args": { "from": "e2", "to": "e4" } }
```

**The hub,** before anything runs:
1. finds the object, and the action in its program's manifest;
2. checks `who` for the person acting (the browser's signed-in account, or
   a door's confirmed member, as for moving: `Viewer.actor`);
3. checks the arguments against their declaration, dropping names it
   doesn't declare and refusing values outside their limits;
4. checks the rate: the live stream's 20 messages a minute, and at most
   one action a second for each object, so a busy object doesn't run
   all the time.

A refusal at any step is a `notice` to that viewer alone
("Only someone near the chessboard can do that."), as for moving.

**Then the program runs,** one action at a time for each object (actions
queue; a timer's run waits its turn), with the step's input gaining
`action`:

```json
{ "input": {}, "state": {}, "replies": [], "time": "2026-11-29T10:00:00Z",
  "action": { "name": "move", "args": { "from": "e2", "to": "e4" },
              "by": { "id": "person:did:plc:…", "label": "Ana" } } }
```

`by.id` is the person's id in the live model, the same as everyone else
sees; a program that keeps who is seated keeps that id. The program may
fetch as on a timer, with the usual steps after (§2.4 of the compute
spec), and ends by doing one of:
- **setting its values**, which the live model carries to everyone, or
- **refusing**: a new host import, `refuse(ptr, len)`, with a reason of at
  most 120 characters, sent as a notice to the person who acted. Its values
  and working state stay as they were.

If it traps or runs out of fuel, nothing changes and the person is told
the object couldn't do it. The action's fuel counts against the owner's
quota, as a timer's run does.

## 4. In the views

- **The object's page** lists its actions: a button for each without
  arguments (asking `confirm` first), a small form for each with them, for
  those who may; and says who may otherwise ("Stand near it to play").
- **The map:** clicking an object you may act on opens its actions beside
  it, as clicking a person opens muting and reporting. A look may also
  map gestures to actions: on a grid look (§7.3), dragging from one square
  to another is `move`, said as `e2e4` (§6.2, §6.3).
- **The chat page and a board's door:** `/use NAME` lists an object's
  actions here, and `/use NAME ACTION [arg=value …]` uses one:
  `/use chessboard move from=e2 to=e4`. An object may also declare a
  shorter form for its own commands later; stage 1 has `/use`.
- **What follows** shows as other changes do: the new values on the map
  and the page, and a line in the place's talk for those in it when an
  action's declaration asks for one (`"say": "{by} moves {from}–{to}"`,
  filled from the arguments, as plain text).

## 5. Trust and moderation

- **The hub runs objects others rely on.** A game's result is not its
  owner's word alone (compute §6.1), so in stage 1 actions run only on the
  hub, as all programs do now.
- **Checkable:** an action is an input of its step, kept with the step's
  other inputs, so a game is a list of actions that can be run again to
  the same position (compute §6.2), and a later version could save it
  (as a PGN file, an asset).
- **Moderation:** text arguments are public text, cleaned as chat is; an
  object is reportable and blockable as now; someone blocked from talk
  can't act, as they can't stand in the world; a mute hides someone's
  action lines from the person muting.
- **Limits** on the hub, as settings beside `compute`: actions per minute
  per object, per person, and per owner's objects in all.

## 6. Stages

1. **Actions:** `actions` in the manifest (hub, fork, schema); the `use`
   message and the hub's checks; steps run on an action, with `action` in
   their input and the `refuse` import; objects with no interval; objects
   standing in a place (their `zone`, which they already carry), so `near`
   and `here` mean something; the object page's buttons and forms; `/use`
   on the chat page and in the door. Tested with a small program (a
   counter with `add` and `reset`), before chess.
2. **The chessboard program and its type:** the `chess` shared type (§7.1)
   and the program (§7.2), written and vetted as the weather and status
   programs were; its page shows the board as a table of squares.
3. **The grid look:** a building block of custom looks
   ([value types](build_value_types.md) stage 3) drawing a board from a
   text value: the map shows it, dragging is `move`; the door draws it as
   text. It also serves draughts, Go and noughts and crosses.

### 6.1 What stage 1 settled

- **Arguments** are of four kinds: `number` (`min`, `max`, both needed),
  `text` (`maxLength`, at most 200), `choice` (`of`: up to 16 words of
  `[a-z0-9-]`), `boolean`. Their names are letters and digits. A number
  may come as text (from a command or a form), and a yes or no as
  `yes`/`no`. A manifest with an action the hub can't take is refused
  whole, as one with an unknown value type is (`object_actions.ts`).
- **Who:** `anyone` is anyone who may talk in the common space, wherever
  they stand. The hub's moderators act only through `hubctl` so far, so
  the "moderators may always" of §2 waits for moderators on the stream;
  the owner (the board's sysop) always may.
- **Objects stand in the entryway,** where their boards are, so `here`
  and `near` work there (`/approach Visitors`). A record's own `zone`
  waits for the places stages.
- **No interval:** an object record without `interval`, whose program
  has actions, runs once when the hub takes it (for its first values),
  then only on actions, and is never stale. With an interval it also runs
  on its timer. A record without `interval` whose program has no actions
  runs at the hub's shortest interval, as before.
- **One run at a time per object:** timer runs and actions share a queue;
  at most one action a second for each object, and four waiting, beyond
  which the person is told it's busy. An action's every step sees
  `action`. A refusal keeps nothing of the run (values and working state);
  so does a failure, which tells the person the object "couldn't do that".
- **The object's page** has a form for each action for those signed in
  (a button, with fields for its arguments), posting to
  `/objects/BBS/RKEY/use`, from the hub's own pages only. With no scripts
  on the hub's pages, an action's `confirm` is a page asking it, with Yes
  and No. A refusal shows on the page, for the person alone.
- **The chat page's `/use`:** `/use` lists what's here to use, `/use
  NAME` its actions, `/use NAME ACTION [arg=value …]` does one (an
  action with one argument takes it bare: `/use Visitors add 5`); NAME is
  the start of its title, and may be several words. An action with
  `confirm` is done by saying it again within 30 seconds.
- **Not in stage 1:** the `say` lines of §4, the map's actions (§4), and
  the per-person and per-owner limits of §5 (all three built since:
  §6.3, §6.4) (the live stream's 20
  messages a minute, and 30 uses a minute from an object's page, hold).
- **The test program** is [programs/counter](../../programs/counter/README.md):
  `add` (an amount) and `reset`, refusing past a billion and resetting 0.

### 6.2 What stage 2 settled

- **The type's field is `state`, not `status`** (§7.1): with
  `moreValues: ["status"]` the status type's values sit under the key
  `status`, so a type's own field may not share a type's name.
- **The hub checks** that `board` is FEN (eight ranks of eight squares,
  the side, castling, en passant, the counts) and `lastMove` two squares
  and a promotion, dropping either otherwise (`object_types.ts`). `moves`
  counts moves by either side.
- **Who:** `sit` and `reset` are for those `near`; `move` and `stand` for
  `anyone`, as the program checks the seat, so a player who sat down can
  play from the board's page wherever they stand.
- **A move is said** by its squares (`e2e4`, `e2-e4`, `e7e8q`) or as
  players write it (`e4`, `Nf3`, `exd5`, `Nbd2`, `e8=Q`, `O-O`): one
  argument, `move`, so `/use Chessboard move Nf3` works, and the grid
  look of stage 3 sends a drag as `e2e4`. Two pieces that can reach a
  square must be said which ("Nbd2").
- **Seats:** a player is kept by a hash of who they are, never their id.
  A seat whose player hasn't acted for ten minutes may be taken by
  someone else (the "seat left empty" of §7.2); acting keeps it. Not
  saying a side takes the free one; one person plays both sides only by
  saying each.
- **Draws are automatic:** threefold repetition (positions as 64-bit
  hashes since the last capture or pawn move, for the 4 KB of working
  state), the fifty-move rule, and too little to mate with (kings alone,
  a knight or a bishop alone, or bishops all on one colour). Checkmate
  on the fiftieth move stands.
- **The rules** are in `programs/chess/board.ts`, apart from the step,
  so they can be tried alone: its move generator gives the standard perft
  counts for the six usual test positions. A move takes about half a
  million of a step's 50 million fuel.
- **The page** draws the board as a table of squares, white at the foot,
  the last move's squares marked, each square named for screen readers;
  the map's badge is a knight and whose move it is ("White", "Black+",
  "Mate", "Draw"). The door says the players and moves in words (fork
  `af41c70f`); the board as text came with stage 3 (§6.3).

### 6.3 What stage 3 settled

- **An object asks for the grid look** in its record, `"look": { "kind":
  "grid" }` (the schema's `look.kind` now knows `grid`); the hub draws it
  only when the object's first type has a board, which today is chess
  (its `board`, as FEN), and draws a badge otherwise, as for a look it
  doesn't know. The live model's `look` is now `{ kind, credit }` (it was
  `{ badge: true, credit }`). Draughts, Go and noughts and crosses each
  need their own type first.
- **On the map,** a grid look's badge is a small board (a dot for each
  piece, the last move marked) and how it stands ("White", "Mate").
  Clicking any object that has actions, or a grid, opens it beside the map
  (§4): its values in words, the board to play on, a form for each
  action (a choice with "(any)" first, for an argument left out), and a
  link to its page. A refusal shows there as well as in the map's status.
- **Playing on the map's board:** each square is a button. Drag a piece
  to its square, or pick it and then where it goes, by click, tap or the
  keyboard (Enter); picking another of your own pieces picks that one
  instead. The board sends the action `move` with its one argument as
  `e2e4`, so the program alone decides what is legal; nothing is
  checked or moved before the program says. A pawn reaching the last rank
  becomes what the panel's choice says, a queen unless changed. The
  board is turned, black at the foot, for someone seated at black alone
  (by their name), and a button turns it.
- **The pieces are the type's glyphs,** the same as on the object's page;
  a set of pictures from an asset (§7.3) waits for custom looks
  ([value types](build_value_types.md) stage 3).
- **In the door,** `/look NAME` on an object says its values, and for a
  chessboard draws the board as text, ranks and files labelled, white's
  pieces in capitals and bright, black's in red, the last move's squares
  in yellow, turned for someone seated at black (fork `301330df`).
- **A board publishes an object that runs only when used** with
  `"interval": "none"` in its entry, and asks for the grid look with
  `"look": "grid"` (fork `301330df`): before, the fork always gave an
  interval, so a chessboard would also have run every ten minutes.

### 6.4 What actions' lines and limits settled

- **An action's line** is its declaration's `say`, at most 120
  characters, naming `{by}` (who did it, as the program is told), `{object}`
  (its title) and the action's own arguments: `"{by} plays {move}"`. A
  manifest with any other placeholder is refused whole, by the hub and by
  the board before it publishes (fork `c699098c`; the schema's `say`). An
  argument not given is left out; a yes or no says `yes` or `no`; the line
  is cleaned as chat is, and cut to 200 characters.
- **Said only when done:** a refusal, the hub's or the program's, says
  nothing to anyone else. The line goes to each viewer standing in the
  object's place (in the world, not someone only watching), as an `acted`
  message on the live stream, but not to those who muted whoever did it
  ([live model](live_model.md)). The chat page shows it as a line of the
  place's talk, the door in cyan, and the map's panel when that object is
  open. It isn't sent to the place's IRC channel, so an IRC client
  doesn't see it.
- **Limits** (§5), settings beside `compute`: `perPerson.actions`, 20 a
  minute for one person on any objects, and `perOwner.actions`, 120 a
  minute on one board's objects in all, counted when the hub's checks pass
  (a refused program still counts), on top of the one action a second and
  four waiting for each object. Beyond them the person is told to try
  again in a minute.
- **The chessboard and the counter** declare lines: "{by} sits down at
  {object}", "{by} plays {move}", "{by} gets up from {object}" (and, since
  §6.5, "{by} resigns"; its reset's line was dropped then, as a reset in
  the middle of a game may only ask); "{by} adds {amount} to {object}",
  "{by} resets {object}". A side not said can't be named (the program
  picks it), so the line for sitting doesn't say which.

### 6.5 What the chessboard's game settled

- **Resign** (`resign`, for a player, asking first): the game ends, the
  other side winning ("Black resigns: white wins").
- **A draw by agreement** (`draw`): a player offers it, and the other
  agrees by the same action. The offer stands until the other player
  moves, which says no; the one who offered may still move. A player
  standing up takes their offer with them.
- **A reset in the middle of a game** needs both players: the first
  `reset` asks to start again, the other's agrees. Once a game is over,
  or before it starts, either player resets alone, as before.
- **A player alone decides:** one person seated at both sides, or a
  player whose opponent's seat is empty (no one, or left for ten minutes),
  draws or resets at once.
- **Views see an offer** as `offer` (`draw` or `restart`) and `offeredBy`,
  and in the status ("White to move; black offers a draw"). The actions
  that answer an offer have no line (§6.4): the same action offers and
  agrees, so a line would say the wrong one half the time; the status
  says which. A line chosen by the program is left for later.
- **The moves** are kept as players write them (SAN: `e4 e5 Nf3 Nc6`,
  `Qh4#`), in the working state and as the type's `history`. Past 1300
  characters (about 145 moves a side) the first moves are played onto the
  position the record starts from, `from`, so the working state stays
  under its 4 KB with every repetition hash and both seats at their
  longest. A finished game also has `result` (`1-0`, `0-1`, `1/2-1/2`).
- **The game shows** as its moves, numbered, under the board on the
  object's page, with a link to it as a PGN file
  (`/objects/BBS/RKEY/game.pgn`: the seven tags, `SetUp` and `FEN` when
  the record starts later, the moves wrapped at 79 columns); in the map's
  panel, under the board, the latest in view; and in the door, the latest
  that fit a line under `/look`'s board (fork `4b21e2fe`).
- **Not kept:** a game once reset. Saving finished games (as assets)
  waits until there is somewhere to list them.

### 6.6 What timed runs and clocks settled

- **A program asks to be run again** with a new host function,
  `wake(seconds)`: that many seconds on, the hub runs it with no action,
  as on its timer. The last run that completed says when: a run that
  doesn't ask takes back what the one before asked; a refused or failed
  action changes nothing; 0 or less asks for nothing. An object with an
  interval still runs on its timer too.
- **The hub's limits:** at least `compute.minWake` seconds away (5),
  at most a week, and the objects of one board to `compute.perOwner.wakes`
  such runs a minute (60), those over it waiting for the next minute. Each
  run is a run like any other, within a step's fuel and time.
- **The scheduler wakes for the next run due,** within 1 to 15 seconds,
  rather than looking every 15 seconds, so a clock runs out on time.
- **The chessboard's clock,** chosen by the players with a `clock`
  action from four amateur timings, or `none`: bullet (2 minutes a side,
  1 second added a move), blitz (5+3), rapid (15+10), classical (30+20);
  for the players, or anyone when no one is seated, before the first move
  (for this game) or after a game (for the next), never in the middle of
  one. The choice stands until someone changes it. Until then, the
  object's input gives the board's own: by name, `{ "clock": "blitz" }`,
  or `{ "minutes": 5, "increment": 3 }`, minutes a side (1 to 180) and
  seconds added for each move (0 to 180). The object's page names a
  timing it knows ("blitz: 5 minutes a side, 3 seconds added a move"). A game keeps the time control it started with; a new
  one takes effect from the next game. A side's clock runs from the second
  move, so both first moves are free. A side whose time is up loses ("White's
  time is up: black wins", state `timeout`), or draws when the other side
  has only a king, or a king and one knight or bishop. Resigning or
  agreeing a draw stops the clock.
- **The chess type carries it** as `timeControl` (as PGN gives it,
  `300+3`), `whiteClock` and `blackClock` (milliseconds left), and
  `clockSince` (when the side to move's started running, if it is), all or
  none: a view counts down from them without the hub sending anything
  each second. The map's panel counts down; the object's page and the
  door's `/look` say them as they stand (fork `18695652`); the PGN file
  has a `TimeControl` tag.
- **Seats come free when they should,** not only when someone next acts:
  the board asks to be run as a seat's ten minutes run out. Before a game,
  a seat no longer held is shown empty; in a game, the status says so
  when it's the player to move ("White to move; white's seat is free"),
  as anyone may then take it.

## 7. The chessboard

### 7.1 Its type

A shared type, `chess`, as chess is well defined and played everywhere
(its notation, FEN, is the standard one):

| Field | Kind and limits |
|---|---|
| `board` | text, 100: the position as FEN (`rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1`) |
| `turn` | `white` or `black` |
| `state` | `waiting` (for players), `playing`, `check`, `checkmate`, `stalemate`, `draw`, `resigned`, `timeout` |
| `lastMove` | text, 5: as `e2e4`, or `e7e8q`, for views to highlight |
| `white`, `black` | text, 60: who is seated, as a name; empty if no one |
| `moves` | a number, 0 to 10000 |
| `history` | text, 1400: the moves as players write them (SAN), each checked as one (§6.5) |
| `from` | text, 100: the position the record starts from, as FEN, if not the start |
| `result` | `1-0`, `0-1` or `1/2-1/2`, once the game is over |
| `offer`, `offeredBy` | `draw` or `restart`, and `white` or `black`: an offer standing (both or neither) |
| `timeControl`, `whiteClock`, `blackClock`, `clockSince` | a clock (§6.6): `300+3`, each side's milliseconds left (0 to a day), and when the side to move's started running; all or none |

It also shows as a `status` ("White to move", "Checkmate: black wins").

### 7.2 Its program

- **No sites:** `fetch` is empty. **No interval:** it asks to be run
  when a clock or a seat runs out (§6.6).
- **`sit`**: takes a side if it is free, keeping `by.id` in its working
  state and the name in `white` or `black`; `stand` leaves it. A seat left
  empty for 10 minutes in the middle of a game is freed (checked when
  someone next acts).
- **`move`** (`e2e4`, or `Nf3`; §6.2): refused unless the person is seated at the side to move and
  the move is legal; legal means every rule of chess: check, castling,
  en passant, promotion (a queen if `promote` isn't given). Then it plays
  it and works out the status: check, checkmate, stalemate, and draws by
  threefold repetition, the fifty-move rule and insufficient material,
  keeping what those need (earlier positions, the move clock) in its
  working state.
- **`reset`**: the starting position, seats kept. Allowed to someone
  seated, or anyone near when no one is; refused mid-game unless the
  person is seated (both players agreeing comes later, §8).
- Written in AssemblyScript as the others are: legal-move generation is a
  few hundred lines, well within a step's limits.

### 7.3 Its look

- **On the map,** with the grid look (stage 3, §6.3): a small board in
  its badge, and a large one beside the map to play on, the piece on each
  square drawn from `board`, the last move highlighted, and the status
  beside it. Later, the pieces could be pictures from an asset (a set of
  twelve), so a set can be remixed without touching the rules; stage 3
  draws the type's glyphs.
- **In the door,** the board as text, ranks and files labelled:

  ```
    a b c d e f g h
  8 r n b q k b n r
  7 p p p p . p p p
  ...
  ```

- **In 3D,** later: a board model, the piece models placed at the squares
  the values say.

### 7.4 Its records

- The **program**, published by a board as other programs are, with the
  manifest of §2 and `values: "chess"`, `moreValues: ["status"]`.
- An **object** for each board: `{ "title": "Chessboard", "program": …,
  "input": {}, "zone": "garden" }`. A board's object stands in the
  entryway until the hub's admin moves it (build_places.md §1, decision
  2); the hub's own objects stand where its settings say.

## 8. Open questions

- **Clocks:** built (§6.6).
- **Both players agreeing** to a reset or a draw, and resigning: built
  (§6.5).
- **Spectators and history:** a game's moves are shown and downloadable
  (§6.5); saving finished games as assets is still open.
- **Lines chosen by the program,** for an action whose meaning depends on
  the game (offering or agreeing to a draw, §6.5).
- **Undo**, for casual games: a program's choice, by the same means.
