//  The live model of the common space (hub plan H16, vision §8.3): who is
//  there, where, and who is talking together, streamed to each viewer over a
//  WebSocket. A small core that any view can draw, versioned, under the
//  development names (nsidPrefix + '.space.*'); see docs/development/live_model.md.
//
//  A viewer gets the whole state when they connect, then only what changed.
//  Who appears follows presence (presence.ts): nobody whose own setting is
//  off, nobody a BBS isn't allowed to show. A BBS's unconfirmed word about a
//  DID stays "name via bbs", never linked to the account behind it.
//
//  A viewer may tell the hub one thing: which board they have opened from
//  the hub's page (hub plan H14's first source). That is their own word
//  about themselves, like their presence setting, so it is shown only with
//  that setting on, only at a board that is up, and only while they keep
//  both the board and the stream open.
//
//  A BBS may also open the stream for one of its members, to show the space
//  inside the BBS (F19, the door): see Presence.doorAccess for who.
//
//  Places (H23, world.ts): each place is a zone, with its exits and room;
//  someone in the world (in its chat) is in one zone, near something. A
//  viewer who is in the world may move: by an exit (go), or to stand near
//  something in their place (approach), from the hub's page or a door; the
//  hub answers what it can't do with a notice to them alone, and tells
//  everyone who moved where (moved).
//
//  What each viewer sees differs only by whom they muted (H18): those people
//  are left out of their state, and nobody else's. Someone the hub's admin
//  blocked is in nobody's, and their own stream is closed, saying so.

import { Limiter } from './limiter.ts';
import type { BuildingState } from './building.ts';
import type { Paint } from './building_materials.ts';
import type { BuiltEntity, EditReply } from './building_ops.ts';
import type { PartsData } from './building_parts.ts';
import { boardActedThrough, notThroughBoard, throughBoard } from './through_board.ts';
import { debugReply, DebugCommands } from './debug_text.ts';

//  /orbits (H50 step 2), where the hub follows satellites
const OrbitsCommand = { name: 'orbits', usage: '/orbits [name]', about: 'where the space stations are now, over which part of the Earth and how high; or a satellite by name' };
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Chat } from './chat.ts';
import type { HubConfig } from './config.ts';
import type { Directory } from './directory.ts';
import { mobStands, type Actor, type ObjectEntity } from './live_objects.ts';
import { checkArgs, MobActionNames, sayLine, type ActionArgs, type ActionSpec } from './object_actions.ts';
import type { DoorAccess, Presence } from './presence.ts';
import type { Plug, Profiles } from './profiles.ts';
import type { Moderation } from './moderation.ts';
import type { Bbs, Registry } from './registry.ts';
import { MudPagePath } from './mud_keys.ts';
import { SignOnPath } from './signon.ts';
import { mudPlayPath, WebTermPath } from './webterm.ts';
import { acceptWebSocket, isUpgrade, type WsPeer } from './websocket.ts';
import type { Layout, Point } from './space.ts';
import { furnitureSeatAt } from './board_places.ts';
import type { GateFill, Move, Place, Seat, Standing, World } from './world.ts';
import type { NodeOf, RoomScreen, RoomStation } from './stations.ts';
import { DefaultHeight, DefaultPhysics, type Physics, type Piece } from './physics.ts';
import type { MobMove, Mobs } from './mobs.ts';
import { recordNames } from './nsids.ts';
import type { LookRef, PersonDeck, WorldLooks } from './looks.ts';
import type { PlaceSolid } from '../web/partition.js';
export type { ObjectEntity };

export const LivePath = '/space/live';
export const LiveVersion = 1;
const TickMs = 2_000;
const PokeMs = 100;
const SlowStateMs = 150;
//  a viewer this far behind is dropped; reconnecting starts afresh
const MaxBacklog = 1024 * 1024;
const MaxViewers = 1000;
//  streams one BBS may hold for its members at once
const MaxPerBbs = 100;
//  what one viewer may tell the hub in a minute; more is ignored
const MaxSaid = 20;
//  Edits in a minute, counted apart from |said|: building has its own limit
//  (editsPerMinute), which says so; asking what may be built counts here
//  too. Past this they're refused, and past twice this not heard
const MaxEditsHeard = 180;
//  the most of a typed line spoken (build_voice.md decision 4.5)
export const MaxSpoken = 300;

//  Whether |listener| hears |speaker|'s typed lines spoken (build_voice.md
//  §2e): not their own, nor from someone they muted or whose sound they
//  muted, nor if they turned it off or hear voices as text. The live
//  stream and the listening page both ask
export function hearsSaid(profiles: Pick<Profiles, 'voice'>, moderation: Pick<Moderation, 'muted' | 'hushed'>, listener: string, speaker: string): boolean {
    if (listener === speaker) {
        return false;
    }
    const mine = profiles.voice(listener);
    if (!mine.speak || 'text' === mine.hear) {
        return false;
    }
    const person = `person:${speaker}`;
    return !moderation.muted(listener).has(person) && !moderation.hushed(listener).has(person);
}
//  Moves are counted apart: steering by keys or a controller sends one at
//  each change of way, several a second, and the world keeps only the
//  latest every HeadMinMs anyway. Under MaxSaid, steering for a few
//  seconds used up the minute, and the "stop" after it was ignored
export const MaxMovesPerSecond = 20;
//  (ten a second for running while turning, and as one turns on the spot)
export const MaxMovesPerMinute = 900;
//  Faces and emoji (build_avatars.md, faces and the wheel): what a person
//  may show, and how often
export const Faces = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'relaxed'] as const;
export const Emoji = ['👍', '👋', '❤️', '😂', '😮', '😢', '😠', '🎉', '❓', '❗', '💤', '🤔'] as const;
export const MaxExpressedPerMinute = 30;
//  where one carries what one holds out: a view says so ten times a second
export const MaxHoldsPerSecond = 15;
const BbsNameRe = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
//  closed because access ended (a client should not just reconnect)
export const AccessEnded = 4403;

export interface PersonEntity {
    id: string;
    type: 'person';
    label: string;
    //  their own AT account, where the hub knows it is them
    did: string | null;
    //  account: signed in to the hub, or a BBS they confirmed; via: a BBS's
    //  word, unconfirmed; vouched: a BBS member with no AT account
    kind: 'account' | 'via' | 'vouched';
    //  their picture, as the hub serves it, or null: their Bluesky one,
    //  for an account whose owner hasn't turned it off (pictures.ts), or a
    //  portrait a BBS offers for them (member_assets.ts), with its credit
    //  and description
    picture: { url: string; width: number; height: number; credit?: string; description?: string } | null;
    //  the model they wear in 3D (looks.ts), where there is one
    model?: LookRef;
    //  the deck they carry, as they chose it (looks.ts personDeck); null
    //  for none; without it, the room's default
    deck?: PersonDeck | null;
    //  building a draft where they stand (H36 step 3b), so what they do
    //  there, unseen by others, is explained
    drafting?: boolean;
    //  in build mode, the dev tool in their hand (1.67)
    building?: boolean;
    //  the built thing in their place they're using now (its terminal, or
    //  its panel, is open), where a cable shows for it: only that they use
    //  it, never what for
    using?: string;
    //  where on them a cable goes in, where they chose (profiles.ts Plugs);
    //  left out: their deck, or their hand where they carry none
    plug?: Plug;
}

export interface LeafEntity {
    id: string;
    type: 'leaf';
    name: string;
    title: string | null;
    url: string;
    online: boolean;
    //  the hub's web terminal for it, if the hub serves one
    terminal: string | null;
    //  its emblem, a small picture for the map (F21), if it has one
    emblem: { url: string; width: number; height: number; label: string } | null;
    //  the place it is in (H23: the entryway), where the hub has places
    zone?: string;
    //  the model it stands as in a hub place (looks.ts: its own, else the
    //  hub's), where either has one
    model?: LookRef;
}

//  The chat room, where the hub has no places; or a global channel
export interface RoomEntity {
    id: string;
    type: 'room';
    name: string;
    title?: string;
}

//  A place (H23): its exits lead to other zones
export interface ZoneEntity {
    id: string;
    type: 'zone';
    name: string;
    title: string;
    description: string;
    //  null: the hub's own
    owner: string | null;
    open: boolean;
    //  its own sound, where it isn't as it is (build_voice.md §2f): voices
    //  lowered to a percentage, or off; who set it; until when
    sound?: { volume: number; off: boolean; by: string; until: string | null };
    //  model: a board's own door, where it leads into its rooms
    exits: { name: string; to: string; model?: LookRef }[];
    //  a board's room's furnishings: each where it stands, how high and
    //  how turned, in its own model (drawn as made), once that's kept and
    //  passed
    //  (|seats|: where its seats are in the place, for a view to find the
    //  nearest; sitting is the hub's, by "sit furniture:<name>")
    furniture?: { name: string; at: { x: number; z: number }; up: number; turn: number; model: LookRef & { asMade: true }; seats?: Point[] }[];
    //  the stations nodes offer here (resource_node.md §1.2), for its
    //  players: each by <node>/<name>, its node and whose, its stream (the
    //  listener's browser plays it from there), credit and what's on; |with|
    //  the person whose deck carries it, while they're here and seen
    stations?: (Omit<RoomStation, 'with'> & { with?: string })[];
    //  the screens nodes offer here, for a built thing showing a node's
    //  (its screen: node), likewise
    screens?: (Omit<RoomScreen, 'with'> & { with?: string })[];
    //  its floor and walls by name from the hub's library, where its
    //  builders chose them (their looks are in |looks|)
    floor?: { name: string; n: number };
    walls?: { name: string; n: number };
    //  its own model from the library, in place of both (its look: looks.room)
    scene?: { name: string; n: number };
    //  what of it can't be walked into, besides its walls and what's built
    //  there: rectangles on its floor, corner to corner
    solids?: PlaceSolid[];
    //  the colour behind it in 3D, where its builders chose one
    sky?: string;
    //  false: no grid drawn in 3D, where its builders turned it off
    grid?: false;
    //  false: its walls' panes not tinted in 3D
    tint?: false;
    //  where people come in who come by no door or gate, and the way they
    //  face (degrees clockwise from north), where its builders set it
    start?: { at: Point; facing: number; up?: number };
    //  boards with no spot of their own stand here, scattered
    dynamic?: true;
    //  its looks by slot (looks.ts PlaceSlots): its board's over the
    //  hub's; a slot left out is the view's built-in shape
    looks?: Record<string, LookRef>;
    room: string;
    entry: boolean;
    //  its size and where its doors and boards are, in metres from its
    //  middle, x east and z south (space.ts)
    layout?: Layout;
    //  how things move there (build_places_physics.md): its mode and its
    //  numbers, so a view can draw a flight itself, the level the hub runs
    //  it at and who hosts it, and its height
    physics?: ZonePhysics & { walkSpeed: number; maxSpeed: number };
    //  walk-through openings joined in pairs (build_places_physics.md): on
    //  a wall, |at| along it, to a gate of the zone |to|
    gates?: { name: string; title: string; wall: string; at: number; width: number; height: number; to: string; toGate: string; see?: true; pass?: false;
        //  this side's frame (its library name, and its model), how far back
        //  it's set, and what fills its opening (its picture's file as image)
        frame?: { name: string; n: number }; model?: LookRef; inset?: number; round?: boolean;
        fill?: GateFill & { image?: LookRef } }[];
    //  ways into text worlds (build_places.md §5, stage 3): going through
    //  one opens its board's terminal, null while the board is offline;
    //  stood by as "portal:<name>"
    //  mud: the page for a MUD key, where the board takes MUD clients
    //  through the hub's gate (build_mud_clients.md), else null
    portals?: {
        name: string;
        title: string;
        description: string;
        board: string;
        terminal: string | null;
        mud: string | null;
        //  its board's own portal, if it has one
        model?: LookRef;
    }[];
}

