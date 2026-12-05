# Final Record Names

Status: **Done** (2026-12-05): the schemas published, the public hub and
both test boards on the final names, the final names the default in the
fork and the hub, and the docs naming them
Last updated: 2026-12-05 (stages 3 and 4 done)

Everything the framework publishes today is named `nexus.cyberspace.dev.*`,
from one setting on each side (`atProto.publishing.nsidPrefix` in the fork,
`directory.nsidPrefix` in the hub). The final names are permanent once used
([publishing.md](publishing.md) §3.8). This spec settles them, and the
permissions boards ask for, before any board outside the project publishes:
it is item 5 of the hub plan's list before public launch
([hub_development_plan.md](hub_development_plan.md) §5.2).

Now is the cheapest time. Every board publishing is ours (test and test2),
so switching costs one reconnect each and nothing else. Every new record
type adds to that cost later: live objects just added one.

## 1. What there is now

| Record | Today's name | Published by | In use since |
|---|---|---|---|
| Listing | `nexus.cyberspace.dev.leaf.listing` | a board | F9 |
| Declared status | `nexus.cyberspace.dev.leaf.status` | a board | F9 |
| Observed status | `nexus.cyberspace.dev.hub.observedStatus` | the hub | H6 |
| Asset | `nexus.cyberspace.dev.asset.item` | a board, the hub | F21, H20 |
| Catalogue | `nexus.cyberspace.dev.asset.catalogue` | a board, the hub | F21 |
| View | `nexus.cyberspace.dev.asset.view` | (asked for; none yet) | F21 |
| Live object | `nexus.cyberspace.dev.object` | a board | the live object slice |
| Room | `nexus.cyberspace.dev.world.place` | a board | board places (added after this spec) |

The live model's messages also use the prefix as their `$type`
(`nexus.cyberspace.dev.space.*`). They are not records in anyone's repo,
only what the hub sends its pages and doors, so they can change name
whenever the hub and the fork do.

A board's account is asked for each record type by name (`repo:` and the
type), plus `repo:app.bsky.feed.post` and `blob:` for its files. Every new
type has meant every board connecting again: the art did, and live objects
did.

## 2. What AT Protocol gives us

Checked against the specs on 2026-11-27:

