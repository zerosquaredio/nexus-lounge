//  Rooms boards add to the hub (build_board_places.md, places stage 2). A
//  board describes each room in a record from its own account
//  (<nsidPrefix>.world.place, keyed by the room's id); the hub, if the
//  admin lets that board (space.boardPlaces), reads them, checks them, and
//  hosts them as places of its own behind one door in one of its places:
//  the room whose record has a door is the way in, the rest reached by
//  exits among the board's own rooms.
//
//  A board on "approve" has each new or changed room wait for an admin,
//  who may go in and look round first; on "free", rooms open at once. A
//  changed room that was open before stays open while its change waits:
//  the version an admin last let open is kept, and is what everyone sees
//  (admins too) until the change is let open, the admin told what changed. An
//  admin may suspend a room that breaks the hub's rules (open to admins
//  alone) and restore it, and move a board's door to another place. What
//  the hub read, and the admins' say, are kept in one file, so a board's
//  rooms are there after a restart even while it is offline.

import { houseRulesOf } from './house_rules.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { AtClient } from './atproto.ts';
import type { HubConfig } from './config.ts';
import type { Bbs } from './registry.ts';
import { BoardItems, DefaultPlaceMobs, itemsOf, PlaceIdRe, resetRuleOf, turningOf, type Exit, type Turning, type Items, type MobVisitors, type Place, type ResetRule } from './world.ts';
import { DefaultSize, MaxSize, MinSize, pairOf, point, type Point } from './space.ts';
import { recordSets } from './groups.ts';
import { roomSettingOf, type Granted } from './access.ts';
import { isFinal, recordNames } from './nsids.ts';
import { placeFromFinal } from './final_shapes.ts';
import { BoardFollower } from './follower.ts';
import { fits, obj, Sha256Re } from './input.ts';
import type { FileCredit } from './looks.ts';

export type RoomStatus = 'open' | 'waiting' | 'suspended' | 'refused';

//  A board's room, as the hub reads it
export interface BoardRoom {
    bbs: string;
    //  the board's own id for it (the record's key)
    id: string;
    title: string;
    description: string;
    size: { x: number; z: number } | null;
    spots: Record<string, Point>;
    //  to the board's own room ids
    exits: Exit[];
    //  the door's name in the hub's place, for the room that is the way in
    door: string | null;
    //  who may go in (build_groups.md sets), if the board says; else anyone
    enter?: string[];
    //  who else has the say over it (build_voice.md §2f part 6): those its
    //  sysops give room rights to, as sets: its sound, someone's sound off
    //  there, sending someone out of the board's rooms
    rights?: string[];
    //  ways into its text worlds (build_places.md §5, stage 3), up to five.
    //  outsiders: someone the room keeps out is shown the board's front
    //  door ('join'), or only told no (unset, the record's 'refuse')
    portals?: { name: string; title: string; description: string; outsiders?: 'join' }[];
    //  its house rules, shown at its door (H48 step 7)
    houseRules?: string;
    //  its own model and sound (build_board_manifest.md decision 11), by
    //  hash: files the board serves, listed in its manifest, checked when
    //  they're first worn (looks.ts)
    own?: RoomOwn;
    //  its furnishings: models standing where each says, drawn as made
    furniture?: Furniture[];
    //  build_building.md §10.3 and §10.4 (step 10c): what may be carried
    //  out and in (by default nothing from outside), the mobs it takes,
    //  and when what play changed in it is put back
    items?: Items;
    mobs?: { visitors: MobVisitors; max: number };
    reset?: ResetRule;
}

//  A piece of a room's furniture (world.place#furniture): its model by
//  hash, its credit, where its middle stands from the room's middle, how
//  high, and how turned (degrees, positive turning +z toward +x)
export interface Furniture {
    name: string;
    model: string;
    credit?: FileCredit;
    at: { x: number; z: number };
    up: number;
    turn: number;
    //  where people may sit on it, in the model's own frame (its front +z),
    //  a sitter's turn from its front, clockwise seen from above, and how
    //  far they may turn from that while sitting (world.ts Turning)
    seats?: { at: { x: number; y: number; z: number }; facing: number; turning?: Turning }[];
    //  how far a sitter may turn on any of its seats that doesn't say
    seatTurning?: Turning;
}

