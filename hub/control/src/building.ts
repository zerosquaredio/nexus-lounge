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

import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import type { BuildRights } from './build_rights.ts';
import {
    facingFrom,
    featuresOf,
    findFeature,
    Kinds,
    placeByRule,
    plainName,
    wayOf,
    whereWords,
    withArticle,
    type Feature,
    type Kind,
} from './placement.ts';
import { inside, layoutOf, point, type Layout, type Point, type Size } from './space.ts';
import { isSphere, lowOf, outlineOf, Shapes as RoomShapes, type Shape as RoomShape } from '../web/room_shape.js';
import { blocksOf, MaxOpenings, openingsOf, openingWords, type Block, type Opening } from '../web/partition.js';
import { furnitureOfSeat, furnitureSeatAt, type Furniture } from './board_places.ts';
import { DefaultHeight, DefaultPhysics, drifting, flight, type Physics } from './physics.ts';
import { Protocols } from './protocols.ts';
import type { Strings, UnitSystem } from './strings.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { BoardItems, DefaultItems, facingOf, FeatureNameRe, FillEffects, FillMoves, findGate, HandHeight, MaxInset, passable, placesOf, TextRules, ThrowMaxSpeed, turningOf, type Gate, type GateFill, type Turning, type Move, type OwnExit, type Place, type TextRule, type World } from './world.ts';
import { stepStation } from './stations.ts';
import { AwayMs, legAt, LooseThings, ReachM, resetIn, ResetTimes, type Loose, type PlayLeg } from './carrying.ts';
import type { Piece } from './physics.ts';
import type { Instance, Kit, KitData, WorldStore } from './world_store.ts';
import { afterPublish, DraftSpace, mergeDraft, withSetting, type Clash, type DraftData, type Drafts, type Space } from './drafts.ts';
import { farSide, fitGate, GateAsks, GateSize, MaxAsks, type GateAsk } from './gates.ts';
import { houseRulesOf } from './house_rules.ts';
import { parseSet } from './groups.ts';
import { OrbitGroups } from './orbits.ts';
import { globeParts, type Part } from './model_files.ts';
import type { LiveState } from './live.ts';

//  the building commands, as typed after the slash
export const Commands = [
    'build',
    'make',
    'move',
    'turn',
    'describe',
    'rename',
    'write',
    'remove',
    'feature',
    'start',
    'dynamic',
    'board',
    'features',
    'dig',
    'size',
    'tilt',
    'undig',
    'carry',
    'kit',
    'kits',
    'physics',
    'paint',
    'inflate',
    'deflate',
    'changes',
    'react',
    'flight',
    'model',
    'shape',
    'wakes',
    'heights',
    'satellites',
    'doorway',
    'window',
    'openings',
    'connect',
    'disconnect',
    'floor',
    'walls',
    'scene',
    'sky',
    'grid',
    'tint',
    'take',
    'drop',
    'sit',
    'stand',
    'tune',
    'interface',
    'files',
    'copy',
    'throw',
    'grab',
    'touch',
    'home',
    'exit',
    'gate',
    'gates',
    'builders',
    'moderators',
    'houserules',
    'agree',
    'undo',
    'history',
    'draft',
    'publish',
    'conflicts',
    'keep',
    'discard',
    'share',
    'team',
    'drafts',
] as const;

//  the commands and edits that change a place (or a draft), told to the
//  room as a run
const Changes = new Set(['make', 'move', 'turn', 'describe', 'rename', 'write', 'remove', 'feature', 'start', 'dynamic', 'board', 'size', 'dig', 'exit', 'gate', 'undo', 'set', 'keep', 'floor', 'walls', 'scene', 'sky', 'grid', 'tint', 'surface']);
//  how long a run waits for another edit before the room is told of it
export const QuietMs = 10_000;
//  the commands about drafts themselves
const DraftCommands: readonly string[] = ['draft', 'publish', 'conflicts', 'keep', 'discard', 'share', 'team', 'drafts'];
//  how near a new thing may stand to another before it's placed again
const Clear = 0.5;

//  ---- the edit API (build_building.md §8.7): part of the space protocol
//  (protocols.ts) since 1.1, its messages carrying the protocol's major as
//  every space message does

export const SpaceMajor = 1;

//  The edits the hub takes: every text command is a translation into one
export const EditOps = [
    'status',
    'features',
    'history',
    'make',
    'move',
    'set',
    'remove',
    'feature',
    'start',
    'dynamic',
    'board',
    'size',
    'dig',
    'exit',
    'gate',
    'gates',
    'builders',
    'moderators',
    'houserules',
    'agree',
    'undo',
    'draft',
    'publish',
    'conflicts',
    'keep',
    'discard',
    'share',
    'team',
    'drafts',
    'mode',
    'door',
    'facts',
    'kit',
    'kits',
    'rules',
    'take',
    'drop',
    'sit',
    'stand',
    'tune',
    'interface',
    'files',
    'copy',
    'home',
    'items',
    'throw',
    'reset',
    'use',
    'touch',
    'undig',
    'surface',
    'library',
] as const;
//  the edits anyone in the world may make, not only builders: picking
//  things up and putting them down (§10, step 10a)
//  and sitting on seats and standing up (H43 step c)
//  and a player's power and station (resource_node.md §1.2)
//  and the room's node interface, in words
const CarryOps: readonly string[] = ['take', 'drop', 'home', 'throw', 'use', 'touch', 'sit', 'stand', 'tune', 'interface', 'files', 'copy'];
//  a thing's weight when it says none (kg), how hard one throws (m/s for
//  a thing of 1 kg, less for heavier, never above the hub's cap), and
//  throws a minute
const Weight = 1;
const ArmSpeed = 15;
const ThrowsPerMinute = 20;
//  How fast one throws a thing of |kg|, at most
export const throwSpeed = (kg: number) => Math.min(ThrowMaxSpeed, ArmSpeed / Math.sqrt(Math.max(0.1, kg)));

//  What happens to a built thing (§10.10): told to whatever listens (its
//  program, in 10e); sent from 10b though nothing listens yet
export interface ThingEvent {
    thing: string;
    event: 'taken' | 'dropped' | 'thrown' | 'landed' | 'home' | 'changed' | 'used';
    //  for changed: what (colour, size) and to what
    what?: string;
    to?: unknown;
    by: string | null;
    place: string;
    at: Point;
}

//  One edit. Where a thing goes is said one of two ways: |near| a feature
//  (placed by the hub's rules, and rough) or |at| a point (exact); with
//  neither, where the builder stands (rough)
export interface EditOp {
    op: string;
    //  a thing here, by its id (i15)
    thing?: string;
    //  for sit: which of its seats, from 0 (the nearest free one where
    //  left out)
    seat?: number;
    kind?: string;
    title?: string;
    description?: string;
    text?: string;
    near?: string;
    at?: { x: number; y?: number; z: number };
    //  degrees clockwise from north, or toward a feature
    facing?: number;
    toward?: string;
    //  placed up high (a light), by the rules
    up?: boolean;
    //  the place itself, not a thing in it
    here?: boolean;
    //  a feature's or an exit's name
    name?: string;
    remove?: boolean;
    x?: number;
    z?: number;
    height?: number;
    exit?: string;
    //  a place, by its id or title
    to?: string;
    back?: string;
    //  sets of people (groups, DIDs)
    sets?: string[];
    //  for keep: mine, theirs or both
    which?: string;
    //  for mode: build mode on or off
    on?: boolean;
    //  for move: how a thing leans (step 5b), degrees forward and to its
    //  right; both 0 stands it level
    tilt?: Tilt;
    //  for facts (step 5b, H35 decision 4): a thing's size box (metres:
    //  across, up, front to back), which way its look's front is (degrees
    //  round from where the thing faces), and where one sits on it or
    //  holds it (in its own frame: x to its right, y up, z ahead)
    size?: { x: number; y: number; z: number };
    front?: number;
    seats?: Anchor[];
    holds?: Anchor[];
    //  for facts: a partition's openings, doorways and windows (in its own
    //  frame: at, metres along it from its middle; web/partition.js)
    openings?: Opening[];
    //  step 5c: for make, a kit (by name or id, k3) and one of its named
    //  sizes; for kit, the kit's name (name), and a named size (sized) to
    //  set (size) or take away (remove); for rules, what typing may do
    //  here: all, kits or exact
    kit?: string;
    sized?: string;
    rule?: string;
    //  step 10a: for facts, who may carry it and where it may go; for
    //  items, what the place lets be carried out and in, and how many
    //  things from elsewhere it holds
    carry?: Carry;
    items?: { in?: boolean; out?: boolean; max?: number };
    //  step 10b: for throw, how far up (degrees, 0 level) and how hard (0
    //  to 1), with facing; or at, the spot to land on; for facts, its
    //  physics: weight (kg), bounce (share of speed kept), drag
    pitch?: number;
    strength?: number;
    weight?: number;
    bounce?: number;
    drag?: number;
    //  step 10c, for reset: now, or its schedule: every so many hours,
    //  when empty so many minutes (remove: never)
    now?: boolean;
    every?: number;
    empty?: number;
    //  step 10d: for make, a tool's kind; for facts, its colour (a name or
    //  #rrggbb) and what play may change (colour, size: none, own or
    //  any); for use (a tool held, on |thing|), the colour to paint, and
    //  whether to grow (or shrink)
    tool?: string;
    colour?: string;
    changes?: { colour?: CarryBy; size?: CarryBy };
    grow?: boolean;
    //  step 10e, for facts: its reactions (the whole list; empty, none),
    //  and how it flies: lift (0 to 0.95), drift (0 to 3 m/s)
    reacts?: Reaction[];
    lift?: number;
    drift?: number;
    //  for exit: a way out's new name, the door kept where it stands
    rename?: string;
    //  looks step c, for facts: a look from the library by name (empty,
    //  none) and variant (its default without one); a built-in shape
    look?: string;
    variant?: number;
    shape?: string;
    //  node interfaces (resource_node.md §1.2): the node driving it (hub, or
    //  none); a node terminal's nodes (all, or a list; empty, none)
    node?: string;
    terminal?: 'all' | string[];
    //  for facts: makes it a player of the room's stations (radio, or none);
    //  for tune: one step through them (1 next, -1 previous), and on or off
    player?: string;
    step?: number;
    //  for copy: a file shared with one, by its path, name or hash
    file?: string;
    //  for facts: what its screen shows (rain, or none), where its model
    //  has one
    screen?: string;
    //  for facts: the game it holds (chess in 3D, H49): a board's
    //  chessboard object by its id, drawn on its top at its size, played
    //  by those standing by it (or none)
    game?: string;
    //  for facts: the globe it is (H50): the views draw it as that body,
    //  turning with the real time and lit by the real sun; none for none
    globe?: string;
    //  for facts: how a globe draws its satellites' heights (the owner's,
    //  2026-12-22): true, or raised so low orbits show; its builders set
    //  it for everyone, and each viewer may draw it their own way
    heights?: string;
    //  for facts: which of the hub's satellite groups a globe shows (H50
    //  step 3): stations, gps, weather, geo, starlink, separated by spaces
    //  or commas; all (the default) or none
    satellites?: string;
    //  for facts: the game a seat is a player's place at (the owner's,
    //  2026-12-21): sitting in it before the game starts takes that side's
    //  seat (its program's sit), standing up gives it back; a game's object
    //  id (or none), and the side (playsAs: white, black, ...)
    plays?: string;
    playsAs?: string;
    //  for facts: when a thing that wakes (its model has wake, awake and
    //  sleep clips) wakes: near (as someone comes near) or
    //  room (while anyone is in the room)
    wakes?: string;
    //  for surface: the floor, the walls or the scene, the place's own
    //  model in place of both (with look and variant), or
    //  the sky (with colour: a name or #rrggbb, empty or none for none),
    //  or the grid or the walls' tint (with colour: on or off); for
    //  library: the names suiting a floor, a wall or a kind (with name:
    //  one name's variants)
    surface?: string;
    suits?: string;
    //  for gate (gates.ts): made to another place (to), or one here
    //  changed: its spot (at, the nearest wall to it), width and height,
    //  whether it's seen and gone through; and this side's look: a frame
    //  (look and variant, none), how far back it's set (inset, metres), and
    //  what fills the opening: fill (usual, none, plain, an effect, or a
    //  library picture with its variant), colour, opacity (0 to 100) and
    //  how a picture moves
    //  for gates: those waiting; which: accept or refuse one (thing, g3)
    width?: number;
    see?: boolean;
    pass?: boolean;
    inset?: number;
    round?: boolean;
    fill?: string;
    opacity?: number;
    moves?: string;
}

//  A gate waiting for a yes, as its asker and those who may say it see it
export interface AskInfo {
    id: string;
    who: string;
    from: string;
    to: string;
    title: string;
    //  one's own, to take back; else one's to accept or refuse
    mine?: true;
}

//  Who may carry a thing (none, its place's builders, anyone in the
//  world) and where it may go: its home place, the hub's own places,
//  anywhere that takes it, or the places named (§10.1, §10.3)
export type CarryBy = 'none' | 'own' | 'any';
export const CarryWho: readonly CarryBy[] = ['none', 'own', 'any'];
export interface Carry {
    by: CarryBy;
    leaves: 'home' | 'hub' | 'any' | string[];
}

export interface Tilt {
    forward: number;
    side: number;
}

export interface Anchor {
    at: { x: number; y: number; z: number };
    facing?: number;
    //  a seat's: how far one sitting there may turn from its facing
    //  (world.ts Turning; 45 degrees either way when not given)
    turning?: Turning;
}

