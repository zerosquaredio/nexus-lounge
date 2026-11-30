# Fishing pond (a type of its board's own)

A pond people cast into: a live object program whose values are of a
**type its board defines**, [`fishing.type.json`](fishing.type.json),
rather than one of the framework's shared types
([build_board_types.md](../../docs/development/build_board_types.md)). It
is the test of board types, slice 1.

**Its type** (`fishing.type.json`, published from the board's account as an
asset of kind `type`, keyed by the file's hash):

| Field | Label | Kind |
|---|---|---|
| `caught` | Fish caught | a number, 0 to a billion, fish |
| `last` | Last catch | one of trout, perch, pike, carp, eel, boot, nothing |
| `lastWeight` | Weighing | a number, 0 to 50 kg |
| `lastBy` | Caught by | text, 60 |
| `lastAt` | When | a time, at most 30 days old |
| `biggest` | Biggest yet | a number, 0 to 50 kg |
| `biggestBy` | Landed by | text, 60 |
| `biting` | Biting | yes or no |

Version 1, category `game`.

**Version 2** ([`fishing.type.v2.json`](fishing.type.v2.json), SHA-256
`7bf66e5b50427164c0660aa2e44b24fadc6623ac272dce66397677b3c7c56524`) has
the same fields and also shows as a shared `counter`: its `value` from
`caught`, its `unit` "fish" and its `label` "Fish caught"
([build_board_types.md](../../docs/development/build_board_types.md) §8).
The hub finds it compatible with version 1 ("now also shows as counter").
A board publishes it naming the version it follows:
`{ type: …/fishing.type.v2.json, follows: …/fishing.type.json, … }`, and
the program's manifest names version 2 as its `values`.

**Action:** `cast`, no arguments. Each cast catches a fish, a boot or
nothing, drawn from the time and who cast (the same cast at the same
moment always catches the same). The fish are biting at dawn and dusk
(5 to 8 and 17 to 20, UTC), when a fifth of casts come up empty rather
than half. A boot isn't counted as a fish. It keeps the count, the last
catch and the biggest as its working state.

**On a board** (ENiGMA½, `atProto.publishing.assets`), the type first, then
the program naming it by its file; the board publishes the program naming
the type's address:

```hjson
{
    type: "/enigma-bbs/config/programs/fishing/fishing.type.json"
    name: "Fishing pond"
    description: "What the pond has given up, and who caught it"
    themes: [ "fishing" ]
    licence: { id: "CC0-1.0" }
}
{
    program: "/enigma-bbs/config/programs/fishing/fishing.wasm"
    source: [
        "/enigma-bbs/config/programs/fishing/fishing.ts"
        "/enigma-bbs/config/programs/fishing/json.ts"
    ]
    name: "Fishing pond"
    licence: { id: "BSD-2-Clause", url: "https://opensource.org/license/bsd-2-clause" }
    manifest: {
        fetch: []
        values: { type: "/enigma-bbs/config/programs/fishing/fishing.type.json" }
        actions: [
            { name: "cast", label: "Cast a line", who: "near", say: "{by} casts a line into {object}" }
        ]
        build: {
            compiler: "assemblyscript@0.28.20"
            entry: "fishing.ts"
            options: [ "-O3", "--runtime", "stub", "--use", "abort=", "--maximumMemory", "16", "--exportStart", "_initialize" ]
        }
    }
}
```

and an object of it that runs only when someone casts:
`{ name: "pond", title: "The pond", program: …/fishing.wasm, input: {}, interval: "none" }`.
The hub takes it only for a board its admin names in `compute.boardTypes`.

**Build** (reproducible):

```
npm ci --ignore-scripts
npm run build
```

AssemblyScript 0.28.20 with `--runtime stub --use abort= --maximumMemory 16
--exportStart _initialize`, as the other programs. The build of this source
has SHA-256
`af329129b8fa66ecf762eb289db6d0f1c41392792746cb4210e84e39aff738f3`, which
the hub's tests check, building it with the hub's own source check too
(`hub/control/test/fishing_program.test.ts`). The type's file has SHA-256
`41340577f7a79e380d5822ac4fe9446f653d1d62e1a86b163eca3ecc35f01d32`.
`json.ts` is the weather program's, unchanged.

**Licence:** BSD 2-Clause, as the rest of this repository; the type's file
CC0.
