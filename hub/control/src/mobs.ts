//  Mobs: live objects that move (build_mobs.md). A mob is a live object
//  whose record has a `mob`: a home place, the places it may roam, a line
//  for a room and a longer description. Its own program moves it, by the
//  room's exits or to stand near something, and emotes; the hub checks
//  every move against three yeses (decision 3): the program chose it among
//  the places it may roam, the room takes it, and its host may run it
//  there (on the hub: always, under its board's grant).
//
//  What a mob's program is told of the world is what anyone standing
//  where it is could see: its place, the exits, who and what is there, and
//  the place's last few lines of activity. Where its keeper is, only while
//  its keeper has set it following.
//
//  Where each mob is, and whether it follows, is kept in a file beside the
//  live objects' state, so a restart leaves it where it was.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { KeptObject } from './board_objects.ts';
import type { HubConfig } from './config.ts';
import { parseSet } from './groups.ts';
import { plainText } from './object_actions.ts';
import { inside, pairOf, point, type Point } from './space.ts';
import { facingOf, findExit, findGate, HandHeight, passable, roundFacing, PlaceIdRe, type Gate, type Place, type Standing, type World } from './world.ts';
import { obj } from './input.ts';

export const MaxShort = 100;
export const MaxLong = 1000;
export const MaxEmote = 140;
export const MaxRoams = 50;
export const MaxHandlers = 10;
//  how long a place that kept a mob out is offered to its keeper to ask
const KeptOutMs = 7 * 24 * 60 * 60 * 1000;
//  changing rooms at most once a minute; emotes at most one a minute a
//  mob, and six a minute in a room from all mobs (decision 6)
const MoveGapMs = 60_000;
const EmoteGapMs = 60_000;
const RoomEmotes = 6;
//  the place's last lines of activity a program is told
const Lately = 5;
const MaxLine = 200;

//  A record's `mob`, as the hub reads it
export interface MobRecord {
    home: string;
    roams: string[] | 'any';
    short: string;
    long: string;
    //  who may look after it (§9): sets of people (groups.ts)
    handlers: string[];
    //  how fast it goes, in metres a second: walking, and at most (running);
    //  the hub's space.maxSpeed caps both
    speed?: { walk: number; run: number };
}

export const DefaultMobSpeed = { walk: 1.4, run: 4 };


//  A record's mob: undefined when it has none, null when it has one the hub
//  can't take (so the object isn't taken). |did| is the record's account:
//  a Bluesky list among its handlers must be its own (build_groups.md §4)
export function mobRecordOf(value: unknown, did: string): MobRecord | null | undefined {
    if (undefined === value) {
        return undefined;
    }
    const m = obj(value);
    const home = m.home;
    if ('string' !== typeof home || !PlaceIdRe.test(home)) {
        return null;
    }
    let roams: string[] | 'any';
    if ('any' === m.roams) {
        roams = 'any';
    } else if (undefined === m.roams) {
        roams = [home];
    } else if (
        Array.isArray(m.roams) &&
        m.roams.length <= MaxRoams &&
        m.roams.every(r => 'string' === typeof r && PlaceIdRe.test(r))
    ) {
        roams = [...new Set([home, ...(m.roams as string[])])];
    } else {
        return null;
    }
    const short = 'string' === typeof m.short ? plainText(m.short, MaxShort) : '';
    if (!short || Array.from((m.short as string).trim()).length > MaxShort) {
        return null;
    }
    if (undefined !== m.long && ('string' !== typeof m.long || Array.from(m.long).length > MaxLong)) {
        return null;
    }
    const long = 'string' === typeof m.long ? plainText(m.long, MaxLong) : '';
    const handlers: string[] = [];
    if (undefined !== m.handlers) {
        if (!Array.isArray(m.handlers) || m.handlers.length > MaxHandlers) {
            return null;
        }
        for (const h of m.handlers) {
            if ('string' !== typeof h) {
                return null;
            }
            try {
                const set = parseSet(h);
                //  a record can't have a handle turned into its DID; and a
                //  list is only ever the record's own
                if ('handle' === set.kind || ('list' === set.kind && set.owner !== did)) {
                    return null;
                }
            } catch {
                return null;
            }
            handlers.push(h.trim());
        }
    }
    const speed = { ...DefaultMobSpeed };
    if (undefined !== m.speed) {
        const s = obj(m.speed);
        const ok = (v: unknown) => undefined === v || ('number' === typeof v && v > 0 && v <= 1000);
        if (!m.speed || 'object' !== typeof m.speed || !ok(s.walk) || !ok(s.run)) {
            return null;
        }
        speed.walk = (s.walk as number | undefined) ?? speed.walk;
        speed.run = (s.run as number | undefined) ?? Math.max(speed.walk, speed.run);
        if (speed.run < speed.walk) {
            return null;
        }
    }
    return { home, roams, short, long: long || short, handlers, speed };
}

