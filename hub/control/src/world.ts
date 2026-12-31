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
//  Where people stand is held here, and kept in the registry's
//  world_standing (site.ts) so a restart puts them back, for as long as the
//  world remembers someone who left (RememberMs). The hub's own places come
//  from the world store (world_store.ts) since H36's step 1.

import type { HubConfig } from './config.ts';
import { type CompassWall, CompassWalls, isSphere, lowOf, outlineOf, Shapes } from '../web/room_shape.js';
import { blockHit, type Block, type PlaceSolid, solidBlocks, within } from '../web/partition.js';
import { headingOf } from '../web/own_walk.js';
import { houseRulesOf, MaxHouseRules } from './house_rules.ts';
import { HubError } from './errors.ts';
import { parseSet, settingSets } from './groups.ts';
import type { Furniture, RoomOwn } from './board_places.ts';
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
export { HeadSteps } from '../web/own_walk.js';
//  how near a door, in metres, walking into the wall takes one through it
export const DoorReach = 1.5;

//  Degrees clockwise from north, of a way east |x| and south |z|
export function facingOf(x: number, z: number): number {
    return Math.round(((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360) % 360;
}

//  how fast one turns before walking off another way, degrees a second
//  (facing.md): about a third of a second to turn round
export const TurnDegPerSecond = 540;
//  how far ahead of a seat one stands, getting up from it (H43 step c)
const StandAhead = 0.45;

//  the ways round one may face, when turning on the spot (facing.md)
export const FaceSteps = 32;

//  |deg| as one of FaceSteps ways, in whole degrees, 0 to 359
export function roundFacing(deg: number): number {
    const step = 360 / FaceSteps;
    return Math.round(Math.round((((deg % 360) + 360) % 360) / step) * step) % 360;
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
    //  the gate it goes into, at |at|, rather than landing
    through?: string;
}

//  Where a throw ends up, through whatever gates: its last leg
export interface ThingFinal {
    id: string;
    place: string;
    at: Point;
    landsAt: number;
}

export interface ThingLeg {
    place: string;
    from: Point;
    at: Point;
    pieces: Piece[];
    startMs: number;
    endMs: number;
    gate: string | null;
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
    type Shape,
    type Size,
    type Stands,
} from './space.ts';

export interface Exit {
    name: string;
    //  the place it leads to
    to: string;
    //  a board's door into its rooms (build_board_places.md): the board's
    board?: string;
}

//  a node's name, as the registry keeps them
export const NodeNameRe = /^[a-z0-9][a-z0-9-]{0,39}$/;

//  Where people come into a place, and the way they face (degrees clockwise
//  from north)
export interface Start {
    at: Point;
    facing: number;
    //  how far up the 3D view looks there at first, in degrees, where what
    //  there is to see is high (the arcade's screens)
    up?: number;
}
//  the most a place may ask for
const MaxUp = 45;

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
    //  its size in metres, across (x) and deep (z), and its shape
    //  (web/room_shape.js; unsaid, a rectangle), and the spots the admin
    //  set for its doors and boards (space.ts)
    size: Size;
    spots: Record<string, Point>;
    //  its physics and its height (build_places_physics.md): gravity and
    //  DefaultHeight where it doesn't say
    physics?: Physics;
    height?: number;
    //  walk-through openings joined in pairs (build_places_physics.md,
    //  decisions 6 and 7); stood by as "gate:<name>"
    gates?: Gate[];
    //  a board's room: the board's name (build_board_places.md); the hub's
    //  own have none
    owner?: string;
    //  one of the hub's own places' owners and builders (build_building.md
    //  decision 1, step 2): sets of people, the hub's admins naming its
    //  owners, its owners its builders
    owners?: string[];
    build?: string[];
    //  its moderators (hub plan H48 step 4), named by its owners: they may
    //  kick, silence and respawn there, as Resonite's Moderator role, but
    //  not build or own
    mods?: string[];
    //  its house rules, shown at its door before one goes in (H48 step 7):
    //  its owners', or a board's room record's
    houseRules?: string;
    //  what each level may do there (build_building.md step 5c, decision
    //  7 of §9.5): typed commands do all they can (none said), place and
    //  make only kits (kits), or nothing that places, moves or shapes
    //  things (exact: the map and 3D do that)
    rules?: { text: TextRule };
    //  the nodes that may offer things here (resource_node.md §1.2: a radio's
    //  stations, say), by name, or any; none where it doesn't say. Its
    //  owners' to give, as placing a terminal is
    offers?: 'any' | string[];
    //  how many radios may play at once there (two where it doesn't say)
    players?: number;
    //  the things it lets be carried out and in, and how many from
    //  elsewhere it holds (build_building.md §10.3); all, and MaxItems,
    //  where it doesn't say. A thing's own rule says where it may go
    items?: Items;
    //  when what play changed in it is put back as built (§10.4): every
    //  so many hours, and/or once it's been empty so many minutes; never
    //  where it doesn't say
    reset?: ResetRule;
    //  spots its builders named (build_building.md decision 12d): the
    //  fireplace, the stage; each a point in the place, for text to aim at
    features?: Record<string, Point>;
    //  its floor and walls, by name and variant from the hub's library
    //  (build_looks_content.md decision 6): over the hub's own looks
    floor?: SurfacePick;
    walls?: SurfacePick;
    //  its own model from the library (build_hub_areas.md §8), drawn at its
    //  middle in place of its floor and walls: a street, a furnished room
    scene?: SurfacePick;
    //  what of it can't be walked into, besides its walls and what's built
    //  in it (its own model's buildings): rectangles on its floor
    solids?: PlaceSolid[];
    //  the colour behind it in the 3D view, #rrggbb, where its builders
    //  chose one (a white room's white, above its walls): the viewer's own
    //  background where it doesn't say
    sky?: string;
    //  false: no grid drawn in 3D (the floor's lines, the walls' edges, a
    //  sphere's lines of latitude and longitude); drawn where it doesn't say
    grid?: false;
    //  false: its walls' faint see-through panes not tinted in 3D (a
    //  sphere's shell, all round one); tinted where it doesn't say
    tint?: false;
    //  where people come in who come by no door or gate (into the world, or
    //  sent there), and the way they face; near its middle where it
    //  doesn't say
    start?: Start;
    //  boards with no spot of their own stand here, scattered, till an
    //  admin fixes each somewhere (build_hub_areas.md §7)
    dynamic?: true;
    //  ways into text worlds (build_places.md §5, stage 3): going through
    //  one opens its board's terminal; stood by as "portal:<name>"
    portals?: Portal[];
    //  a board's room's own looks by slot (its record's model and sound),
    //  by hash, over its board's (looks.ts WorldLooks.place)
    own?: RoomOwn;
    //  a board's room's furnishings (its record's furniture), drawn as made
    furniture?: Furniture[];
    //  a place dug in a draft (build_building.md, private copies): its
    //  builder's, in their draft of |place|; seen and entered only by them
    //  and those they share it with
    draftOf?: { owner: string; place: string };
}

//  A floor's or walls' look: a name in the hub's library and its variant
export interface SurfacePick {
    name: string;
    n: number;
}

//  A way out only someone drafting has (into a place dug in their
//  draft), with where its door stands in their draft of the place
export type OwnExit = Exit & { at?: Point };
//  A thing that takes people to a place (building.ts, takes): its entity id,
//  what it's called, and where it leads. A crystal ball, a hatch in the ground
export interface Way {
    id: string;
    title: string;
    to: string;
}
//  how long someone stands at such a thing before they're there, in ms: time
//  for it to be seen to happen (web/space_taken.js)
export const TakesMs = 700;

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
export type TextRule = 'all' | 'kits' | 'exact';
export interface Items {
    out: boolean;
    in: boolean;
    max: number;
}
export const MaxItems = 20;
export const DefaultItems: Readonly<Items> = { out: true, in: true, max: MaxItems };
//  a board's rooms take nothing from outside unless their records say so
export const BoardItems: Readonly<Items> = { out: true, in: false, max: MaxItems };
export interface ResetRule {
    every?: number;
    empty?: number;
}
export const MaxResetHours = 720;
export const MaxEmptyMinutes = 1440;
//  A reset rule as given (a place's settings, a board's room record), or
//  null if it isn't one
export function resetRuleOf(v: unknown): ResetRule | null {
    const r = v as Record<string, unknown> | null;
    const whole = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max;
    if (
        !r ||
        'object' !== typeof r ||
        Array.isArray(r) ||
        Object.keys(r).some(k => 'every' !== k && 'empty' !== k) ||
        (undefined === r.every && undefined === r.empty) ||
        (undefined !== r.every && !whole(r.every, MaxResetHours)) ||
        (undefined !== r.empty && !whole(r.empty, MaxEmptyMinutes))
    ) {
        return null;
    }
    return { ...(undefined !== r.every ? { every: r.every as number } : {}), ...(undefined !== r.empty ? { empty: r.empty as number } : {}) };
}
//  A board room's items or mobs as its record gives them, or null
export function itemsOf(v: unknown, given: Items): Items | null {
    const r = v as Record<string, unknown> | null;
    const ok =
        !!r &&
        'object' === typeof r &&
        !Array.isArray(r) &&
        Object.keys(r).every(k => ['in', 'out', 'max'].includes(k)) &&
        (undefined === r.in || 'boolean' === typeof r.in) &&
        (undefined === r.out || 'boolean' === typeof r.out) &&
        (undefined === r.max || (Number.isInteger(r.max) && (r.max as number) >= 0 && (r.max as number) <= 50));
    return ok ? { out: undefined === r!.out ? given.out : (r!.out as boolean), in: undefined === r!.in ? given.in : (r!.in as boolean), max: undefined === r!.max ? given.max : (r!.max as number) } : null;
}
export const TextRules: readonly TextRule[] = ['all', 'kits', 'exact'];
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
    //  sitting (H43 step c): on which built thing, on which of its seats;
    //  |at| is then the seat, at its height. Any move stands them up first
    seat?: Seat;
    //  the view's own name for the step this answers (hub plan H53), so it
    //  knows which of those it has drawn already the hub has taken up
    step?: string;
}

