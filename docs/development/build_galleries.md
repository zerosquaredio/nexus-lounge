# Galleries: One Index Format for Every Gallery

A draft for review (2026-12-17). Step 1, the hub reading a gallery tree and importing its own library from it, is built (§11); step 2, `/me/deck` and `/me/look` drawn from its galleries, too (§12).

**What this is for.** Every page that shows models to look through or
choose from, in one format that people can edit by hand:
- the hub's library;
- the looks and decks people choose (`/me/look`, `/me/deck`);
- a board's gallery;
- a node's models (`/me/models`).

A gallery says which models are shown and in what order, under which
headings, whose each is, and how each is shown: its height, the
backdrop, how strongly it glows, which animation plays, which of its
options are set. The hub uses gallery files for its own library, and
boards and people write their own for theirs.

**The owner's direction (2026-12-17):**
- one format for every library page and gallery;
- people can edit it by hand, with section headings and comments saying
  how to add, change and set up models;
- a blank template to start from;
- galleries can include one another, so a library or node can have one
  top index pointing to an index in each category's folder, or one big
  index pointing to models in folders directly, as its owner likes;
- one model can appear several times, with different options set.

## 1. Why a format of its own

Today there are five partial lists, each made for one page, and none of
them gives order or display settings:

1. **The hub library's import list** (`library.json`, `hubctl library
   import`): names with variants (file, words, credit, icon, height).
2. **The offered looks' list** (`looks/figures/figures.json`): file, title,
   icon and credit per look.
3. **A board's gallery:** each model an AT record (`asset.item`, a model
   and a preview picture).
4. **A node's models:** the model files in its folders, with a picture of
   the same name beside each.
5. **The catalogue record** in [assets.md](assets.md) §3.3
   (`nexus.cyberspace.asset.catalogue`): sketched, never built.

The display settings are scattered too:
- inside the model file: flipbook screens, a door's "opens", look options;
- in library entries and board records: heights;
- on a place: its sky colour;
- on the viewer: the light or dark backdrop, which is a button.

The gallery format gathers what a page needs about each model into one
file, and leaves in the model only what belongs to the model itself.

## 2. The file

- **HJSON** ([hjson.github.io](https://hjson.github.io)): JSON for people
  to edit by hand.
  - comments: `#` or `//` to the end of the line, and `/* ... */`;
  - no quotes needed around names or most words;
  - no commas needed at the ends of lines.

  **One rule to know:** an unquoted value runs to the end of its line. So
  each field goes on its own line, and inside `{ }` or `[ ]` written on
  one line, every word is quoted: `tags: [ "cyberpunk", "glowing" ]`.
  Unquoted there, the first word would swallow the rest of the line,
  closing brace and all. The template says so at its top. A reader warns
  where a value looks swallowed: a word ending in `}` or `]`, or one that
  holds `, name:`.

  Plain JSON is valid HJSON, so tools may write JSON. BBS sysops already
  edit HJSON (the board software's own settings), and the board, the hub
  and the nodes all run on Node, which has a small, dependable HJSON
  reader. The alternative is TOML, with true `[section]` headings; see
  question 1 in §9.
- **Named `gallery.hjson`.** A folder's own gallery uses that name, so
  anyone looking through the folders can find it. An include may name any
  file ending in `.hjson`.
- **UTF-8,** at most 256 KB a file.

### 2.1 Its shape

```hjson
{
  # Which version of this format the file is written in
  format: 1

  # What the gallery is, shown at its top
  title: Cyberdecks
  about: Decks to carry: hovering ones, and ones worn at the hip.
  by: The Cyberspace Nexus hub

  # How everything in it is shown, unless a section or a model says
  # otherwise (§4)
  show: {
    backdrop: "#0b0f10"
    glow: 1
    spin: true
  }

  # The models, in the order they're shown. Each item is a heading, a
  # model, or another gallery file brought in at that point (§3)
  items: [
    { heading: "Hovering decks", about: "They float beside their owner." }
    {
      model: hover/cyber-core.glb
      title: Cyber Core
    }
    { include: "hip/gallery.hjson" }
  ]
}
```

An item is exactly one of these three kinds. Which kind it is comes from
its first field: `heading`, `model` or `include`. The order of `items` is
the order on the page, includes being expanded where they stand.

### 2.2 Paths

- **A path is relative to the file it's written in,** with forward
  slashes: `hip/sci-fi-tablet.glb`, `../pictures/tablet.png`.
- **It may not leave the gallery's root:** the folder of the top file the
  page reads.
  - `..` may go up only as far as that root;
  - no absolute paths, no drive letters, no addresses.
- **What a path names depends on where the gallery lives:**
  - on a node, a file in its shared folders;
  - on a board, one of the files the board publishes;
  - in the hub's library, a file in the library folder it's imported from.

  Everything is fetched as that place's files are already fetched, with
  the same checks.
- **Exceptions in a node's or board's gallery,** which may point outside
  it:
  - `hash:<sha256>`: a file the hub already has (one of its library's,
    or a board's);
  - `library:<name>`: a hub library name, its default variant;
  - `library:<name>#<n>`: a hub library name's variant `n`.

  So a person's gallery can list the hub's decks without copying them.

## 3. Including other galleries

`{ include: "furniture/gallery.hjson" }` brings in another file's items at
that point.

- **An include may add a heading:** `{ include:
  "furniture/gallery.hjson", heading: "Furniture" }`. Its file's own `title` becomes the heading where
  it gives none.
- **An included file's `show` applies to its own items,** over the
  including file's (§4).
- **Paths in an included file are relative to that file.** A category
  folder's index therefore moves, and works on its own, as its folder
  does.
- **Limits:**
  - includes nest at most **6 deep**;
  - at most **64 files** in one gallery tree;
  - at most **2,000 items** once expanded.

  Over a limit, the rest is left out and the page says so.
- **A file included twice** (a loop, or the same category listed under
  two headings) is shown where it first appears, and only there. The page
  notes the repeat.
- **An include that can't be read** (missing, too large, not HJSON, or a
  later `format` than the reader knows) is skipped with a note where it
  would have been. The rest of the gallery still shows.

So both ways of arranging work:
- **One top index with an index in each category folder:**
  `gallery.hjson` includes `avatars/gallery.hjson`, `decks/gallery.hjson`,
  `furniture/gallery.hjson`, and so on.
- **One big file:** a single `gallery.hjson` naming every model across
  the folders, with `heading` items between the groups.

## 4. How a model is shown (`show`)

`show` can be set at four levels. Each level overrides the one before it:
1. the hub's defaults;
2. the gallery file's `show`;
3. the latest heading's `show`, until the next heading;
4. the model's own `show`.

| Field | What it is | Values | Default |
|---|---|---|---|
| `backdrop` | Behind the model on the stage | `"#rrggbb"`, or a picture's path | the page's dark stage |
| `light` | How bright the stage's light is | 0.25 to 2 | 1 |
| `glow` | How strongly its glowing parts glow | 0 (off) to 3 | 1 |
| `spin` | Turning slowly on the stage (a Spin button beside it turns it off and on; a model may ask to start still, `viewerSpin: false` in its scene's extras, which an entry's `spin` overrides) | `true` or `false` | `true` |
| `animation` | The clip played on the stage | a clip's name | `idle`, else the first |
| `view` | Where the camera starts | `front`, `three-quarter`, `side`, `back`, `top` | `three-quarter` |
| `zoom` | How close the camera starts | 0.5 to 2 (1: the whole model) | 1 |

These only affect how the gallery's stage and pictures show a model. In
the world, a thing is drawn by its place's light. A gallery's `glow` and
`backdrop` don't change how it looks in a room.

## 5. A model's entry

| Field | What it is | Notes |
|---|---|---|
| `model` | The model file | §2.2. `.glb` or `.vrm`. Required |
| `title` | Its name on the page | Up to 60 characters. Required |
| `words` | A line about it | Up to 280 characters |
| `for` | What pages offer it for | `look` (`/me/look`), `deck` (`/me/deck`), `thing` (the build bar, `/space/library`), `room` (a place's shell), `show` (only shown, the default). One value, or a list |
| `kind` | For decks: hovering or worn | `hovering`, `hip`, `forearm` |
| `picture` | Its picture on the strip and the map | A PNG, JPEG or WebP path. Where none is given, a file of the model's name with a picture ending is used if there is one |
| `height` | How tall it's drawn, in metres | 0.1 to 10. A look's is the wearer's own if they set one |
| `facing` | Degrees it's turned so its front faces the viewer | -180 to 180 |
| `options` | Which of its options are set | `{ Build: "Slim", Wings: "Large" }`: the option's name and the choice's label, as its file gives them (build_avatars.md, look options). Options not named stay at their default. For a look, these are where the wearer starts |
| `credit` | Whose it is | `{ by, url, licence, licenceUrl, changes, text }`. `text`, where given, is the whole credit line as its maker asks it written, shown as it is in place of "title by maker (changes)". `licence` is an SPDX name (`CC-BY-4.0`, `CC0-1.0`) or the maker's own words. `changes` says what was changed from the original, as CC BY asks |
| `tags` | Words to find it by | Up to 12, each up to 30 characters |
| `rating` | For people to filter by | `general` (the default), `mature`, `adult` |
| `show` | How it's shown | §4 |
| `id` | A name for this entry | Letters, numbers and `-`. Optional. Lets a person's choice ("the deck I carry") name this entry, not the file. Needed where one file appears more than once |

**The same model more than once.** Give each entry its own `id` and its
own `options` or `show`:

```hjson
{
  model: revali/revali-dusk.vrm
  id: revali-dusk-slim
  title: Revali, dusk
  options: { Build: "Slim" }
}
{
  model: revali/revali-dusk.vrm
  id: revali-dusk-winged
  title: Revali, dusk, large wings
  options: { Wings: "Large", Tail: "Fan" }
}
```

The page loads the file once and shows it set up each way.

## 6. Who reads what

- **The hub's library.**
  - Today: `hubctl library import` and `hubctl look import` read
    `library.json` and `figures.json`.
  - Instead: `hubctl gallery import <gallery.hjson>` reads one gallery
    tree. Every entry is added to the library, and its order, headings
    and `show` settings are kept.
  - The two old lists stay readable until their files are moved over,
    and a converter writes a gallery from each.
- **The hub's pages** draw from the library's galleries: `/space/library`,
  the build bar's kinds, `/me/look`'s offered looks, `/me/deck`.
  - Each page offers the entries whose `for` it takes, in gallery order,
    under its headings, on the chooser's stage and strip.
  - The stage follows `show`; `options` set the model's starting choices.
- **A board's gallery** is a `gallery.hjson` among the files it
  publishes.
  - Its entries' paths name those files.
  - The hub reads it in place of today's one AT record per model, which
    stays as the fallback.
  - The board's own pages (its menus, its door) can read the same file.
- **A node's gallery** is a `gallery.hjson` at the top of a shared folder.
  - `/me/models` shows it where there is one, and otherwise falls back to
    a default layout (the owner's, 2026-12-20): one's own nodes first,
    then each node's folders in order, a heading for each folder, and
    the models in each by name. A node's gallery overrides it; what the
    gallery doesn't list keeps its folder headings (not "More").
  - Above the strip, a tree of the folders (and a gallery's headings) to
    pick from, each with how many models are in it and below it; picking
    one shows only those, All shows everything. The strip is above the
    stage, so it doesn't move as a model opens below it (on every
    chooser page).
  - `CREDITS.md` remains a fallback for credits. A gallery's `credit` is
    preferred.
- **A person's own** galleries live on their node, as above. A person
  can also point their account at one (§7).

## 7. As a record on an AT account

AT accounts hold small records only (the hub's rule: files come from
boards and nodes). So the catalogue record names a gallery file rather
than holding the gallery:

```
nexus.cyberspace.asset.catalogue
  title, about
  index: { sha256, size, url }   # the top gallery.hjson, where it's served (a node or board address)
  updatedAt
```

- **The hub fetches the index** through the node's or board's tunnel, as
  it fetches their files, and checks it against `sha256`.
- **Includes are fetched relative to the index,** each checked as it
  comes.
- **Changing the gallery** means publishing the record again with the new
  file's hash.

This replaces the draft's "list of asset records". A board's existing
`asset.item` records can still be named from a gallery as
`at://<did>/nexus.cyberspace.asset.item/<rkey>`, once there's a reason to.

## 8. Reading safely

Every gallery comes from outside, so it's read as models are: held to its
shape, with anything else left out.

- **Every text** is held to its length, without control characters, and
  shown only as text.
- **Every number** is held to its range, and every colour must be
  `#rrggbb`.
- **Every path** is held to its root (§2.2).
- **Unknown fields are ignored,** and named in a short list the page
  shows its owner. That way a later version's fields don't break an
  earlier reader, and a mistyped field is noticed.
- **Includes are held to their limits** (§3), and files to their size.
- **Mistakes are said where they are:**
  - a model that can't be read, or that the checker refuses, is shown as
    its title with the reason;
  - a mistake in a file is reported with its line number.
- **Nothing in a gallery runs.** It names files and settings only.

## 9. The owner's decisions (2026-12-17)

1. **HJSON, to see how it goes.** The quoting trap (§2) is stated at the
   template's top, and readers warn about swallowed values. TOML stays
   the fallback if HJSON proves awkward in use.
2. **Ratings, yes, but not relied on.** A gallery's `rating` is its
   owner's own word, so it is only a starting point:
   - pages hide `mature` and `adult` entries unless a person asks to see
     them;
   - an entry with no rating counts as `general` only while nothing says
     otherwise;
   - the hub's admins and moderators can set a rating on any entry, or a
     whole gallery, and theirs replaces the owner's (as with blocks:
     kept by the hub, by file hash and by gallery);
   - reports can name a gallery entry as wrongly rated, as they name
     other things.
3. **A board's gallery may include a person's node gallery** (and any
   gallery may include any other it can name). Where that node isn't
   connected, or its owner hasn't shared the folder with the one looking
   (the node's own sharing), those items simply don't show: no error on
   the page, and a short note only for the gallery's owner. They come
   back when the node does.

## 10. Files

- **The blank template:** [templates/gallery.hjson](../templates/gallery.hjson).
  Every field is there, with comments saying what each does.
- **A worked example:** [templates/gallery-example/](../templates/gallery-example/).
  A top index that includes a folder for each category, with the same
  model set up two ways.

## 11. As built: step 1, the hub's own library from a gallery (2026-12-17)

- **The reader** (`src/gallery.ts` readGallery): a gallery tree from
  files, includes expanded where they stand (6 deep, 64 files, 2,000
  items; a loop or a repeat shown once), `show` layered (file, heading,
  model; an included file's over its includer's), every value held to its
  range and every path to the top file's folder (`hash:` and `library:`
  references kept as written). What it leaves out is a note saying the
  file and item; only a top file it can't read is refused, and HJSON's
  complaint of a stray `}` or `]` names the quoting rule. A value looks
  swallowed when it ends in a `}` or `]` it never opened, or holds
  `, field:` for one of a gallery's own fields. HJSON read by `hjson`
  3.2.2 (MIT), the version the board software uses, pinned.
- **The import** (`src/library_import.ts`): the library's and offered
  looks' imports moved here from `cli.ts` (`importLibrary`,
  `importFigures`), so `library import`, `look import` and `gallery
  import` add the same way. A gallery's `for: look` models are offered;
  the rest are library variants under the entry's `name`, else a deck's
  name by its kind and place (`cyberdeck - hovering 1` the first hovering
  deck), else its `id` or title. A credit's `text`, where given, is the
  credit line as it is; else "title by maker (changes)".
- **Kept galleries** (`HubGalleries`, the data folder's `galleries/`, one
  JSON file each): the items in order, each model pointing at its library
  variant (`{ library, n }`), offered look (`{ offered }`) or reference,
  with its `for`, deck kind, rating, tags, id, height, facing, options and
  `show` (backdrop pictures left out until pictures can be library files).
  For the pages, step 2.
- **Commands:** `hubctl gallery check|import|convert|remove`, `hubctl
  galleries` (docs/admin/hubctl.md). `convert` writes a `library.json` or
  `figures.json` as a gallery whose entries keep their library names, so
  importing it finds them there already; the deck list converted this way
  imports as 19 there already.
- **Next (step 2):** the pages drawing from kept galleries: `/me/deck` and
  `/me/look` in gallery order under its headings, the stage following
  `show` and starting from `options`; then `/space/library`, then boards'
  and nodes' galleries (§6, §7).

## 12. As built: step 2, the choosing pages from the galleries (2026-12-17)

- **Arranged** (`src/gallery_pages.ts` arrangeByGalleries): `/me/deck`
  and `/me/look` lay out their choices as the kept galleries list them for
  `deck` or `look`: in gallery order, under its headings (the gallery's
  title before its first entry where it gives no heading), one tile an
  entry, with the entry's title and words (the page's own words where the
  entry gives none), its `show` and its `options`. One file set up two
  ways is two tiles of one choice; the one chosen now is marked on its
  first. The page's own choices (chosen for you, none, the hub's look, a
  board's) stay first; choices no gallery lists follow under "More".
  Entries rated mature or adult aren't laid out (until people can ask to
  see them). A deck entry may name a library name (`library:NAME`), so a
  gallery can place a deck kept in another folder.