//  Where a mob is: as where a person is (world.ts), its spot and its walk
export type MobStanding = Standing;

//  A mob moved: arrived in the world (from null), left it (to null), went
//  by an exit, or stepped up to something
export interface MobMove {
    id: string;
    title: string;
    from: MobStanding | null;
    to: MobStanding | null;
    exit: string | null;
    //  who sent it, if not its own program: a handler, a moderator
    by: string | null;
}

//  What a program is told of the world (build_mobs.md §3)
export interface WorldView {
    //  its size, [x, z] in metres (space.ts)
    place: { id: string; title: string; exits: { name: string; to: string }[]; size: [number, number] };
    near: string | null;
    //  where it stands, [x, z]: metres from the middle, east and south
    at: [number, number];
    //  the way it faces, degrees clockwise from north (facing.md)
    facing?: number;
    //  each with where it stands, if it stands somewhere, and the way it
    //  faces, if it faces one (people and mobs);
    //  things (build_places_physics.md): where each lies, or will land
    here: {
        id: string;
        kind: 'person' | 'object' | 'mob' | 'leaf' | 'thing';
        name: string;
        at?: [number, number];
        facing?: number;
    }[];
    lately: string[];
    keeper?: { place: string | null };
}

//  What a program may ask (build_mobs.md §3)
export type MobAsk =
    | { go: string }
    | { approach: string | null; pace?: 'walk' | 'run' }
    | { to: [number, number]; pace?: 'walk' | 'run' }
    | { home: true }
    | { follow: boolean }
    //  turn where it stands (facing.md): to degrees clockwise from north,
    //  or toward someone or something here, by its id. It faces the way it
    //  walks otherwise, and what it walked up to; this holds until it moves
    | { face: number | string }
    //  throw a ball (build_places_physics.md, decision 4): from |from| (a
    //  person here, or itself), to come to rest at |to|; with |fetch|, it
    //  runs after it and picks it up
    | { throw: { from: string | null; to: [number, number] }; fetch: boolean };

export function mobAskOf(value: unknown): MobAsk | null {
    const m = obj(value);
    if ('string' === typeof m.go && m.go.length <= 40) {
        return { go: m.go };
    }
    if ('approach' in m && (null === m.approach || ('string' === typeof m.approach && m.approach.length <= 300))) {
        const pace = 'run' === m.pace ? 'run' : 'walk';
        return { approach: m.approach as string | null, pace };
    }
    const spot = pairOf(m.to);
    if (spot) {
        return { to: spot, pace: 'run' === m.pace ? 'run' : 'walk' };
    }
    if (true === m.home) {
        return { home: true };
    }
    if ('boolean' === typeof m.follow) {
        return { follow: m.follow };
    }
    if (('number' === typeof m.face && Number.isFinite(m.face)) || ('string' === typeof m.face && m.face.length <= 300)) {
        return { face: m.face as number | string };
    }
    const t = obj(m.throw);
    const target = pairOf(t.to);
    if (target && (undefined === t.from || null === t.from || ('string' === typeof t.from && t.from.length <= 300))) {
        return { throw: { from: (t.from as string | null | undefined) ?? null, to: target }, fetch: true === m.fetch };
    }
    return null;
}

