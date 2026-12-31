//  Throwing among what is built (throwing.ts): what stands in the way in a
//  place, and what's thrown, each as large as the views draw it and of its
//  model's own shape once that has been read (shapes.ts)

import { type Opening, piecesOf, type SolidPart } from '../web/partition.js';
import { isSphere, outlineOf } from '../web/room_shape.js';
import type { Building } from './building.ts';
import { isBuilt, KindSizes, type Tilt } from './building_ops.ts';
import { isEmpty } from './building_under.ts';
import { turnOfStand } from './building_wholes.ts';
import { legAt, type Loose } from './carrying.ts';
import type { Vec } from './physics.ts';
import type { Stand } from '../web/stands.js';
import type { ModelShape, ModelShapes } from './shapes.ts';
import { point, type Point } from './space.ts';
import { about, type Body, type Lies, type Solid, type Throwing, type Thrown, times, type Turn, turned, turnFacing, upOf } from './throwing.ts';
import type { Instance } from './world_store.ts';

export interface Throws {
    engine: Throwing;
    shapes: Pick<ModelShapes, 'get' | 'want'>;
    //  the file of the model a thing of these facts is drawn as, by its hash
    model: (data: Record<string, unknown>) => string | null;
}

//  Something large whose shape isn't known, and that isn't said to be solid, is
//  passed through (a house, a canopy): a box round it would fill its rooms
const PlainMost = 2.5;
const TurnCorners = 20;
//  putting a thing down: how long its place's shapes are waited for, how high
//  one's hand is when no height was pointed at, and where else is tried
//  around the spot, nearest first (metres)
const SoonMs = 1500;
const ArmHigh = 1.6;
const Around: [number, number][] = [[0, 0], ...[0.12, 0.25].flatMap(r => [0, 1, 2, 3, 4, 5, 6, 7].map((k): [number, number] => [r * Math.cos((k * Math.PI) / 4), r * Math.sin((k * Math.PI) / 4)]))];
//  let go inside something: how far back toward one it's tried, and how far up
const Back = [0, 0.15, 0.3, 0.5, 0.75, 1, 1.5, 2, 3];
const BackUp = 0.4;
//  and from no higher than this above where it stands, set down, not dropped
const SetDown = 0.4;
//  a ball's own corners, near enough
const roundCorners = (r: number): Float32Array =>
    new Float32Array(
        Array.from({ length: 40 }, (_, k) => {
            const y = 1 - (2 * k + 1) / 40;
            const s = Math.sqrt(1 - y * y);
            return [r * s * Math.cos(k * 2.399963), r * y, r * s * Math.sin(k * 2.399963)];
        }).flat()
    );
const rad = (d: unknown) => ((Number(d) || 0) * Math.PI) / 180;

//  A thing in a place, as it lies there
interface Stood {
    i: Instance;
    l: Loose | undefined;
    on?: string;
    turn?: Turn;
}

export class BuildingThrows {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  Something was picked up in |placeId|: the engine and the shapes there
    //  made ready, for when it's thrown
    prepare(placeId: string): void {
        const t = this.b.deps.throws;
        if (!t) {
            return;
        }
        void Promise.all([t.engine.ready(), t.shapes.want(this.files(placeId))]).then(() => t.engine.warm(placeId, () => this.solids(placeId)));
    }

    //  The shapes in |placeId| read, for when something's put on another
    //  there while building (building_rests.ts)
    read(placeId: string): void {
        void this.b.deps.throws?.shapes.want(this.files(placeId));
    }

    //  the files of the models in |placeId|
    private files(placeId: string): string[] {
        return this.things(placeId, true).flatMap(({ i }) => this.b.deps.throws!.model(i.data) ?? []);
    }