export const MaxFurniture = 64;
export const MaxFurnitureSeats = 8;

//  Where |f|'s seat |index| is in its room, at its height, and the way one
//  sitting there faces (degrees clockwise from north): the piece turned as
//  the 3D view turns it (its front, +z, toward +x as |turn| grows), so a
//  sitter faces 180 - turn, and the seat's own facing more; null if none
export function furnitureSeatAt(f: Furniture, index: number): { at: Point; facing: number; turning?: Turning } | null {
    const s = f.seats?.[index];
    if (!s) {
        return null;
    }
    const t = (f.turn * Math.PI) / 180;
    const x = s.at.x * Math.cos(t) + s.at.z * Math.sin(t);
    const z = -s.at.x * Math.sin(t) + s.at.z * Math.cos(t);
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return {
        at: point(round(f.at.x + x), round(f.at.z + z), round(f.up + s.at.y)),
        facing: (((180 - f.turn + s.facing) % 360) + 360) % 360,
        ...(s.turning ?? f.seatTurning ? { turning: (s.turning ?? f.seatTurning)! } : {}),
    };
}

//  The furniture a seat names (World Seat thing "furniture:<name>"), its
//  name; null for any other seat
export function furnitureOfSeat(thing: string): string | null {
    return thing.startsWith('furniture:') ? thing.slice('furniture:'.length) : null;
}

//  A piece's seats as its record gives them: up to MaxFurnitureSeats, each
//  [x, y, z] within 50 m; null when they aren't
function furnitureSeatsOf(v: unknown): NonNullable<Furniture['seats']> | null {
    if (!Array.isArray(v) || v.length > MaxFurnitureSeats) {
        return null;
    }
    const out: NonNullable<Furniture['seats']> = [];
    for (const raw of v) {
        const s = obj(raw);
        const at = s.at;
        const facing = undefined === s.facing ? 0 : s.facing;
        const turning = undefined === s.turning ? undefined : turningOf(s.turning);
        if (!Array.isArray(at) || 3 !== at.length || !at.every(n => 'number' === typeof n && Number.isFinite(n) && Math.abs(n) <= 50) || 'number' !== typeof facing || !(Math.abs(facing) <= 360) || null === turning) {
            return null;
        }
        out.push({ at: { x: at[0], y: at[1], z: at[2] }, facing, ...(turning ? { turning } : {}) });
    }
    return out;
}

//  A room's furniture as its record gives it: a piece that isn't one left
//  out, the room taken as without it; each name once
export function furnitureOf(value: unknown): Furniture[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const out: Furniture[] = [];
    for (const raw of value.slice(0, MaxFurniture)) {
        const f = obj(raw);
        const n = name(f.name);
        const model = fileRefOf(f.model, 'model/gltf-binary');
        const xz = pairOf(f.at);
        const up = undefined === f.up ? 0 : f.up;
        const turn = undefined === f.turn ? 0 : f.turn;
        const credit = creditOf(f.modelCredit);
        const seats = undefined === f.seats ? [] : furnitureSeatsOf(f.seats);
        const seatTurning = undefined === f.seatTurning ? undefined : turningOf(f.seatTurning);
        if (
            null === seats ||
            null === seatTurning ||
            !n ||
            !/^[a-z0-9][a-z0-9 -]{0,23}$/.test(n) ||
            out.some(x => x.name === n) ||
            !model ||
            !xz ||
            xz.some(c => Math.abs(c) > MaxSize) ||
            'number' !== typeof up ||
            !(up >= 0 && up <= MaxSize) ||
            'number' !== typeof turn ||
            !(Math.abs(turn) <= 360) ||
            null === credit
        ) {
            continue;
        }
        out.push({ name: n, model, ...(credit ? { credit } : {}), at: { x: xz[0], z: xz[1] }, up, turn, ...(seats.length ? { seats } : {}), ...(seatTurning && seats.length ? { seatTurning } : {}) });
    }
    return out;
}