//  a thing's size box when none is set, by kind (what the views draw)
export const KindSizes: Record<string, { x: number; y: number; z: number }> = {
    decoration: { x: 0.6, y: 0.8, z: 0.6 },
    sign: { x: 0.8, y: 0.5, z: 0.05 },
    seat: { x: 0.5, y: 0.95, z: 0.5 },
    light: { x: 0.3, y: 1.6, z: 0.3 },
    tool: { x: 0.15, y: 0.2, z: 0.4 },
    //  a wall within a place (web/partition.js): long, up to the ceiling
    //  of most rooms, a hand thick
    partition: { x: 3, y: 2.6, z: 0.15 },
};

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
        if ('string' === typeof op.thing && !/^i\d+$/.test(op.thing)) {
            op.thing = building.thingNamed(at, op.thing) ?? op.thing;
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

//  The tools that need no code: a paint gun (a thing's colour), an
//  inflator (its size), a grabber (holding a thing from afar, and
//  launching it)
//  (trace: the tracer, which shows a thing's connections in one's own view,
//  build_building.md; nothing it does reaches the hub)
export const Tools = ['paint', 'inflate', 'grab', 'trace'] as const;
export type Tool = (typeof Tools)[number];
const ToolTitles: Record<Tool, string> = { paint: 'paint gun', inflate: 'inflator', grab: 'grabber', trace: 'tracer' };
//  how far a tool reaches, a grabber holds out in front, and how much
//  harder it launches; an inflator's step, and the sizes play may give
const ToolReach = 12;
export const GrabAhead = 2;
const GrabBoost = 1.5;
const InflateStep = 1.25;
const MinScale = 0.25;
const MaxScale = 4;
//  ---- reactions without code (step 10e, §10.10): when something happens
//  to a thing, what it does; the vocabulary visual scripts grow from
export const ReactWhen = ['thrown', 'landed', 'taken', 'dropped', 'used', 'painted'] as const;
export const ReactDo = ['colour', 'glow', 'grow', 'shrink', 'say'] as const;
export interface Reaction {
    on: (typeof ReactWhen)[number];
    do: (typeof ReactDo)[number];
    value?: string;
}
export const MaxReactions = 8;
//  the nodes a thing may be driven by or a node terminal open
//  (resource_node.md §1.2): the hub's alone, until a node can grant a
//  room's things to its own
export const NodeIds = /^hub$/;
//  what a built thing's screen may show (the views draw it)
//  (node: the screen a node offers in its room, as the zone says)
export const Screens = ['rain', 'node'] as const;
//  what a built thing may be a globe of (H50): the views draw it
export const Globes = ['earth'] as const;
//  a game a thing may hold: a board's object, by its id
export const GameIds = /^object:did:[a-z0-9]+:[A-Za-z0-9._:%-]{1,200}\/[A-Za-z0-9._:~-]{1,512}$/;
//  a side of a game a seat may be a player's place for (white, black...)
export const Sides = /^[a-z][a-z0-9-]{0,15}$/;
//  A seat's game and side, where it's a player's place at one
export function playsOf(data: Record<string, unknown>): { game: string; side: string } | null {
    const p = data.plays as { game?: unknown; side?: unknown } | undefined;
    return p && 'string' === typeof p.game && 'string' === typeof p.side && GameIds.test(p.game) && Sides.test(p.side) ? { game: p.game, side: p.side } : null;
}
//  when a thing that wakes wakes (model_wake.js): as someone comes near,
//  or while anyone is in the room
export const Wakes = ['near', 'room'] as const;
//  When |data|'s thing wakes where its builder hasn't said: while anyone
//  is in the room for one that streams or runs code (a radio, a node's
//  screen, a thing a node drives), as it works only then; else as someone
//  comes near
export function wakesOf(data: Record<string, unknown>): (typeof Wakes)[number] {
    if ((Wakes as readonly unknown[]).includes(data.wakes)) {
        return data.wakes as (typeof Wakes)[number];
    }
    return 'radio' === data.player || 'node' === data.screen || 'string' === typeof data.node ? 'room' : 'near';
}
//  how many radios may play at once in a place that doesn't say
export const DefaultPlayers = 2;

//  A box of |model|'s proportions |height| tall, within a place's widest
//  and its height (smaller all round where it wouldn't fit)
export function proportioned(model: { x: number; y: number; z: number }, height: number, widest: number, top: number): { x: number; y: number; z: number } {
    let k = height / model.y;
    k = Math.min(k, widest / model.x, widest / model.z, top / model.y);
    const cm = (n: number) => Math.round(Math.max(0.01, n) * 100) / 100;
    return { x: cm(model.x * k), y: cm(model.y * k), z: cm(model.z * k) };
}
//  the built-in shapes a thing may take where the library has nothing
//  (looks step c): drawn in its colour, fitted to its size
export const Shapes = ['ball', 'box', 'cylinder', 'rod', 'cone', 'dart'] as const;
//  a library variant as building sees it
export interface LibraryPick {
    name: string;
    n: number;
    words: string;
    suits: string[];
    //  a model's own size (model_bounds.ts), for its thing's proportions
    size?: { x: number; y: number; z: number };
}
//  the library as the build panel shows it
export interface LibraryEntry {
    name: string;
    about: string;
    suits: string[];
    //  models (for things) or pictures (for floors and walls)
    kind: 'model' | 'picture';
    default: number;
    //  mine: the builder's own upload, waiting for a curator
    variants: { n: number; words: string; mine?: boolean }[];
}
//  A builder's room to upload their own looks (decision 5): whether each
//  waits for a curator, and their quota and what they've used, in bytes
export interface UploadRoom {
    review: boolean;
    quota: number;
    used: number;
}
const MaxSaid = 140;
const ReactionsPerMinute = 30;
//  how near one must be to use a thing by hand
const TouchReach = 3;
//  A reaction as sent, checked: the reaction, or null
export function reactionOf(v: unknown): Reaction | null {
    const r = v as Record<string, unknown> | null;
    if (!r || 'object' !== typeof r || !ReactWhen.includes(r.on as never) || !ReactDo.includes(r.do as never)) {
        return null;
    }
    const value = r.value;
    if (undefined !== value && ('string' !== typeof value || value.length > MaxSaid)) {
        return null;
    }
    const ok =
        'colour' === r.do
            ? 'string' === typeof value && (['random', 'next'].includes(value) || !!colourOf(value))
            : 'glow' === r.do
              ? 'string' === typeof value && ['on', 'off', 'toggle'].includes(value)
              : 'say' === r.do
                ? 'string' === typeof value && !!value.trim()
                : true;
    return ok ? { on: r.on as Reaction['on'], do: r.do as Reaction['do'], ...(undefined !== value && 'grow' !== r.do && 'shrink' !== r.do ? { value: (value as string).trim() } : {}) } : null;
}

//  The colours one paints with, by name
export const Colours: Record<string, string> = {
    red: '#d33b3b',
    orange: '#e8892c',
    yellow: '#e9d04a',
    green: '#4caf50',
    teal: '#26a69a',
    blue: '#3b7dd8',
    purple: '#8e5bd0',
    pink: '#e06aa8',
    brown: '#8d6e4f',
    black: '#222222',
    grey: '#8a8a8a',
    white: '#f2f2f2',
};
//  A colour as said or sent: a name, or #rrggbb; null if not one
export function colourOf(text: string): string | null {
    const s = text.trim().toLowerCase().replace(/^gray$/, 'grey');
    return Colours[s] ?? (/^#[0-9a-f]{6}$/.test(s) ? s : null);
}
//  The name of the colour nearest |hex|
export function colourName(hex: string): string {
    const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const [r, g, b] = rgb(hex);
    let best = 'grey';
    let far = Infinity;
    for (const [name, c] of Object.entries(Colours)) {
        const [x, y, z] = rgb(c);
        const d = (r! - x!) ** 2 + (g! - y!) ** 2 + (b! - z!) ** 2;
        if (d < far) {
            far = d;
            best = name;
        }
    }
    return best;
}
//  sizes kept between these (metres), and so many seats and holds
export const MinThing = 0.02;
export const MaxAnchors = 8;
//  kits (step 5c): so many each builder makes, on the hub, and named sizes
//  a kit has
export const MaxKitsEach = 50;
export const MaxKits = 500;
export const MaxKitSizes = 8;
const SizeNameRe = /^[a-z][a-z0-9-]{0,23}$/;
//  what an instance of a kit says to have none of what its kit has
const Neutral: Record<string, unknown> = { description: '', text: '', front: 0, tilt: { forward: 0, side: 0 }, seats: [], holds: [], openings: [], carry: { by: 'none', leaves: 'home' }, changes: {}, reacts: [] };
const isBuilt = (i: Instance) => i.type.startsWith('kind:') || i.type.startsWith('kit:');

//  A kit as views are told of it (space.building's kits)
export interface KitInfo {
    id: string;
    name: string;
    title: string;
    kind: string;
    sizes?: string[];
    draft?: boolean;
}

//  What an edit did: |ok| or refused, |code| the reason (a string key,
//  stable), |said| the sentence in the builder's language, and the ids of
//  what it made
export interface EditReply {
    ok: boolean;
    code: string;
    said: string;
    ids?: string[];
    //  to status: where this builder's edits would go here (the map's Build
    //  button, decision 2): live, into a draft, or nowhere for now (full,
    //  and why); none where they can't build at all
    build?: { mode: 'live' | 'draft' | 'full'; why?: string };
    //  to conflicts: each clash, named as keep takes it, both sides in words
    clashes?: { name: string; thing: boolean; mine: string; theirs: string }[];
    //  to kits: the kits one may make here
    kits?: KitInfo[];
    //  to gates: those waiting for one's yes, or one's own
    asks?: AskInfo[];
}

//  the codes that mean done (or answered); every other one refuses
//  The satellite groups by the words builders use (/satellites), to
//  CelesTrak's names (orbits.ts OrbitGroups)
const SatelliteWords: Record<string, string> = { stations: 'stations', gps: 'gps-ops', weather: 'weather', geo: 'geo', starlink: 'starlink' };

const Done = new Set([
    'build.gate.made',
    'build.gate.made.small',
    'build.gate.asked',
    'build.gate.moved',
    'build.gate.changed',
    'build.gate.removed',
    'build.gates',
    'build.gates.none',
    'build.gates.accepted',
    'build.gates.accepted.small',
    'build.gates.refused',
    'build.gates.withdrawn',
    'build.facts.openings',
    'build.facts.openings.none',
    'build.status.owner',
    'build.status.builder',
    'build.status.not',
    'build.features',
    'build.history',
    'build.history.none',
    'build.made',
    'build.moved',
    'build.turned',
    'build.described',
    'build.renamed',
    'build.written',
    'build.removed',
    'build.feature.gone',
    'build.start.set',
    'build.start.none',
    'build.dynamic.on',
    'build.dynamic.off',
    'build.board.fixed',
    'build.board.loose',
    'build.feature.named',
    'build.door.moved',
    'build.sized',
    'build.shaped.rectangle',
    'build.shaped.octagon',
    'build.shaped.round',
    'build.shaped.round8',
    'build.shaped.sphere',
    'build.shaped.sphere8',
    'build.tilted',
    'build.level',
    'build.facts',
    'build.facts.size',
    'build.facts.front',
    'build.facts.seats',
    'build.facts.holds',
    'build.kit.made',
    'build.kit.updated',
    'build.kit.sized',
    'build.kit.unsized',
    'build.kit.removed',
    'build.kit.about',
    'build.kits',
    'build.kits.none',
    'build.rules',
    'build.rules.set',
    'build.items',
    'build.items.set',
    'build.facts.carry',
    'carry.taken',
    'carry.going',
    'sit.sat',
    'sit.going',
    'sit.stood',
    'tune.on',
    'tune.off',
    'interface.shown',
    'files.shown',
    'terminal.shown',
    'copy.sent',
    'carry.dropped',
    'carry.home',
    'carry.thrown',
    'build.facts.physics',
    'build.renamed.place',
    'build.facts.look',
    'build.floor.set',
    'build.walls.set',
    'build.scene.set',
    'build.floor.none',
    'build.walls.none',
    'build.scene.none',
    'build.sky.set',
    'build.sky.none',
    'build.grid.on',
    'build.grid.off',
    'build.tint.on',
    'build.tint.off',
    'build.library.names',
    'build.library.variants',
    'build.facts.shape',
    'build.facts.wakes.near',
    'build.facts.wakes.room',
    'build.exit.renamed',
    'build.undug',
    'build.reset',
    'build.reset.done',
    'build.reset.set',
    'build.facts.colour',
    'build.facts.changes',
    'tool.painted',
    'tool.grown',
    'tool.shrunk',
    'tool.grabbed',
    'build.facts.reacts',
    'build.facts.flight',
    'react.used',
    'react.heights.raised',
    'react.heights.true',
    'build.dug',
    'build.exit.added',
    'build.exit.removed',
    'build.builders',
    'build.moderators',
    'build.undone',
    'build.mode',
    'build.mode.off',
    'draft.list',
    'draft.list.none',
    'draft.status',
    'draft.status.team',
    'draft.started',
    'draft.discarded',
    'draft.team',
    'draft.shared',
    'draft.conflicts',
    'draft.conflicts.none',
    'draft.keep.mine',
    'draft.keep.theirs',
    'draft.keep.both',
    'draft.publish.same',
    'draft.published',
    'draft.published.some',
]);

type T = (key: string, args?: Record<string, string | number>) => string;
type Input = { line: string } | { op: EditOp };

const said = (code: string, text: string, ids?: string[]): EditReply => ({ ok: Done.has(code), code, said: text, ...(ids?.length ? { ids } : {}) });
const replier =
    (t: T) =>
    (key: string, args?: Record<string, string | number>, ids?: string[]): EditReply =>
        said(key, t(key, args), ids);
const isReply = (x: unknown): x is EditReply => !!x && 'object' === typeof x && 'code' in x;
const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;
//  a lean, whole degrees between -180 and 180
const lean = (deg: number) => {
    const d = norm(deg);
    return d > 180 ? d - 360 : d;
};
const cm = (n: number) => Math.round(n * 100) / 100;

//  |at| on the nearest wall of a place |size| across, inside it; |along|:
//  on the wall |now| is on, only sliding along it
function onWall(size: Size, now: Point | { x: number; z: number }, at: { x: number; z: number }, along: boolean): Point {
    const o = outlineOf(size);
    const wall = o.nearest(along ? now : at).wall;
    const s = o.spot(wall, o.nearest(at, wall).at);
    return inside(size, point(s.x, s.z));
}

//  An edit as sent, checked field by field: the edit, or what's wrong
//  ("op:NAME" for an op the hub doesn't know, "version", or the field)
export function checkOp(raw: unknown): EditOp | string {
    if (!raw || 'object' !== typeof raw || Array.isArray(raw)) {
        return 'op';
    }
    const m = raw as Record<string, unknown>;
    if (undefined !== m.version && SpaceMajor !== m.version) {
        return 'version';
    }
    if ('string' !== typeof m.op) {
        return 'op';
    }
    if (!(EditOps as readonly string[]).includes(m.op)) {
        return `op:${m.op.slice(0, 32)}`;
    }
    const op: EditOp = { op: m.op };
    const strings: [keyof EditOp, number][] = [
        ['thing', 40],
        ['kind', 32],
        ['title', 200],
        ['description', 2000],
        ['text', 2000],
        ['near', 100],
        ['toward', 100],
        ['name', 60],
        ['exit', 24],
        ['to', 100],
        ['back', 24],
        ['which', 8],
        ['kit', 60],
        ['sized', 24],
        ['rule', 8],
        ['tool', 16],
        ['colour', 24],
        ['rename', 24],
        ['look', 40],
        ['shape', 16],
        ['node', 40],
        ['player', 16],
        ['screen', 16],
        ['game', 760],
        ['globe', 16],
        ['plays', 760],
        ['playsAs', 16],
        ['wakes', 8],
        ['heights', 8],
        ['satellites', 80],
        ['file', 600],
        ['surface', 8],
        ['suits', 16],
        ['fill', 40],
        ['moves', 8],
    ];
    for (const [k, max] of strings) {
        const v = m[k];
        if (undefined === v) {
            continue;
        }
        if ('string' !== typeof v || v.length > max) {
            return k;
        }
        (op as unknown as Record<string, unknown>)[k] = v;
    }
    for (const k of ['facing', 'x', 'z', 'height', 'front', 'pitch', 'strength', 'weight', 'bounce', 'drag', 'every', 'empty', 'lift', 'drift', 'variant', 'seat', 'step', 'width', 'inset', 'opacity'] as const) {
        const v = m[k];
        if (undefined === v) {
            continue;
        }
        if ('number' !== typeof v || !Number.isFinite(v) || Math.abs(v) > 10_000) {
            return k;
        }
        op[k] = v;
    }
    for (const k of ['up', 'here', 'remove', 'on', 'now', 'grow', 'see', 'pass', 'round'] as const) {
        const v = m[k];
        if (undefined === v) {
            continue;
        }
        if ('boolean' !== typeof v) {
            return k;
        }
        op[k] = v;
    }
    if (undefined !== m.terminal) {
        const v = m.terminal;
        if ('all' !== v && (!Array.isArray(v) || v.length > 16 || v.some(n => 'string' !== typeof n || n.length > 40))) {
            return 'terminal';
        }
        op.terminal = v as 'all' | string[];
    }
    if (undefined !== m.at) {
        const a = m.at as Record<string, unknown> | null;
        const num = (v: unknown) => 'number' === typeof v && Number.isFinite(v) && Math.abs(v) <= 10_000;
        if (!a || 'object' !== typeof a || !num(a.x) || !num(a.z) || (undefined !== a.y && !num(a.y))) {
            return 'at';
        }
        op.at = { x: a.x as number, z: a.z as number, ...(undefined !== a.y ? { y: a.y as number } : {}) };
    }
    const num = (v: unknown, max = 10_000) => 'number' === typeof v && Number.isFinite(v) && Math.abs(v) <= max;
    if (undefined !== m.tilt) {
        const a = m.tilt as Record<string, unknown> | null;
        if (!a || 'object' !== typeof a || !num(a.forward, 1000) || !num(a.side, 1000)) {
            return 'tilt';
        }
        op.tilt = { forward: a.forward as number, side: a.side as number };
    }
    if (undefined !== m.size) {
        const a = m.size as Record<string, unknown> | null;
        if (!a || 'object' !== typeof a || !num(a.x, 1000) || !num(a.y, 1000) || !num(a.z, 1000) || [a.x, a.y, a.z].some(v => (v as number) <= 0)) {
            return 'size';
        }
        op.size = { x: a.x as number, y: a.y as number, z: a.z as number };
    }
    for (const k of ['seats', 'holds'] as const) {
        const v = m[k];
        if (undefined === v) {
            continue;
        }
        if (!Array.isArray(v) || v.length > MaxAnchors) {
            return k;
        }
        const list: Anchor[] = [];
        for (const one of v as unknown[]) {
            const a = one as Record<string, unknown> | null;
            const at = a && 'object' === typeof a ? (a.at as Record<string, unknown> | null) : null;
            const turning = a && undefined !== a.turning && 'seats' === k ? turningOf(a.turning) : undefined;
            if (!at || 'object' !== typeof at || !num(at.x, 1000) || !num(at.y, 1000) || !num(at.z, 1000) || (undefined !== a!.facing && !num(a!.facing, 1000)) || null === turning || (undefined !== a!.turning && 'seats' !== k)) {
                return k;
            }
            list.push({ at: { x: at.x as number, y: at.y as number, z: at.z as number }, ...(undefined !== a!.facing ? { facing: a!.facing as number } : {}), ...(turning ? { turning } : {}) });
        }
        op[k] = list;
    }
    if (undefined !== m.openings) {
        const v = m.openings;
        if (!Array.isArray(v) || v.length > MaxOpenings) {
            return 'openings';
        }
        const list: Opening[] = [];
        for (const one of v as unknown[]) {
            const o = one as Record<string, unknown> | null;
            if (!o || 'object' !== typeof o || !num(o.at, 1000) || !num(o.width, 1000) || !num(o.height, 1000) || (undefined !== o.sill && !num(o.sill, 1000))) {
                return 'openings';
            }
            list.push({ at: o.at as number, width: o.width as number, height: o.height as number, sill: undefined === o.sill ? 0 : (o.sill as number) });
        }
        op.openings = list;
    }
    if (undefined !== m.sets) {
        if (!Array.isArray(m.sets) || m.sets.length > 50 || m.sets.some(s => 'string' !== typeof s || !s || s.length > 300)) {
            return 'sets';
        }
        op.sets = [...(m.sets as string[])];
    }
    if (undefined !== m.carry) {
        const c = m.carry as Record<string, unknown> | null;
        const leaves = c?.leaves;
        const placeList = Array.isArray(leaves) && leaves.length <= 20 && leaves.every(x => 'string' === typeof x && x.length <= 40);
        if (!c || 'object' !== typeof c || !CarryWho.includes(c.by as CarryBy) || !(undefined === leaves || ['home', 'hub', 'any'].includes(leaves as string) || placeList)) {
            return 'carry';
        }
        op.carry = { by: c.by as CarryBy, leaves: (leaves ?? 'home') as Carry['leaves'] };
    }
    if (undefined !== m.reacts) {
        if (!Array.isArray(m.reacts) || m.reacts.length > MaxReactions) {
            return 'reacts';
        }
        const list: Reaction[] = [];
        for (const x of m.reacts as unknown[]) {
            const r = reactionOf(x);
            if (!r) {
                return 'reacts';
            }
            list.push(r);
        }
        op.reacts = list;
    }
    if (undefined !== m.changes) {
        const c = m.changes as Record<string, unknown> | null;
        if (!c || 'object' !== typeof c || Array.isArray(c) || Object.entries(c).some(([k, v]) => !['colour', 'size'].includes(k) || !CarryWho.includes(v as CarryBy))) {
            return 'changes';
        }
        op.changes = { ...(c.colour ? { colour: c.colour as CarryBy } : {}), ...(c.size ? { size: c.size as CarryBy } : {}) };
    }
    if (undefined !== m.items) {
        const c = m.items as Record<string, unknown> | null;
        if (
            !c ||
            'object' !== typeof c ||
            (undefined !== c.in && 'boolean' !== typeof c.in) ||
            (undefined !== c.out && 'boolean' !== typeof c.out) ||
            (undefined !== c.max && !(Number.isInteger(c.max) && (c.max as number) >= 0 && (c.max as number) <= 50))
        ) {
            return 'items';
        }
        op.items = { ...(undefined !== c.in ? { in: c.in as boolean } : {}), ...(undefined !== c.out ? { out: c.out as boolean } : {}), ...(undefined !== c.max ? { max: c.max as number } : {}) };
    }
    return op;
}

export const MaxTitle = 60;
export const MaxDescription = 1000;
export const MaxSignText = 280;
//  edits a builder can take back, newest last
const UndoDepth = 20;

//  A thing builders make, as the live model shows it
export interface BuiltEntity {
    id: string;
    type: 'built';
    zone: string;
    kind: Kind;
    title: string;
    description?: string;
    text?: string;
    at: Point;
    facing: number;
    rough?: boolean;
    //  its facts and lean, where set (step 5b): see EditOp
    size?: { x: number; y: number; z: number };
    front?: number;
    tilt?: Tilt;
    seats?: Anchor[];
    holds?: Anchor[];
    //  a partition's doorways and windows (web/partition.js)
    openings?: Opening[];
    //  the kit it follows, by name, and its named size (step 5c)
    kit?: string;
    sized?: string;
    //  step 10a: who may carry it and where it may go, where carrying is
    //  allowed; away from home (lying elsewhere, or held: by whom, a
    //  person's id), and its home place's zone
    carry?: Carry;
    away?: boolean;
    heldBy?: string;
    home?: string;
    //  in the air (10b): its flight's pieces in this place since |since|,
    //  drawn as the hub's thrown things are; and its own physics, where
    //  views need it to draw the flight (a glide's slowing)
    flight?: Piece[];
    since?: string;
    physics?: { damping?: number; g?: number };
    //  step 10d: its colour (#rrggbb), what play may change of it, for a
    //  tool which; what play changed (its colour, its size times scale);
    //  held out by a grabber
    colour?: string;
    changes?: { colour?: CarryBy; size?: CarryBy };
    tool?: string;
    play?: { colour?: string; scale?: number; glow?: boolean; heights?: 'true' | 'raised' };
    grabbed?: boolean;
    //  the look it wears (looks' LookRef): the hub's for its kind, for now
    model?: unknown;
    //  step 10e: its reactions, and how it flies
    reacts?: Reaction[];
    lift?: number;
    drift?: number;
    //  looks step c: its own look from the library, or a built-in shape
    look?: { name: string; n: number };
    shape?: string;
    //  the node driving it, and a node terminal's nodes (resource_node.md §1.2)
    node?: string;
    terminal?: 'all' | string[];
    //  a player of the room's stations (radio): whether it's on, and the
    //  station it's tuned to (<node>/<name>), as play set them
    player?: 'radio';
    //  what its model's screen shows (the view draws it: space_screens.js)
    screen?: 'rain' | 'node';
    //  the game it holds: a board's chessboard, by its object id (H49)
    game?: string;
    //  the globe it is (H50), and the satellites' orbits it shows, where
    //  the hub follows them (step 2): when fetched, and how many
    globe?: string;
    orbits?: { at: string; count: number };
    //  the Earth's pictures from EPIC it lays on its day side, where connected
    //  to a source of them: when the newest was taken, and how many
    epic?: { at: string; count: number };
    //  its satellites drawn at raised heights, as its builders set (else true)
    heights?: 'raised';
    //  the satellite groups it shows, as its builders chose (else all the
    //  hub follows; none for none)
    satellites?: string[];
    //  the files it's made of (a globe's: model_files.ts globeParts)
    files?: Part[];
    //  a seat that's a player's place at a game, and the side
    plays?: { game: string; side: string };
    //  a thing that wakes: while anyone is in the room, not as someone
    //  comes near (wakesOf: its builder's say, else by what it does)
    wakes?: 'room';
    on?: boolean;
    tuned?: string;
    //  when its station began playing, for a station of a node's own tracks
    //  (which track, how far in, worked out from it, the same for everyone)
    playingSince?: string;
    weight?: number;
    bounce?: number;
    drag?: number;
    //  in a draft, seen only by its builder and those they shared it with
    draft?: boolean;
    //  where it is, in words, for the text views
    said: string;
}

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
    //  the kits they may make here (step 5c), for the palette
    kits?: KitInfo[];
    //  the library of named looks (looks step c), for the panel's Look
    library?: LibraryEntry[];
    //  what they may upload (decision 5), where uploads are on
    uploads?: UploadRoom;
    //  the gates waiting for their yes, and their own waiting for another's
    asks?: AskInfo[];
}

interface Undo {
    place: string;
    //  the versions of the places it touched, just after it
    versions: Record<string, number>;
    //  what to put back: the hub's places as they were, or a thing; and a
    //  kit as it was (none: one made by it, taken away)
    places?: unknown[];
    thing?: { before: Instance | null; id: string };
    kit?: { before: Kit | null; id: string };
}

export class Building {
    deps: BuildingDeps;
    now: () => number;
    private edits = new Map<string, number[]>();
    private last = new Map<string, string>();
    //  each player's power and station, by its instance (resource_node.md
    //  §1.2): play, not building, so kept only while the hub runs
    private tunes = new Map<string, { on: boolean; tuned?: string; since?: number }>();
    private undos = new Map<string, Undo[]>();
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
    private within = new AsyncLocalStorage<Space>();
    private get sp(): Space {
        return this.within.getStore() ?? this.store;
    }

    //  built things away from home (§10): where each lies, or who holds it
    loose: LooseThings;
    //  what happens to built things, for whatever listens (§10.10)
    private thingListeners: ((e: ThingEvent) => void)[] = [];
    //  each person's throws in the last minute
    private throws = new Map<string, number[]>();
    //  resets (§10.4): when each place was last reset; since when each
    //  has been empty, and whether it was reset since
    resets: ResetTimes;
    private emptySince = new Map<string, number>();
    private resetWhileEmpty = new Set<string>();

    onThing(listener: (e: ThingEvent) => void): void {
        this.thingListeners.push(listener);
    }

    private event(e: ThingEvent): void {
        for (const l of this.thingListeners) {
            try {
                l(e);
            } catch (err) {
                this.deps.log?.(`building: ${e.event} of ${e.thing}: ${(err as Error).message}`);
            }
        }
        try {
            this.react(e);
        } catch (err) {
            this.deps.log?.(`building: reacting to ${e.event} of ${e.thing}: ${(err as Error).message}`);
        }
    }

    //  each thing's reactions in the last minute
    private reactedAt = new Map<string, number[]>();

    //  A thing's reactions to what happened to it (§10.10, 10e): its own
    //  play changed (colour, glow, size), or a line said in its place.
    //  What reactions do doesn't set off more, and a thing reacts at most
    //  so often
    private react(e: ThingEvent): void {
        if ('react' === e.by) {
            return;
        }
        const on = 'changed' === e.event ? ('colour' === e.what ? 'painted' : null) : e.event;
        const raw = on ? this.store.byId(e.thing) : null;
        if (!on || !raw) {
            return;
        }
        const i = this.resolve(raw);
        const list = ((i.data.reacts as Reaction[] | undefined) ?? []).filter(x => x.on === on);
        //  a light switches on and off when used, with no reactions said
        if ('used' === on && !list.length && 'light' === i.data.kind) {
            list.push({ on: 'used', do: 'glow', value: 'toggle' });
        }
        if (!list.length) {
            return;
        }
        const minute = this.now() - 60_000;
        const times = (this.reactedAt.get(i.id) ?? []).filter(x => x > minute);
        if (times.length >= ReactionsPerMinute) {
            return;
        }
        times.push(this.now());
        this.reactedAt.set(i.id, times);
        const place = this.deps.world.place(this.loose.get(i.id)?.place ?? raw.place);
        for (const x of list) {
            const now = this.loose.get(i.id)?.play?.attrs ?? {};
            if ('colour' === x.do) {
                const names = Object.keys(Colours);
                const was = String(now.colour ?? i.data.colour ?? '');
                const at = names.findIndex(n => Colours[n] === was);
                const c =
                    'random' === x.value
                        ? Colours[names.filter(n => Colours[n] !== was)[Math.floor(Math.random() * (names.length - 1))]!]!
                        : 'next' === x.value
                          ? Colours[names[(at + 1) % names.length]!]!
                          : colourOf(x.value ?? '');
                if (c) {
                    this.imposeOn('react', i, { colour: c });
                }
            } else if ('glow' === x.do) {
                const lit = 'boolean' === typeof now.glow ? now.glow : 'light' === i.data.kind;
                const glow = 'on' === x.value ? true : 'off' === x.value ? false : !lit;
                this.imposeOn('react', i, { glow });
            } else if ('grow' === x.do || 'shrink' === x.do) {
                const scale = place ? this.scaleStep(i, place, 'grow' === x.do) : null;
                if (null !== scale) {
                    this.imposeOn('react', i, { scale: 1 === scale ? undefined : scale });
                }
            } else if ('say' === x.do && place) {
                const theT = cap(withArticle(title(i), 'the'));
                this.tellRoom('', place.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'react.said', { thing: theT, text: x.value ?? '' }));
            }
        }
    }

    //  Thing |i| a step bigger or smaller in play, within the hub's limits
    //  and the room; null if it can go no further
    private scaleStep(i: Instance, place: Place, grow: boolean): number | null {
        const was = Number(this.loose.get(i.id)?.play?.attrs?.scale ?? 1);
        const box = (i.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
        const top = place.height ?? DefaultHeight;
        const most = Math.min(MaxScale, Math.max(place.size.x, place.size.z) / Math.max(box.x, box.z), top / box.y);
        const scale = Math.round(Math.min(most, Math.max(MinScale, was * (grow ? InflateStep : 1 / InflateStep))) * 100) / 100;
        return Math.abs(scale - was) < 0.005 ? null : scale;
    }

    constructor(deps: BuildingDeps) {
        this.deps = deps;
        this.now = deps.now ?? Date.now;
        this.loose = new LooseThings(deps.store.db);
        this.resets = new ResetTimes(deps.store.db);
        //  its partitions stop walking (web/partition.js)
        deps.world.blocksIn = place => this.blocksIn(place);
        deps.world.madeIn = place =>
            this.store
                .instances(place)
                .filter(i => isBuilt(i) && !i.data.heldBy)
                .flatMap(i => {
                    const at = this.pointOf(i.id);
                    const size = (this.resolve(i).data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
                    return at ? [{ at, r: Math.hypot(size.x, size.z) / 2 }] : [];
                });
        //  what someone holds goes with them, where it may (step 10a)
        deps.world.onMove?.(m => {
            try {
                this.carried(m);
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
        if (!root || real.owner || (real.draftOf && this.draftFor(did, root.id)?.owner !== real.draftOf.owner)) {
            return none;
        }
        const found = this.draftFor(did, root.id);
        if (found) {
            const clashes = mergeDraft(this.store, found.data).clashes.length;
            const more = { ...(clashes ? { clashes } : {}), shared: [...found.data.shared], mayPublish: this.deps.rights.mayBuild({ did }, root.id), ...this.kitsField(did), ...this.libraryField(did), ...this.asksField(did) };
            return found.owner === did
                ? { on: true, mode: 'draft', place, drafting: true, ...more, said: t('build.mode.draft', { place: root.title }) }
                : { on: true, mode: 'draft', place, drafting: true, lead: found.owner, ...more, said: t('build.mode.team', { place: root.title, lead: this.nameOf(found.owner) }) };
        }
        if (this.deps.rights.mayBuild({ did }, root.id)) {
            return { on: true, mode: 'live', place, ...this.kitsField(did), ...this.libraryField(did), ...this.asksField(did), said: t('build.mode.live', { place: root.title }) };
        }
        if (!this.deps.drafts) {
            return none;
        }
        const full = this.draftsFull(did, t);
        return full
            ? { on: true, mode: 'full', place, why: full.said, said: full.said }
            : { on: true, mode: 'draft', place, drafting: false, ...this.kitsField(did), ...this.libraryField(did), ...this.asksField(did), said: t('build.mode.newDraft', { place: root.title }) };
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
        return said('build.mode', this.buildingOf(did, lang).said ?? '');
    }

    private setOff(did: string): void {
        if (this.modes.delete(did)) {
            this.deps.building?.(did, () => ({ on: false }));
        }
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
        const now = JSON.stringify(this.buildingOf(did));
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

    private featuresOnce: Map<Place, Feature[]> | null = null;

    private entitiesNow(lang: string): BuiltEntity[] {
        const out: BuiltEntity[] = [];
        const loose = new Map(this.loose.all().map(l => [l.id, l]));
        for (const i of this.store.instances()) {
            const l = loose.get(i.id);
            const now = l ? this.whereNow(i, l) : null;
            const place = this.deps.world.place(now ? now.place : i.place);
            const e = place ? this.entityOf(now ? now.i : i, place, lang) : null;
            if (!e || !place) {
                continue;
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
                    //  lifted (10e): views draw its arcs with the lighter gravity
                    const lift = Number(this.resolve(i).data.lift ?? 0);
                    if (lift) {
                        e.physics = { ...(e.physics ?? {}), g: (place.physics?.g ?? 9.8) * (1 - lift) } as BuiltEntity['physics'];
                    }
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
                const heights = 'raised' === ph || 'true' === ph ? ph : undefined;
                if ('string' === typeof pc || 'number' === typeof ps || 'boolean' === typeof pg || heights) {
                    e.play = { ...('string' === typeof pc ? { colour: pc } : {}), ...('number' === typeof ps ? { scale: ps } : {}), ...('boolean' === typeof pg ? { glow: pg } : {}), ...(heights ? { heights } : {}) };
                    if ('string' === typeof pc && !l.held) {
                        e.said = this.sentence(lang, { ...i, place: place.id, data: { ...this.resolve(now!.i).data, colour: pc } }, place, true);
                    }
                }
                //  away only if moved, held or flying: a thing painted where it
                //  stands is still at home
                const homeAt = i.data.at as Point | undefined;
                if (!l.held && !l.play?.legs?.length && l.place === i.place && homeAt && Math.hypot(l.at.x - homeAt.x, l.at.z - homeAt.z) < 0.01) {
                    delete e.away;
                    delete e.home;
                }
            }
            out.push(e);
        }
        return out;
    }

    //  |i| as it is now, away from home: in the place it lies in, or its
    //  holder's, where they stand
    private whereNow(i: Instance, l: Loose): { place: string; i: Instance } {
        const s = l.held ? this.deps.world.where.get(l.held) : null;
        const at = s ? this.deps.world.whereNow(s) : l.at;
        return { place: l.place, i: { ...i, place: l.place, data: { ...i.data, at, facing: l.facing } } };
    }

    private entityOf(raw: Instance, place: Place, lang: string, draft = false): BuiltEntity | null {
        const i = this.resolve(raw);
        const kind = i.data.kind as Kind;
        if (!isBuilt(i) || !Kinds.includes(kind)) {
            return null;
        }
        const kit = this.kitOfType(i.type);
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
        };
        return {
            id: `built:${i.id}`,
            type: 'built',
            zone: `zone:${i.place}`,
            kind,
            title: d.title ?? kind,
            ...(d.description ? { description: d.description } : {}),
            ...(d.text ? { text: d.text } : {}),
            at: d.at ?? point(0, 0),
            facing: d.facing ?? 0,
            ...(d.rough ? { rough: true } : {}),
            ...(d.size ? { size: d.size } : {}),
            ...(d.front ? { front: d.front } : {}),
            ...(d.tilt && (d.tilt.forward || d.tilt.side) ? { tilt: d.tilt } : {}),
            ...(d.seats?.length ? { seats: d.seats } : {}),
            ...(d.holds?.length ? { holds: d.holds } : {}),
            ...('partition' === kind && d.openings?.length ? { openings: d.openings } : {}),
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
            ...('string' === typeof i.data.node ? { node: i.data.node } : {}),
            ...('all' === i.data.terminal || Array.isArray(i.data.terminal) ? { terminal: i.data.terminal as 'all' | string[] } : {}),
            ...('radio' === i.data.player ? this.playerOf(i.id) : {}),
            ...((Screens as readonly string[]).includes(String(i.data.screen)) ? { screen: i.data.screen as 'rain' | 'node' } : {}),
            ...('string' === typeof i.data.game ? { game: i.data.game } : {}),
            ...('string' === typeof i.data.globe && (Globes as readonly string[]).includes(i.data.globe) ? { globe: i.data.globe } : {}),
            ...('raised' === i.data.heights ? { heights: 'raised' as const } : {}),
            //  the files a globe is made of, as its own parts (each served
            //  by the hub; listed with their hashes and credits)
            ...('string' === typeof i.data.globe && (Globes as readonly string[]).includes(i.data.globe) && globeParts(i.data.globe).length ? { files: globeParts(i.data.globe) } : {}),
            ...(Array.isArray(i.data.satellites) ? { satellites: (i.data.satellites as unknown[]).filter((g): g is string => 'string' === typeof g && g in OrbitGroups) } : {}),
            ...(playsOf(i.data) ? { plays: playsOf(i.data)! } : {}),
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
    pointOf(id: string): Point | null {
        const i = this.store.byId(id.replace(/^built:/, ''));
        if (!i || !isBuilt(i)) {
            return null;
        }
        const l = this.loose.get(i.id);
        return l ? (this.whereNow(i, l).i.data.at as Point) : ((i.data.at as Point | undefined) ?? null);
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
            this.checkSeats();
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
        const draft = root && !real?.owner ? (this.draftFor(did, root.id)?.owner ?? null) : null;
        const done = await this.runEdit(did, input, lang, units, t);
        const name = 'line' in input ? (input.line.split(/\s/)[0] ?? '').toLowerCase() : input.op.op;
        if (done.ok && real && root) {
            if ('publish' === name) {
                this.runs.delete(`${did} ${real.id} ${draft ?? ''}`);
                this.tellRoom(did, real.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'build.room.published', { who: this.nameOf(did), place: root.title }));
            } else if (Changes.has(name)) {
                //  the draft it went into: one begun by this edit too
                this.ranEdit(did, real.id, root.title, real.owner ? null : (this.draftFor(did, root.id)?.owner ?? null));
            }
        }
        return done;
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
    private tellRoom(did: string, placeId: string, draft: string | null, line: (accept: string | undefined) => string): void {
        if (!this.deps.tell) {
            return;
        }
        const root = this.deps.world.place(placeId)?.draftOf?.place ?? placeId;
        const d = draft ? this.deps.drafts?.get(draft, root) : null;
        for (const [who, s] of this.deps.world.where) {
            if (who === did || s.place !== placeId) {
                continue;
            }
            if (draft && (!d || (who !== draft && !this.named(who, d.team)))) {
                continue;
            }
            this.deps.tell(who, line);
        }
    }

    private nameOf(did: string): string {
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
            const tool = heldRaw ? this.resolve(heldRaw).data.tool : null;
            const wants = 'deflate' === name ? 'inflate' : name;
            if ('grab' === name || tool === wants) {
                return this.carryEdit(did, 'use', 'deflate' === name ? `deflate ${rest}` : rest, input, real, t);
            }
        }
        //  picking up and putting down: anyone in the world (step 10a)
        if (CarryOps.includes(name)) {
            return this.carryEdit(did, name, rest, input, real, t);
        }
        //  resets: a place's owners (a board's rooms, its sysop), any room
        if ('reset' === name) {
            return this.resetEdit(did, rest, input, real, t);
        }
        //  gates waiting for a yes: from anywhere, to those they wait for
        if ('gates' === name) {
            return this.gatesEdit(did, 'line' in input ? rest : `${input.op.which ?? ''} ${input.op.thing ?? ''}`.trim(), t);
        }
        //  in a place dug in a draft: only its builder and their team build,
        //  in that draft
        const root = real.draftOf ? world.place(real.draftOf.place) : real;
        //  a spectator (H48 step 6): no building, nor drafting; play stays
        const watching = (Changes.has(name) || DraftCommands.includes(name)) && 'drafts' !== name ? this.deps.spectator?.(did, root?.id ?? real.id) : null;
        if (watching) {
            return said('build.spectator', watching);
        }
        if (real.draftOf && (!root || this.draftFor(did, root.id)?.owner !== real.draftOf.owner)) {
            return 'history' === name || 'features' === name ? this.apply(did, name, rest, input, real, lang, units, t, true) : r('draft.notYours', { place: real.title });
        }
        //  a gate joins two places, so it's never a draft's: made for
        //  everyone, by whoever builds here
        if ('gate' === name) {
            return real.draftOf ? r('build.gate.draft') : this.apply(did, name, rest, input, real, lang, units, t, false);
        }
        if (DraftCommands.includes(name)) {
            const op = 'line' in input ? await this.parseDraft(name, rest, t) : input.op;
            return isReply(op) ? op : this.draftCommand(did, op, root!, lang, t);
        }
        //  with a draft of this place open (theirs, or one they're on the
        //  team of), every edit goes into it
        let found = real.owner ? null : this.draftFor(did, root!.id);
        //  in build mode where they may not build for everyone, their first
        //  edit begins a draft (decision 2: anyone may draft)
        const drafts = this.deps.drafts;
        if (!found && drafts && !real.owner && !real.draftOf && this.modes.has(did) && Changes.has(name) && !this.deps.rights.mayBuild({ did }, root!.id)) {
            const full = this.draftsFull(did, t);
            if (full) {
                return full;
            }
            drafts.start(did, root!.id, this.store.versionOf(root!.id));
            found = this.draftFor(did, root!.id);
        }
        const draft = found?.data ?? null;
        if (found && draft) {
            const placesBefore = stableKey(draft.places);
            try {
                return await this.within.run(new DraftSpace(this.store, draft), () => this.apply(did, name, rest, input, this.draftPlace(real), lang, units, t, true));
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
        return this.apply(did, name, rest, input, real, lang, units, t, false);
    }

    //  An edit (or a line, read into one) in |place|: what anyone may ask,
    //  then the rights and limits, then the edit itself
    private async apply(
        did: string,
        name: string,
        rest: string,
        input: Input,
        place: Place,
        lang: string,
        units: UnitSystem | undefined,
        t: T,
        drafting: boolean
    ): Promise<EditReply> {
        const r = replier(t);
        const world = this.deps.world;
        const standing = world.where.get(did)!;
        const me = { did };
        const placeName = place.title;
        const features = this.featuresIn(place);
        if ('features' === name) {
            return r('build.features', { list: features.map(f => f.name).join(', ') });
        }
        if ('history' === name) {
            const versions = this.store.history(place.id).slice(0, 5);
            return versions.length
                ? said('build.history', versions.map(v => t('build.history.line', { version: v.version, at: v.at.slice(0, 16).replace('T', ' '), by: v.by, note: v.note })).join('\n'))
                : r('build.history.none', { place: placeName });
        }
        if (place.owner) {
            return r('build.boardRoom', { board: place.owner });
        }
        if ('kits' === name) {
            return this.kitsSaid(did, 'line' in input ? unquote(rest) : (input.op.name ?? ''), t);
        }
        const owns = this.deps.rights.owns(me, place.id);
        //  agreeing to a place's house rules at its door (H48 step 7)
        if ('agree' === name) {
            return said('build.agree', this.deps.agree ? this.deps.agree(did) : t('build.agree.none'));
        }
        //  its house rules, shown at its door before one goes in (step 7):
        //  set by its owners; a board's rooms', by the board
        if ('houserules' === name) {
            const root = place.draftOf?.place ?? place.id;
            const real = this.deps.world.place(root);
            const rootTitle = real?.title ?? placeName;
            const given = 'line' in input ? rest : (input.op.text ?? '');
            if (!given.trim()) {
                return real?.houseRules ? r('build.houserules', { place: rootTitle, rules: real.houseRules }) : r('build.houserules.none', { place: rootTitle });
            }
            if (real?.owner) {
                return r('build.houserules.board', { place: rootTitle, bbs: real.owner });
            }
            if (root === this.deps.world.entry.id) {
                return r('build.houserules.entry', { place: rootTitle });
            }
            if (!this.deps.rights.owns(me, root)) {
                return r('build.houserules.owners', { place: rootTitle });
            }
            const text = 'none' === given.trim().toLowerCase() ? null : houseRulesOf(unquote(given));
            this.store.setPlaceSetting(this.deps.config, root, 'houseRules', text ?? undefined, did, text ? 'house rules' : 'no house rules');
            this.reload();
            return text ? r('build.houserules.set', { place: rootTitle, rules: text }) : r('build.houserules.cleared', { place: rootTitle });
        }
        if ('rules' === name) {
            const rule = ('line' in input ? (rest.split(/\s+/)[0] ?? '') : (input.op.rule ?? '')).toLowerCase();
            const root = place.draftOf?.place ?? place.id;
            const rootTitle = this.deps.world.place(root)?.title ?? placeName;
            if (!rule) {
                return r('build.rules', { place: rootTitle, rule: t(`build.rules.${this.textRule(root)}`) });
            }
            if (!(TextRules as readonly string[]).includes(rule)) {
                return r('build.usage.rules');
            }
            if (!this.deps.rights.owns(me, root)) {
                return r('build.rules.owners', { place: rootTitle });
            }
            this.store.setPlaceRules(this.deps.config, root, rule as TextRule, did);
            this.reload();
            return r('build.rules.set', { place: rootTitle, rule: t(`build.rules.${rule}`) });
        }
        if ('items' === name) {
            //  what may be carried out of and into it (§10.3), its owners'
            const root = place.draftOf?.place ?? place.id;
            const real = this.deps.world.place(root);
            const rootTitle = real?.title ?? placeName;
            let given: { in?: boolean; out?: boolean; max?: number } | null = null;
            if ('line' in input) {
                if (rest) {
                    const words = rest.toLowerCase().split(/[\s,]+/).filter(Boolean);
                    given = {};
                    for (let i = 0; i < words.length; i += 2) {
                        const k = words[i]!;
                        const v = words[i + 1] ?? '';
                        const yes = /^(yes|on|true|allowed)$/.test(v);
                        const no = /^(no|off|false|none)$/.test(v);
                        if (('in' === k || 'out' === k) && (yes || no)) {
                            given[k] = yes;
                        } else if ('max' === k && /^\d{1,2}$/.test(v) && Number(v) <= 50) {
                            given.max = Number(v);
                        } else {
                            return r('build.usage.items');
                        }
                    }
                }
            } else if (input.op.items) {
                given = input.op.items;
            }
            const now = { ...DefaultItems, ...(real?.items ?? {}) };
            const words = (x: typeof now) => ({ place: rootTitle, out: t(x.out ? 'build.items.yes' : 'build.items.no'), in: t(x.in ? 'build.items.yes' : 'build.items.no'), max: x.max });
            if (!given) {
                return r('build.items', words(now));
            }
            if (!this.deps.rights.owns(me, root)) {
                return r('build.items.owners', { place: rootTitle });
            }
            const next = { ...now, ...given };
            const same = next.out === DefaultItems.out && next.in === DefaultItems.in && next.max === DefaultItems.max;
            this.store.setPlaceSetting(this.deps.config, root, 'items', same ? undefined : next, did, `items: out ${next.out}, in ${next.in}, max ${next.max}`);
            this.reload();
            return r('build.items.set', words(next));
        }
        //  what the library has (decision 11's "?"): anyone may ask
        const asking = 'line' in input ? ('floor' === name || 'walls' === name || 'scene' === name) && /\?\s*$/.test(rest) : 'library' === input.op.op;
        if (asking) {
            const ask = 'line' in input ? { suits: 'floor' === name ? 'floor' : 'scene' === name ? 'room' : 'wall', name: unquote(rest.replace(/\?\s*$/, '')).trim().toLowerCase() } : { suits: input.op.suits ?? '', name: (input.op.name ?? '').trim().toLowerCase() };
            return this.librarySaid(did, ask.suits, ask.name, t);
        }
        const builds = this.deps.rights.mayBuild(me, place.id);
        const limits = this.deps.config.space.building.limits;
        const thingsHere = this.thingsIn(place.id).length;
        if ('build' === name) {
            const who = owns ? 'build.status.owner' : builds ? 'build.status.builder' : 'build.status.not';
            const text = `${t(who, { place: placeName })} ${t('build.status.limits', { things: thingsHere, max: limits.thingsPerPlace, edits: Math.max(0, limits.editsPerMinute - this.recent(did)) })}`;
            const reply = said(who, drafting ? `${text} ${t('draft.status.on', { place: placeName })}` : text);
            //  where edits would go: the draft open here, the place itself,
            //  or a new draft if there's room for one
            const full = drafting || builds || !this.deps.drafts ? null : this.draftsFull(did, t);
            const mode = drafting ? 'draft' : builds ? 'live' : !this.deps.drafts ? null : full ? 'full' : 'draft';
            return mode ? { ...reply, build: { mode, ...(full ? { why: full.said } : {}) } } : reply;
        }
        if (('builders' === name || 'moderators' === name) && !owns) {
            return r(`build.${name}.owners`, { place: placeName });
        }
        //  anyone may edit their own draft; only builders build for everyone
        if (!builds && !drafting) {
            return r('build.mayNot', { place: placeName });
        }
        if ('undo' === name) {
            return this.undo(did, place, t);
        }
        //  every edit counts against the minute's limit
        if (HubActor !== did && this.recent(did) >= limits.editsPerMinute) {
            return r('build.limit.edits', { max: limits.editsPerMinute });
        }
        this.edits.set(did, [...(this.edits.get(did) ?? []), this.now()]);
        const here = world.whereNow(standing);
        const parsed = 'line' in input ? await this.parse(did, name, rest, place, units, t) : input.op;
        if (isReply(parsed)) {
            return parsed;
        }
        const op = parsed;
        //  what typing may do here (step 5c, decision 7 of §9.5)
        if ('line' in input) {
            const refused = this.byRule(did, place, op, t);
            if (refused) {
                return refused;
            }
        }
        //  a thing here by its id
        const thingOf = (id: string | undefined): Instance | null => (id ? (this.thingsIn(place.id).find(i => i.id === id) ?? null) : null);
        const the = (i: Instance) => cap(withArticle(title(i), 'the'));
        switch (op.op) {
            case 'make': {
                //  of a kit (step 5c): by name or id, or a kind that's none
                let kit: Kit | null = null;
                if (op.kit) {
                    kit = this.kitNamed(did, op.kit);
                    if (!kit) {
                        return r('build.kit.unknown', { name: unquote(op.kit) });
                    }
                } else if (op.kind && !Kinds.includes(op.kind.toLowerCase() as Kind)) {
                    kit = this.kitNamed(did, op.kind);
                }
                const kind = (kit ? kit.data.kind : String(op.kind ?? '').toLowerCase()) as Kind;
                if (!kind) {
                    return r('build.usage.make', { kinds: Kinds.join(', ') });
                }
                if (!Kinds.includes(kind)) {
                    return r('build.kind.unknown', { kind, kinds: Kinds.join(', ') });
                }
                const sized = op.sized?.toLowerCase();
                if (sized && !kit?.data.sizes?.[sized]) {
                    return kit
                        ? r('build.kit.sizeUnknown', { kit: kit.name, size: sized, sizes: Object.keys(kit.data.sizes ?? {}).join(', ') || t('build.none') })
                        : r('build.usage.make', { kinds: Kinds.join(', ') });
                }
                if (thingsHere >= limits.thingsPerPlace) {
                    return r('build.limit.things', { place: placeName, max: limits.thingsPerPlace });
                }
                if (HubActor !== did && this.thingsBy(did) >= limits.thingsPerBuilder) {
                    return r('build.limit.mine', { max: limits.thingsPerBuilder });
                }
                //  a tool (10d): which, its name its own by default
                const tool = 'tool' === kind ? ((op.tool ?? 'paint').toLowerCase() as Tool) : null;
                if (tool && !Tools.includes(tool)) {
                    return r('tool.unknown', { tool: op.tool ?? '', tools: Tools.join(', ') });
                }
                const name = (op.title ?? '').trim() || kit?.data.title || (tool ? ToolTitles[tool] : kind);
                if (name.length > MaxTitle) {
                    return r('build.name.long', { max: MaxTitle });
                }
                //  exactly where it's put (the map, tools), or by the rules
                //  near a feature or where the builder stands, and rough
                let at: Point;
                let facing: number;
                let rough = false;
                if (op.at) {
                    at = this.exactly(place, op.at);
                    facing = norm(op.facing ?? 0);
                } else {
                    let target: Feature | Point = here;
                    if (op.near) {
                        const f = findFeature(features, op.near);
                        if (!f) {
                            return r('build.feature.unknown', { name: unquote(op.near) });
                        }
                        target = f;
                    }
                    const spot = placeByRule(kind, place.size, target, this.taken(place, null), !!op.up);
                    at = spot.at;
                    facing = undefined !== op.facing ? norm(op.facing) : spot.facing;
                    rough = true;
                }
                //  a kit's keeps only what's its own: its place, and a name given
                const made = kit
                    ? this.resolve(
                          this.sp.add(
                              `kit:${kit.id}`,
                              place.id,
                              { kind, ...((op.title ?? '').trim() ? { title: name } : {}), ...(sized ? { sized } : {}), at, facing, ...(rough ? { rough } : {}), by: did },
                              did,
                              `made ${name} (kit ${kit.name})`
                          )
                      )
                    : this.sp.add(
                          `kind:${kind}`,
                          place.id,
                          //  a tool is carried by anyone, about the hub's places
                          { kind, title: name, ...(tool ? { tool, carry: { by: 'any', leaves: 'hub' } } : {}), at, facing, ...(rough ? { rough } : {}), by: did },
                          did,
                          `made ${name} (${kind})`
                      );
                this.remember(did, { place: place.id, versions: { [place.id]: this.sp.versionOf(place.id) }, thing: { before: null, id: made.id } });
                this.last.set(did, made.id);
                this.deps.changed?.();
                return r('build.made', { thing: cap(withArticle(name, 'a')), id: made.id, where: this.whereIn(lang, made, place, t) }, [made.id]);
            }
            case 'move': {
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.move');
                }
                let data: Record<string, unknown> = thing.data;
                let moved = false;
                if (op.at) {
                    //  placed by hand: exact, no longer rough
                    const { rough: _, ...exact } = data;
                    data = { ...exact, at: this.exactly(place, op.at) };
                    moved = true;
                } else if (op.near) {
                    const f = findFeature(features.filter(x => x.id !== thing.id), op.near);
                    if (!f) {
                        return r('build.feature.unknown', { name: unquote(op.near) });
                    }
                    const spot = placeByRule(thing.data.kind as Kind, place.size, f, this.taken(place, thing.id), !!op.up);
                    data = { ...data, at: spot.at, facing: spot.facing, rough: true };
                    moved = true;
                }
                if (undefined !== op.toward) {
                    const f = findFeature(features, op.toward);
                    if (!f) {
                        return r('build.feature.unknown', { name: unquote(op.toward) });
                    }
                    const at = data.at as Point;
                    data = { ...data, facing: snap15(facingOf(f.at.x - at.x, f.at.z - at.z)) };
                } else if (undefined !== op.facing) {
                    data = { ...data, facing: norm(op.facing) };
                } else if (!moved && !op.tilt) {
                    return r('build.usage.move');
                }
                //  leaning (step 5b): kept as it is when moved or turned
                if (op.tilt) {
                    const forward = lean(op.tilt.forward);
                    const side = lean(op.tilt.side);
                    const { tilt: _, ...level } = data;
                    data = forward || side ? { ...level, tilt: { forward, side } } : level;
                }
                const turnedToo = undefined !== op.toward || undefined !== op.facing;
                const note = moved ? 'moved' : turnedToo ? 'turned' : 'tilted';
                const after = this.change(did, place.id, thing, data, `${note} ${title(thing)}`);
                //  placed, turned or leaned by its builders: it's where they
                //  put it, even where it was already (§10.9)
                if (this.sp === this.store) {
                    this.loose.forget(thing.id);
                }
                if (!moved && !turnedToo) {
                    const tl = after.data.tilt as Tilt | undefined;
                    return tl ? r('build.tilted', { thing: the(after), forward: tl.forward, side: tl.side }) : r('build.level', { thing: the(after) });
                }
                return moved
                    ? r('build.moved', { thing: the(after), where: this.whereIn(lang, after, place, t) })
                    : r('build.turned', { thing: the(after), faces: this.facesIn(after, place, t) });
            }
            case 'facts': {
                //  a thing's facts (step 5b, H35 decision 4), each kept on
                //  the thing for now (decision 4 of §9.5)
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.facts');
                }
                const physical = undefined !== op.weight || undefined !== op.bounce || undefined !== op.drag;
                const flies = undefined !== op.lift || undefined !== op.drift;
                const looks = undefined !== op.look || undefined !== op.shape || undefined !== op.globe || undefined !== op.heights || undefined !== op.satellites;
                const wired = undefined !== op.node || undefined !== op.terminal || undefined !== op.player || undefined !== op.screen || undefined !== op.game || undefined !== op.plays || undefined !== op.playsAs;
                const wakes = undefined !== op.wakes;
                if (!op.size && undefined === op.front && !op.seats && !op.holds && !op.openings && !op.carry && !physical && undefined === op.colour && !op.changes && !op.reacts && !flies && !looks && !wired && !wakes) {
                    return r('build.usage.facts');
                }
                const data: Record<string, unknown> = { ...thing.data };
                const top = place.height ?? DefaultHeight;
                const widest = Math.max(place.size.x, place.size.z);
                if (op.size) {
                    const { x, y, z } = op.size;
                    if (x > widest || z > widest || y > top) {
                        return r('build.facts.big', { thing: the(thing) });
                    }
                    data.size = { x: cm(Math.max(MinThing, x)), y: cm(Math.max(MinThing, y)), z: cm(Math.max(MinThing, z)) };
                }
                if (undefined !== op.front) {
                    const f = norm(op.front);
                    if (f) {
                        data.front = f;
                    } else {
                        delete data.front;
                    }
                }
                //  seats and holds inside its box (a little outside, for a
                //  hand round its edge)
                const box = (data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
                const inBox = (a: Anchor): Anchor => ({
                    at: {
                        x: cm(Math.max(-box.x / 2 - 0.1, Math.min(box.x / 2 + 0.1, a.at.x))),
                        y: cm(Math.max(-box.y, Math.min(box.y + 0.1, a.at.y))),
                        z: cm(Math.max(-box.z / 2 - 0.1, Math.min(box.z / 2 + 0.1, a.at.z))),
                    },
                    ...(undefined !== a.facing ? { facing: norm(a.facing) } : {}),
                    ...(a.turning ? { turning: a.turning } : {}),
                });
                for (const k of ['seats', 'holds'] as const) {
                    const list = op[k];
                    if (!list) {
                        continue;
                    }
                    if (list.length) {
                        data[k] = list.map(inBox);
                    } else {
                        delete data[k];
                    }
                }
                //  a partition's doorways and windows, kept within it
                if (op.openings) {
                    if ('partition' !== thing.data.kind) {
                        return r('build.facts.openings.only', { thing: the(thing) });
                    }
                    const list = openingsOf({ size: (data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes.partition!, openings: op.openings }).map(o => ({
                        at: cm(o.at),
                        width: cm(o.width),
                        height: cm(o.height),
                        ...(o.sill ? { sill: cm(o.sill) } : {}),
                    }));
                    if (list.length) {
                        data.openings = list;
                    } else {
                        delete data.openings;
                    }
                }
                //  who may carry it, and where it may go (step 10a)
                if (op.carry) {
                    if ('none' === op.carry.by && 'home' === op.carry.leaves) {
                        delete data.carry;
                    } else {
                        data.carry = op.carry;
                    }
                }
                //  its own physics (10b, §10.9), kept within the hub's limits
                if (undefined !== op.weight) {
                    data.weight = Math.round(Math.min(1000, Math.max(0.01, op.weight)) * 1000) / 1000;
                }
                if (undefined !== op.bounce) {
                    data.bounce = Math.round(Math.min(0.9, Math.max(0, op.bounce)) * 100) / 100;
                }
                if (undefined !== op.drag) {
                    data.drag = Math.round(Math.min(5, Math.max(0, op.drag)) * 100) / 100;
                }
                //  its colour, and what play may change of it (10d)
                if (undefined !== op.colour) {
                    const c = op.colour ? colourOf(op.colour) : '';
                    if (null === c) {
                        return r('tool.colour.unknown', { colour: op.colour, colours: Object.keys(Colours).join(', ') });
                    }
                    if (c) {
                        data.colour = c;
                    } else {
                        delete data.colour;
                    }
                }
                //  its look from the library, or a shape (looks step c): kept by
                //  name and number, so a variant improved improves it
                let picked: LibraryPick | null = null;
                if (undefined !== op.look) {
                    const name = op.look.trim().toLowerCase();
                    if (!name || 'none' === name) {
                        delete data.look;
                    } else {
                        picked = this.deps.library?.(name, op.variant, 'model', did) ?? null;
                        if (!picked) {
                            return r('build.look.unknown', { name, n: op.variant ?? 0 });
                        }
                        data.look = { name: picked.name, n: picked.n };
                        delete data.shape;
                        //  its box the model's own proportions, at its height,
                        //  so it's as tall as it's drawn and what's on it rests
                        //  on it (unless its size is given with it)
                        if (picked.size && !op.size) {
                            const now = (data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
                            data.size = proportioned(picked.size, now.y, widest, top);
                        }
                    }
                }
                if (undefined !== op.shape) {
                    const shape = op.shape.trim().toLowerCase();
                    if (!shape || 'none' === shape) {
                        delete data.shape;
                    } else if (!(Shapes as readonly string[]).includes(shape)) {
                        return r('build.shape.unknown', { shape, shapes: Shapes.join(', ') });
                    } else {
                        data.shape = shape;
                        delete data.look;
                    }
                }
                //  its reactions and how it flies (10e)
                if (op.reacts) {
                    if (op.reacts.length) {
                        data.reacts = op.reacts;
                    } else {
                        delete data.reacts;
                    }
                }
                for (const [k, max] of [['lift', 0.95], ['drift', 3]] as const) {
                    const v = op[k];
                    if (undefined !== v) {
                        const n = Math.round(Math.min(max, Math.max(0, v)) * 100) / 100;
                        if (n) {
                            data[k] = n;
                        } else {
                            delete data[k];
                        }
                    }
                }
                //  the node driving it, and a node terminal's nodes
                //  (resource_node.md §1.2): the hub's alone for now, until
                //  nodes can grant a room's things to theirs
                if (undefined !== op.node) {
                    const n = op.node.trim().toLowerCase();
                    if (!n || 'none' === n) {
                        delete data.node;
                    } else if (!NodeIds.test(n)) {
                        return r('build.node.unknown', { node: op.node });
                    } else {
                        data.node = n;
                    }
                }
                if (undefined !== op.screen) {
                    const sc = op.screen.trim().toLowerCase();
                    if (!sc || 'none' === sc) {
                        delete data.screen;
                    } else if (!(Screens as readonly string[]).includes(sc)) {
                        return r('build.screen.unknown', { screen: op.screen, screens: Screens.join(', ') });
                    } else {
                        data.screen = sc;
                    }
                }
                if (undefined !== op.globe) {
                    const gl = op.globe.trim().toLowerCase();
                    if (!gl || 'none' === gl) {
                        delete data.globe;
                    } else if (!(Globes as readonly string[]).includes(gl)) {
                        return r('build.globe.unknown', { globe: op.globe, globes: Globes.join(', ') });
                    } else {
                        data.globe = gl;
                    }
                }
                if (undefined !== op.heights) {
                    const h = op.heights.trim().toLowerCase();
                    if (!h || 'none' === h || 'true' === h) {
                        delete data.heights;
                    } else if ('raised' === h) {
                        data.heights = 'raised';
                    } else {
                        return r('build.heights.unknown', { heights: op.heights });
                    }
                }
                if (undefined !== op.satellites) {
                    const said = op.satellites.trim().toLowerCase();
                    if (!said || 'all' === said) {
                        delete data.satellites;
                    } else if ('none' === said) {
                        data.satellites = [];
                    } else {
                        const picked: string[] = [];
                        for (const w of said.split(/[\s,]+/).filter(Boolean)) {
                            const g = SatelliteWords[w] ?? (w in OrbitGroups ? w : null);
                            if (!g) {
                                return r('build.satellites.unknown', { group: w, groups: Object.keys(SatelliteWords).join(', ') });
                            }
                            if (!picked.includes(g)) {
                                picked.push(g);
                            }
                        }
                        data.satellites = picked;
                    }
                }
                if (undefined !== op.game) {
                    const g = op.game.trim();
                    if (!g || 'none' === g.toLowerCase()) {
                        delete data.game;
                    } else if (!GameIds.test(g)) {
                        return r('build.game.unknown', { game: op.game });
                    } else {
                        data.game = g;
                    }
                }
                //  a player's seat at a game, and its side (none: not one)
                if (undefined !== op.plays || undefined !== op.playsAs) {
                    const g = (op.plays ?? playsOf(data)?.game ?? '').trim();
                    const side = (op.playsAs ?? playsOf(data)?.side ?? '').trim().toLowerCase();
                    if (!g || 'none' === g.toLowerCase()) {
                        delete data.plays;
                    } else if (!GameIds.test(g)) {
                        return r('build.game.unknown', { game: g });
                    } else if (!Sides.test(side)) {
                        return r('build.plays.side', { side: op.playsAs ?? '' });
                    } else {
                        data.plays = { game: g, side };
                    }
                }
                //  when it wakes, if its model wakes: kept as said, as what
                //  it does may change (wakesOf)
                if (undefined !== op.wakes) {
                    const w = op.wakes.trim().toLowerCase();
                    if (!(Wakes as readonly string[]).includes(w)) {
                        return r('build.wakes.unknown', { wakes: op.wakes });
                    }
                    data.wakes = w;
                }
                if (undefined !== op.player) {
                    const p = op.player.trim().toLowerCase();
                    if (!p || 'none' === p) {
                        delete data.player;
                        this.tunes.delete(thing.id);
                    } else if ('radio' !== p) {
                        return r('build.player.unknown', { player: op.player });
                    } else {
                        data.player = 'radio';
                    }
                }
                if (undefined !== op.terminal) {
                    const list = 'all' === op.terminal ? 'all' : [...new Set(op.terminal.map(n => n.trim().toLowerCase()).filter(Boolean))];
                    if ('all' !== list && list.some(n => !NodeIds.test(n))) {
                        return r('build.node.unknown', { node: list.find(n => !NodeIds.test(n))! });
                    }
                    if ('all' === list || list.length) {
                        data.terminal = list;
                    } else {
                        delete data.terminal;
                    }
                }
                if (op.changes) {
                    const next = { ...((data.changes as object | undefined) ?? {}), ...op.changes } as Record<string, CarryBy>;
                    for (const k of Object.keys(next)) {
                        if ('none' === next[k]) {
                            delete next[k];
                        }
                    }
                    data.changes = next;
                }
                const given = [op.size && 'size', undefined !== op.front && 'front', op.seats && 'seats', op.holds && 'holds', op.openings && 'openings', op.carry && 'carry', physical && 'physics', undefined !== op.colour && 'colour', op.changes && 'changes', op.reacts && 'reactions', flies && 'flight', undefined !== op.look && 'look', undefined !== op.shape && 'shape', undefined !== op.node && 'node', undefined !== op.terminal && 'terminal', undefined !== op.player && 'player', undefined !== op.screen && 'screen', undefined !== op.game && 'game', undefined !== op.globe && 'globe', undefined !== op.heights && 'heights', undefined !== op.satellites && 'satellites', (undefined !== op.plays || undefined !== op.playsAs) && 'plays', wakes && 'wakes'].filter(Boolean) as string[];
                const after = this.change(did, place.id, thing, data, `set ${given.join(', ')} of ${title(thing)}`);
                const sz = after.data.size as { x: number; y: number; z: number } | undefined;
                if (1 === given.length && sz && op.size) {
                    return r('build.facts.size', { thing: the(after), x: sz.x, y: sz.y, z: sz.z });
                }
                if (1 === given.length && undefined !== op.front) {
                    return r('build.facts.front', { thing: the(after), front: Number(after.data.front ?? 0) });
                }
                if (1 === given.length && op.seats) {
                    return r('build.facts.seats', { thing: the(after), count: ((after.data.seats as unknown[]) ?? []).length });
                }
                if (1 === given.length && op.openings) {
                    const words = openingWords(after.data as { size?: { x: number; y: number; z: number }; openings?: Opening[] });
                    return words ? r('build.facts.openings', { thing: the(after), words }) : r('build.facts.openings.none', { thing: the(after) });
                }
                if (1 === given.length && op.holds) {
                    return r('build.facts.holds', { thing: the(after), count: ((after.data.holds as unknown[]) ?? []).length });
                }
                if (1 === given.length && undefined !== op.look) {
                    return picked ? r('build.facts.look', { thing: the(after), words: picked.words, name: picked.name, n: picked.n }) : r('build.facts.look.none', { thing: the(after) });
                }
                if (1 === given.length && undefined !== op.shape) {
                    return after.data.shape ? r('build.facts.shape', { thing: the(after), shape: String(after.data.shape) }) : r('build.facts.look.none', { thing: the(after) });
                }
                if (1 === given.length && op.reacts) {
                    return r('build.facts.reacts', { thing: the(after), list: this.reactsWords((after.data.reacts as Reaction[] | undefined) ?? [], t) });
                }
                if (1 === given.length && flies) {
                    return r('build.facts.flight', { thing: the(after), lift: Number(after.data.lift ?? 0), drift: Number(after.data.drift ?? 0) });
                }
                if (1 === given.length && undefined !== op.colour) {
                    return r('build.facts.colour', { thing: the(after), colour: after.data.colour ? colourName(String(after.data.colour)) : t('tool.colour.none') });
                }
                if (1 === given.length && op.changes) {
                    const ch = (after.data.changes ?? {}) as Record<string, CarryBy>;
                    return r('build.facts.changes', { thing: the(after), colour: t(`carry.by.${ch.colour ?? 'none'}`), size: t(`carry.by.${ch.size ?? 'none'}`) });
                }
                if (1 === given.length && physical) {
                    return r('build.facts.physics', {
                        thing: the(after),
                        weight: Number(after.data.weight ?? Weight),
                        bounce: Number(after.data.bounce ?? 1 - (place.physics?.bounce ?? 0.3)),
                        drag: Number(after.data.drag ?? place.physics?.damping ?? 0.8),
                    });
                }
                if (1 === given.length && wakes) {
                    return r(`build.facts.wakes.${wakesOf(after.data)}`, { thing: the(after) });
                }
                if (1 === given.length && op.carry) {
                    return r('build.facts.carry', { thing: the(after), by: t(`carry.by.${op.carry.by}`), leaves: this.leavesWords(op.carry.leaves, t) });
                }
                return r('build.facts', { thing: the(after) });
            }
            case 'kit':
                return this.kitEdit(did, op, place, thingOf, t, drafting);
            case 'kits':
                //  /kit NAME: what one kit is
                return this.kitsSaid(did, op.name ?? '', t);
            case 'set': {
                if (op.here && undefined !== op.title) {
                    //  the place's own name, its builders'
                    const name = op.title.trim();
                    if (!name || name.length > MaxTitle) {
                        return r('build.name.long', { max: MaxTitle });
                    }
                    const was = placeName;
                    await this.changePlaces(did, place, raw => ({ ...raw, title: name }), 'renamed');
                    return r('build.renamed.place', { old: was, name });
                }
                if (op.here) {
                    if (undefined === op.description) {
                        return r('build.usage.describe');
                    }
                    const text = op.description.trim();
                    if (text.length > MaxDescription) {
                        return r('build.text.long', { max: MaxDescription });
                    }
                    await this.changePlaces(did, place, raw => ({ ...raw, description: text }), 'described');
                    return r('build.described');
                }
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.describe');
                }
                if (undefined === op.title && undefined === op.description && undefined === op.text) {
                    return r('build.usage.describe');
                }
                const data: Record<string, unknown> = { ...thing.data };
                const notes: string[] = [];
                if (undefined !== op.text) {
                    if ('sign' !== thing.data.kind) {
                        return r('build.write.notSign', { thing: the(thing) });
                    }
                    if (op.text.length > MaxSignText) {
                        return r('build.text.long', { max: MaxSignText });
                    }
                    data.text = op.text;
                    notes.push(`wrote on ${title(thing)}`);
                }
                if (undefined !== op.description) {
                    if (op.description.length > MaxDescription) {
                        return r('build.text.long', { max: MaxDescription });
                    }
                    data.description = op.description;
                    notes.push(`described ${title(thing)}`);
                }
                if (undefined !== op.title) {
                    const name = op.title.trim();
                    if (!name || name.length > MaxTitle) {
                        return r('build.name.long', { max: MaxTitle });
                    }
                    data.title = name;
                    notes.push(`renamed ${title(thing)}`);
                }
                this.change(did, place.id, thing, data, notes.join(', '));
                if (undefined !== op.title) {
                    return r('build.renamed', { old: the(thing), name: String(data.title) });
                }
                return undefined !== op.text ? r('build.written', { text: op.text }) : r('build.described');
            }
            case 'remove': {
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.remove');
                }
                this.sp.removeId(thing.id, did, `removed ${title(thing)}`);
                if (this.sp === this.store) {
                    this.loose.forget(thing.id);
                }
                this.remember(did, { place: place.id, versions: { [place.id]: this.sp.versionOf(place.id) }, thing: { before: thing, id: thing.id } });
                this.deps.changed?.();
                return r('build.removed', { thing: the(thing) });
            }
            case 'feature': {
                const fname = plainName(op.name ?? '');
                if (!fname) {
                    return r('build.usage.feature');
                }
                //  said with the name as it came, so one sees what was wrong
                if (!FeatureNameRe.test(fname)) {
                    return r('build.feature.badName', { name: short(op.name ?? '', 40) });
                }
                if (op.remove) {
                    if (!place.features?.[fname]) {
                        return r('build.feature.unknown', { name: fname });
                    }
                    await this.changePlaces(did, place, raw => {
                        const { [fname]: _, ...others } = (raw.features ?? {}) as Record<string, unknown>;
                        const { features: __, ...without } = raw;
                        return Object.keys(others).length ? { ...raw, features: others } : without;
                    }, `feature ${fname} removed`);
                    return r('build.feature.gone', { name: fname });
                }
                const at = op.at ? this.exactly(place, op.at) : here;
                await this.changePlaces(did, place, raw => ({
                    ...raw,
                    features: { ...((raw.features ?? {}) as Record<string, unknown>), [fname]: [round(at.x), round(at.z)] },
                }), `feature ${fname}`);
                return r('build.feature.named', { name: fname });
            }
            case 'start': {
                //  where people come in who come by no door or gate, and
                //  the way they face: where one stands and faces, unless said
                if (op.remove) {
                    await this.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        delete next.start;
                        return next;
                    }, 'start as the hub\'s');
                    return r('build.start.none', { place: placeName });
                }
                const at = op.at ? this.exactly(place, op.at) : here;
                const facing = (((Math.round(op.facing ?? standing.facing ?? 0) % 360) + 360) % 360);
                await this.changePlaces(did, place, raw => ({ ...raw, start: { at: [round(at.x), round(at.z)], facing } }), `start, facing ${wayOf(facing)}`);
                return r('build.start.set', { place: placeName, way: wayOf(facing) });
            }
            case 'dynamic': {
                //  where boards with no spot of their own stand: the hub's
                //  to say, as they are its boards
                if (HubActor !== did && !this.deps.rights.deps.isAdmin(did)) {
                    return r('build.board.admins');
                }
                if (undefined === op.on) {
                    return r('build.usage.dynamic');
                }
                await this.changePlaces(did, place, raw => {
                    const next = { ...raw };
                    delete next.dynamic;
                    return op.on ? { ...next, dynamic: true } : next;
                }, `dynamic ${op.on ? 'on' : 'off'}`);
                return r(`build.dynamic.${op.on ? 'on' : 'off'}`, { place: placeName });
            }
            case 'board': {
                //  a board fixed at a spot here, wherever it stood; or let
                //  go again (remove), to a dynamic place or the entryway
                if (HubActor !== did && !this.deps.rights.deps.isAdmin(did)) {
                    return r('build.board.admins');
                }
                const name = (op.name ?? '').trim().toLowerCase();
                if (!/^[a-z0-9-]{1,40}$/.test(name)) {
                    return r('build.usage.board');
                }
                if (HubActor !== did && !world.boards().includes(name)) {
                    return r('build.board.unknown', { name });
                }
                const key = `leaf:${name}`;
                const at = op.at ? this.exactly(place, op.at) : here;
                const raws = this.sp.rawPlaces() as Record<string, unknown>[];
                const had = raws.filter(p => key in ((p.spots ?? {}) as object)).map(p => String(p.id));
                await this.setPlaces(
                    did,
                    place.id,
                    raws.map(p => {
                        const { [key]: _, ...others } = (p.spots ?? {}) as Record<string, unknown>;
                        const { spots: __, ...without } = p;
                        const spots = !op.remove && p.id === place.id ? { ...others, [key]: [round(at.x), round(at.z)] } : others;
                        return Object.keys(spots).length ? { ...without, spots } : without;
                    }),
                    op.remove ? `board ${name} let go` : `board ${name} fixed`,
                    [...new Set([place.id, ...had])]
                );
                return op.remove ? r('build.board.loose', { name }) : r('build.board.fixed', { name, place: placeName });
            }
            case 'door': {
                //  a door slid along its own wall (decision 6), kept in the
                //  place's spots; the room on its other side keeps its own
                const name = (op.name ?? '').trim().toLowerCase();
                if (!name || !op.at) {
                    return r('build.usage.door');
                }
                const exit = place.exits.find(e => e.name === name);
                if (!exit || exit.board) {
                    return r('build.exit.unknown', { name });
                }
                const now = this.layoutFor(place).spots[`exit:${name}`] ?? point(0, 0);
                const to = onWall(place.size, now, op.at, true);
                await this.changePlaces(did, place, raw => ({
                    ...raw,
                    spots: { ...((raw.spots ?? {}) as Record<string, unknown>), [`exit:${name}`]: [round(to.x), round(to.z)] },
                }), `door ${name} moved`);
                return r('build.door.moved', { name });
            }
            case 'surface': {
                //  the floor or the walls from the library (decision 6): kept
                //  by name and number, as a thing's look is
                const which = op.surface;
                if ('sky' === which) {
                    //  the colour behind the place in 3D, above its walls
                    const said = (op.colour ?? '').trim().toLowerCase();
                    if (!said || 'none' === said) {
                        await this.changePlaces(did, place, raw => {
                            const next = { ...raw };
                            delete next.sky;
                            return next;
                        }, 'sky as the viewer\'s');
                        return r('build.sky.none', { place: placeName });
                    }
                    //  the real stars (H50): the sky the Earth turns under
                    const hex = 'stars' === said ? 'stars' : colourOf(said);
                    if (!hex) {
                        return r('build.usage.sky', { colours: Object.keys(Colours).join(', ') });
                    }
                    await this.changePlaces(did, place, raw => ({ ...raw, sky: hex }), `sky: ${hex}`);
                    return r('build.sky.set', { place: placeName, colour: Colours[said] ? said : hex });
                }
                if ('grid' === which || 'tint' === which) {
                    //  the lines drawn in 3D, or the walls' tint: on (as
                    //  ever), or off
                    const said = (op.colour ?? '').trim().toLowerCase();
                    if ('on' !== said && 'off' !== said) {
                        return r(`build.usage.${which}`);
                    }
                    await this.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        if ('on' === said) {
                            delete next[which];
                        } else {
                            next[which] = false;
                        }
                        return next;
                    }, `${which} ${said}`);
                    return r(`build.${which}.${said}`, { place: placeName });
                }
                if ('floor' !== which && 'walls' !== which && 'scene' !== which) {
                    return r('build.usage.floor');
                }
                const name = (op.look ?? '').trim().toLowerCase();
                if (!name || 'none' === name) {
                    await this.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        delete next[which];
                        return next;
                    }, `${which} as the hub's`);
                    return r(`build.${which}.none`, { place: placeName });
                }
                const picked = this.deps.library?.(name, op.variant, 'scene' === which ? 'model' : 'picture', did) ?? null;
                if (!picked || !picked.suits.includes('floor' === which ? 'floor' : 'scene' === which ? 'room' : 'wall')) {
                    return r(`build.${which}.unknown`, { name, n: picked ? 0 : (op.variant ?? 0) });
                }
                await this.changePlaces(did, place, raw => ({ ...raw, [which]: { name: picked.name, n: picked.n } }), `${which}: ${picked.name} ${picked.n}`);
                return r(`build.${which}.set`, { place: placeName, words: picked.words, name: picked.name, n: picked.n });
            }
            case 'size': {
                const { x, z, height } = op;
                //  the place's shape (the owner's, 2026-12-22): its gates
                //  first moved off walls the new shape hasn't room for
                if (undefined !== op.shape) {
                    const shape = op.shape.trim().toLowerCase() as RoomShape;
                    if (!RoomShapes.includes(shape)) {
                        return r('build.usage.placeShape');
                    }
                    //  a sphere is as wide as it is deep
                    if (isSphere(shape) && place.size.x !== place.size.z) {
                        return r('build.shape.sphere', { x: place.size.x, z: place.size.z });
                    }
                    const o = outlineOf({ x: place.size.x, z: place.size.z, shape });
                    const off = (place.gates ?? []).filter(g => !o.has(g.wall) || Math.abs(g.at) + g.width / 2 > o.halfOf(g.wall) + 1e-6);
                    if (off.length) {
                        return r('build.shape.gates', { gates: off.map(g => g.title).join(', ') });
                    }
                    await this.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        if ('rectangle' === shape) {
                            delete next.shape;
                        } else {
                            next.shape = shape;
                        }
                        return next;
                    }, `shape: ${shape}`);
                    return r(`build.shaped.${shape}`, { place: placeName });
                }
                if (undefined === x || undefined === z) {
                    return r('build.usage.size');
                }
                if (isSphere(place.size.shape) && round(x) !== round(z)) {
                    return r('build.size.sphere');
                }
                await this.changePlaces(did, place, raw => ({ ...raw, size: [round(x), round(z)], ...(undefined !== height ? { height: round(height) } : {}) }), 'resized');
                return r('build.sized', { place: placeName, x, z });
            }
            case 'dig': {
                const way = (op.exit ?? '').trim().toLowerCase();
                const titleText = (op.title ?? '').trim();
                const sx = op.x ?? 12;
                const sz = op.z ?? 8;
                if (!way || !titleText || titleText.length > MaxTitle) {
                    return r('build.usage.dig');
                }
                const drafted = (this.deps.drafts?.of(did) ?? []).reduce((n, d) => n + Object.keys(d.places ?? {}).length, 0);
                if (HubActor !== did && this.store.placesMadeBy(did) + drafted >= limits.placesPerBuilder) {
                    return r('build.limit.places', { max: limits.placesPerBuilder });
                }
                if (place.exits.some(e => e.name === way)) {
                    return r('build.exit.taken', { name: way });
                }
                const raws = this.sp.rawPlaces() as Record<string, unknown>[];
                const id = freshId(titleText, new Set([...raws.map(r => String(r.id)), ...this.draftPlaceIds()]));
                const back = Opposite[way] ?? 'back';
                const mine = raws.find(r => r.id === place.id)!;
                const dug: Record<string, unknown> = {
                    id,
                    title: titleText,
                    size: [round(sx), round(sz)],
                    ...(Array.isArray(mine.owners) ? { owners: mine.owners } : {}),
                    ...(Array.isArray(mine.build) ? { build: mine.build } : {}),
                };
                //  where on the walls it was dug, if said (the map): its door there
                const door = op.at ? onWall(place.size, op.at, op.at, false) : null;
                await this.setPlaces(
                    did,
                    place.id,
                    [
                        ...raws.map(r =>
                            r.id === place.id
                                ? {
                                      ...r,
                                      exits: [...((r.exits ?? []) as unknown[]), { name: way, to: id, back }],
                                      ...(door ? { spots: { ...((r.spots ?? {}) as Record<string, unknown>), [`exit:${way}`]: [round(door.x), round(door.z)] } } : {}),
                                  }
                                : r
                        ),
                        dug,
                    ],
                    `dug ${way} to ${id}`,
                    [place.id, id]
                );
                return r('build.dug', { way, title: titleText, x: sx, z: sz }, [id]);
            }
            case 'undig': {
                //  the place a way out of here leads to, and the way, gone:
                //  only one of the hub's own, empty of people and things, with
                //  no other way in or out; kept as versions, so it can come back
                if (drafting) {
                    return r('build.undig.draft');
                }
                const way = (op.exit ?? '').trim().toLowerCase();
                const exit = place.exits.find(e => e.name === way);
                if (!way || !exit) {
                    return way ? r('build.exit.unknown', { name: way }) : r('build.usage.undig');
                }
                const there = this.deps.world.place(exit.to);
                if (!there || exit.board || there.owner || there.draftOf) {
                    return r('build.undig.notOne', { way });
                }
                const title = there.title;
                if (0 === this.store.rawPlaces().findIndex(x => (x as { id?: string }).id === there.id)) {
                    return r('build.undig.entry');
                }
                if (!this.deps.rights.mayBuild(me, there.id)) {
                    return r('build.mayNot', { place: title });
                }
                const raws = this.sp.rawPlaces() as Record<string, unknown>[];
                //  any other way in or out but the one back here
                const others = raws.filter(x => x.id !== place.id && x.id !== there.id && ((x.exits ?? []) as { to?: string }[]).some(e => e.to === there.id));
                const itsOwn = ((raws.find(x => x.id === there.id)?.exits ?? []) as { to?: string }[]).filter(e => e.to !== place.id);
                if (others.length || itsOwn.length || there.gates?.length) {
                    return r('build.undig.joined', { place: title });
                }
                if (this.store.instances(there.id).filter(isBuilt).length) {
                    return r('build.undig.things', { place: title });
                }
                if ([...this.deps.world.where.values()].some(s => s.place === there.id)) {
                    return r('build.undig.people', { place: title });
                }
                await this.setPlaces(
                    did,
                    place.id,
                    raws
                        .filter(x => x.id !== there.id)
                        .map(x => {
                            if (x.id !== place.id) {
                                return x;
                            }
                            const spots = { ...((x.spots ?? {}) as Record<string, unknown>) };
                            delete spots[`exit:${way}`];
                            const { spots: _, ...rest } = x;
                            return {
                                ...rest,
                                exits: ((x.exits ?? []) as { to?: string }[]).filter(e => e.to !== there.id),
                                ...(Object.keys(spots).length ? { spots } : {}),
                            };
                        }),
                    `undug ${way}: ${there.id}`,
                    [place.id]
                );
                return r('build.undug', { way, place: title });
            }
            case 'exit': {
                const exitName = (op.name ?? '').trim().toLowerCase();
                if (!exitName || (!op.remove && !op.to && !op.rename)) {
                    return r('build.usage.exit');
                }
                const raws = this.sp.rawPlaces() as Record<string, unknown>[];
                if (op.rename) {
                    //  a way out renamed, its door where it stands: this place's
                    //  own exit, or the way back another place's exit gave it
                    const to = op.rename.trim().toLowerCase();
                    if (!/^[a-z0-9][a-z0-9 -]{0,23}$/.test(to)) {
                        return r('build.usage.exit');
                    }
                    if (place.exits.some(e => e.name === to)) {
                        return r('build.exit.taken', { name: to });
                    }
                    const mine = raws.find(x => x.id === place.id)!;
                    const own = ((mine.exits ?? []) as { name?: string }[]).some(e => e.name === exitName);
                    const fromBack = raws.find(x => ((x.exits ?? []) as { to?: string; back?: string }[]).some(e => e.to === place.id && e.back === exitName));
                    if (!own && !fromBack) {
                        return r('build.exit.unknown', { name: exitName });
                    }
                    const spots = { ...((mine.spots ?? {}) as Record<string, unknown>) };
                    if (spots[`exit:${exitName}`]) {
                        spots[`exit:${to}`] = spots[`exit:${exitName}`];
                        delete spots[`exit:${exitName}`];
                    }
                    await this.setPlaces(
                        did,
                        place.id,
                        raws.map(x => {
                            if (x.id === place.id) {
                                return {
                                    ...x,
                                    ...(own ? { exits: ((x.exits ?? []) as { name?: string }[]).map(e => (e.name === exitName ? { ...e, name: to } : e)) } : {}),
                                    ...(Object.keys(spots).length ? { spots } : {}),
                                };
                            }
                            if (!own && x === fromBack) {
                                return { ...x, exits: ((x.exits ?? []) as { to?: string; back?: string }[]).map(e => (e.to === place.id && e.back === exitName ? { ...e, back: to } : e)) };
                            }
                            return x;
                        }),
                        `exit ${exitName} renamed ${to}`,
                        [place.id, ...(fromBack && !own ? [String(fromBack.id)] : [])]
                    );
                    return r('build.exit.renamed', { name: exitName, to });
                }
                if (!op.remove) {
                    const to = this.placeNamed(op.to!);
                    if (!to) {
                        return r('build.place.unknown', { name: op.to! });
                    }
                    if (!this.deps.rights.mayBuild(me, to.id)) {
                        return r('build.mayNot', { place: to.title });
                    }
                    const back = op.back?.trim().toLowerCase() || undefined;
                    await this.setPlaces(
                        did,
                        place.id,
                        raws.map(r => (r.id === place.id ? { ...r, exits: [...((r.exits ?? []) as unknown[]), { name: exitName, to: to.id, ...(back ? { back } : {}) }] } : r)),
                        `exit ${exitName} to ${to.id}`,
                        [place.id, to.id]
                    );
                    return r('build.exit.added', { name: exitName, to: to.title });
                }
                const mine = raws.find(r => r.id === place.id)!;
                const exits = ((mine.exits ?? []) as { name?: string }[]).filter(e => e.name !== exitName);
                //  a way back another place gave: taken from that place
                const fromBack = raws.find(r => ((r.exits ?? []) as { to?: string; back?: string }[]).some(e => e.to === place.id && e.back === exitName));
                if (exits.length === ((mine.exits ?? []) as unknown[]).length && !fromBack) {
                    return r('build.exit.unknown', { name: exitName });
                }
                await this.setPlaces(
                    did,
                    place.id,
                    raws.map(r => {
                        if (r.id === place.id) {
                            return { ...r, exits };
                        }
                        if (r === fromBack) {
                            return {
                                ...r,
                                exits: ((r.exits ?? []) as Record<string, unknown>[]).map(e => {
                                    if (e.to === place.id && e.back === exitName) {
                                        const { back: _, ...rest } = e;
                                        return rest;
                                    }
                                    return e;
                                }),
                            };
                        }
                        return r;
                    }),
                    `exit ${exitName} removed`,
                    [place.id]
                );
                return r('build.exit.removed', { name: exitName });
            }
            case 'gate':
                return this.gateEdit(did, op, place, here, t);
            case 'builders': {
                if (!op.sets) {
                    const now = this.deps.rights.hubPlace(place.id)?.build ?? [];
                    return r('build.builders', { place: placeName, sets: now.join(', ') || t('build.none') });
                }
                this.deps.rights.setBuilders(place.id, op.sets, did);
                return r('build.builders', { place: placeName, sets: op.sets.join(', ') || t('build.none') });
            }
            //  its moderators (H48 step 4): kick, silence and respawn there
            case 'moderators': {
                if (!op.sets) {
                    const now = this.deps.rights.hubPlace(place.id)?.mods ?? [];
                    return r('build.moderators', { place: placeName, sets: now.join(', ') || t('build.none') });
                }
                this.deps.rights.setModerators(place.id, op.sets, did);
                return r('build.moderators', { place: placeName, sets: op.sets.join(', ') || t('build.none') });
            }
        }
        return r('build.unknown', { name });
    }

    //  ---- gates (gates.ts)

    private get asks(): GateAsks {
        return new GateAsks(this.store.db, this.now);
    }

    //  |gate|'s look as |op| changes it: its frame, how far back it's set,
    //  what fills it; or why not
    private dressed<G extends Pick<Gate, 'frame' | 'inset' | 'round' | 'fill'>>(did: string, gate: G, op: EditOp, t: T): G | EditReply {
        const r = replier(t);
        const next: G = { ...gate };
        if (undefined !== op.look) {
            const name = op.look.trim().toLowerCase();
            delete next.frame;
            if (name && 'none' !== name) {
                const picked = this.deps.library?.(name, op.variant, 'model', did) ?? null;
                if (!picked) {
                    return r('build.look.unknown', { name, n: op.variant ?? 0 });
                }
                next.frame = { name: picked.name, n: picked.n };
            }
            //  how far back it's set and its shape went with the one before
            if (next.frame?.name !== gate.frame?.name) {
                delete next.inset;
                delete next.round;
            }
        }
        if (undefined !== op.inset) {
            if (op.inset < 0 || op.inset > MaxInset) {
                return r('build.gate.inset', { max: MaxInset });
            }
            next.inset = round(op.inset);
        }
        if (undefined !== op.round) {
            next.round = op.round;
        }
        const fill: GateFill = { ...(gate.fill ?? {}) };
        if (undefined !== op.fill) {
            const word = op.fill.trim().toLowerCase();
            delete fill.picture;
            delete fill.effect;
            delete fill.moves;
            if ('usual' === word || !word) {
                delete fill.colour;
                delete fill.opacity;
            } else if ('none' === word) {
                delete fill.colour;
                fill.opacity = 0;
            } else {
                //  (one filled again after none: seen again)
                if (0 === fill.opacity) {
                    delete fill.opacity;
                }
                if ((FillEffects as readonly string[]).includes(word)) {
                    fill.effect = word as GateFill['effect'];
                } else if ('plain' !== word) {
                    const picked = this.deps.library?.(word, undefined === op.look ? op.variant : undefined, 'picture', did) ?? null;
                    if (!picked) {
                        return r('build.gate.fill.unknown', { name: word, effects: FillEffects.join(', ') });
                    }
                    fill.picture = { name: picked.name, n: picked.n };
                }
            }
        }
        if (undefined !== op.colour) {
            const said = op.colour.trim().toLowerCase();
            const hex = said && 'none' !== said ? colourOf(said) : null;
            if (said && 'none' !== said && !hex) {
                return r('tool.colour.unknown', { colour: op.colour, colours: Object.keys(Colours).join(', ') });
            }
            delete fill.colour;
            if (hex) {
                fill.colour = hex;
            }
        }
        if (undefined !== op.opacity) {
            if (op.opacity < 0 || op.opacity > 100) {
                return r('build.gate.opacity');
            }
            fill.opacity = round(op.opacity / 100);
        }
        if (undefined !== op.moves) {
            const how = op.moves.trim().toLowerCase();
            delete fill.moves;
            if ((FillMoves as readonly string[]).includes(how)) {
                fill.moves = how as GateFill['moves'];
            } else if (how && 'still' !== how) {
                return r('build.gate.moves', { ways: ['still', ...FillMoves].join(', ') });
            }
        }
        delete next.fill;
        if (Object.keys(fill).length) {
            next.fill = fill;
        }
        return next;
    }

    //  /gate, the gate edit: one made from here to another place (asked of
    //  its owners where |did| doesn't build there), or one here changed
    private async gateEdit(did: string, op: EditOp, place: Place, here: Point, t: T): Promise<EditReply> {
        const r = replier(t);
        const name = (op.name ?? '').trim().toLowerCase();
        const outline = outlineOf(place.size);
        const spots = this.layoutFor(place).spots;
        if (op.to) {
            const far = this.placeNamed(op.to);
            if (!far) {
                return r('build.place.unknown', { name: op.to });
            }
            const size = { width: round(op.width ?? GateSize.width), height: round(op.height ?? Math.min(GateSize.height, place.height ?? DefaultHeight)) };
            const want = outline.nearest(op.at ?? here);
            const spot = fitGate(place, spots, size, [want.wall], want.at);
            if (!spot) {
                return r('build.gate.noRoom', { place: place.title });
            }
            const dressed = this.dressed(did, {} as Pick<Gate, 'frame' | 'inset' | 'round' | 'fill'>, op, t);
            if ('said' in dressed) {
                return dressed;
            }
            const see = !!op.see || false === op.pass;
            const near: GateAsk['gate'] = {
                name: name || gateName(place, far.id),
                title: (op.title ?? '').trim() || (dressed.frame ? withArticle(dressed.frame.name, 'a') : t('build.gate.title')),
                ...spot,
                ...size,
                ...(see ? { see: true } : {}),
                ...(false === op.pass ? { pass: false } : {}),
                ...dressed,
            };
            if (this.deps.rights.mayBuild({ did }, far.id)) {
                return this.joinGate(did, place, far, near, null, t);
            }
            //  asked: checked as it would be made now, then kept waiting
            const trial = this.gatePair(place, far, near);
            if (!trial) {
                return r('build.gate.noRoom', { place: far.title });
            }
            const config = { ...this.deps.config, space: { ...this.deps.config.space, places: trial.raws } } as HubConfig;
            placesOf(config);
            const asks = this.asks;
            if (asks.list().filter(a => a.by === did && !(a.from === place.id && a.to === far.id)).length >= MaxAsks) {
                return r('build.gate.asks', { max: MaxAsks });
            }
            const ask = asks.add(did, place.id, far.id, near);
            for (const who of this.deps.world.where.keys()) {
                if (who !== did && this.deps.rights.owns({ did: who }, far.id)) {
                    this.tellAsk(who, ask);
                }
            }
            return r('build.gate.asked', { place: far.title });
        }
        const gate = name ? findGate(place, name) : null;
        if (!gate) {
            return name ? r('build.gate.unknown', { name }) : r('build.usage.gate');
        }
        const far = this.deps.world.place(gate.to.place);
        const isFar = (g: Record<string, unknown>, id: unknown) => id === gate.to.place && g.name === gate.to.gate;
        const isThis = (g: Record<string, unknown>, id: unknown) => id === place.id && g.name === gate.name;
        const farTitle = far?.title ?? gate.to.place;
        const touched = [...new Set([place.id, gate.to.place])];
        const raws = this.sp.rawPlaces() as Record<string, unknown>[];
        if (op.remove) {
            //  both sides of it: either place's builders may close it
            await this.setPlaces(
                did,
                place.id,
                raws.map(x => {
                    const was = (x.gates ?? []) as Record<string, unknown>[];
                    const kept = was.filter(g => !isThis(g, x.id) && !isFar(g, x.id));
                    if (kept.length === was.length) {
                        return x;
                    }
                    const { gates: _, ...without } = x;
                    return kept.length ? { ...x, gates: kept } : without;
                }),
                `gate ${gate.name} to ${gate.to.place} removed`,
                touched
            );
            return r('build.gate.removed', { title: cap(withArticle(gate.title, 'the')), place: farTitle });
        }
        const { to: _, ...own } = gate;
        const dressed = this.dressed(did, own, op, t);
        if ('said' in dressed) {
            return dressed;
        }
        const next = dressed;
        if (undefined !== op.title) {
            const said = op.title.trim();
            if (!said || said.length > MaxTitle) {
                return r('build.name.long', { max: MaxTitle });
            }
            next.title = said;
        }
        //  seen or gone through is the same from both sides, so it's for
        //  whoever builds on both
        const through = undefined !== op.see || undefined !== op.pass;
        if (through) {
            if (!this.deps.rights.mayBuild({ did }, gate.to.place)) {
                return r('build.gate.both', { place: farTitle });
            }
            const pass = op.pass ?? passable(gate);
            const see = !pass || (op.see ?? !!gate.see);
            delete next.see;
            delete next.pass;
            Object.assign(next, see ? { see: true } : {}, pass ? {} : { pass: false });
        }
        const sized = undefined !== op.width || undefined !== op.height;
        if (op.at || sized) {
            next.width = round(op.width ?? gate.width);
            next.height = round(op.height ?? gate.height);
            const want = op.at ? outline.nearest(op.at) : { wall: gate.wall, at: gate.at };
            const spot = fitGate(place, spots, next, [want.wall], want.at, gate.name);
            if (!spot) {
                return r('build.gate.noRoom', { place: place.title });
            }
            Object.assign(next, spot);
        }
        if (JSON.stringify(next) === JSON.stringify(own)) {
            return r('build.usage.gate');
        }
        await this.setPlaces(
            did,
            place.id,
            raws.map(x => {
                if (!Array.isArray(x.gates) || !touched.includes(String(x.id))) {
                    return x;
                }
                return {
                    ...x,
                    gates: (x.gates as Record<string, unknown>[]).map(g => {
                        if (isThis(g, x.id)) {
                            return { ...next, to: gate.to };
                        }
                        if (through && isFar(g, x.id)) {
                            const { see: _s, pass: _p, ...rest } = g;
                            return { ...rest, ...(next.see ? { see: true } : {}), ...(false === next.pass ? { pass: false } : {}) };
                        }
                        return g;
                    }),
                };
            }),
            `gate ${gate.name} ${op.at ? 'moved' : 'changed'}`,
            through ? touched : [place.id]
        );
        const the = cap(withArticle(next.title, 'the'));
        return op.at ? r('build.gate.moved', { title: the, wall: next.wall }) : r('build.gate.changed', { title: the });
    }

    //  The hub's places with |near| made in |place| and its other side in
    //  |far|, a twin or small; null where that has no room for it
    private gatePair(place: Place, far: Place, near: GateAsk['gate']): { raws: unknown[]; small: boolean } | null {
        //  (one from a place to itself: the near side already on its wall)
        const same = far.id === place.id;
        const there = same ? { ...far, gates: [...(far.gates ?? []), { ...near, to: { place: far.id, gate: '' } }] } : far;
        const spot = farSide(there, this.layoutFor(far).spots, near);
        if (!spot) {
            return null;
        }
        const small = spot.width !== near.width || spot.height !== near.height;
        const farName = gateName(there, place.id);
        const other = {
            name: farName,
            title: near.title,
            ...spot,
            ...(near.see ? { see: true } : {}),
            ...(false === near.pass ? { pass: false } : {}),
            //  a twin looks as this one does; a small one is plain
            ...(small ? {} : { ...(undefined !== near.inset ? { inset: near.inset } : {}), ...(undefined !== near.round ? { round: near.round } : {}), ...(near.fill ? { fill: near.fill } : {}) }),
            to: { place: place.id, gate: near.name },
        };
        const mine = { ...near, to: { place: far.id, gate: farName } };
        const raws = (this.store.rawPlaces() as Record<string, unknown>[]).map(x => {
            const more = [...(x.id === place.id ? [mine] : []), ...(x.id === far.id ? [other] : [])];
            return more.length ? { ...x, gates: [...((x.gates ?? []) as unknown[]), ...more] } : x;
        });
        return { raws, small };
    }

    //  |near| made, both sides, by |did|: at once, or as |ask| was accepted
    private async joinGate(did: string, place: Place, far: Place, near: GateAsk['gate'], ask: GateAsk | null, t: T): Promise<EditReply> {
        const r = replier(t);
        const pair = this.gatePair(place, far, near);
        if (!pair) {
            return r('build.gate.noRoom', { place: far.title });
        }
        await this.setPlaces(did, ask ? far.id : place.id, pair.raws, `gate ${near.name} from ${place.id} to ${far.id}${ask ? `, asked by ${ask.by}` : ''}`, [...new Set([place.id, far.id])]);
        const code = ask ? 'build.gates.accepted' : 'build.gate.made';
        return r(pair.small ? `${code}.small` : code, { from: place.title, place: far.title, name: near.name });
    }

    //  /gates: those waiting for |did|'s yes, and their own; /gates accept
    //  3, refuse 3 (or their own taken back)
    private async gatesEdit(did: string, rest: string, t: T): Promise<EditReply> {
        const r = replier(t);
        const m = /^(accept|refuse)\s+(\S+)$/i.exec(rest.trim());
        if (rest.trim() && !m) {
            return r('build.usage.gates');
        }
        if (!m) {
            const asks = this.asksFor(did);
            if (!asks.length) {
                return { ...r('build.gates.none'), asks };
            }
            const lines = asks.map(a => t(a.mine ? 'build.gates.line.mine' : 'build.gates.line', { id: a.id.slice(1), who: a.who, title: a.title, from: a.from, to: a.to }));
            return { ...said('build.gates', [...lines, t('build.usage.gates')].join('\n')), asks };
        }
        const ask = this.asks.get(m[2]!);
        const owns = !!ask && this.deps.rights.owns({ did }, ask.to);
        if (!ask || (!owns && ask.by !== did)) {
            return r('build.gates.unknown', { id: m[2]! });
        }
        const from = this.deps.world.place(ask.from);
        const to = this.deps.world.place(ask.to);
        const names = { title: ask.gate.title, from: from?.title ?? ask.from, place: to?.title ?? ask.to };
        const tellAsker = (key: string) => this.deps.tell?.(ask.by, accept => this.deps.strings.t(this.deps.strings.choose([], accept), key, names));
        if ('refuse' === m[1]!.toLowerCase()) {
            this.asks.remove(ask.id);
            if (ask.by === did) {
                return r('build.gates.withdrawn', names);
            }
            tellAsker('build.gates.told.refused');
            return r('build.gates.refused', names);
        }
        if (!owns) {
            return r('build.mayNot', { place: names.place });
        }
        //  still theirs to make, on their side, with its places still there
        if (!from || !to || !this.deps.rights.mayBuild({ did: ask.by }, from.id)) {
            this.asks.remove(ask.id);
            return r('build.gates.gone', names);
        }
        //  where it was asked for, or as near as there's room now; its name
        //  another's if that was taken meanwhile
        const spot = fitGate(from, this.layoutFor(from).spots, ask.gate, [ask.gate.wall], ask.gate.at);
        if (!spot) {
            return r('build.gate.noRoom', { place: from.title });
        }
        const near = { ...ask.gate, ...spot, name: nameFree(from, ask.gate.name) ? ask.gate.name : gateName(from, to.id) };
        const done = await this.joinGate(did, from, to, near, ask, t);
        if (done.ok) {
            this.asks.remove(ask.id);
            tellAsker('build.gates.told.accepted');
        }
        return done;
    }

    //  The gates waiting for |did|: as an owner of where they'd lead, or
    //  their own
    asksFor(did: string): AskInfo[] {
        const title = (id: string) => this.deps.world.place(id)?.title ?? id;
        return this.asks
            .list()
            .filter(a => a.by === did || this.deps.rights.owns({ did }, a.to))
            .map(a => ({ id: a.id, who: this.nameOf(a.by), from: title(a.from), to: title(a.to), title: a.gate.title, ...(a.by === did ? { mine: true as const } : {}) }));
    }

    private asksField(did: string): { asks?: AskInfo[] } {
        const asks = this.asksFor(did);
        return asks.length ? { asks } : {};
    }

    //  An owner told of |ask|, once
    private askTold = new Set<string>();
    private tellAsk(who: string, ask: GateAsk): void {
        const key = `${who} ${ask.id}`;
        if (!this.deps.tell || this.askTold.has(key)) {
            return;
        }
        this.askTold.add(key);
        const title = (id: string) => this.deps.world.place(id)?.title ?? id;
        this.deps.tell(who, accept =>
            this.deps.strings.t(this.deps.strings.choose([], accept), 'build.gates.told', { id: ask.id.slice(1), who: this.nameOf(ask.by), title: ask.gate.title, from: title(ask.from), to: title(ask.to) })
        );
    }

    //  |did| came into the world: told of any gate waiting for their yes
    //  (once their stream is up)
    arrived(did: string): void {
        const waiting = this.asks.list().filter(a => a.by !== did && this.deps.rights.owns({ did }, a.to));
        if (waiting.length) {
            const later = this.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(3000, () => waiting.forEach(a => this.tellAsk(did, a)));
        }
    }

    //  |at| in |place|: inside its walls, on or above its floor, to the cm
    private exactly(place: Place, at: { x: number; y?: number; z: number }): Point {
        const top = place.height ?? DefaultHeight;
        //  down to a weightless sphere's bottom, else the floor
        const low = lowOf(place.size, (place.physics ?? DefaultPhysics).mode);
        return inside(place.size, point(at.x, at.z, Math.min(Math.max(at.y ?? 0, low), top)));
    }

    //  ---- reading what's typed into edits (§8.7: the text commands are a
    //  translation into space.edit)

    private async parse(did: string, name: string, rest: string, place: Place, units: UnitSystem | undefined, t: T): Promise<EditOp | EditReply> {
        const r = replier(t);
        switch (name) {
            case 'make': {
                const m = /^(\S+)\s*(.*)$/.exec(rest);
                const kind = (m?.[1] ?? '').toLowerCase();
                if (!m || !kind) {
                    return r('build.usage.make', { kinds: Kinds.join(', ') });
                }
                //  a kit's name (step 5c), the longest start of the words that
                //  names one, then one of its sizes: /make hole small by the door
                if (!Kinds.includes(kind as Kind)) {
                    const words = rest.trim().split(/\s+/);
                    for (let n = Math.min(words.length, 6); n >= 1; n--) {
                        const kit = this.kitsFor(did).find(k => k.name === plainName(words.slice(0, n).join(' ')));
                        if (!kit) {
                            continue;
                        }
                        let more = words.slice(n);
                        const sized = more[0] && kit.data.sizes?.[more[0].toLowerCase()] ? more[0].toLowerCase() : undefined;
                        if (sized) {
                            more = more.slice(1);
                        }
                        const { head, tail, up } = splitNamed(more.join(' '));
                        return { op: 'make', kit: kit.id, ...(sized ? { sized } : {}), ...(unquote(head) ? { title: unquote(head) } : {}), ...(tail ? { near: tail } : {}), ...(up ? { up } : {}) };
                    }
                }
                //  a tool: /make tool paint|inflate|grab ["NAME"] [by FEATURE]
                let more = m[2] ?? '';
                let tool: string | undefined;
                if ('tool' === kind) {
                    const w = /^(paint|inflate|inflator|grab|grabber)\b\s*(.*)$/i.exec(more);
                    tool = w ? w[1]!.toLowerCase().replace(/^inflator$/, 'inflate').replace(/^grabber$/, 'grab') : 'paint';
                    more = w ? w[2]! : more;
                }
                const { head, tail, up } = splitNamed(more);
                return { op: 'make', kind, ...(tool ? { tool } : {}), title: unquote(head), ...(tail ? { near: tail } : {}), ...(up ? { up } : {}) };
            }
            case 'paint': {
                //  /paint THING COLOUR: its own colour (10d; a paint gun in
                //  hand paints in play instead)
                const m = /^(.+?)\s+(\S+)$/.exec(rest);
                const thing = m ? this.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.paint', { colours: Object.keys(Colours).join(', ') });
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                return { op: 'facts', thing: thing.id, colour: /^(none|plain)$/i.test(m[2]!) ? '' : m[2]! };
            }
            case 'inflate':
            case 'deflate': {
                //  its own size, a quarter bigger or smaller (10d)
                const thing = this.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(rest) }) : r('build.usage.inflate');
                }
                const box = (thing.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
                const k = 'inflate' === name ? InflateStep : 1 / InflateStep;
                return { op: 'facts', thing: thing.id, size: { x: cm(box.x * k), y: cm(box.y * k), z: cm(box.z * k) } };
            }
            case 'model': {
                //  /model THING NAME [N], or /model THING none (looks step c)
                const found = this.thingAndRest(did, place.id, rest);
                if (!found) {
                    return r('build.usage.model');
                }
                const m = /^(.+?)(?:\s+(\d{1,2}))?$/.exec(unquote(found.rest));
                if (!m) {
                    return r('build.usage.model');
                }
                return { op: 'facts', thing: found.thing.id, look: m[1]!, ...(m[2] ? { variant: Number(m[2]) } : {}) };
            }
            case 'floor':
            case 'walls':
            case 'scene': {
                //  /floor NAME [N], /walls NAME [N], /scene NAME [N], none for the hub's (the
                //  "?" forms are answered before here)
                const m = /^(.+?)(?:\s+(\d{1,2}))?$/.exec(unquote(rest).trim());
                if (!m) {
                    return r(`build.usage.${name}`);
                }
                return { op: 'surface', surface: name, look: m[1]!, ...(m[2] ? { variant: Number(m[2]) } : {}) };
            }
            case 'sky': {
                //  /sky COLOUR, /sky none: the colour behind the place in 3D
                const said = unquote(rest).trim();
                return said ? { op: 'surface', surface: 'sky', colour: said } : r('build.usage.sky', { colours: Object.keys(Colours).join(', ') });
            }
            case 'grid':
            case 'tint': {
                //  /grid on|off: the place's lines in 3D; /tint on|off: its
                //  walls' tint
                const said = unquote(rest).trim().toLowerCase();
                return 'on' === said || 'off' === said ? { op: 'surface', surface: name, colour: said } : r(`build.usage.${name}`);
            }
            case 'shape': {
                //  /shape here rectangle|octagon|round [4|8]: the place's own
                //  (round with four walls, or eight)
                const here = /^here\s+(\S+)(?:\s+(\d+)(?:\s+walls?)?)?$/i.exec(rest);
                if (here) {
                    const said = here[1]!.toLowerCase();
                    const walls = here[2];
                    if (walls && !(['round', 'sphere'].includes(said) && ['4', '8'].includes(walls))) {
                        return r('build.usage.placeShape');
                    }
                    return { op: 'size', shape: '8' === walls ? `${said}8` : said };
                }
                //  /shape THING ball|box|cylinder|rod|cone|dart|none
                const found = this.thingAndRest(did, place.id, rest);
                return found ? { op: 'facts', thing: found.thing.id, shape: unquote(found.rest) } : r('build.usage.shape', { shapes: Shapes.join(', ') });
            }
            case 'doorway':
            case 'window': {
                //  /doorway PARTITION [at M] [wide M] [high M], /window the
                //  same with [sill M]: an opening added to a partition, at so
                //  far along it from its middle (east when it faces north)
                const unit = String.raw`\s*(?:m|metres?|meters?|cm|ft|feet|foot|'|in|inch|inches|")?`;
                const opts = new RegExp(String.raw`\s+((?:(?:at|wide|high|sill)\s+-?\d+(?:\.\d+)?` + unit + String.raw`\s*)+)$`, 'i').exec(' ' + rest);
                const named = (opts ? (' ' + rest).slice(0, opts.index) : rest).trim();
                if (!named) {
                    return r('build.usage.doorway');
                }
                const thing = this.findThing(did, place.id, named, 'partition');
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(named) });
                }
                //  each in the builder's units unless one is typed (as /size)
                const get = (k: string) => {
                    const m = new RegExp(String.raw`\b${k}\s+(-?)(\d+(?:\.\d+)?` + unit + ')', 'i').exec(opts?.[1] ?? '');
                    if (!m) {
                        return undefined;
                    }
                    const n = 0 === Number.parseFloat(m[2]!) ? 0 : lengthOf(m[2]!, units ?? 'metric');
                    return null === n ? undefined : (m[1] ? -n : n);
                };
                const win = 'window' === name;
                const added: Opening = { at: get('at') ?? 0, width: get('wide') ?? (win ? 1.2 : 1), height: get('high') ?? (win ? 1.2 : 2.1), sill: get('sill') ?? (win ? 0.9 : 0) };
                return { op: 'facts', thing: thing.id, openings: [...((thing.data.openings as Opening[] | undefined) ?? []), added] };
            }
            case 'openings': {
                //  /openings PARTITION none: its doorways and windows taken away
                const m = /^(.+?)\s+none$/i.exec(rest.trim());
                if (!m) {
                    return r('build.usage.doorway');
                }
                const thing = this.findThing(did, place.id, m[1]!, 'partition');
                return thing ? { op: 'facts', thing: thing.id, openings: [] } : r('build.thing.unknown', { name: unquote(m[1]!) });
            }
            case 'heights': {
                //  /heights THING true|raised: a globe's satellites' heights
                const found = this.thingAndRest(did, place.id, rest);
                return found ? { op: 'facts', thing: found.thing.id, heights: unquote(found.rest) } : r('build.usage.heights');
            }
            case 'connect': {
                //  /connect THING to SOURCE: its data input (a globe's
                //  orbits, H50), the hub's for now
                const m = /^(.+?)\s+to\s+(.+)$/i.exec(rest);
                const thing = m ? this.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.connect');
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const to = unquote(m[2]!).trim().toLowerCase().replace(/^the\s+/, '');
                return { op: 'facts', thing: thing.id, node: to };
            }
            case 'disconnect': {
                //  /disconnect THING: its data input left unconnected
                const thing = rest ? this.findThing(did, place.id, rest) : null;
                return thing ? { op: 'facts', thing: thing.id, node: 'none' } : rest ? r('build.thing.unknown', { name: unquote(rest) }) : r('build.usage.connect');
            }
            case 'satellites': {
                //  /satellites THING stations gps ...|all|none: the groups a
                //  globe shows
                const found = this.thingAndRest(did, place.id, rest);
                return found && unquote(found.rest).trim() ? { op: 'facts', thing: found.thing.id, satellites: unquote(found.rest) } : r('build.usage.satellites', { groups: Object.keys(SatelliteWords).join(', ') });
            }
            case 'wakes': {
                //  /wakes THING near|room: when a thing that wakes wakes
                const found = this.thingAndRest(did, place.id, rest);
                return found ? { op: 'facts', thing: found.thing.id, wakes: unquote(found.rest) } : r('build.usage.wakes');
            }
            case 'react': {
                //  /react THING when thrown colour random; when used glow
                //  toggle; when landed say Boing!; /react THING none (10e)
                const m = /^(.+?)\s+(when\s+[\s\S]+|none|nothing)$/i.exec(rest);
                const thing = m ? this.findThing(did, place.id, m[1]!) : this.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(m ? m[1]! : rest) }) : r('build.usage.react');
                }
                if (!m) {
                    return r('build.facts.reacts', { thing: cap(withArticle(title(thing), 'the')), list: this.reactsWords((thing.data.reacts as Reaction[] | undefined) ?? [], t) });
                }
                if (/^(none|nothing)$/i.test(m[2]!)) {
                    return { op: 'facts', thing: thing.id, reacts: [] };
                }
                //  added to what it has
                const list = [...((thing.data.reacts as Reaction[] | undefined) ?? [])];
                for (const part of m[2]!.split(/\s*;\s*/).filter(Boolean)) {
                    const x = /^when\s+(thrown|landed|taken|picked up|dropped|put down|used|painted)\s+(colou?r|glow|light|grow|shrink|say)\s*([\s\S]*)$/i.exec(part.trim());
                    if (!x) {
                        return r('build.usage.react');
                    }
                    const on = x[1]!.toLowerCase().replace('picked up', 'taken').replace('put down', 'dropped');
                    const doing = x[2]!.toLowerCase().replace('color', 'colour').replace('light', 'glow');
                    const value = x[3]!.trim() || ('glow' === doing ? 'toggle' : '');
                    const one = reactionOf({ on, do: doing, ...(value ? { value } : {}) });
                    if (!one) {
                        return r('build.usage.react');
                    }
                    list.push(one);
                }
                return list.length > MaxReactions ? r('build.react.limit', { max: MaxReactions }) : { op: 'facts', thing: thing.id, reacts: list };
            }
            case 'flight': {
                //  /flight THING lift N, drift N (10e)
                const m = /^(.+?)\s+((?:lift|drift)\b[\s\S]*)$/i.exec(rest);
                const thing = m ? this.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.flight');
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const op: EditOp = { op: 'facts', thing: thing.id };
                for (const x of m[2]!.toLowerCase().matchAll(/(lift|drift)\s+(\d+(?:\.\d+)?)/g)) {
                    op[x[1] as 'lift' | 'drift'] = Number(x[2]);
                }
                return undefined === op.lift && undefined === op.drift ? r('build.usage.flight') : op;
            }
            case 'changes': {
                //  /changes THING colour any, size own: what play may change
                const m = /^(.+?)\s+((?:colour|color|size)\b.*)$/i.exec(rest);
                const thing = m ? this.findThing(did, place.id, m[1]!) : null;
                if (!m) {
                    return r('build.usage.changes');
                }
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const changes: { colour?: CarryBy; size?: CarryBy } = {};
                for (const x of m[2]!.toLowerCase().matchAll(/(colou?r|size)\s+(any|anyone|own|builders|none|no one)/g)) {
                    const by: CarryBy = /^any/.test(x[2]!) ? 'any' : /^(own|builders)$/.test(x[2]!) ? 'own' : 'none';
                    changes[/^colo/.test(x[1]!) ? 'colour' : 'size'] = by;
                }
                return Object.keys(changes).length ? { op: 'facts', thing: thing.id, changes } : r('build.usage.changes');
            }
            case 'physics': {
                //  /physics THING weight N [kg], bounce N, drag N (10b)
                const words = rest.split(/\s+/);
                let at = words.findIndex(w => /^(weight|weighs|bounce|bounces|drag)$/i.test(w));
                if (at < 1) {
                    return r('build.usage.physics');
                }
                const thing = this.findThing(did, place.id, words.slice(0, at).join(' '));
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(words.slice(0, at).join(' ')) });
                }
                const op: EditOp = { op: 'facts', thing: thing.id };
                const tail = words.slice(at).join(' ').toLowerCase().replace(/,/g, ' ');
                for (const m of tail.matchAll(/(weight|weighs|bounce|bounces|drag)\s+(\d+(?:\.\d+)?)\s*(kg|g|lb|lbs|pounds?|kilos?|grams?)?/g)) {
                    const n = Number(m[2]);
                    if (/^weigh/.test(m[1]!)) {
                        const unit = m[3] ?? 'kg';
                        op.weight = /^(g|grams?)$/.test(unit) ? n / 1000 : /^(lb|lbs|pounds?)$/.test(unit) ? n * 0.4536 : n;
                    } else if (/^bounce/.test(m[1]!)) {
                        op.bounce = n;
                    } else {
                        op.drag = n;
                    }
                }
                return undefined === op.weight && undefined === op.bounce && undefined === op.drag ? r('build.usage.physics') : op;
            }
            case 'carry': {
                //  /carry THING any|own|none [to home|hub|anywhere|PLACE, PLACE]
                const m = /^(.+?)\s+(any|anyone|everyone|own|builders|none|no one|nobody)(?:\s+to\s+(.+))?$/i.exec(rest);
                if (!m) {
                    return r('build.usage.carry');
                }
                const thing = this.findThing(did, place.id, m[1]!);
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(m[1]!) });
                }
                const w = m[2]!.toLowerCase();
                const by: CarryBy = /^(any|anyone|everyone)$/.test(w) ? 'any' : /^(own|builders)$/.test(w) ? 'own' : 'none';
                const to = (m[3] ?? '').trim().toLowerCase();
                let leaves: Carry['leaves'] = 'home';
                if (/^(anywhere|any)$/.test(to)) {
                    leaves = 'any';
                } else if (/^(the hub|hub|the hub's places|hub places)$/.test(to)) {
                    leaves = 'hub';
                } else if (to && !/^(home|its room|here)$/.test(to)) {
                    const ids: string[] = [];
                    for (const name of to.split(/\s*(?:,|\band\b)\s*/).filter(Boolean)) {
                        const p = this.placeNamed(unquote(name));
                        if (!p) {
                            return r('build.place.unknown', { name: unquote(name) });
                        }
                        ids.push(p.id);
                    }
                    leaves = ids;
                }
                return { op: 'facts', thing: thing.id, carry: { by, leaves } };
            }
            case 'kit': {
                //  /kit NAME from THING; /kit NAME size SIZE W by H by D, or
                //  remove; /kit NAME remove; /kit NAME (what it is)
                const from = /^(.+?)\s+from\s+(.+)$/i.exec(rest);
                if (from) {
                    const thing = this.findThing(did, place.id, from[2]!);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(from[2]!) });
                    }
                    return { op: 'kit', name: unquote(from[1]!), thing: thing.id };
                }
                const sz = /^(.+?)\s+size\s+(\S+)\s+(.+)$/i.exec(rest);
                if (sz) {
                    if (/^remove$/i.test(sz[3]!.trim())) {
                        return { op: 'kit', name: unquote(sz[1]!), sized: sz[2]!.toLowerCase(), remove: true };
                    }
                    const three = /^(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)$/i.exec(sz[3]!.trim());
                    const [x, y, z] = three ? [three[1]!, three[2]!, three[3]!].map(v => lengthOf(v, units)) : [null, null, null];
                    if (null == x || null == y || null == z) {
                        return r('build.usage.kit');
                    }
                    return { op: 'kit', name: unquote(sz[1]!), sized: sz[2]!.toLowerCase(), size: { x, y, z } };
                }
                const gone = /^(.+?)\s+remove$/i.exec(rest);
                if (gone) {
                    return { op: 'kit', name: unquote(gone[1]!), remove: true };
                }
                return rest ? { op: 'kits', name: unquote(rest) } : r('build.usage.kit');
            }
            case 'move': {
                //  /move THING up N: its height above the floor (4b)
                const high = /^(.+?)\s+up\s+(\d+(?:\.\d+)?\s*(?:m|ft|feet|foot|metres?|meters?)?)$/i.exec(rest);
                if (high) {
                    const thing = this.findThing(did, place.id, high[1]!);
                    const y = lengthOf(high[2]!, units);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(high[1]!) });
                    }
                    if (null === y) {
                        return r('build.usage.move');
                    }
                    const at = (thing.data.at ?? point(0, 0)) as Point;
                    return { op: 'move', thing: thing.id, at: { x: at.x, y, z: at.z } };
                }
                const { head, tail, up } = splitAt(rest);
                const thing = this.findThing(did, place.id, head);
                if (!thing) {
                    return head ? r('build.thing.unknown', { name: unquote(head) }) : r('build.usage.move');
                }
                if (!tail) {
                    return r('build.usage.move');
                }
                return { op: 'move', thing: thing.id, near: tail, ...(up ? { up } : {}) };
            }
            case 'turn': {
                const to = /^(.*?)\s+(?:to|toward|towards|to face)\s+(.+)$/i.exec(rest);
                if (to) {
                    const thing = this.findThing(did, place.id, to[1]!);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(to[1]!) });
                    }
                    return { op: 'move', thing: thing.id, toward: to[2]! };
                }
                const words = rest.split(/\s+/);
                for (const n of [2, 1]) {
                    if (words.length > n) {
                        const f = facingFrom(words.slice(-n).join(' '));
                        if (null !== f) {
                            const text = words.slice(0, -n).join(' ');
                            const thing = this.findThing(did, place.id, text);
                            if (!thing) {
                                return r('build.thing.unknown', { name: unquote(text) });
                            }
                            return { op: 'move', thing: thing.id, facing: snap15(f) };
                        }
                    }
                }
                return r('build.usage.turn');
            }
            case 'tilt': {
                //  /tilt THING forward|back|left|right N, or level (step 5b)
                const lv = /^(.+?)\s+(?:level|upright|straight)$/i.exec(rest);
                const by = /^(.+?)\s+(forwards?|back(?:wards?)?|left|right)(?:\s+(-?\d+)(?:\s*(?:°|degrees?))?)?$/i.exec(rest);
                const found = lv ?? by;
                if (!found) {
                    return r('build.usage.tilt');
                }
                const thing = this.findThing(did, place.id, found[1]!);
                if (!thing) {
                    return r('build.thing.unknown', { name: unquote(found[1]!) });
                }
                if (lv) {
                    return { op: 'move', thing: thing.id, tilt: { forward: 0, side: 0 } };
                }
                const was = (thing.data.tilt as Tilt | undefined) ?? { forward: 0, side: 0 };
                const n = by![3] ? Number(by![3]) : 15;
                const way = by![2]!.toLowerCase();
                const tilt = /^forward/.test(way)
                    ? { forward: n, side: was.side }
                    : /^back/.test(way)
                      ? { forward: -n, side: was.side }
                      : 'right' === way
                        ? { forward: was.forward, side: n }
                        : { forward: was.forward, side: -n };
                return { op: 'move', thing: thing.id, tilt };
            }
            case 'describe': {
                const m = /^(\S+)\s+([\s\S]+)$/.exec(rest);
                if (m && 'here' === m[1]!.toLowerCase()) {
                    return { op: 'set', here: true, description: m[2]!.trim() };
                }
                const found = this.thingAndRest(did, place.id, rest);
                return found ? { op: 'set', thing: found.thing.id, description: found.rest } : r('build.usage.describe');
            }
            case 'rename': {
                //  /rename here "NAME": the place itself
                const here = /^here\s+(.+)$/i.exec(rest.trim());
                if (here) {
                    return { op: 'set', here: true, title: unquote(here[1]!) };
                }
                const found = this.thingAndRest(did, place.id, rest);
                return found ? { op: 'set', thing: found.thing.id, title: unquote(found.rest) } : r('build.usage.rename');
            }
            case 'write': {
                const found = this.thingAndRest(did, place.id, rest, 'sign');
                return found ? { op: 'set', thing: found.thing.id, text: found.rest } : r('build.usage.write');
            }
            case 'remove': {
                const thing = this.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? r('build.thing.unknown', { name: unquote(rest) }) : r('build.usage.remove');
                }
                return { op: 'remove', thing: thing.id };
            }
            case 'dynamic': {
                const said = rest.trim().toLowerCase();
                return 'on' === said || 'off' === said ? { op: 'dynamic', on: 'on' === said } : r('build.usage.dynamic');
            }
            case 'board': {
                //  /board NAME here, /board NAME loose
                const m = /^(\S+)\s+(here|loose)$/i.exec(unquote(rest).trim());
                return m ? { op: 'board', name: m[1]!, ...('loose' === m[2]!.toLowerCase() ? { remove: true } : {}) } : r('build.usage.board');
            }
            case 'start': {
                //  /start here [facing WAY], /start none
                const m = /^(?:(none)|here(?:\s+facing\s+(\S+))?)$/i.exec(rest.trim());
                const facing = m?.[2] ? facingFrom(m[2]) : undefined;
                if (!m || null === facing) {
                    return r('build.usage.start');
                }
                return m[1] ? { op: 'start', remove: true } : { op: 'start', ...(undefined !== facing ? { facing } : {}) };
            }
            case 'feature': {
                const m = /^(.*?)(?:\s+(remove))?$/i.exec(rest);
                const fname = plainName(unquote(m?.[1] ?? ''));
                if (!fname || !FeatureNameRe.test(fname)) {
                    return r('build.usage.feature');
                }
                return { op: 'feature', name: fname, ...(m?.[2] ? { remove: true } : {}) };
            }
            case 'size': {
                //  a thing's (step 5b): WIDTH by HEIGHT by DEPTH
                const three = /^(.+?)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)\s+(?:by|x)\s+(\d+(?:\.\d+)?\s*[a-z'"]*)$/i.exec(rest);
                if (three && 'here' !== three[1]!.toLowerCase()) {
                    const thing = this.findThing(did, place.id, three[1]!);
                    if (!thing) {
                        return r('build.thing.unknown', { name: unquote(three[1]!) });
                    }
                    const [x, y, z] = [three[2]!, three[3]!, three[4]!].map(v => lengthOf(v, units));
                    if (null == x || null == y || null == z) {
                        return r('build.usage.sizeThing');
                    }
                    return { op: 'facts', thing: thing.id, size: { x, y, z } };
                }
                const m = /^here\s+(.+?)\s+(?:by|x)\s+(.+?)(?:\s+(?:high|tall)\s+(.+))?$/i.exec(rest);
                const x = m ? lengthOf(m[1]!, units) : null;
                const z = m ? lengthOf(m[2]!, units) : null;
                const h = m?.[3] ? lengthOf(m[3], units) : undefined;
                if (!m || null === x || null === z || null === h) {
                    return r('build.usage.size');
                }
                return { op: 'size', x, z, ...(undefined !== h ? { height: h } : {}) };
            }
            case 'dig': {
                const m = /^(\S+)\s+(.+?)(?:\s+(\S+(?:\s*(?:m|ft|feet|foot|metres?|meters?))?)\s+(?:by|x)\s+(\S+(?:\s*(?:m|ft|feet|foot|metres?|meters?))?))?$/i.exec(rest);
                if (!m) {
                    return r('build.usage.dig');
                }
                const x = m[3] ? lengthOf(m[3], units) : 12;
                const z = m[4] ? lengthOf(m[4], units) : 8;
                const titleText = unquote(m[2]!);
                if (!titleText || null === x || null === z) {
                    return r('build.usage.dig');
                }
                //  "/dig north 5 by 4": a size, not a name; it needs one
                const sized = /^(\S+)\s+(?:by|x)\s+(\S+)$/i.exec(titleText);
                if (!/^["“]/.test(m[2]!.trim()) && sized && null !== lengthOf(sized[1]!, units) && null !== lengthOf(sized[2]!, units)) {
                    return r('build.dig.noName', { way: m[1]!.toLowerCase(), size: titleText });
                }
                return { op: 'dig', exit: m[1]!.toLowerCase(), title: titleText, x, z };
            }
            case 'gate':
                return this.parseGate(rest, place, units, t);
            case 'exit': {
                const add = /^add\s+(.+?)\s+to\s+(.+?)(?:\s+back\s+(.+))?$/i.exec(rest);
                const remove = /^remove\s+(.+)$/i.exec(rest);
                if (add) {
                    const to = this.placeNamed(unquote(add[2]!));
                    if (!to) {
                        return r('build.place.unknown', { name: unquote(add[2]!) });
                    }
                    return { op: 'exit', name: unquote(add[1]!).toLowerCase(), to: to.id, ...(add[3] ? { back: unquote(add[3]).toLowerCase() } : {}) };
                }
                if (remove) {
                    return { op: 'exit', name: unquote(remove[1]!).toLowerCase(), remove: true };
                }
                //  /exit rename OLD NEW
                const renaming = /^rename\s+("[^"]+"|\S+)\s+(?:to\s+)?("[^"]+"|.+)$/i.exec(rest.trim());
                if (renaming) {
                    return { op: 'exit', name: unquote(renaming[1]!).toLowerCase(), rename: unquote(renaming[2]!).toLowerCase() };
                }
                return r('build.usage.exit');
            }
            case 'undig': {
                //  /undig WAY: the place that way, and its door, gone
                return rest.trim() ? { op: 'undig', exit: rest.trim().toLowerCase() } : r('build.usage.undig');
            }
            case 'builders': {
                if (!rest) {
                    return { op: 'builders' };
                }
                const sets = await this.setsFrom(rest, t, false);
                return isReply(sets) ? sets : { op: 'builders', sets };
            }
            case 'moderators': {
                if (!rest) {
                    return { op: 'moderators' };
                }
                const sets = await this.setsFrom(rest, t, false);
                return isReply(sets) ? sets : { op: 'moderators', sets };
            }
        }
        return r('build.unknown', { name });
    }

    //  A draft command's line, as its edit
    //  /gate [NAME] to PLACE, or /gate NAME and what to change of it
    private parseGate(rest: string, place: Place, units: UnitSystem | undefined, t: T): EditOp | EditReply {
        const r = replier(t);
        const usage = r('build.usage.gate');
        const make = /^(?:(.+?)\s+)?to\s+(.+)$/i.exec(rest);
        const change = /^(.+?)\s+(remove|size|wall|frame|fill|colour|color|opacity|moves|inset|round|see|window|title)\b\s*(.*)$/i.exec(rest);
        if (!change) {
            return make ? { op: 'gate', to: unquote(make[2]!), ...(make[1] ? { name: unquote(make[1]) } : {}) } : usage;
        }
        const op: EditOp = { op: 'gate', name: unquote(change[1]!).toLowerCase() };
        const what = change[2]!.toLowerCase();
        const value = change[3]!.trim();
        //  a library name, then perhaps its number: neon torii 2
        const numbered = /^(.+?)\s+(\d{1,2})$/.exec(value);
        const named = { name: unquote(numbered ? numbered[1]! : value), ...(numbered ? { variant: Number(numbered[2]) } : {}) };
        const onOff = /^(on|off)$/i.test(value) ? 'on' === value.toLowerCase() : null;
        switch (what) {
            case 'remove':
                return value ? usage : { ...op, remove: true };
            case 'size': {
                const [w, h] = value.split(/\s+(?:by|x)\s+/i).map(v => lengthOf(v, units));
                return w && h ? { ...op, width: w, height: h } : usage;
            }
            case 'wall': {
                const m = /^(\S+)(?:\s+at\s+(-?)\s*(.+))?$/i.exec(value);
                const o = outlineOf(place.size);
                const wall = (m?.[1] ?? '').toLowerCase();
                const along = m?.[3] ? lengthOf(m[3], units) : 0;
                if (!m || !o.has(wall) || null === along) {
                    return usage;
                }
                const half = o.halfOf(wall);
                const s = o.spot(wall, Math.max(-half, Math.min(half, m[2] ? -along : along)));
                return { ...op, at: { x: s.x, z: s.z } };
            }
            case 'frame':
                return named.name ? { ...op, look: named.name, ...(named.variant ? { variant: named.variant } : {}) } : usage;
            case 'fill':
                return named.name ? { ...op, fill: named.name, ...(named.variant ? { variant: named.variant } : {}) } : usage;
            case 'colour':
            case 'color':
                return value ? { ...op, colour: value } : usage;
            case 'opacity': {
                const n = Number(value.replace(/%$/, ''));
                return value && Number.isFinite(n) ? { ...op, opacity: n } : usage;
            }
            case 'moves':
                return value ? { ...op, moves: value } : usage;
            case 'inset': {
                const m = lengthOf(value, units);
                return null === m ? usage : { ...op, inset: m };
            }
            case 'round':
                return null === onOff ? usage : { ...op, round: onOff };
            case 'see':
                return null === onOff ? usage : { ...op, see: onOff };
            case 'window':
                return null === onOff ? usage : { ...op, pass: !onOff };
            default:
                return value ? { ...op, title: unquote(value) } : usage;
        }
    }

    private async parseDraft(name: string, rest: string, t: T): Promise<EditOp | EditReply> {
        if ('share' === name || 'team' === name) {
            const sets = await this.setsFrom(rest, t, true);
            return isReply(sets) ? sets : { op: name, sets };
        }
        if ('keep' === name) {
            const k = /^(mine|theirs|both)\s+(.+)$/i.exec(rest.trim());
            return k ? { op: 'keep', which: k[1]!.toLowerCase(), name: unquote(k[2]!) } : said('draft.keep.usage', t('draft.keep.usage'));
        }
        return { op: name };
    }

    //  Sets of people as typed: groups, DIDs and @handles (looked up), or
    //  "none"; |check|ed as sets as they're read
    private async setsFrom(rest: string, t: T, check: boolean): Promise<string[] | EditReply> {
        const words = rest.split(/[\s,]+/).filter(Boolean);
        const sets: string[] = [];
        if (1 === words.length && 'none' === words[0]!.toLowerCase()) {
            return sets;
        }
        for (const w of words) {
            if (w.startsWith('@')) {
                if (!this.deps.resolveHandle) {
                    return said('build.handles.no', t('build.handles.no'));
                }
                sets.push(await this.deps.resolveHandle(w.slice(1)));
            } else {
                if (check) {
                    parseSet(w);
                }
                sets.push(w);
            }
        }
        return sets;
    }

    //  ---- drafts (step 3b)

    private async draftCommand(did: string, op: EditOp, place: Place, lang: string, t: T): Promise<EditReply> {
        const r = replier(t);
        const name = op.op;
        const drafts = this.deps.drafts;
        if (!drafts) {
            return r('draft.none.hub');
        }
        if ('drafts' === name) {
            const mine = drafts.all().filter(d => d.owner === did || this.named(did, d.team));
            return mine.length
                ? r('draft.list', {
                      list: mine
                          .map(d => {
                              const title = this.deps.world.place(d.place)?.title ?? d.place;
                              return d.owner === did ? `${title} (${changes(d)})` : t('draft.list.team', { place: title, changes: changes(d), lead: d.owner });
                          })
                          .join(', '),
                  })
                : r('draft.list.none');
        }
        if (place.owner) {
            return r('build.boardRoom', { board: place.owner });
        }
        const found = this.draftFor(did, place.id);
        const draft = found?.data ?? null;
        const lead = found?.owner ?? did;
        if ('draft' === name) {
            if (draft && lead !== did) {
                return r('draft.status.team', { place: place.title, lead, changes: changes(draft) });
            }
            if (draft) {
                const status = r('draft.status', { place: place.title, changes: changes(draft), shared: draft.shared.join(', ') || t('build.none') });
                const clashes = mergeDraft(this.store, draft).clashes.length;
                return clashes ? { ...status, said: `${status.said} ${t('draft.status.clashes', { count: clashes })}` } : status;
            }
            const full = this.draftsFull(did, t);
            if (full) {
                return full;
            }
            drafts.start(did, place.id, this.store.versionOf(place.id));
            this.deps.changed?.();
            return r('draft.started', { place: place.title });
        }
        if (!draft) {
            return r('draft.notOpen', { place: place.title });
        }
        //  what only the draft's builder does: its team doesn't
        if (lead !== did && ['discard', 'share', 'team'].includes(name)) {
            return r('draft.leadOnly', { lead });
        }
        if ('discard' === name) {
            const had = Object.keys(draft.places ?? {}).length > 0;
            drafts.remove(did, place.id);
            this.dropKits(did, place.id);
            this.undos.delete(`${did} draft`);
            if (had) {
                this.reload();
            }
            this.deps.changed?.();
            return r('draft.discarded', { place: place.title });
        }
        if ('share' === name || 'team' === name) {
            //  as sent: groups, DIDs, or @handles looked up here
            const sets: string[] = [];
            for (const w of op.sets ?? []) {
                if (w.startsWith('@')) {
                    if (!this.deps.resolveHandle) {
                        return r('build.handles.no');
                    }
                    sets.push(await this.deps.resolveHandle(w.slice(1)));
                } else {
                    parseSet(w);
                    sets.push(w);
                }
            }
            if ('team' === name) {
                //  those taken off it stop building in it at once
                draft.team = sets;
                drafts.save(did, draft);
                this.putOut(draft);
                this.deps.changed?.();
                return r('draft.team', { place: place.title, sets: sets.join(', ') || t('build.none') });
            }
            draft.shared = sets;
            drafts.save(did, draft);
            this.putOut(draft);
            this.deps.changed?.();
            return r('draft.shared', { place: place.title, sets: sets.join(', ') || t('build.none') });
        }
        if ('conflicts' === name) {
            const m = mergeDraft(this.store, draft);
            if (!m.clashes.length) {
                return r('draft.conflicts.none', { place: place.title });
            }
            const clashes = m.clashes.map(c => ({
                name: this.clashName(c),
                thing: c.thing,
                mine: this.clashWords(c.thing, c.mine, place, lang, t),
                theirs: this.clashWords(c.thing, c.theirs, place, lang, t),
            }));
            return {
                ...said('draft.conflicts', [
                    t('draft.conflicts', { place: place.title, who: this.othersSince(draft, did).join(', ') || t('build.none') }),
                    ...clashes.map(c => t('draft.conflict.line', { name: c.name, mine: c.mine, theirs: c.theirs })),
                    t('draft.conflicts.how'),
                ].join('\n')),
                clashes,
            };
        }
        if ('keep' === name) {
            return this.keep(did, lead, op, draft, place, t);
        }
        //  publish: what merges goes in; clashes stay in the draft
        if (!this.deps.rights.mayBuild({ did }, place.id)) {
            return r('draft.publish.mayNot', { place: place.title });
        }
        if (!changes(draft)) {
            return r('draft.publish.nothing');
        }
        const store = this.store;
        const m = mergeDraft(store, draft);
        const clashList = m.clashes.map(c => this.clashName(c)).join(', ');
        if (!m.apply.length && !m.adds.length && !m.raw && !m.places.length) {
            if (m.clashes.length) {
                return r('draft.publish.allClash', { count: m.clashes.length, list: clashList });
            }
            drafts.remove(lead, place.id);
            this.publishKits(lead, place.id);
            this.undos.delete(`${did} draft`);
            this.deps.changed?.();
            return r('draft.publish.same', { place: place.title });
        }
        const over = [...new Set(draft.over ?? [])];
        //  the version credits everyone who built in it
        const others = [...new Set([lead, ...(draft.editors ?? [])])].filter(x => x !== did);
        const note = `published a draft${others.length ? ` with ${others.join(', ')}` : ''}${over.length ? `, over changes by ${over.join(', ')}` : ''}`;
        //  places dug in the draft become real, under the ids they had (kept
        //  free of every draft's and real place's when dug), or new ones if
        //  taken since
        const real = store.rawPlaces() as Record<string, unknown>[];
        const renamed = new Map<string, string>();
        const taken = new Set([...real.map(r => String(r.id)), ...this.draftPlaceIds()]);
        for (const r of m.places) {
            if (real.some(x => x.id === r.id)) {
                const id = freshId(String(r.title ?? r.id), taken);
                taken.add(id);
                renamed.set(String(r.id), id);
            }
        }
        const rename = (id: string) => renamed.get(id) ?? id;
        const renameIn = (r: Record<string, unknown>): Record<string, unknown> =>
            renamed.size
                ? { ...r, id: rename(String(r.id)), ...(Array.isArray(r.exits) ? { exits: (r.exits as { to: string }[]).map(e => ({ ...e, to: rename(e.to) })) } : {}) }
                : r;
        const raws = [...real.map(r => (r.id === place.id && m.raw ? m.raw : r)), ...m.places].map(r => renameIn(r as Record<string, unknown>));
        const shapes = new Map(placesOf({ ...this.deps.config, space: { ...this.deps.config.space, places: raws } } as HubConfig).map(p => [p.id, p]));
        const moved: string[] = [];
        store.batch(did, note, () => {
            if (m.raw || m.places.length) {
                store.importPlaces(this.deps.config, raws, did, note);
            }
            for (const a of m.apply) {
                if (!a.mine) {
                    store.removeId(a.id, did, note);
                } else if (!a.theirs) {
                    store.restore(a.mine, did, note);
                } else if (a.mine.type !== a.theirs.type) {
                    //  made a kit's in the draft (step 5c)
                    store.restore(a.mine, did, note);
                } else {
                    store.update(a.id, a.mine.place, a.mine.data, did, note);
                }
            }
            //  things made in the draft: placed again, roughly, if something
            //  now stands where they were
            const takenIn = new Map<string, Point[]>();
            const takenAt = (id: string, shape: Place): Point[] => {
                let list = takenIn.get(id);
                if (!list) {
                    list = [
                        ...store.instances(id).filter(i => isBuilt(i) && i.data.at).map(i => i.data.at as Point),
                        ...Object.values(layoutOf(shape.size, shape.exits.map(e => e.name), this.deps.world.boardsIn(id), shape.spots, (shape.portals ?? []).map(x => x.name)).spots),
                    ];
                    takenIn.set(id, list);
                }
                return list;
            };
            for (const add of m.adds) {
                const where = rename(add.place);
                const shape = shapes.get(where) ?? place;
                const spots = takenAt(where, shape);
                let data = add.data;
                const at = data.at as Point | undefined;
                if (at && spots.some(p => Math.hypot(p.x - at.x, p.z - at.z) < Clear)) {
                    const spot = placeByRule(data.kind as Kind, shape.size, at, spots, (at.y ?? 0) > 1);
                    data = { ...data, at: spot.at, facing: spot.facing, rough: true };
                    moved.push(title(add));
                }
                if (data.at) {
                    spots.push(data.at as Point);
                }
                store.add(add.type, where, data, did, note);
            }
        });
        //  its kits are published with it (step 5c)
        this.publishKits(lead, place.id);
        if (m.clashes.length) {
            afterPublish(store, draft, m);
            drafts.save(lead, draft);
        } else {
            drafts.remove(lead, place.id);
        }
        this.undos.delete(`${did} draft`);
        //  (its own places go from the drafts and come back real: anyone in
        //  one stays; only one renamed, its id taken meanwhile by an
        //  admin's import, puts them back where it was dug from)
        this.reload();
        this.deps.changed?.();
        const done = m.clashes.length
            ? r('draft.published.some', { place: place.title, count: m.clashes.length, list: clashList })
            : r('draft.published', { place: place.title });
        return moved.length ? { ...done, said: `${done.said} ${t('draft.published.moved', { list: moved.join(', ') })}` } : done;
    }

    //  /keep mine|theirs|both THING: one clash settled, in the draft
    private keep(did: string, lead: string, op: EditOp, draft: DraftData, place: Place, t: T): EditReply {
        const r = replier(t);
        const which = (op.which ?? '').toLowerCase();
        if (!['mine', 'theirs', 'both'].includes(which) || !op.name) {
            return r('draft.keep.usage');
        }
        const want = plainName(op.name);
        const clashes = mergeDraft(this.store, draft).clashes;
        const c =
            clashes.find(x => x.key === want || plainName(this.clashName(x)) === want) ?? clashes.find(x => plainName(this.clashName(x)).startsWith(want));
        if (!c) {
            return r('draft.keep.unknown', { name: op.name });
        }
        const name = this.clashName(c);
        draft.bases ??= {};
        if (c.thing) {
            const mine = c.mine as Instance | null;
            if ('theirs' === which) {
                delete draft.things[c.key];
                delete draft.bases[c.key];
            } else if ('mine' === which) {
                draft.bases[c.key] = c.theirs as Instance | null;
            } else {
                if (!mine) {
                    return r('draft.keep.bothGone', { name });
                }
                const id = `d${draft.next++}`;
                draft.things[id] = { ...mine, id, key: null, data: { ...mine.data, rough: true } };
                delete draft.things[c.key];
                delete draft.bases[c.key];
            }
        } else {
            if ('both' === which) {
                return r('draft.keep.bothThings', { name });
            }
            const base = draft.rawBase ?? { id: place.id };
            if ('theirs' === which) {
                draft.raw = withSetting(draft.raw ?? { id: place.id }, c.key, c.theirs);
            }
            draft.rawBase = withSetting(base, c.key, c.theirs);
        }
        if ('mine' === which) {
            draft.over = [...(draft.over ?? []), ...this.othersSince(draft, did)];
        }
        draft.edits++;
        this.deps.drafts!.save(lead, draft);
        this.deps.changed?.();
        return r(`draft.keep.${which}`, { name });
    }

    //  Why |did| can't start a draft now: their own limit, or the hub's for
    //  everyone's (decision 2); null if they can
    private draftsFull(did: string, t: T): EditReply | null {
        const limits = this.deps.config.space.building.limits;
        const drafts = this.deps.drafts!;
        if (drafts.of(did).length >= limits.drafts) {
            return replier(t)('draft.limit', { max: limits.drafts });
        }
        if (drafts.all().length >= limits.draftsOnHub) {
            return replier(t)('draft.hubFull');
        }
        return null;
    }

    //  Who else changed |draft|'s place since it began
    private othersSince(draft: DraftData, did: string): string[] {
        return [...new Set(this.store.history(draft.place).filter(v => v.version > (draft.from ?? draft.base) && v.by !== did).map(v => v.by))];
    }

    //  A clash as its builder names it: the thing, or the setting
    private clashName(c: Clash): string {
        if (c.thing) {
            const i = (c.mine ?? c.theirs) as Instance | null;
            return i ? title(this.resolve(i)) : c.key;
        }
        if ('title' === c.key) {
            return 'name';
        }
        if (c.key.startsWith('spots.exit:')) {
            return `door ${c.key.slice('spots.exit:'.length)}`;
        }
        return c.key.startsWith('features.') ? `feature ${c.key.slice('features.'.length)}` : c.key;
    }

    //  One side of a clash, in words
    private clashWords(thing: boolean, v: unknown, place: Place, lang: string, t: (key: string, args?: Record<string, string | number>) => string): string {
        if (thing) {
            const i = v ? this.resolve(v as Instance) : null;
            if (!i) {
                return t('draft.clash.gone');
            }
            const said = this.sentence(lang, i, place, true);
            return i.data.description ? `${said} "${short(String(i.data.description))}"` : said;
        }
        if (undefined === v || null === v) {
            return t('draft.clash.none');
        }
        return 'string' === typeof v ? `"${short(v)}"` : short(JSON.stringify(v));
    }

    //  Whether |did| is drafting the place they stand in: shown to others
    //  as a mark on them, so pointing at nothing is explained
    drafting(did: string): boolean {
        const s = this.deps.world.where.get(did);
        return !!s && !!this.draftFor(did, s.place);
    }

    //  |state| as |viewer| sees it: their drafts, and those shared with
    //  them, over the real places (each viewer's own; step 3b)
    overlay(viewer: string | null, state: LiveState): LiveState {
        const drafts = this.deps.drafts;
        if (!viewer || !drafts) {
            return state;
        }
        const seen = drafts.all().filter(d => this.sees(viewer, d));
        if (!seen.length) {
            return state;
        }
        let entities = state.entities;
        for (const d of seen) {
            const real = this.deps.world.place(d.place);
            if (!real) {
                continue;
            }
            this.featuresOnce = new Map(); //  as entities()
            this.within.run(new DraftSpace(this.store, d), () => {
                const place = this.draftPlace(real);
                const shapes = new Map<string, Place | null>();
                const shapeOf = (id: string): Place | null => {
                    if (!shapes.has(id)) {
                        const p = this.deps.world.place(id);
                        shapes.set(id, p ? this.draftPlace(p) : null);
                    }
                    return shapes.get(id)!;
                };
                const hidden = new Set(Object.keys(d.things).map(id => `built:${id}`));
                const added = this.sp
                    .instances()
                    .filter(i => i.id in d.things)
                    .map(i => {
                        const where = shapeOf(i.place);
                        return where ? this.entityOf(i, where, 'en', true) : null;
                    })
                    .filter((e): e is BuiltEntity => !!e);
                const zoneId = `zone:${d.place}`;
                entities = [
                    ...entities
                        .filter(e => !hidden.has(e.id))
                        .map(e => {
                            if (e.id !== zoneId || !d.raw) {
                                return e;
                            }
                            const was = (e as { exits?: { name: string; to: string }[] }).exits ?? [];
                            return {
                                ...e,
                                title: place.title,
                                description: place.description,
                                layout: this.layoutFor(place),
                                ...(place.features && Object.keys(place.features).length ? { features: place.features } : { features: undefined }),
                                exits: place.exits.map(x => was.find(w => w.name === x.name) ?? { name: x.name, to: `zone:${x.to}` }),
                            } as typeof e;
                        }),
                    ...added,
                ];
            });
            this.featuresOnce = null;
        }
        return { ...state, entities };
    }

    //  ---- things

    //  The id of the thing in |placeId| titled |text| (as typed), if any
    thingNamed(placeId: string, text: string): string | null {
        return this.findThing(HubActor, placeId, text)?.id ?? null;
    }

    //  The things built in |placeId|, each as it is (a kit's, with what it
    //  follows of its kit)
    private thingsIn(placeId: string): Instance[] {
        return this.sp.instances(placeId).filter(isBuilt).map(i => this.resolve(i));
    }

    private thingsBy(did: string): number {
        return this.sp.instances().filter(i => isBuilt(i) && i.data.by === did).length;
    }

    //  |text| as one of the things here: `it`, an id, or a title
    private findThing(did: string, placeId: string, text: string, kind?: Kind): Instance | null {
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
    private thingAndRest(did: string, placeId: string, text: string, kind?: Kind): { thing: Instance; rest: string } | null {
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
    private taken(place: Place, except: string | null): Point[] {
        const out: Point[] = [];
        for (const [, s] of this.deps.world.where) {
            if (s.place === place.id) {
                out.push(this.deps.world.whereNow(s));
            }
        }
        for (const i of this.thingsIn(place.id)) {
            if (i.id !== except && i.data.at) {
                out.push(i.data.at as Point);
            }
        }
        for (const p of Object.values(this.layoutFor(place).spots)) {
            out.push(p);
        }
        return out;
    }

    //  |thing| (as it is) now |data|: a kit's keeps only what differs from
    //  its kit, and what was taken away (its seats, its lean) as none, so
    //  the kit's doesn't show through
    private change(did: string, placeId: string, thing: Instance, data: Record<string, unknown>, note: string): Instance {
        const raw = this.sp.byId(thing.id) ?? thing;
        const kit = this.kitOfType(raw.type);
        const full = { ...data };
        if (kit) {
            for (const k of Object.keys(this.kitFields(kit, full.sized))) {
                if (!(k in full) && k in Neutral) {
                    full[k] = Neutral[k];
                }
            }
        }
        const after = this.sp.update(thing.id, placeId, this.ownOf(raw.type, full), did, note);
        //  changed by its builders (§10.9): moved, turned or leaned, it's
        //  where they put it; its colour or size, play's change of that goes
        if (this.sp === this.store) {
            const l = this.loose.get(thing.id);
            const differs = (k: string) => stableKey(raw.data[k]) !== stableKey(full[k]);
            if (l && (differs('at') || differs('facing') || differs('tilt'))) {
                this.loose.forget(thing.id);
            } else if (l?.play?.attrs && (differs('colour') || differs('size'))) {
                const attrs = { ...l.play.attrs };
                if (differs('colour')) {
                    delete attrs.colour;
                }
                if (differs('size')) {
                    delete attrs.scale;
                }
                this.loose.set({ ...l, play: { ...l.play, attrs } });
            }
        }
        this.remember(did, { place: placeId, versions: { [placeId]: this.sp.versionOf(placeId) }, thing: { before: raw, id: thing.id } });
        this.last.set(did, thing.id);
        this.deps.changed?.();
        return this.resolve(after);
    }

    //  ---- kits (step 5c, decision 12b; whose, decision 6 of §9.5)

    //  A draft's key, for the kits made in it
    private draftKey(owner: string, place: string): string {
        return `${owner} ${place}`;
    }

    //  The kits |did| may make where they stand: the hub's, and those made
    //  in the draft they build in there
    kitsFor(did: string | null): Kit[] {
        const s = did ? this.deps.world.where.get(did) : null;
        const real = s ? this.deps.world.place(s.place) : null;
        const root = real ? (real.draftOf?.place ?? real.id) : null;
        const found = did && root ? this.draftFor(did, root) : null;
        const key = found && root ? this.draftKey(found.owner, root) : null;
        return this.store.kits().filter(k => !k.draft || k.draft === key);
    }

    private kitInfo(did: string): KitInfo[] {
        return this.kitsFor(did).map(k => ({
            id: k.id,
            name: k.name,
            title: k.data.title,
            kind: k.data.kind,
            ...(k.data.sizes && Object.keys(k.data.sizes).length ? { sizes: Object.keys(k.data.sizes) } : {}),
            ...(k.draft ? { draft: true } : {}),
        }));
    }

    //  The library in words (decision 11): the names suiting |suits| (a
    //  floor, a wall, a kind; all where it's empty), or |name|'s variants
    private librarySaid(did: string, suits: string, name: string, t: T): EditReply {
        const list = (this.deps.libraryList?.(did) ?? []).filter(l => !suits || l.suits.includes(suits));
        if (name) {
            const l = list.find(x => x.name === name);
            if (!l) {
                return said('build.library.unknown', t('build.library.unknown', { name }));
            }
            const lines = l.variants.map(v => t(v.n === l.default ? 'build.library.default' : 'build.library.variant', { n: v.n, words: v.words }));
            return said('build.library.variants', t('build.library.variants', { name: l.name, list: lines.join('; ') }));
        }
        return list.length
            ? said('build.library.names', t('build.library.names', { what: suits || 'everything', list: list.map(l => l.name).join(', ') }))
            : said('build.library.none', t('build.library.none'));
    }

    //  For space.building: the library, where the hub has one (with
    //  |did|'s own uploads still waiting), and what they may upload
    private libraryField(did: string): { library?: LibraryEntry[]; uploads?: UploadRoom } {
        const list = this.deps.libraryList?.(did) ?? [];
        const room = this.deps.uploads?.(did) ?? null;
        return { ...(list.length ? { library: list } : {}), ...(room ? { uploads: room } : {}) };
    }

    //  For space.building: the kits, where there are any
    private kitsField(did: string): { kits?: KitInfo[] } {
        const kits = this.kitInfo(did);
        return kits.length ? { kits } : {};
    }

    //  A kit |did| may make, by id (k3) or name (or the start of one)
    private kitNamed(did: string, text: string): Kit | null {
        const want = plainName(unquote(text));
        const kits = this.kitsFor(did);
        return kits.find(k => k.id === want) ?? kits.find(k => k.name === want) ?? kits.find(k => k.name.startsWith(want)) ?? null;
    }

    private kitOfType(type: string): Kit | null {
        return type.startsWith('kit:') ? this.store.kit(type.slice(4)) : null;
    }

    //  What an instance of |kit| has unless it says otherwise: at a named
    //  size, that size
    private kitFields(kit: Kit, sized?: unknown): Record<string, unknown> {
        const d = kit.data;
        const out: Record<string, unknown> = { kind: d.kind, title: d.title };
        for (const k of ['description', 'text', 'front', 'tilt', 'seats', 'holds', 'openings', 'carry', 'weight', 'bounce', 'drag', 'colour', 'changes', 'tool', 'reacts', 'lift', 'drift', 'look', 'shape', 'globe', 'heights', 'satellites'] as const) {
            if (undefined !== d[k]) {
                out[k] = d[k];
            }
        }
        const size = ('string' === typeof sized ? d.sizes?.[sized] : undefined) ?? d.size;
        if (size) {
            out.size = size;
        }
        return out;
    }

    //  |i| as it is: its kit's under what's its own. A kit gone leaves it
    //  what it has, down to its kind (decision 4)
    private resolve(i: Instance): Instance {
        const kit = this.kitOfType(i.type);
        return kit ? { ...i, data: { ...this.kitFields(kit, i.data.sized), ...i.data } } : i;
    }

    //  |data| as an instance of |type| keeps it: what's the same as its
    //  kit's left out, so it follows the kit there
    private ownOf(type: string, data: Record<string, unknown>): Record<string, unknown> {
        const kit = this.kitOfType(type);
        if (!kit) {
            return data;
        }
        const out = { ...data };
        for (const [k, v] of Object.entries(this.kitFields(kit, data.sized))) {
            if ('kind' !== k && k in out && stableKey(out[k]) === stableKey(v)) {
                delete out[k];
            }
        }
        return out;
    }

    //  A thing's reactions, in words
    private reactsWords(list: Reaction[], t: T): string {
        return list.length ? list.map(x => t('react.line', { on: x.on, do: x.do, value: x.value ?? '' })).join('; ') : t('react.none');
    }

    //  Who may change or remove |kit|: its maker, and the hub's admins (the
    //  places' owner, for the hub's kits)
    private mayChangeKit(did: string, kit: Kit): boolean {
        return kit.data.by === did || this.deps.rights.deps.isAdmin(did);
    }

    //  /kits, or one kit's: what there is to make
    private kitsSaid(did: string, name: string, t: T): EditReply {
        const r = replier(t);
        const kits = this.kitsFor(did);
        const info = this.kitInfo(did);
        if (name) {
            const kit = this.kitNamed(did, name);
            if (!kit) {
                return r('build.kit.unknown', { name });
            }
            const count = this.store.instances().filter(i => i.type === `kit:${kit.id}`).length;
            const sizes = Object.entries(kit.data.sizes ?? {}).map(([n, s]) => `${n} (${s.x} × ${s.y} × ${s.z} m)`);
            const about = r('build.kit.about', {
                kit: kit.name,
                kind: kit.data.kind,
                who: this.nameOf(kit.data.by),
                count,
                sizes: sizes.join(', ') || t('build.none'),
            });
            //  the files it's made of (a globe's), each with its credit
            const files = kit.data.files ?? [];
            const listed = files.length
                ? ` ${t('build.kit.files', { count: files.length, list: files.map(f => `${f.path.split('/').pop()} (${Math.round(f.bytes / 1024).toLocaleString('en')} KB, ${f.credit})`).join('; ') })}`
                : '';
            return { ...about, said: about.said + listed, kits: info.filter(k => k.id === kit.id) };
        }
        if (!kits.length) {
            return r('build.kits.none');
        }
        const list = kits.map(k => `${k.name} (${k.data.kind}${k.data.sizes && Object.keys(k.data.sizes).length ? `: ${Object.keys(k.data.sizes).join(', ')}` : ''}${k.draft ? `, ${t('build.kit.inYourDraft')}` : ''})`);
        return { ...r('build.kits', { list: list.join(', ') }), kits: info };
    }

    //  The kit edit: a kit made from a thing, or changed to be like it; a
    //  named size set or taken away; or the kit taken away
    private kitEdit(did: string, op: EditOp, place: Place, thingOf: (id: string | undefined) => Instance | null, t: T, drafting: boolean): EditReply {
        const r = replier(t);
        const name = plainName(unquote(op.name ?? ''));
        if (!name) {
            return r('build.usage.kit');
        }
        if (!FeatureNameRe.test(name)) {
            return r('build.kit.badName', { name: short(op.name ?? '', 40) });
        }
        const root = place.draftOf?.place ?? place.id;
        const found = drafting ? this.draftFor(did, root) : null;
        const key = found ? this.draftKey(found.owner, root) : null;
        const kit = this.kitsFor(did).find(k => k.name === name) ?? null;
        if (kit && !this.mayChangeKit(did, kit)) {
            return r('build.kit.notYours', { kit: name, who: this.nameOf(kit.data.by) });
        }
        //  a published kit isn't changed from inside a draft
        if (kit && !kit.draft && drafting) {
            return r('build.kit.inDraft', { kit: name });
        }
        if (op.remove && !op.sized) {
            return kit ? this.unkit(did, kit, t) : r('build.kit.unknown', { name });
        }
        if (op.sized) {
            if (!kit) {
                return r('build.kit.unknown', { name });
            }
            const size = op.sized.toLowerCase();
            if (!SizeNameRe.test(size)) {
                return r('build.usage.kit');
            }
            const sizes = { ...(kit.data.sizes ?? {}) };
            if (op.remove) {
                if (!sizes[size]) {
                    return r('build.kit.sizeUnknown', { kit: name, size, sizes: Object.keys(sizes).join(', ') || t('build.none') });
                }
                delete sizes[size];
            } else {
                if (!op.size) {
                    return r('build.usage.kit');
                }
                if (!sizes[size] && Object.keys(sizes).length >= MaxKitSizes) {
                    return r('build.kit.sizes.limit', { max: MaxKitSizes });
                }
                sizes[size] = { x: cm(Math.max(MinThing, op.size.x)), y: cm(Math.max(MinThing, op.size.y)), z: cm(Math.max(MinThing, op.size.z)) };
            }
            const { sizes: _, ...rest } = kit.data;
            this.store.updateKit(kit.id, { data: Object.keys(sizes).length ? { ...rest, sizes } : rest });
            this.remember(did, { place: place.id, versions: {}, kit: { before: kit, id: kit.id } });
            this.deps.changed?.();
            const s = sizes[size];
            return op.remove ? r('build.kit.unsized', { kit: name, size }) : r('build.kit.sized', { kit: name, size, x: s!.x, y: s!.y, z: s!.z });
        }
        const thing = thingOf(op.thing);
        if (!thing) {
            return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.kit');
        }
        const kind = String(thing.data.kind);
        if (kit && kit.data.kind !== kind) {
            return r('build.kit.kind', { kit: name, kind: kit.data.kind, thing: cap(withArticle(title(thing), 'the')) });
        }
        if (!kit) {
            const all = this.store.kits();
            if (all.filter(k => k.data.by === did).length >= MaxKitsEach) {
                return r('build.kit.limit', { max: MaxKitsEach });
            }
            if (all.length >= MaxKits) {
                return r('build.kit.hubFull');
            }
        }
        const d = thing.data as Record<string, unknown> & { sized?: string };
        const raw = this.sp.byId(thing.id) ?? thing;
        //  one made at a named size leaves the kit's own size as it was
        const atSize = kit && raw.type === `kit:${kit.id}` && 'string' === typeof d.sized;
        const tilt = d.tilt as Tilt | undefined;
        const data: KitData = {
            kind,
            title: String(d.title ?? kind),
            ...(d.description ? { description: String(d.description) } : {}),
            ...(d.text ? { text: String(d.text) } : {}),
            ...(atSize ? (kit!.data.size ? { size: kit!.data.size } : {}) : d.size ? { size: d.size as KitData['size'] } : {}),
            ...(d.front ? { front: Number(d.front) } : {}),
            ...(tilt && (tilt.forward || tilt.side) ? { tilt } : {}),
            ...((d.seats as Anchor[] | undefined)?.length ? { seats: d.seats as Anchor[] } : {}),
            ...((d.holds as Anchor[] | undefined)?.length ? { holds: d.holds as Anchor[] } : {}),
            ...((d.openings as Opening[] | undefined)?.length ? { openings: d.openings as Opening[] } : {}),
            ...((d.carry as Carry | undefined) && 'none' !== (d.carry as Carry).by ? { carry: d.carry as Carry } : {}),
            ...('number' === typeof d.weight ? { weight: d.weight } : {}),
            ...('number' === typeof d.bounce ? { bounce: d.bounce } : {}),
            ...('number' === typeof d.drag ? { drag: d.drag } : {}),
            ...('string' === typeof d.colour ? { colour: d.colour } : {}),
            ...(d.changes && Object.keys(d.changes as object).length ? { changes: d.changes as KitData['changes'] } : {}),
            ...('string' === typeof d.tool ? { tool: d.tool } : {}),
            ...((d.reacts as Reaction[] | undefined)?.length ? { reacts: d.reacts as Reaction[] } : {}),
            ...('number' === typeof d.lift ? { lift: d.lift } : {}),
            ...('number' === typeof d.drift ? { drift: d.drift } : {}),
            ...(d.look ? { look: d.look as KitData['look'] } : {}),
            ...('string' === typeof d.shape ? { shape: d.shape } : {}),
            //  a globe (H50), with the files it's made of
            ...('string' === typeof d.globe && (Globes as readonly string[]).includes(d.globe) ? { globe: d.globe, files: globeParts(d.globe) } : {}),
            ...('raised' === d.heights ? { heights: 'raised' } : {}),
            ...(Array.isArray(d.satellites) ? { satellites: d.satellites as string[] } : {}),
            ...(kit?.data.sizes ? { sizes: kit.data.sizes } : {}),
            by: kit ? kit.data.by : did,
            from: { thing: thing.id, place: root, version: this.store.versionOf(root) },
        };
        const made = kit ? this.store.updateKit(kit.id, { data }) : this.store.addKit(name, data, key);
        //  the thing now follows it, keeping only its place (and its size's name)
        const type = `kit:${made.id}`;
        const own = this.ownOf(type, { ...d, ...(atSize ? {} : { sized: undefined }) });
        delete own.sized;
        if (atSize) {
            own.sized = d.sized;
        }
        this.sp.restore({ ...raw, type, data: own }, did, `${kit ? 'kit changed' : 'kit made'}: ${name}`);
        this.remember(did, { place: place.id, versions: { [place.id]: this.sp.versionOf(place.id) }, thing: { before: raw, id: raw.id }, kit: { before: kit, id: made.id } });
        this.last.set(did, thing.id);
        this.deps.changed?.();
        if (kit) {
            const count = this.store.instances().filter(i => i.type === type).length;
            return r('build.kit.updated', { kit: name, count });
        }
        return r('build.kit.made', { kit: name, thing: cap(withArticle(title(thing), 'the')) });
    }

    //  A kit taken away: what was made from it keeps its look and facts as
    //  its own, as things of its kind (not undone)
    private unkit(did: string, kit: Kit, t: T): EditReply {
        const type = `kit:${kit.id}`;
        const space: Space = kit.draft ? this.sp : this.store;
        const made = space.instances().filter(i => i.type === type);
        const bake = (i: Instance): Instance => {
            const { sized: _, ...data } = this.resolve(i).data;
            return { ...i, type: `kind:${kit.data.kind}`, data };
        };
        if (space === this.store) {
            this.store.batch(did, `kit removed: ${kit.name}`, () => {
                for (const i of made) {
                    this.store.restore(bake(i), did, `kit removed: ${kit.name}`);
                }
            });
        } else {
            for (const i of made) {
                space.restore(bake(i), did, `kit removed: ${kit.name}`);
            }
        }
        this.store.removeKit(kit.id);
        //  undoing an edit that made or changed it can't bring it back
        for (const [k, list] of this.undos) {
            this.undos.set(k, list.filter(u => u.kit?.id !== kit.id));
        }
        this.deps.changed?.();
        return replier(t)('build.kit.removed', { kit: kit.name, count: made.length });
    }

    //  The kits made in a draft, published with it: under their names, or
    //  "NAME 2" where one has been taken meanwhile
    private publishKits(owner: string, place: string): void {
        const key = this.draftKey(owner, place);
        const real = new Set(this.store.kits().filter(k => !k.draft).map(k => k.name));
        for (const k of this.store.kits().filter(x => x.draft === key)) {
            let name = k.name;
            for (let n = 2; real.has(name); n++) {
                name = `${k.name.slice(0, 36)} ${n}`;
            }
            real.add(name);
            this.store.updateKit(k.id, { name, draft: null });
        }
    }

    //  The kits made in a draft, gone with it
    private dropKits(owner: string, place: string): void {
        const key = this.draftKey(owner, place);
        for (const k of this.store.kits().filter(x => x.draft === key)) {
            this.store.removeKit(k.id);
        }
    }

    //  ---- carrying (§10, step 10a)

    //  The built things in |placeId| now, as they are: lying there, at home
    //  or away, or held by someone there; real ones only (not a draft's)
    private thingsNowIn(placeId: string): Instance[] {
        const loose = new Map(this.loose.all().map(l => [l.id, l]));
        return this.store
            .instances()
            .filter(isBuilt)
            .flatMap(i => {
                const l = loose.get(i.id);
                if (!l) {
                    return i.place === placeId ? [this.resolve(i)] : [];
                }
                return l.place === placeId ? [this.resolve(this.whereNow(i, l).i)] : [];
            });
    }

    //  Whether |did| may pick up a thing whose home is |home|
    private mayCarry(did: string, carry: Carry | undefined, home: string): boolean {
        const by = carry?.by ?? 'none';
        return 'any' === by || ('own' === by && this.deps.rights.mayBuild({ did }, home));
    }

    //  Why thing |i| (at home in |home|) may not go from |from| into |to|,
    //  as a string key; null if it may. Three yeses (§10.3): the thing, the
    //  place it leaves and the place it enters. Home always takes it back
    private mayGo(i: Instance, home: string, from: string, to: string): string | null {
        if (to === home) {
            return null;
        }
        const there = this.deps.world.place(to);
        const here = this.deps.world.place(from);
        if (!there || there.draftOf) {
            return 'carry.stays.thing';
        }
        const leaves = ((i.data.carry as Carry | undefined)?.leaves ?? 'home') as Carry['leaves'];
        const goes = 'any' === leaves || ('hub' === leaves && !there.owner) || (Array.isArray(leaves) && leaves.includes(to));
        if (!goes) {
            return 'carry.stays.thing';
        }
        if (here && !(here.items ?? DefaultItems).out) {
            return 'carry.stays.out';
        }
        //  a board's rooms take nothing from outside unless its records say
        //  so (§10.3; step 10c: their items)
        if (!(there.items ?? (there.owner ? BoardItems : DefaultItems)).in) {
            return 'carry.stays.in';
        }
        const homes = new Map(this.store.instances().map(x => [x.id, x.place]));
        const visiting = this.loose.in(to).filter(l => l.id !== i.id && homes.get(l.id) !== to).length;
        return visiting >= (there.items ?? DefaultItems).max ? 'carry.stays.full' : null;
    }

    //  Where a thing may go, in words
    private leavesWords(leaves: Carry['leaves'], t: T): string {
        if (Array.isArray(leaves)) {
            return leaves.map(id => this.deps.world.place(id)?.title ?? id).join(', ');
        }
        return t(`carry.leaves.${leaves}`);
    }

    //  Picking up, putting down and sending home (anyone in the world;
    //  sending home, its keepers)
    private async carryEdit(did: string, name: string, rest: string, input: Input, place: Place, t: T): Promise<EditReply> {
        const r = replier(t);
        const world = this.deps.world;
        const here = this.thingsNowIn(place.id);
        const pick = (text: string | undefined, list: Instance[]): Instance | null => {
            const want = plainName(unquote(text ?? ''));
            if (!want) {
                return null;
            }
            if ('it' === want) {
                return list.find(i => i.id === this.last.get(did)) ?? null;
            }
            const named = (i: Instance) => plainName(String(i.data.title ?? ''));
            return list.find(i => i.id === want) ?? list.find(i => named(i) === want) ?? list.find(i => named(i).startsWith(want)) ?? null;
        };
        const text = 'line' in input ? rest.replace(/^up\s+/i, '') : input.op.thing;
        const the = (i: Instance) => withArticle(title(i), 'the');
        if ('use' === name) {
            //  a node terminal used by hand, with no tool held (resource_node.md
            //  §1.2, step 1): its drives, in words
            const heldRaw = this.loose.heldBy(did);
            const holdsTool = !!(heldRaw && this.store.byId(heldRaw.id) && this.resolve(this.store.byId(heldRaw.id)!).data.tool);
            const target = !holdsTool && this.deps.terminalFiles ? pick('line' in input ? rest : (input.op.thing ?? ''), here) : null;
            if (target && target.data.terminal) {
                return said('terminal.shown', this.deps.terminalFiles!(did, `built:${target.id}`));
            }
            return this.useTool(did, input, rest, place, here, pick, t);
        }
        if ('touch' === name) {
            //  using a thing by hand (10e): its reactions to being used, a
            //  light switched; near it
            const thing = pick(text, here);
            if (!thing) {
                return text ? r('build.thing.unknown', { name: unquote(text) }) : r('react.usage.touch');
            }
            const s = this.deps.world.where.get(did)!;
            const me = this.deps.world.whereNow(s);
            const at = thing.data.at as Point;
            //  a globe (H50): its satellites' heights switched, true or
            //  raised, for everyone there (the owner's, 2026-12-22); its
            //  builders' choice is where it starts. Within reach of its
            //  surface, however big it is
            if ('string' === typeof thing.data.globe) {
                const box = thing.data.size as { x: number; y: number; z: number } | undefined;
                const radius = box ? Math.min(box.x, box.y, box.z) / 2 : 0;
                if (Math.hypot(me.x - at.x, me.z - at.z) > TouchReach + radius) {
                    return r('react.far', { thing: the(thing) });
                }
                const set = 'raised' === thing.data.heights ? 'raised' : 'true';
                const was = String(this.loose.get(thing.id)?.play?.attrs?.heights ?? set);
                const next = 'raised' === was ? 'true' : 'raised';
                this.imposeOn(did, thing, { heights: next === set ? undefined : next });
                return r(`react.heights.${next}`, { thing: cap(the(thing)) });
            }
            const reacts = ((thing.data.reacts as Reaction[] | undefined) ?? []).some(x => 'used' === x.on) || 'light' === thing.data.kind;
            if (!reacts) {
                return r('react.nothing', { thing: cap(the(thing)) });
            }
            if (Math.hypot(me.x - at.x, me.z - at.z) > TouchReach) {
                return r('react.far', { thing: the(thing) });
            }
            this.event({ thing: thing.id, event: 'used', by: did, place: place.id, at });
            return r('react.used', { thing: the(thing) });
        }
        if ('drop' === name) {
            //  what a grabber holds out goes first (10d), where it is
            const grabbed = this.loose.grabbedBy(did);
            if (grabbed) {
                const g = this.store.byId(grabbed.id);
                const at = this.grabAt(did) ?? grabbed.at;
                const { grabbed: _, ...attrs } = grabbed.play?.attrs ?? {};
                this.loose.set({ ...grabbed, at: point(at.x, at.z, 0), held: null, since: this.now(), play: { attrs } });
                this.event({ thing: grabbed.id, event: 'dropped', by: did, place: grabbed.place, at });
                this.deps.changed?.();
                return r('carry.dropped', { thing: g ? the(this.resolve(g)) : t('carry.something') });
            }
            const held = this.loose.heldBy(did);
            const thing = held ? this.store.byId(held.id) : null;
            if (!held || !thing) {
                return r('carry.nothing');
            }
            this.putDown(did, held);
            const it = this.resolve(thing);
            this.tellRoom(did, held.place, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'carry.room.dropped', { who: this.nameOf(did), thing: the(it) }));
            return r('carry.dropped', { thing: the(it) });
        }
        if ('home' === name) {
            //  away from home: lying here, or whose home is here
            const homed = this.store
                .instances(place.id)
                .filter(isBuilt)
                .map(i => this.resolve(i));
            const thing = pick(text, [...here, ...homed.filter(h => !here.some(x => x.id === h.id))]);
            if (!thing) {
                return text ? r('build.thing.unknown', { name: unquote(text) }) : r('carry.usage.home');
            }
            const raw = this.store.byId(thing.id)!;
            const l = this.loose.get(thing.id);
            if (!l) {
                return r('carry.atHome', { thing: cap(the(thing)) });
            }
            //  its keepers: the place's owners, who made it, the admins; and
            //  whoever holds it may send it home too
            if (!(this.deps.rights.owns({ did }, raw.place) || raw.data.by === did || l.held === did)) {
                return r('carry.home.mayNot', { thing: the(thing) });
            }
            this.loose.forget(thing.id);
            this.event({ thing: thing.id, event: 'home', by: did, place: raw.place, at: raw.data.at as Point });
            if (l.held && l.held !== did) {
                this.deps.tell?.(l.held, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'carry.sentHome', { thing: the(thing) }));
            }
            this.deps.changed?.();
            return r('carry.home', { thing: cap(the(thing)), place: this.deps.world.place(raw.place)?.title ?? raw.place });
        }
        if ('throw' === name) {
            return this.throwHeld(did, input, rest, place, t);
        }
        if ('copy' === name) {
            //  /copy FILE: a file shared with them, into their own node's inbox
            const file = ('line' in input ? rest : input.op.file ?? '').trim();
            if (!file) {
                return r('copy.usage');
            }
            const done = await this.deps.copyFile?.(did, file);
            return done ? said(done.ok ? 'copy.sent' : 'copy.refused', done.said) : r('copy.none');
        }
        if ('files' === name) {
            //  what the nodes of those here (and the hub's own) share with them
            const text = this.deps.sharedFiles?.(did, place.id) ?? '';
            return text ? said('files.shown', text) : r('files.none');
        }
        if ('interface' === name) {
            //  the room's node interface (resource_node.md §1.2), in words
            const text = this.deps.nodeInterface?.(place.id) ?? '';
            return text ? said('interface.shown', text) : r('interface.none');
        }
        if ('stand' === name) {
            return world.stand(did) ? r('sit.stood') : r('sit.notSitting');
        }
        if ('sit' === name) {
            return this.sitEdit(did, input, text, place, here, pick, t);
        }
        if ('tune' === name) {
            return this.tuneEdit(input, text, place, here, pick, t);
        }
        //  take
        const thing = pick(text, here);
        if (!thing) {
            return text ? r('build.thing.unknown', { name: unquote(text) }) : r('carry.usage.take');
        }
        const raw = this.store.byId(thing.id)!;
        if (!this.mayCarry(did, thing.data.carry as Carry | undefined, raw.place)) {
            return r('carry.cannot', { thing: cap(the(thing)) });
        }
        const l = this.loose.get(thing.id);
        if (l && legAt(l, this.now())) {
            return r('carry.inAir', { thing: cap(the(thing)) });
        }
        if (l?.held === did) {
            return r('carry.already', { thing: the(thing) });
        }
        if (l?.held) {
            return r('carry.held', { thing: cap(the(thing)), who: this.nameOf(l.held) });
        }
        const sitter = world.sittersOn(thing.id).find(x => x.did !== did);
        if (sitter) {
            return r('carry.sat', { thing: cap(the(thing)), who: this.nameOf(sitter.did) });
        }
        const mine = this.loose.heldBy(did);
        if (mine) {
            const other = this.store.byId(mine.id);
            return r('carry.full', { thing: other ? the(this.resolve(other)) : t('carry.something') });
        }
        this.last.set(did, thing.id);
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        const at = thing.data.at as Point;
        if (Math.hypot(me.x - at.x, me.z - at.z) > ReachM) {
            //  too far: walk to it, and take it on arriving
            const why = world.approach(did, `built:${thing.id}`, new Set([`built:${thing.id}`]));
            if (why) {
                return said('carry.cannot.reach', why);
            }
            const walking = world.where.get(did)!;
            const later = this.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(Math.max(0, world.arrivesAt(walking) - this.now()), () => {
                const now = world.where.get(did);
                //  only if they're where the walk took them (as sitting is)
                if (now && now.place === place.id && now.since === walking.since && !this.takeNow(did, thing.id, place.id)) {
                    this.deps.tell?.(did, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'carry.missed', { thing: the(thing) }));
                }
            });
            return r('carry.going', { thing: the(thing) });
        }
        this.takeNow(did, thing.id, place.id);
        return r('carry.taken', { thing: the(thing) });
    }

    //  |did| picks up |id| in |placeId|, if it's still free and they hold
    //  nothing; the room told
    private takeNow(did: string, id: string, placeId: string): boolean {
        const l = this.loose.get(id);
        const s = this.deps.world.where.get(did);
        const raw = this.store.byId(id);
        if (!s || !raw || (l && l.held) || (l && legAt(l, this.now())) || this.loose.heldBy(did) || this.deps.world.sittersOn(id).some(x => x.did !== did)) {
            return false;
        }
        //  one sitting on what they pick up gets up first
        this.deps.world.stand(did);
        const at = l ? l.at : (raw.data.at as Point);
        if (l ? l.place !== placeId : raw.place !== placeId) {
            return false;
        }
        const attrs = l?.play?.attrs;
        this.loose.set({ id, place: placeId, at, facing: l?.facing ?? Number(raw.data.facing ?? 0), held: did, since: this.now(), ...(attrs ? { play: { attrs } } : {}) });
        this.event({ thing: id, event: 'taken', by: did, place: placeId, at });
        const thing = this.resolve(raw);
        this.tellRoom(did, placeId, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'carry.room.taken', { who: this.nameOf(did), thing: withArticle(title(thing), 'the') }));
        this.deps.changed?.();
        return true;
    }

    //  sit (H43 step c): on a thing's seat, |input|'s or the one typed
    //  after its name (from 1), or else the nearest free one; walking over
    //  first when it's out of reach
    //  A player's power and station, as play set them
    private playerOf(id: string): Pick<BuiltEntity, 'player' | 'on' | 'tuned' | 'playingSince'> {
        const t = this.tunes.get(id);
        return {
            player: 'radio',
            on: !!t?.on,
            ...(t?.tuned ? { tuned: t.tuned } : {}),
            ...(t?.on && t.since ? { playingSince: new Date(t.since).toISOString() } : {}),
        };
    }

    //  A player's power and station (resource_node.md §1.2): /tune radio
    //  on, off, next or previous (back); anyone in the room. Stepping turns
    //  it on; the whole room hears the one station
    private tuneEdit(input: Input, text: string | undefined, place: Place, here: Instance[], pick: (text: string | undefined, list: Instance[]) => Instance | null, t: T): EditReply {
        const r = replier(t);
        let named = text;
        let on: boolean | undefined = 'line' in input ? undefined : input.op.on;
        let step: number | undefined = 'line' in input ? undefined : input.op.step;
        if ('line' in input && text) {
            const m = /^(.*\S)\s+(on|off|next|previous|back)$/i.exec(text.trim());
            if (m) {
                named = m[1];
                const w = m[2]!.toLowerCase();
                if ('on' === w || 'off' === w) {
                    on = 'on' === w;
                } else {
                    step = 'next' === w ? 1 : -1;
                }
            }
        }
        const thing = pick(named, here);
        if (!thing) {
            return named ? r('build.thing.unknown', { name: unquote(named) }) : r('tune.usage');
        }
        const the = withArticle(title(thing), 'the');
        if ('radio' !== thing.data.player) {
            return r('tune.notPlayer', { thing: cap(the) });
        }
        const stations = this.deps.stations?.(place.id) ?? [];
        const was = this.tunes.get(thing.id) ?? { on: false };
        const now = { ...was };
        if (undefined === on && undefined === step) {
            on = !now.on;
        }
        if (undefined !== step) {
            now.tuned = stepStation(stations.map(s => s.id), now.tuned, step < 0 ? -1 : 1);
            now.on = true;
        }
        if (undefined !== on) {
            now.on = on;
        }
        if (now.on && !stations.some(s => s.id === now.tuned)) {
            now.tuned = stations[0]?.id;
        }
        //  no more playing in a room than its owners allow (two unless it says)
        if (now.on && !was.on) {
            const max = place.players ?? DefaultPlayers;
            const playing = this.thingsNowIn(place.id).filter(i => i.id !== thing.id && 'radio' === i.data.player && this.tunes.get(i.id)?.on).length;
            if (playing >= max) {
                return r('tune.full', { max });
            }
        }
        //  a station begun again when it's switched on or changed
        if (now.on && (!was.on || now.tuned !== was.tuned)) {
            now.since = this.now();
        }
        this.tunes.set(thing.id, now);
        this.deps.changed?.();
        if (!now.on) {
            return r('tune.off', { thing: cap(the) });
        }
        const station = stations.find(s => s.id === now.tuned);
        return station ? r('tune.on', { thing: cap(the), station: station.name, node: station.id.split('/')[0]! }) : r('tune.none', { thing: cap(the) });
    }

    private sitEdit(did: string, input: Input, text: string | undefined, place: Place, here: Instance[], pick: (text: string | undefined, list: Instance[]) => Instance | null, t: T): EditReply {
        const r = replier(t);
        const world = this.deps.world;
        const the = (i: Instance) => withArticle(title(i), 'the');
        //  typed: "sofa 2", the second seat
        let wanted: number | undefined = 'line' in input ? undefined : input.op.seat;
        let named = text;
        if ('line' in input && text) {
            const m = /^(.*\S)\s+(\d{1,2})$/.exec(text.trim());
            if (m) {
                named = m[1];
                wanted = Number(m[2]) - 1;
            }
        }
        const thing = pick(named, here);
        if (!thing) {
            //  a piece of the room's furniture (a board's room's), by name
            const piece = this.furnitureNamed(named, place);
            if (piece) {
                return this.sitOnFurniture(did, piece, wanted, place, t);
            }
            return named ? r('build.thing.unknown', { name: unquote(named) }) : r('sit.usage');
        }
        const seats = (thing.data.seats as Anchor[] | undefined) ?? [];
        if (!seats.length) {
            return r('sit.noSeat', { thing: cap(the(thing)) });
        }
        const l = this.loose.get(thing.id);
        if (l?.held || (l && legAt(l, this.now()))) {
            return r('sit.moving', { thing: cap(the(thing)) });
        }
        const taken = new Map(world.sittersOn(thing.id).filter(x => x.did !== did).map(x => [x.index, x.did] as [number, string]));
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        let index: number;
        if (undefined !== wanted) {
            if (!Number.isInteger(wanted) || wanted < 0 || wanted >= seats.length) {
                return r('sit.noSuchSeat', { thing: the(thing), count: seats.length });
            }
            if (taken.has(wanted)) {
                return r('sit.taken', { who: this.nameOf(taken.get(wanted)!) });
            }
            index = wanted;
        } else {
            //  the nearest free one
            let best = -1;
            let far = Infinity;
            seats.forEach((_, i) => {
                const at = this.seatAt(thing, i)!.at;
                const d = Math.hypot(at.x - me.x, at.z - me.z);
                if (!taken.has(i) && d < far) {
                    far = d;
                    best = i;
                }
            });
            if (best < 0) {
                return r('sit.full', { thing: cap(the(thing)) });
            }
            index = best;
        }
        this.last.set(did, thing.id);
        const seat = this.seatAt(thing, index)!;
        if (Math.hypot(me.x - seat.at.x, me.z - seat.at.z) > ReachM) {
            //  too far: walk to it, and sit on arriving
            const why = world.approach(did, `built:${thing.id}`, new Set([`built:${thing.id}`]));
            if (why) {
                return said('carry.cannot.reach', why);
            }
            const walking = world.where.get(did)!;
            const later = this.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(Math.max(0, world.arrivesAt(walking) - this.now()), () => {
                const now = world.where.get(did);
                //  only if they're where the walk took them: another move meant they changed their mind
                if (now && now.place === place.id && now.since === walking.since && !this.sitNow(did, thing.id, index, place.id)) {
                    this.deps.tell?.(did, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'sit.missed', { thing: the(thing) }));
                }
            });
            return r('sit.going', { thing: the(thing) });
        }
        return this.sitNow(did, thing.id, index, place.id) ? r('sit.sat', { thing: the(thing) }) : r('sit.missed', { thing: the(thing) });
    }

    //  The piece of |place|'s furniture |text| names ("furniture:sofa" as a
    //  view sends it, or its name, or the start of it); null if none
    private furnitureNamed(text: string | undefined, place: Place): Furniture | null {
        const pieces = place.furniture ?? [];
        const raw = String(text ?? '').trim();
        const want = plainName(unquote(furnitureOfSeat(raw) ?? raw));
        if (!want || !pieces.length) {
            return null;
        }
        return pieces.find(f => f.name === want) ?? pieces.find(f => f.name.startsWith(want)) ?? null;
    }

    //  |did| sits on |piece|'s seat |wanted| (the nearest free one, left
    //  out): walking over first when it's out of reach; the room told
    private sitOnFurniture(did: string, piece: Furniture, wanted: number | undefined, place: Place, t: T): EditReply {
        const r = replier(t);
        const world = this.deps.world;
        const name = withArticle(piece.name, 'the');
        const seats = piece.seats ?? [];
        if (!seats.length) {
            return r('sit.noSeat', { thing: cap(name) });
        }
        const id = `furniture:${piece.name}`;
        const taken = new Map(world.sittersOn(id).filter(x => x.did !== did).map(x => [x.index, x.did] as [number, string]));
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        let index: number;
        if (undefined !== wanted) {
            if (!Number.isInteger(wanted) || wanted < 0 || wanted >= seats.length) {
                return r('sit.noSuchSeat', { thing: name, count: seats.length });
            }
            if (taken.has(wanted)) {
                return r('sit.taken', { who: this.nameOf(taken.get(wanted)!) });
            }
            index = wanted;
        } else {
            let best = -1;
            let far = Infinity;
            seats.forEach((_, i) => {
                const at = furnitureSeatAt(piece, i)!.at;
                const d = Math.hypot(at.x - me.x, at.z - me.z);
                if (!taken.has(i) && d < far) {
                    far = d;
                    best = i;
                }
            });
            if (best < 0) {
                return r('sit.full', { thing: cap(name) });
            }
            index = best;
        }
        const seat = furnitureSeatAt(piece, index)!;
        const sitNow = (): boolean => {
            if (world.sittersOn(id).some(x => x.index === index && x.did !== did) || world.sit(did, { thing: id, index, ...(seat.turning ? { turning: seat.turning } : {}) }, seat.at, seat.facing)) {
                return false;
            }
            this.tellRoom(did, place.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'sit.room.sat', { who: this.nameOf(did), thing: name }));
            this.deps.changed?.();
            return true;
        };
        if (Math.hypot(me.x - seat.at.x, me.z - seat.at.z) > ReachM) {
            //  too far: to a step in front of it, and sitting on arriving
            const f = (seat.facing * Math.PI) / 180;
            const why = world.walk(did, seat.at.x + Math.sin(f) * 0.45, seat.at.z - Math.cos(f) * 0.45);
            if (why) {
                return r('carry.cannot.reach', { why });
            }
            const walking = world.where.get(did)!;
            const later = this.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(Math.max(0, world.arrivesAt(walking) - this.now()), () => {
                const now = world.where.get(did);
                if (now && now.place === place.id && now.since === walking.since && !sitNow()) {
                    this.deps.tell?.(did, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'sit.missed', { thing: name }));
                }
            });
            return r('sit.going', { thing: name });
        }
        return sitNow() ? r('sit.sat', { thing: name }) : r('sit.missed', { thing: name });
    }

    //  |did| sits on |id|'s seat |index| in |placeId|, if it's still free
    //  and still there; the room told
    private sitNow(did: string, id: string, index: number, placeId: string): boolean {
        const world = this.deps.world;
        const raw = this.store.byId(id);
        const l = this.loose.get(id);
        if (!raw || (l ? l.place !== placeId : raw.place !== placeId) || l?.held || (l && legAt(l, this.now()))) {
            return false;
        }
        if (world.sittersOn(id).some(x => x.index === index && x.did !== did)) {
            return false;
        }
        const thing = this.resolve(raw);
        const seat = this.seatAt(thing, index);
        if (!seat || world.sit(did, { thing: id, index, ...(seat.turning ? { turning: seat.turning } : {}) }, seat.at, seat.facing)) {
            return false;
        }
        this.tellRoom(did, placeId, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'sit.room.sat', { who: this.nameOf(did), thing: withArticle(title(thing), 'the') }));
        this.deps.changed?.();
        return true;
    }

    //  Where |thing|'s seat |index| is now, in the place (its anchor, x to
    //  the thing's right, z ahead, turned as the thing faces), and the way
    //  one sitting there faces
    private seatAt(thing: Instance, index: number): { at: Point; facing: number; turning?: Turning } | null {
        const a = ((thing.data.seats as Anchor[] | undefined) ?? [])[index];
        if (!a) {
            return null;
        }
        const l = this.loose.get(thing.id);
        const base = (l ? l.at : thing.data.at) as Point;
        const facing = Number((l ? l.facing : thing.data.facing) ?? 0);
        //  as the 3D view turns a thing (space_3d.js turnOf): its right is
        //  -x and ahead +z, unturned
        const th = Math.PI - (facing * Math.PI) / 180;
        const vx = -a.at.x;
        const vz = a.at.z;
        return {
            at: point(base.x + vx * Math.cos(th) + vz * Math.sin(th), base.z - vx * Math.sin(th) + vz * Math.cos(th), (base.y ?? 0) + a.at.y),
            facing: (((facing + (a.facing ?? 0)) % 360) + 360) % 360,
            ...(a.turning ? { turning: a.turning } : {}),
        };
    }

    //  Those sitting on a seat that has moved, gone, been picked up or
    //  thrown, or lost the seat, stood up (after each edit; and the sweep)
    private checkSeats(): void {
        const world = this.deps.world;
        for (const [did, s] of [...world.where]) {
            if (!s.seat) {
                continue;
            }
            //  a piece of furniture's seat: still there, where it was
            const pieceName = furnitureOfSeat(s.seat.thing);
            if (null !== pieceName) {
                const piece = this.deps.world.place(s.place)?.furniture?.find(f => f.name === pieceName);
                const at = piece && furnitureSeatAt(piece, s.seat.index);
                if (!at || Math.hypot(at.at.x - s.at.x, at.at.z - s.at.z, at.at.y - s.at.y) > 0.05) {
                    world.stand(did);
                }
                continue;
            }
            const raw = this.store.byId(s.seat.thing);
            const l = raw && this.loose.get(raw.id);
            const seat = raw && !l?.held && !(l && legAt(l, this.now())) && (l ? l.place : raw.place) === s.place ? this.seatAt(this.resolve(raw), s.seat.index) : null;
            if (!seat || Math.hypot(seat.at.x - s.at.x, seat.at.z - s.at.z, seat.at.y - s.at.y) > 0.05) {
                world.stand(did);
            }
        }
    }

    //  What |held| is, put down at its holder's feet (or where it was, if
    //  they've gone): on the floor, facing as they do
    private putDown(did: string, held: Loose): void {
        const s = this.deps.world.where.get(did);
        const p = s && s.place === held.place ? this.deps.world.whereNow(s) : held.at;
        this.loose.set({ ...held, at: point(p.x, p.z, 0), facing: s?.facing ?? held.facing, held: null, since: this.now() });
        this.event({ thing: held.id, event: 'dropped', by: did, place: held.place, at: point(p.x, p.z, 0) });
        this.deps.changed?.();
    }

    //  Where a grabber holds a thing out (10d): in front of its holder, the
    //  way they face
    private grabAt(did: string): Point | null {
        const s = this.deps.world.where.get(did);
        if (!s) {
            return null;
        }
        const p = this.deps.world.whereNow(s);
        const f = ((s.facing ?? 0) * Math.PI) / 180;
        const box = this.deps.world.physicsIn(s.place).box;
        const q = outlineOf({ x: box.hx * 2, z: box.hz * 2, ...(box.shape ? { shape: box.shape } : {}) }).inside({ x: p.x + Math.sin(f) * GrabAhead, z: p.z - Math.cos(f) * GrabAhead });
        return point(q.x, q.z, p.y ?? 0);
    }

    //  Whether |did| may change |what| (colour, size) of thing |i| in play
    //  (10d): as it says, none by default; its place's builders for own
    private mayChange(did: string, i: Instance, what: 'colour' | 'size'): boolean {
        const by = ((i.data.changes ?? {}) as Record<string, CarryBy>)[what] ?? 'none';
        const home = this.store.byId(i.id)?.place ?? i.place;
        return 'any' === by || ('own' === by && this.deps.rights.mayBuild({ did }, home));
    }

    //  Play changed |what| of |i| (its row made where there's none: it's at
    //  home, changed); events and the room told
    private imposeOn(did: string, i: Instance, change: Record<string, unknown>): void {
        const l = this.loose.get(i.id);
        const raw = this.store.byId(i.id)!;
        const base: Loose = l ?? { id: i.id, place: raw.place, at: raw.data.at as Point, facing: Number(raw.data.facing ?? 0), held: null, since: this.now() };
        const attrs = { ...(base.play?.attrs ?? {}), ...change };
        for (const k of Object.keys(attrs)) {
            if (undefined === attrs[k]) {
                delete attrs[k];
            }
        }
        this.loose.set({ ...base, play: { ...(base.play ?? {}), attrs } });
        for (const [what, to] of Object.entries(change)) {
            this.event({ thing: i.id, event: 'changed', by: did, place: base.place, at: base.at, what, to });
        }
        this.deps.changed?.();
    }

    //  Using the tool one holds on a thing (10d, §10.9): a paint gun
    //  paints it, an inflator grows or shrinks it, a grabber takes hold of
    //  it from afar. Within reach, as the thing allows, within the hub's
    //  limits; the room told
    private useTool(
        did: string,
        input: Input,
        rest: string,
        place: Place,
        here: Instance[],
        pick: (text: string | undefined, list: Instance[]) => Instance | null,
        t: T
    ): EditReply {
        const r = replier(t);
        const held = this.loose.heldBy(did);
        const toolRaw = held ? this.store.byId(held.id) : null;
        const tool = toolRaw ? (this.resolve(toolRaw).data.tool as Tool | undefined) : undefined;
        if (!tool || !Tools.includes(tool)) {
            return r('tool.none');
        }
        //  the tracer shows connections in the views, not in the world
        if ('trace' === tool) {
            return r('tool.trace');
        }
        //  as sent, or as typed: /paint THING COLOUR, /inflate THING,
        //  /deflate THING, /grab THING (read before this into |rest|)
        let op: EditOp;
        if ('line' in input) {
            op = { op: 'use' };
            let words = rest.trim();
            if ('paint' === tool) {
                const m = /^(.*?)\s+(\S+)$/.exec(words);
                if (m && colourOf(m[2]!)) {
                    op.colour = m[2]!;
                    words = m[1]!;
                }
            }
            if (/^deflate\b/i.test(words)) {
                op.grow = false;
                words = words.replace(/^deflate\s*/i, '');
            }
            op.thing = words;
        } else {
            op = input.op;
        }
        const target = pick(op.thing, here.filter(i => i.id !== held!.id));
        if (!target) {
            return op.thing ? r('build.thing.unknown', { name: unquote(op.thing) }) : r(`tool.usage.${tool}`);
        }
        const s = this.deps.world.where.get(did)!;
        const me = this.deps.world.whereNow(s);
        const at = target.data.at as Point;
        if (Math.hypot(me.x - at.x, me.z - at.z) > ToolReach) {
            return r('tool.far', { thing: withArticle(title(target), 'the'), reach: ToolReach });
        }
        const l = this.loose.get(target.id);
        if (l && legAt(l, this.now())) {
            return r('carry.inAir', { thing: cap(withArticle(title(target), 'the')) });
        }
        const theT = withArticle(title(target), 'the');
        const tell = (key: string, args: Record<string, string | number>) =>
            this.tellRoom(did, place.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), key, { who: this.nameOf(did), thing: theT, ...args }));
        if ('paint' === tool) {
            const c = colourOf(op.colour ?? String(this.resolve(toolRaw!).data.colour ?? ''));
            if (!c) {
                return r('tool.colour.unknown', { colour: op.colour ?? '', colours: Object.keys(Colours).join(', ') });
            }
            if (!this.mayChange(did, target, 'colour')) {
                return r('tool.mayNot.colour', { thing: cap(theT) });
            }
            this.imposeOn(did, target, { colour: c });
            tell('tool.room.painted', { colour: colourName(c) });
            return r('tool.painted', { thing: cap(theT), colour: colourName(c) });
        }
        if ('inflate' === tool) {
            if (!this.mayChange(did, target, 'size')) {
                return r('tool.mayNot.size', { thing: cap(theT) });
            }
            const grow = false !== op.grow;
            const was = Number(l?.play?.attrs?.scale ?? 1);
            const box = (target.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(target.data.kind)] ?? KindSizes.decoration!;
            const top = place.height ?? DefaultHeight;
            //  never past the hub's limits, nor bigger than the room
            const most = Math.min(MaxScale, Math.max(place.size.x, place.size.z) / Math.max(box.x, box.z), top / box.y);
            const scale = Math.round(Math.min(most, Math.max(MinScale, was * (grow ? InflateStep : 1 / InflateStep))) * 100) / 100;
            if (Math.abs(scale - was) < 0.005) {
                return r(grow ? 'tool.biggest' : 'tool.smallest', { thing: cap(theT) });
            }
            this.imposeOn(did, target, { scale: 1 === scale ? undefined : scale });
            tell(grow ? 'tool.room.grown' : 'tool.room.shrunk', {});
            return r(grow ? 'tool.grown' : 'tool.shrunk', { thing: cap(theT), scale: Math.round(scale * 100) });
        }
        //  grab: what may be carried, free, one at a time
        const raw = this.store.byId(target.id)!;
        if (!this.mayCarry(did, target.data.carry as Carry | undefined, raw.place)) {
            return r('carry.cannot', { thing: cap(theT) });
        }
        if (this.loose.grabbedBy(did)) {
            return r('tool.grabbing');
        }
        if (l?.held) {
            return r('carry.held', { thing: cap(theT), who: this.nameOf(l.held) });
        }
        const attrs = { ...(l?.play?.attrs ?? {}), grabbed: true };
        this.loose.set({ id: target.id, place: place.id, at, facing: l?.facing ?? Number(raw.data.facing ?? 0), held: did, since: this.now(), play: { attrs } });
        this.event({ thing: target.id, event: 'taken', by: did, place: place.id, at });
        tell('tool.room.grabbed', {});
        this.deps.changed?.();
        return r('tool.grabbed', { thing: theT });
    }

    //  Throwing what one holds (10b, §10.2): toward a spot (the map: it
    //  lands there, or as near as it can), or a way, up so far and so hard
    //  (3D, text). The view says what it means; the hub works out the
    //  flight, from the thing's physics and the place's, through the gates
    //  it may pass and off the others as off a wall, capped and limited
    private throwHeld(did: string, input: Input, rest: string, place: Place, t: T): EditReply {
        const r = replier(t);
        const world = this.deps.world;
        //  a grabber launches what it holds out (10d), harder, from in front
        const grabbed = this.loose.grabbedBy(did);
        const held = grabbed ?? this.loose.heldBy(did);
        const raw = held ? this.store.byId(held.id) : null;
        if (!held || !raw) {
            return r('carry.nothing.throw');
        }
        const thing = this.resolve(raw);
        const the = withArticle(title(thing), 'the');
        //  what's asked: as sent, or read from what's typed
        let op: EditOp;
        if ('line' in input) {
            const words = rest.toLowerCase().replace(/^(it|the \S+|\S+)\s+(?=(north|south|east|west|up|at|to|toward|towards|far|hard|gently|softly|short|$))/, '');
            const toward = /\b(?:at|to|toward|towards)\s+(.+?)(?:\s+(far|hard|gently|softly|short))?$/.exec(words);
            const strength = /\b(far|hard)\b/.test(words) ? 1 : /\b(gently|softly|short)\b/.test(words) ? 0.35 : 0.6;
            op = { op: 'throw', strength };
            if (toward) {
                const f = findFeature(this.featuresIn(place), toward[1]!);
                if (!f) {
                    return r('build.feature.unknown', { name: unquote(toward[1]!) });
                }
                op.at = { x: f.at.x, z: f.at.z };
            } else {
                const way = /\b(north|northeast|east|southeast|south|southwest|west|northwest)\b/.exec(words);
                if (way) {
                    op.facing = facingFrom(way[1]!) ?? 0;
                }
                if (/\bup\b/.test(words)) {
                    op.pitch = 70;
                }
            }
        } else {
            op = input.op;
        }
        //  so many a minute
        const minute = this.now() - 60_000;
        const mine = (this.throws.get(did) ?? []).filter(x => x > minute);
        if (mine.length >= ThrowsPerMinute) {
            return r('carry.throw.limit');
        }
        mine.push(this.now());
        this.throws.set(did, mine);
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        const { physics: roomPhysics, box } = world.physicsIn(place.id);
        //  its own physics over the place's
        const own: Partial<Physics> = {
            ...('number' === typeof thing.data.bounce ? { bounce: 1 - (thing.data.bounce as number) } : {}),
            ...('number' === typeof thing.data.drag ? { damping: thing.data.drag as number } : {}),
        };
        const physics = { ...roomPhysics, ...own };
        const top = Math.min(ThrowMaxSpeed, throwSpeed('number' === typeof thing.data.weight ? (thing.data.weight as number) : Weight) * (grabbed ? GrabBoost : 1));
        const ahead = grabbed ? this.grabAt(did) : null;
        const from = ahead ? point(ahead.x, ahead.z, (me.y ?? 0) + HandHeight) : point(me.x, me.z, (me.y ?? 0) + HandHeight);
        let v: { x: number; y: number; z: number };
        let facing = s.facing ?? held.facing;
        if (op.at) {
            //  toward a spot: launched at 45° (level where there's no
            //  gravity), its speed found so it rests there, or as near
            const dx = op.at.x - from.x;
            const dz = op.at.z - from.z;
            const d = Math.hypot(dx, dz);
            const ux = d > 0 ? dx / d : 0;
            const uz = d > 0 ? dz / d : -1;
            facing = norm(facingOf(ux, uz));
            const velocity = (u: number) =>
                'weightless' === physics.mode ? { x: ux * u, y: 0, z: uz * u } : { x: ux * u * Math.SQRT1_2, y: u * Math.SQRT1_2, z: uz * u * Math.SQRT1_2 };
            let lo = 0;
            let hi = top;
            for (let i = 0; i < 30; i++) {
                const mid = (lo + hi) / 2;
                const rest = flight(physics, box, from, velocity(mid)).rest;
                if (Math.hypot(rest.x - from.x, rest.z - from.z) < d) {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            v = velocity(hi);
        } else {
            //  a way, up so far, so hard
            const f = ((undefined !== op.facing ? op.facing : facing) * Math.PI) / 180;
            const p = (Math.min(85, Math.max(-60, op.pitch ?? 30)) * Math.PI) / 180;
            const u = Math.min(1, Math.max(0.05, op.strength ?? 0.6)) * top;
            v = { x: Math.sin(f) * Math.cos(p) * u, y: Math.sin(p) * u, z: -Math.cos(f) * Math.cos(p) * u };
            facing = norm(undefined !== op.facing ? op.facing : facing);
        }
        //  through the gates it may pass (§10.3), off the others; or a shaped
        //  flight, lifted and drifting (10e), kept to this place, its gates
        //  as walls
        const lift = Number(thing.data.lift ?? 0);
        const drift = Number(thing.data.drift ?? 0);
        const shaped = (lift || drift) && 'gravity' === physics.mode;
        const legs = shaped
            ? (() => {
                  const f = drifting(physics, box, from, v, lift, drift, (parseInt(held.id.slice(1), 10) * 7919 + this.now()) % 2147483647);
                  return [{ place: place.id, from, at: point(f.rest.x, f.rest.z, f.rest.y), pieces: f.pieces, startMs: 0, endMs: f.restMs, gate: null }];
              })()
            : world.legsOf(place.id, from, v, own, (a, b) => !this.mayGo(thing, raw.place, a, b));
        const start = this.now();
        const played: PlayLeg[] = legs.map(leg => ({ place: leg.place, start: start + leg.startMs, end: start + leg.endMs, at: leg.at, pieces: leg.pieces }));
        const last = played[played.length - 1]!;
        const { grabbed: _, ...attrs } = held.play?.attrs ?? {};
        this.loose.set({ id: held.id, place: last.place, at: point(last.at.x, last.at.z, 0), facing, held: null, since: last.end, play: { legs: played, ...(Object.keys(attrs).length ? { attrs } : {}) } });
        this.event({ thing: held.id, event: 'thrown', by: did, place: place.id, at: from });
        //  the model again as each leg begins, and when it lands
        const later = this.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
        for (const leg of played.slice(1)) {
            later(Math.max(0, leg.start - this.now()), () => this.deps.changed?.());
        }
        later(Math.max(0, last.end - this.now()), () => {
            const now = this.loose.get(held.id);
            if (now && !now.held && now.play?.legs?.length && now.play.legs[now.play.legs.length - 1]!.end === last.end) {
                this.event({ thing: held.id, event: 'landed', by: did, place: last.place, at: now.at });
            }
            this.deps.changed?.();
        });
        this.deps.changed?.();
        //  where it lands, in words: here by a feature, or in another place
        const there = world.place(last.place);
        const landing =
            last.place === place.id
                ? (() => {
                      const w = whereWords(point(last.at.x, last.at.z, 0), facing, this.featuresIn(place), held.id);
                      return t('carry.lands', { rel: w.by.relation, feature: w.by.feature });
                  })()
                : t('carry.landsIn', { place: there?.title ?? last.place });
        this.tellRoom(did, place.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'carry.room.thrown', { who: this.nameOf(did), thing: the }));
        return r('carry.thrown', { thing: the, landing });
    }

    //  Someone moved: what they hold goes with them where it may, and is
    //  left by the door where it may not (§10.3); left where they were if
    //  they leave the world
    private carried(m: Move): void {
        for (const held of this.loose.allHeldBy(m.did)) {
            this.carriedOne(m, held);
        }
    }

    private carriedOne(m: Move, held: Loose): void {
        if (!m.to || !m.from) {
            const p = m.from ? this.deps.world.whereNow(m.from) : held.at;
            this.loose.set({ ...held, at: point(p.x, p.z, 0), held: null, since: this.now() });
            this.deps.changed?.();
            return;
        }
        if (m.to.place === held.place) {
            return;
        }
        const raw = this.store.byId(held.id);
        if (!raw) {
            this.loose.forget(held.id);
            return;
        }
        const thing = this.resolve(raw);
        const why = this.mayGo(thing, raw.place, held.place, m.to.place);
        if (why) {
            const p = this.deps.world.whereNow(m.from);
            this.loose.set({ ...held, place: m.from.place, at: point(p.x, p.z, 0), held: null, since: this.now() });
            const from = this.deps.world.place(m.from.place)?.title ?? m.from.place;
            const to = this.deps.world.place(m.to.place)?.title ?? m.to.place;
            this.deps.tell?.(m.did, accept => this.deps.strings.t(this.deps.strings.choose([], accept), why, { thing: 'carry.stays.thing' === why ? cap(withArticle(title(thing), 'the')) : withArticle(title(thing), 'the'), from, to }));
        } else {
            this.loose.set({ ...held, place: m.to.place, at: this.deps.world.whereNow(m.to) });
        }
        this.deps.changed?.();
    }

    //  ---- resets (§10.4, step 10c)

    //  Place |placeId| put back as built: everything whose home it is, and
    //  everything lying in it from elsewhere, goes home (flights stop); what
    //  someone holds stays in their hands. Returns how many went
    resetPlace(placeId: string, by: string): number {
        const homes = new Map(this.store.instances().map(i => [i.id, i.place]));
        const went = resetIn(this.loose, this.resets, homes, placeId, this.now());
        for (const l of went) {
            const home = homes.get(l.id);
            const raw = home ? this.store.byId(l.id) : null;
            this.event({ thing: l.id, event: 'home', by, place: home ?? placeId, at: (raw?.data.at as Point | undefined) ?? l.at });
        }
        if (went.length) {
            this.deps.changed?.();
        }
        return went.length;
    }

    //  A reset's rule, in words
    private resetWords(rule: { every?: number; empty?: number } | undefined, t: T): string {
        return t('build.reset.rule', { every: rule?.every ?? 0, empty: rule?.empty ?? 0 });
    }

    //  /build reset: what it is; now; or its schedule (owners)
    private resetEdit(did: string, rest: string, input: Input, place: Place, t: T): EditReply {
        const r = replier(t);
        const root = place.draftOf ? this.deps.world.place(place.draftOf.place) : place;
        if (!root) {
            return r('build.notInWorld');
        }
        let op: { now?: boolean; every?: number; empty?: number; never?: boolean } = {};
        if ('line' in input) {
            for (const part of rest.toLowerCase().split(/\s+and\s+|\s*,\s*/).filter(Boolean)) {
                const every = /^every\s+(\d+)\s*(hours?|hrs?|h|days?|d)?$/.exec(part);
                const empty = /^when\s+empty(?:\s+(?:after|for)\s+(\d+)\s*(minutes?|mins?|m|hours?|h)?)?$/.exec(part);
                if ('now' === part) {
                    op.now = true;
                } else if ('never' === part || 'off' === part) {
                    op.never = true;
                } else if (every) {
                    op.every = Number(every[1]) * (/^d/.test(every[2] ?? '') ? 24 : 1);
                } else if (empty) {
                    op.empty = empty[1] ? Number(empty[1]) * (/^h/.test(empty[2] ?? '') ? 60 : 1) : 10;
                } else {
                    return r('build.usage.reset');
                }
            }
        } else {
            const o = input.op;
            op = { ...(o.now ? { now: true } : {}), ...(undefined !== o.every ? { every: o.every } : {}), ...(undefined !== o.empty ? { empty: o.empty } : {}), ...(o.remove ? { never: true } : {}) };
        }
        if (!op.now && !op.never && undefined === op.every && undefined === op.empty) {
            return r('build.reset', { place: root.title, rule: this.resetWords(root.reset, t) });
        }
        if (!this.deps.rights.owns({ did }, root.id)) {
            return r('build.reset.owners', { place: root.title });
        }
        if (op.now) {
            const n = this.resetPlace(root.id, did);
            this.tellRoom(did, root.id, null, accept => this.deps.strings.t(this.deps.strings.choose([], accept), 'build.room.reset', { who: this.nameOf(did), place: root.title }));
            return r('build.reset.done', { place: root.title, count: n });
        }
        //  a board's rooms say their own, in their records
        if (root.owner) {
            return r('build.reset.boardRecords', { board: root.owner });
        }
        const whole = (n: number | undefined, max: number) => undefined === n || (Number.isInteger(n) && n >= 1 && n <= max);
        if (!whole(op.every, 720) || !whole(op.empty, 1440)) {
            return r('build.usage.reset');
        }
        const next = op.never ? {} : { ...(root.reset ?? {}), ...(undefined !== op.every ? { every: op.every } : {}), ...(undefined !== op.empty ? { empty: op.empty } : {}) };
        const words = this.resetWords(next, t);
        this.store.setPlaceSetting(this.deps.config, root.id, 'reset', Object.keys(next).length ? next : undefined, did, `reset: ${words}`);
        //  a schedule of hours counts from now
        this.resets.set(root.id, this.now());
        this.reload();
        return r('build.reset.set', { place: root.title, rule: words });
    }

    //  The places' reset schedules (§10.4): every so many hours, and once
    //  one has been empty so many minutes (once each time it empties)
    private scheduledResets(): void {
        const now = this.now();
        const occupied = new Set([...this.deps.world.where.values()].map(s => s.place));
        for (const p of this.deps.world.places) {
            if (!p.reset || p.draftOf) {
                continue;
            }
            if (p.reset.every) {
                const last = this.resets.get(p.id);
                if (null === last) {
                    this.resets.set(p.id, now);
                } else if (now - last >= p.reset.every * 60 * 60_000) {
                    this.resetPlace(p.id, 'the hub');
                }
            }
            if (p.reset.empty) {
                if (occupied.has(p.id)) {
                    this.emptySince.delete(p.id);
                    this.resetWhileEmpty.delete(p.id);
                    continue;
                }
                const since = this.emptySince.get(p.id) ?? now;
                this.emptySince.set(p.id, since);
                if (!this.resetWhileEmpty.has(p.id) && now - since >= p.reset.empty * 60_000) {
                    this.resetPlace(p.id, 'the hub');
                    this.resetWhileEmpty.add(p.id);
                }
            }
        }
    }

    //  Now and then (the site's timer, each minute): the places' reset
    //  schedules; things left away from home a day go home; what someone
    //  no longer in the world held (a restart), put down where it was; and
    //  those whose thing has gone, forgotten
    sweep(): void {
        this.scheduledResets();
        this.checkSeats();
        let changed = false;
        for (const l of this.loose.all()) {
            const raw = this.store.byId(l.id);
            if (!raw) {
                this.loose.forget(l.id);
                changed = true;
            } else if (l.held && !this.deps.world.where.has(l.held)) {
                this.loose.set({ ...l, at: point(l.at.x, l.at.z, 0), held: null, since: this.now() });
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
    private textRule(placeId: string): TextRule {
        const raw = (this.sp.rawPlaces() as Record<string, unknown>[]).find(p => p.id === placeId);
        const text = (raw?.rules as { text?: unknown } | undefined)?.text;
        return TextRules.includes(text as TextRule) ? (text as TextRule) : 'all';
    }

    //  Why typing may not do |op| in |place|, naming the view that can; null
    //  if it may
    private byRule(did: string, place: Place, op: EditOp, t: T): EditReply | null {
        const rule = this.textRule(place.draftOf?.place ?? place.id);
        if ('all' === rule) {
            return null;
        }
        const r = replier(t);
        const shapes = 'facts' === op.op || ('move' === op.op && !!op.tilt) || ('kit' === op.op && !!op.size);
        const places = 'make' === op.op || ('move' === op.op && (!!op.at || !!op.near || undefined !== op.facing || undefined !== op.toward));
        if ('exact' === rule && (places || shapes)) {
            return r('build.rules.exactOnly', { place: place.title });
        }
        if ('kits' === rule && (shapes || ('make' === op.op && !op.kit))) {
            const kits = this.kitsFor(did).map(k => k.name);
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
        const found = this.featuresNow(place);
        this.featuresOnce?.set(place, found);
        return found;
    }

    private featuresNow(place: Place): Feature[] {
        const layout = this.layoutFor(place);
        const things = this.thingsIn(place.id).map(i => ({ id: i.id, title: String(i.data.title ?? ''), at: i.data.at as Point }));
        return featuresOf(place.size, layout?.spots ?? {}, place.features ?? {}, things);
    }

    //  A place's layout from the place itself (a draft's size, say)
    private layoutFor(place: Place): Layout {
        return layoutOf(place.size, place.exits.map(e => e.name), this.deps.world.boardsIn(place.id), place.spots, (place.portals ?? []).map(x => x.name));
    }

    //  The real place, with its own settings as the draft has them
    private draftPlace(real: Place): Place {
        const config = { ...this.deps.config, space: { ...this.deps.config.space, places: this.sp.rawPlaces() } } as HubConfig;
        const p = placesOf(config).find(x => x.id === real.id);
        if (!p) {
            return real;
        }
        const { features: _, ...without } = real;
        return {
            ...without,
            //  the real place's ways out (boards' doors among them), and the
            //  draft's own
            exits: [...real.exits.filter(e => e.board || p.exits.some(x => x.name === e.name)), ...p.exits.filter(e => !real.exits.some(x => x.name === e.name))],
            title: p.title,
            description: p.description,
            size: p.size,
            spots: p.spots,
            ...(p.height ? { height: p.height } : {}),
            ...(p.features ? { features: p.features } : {}),
        };
    }

    private placeNamed(text: string): Place | null {
        const want = plainName(text);
        const hub = this.deps.world.places.filter(p => !p.owner && !p.draftOf);
        return hub.find(p => p.id === want) ?? hub.find(p => plainName(p.title) === want) ?? null;
    }

    //  One place's raw settings changed by |edit|, checked, kept, and in
    //  the world at once
    private async changePlaces(did: string, place: Place, edit: (raw: Record<string, unknown>) => Record<string, unknown>, note: string): Promise<void> {
        const raws = this.sp.rawPlaces() as Record<string, unknown>[];
        await this.setPlaces(did, place.id, raws.map(r => (r.id === place.id ? edit(r) : r)), note, [place.id]);
    }

    private async setPlaces(did: string, placeId: string, next: unknown[], note: string, touched: string[]): Promise<void> {
        const before = this.sp.rawPlaces();
        //  checked as hub.json's were: it throws saying why not
        this.sp.importPlaces(this.deps.config, next, did, note);
        if (this.sp === this.store) {
            this.reload();
        }
        const versions: Record<string, number> = {};
        for (const p of touched) {
            versions[p] = this.sp.versionOf(p);
        }
        this.remember(did, { place: placeId, versions, places: before });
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

    //  The draft |did| builds in at |placeId|: their own, or else one
    //  they're on the team of (one at a time: their own comes first)
    draftFor(did: string, placeId: string): { owner: string; data: DraftData } | null {
        const drafts = this.deps.drafts;
        const own = drafts?.get(did, placeId);
        if (own) {
            return { owner: did, data: own };
        }
        const team = drafts?.all().find(d => d.place === placeId && this.named(did, d.team));
        return team ? { owner: team.owner, data: team } : null;
    }

    //  Anyone in |d|'s places who may no longer see it goes back where
    //  they were dug from
    private putOut(d: DraftData): void {
        const world = this.deps.world;
        for (const [who, s] of [...world.where]) {
            if (d.places?.[s.place] && !this.maySee(who, s.place)) {
                world.move(who, d.place, null, 'the hub');
            }
        }
    }

    //  Whether |did| is in any of |sets|
    private named(did: string, sets: string[] | undefined): boolean {
        return !!sets?.length && this.deps.rights.deps.inAny({ did }, sets.map(parseSet));
    }

    //  Whether |did| sees |d|: its builder, its team, those it's shared with
    private sees(did: string, d: DraftData & { owner: string }): boolean {
        return d.owner === did || this.named(did, d.shared) || this.named(did, d.team);
    }

    //  Every place dug in a draft, anyone's: kept free when digging
    private draftPlaceIds(): string[] {
        return (this.deps.drafts?.all() ?? []).flatMap(d => Object.keys(d.places ?? {}));
    }

    //  Whether |did| may see and go into |placeId|: anyone, unless it was
    //  dug in a draft; then its builder and those they share the draft with
    maySee(did: string | null, placeId: string): boolean {
        const p = this.deps.world.place(placeId);
        if (!p?.draftOf) {
            return true;
        }
        if (!did) {
            return false;
        }
        if (p.draftOf.owner === did) {
            return true;
        }
        const d = this.deps.drafts?.get(p.draftOf.owner, p.draftOf.place);
        return !!d && this.sees(did, { ...d, owner: p.draftOf.owner });
    }

    //  The ways out of |placeId| only |did| has: into places dug in their
    //  draft of it (or one shared with them), where their draft puts them
    ownExits(did: string, placeId: string): OwnExit[] {
        const real = this.deps.world.place(placeId);
        if (!real || real.owner || !this.deps.drafts) {
            return [];
        }
        const out: OwnExit[] = [];
        for (const d of this.deps.drafts.all()) {
            if (d.place !== placeId || !Object.keys(d.places ?? {}).length) {
                continue;
            }
            if (!this.sees(did, d)) {
                continue;
            }
            this.within.run(new DraftSpace(this.store, d), () => {
                const drafted = this.draftPlace(real);
                const spots = this.layoutFor(drafted).spots;
                for (const e of drafted.exits) {
                    if (d.places?.[e.to] && !out.some(x => x.name === e.name)) {
                        out.push({ ...e, ...(spots[`exit:${e.name}`] ? { at: spots[`exit:${e.name}`] } : {}) });
                    }
                }
            });
        }
        return out;
    }

    //  ---- undo

    //  a builder's undoing, apart for their drafts
    private undoKey(did: string): string {
        return this.sp === this.store ? did : `${did} draft`;
    }

    private remember(did: string, u: Undo): void {
        const key = this.undoKey(did);
        const list = [...(this.undos.get(key) ?? []), u].slice(-UndoDepth);
        this.undos.set(key, list);
    }

    private undo(did: string, place: Place, t: T): EditReply {
        const r = replier(t);
        const key = this.undoKey(did);
        const list = this.undos.get(key) ?? [];
        const at = list.map(u => u.place).lastIndexOf(place.id);
        if (at < 0) {
            return r('build.undo.none');
        }
        const u = list[at]!;
        for (const [p, v] of Object.entries(u.versions)) {
            //  in the world: refused once someone else changed the place
            //  since (one's own later edits, folded or not, are undone first);
            //  in a draft, once anyone did, as its own versions don't say who
            const since = this.sp === this.store ? this.store.history(p).some(x => x.version > v && x.by !== did) : this.sp.versionOf(p) !== v;
            if (since) {
                return r('build.undo.since', { place: place.title });
            }
        }
        if (u.places) {
            this.sp.importPlaces(this.deps.config, u.places, did, 'undone');
            if (this.sp === this.store) {
                this.reload();
            }
        } else if (u.thing) {
            if (u.thing.before) {
                this.sp.restore(u.thing.before, did, 'undone');
            } else {
                this.sp.removeId(u.thing.id, did, 'undone');
            }
            this.deps.changed?.();
        }
        if (u.kit) {
            if (u.kit.before) {
                this.store.restoreKit(u.kit.before);
            } else {
                this.store.removeKit(u.kit.id);
            }
            this.deps.changed?.();
        }
        this.undos.set(key, list.filter((_, i) => i !== at));
        return r('build.undone', { place: place.title });
    }

    private recent(did: string): number {
        const since = this.now() - 60_000;
        const list = (this.edits.get(did) ?? []).filter(x => x > since);
        this.edits.set(did, list);
        return list.length;
    }

    //  The solid stretches of a place's partitions, which stop walking
    //  (World.blocksIn): each partition as it stands, its doorways open
    blocksIn(placeId: string): Block[] {
        return this.sp
            .instances(placeId)
            .filter(isBuilt)
            .map(i => this.resolve(i))
            .filter(i => 'partition' === i.data.kind && !i.data.heldBy)
            .flatMap(i =>
                blocksOf({
                    at: i.data.at as Point,
                    facing: Number(i.data.facing ?? 0),
                    size: (i.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes.partition!,
                    openings: (i.data.openings as Opening[] | undefined) ?? [],
                }),
            );
    }

    //  ---- words

    //  "stands by the fireplace, facing the window"
    private whereIn(lang: string, i: Instance, place: Place, t: (key: string, args?: Record<string, string | number>) => string): string {
        const at = i.data.at as Point;
        const w = whereWords(at, Number(i.data.facing ?? 0), this.featuresIn(place), i.id);
        const where = t('place.where', { rel: w.by.relation, feature: w.by.feature });
        void lang;
        return 'sign' === i.data.kind || 'light' === i.data.kind ? where : `${where}, ${this.facesIn(i, place, t, true)}`;
    }

    private facesIn(i: Instance, place: Place, t: (key: string, args?: Record<string, string | number>) => string, with_ = false): string {
        const w = whereWords(i.data.at as Point, Number(i.data.facing ?? 0), this.featuresIn(place), i.id);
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
        return line + text;
    }
}

//  ---- reading what's typed

const Prepositions = ['by', 'near', 'beside', 'against', 'in', 'on', 'at', 'to', 'under', 'next to'];
const Opposite: Record<string, string> = {
    north: 'south',
    south: 'north',
    east: 'west',
    west: 'east',
    northeast: 'southwest',
    southwest: 'northeast',
    northwest: 'southeast',
    southeast: 'northwest',
    up: 'down',
    down: 'up',
    in: 'out',
    out: 'in',
};

//  How many things a draft changed, its settings counting as one
//  the same places, whatever order their keys came in
const stableKey = (v: unknown) => JSON.stringify(v ?? {}, (_k, x) => (x && 'object' === typeof x && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

const short = (s: string, max = 80) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function changes(d: DraftData): number {
    return Object.keys(d.things).length + (d.raw ? 1 : 0);
}

//  "the armchair by the fireplace": what comes before the first
//  preposition, and after it; a trailing "up" (a light put up high)
export function splitAt(text: string): { head: string; tail: string; up: boolean } {
    let s = text.trim();
    let up = false;
    if (/\s+up$/i.test(s) || /^up$/i.test(s)) {
        up = true;
        s = s.replace(/\s*up$/i, '').trim();
    }
    const quoted = /^"([^"]*)"\s*(.*)$/.exec(s);
    const after = (rest: string) => rest.replace(new RegExp(`^(?:${Prepositions.join('|')})\\s+`, 'i'), '').trim();
    if (quoted) {
        return { head: quoted[1]!, tail: after(quoted[2] ?? ''), up };
    }
    const words = s.split(/\s+/).filter(Boolean);
    for (let i = 1; i < words.length; i++) {
        const two = `${words[i]} ${words[i + 1] ?? ''}`.toLowerCase();
        if ('next to' === two) {
            return { head: words.slice(0, i).join(' '), tail: words.slice(i + 2).join(' '), up };
        }
        if (Prepositions.includes(words[i]!.toLowerCase())) {
            return { head: words.slice(0, i).join(' '), tail: words.slice(i + 1).join(' '), up };
        }
    }
    return { head: s, tail: '', up };
}

//  As splitAt, but no name at all when it begins with where it goes
//  ("by the door")
function splitNamed(text: string): { head: string; tail: string; up: boolean } {
    const bare = new RegExp(`^(?:${Prepositions.join('|')}) |^up$`, 'i').test(text.trim().replace(/\s+/g, ' '));
    return bare ? { ...splitAt(`- ${text.trim()}`), head: '' } : splitAt(text);
}

export const unquote = (s: string) => s.trim().replace(/^["“”']+|["“”']+$/g, '').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const round = (n: number) => Math.round(n * 100) / 100;
const snap15 = (deg: number) => (((Math.round(deg / 15) * 15) % 360) + 360) % 360;
const title = (i: Instance) => String(i.data.title ?? i.data.kind);

//  A length as typed, in metres: "12 m", "30 ft", "30 feet", "4.5"; a bare
//  number in the person's own units (decision 12f). null if not one
export function lengthOf(text: string, system: UnitSystem = 'metric'): number | null {
    const m = /^(\d+(?:\.\d+)?)\s*(m|metres?|meters?|cm|centimetres?|centimeters?|ft|feet|foot|'|in|inch|inches|")?$/i.exec(text.trim());
    if (!m) {
        return null;
    }
    const n = Number(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    const feet = unit ? /^(ft|feet|foot|')$/.test(unit) : 'imperial' === system;
    const metres = /^(cm|centi)/.test(unit) ? n / 100 : /^(in|inch|inches|")$/.test(unit) ? n * 0.0254 : feet ? n * 0.3048 : n;
    return metres > 0 && metres <= 500 ? metres : null;
}

//  Whether |place| has no gate nor way out called |name|
const nameFree = (place: Pick<Place, 'gates' | 'exits'>, name: string) => !(place.gates ?? []).some(g => g.name === name) && !place.exits.some(e => e.name.toLowerCase() === name);

//  A name for a gate in |place| leading to |to|: that place's id, or with a
//  number after it
export function gateName(place: Pick<Place, 'gates' | 'exits'>, to: string): string {
    const base = to.toLowerCase().replace(/[^a-z0-9 -]/g, '').slice(0, 20).replace(/^[^a-z0-9]+/, '') || 'gate';
    for (let n = 1; ; n++) {
        const name = 1 === n ? base : `${base} ${n}`;
        if (nameFree(place, name)) {
            return name;
        }
    }
}

//  A place id from a title, not one of |taken|
export function freshId(title: string, taken: Set<string>): string {
    const base =
        title
            .toLowerCase()
            .replace(/^(the|a|an)\s+/, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 20)
            .replace(/-+$/, '') || 'place';
    let id = base;
    for (let n = 2; taken.has(id); n++) {
        id = `${base.slice(0, 20)}-${n}`;
    }
    return id;
}
