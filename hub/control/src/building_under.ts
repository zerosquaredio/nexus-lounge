//  Things under things (build_tree.md, step 2): a lamp under its desk goes
//  where the desk goes, turns and leans with it, grows with it, and is taken
//  away with it. Each such thing keeps what it's under and where it stands
//  from that (its data's |under|), which is what counts; and, as every thing
//  does, where it stands in the place, worked out from the first whenever
//  something above it changes, so whatever asks where a thing is needn't know.

import type { Building } from './building.ts';
import { type EditOp, type EditReply, isBuilt, KindSizes, MaxTitle, MinThing, type Tilt } from './building_ops.ts';
import { cap, nextTitle, norm, replier, type T, title } from './building_text.ts';
import type { Change, Was } from './building_undo.ts';
import { withArticle } from './placement.ts';
import type { Point } from './space.ts';
import type { Place } from './world.ts';
import type { Instance } from './world_store.ts';

//  the most in one whole, the top one counted (as a group has), and how many
//  levels
export const MaxWhole = 40;
export const MaxDepth = 8;
//  how large an empty one is: only a mark, seen while building, that things are
//  put together under
const EmptySize = 0.2;

type Vec = { x: number; y: number; z: number };
//  a turn: nine numbers, row by row
type Turn = number[];

//  What a thing is under, and where it stands from it, never rounded: |at|
//  metres in that one's own frame (x to its right, y up, z ahead), |facing|
//  degrees clockwise from the way it faces, |tilt| its lean from there
export interface Under {
    id: string;
    at: Vec;
    facing: number;
    tilt?: Tilt;
}

//  How a thing stands in its place
export interface Stand {
    at: Vec;
    facing: number;
    tilt?: Tilt;
}

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;
const to = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places + 0;
const leans = (t: Tilt | undefined): t is Tilt => !!t && !!(t.forward || t.side);

//  Turned as views turn it (web/space_people.js): about up, then leaned
//  forward, then to the side
function turnOf(yaw: number, tilt?: Tilt): Turn {
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const [cx, sx] = [Math.cos(rad(tilt?.forward ?? 0)), Math.sin(rad(tilt?.forward ?? 0))];
    const [cz, sz] = [Math.cos(rad(tilt?.side ?? 0)), Math.sin(rad(tilt?.side ?? 0))];
    return [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx];
}
const back = (m: Turn): Turn => [m[0]!, m[3]!, m[6]!, m[1]!, m[4]!, m[7]!, m[2]!, m[5]!, m[8]!];
const times = (a: Turn, b: Turn): Turn => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!));
const turned = (m: Turn, v: Vec): Vec => ({
    x: m[0]! * v.x + m[1]! * v.y + m[2]! * v.z,
    y: m[3]! * v.x + m[4]! * v.y + m[5]! * v.z,
    z: m[6]! * v.x + m[7]! * v.y + m[8]! * v.z,
});
//  The way round and the lean |m| is
function readTurn(m: Turn): { yaw: number; tilt: Tilt } {
    const s = Math.max(-1, Math.min(1, -m[5]!));
    if (Math.abs(s) > 0.999999) {
        //  straight down or up: the lean to the side is part of the way round
        return { yaw: Math.atan2(-m[6]!, m[0]!), tilt: { forward: deg(Math.asin(s)), side: 0 } };
    }
    return { yaw: Math.atan2(m[2]!, m[8]!), tilt: { forward: deg(Math.asin(s)), side: deg(Math.atan2(m[3]!, m[4]!)) } };
}
const yawOf = (facing: number): number => Math.PI - rad(facing);
const tilted = (tilt: Tilt | undefined): { tilt?: Tilt } => (tilt && (Math.abs(tilt.forward) > 1e-9 || Math.abs(tilt.side) > 1e-9) ? { tilt } : {});