//  A room's own looks by slot: its model fills "room", its sound "sound",
//  each with its credit where the record gives one
export interface RoomOwn {
    room?: string;
    //  its maker's lighter version of the room's model, for 3D Low
    roomLow?: string;
    sound?: string;
    credits?: { room?: FileCredit; roomLow?: FileCredit; sound?: FileCredit };
}

const HttpsRe = /^https:\/\/[^\s"'<>]+$/;

//  A file's credit as a record gives it (world.place#fileCredit): its text,
//  and links only when https; undefined when not given, null when it isn't
//  one
export function creditOf(value: unknown): FileCredit | null | undefined {
    if (undefined === value) {
        return undefined;
    }
    const c = obj(value);
    const t = text(c.text, 200);
    if (value !== c || !t) {
        return null;
    }
    const link = (v: unknown) => {
        const u = text(v, 512);
        return u && HttpsRe.test(u) ? u : undefined;
    };
    const url = link(c.url);
    const licence = text(c.licence, 64) ?? undefined;
    const licenceUrl = link(c.licenceUrl);
    return { text: t, ...(url ? { url } : {}), ...(licence ? { licence } : {}), ...(licenceUrl ? { licenceUrl } : {}) };
}

//  A file a record names (nexus.cyberspace.defs#fileRef) of |mediaType|:
//  its hash; undefined when not given, null when it isn't one
export function fileRefOf(value: unknown, mediaType: string): string | null | undefined {
    if (undefined === value) {
        return undefined;
    }
    const f = obj(value);
    return 'string' === typeof f.sha256 &&
        Sha256Re.test(f.sha256) &&
        Number.isInteger(f.size) &&
        (f.size as number) > 0 &&
        mediaType === f.mediaType
        ? f.sha256
        : null;
}

interface Saved {
    rooms: Record<string, BoardRoom[]>;
    //  by place id: each room's say-so, and what it was when it was given
    status: Record<string, { status: RoomStatus; was: string }>;
    //  by board: the hub place its door stands in, if an admin moved it
    doors: Record<string, string>;
    //  by board, then DID: whom its sysop keeps out of its rooms, until
    //  when (null: for good), and who said
    blocks: Record<string, Record<string, { until: string | null; by: string; at: string }>>;
    //  by place id: the version of each room last let open, shown while a
    //  change to it waits for an admin
    approved: Record<string, BoardRoom>;
}

export interface BoardPlacesDeps {
    config: HubConfig;
    list: () => Bbs[];
    at: AtClient | null;
    //  whether a BBS's account is linked to it here (its listing names it)
    linked: (bbs: Bbs) => boolean;
    refused?: (did: string) => boolean;
    file?: string | null;
    log?: (line: string) => void;
    now?: () => number;
    //  boards granted rooms on request (access.ts), beside hub.json's
    access?: Granted;
    //  where boards' doors stand, when the world store keeps them (H36 step
    //  1: each door an instance there, its moves versioned); else in |file|
    doors?: Doors;
}

//  Where a board's door stands: the hub place it opens from, or null for
//  none said (the entryway); set to null, it goes back to the entryway
export interface Doors {
    get(bbs: string): string | null;
    set(bbs: string, place: string | null): void;
}

//  a board's records are read no more often than this
//  the way back out from the room that is the way in
export const WayOut = 'out';
//  a room's portals into its board's text worlds, at most
const MaxPortals = 5;

//  A room's place id: the board's name and the room's own id
export const placeIdOf = (bbs: string, id: string) => `${bbs}.${id}`;

//  Its chat room: #b- and a short hash, as a room name is short
export const roomOf = (placeId: string) => `#b-${createHash('sha256').update(placeId).digest('hex').slice(0, 16)}`;

type Json = Record<string, unknown>;
//  text from outside: without control or direction characters, trimmed;
//  null when longer than |max| or empty (and |empty| not allowed)
const text = fits;
const name = (v: unknown): string | null => text(v, 24)?.toLowerCase() ?? null;

//  One record, checked within |limits|: null if the hub can't take it
export function roomRecordOf(
    bbs: string,
    rkey: string,
    value: unknown,
    limits: HubConfig['space']['boardPlaceLimits'],
    did = '',
    nsidPrefix = ''
): BoardRoom | null {
    const final = isFinal(nsidPrefix) ? placeFromFinal(value) : value;
    if (null === final) {
        return null;
    }
    const v = obj(final);
    const enter = undefined === v.enter ? undefined : recordSets(v.enter, did);
    if (null === enter) {
        return null;
    }
    const rights = undefined === v.rights ? undefined : recordSets(v.rights, did);
    if (null === rights) {
        return null;
    }
    const portals: NonNullable<BoardRoom['portals']> = [];
    if (undefined !== v.portals) {
        if (!Array.isArray(v.portals) || v.portals.length > MaxPortals) {
            return null;
        }
        for (const raw of v.portals) {
            const x = obj(raw);
            const n = name(x.name);
            const t = text(x.title, 60);
            const d = undefined === x.description ? '' : text(x.description, 300, true);
            if (!n || !/^[a-z0-9][a-z0-9 -]{0,23}$/.test(n) || !t || null === d || portals.some(p => p.name === n)) {
                return null;
            }
            portals.push({ name: n, title: t, description: d, ...('join' === x.outsiders ? { outsiders: 'join' as const } : {}) });
        }
    }
    if (!PlaceIdRe.test(rkey)) {
        return null;
    }
    const title = text(v.title, limits.title);
    const description = undefined === v.description ? '' : text(v.description, limits.description, true);
    if (!title || null === description) {
        return null;
    }
    let size: BoardRoom['size'] = null;
    if (undefined !== v.size) {
        const xz = pairOf(v.size);
        if (!xz || xz.some(n => n < MinSize || n > MaxSize)) {
            return null;
        }
        size = { x: xz[0], z: xz[1] };
    }
    const exits: Exit[] = [];
    const given = undefined === v.exits ? [] : v.exits;
    if (!Array.isArray(given) || given.length > limits.exits) {
        return null;
    }
    for (const e of given) {
        const n = name(obj(e).name);
        const to = obj(e).to;
        if (!n || n === WayOut || 'string' !== typeof to || !PlaceIdRe.test(to) || exits.some(x => x.name === n)) {
            return null;
        }
        exits.push({ name: n, to });
    }
    const model = fileRefOf(v.model, 'model/gltf-binary');
    const sound = fileRefOf(v.sound, 'audio/ogg');
    const modelCredit = creditOf(v.modelCredit);
    const soundCredit = creditOf(v.soundCredit);
    if (null === model || null === sound || null === modelCredit || null === soundCredit) {
        return null;
    }
    //  its maker's lighter model, only with the model (one that isn't a
    //  model, or its credit not one, left out: the room taken as without)
    const low = model ? fileRefOf(v.modelLow, 'model/gltf-binary') : undefined;
    const lowCredit = low ? creditOf(v.modelLowCredit) : undefined;
    //  a credit only with its file
    const credits = {
        ...(model && modelCredit ? { room: modelCredit } : {}),
        ...(low && lowCredit ? { roomLow: lowCredit } : {}),
        ...(sound && soundCredit ? { sound: soundCredit } : {}),
    };
    const door = undefined === v.door ? null : name(obj(v.door).name);
    if (undefined !== v.door && !door) {
        return null;
    }
    //  carrying, its mobs and resets (step 10c)
    const items = undefined === v.items ? undefined : itemsOf(v.items, BoardItems);
    const reset = undefined === v.reset ? undefined : resetRuleOf(v.reset);
    const houseRules = houseRulesOf(v.houseRules);
    let mobs: BoardRoom['mobs'];
    if (undefined !== v.mobs) {
        const m = obj(v.mobs);
        const visitors =
            undefined === m.visitors
                ? DefaultPlaceMobs.visitors
                : 'string' === typeof m.visitors && ['none', 'own', 'any'].includes(m.visitors)
                  ? (m.visitors as MobVisitors)
                  : Array.isArray(m.visitors)
                    ? recordSets(m.visitors, did)
                    : null;
        const max = undefined === m.max ? DefaultPlaceMobs.max : m.max;
        if (!visitors || !Number.isInteger(max) || (max as number) < 0 || (max as number) > 50) {
            return null;
        }
        mobs = { visitors, max: max as number };
    }
    if (null === items || null === reset) {
        return null;
    }
    const spots: Record<string, Point> = {};
    if (undefined !== v.spots) {
        for (const [k, p] of Object.entries(obj(v.spots))) {
            const xz = pairOf(p);
            const exit = k.startsWith('exit:') ? k.slice(5) : null;
            const portal = k.startsWith('portal:') ? k.slice(7) : null;
            const known = exit
                ? exit === WayOut || exits.some(x => x.name === exit)
                : !!portal && portals.some(p => p.name === portal);
            if (!xz || !known) {
                return null;
            }
            spots[k] = point(xz[0], xz[1]);
        }
    }
    return {
        bbs,
        id: rkey,
        title,
        description,
        size,
        spots,
        exits,
        door,
        ...(enter?.length ? { enter } : {}),
        ...(houseRules ? { houseRules } : {}),
        ...(rights?.length ? { rights } : {}),
        ...(portals.length ? { portals } : {}),
        ...(items ? { items } : {}),
        ...(mobs ? { mobs } : {}),
        ...(reset ? { reset } : {}),
        ...(furnitureOf(v.furniture).length ? { furniture: furnitureOf(v.furniture) } : {}),
        ...(model || sound
            ? {
                  own: {
                      ...(model ? { room: model } : {}),
                      ...(low ? { roomLow: low } : {}),
                      ...(sound ? { sound } : {}),
                      ...(Object.keys(credits).length ? { credits } : {}),
                  },
              }
            : {}),
    };
}

//  A board's rooms together: at most |max|, by id; the first with a door is
//  the way in (none without one); exits only to rooms kept; only rooms
//  reached from the way in
export function roomsOf(rooms: BoardRoom[], max: number): BoardRoom[] {
    const sorted = [...rooms].sort((a, b) => a.id.localeCompare(b.id)).slice(0, max);
    const way = sorted.find(r => r.door);
    if (!way) {
        return [];
    }
    const ids = new Set(sorted.map(r => r.id));
    const kept = sorted.map(r => ({
        ...r,
        door: r === way ? r.door : null,
        exits: r.exits.filter(e => ids.has(e.to) && e.to !== r.id),
    }));
    const byId = new Map(kept.map(r => [r.id, r]));
    const reached = new Set([way.id]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const id of [...reached]) {
            for (const e of byId.get(id)!.exits) {
                if (!reached.has(e.to)) {
                    reached.add(e.to);
                    grew = true;
                }
            }
        }
    }
    return kept.filter(r => reached.has(r.id)).map(r => ({ ...r, exits: r.exits.filter(e => reached.has(e.to)) }));
}

