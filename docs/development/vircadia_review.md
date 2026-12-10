# Vircadia: what of it fits

Status: done 2026-12-10 at the owner's request. Source: the repositories
at <https://github.com/vircadia>. Same questions as the Resonite review
([resonite_review.md](resonite_review.md) §2): use it as it is, use it
changed, what its design teaches, whether to change course, and how to
work with its ecosystem.

## 1. What Vircadia is now

Two generations under one name:

- **The native engine** (`vircadia-native-core`, C++, last changed
  2025-07): High Fidelity's open-source engine, domain servers and the
  Interface client. **Overte is its fork**, already evaluated
  ([overte_evaluation.md](overte_evaluation.md)); nothing new here.
  `vircadia-web-sdk` (Apache-2.0) lets a browser connect to those native
  domain servers, which matters only if we ever bridge to Overte.
- **Vircadia World** (`vircadia-world`, Apache-2.0, TypeScript on Bun,
  2026-01; "not ready for production until 1.0"): a new, web-first
  design, with its TypeScript SDK and a Blender add-on. This is what's
  worth reading.

## 2. Vircadia World

**How it's built:**

- **PostgreSQL holds everything:** state, accounts and permissions, and
  even asset files (as `bytea`). Services in Docker Compose (Kubernetes
  optional): a WebSocket and REST API, a state manager, an asset service,
  an auth service (Azure AD), an AI inference service (Cerebras, Groq),
  Caddy, and pgweb for admins.
- **Entities are a name and typed key/values:** an entity row, and its
  metadata one row per key (JSON, text, integer, float, boolean or
  bytes, exactly one), each with who made and changed it, when, and an
  optional expiry ("delete if not updated for N ms"). Clients change and
  receive single keys, not whole entities.
- **Sync groups:** every entity is in one, and each group has its own
  tick rate and buffer: `REALTIME` 20 ms, `NORMAL` 50 ms, `BACKGROUND`
  200 ms, `STATIC` 500 ms. Permissions are per group, enforced by the
  database itself (row-level security), not by the API.
- **Ticks:** the state manager snapshots changed entities each tick, for
  lag compensation and anti-cheat later (still in development).
- **Load priority** per entity: what a client loads first.
- **The web client:** Babylon.js with Vue. **Blender tools** build a
  whole world in Blender (models, zones, web entities) and export it to
  the server.

**As it is? No.** A different stack (Bun, PostgreSQL, Docker, Babylon.js),
one central world server with its own accounts, no levels below 3D, and
asset files kept in the database, against our rule that files come from
boards and nodes and only small records go anywhere shared
(build_board_manifest.md decisions 1 to 4). Still before
1.0, and quiet since January.

**Changed? No:** too little of it would survive.

**What to learn:**

1. **Sync groups: send things at the rate they need.** Moving people and
   thrown things every 20 to 50 ms; mobs wandering and doors less often;
   furniture and signs only when they change. Our live stream sends each
   change as it happens to everyone; giving each kind of thing a priority
   and a rate is one of the pieces build_places.md §8 says large, busy
   places need, with sending each viewer only what's near. Worth adopting
   when the live stream is reworked for that.
2. **Changes as single keys.** Sending "the light's `on` is now true", not
   the whole object again, keeps the stream small. Our instances' data
   (H36) and live objects' values could be updated a key at a time the
   same way.
3. **Expiry on things.** "Gone if nobody touches it for a minute" is a
   simple rule for dropped and thrown things, temporary signs, a
   builder's markers. Our thrown things live in memory only; an expiry
   on instances would let building place temporary things.
4. **Permissions enforced in one place, below the interface.** They use
   the database; we use one module (build_rights.ts) that every way in
   (web, text, map, 3D, tools) must go through. The lesson is to keep it
   that way: no editing path that checks rights on its own.
5. **Load priority:** an instance could carry how soon a viewer needs it
   (the door before the décor), helping phones on slow connections.
6. **A Blender add-on that exports whole places** confirms H35 decision
   13's direction (our own add-on speaking the live link).
7. **AI built in as a service** (inference for characters): for us that
   would be an outside service, opt-in and off by default, if ever.

**Change course? No.** Their move from a native engine to the web, in
TypeScript, is the same bet we made; nothing in it argues for a
different one.

**Their ecosystem:** small (the new projects have a few dozen stars) and
quiet this year. Nothing to connect to now. If we ever bridge to Overte,
`vircadia-web-sdk` is the piece to read first.

## 3. Taken forward

Nothing changes in the designs now. Noted for later:

- **The live stream, when reworked for large places** (build_places.md
  §8): priorities and rates per kind of thing (sync groups), single-key
  changes, and load priority.
- **Expiry on instances,** for temporary things, when building places
  them.


## 4. Where each lesson lives now

| Lesson | Where |
|---|---|
| Sync groups (rates by kind), single-key changes, load priority | build_places.md §8 |
| Rights checked in one place for every way of editing; expiry and load priority on instances | build_building.md §5, Later |
| A Blender add-on exporting whole places | H35 decision 13 |
| AI characters as an outside service; `vircadia-web-sdk` for Overte | hub_development_plan.md, "Ideas from the reviews" |
