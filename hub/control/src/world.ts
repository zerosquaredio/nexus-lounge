//  Places in the common space, and who stands where (hub plan H23; see
//  docs/development/build_places.md). Stage 1: the places are the hub
//  admin's, in the settings (space.places); the first is the entryway,
//  where everyone first arrives and where the boards are. Each place has
//  its own chat room, so talk is heard only there; global channels
//  (space.channels) are heard from anywhere.
//
//  Someone is in the world while they have the hub's chat open (chat.ts):
//  they arrive in the entryway, at its entrance, or where they were if they
//  left less than ten minutes ago. They move by an exit (go), or within a
//  place by naming what to stand near (approach), from any view: the map,
//  the chat page, a BBS's door. Only the hub's moderators move other people,
//  and the person moved is told.
//
//  Where exactly (space.ts): each place has a frame in metres, and each
//  person stands at a spot in it, picked when what they stand near changes.
//
//  Kept in memory only: where people stand is never written anywhere.

import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { settingSets } from './groups.ts';
import {
    DefaultHeight,
    DefaultPhysics,
    flight,
    MaxHeight,
    MinHeight,
    physicsOf,
    positionAt,
    type Box,
    type Physics,
    type Piece,
} from './physics.ts';

//  how high a jump goes under gravity, in metres
export const JumpHeight = 1;
//  a person's heading changes, at most one in this many ms (the latest kept)
export const HeadMinMs = 100;
//  the ways round a heading is rounded to
export const HeadSteps = 16;
//  how near a door, in metres, walking into the wall takes one through it
export const DoorReach = 1.5;