//  The places a board's rooms make: in the hub's own form, owned by the
//  board, the way in with a way back out to |host|
export function placesOf(rooms: BoardRoom[], host: string): Place[] {
    return rooms.map(r => {
        const id = placeIdOf(r.bbs, r.id);
        return {
            id,
            title: r.title,
            description: r.description,
            room: roomOf(id),
            exits: [
                ...(r.door ? [{ name: WayOut, to: host }] : []),
                ...r.exits.map(e => ({ name: e.name, to: placeIdOf(r.bbs, e.to) })),
            ],
            entry: false,
            mobs: r.mobs ?? { ...DefaultPlaceMobs },
            items: r.items ?? { ...BoardItems },
            ...(r.reset ? { reset: r.reset } : {}),
            ...(r.houseRules ? { houseRules: r.houseRules } : {}),
            size: r.size ?? { ...DefaultSize },
            spots: r.spots,
            owner: r.bbs,
            ...(r.portals ? { portals: r.portals.map(p => ({ ...p, board: r.bbs })) } : {}),
            ...(r.own ? { own: r.own } : {}),
            ...(r.furniture?.length ? { furniture: r.furniture } : {}),
        };
    });
}

export class BoardPlaces {
    deps: BoardPlacesDeps;
    log: (line: string) => void;
    now: () => number;
    saved: Saved = { rooms: {}, status: {}, doors: {}, blocks: {}, approved: {} };
    //  what every reader of boards' records shares (follower.ts)
    follow: BoardFollower;
    get settleMs(): number {
        return this.follow.settleMs;
    }
    set settleMs(ms: number) {
        this.follow.settleMs = ms;
    }
    private listeners: ((bbs: string) => void)[] = [];

