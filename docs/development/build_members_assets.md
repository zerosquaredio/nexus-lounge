# Build: members' assets, step 1 (portraits from a member's board)

Status: planned 2026-12-06, decisions accepted by the owner (with 3 and
8 changed at their direction: which boards someone uses isn't kept
private). Hub side built the same day (steps 1 to 4; below, "As
built"); the fork's (step 5) too, fork `2efd055a`: `core/atproto/portraits.js`,
`core/hub_portrait_config.js` and its menu, `oputil atproto portrait`,
14 tests. A claim's `credit` is left out when the art's SAUCE names
nobody. **Deployed** 2026-12-06 (hub `ba87fc7`, schema 31; test2 on
fork `2efd055a` with three test portraits; the terms and privacy
notice installed); **walked through** 2026-12-07 (below, "Walkthrough"). Step 2 of the
[assets spec](assets.md)'s order (§11), its §5: hub plan H22's first
part, with the fork's F23. H22's other parts (people's own looks;
catalogues, permissions and remixing) are sketched in §4 and get plans of
their own.

A board can keep a portrait for each of its members and offer it to its
hub with the presence it already reports. The hub takes the
file, checks it, and draws the member with it on the map, while the
board's offer stands and the member has said yes. Members without an AT
account can have one too.

## What there is to build on

- **Presence reports** (F18, `presence.ts`, the fork's
  `core/atproto/hub_presence.js`): every minute and after each login, a
  board posts its whole list of shown members to `/api/bbs/presence` with
  its tunnel token: `did` or `user`, `name`, `memberSince`, `online`.
  Each report replaces the last; a bad report is refused whole. The hub
  ignores fields it doesn't know, so a board can add `assets` before the
  hub reads it.
- **Confirmation** (H14): a DID a board reports is shown as "name via
  board" until the person confirms that board on `/me`; then as their own
  account. Members with no DID are "alice@board", on the board's word.
- **Pictures on the map** (`pictures.ts`): a confirmed account is drawn
  with its Bluesky picture, which the hub fetches, checks (PNG or JPEG,
  up to 1 MB and 2048 px), serves at `/pictures/<sha256>`, and drops after
  a week unused. `profile.picture` turns it off ("a dot instead"). The
  live model's `PersonEntity.picture` carries it.
- **Boards' own art** (`board_art.ts`, F21): splash screens and emblems,
  fetched through the tunnel from `/assets/<sha256>`, baked (menu codes
  blanked, cleaned, drawn as PNG, credited from SAUCE) and kept in the data
  directory; only from boards in `assets.boardArt` or granted art by
  request (`access.ts`). Blocks by hash and refusals by account
  (`asset_blocks.ts`) cover it.
- **`/assets/` on a board's address is public:** it's one of the edge's
  public paths (`rules.ts`), so anything the fork serves there anyone can
  fetch, by hash.
- **The terms' §5a** covers art a system publishes; it says the hub takes
  no uploads, and that art keeps a general rating. The privacy notice
  doesn't mention members' art.
- **The fork has no portraits or avatars** of any kind; a member's hub
  settings are one screen (`hub_presence_config.js`).

## 1. Decisions

1. **One slot first: `portrait`.** A small square picture of the person,
   drawn on the map where their Bluesky picture is now. `avatar` (the
   figure that walks around, in the 2D and 3D views) waits for those
   views; the hub ignores claims for slots it doesn't know, so boards can
   send it early.
2. **Forms: ANSI art and PNG.** ANSI, because it's what boards have: the
   hub bakes it exactly as it bakes a splash screen (menu codes blanked,
   cleaned, drawn, credit from SAUCE), then fits it to a square. PNG
   checked as Bluesky pictures are (up to 256 KB and 512 px a side; no
   JPEG, to keep one path). The hub serves its own copy, never the
   board's.
3. **The hub fetches the file from the board's `/assets/`, as it does a
   splash screen.** The spec (§5) wanted claimed files kept from the
   public, so nobody could learn which boards someone uses. The owner
   decided (2026-12-06) that isn't worth keeping private: someone shown
   jacked in outside a board's portal shows it anyway, and "via coolbbs"
   already says it. So the fork serves portraits at `/assets/<sha256>`
   beside its splash and emblem, and the hub fetches them through the
   tunnel with `board_art.ts`'s fetch. The spec's §5 is updated to say so.
4. **A claim, in the report,** beside each member (spec §5's shape, cut to
   what step 1 uses):

   ```json
   { "did": "did:plc:ana…", "name": "ana", "memberSince": "…", "online": true,
     "assets": [ { "slot": "portrait", "available": "always",
                   "description": { "short": "a lanky figure in a neon jacket" },
                   "credit": { "author": "ana", "group": "" },
                   "versions": [ { "form": "ansi", "sha256": "…", "size": 4120,
                                   "mediaType": "text/x-ansi" } ] } ] }
   ```

   At most one claim per slot per member, one version per claim. A claim
   that's wrong is dropped, and only it: the answer says which
   (`"refused": [{ "member": "…", "why": "…" }]`), and the members are
   taken as before, since being shown matters more than a picture. No
   `rating`: the terms hold everything a system offers to a general
   rating already. No `permissions` or `licence`: the spec's default, used
   only by the member it's claimed for, is the only rule in step 1.
5. **`available`, as the spec has it:**
   - `always`: used whenever the person is shown; kept while the board is
     down (a board that's only offline hasn't withdrawn anything);
   - `on-leaf`: only while the board reports them `online`;
   - `in-space`: the same as `always` on the map, which is the only place
     step 1 uses portraits; it differs once portraits show elsewhere (the
     chat's member list, pages).

   A claim ends when a report leaves it out, or the board leaves the hub,
   is suspended or loses its art grant. The hub stops using the file at
   once, and deletes it within the hour if no other claim names it.
6. **The person decides, on `/me`.** A portrait a confirmed board claims
   for someone's DID is used for their own account only once they choose
   it, under "Your picture on the map": their Bluesky picture (as now),
   the portrait from one of their confirmed boards (with a preview), or a
   dot. When a second board claims one, it's listed beside the first; the
   person's choice doesn't change. Choosing a board's portrait is kept in
   their profile (schema 31); if that claim ends, they're drawn with a dot
   (not their Bluesky picture, which they chose against) until the board
   claims one again.
7. **Before they choose, and without an account,** the board's word
   stands, as it does for names: someone shown as "ana via coolbbs" or
   "alice@coolbbs" is drawn with the portrait that board claims, and
   `/look` says "(portrait from coolbbs)". For a confirmed account who
   hasn't chosen it, the portrait isn't used on the hub (spec §5: "until
   then it is used on that leaf only").
8. **The board is named, with the credit.** `/look` says "portrait from
   coolbbs, by ana", as boards' art is credited (decision 3).
9. **Only from boards the hub takes art from:** `assets.boardArt` and
   boards granted art by request, as for splash screens. A board without
   that sends claims and they're ignored, and the answer says why, once.
10. **Moderation, as for any art:** a file blocked by hash isn't taken,
    shown or served; a member whose DID the hub refuses art from gets no
    portrait; `hubctl assets` lists members' files by board (how many,
    how many in use, refused and why), and `hubctl asset block` works on
    them as on anything. The report form already takes a person; a
    portrait is reported through them.
11. **Limits per board,** in the hub's config `assets.members`:
    `enabled` (off by default), `maxFiles` (500), `maxBytes` (20 MB
    together); per file, 64 KB for ANSI and 256 KB for PNG. Over them,
    new claims are refused and say so; nothing already taken is dropped.
12. **The fork: the board's own gallery, and the member's pick.**
    - The board keeps portraits in a directory on its own machine
      (`atProto.hub.portraits.path`, default `art/portraits/`); ANSI files
      and PNGs. This is the board's gallery, not the sysop's: a sysop's
      own collection, on their node (their cyberdeck), is theirs as a
      person, and reaches the hub the way anyone's does (§4).
    - A member picks one on their hub settings screen (a new item,
      "Portrait"), sees it drawn, and chooses `always` (the default) or
      "only while I'm on this board" (`on-leaf`), or none.
    - The sysop can give anyone a portrait from anywhere on the board's
      disk: `oputil atproto portrait <user> <file|none>`, for custom art
      made for a member. The file is copied into the gallery's
      `members/` directory, so it stays put.
    - The description is the art's SAUCE title, or its file name; the
      credit its SAUCE author and group.
    - Members' own uploads (through a file area) wait: they need the
      board's own checks before the hub's.
13. **Policies.** The terms' §5a gains members' portraits: a system may
    offer portraits for its members; its sysop answers for them as for
    their own art. The privacy notice gains what the hub keeps:
    each claim (the member's DID or board user name, the file's hash, its
    availability) while it stands, the files, and the person's choice on
    `/me`; and that a portrait is credited with the board it came from.
    Both need the owner's approval before they're installed.

## 2. What's added

| Where | What |
|---|---|
| `presence.ts` | Claims parsed beside members (decision 4), kept per board; `claimsFor(did)`, `claimFor(bbs, member)`; ended with the report that drops them |
| `member_assets.ts` (new) | The files: fetched through the tunnel from `/assets/<sha256>` (`board_art.ts`'s fetch), checked (ANSI baked as `board_art.ts` does, PNG as `pictures.ts` does), kept in the data directory, served at `/pictures/<sha256>` with the Bluesky ones, deleted within the hour once unclaimed; the limits; blocks and refusals |
| `registry.ts` | Schema 31: `member_claim` (board, member, slot, available, sha256, form, size, description, credit, claimed_at) and `member_file` (sha256, board, size, baked hash, taken_at, refused); `profile.portrait_from` |
| `profiles.ts` | `portraitFrom`, `setPortraitFrom`; "Your picture on the map" has three choices |
| `site.ts` | The report's `refused`; `/me`'s portrait choice with previews (`POST /me/picture` with `board:<name>`) |
| `live.ts` | `pictureOf` takes the person as shown: chosen portrait, the board's word for via and vouched people, Bluesky, or none; `on-leaf` checked against `online`; a picture's `credit` |
| `chat_page.ts` | `/look`: the portrait's description and credit, and the board for via and vouched people |
| `cli.ts` | `hubctl assets` lists members' files by board |
| `config.ts` | `assets.members` (decision 11) |
| Fork | `hub_presence.js`: claims in the report; portraits served at `/assets/<sha256>` (`splash.js`'s lookup); `hub_presence_config.js` and its menu: the Portrait item; `user_property.js`: `AtProtoHubPortrait`, `AtProtoHubPortraitAvailable`; `oputil atproto portrait`; the gallery directory in the default config |

## 3. Steps

1. **Claims in the report** (hub). Parse and keep them, end them with
   the report that drops them, answer with `refused`. Schema 31.
   Tests: a claim taken, a bad one refused alone, one dropped, a board
   without art grant, a hub that's never seen the field.
2. **Files** (hub). Fetching, the checks and baking, the cache, deletion
   within the hour, limits, blocks and refusals. Tests with a real ANSI
   portrait and PNG; a wrong hash, too big, unclaimed, blocked.
3. **On the map** (hub). `/me`'s choice, the live model's picture,
   `on-leaf`, the via and vouched cases, `/look`. Tests in `site` and
   `places_live`.
4. **Admin and docs** (hub). `hubctl assets`; `running_a_hub.md`,
   `live_model.md`, the spec's §5 (decision 3), the hub plan's H22.
   Drafts of the terms' §5a and the privacy notice for the owner.
5. **The fork** (F23). Config, user properties, the Portrait screen,
   `oputil atproto portrait`, claims in the report, serving the files. Tests in
   the fork's suite; the default config and its docs.
6. **Locally, end to end:** a local hub and a local board, a member
   picking a portrait, the hub drawing them with it as "via", confirming
   the board and choosing it on `/me`, `on-leaf` while logged off,
   removing it.
7. **Deploy** (each with the owner's approval): the hub (schema 31, after
   a backup), `assets.members.enabled` in `hub.json`, the policies; then
   test2's fork update, and a few portraits in its gallery.
8. **Walkthrough:** on test2, a member picks a portrait; on the map they
   show with it; confirmed on `/me` and chosen, still; `on-leaf` and
   logging off, a dot; none, gone; a blocked hash, gone.

### As built (hub, 2026-12-06)

- `member_assets.ts`: `claimsOf` (each claim checked alone; slots other
  than `portrait` passed over), `MemberAssets` (`record`, `refresh`,
  `take`, `prune`, `portrait`, `forDid`, `file`) and
  `memberAssetsSummary` for `hubctl assets`. ANSI is baked with
  `bakeOne` (menu codes blanked) and served as its half-size picture;
  a PNG as it is. Files in `member-assets/` beside the database, with
  `index.json`; a failed file waits an hour.
- Schema 31: `member_claim`; `profile.portrait_from`.
  `setPortraitFrom` turns the Bluesky picture off, so an ended claim
  leaves a dot.
- The report's answer has `refused` when any claim was;
  `/pictures/<sha256>` serves portraits too; `/me` lists every offer,
  confirmed boards' with a button; `POST /me/picture` takes
  `board:<name>`.
- The live model: `pictureOf` (the chosen portrait, while the board is
  still confirmed; `on-leaf` against the board's word that they're on)
  and `portraitOf` for via and vouched people; pictures carry `credit`
  and `description`, which `/look NAME` says.
- `fetchThroughTunnel` takes a size limit.
- Tests: `test/member_assets.test.ts` (13), two in `site`, one in
  `live`.
- The terms' §5a and the privacy notice's §2, drafted in
  `hub/policy/`, to be installed with the owner's approval.


## Walkthrough (2026-12-07, done)

The owner, as cnx-tester1 (test2's sysop, who had confirmed test2) in
Chrome and zerosquaredio in Firefox. Worked: the Portrait screen in a
real terminal (HP, then portrait); the claim taken and its file fetched;
"Use this portrait" on `/me`, then the face on the map and in `/look`;
"only while I'm logged in to this BBS", a dot once test2 no longer had
them logged in; "(none)", a dot; and the Bluesky picture chosen on `/me`
again. Changed on the way:

- **The screen's wording** (the owner's): "Use it as my icon on the
  hub's map:", "as long as I'm logged in to the hub" and "only while I'm
  logged in to this BBS", one choice a line (fork `5ce33b0e`).
- **An account that has confirmed its board** isn't "via" it, so the
  face waits for `/me`: the walkthrough's order was wrong for one, not
  the hub.
- **Drawn twice:** someone walking in a place and on a board there was
  drawn at both. Now once, where they walk, with a line to the board
  (hub `b83f40a`); and a **Leave the chat** button (`451550a`).
- **A face hidden behind a board's badges:** a board's people are drawn
  in a row under its box (`06b65f5`).

## 4. H22's other parts, later

Each gets its own plan once step 1 is walked through.

- **People's own looks** (spec §3.4, §8), in the order the owner set
  (2026-12-06, changed 2026-12-07 with the board manifest,
  [build_board_manifest.md](build_board_manifest.md) decisions 12 and 13).
  Each look is used only while it's there, and otherwise the one before
  it:
  1. **The hub's:** its default, or one of the looks it offers, chosen
     on `/me`. On the 2D map, their Bluesky picture stays their face, as
     now, until a look below replaces it.
  2. **Their board's:** the look a board offers its members (its
     manifest's `person` slot), or its portrait of them (this plan), while
     the board offers it and they've said yes; someone on several boards
     picks which on `/me`.
  3. **Their own, on their node** (a model, mostly): it overrides the
     board's only while the hub has a checked copy, which it keeps while
     the node keeps offering it (as an `always` claim: a node that is
     only offline hasn't withdrawn it). The copy goes when the node
     lapses: offline for a week, unless the hub's admin keeps it longer;
     it's fetched again when the node is back
     ([resource_node.md](resource_node.md) §8).

  4. **Looks for themes** (the owner's idea, 2026-12-06): any of these
     can be kept per theme (spec §3.4), the board's in its manifest and a
     person's own on their node, and the one for the theme of the room,
     world or hub they enter is worn there; with no look for that theme,
     the theme restyles their usual one (world.md §6.4). Needs places to
     carry a theme, which they don't yet. Later, with the 3D views,
     clothes worn over a model as separate assets (VRM's attachments),
     each with its themes.

  **No looks in people's own AT storage** (the owner's, 2026-12-07).
  The earlier second level, a look the hub wrote to the person's own
  repo, is dropped: it leaned on free storage on hosts nobody here
  controls, and would have been the first time the hub wrote to anyone's
  repo. Nothing needs it: the hub's offered looks cover people with no
  board or node. **Later, perhaps: a hub picture of their own** in their
  repo, a still picture like their Bluesky one but for hubs. It waits
  because only the hub would police it: a Bluesky picture is seen and
  reported across Bluesky and moderated there, one made for hubs only
  in hubs.

  Then signature looks: the "own look" mark and "resembles @ana's
  look", which need a perceptual hash (spec §12).
- **Bluesky's moderation on Bluesky pictures: optional, later** (the
  owner's, 2026-12-07). Worth having (if Bluesky has flagged a picture,
  the hub shouldn't show it either), but it is one more outside service
  that could go down or misbehave and need administering, so it waits,
  and when built is off by default, a hub's admin turning it on. Today
  `pictures.ts` honours only a profile's own labels, the hub's blocks by
  hash and reports; it reads the profile straight from the person's PDS
  and never asks Bluesky's moderation. To add: ask the labelers the hub
  trusts (`com.atproto.label.queryLabels`; in `hub.json`, Bluesky's own
  moderation service by default) for labels on the person's account and
  profile, and show no picture for `!takedown`, `!hide`, or a content
  label the hub's ratings don't allow (as self-labels are mapped now).
  Read with the picture, and again on the picture's usual schedule, so a
  label added later takes it down. A labeler that can't be reached
  leaves the picture as it was.
- **Catalogues, permissions and remixing** (spec §3.3, §7): boards'
  catalogues to browse; each asset's permissions obeyed by the hub's own
  tools; exact copies held for the admin, near-copies flagged; `source`
  and `change` carried as credit. With the baker's first version.
- **The cyberdeck's look** (resource node spec): a node's model as an
  asset its owner picks, once looks exist.

## 5. Open questions

- **Portraits in more places:** the chat's member list and the
  directory's pages, where `always` and `in-space` would differ. Not in
  step 1.
- **The `avatar` slot** with the 2D and 3D views: a sprite or a model,
  within the budgets (spec §6.3).
- **Members' own uploads** on the board (decision 12), and what the board
  checks before offering them.
- **A board's portrait for a confirmed member who hasn't chosen it,
  shown in that board's own rooms on the map.** The spec's "on that leaf
  only" read as the board itself; drawing it in the board's places on the
  hub too may be what people expect.
