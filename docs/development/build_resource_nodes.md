# Build: resource nodes, step 1 (storage for the owner)

Status: **done** (2026-12-04): built, deployed to the public hub and
walked through. Planned the same day; decisions reviewed and accepted
(with changes: files cached as they're used, lists naming whom each file
is for). The first step of
the [resource node spec](resource_node.md) (§9, step 1). Hub plan H21.

A resource node is a program someone runs on their own machine. It
connects to the hub through a tunnel, as a board does, but has no front
end. This step gives it one job: **its owner sees files from their own
machine in the space, served through the hub, and nobody else does.**
Sharing, the owner's accounts, compute and agents come later (spec §9,
steps 2 to 5), and headed leaves (MUDs, games, worlds) separately
([headed_leaves.md](headed_leaves.md)); this step is shaped so they can
follow without redesign.

## What there is to build on

- **A board's whole identity is one `bbs` row** (`registry.ts`): its name
  is the frp user and subdomain, its token logs the tunnel in, and its
  state (active, suspended) and bans apply at once through the frp hook.
  There is no notion of kind: some thirty places list every row as a board
  people should see (the map, the directory, observed status, usage, the
  presence, sign-on and door APIs, the board page and web terminal at
  `<name>.<domain>`, on-demand TLS, the handle at `.well-known`).
- **The frp hook** (`frp_plugin.ts`) already decides, per proxy, what a
  leaf may open: `http` proxies at the board's own subdomain with listed
  paths only, and `tcpmux` routes for boards allowed MUD clients.
- **The hub already fetches files from a leaf through its tunnel** for
  board art (`board_art.ts`): the leaf names a file by its SHA-256, the
  hub fetches `/assets/<sha256>` straight from frps's vhost port (not
  through the edge), checks size and hash, checks the form, keeps it on
  disk, and serves its own copy.
- **Checkers exist** for PNG images and text (`assets.ts`), JPEG and PNG
  pictures (`pictures.ts`), ANSI art (`ansi.ts`), and glTF models
  (`gltf.ts`).
- **The live model filters per viewer** (`hideMuted`): muted people, and
  board rooms a viewer may not see. Nothing yet is shown to one person
  alone.

What gets in the way:

- **The edge forwards `/assets/` publicly** to every leaf's address, so a
  node serving its files there would let anyone fetch them by hash.
- **The hub's own `/assets/<sha256>` is public by hash**, with no access
  control.
- **The members' assets path (assets spec step 2, claims in the presence
  report) isn't built**, so there's no claim path to reuse.

## 1. Decisions

1. **A node is a leaf of type `node`, in the same table as boards.** A
   new column, `kind` (the leaf's type: `bbs` or `node` now, other headed
   types later, spec §1.1), default `bbs`, schema 24. Nodes share boards'
   names, tokens, tunnels, suspension, bans, removal and the 90-day hold
   on a removed name, so the frp hook, `hubctl suspend` and bans work for
   them unchanged. Every place that shows leaves to people asks whether
   the leaf is **headed** (`bbs` today; §2 lists the places), so a MUD
   or world leaf later shows up there with little more work; every API
   that takes a board's token refuses a node's.

   *The other way*, a table of their own, keeps boards' code untouched
   but duplicates tokens, names, states and bans, and the frp hook would
   look in two places.
2. **Who may run one: people let into the space, one node each, approved
   by the admin.** Registering a node is a form on `/me` (signed in), with
   the same minimum account age as boards (30 days) and an approval queue,
   on by default (`nodes.approval`). One node per person
   (`nodes.maxPerPerson`, 1), counted apart from the three boards a sysop
   may have. The admin can also add one with `hubctl node add`.
   `nodes.enabled` (off by default) turns it all on.

   *Open*: whether nodes that serve only their owner could skip approval
   once the hub has run a few (spec §10).
3. **No public record yet.** A node that serves only its owner needs none
   (spec §2): the hub keeps the link between the person and the node
   privately. A node has no AT account in this step, no listing, no
   handle, no directory entry, no observed-status record.
4. **A node opens one kind of proxy: `http`, at its own subdomain, at
   paths under `/_node/` only.** The hook refuses anything else from a
   node (`ws`, `/assets/`, sign-in paths, `tcpmux`). The edge forwards
   nothing at a node's address: `/_node/` isn't in its public paths, and
   a node's name gets no on-demand certificate. Only the hub reaches the
   node, straight through frps's vhost port, as it fetches board art.
   (A MUD or other headed leaf is never part of a node: it registers as
   a leaf of its own, with its own tunnel and routes, headed_leaves.md.
   So does anything that serves pages of its own, a store's website or
   showroom among them. What a node offers others, later, the hub pulls
   and shows in its own views: spec §5.4.)