    constructor(deps: BoardPlacesDeps) {
        this.deps = deps;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        this.follow = new BoardFollower({ name: 'board places', list: () => this.deps.list(), now: () => this.now(), log: line => this.log(line) });
        if (deps.file && existsSync(deps.file)) {
            try {
                const s = JSON.parse(readFileSync(deps.file, 'utf8')) as Partial<Saved>;
                this.saved = { rooms: s.rooms ?? {}, status: s.status ?? {}, doors: s.doors ?? {}, blocks: s.blocks ?? {}, approved: s.approved ?? {} };
                //  rooms open before versions were kept: each as it is now
                for (const rooms of Object.values(this.saved.rooms)) {
                    for (const r of rooms) {
                        const id = placeIdOf(r.bbs, r.id);
                        if ('open' === this.saved.status[id]?.status && !this.saved.approved[id]) {
                            this.saved.approved[id] = r;
                        }
                    }
                }
            } catch (e) {
                this.log(`board places: can't read ${deps.file}: ${(e as Error).message}`);
            }
        }
        //  doors moved before the world store kept them: moved into it once
        if (deps.doors && Object.keys(this.saved.doors).length) {
            for (const [bbs, place] of Object.entries(this.saved.doors)) {
                if (!deps.doors.get(bbs)) {
                    deps.doors.set(bbs, place);
                }
            }
            this.log(`board places: ${Object.keys(this.saved.doors).length} doors moved into the world store`);
            this.saved.doors = {};
            this.save();
        }
    }

