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
| `stand` | none | Leaves your seat |
| `reset` | none | Sets the pieces up again, seats kept: for the players, or for anyone when no one is seated and no game is going on |

Every rule of chess is kept: check, castling, en passant, promotion (a
queen unless said), and the end of a game in checkmate, stalemate, or a
draw by threefold repetition, the fifty-move rule or too little to mate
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
    { "name": "reset", "label": "Reset the board", "who": "near",
      "confirm": "Set the pieces up for a new game?",
      "say": "{by} sets up {object} for a new game" }
  ]
}
```

`sit` and `reset` are for those standing near it; `move` and `stand` for
anyone, as the program checks the seat, so a player can play from the
board's page wherever they stand.

**Values:** `board` (the position as FEN), `turn`, `state` (`waiting`,
`playing`, `check`, `checkmate`, `stalemate`, `draw`), `lastMove` (as
`e2e4`), `white` and `black` (the players' names), `moves` (made by
either side); and `status`, in words: "White to move", "Checkmate: black
wins", "Draw by threefold repetition".

**Working state:** the position, the seats (each player by a hash of who
they are, their name, and when they last acted), and the positions since
the last capture or pawn move, as hashes, for repetitions: under 2 KB.
Give its object record **no interval** and **no input**, and the grid
look, so the map draws the board to play on:
`{ "title": "Chessboard", "program": …, "input": {}, "look": { "kind":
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
`254c52020826bd0e4d2d0750b8b396f2834964ea29e6abd73370fa442d43dfbb`, which
the hub's tests check, building it with the hub's own source check too
(`hub/control/test/chess.test.ts`). A move takes about half a million of
a step's 50 million fuel.

**Licence:** BSD 2-Clause, as the rest of this repository.