//  A seat someone sits on: a built thing's id and the place in its list;
//  |facing|, the way the seat faces (set on sitting), and |turning|, how far
//  one may turn from it while sitting: [left, right] in degrees, left 0 or
//  less, right 0 or more (SeatTurning when the seat doesn't say)
export interface Seat {
    thing: string;
    index: number;
    facing?: number;
    turning?: Turning;
}

//  how far one may turn from a seat's facing: [left (0 or less), right (0
//  or more)], degrees clockwise; [-180, 180] is all the way round
export type Turning = [number, number];

//  a seat's turning when it gives none: 45 degrees either way
export const SeatTurning: Turning = [-45, 45];

//  A seat's turning as a record or config gives it: a number N (0 to 180),
//  N either way; or [left, right], left -180 to 0, right 0 to 180. Null when
//  it's neither
export function turningOf(v: unknown): Turning | null {
    const ok = (n: unknown): n is number => 'number' === typeof n && Number.isFinite(n);
    if (ok(v)) {
        return v >= 0 && v <= 180 ? [-v === 0 ? 0 : -v, v] : null;
    }
    if (Array.isArray(v) && 2 === v.length && ok(v[0]) && ok(v[1]) && v[0] >= -180 && v[0] <= 0 && v[1] >= 0 && v[1] <= 180) {
        return [v[0], v[1]];
    }
    return null;
}

