//  Places' physics at level 1, "calculated" (build_places.md §6.2, §6.3;
//  build_places_physics.md): each place's mode, and flights (throws and
//  jumps) worked out by formula, not simulated. A flight is where it
//  started, its velocity and when; the hub works out once, here, the
//  pieces of its path (an arc, a bounce, a glide, a fall by a wall) and
//  where and when it comes to rest, and sends the pieces, so every view
//  draws the same path by evaluating one simple formula per piece.
//
//  The frame is the place's (x east, z south, y up, metres, the origin in
//  the middle of the floor). Level 1 meets nothing but the place's own
//  bounds: its walls, floor and ceiling.

import { HubError } from './errors.ts';

export type PhysicsMode = 'gravity' | 'weightless';

export interface Physics {
    mode: PhysicsMode;
    //  gravity: metres a second a second down
    g: number;
    //  gravity: the share of its speed a thing loses at each bounce, and
    //  how many times it bounces before resting
    bounce: number;
    bounces: number;
    //  weightless: slowing in proportion to speed, per second (a thing
    //  thrown at v glides v / damping metres)
    damping: number;
    //  gravity: whether people may fly (rise and sink) here
    fly: boolean;
}

export const DefaultPhysics: Readonly<Physics> = {
    mode: 'gravity',
    g: 9.8,
    bounce: 0.3,
    bounces: 2,
    damping: 0.8,
    fly: false,
};

//  A place's height, its ceiling, in metres
export const DefaultHeight = 10;
export const MinHeight = 2;
export const MaxHeight = 200;
//  below this speed (m/s) a glide counts as stopped
export const RestSpeed = 0.05;
//  a flight's longest, however it goes
export const MaxFlightMs = 60_000;

type Json = Record<string, unknown>;

//  |v|, a place's "physics" from the settings, checked; |where| names it
export function physicsOf(v: unknown, where: string): Physics {
    if (undefined === v) {
        return { ...DefaultPhysics };
    }
    const bad = (why: string) => new HubError('config', `space.places: ${where}'s physics: ${why}`);
    if (!v || 'object' !== typeof v || Array.isArray(v)) {
        throw bad('{ "mode": "gravity" | "weightless", ... }');
    }
    const p = v as Json;
    for (const k of Object.keys(p)) {
        if (!['mode', 'g', 'bounce', 'bounces', 'damping', 'fly'].includes(k)) {
            throw bad(`"${k}" isn't one of mode, g, bounce, bounces, damping, fly`);
        }
    }
    if ('surfaces' === p.mode) {
        throw bad('"surfaces" comes with the 3D view; "gravity" or "weightless" for now');
    }
    if (undefined !== p.mode && 'gravity' !== p.mode && 'weightless' !== p.mode) {
        throw bad('mode is "gravity" or "weightless"');
    }
    const num = (k: string, lo: number, hi: number, whole = false): number => {
        const n = p[k];
        if (undefined === n) {
            return DefaultPhysics[k as 'g'] as number;
        }
        if ('number' !== typeof n || !Number.isFinite(n) || n < lo || n > hi || (whole && !Number.isInteger(n))) {
            throw bad(`${k} is ${whole ? 'a whole number' : 'a number'} from ${lo} to ${hi}`);
        }
        return n;
    };
    if (undefined !== p.fly && 'boolean' !== typeof p.fly) {
        throw bad('fly is true or false');
    }
    return {
        mode: (p.mode ?? 'gravity') as PhysicsMode,
        g: num('g', 0.1, 50),
        bounce: num('bounce', 0, 0.9),
        bounces: num('bounces', 0, 5, true),
        damping: num('damping', 0.1, 10),
        fly: true === p.fly,
    };
}

export interface Vec {
    x: number;
    y: number;
    z: number;
}

//  The place's box: half its size across and deep, and its height
export interface Box {
    hx: number;
    hz: number;
    height: number;
}

//  One piece of a path, from |t| ms after the flight began: from |at|
//  with velocity |v| (m/s), moving as |kind| says, until the next piece.
//  An "arc" falls under |g| (y = at.y + v.y s - g s^2 / 2, s in seconds
//  into the piece); a "glide" slows by |damping| (p = at + v (1 - e^-ks) / k);
//  "rest" stays at |at|.
export interface Piece {
    t: number;
    kind: 'arc' | 'glide' | 'rest';
    at: Vec;
    v: Vec;
}

