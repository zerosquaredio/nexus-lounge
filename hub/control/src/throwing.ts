//  Throws that meet what's in a place (build_places_physics.md; hub plan H57,
//  step 1): a thrown thing tumbles, bounces off the furniture and comes to rest
//  on it. The hub alone works it out, once, with a physics engine (Rapier),
//  all of it as the thing is thrown; what the views get is the path, in the
//  few pieces a formula draws (physics.ts), each with how the thing is turned.
//
//  Kept to gravity and places with walls: a weightless or round place, a thing
//  that glides, the engine not loaded yet, or too much asked of it at once, is
//  flown by formula as before (World.legsOf), so a throw never fails for it.

import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { isSphere, outlineOf } from '../web/room_shape.js';
import type { Physics, Piece, Vec } from './physics.ts';
import type { ModelShape } from './shapes.ts';
import { point, type Point } from './space.ts';
import { gateCentre, passable, throughGate, wallFrame, type Gate, type Place, type World } from './world.ts';

//  How a thing is turned, a quaternion [x, y, z, w]: none is upright, its front
//  to the south (+z)
export type Turn = [number, number, number, number];

//  Something in the way: a box about its middle, or a model's shape stood at
//  its foot, |scale| times its size
export type Solid = { at: Vec; turn: Turn; wall?: boolean } & ({ half: Vec } | { shape: ModelShape; sha256: string; scale: number });

//  What's thrown: its size as drawn, about its middle, and its corners (a
//  ball has none)
export interface Body {
    size: Vec;
    round?: boolean;
    corners: Float32Array;
    //  several as one (building_wholes.ts): how high the middle of them all is
    //  above the top one's foot, whose way it is that's told; else half its size
    up?: number;
}
export const upOf = (b: Body): number => b.up ?? b.size.y / 2;

export interface ThrownLeg {
    place: string;
    at: Point;
    pieces: Piece[];
    startMs: number;
    endMs: number;
}
//  How a thing lies: its middle |mid| above the spot it lies at, its own
//  middle |half| above its foot; metres
export interface Lies {
    mid: number;
    half: number;
    turn: Turn;
}
export interface Thrown {
    legs: ThrownLeg[];
    facing: number;
    //  none: it stands upright
    lies: Lies | null;
}

export interface Throw {
    place: string;
    //  its middle, as it leaves
    from: Vec;
    facing: number;
    //  one let go where it lies, turned so (what held it up may be gone)
    lay?: Turn;
    v: Vec;
    //  a spin, radians a second about each axis
    spin: Vec;
    body: Body;
    //  the share of its speed it keeps at a bounce
    keeps: number;
    passes: (from: string, to: string) => boolean;
    solids: (place: string) => Solid[];
}

const Step = 1 / 60;
//  it has this long to come to rest once it has touched something, and in all
const SettleS = 12;
const LongestS = 60;
const MaxLegs = 4;
//  the engine's time in any minute, and in one throw's tries at a spot (ms)
const BudgetMs = 1500;
const AimMs = 90;
const KeptPlaces = 4;
//  the live model takes no more pieces of a flight than this
const MaxPieces = 190;

const { cos, sin, hypot, abs, min, max, PI } = Math;
const round = (n: number, k = 1000) => Math.round(n * k) / k + 0;
const vec = (p: Vec): Vec => ({ x: round(p.x), y: round(p.y), z: round(p.z) });

export const times = (a: Turn, b: Turn): Turn => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const about = (axis: 'x' | 'y' | 'z', a: number): Turn => ['x' === axis ? sin(a / 2) : 0, 'y' === axis ? sin(a / 2) : 0, 'z' === axis ? sin(a / 2) : 0, cos(a / 2)];
//  a thing's as its facing has it (degrees clockwise from north)
export const turnFacing = (facing: number): Turn => about('y', PI - (facing * PI) / 180);
export function turned(q: Turn, p: Vec): Vec {
    const [x, y, z, w] = q;
    const a = 2 * (y * p.z - z * p.y);
    const b = 2 * (z * p.x - x * p.z);
    const c = 2 * (x * p.y - y * p.x);
    return { x: p.x + w * a + y * c - z * b, y: p.y + w * b + z * a - x * c, z: p.z + w * c + x * b - y * a };
}
//  how far one is turned from the other, radians
const between = (a: Turn, b: Turn) => 2 * Math.acos(min(1, abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])));
//  part of the way, the short way round (as the views do it)
function slerp(a: Turn, b: Turn, t: number): Turn {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = dot < 0 ? -1 : 1;
    dot = min(1, abs(dot));
    const th = Math.acos(dot);
    const [p, q] = th < 1e-4 ? [1 - t, t] : [sin((1 - t) * th) / sin(th), sin(t * th) / sin(th)];
    return [0, 1, 2, 3].map(i => p * a[i]! + s * q * b[i]!) as Turn;
}