5. **The node lists its files; the hub fetches them by hash.** The node
   serves:
   - `GET /_node/files.json`: the files it shows, each with a path (for
     its name and folder), SHA-256, size, media type, and whom it's for
     (DIDs). In this step that's always the owner, but the hub shows each
     file to the people it's for, not to "the node's owner", so a node
     that keeps files for several people (spec §5.1) needs no new format;
   - `GET /_node/files/<sha256>`: a file's bytes.

   The hub reads the list every few minutes while the node is connected,
   and keeps it. It fetches a file when it's first opened (decision 7),
   checks its hash and size, then its form, and caches it. A file that
   fails a check is marked, and the owner's panel says why.
6. **What forms, in this step:** images (PNG and JPEG, up to 2 MB and 4096
   pixels), plain text (UTF-8, 256 KB), ANSI art (64 KB) and models (GLB,
   8 MB), with the checkers that already exist. Files of other forms, or
   bigger, are listed but can't be opened yet. A list holds up to 10,000
   files (`nodes.maxListed`).
7. **The list always; the files in a cache, as they're used.** The hub
   always keeps each node's list, so the owner sees what's on their node
   even while it's offline. Files go into a cache with a limit for the
   whole hub (`nodes.cacheBytes`, 2 GB), no node taking more than its
   share of it, the least recently used leaving first when it's full;
   small files (under 256 KB) may be fetched ahead, the rest when first
   opened. While the node is offline, what's cached still opens, and the
   rest shows as on a node that's offline. A file the node stops listing
   leaves the cache within a day; removing the node, or the person's
   profile, deletes its list and its files.
8. **Served to the owner alone, at a path of its own** (in this step:
   sharing with others, public included, is step 3, with the inventory,
   spec §5.4). `GET
   /node/files/<sha256>` on the hub's address, only with the owner's
   session; anyone else gets 404, the same as for a file that isn't
   there. `Cache-Control: private, no-store`, `nosniff`, a sandboxing CSP,
   as `/assets/` has. The public `/assets/` never serves a node's files.
9. **In the space: the node stands beside its owner, for its owner
   alone.** The map shows the owner a small "your node" mark beside
   themselves (an entity no one else's view contains: the live model's
   per-viewer filter learns "only for this DID"). Opening it shows the
   node's files in a panel: pictures as thumbnails, text and ANSI as
   text, models in the existing 3D viewer, each by name and folder, with
   whether the node is connected and when the list last changed. Nobody
   else's map has it, and the hub's logs name the node, not the files.

   *The other way*, a panel on `/me` only, is simpler but isn't "in the
   space". The mark is small, and it's where later steps put shared
   drives and screens shown to a room (spec §9, step 3). Later, the same
   panel can open from an "inventory" key, as in a game.
10. **The node program: a new package, `node/` in this repo,** TypeScript
    on Node.js 24 as the control plane is, with frpc beside it as a
    board's agent is. In this step it's run from a checkout
    (`npm ci`, then `node src/main.ts`); a single executable comes later.
    It's configured by a file (`node.json`):
    - the hub, its name and its token file;
    - its folders, each a path on the machine, read-only, with what to
      include (by type), not following links out of the folder, and
      skipping hidden and system files (spec §5.1).

    It listens on loopback only, for frpc, and checks every request's
    `Host`. The settings page (spec §3) and ENiGMA's screen (fork F22) are
    a later stage; the file is enough to prove the path.
11. **Terms and privacy.** The terms say a node's owner is responsible
    for what it holds and offers, as a sysop is for their board, and the
    hub may suspend it (spec §1). The privacy notice adds what the hub
    itself keeps: each node's list of files, copies of files that were
    opened (shown only to those they're for, deleted when the node stops
    listing them or is removed), and the node's address, as for a board.
    Both drafted for the admin to read before they go up.

## 2. What's added

- **Registry:** `bbs.kind`, schema 24; `list()` and friends take a kind;
  `node_file` (node, sha256, path, size, form, cached, used_at,
  problem): the list, and what's in the cache;
  the per-person cap and the approval queue for nodes.
- **The frp hook:** a node's proxies checked against the node rules
  (decision 4).
- **Kept out for nodes** (from the survey): the map's leaves and board
  rooms, the directory and its sweep, observed status, the Jetstream
  follow, usage's board counts, board art, models, objects and places,
  sign-on, the web terminal and board page at `<name>.<domain>`,
  on-demand TLS, `.well-known/atproto-did`, the presence, sign-on and
  door APIs, the abuse form's board list, `/status`, the admin page's
  boards (nodes get their own list), and the sysop dashboard.
