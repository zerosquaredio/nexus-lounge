//  Building in text (hub plan H36, build_building.md step 3a): the hub
//  reads each building command as typed (`build` on the live connection,
//  from the chat page and later the door), checks it, does it, and says
//  what happened. One reader, so every text view says and understands the
//  same. Every line is read into a structured edit (space.edit v1,
//  build_building.md §8.7), the same one the map, 3D and tools send, and
//  done the same way.
//
//  3a publishes as one goes: every edit is in the world for everyone at
//  once, kept as a version of its place, and taken back with /undo. Only
//  a place's builders build (build_rights.ts), only in the hub's own
//  places (a board's rooms are its records; step 7).
//
//  Replies go through the hub's strings (strings.ts) and units, in the
//  builder's language and units.

import type { Patch } from './texture_cut.ts';
import { Limiter } from './limiter.ts';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import type { BuildRights } from './build_rights.ts';
import { type Feature, featuresOf, type Kind, Kinds, plainName, whereWords, withArticle } from './placement.ts';
import { inside, type Layout, layoutOf, point, type Point } from './space.ts';
import { cap, type Input, isReply, replier, said, stableKey, type T, unquote } from './building_text.ts';
import { lowOf } from '../web/room_shape.js';
import { type Block, type Opening, openingWords, type SolidPart, thingBlocks } from '../web/partition.js';
import { DefaultHeight, DefaultPhysics } from './physics.ts';
import { Protocols } from './protocols.ts';
import type { Strings, UnitSystem } from './strings.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { type OwnExit, type Place, placesOf, type TextRule, TextRules, type Way, type World } from './world.ts';
import { AwayMs, legAt, type Loose, LooseThings, ResetTimes } from './carrying.ts';
import { BuildingResets } from './building_resets.ts';
import type { Instance, Kit, WorldStore } from './world_store.ts';
import { type Drafts, DraftSpace, mergeDraft, type Space } from './drafts.ts';
import { BuildingFigures, type FigureLooks } from './building_figures.ts';
import type { Leaving, Left } from './model_trips.ts';
import { BuildingParts, type PartedModel, partsOf } from './building_parts.ts';
import { BuildingThrows, type Throws } from './building_throws.ts';
import { atHome, BuildingWholes, type Riding } from './building_wholes.ts';
import type { Wearing } from './profiles.ts';
import { BuildingGates } from './building_gates.ts';
import { OrbitGroups } from './orbits.ts';
import { HubServerId } from './game_server.ts';
import type { Arcade, Savers, Terminal } from './arcade.ts';
import { globeParts } from './model_files.ts';
import {
    type Anchor, type AskInfo, type BuiltEntity, type Carry, type CarryBy, CarryOps, Changes, checkOp,
    colourName, Commands, DraftCommands, type EditOp, EditOps, type EditReply, Globes, isBuilt, KindSizes,
    type KitInfo, type LibraryEntry, type LibraryPick, Neutral, playsOf, type Reaction, Screens,
    cableOf, type ThingEvent, type Tilt, type UploadRoom, wakesOf,
} from './building_ops.ts';
import type { Paint } from './building_materials.ts';
import { BuildingApply } from './building_apply.ts';
import { BuildingParse } from './building_parse.ts';
import { BuildingGroup } from './building_group.ts';
import { BuildingRemoved } from './building_removed.ts';
import { BuildingRests } from './building_rests.ts';
import { BuildingUnder, isEmpty, underOf } from './building_under.ts';
import { BuildingUndo, type Undoing } from './building_undo.ts';
import { BuildingKits } from './building_kits.ts';
import { BuildingDrafts } from './building_drafts.ts';
import { BuildingCarry } from './building_carry.ts';
import type { LiveState } from './live.ts';

//  how long a run waits for another edit before the room is told of it
export const QuietMs = 10_000;
//  The hub building itself (hubctl world apply, step 10f): an admin, not
//  held to a builder's limits
export const HubActor = 'hubctl';

//  A list of edits, as `hubctl world apply` reads it: each the edit API's
//  (§8.7), and `in`, the place it's made in (else the last one's, or the
//  entryway); a thing named by its title where an edit wants its id
export interface ApplyEdit {
    in?: string;
    [k: string]: unknown;
}

//  Apply |edits| as the hub (|building|'s world standing it where each is
//  made); stops at the first refused. Returns what each said, and whether
//  the hub's places changed (a restart takes them up)
export async function applyEdits(building: Building, edits: ApplyEdit[]): Promise<{ done: number; said: string[]; refused: string | null; places: boolean }> {
    const world = building.deps.world;
    const said: string[] = [];
    const before = JSON.stringify(building.store.rawPlaces());
    let at = world.entry.id;
    for (const [n, raw] of edits.entries()) {
        const { in: place, ...op } = raw;
        at = 'string' === typeof place ? place : at;
        if (!world.place(at)) {
            return { done: n, said, refused: `edit ${n + 1}: there's no place "${at}"`, places: JSON.stringify(building.store.rawPlaces()) !== before };
        }
        if (!world.where.has(HubActor)) {
            world.enter(HubActor);
        }
        if (world.where.get(HubActor)!.place !== at) {
            world.move(HubActor, at, null, HubActor);
        }
        //  a thing by its title
        for (const key of ['thing', 'casts', 'server']) {
            const name = op[key];
            if ('string' === typeof name && !/^i\d+$/.test(name)) {
                op[key] = building.thingNamed(at, name) ?? name;
            }
        }
        if (Array.isArray(op.things)) {
            op.things = op.things.map(name => ('string' === typeof name && !/^i\d+$/.test(name) ? (building.thingNamed(at, name) ?? name) : name));
        }
        const r = await building.edit(HubActor, op, 'en', 'metric');
        said.push(`${n + 1}. ${r.said}`);
        if (!r.ok) {
            return { done: n, said, refused: `edit ${n + 1} (${String(op.op)}): ${r.said}`, places: JSON.stringify(building.store.rawPlaces()) !== before };
        }
    }
    world.leave(HubActor);
    return { done: edits.length, said, refused: null, places: JSON.stringify(building.store.rawPlaces()) !== before };
}

//  ---- tools and colours (step 10d, §10.9)

//  edits a builder can take back, newest last

export interface BuildingDeps {
    config: HubConfig;
    store: WorldStore;
    rights: BuildRights;
    world: World;
    strings: Strings;
    now?: () => number;
    log?: (line: string) => void;
    //  a handle's DID, for /builders; none where the hub can't look them up
    resolveHandle?: (handle: string) => Promise<string>;
    //  the hub's library (looks step c): a reviewed variant by name and
    //  number (its default without one), and the whole of it for the panel
    library?: (name: string, n?: number, kind?: 'model' | 'picture', did?: string) => LibraryPick | null;
    libraryList?: (did?: string) => LibraryEntry[];
    //  a model's texture that's been taken (texture_cuts.ts), where |did| may
    //  paint with it: which model's, and its colour
    takenTexture?: (of: string, m: number, patch: Patch | undefined, did: string) => { from: string; colour: string } | null;
    //  what |did| may upload (decision 5): null where they may not
    uploads?: (did: string) => UploadRoom | null;
    //  something changed: the live model shows it
    changed?: () => void;
    //  the stations a place has on offer, for its players (stations.ts)
    stations?: (place: string) => { id: string; name: string }[];
    //  a place's node interface in words, for the text views (site.ts)
    nodeInterface?: (place: string) => string;
    //  what nodes there share with |did|, in words (site.ts)
    sharedFiles?: (did: string, place: string) => string;
    //  a node terminal's drives for |did|, in words (resource_node.md §1.2)
    terminalFiles?: (did: string, thing: string) => string;
    //  a file shared with |did| sent to their own node (site.ts): what happened
    copyFile?: (did: string, file: string) => Promise<{ ok: boolean; said: string }>;
    //  the games terminals may run, and who plays now (arcade.ts)
    arcade?: Arcade;
    //  the looks people have, for their avatars standing as things
    figures?: FigureLooks;
    //  the model a thing of these facts is drawn as, and its parts
    partsOf?: (data: Record<string, unknown>) => PartedModel | null;
    //  a link for someone to take a thing's model by (model_trips.ts)
    takeModel?: (did: string, leaving: Leaving) => Left;
    //  throws that meet what's in a place; none: flown by formula
    throws?: Throws;
    //  builders' drafts (drafts.ts, step 3b); none: no drafting
    drafts?: Drafts;
    //  why |did| may not build in |placeId| at all, drafts too (a
    //  spectator, hub plan H48 step 6); null if they may
    spectator?: (did: string, placeId: string) => string | null;
    //  /agree (H48 step 7): |did| agrees to the house rules of the place
    //  they were stopped at, and goes in; what to tell them
    agree?: (did: string) => string;
    //  a line for someone, on every stream they have, in their language
    //  (|line| given their Accept-Language); and a person's name to say
    tell?: (did: string, line: (accept: string | undefined) => string) => void;
    nameOf?: (did: string) => string;
    //  run |fn| after |ms| (tests run it at once)
    later?: (ms: number, fn: () => void) => void;
    //  where someone's edits go in build mode, for all their streams
    //  (space.building), made in each stream's language
    building?: (did: string, state: (accept: string | undefined) => BuildingState) => void;
}