//  Where |thing| stands from |top|
export function standsFrom(top: Stand, thing: Stand): Omit<Under, 'id'> {
    const m = back(turnOf(yawOf(top.facing), top.tilt));
    const v = turned(m, { x: thing.at.x - top.at.x, y: thing.at.y - top.at.y, z: thing.at.z - top.at.z });
    //  (a model faces +z, so its right is -x)
    const at = { x: -v.x, y: v.y, z: v.z };
    if (!leans(top.tilt)) {
        return { at, facing: thing.facing - top.facing, ...tilted(thing.tilt) };
    }
    const q = readTurn(times(m, turnOf(yawOf(thing.facing), thing.tilt)));
    return { at, facing: -deg(q.yaw), ...tilted(q.tilt) };
}

//  Where what stands |u| from |top| is in the place
export function standsAt(top: Stand, u: Omit<Under, 'id'>): Stand {
    const m = turnOf(yawOf(top.facing), top.tilt);
    const v = turned(m, { x: -u.at.x, y: u.at.y, z: u.at.z });
    const at = { x: top.at.x + v.x, y: top.at.y + v.y, z: top.at.z + v.z };
    if (!leans(top.tilt)) {
        return { at, facing: top.facing + u.facing, ...tilted(u.tilt) };
    }
    const q = readTurn(times(m, turnOf(-rad(u.facing), u.tilt)));
    return { at, facing: 180 - deg(q.yaw), ...tilted(q.tilt) };
}