- **Lexicon resolution** ([Lexicon spec](https://atproto.com/specs/lexicon),
  [Publishing Lexicons](https://atproto.com/guides/publishing-lexicons)).
  A name's authority is the name without its last part, reversed into a
  domain: `nexus.cyberspace.leaf.listing` is `leaf.cyberspace.nexus`. A
  DNS TXT record there, `_lexicon.leaf.cyberspace.nexus` with
  `did=did:plc:…`, names the account whose repo holds the schema, as a
  `com.atproto.lexicon.schema` record keyed by the name. Resolution
  doesn't walk up or down the domain, so **each group needs its own TXT
  record**.
- **Permission sets** ([Permissions spec](https://atproto.com/specs/permission),
  [Permission Requests](https://atproto.com/guides/permission-requests)).
  A permission set is itself a Lexicon (type `permission-set`), asked for
  as one scope, `include:nexus.cyberspace.authBoard`. It may name record
  types in its own group and every group below it, so a set named
  `nexus.cyberspace.authBoard` covers `nexus.cyberspace.leaf.*`,
  `.asset.*`, any other group under `nexus.cyberspace`, and the
  `nexus.cyberspace.dev.*` drafts. It may not name `app.bsky.feed.post`
  (another group), `blob:`, account or identity permissions; those are
  still asked for beside it. **When the set changes, sessions pick up the
  change as their tokens refresh, without the person approving again**
  ("Client software can then be updated to take advantage of those new
  lexicons, without requiring users to re-authenticate their sessions").
  Only a new scope outside the set needs a reconnect. The `auth` at the
  front of the name is a convention for sets, not a rule. Authorization
  servers cache a set for at most 24 hours.

The specs don't say whether Bluesky's hosts honour `include:` today. Bluesky
publishes its own sets (`app.bsky.authFullApp`), which suggests they do, but
it must be tried (stage 0).

## 3. Decisions

### Decision 1: the names

Keep the root, `nexus.cyberspace`, and the groups the specs already use,
and give live objects a group of their own:

| Record | Final name |
|---|---|
| Listing | `nexus.cyberspace.leaf.listing` |
| Declared status | `nexus.cyberspace.leaf.status` |
| Observed status | `nexus.cyberspace.hub.observedStatus` |
| Asset | `nexus.cyberspace.asset.item` |
| Catalogue | `nexus.cyberspace.asset.catalogue` |
| View | `nexus.cyberspace.asset.view` |
| Live object | `nexus.cyberspace.world.object` |
| Room | `nexus.cyberspace.world.place` |
| Permission sets | `nexus.cyberspace.authBoard`, `nexus.cyberspace.authHub` |

- **Objects get a `world` group** in place of today's bare `.object`, with
  room for what the compute spec has coming: zones (`world.zone`) and
  places' rules (compute §4.4, §11). A bare `nexus.cyberspace.object` would
  sit in the root's group with the permission sets, and every later world
  record would have to sit there too.
- **`actor.*` stays reserved** for a person's own records (`actor.looks`,
  assets spec §3.4). Nothing uses it yet, so it isn't made final now.
- **The live model's messages** become `nexus.cyberspace.space.*`, with no
  Lexicon published for them yet.

*Decided.* The alternative was fewer groups (everything flat under
`nexus.cyberspace`). That needs one TXT record, not five, but the specs
already chose groups by role (publishing.md §7), and groups keep each
area's schemas apart.

### Decision 2: one permission set for boards, one for the hub

A board asks for:

```
atproto include:nexus.cyberspace.authBoard repo:app.bsky.feed.post blob:*/*
```

with `authBoard` naming `leaf.listing`, `leaf.status`, `asset.item`,
`asset.catalogue` and `world.object`. (`asset.view` stays a draft until a
view is built, and joins the set then: §5.) `blob:*/*` is what the
board asks for today; a set can't carry it, and listing each kind of file
would mean a reconnect for every new one. The hub's account asks for
`include:nexus.cyberspace.authHub`, naming `hub.observedStatus`.

Then **a new record type is added to the set, not to every board's
request**: boards gain it within a day (as their tokens refresh and the
set's cache expires), and nobody connects again. Drafts can go in the set
too, as `nexus.cyberspace.dev.*`, while their shapes settle.

The set's title and detail are what a sysop sees when approving, so they
are written for them: "Publish this BBS to Cyberspace hubs: its listing,
status, art, models and live objects."

A sysop approves the set once and isn't asked again as it grows, so:
the joining guide says the set gains new Cyberspace record types over
time, the set's detail is kept true, and each addition is named in the
fork's release notes. The set is republished before the release that uses
a new type, and types are only added, not taken out, while boards use
them (taking one out takes the permission away at the next refresh).

*Decided, if stage 0 shows it works.* If Bluesky's hosts don't honour
`include:` yet, boards ask for the final names one by one, as today, and
switch to the set when hosts do (one more reconnect then).

Still open from the development plan (§6): an `rpc:` permission for a board
proving itself to a hub or a peer. It can join the set later without a
reconnect, if it's one a set can carry.

### Decision 3: the project account

The schemas live in a **project account**, a `did:plc` made for this and
nothing else, not the hub's account or anyone's own. Its recovery key is
held by the project. The publishing spec already plans it (§3.8): whoever
holds `cyberspace.nexus` holds this account too, so both can be handed on
together.

Making it is yours: an account on Bluesky's host (or any), with a handle
such as `lexicons.cyberspace.nexus`, and a recovery key added to its DID
(with Bluesky's `goat` tool, as the first of its rotation keys). Five DNS TXT records then
name its DID, one for each group: `_lexicon.cyberspace.nexus` (the
permission sets), `_lexicon.leaf.cyberspace.nexus`,
`_lexicon.hub.cyberspace.nexus`, `_lexicon.asset.cyberspace.nexus`,
`_lexicon.world.cyberspace.nexus`. Stage 0 needs only one more,
`_lexicon.dev.cyberspace.nexus`.

### Decision 4: switch outright

The test boards delete their `dev` records and publish under the final
names; the hub reads only the final names. No period of following both,
since no board outside the project has published.

The prefix setting stays, for development: a hub and board on `dev` names
can try a change without touching the final ones. New record types start
as `nexus.cyberspace.dev.*` drafts and move to their final names when
their shapes are settled, each type by its own name. So the single
`nsidPrefix` gives way to a table of names in each code base (the fork's
`core/atproto/const.js`, a module of the hub's), with the prefix applied to
the drafts and to everything on a development setup.

*Decided.* The alternative, outside boards on the `dev` names with a
migration later and hubs reading both for a while, only makes sense if
outside boards must publish before the shapes can be reviewed.

### Decision 5: the shapes are reviewed first

Names can't be taken back, and neither can fields: after publishing, only
optional fields can be added (publishing.md §3.8). So before stage 3, each
record's fields are written as a Lexicon and compared with what the fork
and the hub really publish and read today. These are the points known now:

- **Listing:** the spec's `banner` (ANSI art in the record) was never
  built; the hub shows a board's splash and emblem, which are assets. Drop
  it, or leave it out until it's built.
- **Asset:** add `program` to `kind`'s known values, and the program's
  `manifest` (fetch, values, credit) as an optional field. Keep the
  record key, the SHA-256 of the first version's file.
- **Live object:** `program` is `{ sha256, uri }`, not AT's usual strong
  reference (`{ uri, cid }`). Keep the hash: it names the module itself,
  whoever publishes it, which is what a hub vets. Add `cid` as optional.
  `look` is the string `badge` today; make it an object
  (`{ kind: "badge" }`) so looks can grow fields (compute §5.4).
- **Everywhere:** lists of words (`kind`, `state`, `admission.policy`,
  `rating`, `form`) become `knownValues`, so new words can be added;
  strings get `maxGraphemes` limits that match what the hub and fork
  already enforce; `createdAt` is a `datetime`.

The Lexicons live in the vision repo's `lexicons/` directory, as the
publishing spec planned, and are checked with AT's own Lexicon tools as a
development step only (no new dependency in the fork or the hub).

## 4. Stages

0. **Does a permission set work?** (Your part: the project account,
   `_lexicon.dev.cyberspace.nexus`, and running the publish script.)
   Ready 2026-11-28: the account is `did:plc:pt2ljmqqyqktirjw5d74vikk`, its
   TXT record is in, the set is the vision repo's
   `lexicons/trial/authBoard.json`, and the fork asks for a set when
   `atProto.publishing.permissionSet` names one (`0fd6a061`). The steps:
   1. Publish `nexus.cyberspace.dev.authBoard`, naming today's `dev` types
      but live objects.
   2. Put test2 on a board image with `0fd6a061`, with `permissionSet` set,
      and connect its account again: the approval screen should show the
      set's title. Its listing and art should publish; note the granted
      scope the session stores (the set itself, or the types it names).
   3. Change test2's live object's title: the write should be refused, as
      the set doesn't name live objects yet.
   4. Add `nexus.cyberspace.dev.object` to the set and publish it again.
      Within a day, without connecting again, the same change should go
      through.

   Record the result in [trials.md](trials.md).

   Started 2026-12-03. On the way: the set needed rooms
   (`nexus.cyberspace.dev.world.place`), which boards publish since the
   trial was drafted, and was published again. Setting `permissionSet`
   in a running board isn't enough: the client metadata the board
   publishes (its OAuth scope) is built at startup, so the board must be
   restarted, or Bluesky refuses the set as "not declared in the client
   metadata".

   Steps 2 and 3, 2026-12-03: connected again, test2's approval worked,
   and the session stores the set **expanded into the types it names**
   (`repo?collection=…&collection=…`, five types), not the set's name. Its
   listing, art, rooms and live objects published as before. Renaming a
   live object (Berlin's weather, "(trial)" added; config before:
   `config.hjson.pre-trial-object`) was refused: `403 Missing required
   scope "repo:nexus.cyberspace.dev.object?action=create"`. Step 4: live
   objects added to the set (vision repo `f0b48b0`), to be published
   again; whether test2 gains them without connecting again is the open
   question, given the expanded grant.

   **Step 4 done, 2026-12-03: it arrives.** Without connecting again,
   test2's live object was refused at 10:27 UTC and written at 10:57, and
   the stored scope then named live objects: the grant is expanded again
   when the token is refreshed (about hourly). **Stage 0 shows permission
   sets work** for the final names (decision 2). Recorded in
   [trials.md](trials.md) §2b. The title was put back (config before:
   `config.hjson.pre-trial-undo`); test2 keeps asking for the trial set
   until the switch.
1. **The Lexicons:** every record's schema and the two permission sets,
   written and checked, with the review points of decision 5 settled.
   *Done 2026-11-28 (§5).*
2. **The code:** the table of names in the fork and the hub; boards ask
   for the set (or the names one by one, if stage 0 failed); the hub reads
   and writes the final names. Tests on both sides.
   *Done 2026-12-04* (fork `03782fdb`, `2cf96bea`, `f248bec0`; hub
   `9301bf1`, `55531f2`, `ebe8658`). The prefix setting chooses: on
   `nexus.cyberspace` every type has its final name and its final shape
   (§7), on any other prefix the draft names and shapes as before, so
   nothing changes until the switch. The fork's `core/atproto/const.js`
   and the hub's `nsids.ts` hold the names, `shapes.js` and
   `final_shapes.ts` the shapes. On the final names a board asks for
   `include:nexus.cyberspace.authBoard` unless another set is named, and
   the hub's account for `include:nexus.cyberspace.authHub`. A board no
   longer takes a grant of the draft names for the final set's.
3. **The switch:** the schemas published to the project account, the five
   TXT records added (yours), the hub deployed, test and test2 on the new
   image, each connected again once; their `dev` records deleted, and the
   hub's own `dev` records with them. In the code, the switch is setting
   `directory.nsidPrefix` (hub) and `atProto.publishing.nsidPrefix` (each
   board) to `nexus.cyberspace`, then the defaults.

   Checked 2026-12-04: test2's rooms and objects keep to the new limits
   and shapes; test has none. The steps, in order:
   1. **DNS** (yours): five TXT records, each
      `did=did:plc:pt2ljmqqyqktirjw5d74vikk`: `_lexicon.cyberspace.nexus`,
      `_lexicon.leaf.cyberspace.nexus`, `_lexicon.hub.cyberspace.nexus`,
      `_lexicon.asset.cyberspace.nexus`, `_lexicon.world.cyberspace.nexus`.
      `node publish.js --check ...` (vision repo, `lexicons/tools`) says
      which are missing.
   2. **The schemas** (yours): an app password on the project account,
      then in `lexicons/tools`,
      `node publish.js ../nexus/cyberspace/*.json ../nexus/cyberspace/*/*.json`;
      delete the app password after.
   3. **The hub and both boards together**, as the hub on the final names
      no longer sees boards' draft records: the hub deployed, and the new
      board image built, first, on the draft names, which changes nothing.
      Then:
      - the hub: `hub.json` backed up, `directory.nsidPrefix` set to
        `nexus.cyberspace`, `hubctl observed drop-drafts` (the draft
        records deleted while its permission still covers them), the hub
        restarted, and its account connected again (`hubctl hub-account
        connect`, yours to approve: the `authHub` set);
      - each board: stopped, its config backed up, `nsidPrefix` set to
        `nexus.cyberspace` and test2's trial `permissionSet` taken out,
        `oputil.js atproto drop-drafts`, started, and its account
        connected again from the board account menu (yours: the
        `authBoard` set). It then publishes its listing, art, objects and
        rooms under the final names.
   4. **Checked:** each board's listing, art, objects and rooms back on
      the hub; the observed status records under the final name; nothing
      left under `nexus.cyberspace.dev` (`--dry-run` on both commands).
   5. **The defaults** made the final names in the fork and the hub, so
      new boards and hubs start there.

   **Done 2026-12-05** (steps 1 to 4). The DNS records were first made
   with the domain written twice (Gandi adds it to the name), and fixed.
   The ten schemas published to the project account from `lexicons/tools`
   (PowerShell doesn't expand `*.json`: name each file). The hub
   `d5c8c70` and boards' image `00fccfbc` deployed on the draft names,
   then switched; all three accounts connected again, each granted the
   final set as the types it names. Deleted under the draft names: the
   hub's 2 records, test's 2 and test2's 27; nothing left. Republished
   under the final names: test's listing; test2's listing, 15 assets, its
   catalogue, 6 live objects and 3 rooms, all taken by the hub; the hub's
   2 observed status records. **Two things the switch lost:** the say-so
   on test2's rooms (the hub, restarted on the final names, read test2
   before it switched, found no rooms and forgot them; approved again from
   the night's backup), and each board's declared status, which is only
   published when set (published again as `up`). A switch of other
   boards later would keep both by switching the boards before the hub,
   or by setting the status again after.
4. **The docs:** the publishing spec, the assets spec and the compute spec
   name the final names; the joining guide shows the sysop's approval
   screen.
   *Done 2026-12-05.* The defaults: fork `cd841cdb`, hub `e2d0fc4` (tests
   whose records are in the draft shapes name the draft prefix). The
   docs: the joining guide (the set as Bluesky shows it, and moving a
   board connected before), the assets and publishing specs, the live
   model (`nexus.cyberspace.space.*`), the development plan, the fork's
   reference and release notes (`b2f597d3`), and the schemas' README. The
   compute spec names no record types. Build notes and trials are left as
   they were written, naming what was built then.

## 5. The shapes, settled (stage 1)

Done 2026-11-28. The schemas are in the vision repo's
[`lexicons/`](https://github.com/zerosquaredio/cyberspace-framework/tree/main/lexicons),
checked with AT's own library against sample records, as drafts until
stage 3. They were written from an inventory of what the fork writes and
the hub reads, field by field.

**The rule:** a schema holds only what is built. Limits and required
fields can never change once published, and new fields can only be
optional, so what the specs plan but nothing writes yet is left out, to be
added when it is built. So:

- **Left out for now:** the listing's `banner`; the asset view
  (`asset.view` stays a draft, out of the final set, until a view is
  built); the catalogue's description and sections; most of the program
  manifest (only `fetch`, `values` and `credit` are built); asset `role`,
  `source` and `change`; version `data`, `budget` and `url`; the
  permissions `share` and `commercial` and the words `members` and `named`.
- **Shared definitions** go in `nexus.cyberspace.defs`: a file named by its
  hash (`fileRef`: `sha256`, `size`, `mediaType`), a licence, a credit.
  The listing's `splash` and `emblem` are `fileRef`s, as written today
  (publishing.md's strong reference for the emblem was never built).
- **Limits** are the hub's, counted in graphemes, with bytes at ten times
  that, as Bluesky's schemas do: names 80, descriptions 300 or 500, rules
  2000, tags 10 of 32, endpoints 16, an object's title 60, its interval 60
  to 86400 seconds, a version list 1 to 8, a manifest's hosts 8 and credits 3.
- **Words** are open lists (`knownValues`): ratings, states, policies,
  protocols, kinds, forms, model classes, permissions, value types, looks.
  Only the listing's days of the week are a closed list.
- **An asset's `kind`** is `object` for a 3D model (the assets spec's word;
  the fork writes `art` today), `program` for a program.
- **A live object's `look`** is `{ kind: "badge" }`; `program` gains an
  optional `cid`.
- **Record keys:** `self` for the listing, status and catalogue; any key
  for the rest (a hash, a DID, an object's name).

**Code changes for stage 2,** beyond the names and the permission set.
All done 2026-11-28 (fork `794cb207`, and the hub), not yet deployed:

| Where | Change |
|---|---|
| Fork | Cut what it writes to the schemas' limits: the listing's name, description, tags, rules, how to join, hours and endpoints; the status message; an asset's generated name and description; the catalogue's name |
| Fork | Check the listing's hours (days, `HH:MM`) and leave out an empty `weekly` |
| Fork | Write `kind: "object"` for models and `look: { kind: "badge" }` for objects |
| Fork | Keep an object's interval within 60 to 86400 (today under 60 becomes 600 and there's no top) |
| Fork | Refuse an asset with a misspelt rating, as the listing does, rather than publish it as `general` |
| Fork | Cap a model's preview picture at 2 MB, as the hub does; a licence's link must be https; publish no `http:` web address |
| Fork | Stop asking for `asset.view` |
| Hub | Read an unknown rating as `adult` for assets too (today `general`), as it does for listings |
| Hub | Allow digits in a status's state, as the fork does |
| Hub | Accept `look` as an object and an optional `program.cid` |

## 6. Open questions

- Whether hosts other than Bluesky's honour permission sets. A board on
  another host that doesn't may need the names one by one.
- Whether calendar events use the community's schema
  (`community.lexicon.calendar.event`) as publishing.md §3.2 plans. Not
  needed for this switch: no board publishes events yet.

## 7. The shapes brought up to date (2026-12-04)

Boards' rooms, mobs, who may use an action, and boards' own value types
were built after §5. Checked against the fork and the hub, field by
field, before anything is published for good; decided the same day:

- **No decimals.** Lexicon has none, so lengths and speeds are whole
  centimetres in the final shapes: a room's `size` (400 to 50000 each
  way, 4 to 500 metres) and its spots' positions, and a mob's `speed`
  (140 is 1.4 metres a second).
- **No free keys.** Maps become lists of entries: a live object's `who`
  is `[{ action, sets }]`, a room's `spots` `[{ spot, at }]`. A mob that
  roams anywhere roams `["*"]`, so `roams` is always a list.
- **`basedOn`**, not `source`, names what a board's value type follows
  (`{ uri, cid? }`), apart from the version form `source`.
- **Dropped,** as nothing writes them: an asset version's `size` and
  `tool`, the words form `text` and made `derived`, and a live object's
  `program.cid`. Each can come back later as an optional field.
- **Added:** asset kind and version form `type`; a type's address
  (`at://DID/nexus.cyberspace.asset.item/SHA256`) in a program's
  `values` and `moreValues`, up to 640 bytes; `world.place`, new; mob and
  who in `world.object`; rooms in `authBoard`. Build options are counted
  in graphemes (200), as the fork and hub count them.
- **Rooms keep to the hub's limits** in the fork, whatever the names:
  exit and door names lower case and at most 24, exits each their own
  and none called `out`, sides of 4 metres or more, spots only by an
  exit, the way out or a portal. Before, the hub dropped a room the
  fork published outside them. An action named in `who` is at most 24,
  as an action's name.

The schemas: vision repo `9090f84`, checked with AT's library against
samples of each record, and refused in the old shapes.
