# Build: easy setups, and schemas for config files

Status: drafted 2026-12-09 at the owner's request, from the Resonite
review ([resonite_review.md](resonite_review.md) §13). Decisions
accepted by the owner the same day. Nothing built. Hub plan H38.

Resonite's own "try this" server setup states four goals: **keep it
simple, keep it stable, no additional software, no additional
credentials.** Ours fall short of that for nodes, which are meant for
ordinary people's own machines, and none of our config files can be
checked by an editor before the program reads them.

## What there is now

- **A board:** the fork's Compose file runs the board and its tunnel
  agent side by side ([joining_a_hub.md](../admin/joining_a_hub.md)); the
  image is built locally.
- **A node:** Node.js 24 installed, frpc downloaded by hand (a
  PowerShell snippet in [node/README.md](../../node/README.md)), the
  agent config and `node.json` copied from `/me`, then two programs
  started by hand, the node and frpc.
- **A hub:** set up by hand ([running_a_hub.md](../admin/running_a_hub.md)).
- **Config files** (`hub.json`, `node.json`, the fork's hub settings)
  are checked when the program starts, and only then.

## 1. Decisions for the owner

| # | Question | Recommended |
|---|---|---|
| 1 | **The goal** (accepted) | The same four as Resonite's: simple, stable, nothing extra to install, no credentials beyond the one the hub gives. A "try this" setup for each of node and board; production guides stay separate |
| 2 | **A node in one download** (accepted) | **A zip for each system** (Windows, macOS, Linux) holding the node program with its own Node runtime (Node's single-executable support, or a portable Node beside it) and **frpc** (Apache-2.0, shipped with its licence), and a start file (`start.cmd`, `start.sh`). **The node starts frpc itself** as a child process and stops it with itself, so there's one program to run and one window to close. **`/me` offers "Download your node setup"**: the node's `node.json` and agent config filled in for this person, to drop into the folder; the same secret `/me` already shows, over the same signed-in page. Then: unzip, drop, double-click. Later, a tray app that starts with the computer |
| 3 | **A node in Docker** (accepted) | Also a Compose file (the node and frpc), for people running it on a server, as boards have |
| 4 | **Boards** (accepted) | The Compose file stays; a **published image** (rebuilt on a schedule, so a sysop pulls fixes rather than building) comes when the owner approves publishing one, as it's outward-facing |
| 5 | **Schemas for config files** (accepted) | A **JSON Schema** for `hub.json`, `node.json` and the fork's hub settings, kept in the repos beside the lexicons and served by the hub (`/schemas/hub.json`…). Each file may name its schema in a `$schema` field (which the programs accept and ignore), so editors such as VS Code check it and suggest fields as it's written. **One source of truth:** where we can, the schema is **generated from the program's own definition** of its config, as Resonite generates theirs from their source and takes no edits to the schemas themselves ([resonite_review.md](resonite_review.md) §16); where we can't, a test checks that the schema and the program's own checks agree on good and bad samples, as the lexicon tests do |
| 6 | **Hosting panels** (accepted) | Later: an "egg" for a board and one for a node, for Pterodactyl and Pelican, the panels game-server hosts use |

## 2. Steps

1. **Schemas** for `node.json` and `hub.json`, with `$schema` accepted,
   served by the hub, and the agreement tests (decision 5); then the
   fork's settings.
2. **The node starting frpc itself** (decision 2), still run from a
   checkout.
3. **The node's zip** for each system, and `/me`'s download.
4. **The node's Compose file** (decision 3).
5. **Walked through:** someone who has never run a server gets a node
   going on Windows from `/me` alone.
6. Later: the board's published image (decision 4), the panels' eggs
   (decision 6), a tray app.