//  A thing of the hub's own (build_places_physics.md): a ball, flying from
//  |from| at |since| by |flight|'s pieces (evaluated with its zone's
//  physics), at rest at |at|
export interface ThingEntity {
    id: string;
    type: 'thing';
    zone: string;
    look: string;
    by: string;
    since: string;
    from: Point;
    at: Point;
    flight: Piece[];
}

export type Entity = PersonEntity | LeafEntity | RoomEntity | ZoneEntity | ObjectEntity | ThingEntity | BuiltEntity;

export interface PresenceItem {
    id: string;
    person: string;
    //  a leaf, a room or a zone
    place: string;
    since: string | null;
    //  how the hub knows: a BBS's report, the hub's own page, the chat, or
    //  where they stand in the world (H23)
    source: 'bbs' | 'hub' | 'chat' | 'world';
    //  in the world: what they stand near ("exit:<name>", an entity id),
    //  or null for the place's entrance
    near?: string | null;
    //  in the world: where exactly, where they walked from (within the
    //  place) since |since|, and how fast, in metres a second (space.ts)
    at?: Point;
    from?: Point | null;
    speed?: number;
    //  in the air (build_places_physics.md): the pieces of the flight from
    //  |since|, each evaluated with the zone's physics
    flight?: Piece[] | null;
    //  the way they face, degrees clockwise from north
    facing?: number;
    //  sitting (1.16): on which seat of which built thing (its id, as the
    //  edit API names it); |at| is the seat
    seat?: Seat;
}

export interface Group {
    id: string;
    //  where they are together
    place: string;
    members: string[];
}

//  A data connection (resource_node.md §1.2): from a thing to its room's
//  node interface (iface:<zone>), the one every node with anything in the
//  room is merged into. |kind| data for a thing a node drives (|node|),
//  terminal for a node terminal (the |nodes| it opens); |busy| how busy it
//  has been lately, 0 (idle) to 4, never what passes
export interface Link {
    id: string;
    from: string;
    to: string;
    kind: string;
    zone?: string;
    node?: string;
    nodes?: string[];
    //  whose its one node is, for its colours: the hub's, a board's, a
    //  person's (stations.ts NodeOf)
    of?: NodeOf;
    busy?: number;
    //  a player's, while it plays a station from this node: as busy as can be
    streaming?: boolean;
    //  where a program runs for it on its node: how hard it works, 0 to 4,
    //  at so many steps a minute (its wire pulses with it); never what it
    //  computes
    compute?: number;
    rate?: number;
    //  a seat's link to its game (kind seat): the side it's a player's place for
    side?: string;
    //  a terminal's to the screen it casts to (kind cast; streaming while
    //  someone plays): its cable's colour, where it has one of its own
    colour?: string;
}

//  A room's node interface, by its zone's id
export const ifaceOf = (zone: string) => `iface:${zone}`;

//  How busy a link is, from how many times its thing changed in the last
//  BusyMs: none, a few, some, many, a stream
export const BusyMs = 30_000;
export const busyOf = (changes: number) => (changes <= 0 ? 0 : changes <= 3 ? 1 : changes <= 15 ? 2 : changes <= 60 ? 3 : 4);

//  Whether a thing changed, for how busy its link is: not its words (a
//  built thing's, saying where it is, change as others come and go) nor
//  its look (the hub's lighter copy, made after it starts)
const changedData = (a: Entity, b: Entity | undefined) => {
    const plain = (e: Entity | undefined) => JSON.stringify(e, (k, v) => ('said' === k || 'model' === k ? undefined : v));
    return plain(a) !== plain(b);
};