//  A moment of its way: seconds since the leg began, its middle, its turn
interface Moment {
    t: number;
    p: Vec;
    q: Turn;
}

//  The moments of a leg as few pieces, none straying further from them than
//  |far| metres and |off| radians. The positions are its foot's as it would
//  stand (its middle less |half|)
export function piecesFrom(way: Moment[], g: number, half: number, far = 0.012, off = 0.1): Piece[] {
    const out: Piece[] = [];
    const piece = (m: Moment, kind: Piece['kind'], v: Vec): Piece => ({ t: Math.round(m.t * 1000), kind, at: vec({ ...m.p, y: m.p.y - half }), v: vec(v), turn: m.q.map(n => round(n, 10_000)) as Turn });
    //  the piece from |i| to |j| that way, if it keeps near all between
    const fits = (i: number, j: number, g: number): Vec | null => {
        const a = way[i]!;
        const b = way[j]!;
        const s = b.t - a.t;
        const v = { x: (b.p.x - a.p.x) / s, y: (b.p.y - a.p.y) / s + (g * s) / 2, z: (b.p.z - a.p.z) / s };
        if (between(a.q, b.q) > 1.75) {
            return null;
        }
        for (let k = i + 1; k < j; k++) {
            const m = way[k]!;
            const u = m.t - a.t;
            if (
                hypot(a.p.x + v.x * u - m.p.x, a.p.y + v.y * u - (g * u * u) / 2 - m.p.y, a.p.z + v.z * u - m.p.z) > far ||
                between(slerp(a.q, b.q, u / s), m.q) > off
            ) {
                return null;
            }
        }
        return v;
    };
    let i = 0;
    while (i < way.length - 1) {
        let best = i + 1;
        let kind: 'arc' | 'line' = 'line';
        let v = fits(i, best, 0)!;
        v ??= { x: 0, y: 0, z: 0 };
        for (const k of ['arc', 'line'] as const) {
            for (let j = i + 1; j < way.length; j++) {
                const w = fits(i, j, 'arc' === k ? g : 0);
                if (!w) {
                    break;
                }
                if (j > best) {
                    [best, kind, v] = [j, k, w];
                }
            }
        }
        out.push(piece(way[i]!, kind, v));
        i = best;
    }
    out.push(piece(way[way.length - 1]!, 'rest', { x: 0, y: 0, z: 0 }));
    return out.length > MaxPieces && far < 1 ? piecesFrom(way, g, half, far * 2, off * 1.6) : out;
}

interface Scene {
    key: string;
    world: Rapier.World;
    //  what's in it, each by what it is and where
    solids: Map<string, Rapier.Collider>;
    //  what a thing may begin inside of, and then pass out of (not walls)
    loose: Set<number>;
}

export class Throwing {
    private R: typeof Rapier | null = null;
    private loading: Promise<void> | null = null;
    private readonly scenes = new Map<string, Scene>();
    //  when it worked, and how long (ms)
    private spent: [number, number][] = [];
    private readonly world: Pick<World, 'place' | 'physicsIn'>;
    private readonly log: (line: string) => void;

    constructor(world: Pick<World, 'place' | 'physicsIn'>, log: (line: string) => void = () => {}) {
        this.world = world;
        this.log = log;
    }

    //  The engine loaded, the first time anything's picked up
    ready(): Promise<void> {
        return (this.loading ??= (async () => {
            try {
                const R = await import('@dimforge/rapier3d-deterministic-compat');
                await R.init();
                this.R = R;
            } catch (e) {
                this.log(`throws: the physics engine didn't load: ${(e as Error).message}`);
            }
        })());
    }