export interface Flight {
    pieces: Piece[];
    //  where it comes to rest, and when (ms after it began)
    rest: Vec;
    restMs: number;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const r3 = (p: Vec): Vec => ({ x: round(p.x), y: round(p.y), z: round(p.z) });

//  The time (s, > 0) at which a straight coordinate from |p| at speed |v|
//  reaches |lo| or |hi|, or Infinity
function wallTime(p: number, v: number, lo: number, hi: number): number {
    if (v > 0) {
        return (hi - p) / v;
    }
    if (v < 0) {
        return (lo - p) / v;
    }
    return Infinity;
}

//  A shaped flight (build_building.md §10.10, step 10e): a thing that
//  falls slower (|lift|, the share of gravity it doesn't feel, 0 to 0.95)
//  and wanders side to side (|drift|, m/s) as a paper plane does, from
//  |seed|, so every view draws the same wobbles. Short arcs under the
//  lighter gravity, each turned a little; off the walls as off them
//  (slower), coming to rest where it meets the floor. Views draw each
//  arc with g * (1 - lift)
export const DriftStepMs = 350;
export function drifting(physics: Physics, box: Box, from: Vec, v: Vec, lift: number, drift: number, seed: number): Flight {
    const g = physics.g * (1 - Math.min(0.95, Math.max(0, lift)));
    let s = seed >>> 0 || 1;
    //  mulberry32: the same seed, the same path
    const rand = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let x = Math.imul(s ^ (s >>> 15), 1 | s);
        x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const pieces: Piece[] = [];
    let p = clampTo(box, from);
    let vel = { ...v };
    let t = 0;
    const dt = DriftStepMs / 1000;
    for (let n = 0; n < MaxFlightMs / DriftStepMs; n++) {
        pieces.push({ t, kind: 'arc', at: r3(p), v: r3(vel) });
        //  where it meets the floor in this step, if it does
        const a = g / 2;
        const disc = vel.y * vel.y + 4 * a * p.y;
        const hit = a > 0 ? (vel.y + Math.sqrt(Math.max(0, disc))) / (2 * a) : vel.y < 0 ? -p.y / vel.y : Infinity;
        //  and a wall: the step ends there
        const tx = wallTime(p.x, vel.x, -box.hx, box.hx);
        const tz = wallTime(p.z, vel.z, -box.hz, box.hz);
        const step = Math.max(0.001, Math.min(dt, hit, tx, tz));
        let next = { x: p.x + vel.x * step, y: p.y + vel.y * step - a * step * step, z: p.z + vel.z * step };
        //  off the walls, slower, along them
        if (tx <= step + 1e-9) {
            next.x = Math.sign(vel.x) * box.hx;
            vel.x = -vel.x * 0.4;
        }
        if (tz <= step + 1e-9) {
            next.z = Math.sign(vel.z) * box.hz;
            vel.z = -vel.z * 0.4;
        }
        if (next.y > box.height) {
            next.y = box.height;
            vel.y = Math.min(0, vel.y);
        }
        t += Math.max(1, Math.round(step * 1000));
        if (hit <= step + 1e-9 || next.y <= 0.001) {
            next = { ...next, y: 0 };
            pieces.push({ t, kind: 'rest', at: r3(next), v: { x: 0, y: 0, z: 0 } });
            return { pieces, rest: r3(next), restMs: t };
        }
        //  a little turned, and slowed by the air
        vel = { x: vel.x * 0.97, y: vel.y - g * step, z: vel.z * 0.97 };
        const turn = (rand() - 0.5) * 2 * drift * dt;
        const speed = Math.hypot(vel.x, vel.z) || 1;
        vel = { x: vel.x + (-vel.z / speed) * turn * 2, y: vel.y, z: vel.z + (vel.x / speed) * turn * 2 };
        p = next;
    }
    const end = { ...p, y: 0 };
    pieces.push({ t, kind: 'rest', at: r3(end), v: { x: 0, y: 0, z: 0 } });
    return { pieces, rest: r3(end), restMs: t };
}

//  The path of a thing leaving |from| at |v| in a place with |physics| and
//  |box|
export function flight(physics: Physics, box: Box, from: Vec, v: Vec): Flight {
    const start = clampTo(box, from);
    return 'weightless' === physics.mode ? glide(physics, box, start, v) : arc(physics, box, start, v);
}

function clampTo(box: Box, p: Vec): Vec {
    return {
        x: Math.max(-box.hx, Math.min(box.hx, p.x)),
        y: Math.max(0, Math.min(box.height, p.y)),
        z: Math.max(-box.hz, Math.min(box.hz, p.z)),
    };
}

//  Under gravity: arcs, each ended by the floor (a bounce, losing |bounce|
//  of its speed, until |bounces| are done), a wall (its way across
//  stopped: it falls straight down from there) or the ceiling (its rise
//  stopped)
function arc(physics: Physics, box: Box, from: Vec, v0: Vec): Flight {
    const g = physics.g;
    const pieces: Piece[] = [];
    let at = { ...from };
    let v = { ...v0 };
    let t = 0;
    let bounces = 0;
    for (let guard = 0; guard < 50; guard++) {
        if (t * 1000 >= MaxFlightMs || (at.y <= 0 && v.y <= 0 && 0 === v.x && 0 === v.z)) {
            break;
        }
        //  the floor: y = at.y + v.y s - g s^2/2 = 0, the later root
        const floor = (v.y + Math.sqrt(v.y * v.y + 2 * g * at.y)) / g;
        //  the ceiling, if it rises that far
        const peak = at.y + (v.y * v.y) / (2 * g);
        const ceiling = v.y > 0 && peak > box.height ? (v.y - Math.sqrt(v.y * v.y - 2 * g * (box.height - at.y))) / g : Infinity;
        const wall = Math.min(wallTime(at.x, v.x, -box.hx, box.hx), wallTime(at.z, v.z, -box.hz, box.hz));
        const s = Math.min(floor, ceiling, wall);
        pieces.push({ t: Math.round(t * 1000), kind: 'arc', at: r3(at), v: r3(v) });
        const next = {
            x: at.x + v.x * s,
            y: Math.max(0, at.y + v.y * s - (g * s * s) / 2),
            z: at.z + v.z * s,
        };
        const vy = v.y - g * s;
        t += s;
        at = clampTo(box, next);
        if (s === wall && wall < floor) {
            //  against a wall: across stops, down goes on
            v = { x: 0, y: vy, z: 0 };
            continue;
        }
        if (s === ceiling) {
            v = { x: v.x, y: 0, z: v.z };
            continue;
        }
        //  the floor
        if (bounces >= physics.bounces) {
            break;
        }
        bounces++;
        const keep = 1 - physics.bounce;
        v = { x: v.x * keep, y: -vy * keep, z: v.z * keep };
        if (v.y < 0.2) {
            break;
        }
    }
    const rest = r3({ ...at, y: 0 });
    pieces.push({ t: Math.round(t * 1000), kind: 'rest', at: rest, v: { x: 0, y: 0, z: 0 } });
    return { pieces, rest, restMs: Math.round(t * 1000) };
}

//  Weightless: a glide slowing by |damping|, stopped where it meets the
//  bounds (it stays there), or when slower than RestSpeed
function glide(physics: Physics, box: Box, from: Vec, v: Vec): Flight {
    const k = physics.damping;
    const speed = Math.hypot(v.x, v.y, v.z);
    const pieces: Piece[] = [{ t: 0, kind: 'glide', at: r3(from), v: r3(v) }];
    if (speed <= RestSpeed) {
        return { pieces: [{ t: 0, kind: 'rest', at: r3(from), v: { x: 0, y: 0, z: 0 } }], rest: r3(from), restMs: 0 };
    }
    //  slower than RestSpeed after s: speed e^-ks = RestSpeed
    let s = Math.log(speed / RestSpeed) / k;
    //  meeting a bound along one axis: p + v (1 - e^-ks)/k = b
    const axes: [number, number, number, number][] = [
        [from.x, v.x, -box.hx, box.hx],
        [from.y, v.y, 0, box.height],
        [from.z, v.z, -box.hz, box.hz],
    ];
    for (const [p, vv, lo, hi] of axes) {
        if (0 === vv) {
            continue;
        }
        const b = vv > 0 ? hi : lo;
        const frac = 1 - ((b - p) * k) / vv;
        if (frac > 0) {
            s = Math.min(s, -Math.log(frac) / k);
        }
    }
    s = Math.min(s, MaxFlightMs / 1000);
    const e = (1 - Math.exp(-k * s)) / k;
    const rest = r3(clampTo(box, { x: from.x + v.x * e, y: from.y + v.y * e, z: from.z + v.z * e }));
    const restMs = Math.round(s * 1000);
    pieces.push({ t: restMs, kind: 'rest', at: rest, v: { x: 0, y: 0, z: 0 } });
    return { pieces, rest, restMs };
}

//  Where a flight is |ms| after it began, as a view works it out
export function positionAt(physics: Pick<Physics, 'g' | 'damping'>, f: Pick<Flight, 'pieces'>, ms: number): Vec {
    let piece = f.pieces[0]!;
    for (const p of f.pieces) {
        if (p.t <= ms) {
            piece = p;
        }
    }
    const s = Math.max(0, (ms - piece.t) / 1000);
    const { at, v } = piece;
    if ('arc' === piece.kind) {
        return { x: at.x + v.x * s, y: Math.max(0, at.y + v.y * s - (physics.g * s * s) / 2), z: at.z + v.z * s };
    }
    if ('glide' === piece.kind) {
        const e = (1 - Math.exp(-physics.damping * s)) / physics.damping;
        return { x: at.x + v.x * e, y: at.y + v.y * e, z: at.z + v.z * e };
    }
    return { ...at };
}