- **The fetcher** (`node_files.ts`): the list, the fetch through the
  tunnel by hash on first open, the checks, the cache on disk under
  `<data>/node-files/` with its limit and least-recently-used eviction.
- **The site:** the node form and the node's own section on `/me` (its
  state, token made once and rotated there, its files and problems);
  `/node/files/<sha256>`; the admin page's nodes (approve, suspend,
  remove).
- **The live model and map:** "only for" on an entity; the node's mark
  and its panel.
- **hubctl:** `node add NAME --owner DID`, `node list`, `node files NAME`;
  `suspend`, `rotate-token` and `remove` take nodes as they take boards.
- **The node program** (`node/`): config, folders, the list, the file
  server, a `nodectl agent-config` that writes frpc's config from the
  hub's lines.
- **Docs:** running a node (for its owner), the hub admin's part, the
  terms and privacy lines.

## 3. Steps

1. **Kinds:** `bbs.kind`, every board-only place filtered, every
   board-token API refusing nodes; tests that a node appears nowhere a
   board does.
2. **The hook and registration:** a node's proxies, the form on `/me`,
   approval, the caps, `hubctl node`; tests, and an end-to-end run with
   real frps and frpc (`e2e_node.sh`): the node's paths reach the hub,
   nothing at its address reaches the public, a node can't open a board's
   proxies.
3. **The node program** and the hub's fetcher, cache and
   `/node/files/<sha256>`; tests with a stand-in node.
4. **In the space:** the per-viewer entity, the mark, the panel.
5. **Deploy** (schema 24, `nodes` in `hub.json`, the privacy notice), and
   **walk through:** you run a node on your own machine, with a folder of
   pictures and a model; you see them on the map, beside you; another
   account sees no mark and gets 404 for a file's address; suspending the
   node cuts it off within a minute; removing it deletes its files.

### As built

- **Step 1, kinds** (2026-12-04): `bbs.kind` (`bbs` or `node`), registry
  schema 24, added to an older table by `ALTER`. The registry's `get`,
  `getByDid`, `list`, `listForSysop`, `bbsesOf` and `mustGet` know BBSes
  only, so every place that shows boards keeps nodes out without being
  told; `getLeaf`, `leaves`, `leavesOf` and `mustGetLeaf` know every
  kind, for the tunnel, suspension, tokens, removal and bans.
  `authenticate` takes any leaf's token (the tunnel); `authenticateBoard`
  only a board's, for the presence, sign-on and door APIs. A node's name
  is taken as a board's is, and held after removal; nodes don't count
  against a sysop's three boards. The frp hook gives a node one `http`
  proxy at its own subdomain serving `/_node/` and nothing else
  (`NodePath`), which no board may serve. `groups.ts`'s direct queries ask
  for boards. Tests: `test/leaf_kinds.test.ts` (the registry, a schema 23
  registry migrated, the hook, no certificate, not on the map) and the
  presence API refusing a node's token.
- **Step 2, registration** (2026-12-04): `nodes` in `hub.json`
  (`enabled`, off by default; `approval`, on; `maxPerPerson`, 1;
  `cacheBytes`; `maxListed`). Applications have a kind: a node's waits
  apart from boards' (`applications(all, 'node')`), is approved or rejected
  as a board's (`hubctl approve`, the admin page, which says "a resource
  node"), and becomes a node. One node per person, counted apart from
  boards, with the boards' account age. "Your node" on `/me`: ask for one
  (or register at once without approval), withdraw, a new token with the
  node's agent config (`nodeAgentConfig`: one proxy, `/_node/`, local port
  8830), remove; removing a profile removes its node. The admin page's
  boards page lists nodes, to suspend and resume. `hubctl node add`,
  `list`, `applications` and `agent-config`; `suspend`, `resume`,
  `rotate-token` and `remove` take nodes. The end-to-end run with real frps
  and frpc moves to step 3, where there's a node program to reach.