export const mobId = (o: { did: string; rkey: string }) => `object:${o.did}/${o.rkey}`;

export interface MobsDeps {
    config: HubConfig;
    world: World;
    //  the live objects the hub runs now (board_objects.ts)
    objects: () => KeptObject[];
    //  those it shows but doesn't run (static, or waiting for their
    //  board's compute: BoardObjects.resting): a mob of these stands still
    //  where it is, and isn't let go
    still?: () => KeptObject[];
    //  how someone in the world is shown, or null when they aren't (their
    //  own setting off, not allowed to talk)
    labelOf: (did: string) => string | null;
    //  the boards and other objects a place shows (not mobs)
    things: (place: string) => { id: string; kind: 'object' | 'leaf'; name: string }[];
    //  a board's sysop, its mobs' keeper
    keeperOf: (bbs: string) => string | null;
    //  whether someone is in any of these sets (groups.ts), for places that
    //  take the mobs of those they name
    inSets?: (did: string, sets: string[]) => boolean;
    //  whether |place| let |o| visit on request (access.ts, stage 2)
    granted?: (place: string, o: KeptObject) => boolean;
    //  the file it keeps its mobs' places in
    file?: string | null;
    now?: () => number;
    log?: (line: string) => void;
}

interface Kept {
    at: MobStanding | null;
    //  when it last changed rooms
    movedAt: number;
    following: boolean;
}

export class Mobs {
    deps: MobsDeps;
    now: () => number;
    log: (line: string) => void;
    kept = new Map<string, Kept>();
    private lately = new Map<string, string[]>();
    private emoted = new Map<string, number>();
    private roomEmotes = new Map<string, number[]>();
    private movers: ((m: MobMove) => void)[] = [];
    //  where each mob was kept out by a place's rule lately: id, then place
    //  and when, for its keeper to ask (access requests, stage 2)
    private keptOutAt = new Map<string, Map<string, number>>();
    private emoters: ((id: string, place: string, text: string) => void)[] = [];

    constructor(deps: MobsDeps) {
        this.deps = deps;
        this.now = deps.now ?? Date.now;
        this.log = deps.log ?? (() => {});
        if (deps.file && existsSync(deps.file)) {
            try {
                const saved = JSON.parse(readFileSync(deps.file, 'utf8')) as Record<string, Kept>;
                for (const [id, k] of Object.entries(saved)) {
                    this.kept.set(id, { at: k.at ?? null, movedAt: k.movedAt ?? 0, following: !!k.following });
                }
            } catch (e) {
                this.log(`mobs: can't read ${deps.file}: ${(e as Error).message}`);
            }
        }
        //  where the mobs stand, so nobody is put on top of one, and so
        //  people can stand by one
        deps.world.othersIn = place => {
            const out: { id: string; at: Point }[] = [];
            for (const [id, k] of this.kept) {
                if (k.at?.place === place && k.at.at) {
                    out.push({ id, at: k.at.at });
                }
            }
            return out;
        };
        //  where a mob stands, for what stands by it
        const before = deps.world.thingAt;
        deps.world.thingAt = (id, place) => this.positionOf(id, place) ?? before(id, place);
        //  people's arrivals and leavings, as lines of the places' activity
        deps.world.onMove(m => {
            //  a mob by someone who moved off stays by them while in reach
            if (m.from) {
                this.resettle(`person:${m.did}`, m.from.place);
            }
            const name = deps.labelOf(m.did);
            if (!name) {
                return;
            }
            const from = m.from?.place ?? null;
            const to = m.to?.place ?? null;
            if (from === to) {
                return;
            }
            if (from) {
                this.heard(from, m.to ? `${name} left${m.exit ? ` by the ${m.exit}` : ''}.` : `${name} stepped out.`);
            }
            if (to) {
                const way = m.to?.near?.startsWith('exit:') ? ` from the ${m.to.near.slice(5)}` : '';
                this.heard(to, m.from ? `${name} arrived${way}.` : `${name} stepped in.`);
            }
        });
    }

    onMove(listener: (m: MobMove) => void): void {
        this.movers.push(listener);
    }

