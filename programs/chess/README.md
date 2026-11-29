# Chessboard (people play on it)

A chessboard people play on: a live object program of the shared `chess`
type, with a `status` too
([build_object_actions.md](../../docs/development/build_object_actions.md)
§7, stage 2). Its program decides everything about the game; the hub
checks who may act and the arguments first.

**Actions:**

| Action | Arguments | What it does |
|---|---|---|
| `sit` | `side`: `white` or `black` (the one free if not said) | Takes a seat. A seat whose player hasn't acted for ten minutes may be taken by someone else. One person plays both sides only by saying each |
| `move` | `move`: as `e2e4`, `e2-e4`, `e7e8q`, or as players write it: `e4`, `Nf3`, `exd5`, `Nbd2`, `e8=Q`, `O-O` | Plays it, for the player seated at the side to move, if it's legal |
| `stand` | none | Leaves your seat, and any offer you made |
| `resign` | none | Gives up the game, for a player: the other side wins |
| `draw` | none | Offers a draw, or agrees to the one the other player offered. An offer stands until the other player moves |
| `reset` | none | Sets the pieces up again, seats kept: in the middle of a game, when both players ask (the first asks, the other agrees); otherwise for either player, or for anyone when no one is seated and no game is going on |

A player decides alone when they hold both seats, or the other seat is
empty (no one, or no move from its player for ten minutes).

Every rule of chess is kept: check, castling, en passant, promotion (a
queen unless said), and the end of a game in checkmate, stalemate, a
resignation, a clock run out, or a draw agreed or by threefold repetition, the fifty-move rule or too little to mate
with (kings alone, a knight or a bishop alone, or bishops all on one
colour). Its move generator gives the standard perft counts for the six
usual test positions.

A manifest for it:

```json
{
  "fetch": [],
  "values": "chess",
  "moreValues": ["status"],
  "actions": [
    { "name": "sit", "label": "Sit down", "who": "near",
      "args": { "side": { "kind": "choice", "of": ["white", "black"] } },
      "say": "{by} sits down at {object}" },
    { "name": "move", "label": "Move", "who": "anyone",
      "args": { "move": { "kind": "text", "maxLength": 10 } },
      "say": "{by} plays {move}" },
    { "name": "stand", "label": "Stand up", "who": "anyone",
      "say": "{by} gets up from {object}" },
    { "name": "resign", "label": "Resign", "who": "anyone",
      "confirm": "Resign this game?", "say": "{by} resigns" },
    { "name": "draw", "label": "Offer or agree to a draw", "who": "anyone" },
    { "name": "reset", "label": "Reset the board", "who": "near",
      "confirm": "Set the pieces up for a new game?" }
  ]
}
```

`sit` and `reset` are for those standing near it; `move`, `stand`,
`resign` and `draw` for anyone, as the program checks the seat, so a
player can play from the board's page wherever they stand. `draw` and
`reset` have no line, as the same action offers and agrees: the status
says which.

**A clock,** if its object's input gives one: `{ "minutes": 5,
"increment": 3 }`, minutes a side (1 to 180) and seconds added for each
move (0 to 180), from the next game on. A side's clock runs from the
second move; a side whose time is up loses, or draws if the other side
can't checkmate (a lone king, or a king and one knight or bishop). The
board asks the hub to run it again when the clock to move would run out,
and when a seat with someone in it comes free.

**Values:** `board` (the position as FEN), `turn`, `state` (`waiting`,
`playing`, `check`, `checkmate`, `stalemate`, `draw`, `resigned`,
`timeout`),
`lastMove` (as `e2e4`), `white` and `black` (the players' names), `moves`
(made by either side), `history` (the moves as players write them:
`e4 e5 Nf3`), `from` (where the record starts, past 1300 characters of
moves), `result` (`1-0`, `0-1`, `1/2-1/2`), `offer` and `offeredBy` (a
draw or a restart offered, and by which side), and with a clock
`timeControl` (`300+3`), `whiteClock` and `blackClock` (milliseconds
left) and `clockSince` (when the side to move's started running); and
`status`, in words: "White to move", "Checkmate: black wins", "Black
resigns: white wins", "White's time is up: black wins", "White to move;
black offers a draw", "White to move; white's seat is free".

**Working state:** the position, the seats (each player by a hash of who
they are, their name, and when they last acted), how the game ended if by
a resignation, an agreed draw or a clock, an offer standing, the moves and
where they start from, the clocks, and the positions since the last
capture or pawn move, as hashes, for repetitions: under 4 KB at the
longest.

Give its object record **no interval**, an input with the clock if you
want one (`{}` for none), and the grid
look, so the map draws the board to play on:
`{ "title": "Chessboard", "program": …, "input": { "minutes": 10 }, "look": { "kind":
"grid" } }`. From an ENiGMA½ board, its entry under
`atProto.publishing.objects` says `"interval": "none"` and
`"look": "grid"`.

**Files:** `chess.ts` (the step, the seats and the actions), `board.ts`
(the rules), `json.ts` (the weather program's, unchanged).

**Build** (reproducible: the same source and compiler give the same bytes):

```
npm ci --ignore-scripts
npm run build
```

AssemblyScript 0.28.20 with `--runtime stub --use abort= --maximumMemory 16
--exportStart _initialize`, as the framework's other programs. The build
of this source has SHA-256
`b35ed360dbfd7199a8b40979e4e52cc6f71f64e9f11c3a441e0604848d27251e`, which
the hub's tests check, building it with the hub's own source check too
(`hub/control/test/chess.test.ts`). A move takes about half a million of
a step's 50 million fuel.

**Licence:** BSD 2-Clause, as the rest of this repository.
