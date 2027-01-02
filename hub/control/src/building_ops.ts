//  The building edits as every view sends them (space.edit v1, build_building.md
//  §8.7): the commands and ops there are, what each may carry, checked field by
//  field (checkOp), and what a view is shown of what is built.

import { MaxOpenings, type Opening, type SolidPart } from '../web/partition.js';
import type { ArcadeView } from './arcade.ts';
import type { FigureInfo, Fitting } from './building_figures.ts';
import { type MaterialAsk, type Finish, finishAsked, type MaterialChanges, materialsAsked, type Paint, type TextureAsk, textureAsked } from './building_materials.ts';
import { type PartAsk, type PartChange, type Parting, partsAsked, type PartsData } from './building_parts.ts';
import type { Undoing } from './building_undo.ts';
import type { Part } from './model_files.ts';
import type { Piece } from './physics.ts';
import type { Kind } from './placement.ts';
import type { Point } from './space.ts';
import { ThrowMaxSpeed, type Turning, turningOf } from './world.ts';
import type { Instance } from './world_store.ts';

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
    'clone',
    'group',
    'put',
    'removed',
    'restore',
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
    'solid',
    'part',
    'material',
    'export',
    'pose',
    'copies',
    'fit',
    'wear',
    'wakes',
    'cable',
    'takes',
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
    'redo',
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
export const Changes = new Set(['make', 'clone', 'group', 'put', 'under', 'restore', 'move', 'turn', 'describe', 'rename', 'write', 'remove', 'feature', 'start', 'dynamic', 'board', 'size', 'dig', 'exit', 'gate', 'undo', 'redo', 'set', 'keep', 'floor', 'walls', 'scene', 'sky', 'grid', 'tint', 'surface']);
//  the commands about drafts themselves
export const DraftCommands: readonly string[] = ['draft', 'publish', 'conflicts', 'keep', 'discard', 'share', 'team', 'drafts'];
//  how near a new thing may stand to another before it's placed again
export const Clear = 0.5;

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
    'clone',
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
    'redo',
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
    'fitting',
    'parting',
    'export',
    'wear',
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
    'group',
    'under',
    'removed',
    'restore',
] as const;
//  the edits anyone in the world may make, not only builders: picking
//  things up and putting them down (§10, step 10a)
//  and sitting on seats and standing up (H43 step c)
//  and a player's power and station (resource_node.md §1.2)
//  and the room's node interface, in words
export const CarryOps: readonly string[] = ['take', 'drop', 'home', 'throw', 'use', 'touch', 'sit', 'stand', 'tune', 'interface', 'files', 'copy'];
//  a thing's weight when it says none (kg), how hard one throws (m/s for
//  a thing of 1 kg, less for heavier, never above the hub's cap), and
//  throws a minute
export const Weight = 1;
const ArmSpeed = 15;
export const ThrowsPerMinute = 20;
//  How fast one throws a thing of |kg|, at most
export const throwSpeed = (kg: number) => Math.min(ThrowMaxSpeed, ArmSpeed / Math.sqrt(Math.max(0.1, kg)));

