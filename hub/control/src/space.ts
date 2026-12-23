//  Positions in a place (build_places.md §6, stage 1): each place has a
//  frame in metres, as Minecraft's (so generated maps can follow its
//  rules): the origin in the middle of the place, x east, z south, y up,
//  one unit a metre. The hub lays out where a place's doors and boards are
//  (the admin may set any of them), and keeps where each person and mob
//  stands; where they stand is still said in words too (`near`), which
//  the text views, permissions and mobs' programs use, and positions follow
//  from it: stepping up to something picks a free spot beside it.
//
//  Movement is sent as an intention (§6.1, 7): where something was, where
//  it is going, from when, at what speed; each view animates it.

import { inBall, isSphere, outlineOf, type Shape } from '../web/room_shape.js';

export type { Shape };

export interface Point {
    x: number;
    y: number;
    z: number;
}

//  A place's size: across (x, west to east) and deep (z, north to south),
//  in metres, and its shape (web/room_shape.js; a rectangle when unsaid)
export interface Size {
    x: number;
    z: number;
    shape?: Shape;
}

export interface Layout {
    size: Size;
    //  "exit:<name>", "leaf:<board>": where each stands
    spots: Record<string, Point>;
}

export const DefaultSize = { x: 30, z: 20 };
export const MinSize = 4;
export const MaxSize = 500;
//  how far from something one stands by it, and how close two may stand
const Beside = 1.2;
const Apart = 0.8;
//  kept this far inside a place's walls
const Margin = 0.5;

export const point = (x: number, z: number, y = 0): Point => ({ x: round(x), y: round(y), z: round(z) });
const round = (n: number) => Math.round(n * 100) / 100;
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

//  Where a door goes, by its name, as fractions of the half-size; then
//  spare spots for other names, in order
const Doors: Record<string, [number, number]> = {
    north: [0, -0.9],
    south: [0, 0.9],
    east: [0.85, 0],
    west: [-0.85, 0],
    northeast: [0.8, -0.8],
    northwest: [-0.8, -0.8],
    southeast: [0.8, 0.8],
    southwest: [-0.8, 0.8],
    up: [0.4, -0.9],
    down: [-0.4, 0.9],
};
const Spare: [number, number][] = [
    [-0.4, -0.9],
    [0.4, 0.9],
    [-0.85, -0.5],
    [0.85, 0.5],
    [-0.85, 0.5],
    [0.85, -0.5],
    [0.4, -0.9],
    [-0.4, 0.9],
    [0.8, -0.8],
    [-0.8, 0.8],
    [-0.8, -0.8],
    [0.8, 0.8],
];

//  A place's layout: its size, its doors on its walls by their names, its
//  boards (|boards|, by name) round the middle, as the map has always drawn
//  them; any spot the admin set (|given|) in place of the hub's
export function layoutOf(
    size: Size,
    exits: string[],
    boards: string[],
    given: Record<string, Point> = {},
    //  portals into text worlds (build_places.md §5, stage 3), by name:
    //  in the spare spots after the doors
    portals: string[] = [],
    //  a dynamic place's (build_hub_areas.md §7): its boards with no spot
    //  of their own scattered in it, clear of what stands there
    scatter: Stands[] | null = null
): Layout {
    const hx = size.x / 2;
    const hz = size.z / 2;
    const spots: Record<string, Point> = {};
    const used = new Set<string>();
    const take = (f: [number, number]) => {
        used.add(f.join());
        return wallSpot(size, point(f[0] * hx, f[1] * hz));
    };
    const later: string[] = [];
    for (const name of exits) {
        const f = Doors[name.replace(/\s+/g, '')];
        if (f && !used.has(f.join())) {
            spots[`exit:${name}`] = take(f);
        } else {
            later.push(name);
        }
    }
    for (const name of later) {
        const f = Spare.find(s => !used.has(s.join()));
        spots[`exit:${name}`] = f ? take(f) : point(0, 0);
    }
    for (const name of portals) {
        const f = Spare.find(s => !used.has(s.join()));
        spots[`portal:${name}`] = f ? take(f) : point(0, -0.5 * hz);
    }
    const sorted = [...boards].sort();
    const n = sorted.length;
    sorted.forEach((name, i) => {
        //  an even number of boards starts beside the middle, not above it
        const a = -Math.PI / 2 + (n % 2 ? 0 : Math.PI / n) + (2 * Math.PI * i) / Math.max(n, 1);
        spots[`leaf:${name}`] = point(0.75 * hx * Math.cos(a), -0.08 * hz + 0.69 * hz * Math.sin(a));
    });
    for (const [k, p] of Object.entries(given)) {
        if (k in spots) {
            spots[k] = inside(size, p);
        }
    }
    if (scatter) {
        const stand: Stands[] = [
            ...scatter,
            ...Object.entries(spots).filter(([k]) => !k.startsWith('leaf:') || k in given).map(([, at]) => ({ at, r: 1 })),
        ];
        for (const name of sorted) {
            const key = `leaf:${name}`;
            if (key in given) {
                continue;
            }
            spots[key] = scattered(size, name, stand) ?? spots[key]!;
            stand.push({ at: spots[key]!, r: BoardRoom });
        }
    }
    return { size: { ...size }, spots };
}