//  The links of a state's things: those a node drives (a board's objects
//  and mobs, its own; built things wired to one), then node terminals,
//  opening the nodes they name, or all those in their room (the hub's
//  where there are none)
export function linksOf(entities: Entity[]): Link[] {
    const links: Link[] = [];
    const inRoom = new Map<string, Set<string>>();
    const ofNode = (node: string): NodeOf => ('hub' === node ? 'hub' : 'board');
    const add = (from: string, zone: string, node: string) => {
        links.push({ id: `link:${from}`, from, to: ifaceOf(zone), kind: 'data', zone, node, of: ofNode(node) });
        inRoom.set(zone, (inRoom.get(zone) ?? new Set()).add(node));
    };
    const stations = new Map<string, NonNullable<ZoneEntity['stations']>>();
    const screens = new Map<string, NonNullable<ZoneEntity['screens']>>();
    for (const e of entities) {
        if ('zone' === e.type && (e as ZoneEntity).stations) {
            stations.set(e.id, (e as ZoneEntity).stations!);
        }
        if ('zone' === e.type && (e as ZoneEntity).screens) {
            screens.set(e.id, (e as ZoneEntity).screens!);
        }
    }
    const terminals: { id: string; zone: string; terminal: 'all' | string[] }[] = [];
    for (const e of entities) {
        const x = e as { id: string; type: string; zone?: string | null; owner?: string; node?: string; terminal?: 'all' | string[] };
        if (!x.zone) {
            continue;
        }
        if ('object' === x.type && x.owner) {
            add(x.id, x.zone, x.owner);
        } else if ('built' === x.type && (x as { player?: string }).player) {
            //  a player: wired to each node offering a station here (to its
            //  owner, where their deck carries it), the hub's while none does
            const b = x as { id: string; zone: string; on?: boolean; tuned?: string };
            const here = stations.get(b.zone) ?? [];
            const playing = b.on ? here.find(st => st.id === b.tuned) : undefined;
            const nodes = new Map<string, (typeof here)[number]>();
            for (const st of here) {
                if (!nodes.has(st.node)) {
                    nodes.set(st.node, st);
                }
            }
            if (!nodes.size) {
                add(b.id, b.zone, 'hub');
            }
            for (const [node, st] of nodes) {
                links.push({
                    id: `link:${b.id}:${node}`,
                    from: b.id,
                    to: st.with ?? ifaceOf(b.zone),
                    kind: 'data',
                    zone: b.zone,
                    node,
                    of: st.of,
                    ...(playing?.node === node ? { streaming: true } : {}),
                });
                inRoom.set(b.zone, (inRoom.get(b.zone) ?? new Set()).add(node));
            }
        } else if ('built' === x.type && 'node' === (x as { screen?: string }).screen) {
            //  a screen showing a node's: wired to the node whose it shows (to
            //  its owner, where their deck carries it), the hub's while none
            const sc = screens.get(x.zone)?.[0];
            if (sc) {
                links.push({
                    id: `link:${x.id}`,
                    from: x.id,
                    to: sc.with ?? ifaceOf(x.zone),
                    kind: 'data',
                    zone: x.zone,
                    node: sc.node,
                    of: sc.of,
                    ...(sc.compute ? { compute: sc.compute.level, rate: sc.compute.rate } : {}),
                });
                inRoom.set(x.zone, (inRoom.get(x.zone) ?? new Set()).add(sc.node));
            } else {
                add(x.id, x.zone, 'hub');
            }
        } else if ('built' === x.type && x.terminal) {
            terminals.push({ id: x.id, zone: x.zone, terminal: x.terminal });
        } else if ('built' === x.type && x.node) {
            //  (a globe's data input among them, H50: connected to the hub,
            //  which fetches the orbits)
            add(x.id, x.zone, x.node);
        }
    }
    //  a player's seat at a game (the owner's, 2026-12-21): wired to what
    //  holds the game in its room, a table, else the game's own object; no
    //  node's, a link of things, not data
    for (const e of entities) {
        const x = e as { id: string; type: string; zone?: string | null; plays?: { game: string; side: string } };
        if ('built' !== x.type || !x.plays || !x.zone) {
            continue;
        }
        const holder = entities.find(h => 'built' === h.type && (h as { zone?: string | null }).zone === x.zone && (h as { game?: string }).game === x.plays!.game);
        const object = entities.find(o => 'object' === o.type && o.id === x.plays!.game && (o as { zone?: string | null }).zone === x.zone);
        const to = holder?.id ?? object?.id;
        if (to) {
            links.push({ id: `link:${x.id}:plays`, from: x.id, to, kind: 'seat', zone: x.zone, side: x.plays.side });
        }
    }
    //  a terminal to the screen what's played at it is cast to (the owner's,
    //  2026-12-27): no node's either
    for (const e of entities) {
        const x = e as { id: string; type: string; zone?: string | null; cable?: string; arcade?: { casts?: string; busy?: true } };
        const to = 'built' === x.type && x.zone ? x.arcade?.casts : undefined;
        if (to && entities.some(s => s.id === to && (s as { zone?: string | null }).zone === x.zone)) {
            links.push({
                id: `link:${x.id}:casts`,
                from: x.id,
                to,
                kind: 'cast',
                zone: x.zone!,
                ...(x.cable?.startsWith('#') ? { colour: x.cable } : {}),
                ...(x.arcade!.busy ? { streaming: true } : {}),
            });
        }
    }
    //  a game server to the terminals it serves, and itself to its node
    //  (build_arcade_parts.md)
    for (const e of entities) {
        const x = e as { id: string; type: string; zone?: string | null; serves?: unknown; arcade?: { server?: string; busy?: true } };
        if ('built' !== x.type || !x.zone) {
            continue;
        }
        if (x.serves) {
            terminals.push({ id: x.id, zone: x.zone, terminal: [] });
        }
        const from = x.arcade?.server;
        if (from && entities.some(s => s.id === from && (s as { zone?: string | null }).zone === x.zone)) {
            links.push({ id: `link:${x.id}:served`, from, to: x.id, kind: 'serve', zone: x.zone, node: 'hub', of: 'hub', ...(x.arcade!.busy ? { streaming: true } : {}) });
        }
    }
    for (const t of terminals) {
        const nodes = 'all' === t.terminal ? [...(inRoom.get(t.zone) ?? [])].sort() : t.terminal;
        const opens = nodes.length ? nodes : ['hub'];
        links.push({ id: `link:${t.id}`, from: t.id, to: ifaceOf(t.zone), kind: 'terminal', zone: t.zone, nodes: opens, ...(1 === opens.length && 'hub' === opens[0] ? { of: 'hub' as const } : {}) });
    }
    return links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export interface LiveState {
    entities: Entity[];
    presence: PresenceItem[];
    groups: Group[];
    links: Link[];
}

type Collection = keyof LiveState;
const Collections: Collection[] = ['entities', 'presence', 'groups', 'links'];

export interface LiveSources {
    config: HubConfig;
    registry: Registry;
    presence: Presence;
    profiles: Profiles;
    directory?: Directory | null;
    chat?: Chat | null;
    //  whether the hub serves the web terminal
    webterm?: boolean;
    //  a BBS's emblem, if it has one
    emblemOf?: (bbs: Bbs) => LeafEntity['emblem'];
    //  someone's picture, if the hub has it and they allow it: the one
    //  they chose (their Bluesky picture, or a BBS's portrait)
    pictureOf?: (did: string) => PersonEntity['picture'];
    //  what a BBS offers for someone shown on its word (via, vouched)
    portraitOf?: (bbs: string, member: string) => PersonEntity['picture'];
    //  live objects (live_objects.ts), shown with the leaves they belong to
    objects?: () => ObjectEntity[];
    //  the stations each zone has on offer (stations.ts)
    stations?: () => Map<string, RoomStation[]>;
    //  and the screens (stations.ts)
    screens?: () => Map<string, RoomScreen[]>;
    //  places, and who stands where (H23)
    world?: World | null;
    //  someone acts on a live object, as checked here: what its program
    //  says, why not if it refused (build_object_actions.md §3)
    act?: (object: string, action: string, args: ActionArgs, by: Actor) => Promise<string | null>;
    //  mobs (build_mobs.md): where they are, their moves and emotes
    mobs?: Mobs | null;
    //  whether someone is one of the hub's admins, who alone see boards'
    //  rooms that aren't open (build_board_places.md)
    admin?: (did: string) => boolean;
    //  whether someone is among a mob's handlers (its record's sets, the
    //  hub's moderators), beside its keeper
    mayHandle?: (object: string, did: string) => boolean;
    //  whether someone is in the sets an object's record names for one of
    //  its actions (build_groups.md stage 3)
    mayListed?: (object: string, action: string, did: string) => boolean;
    //  whether a board takes sign-on from the hub (signon.ts): its
    //  terminal is then opened through the hub's /signon/<board>, which
    //  signs them in on the way
    signOn?: (bbs: string) => boolean;
    //  whether a board's MUD through |portal| takes MUD clients now: the
    //  hub lets it, and its MUD proxy is up (build_mud_clients.md)
    mudClients?: (bbs: string, portal: string) => boolean;
    //  which look each slot gets (looks.ts)
    looks?: WorldLooks | null;
    //  the look someone signed in wears, as they chose it (looks.ts)
    personLookOf?: (did: string) => LookRef | null;
    //  the deck they carry, as they chose it (looks.ts personDeck)
    personDeckOf?: (did: string) => PersonDeck | null | undefined;
    plugOf?: (did: string) => Plug | null;
    //  a place's own sound (place_sound.ts), where it isn't as it is
    soundOf?: (place: string) => { volume: number; off: boolean; by: string; until: string | null } | null;
    //  satellites' orbits (H50 step 2, orbits.ts), where the admin turned
    //  them on: what the hub has (a globe carries it, wired to the hub's
    //  node), and where satellites are now in words (/orbits)
    orbits?: { summary: () => { at: string; count: number } | null; words: (name: string) => string[] };
    //  the Earth's pictures from NASA's EPIC (H50, epic.ts), where the
    //  admin turned them on: when the newest was taken, and how many (a
    //  globe connected to the hub carries it)
    epic?: { summary: () => { at: string; count: number } | null };
    //  things builders made (building.ts, H36 step 3), and a building
    //  command as typed, by someone in the world: what it did, in their
    //  language (|accept|: their browser's Accept-Language)
    built?: () => BuiltEntity[];
    build?: (did: string, text: string, accept: string | undefined) => Promise<string>;
    //  the commands the hub reads, in a viewer's language, sent to them on
    //  connecting (space.commands), for the text views to forward and explain
    commands?: (accept: string | undefined) => { name: string; usage: string; about: string; map?: string }[];
    //  one structured edit (space.edit v1, build_building.md §8.7) as sent:
    //  done or refused, its code, the ids of what it made and the sentence;
    //  and what the edit API takes, sent on connecting (space.editing)
    edit?: (did: string, op: unknown, accept: string | undefined) => Promise<EditReply>;
    //  where someone carries |thing|, held out, as it may be passed on (true
    //  in front of them, no |at|); null if they don't hold it
    carriedAt?: (did: string, thing: string, at: { x: number; y: number; z: number } | null, facing?: number) => { x: number; y?: number; z: number } | true | null;
    editing?: () => { space: string; ops: string[]; kinds: string[] };
    //  someone's build mode (space.building), in their language, sent when
    //  a stream opens; and their last stream gone, which ends it
    buildingOf?: (did: string, accept: string | undefined) => BuildingState;
    streamsGone?: (did: string) => void;
    //  the state as someone sees it with their drafts (building.ts, step
    //  3b): the same state when they see none; and whether someone is
    //  drafting where they stand, a mark others see
    overlay?: (actor: string, state: LiveState) => LiveState;
    drafting?: (did: string) => boolean;
    //  and whether they're in build mode, seen as the dev tool they hold
    inBuildMode?: (did: string) => boolean;
    //  whether someone may see a place dug in a draft (its builder and
    //  those they share it with; building.ts maySee): such places are
    //  hidden as boards' shut rooms are, but from everyone else
    maySee?: (did: string, place: string) => boolean;
}

//  The web terminal for a BBS, through the hub's sign-on where the board
//  takes it; null where the hub serves none. A |portal| always goes by way
//  of the hub's /signon/<board>, which checks its room lets them in, and
//  where sign-on is on, carries its name for the board to start them in
//  its menu
export function terminalOf(s: LiveSources, bbs: string, portal?: string): string | null {
    if (!s.webterm) {
        return null;
    }
    return portal || s.signOn?.(bbs)
        ? `${s.config.site.publicUrl}${SignOnPath}${bbs}${portal ? `?portal=${encodeURIComponent(portal)}` : ''}`
        : `${hubUrl(s.config, `${bbs}.${s.config.domain}`)}${WebTermPath}?connect=1`;
}

export const zoneId = (place: string) => `zone:${place}`;

//  a look as an entity's field, only where there is one
//  What a thing builders made is drawn as: its own look from the library, else
//  the hub's for its kind; none for a shape of its own
export const thingLook = (looks: WorldLooks, b: { kind: string; tool?: string; empty?: boolean; shape?: string; look?: { name: string; n?: number } }): LookRef | null =>
    (b.look && looks.libraryLook(b.look.name, b.look.n)) || (b.shape || b.empty ? null : looks.pick(null, [...(b.tool ? [`thing:${b.kind}:${b.tool}`] : []), `thing:${b.kind}`]));
const modelOf = (m: LookRef | null | undefined): { model?: LookRef } => (m ? { model: m } : {});
const plugged = (p: Plug | null | undefined): { plug?: Plug } => (p ? { plug: p } : {});
const deckOf = (d: PersonDeck | null | undefined): { deck?: PersonDeck | null } => (undefined === d ? {} : { deck: d });

//  What fills a gate, its picture's file with it
function filledWith(s: Pick<LiveSources, 'looks'>, fill: GateFill): GateFill & { image?: LookRef } {
    const image = fill.picture ? s.looks?.libraryLook(fill.picture.name, fill.picture.n, 'picture') : null;
    return { ...fill, ...(image ? { image } : {}) };
}

//  the least and the most a copied texture may cover, metres
const TextureMetres = [0.01, 50] as const;
const held = (v: number): number => Number(Math.min(TextureMetres[1], Math.max(TextureMetres[0], v)).toPrecision(4));

//  A thing's paint with its textures' files: one the library has no more, or
//  whose model it hasn't, leaves its colour
function laidOut(s: Pick<LiveSources, 'looks'>, paint: Paint): Paint {
    const on = Object.entries(paint.on).map(([m, { texture, ...coat }]) => {
        if (texture && 'of' in texture) {
            const t = s.looks?.texture(texture.of, texture.m, texture.patch);
            const [across, up] = (t?.metres ?? [1, 1]).map(v => held(v * (texture.size ?? 1))) as [number, number];
            return [m, t ? { ...coat, texture: { ...texture, from: t.from, url: Object.values(t.pictures.colour ?? {})[0], pictures: t.pictures, metres: across, up, credit: t.credit } } : coat];
        }
        const picture = texture && s.looks?.libraryLook(texture.name, texture.n, 'picture');
        return [m, picture ? { ...coat, texture: { ...texture, url: picture.url, metres: picture.metres ?? 1, ...(picture.credit ? { credit: picture.credit } : {}) } } : coat];
    });
    return { of: paint.of, on: Object.fromEntries(on) as Paint['on'] };
}

//  A board's room's furniture, each piece in its own model (checked as a
//  board's look: looks.ts ownLook), drawn as made; a piece whose model
//  isn't kept yet, or failed, left out
export function furnished(s: Pick<LiveSources, 'looks'>, p: Place): { furniture?: ZoneEntity['furniture'] } {
    if (!p.owner || !p.furniture?.length || !s.looks) {
        return {};
    }
    const out: NonNullable<ZoneEntity['furniture']> = [];
    for (const f of p.furniture) {
        const look = s.looks.ownLook(p.owner, { model: f.model, ...(f.credit ? { credit: f.credit } : {}) }, 'object');
        if (look) {
            const seats = (f.seats ?? []).map((_, i) => furnitureSeatAt(f, i)!.at);
            out.push({ name: f.name, at: f.at, up: f.up, turn: f.turn, model: { ...look, asMade: true }, ...(seats.length ? { seats } : {}) });
        }
    }
    return out.length ? { furniture: out } : {};
}
const lookMap = (m: Record<string, LookRef> | undefined): { looks?: Record<string, LookRef> } => (m && Object.keys(m).length ? { looks: m } : {});

export interface ZonePhysics extends Physics {
    level: 1;
    host: 'hub';
    height: number;
}

//  A place's physics as the zone says it: level 1, on the hub, for now
export function zonePhysics(p: Pick<Place, 'physics' | 'height'>): ZonePhysics {
    return { ...(p.physics ?? DefaultPhysics), level: 1, host: 'hub', height: p.height ?? DefaultHeight };
}

//  A view's own name for a step it sent (H53), given back with it
function stepOf(message: object): string | undefined {
    const step = (message as { step?: unknown }).step;
    return 'string' === typeof step && /^[A-Za-z0-9:_-]{1,32}$/.test(step) ? step : undefined;
}

//  Someone the hub's page says has a board open
export interface Visit {
    did: string;
    bbs: string;
    since: string;
}

//  Someone the hub's page says is using a built thing
export interface Use {
    did: string;
    thing: string;
}

function short(value: string): string {
    return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

//  A place's sound for the model, where it isn't as it is
function soundOf(s: { soundOf?: (place: string) => { volume: number; off: boolean; by: string; until: string | null } | null }, place: string) {
    const sound = s.soundOf?.(place);
    return sound ? { sound: { volume: sound.volume, off: sound.off, by: sound.by, until: sound.until } } : {};
}

//  How the model names a person: by DID where the hub knows it is them,
//  otherwise by what the BBS calls them, which never reveals a DID
export function personId(p: { kind: string; did: string | null; bbs: string; label: string }): string {
    return 'account' === p.kind && p.did ? `person:${p.did}` : `person:${p.kind}:${p.bbs}:${short(`${p.bbs}\n${p.label}`)}`;
}

export function hubUrl(config: HubConfig, host: string): string {
    return `https://${host}${443 === config.edge.httpsPort ? '' : `:${config.edge.httpsPort}`}`;
}

//  The state as anyone allowed in sees it
export function buildState(s: LiveSources, visits: Visit[] = [], uses: Use[] = [], cost?: { built: number }): LiveState {
    const people = new Map<string, PersonEntity>();
    const presence: PresenceItem[] = [];
    const leaves: LeafEntity[] = [];
    const rooms: RoomEntity[] = [];
    const things: ThingEntity[] = [];
    const groups: Group[] = [];
    //  someone signed in to the hub, as their own account
    const account = (did: string): string => {
        const id = `person:${did}`;
        if (!people.has(id)) {
            const handle = s.profiles.get(did)?.handle;
            people.set(id, {
                id,
                type: 'person',
                label: handle ? `@${handle}` : did,
                did,
                kind: 'account',
                picture: s.pictureOf?.(did) ?? null,
                ...modelOf(s.personLookOf?.(did)),
                ...deckOf(s.personDeckOf?.(did)),
                ...plugged(s.plugOf?.(did)),
            });
        }
        return id;
    };

    const world = s.chat && s.config.space.chat.enabled ? (s.world ?? null) : null;
    for (const bbs of s.registry.list()) {
        if ('active' !== bbs.state || !s.presence.ratingAllowed(bbs)) {
            continue;
        }
        const entry = s.directory?.forBbs(bbs) ?? null;
        const url = hubUrl(s.config, `${bbs.name}.${s.config.domain}`);
        leaves.push({
            id: `leaf:${bbs.name}`,
            type: 'leaf',
            name: bbs.name,
            title: entry?.listing.name ?? null,
            url,
            online: bbs.connected,
            terminal: terminalOf(s, bbs.name),
            emblem: s.emblemOf?.(bbs) ?? null,
            ...(world ? { zone: zoneId(world.standsIn(bbs.name)) } : {}),
            ...modelOf(s.looks?.pick(bbs.name, ['board'])),
        });
    }

    for (const p of s.presence.around()) {
        const id = personId(p);
        if (!people.has(id)) {
            people.set(id, {
                id,
                type: 'person',
                label: p.label,
                did: p.did,
                kind: p.kind,
                picture:
                    'account' === p.kind && p.did
                        ? (s.pictureOf?.(p.did) ?? null)
                        : (s.portraitOf?.(p.bbs, p.member) ?? null),
                //  someone shown on a board's word wears its look for its members
                ...modelOf('account' === p.kind && p.did ? s.personLookOf?.(p.did) : s.looks?.pick(p.bbs, ['person'])),
                ...deckOf('account' === p.kind && p.did ? s.personDeckOf?.(p.did) : undefined),
                ...plugged('account' === p.kind && p.did ? s.plugOf?.(p.did) : null),
            });
        }
        presence.push({
            id: `${id}@leaf:${p.bbs}`,
            person: id,
            place: `leaf:${p.bbs}`,
            since: p.onlineSince,
            source: 'bbs',
        });
    }

    //  boards opened from the hub's page, where the BBS hasn't said so itself
    const up = new Set(leaves.filter(l => l.online).map(l => l.name));
    const said = new Set(presence.map(p => p.id));
    for (const v of [...visits].sort((a, b) => a.since.localeCompare(b.since))) {
        if (!up.has(v.bbs) || !s.profiles.get(v.did)?.presence || !s.presence.mayJoin(v.did)) {
            continue;
        }
        const id = `person:${v.did}`;
        const at = `${id}@leaf:${v.bbs}`;
        if (said.has(at)) {
            continue;
        }
        said.add(at);
        presence.push({ id: at, person: account(v.did), place: `leaf:${v.bbs}`, since: v.since, source: 'hub' });
    }

    const zones: ZoneEntity[] = [];
    const offered = s.stations?.() ?? new Map<string, RoomStation[]>();
    const offeredScreens = s.screens?.() ?? new Map<string, RoomScreen[]>();
    if (world) {
        //  the places, and who stands in each: people in the world with
        //  their own setting on, as their account
        for (const p of world.places) {
            zones.push({
                id: zoneId(p.id),
                type: 'zone',
                name: p.id,
                title: p.title,
                description: p.description,
                owner: p.owner ? `leaf:${p.owner}` : null,
                open: world.isOpen(p.id),
                ...soundOf(s, p.id),
                exits: p.exits.map(e => ({ name: e.name, to: zoneId(e.to), ...modelOf(e.board ? s.looks?.boardLook(e.board, 'door') : null) })),
                ...furnished(s, p),
                ...(offered.get(zoneId(p.id))?.length ? { stations: offered.get(zoneId(p.id))! } : {}),
                ...(offeredScreens.get(zoneId(p.id))?.length ? { screens: offeredScreens.get(zoneId(p.id))! } : {}),
                ...lookMap(s.looks?.place(p.owner ?? null, p.own, { ...(p.floor ? { floor: p.floor } : {}), ...(p.walls ? { walls: p.walls } : {}), ...(p.scene ? { scene: p.scene } : {}) })),
                //  its builders' floor and walls, by name (looks step c)
                ...(p.floor ? { floor: p.floor } : {}),
                ...(p.walls ? { walls: p.walls } : {}),
                ...(p.scene ? { scene: p.scene } : {}),
                ...(p.solids?.length ? { solids: p.solids } : {}),
                ...(p.sky ? { sky: p.sky } : {}),
                ...(false === p.grid ? { grid: false as const } : {}),
                ...(false === p.tint ? { tint: false as const } : {}),
                ...(p.start ? { start: p.start } : {}),
                ...(p.dynamic ? { dynamic: true as const } : {}),
                room: p.room,
                entry: p.entry,
                layout: world.layout(p.id)!,
                ...(p.features && Object.keys(p.features).length ? { features: p.features } : {}),
                physics: { ...zonePhysics(p), walkSpeed: world.walkSpeed, maxSpeed: world.maxSpeed },
                ...(p.gates?.length
                    ? {
                          gates: p.gates.map(g => ({
                              name: g.name,
                              title: g.title,
                              wall: g.wall,
                              at: g.at,
                              width: g.width,
                              height: g.height,
                              to: zoneId(g.to.place),
                              toGate: g.to.gate,
                              //  seen through, and a window (the owner's, 2026-12-22)
                              ...(g.see ? { see: true as const } : {}),
                              ...(false === g.pass ? { pass: false as const } : {}),
                              ...(g.frame ? { frame: g.frame, ...modelOf(s.looks?.libraryLook(g.frame.name, g.frame.n)) } : {}),
                              ...(undefined !== g.inset ? { inset: g.inset } : {}),
                              ...(undefined !== g.round ? { round: g.round } : {}),
                              ...(g.fill ? { fill: filledWith(s, g.fill) } : {}),
                          })),
                      }
                    : {}),
                ...(p.portals?.length
                    ? {
                          portals: p.portals.map(x => {
                              //  a board's, or a MUD's own (build_headed_leaves.md),
                              //  whose terminal the hub serves itself
                              const bbs = s.registry.system(x.board);
                              return {
                                  ...x,
                                  ...modelOf(s.looks?.boardLook(x.board, 'portal')),
                                  terminal: !bbs?.connected
                                      ? null
                                      : 'mud' === bbs.kind
                                        ? s.webterm
                                            ? `${s.config.site.publicUrl}${mudPlayPath(x.board)}?connect=1`
                                            : null
                                        : terminalOf(s, x.board, x.name),
                                  mud: s.mudClients?.(x.board, x.name)
                                      ? `${s.config.site.publicUrl}${MudPagePath}?bbs=${encodeURIComponent(x.board)}&portal=${encodeURIComponent(x.name)}`
                                      : null,
                              };
                          }),
                      }
                    : {}),
            });
        }
        for (const t of world.things.values()) {
            things.push({
                id: t.id,
                type: 'thing',
                zone: zoneId(t.place),
                look: t.look,
                by: t.by,
                since: t.since,
                from: t.from,
                at: t.at,
                flight: t.flight,
            });
        }
        for (const c of world.channels) {
            rooms.push({ id: `room:${c.room}`, type: 'room', name: c.room, title: c.title });
        }
        const members = new Map<string, string[]>(world.places.map(p => [zoneId(p.id), []]));
        for (const [did, at] of world.where) {
            if (!s.profiles.get(did)?.presence || !s.presence.mayChat(did)) {
                continue;
            }
            const id = account(did);
            const zone = zoneId(at.place);
            presence.push(standingItem(id, zone, at));
            members.get(zone)?.push(id);
        }
        for (const [zone, ids] of members) {
            groups.push({ id: `group:${zone}`, place: zone, members: ids.sort() });
        }
    } else if (s.chat && s.config.space.chat.enabled) {
        //  the room: people in it with their own setting on, as their account
        const room = `room:${s.config.space.chat.room}`;
        rooms.push({ id: room, type: 'room', name: s.config.space.chat.room });
        const members: string[] = [];
        for (const { did, since } of s.chat.present()) {
            if (!s.profiles.get(did)?.presence || !s.presence.mayChat(did)) {
                continue;
            }
            const id = account(did);
            presence.push({ id: `${id}@${room}`, person: id, place: room, since, source: 'chat' });
            members.push(id);
        }
        groups.push({ id: `group:${room}`, place: room, members: members.sort() });
    }

    //  live objects, of the leaves shown only, where their boards are; and
    //  the hub's own (build_mobs.md stage 2)
    const shown = new Set(leaves.map(l => l.id));
    const objects = (s.objects?.() ?? [])
        .filter(o => shown.has(o.owner) || 'hub' === o.owner)
        //  a mob is in its own place; other objects where their boards are
        .map(o => (world && !o.mob ? { ...o, zone: zoneId(o.owner.startsWith('leaf:') ? world.standsIn(o.owner.slice(5)) : world.entry.id) } : o))
        //  its look: its board's, else the hub's, for a mob or its type
        //  (its record's own model over those, a mob's own look)
        .map(({ ownModel, ...o }) => {
            const board = o.owner.startsWith('leaf:') ? o.owner.slice(5) : null;
            const slot = o.mob ? 'mob' : 'object';
            const own = !ownModel
                ? null
                : 'library' in ownModel
                  ? (s.looks?.libraryLook(ownModel.library, ownModel.variant, 'model', slot) ?? null)
                  : board
                    ? (s.looks?.ownLook(board, ownModel, slot) ?? null)
                    : null;
            const m = own ?? s.looks?.pick(board, o.mob ? ['mob'] : [`object:${o.kind}`, 'object']);
            //  (its own drawn as made, in metres, as its record says; at the
            //  height it gives, where it gives one, H46)
            const tall = ownModel && 'model' in ownModel ? ownModel.heightCm : undefined;
            return m ? { ...o, model: own ? { ...m, asMade: true as const, ...(tall ? { heightCm: tall } : {}) } : m } : o;
        });

    const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    //  a deck's stations lead to its owner while they're seen here, else to
    //  the wall: whoever hides from the map isn't shown by their stations
    for (const z of zones) {
        const seen = (did: string | undefined) => {
            const id = did ? `person:${did}` : null;
            return id && presence.some(p => p.person === id && p.place === z.id) ? id : null;
        };
        if (z.stations) {
            z.stations = z.stations.map(({ with: did, ...st }) => (seen(did) ? { ...st, with: seen(did)! } : st));
        }
        if (z.screens) {
            z.screens = z.screens.map(({ with: did, ...sc }) => (seen(did) ? { ...sc, with: seen(did)! } : sc));
        }
    }
    const began = performance.now();
    const built = s.built?.() ?? [];
    if (cost) {
        cost.built = performance.now() - began;
    }
    //  who uses what, while both are in one place and a cable shows for it
    for (const u of uses) {
        const person = people.get(`person:${u.did}`);
        const thing = built.find(b => b.id === u.thing);
        if (person && thing?.cable && presence.some(p => p.person === person.id && p.place === thing.zone)) {
            person.using = thing.id;
        }
    }
    const entities: Entity[] = [
            ...leaves.sort(byId),
            ...zones,
            ...rooms,
            ...[...people.values()].sort(byId).map(p => (p.did && s.drafting?.(p.did) ? { ...p, drafting: true } : p)).map(p => (p.did && s.inBuildMode?.(p.did) ? { ...p, building: true } : p)),
            ...objects.sort(byId),
            ...things,
            //  built things, each wearing the hub's look for its kind
            //  (build_looks_content.md decision 3), where it has one
            ...built
                //  a globe's satellites (H50): where its data input is
                //  connected to a source of orbits, the hub alone for now
                //  (the owner's, 2026-12-22: a globe made from a kit shows
                //  none till it's connected)
                .map(b => (b.globe && 'hub' === b.node && s.orbits?.summary() ? { ...b, orbits: s.orbits.summary()! } : b))
                .map(b => (b.globe && 'hub' === b.node && s.epic?.summary() ? { ...b, epic: s.epic.summary()! } : b))
                .map(b => {
                    //  its own look from the library, by name and number (step
                    //  c), else the hub's for its kind; none for a shape of its own
                    const m = b.model ? null : s.looks && thingLook(s.looks, b);
                    //  its parts changed, while it's the model they're of
                    const { parts, ...rest } = b;
                    const kept = parts as PartsData | undefined;
                    //  painted in play: only while it's the model painted
                    const { paint, ...play } = rest.play ?? {};
                    //  (of none, a plain shape's finish)
                    const painted = paint && paint.of === (m ? m.sha256 : '') ? paint : null;
                    if (painted && rest.play) {
                        rest.play = { ...play, paint: laidOut(s, painted) };
                    }
                    if (paint && !painted) {
                        Object.keys(play).length ? (rest.play = play) : delete rest.play;
                    }
                    if (painted && m && !(kept && kept.of === m.sha256)) {
                        return { ...rest, model: s.looks!.forParts(m) };
                    }
                    if (kept && m && kept.of === m.sha256) {
                        return { ...rest, model: s.looks!.forParts(m), ...(Object.keys(kept.changed).length ? { parts: kept.changed } : {}), ...(kept.materials ? { materials: kept.materials } : {}) };
                    }
                    return m ? { ...rest, model: m } : rest;
                })
                .sort(byId),
    ];
    return {
        entities,
        presence: presence.sort(byId),
        groups,
        links: linksOf(entities),
    };
}

//  Someone in the world, as they stand (|id|: their entity's)
function standingItem(id: string, zone: string, at: Standing) {
    return {
        id: `${id}@${zone}`,
        person: id,
        place: zone,
        since: at.since,
        source: 'world' as const,
        near: at.near,
        at: at.at,
        from: at.from,
        speed: at.speed,
        ...(at.flight?.length ? { flight: at.flight } : {}),
        ...(undefined !== at.facing ? { facing: at.facing } : {}),
        ...(at.step ? { step: at.step } : {}),
        ...(at.seat ? { seat: { thing: at.seat.thing, index: at.seat.index, ...(undefined !== at.seat.facing ? { facing: at.seat.facing } : {}), ...(at.seat.turning ? { turning: at.seat.turning } : {}) } } : {}),
    };
}

//  A terminal without the names of those someone muted: who plays, and who
//  typed what
function withoutMuted(e: BuiltEntity, muted: ReadonlySet<string>): BuiltEntity {
    const a = e.arcade!;
    const theirs = (a.whose ?? []).map(w => !!w && muted.has(w));
    const plays = muted.has(a.player ?? '');
    if (!plays && !theirs.includes(true)) {
        return e;
    }
    return {
        ...e,
        arcade: {
            ...a,
            ...(plays ? { player: undefined } : {}),
            ...(a.lines ? { lines: a.lines.map((l, i): typeof l => (theirs[i] ? [l[0], l[1]] : l)), whose: a.whose!.map((w, i) => (theirs[i] ? null : w)) } : {}),
        },
    };
}

//  The state without the people a viewer muted
export function hideMuted(state: LiveState, muted: ReadonlySet<string>, seesShut: boolean | ((zone: string) => boolean) = true): LiveState {
    //  boards' rooms not open (build_board_places.md): for admins alone,
    //  with the doors into them and whoever and whatever is in them; and
    //  places dug in drafts, for those who may see them
    const sees = 'function' === typeof seesShut ? seesShut : () => seesShut;
    const shut = new Set(
        true === seesShut ? [] : state.entities.filter(e => 'zone' === e.type && !(e as ZoneEntity).open && !sees(e.id)).map(e => e.id)
    );
    if (!muted.size && !shut.size) {
        return state;
    }
    const zoneOf = (e: Entity) => (e as { zone?: string }).zone;
    return {
        entities: state.entities
            .filter(e => !muted.has(e.id) && !shut.has(e.id) && !shut.has(zoneOf(e) ?? ''))
            .map(e =>
                'zone' === e.type && shut.size
                    ? { ...e, exits: (e as ZoneEntity).exits.filter(x => !shut.has(x.to)) }
                    : //  a terminal someone muted plays at: in use, and no more
                      'built' === e.type && (e as BuiltEntity).arcade
                      ? withoutMuted(e as BuiltEntity, muted)
                      : e
            ),
        presence: state.presence.filter(p => !muted.has(p.person) && !shut.has(p.place)),
        groups: state.groups.map(g => ({ ...g, members: g.members.filter(m => !muted.has(m)) })),
        links: state.links.filter(l => !muted.has(l.from) && !muted.has(l.to) && !shut.has(l.from) && !shut.has(l.to) && !shut.has(l.zone ?? '')),
    };
}

//  The state as those who aren't building see it: without the empty things
//  others are put together under (building_under.ts), which only builders have a
//  use for (but those that may be picked up, or are away: what's under them goes
//  by them). Kept, being the same for them all; the state itself where it has none
const bare = new WeakMap<LiveState, LiveState>();
function withoutEmpty(state: LiveState): LiveState {
    let out = bare.get(state);
    if (!out) {
        const empty = (e: Entity) => 'built' === e.type && !!(e as BuiltEntity).empty && !(e as BuiltEntity).carry && !(e as BuiltEntity).away;
        out = state.entities.some(empty) ? { ...state, entities: state.entities.filter(e => !empty(e)) } : state;
        bare.set(state, out);
    }
    return out;
}

//  whether a state has boards' rooms not open
const anyShut = (state: LiveState) => state.entities.some(e => 'zone' === e.type && !(e as ZoneEntity).open);

export interface LiveChange {
    put: Partial<Record<Collection, unknown[]>>;
    remove: Partial<Record<Collection, string[]>>;
}

//  An item of a state as text, kept: a state's items are never changed,
//  only put in place of (patch), and each is compared with the one before it
//  and the one after
const texts = new WeakMap<object, string>();
function textOf(x: object): string {
    let text = texts.get(x);
    if (undefined === text) {
        texts.set(x, (text = JSON.stringify(x)));
    }
    return text;
}

//  What changed between two states, by id
export function diffState(before: LiveState, after: LiveState): LiveChange | null {
    const change: LiveChange = { put: {}, remove: {} };
    let any = false;
    for (const c of Collections) {
        const old = new Map((before[c] as { id: string }[]).map(x => [x.id, textOf(x)]));
        const now = new Map((after[c] as { id: string }[]).map(x => [x.id, x]));
        const put = [...now.values()].filter(x => old.get(x.id) !== textOf(x));
        const remove = [...old.keys()].filter(id => !now.has(id));
        if (put.length) {
            change.put[c] = put;
            any = true;
        }
        if (remove.length) {
            change.remove[c] = remove;
            any = true;
        }
    }
    return any ? change : null;
}

export interface LiveHooks {
    sessionValid(session: string): boolean;
}

interface Viewer {
    //  who they are in the model, shown or not
    you: string;
    //  a browser on the hub's page (did set), or a BBS's member (bbs set)
    did: string | null;
    bbs: string | null;
    //  who may move by this stream (H23): the browser's account, or a
    //  door's member who may talk (they confirmed that BBS)
    actor: string | null;
    allowed: () => boolean;
    //  why it ended, for the close frame: who blocked them, if someone did
    why: () => string;
    //  whose mutes apply: the viewer's own account, where the hub knows it
    muter: string | null;
    //  what they were last sent
    view: LiveState;
    peer: WsPeer;
    //  the board they say they have open from the hub's page, and since when
    at: string | null;
    atSince: string;
    //  the built thing they say they're using
    using?: string | null;
    //  their last action here (connecting, opening a board), for H19
    acted: number;
    said: number[];
    //  when their recent edits came (MaxEditsHeard)
    edited?: number[];
    //  when their recent moves came, kept apart from |said| (MaxMovesPerSecond)
    moved?: number[];
    //  when their recent faces and emoji came (MaxExpressedPerMinute)
    expressed?: number[];
    //  and where they carried what they hold out (MaxHoldsPerSecond)
    holds?: number[];
    //  their browser's languages, as it said them, for replies in theirs
    accept?: string;
}

export class Live {
    sources: LiveSources;
    hooks: LiveHooks;
    log: (line: string) => void;
    viewers = new Set<Viewer>();
    state: LiveState = { entities: [], presence: [], groups: [], links: [] };
    seq = 0;
    timer: NodeJS.Timeout | null = null;
    pokeTimer: NodeJS.Timeout | null = null;
    now: () => number;
    //  when actions were used in the last minute, by whom (their DID) and
    //  on whose objects (the owner's id), for the limits of
    //  build_object_actions.md §5
    private usedBy = new Limiter(Infinity, 60_000, () => this.now());
    private usedOn = new Limiter(Infinity, 60_000, () => this.now());
    //  when each linked thing last changed, in the last BusyMs, for how
    //  busy its link is
    private changed = new Map<string, number[]>();

    constructor(
        sources: LiveSources,
        hooks: LiveHooks,
        log: (line: string) => void = () => {},
        now: () => number = Date.now
    ) {
        this.sources = sources;
        this.hooks = hooks;
        this.log = log;
        this.now = now;
        sources.world?.onMove(m => this.moved(m));
        sources.world?.onThings(() => this.poke());
        sources.mobs?.onMove(m => this.mobMoved(m));
        sources.mobs?.onEmote((id, place, text) => this.sayIn(zoneId(place), id, id, text));
    }

    get nsid(): string {
        return recordNames(this.sources.config.directory.nsidPrefix).space;
    }

    start(): void {
        this.timer = setInterval(() => this.tick(), TickMs);
        this.timer.unref();
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
        }
        if (this.pokeTimer) {
            clearTimeout(this.pokeTimer);
        }
        this.viewers.forEach(v => v.peer.close(1001, 'going away'));
    }

    //  Something changed: send it soon, without waiting for the next tick
    poke(): void {
        if (!this.pokeTimer) {
            this.pokeTimer = setTimeout(() => {
                this.pokeTimer = null;
                this.tick();
            }, PokeMs);
            this.pokeTimer.unref();
        }
    }

    //  A browser's connection, already checked for its origin and session.
    //  Returns why not, if not
    attach(req: IncomingMessage, socket: Duplex, head: Buffer, viewer: { did: string; session: string }): number | null {
        if (!this.sources.presence.mayJoin(viewer.did)) {
            return 403;
        }
        if (!isUpgrade(req)) {
            return 400;
        }
        const you = `person:${viewer.did}`;
        if (this.full(you)) {
            return 429;
        }
        const session = viewer.session;
        this.open(req, socket, head, {
            you,
            did: viewer.did,
            bbs: null,
            actor: viewer.did,
            allowed: () => this.hooks.sessionValid(session) && this.sources.presence.mayJoin(viewer.did),
            why: () => this.why(viewer.did),
            muter: viewer.did,
        });
        return null;
    }

    //  The close frame's reason: short, and saying who, for a block
    why(did: string | null, bbs?: string, user?: string | null): string {
        const blocked = bbs ? this.sources.presence.memberBlock(bbs, did, user ?? null) : did ? this.sources.presence.blockOf(did) : null;
        return blocked ? `blocked by the admin of ${this.sources.config.domain}`.slice(0, 120) : 'access ended';
    }

    //  A BBS's connection for one of its members, already checked (site.ts):
    //  the same stream, as that member. `allowed` says whether it still holds
    attachBbs(
        req: IncomingMessage,
        socket: Duplex,
        head: Buffer,
        door: DoorAccess,
        allowed: () => boolean,
        member: { did: string | null; user: string | null } = { did: door.did, user: null }
    ): number | null {
        if (!isUpgrade(req)) {
            return 400;
        }
        const you = personId(door);
        if (this.full(you) || [...this.viewers].filter(v => v.bbs === door.bbs).length >= MaxPerBbs) {
            return 429;
        }
        this.open(req, socket, head, {
            you,
            did: null,
            bbs: door.bbs,
            actor: door.chat ? door.did : null,
            allowed,
            why: () => this.why(member.did, door.bbs, member.user),
            //  only someone the hub knows as themselves has mutes here
            muter: 'account' === door.kind ? door.did : null,
        });
        return null;
    }

    full(you: string): boolean {
        const mine = [...this.viewers].filter(v => v.you === you).length;
        return mine >= this.sources.config.space.live.maxConnections || this.viewers.size >= MaxViewers;
    }

    open(
        req: IncomingMessage,
        socket: Duplex,
        head: Buffer,
        who: Pick<Viewer, 'you' | 'did' | 'bbs' | 'actor' | 'allowed' | 'why' | 'muter'>
    ): void {
        //  bring everyone else up to date first, so the snapshot and the
        //  changes they have been sent agree
        this.tick();
        if (!this.viewers.size) {
            this.state = buildState(this.sources, this.visits(), this.uses());
        }
        const peer = acceptWebSocket(req, socket, head);
        const own = this.ownState(who, this.state);
        const view = hideMuted(own, this.muted(who.muter), this.seesZone(who));
        const accept = req.headers['accept-language'];
        const v: Viewer = {
            ...who,
            view,
            peer,
            at: null,
            atSince: '',
            said: [],
            acted: this.now(),
            ...(accept ? { accept: Array.isArray(accept) ? accept.join(',') : accept } : {}),
        };
        this.viewers.add(v);
        peer.onClose(() => {
            this.viewers.delete(v);
            if (v.actor && ![...this.viewers].some(x => x.actor === v.actor)) {
                this.sources.streamsGone?.(v.actor);
            }
            if (v.at) {
                this.poke();
            }
        });
        //  only the hub's own page opens boards (a BBS reports its own); a
        //  door may move its member
        if (v.did || v.actor) {
            peer.onText(text => this.asViewer(v, () => this.hear(v, text)));
        }
        peer.send(
            JSON.stringify({
                $type: `${this.nsid}.snapshot`,
                version: LiveVersion,
                seq: this.seq,
                //  the hub's clock, so views draw walks and flights from the
                //  same moments (build_places_physics.md, decision 5)
                now: new Date(this.now()).toISOString(),
                //  their own person, whether or not they are shown now
                you: v.you,
                ...view,
            })
        );
        //  the commands the hub reads, for those who may act (H36 step 3c)
        //  (/debug and /wires for anyone, building's where there is building)
        const commands = v.actor ? [...(this.sources.commands?.(v.accept) ?? []), ...DebugCommands, ...(this.sources.orbits ? [OrbitsCommand] : [])] : undefined;
        if (commands?.length) {
            peer.send(JSON.stringify({ $type: `${this.nsid}.commands`, version: LiveVersion, seq: this.seq, commands }));
        }
        const editing = v.actor ? this.sources.editing?.() : undefined;
        if (editing) {
            peer.send(JSON.stringify({ $type: `${this.nsid}.editing`, version: LiveVersion, seq: this.seq, ...editing }));
        }
        //  in build mode already (from another window): this one shows it too
        const building = v.actor ? this.asViewer(v, () => this.sources.buildingOf?.(v.actor!, v.accept)) : undefined;
        if (building?.on) {
            peer.send(JSON.stringify({ $type: `${this.nsid}.building`, version: LiveVersion, seq: this.seq, ...building }));
        }
    }

    seesShut(did: string | null): boolean {
        return !!did && !!this.sources.admin?.(did);
    }

    //  Which shut places a viewer sees: all, for an admin; else those dug
    //  in drafts they may see
    seesZone(v: Pick<Viewer, 'did' | 'actor' | 'bbs'>): boolean | ((zone: string) => boolean) {
        if (this.seesShut(v.did)) {
            return true;
        }
        const who = v.actor ?? v.did;
        const maySee = this.sources.maySee;
        const world = this.sources.world;
        return zone => {
            const place = zone.replace(/^zone:/, '');
            return !!who && !!maySee && !!world?.place(place)?.draftOf && this.asViewer(v, () => maySee(who, place));
        };
    }

    //  Whether a viewer sees someone or something moving between |from|
    //  and |to|: not out of or into a place shut to them
    seesMove(v: Pick<Viewer, 'did' | 'actor' | 'bbs'>, from: string | undefined, to: string | undefined): boolean {
        const sees = this.seesZone(v);
        if (true === sees) {
            return true;
        }
        const ok = (place: string | undefined) => !this.inShut(place) || (false !== sees && sees(`zone:${place}`));
        return ok(from) && ok(to);
    }

    muted(did: string | null): Set<string> {
        return did ? this.sources.presence.moderation.muted(did) : new Set();
    }

    //  |state| with a viewer's own drafts over it, and what only builders see
    //  left out for one who isn't building: |state| itself if that's all of it
    private ownState(v: Pick<Viewer, 'actor' | 'bbs'>, state: LiveState): LiveState {
        const { overlay, inBuildMode } = this.sources;
        const own = overlay && v.actor ? this.asViewer(v, () => overlay(v.actor!, state)) : state;
        return v.actor && inBuildMode?.(v.actor) ? own : withoutEmpty(own);
    }

    private slowSaid = -Infinity;

    //  Something |v| does, or is shown: through their board, if that's how
    //  they're here (through_board.ts)
    private asViewer<T>(v: Pick<Viewer, 'actor' | 'bbs'>, fn: () => T): T {
        return v.bbs && v.actor ? throughBoard(v.actor, v.bbs, fn) : fn();
    }

    //  The hub's own work, for everyone, whoever's act led to it
    tick(): void {
        notThroughBoard(() => this.round());
    }

    private round(): void {
        for (const v of [...this.viewers]) {
            if (!v.allowed()) {
                const why = v.why();
                this.log(`live: closed ${v.did ?? `a viewer from ${v.bbs}`}: ${why}`);
                v.peer.close(AccessEnded, why);
            }
        }
        if (!this.viewers.size) {
            return;
        }
        const before = this.state;
        const began = performance.now();
        const cost = { built: 0 };
        const next = this.busy(before, buildState(this.sources, this.visits(), this.uses(), cost));
        //  every step anyone takes waits for this: said, once in ten
        //  minutes at most, when it's slow enough to be felt
        const took = performance.now() - began;
        if (took > SlowStateMs && this.now() - this.slowSaid > 600_000) {
            this.slowSaid = this.now();
            this.log(`live: the world took ${Math.round(took)} ms to work out (${next.entities.length} things; ${Math.round(cost.built)} ms of it what's built): moving will lag`);
        }
        const shared = diffState(before, next);
        this.state = next;
        const seq = this.seq + 1;
        const message = (change: LiveChange) =>
            JSON.stringify({ $type: `${this.nsid}.change`, version: LiveVersion, seq, now: new Date(this.now()).toISOString(), ...change });
        const sharedText = shared ? message(shared) : null;
        const mutes = new Map<string, Set<string>>();
        let sent = false;
        for (const v of [...this.viewers]) {
            let muted: Set<string> = new Set();
            if (v.muter) {
                muted = mutes.get(v.muter) ?? this.muted(v.muter);
                mutes.set(v.muter, muted);
            }
            let text: string | null;
            const sees = this.seesShut(v.did);
            //  their drafts, and those shared with them, over the places (H36 step 3b)
            const own = this.ownState(v, next);
            if (own === next && !muted.size && (sees || (!anyShut(next) && !anyShut(before))) && v.view === before) {
                text = sharedText;
                v.view = next;
            } else {
                const view = hideMuted(own, muted, sees || this.seesZone(v));
                const change = diffState(v.view, view);
                text = change ? message(change) : null;
                v.view = view;
            }
            if (text) {
                sent = this.send(v, text) || sent;
            }
        }
        if (sent) {
            this.seq = seq;
        }
    }

    //  Someone went on, turned or stopped within their place: that one
    //  change made to the state, and sent to those who see them, without
    //  working the whole world out again. False if more than that changed,
    //  or they aren't in the state yet: then the whole round is due. (It
    //  comes every TickMs in any case, and would put right what this left)
    private stepped(m: Move): boolean {
        const at = this.sources.world?.where.get(m.did);
        const seat = (s: Standing | null | undefined) => (s?.seat ? `${s.seat.thing} ${s.seat.index}` : '');
        if (!at || !m.from || !m.to || m.by || m.from.place !== at.place || m.to.place !== at.place || seat(m.from) !== seat(at) || this.sources.world!.place(at.place)?.draftOf) {
            return false;
        }
        const person = `person:${m.did}`;
        const done = this.patch('presence', standingItem(person, zoneId(at.place), at));
        //  what they carry goes with them, on the round this asks for
        if (done && this.state.entities.some(e => (e as { heldBy?: string }).heldBy === person)) {
            this.poke();
        }
        return done;
    }

    //  The same for a mob
    private mobStepped(m: MobMove): boolean {
        if (!m.from || !m.to || m.by || m.from.place !== m.to.place || !m.to.at) {
            return false;
        }
        const was = this.state.entities.find(e => e.id === m.id) as ObjectEntity | undefined;
        if (!was?.mob || was.zone !== zoneId(m.to.place)) {
            return false;
        }
        const { facing: _, ...rest } = was as ObjectEntity & { facing?: number };
        return this.patch('entities', { ...rest, near: m.to.near, ...mobStands(m.to) });
    }

    //  |item| put in place of the one of its id in |collection|, in the
    //  state and in what each viewer was sent, and sent to those whose own
    //  view has it (one they muted, or in a place shut to them, isn't in
    //  it). False if the state has none of that id
    private patch<C extends 'presence' | 'entities'>(collection: C, item: LiveState[C][number]): boolean {
        const put = (state: LiveState): LiveState | null => {
            const list = state[collection] as { id: string }[];
            const i = list.findIndex(x => x.id === item.id);
            return i < 0 ? null : { ...state, [collection]: list.with(i, item) };
        };
        const before = this.state;
        const next = this.viewers.size ? put(before) : null;
        if (!next) {
            return false;
        }
        this.state = next;
        const seq = this.seq + 1;
        const text = JSON.stringify({ $type: `${this.nsid}.change`, version: LiveVersion, seq, now: new Date(this.now()).toISOString(), put: { [collection]: [item] }, remove: {} });
        let sent = false;
        for (const v of [...this.viewers]) {
            const view = v.view === before ? next : put(v.view);
            if (view) {
                v.view = view;
                sent = this.send(v, text) || sent;
            }
        }
        if (sent) {
            this.seq = seq;
        }
        return true;
    }

    //  |text| to |v|; a viewer who can't keep up falls behind alone
    private send(v: Viewer, text: string): boolean {
        if (v.peer.backlog() > MaxBacklog) {
            v.peer.close(1013, 'too far behind');
            return false;
        }
        v.peer.send(text);
        return true;
    }

    //  |next| with how busy each link is: how often its thing changed lately
    busy(before: LiveState, next: LiveState): LiveState {
        if (!next.links.length && !this.changed.size) {
            return next;
        }
        const now = this.now();
        const old = new Map(before.entities.map(e => [e.id, e]));
        const things = new Map(next.entities.map(e => [e.id, e]));
        const kept = new Map<string, number[]>();
        for (const l of next.links) {
            const times = (this.changed.get(l.from) ?? []).filter(t => now - t < BusyMs);
            const was = old.get(l.from);
            if (was && changedData(was, things.get(l.from))) {
                times.push(now);
            }
            kept.set(l.from, times);
        }
        this.changed = kept;
        return { ...next, links: next.links.map(l => ({ ...l, busy: l.streaming ? 4 : 'cast' === l.kind || 'serve' === l.kind ? 0 : busyOf(kept.get(l.from)?.length ?? 0) })) };
    }

    //  What a viewer tells the hub: { "$type": "<nsid>.at", "place": "leaf:<name>" | null }
    hear(v: Viewer, text: string): void {
        const now = this.now();
        const minute = now - 60_000;
        let message: { $type?: unknown; place?: unknown; exit?: unknown; near?: unknown; x?: unknown; z?: unknown };
        try {
            message = JSON.parse(text) as typeof message;
        } catch {
            message = {};
        }
        if (
            [`${this.nsid}.go`, `${this.nsid}.approach`, `${this.nsid}.walk`, `${this.nsid}.jump`, `${this.nsid}.head`, `${this.nsid}.stop`, `${this.nsid}.face`].includes(
                message?.$type as string
            )
        ) {
            const moved = (v.moved ?? []).filter(t => t > minute);
            v.moved = moved;
            //  a stop is let through past the limits, up to twice them: one
            //  dropped leaves someone running to the wall
            const most = `${this.nsid}.stop` === message?.$type ? 2 : 1;
            if (moved.length >= most * MaxMovesPerMinute || moved.filter(t => t > now - 1000).length >= most * MaxMovesPerSecond) {
                return;
            }
            moved.push(now);
            return this.move(v, message);
        }
        //  { "$type": "<nsid>.express", "face": "happy" } or { ..., "emoji": "👍" }
        if (`${this.nsid}.express` === message?.$type) {
            const times = (v.expressed ?? []).filter(t => t > minute);
            v.expressed = times;
            if (times.length >= MaxExpressedPerMinute || times.filter(t => t > now - 1000).length >= 3) {
                return;
            }
            times.push(now);
            this.express(v, message as { face?: unknown; emoji?: unknown });
            return;
        }
        //  { "$type": "<nsid>.hold", "thing": "built:i15", "at": { "x", "y", "z" } }
        if (`${this.nsid}.hold` === message?.$type) {
            const times = (v.holds ?? []).filter(t => t > now - 1000);
            v.holds = times;
            if (times.length < MaxHoldsPerSecond) {
                times.push(now);
                this.hold(v, message as { thing?: unknown; at?: unknown; facing?: unknown });
            }
            return;
        }
        const edits = `${this.nsid}.edit` === message?.$type;
        const said = (edits ? (v.edited ?? []) : v.said).filter(t => t > minute);
        v[edits ? 'edited' : 'said'] = said;
        if (said.length >= (edits ? 2 * MaxEditsHeard : MaxSaid)) {
            return;
        }
        said.push(now);
        //  { "$type": "<nsid>.build", "text": "/make seat \"armchair\" by the fireplace" }
        if (`${this.nsid}.build` === message?.$type) {
            const m = message as { text?: unknown };
            if (!v.actor || 'string' !== typeof m.text || !m.text.trim() || m.text.length > 2000) {
                return;
            }
            //  /debug and /wires (debug_text.ts): from what they see, a line
            //  a notice, so a door's short lines keep each whole
            const orbitsAsked = /^\/orbits(?:\s+(.*))?$/i.exec(m.text.trim());
            if (orbitsAsked && this.sources.orbits) {
                for (const line of this.sources.orbits.words(orbitsAsked[1] ?? '')) {
                    this.notice(v, line);
                }
                return;
            }
            const debug = debugReply(v.view, v.you, m.text);
            if (debug) {
                for (const line of debug) {
                    this.notice(v, line);
                }
                return;
            }
            if (!this.sources.build) {
                this.notice(v, "There's no building on this hub.");
                return;
            }
            v.acted = this.now();
            void this.sources.build(v.actor, m.text, v.accept).then(
                said => this.notice(v, said),
                e => this.notice(v, (e as Error).message)
            );
            return;
        }
        //  { "$type": "<nsid>.edit", "version": 1, "ref": "e1", "op": "move", "thing": "i15", "at": { "x": 1, "z": 2 } }
        //  answered by space.edited with the same ref
        if (edits) {
            if (!v.actor) {
                return;
            }
            const { $type: _, ref, ...op } = message as Record<string, unknown>;
            const back = 'string' === typeof ref && ref.length <= 64 ? { ref } : {};
            const answer = (r: EditReply) => v.peer.send(JSON.stringify({ $type: `${this.nsid}.edited`, version: LiveVersion, seq: this.seq, ...back, ...r }));
            if (said.length > MaxEditsHeard) {
                answer({ ok: false, code: 'edit.often', said: "You're doing that too often: try again in a minute." });
                return;
            }
            if (!this.sources.edit) {
                answer({ ok: false, code: 'edit.none', said: "There's no building on this hub." });
                return;
            }
            v.acted = this.now();
            void this.sources.edit(v.actor, op, v.accept).then(answer, e => answer({ ok: false, code: 'build.refused', said: (e as Error).message }));
            return;
        }
        if (`${this.nsid}.use` === message?.$type) {
            const m = message as { object?: unknown; action?: unknown; args?: unknown };
            if (!v.actor || 'string' !== typeof m.object || 'string' !== typeof m.action) {
                return;
            }
            v.acted = this.now();
            const actor = v.actor;
            void this.use(actor, this.actorOf(actor, v.you), m.object, m.action, m.args).then(refused => {
                if (refused) {
                    this.notice(v, refused);
                }
            }, e => this.notice(v, (e as Error).message));
            return;
        }
        //  { "$type": "<nsid>.using", "thing": "built:i15" | null }
        if (`${this.nsid}.using` === message?.$type) {
            const thing = (message as { thing?: unknown }).thing;
            if (!v.did || (null !== thing && ('string' !== typeof thing || !/^built:[A-Za-z0-9_-]{1,64}$/.test(thing)))) {
                return;
            }
            v.acted = this.now();
            if (thing !== (v.using ?? null)) {
                v.using = thing;
                this.poke();
            }
            return;
        }
        if (`${this.nsid}.at` !== message?.$type || !v.did) {
            return;
        }
        const place = message.place;
        let at: string | null = null;
        if (typeof place === 'string' && place.startsWith('leaf:') && BbsNameRe.test(place.slice(5))) {
            at = place.slice(5);
        } else if (null !== place) {
            return;
        }
        v.acted = this.now();
        if (at !== v.at) {
            v.at = at;
            v.atSince = new Date(this.now()).toISOString();
            this.poke();
        }
    }

    //  Moving, by the viewer's own word (H23): { "$type": "<nsid>.go",
    //  "exit": "north" } or { "$type": "<nsid>.approach", "near": "<id>" |
    //  null }, or { "$type": "<nsid>.walk", "x": <metres>, "z": <metres> }
    //  (to a spot in their place, from its middle, east and south). What
    //  can't be done is answered with a notice
    move(v: Viewer, message: { $type?: unknown; exit?: unknown; near?: unknown; x?: unknown; z?: unknown }): void {
        const world = this.sources.world;
        if (!world || !v.actor) {
            return;
        }
        v.acted = this.now();
        let refused: string | null;
        if (`${this.nsid}.go` === message.$type) {
            refused = 'string' === typeof message.exit ? world.go(v.actor, message.exit.slice(0, 40)) : 'Go which way?';
        } else if (`${this.nsid}.head` === message.$type) {
            //  { "$type": "<nsid>.head", "x", "y", "z" (a way, up to 1 long), "run" }
            const m = message as Record<string, unknown>;
            const n = (k: string) => (undefined === m[k] ? 0 : m[k]);
            if (!['x', 'y', 'z'].every(k => 'number' === typeof n(k))) {
                return;
            }
            //  and "facing", the way one faces meanwhile (facing.md)
            if (undefined !== m.facing && 'number' !== typeof m.facing) {
                return;
            }
            refused = world.head(
                v.actor,
                { x: n('x') as number, y: n('y') as number, z: n('z') as number },
                true === m.run,
                'number' === typeof m.facing ? m.facing : null,
                stepOf(message)
            );
        } else if (`${this.nsid}.face` === message.$type) {
            //  { "$type": "<nsid>.face", "facing": <degrees> } or { "toward": "<id>" }
            const m = message as Record<string, unknown>;
            if ('number' === typeof m.facing) {
                refused = world.face(v.actor, m.facing);
            } else if ('string' === typeof m.toward && m.toward.length <= 200 && this.presentWith(v.actor, v.muter).has(m.toward)) {
                refused = world.face(v.actor, null, m.toward);
            } else if ('string' === typeof m.toward && /^(exit|gate|portal|leaf):/.test(m.toward) && m.toward.length <= 200) {
                refused = world.face(v.actor, null, m.toward);
            } else {
                refused = "That isn't here.";
            }
        } else if (`${this.nsid}.stop` === message.$type) {
            refused = world.stop(v.actor, stepOf(message));
        } else if (`${this.nsid}.jump` === message.$type) {
            //  { "$type": "<nsid>.jump" }, or with a direction: "x", "y", "z"
            const n = (k: 'x' | 'y' | 'z') => (message as Record<string, unknown>)[k];
            const given = ['x', 'y', 'z'].some(k => undefined !== n(k as 'x'));
            if (given && !['x', 'y', 'z'].every(k => undefined === n(k as 'x') || 'number' === typeof n(k as 'x'))) {
                return;
            }
            refused = world.jump(
                v.actor,
                given ? { x: Number(n('x') ?? 0), y: Number(n('y') ?? 0), z: Number(n('z') ?? 0) } : null
            );
        } else if (`${this.nsid}.walk` === message.$type) {
            if ('number' !== typeof message.x || 'number' !== typeof message.z) {
                return;
            }
            refused = world.walk(v.actor, message.x, message.z);
        } else {
            const near = message.near;
            if (null !== near && ('string' !== typeof near || near.length > 200)) {
                return;
            }
            refused = world.approach(v.actor, near, this.presentWith(v.actor, v.muter));
        }
        if (refused) {
            this.notice(v, refused);
        }
    }

    //  Who someone acting is, as an object's program is told: their id in
    //  the model and the name it shows them by
    actorOf(did: string, you: string = `person:${did}`): Actor {
        const handle = this.sources.profiles.get(did)?.handle;
        const shown = this.state.entities.find(e => e.id === you) as PersonEntity | undefined;
        return { id: you, label: handle ? `@${handle}` : (shown?.label ?? 'Someone') };
    }

    //  Someone acts on a live object (build_object_actions.md §3), from any
    //  view: the hub's checks in order (the object, its action, who may,
    //  the arguments), then its program. Returns why not, for them alone,
    //  or null when it was done
    async use(actor: string, by: Actor, objectId: string, name: string, given: unknown): Promise<string | null> {
        if (!this.sources.act) {
            return "Objects can't be used on this hub.";
        }
        if (!this.sources.presence.mayChat(actor)) {
            return "You can't act in the common space.";
        }
        //  only those in the world act on what is in it (but the hub's own
        //  commands for a mob's handlers, which send it home from anywhere)
        const world = this.sources.chat && this.sources.config.space.chat.enabled ? this.sources.world : null;
        if (world && !world.where.has(actor) && !MobActionNames.has(name)) {
            return "You're not in the world: open the chat to step in first.";
        }
        const state = this.viewers.size ? this.state : buildState(this.sources, this.visits(), this.uses());
        const object = state.entities.find((e): e is ObjectEntity => 'object' === e.type && e.id === objectId);
        if (!object) {
            return "There's nothing like that here.";
        }
        const action = object.actions.find(a => a.name === name);
        if (!action) {
            return `${object.title} can't do "${name.slice(0, 24)}".`;
        }
        const who = this.mayUse(actor, object, action.who, action.name);
        if (who) {
            return who;
        }
        const checked = checkArgs(action, given);
        if ('refused' in checked) {
            return checked.refused;
        }
        const limits = this.sources.config.compute;
        if (this.usedBy.full(actor, limits.perPerson.actions)) {
            return "You're doing that too often: try again in a minute.";
        }
        if (this.usedOn.full(object.owner, limits.perOwner.actions)) {
            return `${object.title} and the objects beside it are busy: try again in a minute.`;
        }
        this.usedBy.add(actor);
        this.usedOn.add(object.owner);
        //  a mob's program is told where whoever acts is, so it can come
        const at = object.mob ? this.sources.world?.where.get(actor) : undefined;
        const told = at ? { ...by, place: at.place } : by;
        const refused = await this.sources.act(object.id, action.name, checked.args, told);
        if (!refused) {
            this.sayDone(object, action, by, checked.args);
        }
        this.log(`live: ${actor} used ${object.title} (${object.id}): ${action.name}${refused ? `: not done: ${refused}` : ''}`);
        return refused;
    }

    //  An action done, said in its object's place when it declares a line
    //  (build_object_actions.md §4): to each viewer standing there, but
    //  those who muted whoever did it
    private sayDone(object: ObjectEntity, action: ActionSpec, by: Actor, args: ActionArgs): void {
        const text = sayLine(action, by.label, object.title, args);
        if (!text || !object.zone) {
            return;
        }
        //  a line of its place's activity, for the mobs there
        const place = object.zone.replace(/^zone:/, '');
        this.sources.mobs?.heard(place, text);
        this.sayIn(object.zone, object.id, by.id, text);
    }

    //  A line said in a place, about an object (an action done, a mob's
    //  emote): to each viewer standing there, but those who muted |by|
    sayIn(zone: string, object: string, by: string, text: string): void {
        const world = this.sources.world;
        if (!world) {
            return;
        }
        for (const v of this.viewers) {
            const at = v.actor ? world.where.get(v.actor) : undefined;
            if (!at || zoneId(at.place) !== zone || this.muted(v.muter).has(by)) {
                continue;
            }
            v.peer.send(
                JSON.stringify({
                    $type: `${this.nsid}.acted`,
                    version: LiveVersion,
                    seq: this.seq,
                    object,
                    by,
                    text,
                })
            );
        }
    }

    //  A mob moved (mobs.ts): the state brought up to date, and everyone
    //  told how, as for people, with "object" in place of "person"
    mobMoved(m: MobMove): void {
        if (!this.mobStepped(m)) {
            this.tick();
        }
        const text = JSON.stringify({
            $type: `${this.nsid}.moved`,
            version: LiveVersion,
            seq: this.seq,
            object: m.id,
            title: m.title,
            from: m.from ? { zone: zoneId(m.from.place), near: m.from.near } : null,
            to: m.to ? { zone: zoneId(m.to.place), near: m.to.near } : null,
            exit: m.exit,
            moderated: !!m.by,
        });
        for (const v of this.viewers) {
            if (this.seesMove(v, m.from?.place, m.to?.place)) {
                v.peer.send(text);
            }
        }
    }

    //  Whether |place| is a board's room not open to everyone
    inShut(place: string | undefined): boolean {
        const world = this.sources.world;
        const p = place && world ? world.place(place) : null;
        return !!p && ((!!p.owner && !world!.isOpen(p.id)) || !!p.draftOf);
    }

    //  Whether |actor| may use an action of |object| that |who| may: its
    //  owner (its board's sysop) always may. Returns why not, if not
    mayUse(actor: string, object: ObjectEntity, who: ActionSpec['who'], action = ''): string | null {
        const bbs = object.owner.startsWith('leaf:') ? this.sources.registry.get(object.owner.slice(5)) : null;
        if (bbs && bbs.sysopDid === actor && (boardActedThrough(actor) ?? bbs.name) === bbs.name) {
            return null;
        }
        //  the hub's own: its admins are its owner
        if ('hub' === object.owner && this.sources.admin?.(actor)) {
            return null;
        }
        if ('anyone' === who) {
            return null;
        }
        if ('owner' === who) {
            return `Only the owner of ${object.title} can do that.`;
        }
        if ('handlers' === who) {
            return this.sources.mayHandle?.(object.id, actor)
                ? null
                : `Only those who look after ${object.title} can do that.`;
        }
        if ('listed' === who) {
            return this.sources.mayListed?.(object.id, action, actor)
                ? null
                : `Only those ${object.title}'s owner names can do that.`;
        }
        const at = this.sources.world?.where.get(actor);
        //  a thing that holds the game (a chessboard played elsewhere, H49):
        //  its place counts as the game's, and standing by it as near it
        const holders = at ? (this.sources.built?.() ?? []).filter(b => b.game === object.id && b.zone === zoneId(at.place)) : [];
        const here = !!at && ((!!object.zone && zoneId(at.place) === object.zone) || holders.length > 0);
        if ('here' === who) {
            return here ? null : `Only someone in the same place as ${object.title} can do that.`;
        }
        //  (and sitting in a player's seat at it, its chair, 2026-12-21)
        const seated = !!at?.seat && (this.sources.built?.() ?? []).some(b => b.plays?.game === object.id && b.id === `built:${at.seat!.thing}`);
        const near = !!at && (at.near === object.id || holders.some(b => b.id === at.near) || seated);
        return here && near ? null : `Only someone near ${object.title} can do that: approach it first.`;
    }

    //  What someone in the world can step up to in their place: the people
    //  shown there (less those they muted), and the place's leaves and
    //  objects
    presentWith(did: string, muter: string | null): Set<string> {
        const at = this.sources.world?.where.get(did);
        if (!at) {
            return new Set();
        }
        const zone = zoneId(at.place);
        const muted = this.muted(muter);
        const here = new Set<string>();
        for (const p of this.state.presence) {
            if (p.place === zone && !muted.has(p.person)) {
                here.add(p.person);
            }
        }
        for (const e of this.state.entities) {
            if (('leaf' === e.type || 'object' === e.type || 'built' === e.type) && (e as { zone?: string | null }).zone === zone) {
                here.add(e.id);
            }
        }
        return here;
    }

    //  A line someone typed in |placeId| (build_voice.md §2e), for the
    //  browsers of those standing there to speak in |voice|: not to the
    //  speaker, nor to anyone who muted them or their sound, nor to those
    //  who'd rather not hear typed lines spoken or hear voices as text
    said(did: string, placeId: string, text: string, voice: { a: string; b: string | null; k: number }): number {
        const person = `person:${did}`;
        const line = JSON.stringify({
            $type: `${this.nsid}.said`,
            version: LiveVersion,
            seq: this.seq,
            person,
            text: Array.from(text).slice(0, MaxSpoken).join(''),
            voice: { a: voice.a, b: voice.b, share: Math.round(voice.k * 100) },
        });
        let sent = 0;
        for (const v of this.viewers) {
            if (!v.did || !v.actor || this.sources.world?.where.get(v.actor)?.place !== placeId) {
                continue;
            }
            if (!hearsSaid(this.sources.profiles, this.sources.presence.moderation, v.actor, did)) {
                continue;
            }
            v.peer.send(line);
            sent++;
        }
        return sent;
    }

    //  A face or emoji someone shows (build_avatars.md, faces and the
    //  wheel): to each viewer standing in their place, themselves too
    //  (their own figure), but those who muted them; kept nowhere
    express(v: Viewer, m: { face?: unknown; emoji?: unknown }): number {
        const world = this.sources.world;
        const place = v.actor ? world?.where.get(v.actor)?.place : undefined;
        const face = (Faces as readonly unknown[]).includes(m.face) ? (m.face as string) : null;
        const emoji = (Emoji as readonly unknown[]).includes(m.emoji) ? (m.emoji as string) : null;
        if (!v.actor || !place || (!face && !emoji) || (face && emoji)) {
            return 0;
        }
        v.acted = this.now();
        const person = `person:${v.actor}`;
        return this.show(v, place, { $type: `${this.nsid}.expressed`, version: LiveVersion, seq: this.seq, person, ...(face ? { face } : { emoji }) });
    }

    //  Where someone carries what they hold out, to the others in their
    //  place (their own view drew it there already); kept nowhere
    private hold(v: Viewer, m: { thing?: unknown; at?: unknown; facing?: unknown }): number {
        const place = v.actor ? this.sources.world?.where.get(v.actor)?.place : undefined;
        const { x, y, z } = (m.at ?? { x: 0, y: 0, z: 0 }) as Record<string, unknown>;
        if (!v.actor || !place || 'string' !== typeof m.thing || ![x, y, z].every(n => 'number' === typeof n && Number.isFinite(n))) {
            return 0;
        }
        const facing = Number.isInteger(m.facing) && (m.facing as number) >= 0 && (m.facing as number) <= 360 ? (m.facing as number) : undefined;
        const at = this.sources.carriedAt?.(v.actor, m.thing, m.at ? { x: x as number, y: y as number, z: z as number } : null, facing);
        if (!at) {
            return 0;
        }
        v.acted = this.now();
        return this.show(v, place, { $type: `${this.nsid}.holding`, version: LiveVersion, seq: this.seq, person: `person:${v.actor}`, thing: m.thing, ...(undefined !== facing ? { facing } : {}), ...(true === at ? {} : { at }) }, false);
    }

    //  |message|, of what |v| does, to those standing in |place| who haven't
    //  muted them; |own|: their own view too
    private show(v: Viewer, place: string, message: object, own = true): number {
        const world = this.sources.world;
        const person = `person:${v.actor}`;
        const line = JSON.stringify(message);
        let sent = 0;
        for (const w of this.viewers) {
            if ((w === v && !own) || !w.actor || world?.where.get(w.actor)?.place !== place) {
                continue;
            }
            if (w.muter && w.actor !== v.actor && this.sources.presence.moderation?.muted(w.muter).has(person)) {
                continue;
            }
            sent += this.send(w, line) ? 1 : 0;
        }
        return sent;
    }

    //  A line for one viewer alone
    notice(v: Viewer, text: string): void {
        v.peer.send(JSON.stringify({ $type: `${this.nsid}.notice`, version: LiveVersion, seq: this.seq, text }));
    }

    //  Someone's build mode, on every stream they have, in each one's
    //  language (space.building)
    building(did: string, state: (accept: string | undefined) => BuildingState): void {
        for (const v of this.viewers) {
            if (v.actor === did) {
                v.peer.send(JSON.stringify({ $type: `${this.nsid}.building`, version: LiveVersion, seq: this.seq, ...state(v.accept) }));
            }
        }
    }

    //  Tell someone, on every stream they have, in each stream's language
    tellEach(did: string, line: (accept: string | undefined) => string): void {
        for (const v of this.viewers) {
            if (v.actor === did) {
                this.notice(v, line(v.accept));
            }
        }
    }

    //  Tell someone, on every stream they move by
    tell(did: string, text: string): void {
        for (const v of this.viewers) {
            if (v.actor === did) {
                this.notice(v, text);
            }
        }
    }

    //  Someone moved (world.ts): bring the state up to date, and tell the
    //  viewers who may see them how, so views can say "Ana arrives from the
    //  south" or "Ana walks up to you"
    moved(m: Move): void {
        const person = `person:${m.did}`;
        const shown = !!this.sources.profiles.get(m.did)?.presence && this.sources.presence.mayChat(m.did);
        if (m.by) {
            const to = m.to ? this.sources.world?.place(m.to.place)?.title : null;
            this.tell(
                m.did,
                'the hub' === m.by
                    ? `The room you were in is shut now${to ? `: you're back in ${to}` : ''}.`
                    : m.by.startsWith('owner:')
                      ? `${m.by.slice(6)}'s sysop asked you to leave its rooms${to ? `: you're back in ${to}` : ''}.`
                      : `A moderator moved you${to ? ` to ${to}` : ''}.`
            );
        }
        if (!shown || !this.stepped(m)) {
            this.tick();
        }
        if (!shown) {
            return;
        }
        const text = JSON.stringify({
            $type: `${this.nsid}.moved`,
            version: LiveVersion,
            seq: this.seq,
            person,
            from: m.from ? { zone: zoneId(m.from.place), near: m.from.near } : null,
            to: m.to ? { zone: zoneId(m.to.place), near: m.to.near } : null,
            exit: m.exit,
            moderated: !!m.by,
        });
        const mutes = new Map<string, Set<string>>();
        for (const v of this.viewers) {
            if (!this.seesMove(v, m.from?.place, m.to?.place)) {
                continue;
            }
            if (v.muter) {
                const muted = mutes.get(v.muter) ?? this.muted(v.muter);
                mutes.set(v.muter, muted);
                if (muted.has(person)) {
                    continue;
                }
            }
            v.peer.send(text);
        }
    }

    //  When someone with the hub's page open last did something there, or
    //  null if they have none open (H19)
    activeAt(did: string): number | null {
        const mine = [...this.viewers].filter(v => v.did === did);
        return mine.length ? Math.max(...mine.map(v => v.acted)) : null;
    }

    //  Boards people have open from the hub's page, by their own word
    visits(): Visit[] {
        return [...this.viewers].flatMap(v => (v.at && v.did ? [{ did: v.did, bbs: v.at, since: v.atSince }] : []));
    }

    //  What people use from the hub's page, by their own word (the last of
    //  their pages to say so)
    uses(): Use[] {
        return [...this.viewers].flatMap(v => (v.using && v.did ? [{ did: v.did, thing: v.using }] : []));
    }

    viewing(did: string): number {
        return [...this.viewers].filter(v => v.did === did).length;
    }
}