- **The strip** (chooser_page.ts): a heading is an item of its own before
  its first tile, the gallery's words escaped as any text; a tile carries
  its `show` and preset as `data-show` and `data-preset`.
- **The stage** (model_viewer.js `show`, held to its ranges there too): the
  backdrop colour on the dark stage (a CSS variable, so Light background
  still works; cleared for the next model), light, glow (each glowing
  material's strength), spin, the clip it starts with, the camera's way
  in (front, three-quarter, side, back, top) and zoom. A preset's labels
  become the file's choices once it's read (chooser.js); the one worn
  starts as its wearer chose instead.
- **Import:** one file listed more than once is one offered look, or one
  variant, as its first entry says, so a second entry's title doesn't
  become the look's credit.
- **`/space/library`** has **Browse the library** (2026-12-17): every
  reviewed library model and offered look (nothing blocked) on the same
  stage and strip, in show-only mode (without scripts, each picture a link
  to its file), laid out by the galleries whatever each entry is for; a
  `library:NAME` entry is the name's default variant. The page is sent
  with the model pages' policy, as `/me/look` is.
- **The build panel's Look list** follows the galleries' order: the names
  they list first (each once), then the rest as the library has them
  (`libraryOf`'s `order`, from `galleryNameOrder`). The build bar's kinds
  (decoration, sign, seat, light) are the hub's own and aren't models, so
  they stay as they are.
- **A node's gallery** (2026-12-17): `/me/models` lays out the models on
  nodes by each node's own gallery, where it has one: its top
  `gallery.hjson` (the one nearest the top of its folders) and the
  `.hjson` files there the person may open, fetched through the hub's
  node cache (`NodeFiles.galleries`) and read from them (`filesSource`:
  the reader asks a source for files, the disk's or these). Each model is
  matched by its path to that node's files the person may open (a
  `hash:` reference by its hash); one they can't open (not shared with
  them, the node away and not cached) is left out without a word, and an
  include they can't open is as if it weren't there. Nodes list `.hjson`
  files as text and `.vrm` files as models (the node's `files.ts`): a
  node runs that from its next update.
- **Not yet:** ratings that people can ask to see; backdrop pictures
  (colours only so far).

## 13. As built: a board's gallery (2026-12-17)

- **The board publishes it** (leaf 1.2): the sysop names the top file in
  `atProto.publishing.gallery` (a path from the board's folder, or a full
  path), for example `config/models/gallery.hjson`.
  - The board lists that file and the files it includes (kind `gallery`,
    `text/plain`) first in its manifest, the top one first, each with its
    `path` from the gallery's folder. Includes are followed 6 deep, at
    most 64 files of 256 KB each; one outside the folder, or that can't
    be read, is left out.
  - Each model file the board already publishes that lies in that folder
    says its `path` too, so a gallery names its models by their paths as
    on disk.
  - The board serves the gallery files by hash like its other files.
- **The hub reads it** from the manifest (`BoardManifests.gallery`): the
  gallery files are taken into the board's file store (the `gallery` kind,
  256 KB each), and the tree is read from them (`filesSource`), each
  model matched by its path to the board's model of that hash (or a
  `hash:` reference).