    private takes(place: Place | null | undefined): place is Place {
        return !!place && 'gravity' === this.world.physicsIn(place.id).physics.mode && !isSphere(place.size.shape);
    }

    //  Whether it may work one out now
    private free(): boolean {
        const now = performance.now();
        this.spent = this.spent.filter(([at]) => now - at < 60_000);
        return !!this.R && this.spent.reduce((n, [, ms]) => n + ms, 0) < BudgetMs;
    }

    //  whether it has loaded, and has time left in this minute
    able(): boolean {
        return this.free();
    }

    //  The way |t| goes; null where it's to be flown by formula
    throw(t: Throw): Thrown | null {
        return this.timed(t, () => this.go(t));
    }

    //  How high the foot of |body|, turned so, would be stood at |spot|: on
    //  what's under it from |from| up, or on top of what fills that; null
    //  where that's over |most|, or can't be said now
    standing(placeId: string, spot: { x: number; z: number }, from: number, most: number, body: Body, turn: Turn, solids: () => Solid[]): Vec | null {
        const place = this.world.place(placeId);
        if (!this.free() || !this.takes(place)) {
            return null;
        }
        const R = this.R!;
        const began = performance.now();
        try {
            const { world } = this.scene(place, solids());
            const { size } = body;
            const outline = outlineOf(place.size);
            const in_ = outline.inside({ x: spot.x, z: spot.z }, min(hypot(size.x, size.z) / 2 + 0.01, min(outline.hx, outline.hz) * 0.9));
            const { shape } = colliderOf(R, body);
            const rot = { x: turn[0], y: turn[1], z: turn[2], w: turn[3] };
            const up = upOf(body);
            const at = { x: in_.x, y: from + up + 0.02, z: in_.z };
            const filled = () => {
                let any = false;
                world.intersectionsWithShape(at, rot, shape, () => !(any = true));
                return any;
            };
            while (filled()) {
                at.y += 0.05;
                if (at.y - up > most + 0.05) {
                    return null;
                }
            }
            const hit = world.castShape(at, rot, { x: 0, y: -1, z: 0 }, shape, 0, 100, true);
            const y = at.y - up - (hit?.time_of_impact ?? 0);
            return y > most ? null : { x: at.x, y: max(0, y), z: at.z };
        } catch (e) {
            this.log(`throws: ${(e as Error).message}`);
            this.scenes.clear();
            return null;
        } finally {
            this.spent.push([began, performance.now() - began]);
        }
    }

    //  The way it falls from where it lies, what's there having changed;
    //  'stays' where it's held up still, null where that can't be said now
    fall(t: Omit<Throw, 'v' | 'spin' | 'lay'> & { lay: Turn }): Thrown | 'stays' | null {
        const still = { x: 0, y: 0, z: 0 };
        const thrown = this.throw({ ...t, v: still, spin: still });
        if (!thrown) {
            return null;
        }
        const { at, turn } = thrown.legs[0]!.pieces.at(-1)!;
        const by = hypot(at.x - t.from.x, at.y + upOf(t.body) - t.from.y, at.z - t.from.z);
        return by < 0.03 && between(turn!, t.lay) < 0.12 ? 'stays' : thrown;
    }

    //  The way it goes thrown so as to rest at |to| (or as near as is found),
    //  its speed up to |top|; |first| the formula's guess at it
    throwAt(t: Omit<Throw, 'v'>, to: { x: number; z: number }, velocity: (u: number) => Vec, first: number, top: number): Thrown | null {
        return this.timed(t, () => {
            //  (what's there made ready first: that isn't aiming)
            this.warm(t.place, () => t.solids(t.place));
            const until = performance.now() + AimMs;
            const want = hypot(to.x - t.from.x, to.z - t.from.z);
            let best: { by: number; thrown: Thrown } | null = null;
            let lo = 0;
            let hi = top;
            let u = min(first, top);
            for (let n = 0; n < 10 && (!n || performance.now() < until); n++) {
                const thrown = this.go({ ...t, v: velocity(u) });
                if (!thrown) {
                    break;
                }
                const last = thrown.legs[thrown.legs.length - 1]!;
                const here = 1 === thrown.legs.length;
                const by = here ? hypot(last.at.x - to.x, last.at.z - to.z) : 1000 + n;
                if (!best || by < best.by) {
                    best = { by, thrown };
                }
                if (by < 0.15) {
                    break;
                }
                const went = here ? hypot(last.at.x - t.from.x, last.at.z - t.from.z) : Infinity;
                went < want ? (lo = u) : (hi = u);
                u = (lo + hi) / 2;
            }
            return best?.thrown ?? null;
        });
    }