//  What stands in a place, and how far round it is its own
export interface Stands {
    at: Point;
    r: number;
}

//  A board's stand and the posts beside it (space_3d.js syncBoards)
const BoardRoom = 2;

//  A spot for |name| anywhere in a place that is clear of |stand|: by
//  chance, but the same each time it's asked for the same name, so it stays
//  put until something is stood on it; null where there's no room
function scattered(size: Size, name: string, stand: Stands[]): Point | null {
    let seed = 2166136261;
    for (const c of name) {
        seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    }
    //  (mulberry32)
    const chance = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 200; i++) {
        const p = point((chance() - 0.5) * size.x * 0.8, (chance() - 0.5) * size.z * 0.8);
        const q = inside(size, p);
        if (Math.hypot(q.x - p.x, q.z - p.z) < 0.01 && stand.every(s => Math.hypot(s.at.x - p.x, s.at.z - p.z) >= s.r + BoardRoom)) {
            return p;
        }
    }
    return null;
}

//  A door's spot, in a shape not a rectangle: as far in from the nearest
//  wall as in a rectangle (a door by a rectangle's corner is by an
//  octagon's cut corner), within the walls
function wallSpot(size: Size, p: Point): Point {
    if (!size.shape || 'rectangle' === size.shape) {
        return p;
    }
    const o = outlineOf(size);
    const off = Math.max(Margin, Math.min(size.x / 2 - Math.abs(p.x), size.z / 2 - Math.abs(p.z)));
    const near = o.nearest(p);
    const s = o.spot(near.wall, near.at);
    return inside(size, point(s.x - s.n.x * off, s.z - s.n.z * off, p.y));
}

//  |p| kept within a place's walls
export function inside(size: Size, p: Point): Point {
    //  a sphere's: within the ball, closer in above and below its middle
    if (isSphere(size.shape)) {
        const b = inBall(size.x / 2, p, Margin);
        return point(b.x, b.z, b.y);
    }
    const q = outlineOf(size).inside(p, Margin);
    return point(q.x, q.z, p.y);
}

//  A free spot to stand by |target| (null: the middle of the place): a step
//  from it towards the middle, else round it, never closer than a little
//  to anyone in |taken|; in front of a board (|board|), along it
//  |from|, where the one going there comes from: the spot nearest it,
//  on the straight way to the target (facing.md), else round from there
export function spotBy(size: Size, target: Point | null, taken: Point[], board = false, from: Point | null = null): Point {
    const free = (p: Point) => taken.every(t => Math.hypot(t.x - p.x, t.z - p.z) >= Apart);
    const within = (p: Point) => {
        const q = inside(size, p);
        return q.x === p.x && q.z === p.z;
    };
    const tries: Point[] = [];
    if (board && target) {
        //  in front of it (south of it on the map), along it, a row at a time
        for (let row = 0; row < 4; row++) {
            for (let k = 0; k < 7; k++) {
                const dx = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.1;
                tries.push(point(target.x + dx, target.z + 1.6 + row * 0.9, target.y));
            }
        }
    } else {
        const at = target ?? point(0, 0);
        //  towards whoever comes, if they come from somewhere a way off;
        //  else towards the middle (from the middle itself: south, the way in)
        const comes = !!target && !!from && Math.hypot(from.x - at.x, from.z - at.z) > 0.5;
        const dx = comes ? from!.x - at.x : -at.x;
        const dz = comes ? from!.z - at.z : -at.z;
        const d = Math.hypot(dx, dz);
        const start = d > 0.01 ? Math.atan2(dz, dx) : Math.PI / 2;
        const radii = target ? [Beside, 2, 2.8, 3.6] : [2.2, 3, 3.8, 4.6];
        for (const r of radii) {
            for (let k = 0; k < 12; k++) {
                const a = start + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
                tries.push(point(at.x + r * Math.cos(a), at.z + r * Math.sin(a), at.y));
            }
        }
    }
    const fits = tries.find(p => within(p) && free(p)) ?? tries.find(within) ?? tries[0]!;
    return inside(size, fits);
}

//  How long a walk from |from| to |to| takes at |speed| metres a second
export function walkMs(from: Point | null, to: Point, speed: number): number {
    return from && speed > 0 ? Math.round((distance(from, to) / speed) * 1000) : 0;
}

//  A size or spot from the settings: [x, z] in metres
export function pairOf(v: unknown): [number, number] | null {
    return Array.isArray(v) &&
        2 === v.length &&
        v.every(n => 'number' === typeof n && Number.isFinite(n) && Math.abs(n) <= MaxSize)
        ? [v[0] as number, v[1] as number]
        : null;
}