    //  What's in |placeId| now, as it lies; |held| those in hands too
    //  (|landed|: those in the air where they'll come down)
    //  |on|: what one goes along with, turned |turn| in all where that lies
    private things(placeId: string, held = false, landed = false): Stood[] {
        const loose = new Map(this.b.loose.all().map(l => [l.id, l]));
        const riding = this.b.wholes.riding();
        const out: Stood[] = [];
        for (const raw of this.b.store.instances()) {
            const l = loose.get(raw.id);
            const r = riding.get(raw.id);
            const at = r?.top ?? l;
            if ((at?.place ?? raw.place) !== placeId || !isBuilt(raw) || (!held && at && (at.held || (!landed && legAt(at, this.b.now()))))) {
                continue;
            }
            if (r) {
                const now = this.b.wholes.now(r);
                out.push({ i: this.b.kits.resolve(now.i), l, on: r.top.id, ...(now.turn ? { turn: now.turn } : {}) });
                continue;
            }
            const i = this.b.kits.resolve(raw);
            out.push({ i: l ? { ...i, data: { ...i.data, at: l.at, facing: l.facing } } : i, l });
        }
        return out;
    }

    //  |i| as drawn: its size box, and its model's shape in it, scaled and
    //  turned (its front its own), if that's known
    private drawn(i: Instance, scale: number): { box: Vec; worn: { shape: ModelShape; sha256: string; scale: number; turn: Turn; size: Vec } | null } {
        const own = (i.data.size as Vec | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
        const box = { x: own.x * scale, y: own.y * scale, z: own.z * scale };
        const t = this.b.deps.throws!;
        const sha256 = 'partition' === i.data.kind || i.data.globe ? null : t.model(i.data);
        const shape = sha256 && t.shapes.get(sha256);
        if (!shape) {
            return { box, worn: null };
        }
        const front = rad(i.data.front);
        const c = Math.abs(Math.cos(front));
        const s = Math.abs(Math.sin(front));
        const k = Math.min((c * box.x + s * box.z) / (shape.size.x || 1), box.y / (shape.size.y || 1), (s * box.x + c * box.z) / (shape.size.z || 1));
        const [x, y, z] = [shape.size.x * k, shape.size.y * k, shape.size.z * k];
        return { box, worn: { shape, sha256: sha256!, scale: k, turn: about('y', -front), size: { x: c * x + s * z, y, z: s * x + c * z } } };
    }

    //  How high the tops (and undersides) of |i|, which stands as |stand|
    //  says, are at |spot|: of its model's shape where that's known, else of
    //  its size box
    topsOf(i: Instance, stand: Stand, spot: { x: number; z: number }): number[] {
        const own = this.b.deps.throws ? this.drawn(i, 1) : null;
        if (own?.worn) {
            const { shape, scale, turn: front } = own.worn;
            const lean = stand.tilt ? times(about('x', rad(stand.tilt.forward)), about('z', rad(stand.tilt.side))) : null;
            const facing = turnFacing(stand.facing);
            const whole = times(lean ? times(facing, lean) : facing, front);
            const v = (n: number) => {
                const p = turned(whole, { x: shape.verts[n * 3]! * scale, y: shape.verts[n * 3 + 1]! * scale, z: shape.verts[n * 3 + 2]! * scale });
                return { x: p.x + stand.at.x - spot.x, y: p.y + stand.at.y, z: p.z + stand.at.z - spot.z };
            };
            const out: number[] = [];
            for (let k = 0; k + 2 < shape.tris.length; k += 3) {
                const [a, b, c] = [v(shape.tris[k]!), v(shape.tris[k + 1]!), v(shape.tris[k + 2]!)];
                const [ab, bc, ca] = [a.x * b.z - a.z * b.x, b.x * c.z - b.z * c.x, c.x * a.z - c.z * a.x];
                const all = ab + bc + ca;
                if (all && ((ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0))) {
                    out.push((a.y * bc + b.y * ca + c.y * ab) / all);
                }
            }
            return out;
        }
        //  (a leaning box has no top to stand on)
        const box = (i.data.size as Vec | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
        //  (turnFacing's way back is turnFacing the other way)
        const p = turned(turnFacing(-stand.facing), { x: spot.x - stand.at.x, y: 0, z: spot.z - stand.at.z });
        return !stand.tilt && Math.abs(p.x) <= box.x / 2 && Math.abs(p.z) <= box.z / 2 ? [stand.at.y + box.y] : [];
    }

    //  What a thrown thing meets in |placeId|; or |but|, one settling there
    //  after the others
    solids(placeId: string, but?: string): Solid[] {
        const out: Solid[] = (this.b.deps.world.place(placeId)?.solids ?? []).map(({ from, to, height }) => {
            const high = height ?? this.b.deps.world.physicsIn(placeId).box.height;
            return {
                at: { x: (from[0] + to[0]) / 2, y: high / 2, z: (from[1] + to[1]) / 2 },
                half: { x: Math.abs(to[0] - from[0]) / 2, y: high / 2, z: Math.abs(to[1] - from[1]) / 2 },
                turn: [0, 0, 0, 1],
                wall: true,
            };
        });
        for (const { i, l, on, turn: whole } of this.things(placeId, false, undefined !== but)) {
            const at = i.data.at as Vec | undefined;
            if (!at || (undefined !== but && (but === i.id || but === on)) || 'figure' === i.data.kind || isEmpty(i)) {
                continue;
            }
            const foot = { x: at.x, y: at.y ?? 0, z: at.z };
            const facing = turnFacing(Number(i.data.facing ?? 0));
            if ('partition' === i.data.kind) {
                const size = (i.data.size as Vec | undefined) ?? KindSizes.partition!;
                for (const p of piecesOf({ size, openings: (i.data.openings as Opening[] | undefined) ?? [] })) {
                    const m = turned(facing, { x: -(p.from + p.to) / 2, y: (p.low + p.high) / 2, z: 0 });
                    out.push({ at: { x: foot.x + m.x, y: foot.y + m.y, z: foot.z + m.z }, half: { x: (p.to - p.from) / 2, y: (p.high - p.low) / 2, z: size.z / 2 }, turn: facing, wall: true });
                }
                continue;
            }
            const scale = Number(l?.play?.attrs?.scale ?? 1);
            const { box, worn } = this.drawn(i, scale);
            const lies = l && !on ? this.lies(l) : null;
            const lean = i.data.tilt as { forward: number; side: number } | undefined;
            let turn = whole ?? lies?.turn ?? facing;
            if (l && lies) {
                Object.assign(foot, this.b.wholes.footOf(l));
            }
            if (lean && !whole) {
                turn = times(turn, times(about('x', rad(lean.forward)), about('z', rad(lean.side))));
            }
            if (worn) {
                out.push({ at: foot, turn: times(turn, worn.turn), shape: worn.shape, sha256: worn.sha256, scale: worn.scale });
                continue;
            }
            //  a sign's shape is about its spot, not on it, and hangs
            if ('sign' === i.data.kind || (!i.data.solid && Math.max(box.x, box.z) > PlainMost)) {
                continue;
            }
            const parts = Array.isArray(i.data.solid) ? (i.data.solid as SolidPart[]) : [{ at: { x: 0, z: 0 }, size: { x: box.x, z: box.z } }];
            for (const p of parts) {
                const m = turned(turn, { x: -p.at.x, y: box.y / 2, z: p.at.z });
                out.push({ at: { x: foot.x + m.x, y: foot.y + m.y, z: foot.z + m.z }, half: { x: p.size.x / 2, y: box.y / 2, z: p.size.z / 2 }, turn });
            }
        }
        return out;
    }

    //  ---- falling, when what held a thing up is gone

    //  each place with thrown things lying in it: what stood there when last
    //  looked at, each by what matters of it, and where
    private readonly stood = new Map<string, Map<string, { is: string; at: Vec; r: number }>>();
    //  those near a change, to be looked at (in the air: once they're down)
    private readonly shaken = new Set<string>();
    private looking = false;
    private settling: Promise<void> = Promise.resolve();

    //  Something changed, perhaps what a thrown thing lies on: looked at once,
    //  after whatever is changing it is done
    look(): void {
        if (this.looking || !this.b.deps.throws) {
            return;
        }
        this.looking = true;
        this.settling = Promise.resolve().then(async () => {
            this.looking = false;
            try {
                await this.lookNow();
            } catch (e) {
                this.b.deps.log?.(`throws: settling: ${(e as Error).message}`);
            }
        });
    }
    //  when what was asked is done (tests)
    settled(): Promise<void> {
        return this.settling;
    }

    private async lookNow(): Promise<void> {
        const lying = this.b.loose.all().filter(l => !l.held && l.play?.half);
        const places = new Set(lying.map(l => l.place));
        for (const p of this.stood.keys()) {
            if (!places.has(p)) {
                this.stood.delete(p);
            }
        }
        for (const p of places) {
            const now = new Map<string, { is: string; at: Vec; r: number }>();
            const along = new Map<string, string>();
            for (const { i, l, on } of this.things(p)) {
                on && along.set(i.id, on);
                const { at, facing, tilt, size, front, solid, openings, look, shape, kind } = i.data;
                const scale = Number(l?.play?.attrs?.scale ?? 1);
                const box = (size as Vec | undefined) ?? KindSizes[String(kind)] ?? KindSizes.decoration!;
                now.set(i.id, { is: JSON.stringify([at, facing, tilt, size, front, solid, openings, look, shape, scale]), at: at as Vec, r: (Math.hypot(box.x, box.z) / 2) * scale });
            }
            const was = this.stood.get(p);
            this.stood.set(p, now);
            //  where something came, went or changed (nothing, looked at for
            //  the first time)
            const spots = was && [...new Set([...was.keys(), ...now.keys()])].filter(id => was.get(id)?.is !== now.get(id)?.is).map(id => ({ id, on: [was.get(id), now.get(id)] }));
            for (const l of lying.filter(x => p === x.place)) {
                const r = 0.15 + (now.get(l.id)?.r ?? 0.5);
                if (spots?.some(s => s.id !== l.id && along.get(s.id) !== l.id && s.on.some(o => o && Math.hypot(o.at.x - l.at.x, o.at.z - l.at.z) < o.r + r))) {
                    this.shaken.add(l.id);
                }
            }
        }
        const down = (id: string) => {
            const l = this.b.loose.get(id);
            return l && !l.held && l.play?.half ? l : null;
        };
        for (const id of this.shaken) {
            if (!down(id)) {
                this.shaken.delete(id);
            }
        }
        const due = [...this.shaken].map(down).filter(l => !legAt(l!, this.b.now())) as Loose[];
        if (!due.length) {
            return;
        }
        const t = this.b.deps.throws!;
        await Promise.all([t.engine.ready(), t.shapes.want(new Set(due.flatMap(l => this.files(l.place))))]);
        let fell = false;
        //  the lowest first: what lies on it comes down on it
        for (const { id } of due.sort((a, b) => (a.at.y ?? 0) - (b.at.y ?? 0))) {
            const l = down(id);
            if (l && !legAt(l, this.b.now())) {
                const went = this.fall(l);
                if (null === went) {
                    //  not now: looked at again at the next change
                    continue;
                }
                fell ||= went;
            }
            this.shaken.delete(id);
            //  the hub's other work between
            await new Promise(ok => setImmediate(ok));
        }
        if (fell) {
            this.b.deps.changed?.();
        }
    }

    //  |l| let go where it lies; whether it fell, null where that can't be
    //  worked out now
    private fall(l: Loose): boolean | null {
        const raw = this.b.store.byId(l.id);
        if (!raw) {
            return false;
        }
        const thing = this.b.kits.resolve(raw);
        const scale = Number(l.play?.attrs?.scale ?? 1);
        const body = this.whole(thing, scale);
        const foot = this.b.wholes.footOf(l);
        const lay = this.lies(l)?.turn ?? turnFacing(l.facing);
        const up = turned(lay, { x: 0, y: upOf(body), z: 0 });
        const { engine } = this.b.deps.throws!;
        const went = engine.fall({
            place: l.place,
            from: { x: foot.x + up.x, y: foot.y + up.y, z: foot.z + up.z },
            facing: l.facing,
            lay,
            body,
            keeps: 'number' === typeof thing.data.bounce ? thing.data.bounce : 0.3,
            passes: () => false,
            solids: p => this.solids(p, l.id),
        });
        if (!went || 'stays' === went) {
            return went && false;
        }
        this.sent(l, went, body, scale);
        return true;
    }

    //  |l| on its way as |went| says, all of it in its place
    private sent(l: Loose, went: Thrown, body: Body, scale: number): void {
        const start = this.b.now();
        const legs = went.legs.map(g => ({ place: g.place, start: start + g.startMs, end: start + g.endMs, at: g.at, pieces: g.pieces }));
        const { at, end } = legs[legs.length - 1]!;
        const attrs = l.play?.attrs;
        this.b.loose.set({ ...l, at, facing: went.facing, since: end, play: { legs, half: upOf(body), ...(went.lies ? { lies: { ...went.lies, scale } } : {}), ...(attrs ? { attrs } : {}) } });
        const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
        //  (a little after, as timers may run a hair early)
        later(end - start + 20, () => this.b.deps.changed?.());
    }

    //  |l| stood at |spot|, on whatever is there (|spot|'s own height a hint:
    //  what was pointed at), or the nearest it stands by itself; put down by
    //  someone who reaches |most| high. On the floor where the engine can't
    //  say; false where there's no room for it. |by|: let go at |spot|, in
    //  the air, by one who is there, to fall; toward them where it would
    //  be inside something
    async stand(l: Loose, spot: { x: number; y?: number; z: number }, most: number, still: () => boolean, by?: { x: number; z: number }): Promise<boolean> {
        const t = this.b.deps.throws;
        const physics = this.b.deps.world.physicsIn(l.place);
        const { grabbed: _, ...attrs } = l.play?.attrs ?? {};
        const down: Loose = { ...l, held: null, since: this.b.now(), play: { attrs } };
        const raw = this.b.store.byId(l.id);
        const plain = () => {
            const p = outlineOf({ x: physics.box.hx * 2, z: physics.box.hz * 2, ...(physics.box.shape ? { shape: physics.box.shape } : {}) }).inside(spot, 0.1);
            this.b.loose.set({ ...down, at: point(p.x, p.z, 'weightless' === physics.physics.mode ? Math.min(most, Math.max(0, spot.y ?? 0)) : this.floorOf(l.id)) });
            return true;
        };
        if (!t || !raw || 'weightless' === physics.physics.mode || isSphere(physics.box.shape)) {
            return plain();
        }
        //  the shapes there, if they come soon; boxes otherwise
        await Promise.race([Promise.all([t.engine.ready(), t.shapes.want(this.files(l.place))]), new Promise(ok => setTimeout(ok, SoonMs).unref())]);
        if (!still()) {
            return false;
        }
        const thing = this.b.kits.resolve(raw);
        const scale = Number(attrs.scale ?? 1);
        const body = this.whole(thing, scale);
        const up = upOf(body);
        const lay = turnFacing(l.facing);
        const solids = () => this.solids(l.place, l.id);
        const from = Math.min(by ? most - up - body.size.y / 2 - 0.05 : Infinity, spot.y ?? Math.min(most, ArmHigh));
        const own = 'number' === typeof thing.data.bounce ? thing.data.bounce : 0.3;
        let tips: { at: Point; went: Thrown } | null = null;
        let room = false;
        const off = by ? Math.hypot(by.x - spot.x, by.z - spot.z) || 1 : 1;
        for (const [dx, dz] of by ? Back.filter(d => d < off).map(d => [((by.x - spot.x) * d) / off, ((by.z - spot.z) * d) / off] as const) : Around) {
            const at = t.engine.standing(l.place, { x: spot.x + dx, z: spot.z + dz }, Math.max(0, from), by ? Math.min(most, from + BackUp) : most, body, lay, solids);
            if (at && by && from - at.y <= SetDown) {
                //  just above where it stands: it settles there upright, facing
                //  as it was held
                const on = { place: l.place, facing: l.facing, lay, body, keeps: 0.1, passes: () => false, solids };
                if ('stays' === t.engine.fall({ ...on, from: { x: at.x, y: at.y + up, z: at.z } })) {
                    const high = from - at.y;
                    if (high < 0.01) {
                        this.b.loose.set({ ...down, at: point(at.x, at.z, at.y), play: { attrs, half: up } });
                        return true;
                    }
                    const g = Math.max(1, (physics.physics.g ?? 9.8) * (1 - Number(thing.data.lift ?? 0)));
                    const ms = Math.round(1000 * Math.sqrt((2 * high) / g));
                    const still = { x: 0, y: 0, z: 0 };
                    const spotAt = { x: at.x, y: from, z: at.z };
                    const rest = point(at.x, at.z, at.y);
                    this.sent({ ...down, at: spotAt }, { legs: [{ place: l.place, startMs: 0, endMs: ms, at: rest, pieces: [{ t: 0, kind: 'arc', at: spotAt, v: still, turn: lay }, { t: ms, kind: 'rest', at: { ...at }, v: still, turn: lay }] }], facing: l.facing, lies: null }, body, scale);
                    return true;
                }
            }
            if (at && by) {
                at.y = Math.max(at.y, from);
            }
            //  (not beside what was pointed at, below it)
            if (!at || (undefined !== spot.y && at.y < Math.min(spot.y, most) - 0.06)) {
                continue;
            }
            room = true;
            const keeps = by ? own : 0.1;
            const went = t.engine.fall({ place: l.place, from: { x: at.x, y: at.y + up, z: at.z }, facing: l.facing, lay, body, keeps, passes: () => false, solids });
            if ('stays' === went) {
                this.b.loose.set({ ...down, at: point(at.x, at.z, at.y), play: { attrs, half: up } });
                return true;
            }
            tips ??= went && { at: point(at.x, at.z, at.y), went };
            if (by && tips) {
                break;
            }
        }
        if (tips) {
            //  it won't stand anywhere there (a ball, a cushion's edge): let go
            this.sent({ ...down, at: tips.at }, tips.went, body, scale);
            return true;
        }
        //  no room for it; or the engine, too busy, couldn't say
        return room || !t.engine.able() ? plain() : false;
    }

    //  How |l| lies, as large as it is now; null where it stands
    lies(l: Loose): Lies | null {
        const kept = l.play?.lies;
        if (!kept || l.held) {
            return null;
        }
        const by = Number(l.play?.attrs?.scale ?? 1) / kept.scale;
        return { mid: kept.mid * by, half: kept.half * by, turn: kept.turn };
    }

    //  |i| as it's thrown, |scale| times its size, and all that goes along with
    //  it as one with it: the corners of each, about the middle of them all,
    //  over its own foot
    whole(i: Instance, scale: number): Body {
        const body = this.body(i, scale);
        const riders = this.b.wholes.withIt(i.id);
        if (!riders.length) {
            return body;
        }
        const pts: Vec[] = [];
        const add = (thing: Instance, body: Body, at: Vec, turn: Turn) => {
            //  (a group's mark is nothing one could hit)
            if (isEmpty(thing)) {
                return;
            }
            const k = body.round ? roundCorners(body.size.y / 2) : body.corners;
            for (let n = 0; n < k.length; n += 3) {
                const p = turned(turn, { x: k[n]!, y: k[n + 1]! + body.size.y / 2, z: k[n + 2]! });
                pts.push({ x: at.x + p.x, y: at.y + p.y, z: at.z + p.z });
            }
        };
        add(i, body, { x: 0, y: 0, z: 0 }, turnOfStand({ at: { x: 0, y: 0, z: 0 }, facing: 0, tilt: i.data.tilt as Tilt | undefined }));
        for (const { raw, from } of riders) {
            const thing = this.b.kits.resolve(raw);
            const own = this.b.loose.get(raw.id)?.play?.attrs?.scale;
            //  (what's to its right is at -x here)
            add(thing, this.body(thing, Number(own ?? 1)), { x: -from.at.x, y: from.at.y, z: from.at.z }, turnOfStand(from));
        }
        if (!pts.length) {
            return body;
        }
        let high = -Infinity;
        let low = Infinity;
        let [x, z] = [0, 0];
        for (const p of pts) {
            high = Math.max(high, p.y);
            low = Math.min(low, p.y);
            x = Math.max(x, Math.abs(p.x));
            z = Math.max(z, Math.abs(p.z));
        }
        if (low > 0) {
            //  it stands on its foot, whatever is over that
            pts.push({ x: 0, y: 0, z: 0 });
            low = 0;
        }
        const up = (low + high) / 2;
        return { size: { x: 2 * x, y: high - low, z: 2 * z }, corners: new Float32Array(pts.flatMap(p => [p.x, p.y - up, p.z])), up };
    }

    //  How high |id|'s foot is, all of it standing on the floor: some of what's
    //  under it may be lower
    floorOf(id: string): number {
        const raw = this.b.store.byId(id);
        if (!raw || !this.b.deps.throws || !this.b.wholes.withIt(id).length) {
            return 0;
        }
        const body = this.whole(this.b.kits.resolve(raw), Number(this.b.loose.get(id)?.play?.attrs?.scale ?? 1));
        return Math.max(0, Math.round((body.size.y / 2 - upOf(body)) * 1000) / 1000);
    }

    //  |i| by itself as it's thrown, |scale| times its size
    body(i: Instance, scale: number): Body {
        const { box, worn } = this.drawn(i, scale);
        const corners: number[] = [];
        if (worn) {
            //  its farthest corner each way: its outline, without its hollows
            const v = worn.shape.verts;
            const taken = new Set<number>();
            const n = 90;
            for (let k = 0; k < n; k++) {
                const y = 1 - (2 * k + 1) / n;
                const r = Math.sqrt(1 - y * y);
                const [dx, dz] = [r * Math.cos(k * 2.399963), r * Math.sin(k * 2.399963)];
                let far = 0;
                let most = -Infinity;
                for (let j = 0; j < v.length; j += 3) {
                    const d = v[j]! * dx + v[j + 1]! * y + v[j + 2]! * dz;
                    if (d > most) {
                        [most, far] = [d, j];
                    }
                }
                taken.add(far);
            }
            for (const j of taken) {
                const p = turned(worn.turn, { x: v[j]! * worn.scale, y: v[j + 1]! * worn.scale - worn.size.y / 2, z: v[j + 2]! * worn.scale });
                corners.push(p.x, p.y, p.z);
            }
            return { size: worn.size, corners: new Float32Array(corners) };
        }
        const shape = i.data.shape;
        const put = (x: number, y: number, z: number) => corners.push(x * box.x, y * box.y, z * box.z);
        if (('ball' === shape || i.data.globe) && Math.max(box.x, box.y, box.z) < 1.1 * Math.min(box.x, box.y, box.z)) {
            return { size: box, round: true, corners: new Float32Array() };
        }
        for (let k = 0; k < TurnCorners; k++) {
            const a = (k * 2 * Math.PI) / TurnCorners;
            const [p, q] = [Math.cos(a) / 2, Math.sin(a) / 2];
            if ('ball' === shape) {
                for (const h of [-0.35, 0, 0.35]) {
                    const r = Math.sqrt(1 - 4 * h * h);
                    put(p * r, h, q * r);
                }
            } else if ('rod' === shape) {
                put(-0.5, p, q);
                put(0.5, p, q);
            } else if ('cylinder' === shape || 'cone' === shape) {
                put(p, -0.5, q);
                put('cone' === shape ? 0 : p, 0.5, 'cone' === shape ? 0 : q);
            }
        }
        if ('ball' === shape) {
            put(0, 0.5, 0);
            put(0, -0.5, 0);
        }
        if (!corners.length) {
            for (const x of [-0.5, 0.5]) {
                for (const y of [-0.5, 0.5]) {
                    for (const z of [-0.5, 0.5]) {
                        //  (a dart's point is ahead)
                        put('dart' === shape && z > 0 ? 0 : x, 'dart' === shape && z > 0 ? 0 : y, z);
                    }
                }
            }
        }
        return { size: box, corners: new Float32Array(corners) };
    }
}