    private timed(t: { place: string }, work: () => Thrown | null): Thrown | null {
        if (!this.free() || !this.takes(this.world.place(t.place))) {
            return null;
        }
        const began = performance.now();
        try {
            return work();
        } catch (e) {
            //  an engine that failed isn't trusted with what it had
            this.log(`throws: ${(e as Error).message}`);
            this.scenes.clear();
            return null;
        } finally {
            this.spent.push([began, performance.now() - began]);
        }
    }

    private go(t: Throw): Thrown | null {
        const legs: ThrownLeg[] = [];
        const half = upOf(t.body);
        let place = this.world.place(t.place)!;
        let now = { p: t.from, v: t.v, q: t.lay ?? turnFacing(t.facing), w: t.spin };
        let startMs = 0;
        for (;;) {
            const { physics } = this.world.physicsIn(place.id);
            const through = (g: Gate) => legs.length < MaxLegs - 1 && passable(g) && t.passes(place.id, g.to.place);
            const ran = this.leg(place, physics, now, t, through);
            if (!ran) {
                return null;
            }
            const last = ran.way[ran.way.length - 1]!;
            const endMs = startMs + Math.round(last.t * 1000);
            const foot = point(last.p.x, last.p.z, max(0, ran.low));
            const upright = !ran.gate && turned(last.q, { x: 0, y: 1, z: 0 }).y > 0.9995 && !t.body.round;
            if (upright && undefined !== t.body.up) {
                //  (some of what's under it may be lower than its foot)
                foot.y = max(0, round(last.p.y - half));
            }
            legs.push({ place: place.id, at: foot, pieces: piecesFrom(ran.way, physics.g, half), startMs, endMs });
            if (!ran.gate) {
                const front = turned(last.q, { x: 0, y: 0, z: 1 });
                //  (front (0, 1) is the south, 180)
                const facing = hypot(front.x, front.z) > 0.1 ? (Math.round((Math.atan2(front.x, -front.z) * 180) / PI) + 360) % 360 : t.facing;
                return { legs, facing, lies: upright ? null : { mid: round(last.p.y - foot.y!), half: round(half), turn: last.q.map(n => round(n, 10_000)) as Turn } };
            }
            const far = this.world.place(ran.gate.to.place);
            const out = far?.gates?.find(g => g.name === ran.gate!.to.gate);
            if (!this.takes(far) || !out) {
                return null;
            }
            const mapped = throughGate(place.size, ran.gate, far.size, out, point(last.p.x, last.p.z, last.p.y), ran.v);
            //  turned as the doorway turns it
            const a = wallFrame(place.size, ran.gate).n;
            const b = wallFrame(far.size, out).n;
            const by = about('y', Math.atan2(-b.x, -b.z) - Math.atan2(a.x, a.z));
            now = { p: { x: mapped.p.x, y: mapped.p.y ?? 0, z: mapped.p.z }, v: mapped.v, q: times(by, last.q), w: turned(by, ran.w) };
            place = far;
            startMs = endMs;
        }
    }