    onEmote(listener: (id: string, place: string, text: string) => void): void {
        this.emoters.push(listener);
    }

    private stamp(): string {
        return new Date(this.now()).toISOString();
    }

    mobs(): KeptObject[] {
        return this.deps.objects().filter(o => !!o.mob);
    }

    byId(id: string): KeptObject | null {
        return this.mobs().find(o => mobId(o) === id) ?? null;
    }

    //  Where a mob stands in |place|, if it is there
    positionOf(id: string, place: string): Point | null {
        const at = this.kept.get(id)?.at;
        return at && at.place === place && at.at ? at.at : null;
    }

    //  How fast |o| goes, at |pace|, within the hub's cap
    speedOf(o: KeptObject, pace: 'walk' | 'run' = 'walk'): number {
        const s = o.mob!.speed ?? DefaultMobSpeed;
        return Math.min(s[pace], this.deps.config.space.maxSpeed);
    }

    //  Standing in |placeId| by |near|, at a free spot: walked from |was|
    //  within a place
    private stand(o: KeptObject, placeId: string, near: string | null, was: MobStanding | null, pace: 'walk' | 'run' = 'walk'): MobStanding {
        return this.deps.world.standingAt(placeId, near, mobId(o), was, this.speedOf(o, pace));
    }

    //  Whether a board's mobs count as the hub's own
    private own(o: KeptObject): boolean {
        //  the hub's own mobs (space.mobs) are its own, as those of the
        //  boards the admin names
        return 'hub' === o.bbs || this.deps.config.space.ownMobsFrom.includes(o.bbs);
    }

    //  Whether |place| takes |o|: as its home (any, or the hub's own, even
    //  where visitors are none), or visiting (any, or the hub's own where
    //  it takes its own), within its count. Returns why not, if not
    takes(place: Place, o: KeptObject): string | null {
        const home = o.mob!.home === place.id;
        //  a board's room that is shut takes none
        if (place.owner && !this.deps.world.isOpen(place.id)) {
            return `${place.title} is shut.`;
        }
        if (!this.welcome(place, o)) {
            return `${place.title} doesn't take ${o.title}.`;
        }
        if (!home) {
            const visiting = this.mobs().filter(
                m => m !== o && this.kept.get(mobId(m))?.at?.place === place.id && m.mob!.home !== place.id
            ).length;
            if (visiting >= place.mobs.max) {
                return `${place.title} has as many visitors as it takes.`;
            }
        }
        return null;
    }

    //  Whether |place|'s rule takes |o| (whatever its count or whether it's
    //  shut): any mob, its own, those of the sets it names, or one it let in
    //  on request
    private welcome(place: Place, o: KeptObject): boolean {
        const home = o.mob!.home === place.id;
        const rule = place.mobs.visitors;
        const own = this.own(o) || place.owner === o.bbs;
        //  sets of people: a mob whose keeper is in one is welcome
        const keeper = this.deps.keeperOf(o.bbs);
        const named = Array.isArray(rule) && !!keeper && !!this.deps.inSets?.(keeper, rule);
        return 'any' === rule || named || (own && (home || 'own' === rule)) || !!this.deps.granted?.(place.id, o);
    }

    //  Whether |place|'s rule keeps |o| out, so its keeper may ask it in
    keptOut(place: Place, o: KeptObject): boolean {
        return !!o.mob && !this.own(o) && !this.welcome(place, o);
    }

    //  The places its keeper may ask into for |o|: where its record lets it
    //  go and the place's rule keeps it out; for a mob that may roam
    //  anywhere, the places that kept it out in the last week. Each with
    //  when it was last kept out there, if lately
    askable(o: KeptObject): { place: Place; tried: number | null }[] {
        if (!o.mob || this.own(o)) {
            return [];
        }
        const tried = this.keptOutAt.get(mobId(o)) ?? new Map<string, number>();
        const since = this.now() - KeptOutMs;
        for (const [place, at] of tried) {
            if (at < since) {
                tried.delete(place);
            }
        }
        const roams = o.mob.roams;
        const ids = 'any' === roams ? [...tried.keys()] : roams.filter(id => id !== o.mob!.home);
        return ids.flatMap(id => {
            const place = this.deps.world.place(id);
            return place && this.keptOut(place, o) ? [{ place, tried: tried.get(id) ?? null }] : [];
        });
    }