    get config() {
        return this.deps.config;
    }

    onChange(listener: (bbs: string) => void): void {
        this.listeners.push(listener);
    }

    //  What the admin lets |bbs| do, or null if nothing: hub.json's
    //  space.boardPlaces, with what it was granted on request
    setting(bbs: string): HubConfig['space']['boardPlaces'][string] | null {
        const access = this.deps.access;
        return roomSettingOf(this.config, bbs, what => access?.has(bbs, what) ?? false);
    }

    //  whether the hub takes rooms from this BBS at all
    allowed(bbs: Bbs): boolean {
        return (
            this.config.space.enabled &&
            !!this.setting(bbs.name) &&
            'active' === bbs.state &&
            !(bbs.bbsDid && (this.deps.refused?.(bbs.bbsDid) ?? false))
        );
    }

    //  The rooms the hub has of |bbs| (whatever their say-so)
    roomsOf(bbs: string): BoardRoom[] {
        return this.saved.rooms[bbs] ?? [];
    }

    boards(): string[] {
        return Object.keys(this.saved.rooms).filter(b => this.roomsOf(b).length);
    }

    statusOf(placeId: string): RoomStatus {
        return this.saved.status[placeId]?.status ?? 'waiting';
    }

    //  Whether a room is open to people now: let open, or changed since and
    //  waiting, while its last version let open is shown
    isOpen(placeId: string): boolean {
        const status = this.statusOf(placeId);
        return 'open' === status || ('waiting' === status && !!this.saved.approved[placeId]);
    }