    //  One place's part of it: till it rests, or goes out by a gate; null if it
    //  does neither in time
    private leg(place: Place, physics: Physics, from: { p: Vec; v: Vec; q: Turn; w: Vec }, t: Throw, through: (g: Gate) => boolean): { way: Moment[]; low: number; v: Vec; w: Vec; gate: Gate | null } | null {
        const R = this.R!;
        const { world, loose } = this.scene(place, t.solids(place.id));
        const { size } = t.body;
        const reach = t.body.round ? size.y / 2 : hypot(size.x, size.y, size.z) / 2;
        const flat = min(reach, hypot(size.x, size.z) / 2);
        //  clear of the walls and the floor
        const outline = outlineOf(place.size);
        const inside = outline.inside(from.p, min(flat + 0.01, min(outline.hx, outline.hz) * 0.9));
        const at = t.lay ? from.p : { x: inside.x, y: max(from.p.y, min(reach, size.y / 2) + 0.01), z: inside.z };
        const quat = (q: Turn) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
        world.gravity = { x: 0, y: -physics.g, z: 0 };
        const m = 1 / (t.body.round ? 10 : 12);
        const sq = { x: size.x ** 2, y: size.y ** 2, z: size.z ** 2 };
        const body = world.createRigidBody(
            R.RigidBodyDesc.dynamic()
                .setTranslation(at.x, at.y, at.z)
                .setRotation(quat(from.q))
                .setLinvel(from.v.x, from.v.y, from.v.z)
                .setAngvel(from.w)
                .setCcdEnabled(true)
                .setCanSleep(false)
                .setAngularDamping(0.3)
                //  its weight about its middle, whatever its shape: that's what
                //  flies the formula's arcs
                .setAdditionalMassProperties(1, { x: 0, y: 0, z: 0 }, { x: m * (sq.y + sq.z), y: m * (sq.x + sq.z), z: m * (sq.x + sq.y) }, { x: 0, y: 0, z: 0, w: 1 })
        );
        const off: Rapier.Collider[] = [];
        try {
            const collider = world.createCollider(colliderOf(R, t.body).setDensity(0).setFriction(0.6).setRestitution(t.keeps).setRestitutionCombineRule(R.CoefficientCombineRule.Max), body);
            //  what it begins in lets it out (not one that lies there: it
            //  touches what holds it up)
            !t.lay && world.intersectionsWithShape(body.translation(), body.rotation(), collider.shape, c => {
                if (loose.has(c.handle)) {
                    off.push(c);
                }
                return true;
            }, undefined, undefined, collider);
            off.forEach(c => c.setEnabled(false));
            const way: Moment[] = [];
            const see = (s: number): Vec => {
                const p = body.translation();
                const r = body.rotation();
                way.push({ t: s, p: { x: p.x, y: p.y, z: p.z }, q: [r.x, r.y, r.z, r.w] });
                return p;
            };
            see(0);
            let touched = Infinity;
            let still = 0;
            const gates = (place.gates ?? []).filter(through).map(gate => ({ gate, c: gateCentre(place.size, gate), ...wallFrame(place.size, gate) }));
            for (let n = 1; n <= LongestS / Step; n++) {
                const v = body.linvel();
                const p = body.translation();
                for (const { gate, c, n: o, t: side } of gates) {
                    const out = v.x * o.x + v.z * o.z;
                    const short = -((p.x - c.x) * o.x + (p.z - c.z) * o.z);
                    if (out > 0.01 && short <= reach + out * Step && abs((p.x - c.x) * side.x + (p.z - c.z) * side.z) <= gate.width / 2 && p.y <= gate.height) {
                        const s = max(0.001, short / out);
                        const q = way[way.length - 1]!;
                        const w = body.angvel();
                        way.push({ t: q.t + s, p: { x: p.x + v.x * s, y: max(0, p.y + v.y * s - (physics.g * s * s) / 2), z: p.z + v.z * s }, q: q.q });
                        return { way, low: p.y - size.y / 2, v: { x: v.x, y: v.y - physics.g * s, z: v.z }, w: { x: w.x, y: w.y, z: w.z }, gate };
                    }
                }
                world.step();
                see(n * Step);
                const u = body.linvel();
                const w = body.angvel();
                if (Infinity === touched && hypot(u.x - v.x, u.y - v.y + physics.g * Step, u.z - v.z) > 0.05) {
                    touched = n * Step;
                }
                //  it rolls less and less easily, as things do on a floor
                const since = n * Step - touched;
                if (since > 0) {
                    const slow = since > SettleS / 2 ? 6 : 1;
                    body.setAngularDamping((t.body.round ? 0.9 : 1.2) * slow);
                    body.setLinearDamping(since > SettleS / 2 ? 1.5 : 0.1);
                }
                still = since > 0 && hypot(u.x, u.y, u.z) < 0.04 && hypot(w.x, w.y, w.z) < 0.15 ? still + 1 : 0;
                if (still * Step >= 0.25 || (since > SettleS && still)) {
                    way.length -= max(0, still - 2);
                    //  where its lowest corner is: what it lies on
                    const end = way[way.length - 1]!;
                    let low = end.p.y - size.y / 2;
                    if (!t.body.round) {
                        low = Infinity;
                        const k = t.body.corners;
                        for (let i = 0; i < k.length; i += 3) {
                            low = min(low, end.p.y + turned(end.q, { x: k[i]!, y: k[i + 1]!, z: k[i + 2]! }).y);
                        }
                    }
                    return { way, low, v: u, w, gate: null };
                }
                if (since > SettleS + 3 || body.translation().y < -1) {
                    return null;
                }
            }
            return null;
        } finally {
            off.forEach(c => c.setEnabled(true));
            world.removeRigidBody(body);
        }
    }

