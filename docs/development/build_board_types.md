# Build spec: board types, slice 1

Status: built 2026-11-29 (hub `5250c25` and the fishing pond, fork
`a4bcfb44`); deployed 2026-11-30, test2's fishing pond on the public hub
Last updated: 2026-11-29

The first slice of stage 2 of [value types](build_value_types.md) (§4,
§5.1, §5.2): a board publishes a value type of its own, the hub reads it,
keeps a copy, checks its objects' values by it, and shows them plainly on
the object's page, the map and the door. Until now an object's values
could be only of the framework's shared types (`weather`, `counter`,
`status`, `gauge`, `price`, `chess`).

## 1. Decisions

**1. A type is an asset.** A board publishes a type as an `asset.item`
record of kind `type`, with one version of form `type`: a small JSON file
(§2) as a blob. The record's key is the file's SHA-256, as for every asset,
so a type is named by its content, and the hub checks the file it fetches
against that hash. This replaces the separate `object.type` record that
value types §4.1 sketched:

- **No board connects its account again.** A board's permission names its
  record types exactly; `asset.item` and files are in it already, a new
  record type isn't (fork `core/atproto/const.js`).
- **A type never changes once published** (value types §3) holds by
  itself: a changed file is a new hash, so a new version is a new record.
  Its `source` (a strongRef, as any asset's) names the version before, or
  the type it was based on.
- **What assets already have, a type gets:** a name and description, free
  tags (`themes`), a `rating` and self-labels, a licence, credit, blocking
  by hash, and the source check's way of fetching from any account.

**2. A program names a board type by its address**, in place of a shared
type's name: `"values": "at://<did>/<prefix>.asset.item/<sha256>"`. That
pins one exact version. A board type is a program's first type only in
this slice; `moreValues` stay shared types. In the fork, a sysop writes
`"values": { "type": "path/to/the.type.json" }`, and the fork fills in the
address (its own account, the file's hash) when it publishes.

**3. Permission per board, as for programs.** `compute.boardTypes` names
the boards whose objects may use board types, each `approve` (the type's
hash must be in `compute.types`, as programs are vetted in
`compute.programs`) or `free`; a board not named is `none`. The hub admin
sets it in `hub.json`; asking at registration comes later.
`compute.perOwner.types` (20) is the most board types one board's objects
use.

**4. The hub keeps a copy of each type its objects use**, by hash, beside
the programs, and reads its record again with its program's (hourly, and
when its publisher's records change). A type whose record is gone is
**withdrawn**: its objects keep working on the copy, and their pages say
the type was withdrawn by its author. A type blocked by hash, from a
refused account, or rated above what the hub shows (value types §5.2)
takes its objects off the hub.

**5. Checking by kind**, with the code that checks the shared types: a
number within its range, text within its length (plain, as chat is), a
choice from its words, yes or no, a time no older than it allows. Nothing
of the board's runs on the hub but the program, as now.

**6. The plain view.** The live model's object carries its board type's
name, version, category and fields' labels and units (`boardType`, §4);
the page shows a table of labels and values and a section on the type;
the map and the door write `Label value unit` for each field set, and the
map's badge shows the first one.

**Not in this slice:** "also shows as" (`showsAs`), versions' numbers
checked as rising and the compatibility check (value types §3.1), board
types in `moreValues`, asking at registration, reporting a type, custom
looks (stage 3), and the link kind (§5.3 there).

## 2. The type's file

JSON, at most 16 KB, `application/json`:

```json
{
  "version": 1,
  "category": "game",
  "fields": [
    { "name": "caught", "label": "Fish caught", "kind": "number", "min": 0, "max": 1000000, "unit": "fish" },
    { "name": "last", "label": "Last catch", "kind": "choice", "of": ["trout", "perch", "pike", "boot"] },
    { "name": "lastBy", "label": "Caught by", "kind": "text", "maxLength": 60 },
    { "name": "biting", "label": "Biting", "kind": "boolean" },
    { "name": "lastAt", "label": "When", "kind": "time", "maxAge": 604800 }
  ]
}
```

| Key | Rule |
|---|---|
| `version` | a whole number, 1 to 1,000,000 |
| `category` | from the framework's list (value types §5.1); one the hub doesn't know shows as `other` |
| `fields` | 1 to 16, each `name` once |
| `name` | `[a-z][A-Za-z0-9]{0,31}` |
| `label` | text, 40; the name if not given |
| `kind` | `number` (`min` below `max`, both within ±10¹⁵; `unit`, text 16), `text` (`maxLength`, 1 to 200), `choice` (`of`: 1 to 16 words, each `[a-z0-9][a-z0-9-]{0,31}`, once), `boolean`, `time` (`maxAge`: seconds, 60 to ten years) |

A file that breaks a rule is refused whole, with the reason, so its author
learns of it rather than seeing a field go missing.

From the `asset.item` record: `name` (60), `description.short` (300),
`themes` as its tags (the first 5 that are lowercase `[a-z0-9-]`, at most
32 characters), `rating` and its self-labels, `licence`, `credit`, and
`source`, shown as "based on".

## 3. The hub

- `board_types.ts`: the file and record read and checked
  (`typeFileOf`, `typeRecordOf`), the kept type (`KeptType`), its fields as
  the specs `checkValues` takes.
- `board_objects.ts`: a manifest's `values` may be a board type's address;
  taking a program takes its type (permission, rating, hash, size within
  the board's hourly fetch allowance); rechecking a program rechecks its
  type's record (withdrawn, its name or rating changed); `objects()` leaves
  out an object whose board may not use its type, or whose type is
  blocked, refused or rated above the hub; `types.json` beside
  `programs.json`, and the file under `files/`.
- `object_types.ts`: `checkValues` takes a type's specs, so board types
  check as shared ones do.
- `live_objects.ts`: values checked by the board type's specs; the
  entity's `boardType`.
- `object_page.ts`, `map_page.ts`: the plain view.
- `config.ts`: `compute.boardTypes`, `compute.types`,
  `compute.perOwner.types`.

## 4. The live model

An object of a board type has `kind` set to the type's address, and:

```json
"boardType": {
  "name": "Fishing pond", "version": 1, "category": "game",
  "fields": [ { "name": "caught", "label": "Fish caught", "unit": "fish" }, … ],
  "withdrawn": false
}
```

A viewer that doesn't know `boardType` shows the object's title, as it
shows any type it doesn't know.

## 5. The fork

- `core/atproto/assets.js`: an entry `{ "type": "path.type.json", "name",
  "description", "themes", "rating", "licence" }` is published as an
  `asset.item` of kind `type`, its file checked first (JSON, the rules of
  §2 in brief); a program's manifest may give `"values": { "type": path }`
  (or the address itself), published as the address.
- `core/atproto/hub_space.js`: the door's line for a board type, from
  `boardType`.

## 6. The test: a fishing pond

`programs/fishing`: a program of a board type (`fishing.type.json`, the
file of §2) with one action, `cast`. Each cast catches something or
nothing, from the time and who cast; it counts the catch, says what and
who, and whether the fish are biting (at dawn and dusk, UTC). Published
from test2, which the hub's `compute.boardTypes` names `free`.

## 7. Stages

1. The hub: reading, keeping and checking types, the permission, the
   plain view, with tests.
2. The fork: publishing types and resolving a manifest's type.
3. The fishing pond, its type and program, built and tested.
4. Deployed: the hub, the fork's image, test2's config and `hub.json`
   (each with the admin's say).

## 8. Slice 2 (built 2026-11-30: hub `bbe0492`, fork `b95d898f`, `follows` `d8e6b930`; deployed 2026-11-30, the pond on its type's version 2)

**"Also shows as."** A type's file may say which shared type it also
shows as, and which of its fields fill that type's, or a fixed value:

```json
"showsAs": { "type": "counter", "fields": { "value": "caught", "unit": { "is": "fish" }, "label": { "is": "Fish caught" } } }
```

- Each shared field named is filled from a field of this type of a kind
  that fits (a number from a number, text from text or a choice, a choice
  from a choice whose words are all the shared one's, yes or no, a time),
  or a fixed value (`is`), checked by the shared field's own limits. A
  file whose `showsAs` doesn't fit is refused whole, saying why.
- The hub works the shared type's values out of the object's after each
  run, and checks them by the shared type, as if the program had set
  them. The live model carries the shared type in `kinds` and its values
  in `more`, so anything that reads counters reads it, and `boardType`
  says `showsAs`. The map draws the shared type's badge; the sentence, the
  door and the page keep the board type's own words, and the page says
  "also shows as `counter`". A program that sets the shared type itself
  (in `moreValues`) is taken at its word, and nothing is worked out.

**Versions.** A new version of a type is a new record whose `source`
names the version it follows, from the same account. When the hub takes a
type that follows one (kept, or fetched as any type is):

- **Its version must rise** above the one it follows, or the type is
  refused.
- **The hub works out whether it is compatible**, by value types' §3.1
  table, from the two files' fields alone: adding a field, widening a
  number's range, a text's length, a choice's words or a time's age, and
  changing a label are compatible; removing or renaming a field, changing
  its kind or unit, and narrowing a limit break. The type's page names
  each change and whether it breaks.
- **A newer version is found**: when the hub reads a kept type's record
  again (hourly), it lists the author's assets for a type that follows
  it, and says on its objects' pages that a newer version exists, and
  whether it is compatible. Objects stay on the version their program
  names until its author moves them (by naming the newer one).

`source` naming another account's type is credit only ("based on"), with
no version check.

**Board types as a program's other types.** `moreValues` may name board
types by their address, as `values` may, at most three types in all
beyond the first. The program sets each one's values under its address,
as it sets a shared type's under its name. Each is taken, permitted,
checked and counted as the first is; the live model's `boardTypes` says
how to show each (by address), beside `boardType` for the first.

**The fork:** `moreValues` entries may be `{ "type": path }`, resolved
as `values` is.

**Not in this slice:** asking at registration, reporting a type, custom
looks (value types stage 3), the link kind.