    //  |bbs|'s rooms as the world shows them: each as an admin last let it
    //  open while a change to it waits, else as the board has it
    shownOf(bbs: string): BoardRoom[] {
        return this.roomsOf(bbs).map(r => {
            const id = placeIdOf(bbs, r.id);
            return 'waiting' === this.statusOf(id) ? (this.saved.approved[id] ?? r) : r;
        });
    }

    //  What changed in a room waiting for an admin since its version let
    //  open (its fields' names), or null for a room never let open
    changesOf(placeId: string): string[] | null {
        const was = this.saved.approved[placeId];
        const now = this.find(placeId);
        if (!was || !now) {
            return null;
        }
        const a = was as unknown as Record<string, unknown>;
        const b = now as unknown as Record<string, unknown>;
        return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
    }

    //  The hub place |bbs|'s door stands in, if an admin moved it
    doorOf(bbs: string): string | null {
        return this.deps.doors ? this.deps.doors.get(bbs) : (this.saved.doors[bbs] ?? null);
    }

    //  An admin's say-so on a room. Returns why not, if not
    setStatus(placeId: string, status: RoomStatus): string | null {
        const room = this.find(placeId);
        if (!room) {
            return `There's no board room ${placeId}: hubctl world rooms lists them.`;
        }
        this.saved.status[placeId] = { status, was: fingerprint(room) };
        if ('open' === status) {
            this.saved.approved[placeId] = room;
        }
        this.save();
        this.tell(room.bbs);
        return null;
    }

    //  An admin moves |bbs|'s door to |place| (null: back to the entryway)
    setDoor(bbs: string, place: string | null): void {
        if (this.deps.doors) {
            this.deps.doors.set(bbs, place);
        } else {
            if (place) {
                this.saved.doors[bbs] = place;
            } else {
                delete this.saved.doors[bbs];
            }
            this.save();
        }
        this.tell(bbs);
    }

    //  Whether |bbs|'s sysop keeps |did| out of its rooms now
    blocked(bbs: string, did: string): boolean {
        const b = this.saved.blocks[bbs]?.[did];
        return !!b && (null === b.until || Date.parse(b.until) > this.now());
    }

    //  |bbs|'s sysop (|by|) keeps |did| out of its rooms, for |forMs| (null:
    //  for good), or (block false) lets them back in
    block(bbs: string, did: string, block: boolean, forMs: number | null = null, by = ''): void {
        const all = (this.saved.blocks[bbs] ??= {});
        if (block) {
            all[did] = {
                until: null === forMs ? null : new Date(this.now() + forMs).toISOString(),
                by,
                at: new Date(this.now()).toISOString(),
            };
        } else {
            delete all[did];
        }
        //  ended ones go
        for (const [d, b] of Object.entries(all)) {
            if (null !== b.until && Date.parse(b.until) <= this.now()) {
                delete all[d];
            }
        }
        this.save();
    }

    find(placeId: string): BoardRoom | null {
        for (const rooms of Object.values(this.saved.rooms)) {
            const r = rooms.find(x => placeIdOf(x.bbs, x.id) === placeId);
            if (r) {
                return r;
            }
        }
        return null;
    }

    //  A room as the world shows it (shownOf)
    shown(placeId: string): BoardRoom | null {
        return ('waiting' === this.statusOf(placeId) ? this.saved.approved[placeId] : null) ?? this.find(placeId);
    }

    refresh(only?: string[]): Promise<void> {
        return this.follow.run(() => this.read(only));
    }

    //  One account's records changed: read that BBS's again, soon
    changed(did: string): void {
        this.follow.later(did, names => this.refresh(names), bbs => !!this.setting(bbs.name));
    }

