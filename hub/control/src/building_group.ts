//  Several things at once (build_inspect.md, step 4): moved, turned, copied or
//  taken away together, keeping how they stand to each other, as one edit
//  with one undo. All of them, or none: what can't be done to one is said,
//  naming it, before anything is changed.

import type { Building } from './building.ts';
import { type EditOp, type EditReply, KindSizes } from './building_ops.ts';
import { cap, nextTitle, norm, replier, type T, title } from './building_text.ts';
import type { Under } from './building_under.ts';
import { withArticle } from './placement.ts';
import type { Point } from './space.ts';
import type { Place } from './world.ts';
import type { Instance } from './world_store.ts';

//  the most at once
export const MaxGroup = 40;
//  what's done with them
export const GroupActs = ['move', 'copy', 'remove', 'join'] as const;

//  |data| of a thing, what it's joined to (a terminal's screen, its server,
//  what it's under) named by its new id where |ids| has one
export function rejoined(data: Record<string, unknown>, ids: ReadonlyMap<string, string>): Record<string, unknown> {
    const out = { ...data };
    let any = false;
    for (const k of ['casts', 'server', 'apart']) {
        const id = ids.get(String(data[k]));
        if (id) {
            out[k] = id;
            any = true;
        }
    }
    const under = data.under as Under | undefined;
    if (under && ids.has(under.id)) {
        out.under = { ...under, id: ids.get(under.id)! };
        any = true;
    }
    return any ? out : data;
}

type Spot = { x: number; y: number; z: number };

export class BuildingGroup {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  Why |did| may not have another like |thing|: it takes people to a place
    //  they don't build in (as facts' takes), or it's someone else's avatar;
    //  null if they may
    mayNotCopy(did: string, thing: Instance, t: T): EditReply | null {
        const to = 'string' === typeof thing.data.takes ? this.b.deps.world.place(thing.data.takes) : null;
        return to && !this.b.deps.rights.mayBuild({ did }, to.id) ? replier(t)('build.takes.both', { place: to.title }) : this.b.figures.mayNotCopy(did, thing, t);
    }

    //  What another like |thing| is made of: all that was set on it but where
    //  its game is saved, so it begins one of its own; of a kit where it is
    copied(thing: Instance): { type: string; data: Record<string, unknown> } {
        const raw = this.b.sp.byId(thing.id) ?? thing;
        const { slot: _, rough: _r, ...data } = raw.data;
        return { type: raw.type, data };
    }

    //  |noRoom|: why so many more may not be made here, if they may not
    apply(did: string, op: EditOp, place: Place, noRoom: (more: number) => EditReply | null, t: T): EditReply {
        const r = replier(t);
        const asked = [...new Set(op.things ?? [])];
        const act = (GroupActs as readonly string[]).includes(op.act ?? '') ? op.act! : null;
        if (!act || !asked.length) {
            return r('build.usage.group');
        }
        //  put together under an empty one made for it
        if ('join' === act) {
            return noRoom(1) ?? this.b.under.join(did, asked, op.title ?? '', place, t);
        }
        //  what's under them comes too (building_under.ts)
        const ids = [...new Set([...asked, ...asked.flatMap(id => this.b.under.below(place.id, id).map(i => i.id))])];
        if (ids.length > MaxGroup) {
            return r('build.group.many', { max: MaxGroup });
        }
        const here = new Map(this.b.thingsIn(place.id).map(i => [i.id, i]));
        const things: Instance[] = [];
        for (const id of ids) {
            const thing = here.get(id);
            if (!thing) {
                return r('build.group.unknown', { name: id });
            }
            things.push(thing);
        }
        //  (as they're kept: a kit's follows its kit again once undone)
        const raw = things.map(thing => this.b.sp.byId(thing.id) ?? thing);
        if ('remove' === act) {
            for (const thing of things) {
                this.b.sp.removeId(thing.id, did, `removed ${title(thing)}`);
                this.b.settle(thing.id);
            }
            return this.done(did, place, raw.map(before => ({ before, id: before.id })), r('build.group.removed', { count: things.length }));
        }
        if ('copy' === act) {
            const full = noRoom(things.length) ?? this.b.figures.full(place, things.filter(i => 'figure' === i.data.kind).length, t);
            if (full) {
                return full;
            }
            for (const thing of things) {
                const no = this.mayNotCopy(did, thing, t);
                if (no) {
                    return r('build.group.no', { thing: cap(withArticle(title(thing), 'the')), why: no.said });
                }
            }
        }
        const turn = norm(op.turn ?? 0);
        const by = op.by ?? null;
        if ('move' === act && !by && !turn) {
            return r('build.usage.group');
        }
        const was = things.map(thing => this.spotOf(thing));
        const to = by || turn ? this.fitted(place, was, this.turned(was, turn, by ?? { x: 0, z: 0 })) : this.beside(place, things, was);
        if (!to) {
            return r('build.group.fit');
        }
        //  (a light shines all round: which way it faces stays as it is)
        const facing = (thing: Instance) => norm(Number(thing.data.facing ?? 0) + ('light' === thing.data.kind ? 0 : turn));
        if ('move' === act) {
            things.forEach((thing, n) => {
                const { rough: _, ...exact } = raw[n]!.data;
                this.b.sp.update(thing.id, place.id, { ...exact, at: to[n], facing: facing(thing) }, did, `moved ${title(thing)}`);
                if (asked.includes(thing.id)) {
                    this.b.settle(thing.id);
                }
            });
            const code = by && (by.x || by.z || by.y) ? 'build.group.moved' : 'build.group.turned';
            return this.done(did, place, raw.map(before => ({ before, id: before.id })), r(code, { count: things.length }), t);
        }
        const all = this.copies(did, place, things, (thing, n) => ({ at: to[n]!, facing: facing(thing) }));
        this.b.last.set(did, all[all.length - 1]!);
        return this.done(did, place, all.map(id => ({ before: null, id })), r('build.group.copied', { count: all.length }, all), t);
    }