    //  |place| as the engine has it: its walls made once, and of what's in it
    //  only what changed since
    private scene(place: Place, solids: Solid[]): Scene {
        const R = this.R!;
        const { box } = this.world.physicsIn(place.id);
        const key = JSON.stringify([place.size, box.height]);
        let scene = this.scenes.get(place.id);
        if (scene && scene.key !== key) {
            scene.world.free();
            this.scenes.delete(place.id);
            scene = undefined;
        }
        if (!scene) {
            if (this.scenes.size >= KeptPlaces) {
                const [id, old] = this.scenes.entries().next().value!;
                old.world.free();
                this.scenes.delete(id);
            }
            const world = new R.World({ x: 0, y: -9.8, z: 0 });
            world.timestep = Step;
            scene = { key, world, solids: new Map(), loose: new Set() };
            this.scenes.set(place.id, scene);
            const upright: Turn = [0, 0, 0, 1];
            const wide = max(place.size.x, place.size.z) + 4;
            put(R, world, R.ColliderDesc.cuboid(wide, 1, wide), { x: 0, y: -1, z: 0 }, upright);
            put(R, world, R.ColliderDesc.cuboid(wide, 1, wide), { x: 0, y: box.height + 1, z: 0 }, upright);
            for (const e of outlineOf(place.size).edges) {
                const mid = { x: (e.a.x + e.b.x) / 2 + e.n.x, y: box.height / 2, z: (e.a.z + e.b.z) / 2 + e.n.z };
                put(R, world, R.ColliderDesc.cuboid(e.len / 2 + 1, box.height / 2 + 1, 1), mid, about('y', Math.atan2(e.n.x, e.n.z)));
            }
        }
        const { world, loose } = scene;
        const now = new Map(solids.map(s => [JSON.stringify('shape' in s ? { ...s, shape: 0 } : s), s]));
        let changed = !scene.solids.size;
        for (const [k, c] of scene.solids) {
            if (!now.has(k)) {
                loose.delete(c.handle);
                world.removeCollider(c, false);
                scene.solids.delete(k);
                changed = true;
            }
        }
        for (const [k, s] of now) {
            if (scene.solids.has(k)) {
                continue;
            }
            const d = 'shape' in s ? R.ColliderDesc.trimesh(s.shape.verts.map(n => n * s.scale), s.shape.tris) : R.ColliderDesc.cuboid(max(0.01, s.half.x), max(0.01, s.half.y), max(0.01, s.half.z));
            const c = put(R, world, d, s.at, s.turn);
            scene.solids.set(k, c);
            if (!s.wall) {
                loose.add(c.handle);
            }
            changed = true;
        }
        if (changed) {
            //  (a step is what lets it be asked what's where)
            world.step();
        }
        return scene;
    }

    //  |placeId| made ready before anything's thrown in it
    warm(placeId: string, solids: () => Solid[]): void {
        const place = this.world.place(placeId);
        if (this.R && this.takes(place)) {
            try {
                this.scene(place, solids());
            } catch (e) {
                this.log(`throws: ${(e as Error).message}`);
                this.scenes.clear();
            }
        }
    }
}

//  |body| as the engine has it
function colliderOf(R: typeof Rapier, { size, round, corners }: Body): Rapier.ColliderDesc {
    return round ? R.ColliderDesc.ball(size.y / 2) : (R.ColliderDesc.convexHull(corners) ?? R.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2));
}

//  One still thing put in the engine's world
function put(R: typeof Rapier, world: Rapier.World, d: Rapier.ColliderDesc, at: Vec, q: Turn): Rapier.Collider {
    return world.createCollider(d.setTranslation(at.x, at.y, at.z).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }).setFriction(0.6).setRestitution(0));
}
