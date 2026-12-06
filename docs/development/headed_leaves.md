# Headed Leaves Spec

Status: Draft (ideas, not yet built)
Last updated: 2026-12-05

Every endpoint a hub reaches through a tunnel is a **leaf**, with a type
([resource node spec](resource_node.md) §1.1). A **headed** leaf has its
own interface and, where it needs them, its own logins: a BBS today, and
later a MUD, a game server or a world in 3D. A **headless** one, a
resource node, has neither, and the hub mediates what it offers.

A headed leaf runs on its owner's own hardware, as a program of its own,
the way a BBS does. It isn't part of a resource node and doesn't run on
one: a node and a head can share a machine, as a node can run beside a
BBS (resource node spec §3), but each is separate, with its own
registration, token and tunnel. The hub never runs a head on its own
machine.

## 1. As a board is

The hub treats every headed leaf as it treats a board:

- **registered** with its own name, token and tunnel, by its owner, who
  answers for it under the hub's terms as a sysop does for a board;
- **listed:** a directory slot, its place on the map, its rating;
- **moderated:** reports, suspension and bans.

The rules for registering each type are open: a sysop's (approval, account
age, three boards each) were made for boards.

**Storage from its owner's node.** A head can use the drives of a
resource node its owner links to it, within the rules the owner sets:
files its members upload and download, models and files it publishes for
everyone ([resource node spec](resource_node.md) §5.3). The node stays
headless and separate; the head reaches it on loopback when they share a
machine (or straight through the filesystem, for a drive it shares as a directory), or through the hub.

## 2. Reaching its head

By the paths boards already have:

- **text:** the hub's web terminal, and MUD clients through the hub's MUD
  gate ([build_mud_clients.md](build_mud_clients.md)), its tunnel
  carrying a `tcpmux` route as a board's MUD's does. A board's portal
  opens the board's terminal, which runs a door to its MUD; a MUD leaf
  has no such terminal, so the hub's web terminal connects to its route
  itself, as the MUD gate does.
- **2D:** its own web pages through its tunnel, as a board's are.
- **3D:** places in the space, from a world manifest (§3).
- **UDP,** for game servers such as Doom-style ones: frp can carry it, but
  the hub would need a UDP gate of its own. Later.

**Portals** to it stand in its own place on the map, from its directory
slot, or in a board's room, by that board's choice, as one board links to
another.

## 3. Worlds in 3D: the manifest

A world in 3D declares, in a **world manifest,** what the hub should
instantiate: its places, with their layout and exits; its objects and
their types; its mobs; and the assets they use, by hash. These are the
same forms boards already declare rooms, live objects, types and mobs in.
With it comes the leaf's promise: "instantiate these, and my compute runs
their backends."

- The hub reads the manifest when the leaf connects, shows its places,
  and relays the objects' and mobs' updates to and from the leaf through
  the live model.
- The hub's own limits still hold (sizes, counts, update rates); the
  manifest asks, and the hub agrees.
- If the leaf goes offline, its places stay, with their objects and mobs
  stilled and marked as such, until it's back or it's removed.
- **The leaf's promise is a floor, not a claim.** The hub may run some or
  all of a world's backends itself, when it has the compute to spare and
  wants a place faster or more lifelike, and leave the rest to the leaf,
  by the [compute spec](compute.md)'s placement (the hub first, then the
  owner's own compute and so on). It never has to. Only backends that are
  WebAssembly, named by hash, can move so; the leaf's native program
  stays where its owner runs it.
- Assets are served as a leaf's ([assets spec](assets.md)); members'
  assets and looks (hub plan H22) cover what people bring.

## 4. Order

1. **A MUD leaf,** as test2's MUD runs today but registered in its own
   right: the leaf type, its directory slot and place on the map, the MUD
   gate and the web terminal to its route. **Built** 2026-12-05
   ([build_headed_leaves.md](build_headed_leaves.md)).
2. **Worlds in 3D,** with the manifest, once places, objects and their
   backends allow it (hub plans H23, H24).
3. **Game servers over UDP,** with a UDP gate.

The code is ready for this from resource nodes' step 1
([build_resource_nodes.md](build_resource_nodes.md)): leaves have a type,
and the hub asks "is it headed?" wherever it shows leaves to people.

## 5. What people read: a system

*Decided 2026-12-05.* In what people read (pages, the terms, the privacy
notice, the guides), a headed leaf is a **system**: "Your systems",
"Register a system", "What your systems may do here". Its owner stays the
**sysop**, the system operator, whatever its type, and each is labelled
with its type where it helps: "test2 (BBS)", "shadow (MUD)". "System" is
old BBS usage ("call my system") and stretches to a MUD, a game server or
a world, where "BBS" doesn't. "Leaf" stays the technical word, in the code,
the specs and the record names (`nexus.cyberspace.leaf.*`); "board" and
"BBS" stay for BBSes themselves.

The alternatives were every headed leaf counted as a BBS (no change, but
"bulletin board" for a 3D world reads oddly), "venue", and "leaf" itself
(jargon to newcomers).

The pages, the terms and the privacy notice moved to "system" the same
day, ahead of a second headed type, so the word is familiar before one
arrives; what only a BBS does (its terminal, door, splash screen and art,
its board account) still says BBS. Type labels ("test2 (BBS)") wait for a
second type, when they first tell systems apart.

## 6. Open questions

- The rules for registering each headed type.
- The manifest's format, and how much of it the hub may refuse in part.
- The UDP gate: one port for all, keyed as the MUD gate is, or a port per
  leaf.
- Whether a world's places join the hub's common space as a district of
  their own, or stand only behind portals.