    //  Where a mob is: where it was, if it still may be; else at home, if
    //  its home takes it; else nowhere (out of the world)
    standing(o: KeptObject): MobStanding | null {
        const id = mobId(o);
        const k = this.kept.get(id) ?? { at: null, movedAt: 0, following: false };
        this.kept.set(id, k);
        const world = this.deps.world;
        const at = k.at ? world.place(k.at.place) : null;
        if (k.at && at && this.mayBeIn(o, at) && !this.takes(at, o)) {
            //  kept from before there were spots: one now
            if (!k.at.at) {
                k.at = this.stand(o, k.at.place, k.at.near, null);
                this.save();
            }
            return k.at;
        }
        const home = world.place(o.mob!.home);
        const next = home && !this.takes(home, o) ? this.stand(o, home.id, null, null) : null;
        if (next?.place !== k.at?.place) {
            const from = k.at;
            k.at = next;
            this.tell({ id, title: o.title, from, to: next, exit: null, by: null });
            this.save();
        }
        return k.at;
    }

    //  Whether its record lets it be in |place|
    private mayBeIn(o: KeptObject, place: Place): boolean {
        const roams = o.mob!.roams;
        return place.id === o.mob!.home || 'any' === roams || roams.includes(place.id);
    }

    following(o: KeptObject): boolean {
        return !!this.kept.get(mobId(o))?.following;
    }

    //  What a mob's program is told of where it is; null when it is out of
    //  the world
    view(o: KeptObject): WorldView | null {
        const at = this.standing(o);
        const place = at ? this.deps.world.place(at.place) : null;
        if (!at || !place) {
            return null;
        }
        const id = mobId(o);
        const here: WorldView['here'] = [];
        for (const [did, s] of this.deps.world.where) {
            const name = s.place === place.id ? this.deps.labelOf(did) : null;
            if (name) {
                here.push({ id: `person:${did}`, kind: 'person', name, ...(undefined !== s.facing ? { facing: s.facing } : {}) });
            }
        }
        here.push(...this.deps.things(place.id).filter(t => t.id !== id));
        for (const m of this.mobs()) {
            const there = this.kept.get(mobId(m))?.at;
            if (m !== o && there?.place === place.id) {
                here.push({ id: mobId(m), kind: 'mob', name: m.title, ...(undefined !== there.facing ? { facing: there.facing } : {}) });
            }
        }
        const xz = (p: Point | null | undefined): [number, number] | undefined => (p ? [p.x, p.z] : undefined);
        for (const h of here) {
            const p = xz(this.deps.world.anchor(place.id, h.id));
            if (p) {
                h.at = p;
            }
        }
        for (const t of this.deps.world.thingsIn(place.id)) {
            here.push({ id: t.id, kind: 'thing', name: t.look, at: [t.at.x, t.at.z] });
        }
        const view: WorldView = {
            place: {
                id: place.id,
                title: place.title,
                exits: place.exits.map(e => ({ name: e.name, to: e.to })),
                size: [place.size.x, place.size.z],
            },
            near: at.near,
            at: xz(at.at)!,
            ...(undefined !== at.facing ? { facing: at.facing } : {}),
            here,
            lately: [...(this.lately.get(place.id) ?? [])],
        };
        if (this.following(o)) {
            const keeper = this.deps.keeperOf(o.bbs);
            const where = keeper && this.deps.labelOf(keeper) ? this.deps.world.where.get(keeper) : undefined;
            view.keeper = { place: where?.place ?? null };
        }
        return view;
    }

    //  A line of a place's activity, for its mobs' programs
    heard(place: string, line: string): void {
        const lines = this.lately.get(place) ?? [];
        lines.push(plainText(line, MaxLine));
        this.lately.set(place, lines.slice(-Lately));
    }