//  What happens to a built thing (§10.10): told to whatever listens (its
//  program, in 10e); sent from 10b though nothing listens yet
export interface ThingEvent {
    thing: string;
    event: 'taken' | 'dropped' | 'thrown' | 'landed' | 'home' | 'changed' | 'used';
    //  for used: the choice made on its wheel, where one was
    choice?: string;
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
    //  for group (building_group.ts): several, by their ids; what's done with
    //  them all: move, copy, remove, or join (put together under an empty one
    //  made for it, |title| its name); how far (metres), and how far round
    //  their middle (degrees clockwise)
    things?: string[];
    act?: string;
    by?: { x: number; y?: number; z: number };
    turn?: number;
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
    //  or its own size again: its kit's, its model's as made, or its kind's
    ownSize?: boolean;
    front?: number;
    seats?: Anchor[];
    holds?: Anchor[];
    //  for facts: a partition's openings, doorways and windows (in its own
    //  frame: at, metres along it from its middle; web/partition.js)
    openings?: Opening[];
    //  for facts: whether it stops walking: true, all its size box; its
    //  solid parts (in its own frame: x to its right, z ahead); false, none
    solid?: boolean | SolidPart[];
    //  step 5c: for make, a kit (by name or id, k3) and one of its named
    //  sizes; for kit, the kit's name (name), and a named size (sized) to
    //  set (size) or take away (remove); for rules, what typing may do
    //  here: all, kits or exact
    kit?: string;
    sized?: string;
    rule?: string;
    //  for facts: how an avatar standing as a thing is posed (floppy: limp),
    //  and who may copy it (own: its owner alone; any)
    pose?: string;
    copies?: string;
    //  and how it's drawn (step 2 of build_inspect.md §4)
    fit?: Fit;
    //  its model's parts changed (building_parts.ts), by their places in it
    parts?: Record<string, PartAsk>;
    //  and its materials, by theirs, wherever it has them (building_materials.ts)
    materials?: Record<string, MaterialAsk>;
    //  for take: held out where one points, not in the hand; for drop: let go
    //  there, in the air (at), to fall
    out?: boolean;
    //  and how it was moving as it was let go (m/s)
    swing?: { x: number; y?: number; z: number };
    //  for wear: what one wore left in its place
    swap?: boolean;
    //  for remove: what's under it stays, standing where it is; for facts: it,
    //  and all that's under it, so many times larger, evenly
    keep?: boolean;
    scale?: number;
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
    //  for use with a paint gun, on what's drawn as a model: which of its
    //  materials (its place in the file's list; all of it, left out), and how
    //  (paint, its pattern kept; plain, a solid coat). |remove|: the paint off
    material?: number;
    how?: string;
    //  and with what finish (metal, rough, clear, bright), else the thing's own
    finish?: Finish;
    //  and a picture of the library's laid on it: in its own colours, or tinted
    //  where |colour| is said too (building_materials.ts)
    //  or a model's own, taken with the eyedropper
    texture?: TextureAsk;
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
    //  with a look brought back from where it was worked on: as large as its
    //  file is, in metres, the file's middle where the thing's foot is
    asFile?: boolean;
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
    //  for facts: the game played at it (arcade.ts: one of the hub's, by its
    //  name, or none), and the thing whose screen it's cast to (or none)
    arcade?: string;
    casts?: string;
    //  and the terminal's server, a thing that serves (or none: the hub's);
    //  the slot its saves are kept under, by name (or none: its own); and
    //  whose they are (room, own; none, the room's where it casts)
    server?: string;
    slot?: string;
    saves?: string;
    //  for facts: the game server the thing is (hub, or none): what the
    //  terminals that name it are served from
    serves?: string;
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
    //  for facts: whether a cable runs to it from whoever uses it (on, off,
    //  or on in a colour: its name or #rrggbb), else as what it is says (auto)
    cable?: string;
    //  for facts: the place it takes people to who use it, its id or title
    //  (or none)
    takes?: string;
    //  for facts: how its taker sees it: swirl (as a crystal ball), or fade
    //  (a hatch, a ladder)
    taken?: string;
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
    //  someone's avatar, standing (building_figures.ts): each has its own
    figure: { x: 0.6, y: 1.7, z: 0.5 },
};