- **Step 3, the node program and the hub's fetcher** (2026-12-04):
  - **The node** (`node/`, no dependencies but Node.js 24): `node.json`
    (name, the hub's domain, its owner's DID, port 8830, folders), walked
    read-only every minute, hashing only what changed; hidden and system
    files left out, links not followed at all, up to 16 deep and 10,000
    files. It serves `/_node/files.json` (each file's path, SHA-256, size,
    type and whom it's for) and `/_node/files/<sha256>` on 127.0.0.1, only
    for its own name under the hub's domain, and only a file still as it
    was listed. `node/README.md` is for its owner.
  - **The hub** (`node_files.ts`): each connected node's list read every
    three minutes (and five seconds after the hub starts), kept in
    `node_file`, only entries for the node's owner taken; small files
    (256 KB) fetched ahead, the rest when first opened; each checked
    against its hash and size, then its form (PNG or JPEG, UTF-8 text,
    ANSI, GLB), and refused for good if it fails (`node_refused`); kept
    on disk by hash in `<data>/node-files/`, in `node_cache` with when last
    used, the least recently used leaving past `nodes.cacheBytes` or a
    node's share of it; what a node stops listing leaves at once.
  - **The site:** `/node/files/<sha256>` for those a file is for (the same
    404 for anyone else, signed in or not; `private, no-store`, sandboxed,
    `same-origin`), `/node/files.json` for the owner's panel, and "Your
    node" on `/me` saying how many files are listed and kept.
  - **Tests:** `node/test/node.test.ts`, `test/node_files.test.ts`, and
    `hub/test/e2e_node.sh` with real frps and frpc (25 checks, passed on
    the dev VM): the list read and files fetched through the tunnel, the
    owner's bytes and everyone else's 404, the public `/assets/` never
    serving them, a node's token refused a board's proxies, a node off
    (what was kept still opens), suspended, removed.
- **Step 4, in the space** (2026-12-04):
  - **The mark:** a small diamond beside your own dot on the map, saying
    your node's name, how many files it lists, and whether it's
    connected. *A departure from decision 9:* the map draws it from
    `/node/files.json`, which answers only for one's own nodes, rather than
    from a per-viewer entity in the live model. Nobody else's map has it
    either way, and the live model stays as it was until shared drives
    need entities others see (step 3 of the spec).
  - **The panel**, opened from the mark (click or Enter), in a section of
    its own beside the map: each file by folder and name, with its size;
    pictures as thumbnails, text and ANSI art shown on asking (ANSI as
    plain text, `?as=text`, its colours left out), models opened in the
    hub's 3D viewer at `/node/model/<sha256>` (for their owner alone), and
    why a file can't be opened. It's read again every minute.
  - Tried in a browser against a stand-in hub with real files: the mark,
    the panel, the thumbnails, a note and ANSI art shown, a model loaded
    in the viewer.

- **Step 5, deploy and walk through** (2026-12-04):
  - **Deployed** to the public hub with registry schema 24 (25 since,
    for where people stood in the world), `nodes` turned on in
    `hub.json`, and the privacy notice and terms saying what a node's
    files are and who sees them.
  - **Walked through** with a real node on the owner's Windows PC (frpc
    and the node program), its folders holding pictures, ANSI art, a note
    and a GLB model:
    - the owner asked for a node and an admin approved it; the new token
      page gave the agent config and `node.json`;
    - the list was read and the files shown in the panel beside the
      owner's dot: pictures as thumbnails, ANSI and text on asking, and
      the files over the hub's limits (a 73 KB ANSI animation, a 46 MB
      model) each saying why;
    - with the node program stopped, what the hub had cached still opened
      and the files the hub hadn't cached said they need the node;
    - suspended, the mark turned dotted and wouldn't open the panel; resumed, it
      worked again;
    - another account saw no mark, and the address of one of the owner's
      files, pasted in, gave "Not found".
    Removing the node, and its files leaving the cache, was tested end to
    end on the dev VM (`e2e_node.sh`) but not on the public hub.
  - **Changed on the way:**
    - `node/README.md` gained frpc's setup for Windows (PowerShell) and
      Linux or Mac, and how to let Windows Defender allow frpc, which it
      flags as `PUA:Win32/FRProxy`, without turning anything else off;
    - the new token page gives a ready-made `node.json` with the owner's
      DID, and both files have a Save link;
    - a list naming someone other than the node's owner now says so (the
      first try listed nothing, because `node.json` named another
      account);
    - "Your node" says plainly why there are no files yet;
    - the panel says how many files are cached on the hub, and marks each
      file "cached on the hub" or "on your node only";
    - the map checks the node every 20 seconds while it's showing, so the
      mark follows a suspension without a reload;
    - "Your node" moved from `/me` to a page of its own, `/node`, with
      the request form on the new `/register` page.

## 4. Later

- Removing a node on the public hub, when the owner is done with it.
- The node's own settings page and ENiGMA's screen (fork F22).
- A single executable for Windows, Linux and Mac.
- Spec §9 steps 2 to 5: the owner's accounts and sites; sharing (drives
  for others, groups, showing to the room); compute; agents.
- Headed leaves, separately: [headed_leaves.md](headed_leaves.md).