    //  What a run of its program asked: |by|, the person whose action the
    //  run was for, if any. Returns why not, for the log
    ask(o: KeptObject, ask: MobAsk, by: string | null): string | null {
        const id = mobId(o);
        if ('follow' in ask) {
            //  only its keeper sets it following (decision 5)
            const keeper = this.deps.keeperOf(o.bbs);
            if (ask.follow && (!keeper || by !== `person:${keeper}`)) {
                return 'only its keeper can set it following';
            }
            const k = this.kept.get(id);
            if (k && k.following !== ask.follow) {
                k.following = ask.follow;
                this.save();
            }
            return null;
        }
        const at = this.standing(o);
        if (!at) {
            return "it isn't in the world";
        }
        if ('home' in ask) {
            return this.goTo(o, o.mob!.home, null, null);
        }
        const world = this.deps.world;
        const place = world.place(at.place)!;
        const k = this.kept.get(id)!;
        if ('face' in ask) {
            let facing: number;
            if ('number' === typeof ask.face) {
                facing = roundFacing(ask.face);
            } else {
                if (!this.view(o)!.here.some(h => h.id === ask.face) && !/^(exit|gate|portal|leaf):/.test(ask.face)) {
                    return "that isn't here";
                }
                const toward = world.anchor(at.place, ask.face);
                const p = world.whereNow(at);
                if (!toward || Math.hypot(toward.x - p.x, toward.z - p.z) < 0.05) {
                    return "that isn't here";
                }
                facing = facingOf(toward.x - p.x, toward.z - p.z);
            }
            if (at.facing === facing) {
                return null;
            }
            //  the same walk, only turned
            const to: MobStanding = { ...at, facing };
            k.at = to;
            this.tell({ id, title: o.title, from: at, to, exit: null, by: null });
            this.save();
            return null;
        }
        if ('go' in ask) {
            const exit = findExit(place, ask.go);
            const gate = exit ? null : findGate(place, ask.go);
            if (gate) {
                return this.throughGate(o, gate, 'walk', null);
            }
            if (!exit) {
                return `no exit called ${ask.go.slice(0, 40)}`;
            }
            const there = world.place(exit.to);
            const refused = there ? this.whyNot(o, there, null) : `there's no place called ${exit.to}`;
            if (refused) {
                return refused;
            }
            //  through the door once at it: first up to it, if not there
            const door = `exit:${exit.name}`;
            let walking = at;
            if (at.near !== door) {
                walking = this.stand(o, at.place, door, at);
                k.at = walking;
                this.tell({ id, title: o.title, from: at, to: walking, exit: null, by: null });
                this.save();
            }
            const through = () => {
                if (this.kept.get(id)?.at === walking) {
                    const why = this.goTo(o, exit.to, exit.name, null);
                    if (why) {
                        this.log(`mobs: ${id}: ${why}`);
                    }
                }
            };
            const wait = world.arrivesAt(walking) - world.now();
            if (wait > 0) {
                world.later(wait, through);
            } else {
                through();
            }
            return null;
        }
        if ('throw' in ask) {
            //  from a person here (their hand), or from itself
            let from = world.whereNow(at);
            if (ask.throw.from?.startsWith('person:')) {
                const s = world.where.get(ask.throw.from.slice(7));
                if (!s || s.place !== at.place) {
                    return "they aren't here";
                }
                from = world.whereNow(s);
            }
            const thing = world.throwThing(at.place, point(from.x, from.z, from.y + HandHeight), ask.throw.to, 'ball', ask.throw.from ?? id);
            if (!ask.fetch) {
                return null;
            }
            const { final } = thing;
            //  after it, and picks it up once both it and the ball are there
            const fetch = () => {
                const here = this.standing(o);
                if (!here || here.place !== final.place) {
                    return;
                }
                const to = world.standingOn(final.place, point(final.at.x, final.at.z), id, here, this.speedOf(o, 'run'));
                k.at = to;
                this.tell({ id, title: o.title, from: here, to, exit: null, by: null });
                this.save();
                const wait = Math.max(world.arrivesAt(to), final.landsAt) - world.now();
                world.later(Math.max(0, wait), () => {
                    if (this.kept.get(id)?.at === to) {
                        world.takeThing(final.id);
                    }
                });
            };
            if (final.place === at.place) {
                fetch();
                return null;
            }
            //  through the gate it went through, if it may go there
            const gate = thing.through ? findGate(place, thing.through) : null;
            return gate ? this.throughGate(o, gate, 'run', fetch) : null;
        }
        if ('to' in ask) {
            const to = world.standingOn(at.place, inside(place.size, point(ask.to[0], ask.to[1])), id, at, this.speedOf(o, ask.pace));
            k.at = to;
            this.tell({ id, title: o.title, from: at, to, exit: null, by: null });
            this.save();
            return null;
        }
        const near = ask.approach;
        if (null !== near && !this.view(o)!.here.some(h => h.id === near) && !place.exits.some(e => `exit:${e.name}` === near)) {
            return "that isn't here";
        }
        if (near === id || at.near === near) {
            return null;
        }
        const to = this.stand(o, at.place, near, at, ask.pace);
        this.kept.get(id)!.at = to;
        this.tell({ id, title: o.title, from: at, to, exit: null, by: null });
        this.save();
        return null;
    }