//  What space.building tells someone's views: whether they're in build
//  mode, and where their edits go in the place they stand in: live, into a
//  draft (open, or begun by their first edit), or nowhere for now (full,
//  and why); no mode where nothing can be built there
export interface BuildingState {
    on: boolean;
    mode?: 'live' | 'draft' | 'full';
    place?: string;
    lead?: string;
    drafting?: boolean;
    //  in a draft: how many of its changes clash with changes made since,
    //  who it's shared with, and whether this person may publish it here
    clashes?: number;
    shared?: string[];
    mayPublish?: boolean;
    why?: string;
    said?: string;
    //  what they may take back or do again here, in words
    undoing?: Undoing;
    //  the kits they may make here (step 5c), for the palette
    kits?: KitInfo[];
    //  the library of named looks (looks step c), for the panel's Look
    library?: LibraryEntry[];
    //  what they may upload (decision 5), where uploads are on
    uploads?: UploadRoom;
    //  the games a terminal may be given, and the servers a thing may be
    games?: { name: string; title: string }[];
    servers?: string[];
    //  the gates waiting for their yes, and their own waiting for another's
    asks?: AskInfo[];
}

export class Building {
    //  its parts (building_*.ts), each with its own state; the rest of the hub
    //  asks Building, and what a part needs of another it asks through it
    readonly carrying = new BuildingCarry(this);
    readonly gates = new BuildingGates(this);
    readonly drafts = new BuildingDrafts(this);
    readonly kits = new BuildingKits(this);
    readonly resetting = new BuildingResets(this);
    readonly parsing = new BuildingParse(this);
    readonly applying = new BuildingApply(this);
    readonly grouping = new BuildingGroup(this);
    readonly figures = new BuildingFigures(this);
    readonly parts = new BuildingParts(this);
    readonly undoing = new BuildingUndo(this);
    readonly under = new BuildingUnder(this);
    readonly rests = new BuildingRests(this);
    readonly removed = new BuildingRemoved(this);
    readonly throwing = new BuildingThrows(this);
    //  what's carried and thrown with all under it
    readonly wholes = new BuildingWholes(this);

    deps: BuildingDeps;
    now: () => number;
    edits = new Limiter(Infinity, 60_000, () => this.now());
    last = new Map<string, string>();
    //  runs of edits not yet told to the room: by builder, place and draft
    private runs = new Map<string, { count: number; gen: number }>();
    //  those in build mode, with what their views were last told
    private modes = new Map<string, string>();
    //  what a command reads and writes: the real store, or the builder's
    //  draft over it, for as long as the command runs
    //  What the edit at hand works in: a draft, or the store. Each has its
    //  own for as long as it runs, waits included: kept in one field, an
    //  edit that waited (reading its line) went on in another's space, and
    //  a draft's edit could land in the place itself (2026-12-24)
    within = new AsyncLocalStorage<Space>();
    get sp(): Space {
        return this.within.getStore() ?? this.store;
    }

    //  built things away from home (§10): where each lies, or who holds it
    loose: LooseThings;
    //  resets (§10.4): when each place was last reset; since when each
    //  has been empty, and whether it was reset since
    resets: ResetTimes;
    onThing(listener: (e: ThingEvent) => void): void {
        this.carrying.onThing(listener);
    }