    //  Another like each of |things|, where |stands| says, joined to each other
    //  as what they copy is; their ids, in the same order
    copies(did: string, place: Place, things: Instance[], stands: (thing: Instance, n: number) => { at: Point; facing: number }): string[] {
        const names = this.b.thingsIn(place.id).map(title);
        const made = new Map<string, string>();
        for (const [n, thing] of things.entries()) {
            const name = nextTitle(title(thing), names);
            names.push(name);
            const { type, data } = this.copied(thing);
            made.set(thing.id, this.b.sp.add(type, place.id, { ...data, title: name, ...stands(thing, n), by: did }, did, `made ${name} (a copy of ${title(thing)})`).id);
        }
        //  what one of them was joined to is, in the copies, the copy of it: a
        //  terminal's screen, the server it's played from, what it's under
        for (const id of made.values()) {
            const raw = this.b.sp.byId(id)!;
            let data = rejoined(raw.data, made);
            //  (still under the same one, if that whole has room for it)
            const u = data.under as Under | undefined;
            if (u && u.id === (raw.data.under as Under).id && !this.b.under.roomIn(place.id, u.id, 0)) {
                const { under: _, ...free } = data;
                data = free;
            }
            if (data !== raw.data) {
                this.b.sp.update(id, place.id, data, did, `joined ${String(raw.data.title)}`);
            }
        }
        return [...made.values()];
    }

    //  |placed|: put where they are now, on whatever is there
    private done(did: string, place: Place, things: { before: Instance | null; id: string }[], reply: EditReply, placed?: T): EditReply {
        const ids = things.map(x => x.id);
        const was = placed && this.b.rests.unders(place.id, ids);
        this.b.undoing.remember(did, { place: place.id, things }, [], !!placed);
        if (was) {
            reply = this.b.rests.said(reply, place.id, ids, was, placed);
        }
        this.b.deps.changed?.();
        return reply;
    }

    private spotOf(thing: Instance): Spot {
        const at = thing.data.at as Point | undefined;
        return { x: at?.x ?? 0, y: at?.y ?? 0, z: at?.z ?? 0 };
    }

    //  |spots| turned |deg| clockwise about their middle, then moved |by|: the
    //  mean of them, which turning leaves where it is, so a group turned round
    //  and round doesn't wander
    private turned(spots: Spot[], deg: number, by: { x: number; y?: number; z: number }): Spot[] {
        const x0 = spots.reduce((n, p) => n + p.x, 0) / spots.length;
        const z0 = spots.reduce((n, p) => n + p.z, 0) / spots.length;
        const [sin, cos] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
        return spots.map(p => ({
            x: x0 + (p.x - x0) * cos - (p.z - z0) * sin + by.x,
            y: p.y + (by.y ?? 0),
            z: z0 + (p.x - x0) * sin + (p.z - z0) * cos + by.z,
        }));
    }

    //  |to|, where things that stand at |was| would go, shifted together as
    //  little as keeps every one inside the place; null if the group as it
    //  stands fits nowhere near. (One already past the walls' margin, a screen
    //  hung on one say, may be as far past it as it was)
    fitted(place: Place, was: Spot[], to: Spot[]): Point[] | null {
        const out = (p: Spot) => {
            const q = this.b.exactly(place, p);
            return { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
        };
        const far = (d: Spot) => Math.hypot(d.x, d.y, d.z);
        const most = was.map(p => far(out(p)) + 0.02);
        let shift: Spot = { x: 0, y: 0, z: 0 };
        for (let round = 0; round < 12; round++) {
            const at = to.map(p => ({ x: p.x + shift.x, y: p.y + shift.y, z: p.z + shift.z }));
            let worst: Spot | null = null;
            let over = 0;
            at.forEach((p, n) => {
                const d = out(p);
                if (far(d) - most[n]! > over) {
                    over = far(d) - most[n]!;
                    worst = d;
                }
            });
            if (!worst) {
                const cm = (v: number) => Math.round(v * 100) / 100;
                return at.map(p => ({ x: cm(p.x), y: cm(p.y), z: cm(p.z) }) as Point);
            }
            const d: Spot = worst;
            shift = { x: shift.x + d.x, y: shift.y + d.y, z: shift.z + d.z };
        }
        return null;
    }

    //  Where copies of |things| go when nobody says: beside them, to the east,
    //  or the first other side they fit on; else half a step along
    private beside(place: Place, things: Instance[], was: Spot[]): Point[] | null {
        const half = Math.max(
            ...things.map(i => {
                const box = (i.data.size as Spot | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
                return Math.max(box.x, box.z) / 2;
            })
        );
        const span = (k: 'x' | 'z') => Math.max(...was.map(p => p[k])) - Math.min(...was.map(p => p[k])) + half * 2 + 0.25;
        const by = (x: number, z: number) => this.turned(was, 0, { x, z });
        for (const [x, z] of [[span('x'), 0], [-span('x'), 0], [0, span('z')], [0, -span('z')]] as const) {
            const to = by(x, z);
            const at = this.fitted(place, was, to);
            if (at && Math.hypot(at[0]!.x - to[0]!.x, at[0]!.z - to[0]!.z) < 0.1) {
                return at;
            }
        }
        return this.fitted(place, was, by(0.5, 0.5));
    }
}