    //  Up to |gate| and through it (build_places_physics.md, decision 7),
    //  as by an exit: the three yeses hold. |then|, once through
    private throughGate(o: KeptObject, gate: Gate, pace: 'walk' | 'run', then: (() => void) | null): string | null {
        const id = mobId(o);
        const at = this.standing(o)!;
        const world = this.deps.world;
        if (!passable(gate)) {
            return `${gate.name} is a window, seen through only`;
        }
        const there = world.place(gate.to.place);
        const refused = there ? this.whyNot(o, there, null) : `there's no place called ${gate.to.place}`;
        if (refused) {
            return refused;
        }
        const spot = `gate:${gate.name}`;
        let walking = at;
        if (at.near !== spot) {
            walking = this.stand(o, at.place, spot, at, pace);
            this.kept.get(id)!.at = walking;
            this.tell({ id, title: o.title, from: at, to: walking, exit: null, by: null });
            this.save();
        }
        world.later(Math.max(0, world.arrivesAt(walking) - world.now()), () => {
            if (this.kept.get(id)?.at !== walking) {
                return;
            }
            const why = this.goTo(o, gate.to.place, gate.name, null, `gate:${gate.to.gate}`);
            if (why) {
                this.log(`mobs: ${id}: ${why}`);
            } else {
                then?.();
            }
        });
        return null;
    }

    //  Move a mob to another place: by its own program (|by| null), within
    //  its limits, or sent by a handler or moderator. The three yeses hold
    //  either way. Returns why not, if not
    goTo(o: KeptObject, placeId: string, exit: string | null, by: string | null, arrive: string | null = null): string | null {
        const id = mobId(o);
        const at = this.standing(o);
        const k = this.kept.get(id)!;
        const there = this.deps.world.place(placeId);
        if (!there) {
            return `there's no place called ${placeId}`;
        }
        if (at?.place === placeId) {
            if (by && at.near) {
                const to = this.stand(o, at.place, null, at);
                k.at = to;
                this.tell({ id, title: o.title, from: at, to, exit: null, by });
                this.save();
            }
            return null;
        }
        const refused = this.whyNot(o, there, by);
        if (refused) {
            return refused;
        }
        let near: string | null = arrive;
        if (!arrive && exit && at) {
            const back = there.exits.find(e => e.to === at.place);
            near = back ? `exit:${back.name}` : null;
        }
        const to = this.stand(o, placeId, near, null);
        k.at = to;
        k.movedAt = this.now();
        this.tell({ id, title: o.title, from: at, to, exit, by });
        this.save();
        return null;
    }