    constructor(deps: BuildingDeps) {
        //  (whatever changes may have held up something thrown onto it)
        this.deps = {
            ...deps,
            changed: () => {
                deps.changed?.();
                this.throwing.look();
            },
        };
        this.now = deps.now ?? Date.now;
        this.loose = new LooseThings(deps.store.db);
        this.resets = new ResetTimes(deps.store.db);
        //  its partitions stop walking (web/partition.js)
        //  what stands where thrown things lie, as the hub starts
        this.throwing.look();
        deps.world.builtBlocks = place => this.blocksIn(place);
        deps.world.madeIn = place => {
            const riding = this.wholes.riding();
            return this.store
                .instances(place)
                .filter(i => isBuilt(i) && !i.data.heldBy)
                .flatMap(i => {
                    const at = this.pointOf(i.id, riding);
                    const size = (this.kits.resolve(i).data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
                    return at ? [{ at, r: Math.hypot(size.x, size.z) / 2 }] : [];
                });
        };
        //  what someone holds goes with them, where it may (step 10a)
        deps.world.onMove?.(m => {
            try {
                this.carrying.carried(m);
            } catch (e) {
                //  (the hub closing: its database already shut)
                deps.log?.(`building: carrying, as ${m.did} moved: ${(e as Error).message}`);
            }
        });
        //  build mode follows its builder from place to place, and ends
        //  when they leave the world
        deps.world.onMove?.(m => {
            if (!this.modes.has(m.did) || m.from?.place === m.to?.place) {
                return;
            }
            if (!m.to) {
                this.setOff(m.did);
            } else {
                this.refresh(m.did);
            }
        });
    }

    //  ---- build mode (build_building.md §8.2): the hub's to say, each
    //  view's to show

    //  Where |did|'s edits go in build mode, as space.building tells their
    //  views, in |lang|
    buildingOf(did: string, lang = 'en'): BuildingState {
        if (!this.modes.has(did)) {
            return { on: false };
        }
        const world = this.deps.world;
        const t: T = (key, args) => this.deps.strings.t(lang, key, args);
        const standing = world.where.get(did);
        const real = standing ? world.place(standing.place) : null;
        if (!real) {
            return { on: false };
        }
        const root = real.draftOf ? world.place(real.draftOf.place) : real;
        const place = `zone:${real.id}`;
        const none: BuildingState = { on: true, place, said: t('build.mode.cannot', { place: real.title }) };
        if (!root || real.owner || (real.draftOf && this.drafts.draftFor(did, root.id)?.owner !== real.draftOf.owner)) {
            return none;
        }
        const found = this.drafts.draftFor(did, root.id);
        if (found) {
            const clashes = mergeDraft(this.store, found.data).clashes.length;
            const more = { undoing: this.undoing.undoing(did, real.id, found.data, t), ...(clashes ? { clashes } : {}), shared: [...found.data.shared], mayPublish: this.deps.rights.mayBuild({ did }, root.id), ...this.kits.kitsField(did), ...this.kits.libraryField(did), ...this.gamesField(), ...this.gates.asksField(did) };
            return found.owner === did
                ? { on: true, mode: 'draft', place, drafting: true, ...more, said: t('build.mode.draft', { place: root.title }) }
                : { on: true, mode: 'draft', place, drafting: true, lead: found.owner, ...more, said: t('build.mode.team', { place: root.title, lead: this.nameOf(found.owner) }) };
        }
        if (this.deps.rights.mayBuild({ did }, root.id)) {
            return { on: true, mode: 'live', place, undoing: this.undoing.undoing(did, real.id, null, t), ...this.kits.kitsField(did), ...this.kits.libraryField(did), ...this.gamesField(), ...this.gates.asksField(did), said: t('build.mode.live', { place: root.title }) };
        }
        if (!this.deps.drafts) {
            return none;
        }
        const full = this.drafts.draftsFull(did, t);
        return full
            ? { on: true, mode: 'full', place, why: full.said, said: full.said }
            : { on: true, mode: 'draft', place, drafting: false, ...this.kits.kitsField(did), ...this.kits.libraryField(did), ...this.gamesField(), ...this.gates.asksField(did), said: t('build.mode.newDraft', { place: root.title }) };
    }

    //  For space.building: the games a terminal may be given, and the servers a
    //  thing may be, where the hub has any
    private gamesField(): Pick<BuildingState, 'games' | 'servers'> {
        const games = this.deps.arcade?.list() ?? [];
        return games.length ? { games, servers: [...this.deps.arcade!.servers.keys()] } : {};
    }

    //  Build mode on or off, by the mode edit
    private setMode(did: string, on: boolean, t: T, lang: string): EditReply {
        if (!on) {
            this.setOff(did);
            return said('build.mode.off', t('build.mode.off'));
        }
        if (!this.deps.world.where.get(did)) {
            return said('build.notInWorld', t('build.notInWorld'));
        }
        this.modes.set(did, '');
        this.refresh(did);
        this.deps.changed?.();
        return said('build.mode', this.buildingOf(did, lang).said ?? '');
    }

    private setOff(did: string): void {
        if (this.modes.delete(did)) {
            this.deps.building?.(did, () => ({ on: false }));
            this.deps.changed?.();
        }
    }

    //  Whether they're in build mode: others see the tool they hold
    building(did: string): boolean {
        return this.modes.has(did);
    }

    //  Every builder's views told again, where it changed for them (the
    //  library changed)
    refreshAll(): void {
        for (const did of [...this.modes.keys()]) {
            this.refresh(did);
        }
    }

    //  Their views told again if their build mode has changed (where their
    //  edits go, the library, what they may upload)
    refresh(did: string): void {
        const last = this.modes.get(did);
        if (undefined === last) {
            return;
        }
        //  (each edit's answer says what may be taken back: not all this again)
        const now = JSON.stringify({ ...this.buildingOf(did), undoing: undefined });
        if (now === last) {
            return;
        }
        this.modes.set(did, now);
        this.deps.building?.(did, accept => this.buildingOf(did, this.deps.strings.choose([], accept)));
    }

    //  The last of someone's streams closed: build mode ends with it
    streamsGone(did: string): void {
        this.setOff(did);
    }

    get store(): WorldStore {
        return this.deps.store;
    }

    //  The things builders made, as the live model shows them. Worked out
    //  whenever anyone moves, so what each place has is read once for them
    //  all, not again for each thing's sentence
    entities(lang = 'en'): BuiltEntity[] {
        this.featuresOnce = new Map();
        try {
            return this.entitiesNow(lang);
        } finally {
            this.featuresOnce = null;
        }
    }

    featuresOnce: Map<Place, Feature[]> | null = null;

    private entitiesNow(lang: string): BuiltEntity[] {
        const out: BuiltEntity[] = [];
        const loose = new Map(this.loose.all().map(l => [l.id, l]));
        const riding = this.wholes.riding();
        const all = this.store.instances();
        const byId = new Map(all.map(i => [i.id, i]));
        for (const i of all) {
            const l = loose.get(i.id);
            const with_ = riding.get(i.id);
            const now = with_ ? this.wholes.now(with_) : l ? this.whereNow(i, l) : null;
            const place = this.deps.world.place(now ? now.place : i.place);
            const e = place ? this.entityOf(now ? now.i : i, place, lang) : null;
            if (!e || !place) {
                continue;
            }
            //  picked up by what it's under, if that may be and it may not
            const by = underOf(i) ? this.wholes.picked(i.id, id => byId.get(id) ?? null) : i.id;
            if (by !== i.id) {
                e.pickedWith = `built:${by}`;
            }
            if (with_) {
                this.goesAlong(e, i, with_, lang);
            }
            if (l) {
                e.away = true;
                e.home = `zone:${i.place}`;
                //  thrown: the leg it's on now
                const leg = legAt(l, this.now());
                if (leg) {
                    e.zone = `zone:${leg.place}`;
                    e.at = leg.at;
                    e.flight = leg.pieces;
                    e.since = new Date(leg.start).toISOString();
                    if (l.play?.half) {
                        const half = Math.round(l.play.half * 1000) / 1000;
                        e.turned = { mid: half, half };
                    }
                    //  lifted (10e): views draw its arcs with the lighter gravity
                    const lift = Number(this.kits.resolve(i).data.lift ?? 0);
                    if (lift) {
                        e.physics = { ...(e.physics ?? {}), g: (place.physics?.g ?? 9.8) * (1 - lift) } as BuiltEntity['physics'];
                    }
                }
                const lies = leg ? null : this.throwing.lies(l);
                if (lies) {
                    e.turned = lies;
                }
                if (l.held) {
                    e.heldBy = `person:${l.held}`;
                    e.said = this.deps.strings.t(lang, 'carry.heldSaid', { who: this.nameOf(l.held), thing: withArticle(e.title, 'a') });
                    if (l.play?.attrs?.grabbed) {
                        e.grabbed = true;
                    }
                }
                //  what play changed of it (10d): over its own
                const pc = l.play?.attrs?.colour;
                const ps = l.play?.attrs?.scale;
                const pg = l.play?.attrs?.glow;
                const ph = l.play?.attrs?.heights;
                const paint = l.play?.attrs?.paint as Paint | undefined;
                const heights = 'raised' === ph || 'true' === ph ? ph : undefined;
                if ('string' === typeof pc || 'number' === typeof ps || 'boolean' === typeof pg || heights || paint) {
                    e.play = { ...('string' === typeof pc ? { colour: pc } : {}), ...('number' === typeof ps ? { scale: ps } : {}), ...('boolean' === typeof pg ? { glow: pg } : {}), ...(heights ? { heights } : {}), ...(paint ? { paint } : {}) };
                    if ('string' === typeof pc && !l.held) {
                        e.said = this.sentence(lang, { ...i, place: place.id, data: { ...this.kits.resolve(now!.i).data, colour: pc } }, place, true);
                    }
                }
                //  away only if moved, held or flying: a thing painted where it
                //  stands is still at home
                if (!with_ && atHome(l, i)) {
                    delete e.away;
                    delete e.home;
                }
            }
            out.push(e);
        }
        //  each screen given what's cast to it: the terminal played at now,
        //  where several cast to one
        const screens = new Map(out.filter(e => 'cast' === e.screen).map(e => [e.id, e]));
        for (const t of out) {
            const s = screens.get(t.arcade?.casts ?? '');
            if (s && s.zone === t.zone && (!s.input || t.arcade!.busy)) {
                s.input = t.id;
            }
        }
        return out;
    }

    //  A game's terminal as its builder set it (arcade.ts), by its id in the
    //  live model
    terminalOf(id: string): Terminal | null {
        const raw = this.store.byId(id.replace(/^built:/, ''));
        const i = raw && this.kits.resolve(raw);
        return i && isBuilt(i) && 'string' === typeof i.data.arcade ? this.terminalSet(i) : null;
    }
    private terminalSet(i: Instance): Terminal {
        const d = i.data;
        const thing = `built:${i.id}`;
        const named = 'string' === typeof d.server ? this.sp.byId(d.server) : null;
        const serves = named && this.kits.resolve(named).data.serves;
        return {
            thing,
            game: String(d.arcade),
            server: undefined === d.server ? HubServerId : 'string' === typeof serves ? serves : null,
            ...(serves ? { serverThing: `built:${named!.id}` } : {}),
            //  (one a builder names is its place's: no other's is reached by it)
            slot: 'string' === typeof d.slot ? `${i.place}/${d.slot}` : thing,
            ...('string' === typeof d.slot ? { named: d.slot } : {}),
            casts: undefined !== d.casts ? `built:${d.casts}` : null,
            ...('string' === typeof d.saves ? { saves: d.saves as (typeof Savers)[number] } : {}),
        };
    }

    //  |e|, which is |i|, goes along with what's away from home: how it stands
    //  from that, for the views to draw it by; said with it while that's in
    //  someone's hands or the air
    private goesAlong(e: BuiltEntity, i: Instance, { top, on, from }: Riding, lang: string): void {
        e.away = true;
        e.home = `zone:${i.place}`;
        e.rides = { on: `built:${top.id}`, at: from.at, facing: from.facing, ...(from.tilt ? { tilt: from.tilt } : {}) };
        if (top.held || legAt(top, this.now())) {
            e.said = this.deps.strings.t(lang, 'carry.ridesSaid', { thing: cap(withArticle(e.title, 'the')), top: withArticle(String(this.kits.resolve(on).data.title ?? on.data.kind), 'the') });
        }
    }

    //  |i| as it is now, away from home: in the place it lies in, or its
    //  holder's, where they stand
    whereNow(i: Instance, l: Loose): { place: string; i: Instance } {
        const s = l.held ? this.deps.world.where.get(l.held) : null;
        const at = s ? this.deps.world.whereNow(s) : l.at;
        return { place: l.place, i: { ...i, place: l.place, data: { ...i.data, at, facing: l.facing } } };
    }

    entityOf(raw: Instance, place: Place, lang: string, draft = false): BuiltEntity | null {
        const i = this.kits.resolve(raw);
        const kind = i.data.kind as Kind;
        if (!isBuilt(i) || !Kinds.includes(kind)) {
            return null;
        }
        //  an avatar whose look is gone isn't shown (building_figures.ts)
        const figure = 'figure' === kind ? this.figures.shown(i) : null;
        if ('figure' === kind && !figure) {
            return null;
        }
        const kit = this.kits.kitOfType(i.type);
        const d = i.data as {
            title?: string;
            description?: string;
            text?: string;
            at?: Point;
            facing?: number;
            rough?: boolean;
            size?: { x: number; y: number; z: number };
            front?: number;
            tilt?: Tilt;
            seats?: Anchor[];
            holds?: Anchor[];
            openings?: Opening[];
            solid?: true | SolidPart[];
        };
        return {
            id: `built:${i.id}`,
            type: 'built',
            zone: `zone:${i.place}`,
            kind,
            title: d.title ?? kind,
            ...(d.description ? { description: d.description } : {}),
            ...(figure ?? {}),
            ...(d.text ? { text: d.text } : {}),
            at: d.at ?? point(0, 0),
            facing: d.facing ?? 0,
            ...(isEmpty(i) ? { empty: true } : {}),
            ...(underOf(i) ? { under: `built:${underOf(i)!.id}` } : {}),
            ...(d.rough ? { rough: true } : {}),
            ...(d.size ? { size: d.size } : {}),
            ...(d.front ? { front: d.front } : {}),
            ...(d.tilt && (d.tilt.forward || d.tilt.side) ? { tilt: d.tilt } : {}),
            ...(d.seats?.length ? { seats: d.seats } : {}),
            ...(d.holds?.length ? { holds: d.holds } : {}),
            ...('partition' === kind && d.openings?.length ? { openings: d.openings } : {}),
            ...('partition' !== kind && d.solid ? { solid: d.solid } : {}),
            ...(kit ? { kit: kit.name } : {}),
            ...(kit && 'string' === typeof i.data.sized ? { sized: i.data.sized } : {}),
            ...((i.data.carry as Carry | undefined) && 'none' !== (i.data.carry as Carry).by ? { carry: i.data.carry as Carry } : {}),
            ...('number' === typeof i.data.weight ? { weight: i.data.weight } : {}),
            ...('number' === typeof i.data.bounce ? { bounce: i.data.bounce } : {}),
            ...('number' === typeof i.data.drag ? { drag: i.data.drag, physics: { damping: i.data.drag } } : {}),
            ...('string' === typeof i.data.colour ? { colour: i.data.colour } : {}),
            ...(i.data.changes && Object.keys(i.data.changes as object).length ? { changes: i.data.changes as { colour?: CarryBy; size?: CarryBy } } : {}),
            ...('string' === typeof i.data.tool ? { tool: i.data.tool } : {}),
            ...((i.data.reacts as Reaction[] | undefined)?.length ? { reacts: i.data.reacts as Reaction[] } : {}),
            ...('number' === typeof i.data.lift ? { lift: i.data.lift } : {}),
            ...('number' === typeof i.data.drift ? { drift: i.data.drift } : {}),
            ...(i.data.look ? { look: i.data.look as { name: string; n: number } } : {}),
            ...('string' === typeof i.data.shape ? { shape: i.data.shape } : {}),
            ...(partsOf(i.data) ? { parts: partsOf(i.data)! } : {}),
            ...('string' === typeof i.data.node ? { node: i.data.node } : {}),
            ...('all' === i.data.terminal || Array.isArray(i.data.terminal) ? { terminal: i.data.terminal as 'all' | string[] } : {}),
            ...('radio' === i.data.player ? this.carrying.playerOf(i.id) : {}),
            ...((Screens as readonly string[]).includes(String(i.data.screen)) ? { screen: i.data.screen as (typeof Screens)[number] } : {}),
            ...('string' === typeof i.data.arcade && this.deps.arcade
                ? { arcade: this.deps.arcade.view(this.terminalSet(i)) }
                : {}),
            ...('string' === typeof i.data.serves && this.deps.arcade?.servers.has(i.data.serves) ? { serves: { server: i.data.serves, games: this.deps.arcade.titles(i.data.serves) } } : {}),
            ...('string' === typeof i.data.game ? { game: i.data.game } : {}),
            ...('string' === typeof i.data.globe && (Globes as readonly string[]).includes(i.data.globe) ? { globe: i.data.globe } : {}),
            ...('raised' === i.data.heights ? { heights: 'raised' as const } : {}),
            //  the files a globe is made of, as its own parts (each served
            //  by the hub; listed with their hashes and credits)
            ...('string' === typeof i.data.globe && (Globes as readonly string[]).includes(i.data.globe) && globeParts(i.data.globe).length ? { files: globeParts(i.data.globe) } : {}),
            ...(Array.isArray(i.data.satellites) ? { satellites: (i.data.satellites as unknown[]).filter((g): g is string => 'string' === typeof g && g in OrbitGroups) } : {}),
            ...(playsOf(i.data) ? { plays: playsOf(i.data)! } : {}),
            ...(cableOf(i.data) ? { cable: cableOf(i.data)! } : {}),
            ...(this.leadsTo(i) ? { takes: { place: `zone:${this.leadsTo(i)!.id}`, title: this.leadsTo(i)!.title, ...('fade' === i.data.taken ? { by: 'fade' as const } : {}) } } : {}),
            ...('room' === wakesOf(i.data) ? { wakes: 'room' as const } : {}),
            ...(draft ? { draft: true } : {}),
            said: this.sentence(lang, i, place, true),
        };
    }

    //  The commands the hub reads (H36 step 3c), each with how it's typed
    //  and what it does, in |lang|: sent to every text view, so the door
    //  and the chat page forward exactly these and show their help, and
    //  the hub can add one without the views changing
    commands(lang = 'en'): { name: string; usage: string; about: string; map?: string }[] {
        return Commands.map(name => ({
            name,
            usage: this.deps.strings.t(lang, `command.${name}.usage`),
            about: this.deps.strings.t(lang, `command.${name}.about`),
            //  the same on the map, in build mode (4c), where it has one
            ...(this.deps.strings.has(`command.${name}.map`) ? { map: this.deps.strings.t(lang, `command.${name}.map`) } : {}),
        }));
    }

    //  Where a built thing stands now, for approaching or facing it
    pointOf(id: string, riding?: Map<string, Riding>): Point | null {
        const i = this.store.byId(id.replace(/^built:/, ''));
        if (!i || !isBuilt(i)) {
            return null;
        }
        return (this.wholes.nowOf(i.id, riding)?.i.data.at as Point | undefined) ?? null;
    }

    //  One line as typed (without its leading slash), by |did|: what it
    //  did, or why not, in their words
    async say(did: string, text: string, lang = 'en', units?: UnitSystem): Promise<string> {
        return (await this.reply(did, { line: text.trim().replace(/^\//, '') }, lang, units)).said;
    }

    //  One structured edit (space.edit v1, build_building.md §8.7) by |did|,
    //  as sent: checked, done or refused, with the reason's code, the ids
    //  of what it made, and the sentence the text views say
    async edit(did: string, raw: unknown, lang = 'en', units?: UnitSystem): Promise<EditReply> {
        const t: T = (key, args) => this.deps.strings.t(lang, key, args, units);
        const op = checkOp(raw);
        if ('string' === typeof op) {
            return op.startsWith('op:')
                ? said('edit.op.unknown', t('edit.op.unknown', { op: op.slice(3) }))
                : 'version' === op
                  ? said('edit.version', t('edit.version', { version: Protocols.space.version }))
                  : said('edit.bad', t('edit.bad', { field: op }));
        }
        return this.reply(did, { op }, lang, units);
    }

    //  What the edit API takes, for the capability message (space.editing):
    //  the space protocol's version, the ops and the kinds
    capabilities(): { space: string; ops: string[]; kinds: string[] } {
        return { space: Protocols.space.version, ops: [...EditOps], kinds: [...Kinds] };
    }

    private async reply(did: string, input: Input, lang: string, units: UnitSystem | undefined): Promise<EditReply> {
        const t: T = (key, args) => this.deps.strings.t(lang, key, args, units);
        try {
            const out = await this.run(did, input, lang, units, t);
            //  a seat moved, taken away or picked up: who sat on it stands
            this.carrying.checkSeats();
            return out;
        } catch (e) {
            if (e instanceof HubError && 'draft-own-place' === e.message) {
                return said('draft.ownPlace', t('draft.ownPlace'));
            }
            if (e instanceof HubError) {
                //  a place's settings refused, as hub.json's would be: said without the setting's name
                return said('build.refused', t('build.refused', { why: e.message.replace(/^space\.places: /, '') }));
            }
            this.deps.log?.(`building: ${did}: ${(e as Error).message}`);
            return said('build.refused', t('build.refused', { why: (e as Error).message }));
        }
    }

    //  An edit, and the room told of it: a run of edits once it ends, a
    //  publish at once (decision 5)
    private async run(did: string, input: Input, lang: string, units: UnitSystem | undefined, t: T): Promise<EditReply> {
        if ('op' in input && 'mode' === input.op.op) {
            return this.setMode(did, !!input.op.on, t, lang);
        }
        try {
            return await this.told(did, input, lang, units, t);
        } finally {
            //  a draft opened, published, discarded or a team changed: those
            //  in build mode told where their edits go now
            for (const d of [...this.modes.keys()]) {
                this.refresh(d);
            }
        }
    }

    private async told(did: string, input: Input, lang: string, units: UnitSystem | undefined, t: T): Promise<EditReply> {
        const standing = this.deps.world.where.get(did);
        const real = standing ? this.deps.world.place(standing.place) : null;
        const root = real?.draftOf ? this.deps.world.place(real.draftOf.place) : real;
        const draft = root && !real?.owner ? (this.drafts.draftFor(did, root.id)?.owner ?? null) : null;
        const done = await this.runEdit(did, input, lang, units, t);
        const name = 'line' in input ? (input.line.split(/\s/)[0] ?? '').toLowerCase() : input.op.op;
        if (done.ok && real && root) {
            if ('publish' === name) {
                this.runs.delete(`${did} ${real.id} ${draft ?? ''}`);
                this.tellRoom(did, real.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'build.room.published', { who: this.nameOf(did), place: root.title }));
            } else if (Changes.has(name)) {
                //  the draft it went into: one begun by this edit too
                this.ranEdit(did, real.id, root.title, real.owner ? null : (this.drafts.draftFor(did, root.id)?.owner ?? null));
            }
        }
        //  (after any edit: facts and wear are taken back too)
        return done.ok && this.modes.has(did) ? { ...done, undoing: this.buildingOf(did, lang).undoing ?? {} } : done;
    }

    //  One more edit in a run; the room told when none follows for a while
    private ranEdit(did: string, placeId: string, title: string, draft: string | null): void {
        const key = `${did} ${placeId} ${draft ?? ''}`;
        const run = this.runs.get(key) ?? { count: 0, gen: 0 };
        run.count++;
        run.gen++;
        this.runs.set(key, run);
        const gen = run.gen;
        const later = this.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
        later(QuietMs, () => {
            const now = this.runs.get(key);
            if (!now || now.gen !== gen) {
                return;
            }
            this.runs.delete(key);
            const key2 = draft ? 'build.room.draft' : 'build.room.changed';
            this.tellRoom(did, placeId, draft, accept => this.deps.strings.t(this.deps.strings.choose([], accept), key2, { who: this.nameOf(did), place: title, count: now.count }));
        });
    }

    //  Those standing in |placeId| but |did|: everyone, or for a draft
    //  (owned by |draft|) only its builder and team
    tellRoom(did: string, placeId: string, draft: string | null, line: (accept: string | undefined) => string): void {
        if (!this.deps.tell) {
            return;
        }
        const root = this.deps.world.place(placeId)?.draftOf?.place ?? placeId;
        const d = draft ? this.deps.drafts?.get(draft, root) : null;
        for (const [who, s] of this.deps.world.where) {
            if (who === did || s.place !== placeId) {
                continue;
            }
            if (draft && (!d || (who !== draft && !this.drafts.named(who, d.team)))) {
                continue;
            }
            this.deps.tell(who, line);
        }
    }

    nameOf(did: string): string {
        return this.deps.nameOf?.(did) ?? did;
    }

    private async runEdit(did: string, input: Input, lang: string, units: UnitSystem | undefined, t: T): Promise<EditReply> {
        const r = replier(t);
        //  a line's command and the rest of it; an edit's op, as the command
        //  it stands for
        let name: string;
        let rest = '';
        if ('line' in input) {
            const line = input.line;
            const space = line.search(/\s/);
            name = (space < 0 ? line : line.slice(0, space)).toLowerCase();
            rest = space < 0 ? '' : line.slice(space + 1).trim();
            //  /build rules [all|kits|exact] (step 5c)
            if ('build' === name && /^rules\b/i.test(rest)) {
                name = 'rules';
                rest = rest.replace(/^rules\s*/i, '');
            }
            //  /build items [in yes|no] [out yes|no] [max N] (step 10a)
            if ('build' === name && /^items\b/i.test(rest)) {
                name = 'items';
                rest = rest.replace(/^items\s*/i, '');
            }
            //  /build reset [now|every N hours|when empty [after N minutes]|never] (10c)
            if ('build' === name && /^reset\b/i.test(rest)) {
                name = 'reset';
                rest = rest.replace(/^reset\s*/i, '');
            }
        } else {
            name = 'status' === input.op.op ? 'build' : input.op.op;
        }
        const world = this.deps.world;
        const standing = world.where.get(did);
        if (!standing) {
            return r('build.notInWorld');
        }
        const real = world.place(standing.place);
        if (!real) {
            return r('build.notInWorld');
        }
        //  a tool in hand (10d): /paint, /inflate, /deflate use it; /grab
        //  needs a grabber. Without one, painting and sizing are building
        if ('line' in input && ['paint', 'inflate', 'deflate', 'grab'].includes(name)) {
            const held = this.loose.heldBy(did);
            const heldRaw = held ? this.store.byId(held.id) : null;
            const tool = heldRaw ? this.kits.resolve(heldRaw).data.tool : null;
            const wants = 'deflate' === name ? 'inflate' : name;
            if ('grab' === name || tool === wants) {
                return this.carrying.carryEdit(did, 'use', 'deflate' === name ? `deflate ${rest}` : rest, input, real, t);
            }
        }
        //  /take THING out: from under what it's under, which is building
        if ('line' in input && 'take' === name && /\sout$/i.test(rest) && this.findThing(did, real.id, rest.replace(/\s+out$/i, ''))) {
            name = 'put';
        }
        //  picking up and putting down: anyone in the world (step 10a)
        if (CarryOps.includes(name)) {
            return this.carrying.carryEdit(did, name, rest, input, real, t);
        }
        //  resets: a place's owners (a board's rooms, its sysop), any room
        if ('reset' === name) {
            return this.resetting.resetEdit(did, rest, input, real, t);
        }
        //  gates waiting for a yes: from anywhere, to those they wait for
        if ('gates' === name) {
            return this.gates.gatesEdit(did, 'line' in input ? rest : `${input.op.which ?? ''} ${input.op.thing ?? ''}`.trim(), t);
        }
        //  in a place dug in a draft: only its builder and their team build,
        //  in that draft
        const root = real.draftOf ? world.place(real.draftOf.place) : real;
        //  a spectator (H48 step 6): no building, nor drafting; play stays
        const watching = (Changes.has(name) || DraftCommands.includes(name)) && 'drafts' !== name ? this.deps.spectator?.(did, root?.id ?? real.id) : null;
        if (watching) {
            return said('build.spectator', watching);
        }
        if (real.draftOf && (!root || this.drafts.draftFor(did, root.id)?.owner !== real.draftOf.owner)) {
            return 'history' === name || 'features' === name ? this.applying.apply(did, name, rest, input, real, lang, units, t, true) : r('draft.notYours', { place: real.title });
        }
        //  a gate joins two places, so it's never a draft's: made for
        //  everyone, by whoever builds here
        if ('gate' === name) {
            return real.draftOf ? r('build.gate.draft') : this.applying.apply(did, name, rest, input, real, lang, units, t, false);
        }
        if (DraftCommands.includes(name)) {
            const op = 'line' in input ? await this.parsing.parseDraft(name, rest, t) : input.op;
            return isReply(op) ? op : this.drafts.draftCommand(did, op, root!, lang, t);
        }
        //  with a draft of this place open (theirs, or one they're on the
        //  team of), every edit goes into it
        let found = real.owner ? null : this.drafts.draftFor(did, root!.id);
        //  in build mode where they may not build for everyone, their first
        //  edit begins a draft (decision 2: anyone may draft)
        const drafts = this.deps.drafts;
        if (!found && drafts && !real.owner && !real.draftOf && this.modes.has(did) && Changes.has(name) && !this.deps.rights.mayBuild({ did }, root!.id)) {
            const full = this.drafts.draftsFull(did, t);
            if (full) {
                return full;
            }
            drafts.start(did, root!.id, this.store.versionOf(root!.id));
            found = this.drafts.draftFor(did, root!.id);
        }
        const draft = found?.data ?? null;
        if (found && draft) {
            const placesBefore = stableKey(draft.places);
            try {
                return await this.within.run(new DraftSpace(this.store, draft), () => this.applying.apply(did, name, rest, input, this.drafts.draftPlace(real), lang, units, t, true));
            } finally {
                if (!(draft.editors ?? []).includes(did)) {
                    draft.editors = [...(draft.editors ?? []), did];
                }
                this.deps.drafts!.save(found.owner, draft);
                //  places dug, changed or undone in it: the world has them
                if (stableKey(draft.places) !== placesBefore) {
                    this.reload();
                }
                this.deps.changed?.();
            }
        }
        return this.applying.apply(did, name, rest, input, real, lang, units, t, false);
    }

    //  ---- gates (gates.ts)

    //  The gates waiting for |did|: as an owner of where they'd lead, or
    //  their own
    asksFor(did: string): AskInfo[] {
        return this.gates.asksFor(did);
    }

    //  |did| came into the world: told of any gate waiting for their yes
    //  (once their stream is up)
    arrived(did: string): void {
        this.gates.arrived(did);
    }

    //  |at| in |place|: inside its walls, on or above its floor, to the cm
    exactly(place: Place, at: { x: number; y?: number; z: number }): Point {
        const top = place.height ?? DefaultHeight;
        //  down to a weightless sphere's bottom, else the floor
        const low = lowOf(place.size, (place.physics ?? DefaultPhysics).mode);
        return inside(place.size, point(at.x, at.z, Math.min(Math.max(at.y ?? 0, low), top)));
    }

    //  ---- reading what's typed into edits (§8.7: the text commands are a
    //  translation into space.edit)

    //  ---- drafts (step 3b)

    //  Whether |did| is drafting the place they stand in: shown to others
    //  as a mark on them, so pointing at nothing is explained
    drafting(did: string): boolean {
        return this.drafts.drafting(did);
    }

    //  |state| as |viewer| sees it: their drafts, and those shared with
    //  them, over the real places (each viewer's own; step 3b)
    overlay(viewer: string | null, state: LiveState): LiveState {
        return this.drafts.overlay(viewer, state);
    }

    //  ---- things

    //  The id of the thing in |placeId| titled |text| (as typed), if any
    thingNamed(placeId: string, text: string): string | null {
        return this.findThing(HubActor, placeId, text)?.id ?? null;
    }

    //  The things built in |placeId|, each as it is (a kit's, with what it
    //  follows of its kit)
    thingsIn(placeId: string): Instance[] {
        return this.sp.instances(placeId).filter(isBuilt).map(i => this.kits.resolve(i));
    }

    thingsBy(did: string): number {
        return this.sp.instances().filter(i => isBuilt(i) && i.data.by === did).length;
    }

    //  |text| as one of the things here: `it`, an id, or a title
    findThing(did: string, placeId: string, text: string, kind?: Kind): Instance | null {
        const want = plainName(unquote(text));
        if (!want) {
            return null;
        }
        const here = this.thingsIn(placeId).filter(i => !kind || i.data.kind === kind);
        if ('it' === want) {
            const last = this.last.get(did);
            return here.find(i => i.id === last) ?? null;
        }
        if (/^i\d+$/.test(want)) {
            return here.find(i => i.id === want) ?? null;
        }
        const named = (i: Instance) => plainName(String(i.data.title ?? ''));
        return here.find(i => named(i) === want) ?? here.find(i => named(i).startsWith(want)) ?? null;
    }

    //  A thing at the start of |text|, and the rest: the thing quoted, or
    //  the longest start of the words that names one
    thingAndRest(did: string, placeId: string, text: string, kind?: Kind): { thing: Instance; rest: string } | null {
        const q = /^"([^"]+)"\s+([\s\S]+)$/.exec(text.trim());
        if (q) {
            const thing = this.findThing(did, placeId, q[1]!, kind);
            return thing ? { thing, rest: q[2]!.trim() } : null;
        }
        const words = text.trim().split(/\s+/);
        for (let n = words.length - 1; n >= 1; n--) {
            const thing = this.findThing(did, placeId, words.slice(0, n).join(' '), kind);
            if (thing) {
                return { thing, rest: words.slice(n).join(' ') };
            }
        }
        return null;
    }

    //  Where people and things stand in |place|, but |except|: kept clear of
    taken(place: Place, except: string | null): Point[] {
        const out: Point[] = [];
        for (const [, s] of this.deps.world.where) {
            if (s.place === place.id) {
                out.push(this.deps.world.whereNow(s));
            }
        }
        for (const i of this.thingsIn(place.id)) {
            if (i.id !== except && i.data.at && !isEmpty(i)) {
                out.push(i.data.at as Point);
            }
        }
        for (const p of Object.values(this.layoutFor(place).spots)) {
            out.push(p);
        }
        return out;
    }

    //  |data|, all of what |raw| is to be, saying so where it has none of what
    //  its kit has
    private saying(raw: Instance, data: Record<string, unknown>): Record<string, unknown> {
        const kit = this.kits.kitOfType(raw.type);
        const full = { ...data };
        for (const k of kit ? Object.keys(this.kits.kitFields(kit, full.sized)) : []) {
            if (!(k in full) && k in Neutral) {
                full[k] = Neutral[k];
            }
        }
        return full;
    }

    //  And as it's kept: what's its kit's left out
    asKept(raw: Instance, data: Record<string, unknown>): Record<string, unknown> {
        return this.kits.ownOf(raw.type, this.saying(raw, data));
    }

    //  Put where its builders say, wherever it was carried (§10.9)
    settle(id: string): void {
        if (this.sp === this.store) {
            this.loose.forget(id);
            //  (what it was carried off with comes home too: it's from where
            //  that belongs that its builders said)
            const top = this.wholes.riding().get(id)?.top;
            if (top && !top.held) {
                this.loose.forget(top.id);
            }
        }
    }

    //  |thing| (as it is) now |data|: a kit's keeps only what differs from
    //  its kit, and what was taken away (its seats, its lean) as none, so
    //  the kit's doesn't show through; |wore|, what they wore, where it
    //  changed that too
    change(did: string, placeId: string, thing: Instance, data: Record<string, unknown>, note: string, wore?: Wearing): Instance {
        const raw = this.sp.byId(thing.id) ?? thing;
        const full = this.saying(raw, data);
        const after = this.sp.update(thing.id, placeId, this.kits.ownOf(raw.type, full), did, note);
        //  changed by its builders (§10.9): moved, turned or leaned, it's
        //  where they put it; its colour or size, play's change of that goes
        if (this.sp === this.store) {
            const l = this.loose.get(thing.id);
            const differs = (k: string) => stableKey(raw.data[k]) !== stableKey(full[k]);
            if (differs('at') || differs('facing') || differs('tilt')) {
                this.settle(thing.id);
            } else if (l?.play?.attrs && (differs('colour') || differs('size') || differs('look') || differs('parts'))) {
                const attrs = { ...l.play.attrs };
                if (differs('colour')) {
                    delete attrs.colour;
                }
                if (['colour', 'look', 'parts'].some(differs)) {
                    delete attrs.paint;
                }
                if (differs('size')) {
                    delete attrs.scale;
                }
                this.loose.set({ ...l, play: { ...l.play, attrs } });
            }
        }
        this.undoing.remember(did, { place: placeId, things: [{ before: raw, id: thing.id }], ...(wore ? { wore } : {}) }, [], stableKey(raw.data.at) !== stableKey(full.at));
        this.last.set(did, thing.id);
        this.deps.changed?.();
        return this.kits.resolve(after);
    }

    //  ---- kits (step 5c, decision 12b; whose, decision 6 of §9.5)

    //  |i| as it is: its kit's under what's its own. A kit gone leaves it
    //  what it has, down to its kind (decision 4)
    resolve(i: Instance): Instance {
        return this.kits.resolve(i);
    }

    //  ---- carrying (§10, step 10a)

    //  The built things in |placeId| now, as they are: lying there, at home
    //  or away, or held by someone there; real ones only (not a draft's)
    thingsNowIn(placeId: string): Instance[] {
        const loose = new Map(this.loose.all().map(l => [l.id, l]));
        const riding = this.wholes.riding();
        return this.store
            .instances()
            .filter(isBuilt)
            .flatMap(i => {
                const with_ = riding.get(i.id);
                if (with_) {
                    const now = this.wholes.now(with_);
                    return now.place === placeId ? [this.kits.resolve(now.i)] : [];
                }
                const l = loose.get(i.id);
                if (!l) {
                    return i.place === placeId ? [this.kits.resolve(i)] : [];
                }
                return l.place === placeId ? [this.kits.resolve(this.whereNow(i, l).i)] : [];
            });
    }

    //  ---- resets (§10.4, step 10c)

    //  Place |placeId| put back as built: everything whose home it is, and
    //  everything lying in it from elsewhere, goes home (flights stop); what
    //  someone holds stays in their hands. Returns how many went
    resetPlace(placeId: string, by: string): number {
        return this.resetting.resetPlace(placeId, by);
    }

    //  Now and then (the site's timer, each minute): the places' reset
    //  schedules; things left away from home a day go home; what someone
    //  no longer in the world held (a restart), put down where it was; and
    //  those whose thing has gone, forgotten
    sweep(): void {
        this.resetting.scheduledResets();
        this.carrying.checkSeats();
        let changed = this.figures.sweep(HubActor);
        for (const l of this.loose.all()) {
            const raw = this.store.byId(l.id);
            if (!raw) {
                this.loose.forget(l.id);
                changed = true;
            } else if (l.held && !this.deps.world.where.has(l.held)) {
                this.loose.set({ ...l, at: point(l.at.x, l.at.z, this.throwing.floorOf(l.id)), held: null, since: this.now() });
                changed = true;
            } else if (!l.held && this.now() - l.since >= AwayMs) {
                this.loose.forget(l.id);
                changed = true;
            }
        }
        if (changed) {
            this.deps.changed?.();
        }
    }

    //  ---- each level's rules (step 5c, decision 7 of §9.5)

    //  What typing may do in |placeId| (a place dug in a draft: as drafted)
    textRule(placeId: string): TextRule {
        const raw = (this.sp.rawPlaces() as Record<string, unknown>[]).find(p => p.id === placeId);
        const text = (raw?.rules as { text?: unknown } | undefined)?.text;
        return TextRules.includes(text as TextRule) ? (text as TextRule) : 'all';
    }

    //  Why typing may not do |op| in |place|, naming the view that can; null
    //  if it may
    byRule(did: string, place: Place, op: EditOp, t: T): EditReply | null {
        const rule = this.textRule(place.draftOf?.place ?? place.id);
        if ('all' === rule) {
            return null;
        }
        const r = replier(t);
        const shapes = 'facts' === op.op || ('move' === op.op && !!op.tilt) || ('kit' === op.op && !!op.size);
        const places = 'make' === op.op || 'clone' === op.op || ('group' === op.op && 'remove' !== op.act) || ('move' === op.op && (!!op.at || !!op.near || undefined !== op.facing || undefined !== op.toward));
        if ('exact' === rule && (places || shapes)) {
            return r('build.rules.exactOnly', { place: place.title });
        }
        if ('kits' === rule && (shapes || 'clone' === op.op || ('group' === op.op && 'copy' === op.act) || ('make' === op.op && !op.kit))) {
            const kits = this.kits.kitsFor(did).map(k => k.name);
            return r('build.rules.kitsOnly', { place: place.title, kits: kits.join(', ') || t('build.none') });
        }
        return null;
    }

    //  ---- places

    featuresIn(place: Place): Feature[] {
        const had = this.featuresOnce?.get(place);
        if (had) {
            return had;
        }
        let found = this.featuresNow(place);
        //  the same list as last time while nothing in it changed, so what
        //  was worked out from it is kept (wordsFor)
        const text = JSON.stringify(found);
        const last = this.featuresLast.get(place.id);
        if (last?.text === text) {
            found = last.found;
        } else {
            this.featuresLast.set(place.id, { text, found });
        }
        this.featuresOnce?.set(place, found);
        return found;
    }
    private readonly featuresLast = new Map<string, { text: string; found: Feature[] }>();

    //  whereWords for |i|, kept while it and its place's features are as
    //  they were: every thing's is wanted whenever the world is worked out
    private wordsFor(i: Instance, place: Place): ReturnType<typeof whereWords> {
        const features = this.featuresIn(place);
        let kept = this.words.get(features);
        if (!kept) {
            this.words.set(features, (kept = new Map()));
        }
        const at = i.data.at as Point;
        const facing = Number(i.data.facing ?? 0);
        const as = `${at.x} ${at.y} ${at.z} ${facing}`;
        let had = kept.get(i.id);
        if (had?.as !== as) {
            had = { as, words: whereWords(at, facing, features, i.id) };
            kept.set(i.id, had);
        }
        return had.words;
    }
    private readonly words = new WeakMap<Feature[], Map<string, { as: string; words: ReturnType<typeof whereWords> }>>();

    private featuresNow(place: Place): Feature[] {
        const layout = this.layoutFor(place);
        const things = this.thingsIn(place.id).filter(i => !isEmpty(i)).map(i => ({ id: i.id, title: String(i.data.title ?? ''), at: i.data.at as Point }));
        return featuresOf(place.size, layout?.spots ?? {}, place.features ?? {}, things);
    }

    //  A place's layout from the place itself (a draft's size, say)
    layoutFor(place: Place): Layout {
        return layoutOf(place.size, place.exits.map(e => e.name), this.deps.world.boardsIn(place.id), place.spots, (place.portals ?? []).map(x => x.name));
    }

    placeNamed(text: string): Place | null {
        const want = plainName(text);
        const hub = this.deps.world.places.filter(p => !p.owner && !p.draftOf);
        return hub.find(p => p.id === want) ?? hub.find(p => plainName(p.title) === want) ?? null;
    }

    //  One place's raw settings changed by |edit|, checked, kept, and in
    //  the world at once
    async changePlaces(did: string, place: Place, edit: (raw: Record<string, unknown>) => Record<string, unknown>, note: string): Promise<void> {
        const raws = this.sp.rawPlaces() as Record<string, unknown>[];
        await this.setPlaces(did, place.id, raws.map(r => (r.id === place.id ? edit(r) : r)), note);
    }

    async setPlaces(did: string, placeId: string, next: unknown[], note: string): Promise<void> {
        const byId = (raws: unknown[]) => new Map((raws as Record<string, unknown>[]).map(r => [String(r.id), r]));
        const [was, now] = [byId(this.sp.rawPlaces()), byId(next)];
        //  checked as hub.json's were: it throws saying why not
        this.sp.importPlaces(this.deps.config, next, did, note);
        if (this.sp === this.store) {
            this.reload();
        }
        //  (only the places it changed are put back: others may be changed since)
        const touched = [...new Set([...was.keys(), ...now.keys()])].filter(id => stableKey(was.get(id)) !== stableKey(now.get(id)));
        this.undoing.remember(did, { place: placeId, places: touched.map(id => ({ id, before: was.get(id) ?? null })) });
    }

    //  The world made again from the store's places
    //  The world made again from the store's places, and the places dug in
    //  drafts, marked as theirs. Anyone in a place that went (a draft's,
    //  discarded or undone) is put back where it was dug from
    reload(): void {
        const config = { ...this.deps.config, space: { ...this.deps.config.space, places: this.store.rawPlaces() } } as HubConfig;
        const places = placesOf(config);
        for (const d of this.deps.drafts?.all() ?? []) {
            const own = Object.keys(d.places ?? {});
            if (!own.length) {
                continue;
            }
            try {
                const raws = new DraftSpace(this.store, d).rawPlaces();
                const drafted = placesOf({ ...this.deps.config, space: { ...this.deps.config.space, places: raws } } as HubConfig);
                for (const p of drafted.filter(x => own.includes(x.id))) {
                    places.push({ ...p, entry: false, draftOf: { owner: d.owner, place: d.place } });
                }
            } catch (e) {
                this.deps.log?.(`building: ${d.owner}'s draft of ${d.place}: ${(e as Error).message}`);
            }
        }
        this.deps.world.setHubPlaces(places);
        this.deps.changed?.();
    }

    //  Whether |did| may see and go into |placeId|: anyone, unless it was
    //  dug in a draft; then its builder and those they share the draft with
    maySee(did: string | null, placeId: string): boolean {
        return this.drafts.maySee(did, placeId);
    }

    //  The place |i| takes people to, if it does and the place is there
    private leadsTo(i: Instance): Place | null {
        return 'string' === typeof i.data.takes && i.data.takes !== i.place ? (this.deps.world.place(i.data.takes) ?? null) : null;
    }

    //  The things in |placeId| that take people somewhere (world.ts, goBy):
    //  where they belong, not carried off
    waysBy(placeId: string): Way[] {
        const out: Way[] = [];
        const riding = this.wholes.riding();
        for (const raw of this.store.instances(placeId)) {
            if (!isBuilt(raw) || this.loose.get(raw.id) || riding.has(raw.id)) {
                continue;
            }
            const i = this.kits.resolve(raw);
            const to = this.leadsTo(i);
            if (to) {
                out.push({ id: `built:${i.id}`, title: String(i.data.title ?? i.data.kind), to: to.id });
            }
        }
        return out;
    }

    //  The ways out of |placeId| only |did| has: into places dug in their
    //  draft of it (or one shared with them), where their draft puts them
    ownExits(did: string, placeId: string): OwnExit[] {
        return this.drafts.ownExits(did, placeId);
    }

    //  What's built in a place that stops walking (World.blocksIn): each
    //  partition as it stands, its doorways open, and each solid thing
    blocksIn(placeId: string): Block[] {
        return this.sp
            .instances(placeId)
            .filter(isBuilt)
            .map(i => this.kits.resolve(i))
            .filter(i => 'partition' === i.data.kind || i.data.solid)
            .flatMap(i =>
                thingBlocks({
                    kind: String(i.data.kind),
                    at: i.data.at as Point,
                    facing: Number(i.data.facing ?? 0),
                    size: (i.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!,
                    openings: (i.data.openings as Opening[] | undefined) ?? [],
                    solid: i.data.solid as true | SolidPart[] | undefined,
                    heldBy: i.data.heldBy,
                }),
            );
    }

    //  ---- words

    //  "stands by the fireplace, facing the window"
    whereIn(lang: string, i: Instance, place: Place, t: (key: string, args?: Record<string, string | number>) => string): string {
        const w = this.wordsFor(i, place);
        const where = t('place.where', { rel: w.by.relation, feature: w.by.feature });
        void lang;
        return 'sign' === i.data.kind || 'light' === i.data.kind ? where : `${where}, ${this.facesIn(i, place, t, true)}`;
    }

    facesIn(i: Instance, place: Place, t: (key: string, args?: Record<string, string | number>) => string, with_ = false): string {
        const w = this.wordsFor(i, place);
        const faces = w.faces.feature ?? t(`way.${w.faces.way}`);
        return with_ ? t('place.facing', { faces }) : faces;
    }

    //  The line `look` shows for a thing
    sentence(lang: string, i: Instance, place: Place, withText = false): string {
        const t = (key: string, args?: Record<string, string | number>) => this.deps.strings.t(lang, key, args);
        //  its colour said, where it has one its name doesn't (10d)
        const name = String(i.data.title ?? i.data.kind);
        const colour = 'string' === typeof i.data.colour ? colourName(i.data.colour) : '';
        const thing = cap(withArticle(colour && !name.toLowerCase().includes(colour) ? `${colour} ${name}` : name, 'a'));
        const holes = 'partition' === i.data.kind ? openingWords(i.data as { size?: { x: number; y: number; z: number }; openings?: Opening[] }) : '';
        const line = `${thing} ${this.whereIn(lang, i, place, t)}${holes ? `, ${t('place.partition.openings', { words: holes })}` : ''}.`;
        const text = withText && i.data.text ? ` ${t('place.reads', { text: String(i.data.text) })}` : '';
        const to = withText ? this.leadsTo(i) : null;
        return line + text + (to ? ` ${t('place.takes', { place: to.title, name })}` : '');
    }
}

//  ---- reading what's typed
