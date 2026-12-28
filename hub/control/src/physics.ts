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

import { ballHit, inBall, isSphere, outlineOf, type Shape } from '../web/room_shape.js';
import type { Json } from './input.ts';

export interface Vec {
    x: number;
    y: number;
    z: number;
}

//  The place's box: half its size across and deep, and its height; its
//  walls by its shape (web/room_shape.js), a rectangle when unsaid
export interface Box {
    hx: number;
    hz: number;
    height: number;
    shape?: Shape;
    //  how low one may go: the floor (0, unsaid), or a weightless
    //  sphere's bottom
    low?: number;
}

const outline = (box: Box) => outlineOf({ x: box.hx * 2, z: box.hz * 2, ...(box.shape ? { shape: box.shape } : {}) });
const ball = (box: Box) => isSphere(box.shape);

//  A wall met: its outward normal (a sphere's has its up and down too) and
//  where it is along that
interface Met {
    n: { x: number; y?: number; z: number };
    d: number;
}

//  The time (s, > 0) at which a thing from |p| at |v|, going straight,
//  meets a wall, and the walls it meets then
function wallHit(box: Box, p: Vec, v: Vec): { t: number; met: Met[] } {
    if (ball(box)) {
        const h = ballHit(box.hx, p, v);
        return { t: h.t, met: h.n ? [{ n: h.n, d: box.hx }] : [] };
    }
    const h = outline(box).hit(p, v);
    return { t: h.t, met: h.met };
}

//  |p| put on the wall |e| it has just met, exactly (a rectangle's
//  coordinate as its half-size)
function onWall(p: Vec, e: Met): Vec {
    const ny = e.n.y ?? 0;
    const off = e.n.x * p.x + e.n.z * p.z + ny * p.y - e.d;
    return { x: p.x - off * e.n.x, y: ny ? p.y - off * ny : p.y, z: p.z - off * e.n.z };
}

//  Under gravity in a sphere: the time (s) along the arc from |at| at |v|
//  when it first meets the ball, within |until|, else Infinity
function ballArcHit(r: number, at: Vec, v: Vec, g: number, until: number): number {
    const out = (s: number) => Math.hypot(at.x + v.x * s, at.y + v.y * s - (g * s * s) / 2, at.z + v.z * s) > r + 1e-6;
    const step = 0.01;
    const end = Math.min(until, MaxFlightMs / 1000);
    for (let s = step; s <= end + step; s += step) {
        const k = Math.min(s, end);
        if (out(k)) {
            let lo = k - step;
            let hi = k;
            for (let i = 0; i < 30; i++) {
                const mid = (lo + hi) / 2;
                if (out(mid)) {
                    hi = mid;
                } else {
                    lo = mid;
                }
            }
            return Math.max(0, lo);
        }
        if (k >= end) {
            break;
        }
    }
    return Infinity;
}

//  One piece of a path, from |t| ms after the flight began: from |at|
//  with velocity |v| (m/s), moving as |kind| says, until the next piece.
//  An "arc" falls under |g| (y = at.y + v.y s - g s^2 / 2, s in seconds
//  into the piece); a "glide" slows by |damping| (p = at + v (1 - e^-ks) / k);
//  a "line" goes on at |v|; "rest" stays at |at|.
//  |turn|, where a thing tumbles (throwing.ts): how it's turned as the piece
//  begins, about its middle, going evenly to the next piece's by its end
export interface Piece {
    t: number;
    kind: 'arc' | 'line' | 'glide' | 'rest';
    at: Vec;
    v: Vec;
    turn?: [number, number, number, number];
}

export interface Flight {
    pieces: Piece[];
    //  where it comes to rest, and when (ms after it began)
    rest: Vec;
    restMs: number;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const r3 = (p: Vec): Vec => ({ x: round(p.x), y: round(p.y), z: round(p.z) });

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
        const wall = wallHit(box, p, vel);
        const step = Math.max(0.001, Math.min(dt, hit, wall.t));
        let next = { x: p.x + vel.x * step, y: p.y + vel.y * step - a * step * step, z: p.z + vel.z * step };
        //  off the walls, slower, along them: what goes into a wall goes
        //  back out at 0.4 of it
        if (wall.t <= step + 1e-9) {
            for (const e of wall.met) {
                next = onWall(next, e);
                const ny = e.n.y ?? 0;
                const into = vel.x * e.n.x + vel.z * e.n.z + (ny ? vel.y * ny : 0);
                //  along the wall kept, into it turned back at 0.4
                const along = { x: vel.x - into * e.n.x, z: vel.z - into * e.n.z };
                vel = { x: along.x - 0.4 * into * e.n.x, y: ny ? vel.y - 1.4 * into * ny : vel.y, z: along.z - 0.4 * into * e.n.z };
            }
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
    const low = box.low ?? 0;
    if (ball(box)) {
        const q = inBall(box.hx, p, 0, low);
        return { x: q.x, y: Math.min(box.height, q.y), z: q.z };
    }
    const q = outline(box).inside(p);
    return { x: q.x, y: Math.max(low, Math.min(box.height, p.y)), z: q.z };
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
        const wall = ball(box) ? ballArcHit(box.hx, at, v, g, Math.min(floor, ceiling)) : wallHit(box, at, v).t;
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
            //  against a wall: across stops, down goes on (up a sphere's
            //  dome, no further)
            v = { x: 0, y: ball(box) ? Math.min(0, vy) : vy, z: 0 };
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
    //  meeting the floor, the top or a wall, |e| along |v| (p + v e, e =
    //  (1 - e^-ks)/k): then 1 - e k = e^-ks
    const up = 0 === v.y ? Infinity : ((v.y > 0 ? box.height : (box.low ?? 0)) - from.y) / v.y;
    for (const e of [up, wallHit(box, from, v).t]) {
        const frac = 1 - e * k;
        if (Number.isFinite(e) && frac > 0) {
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
    if ('line' === piece.kind) {
        return { x: at.x + v.x * s, y: at.y + v.y * s, z: at.z + v.z * s };
    }
    if ('glide' === piece.kind) {
        const e = (1 - Math.exp(-physics.damping * s)) / physics.damping;
        return { x: at.x + v.x * e, y: at.y + v.y * e, z: at.z + v.z * e };
    }
    return { ...at };
}