//  Degrees clockwise from north, of a way east |x| and south |z|
export function facingOf(x: number, z: number): number {
    return Math.round(((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360);
}

//  how long a thing lies once it lands, unless picked up
export const ThingRestsMs = 60_000;
//  the fastest anything is thrown, m/s
export const ThrowMaxSpeed = 25;
//  the height things are thrown from, a hand's
export const HandHeight = 1.2;

export type ThingLook = 'ball';

//  A thing of the hub's own, flying or at rest (build_places_physics.md)
export interface Thing {
    id: string;
    place: string;
    look: ThingLook;
    //  who threw it: a person's or a mob's id
    by: string;
    //  thrown at |since| from |from|, its flight's pieces, at rest at |at|
    since: string;
    from: Point;
    at: Point;
    flight: Piece[];
    //  when it lands (ms since the epoch)
    landsAt: number;
}
import {
    DefaultSize,
    distance,
    inside,
    layoutOf,
    MaxSize,
    MinSize,
    pairOf,
    point,
    spotBy,
    walkMs,
    type Layout,
    type Point,
} from './space.ts';

export interface Exit {
    name: string;
    //  the place it leads to
    to: string;
    //  a board's door into its rooms (build_board_places.md): the board's
    board?: string;
}

export interface Place {
    id: string;
    title: string;
    description: string;
    room: string;
    exits: Exit[];
    entry: boolean;
    //  the mobs it takes (build_mobs.md §5): visiting mobs from none, its
    //  owner's own, or any; and how many visiting at once
    mobs: { visitors: MobVisitors; max: number };
    //  its size in metres, across (x) and deep (z), and the spots the
    //  admin set for its doors and boards (space.ts)
    size: { x: number; z: number };
    spots: Record<string, Point>;
    //  its physics and its height (build_places_physics.md): gravity and
    //  DefaultHeight where it doesn't say
    physics?: Physics;
    height?: number;
    //  a board's room: the board's name (build_board_places.md); the hub's
    //  own have none
    owner?: string;
    //  ways into text worlds (build_places.md §5, stage 3): going through
    //  one opens its board's terminal; stood by as "portal:<name>"
    portals?: Portal[];
}

export interface Portal {
    name: string;
    title: string;
    description: string;
    //  the board whose terminal it opens
    board: string;
    //  someone its room keeps out is shown the board's front door
    outsiders?: 'join';
}

//  or the sets of people (build_groups.md) whose mobs it takes: a mob
//  whose keeper is in one
export type MobVisitors = 'none' | 'own' | 'any' | string[];
export const DefaultPlaceMobs = { visitors: 'own' as MobVisitors, max: 5 };

export interface Channel {
    room: string;
    title: string;
}

//  Where someone stands
export interface Standing {
    place: string;
    //  what they stand near: "exit:<name>", an entity id, or null (the
    //  place's entrance)
    near: string | null;
    since: string;
    //  where exactly (space.ts); where they walked from, if they walked
    //  (within the place), and how fast, in metres a second
    at: Point;
    from: Point | null;
    speed: number;
    //  in the air (build_places_physics.md): the pieces of the flight from
    //  |from|, begun at |since|, ending at |at|; null or absent: a walk
    flight?: Piece[] | null;
    //  the way they face, in degrees clockwise from north (decision 11)
    facing?: number;
}

//  Someone moved: arrived (from null), left (to null), went by an exit, or
//  stepped up to something within a place
export interface Move {
    did: string;
    from: Standing | null;
    to: Standing | null;
    //  the exit they left by, if they went by one
    exit: string | null;
    //  a moderator's DID or name, if one moved them
    by: string | null;
}

export const PlaceIdRe = /^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/;
const RoomRe = /^#[a-z0-9_-]{1,32}$/;
const MaxPlaces = 50;
const MaxExits = 12;
const MaxChannels = 10;
//  how long the world keeps where someone was after they left: back
//  within it, they're where they stood, and rejoin without asking
export const RememberMs = 30 * 60 * 1000;

const bad = (why: string) => new HubError('config', `space.places: ${why}`);
const word = (v: unknown, max: number): string | null =>
    'string' === typeof v && v.trim() && Array.from(v.trim()).length <= max ? v.trim() : null;

//  The places, as the settings give them: checked, with their rooms, and
//  each exit's way back added. Without any, one: the lounge, today's room
export function placesOf(config: HubConfig): Place[] {
    const given = (config.space as { places?: unknown }).places;
    if (undefined === given || (Array.isArray(given) && !given.length)) {
        return [
            {
                id: 'lounge',
                title: 'The Lounge',
                description: "The hub's common room. Doors to the boards line the walls.",
                room: config.space.chat.room,
                exits: [],
                entry: true,
                mobs: { ...DefaultPlaceMobs },
                size: { ...DefaultSize },
                spots: {},
            },
        ];
    }
    if (!Array.isArray(given) || given.length > MaxPlaces) {
        throw bad(`a list of up to ${MaxPlaces} places`);
    }
    const places: Place[] = [];
    const backs: { from: string; to: string; name: string }[] = [];
    for (const [i, raw] of given.entries()) {
        const p = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
        const id = 'string' === typeof p.id ? p.id : '';
        if (!PlaceIdRe.test(id)) {
            throw bad(`place ${i + 1}'s id is up to 24 lower-case letters, digits and -`);
        }
        const title = word(p.title, 60);
        if (!title) {
            throw bad(`${id} needs a title of up to 60 characters`);
        }
        const description = undefined === p.description ? '' : word(p.description, 1000);
        if (null === description) {
            throw bad(`${id}'s description is up to 1000 characters`);
        }
        const room =
            undefined !== p.room ? String(p.room).toLowerCase() : 0 === i ? config.space.chat.room : `#p-${id}`;
        if (!RoomRe.test(room)) {
            throw bad(`${id}'s room is # and up to 32 lower-case letters, digits, - or _`);
        }
        const exits: Exit[] = [];
        for (const e of Array.isArray(p.exits) ? p.exits : undefined === p.exits ? [] : [null]) {
            const x = (e && 'object' === typeof e ? e : {}) as Record<string, unknown>;
            const name = word(x.name, 24)?.toLowerCase();
            const to = 'string' === typeof x.to ? x.to : '';
            if (!name || !PlaceIdRe.test(to)) {
                throw bad(`${id}'s exits each have a name (up to 24 characters) and the place they lead to`);
            }
            exits.push({ name, to });
            if (undefined !== x.back) {
                const back = word(x.back, 24)?.toLowerCase();
                if (!back) {
                    throw bad(`${id}'s exit ${name}: back is the name of the way back`);
                }
                backs.push({ from: to, to: id, name: back });
            }
        }
        const mobs = { ...DefaultPlaceMobs };
        if (undefined !== p.mobs) {
            const m = (p.mobs && 'object' === typeof p.mobs ? p.mobs : null) as Record<string, unknown> | null;
            let visitors = m?.visitors ?? mobs.visitors;
            const max = m?.max ?? mobs.max;
            if (Array.isArray(visitors)) {
                visitors = settingSets(visitors, `space.places: ${id}'s mobs.visitors`);
            }
            if (
                !m ||
                !(Array.isArray(visitors) || ['none', 'own', 'any'].includes(visitors as string)) ||
                !Number.isInteger(max) ||
                (max as number) < 0 ||
                (max as number) > 50
            ) {
                throw bad(`${id}'s mobs: { "visitors": "none" | "own" | "any" | [ sets of people ], "max": 0 to 50 }`);
            }
            mobs.visitors = visitors as MobVisitors;
            mobs.max = max as number;
        }
        let size = { ...DefaultSize };
        if (undefined !== p.size) {
            const xz = pairOf(p.size);
            if (!xz || xz.some(n => n < MinSize || n > MaxSize)) {
                throw bad(`${id}'s size is [across, deep] in metres, each ${MinSize} to ${MaxSize}`);
            }
            size = { x: xz[0], z: xz[1] };
        }
        const spots: Record<string, Point> = {};
        if (undefined !== p.spots) {
            const given = (p.spots && 'object' === typeof p.spots && !Array.isArray(p.spots) ? p.spots : null) as Record<string, unknown> | null;
            if (!given) {
                throw bad(`${id}'s spots are { "exit:<name>" or "leaf:<board>": [x, z] }`);
            }
            for (const [k, v] of Object.entries(given)) {
                const xz = pairOf(v);
                if (!/^(exit:.{1,24}|leaf:[a-z0-9-]{1,40})$/.test(k) || !xz) {
                    throw bad(`${id}'s spots are { "exit:<name>" or "leaf:<board>": [x, z] } in metres, from the middle (x east, z south)`);
                }
                spots[k] = point(xz[0], xz[1]);
            }
        }
        const physics = physicsOf(p.physics, id);
        let height = DefaultHeight;
        if (undefined !== p.height) {
            if ('number' !== typeof p.height || !Number.isFinite(p.height) || p.height < MinHeight || p.height > MaxHeight) {
                throw bad(`${id}'s height is in metres, ${MinHeight} to ${MaxHeight}`);
            }
            height = p.height;
        }
        places.push({ id, title, description, room, exits, entry: 0 === i, mobs, size, spots, physics, height });
    }
    const byId = new Map(places.map(p => [p.id, p]));
    if (byId.size !== places.length) {
        throw bad('each place has an id of its own');
    }
    for (const b of backs) {
        byId.get(b.from)?.exits.push({ name: b.name, to: b.to });
    }
    for (const p of places) {
        for (const e of p.exits) {
            if (!byId.has(e.to)) {
                throw bad(`${p.id}'s exit ${e.name} leads to ${e.to}, which isn't a place`);
            }
        }
        if (new Set(p.exits.map(e => e.name)).size !== p.exits.length) {
            throw bad(`${p.id} has two exits called the same`);
        }
        if (p.exits.length > MaxExits) {
            throw bad(`${p.id} has more than ${MaxExits} exits`);
        }
        const odd = Object.keys(p.spots).find(k => k.startsWith('exit:') && !p.exits.some(e => `exit:${e.name}` === k));
        if (odd) {
            throw bad(`${p.id}'s spots name ${odd}, which isn't one of its exits`);
        }
    }
    //  every place can be reached from the entryway
    const reached = new Set([places[0]!.id]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const p of places) {
            if (reached.has(p.id)) {
                for (const e of p.exits) {
                    if (!reached.has(e.to)) {
                        reached.add(e.to);
                        grew = true;
                    }
                }
            }
        }
    }
    const away = places.find(p => !reached.has(p.id));
    if (away) {
        throw bad(`${away.id} can't be reached from ${places[0]!.id}`);
    }
    return places;
}

export function channelsOf(config: HubConfig): Channel[] {
    const given = (config.space as { channels?: unknown }).channels;
    if (undefined === given) {
        return [];
    }
    if (!Array.isArray(given) || given.length > MaxChannels) {
        throw new HubError('config', `space.channels: a list of up to ${MaxChannels} channels`);
    }
    return given.map(raw => {
        const c = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
        const room = 'string' === typeof c.room ? c.room.toLowerCase() : '';
        const title = word(c.title, 60);
        if (!RoomRe.test(room) || !title) {
            throw new HubError('config', 'space.channels: each has a room (# and up to 32 letters) and a title');
        }
        return { room, title };
    });
}

//  Check the places and channels together: each room is used once
export function checkWorld(config: HubConfig): void {
    const rooms = [...placesOf(config).map(p => p.room), ...channelsOf(config).map(c => c.room)];
    if (new Set(rooms).size !== rooms.length) {
        throw new HubError('config', 'space.places and space.channels: each chat room is used once');
    }
}

//  Find an exit by its name, or by the start of one name only ("n")
export function findExit(place: Place, said: string): Exit | null {
    const want = said.trim().toLowerCase();
    if (!want) {
        return null;
    }
    const exact = place.exits.find(e => e.name === want);
    if (exact) {
        return exact;
    }
    const starts = place.exits.filter(e => e.name.startsWith(want));
    return 1 === starts.length ? starts[0]! : null;
}

export class World {
    places: Place[];
    channels: Channel[];
    byId: Map<string, Place>;
    entry: Place;
    where = new Map<string, Standing>();
    //  where people who left were, for a while
    left = new Map<string, { standing: Standing; at: number }>();
    listeners: ((m: Move) => void)[] = [];
    now: () => number;
    //  how fast people walk, in metres a second
    walkSpeed: number;
    //  how close is by something, and how far one may be and stay by it
    nearBy: number;
    nearUntil: number;
    //  runs |fn| after |ms| (walking to a door, then through it)
    later: (ms: number, fn: () => void) => void = (ms, fn) => {
        setTimeout(fn, ms).unref?.();
    };
    //  what the world doesn't keep itself, filled in by whoever builds it:
    //  the boards a place shows (by name), where something other than a
    //  person stands (a mob; an object, by its board), and the other things
    //  standing in a place (mobs), so nobody is put on top of them
    boardsIn: (place: string) => string[] = () => [];
    thingAt: (id: string, place: string) => Point | null = () => null;
    othersIn: (place: string) => { id: string; at: Point }[] = () => [];
    //  boards' rooms (build_board_places.md): whether one is open to
    //  everyone, and why someone may not go into a place, if they may not
    isOpen: (place: string) => boolean = () => true;
    mayEnter: (did: string, place: string) => string | null = () => null;
    private placeListeners: (() => void)[] = [];

    constructor(config: HubConfig, now: () => number = Date.now) {
        this.places = placesOf(config);
        this.channels = channelsOf(config);
        this.byId = new Map(this.places.map(p => [p.id, p]));
        this.entry = this.places[0]!;
        this.now = now;
        this.walkSpeed = config.space.walkSpeed;
        this.nearBy = config.space.nearBy;
        this.nearUntil = config.space.nearUntil;
        this.maxSpeed = config.space.maxSpeed;
    }

    maxSpeed: number;

    //  A place's layout: its size, and where its doors and boards are
    layout(placeId: string): Layout | null {
        const p = this.byId.get(placeId);
        return p
            ? layoutOf(p.size, p.exits.map(e => e.name), this.boardsIn(p.id), p.spots, (p.portals ?? []).map(x => x.name))
            : null;
    }

    //  Where |near| stands in |placeId|: an exit or a board, by the layout;
    //  someone there; anything else, as filled in; null for the middle or
    //  what isn't there
    anchor(placeId: string, near: string | null): Point | null {
        if (null === near) {
            return null;
        }
        if (near.startsWith('exit:') || near.startsWith('leaf:') || near.startsWith('portal:')) {
            return this.layout(placeId)?.spots[near] ?? null;
        }
        if (near.startsWith('person:')) {
            const s = this.where.get(near.slice(7));
            return s && s.place === placeId ? s.at : null;
        }
        return this.thingAt(near, placeId);
    }

    //  A free spot in |placeId| by |near|, for |self| (an entity id), away
    //  from everyone else standing there
    spotFor(placeId: string, near: string | null, self: string): Point {
        const place = this.byId.get(placeId)!;
        const taken: Point[] = [];
        for (const [did, s] of this.where) {
            if (s.place === placeId && `person:${did}` !== self) {
                taken.push(s.at);
            }
        }
        for (const o of this.othersIn(placeId)) {
            if (o.id !== self) {
                taken.push(o.at);
            }
        }
        return spotBy(place.size, this.anchor(placeId, near), taken, !!near?.startsWith('leaf:'));
    }

    //  Standing in |placeId| by |near|, at a free spot; walked from |was|
    //  when that is in the same place
    standingAt(placeId: string, near: string | null, self: string, was: Standing | null, speed = this.walkSpeed): Standing {
        const at = this.spotFor(placeId, near, self);
        const from = was && was.place === placeId ? this.whereNow(was) : null;
        return { place: placeId, near, since: this.stamp(), at, from, speed };
    }

    //  Standing at |p| in |placeId| (kept inside its walls), by whatever
    //  is nearest there, if anything is near; walked from |was|
    standingOn(placeId: string, p: Point, self: string, was: Standing | null, speed = this.walkSpeed): Standing {
        const at = inside(this.byId.get(placeId)!.size, p);
        const from = was && was.place === placeId ? this.whereNow(was) : null;
        return { place: placeId, near: this.nearest(placeId, at, self), since: this.stamp(), at, from, speed };
    }

    //  A place's physics and its box (physics.ts)
    physicsIn(placeId: string): { physics: Physics; box: Box } {
        const p = this.byId.get(placeId)!;
        return {
            physics: p.physics ?? DefaultPhysics,
            box: { hx: p.size.x / 2, hz: p.size.z / 2, height: p.height ?? DefaultHeight },
        };
    }

    //  Where |s| is at this moment: along its walk, while it walks, or its
    //  flight, while it flies
    whereNow(s: Standing): Point {
        if (s.flight?.length) {
            const p = positionAt(this.physicsIn(s.place).physics, { pieces: s.flight }, this.now() - Date.parse(s.since));
            return point(p.x, p.z, p.y);
        }
        const ms = walkMs(s.from, s.at, s.speed);
        if (!s.from || ms <= 0) {
            return s.at;
        }
        const t = Math.max(0, Math.min(1, (this.now() - Date.parse(s.since)) / ms));
        return point(s.from.x + (s.at.x - s.from.x) * t, s.from.z + (s.at.z - s.from.z) * t, s.from.y + (s.at.y - s.from.y) * t);
    }

    //  When |s|'s walk ends (ms since the epoch)
    arrivesAt(s: Standing): number {
        if (s.flight?.length) {
            return Date.parse(s.since) + s.flight[s.flight.length - 1]!.t;
        }
        return Date.parse(s.since) + walkMs(s.from, s.at, s.speed);
    }

    //  ── Headings (build_places_physics.md, decision 11): moving one way
    //  with keys or a controller. A heading is a walk whose end is where
    //  that way meets the place's bounds, so every view draws it as a
    //  walk; a stop ends it where they are. A person's changes come at most
    //  every HeadMinMs, the latest kept, so a stop is never lost.

    private headAt = new Map<string, number>();
    private headNext = new Map<string, () => void>();

    private throttled(did: string, fn: () => void): void {
        const wait = (this.headAt.get(did) ?? 0) + HeadMinMs - this.now();
        if (wait <= 0) {
            this.headNext.delete(did);
            this.headAt.set(did, this.now());
            fn();
            return;
        }
        const waiting = this.headNext.has(did);
        this.headNext.set(did, fn);
        if (!waiting) {
            this.later(wait, () => {
                const next = this.headNext.get(did);
                this.headNext.delete(did);
                if (next) {
                    this.headAt.set(did, this.now());
                    next();
                }
            });
        }
    }

    //  Move |did| along |dir| (x east, y up, z south; its length, up to 1,
    //  the share of walking speed: a stick pushed half way), twice as fast
    //  when |run|. Up and down only where one may fly. Rounded to
    //  HeadSteps ways and quarter speeds. Returns what to tell them
    head(did: string, dir: { x: number; y: number; z: number }, run = false): string | null {
        if (!this.where.has(did)) {
            return "You're not in the world: open the chat to step in.";
        }
        if (![dir.x, dir.y, dir.z].every(n => Number.isFinite(n))) {
            return 'Which way?';
        }
        this.throttled(did, () => this.headNow(did, dir, run));
        return null;
    }

    stop(did: string): string | null {
        if (!this.where.has(did)) {
            return "You're not in the world: open the chat to step in.";
        }
        this.throttled(did, () => this.stopNow(did));
        return null;
    }

    //  Whether one may fly in |placeId|
    mayFly(placeId: string): boolean {
        const { physics } = this.physicsIn(placeId);
        return 'weightless' === physics.mode || physics.fly;
    }

    private headNow(did: string, dir: { x: number; y: number; z: number }, run: boolean): void {
        const s = this.where.get(did);
        if (!s || (s.flight?.length && this.arrivesAt(s) > this.now())) {
            return;
        }
        const fly = this.mayFly(s.place);
        const y = fly ? dir.y : 0;
        const amount = Math.min(1, Math.hypot(dir.x, y, dir.z));
        if (amount < 0.1) {
            return this.stopNow(did);
        }
        //  a quarter of walking speed at a time; HeadSteps ways round, and
        //  as many up and down
        const share = Math.ceil(amount * 4) / 4;
        const step = (2 * Math.PI) / HeadSteps;
        const yaw = Math.round(Math.atan2(dir.z, dir.x) / step) * step;
        const across = Math.hypot(dir.x, dir.z);
        const pitch = Math.round(Math.atan2(y, across) / step) * step;
        const u = { x: Math.cos(pitch) * Math.cos(yaw), y: Math.sin(pitch), z: Math.cos(pitch) * Math.sin(yaw) };
        if (across < 1e-9) {
            u.x = 0;
            u.z = 0;
        }
        const speed = Math.min(this.maxSpeed, this.walkSpeed * share * (run ? 2 : 1));
        const from = this.whereNow(s);
        const { box } = this.physicsIn(s.place);
        //  out to the bounds along u
        const until = (p: number, v: number, lo: number, hi: number) => (v > 1e-9 ? (hi - p) / v : v < -1e-9 ? (lo - p) / v : Infinity);
        const t = Math.max(
            0,
            Math.min(until(from.x, u.x, -box.hx, box.hx), until(from.y, u.y, 0, box.height), until(from.z, u.z, -box.hz, box.hz))
        );
        if (!Number.isFinite(t) || t < 0.01) {
            return this.stopNow(did);
        }
        const at = point(from.x + u.x * t, from.z + u.z * t, from.y + u.y * t);
        const facing = across >= 1e-9 ? facingOf(u.x, u.z) : s.facing;
        const to: Standing = {
            place: s.place,
            near: this.nearest(s.place, at, `person:${did}`),
            since: this.stamp(),
            at,
            from,
            speed,
            ...(undefined !== facing ? { facing } : {}),
        };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        this.resettle(`person:${did}`, s.place);
        //  walking into a door takes them through it, once there
        const door = this.doorAt(s.place, at);
        if (door) {
            this.later(Math.max(0, this.arrivesAt(to) - this.now()), () => {
                if (this.where.get(did) === to) {
                    this.go(did, door);
                }
            });
        }
    }

    //  The exit whose door is within reach of |p| on a wall, if any
    doorAt(placeId: string, p: Point): string | null {
        const layout = this.layout(placeId);
        const place = this.byId.get(placeId)!;
        let best: string | null = null;
        let bestD = DoorReach;
        for (const e of place.exits) {
            const spot = layout?.spots[`exit:${e.name}`];
            const d = spot ? Math.hypot(spot.x - p.x, spot.z - p.z) : Infinity;
            if (d <= bestD && p.y < 3) {
                best = e.name;
                bestD = d;
            }
        }
        return best;
    }

    private stopNow(did: string): void {
        const s = this.where.get(did);
        if (!s || (s.flight?.length && this.arrivesAt(s) > this.now())) {
            return;
        }
        const p = this.whereNow(s);
        const { physics, box } = this.physicsIn(s.place);
        let to: Standing;
        if ('gravity' === physics.mode && p.y > 0.01) {
            //  flying stops: they fall to the floor
            const f = flight({ ...physics, bounces: 0 }, box, p, { x: 0, y: 0, z: 0 });
            const at = point(f.rest.x, f.rest.z, f.rest.y);
            to = { place: s.place, near: this.nearest(s.place, at, `person:${did}`), since: this.stamp(), at, from: p, speed: this.walkSpeed, flight: f.pieces };
        } else {
            to = { place: s.place, near: this.nearest(s.place, p, `person:${did}`), since: this.stamp(), at: p, from: null, speed: this.walkSpeed };
        }
        if (undefined !== s.facing) {
            to.facing = s.facing;
        }
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        this.resettle(`person:${did}`, s.place);
    }

    //  Jump (build_places_physics.md, decision 4): under gravity, up
    //  JumpHeight and down, a little way toward |toward| if given; when
    //  weightless, a push at walking speed toward |toward| (up, if not),
    //  drifting to a stop. |toward| is a direction (east, up, south).
    //  Returns what to tell them if they can't
    jump(did: string, toward: { x: number; y: number; z: number } | null = null): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        if (s.flight?.length && this.arrivesAt(s) > this.now()) {
            return "You're in the air already.";
        }
        const { physics, box } = this.physicsIn(s.place);
        const len = toward ? Math.hypot(toward.x, toward.y, toward.z) : 0;
        if (toward && !(len > 0 && Number.isFinite(len))) {
            return 'Jump which way?';
        }
        const dir = toward && len > 0 ? { x: toward.x / len, y: toward.y / len, z: toward.z / len } : null;
        const v =
            'weightless' === physics.mode
                ? {
                      x: (dir?.x ?? 0) * this.walkSpeed,
                      y: (dir ? dir.y : 1) * this.walkSpeed,
                      z: (dir?.z ?? 0) * this.walkSpeed,
                  }
                : {
                      x: (dir?.x ?? 0) * this.walkSpeed * 0.5,
                      y: Math.sqrt(2 * physics.g * JumpHeight),
                      z: (dir?.z ?? 0) * this.walkSpeed * 0.5,
                  };
        const from = this.whereNow(s);
        //  people land on their feet: no bouncing
        const f = flight({ ...physics, bounces: 0 }, box, from, v);
        const at = point(f.rest.x, f.rest.z, f.rest.y);
        const to: Standing = {
            place: s.place,
            near: this.nearest(s.place, at, `person:${did}`),
            since: this.stamp(),
            at,
            from,
            speed: this.walkSpeed,
            flight: f.pieces,
        };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        this.resettle(`person:${did}`, s.place);
        return null;
    }

    //  What someone (|self|) standing at |at| in |placeId| is by (§6.1, 3):
    //  |keep|, what they were by, while it is within reach; else the
    //  nearest door, board, person or mob within reach; else nothing
    nearest(placeId: string, at: Point, self: string, keep: string | null = null): string | null {
        const kept = keep && keep !== self ? this.anchor(placeId, keep) : null;
        if (kept && distance(kept, at) <= this.nearUntil) {
            return keep;
        }
        let best: string | null = null;
        let bestD = this.nearBy;
        const consider = (id: string, p: Point) => {
            const d = distance(p, at);
            if (id !== self && d <= bestD) {
                best = id;
                bestD = d;
            }
        };
        for (const [id, p] of Object.entries(this.layout(placeId)?.spots ?? {})) {
            consider(id, p);
        }
        for (const [did, s] of this.where) {
            if (s.place === placeId) {
                consider(`person:${did}`, s.at);
            }
        }
        for (const o of this.othersIn(placeId)) {
            consider(o.id, o.at);
        }
        return best;
    }

    onMove(listener: (m: Move) => void): void {
        this.listeners.push(listener);
    }

    //  The places changed (a board's rooms came, went or changed)
    onPlaces(listener: () => void): void {
        this.placeListeners.push(listener);
    }

    //  A board's rooms are now |rooms| (none: it has none), its door into
    //  them named |door| in the hub's place |host|. Rooms gone are cleared
    //  first: those in them go out by the door, or to its place
    setBoard(bbs: string, rooms: Place[], host: string | null, door: string | null): void {
        const ids = new Set(rooms.map(r => r.id));
        const way = rooms.find(r => r.exits.some(e => e.to === host && !e.board && !this.byId.get(e.to)?.owner));
        const old = this.places.filter(p => p.owner === bbs);
        const there = host && this.byId.has(host) && !this.byId.get(host)!.owner ? host : this.entry.id;
        for (const p of old.filter(p => !ids.has(p.id))) {
            this.clear(p.id, () => false);
        }
        //  the door, taken down and put up again
        for (const p of this.places) {
            p.exits = p.exits.filter(e => e.board !== bbs);
        }
        this.places = this.places.filter(p => p.owner !== bbs);
        if (way && door) {
            for (const r of rooms) {
                r.exits = r.exits.map(e => (e.to === host ? { ...e, to: there } : e));
            }
            this.places.push(...rooms);
            const hostPlace = this.byId.get(there)!;
            const name = hostPlace.exits.some(e => e.name === door) ? `${door} (${bbs})` : door;
            hostPlace.exits.push({ name, to: way.id, board: bbs });
        }
        this.byId = new Map(this.places.map(p => [p.id, p]));
        //  anyone left in a room that went (a door that went too)
        for (const [did, s] of this.where) {
            if (!this.byId.has(s.place)) {
                this.moveTo(did, there, null, null, 'the hub');
            }
        }
        for (const l of this.placeListeners) {
            l();
        }
    }

    //  Everyone in |placeId| but those |stays| keeps goes out: a board's
    //  room by the board's door, else to the entryway; told
    clear(placeId: string, stays: (did: string) => boolean, by = 'the hub'): void {
        const p = this.byId.get(placeId);
        if (!p) {
            return;
        }
        //  a board's room: out by the board's door
        const door = p.owner
            ? this.places.flatMap(h => h.exits.filter(e => e.board === p.owner).map(e => ({ h, e })))[0]
            : undefined;
        for (const [did, s] of [...this.where]) {
            if (s.place !== placeId || stays(did)) {
                continue;
            }
            if (door) {
                this.moveTo(did, door.h.id, `exit:${door.e.name}`, null, by);
            } else {
                this.moveTo(did, this.entry.id, null, null, by);
            }
        }
    }

    stamp(): string {
        return new Date(this.now()).toISOString();
    }

    private tell(m: Move): void {
        for (const l of this.listeners) {
            l(m);
        }
    }

    //  ── Things (build_places_physics.md, decision 4): the hub's own
    //  objects that fly and come to rest, a ball for now. Kept in memory:
    //  a restart lets them go, as they go within a minute anyway

    things = new Map<string, Thing>();
    private thingCount = 0;
    private thingListeners: (() => void)[] = [];

    onThings(listener: () => void): void {
        this.thingListeners.push(listener);
    }

    private thingsChanged(): void {
        for (const l of this.thingListeners) {
            l();
        }
    }

    //  Throw a thing (|look|) from |from| in |placeId|, aimed to come to
    //  rest at |to| ([x, z]), or as near as the place lets it; |by| threw
    //  it. Launched at 45 degrees, its speed found so its rest, bounces and
    //  all, is as far as |to| (or the farthest it can be, by a wall)
    throwThing(placeId: string, from: Point, to: [number, number], look: ThingLook, by: string): Thing {
        const { physics, box } = this.physicsIn(placeId);
        const dx = to[0] - from.x;
        const dz = to[1] - from.z;
        const d = Math.hypot(dx, dz);
        const ux = d > 0 ? dx / d : 1;
        const uz = d > 0 ? dz / d : 0;
        const velocity = (u: number) =>
            'weightless' === physics.mode
                ? { x: ux * u, y: 0, z: uz * u }
                : { x: ux * u * Math.SQRT1_2, y: u * Math.SQRT1_2, z: uz * u * Math.SQRT1_2 };
        const reach = (u: number) => {
            const f = flight(physics, box, from, velocity(u));
            return Math.hypot(f.rest.x - from.x, f.rest.z - from.z);
        };
        let lo = 0;
        let hi = ThrowMaxSpeed;
        for (let i = 0; i < 30; i++) {
            const mid = (lo + hi) / 2;
            if (reach(mid) < d) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        const f = flight(physics, box, from, velocity(hi));
        const id = `thing:${++this.thingCount}`;
        const thing: Thing = {
            id,
            place: placeId,
            look,
            by,
            since: this.stamp(),
            from: point(from.x, from.z, from.y),
            at: point(f.rest.x, f.rest.z, f.rest.y),
            flight: f.pieces,
            landsAt: this.now() + f.restMs,
        };
        this.things.set(id, thing);
        this.thingsChanged();
        //  it goes a minute after it lands, unless picked up first
        this.later(f.restMs + ThingRestsMs, () => {
            if (this.things.get(id) === thing) {
                this.things.delete(id);
                this.thingsChanged();
            }
        });
        return thing;
    }

    //  Picked up, or gone
    takeThing(id: string): boolean {
        const had = this.things.delete(id);
        if (had) {
            this.thingsChanged();
        }
        return had;
    }

    thingsIn(placeId: string): Thing[] {
        return [...this.things.values()].filter(t => t.place === placeId);
    }

    place(id: string): Place | null {
        return this.byId.get(id) ?? null;
    }

    //  Where someone would arrive now
    arrival(did: string): Standing {
        const was = this.left.get(did);
        const self = `person:${did}`;
        if (was && this.now() - was.at < RememberMs && this.byId.has(was.standing.place)) {
            //  on the spot they stood on (inside the place's walls), by
            //  whatever is there now
            return this.standingOn(was.standing.place, was.standing.at, self, null);
        }
        return this.standingAt(this.entry.id, null, self, null);
    }

    //  Whether |did| is in the world, or left it lately enough to come
    //  back where they were (and to rejoin without being asked)
    recentlyIn(did: string): boolean {
        const was = this.left.get(did);
        return this.where.has(did) || (!!was && this.now() - was.at < RememberMs);
    }

    //  Where people are and were, to keep across a restart (site.ts);
    //  and taken back, those still in it counted as having left |at|
    remembered(): { did: string; standing: Standing; at: number | null }[] {
        return [
            ...[...this.where].map(([did, s]) => ({ did, standing: { ...s, at: this.whereNow(s), from: null }, at: null })),
            ...[...this.left].map(([did, l]) => ({ did, standing: l.standing, at: l.at })),
        ];
    }

    recall(did: string, standing: Standing, at: number): void {
        if (this.now() - at < RememberMs && !this.where.has(did)) {
            this.left.set(did, { standing, at });
        }
    }

    //  Someone stepped into the world (their first chat connection opened)
    enter(did: string): Standing {
        const already = this.where.get(did);
        if (already) {
            return already;
        }
        const standing = this.arrival(did);
        this.left.delete(did);
        this.where.set(did, standing);
        this.tell({ did, from: null, to: standing, exit: null, by: null });
        return standing;
    }

    //  Someone left the world (their last chat connection closed)
    leave(did: string): void {
        const standing = this.where.get(did);
        if (!standing) {
            return;
        }
        this.where.delete(did);
        //  where they stopped, if they left mid-walk
        this.left.set(did, { standing: { ...standing, at: this.whereNow(standing), from: null }, at: this.now() });
        for (const [k, at] of this.left) {
            if (this.now() - at.at >= RememberMs) {
                this.left.delete(k);
            }
        }
        this.tell({ did, from: standing, to: null, exit: null, by: null });
        this.resettle(`person:${did}`, standing.place);
    }

    //  Something (|id|: a person, a mob) moved within |place| or left it:
    //  those by it stay where they stand, by it while it is within reach,
    //  else by whatever is nearest them, if anything is (§6.1, 3)
    resettle(id: string, place: string): void {
        for (const [other, s] of this.where) {
            if (s.place !== place || s.near !== id) {
                continue;
            }
            const near = this.nearest(place, s.at, `person:${other}`, id);
            if (near !== s.near) {
                //  only what they are by changes: a walk goes on
                const to = { ...s, near };
                this.where.set(other, to);
                this.tell({ did: other, from: s, to, exit: null, by: null });
            }
        }
    }

    roomOf(did: string): string | null {
        const s = this.where.get(did);
        return s ? (this.byId.get(s.place)?.room ?? null) : null;
    }

    //  Every room someone in the world may talk in: their place's, and the
    //  channels
    roomsFor(did: string): string[] {
        const room = this.roomOf(did);
        return [...(room ? [room] : []), ...this.channels.map(c => c.room)];
    }

    //  Go by an exit of the place they're in. Returns what to tell them if
    //  they can't
    go(did: string, exitName: string): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        const here = this.byId.get(s.place)!;
        const exit = findExit(here, exitName);
        if (!exit) {
            const names = here.exits.map(e => e.name);
            return names.length
                ? `There's no exit called ${exitName.trim().slice(0, 24)}. The ways out: ${names.join(', ')}.`
                : 'There is no way out of here but leaving.';
        }
        const shut = exit.to !== s.place ? this.mayEnter(did, exit.to) : null;
        if (shut) {
            return shut;
        }
        //  through the door once at it: first a walk up to it, if they
        //  aren't there yet; anything else they do meanwhile calls it off
        const door = `exit:${exit.name}`;
        let walking = s;
        if (s.near !== door) {
            walking = this.standingAt(s.place, door, `person:${did}`, s);
            this.where.set(did, walking);
            this.tell({ did, from: s, to: walking, exit: null, by: null });
            this.resettle(`person:${did}`, s.place);
        }
        const through = () => {
            //  (the door may have shut, or gone, meanwhile)
            if (this.where.get(did) === walking && this.byId.has(exit.to) && !this.mayEnter(did, exit.to)) {
                this.moveTo(did, exit.to, null, exit.name, null);
            }
        };
        const wait = this.arrivesAt(walking) - this.now();
        if (wait > 0) {
            this.later(wait, through);
        } else {
            through();
        }
        return null;
    }

    //  Walk to a spot in the place they're in: |x|, |z| metres from its
    //  middle (east, south). Returns what to tell them if they can't
    walk(did: string, x: number, z: number): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        if (![x, z].every(n => Number.isFinite(n) && Math.abs(n) <= MaxSize)) {
            return "That isn't anywhere here.";
        }
        const to = this.standingOn(s.place, point(x, z), `person:${did}`, s);
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        this.resettle(`person:${did}`, s.place);
        return null;
    }

    //  Step up to something in the place they're in: |near| an id that
    //  |present| (the place's shown people, leaves, objects) holds, an exit
    //  ("exit:<name>"), or null for the entrance
    approach(did: string, near: string | null, present: ReadonlySet<string>): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        const here = this.byId.get(s.place)!;
        if (near === `person:${did}`) {
            return "You're already there.";
        }
        const portal = (n: string) => (here.portals ?? []).some(x => `portal:${x.name}` === n);
        if (
            null !== near &&
            !(near.startsWith('exit:')
                ? here.exits.some(e => `exit:${e.name}` === near)
                : near.startsWith('portal:')
                  ? portal(near)
                  : present.has(near))
        ) {
            return "That isn't here.";
        }
        if (s.near === near) {
            return null;
        }
        const to = this.standingAt(s.place, near, `person:${did}`, s);
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        this.resettle(`person:${did}`, s.place);
        return null;
    }

    //  A moderator moves someone: to |placeId| (or where they are), near
    //  |near|. Returns why not, if not
    move(did: string, placeId: string | null, near: string | null, by: string): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "They aren't in the world.";
        }
        const to = placeId ?? s.place;
        if (!this.byId.has(to)) {
            return `There's no place called ${to}.`;
        }
        this.moveTo(did, to, near, null, by);
        return null;
    }

    private moveTo(did: string, placeId: string, near: string | null, exit: string | null, by: string | null): void {
        const s = this.where.get(did)!;
        const there = this.byId.get(placeId)!;
        //  by an exit: they stand by the way back, if there is one
        let arriving = near;
        if (exit && placeId !== s.place) {
            const back = there.exits.find(e => e.to === s.place);
            arriving = back ? `exit:${back.name}` : null;
        }
        const to = this.standingAt(placeId, arriving, `person:${did}`, s);
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit, by });
        this.resettle(`person:${did}`, s.place);
    }
}