//  |turn| held within |seat|'s turning of its facing (as it is, if it has
//  no facing; any way, if it turns all the way round)
export function seatTurn(seat: Seat, turn: number): number {
    if (undefined === seat.facing) {
        return turn;
    }
    const [left, right] = seat.turning ?? SeatTurning;
    if (right - left >= 360) {
        return turn;
    }
    const off = ((((turn - seat.facing + 540) % 360) + 360) % 360) - 180;
    //  past both ends (behind): the nearer end
    let held = off;
    if (off < left || off > right) {
        const away = (end: number) => Math.abs(((((off - end + 540) % 360) + 360) % 360) - 180);
        held = away(left) <= away(right) ? left : right;
    }
    //  one of the FaceSteps ways, unless that's past an end: then the end,
    //  to the whole degree
    const stepped = roundFacing(seat.facing + held);
    const steppedOff = ((((stepped - seat.facing + 540) % 360) + 360) % 360) - 180;
    return steppedOff < left || steppedOff > right ? (((Math.round(seat.facing + held) % 360) + 360) % 360) : stepped;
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

//  ── Gates (build_places_physics.md, decisions 6 and 7)

//  A wall by its compass name: a rectangle has four, an octagon and a
//  round place eight (web/room_shape.js)
export type Wall = CompassWall;
export const Walls: readonly Wall[] = CompassWalls;

//  An opening on a wall, joined to another gate (in this place or
//  another); |at| is where along its wall, in metres from its middle
//  (towards the east, or the south on the east and west walls), |width|
//  and |height| its size
export interface Gate {
    name: string;
    title: string;
    wall: Wall;
    at: number;
    width: number;
    height: number;
    to: { place: string; gate: string };
    //  seen through: the far place drawn in the opening (an archway, an
    //  open door; the owner's, 2026-12-22); and walked through (false: a
    //  window, seen through only). Unsaid: a ring one walks through
    see?: boolean;
    pass?: boolean;
    //  this side's own look (the owner's, 2026-12-23): a model from the
    //  library round the opening, how far back into the wall it's set (a
    //  portal whose glow or tunnel runs on behind it), and what fills it
    frame?: SurfacePick;
    inset?: number;
    //  its opening round (an oval) or not; unsaid, as its frame's is
    round?: boolean;
    fill?: GateFill;
}

//  What fills a gate's opening, before the wall or the far place: a colour
//  (the view's own where it says none), how solid (0 clear to 1), and a
//  picture from the library, still or moving, or an effect the views draw
export interface GateFill {
    colour?: string;
    opacity?: number;
    picture?: SurfacePick;
    moves?: (typeof FillMoves)[number];
    effect?: (typeof FillEffects)[number];
}
export const FillMoves = ['drift', 'spin'] as const;
export const FillEffects = ['swirl', 'ripple', 'mist', 'stars'] as const;
export const MaxInset = 20;

//  |raw| as a gate's fill, checked (|pick| a library name and number);
//  null where it isn't one
function fillOf(raw: unknown, pick: (v: unknown) => SurfacePick | undefined): GateFill | null {
    const f = raw as Record<string, unknown> | null;
    if (!f || 'object' !== typeof f || Array.isArray(f)) {
        return null;
    }
    const ok =
        (undefined === f.colour || ('string' === typeof f.colour && /^#[0-9a-f]{6}$/.test(f.colour))) &&
        (undefined === f.opacity || ('number' === typeof f.opacity && f.opacity >= 0 && f.opacity <= 1)) &&
        (undefined === f.moves || (FillMoves as readonly unknown[]).includes(f.moves)) &&
        (undefined === f.effect || (FillEffects as readonly unknown[]).includes(f.effect)) &&
        !(f.effect && f.picture);
    if (!ok) {
        return null;
    }
    const picture = pick(f.picture);
    return {
        ...(undefined !== f.colour ? { colour: f.colour as string } : {}),
        ...(undefined !== f.opacity ? { opacity: f.opacity as number } : {}),
        ...(picture ? { picture } : {}),
        ...(f.moves ? { moves: f.moves as GateFill['moves'] } : {}),
        ...(f.effect ? { effect: f.effect as GateFill['effect'] } : {}),
    };
}

//  Whether one may go through |g| (a window one may not)
export const passable = (g: Pick<Gate, 'pass'>) => false !== g.pass;

const GateNameRe = /^[a-z0-9][a-z0-9 -]{0,23}$/;
export const MaxGates = 8;

//  A gate's frame on its wall: its outward normal |n| (out of the room)
//  and its tangent |t| (|n| turned clockwise), in x east and z south, at
//  the gate's middle
export function wallFrame(size: Size, g: Pick<Gate, 'wall' | 'at'>): { n: { x: number; z: number }; t: { x: number; z: number } } {
    const s = outlineOf(size).spot(g.wall, g.at);
    return { n: s.n, t: s.t };
}

//  Where a gate's middle is on its wall, on the floor
export function gateCentre(size: Size, g: Pick<Gate, 'wall' | 'at'>): Point {
    const s = outlineOf(size).spot(g.wall, g.at);
    return point(s.x, s.z);
}

//  Through a gate: a point and a velocity at |from|'s opening come out of
//  |to|'s, as through a doorway (across its wall the same way, into the
//  far room). |p| is on |from|'s wall; the result just inside |to|'s
export function throughGate(
    fromSize: Size,
    from: Pick<Gate, 'wall' | 'at'>,
    toSize: Size,
    to: Pick<Gate, 'wall' | 'at'> & Partial<Pick<Gate, 'width' | 'height'>>,
    p: Point,
    v: { x: number; y: number; z: number }
): { p: Point; v: { x: number; y: number; z: number } } {
    const a = wallFrame(fromSize, from);
    const b = wallFrame(toSize, to);
    const ca = gateCentre(fromSize, from);
    const cb = gateCentre(toSize, to);
    //  along |from|'s wall, from its middle; and the velocity out and along
    //  (kept within a narrower or lower far side)
    const half = undefined === to.width ? Infinity : Math.max(0, to.width / 2 - 0.1);
    const u = Math.max(-half, Math.min(half, (p.x - ca.x) * a.t.x + (p.z - ca.z) * a.t.z));
    const y = undefined === to.height ? p.y : Math.min(p.y, Math.max(0, to.height - 0.1));
    const out = v.x * a.n.x + v.z * a.n.z;
    const along = v.x * a.t.x + v.z * a.t.z;
    //  into |to|'s room: -n out, -t along
    const inside = 0.05;
    return {
        p: point(cb.x - u * b.t.x - inside * b.n.x, cb.z - u * b.t.z - inside * b.n.z, y),
        v: { x: -out * b.n.x - along * b.t.x, y: v.y, z: -out * b.n.z - along * b.t.z },
    };
}

//  The gate of |place| whose opening |p| is in, on its wall, if any
export function gateAt(place: Pick<Place, 'size' | 'gates'>, p: Point, slack = 0.01): Gate | null {
    for (const g of place.gates ?? []) {
        const c = gateCentre(place.size, g);
        const { n, t } = wallFrame(place.size, g);
        const off = (p.x - c.x) * n.x + (p.z - c.z) * n.z;
        const u = (p.x - c.x) * t.x + (p.z - c.z) * t.z;
        if (Math.abs(off) <= slack && Math.abs(u) <= g.width / 2 && p.y <= g.height) {
            return g;
        }
    }
    return null;
}
const RoomRe = /^#[a-z0-9_-]{1,32}$/;
const MaxPlaces = 50;
const MaxExits = 12;
const MaxChannels = 10;
//  how long the world keeps where someone was after they left: back
//  within it, they're where they stood, and rejoin without asking
export const RememberMs = 30 * 60 * 1000;

const bad = (why: string) => new HubError('config', `space.places: ${why}`);

//  A feature a builder names (build_building.md decision 12d), and how
//  many a place may have
export const FeatureNameRe = /^[a-z0-9](?:[a-z0-9 '-]{0,38}[a-z0-9])?$/;
export const MaxFeatures = 40;
//  how many solid parts of its own a place has at most
export const MaxSolids = 100;

//  Who owns or builds in one of the hub's places: sets of people, as
//  settings name them, but never a Bluesky list, since a person's list
//  never gives power over the hub's own things (build_groups.md decision 3)
export function buildSets(value: unknown, what: string): string[] {
    const sets = settingSets(value, what);
    for (const s of sets) {
        if ('list' === parseSet(s).kind) {
            throw new HubError('config', `${what}: a Bluesky list can't give power over the hub's places; name a hub group instead`);
        }
    }
    return sets;
}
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
        let size: Size = { ...DefaultSize };
        if (undefined !== p.size) {
            const xz = pairOf(p.size);
            if (!xz || xz.some(n => n < MinSize || n > MaxSize)) {
                throw bad(`${id}'s size is [across, deep] in metres, each ${MinSize} to ${MaxSize}`);
            }
            size = { x: xz[0], z: xz[1] };
        }
        if (undefined !== p.shape) {
            if (!Shapes.includes(p.shape as Shape)) {
                throw bad(`${id}'s shape is ${Shapes.join(', ')}`);
            }
            if ('rectangle' !== p.shape) {
                size.shape = p.shape as Shape;
            }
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
        const features: Record<string, Point> = {};
        if (undefined !== p.features) {
            const given = (p.features && 'object' === typeof p.features && !Array.isArray(p.features) ? p.features : null) as Record<
                string,
                unknown
            > | null;
            if (!given || Object.keys(given).length > MaxFeatures) {
                throw bad(`${id}'s features are { "name": [x, z] }, up to ${MaxFeatures}`);
            }
            for (const [k, v] of Object.entries(given)) {
                const xz = pairOf(v);
                if (!FeatureNameRe.test(k) || !xz || Math.abs(xz[0]) > size.x / 2 || Math.abs(xz[1]) > size.z / 2) {
                    throw bad(`${id}'s feature "${k}": a name of 1 to 40 lower-case letters, digits, spaces or dashes, at [x, z] inside the place`);
                }
                features[k] = point(xz[0], xz[1]);
            }
        }
        //  its floor and walls from the library: { "name": ..., "n": ... }
        const surface = (v: unknown, what: string): SurfacePick | undefined => {
            if (undefined === v) {
                return undefined;
            }
            const s = (v && 'object' === typeof v ? v : {}) as Record<string, unknown>;
            if ('string' !== typeof s.name || !FeatureNameRe.test(s.name) || !Number.isInteger(s.n) || (s.n as number) < 1 || (s.n as number) > 99) {
                throw bad(`${id}'s ${what} is { "name": ..., "n": ... }, a name and variant in the hub's library`);
            }
            return { name: s.name, n: s.n as number };
        };
        const floor = surface(p.floor, 'floor');
        const walls = surface(p.walls, 'walls');
        const scene = surface(p.scene, 'scene');
        if (undefined !== p.sky && ('string' !== typeof p.sky || !/^(#[0-9a-f]{6}|stars)$/.test(p.sky))) {
            throw bad(`${id}'s sky is a colour, "#rrggbb" in lower case, or "stars"`);
        }
        if (undefined !== p.grid && false !== p.grid) {
            throw bad(`${id}'s grid is false, or left out for one drawn`);
        }
        if (undefined !== p.tint && false !== p.tint) {
            throw bad(`${id}'s tint is false, or left out for its walls tinted`);
        }
        if (undefined !== p.dynamic && true !== p.dynamic) {
            throw bad(`${id}'s dynamic is true, or left out`);
        }
        const solids: PlaceSolid[] = [];
        if (undefined !== p.solids) {
            const wrong = () => bad(`${id}'s solids are { "from": [x, z], "to": [x, z], "height": metres }, up to ${MaxSolids}, each inside the place, its height left out for one as high as the place`);
            if (!Array.isArray(p.solids) || p.solids.length > MaxSolids) {
                throw wrong();
            }
            for (const one of p.solids as unknown[]) {
                const s = (one && 'object' === typeof one ? one : {}) as Record<string, unknown>;
                const from = pairOf(s.from);
                const to = pairOf(s.to);
                const out = (xz: [number, number]) => Math.abs(xz[0]) > size.x / 2 + 0.01 || Math.abs(xz[1]) > size.z / 2 + 0.01;
                if (!from || !to || out(from) || out(to) || (undefined !== s.height && !('number' === typeof s.height && s.height > 0 && s.height <= MaxHeight))) {
                    throw wrong();
                }
                solids.push({ from, to, ...(undefined !== s.height ? { height: s.height as number } : {}) });
            }
        }
        let start: Start | undefined;
        if (undefined !== p.start) {
            const s = (p.start && 'object' === typeof p.start ? p.start : {}) as Record<string, unknown>;
            const xz = pairOf(s.at);
            if (!xz || 'number' !== typeof s.facing || !(s.facing >= 0 && s.facing < 360)) {
                throw bad(`${id}'s start is { "at": [x, z], "facing": degrees }, 0 (north) to under 360`);
            }
            if (undefined !== s.up && !('number' === typeof s.up && s.up > 0 && s.up <= MaxUp)) {
                throw bad(`${id}'s start's up is how far up one looks there at first, in degrees, to ${MaxUp}`);
            }
            start = { at: point(xz[0], xz[1]), facing: s.facing, ...(undefined !== s.up ? { up: s.up as number } : {}) };
        }
        const physics = physicsOf(p.physics, id);
        let height = DefaultHeight;
        if (undefined !== p.height) {
            if ('number' !== typeof p.height || !Number.isFinite(p.height) || p.height < MinHeight || p.height > MaxHeight) {
                throw bad(`${id}'s height is in metres, ${MinHeight} to ${MaxHeight}`);
            }
            height = p.height;
        }
        //  a sphere: as wide as deep, as high above its floor's level as
        //  its middle is from its wall (its height its radius)
        if (isSphere(size.shape)) {
            if (size.x !== size.z || size.x / 2 < MinHeight || size.x / 2 > MaxHeight) {
                throw bad(`${id} is a sphere: its size the same across and deep, ${MinHeight * 2} to ${MaxHeight * 2} m`);
            }
            height = size.x / 2;
        }
        const gates: Gate[] = [];
        if (undefined !== p.gates) {
            if (!Array.isArray(p.gates) || p.gates.length > MaxGates) {
                throw bad(`${id}'s gates are a list of up to ${MaxGates}`);
            }
            for (const raw of p.gates as unknown[]) {
                const g = (raw && 'object' === typeof raw ? raw : {}) as Record<string, unknown>;
                const name = 'string' === typeof g.name ? g.name.trim().toLowerCase() : '';
                if (!GateNameRe.test(name)) {
                    throw bad(`${id}'s gates each have a name: 1 to 24 lower-case letters, digits, spaces or dashes`);
                }
                const title = 'string' === typeof g.title ? g.title.trim() : name;
                if (!title || title.length > 60) {
                    throw bad(`${id}'s gate ${name}: a title of up to 60 characters`);
                }
                const wall = g.wall as Wall;
                const outline = outlineOf(size);
                if (!outline.has(wall)) {
                    throw bad(`${id}'s gate ${name}: its wall is ${outline.walls.slice(0, -1).join(', ')} or ${outline.walls.at(-1)}`);
                }
                const half = outline.halfOf(wall);
                const width = undefined === g.width ? 2 : g.width;
                const tall = undefined === g.height ? 2.5 : g.height;
                if ('number' !== typeof width || !(width >= 0.5 && width <= 10) || 'number' !== typeof tall || !(tall >= 1 && tall <= height)) {
                    throw bad(`${id}'s gate ${name}: width 0.5 to 10 m, height 1 m to the place's`);
                }
                const at = undefined === g.at ? 0 : g.at;
                if ('number' !== typeof at || !Number.isFinite(at) || Math.abs(at) + width / 2 > half) {
                    throw bad(`${id}'s gate ${name}: "at" is where along its wall, from the middle, the whole gate on the wall`);
                }
                const to = (g.to && 'object' === typeof g.to ? g.to : {}) as Record<string, unknown>;
                const toPlace = 'string' === typeof to.place ? to.place : '';
                const toGate = 'string' === typeof to.gate ? to.gate.trim().toLowerCase() : '';
                if (!PlaceIdRe.test(toPlace) || !GateNameRe.test(toGate)) {
                    throw bad(`${id}'s gate ${name}: "to" is { "place": ..., "gate": ... }, the gate it's joined to`);
                }
                if (gates.some(x => x.name === name) || exits.some(e => e.name.toLowerCase() === name)) {
                    throw bad(`${id}'s gate ${name}: a name no other gate or exit there has`);
                }
                for (const k of ['see', 'pass', 'round'] as const) {
                    if (undefined !== g[k] && 'boolean' !== typeof g[k]) {
                        throw bad(`${id}'s gate ${name}: "${k}" is true or false`);
                    }
                }
                if (false === g.pass && true !== g.see) {
                    throw bad(`${id}'s gate ${name}: one that can't be gone through is a window, seen through: "see": true`);
                }
                const frame = surface(g.frame, `gate ${name}'s frame`);
                const fill = undefined === g.fill ? null : fillOf(g.fill, v => surface(v, `gate ${name}'s picture`));
                if (undefined !== g.fill && !fill) {
                    throw bad(`${id}'s gate ${name}: its fill is a colour "#rrggbb", an opacity 0 to 1, and a picture (which may ${FillMoves.join(' or ')}) or an effect (${FillEffects.join(', ')})`);
                }
                if (undefined !== g.inset && ('number' !== typeof g.inset || !(g.inset >= 0 && g.inset <= MaxInset))) {
                    throw bad(`${id}'s gate ${name}: its frame is set back 0 to ${MaxInset} m`);
                }
                gates.push({
                    name,
                    title,
                    wall,
                    at,
                    width,
                    height: tall,
                    to: { place: toPlace, gate: toGate },
                    ...(true === g.see ? { see: true } : {}),
                    ...(false === g.pass ? { pass: false } : {}),
                    ...(frame ? { frame } : {}),
                    ...(undefined !== g.inset ? { inset: g.inset as number } : {}),
                    ...(undefined !== g.round ? { round: g.round as boolean } : {}),
                    ...(fill ? { fill } : {}),
                });
            }
        }
        const owners = undefined === p.owners ? [] : buildSets(p.owners, `space.places: ${id}'s owners`);
        const build = undefined === p.build ? [] : buildSets(p.build, `space.places: ${id}'s build`);
        const mods = undefined === p.mods ? [] : buildSets(p.mods, `space.places: ${id}'s mods`);
        let rules: Place['rules'];
        if (undefined !== p.rules) {
            const r = p.rules as Record<string, unknown> | null;
            if (!r || 'object' !== typeof r || Array.isArray(r) || Object.keys(r).some(k => 'text' !== k) || !TextRules.includes(r.text as TextRule)) {
                throw bad(`${id}'s rules are { "text": "all" | "kits" | "exact" }`);
            }
            if ('all' !== r.text) {
                rules = { text: r.text as TextRule };
            }
        }
        const houseRules = undefined === p.houseRules ? null : houseRulesOf(p.houseRules);
        if (undefined !== p.houseRules && !houseRules) {
            throw bad(`${id}'s houseRules are text, at most ${MaxHouseRules} letters`);
        }
        let offers: Place['offers'];
        if (undefined !== p.offers) {
            const o = p.offers;
            if (!('any' === o || (Array.isArray(o) && o.length <= 50 && o.every(n => 'string' === typeof n && NodeNameRe.test(n))))) {
                throw bad(`${id}'s offers are "any" or a list of nodes' names`);
            }
            if ('any' === o || o.length) {
                offers = 'any' === o ? 'any' : [...new Set(o as string[])];
            }
        }
        if (undefined !== p.players && (!Number.isInteger(p.players) || (p.players as number) < 0 || (p.players as number) > 10)) {
            throw bad(`${id}'s players are how many radios may play at once, 0 to 10`);
        }
        let reset: ResetRule | undefined;
        if (undefined !== p.reset) {
            const r = resetRuleOf(p.reset);
            if (!r) {
                throw bad(`${id}'s reset is { "every": hours, 1 to ${MaxResetHours}, "empty": minutes, 1 to ${MaxEmptyMinutes} }, one or both`);
            }
            reset = r;
        }
        let items: Items | undefined;
        if (undefined !== p.items) {
            const r = p.items as Record<string, unknown> | null;
            const ok =
                !!r &&
                'object' === typeof r &&
                !Array.isArray(r) &&
                Object.keys(r).every(k => ['in', 'out', 'max'].includes(k)) &&
                (undefined === r.in || 'boolean' === typeof r.in) &&
                (undefined === r.out || 'boolean' === typeof r.out) &&
                (undefined === r.max || (Number.isInteger(r.max) && (r.max as number) >= 0 && (r.max as number) <= 50));
            if (!ok) {
                throw bad(`${id}'s items are { "in": true | false, "out": true | false, "max": 0 to 50 }`);
            }
            items = { out: false !== r!.out, in: false !== r!.in, max: undefined === r!.max ? MaxItems : (r!.max as number) };
        }
        places.push({
            id,
            title,
            description,
            room,
            exits,
            entry: 0 === i,
            mobs,
            size,
            spots,
            physics,
            height,
            ...(gates.length ? { gates } : {}),
            ...(owners.length ? { owners } : {}),
            ...(build.length ? { build } : {}),
            ...(mods.length ? { mods } : {}),
            ...(houseRules ? { houseRules } : {}),
            ...(rules ? { rules } : {}),
            ...(offers ? { offers } : {}),
            ...(undefined !== p.players ? { players: p.players as number } : {}),
            ...(items ? { items } : {}),
            ...(reset ? { reset } : {}),
            ...(Object.keys(features).length ? { features } : {}),
            ...(floor ? { floor } : {}),
            ...(walls ? { walls } : {}),
            ...(scene ? { scene } : {}),
            ...(solids.length ? { solids } : {}),
            ...(undefined !== p.sky ? { sky: p.sky as string } : {}),
            ...(false === p.grid ? { grid: false as const } : {}),
            ...(false === p.tint ? { tint: false as const } : {}),
            ...(start ? { start } : {}),
            ...(true === p.dynamic ? { dynamic: true as const } : {}),
        });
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
    //  each gate joined to one that names it back
    for (const p of places) {
        for (const g of p.gates ?? []) {
            const far = byId.get(g.to.place)?.gates?.find(x => x.name === g.to.gate);
            if (!far) {
                throw bad(`${p.id}'s gate ${g.name} is joined to ${g.to.place}'s gate ${g.to.gate}, which isn't there`);
            }
            if (far.to.place !== p.id || far.to.gate !== g.name) {
                throw bad(`${g.to.place}'s gate ${g.to.gate} must be joined back to ${p.id}'s gate ${g.name}`);
            }
            if (far === g) {
                throw bad(`${p.id}'s gate ${g.name} is joined to itself`);
            }
            //  an opening is the same from both sides
            if (!!far.see !== !!g.see || passable(far) !== passable(g)) {
                throw bad(`${p.id}'s gate ${g.name} and ${g.to.place}'s gate ${g.to.gate} are one opening: both seen through or neither, both windows or neither`);
            }
        }
    }
    const reached = new Set([places[0]!.id]);
    for (let grew = true; grew; ) {
        grew = false;
        for (const p of places) {
            if (reached.has(p.id)) {
                for (const to of [...p.exits.map(e => e.to), ...(p.gates ?? []).filter(passable).map(g => g.to.place)]) {
                    if (!reached.has(to)) {
                        reached.add(to);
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
//  The one of |ways| that |said| names: its id, its title, or the start of
//  one's title alone
export function findWay(ways: Way[], said: string): Way | null {
    const want = said.trim().toLowerCase();
    if (!want) {
        return null;
    }
    const exact = ways.find(w => w.id === said.trim() || w.title.toLowerCase() === want);
    const starts = ways.filter(w => w.title.toLowerCase().startsWith(want));
    return exact ?? (1 === starts.length ? starts[0]! : null);
}

//  The gate of |place| called |name| (or titled it), if any
export function findGate(place: Pick<Place, 'gates'>, name: string): Gate | null {
    const n = name.trim().toLowerCase();
    return (place.gates ?? []).find(g => g.name === n || g.title.toLowerCase() === n) ?? null;
}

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
    //  every board there is; and what builders made in a place, and how far
    //  round each is its own, for boards scattered there to keep clear of
    boards: () => string[] = () => [];
    madeIn: (place: string) => Stands[] = () => [];
    thingAt: (id: string, place: string) => Point | null = () => null;
    othersIn: (place: string) => { id: string; at: Point }[] = () => [];
    //  boards' rooms (build_board_places.md): whether one is open to
    //  everyone, and why someone may not go into a place, if they may not
    isOpen: (place: string) => boolean = () => true;
    mayEnter: (did: string, place: string) => string | null = () => null;
    //  ways out of |place| only |did| has: into places dug in their draft
    ownExits: (did: string, place: string) => OwnExit[] = () => [];
    //  the things in |place| that take people somewhere
    waysBy: (place: string) => Way[] = () => [];
    //  what stops walking within a place besides its walls: its partitions'
    //  solid stretches (web/partition.js), from the place's built things
    builtBlocks: (place: string) => Block[] = () => [];
    //  those, and the place's own (its model's buildings)
    blocksIn(placeId: string): Block[] {
        return [...solidBlocks(this.byId.get(placeId)?.solids), ...this.builtBlocks(placeId)];
    }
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

    //  The hub's place a board stands in: the one with a spot of its own for
    //  it; else a dynamic one (of several, by its name, so it stays); else
    //  the entryway
    standsIn(board: string): string {
        const hubs = this.places.filter(p => !p.owner && !p.draftOf);
        const fixed = hubs.find(p => p.spots?.[`leaf:${board}`]);
        if (fixed) {
            return fixed.id;
        }
        const open = hubs.filter(p => p.dynamic);
        if (!open.length) {
            return this.entry.id;
        }
        let n = 0;
        for (const c of board) {
            n = (n * 31 + c.charCodeAt(0)) >>> 0;
        }
        return open[n % open.length]!.id;
    }

    //  A place's layout: its size, and where its doors and boards are
    layout(placeId: string): Layout | null {
        const p = this.byId.get(placeId);
        if (!p) {
            return null;
        }
        const scatter = p.dynamic
            ? [
                  ...this.madeIn(p.id),
                  ...(p.gates ?? []).map(g => ({ at: gateCentre(p.size, g), r: 1.5 })),
                  ...(p.start ? [{ at: p.start.at, r: 1.5 }] : []),
              ]
            : null;
        return layoutOf(p.size, p.exits.map(e => e.name), this.boardsIn(p.id), p.spots, (p.portals ?? []).map(x => x.name), scatter);
    }

    //  Where |near| stands in |placeId|: an exit or a board, by the layout;
    //  someone there; anything else, as filled in; null for the middle or
    //  what isn't there
    anchor(placeId: string, near: string | null): Point | null {
        if (null === near) {
            return null;
        }
        if (near.startsWith('gate:')) {
            const place = this.byId.get(placeId);
            const g = place?.gates?.find(x => `gate:${x.name}` === near);
            if (!place || !g) {
                return null;
            }
            //  a step in front of it
            const c = gateCentre(place.size, g);
            const { n } = wallFrame(place.size, g);
            return point(c.x - n.x, c.z - n.z);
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
    spotFor(placeId: string, near: string | null, self: string, from: Point | null = null): Point {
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
        let by = this.anchor(placeId, near);
        //  up to something on a table or a wall: on the floor by it, but
        //  where one flies
        if (by && near!.startsWith('built:') && !this.mayFly(placeId)) {
            by = { ...by, y: 0 };
        }
        return spotBy(place.size, by, taken, !!near?.startsWith('leaf:'), from);
    }

    //  The place's start, or the free spot nearest it: beside it first, then
    //  in rows behind, so nobody comes in standing in another's view
    private startSpot(placeId: string, start: Start, self: string): Point {
        const size = this.byId.get(placeId)!.size;
        const taken = [...this.where].filter(([did, s]) => s.place === placeId && `person:${did}` !== self).map(([, s]) => this.whereNow(s));
        const blocks = this.blocksIn(placeId);
        const rad = (start.facing * Math.PI) / 180;
        const [ahead, right] = [{ x: Math.sin(rad), z: -Math.cos(rad) }, { x: Math.cos(rad), z: Math.sin(rad) }];
        for (let row = 0; row < 4; row++) {
            for (let k = 0; k < 7; k++) {
                const across = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.1;
                const p = point(start.at.x + right.x * across - ahead.x * row, start.at.z + right.z * across - ahead.z * row);
                const q = inside(size, p);
                if (Math.hypot(q.x - p.x, q.z - p.z) < 0.01 && !blocks.some(b => within(b, p)) && taken.every(t => Math.hypot(t.x - p.x, t.z - p.z) >= 0.9)) {
                    return q;
                }
            }
        }
        return inside(size, start.at);
    }

    //  Standing in |placeId| by |near|, at a free spot; walked from |was|
    //  when that is in the same place
    standingAt(placeId: string, near: string | null, self: string, was: Standing | null, speed = this.walkSpeed): Standing {
        const from = was && was.place === placeId ? this.whereNow(was) : null;
        const start = near || from || !self.startsWith('person:') ? undefined : this.byId.get(placeId)!.start;
        if (start) {
            return { place: placeId, near: null, since: this.stamp(), at: this.startSpot(placeId, start, self), from: null, speed, facing: start.facing };
        }
        const spot = this.spotFor(placeId, near, self, from);
        //  up to something or someone: no further than what's in the way (a
        //  door, a board: gone to all the same, wherever one stood)
        const at = near && !/^(exit|gate|portal|leaf):/.test(near) ? this.unblocked(placeId, from, spot) : spot;
        const facing = this.facingFor(placeId, at, from, near, was);
        return {
            place: placeId,
            near,
            since: this.startsAt(was, from, at),
            at,
            from,
            speed,
            ...(undefined !== facing ? { facing } : {}),
        };
    }

    //  Standing at |p| in |placeId| (kept inside its walls), by whatever
    //  is nearest there, if anything is near; walked from |was|
    standingOn(placeId: string, p: Point, self: string, was: Standing | null, speed = this.walkSpeed): Standing {
        const from = was && was.place === placeId ? this.whereNow(was) : null;
        const at = this.unblocked(placeId, from, inside(this.byId.get(placeId)!.size, p));
        const facing = this.facingFor(placeId, at, from, null, was);
        return {
            place: placeId,
            near: this.nearest(placeId, at, self),
            since: this.startsAt(was, from, at),
            at,
            from,
            speed,
            ...(undefined !== facing ? { facing } : {}),
        };
    }

    //  |to|, or as far towards it from |from| as one gets before a
    //  partition stops one (a straight walk; through its doorways)
    unblocked(placeId: string, from: Point | null, to: Point): Point {
        if (!from) {
            return to;
        }
        const v = { x: to.x - from.x, z: to.z - from.z };
        const t = blockHit(this.blocksIn(placeId), from, v);
        return t < 1 ? point(from.x + v.x * t, from.z + v.z * t, to.y) : to;
    }

    //  When a walk from |from| to |at| starts (facing.md): once one has
    //  turned from the way one faced to the way one goes, at TurnDegPerSecond;
    //  at once when one doesn't walk, or didn't face a way
    private startsAt(was: Standing | null, from: Point | null, at: Point): string {
        if (!from || !was || undefined === was.facing || Math.hypot(at.x - from.x, at.z - from.z) <= 0.05) {
            return this.stamp();
        }
        const goes = facingOf(at.x - from.x, at.z - from.z);
        const turn = Math.abs(((goes - was.facing + 540) % 360) - 180);
        return new Date(this.now() + Math.round((turn / TurnDegPerSecond) * 1000)).toISOString();
    }

    //  The way one faces at |at| (facing.md): toward |near| when one went
    //  up to it (someone, or something, clicked on or approached), else
    //  the way one walked from |from|; come in by a door, gate or portal,
    //  into the room; else as one faced before, in the same place
    private facingFor(placeId: string, at: Point, from: Point | null, near: string | null, was: Standing | null): number | undefined {
        const way = !!near && /^(exit|gate|portal):/.test(near);
        const toward = near && !way ? this.anchor(placeId, near) : null;
        if (toward && Math.hypot(toward.x - at.x, toward.z - at.z) > 0.05) {
            return facingOf(toward.x - at.x, toward.z - at.z);
        }
        if (from && Math.hypot(at.x - from.x, at.z - from.z) > 0.05) {
            return facingOf(at.x - from.x, at.z - from.z);
        }
        if (way && !from && Math.hypot(at.x, at.z) > 0.05) {
            return facingOf(-at.x, -at.z);
        }
        return was && was.place === placeId ? was.facing : undefined;
    }

    //  Turn |did| where they stand: to |facing| (degrees clockwise from
    //  north), or toward |target| (someone or something here, a door).
    //  Rounded to FaceSteps ways; at most one a HeadMinMs, as headings.
    //  Returns what to tell them
    face(did: string, facing: number | null, target: string | null = null): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        let turn: number;
        if (null !== target) {
            const toward = this.anchor(s.place, target);
            const p = this.whereNow(s);
            if (!toward || Math.hypot(toward.x - p.x, toward.z - p.z) < 0.05) {
                return "That isn't here.";
            }
            turn = facingOf(toward.x - p.x, toward.z - p.z);
        } else if (null !== facing && Number.isFinite(facing)) {
            turn = roundFacing(facing);
        } else {
            return 'Which way?';
        }
        //  (on its own count: a turn sent right after a stop took the place
        //  of the stop still waiting, and one ran on)
        this.throttled(`${did} facing`, () => this.faceNow(did, turn));
        return null;
    }

    private faceNow(did: string, facing: number): void {
        const s = this.where.get(did);
        if (s?.seat) {
            facing = seatTurn(s.seat, facing);
        }
        if (!s || s.facing === facing) {
            return;
        }
        //  the same walk or flight, only turned
        const to: Standing = { ...s, facing };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
    }

    //  A place's physics and its box (physics.ts)
    physicsIn(placeId: string): { physics: Physics; box: Box } {
        const p = this.byId.get(placeId)!;
        return {
            physics: p.physics ?? DefaultPhysics,
            box: {
                hx: p.size.x / 2,
                hz: p.size.z / 2,
                height: p.height ?? DefaultHeight,
                ...(p.size.shape ? { shape: p.size.shape } : {}),
                ...(lowOf(p.size, (p.physics ?? DefaultPhysics).mode) < 0 ? { low: lowOf(p.size, (p.physics ?? DefaultPhysics).mode) } : {}),
            },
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
    //  HeadSteps ways and quarter speeds. With |facing| (degrees, a view
    //  with a forward of its own: strafing, backing), one faces that way,
    //  not the way one goes (facing.md). Returns what to tell them
    head(did: string, dir: { x: number; y: number; z: number }, run = false, facing: number | null = null, step?: string): string | null {
        if (!this.where.has(did)) {
            return "You're not in the world: open the chat to step in.";
        }
        if (![dir.x, dir.y, dir.z].every(n => Number.isFinite(n))) {
            return 'Which way?';
        }
        const turn = null !== facing && Number.isFinite(facing) ? roundFacing(facing) : null;
        this.throttled(did, () => this.headNow(did, dir, run, turn, step));
        return null;
    }

    stop(did: string, step?: string): string | null {
        if (!this.where.has(did)) {
            return "You're not in the world: open the chat to step in.";
        }
        this.throttled(did, () => this.stopNow(did, null, step));
        return null;
    }

    //  Whether one may fly in |placeId|
    mayFly(placeId: string): boolean {
        const { physics } = this.physicsIn(placeId);
        return 'weightless' === physics.mode || physics.fly;
    }

    private headNow(did: string, dir: { x: number; y: number; z: number }, run: boolean, turn: number | null = null, step?: string): void {
        const s = this.where.get(did);
        if (!s || (s.flight?.length && this.arrivesAt(s) > this.now())) {
            return;
        }
        if (s.seat && Math.hypot(dir.x, this.mayFly(s.place) ? dir.y : 0, dir.z) >= 0.1) {
            //  moving off a seat: up first, then on from where they stand
            this.stand(did);
            return this.headNow(did, dir, run, turn, step);
        }
        const from = this.whereNow(s);
        const { physics, box } = this.physicsIn(s.place);
        //  worked out as the view that sent it did (web/own_walk.js)
        const way = headingOf(from, dir, run, {
            size: this.byId.get(s.place)!.size,
            mode: physics.mode,
            fly: this.mayFly(s.place),
            height: box.height,
            blocks: this.blocksIn(s.place),
            walkSpeed: this.walkSpeed,
            maxSpeed: this.maxSpeed,
        });
        if (!way) {
            return this.stopNow(did, turn, step);
        }
        const { u, speed, t } = way;
        const at = point(from.x + u.x * t, from.z + u.z * t, from.y + u.y * t);
        //  keys move one without turning one (facing.md, as Minecraft): one turns
        //  by looking (the 3D view sends it as |turn|) or on the spot
        const facing = null !== turn ? turn : s.facing;
        const to: Standing = {
            place: s.place,
            near: this.nearest(s.place, at, `person:${did}`),
            since: this.stamp(),
            at,
            from,
            speed,
            ...(undefined !== facing ? { facing } : {}),
            ...(step ? { step } : {}),
        };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        this.resettle(`person:${did}`, s.place);
        //  walking into a gate or a door takes them through it, once there
        const gate = gateAt(this.byId.get(s.place)!, at);
        if (gate && passable(gate)) {
            this.later(Math.max(0, this.arrivesAt(to) - this.now()), () => {
                if (this.where.get(did) === to) {
                    this.goGate(did, gate);
                }
            });
            return;
        }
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

    private stopNow(did: string, turn: number | null = null, step?: string): void {
        const s = this.where.get(did);
        if (!s || (s.flight?.length && this.arrivesAt(s) > this.now())) {
            return;
        }
        //  sitting: still sitting, turned if they turned (not past SeatTurn)
        if (s.seat) {
            if (null !== turn) {
                turn = seatTurn(s.seat, turn);
            }
            if (null !== turn && turn !== s.facing) {
                const to: Standing = { ...s, facing: turn };
                this.where.set(did, to);
                this.tell({ did, from: s, to, exit: null, by: null });
            }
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
        if (null !== turn) {
            to.facing = turn;
        } else if (undefined !== s.facing) {
            to.facing = s.facing;
        }
        if (step) {
            to.step = step;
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
        this.stand(did);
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
        //  gates (build_places_physics.md), a step in front of each, at any
        //  height within its opening: not in the layout's spots, so the use
        //  button had nothing to go through
        for (const g of this.byId.get(placeId)?.gates ?? []) {
            const a = this.anchor(placeId, `gate:${g.name}`);
            if (a) {
                consider(`gate:${g.name}`, point(a.x, a.z, Math.min(Math.max(at.y, 0), g.height)));
            }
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
    //  The hub's own places, made anew while it runs (build_building.md step
    //  3: a place dug, resized, given an exit or a feature): boards' rooms
    //  and their doors stay as they were, a door whose place went moves to
    //  the entryway, and anyone in a place that went is put in the entryway
    setHubPlaces(next: Place[]): void {
        if (!next.length) {
            return;
        }
        const doors = new Map<string, Exit[]>();
        for (const p of this.places.filter(p => !p.owner)) {
            doors.set(p.id, p.exits.filter(e => e.board));
        }
        const ids = new Set(next.map(p => p.id));
        const entry = next.find(p => !p.draftOf) ?? next[0]!;
        for (const p of next) {
            for (const d of doors.get(p.id) ?? []) {
                if (!p.exits.some(e => e.name === d.name)) {
                    p.exits.push(d);
                }
            }
        }
        for (const [id, list] of doors) {
            if (ids.has(id)) {
                continue;
            }
            for (const d of list) {
                const name = entry.exits.some(e => e.name === d.name) ? `${d.name} (${d.board})` : d.name;
                entry.exits.push({ ...d, name });
            }
        }
        const rooms = this.places.filter(p => p.owner);
        //  a board's way out leads where its door now is
        for (const r of rooms) {
            r.exits = r.exits.map(e => {
                if (ids.has(e.to) || this.byId.get(e.to)?.owner) {
                    return e;
                }
                return { ...e, to: entry.id };
            });
        }
        const gone = new Map(this.places.filter(p => !p.owner && !ids.has(p.id)).map(p => [p.id, p]));
        this.places = [...next, ...rooms];
        this.byId = new Map(this.places.map(p => [p.id, p]));
        this.entry = entry;
        for (const [did, s] of [...this.where]) {
            const was = gone.get(s.place);
            if (was) {
                //  out of a draft's place: back to the place it was dug from
                const back = was.draftOf && this.byId.has(was.draftOf.place) ? was.draftOf.place : entry.id;
                this.moveTo(did, back, null, null, 'the hub');
            }
        }
        for (const l of this.placeListeners) {
            l();
        }
    }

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
    throwThing(placeId: string, from: Point, to: [number, number], look: ThingLook, by: string): Thing & { final: ThingFinal } {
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
        //  its legs: through any gates it meets (decision 7), at most three
        const legs = this.legsOf(placeId, from, velocity(hi));
        const start = this.now();
        const made: Thing[] = legs.map(leg => ({
            id: `thing:${++this.thingCount}`,
            place: leg.place,
            look,
            by,
            since: new Date(start + leg.startMs).toISOString(),
            from: leg.from,
            at: leg.at,
            flight: leg.pieces,
            landsAt: start + leg.endMs,
            ...(leg.gate ? { through: leg.gate } : {}),
        }));
        const last = made[made.length - 1]!;
        //  each leg appears when the one before reaches its gate
        made.forEach((thing, i) => {
            const show = () => {
                if (i > 0) {
                    const before = made[i - 1]!;
                    if (this.things.get(before.id) !== before) {
                        //  picked up before it got there
                        return;
                    }
                    this.things.delete(before.id);
                }
                this.things.set(thing.id, thing);
                this.thingsChanged();
                if (thing === last) {
                    //  it goes a minute after it lands, unless picked up first
                    this.later(Math.max(0, thing.landsAt - this.now()) + ThingRestsMs, () => {
                        if (this.things.get(thing.id) === thing) {
                            this.things.delete(thing.id);
                            this.thingsChanged();
                        }
                    });
                }
            };
            if (0 === i) {
                show();
            } else {
                this.later(Math.max(0, Date.parse(thing.since) - this.now()), show);
            }
        });
        return { ...made[0]!, final: { id: last.id, place: last.place, at: last.at, landsAt: last.landsAt } };
    }

    //  A flight's legs from |from| at |v| in |placeId|: where it meets a
    //  gate's opening on a wall it goes on out of the joined gate, turned as
    //  a doorway turns it, under the far place's physics
    //  (a built thing's, build_building.md §10.9: with its own physics
    //  over the place's, |own|; and through only the gates |passes| lets
    //  it, off the others as off the wall)
    legsOf(
        placeId: string,
        from: Point,
        v: { x: number; y: number; z: number },
        own: Partial<Physics> = {},
        passes: (from: string, to: string) => boolean = () => true
    ): ThingLeg[] {
        const legs: ThingLeg[] = [];
        let place = placeId;
        let p = from;
        let vel = v;
        let startMs = 0;
        for (let n = 0; n < 4; n++) {
            const inPlace = this.physicsIn(place);
            const box = inPlace.box;
            const physics = { ...inPlace.physics, ...own };
            const f = flight(physics, box, p, vel);
            const here = this.byId.get(place)!;
            let crossing: { i: number; at: Point; v: { x: number; y: number; z: number }; gate: Gate } | null = null;
            for (let i = 1; i < f.pieces.length && !crossing && n < 3; i++) {
                const piece = f.pieces[i]!;
                const prev = f.pieces[i - 1]!;
                const at = point(piece.at.x, piece.at.z, piece.at.y);
                const gate = gateAt(here, at, 0.02);
                const across = Math.abs(prev.v.x) + Math.abs(prev.v.z) > 1e-9;
                if (!gate || !passable(gate) || !across || !passes(place, gate.to.place)) {
                    continue;
                }
                const s = (piece.t - prev.t) / 1000;
                const vAt =
                    'glide' === prev.kind
                        ? { x: prev.v.x * Math.exp(-physics.damping * s), y: prev.v.y * Math.exp(-physics.damping * s), z: prev.v.z * Math.exp(-physics.damping * s) }
                        : { x: prev.v.x, y: prev.v.y - physics.g * s, z: prev.v.z };
                //  only going out through it, not along it
                const { n: out } = wallFrame(here.size, gate);
                if (vAt.x * out.x + vAt.z * out.z > 0.01) {
                    crossing = { i, at, v: vAt, gate };
                }
            }
            if (!crossing) {
                legs.push({ place, from: p, at: point(f.rest.x, f.rest.z, f.rest.y), pieces: f.pieces, startMs, endMs: startMs + f.restMs, gate: null });
                break;
            }
            const endT = f.pieces[crossing.i]!.t;
            const pieces = [...f.pieces.slice(0, crossing.i), { t: endT, kind: 'rest' as const, at: { x: crossing.at.x, y: crossing.at.y, z: crossing.at.z }, v: { x: 0, y: 0, z: 0 } }];
            legs.push({ place, from: p, at: crossing.at, pieces, startMs, endMs: startMs + endT, gate: crossing.gate.name });
            const far = this.byId.get(crossing.gate.to.place)!;
            const farGate = far.gates!.find(g => g.name === crossing!.gate.to.gate)!;
            const mapped = throughGate(here.size, crossing.gate, far.size, farGate, crossing.at, crossing.v);
            place = far.id;
            p = mapped.p;
            vel = mapped.v;
            startMs += endT;
        }
        return legs;
    }

    //  Picked up, or gone
    takeThing(id: string): boolean {
        const had = this.things.delete(id);
        if (had) {
            this.thingsChanged();
        }
        return had;
    }

    //  Whether anyone is in |placeId|
    anyoneIn(placeId: string): boolean {
        for (const s of this.where.values()) {
            if (s.place === placeId) {
                return true;
            }
        }
        return false;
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
            //  (standing: a seat isn't kept)
            ...[...this.where].map(([did, { seat: _seat, ...s }]) => ({ did, standing: { ...s, at: this.whereNow(s), from: null }, at: null })),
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
        const { seat: _seat, ...kept } = standing;
        void _seat;
        this.left.set(did, { standing: { ...kept, at: this.whereNow(standing), from: null }, at: this.now() });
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
        const own = this.ownExits(did, s.place);
        const exit: OwnExit | null = findExit(here, exitName) ?? findExit({ ...here, exits: own }, exitName);
        const gate = exit ? null : findGate(here, exitName);
        if (gate) {
            return this.goGate(did, gate);
        }
        const ways = exit ? [] : this.waysBy(s.place);
        const way = findWay(ways, exitName);
        if (way) {
            return this.goBy(did, way);
        }
        if (!exit) {
            const names = [...here.exits.map(e => e.name), ...own.map(e => e.name), ...(here.gates ?? []).map(g => g.name), ...ways.map(w => w.title)];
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
            walking = exit.at ? { ...this.standingOn(s.place, exit.at, `person:${did}`, s), near: door } : this.standingAt(s.place, door, `person:${did}`, s);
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

    //  Through a gate (decision 7): up to it, then out of the gate it's
    //  joined to, a step in front of it, facing into the room. Who may enter
    //  the far place holds, as for an exit
    goGate(did: string, gate: Gate): string | null {
        if (!passable(gate)) {
            return `${gate.title.charAt(0).toUpperCase()}${gate.title.slice(1)} is a window: you can see through it, but not go through.`;
        }
        const s = this.where.get(did)!;
        const shut = gate.to.place !== s.place ? this.mayEnter(did, gate.to.place) : null;
        if (shut) {
            return shut;
        }
        const spot = `gate:${gate.name}`;
        let walking = s;
        if (s.near !== spot) {
            walking = this.standingAt(s.place, spot, `person:${did}`, s);
            this.where.set(did, walking);
            this.tell({ did, from: s, to: walking, exit: null, by: null });
            this.resettle(`person:${did}`, s.place);
        }
        const through = () => {
            if (this.where.get(did) !== walking || !this.byId.has(gate.to.place) || this.mayEnter(did, gate.to.place)) {
                return;
            }
            const was = this.where.get(did)!;
            const far = this.byId.get(gate.to.place)!;
            const g = far.gates?.find(x => x.name === gate.to.gate);
            if (!g) {
                return;
            }
            const { n } = wallFrame(far.size, g);
            const to: Standing = {
                ...this.standingAt(far.id, `gate:${g.name}`, `person:${did}`, null),
                facing: facingOf(-n.x, -n.z),
            };
            this.where.set(did, to);
            this.tell({ did, from: was, to, exit: gate.name, by: null });
            this.resettle(`person:${did}`, was.place);
        };
        const wait = this.arrivesAt(walking) - this.now();
        if (wait > 0) {
            this.later(wait, through);
        } else {
            through();
        }
        return null;
    }

    //  Taken somewhere by a thing: up to it, then, TakesMs on, beside
    //  whatever takes people back there, looking away from it, or where the
    //  place has people come in. Who may enter holds, as for a gate; moving
    //  off meanwhile calls it off
    goBy(did: string, way: Way): string | null {
        const s = this.where.get(did)!;
        const shut = way.to !== s.place ? this.mayEnter(did, way.to) : null;
        if (shut) {
            return shut;
        }
        let walking = s;
        if (s.near !== way.id || s.seat) {
            //  (on the floor, however high the thing hangs)
            walking = this.standingAt(s.place, way.id, `person:${did}`, s);
            walking.at = point(walking.at.x, walking.at.z);
            this.where.set(did, walking);
            this.tell({ did, from: s, to: walking, exit: null, by: null });
            this.resettle(`person:${did}`, s.place);
        }
        const from = s.place;
        this.later(Math.max(0, this.arrivesAt(walking) - this.now()) + TakesMs, () => {
            const still = this.waysBy(from).some(w => w.id === way.id && w.to === way.to);
            if (this.where.get(did) !== walking || !still || !this.byId.has(way.to) || this.mayEnter(did, way.to)) {
                return;
            }
            const back = this.waysBy(way.to).find(w => w.to === from && w.id !== way.id);
            const to = this.standingAt(way.to, back?.id ?? null, `person:${did}`, null);
            to.at = point(to.at.x, to.at.z);
            const thing = back ? this.anchor(way.to, back.id) : null;
            if (thing && Math.hypot(to.at.x - thing.x, to.at.z - thing.z) > 0.05) {
                to.facing = facingOf(to.at.x - thing.x, to.at.z - thing.z);
            }
            this.where.set(did, to);
            this.tell({ did, from: walking, to, exit: way.title, by: null });
            this.resettle(`person:${did}`, from);
        });
        return null;
    }

    //  Sit |did| on |seat|, at |at| (the seat, at its height), facing
    //  |facing|: in the place they're in. Returns what to tell them if not
    sit(did: string, seat: Seat, at: Point, facing: number): string | null {
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        //  (a built thing's seat: by it; a piece of furniture's: by nothing
        //  else in the place, the seat saying where)
        const near = seat.thing.startsWith('furniture:') ? null : `built:${seat.thing}`;
        const to: Standing = { place: s.place, near, since: this.stamp(), at, from: null, speed: this.walkSpeed, facing: roundFacing(facing), seat: { thing: seat.thing, index: seat.index, facing: roundFacing(facing), ...(seat.turning ? { turning: seat.turning } : {}) } };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        return null;
    }

    //  Who sits on |thing|'s seats, and on which
    sittersOn(thing: string): { did: string; index: number }[] {
        const out: { did: string; index: number }[] = [];
        for (const [did, s] of this.where) {
            if (s.seat?.thing === thing) {
                out.push({ did, index: s.seat.index });
            }
        }
        return out;
    }

    //  |did| up from their seat, if they sit: standing on the floor a step
    //  ahead of it. Returns whether they sat
    stand(did: string): boolean {
        const s = this.where.get(did);
        if (!s?.seat) {
            return false;
        }
        const f = ((s.facing ?? 0) * Math.PI) / 180;
        const at = inside(this.byId.get(s.place)!.size, point(s.at.x + Math.sin(f) * StandAhead, s.at.z - Math.cos(f) * StandAhead));
        const to: Standing = { place: s.place, near: this.nearest(s.place, at, `person:${did}`), since: this.stamp(), at, from: null, speed: this.walkSpeed, ...(undefined !== s.facing ? { facing: s.facing } : {}) };
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by: null });
        return true;
    }

    //  Walk to a spot in the place they're in: |x|, |z| metres from its
    //  middle (east, south). Returns what to tell them if they can't
    walk(did: string, x: number, z: number): string | null {
        this.stand(did);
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
        this.stand(did);
        const s = this.where.get(did);
        if (!s) {
            return "You're not in the world: open the chat to step in.";
        }
        const here = this.byId.get(s.place)!;
        if (near === `person:${did}`) {
            return "You're already there.";
        }
        const portal = (n: string) =>
            (here.portals ?? []).some(x => `portal:${x.name}` === n) || (here.gates ?? []).some(x => `gate:${x.name}` === n);
        if (
            null !== near &&
            !(near.startsWith('exit:')
                ? here.exits.some(e => `exit:${e.name}` === near)
                : near.startsWith('portal:') || near.startsWith('gate:')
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

    //  A moderator puts someone back where one arrives in the place they're
    //  in, as if they had just come in (Resonite's respawn: for someone
    //  stuck): off any seat, not walked there. Returns why not, if not
    respawn(did: string, by: string): string | null {
        if (!this.where.has(did)) {
            return "They aren't in the world.";
        }
        this.stand(did);
        const s = this.where.get(did)!;
        const to = this.standingAt(s.place, null, `person:${did}`, null);
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit: null, by });
        this.resettle(`person:${did}`, s.place);
        return null;
    }

    private moveTo(did: string, placeId: string, near: string | null, exit: string | null, by: string | null): void {
        this.stand(did);
        const s = this.where.get(did)!;
        const there = this.byId.get(placeId)!;
        //  by an exit: they stand by the way back, if there is one
        let arriving = near;
        let at: Point | undefined;
        if (exit && placeId !== s.place) {
            const back: OwnExit | undefined = there.exits.find(e => e.to === s.place) ?? this.ownExits(did, placeId).find(e => e.to === s.place);
            arriving = back ? `exit:${back.name}` : null;
            at = back?.at;
        }
        const to = at ? { ...this.standingOn(placeId, at, `person:${did}`, s), near: arriving } : this.standingAt(placeId, arriving, `person:${did}`, s);
        this.where.set(did, to);
        this.tell({ did, from: s, to, exit, by });
        this.resettle(`person:${did}`, s.place);
    }
}