//  The tools that need no code: a paint gun (a thing's colour), an
//  inflator (its size), a grabber (holding a thing from afar, and
//  launching it)
//  (trace: the tracer, which shows a thing's connections in one's own view,
//  build_building.md; nothing it does reaches the hub)
export const Tools = ['paint', 'inflate', 'grab', 'trace'] as const;
export type Tool = (typeof Tools)[number];
export const ToolTitles: Record<Tool, string> = { paint: 'paint gun', inflate: 'inflator', grab: 'grabber', trace: 'tracer' };
//  how far a tool reaches, a grabber holds out in front, and how much
//  harder it launches; an inflator's step, and the sizes play may give
export const ToolReach = 12;
export const GrabAhead = 2;
export const GrabBoost = 1.5;
export const InflateStep = 1.25;
export const MinScale = 0.25;
export const MaxScale = 4;
//  ---- reactions without code (step 10e, §10.10): when something happens
//  to a thing, what it does; the vocabulary visual scripts grow from
export const ReactWhen = ['thrown', 'landed', 'taken', 'dropped', 'used', 'painted'] as const;
export const ReactDo = ['colour', 'glow', 'grow', 'shrink', 'say'] as const;
export interface Reaction {
    on: (typeof ReactWhen)[number];
    do: (typeof ReactDo)[number];
    value?: string;
    //  for used: the choice it is on the thing's wheel, by name (the owner's,
    //  2026-12-28); those of one name go together. None: using it plainly
    choice?: string;
}
export const MaxReactions = 8;
//  the nodes a thing may be driven by or a node terminal open
//  (resource_node.md §1.2): the hub's alone, until a node can grant a
//  room's things to its own
export const NodeIds = /^hub$/;
//  what a built thing's screen may show (the views draw it)
//  (node: the screen a node offers in its room, as the zone says)
//  (cast: what's played at the terminal that casts to it, arcade.ts)
export const Screens = ['rain', 'node', 'cast'] as const;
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
//  Whether a cable runs to |data|'s thing from whoever uses it (the
//  owner's, 2026-12-25): on, its colour, or null; where its builder hasn't
//  said, on for what's electronic: a game's or a node's terminal
export function cableOf(data: Record<string, unknown>): string | null {
    if ('string' === typeof data.cable) {
        return 'off' === data.cable ? null : data.cable;
    }
    return 'string' === typeof data.arcade || 'all' === data.terminal || Array.isArray(data.terminal) ? 'on' : null;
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
    //  and where its foot is in its file (asFile)
    foot?: { x: number; y: number; z: number };
    //  a picture's: its colour, taken all together
    colour?: string;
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
    //  and a picture's file, its colour taken all together, and how many
    //  metres one copy of it covers
    variants: { n: number; words: string; mine?: boolean; url?: string; colour?: string; metres?: number }[];
}
//  A builder's room to upload their own looks (decision 5): whether each
//  waits for a curator, and their quota and what they've used, in bytes
export interface UploadRoom {
    review: boolean;
    quota: number;
    used: number;
}
const MaxSaid = 140;
export const MaxChoice = 24;
export const ReactionsPerMinute = 30;
//  how near one must be to use a thing by hand
export const TouchReach = 3;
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
    const choice = 'string' === typeof r.choice ? r.choice.trim() : undefined;
    if (undefined !== r.choice && (!choice || 'used' !== r.on || choice.length > MaxChoice || /["\p{C}]/u.test(choice))) {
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
    return ok ? { on: r.on as Reaction['on'], do: r.do as Reaction['do'], ...(undefined !== value && 'grow' !== r.do && 'shrink' !== r.do ? { value: (value as string).trim() } : {}), ...(choice ? { choice } : {}) } : null;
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
//  how many solid parts one thing has at most
export const MaxSolidParts = 24;
//  kits (step 5c): so many each builder makes, on the hub, and named sizes
//  a kit has
export const MaxKitsEach = 50;
export const MaxKits = 500;
export const MaxKitSizes = 8;
export const SizeNameRe = /^[a-z][a-z0-9-]{0,23}$/;
//  what an instance of a kit says to have none of what its kit has
export const Neutral: Record<string, unknown> = { description: '', text: '', front: 0, tilt: { forward: 0, side: 0 }, seats: [], holds: [], openings: [], carry: { by: 'none', leaves: 'home' }, changes: {}, reacts: [], parts: { of: '', changed: {} }, materials: {} };
export const isBuilt = (i: Instance) => i.type.startsWith('kind:') || i.type.startsWith('kit:');

//  A kit as views are told of it (space.building's kits)
export interface KitInfo {
    id: string;
    name: string;
    title: string;
    kind: string;
    sizes?: string[];
    draft?: boolean;
}

//  Something taken away lately, to bring back (building_removed.ts): how many
//  things went at once, when, and by whom
export interface RemovedInfo {
    id: string;
    title: string;
    count: number;
    at: string;
    by: string;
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
    //  to fitting: what one may change of one's avatar standing as a thing
    fitting?: Fitting;
    //  to parting: the parts of a thing's model
    parting?: Parting;
    //  to export: where its model is to be had for a while, and its file's name
    taking?: { url: string; name: string };
    //  to kits: the kits one may make here
    kits?: KitInfo[];
    //  to removed: what was taken away here lately, the newest first
    removed?: RemovedInfo[];
    //  to gates: those waiting for one's yes, or one's own
    asks?: AskInfo[];
    //  to a change, in build mode: what may be taken back or done again now
    undoing?: Undoing;
    //  to library, asked what one may paint with (suits: paint): its pictures
    library?: LibraryEntry[];
}

//  What to change of how a standing avatar is drawn: its height (metres;
//  null: as made), choices of its look's options, by their names, its parts'
//  colours, by theirs (null: as made), and its deck (auto: the room's; none)
export interface Fit {
    height?: number | null;
    options?: Record<string, string>;
    colours?: Record<string, string | null>;
    deck?: string;
}
function fitOf(given: unknown): Fit | null {
    const words = (v: unknown, max: number): v is string => 'string' === typeof v && v.length > 0 && v.length <= max;
    const record = (v: unknown): v is Record<string, unknown> => !!v && 'object' === typeof v && !Array.isArray(v) && Object.keys(v).length <= 32 && Object.keys(v).every(k => words(k, 80));
    if (!record(given)) {
        return null;
    }
    const { height, options, colours, deck } = given;
    if (
        (undefined !== height && null !== height && !('number' === typeof height && Number.isFinite(height))) ||
        (undefined !== options && !(record(options) && Object.values(options).every(v => words(v, 80)))) ||
        (undefined !== colours && !(record(colours) && Object.values(colours).every(v => null === v || words(v, 24)))) ||
        (undefined !== deck && !words(deck, 100))
    ) {
        return null;
    }
    const fit = {
        ...(undefined !== height ? { height } : {}),
        ...(undefined !== options ? { options } : {}),
        ...(undefined !== colours ? { colours } : {}),
        ...(undefined !== deck ? { deck } : {}),
    } as Fit;
    return Object.keys(fit).length ? fit : null;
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
        ['act', 8],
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
        ['how', 8],
        ['rename', 24],
        ['look', 40],
        ['shape', 16],
        ['node', 40],
        ['player', 16],
        ['screen', 16],
        ['arcade', 40],
        ['casts', 200],
        ['server', 200],
        ['slot', 40],
        ['saves', 8],
        ['serves', 40],
        ['game', 760],
        ['globe', 16],
        ['plays', 760],
        ['playsAs', 16],
        ['wakes', 8],
        ['pose', 16],
        ['copies', 8],
        ['cable', 24],
        ['takes', 100],
        ['taken', 8],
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
    for (const k of ['facing', 'turn', 'x', 'z', 'height', 'front', 'pitch', 'strength', 'weight', 'bounce', 'drag', 'every', 'empty', 'lift', 'drift', 'variant', 'seat', 'step', 'width', 'inset', 'opacity', 'scale', 'material'] as const) {
        const v = m[k];
        if (undefined === v) {
            continue;
        }
        if ('number' !== typeof v || !Number.isFinite(v) || Math.abs(v) > 10_000) {
            return k;
        }
        op[k] = v;
    }
    for (const k of ['up', 'here', 'remove', 'on', 'now', 'grow', 'see', 'pass', 'round', 'ownSize', 'asFile', 'swap', 'out', 'keep'] as const) {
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
    for (const k of ['at', 'by', 'swing'] as const) {
        if (undefined === m[k]) {
            continue;
        }
        const a = m[k] as Record<string, unknown> | null;
        const num = (v: unknown) => 'number' === typeof v && Number.isFinite(v) && Math.abs(v) <= 10_000;
        if (!a || 'object' !== typeof a || !num(a.x) || !num(a.z) || (undefined !== a.y && !num(a.y))) {
            return k;
        }
        op[k] = { x: a.x as number, z: a.z as number, ...(undefined !== a.y ? { y: a.y as number } : {}) };
    }
    if (undefined !== m.things) {
        if (!Array.isArray(m.things) || m.things.length > 200 || m.things.some(i => 'string' !== typeof i || i.length > 40)) {
            return 'things';
        }
        op.things = [...(m.things as string[])];
    }
    const num = (v: unknown, max = 10_000) => 'number' === typeof v && Number.isFinite(v) && Math.abs(v) <= max;
    if (undefined !== m.tilt) {
        const a = m.tilt as Record<string, unknown> | null;
        if (!a || 'object' !== typeof a || !num(a.forward, 1000) || !num(a.side, 1000)) {
            return 'tilt';
        }
        op.tilt = { forward: a.forward as number, side: a.side as number };
    }
    if (undefined !== m.fit) {
        const fit = fitOf(m.fit);
        if (!fit) {
            return 'fit';
        }
        op.fit = fit;
    }
    if (undefined !== m.parts) {
        const parts = partsAsked(m.parts);
        if (!parts) {
            return 'parts';
        }
        op.parts = parts;
    }
    if (undefined !== m.materials) {
        const materials = materialsAsked(m.materials);
        if (!materials) {
            return 'materials';
        }
        op.materials = materials;
    }
    if (undefined !== m.finish) {
        const finish = finishAsked(m.finish);
        if (!finish) {
            return 'finish';
        }
        op.finish = finish;
    }
    if (undefined !== m.texture) {
        const texture = textureAsked(m.texture);
        if (!texture) {
            return 'texture';
        }
        op.texture = texture;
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
    if (undefined !== m.solid) {
        const v = m.solid;
        if ('boolean' === typeof v) {
            op.solid = v;
        } else {
            const pair = (o: unknown): { x: number; z: number } | null => {
                const p = o as Record<string, unknown> | null;
                return p && 'object' === typeof p && num(p.x, 1000) && num(p.z, 1000) ? { x: p.x as number, z: p.z as number } : null;
            };
            if (!Array.isArray(v) || v.length > MaxSolidParts) {
                return 'solid';
            }
            const list: SolidPart[] = [];
            for (const one of v as unknown[]) {
                const o = one as Record<string, unknown> | null;
                const at = o && 'object' === typeof o ? pair(o.at) : null;
                const size = o && 'object' === typeof o ? pair(o.size) : null;
                if (!at || !size || size.x <= 0 || size.z <= 0) {
                    return 'solid';
                }
                list.push({ at, size });
            }
            op.solid = list;
        }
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
    //  the thing here it's under (building_under.ts), whose moves it follows
    under?: string;
    //  picked up by that one, which it's under and may be, as it may not
    pickedWith?: string;
    //  carried off, thrown or lying along with |on| (building_wholes.ts): how it
    //  stands from that, as if that stood level
    rides?: { on: string; at: { x: number; y: number; z: number }; facing: number; tilt?: Tilt };
    //  only somewhere to put things together under: drawn while building,
    //  and sent to those in build mode alone (live.ts)
    empty?: boolean;
    rough?: boolean;
    //  its facts and lean, where set (step 5b): see EditOp
    size?: { x: number; y: number; z: number };
    front?: number;
    tilt?: Tilt;
    seats?: Anchor[];
    holds?: Anchor[];
    //  a partition's doorways and windows (web/partition.js)
    openings?: Opening[];
    //  what of it stops walking: all its size box, or these parts of it
    solid?: true | SolidPart[];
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
    //  one that tumbles, or lies as it fell (throwing.ts): turned about its own
    //  middle, |half| above its foot as it stands, which is |mid| above |at|;
    //  |turn| how it lies (in the air, its flight's pieces say)
    turned?: { mid: number; half: number; turn?: [number, number, number, number] };
    //  step 10d: its colour (#rrggbb), what play may change of it, for a
    //  tool which; what play changed (its colour, its size times scale);
    //  held out by a grabber
    colour?: string;
    changes?: { colour?: CarryBy; size?: CarryBy };
    tool?: string;
    //  and its model's paint: of which model, by material (or all)
    play?: { colour?: string; scale?: number; glow?: boolean; heights?: 'true' | 'raised'; paint?: Paint };
    grabbed?: boolean;
    //  someone's avatar, standing as a thing (building_figures.ts): whose,
    //  how it's posed, and whether others may copy it; its look is |model|
    figure?: FigureInfo;
    //  its model's parts changed (building_parts.ts): as it keeps them, till
    //  the live model knows which model it's drawn as; then those changed
    parts?: PartsData | Record<string, PartChange>;
    materials?: MaterialChanges;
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
    screen?: (typeof Screens)[number];
    //  the game played at it, who plays now, and where it's cast (arcade.ts)
    arcade?: ArcadeView;
    //  what its screen (cast) shows: the terminal whose game is cast to it
    input?: string;
    //  the game server it is, and the games on it
    serves?: { server: string; games: string[] };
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
    //  a cable runs to it from whoever uses it (cableOf): on, or its colour
    cable?: string;
    //  the place it takes people to (its zone, and what it's called)
    //  (by: fade: its taker's view darkens and clears; else a swirl)
    takes?: { place: string; title: string; by?: 'fade' };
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