    //  Why |o| may not go to |there| now, if not: its record, the place,
    //  and (by its own program) a minute between rooms
    private whyNot(o: KeptObject, there: Place, by: string | null): string | null {
        if (!this.mayBeIn(o, there)) {
            return `${o.title} doesn't roam to ${there.title}`;
        }
        const refused = this.takes(there, o);
        if (refused) {
            if (this.keptOut(there, o)) {
                const id = mobId(o);
                if (!this.keptOutAt.has(id)) this.keptOutAt.set(id, new Map());
                this.keptOutAt.get(id)!.set(there.id, this.now());
            }
            return refused;
        }
        //  its host may run it there: on the hub, its board's grant holds
        //  in every hub place (places stage 3 adds boards' own worlds)
        if (!by && this.now() - (this.kept.get(mobId(o))?.movedAt ?? 0) < MoveGapMs) {
            return 'too soon to change rooms again';
        }
        return null;
    }

    //  Mobs by |id| (a person, a mob) that moved within |place| or left
    //  it: by it while it is within reach, else by whatever is nearest
    private resettle(id: string, place: string): void {
        for (const [mid, k] of this.kept) {
            const s = k.at;
            if (!s || mid === id || s.place !== place || s.near !== id) {
                continue;
            }
            const near = this.deps.world.nearest(place, s.at, mid, id);
            if (near === s.near) {
                continue;
            }
            k.at = { ...s, near };
            this.save();
            const o = this.byId(mid);
            this.tell({ id: mid, title: o?.title ?? 'Something', from: s, to: k.at, exit: null, by: null });
        }
    }

    //  An emote, said in its place as "<title> <text>". Returns why not
    emote(o: KeptObject, said: string): string | null {
        const id = mobId(o);
        const at = this.standing(o);
        const text = plainText(said, MaxEmote);
        if (!at || !text) {
            return at ? 'nothing to say' : "it isn't in the world";
        }
        if (this.now() - (this.emoted.get(id) ?? -Infinity) < EmoteGapMs) {
            return 'too soon to emote again';
        }
        const since = this.now() - 60_000;
        const room = (this.roomEmotes.get(at.place) ?? []).filter(t => t > since);
        if (room.length >= RoomEmotes) {
            return 'its place has had enough emotes this minute';
        }
        room.push(this.now());
        this.roomEmotes.set(at.place, room);
        this.emoted.set(id, this.now());
        const line = `${o.title} ${text}`;
        this.heard(at.place, line);
        for (const l of this.emoters) {
            l(id, at.place, line);
        }
        return null;
    }

    private tell(m: MobMove): void {
        if (m.from && m.to && m.from.place !== m.to.place) {
            this.heard(m.from.place, `${m.title} left${m.exit ? ` by the ${m.exit}` : ''}.`);
            const way = m.to.near?.startsWith('exit:') ? ` from the ${m.to.near.slice(5)}` : '';
            this.heard(m.to.place, `${m.title} arrived${way}.`);
        }
        //  those by a mob that moved stay where they stand, by it while it
        //  is within reach (never dragged along)
        if (m.from) {
            this.deps.world.resettle(m.id, m.from.place);
            this.resettle(m.id, m.from.place);
        }
        for (const l of this.movers) {
            l(m);
        }
    }

    //  The mobs gone from the hub (their records withdrawn, or neither run
    //  nor shown still): let go, said as leaving. Over a copy, as telling of
    //  one leaving rebuilds the live model, which may stand a mob again
    prune(): void {
        const present = new Set([...this.mobs(), ...(this.deps.still?.() ?? []).filter(o => !!o.mob)].map(mobId));
        let changed = false;
        for (const [id, k] of [...this.kept]) {
            if (!present.has(id)) {
                this.kept.delete(id);
                changed = true;
                if (k.at) {
                    this.tell({ id, title: 'Something', from: k.at, to: null, exit: null, by: null });
                }
            }
        }
        if (changed) {
            this.save();
        }
    }

    save(): void {
        const file = this.deps.file;
        if (!file) {
            return;
        }
        writeFileSync(`${file}.new`, JSON.stringify(Object.fromEntries(this.kept), null, 2) + '\n');
        renameSync(`${file}.new`, file);
    }
}