- **`/art`** lays out each board's models by its gallery: in its order,
  under its headings, each with the gallery's title and words; the
  board's models its gallery doesn't list follow under "More". A board
  with no gallery, or one that can't be read, keeps today's order.
- **The lexicon:** the leaf manifest's file gains the `gallery` kind and
  a `path` (both repos' copies).
- **Later: a gallery shown in the world** (the owner's, 2026-12-17): a place whose models stand on stages (a pedestal or hologram projector under each, or a showroom with several), laid out from a gallery's order and headings, `show` lighting each. Candidate stages and rooms searched on Sketchfab (media_sources.md §3.1b).
- **Not yet:** a board's gallery including a person's node gallery (§9,
  decision 3); the board's own pages reading it; the board's models'
  `show` on `/art`.

## 14. Finding models by tag (2026-12-23)

The owner's: a way to search all our models by tag, "maybe a file in each
directory that lists the models there and what tags they have". That file is
the `gallery.hjson` above, with its `tags`. What's missing:

- **A record beside each download** (`credit.json`, made by
  `art-drafts/scripts/sketchfab_get.py`: name, maker, licence, the maker's
  tags, triangles), from which a folder's gallery entry can be started.
- **A search tool:** walks the folders given (downloads, art-drafts, the
  owner's node share), reads every gallery and record afresh, and answers by
  tag, licence, triangles or words. A cached index only if walking is slow;
  never edited by hand.
- **One short list of our own tags** (a kind: building, vehicle, sign; a
  style: cyberpunk, 1950s, fantasy; a state: derelict, clean; a use: gate
  frame, seat), as makers' tags are uneven; theirs kept apart.
- **Tags for what we already have**, from the CREDITS.md files and folder
  names, then looked over.
- *Later:* the same tags as search and filters on the library, build and
  gallery pages.

### As built (2026-12-23)

`hub/control/looks/tools/find_models.ts`: `node find_models.ts [WORD...]
--tag T --licence L --max-triangles N`, in the folders given by `--in` or the
`CYBERSPACE_MODELS` variable. No index: about 270 models are read in half a
second.

- **It reads what's already beside the models:** `gallery.hjson`, the table of
  a `CREDITS.md`, a `library.json`, a download's `credit.json`. A model told
  of in two is one answer. Models with no record are left out (`--loose` shows
  them): they're mostly working copies.
- **Our tags** are a gallery entry's `tags`, or, for models in no gallery, a
  `*.tags.hjson` file in any searched folder: paths and their tags, for that
  folder or for the one its `root` names (so a node's shared folders can be
  tagged without adding a file to them).
- **The short list** is `tag_words.ts` in the node (`node/src`, as the node suggests tags from it too): kind, style,
  condition, look, use. `--check` lists tags outside it; a gallery's own extra
  words ("chess") are fine.
- **Licences:** where a record names several, the strictest counts, and
  `--licence cc-by` never answers with CC BY-NC or the like.
- **Tags proposed for 180 models** (the downloads, the drafts, the owner's
  node), from their folders and records; the owner to look them over. The
  hub's own library has none yet; its names and words are searched.

Left: tags for the hub's library; galleries for the node's folders, the
proposed tags moved into them; the filters on the pages, as above.