const boxOf = (i: Instance): Vec => (i.data.size as Vec | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
const standOf = (i: Instance): Stand => {
    const at = i.data.at as Partial<Vec> | undefined;
    return { at: { x: at?.x ?? 0, y: at?.y ?? 0, z: at?.z ?? 0 }, facing: Number(i.data.facing ?? 0), ...tilted(i.data.tilt as Tilt | undefined) };
};
const near = (a: number, b: number, by = 1e-4): boolean => Math.abs(a - b) <= by;
const sameStand = (a: Stand, b: Stand): boolean =>
    near(a.at.x, b.at.x) && near(a.at.y, b.at.y) && near(a.at.z, b.at.z) && near(norm(a.facing), norm(b.facing)) && near(a.tilt?.forward ?? 0, b.tilt?.forward ?? 0) && near(a.tilt?.side ?? 0, b.tilt?.side ?? 0);
//  whether |i| is an empty one, with no look of its own given to it since
export const isEmpty = (i: Instance): boolean => !!i.data.empty && !i.data.look && !i.data.shape && !i.data.globe;
export const underOf = (i: Instance): Under | null => (i.data.under as Under | undefined) ?? null;

//  How many times larger |b| is than |a|, the same every way, each side said
//  to the centimetre; null: stretched, one way more than another
export function evenly(a: Vec, b: Vec): number | null {
    const sides = ['x', 'y', 'z'] as const;
    if (sides.every(s => a[s] === b[s])) {
        return 1;
    }
    const long = sides.reduce((l, s) => (a[s] > a[l] ? s : l), 'x' as (typeof sides)[number]);
    const k = b[long] / a[long];
    return sides.every(s => a[s] !== b[s] && (Math.abs(a[s] * k - b[s]) <= 0.0051 || (b[s] === MinThing && a[s] * k < MinThing))) ? k : null;
}

export class BuildingUnder {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private rawsIn(place: string): Instance[] {
        return this.b.sp.instances(place).filter(isBuilt);
    }

    private kids(raws: Instance[]): Map<string, Instance[]> {
        const out = new Map<string, Instance[]>();
        for (const i of raws) {
            const u = underOf(i);
            if (u) {
                out.set(u.id, [...(out.get(u.id) ?? []), i]);
            }
        }
        return out;
    }

    //  All that's under |id|, those nearer it first, as kept
    below(place: string, id: string, raws = this.rawsIn(place)): Instance[] {
        const kids = this.kids(raws);
        const out: Instance[] = [];
        const seen = new Set([id]);
        for (let of = [id]; of.length; ) {
            const next = of.flatMap(x => kids.get(x) ?? []).filter(i => !seen.has(i.id));
            next.forEach(i => seen.add(i.id));
            out.push(...next);
            of = next.map(i => i.id);
        }
        return out;
    }

    //  What |id| is under, the nearest first
    private above(raws: Instance[], id: string): string[] {
        const by = new Map(raws.map(i => [i.id, i]));
        const out: string[] = [];
        for (let u = by.has(id) ? underOf(by.get(id)!) : null; u && by.has(u.id) && !out.includes(u.id); u = underOf(by.get(u.id)!)) {
            out.push(u.id);
        }
        return out;
    }

    //  How many levels |id| and what's under it are
    private levels(raws: Instance[], id: string): number {
        const kids = this.kids(raws);
        const deep = (x: string, n: number): number => (n > MaxWhole ? n : Math.max(n, ...(kids.get(x) ?? []).map(k => deep(k.id, n + 1))));
        return deep(id, 1);
    }

    //  Whether |more| would fit in the whole |id| is of
    roomIn(place: string, id: string, more: number): boolean {
        const raws = this.rawsIn(place);
        const root = this.above(raws, id).at(-1) ?? id;
        return 1 + this.below(place, root, raws).length + more <= MaxWhole;
    }

    //  What follows from things having changed (|was|: each as it was, null
    //  for a new one), |raws| being all in the place as they are now: each
    //  thing under one of them, as it's to be kept. One moved by itself gets
    //  where it now stands from what it's under; |all|: every one put where
    //  what it's under says
    private work(raws: Instance[], was: Map<string, Instance | null>, all = false): { raw: Instance; data: Record<string, unknown> }[] {
        const kids = this.kids(raws);
        const here = new Set(raws.map(i => i.id));
        const out: { raw: Instance; data: Record<string, unknown> }[] = [];
        const seen = new Set<string>();
        //  |stand|: where it is, unrounded; |moved|: it, or what it's under, did
        const down = (id: string, stand: Stand, moved: boolean, grown: number): void => {
            for (const raw of kids.get(id) ?? []) {
                if (seen.has(raw.id)) {
                    continue;
                }
                seen.add(raw.id);
                const i = this.b.resolve(raw);
                const u = underOf(raw)!;
                const before = was.get(raw.id);
                const itself = was.has(raw.id) && (!before || !sameStand(standOf(this.b.resolve(before)), standOf(i)));
                const own = before ? (evenly(boxOf(this.b.resolve(before)), boxOf(i)) ?? 1) : 1;
                let next = standOf(i);
                if (moved || 1 !== grown) {
                    const at = { x: u.at.x * grown, y: u.at.y * grown, z: u.at.z * grown };
                    next = standsAt(stand, { ...u, at });
                    const { tilt: _, ...data } = i.data;
                    const lean = next.tilt && { forward: Math.round(next.tilt.forward) + 0, side: Math.round(next.tilt.side) + 0 };
                    data.at = { x: to(next.at.x, 4), y: to(next.at.y, 4), z: to(next.at.z, 4) };
                    data.facing = norm(next.facing);
                    data.under = { ...u, at };
                    if (leans(lean)) {
                        data.tilt = lean;
                    }
                    //  (an avatar's height is its owner's to say)
                    if (1 !== grown && 'figure' !== i.data.kind) {
                        const box = boxOf(i);
                        data.size = { x: to(box.x * grown, 6), y: to(box.y * grown, 6), z: to(box.z * grown, 6) };
                    }
                    if (1 !== grown || !sameStand(standOf(i), standOf({ ...i, data }))) {
                        out.push({ raw, data });
                    }
                } else if (itself) {
                    out.push({ raw, data: { ...i.data, under: { id: u.id, ...standsFrom(stand, next) } } });
                }
                down(raw.id, next, moved || itself, grown * own);
            }
        };
        for (const raw of raws) {
            const u = underOf(raw);
            if ((u && here.has(u.id)) || !kids.has(raw.id)) {
                continue;
            }
            const i = this.b.resolve(raw);
            const before = was.get(raw.id);
            const moved = all || (was.has(raw.id) && (!before || !sameStand(standOf(this.b.resolve(before)), standOf(i))));
            down(raw.id, standOf(i), moved, before ? (evenly(boxOf(this.b.resolve(before)), boxOf(i)) ?? 1) : 1);
        }
        return out;
    }

    private keep(list: { raw: Instance; data: Record<string, unknown> }[], did: string, note: string): void {
        for (const { raw, data } of list) {
            this.b.sp.update(raw.id, raw.place, this.b.asKept(raw, data), did, note);
            //  one only painted in play, lying at its home, is still at home
            const l = this.b.sp === this.b.store ? this.b.loose.get(raw.id) : null;
            const home = standOf(raw).at;
            if (l && !l.held && !l.play?.legs?.length && l.place === raw.place && Math.hypot(l.at.x - home.x, (l.at.y ?? 0) - home.y, l.at.z - home.z) < 0.01) {
                this.b.loose.set({ ...l, at: data.at as Point, facing: Number(data.facing) });
            }
        }
    }

    //  |change| just made: what's under the things it changed goes along, or
    //  away with them. Returns those, to be taken back with it
    follow(did: string, change: Change): Was<Instance>[] {
        if (!change.things?.length) {
            return [];
        }
        const raws = this.rawsIn(change.place);
        if (!raws.some(underOf)) {
            return [];
        }
        const was = new Map(change.things.map(x => [x.id, x.before]));
        const here = new Set(raws.map(i => i.id));
        const more: Was<Instance>[] = [];
        const act = () => {
            for (const [id, before] of was) {
                if (!before || here.has(id)) {
                    continue;
                }
                for (const i of this.below(change.place, id, raws)) {
                    if (this.b.sp.byId(i.id)) {
                        this.b.sp.removeId(i.id, did, `removed ${title(this.b.resolve(i))}, with what it was under`);
                        this.b.settle(i.id);
                        here.delete(i.id);
                        more.push({ before: was.get(i.id) ?? i, id: i.id });
                    }
                }
            }
            const list = this.work(raws.filter(i => here.has(i.id)), was);
            this.keep(list, did, 'moved with what it is under');
            more.push(...list.filter(x => !was.has(x.raw.id)).map(x => ({ before: x.raw, id: x.raw.id })));
        };
        if (this.b.sp === this.b.store) {
            this.b.store.batch(did, "and what's under it", act);
        } else {
            act();
        }
        return more;
    }

    //  |thing| about to be as |data|: that, moved as little as keeps all under
    //  it in the place too; null if they fit nowhere near
    fitted(place: Place, thing: Instance, data: Record<string, unknown>): Record<string, unknown> | null {
        const raws = this.rawsIn(place.id);
        if (!this.below(place.id, thing.id, raws).length) {
            return data;
        }
        const raw = raws.find(i => i.id === thing.id)!;
        const next = { ...raw, data: { ...data } };
        const list = this.work(raws.map(i => (i.id === thing.id ? next : i)), new Map([[thing.id, raw]])).filter(x => x.raw.id !== thing.id);
        if (!list.length) {
            return data;
        }
        const at = standOf(next).at;
        const spots = [at, ...list.map(x => x.data.at as Vec)];
        const fits = this.b.grouping.fitted(place, [standOf(thing).at, ...list.map(x => standOf(x.raw).at)], spots);
        if (!fits) {
            return null;
        }
        return near(fits[0]!.x, at.x, 0.006) && near(fits[0]!.y, at.y, 0.006) && near(fits[0]!.z, at.z, 0.006) ? data : { ...data, at: fits[0] };
    }

    //  How many times larger |thing| and all under it may be made, asked for
    //  |k|: until one of them is as large as may be here (|widest| across,
    //  |top| high) or they no longer fit in it together, or so small its
    //  longest side is the least a thing has
    limit(place: Place, thing: Instance, k: number, widest: number, top: number): number {
        let most = Infinity;
        let least = 0;
        for (const i of [thing, ...this.below(place.id, thing.id).map(x => this.b.resolve(x))]) {
            if ('figure' === i.data.kind) {
                continue;
            }
            const box = boxOf(i);
            most = Math.min(most, widest / box.x, widest / box.z, top / box.y);
            least = Math.max(least, MinThing / Math.max(box.x, box.y, box.z));
        }
        if (k <= 1) {
            return Math.min(1, Math.max(k, least));
        }
        const box = boxOf(thing);
        const fits = (n: number) => !!this.fitted(place, thing, { ...thing.data, size: { x: box.x * n, y: box.y * n, z: box.z * n } });
        let high = Math.max(1, Math.min(k, most));
        if (fits(high)) {
            return high;
        }
        let low = 1;
        for (let i = 0; i < 10; i++) {
            const mid = (low + high) / 2;
            [low, high] = fits(mid) ? [mid, high] : [low, mid];
        }
        return low;
    }

    //  Those here put where what they're under says, and under nothing where
    //  that has gone: after a draft is published, or things are brought back
    mend(place: string, did: string, note: string): void {
        const raws = this.rawsIn(place);
        const here = new Set(raws.map(i => i.id));
        const lost = raws.filter(i => underOf(i) && !here.has(underOf(i)!.id));
        this.release(lost, did, note);
        const now = lost.length ? this.rawsIn(place) : raws;
        this.keep(this.work(now, new Map(), true), did, note);
    }

    private release(list: Instance[], did: string, note: string): Was<Instance>[] {
        return list.map(raw => {
            const { under: _, ...data } = raw.data;
            this.b.sp.update(raw.id, raw.place, data, did, note);
            return { before: raw, id: raw.id };
        });
    }

    //  Those straight under |id| under nothing, standing where they are
    letGo(place: string, id: string, did: string): Was<Instance>[] {
        return this.release(this.kids(this.rawsIn(place)).get(id) ?? [], did, 'taken out from under what was removed');
    }

    //  The under edit: |op|'s thing, or things, put under the one |to| names,
    //  or out from under what they're under; each stands where it stood
    apply(did: string, op: EditOp, place: Place, t: T): EditReply {
        const r = replier(t);
        const raws = this.rawsIn(place.id);
        const by = new Map(raws.map(i => [i.id, i]));
        const ids = [...new Set(op.things ?? (op.thing ? [op.thing] : []))];
        const named = (id: string) => cap(withArticle(title(this.b.resolve(by.get(id)!)), 'the'));
        const lower = (id: string) => withArticle(title(this.b.resolve(by.get(id)!)), 'the');
        if (!ids.length || (!op.out && !op.to)) {
            return r('build.usage.put');
        }
        const missing = [...ids, ...(op.out ? [] : [op.to!])].find(id => !by.has(id));
        if (undefined !== missing) {
            return r('build.thing.unknown', { name: missing });
        }
        if (op.out) {
            const from = ids.filter(id => underOf(by.get(id)!));
            if (!from.length) {
                return r('build.under.not', { thing: named(ids[0]!) });
            }
            const was = this.release(from.map(id => by.get(id)!), did, 'taken out');
            this.b.undoing.remember(did, { place: place.id, things: was });
            this.b.deps.changed?.();
            return 1 === from.length ? r('build.under.out', { thing: named(from[0]!) }) : r('build.under.out.many', { count: from.length });
        }
        const top = op.to!;
        const over = [top, ...this.above(raws, top)];
        //  (one under another of them goes along with it)
        const put = ids.filter(id => !this.above(raws, id).some(a => ids.includes(a)) && underOf(by.get(id)!)?.id !== top);
        const loop = put.find(id => over.includes(id));
        if (undefined !== loop) {
            return loop === top ? r('build.under.itself', { thing: named(loop) }) : r('build.under.loop', { thing: named(loop), top: lower(top) });
        }
        if (!put.length) {
            return r('build.under.already', { thing: named(ids[0]!), top: lower(top) });
        }
        const no = this.tooMany(place, raws, put, over, 0, t);
        if (no) {
            return no;
        }
        this.b.undoing.remember(did, { place: place.id, things: this.putUnder(did, place, put.map(id => by.get(id)!), by.get(top)!) });
        this.b.deps.changed?.();
        return 1 === put.length ? r('build.under.put', { thing: named(put[0]!), top: lower(top) }) : r('build.under.put.many', { count: put.length, top: lower(top) });
    }

    //  Why |put|, and what's under each, can't go under the first of |over|
    //  (what that is under after it), |more| new ones in between; null if they can
    private tooMany(place: Place, raws: Instance[], put: string[], over: string[], more: number, t: T): EditReply | null {
        const r = replier(t);
        const root = over.at(-1);
        const whole = new Set((root ? [root, ...put] : put).flatMap(id => [id, ...this.below(place.id, id, raws).map(i => i.id)]));
        if (whole.size + more > MaxWhole) {
            return r('build.under.many', { max: MaxWhole });
        }
        return over.length + more + Math.max(...put.map(id => this.levels(raws, id))) > MaxDepth ? r('build.under.deep', { max: MaxDepth }) : null;
    }

    //  |raw| as it stands here now: one carried here and |lying| where it was
    //  put, there
    private asStands(place: Place, raw: Instance): { i: Instance; lying: boolean } {
        const i = this.b.resolve(raw);
        const l = this.b.sp === this.b.store ? this.b.loose.get(raw.id) : null;
        return l && !l.held && !l.play?.legs?.length && l.place === place.id ? { i: { ...i, data: { ...i.data, at: l.at, facing: norm(l.facing) } }, lying: true } : { i, lying: false };
    }

    //  Each of |put| kept as under |top|, standing where it stands
    private putUnder(did: string, place: Place, put: Instance[], top: Instance): Was<Instance>[] {
        const on = this.b.resolve(top);
        return put.map(raw => {
            const { i, lying } = this.asStands(place, raw);
            const data = { ...i.data, under: { id: top.id, ...standsFrom(standOf(on), standOf(i)) } satisfies Under };
            if (lying) {
                //  (that's its place now)
                this.b.loose.forget(raw.id);
            }
            this.b.sp.update(raw.id, place.id, this.b.asKept(raw, data), did, `put ${title(i)} under ${title(on)}`);
            return { before: raw, id: raw.id };
        });
    }

    //  |ids| put together under a new, empty one at their middle, on the lowest
    //  one's foot: under what they were all straight under, if that was one thing
    join(did: string, ids: string[], named: string, place: Place, t: T): EditReply {
        const r = replier(t);
        const raws = this.rawsIn(place.id);
        const by = new Map(raws.map(i => [i.id, i]));
        const missing = ids.find(id => !by.has(id));
        if (undefined !== missing) {
            return r('build.group.unknown', { name: missing });
        }
        const names = raws.map(i => title(this.b.resolve(i)));
        const name = named.trim() || (names.includes('group') ? nextTitle('group', names) : 'group');
        if (name.length > MaxTitle) {
            return r('build.name.long', { max: MaxTitle });
        }
        //  (one under another of them goes along with it)
        const put = ids.filter(id => !this.above(raws, id).some(a => ids.includes(a)));
        const tops = new Set(put.map(id => underOf(by.get(id)!)?.id));
        const top = 1 === tops.size ? by.get([...tops][0] ?? '') : undefined;
        const no = this.tooMany(place, raws, put, top ? [top.id, ...this.above(raws, top.id)] : [], 1, t);
        if (no) {
            return no;
        }
        const spots = put.map(id => standOf(this.asStands(place, by.get(id)!).i).at);
        const mean = (k: 'x' | 'z') => to(spots.reduce((n, p) => n + p[k], 0) / spots.length, 2);
        const at = { x: mean('x'), y: to(Math.min(...spots.map(p => p.y)), 2), z: mean('z') };
        const size = { x: EmptySize, y: EmptySize, z: EmptySize };
        const under = top && { under: { id: top.id, ...standsFrom(standOf(this.b.resolve(top)), { at, facing: 0 }) } satisfies Under };
        const made = this.b.sp.add('kind:decoration', place.id, { kind: 'decoration', title: name, empty: true, size, at, facing: 0, ...under, by: did }, did, `made ${name}, to put things together under`);
        const was = this.putUnder(did, place, put.map(id => by.get(id)!), made);
        this.b.undoing.remember(did, { place: place.id, things: [{ before: null, id: made.id }, ...was] });
        this.b.last.set(did, made.id);
        this.b.deps.changed?.();
        return r('build.group.joined', { count: put.length, name }, [made.id]);
    }
}
