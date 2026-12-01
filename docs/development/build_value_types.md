# Value types for live objects

Status: Stage 1 built (2026-11-28); stages 2 and 3 designed, not built;
categories, tags and ratings (§5.1, §5.2) designed 2026-11-29, the shared
types' categories shown and a board's rating applied to its objects; things
for sale (§5.3) reserved in the design 2026-11-29
Last updated: 2026-11-29

A live object's program reports values: the weather object reports a
temperature, a sky and so on. A **value type** is the shape of those
values: a named, fixed list of fields, each with a kind and limits. The
[compute spec](compute.md) §1.1 calls them shared value types, and the
[live object slice](build_live_object_slice.md) built the first one,
`weather`. This document records how value types grow: more shared ones,
types boards define themselves, and how a popular board type becomes a
shared one.

## 1. What a type is, and isn't

- **A type is a shape, with no behaviour.** It's closer to a struct or a
  data schema (or an AT Protocol lexicon) than to a class. What an object
  *does* is its program, a separate part anyone can swap; what it *looks
  like* is its look. Two objects can share a type and have nothing else
  in common: one counts a door game's high scores, another follows a
  sports feed, and anything that reads scores works with both.
- **Knowing the type is what lets everyone else use the values.** The hub
  checks every update against the type's fields and limits and drops what
  doesn't hold, whoever wrote the program. Every view knows how to draw
  it (a map badge, a door line, a section on the object's page). And
  other features can read it: a place's rain from any weather object, a
  live event when a counter reaches a number.
- **No inheritance.** A type doesn't extend another. Instead, an object
  can have **several types** (a weather station that is also a counter),
  and a board's own type can say it **also shows as** a shared type (§4).
- **Every type has a category**, from a short list the framework keeps,
  and a board's type may add a few tags, so types can be found (§5.1).

## 2. Shared types

Shared types are defined by the framework, agreed as its other record
shapes are (development plan §6), published in the framework's schemas,
and known to every hub. Nobody has to use them, but they get the best
treatment everywhere:

- They work on **every hub, with no permission**; a board's own type works
  only where the hub allows that board's types (§4.3).
- **Every view draws them properly**; a board's type gets a plain table
  unless it says what it also shows as.
- **Other features are written against them**, so a board's type joins in
  only through "also shows as".
- **They're stable**, changed only by the framework's agreement.

The usual pattern: use a shared type when one fits; when none does, make
your own and point it at the nearest shared type.

### 2.1 The shared types (stage 1)

Every field is optional; a value outside its limits is dropped alone, and
names the type doesn't have are ignored. Text fields are plain text as
chat is (no control or direction characters), cut to their length.

**`weather`** (built with the slice; unchanged): `temperature` °C -90 to
60, `precipitation` mm 0 to 500, `code` WMO 0 to 99, `cloudCover` % 0 to
100, `windSpeed` km/h 0 to 500, `windDirection` ° 0 to 360, `isDay`,
`observedAt` (a time, not over a day old), `place` (text, 60).

**`counter`**: a number of something. "42 players online."

| Field | Kind and limits |
|---|---|
| `value` | a number, -10¹² to 10¹² |
| `unit` | text, 16: what is counted, as "players" |
| `label` | text, 40: what the count is, as "Online now" |

**`status`**: a short line and how it stands. "Server up," in green.

| Field | Kind and limits |
|---|---|
| `text` | text, 80 |
| `state` | one of `good`, `warning`, `bad`, `neutral` |
| `since` | a time, not in the future, not over ten years old |

The colour comes from `state`, never from the program: views choose
colours they can show to everyone (and the state is in words beside it,
for those who can't see colour).

**`gauge`**: a value within a range, drawn as a bar.

| Field | Kind and limits |
|---|---|
| `value` | a number, -10¹² to 10¹² |
| `min`, `max` | numbers, the same limits; 0 and 100 if not given |
| `unit` | text, 16 |
| `label` | text, 40 |

A gauge must have `min` below `max` and `value` between them; otherwise
all three are dropped.

**`price`**: an amount, and how it has moved.

| Field | Kind and limits |
|---|---|
| `amount` | a number, 0 to 10¹⁵ |
| `currency` | text, 10: a code or name, as "USD", "BTC", "credits" |
| `change` | a number, -100 to 100000: per cent over `period` |
| `period` | text, 16: as "24h" |
| `label` | text, 40: what is priced, as "Bitcoin" |
| `observedAt` | a time, not in the future, not over a week old |

A price is information, never an offer: nothing on the hub buys or sells.

**`chess`** (2026-11-29): a game of chess, for the chessboard
([build_object_actions.md](build_object_actions.md) §7.1): `board` (the
position as FEN, checked as such), `turn`, `state` (`waiting`, `playing`,
`check`, `checkmate`, `stalemate`, `draw`, `resigned`, `timeout`), `lastMove` (as
`e2e4`), `white` and `black` (the players' names), `moves`; and the
game's record (2026-11-29, §6.5 there): `history` (the moves in SAN),
`from` (where the record starts, if not the start), `result`, and an
offer standing (`offer`, `offeredBy`); and a clock (§6.6 there):
`timeControl`, `whiteClock`, `blackClock`, `clockSince`. A game is well defined
and played everywhere, so its type is shared rather than a board's.

**Their categories** (§5.1): `weather` is `weather`, `chess` is `game`,
`price` is `money`, `status` is `service`. `counter` and `gauge` are
general shapes, used for anything, so they are `other`: a board's type
that shows as one says its own category.

### 2.2 Objects with several types (stage 1)

A program's manifest names its type in `values`, as now, and may name up
to three more in `moreValues`:

```json
"manifest": { "fetch": ["…"], "values": "weather", "moreValues": ["counter"] }
```

The program sets its first type's values as now, at the top level, and
each other type's under its type's name:

```json
{ "temperature": 4.2, "code": 3, "counter": { "value": 12, "unit": "readings today" } }
```

So a program with one type is unchanged. Each type's values are checked
by that type alone. In the live model an object keeps `kind` and
`values` for its first type (so a viewer that knows only those still
works), and gains `kinds` (all its types, first first) and `more` (the
other types' values, by type). The map's badge shows the first type; the
page and the door show them all.

## 3. Identity and remixing

A type is identified by its **address**: whose account publishes it,
which record, and which version (its record's hash). For a shared type,
the address is its name, as the framework publishes it.

- **Remixing an object keeps its type.** Someone who takes your score
  object and changes its program, look or input, but still points at your
  type, has the same type: anything reading yours reads theirs.
- **Copying a type makes a new one**, even with every field the same. Two
  types can look alike and mean different things: a score where higher is
  better (bowling) and one where lower is (golf) have the same fields, so
  treating them as one would rank one of them backwards. A type means
  what its author said it means.
- **"Based on"** records where a copy came from (the type and its
  version), for credit, as a remix of art or a program is credited; the
  hub shows "based on …". It claims no compatibility: only "also shows
  as" does (§4.2).
- **A type never changes once published.** Changing it publishes a new
  version, still its author's; objects point at an exact version, so a
  type can't change under them, and they move to a new one when their
  owner chooses.

### 3.1 Changing a type over time (decided 2026-11-28)

The two kinds of type change by different rules: shared types without
version numbers, as AT Protocol's own schemas do, and board types with
one.

**What counts as compatible** is the same for both, and decided from the
fields alone:

| Compatible | Breaking |
|---|---|
| Adding an optional field | Removing or renaming a field |
| Widening a limit (a larger maximum, a longer text, a choice gaining a word) | Narrowing a limit, or a choice losing a word |
| Changing a label or description's wording | Changing a field's kind, unit or meaning (°C to kelvin; higher-is-better to lower) |
| | Making a field required |

A compatible change never breaks anything already built: every field is
optional, and a hub drops names it doesn't know and values outside its
own limits (as the hub does today), so an older hub or view shows a
little less of the new version and nothing more goes wrong. It won't draw
a new field until it is updated, as for any new field.

**Shared types change only compatibly, and have no version number.** A
breaking change makes a **new shared type**, with a new name (a
descriptive one rather than `weather2` where one fits), agreed as any
shared type is (§6); the old one stays readable. A version number would
invite breaking changes, and every hub, program and view would then have
to handle "counter version 1 or 2?" wherever it reads a counter. Holding
shared types to compatible changes means code written against one never
stops working. The framework's schemas record when each field was added.

**Board types carry a version number**, beside the hash that fixes each
version:

- **`version`**: a whole number, which must rise with each change; the
  hub refuses a version that doesn't. A hash says exactly which version
  something is, but not which is newer, and people can't read it. Pages
  show it ("Fishing catch, version 3"), and an object's owner sees when a
  newer version of its type exists.
- **The hub works out compatibility itself**, by the table above, from
  the old and new versions' fields: an author can't claim a compatible
  change that isn't. A compatible new version can be offered to the
  owners of objects using the old one, or taken up by itself where an
  object's owner has said so; after a breaking one, objects stay on their
  version until their owner moves them.
- A board type changes within its own account: a new version of the same
  record. A breaking change can keep its name and number on, since
  objects pin exact versions and the hub knows it's breaking; "also
  shows as" is checked again for each version.

## 4. Types boards define (stage 2)

### 4.1 A type record

A board publishes a type from its own account. **As built (slice 1,
2026-11-29), a type is an asset:** an `asset.item` of kind `type` whose one
version is a JSON file, keyed by the file's hash, rather than a record type
of its own; no board connects its account again, and a changed type is a
new record ([build_board_types.md](build_board_types.md) §1). Its name,
description, tags (`themes`), rating and credit are the record's; its
version, category and fields the file's. What it holds:

- a `name` and a short `description` ("Fishing catch: what's been caught
  in the board's fishing door today");
- a **`version`**, a whole number rising with each change (§3.1);
- **fields**, at most 16, each a `name` (`[a-z][A-Za-z0-9]{0,31}`), a
  `label`, and one of the kinds the hub already checks: a **number**
  (`min`, `max`, `unit`), **text** (`maxLength`, at most 200), a
  **choice** (a list of at most 16 words), **yes or no**, a **time**
  (how old it may be), or a **link** (reserved for offers, §5.3; not
  built);
- optionally **`basedOn`**: a type's address, for credit (§3);
- optionally **`showsAs`**: a shared type and which of this type's fields
  fill which of its fields ("`catch` is a counter's `value`");
- a **`category`**, from the framework's list, and optionally up to five
  **`tags`** (§5.1);
- optionally **self-labels**, AT's `labels`, giving the rating of the
  type's own text (§5.2).

An object's record may also say it is **`commercial`** (§5.3).

An object's record names its type by address and version; a program's
manifest names the shared types it sets, as now, or a board type by
address.

### 4.2 What the hub does with it

- **Checks values the same way** as for shared types: the checks are by
  kind (a number in its range, text within its length, a choice from its
  list), so they work for a type the hub has never seen. Nothing needs to
  run.
- **Keeps a copy of every type its objects use**, by hash. If the author
  deletes it, objects using it keep working until their owners change
  them, and their pages say the type was withdrawn by its author.
- **Draws it plainly**: the object's page as a table of labels and values,
  a door line (`Fishing catch: 12 fish, biggest 4.2 kg`), and a generic
  map badge with the first field.
- **Draws it as the shared type it also shows as**, when it says: the map
  gets a counter's badge, and features that read counters read it. This
  is the light form of extension: a board's type points at a shared type,
  rather than inheriting from it.
- **Moderates it**: its labels, description and tags are public text,
  checked, reportable and blockable as art is.

### 4.3 Permission and limits

- **Per board, set at registration and changeable by the hub's admins**,
  as for places (build_places.md §5): `none` (the default), `approve`
  (each new type waits for an admin or the admins' group), or `free`.
- **Limits** a shared type doesn't need, so nobody floods a hub: fields
  per type (16), the size of each, tags per type (5, each at most 32
  characters), and types per board (say 20, a hub setting).

### 4.4 Why board types are more limited

Not because they're second-class: a board type holds and checks values as
well as a shared one. The limits are on what other people's code can do
with it without being told what it means:

1. **Meaning.** A view can draw a field well only if it knows what the
   field means (that `code` is a WMO weather code, that a lap time is
   better lower). A view written last month doesn't know a type made
   today, so it shows labels and values.
2. **Other features** need the meaning too: a place's rain needs to know
   which field is the rain. "Also shows as" supplies it.
3. **Trust.** A shared type is reviewed once, by the framework; a board's
   comes from any account, so its text needs moderating and each hub
   decides whether to allow it.
4. **Stability.** A board's type can get new versions or be deleted, so
   the hub keeps copies.
5. **Cost and abuse.** The hub fetches, caches and checks whatever a board
   publishes, so there are limits on how much.

## 5. Finding types

There's no central registry, and none is needed. Each type lives on its
author's account, as their other records do; the network is public, so
anyone following it (the hub already does, through Jetstream) sees new
types as they're published.

- **Each hub indexes the types its objects use**, from boards it allows.
  That index is a cache, not an authority.
- **A catalogue of every type** can be built by anyone: an indexer that
  keeps what it sees and lets people search it ("is there a score type
  already?"). It decides nothing, like the directory.
- **Nobody holds every type ever published** unless a catalogue has kept
  them: authors can delete records, and the stream keeps about 36 hours.
  That's why the hub keeps its own copies (§4.2).

### 5.1 Categories and tags (designed 2026-11-29)

A type's name and description are free text, so a search over them alone
is weak. Two more fields help, one fixed and one free:

- **`category`**, which every type has: one of a short list the framework
  keeps. To begin with, `game`, `weather`, `money`, `service` (whether
  something answers, and how it stands), `sensor` (readings from a
  device), `social` (people, posts, presence), `place` and `other`. It's
  the filter people can rely on ("game types only"), and since it's chosen
  from a list it needs no moderation.
- **`tags`**, on a board's type only: up to five, each lowercase
  `[a-z0-9-]`, at most 32 characters, as "fishing" or "high-score". They
  are public text, moderated with the type's other text (§4.2). A tag
  says what the category can't; it doesn't replace it.

**The list of categories grows, and never shrinks.** In the record's
schema `category` is a string with `knownValues` (AT lexicon's open list),
not a closed `enum`, so adding one breaks no record and no code. Then:

- **A hub or view that doesn't know a category yet** treats it as `other`
  until its next update, as it drops a value name it doesn't know.
- **A category is only added**, never renamed or removed: a type using it
  would break. One that's been superseded stays valid; the framework
  recommends the newer one, and catalogues may list the old under it (if
  `sport` splits from `game`, types already in `game` stay there).
- **A new category comes from tags**, as a shared type comes from board
  types (§6): when a tag is common across many boards' types and none of
  the categories fits them (many `music` types in `other`), someone
  proposes it through the framework's usual agreement, and it's added to
  the schema's list. Hubs take it up with their next update.
- **The list grows slowly.** A category is added when a tag is common
  across many boards and fits no category already there. Eight to fifteen
  stay useful as a filter; sixty would be another cloud of tags.

**How a search ranks them.** What a type says it is most reliably is
what it points at: "also shows as" (`showsAs`) a shared type, then
"based on" (`basedOn`) another type. A catalogue, or a hub's index, ranks
those first, then the category, then tags, then the name and description.
Several types tagged alike (three `score` tags) are also how §6's
noticing starts.

**The shared types' categories are shown** on their objects' pages (built
2026-11-29): "of the shared type `chess` (category: game)"; `other` goes
unsaid.

### 5.2 Adult content: a rating, not a category (designed 2026-11-29)

Adult content isn't a category or a tag. The hub spec (§5.4) keeps the two
apart on purpose: tags and categories are for finding things and are
never used to decide access, while a **rating** (`general`, `mature`,
`adult`) is a short fixed list because access depends on it. A game can be
for all ages or adult, so "adult" is a different question from "game", and
a type needs both answers.

- **A board's type carries self-labels**, as AT records do (`sexual`,
  `porn` for adult; `nudity`, `graphic-media` for mature), for its own
  text: its name, description, labels and tags. Ordinary AT apps then see
  it as the network labels anything.
- **An object's rating is the highest of** its own self-labels, its
  type's, its look's assets', and its board's listing (hub spec §5.4), so
  a missing label never lets anything through. A rating or label the hub
  doesn't understand counts as `adult`, as for listings.
- **A hub shows an object only where its rating is allowed**: on the hub
  as a whole (`directory.ratings`), and in each space as places come.
  Visitors not signed in see `general` objects only.
- **Catalogues and a hub's index filter by rating** as the directory does,
  before category or tags: a search on a general hub never offers an adult
  type.

**Built now (2026-11-29): the board's part.** A board whose listing is
rated above what the hub shows shares nothing there: not its live objects,
nor its art or models (before, a board's own rating wasn't applied to
them, only each piece's). The types' and objects' own self-labels come
with board types (stage 2).

### 5.3 Things for sale (reserved 2026-11-29; not built)

Whether a hub shows things for sale is the hub's choice, so the design
keeps room for it now, before board types and objects are published
without it. "For sale" is neither a category (it is a fact about one
thing, not a shape: a model, a chess set or a door game may each be for
sale or not) nor a rating (it doesn't decide who may see something). It
is a **declared property**, as a rating is, with a **hub setting**.

- **Declared.** An object's record says **`commercial: true`** when it
  offers something for sale, or points people to buy something; a board's
  listing may say it of the whole board, and then it holds for all its
  objects. Honest by default, as labels are, with reports and the admin's
  blocks for the rest (hub spec §5.4).
- **Known from its type.** An object of the shared **`offer`** type
  (below) is commercial whatever its record says.
- **The hub's setting**, beside `directory.ratings`: `commercial` is
  `none` (the default), `channels` (only in places set for trading, as
  `#trade`, once places carry objects) or `all`. A hub that doesn't allow
  them never takes commercial objects, where it already leaves out a board
  rated above it (`Directory.shown`, and the live model's list).
- **At registration**, on a hub that cares, a board confirms that it marks
  anything for sale, as it confirms its rating.
- **The link kind**, new to value types: HTTPS only, at most 500
  characters, shown with its host in plain sight, with
  `rel="sponsored nofollow ugc"`, and, if the hub says, only to hosts it
  allows, as a program's fetches are. Credit links on looks are the
  pattern.
- **Payment never passes through the hub.** The hub shows an offer and
  links out to the seller; it buys, sells and holds nothing (vision §4.2).

Nothing else changes: an offer's category is `money`, ratings stay apart
(an adult offer is rated adult as anything is), and programs, the live
model and the map are as they are.

**What's for sale: things for the world, and work on them.** 3D models,
skins, environments, art, audio and other assets, and commissions: a
model or skin made for one person, custom design. Physical goods are out:
the places that sell them do it far better, and the hub's terms say
offers are for things used in the world.

**The `offer` type:**

| Field | Kind and limits |
|---|---|
| `kind` | `asset` (a model, skin, environment, art, audio) or `commission` |
| `text` | text, 200: what is offered |
| `amount`, `currency` | as the `price` type's; for a commission, the price it starts from (`from`, yes or no) |
| `seller` | the selling account (a DID), shown by its handle |
| `link` | a link (above): where it is bought or commissioned |
| `available` | yes or no: whether it is still offered |
| `ends` | a time, at most 90 days ahead: the offer lapses by itself |
| `preview` | for an asset, its preview asset; for a commission, up to four pictures of past work (assets by hash) |

An offer past its end, or not available, is shown as ended, then dropped
from searches. Its look is its preview.

**Copying can't be prevented, so the design doesn't pretend to.** Anything
a viewer draws is on the viewer's machine already, and can be copied;
every system that draws on the viewer's side has found the same (Second
Life's copy permissions had "copybot" tools). On AT there is more: every
record and blob in an account is public. What works instead:

1. **A preview, never the product.** An offer shows a preview: renders, a
   turntable, a lower-detail model, a watermarked skin. It's an ordinary
   asset, rated, moderated and licensed "preview only". The product goes
   from seller to buyer off the hub, through the seller's own shop or a
   store of their choosing. **A paid asset is never published to AT**:
   there it would be free to anyone who looked. A copied preview is only
   a preview.
2. **The licence is the protection.** A product's licence says what a
   buyer may do; a copy in the world is a takedown claim for its seller,
   handled as other complaints of copying are (the hub's DMCA agent, if
   it has one).
3. **Provenance, in plain sight.** Every asset is signed by its author's
   account, so the hub always shows whose it is; a copy republished shows
   its copier, and the original was first. And a seller may publish a
   **licence grant** from their own account: "this account may use this
   asset, from this date" (a later record of its own, useful beyond
   sales, for gifts and any licensed asset). A buyer's avatar wearing the
   skin can then show "licensed from Ana", checkable by anyone, with no
   payment near the hub. Paying is a courtesy where copying is easy; the
   design makes the courtesy visible, so an unlicensed copy stands out by
   lacking it.
4. **Cheap enforcement.** The hub refuses an exact copy (the same hash) of
   an offer's preview published by another account; reports have a
   "copied from …" reason naming the original; admins act on licence
   complaints. A changed copy gets past the hash, which is why the first
   three matter more.

**Reports.** On commercial objects only, a report reason **"scam or
misleading offer"** (money taken and nothing given, a fake shop, a link
that isn't what it says, selling under another board's or the hub's
name), with an optional note, ahead of spam in the admin's queue. The
admin can turn off a board's commercial objects without blocking the
rest of it.

**Before a hub turns it on**, its terms of service need a section on
offers: that the hub shows them but is no party to any sale, that they
are for things used in the world, and what licence grants mean.

### 5.4 Things wanted (designed 2026-12-01; not built)

The mirror of an offer: someone asks for something to be made or sold to
them (a professional-grade model, sound effects, a custom skin), with a
brief, concept drawings, and optionally the price they have in mind.
Everything §5.3 decided holds for it as written: it is **commercial**, so
a hub shows it only where its `commercial` setting allows; payment never
passes through the hub; it is for things used in the world (assets and
commissions), never physical goods; and its reports and terms are
offers'.

**The `wanted` shared type**, beside `offer` (one type with a direction
would muddle their fields):

| Field | Kind and limits |
|---|---|
| `kind` | `model`, `skin`, `environment`, `art`, `audio` (sound effects, music, voice) or `other` |
| `text` | text, 200: what is wanted, in a line |
| `budget`, `currency` | optional, as the `price` type's: the price the buyer has in mind |
| `openToOffers` | yes or no: whether the budget is a starting point (or, with no budget, that sellers name their price) |
| `licence` | `personal`, `commercial` or `exclusive`: the use the buyer wants of the product |
| `buyer` | the asking account (a DID), shown by its handle, with how old the account is |
| `contact` | `dm` (a Bluesky direct message to the buyer) or a link (§5.3's link kind) |
| `state` | `open`, `filled` or `closed` |
| `ends` | a time, required: 7, 14, 30 (the default), 60 or 90 days from when it is posted |
| `references` | up to four pictures: concept drawings, sketches, examples (assets by hash) |

The **brief** is the record's description, up to 2,000 characters,
beside the values, as an asset's description is: longer than any value
field, shown on the request's page, plain text.

**References are ordinary assets:** rated, moderated, licensed (a
buyer's own sketch, or "reference only"), and checked for copies as any
art is (§5.3, 4). A reference that is someone else's work is a copy
report like any other.

**Ending, as listings do.** A request always has an end date, shown as a
countdown ("ends in 5 days"). The buyer may end it early as `filled` or
`closed`, or extend it, to at most 90 days from the moment they do: it
never stays open unless someone keeps deciding it should. Ended, it shows
as ended for a week (sellers who were looking see what became of it),
then drops out of searches; the record stays in the buyer's account
unless they delete it. There is no auction and no winner: ending only
stops it being shown as open. The hub never decides who gets the work.

**Risks of its own:**

- **Asking for others' work:** "wanted: the models ripped from game X",
  or a commission copying a known character to sell. A report reason
  **"asks for copies of others' work"**, and a line in the terms; the
  admin removes such a request as they would an infringing asset.
- **Buyer scams:** the overpayment trick, or free "samples" demanded
  before paying. The page shows the buyer's account age, and "scam or
  misleading offer" (§5.3) covers requests too.
- **Exclusive licences in a public place:** whatever is published to AT
  is public. An exclusive licence covers the product, delivered off the
  hub; previews and references shown in the world are not exclusive, and
  the terms say so.

**Stages:**

1. **Requests:** the `wanted` type, its end date and states, its page,
   the reports, and sellers reaching the buyer by DM or the buyer's link.
2. **Answers:** a seller publishes an ordinary `offer` (§5.3) from their
   own account with an **`answers`** field naming the request (its
   address). The hub lists the offers answering a request under it, each
   linking to its seller's page: the buyer compares them side by side,
   and others see the request is being answered. An answer stays the
   seller's record: deleted, it leaves the list. As replies on Bluesky,
   anyone can point an offer at any request, so the buyer can hide an
   answer from their request's page, the admin can remove one, and the
   usual reports apply. An offer can't answer a request that has ended,
   and an answer lapses with its request.

## 6. Board types becoming shared

1. **Noticing.** Hubs' indexes, and catalogues, show which board types
   many boards' objects use, and which look alike: several "score" types,
   or several types sharing a tag, are the signal.
2. **Proposing.** Someone proposes it, through the framework's usual
   agreement on record shapes, which settles what the versions disagree
   on (whether higher is better).
3. **Adopting.** The framework publishes the shared type from the
   project's account, normally modelled on the most-used version and
   `basedOn` it, crediting its author. It publishes its own copy rather
   than pointing at the board's, which its author could change or delete.
4. **Moving over, with nothing breaking.** Objects using the board type
   keep it and keep working; the board can add "also shows as" the new
   shared type, so they draw well at once, and authors switch when they
   like.
5. **Reaching hubs** with their next update; until then, a hub shows those
   objects as it shows board types.

**Changing a shared type** afterwards follows §3.1: compatible changes
(an optional field, a wider limit) are agreed and published as changes to
the same type; anything breaking becomes a new shared type.

Shared types are retired the same way, in practice by recommending a newer
one: an old type stays readable, since removing it would break objects.

## 7. Stages

1. **Built (2026-11-28):** the four shared types (`counter`, `status`,
   `gauge`, `price`), checked by the hub, drawn on the map, the object
   page and the door; `moreValues`, objects with several types; the
   manifest schema; and a first program of a new type,
   [`programs/status`](../../programs/status/README.md), which says
   whether a web page answers. A hub shows it once a board publishes it
   and the admin vets it.
2. **Board types:** the type record, checking by kind, the hub's copies,
   the plain view, `showsAs`, `basedOn`, the permission and limits, and
   `category`, `tags` and self-labels (§5.1, §5.2). The shared types'
   categories (§2.1) are shown on their objects' pages already. **Slice 1
   built (2026-11-29;** [build_board_types.md](build_board_types.md)): the
   type as an asset, checking by kind, the hub's copies, the plain view,
   the permission and limit, category, tags and rating, and a test
   program, [`programs/fishing`](../../programs/fishing/README.md).
   **Slice 2 built (2026-11-30):** `showsAs` (fields of the type, or fixed
   values, filling a shared type's, worked out by the hub), versions
   checked as rising with the compatibility check of §3.1 and a newer
   version found and shown, and board types in `moreValues`
   ([build_board_types.md](build_board_types.md) §8).
3. **Custom looks:** a board's own badge as a layout of fixed building
   blocks (which fields, where, which colours from the views' own), never
   code: drawing code sent to every viewer is a security problem in every
   viewer.

Changing types over time (§3.1) needs nothing built in stage 1: the hub
already drops names it doesn't know and values outside its limits. Board
types' `version` and the hub's compatibility check come with stage 2.

## 8. Open questions

- Number formatting across languages and currencies (the views use the
  viewer's locale for numbers, and show `currency` as given).
- Whether a `history` (the last few readings, for a sparkline) belongs in
  a type or in the object (compute §10 keeps feeds' history with the leaf).