    private async read(only?: string[]): Promise<void> {
        const bbses = this.deps.list();
        const registered = new Set(bbses.map(b => b.name));
        for (const name of Object.keys(this.saved.rooms)) {
            if (!registered.has(name)) {
                this.keep(name, []);
            }
        }
        for (const bbs of bbses.filter(b => !only || only.includes(b.name))) {
            await this.readOne(bbs);
        }
    }

    private async readOne(bbs: Bbs): Promise<void> {
        if (!this.allowed(bbs)) {
            //  A suspended board's rooms go while it is, but an admin's
            //  say-so on each stays for when it is resumed
            this.keep(bbs.name, [], 'suspended' === bbs.state);
            return;
        }
        const at = this.deps.at;
        if (!at || !bbs.bbsDid || !this.deps.linked(bbs)) {
            return;
        }
        this.follow.reading(bbs);
        const limits = this.config.space.boardPlaceLimits;
        const max = this.setting(bbs.name)!.max ?? limits.rooms;
        let records: { rkey: string; value: unknown }[];
        try {
            records = await at.listRecords(bbs.bbsDid, recordNames(this.config.directory.nsidPrefix).place, max + 50);
        } catch (e) {
            this.log(`board places: can't read ${bbs.name}'s records: ${(e as Error).message}`);
            return;
        }
        const read = records
            .map(r => roomRecordOf(bbs.name, r.rkey, r.value, limits, bbs.bbsDid ?? '', this.config.directory.nsidPrefix))
            .filter((r): r is BoardRoom => !!r);
        this.keep(bbs.name, roomsOf(read, max));
    }

    //  |bbs|'s rooms are now |rooms|: each new or changed room waits for an
    //  admin on "approve" (or opens, on "free"); a suspended or refused room
    //  stays so until an admin says, or (refused) until it changes. With
    //  |keepSaid|, the say-so on rooms not among |rooms| is kept
    private keep(bbs: string, rooms: BoardRoom[], keepSaid = false): void {
        const before = JSON.stringify(this.saved.rooms[bbs] ?? []);
        const mode = this.setting(bbs)?.rooms ?? 'approve';
        let said = false;
        for (const r of rooms) {
            const id = placeIdOf(bbs, r.id);
            const now = fingerprint(r);
            const s = this.saved.status[id];
            if (s?.status === 'suspended' || (s && s.was === now)) {
                continue;
            }
            const next: RoomStatus = 'free' === mode ? 'open' : 'waiting';
            if (s?.status !== next || s.was !== now) {
                this.saved.status[id] = { status: next, was: now };
                said = true;
                if ('open' === next) {
                    this.saved.approved[id] = r;
                } else if ('waiting' === next) {
                    const kept = this.saved.approved[id] ? ', its last version let open shown meanwhile' : '';
                    this.log(`board places: ${bbs}'s room ${r.id} (${r.title}) waits for an admin${kept}: hubctl world rooms`);
                }
            }
        }
        const ids = new Set(rooms.map(r => placeIdOf(bbs, r.id)));
        for (const id of keepSaid ? [] : Object.keys(this.saved.status)) {
            if (id.startsWith(`${bbs}.`) && !ids.has(id)) {
                delete this.saved.status[id];
                delete this.saved.approved[id];
                said = true;
            }
        }
        if (rooms.length) {
            this.saved.rooms[bbs] = rooms;
        } else {
            delete this.saved.rooms[bbs];
        }
        if (said || before !== JSON.stringify(rooms)) {
            this.save();
            this.tell(bbs);
        }
    }

    private tell(bbs: string): void {
        for (const l of this.listeners) {
            l(bbs);
        }
    }

    save(): void {
        const file = this.deps.file;
        if (!file) {
            return;
        }
        writeFileSync(`${file}.new`, JSON.stringify(this.saved, null, 2) + '\n');
        renameSync(`${file}.new`, file);
    }
}

//  What a room says, to tell whether it changed since an admin's say-so
//  (who has room rights is the board's to change without the admin's say
//  again: it isn't part of what's approved)
function fingerprint(r: BoardRoom): string {
    const { rights: _rights, ...rest } = r;
    return createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 32);
}
