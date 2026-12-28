# Build: the arcade in parts (servers, terminals, decks, screens)

The owner's, 2026-12-28: clear lines between the things in the arcade's data
flow. A screen takes video or text and shows it. A terminal is the interface,
the filter and the pass-through between a person and the hub. A server holds
the games and the saved games, and serves them to the deck. Each has one role,
and can be copied, have its code changed, and be connected to a store in the
hub or in someone's node.

Status: step 1 is live (2026-12-28 UTC); step 2 is built, on the test hub; the rest is proposed.

## 1. The parts

| Part | Its one job | Holds | Knows nothing of |
|---|---|---|---|
| **Game server** | Keeps games and saves, and hands them out | Game packages, saves | Who is standing where, screens |
| **Terminal** | Lets someone use a server, by its rules | Settings: its server, which games, who may play, turns, where its output goes | What a game is made of, what a save says |
| **Deck** (the browser or client) | Runs the game | Only what it's running | Other people's saves |
| **Screen** | Shows what comes in | Its look: text size, colour, what it shows at rest | Games, players, servers |

These are the node spec's words (resource_node.md §1.2). A game server is a
service of a **node**, as radio stations and screens are; the hub's own node
has the first. A node is unseen, so a server is seen as a thing in the room (a
rack, say) that is a node terminal to it, or not at all.

### A server is more than games

The owner's, 2026-12-27: the server unit stands for whatever a hub or a node
runs itself, that a game or an object can't run in the browser or as
WebAssembly. What a unit offers are **services**, each with its own interface:

| Service | What runs, and where | What a terminal gets |
|---|---|---|
| `games` (step 1) | Nothing: packages and saves kept | A package and a save, run by the deck |
| `database` | A database on the hub or node (SQL behind it) | Named questions and changes its owner wrote, never raw SQL |
| `streamed game` | A program on the node, on its own graphics card | Its picture and sound out, the player's keys in |

A game says in its manifest which services it needs, and the terminal lets it
reach those on its own server and nothing else, so the frame still has no
network. Only a node's owner chooses what their node runs; the hub never sends a
program to run there. A streamed game's picture is another `picture` output, so
the deck, the wall and Watch full screen take it as they are.

## 2. What goes between them

1. Terminal to server: which games are there. Then, for a game and a slot: its
   package (by hash) and its save.
2. Server to deck, by the terminal's leave: the package and the save.
3. Deck to terminal: its output (a picture, or text), and a new save. The
   terminal passes the save on only from whoever's turn it is.
4. Terminal to screen: the output. At rest, what the terminal gives instead: the
   server's last text for that slot, or the game's still picture.

A **slot** is a save's name on its server. A terminal has a slot of its own
unless its builder names one, so two terminals can be given the same story.
A private slot (the retro machines') stays in the player's browser, as now.

An **output** has a kind: `picture` (video, through the voice server) or `text`
(lines, each with who wrote it). A screen draws either. Text costs next to nothing,
is sharp at any distance, and shows with nobody playing.

In truth the terminal is a record in the hub, so what "passes through" it goes
from browser to hub to browser; the terminal is where the rules are kept and
checked. Pictures go through the voice server, which the hub lets each person into.

## 3. What's wrong now

- A terminal names its game itself, and the games are the hub's, with no server
  between: nothing to point at another store.
- Saves are kept by the terminal's id, so a copy or a rebuilt terminal loses them.
- A game's `turns` decides the terminal's rules. They're the terminal's to set.
- The hub reads inside Zork's save to sign its lines (`story_lines.ts`). Lines
  belong in the text output, signed as they pass, and the save is left closed.
- A screen finds its picture by looking for a terminal that casts to it, and only
  shows games. It should be given an input, whatever that comes from.

## 4. Steps

1. **The parts, in the hub** (same games, same places). A `GameServer` with
   one interface (games, package, save, keep) over the hub's folder and database;
   terminals name a server, a game and a slot; outputs with a kind; a screen has
   an input. The room's Zork then stays on its wall as text while nobody plays.
   What's live is carried over by a migration; its saves with it.
   *Built:* `src/game_server.ts` (`GameServer`, `HubServer`, the `game_save`
   table by server, slot and game, schema 57); a terminal's facts `server`,
   `slot` and `saves` (room or own), a server's `serves`, a screen's `input`
   (space protocol 1.50). What a game says goes as lines beside its save, signed
   by the hub, and `TextScreen` draws them. The server is a tower in the
   arcade's northwest corner, wired to its eight terminals (the Wires button).
   It isn't in the middle of the room: the camera behind someone at a terminal
   is there. Two terminals given one slot are played one at a time.
2. **Copying and changing.** The three shown and set in build mode: a server's
   games, a terminal's server, game, slot, players and screen, a screen's input
   and look. Copying a terminal keeps its settings and gives it a new slot.
   *Built* (space protocol 1.51), with the owner's pointer to Resonite's wheel and
   inspector ([build_inspect.md](build_inspect.md)): the `clone` edit, `/clone`, the
   build wheel, and the panel's **Games**, **Screen** and **Everything about it**.
   Not built: who may play, which goes with passing the controls.
3. **A server on someone's node.** The same interface answered by a node: its
   folder of games, saves kept on it. The node away: the terminal says so.
4. **Changed code.** A game is changed by copying its package. A terminal's or a
   screen's own program is a WebAssembly one, run as live objects' and nodes'
   screens' are (metered, reaching nothing but its input).

5. **Other services** (§1): a database first, on the hub and then a node, for
   high scores and what outlives a game; then a game streamed from a node's
   graphics card, one player at a time, tried first on the owner's own.

Then passing the controls, and two players at once, are a terminal's rules, not a
game's (build_hub_areas.md).

## 5. To agree

1. **Whose games may be played where.** Proposed: a node's games only in places
   that let that node offer things (`offers`, as for stations and screens), and
   only from nodes the hub's admin has trusted, to begin with. Always sandboxed
   and with no network, as now.
2. **A copied terminal** begins a story of its own. Proposed: yes, unless given
   another's slot by name.
3. **Servers seen.** Agreed (the owner, 2026-12-27), and built: a tower in a corner, wired
   to its terminals, so the netmap shows the whole path.
4. **A stranger's server keeps saves,** so its owner can read them. Proposed: the
   terminal's panel says whose server it is before one plays.
