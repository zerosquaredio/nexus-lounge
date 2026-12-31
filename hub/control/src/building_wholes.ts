//  A thing carried, thrown or lying away from home, with all that's under it
//  (build_tree.md, step 2, piece 4): play keeps where the top one is alone
//  (carrying.ts), and where the rest are is worked out from that and from how
//  each stands from it, whenever it's asked. So they can't come apart: sent
//  home, put back by a reset, or over a gate, it's all of them or none.
//
//  One taken off by itself (a cup from its tray) has a row of its own, and
//  goes its own way until it's home again: under the tray, wherever that is.

import { type Stand, standsAt, standsFrom } from '../web/stands.js';
import type { Building } from './building.ts';
import { type Carry, isBuilt, type Tilt } from './building_ops.ts';
import { norm } from './building_text.ts';
import { underOf } from './building_under.ts';
import { legAt, type Loose } from './carrying.ts';
import { point, type Point } from './space.ts';
import { about, times, type Turn, turned } from './throwing.ts';
import type { Instance } from './world_store.ts';

const rad = (d: number) => (d * Math.PI) / 180;

//  One that goes along: |from|, how it stands from the top one, as if that
//  stood level (its own lean is in it already)
export interface Rider {
    raw: Instance;
    from: Stand;
}
//  ... with what's away from home: |top| where that is, |on| the thing
export interface Riding extends Rider {
    top: Loose;
    on: Instance;
}
//  Where a thing is just now; |turn|: all of how it's turned, its lean too,
//  where what it goes along with lies as it fell
export interface Now {
    place: string;
    i: Instance;
    turn?: Turn;
}

//  Whether what play keeps of |raw| leaves it where it was built (painted, say)
export function atHome(l: Loose, raw: Instance): boolean {
    const home = raw.data.at as Point | undefined;
    return (
        !l.held &&
        !l.play?.legs?.length &&
        !l.play?.lies &&
        l.place === raw.place &&
        !!home &&
        Math.hypot(l.at.x - home.x, (l.at.y ?? 0) - (home.y ?? 0), l.at.z - home.z) < 0.01 &&
        Math.abs(((norm(l.facing) - norm(Number(raw.data.facing ?? 0)) + 540) % 360) - 180) < 0.5
    );
}

//  How one |from| the top one is turned, in that one's own frame
export const turnOfStand = (from: Stand): Turn => {
    const round = about('y', -rad(from.facing));
    return from.tilt ? times(round, times(about('x', rad(from.tilt.forward)), about('z', rad(from.tilt.side)))) : round;
};

export class BuildingWholes {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private tree(): { by: Map<string, Instance>; kids: Map<string, Instance[]>; away: Map<string, Loose> } {
        const by = new Map(this.b.store.instances().filter(isBuilt).map(i => [i.id, i]));
        const kids = new Map<string, Instance[]>();
        for (const i of by.values()) {
            const u = underOf(i);
            if (u && by.get(u.id)?.place === i.place) {
                kids.set(u.id, [...(kids.get(u.id) ?? []), i]);
            }
        }
        const away = new Map(this.b.loose.all().flatMap(l => (by.has(l.id) && !atHome(l, by.get(l.id)!) ? [[l.id, l] as const] : [])));
        return { by, kids, away };
    }

    private along({ kids, away }: ReturnType<BuildingWholes['tree']>, top: Instance): Rider[] {
        const out: Rider[] = [];
        const seen = new Set([top.id]);
        const down = (id: string, stand: Stand): void => {
            for (const raw of kids.get(id) ?? []) {
                if (seen.has(raw.id) || away.has(raw.id)) {
                    continue;
                }
                seen.add(raw.id);
                const there = standsAt(stand, underOf(raw)!);
                out.push({ raw, from: standsFrom({ at: { x: 0, y: 0, z: 0 }, facing: 0 }, there) });
                down(raw.id, there);
            }
        };
        const tilt = this.b.resolve(top).data.tilt as Tilt | undefined;
        down(top.id, { at: { x: 0, y: 0, z: 0 }, facing: 0, ...(tilt ? { tilt } : {}) });
        return out;
    }

    //  What goes along with |id|, if it's picked up now
    withIt(id: string): Rider[] {
        const top = this.b.store.byId(id);
        return top && isBuilt(top) ? this.along(this.tree(), top) : [];
    }

    //  All that's away from home along with something else, by its id
    riding(): Map<string, Riding> {
        const out = new Map<string, Riding>();
        if (!this.b.loose.all().length) {
            return out;
        }
        const tree = this.tree();
        for (const top of tree.away.values()) {
            const on = tree.by.get(top.id)!;
            for (const r of this.along(tree, on)) {
                out.set(r.raw.id, { ...r, top, on });
            }
        }
        return out;
    }

    //  Where one going along is
    now({ raw, from, top, on }: Riding): Now {
        const { place, i: held } = this.b.whereNow(on, top);
        const p = held.data.at as Point;
        //  (it leans from the top one as it did, so its own lean stays as kept)
        const is = (at: Point, facing: number): Instance => ({ ...raw, place, data: { ...raw.data, at, facing: norm(facing) } });
        const lies = legAt(top, this.b.now()) ? null : this.b.throwing.lies(top);
        if (lies) {
            const foot = this.footOf(top);
            const v = turned(lies.turn, { x: -from.at.x, y: from.at.y, z: from.at.z });
            const turn = times(lies.turn, turnOfStand(from));
            const front = turned(turn, { x: 0, y: 0, z: 1 });
            return { place, i: is(point(foot.x + v.x, foot.z + v.z, foot.y + v.y), (Math.atan2(front.x, -front.z) * 180) / Math.PI), turn };
        }
        const s = standsAt({ at: { x: p.x, y: p.y ?? 0, z: p.z }, facing: top.facing }, from);
        return { place, i: is(point(s.at.x, s.at.z, s.at.y), s.facing) };
    }

    //  Where the foot of |l| is, which may be off the floor as it lies
    footOf(l: Loose): { x: number; y: number; z: number } {
        const lies = this.b.throwing.lies(l);
        if (!lies) {
            return { x: l.at.x, y: l.at.y ?? 0, z: l.at.z };
        }
        const m = turned(lies.turn, { x: 0, y: lies.half, z: 0 });
        return { x: l.at.x - m.x, y: (l.at.y ?? 0) + lies.mid - m.y, z: l.at.z - m.z };
    }

    //  Where |id| is just now, by itself or along with another
    nowOf(id: string, riding = this.riding()): Now | null {
        const raw = this.b.store.byId(id);
        if (!raw || !isBuilt(raw)) {
            return null;
        }
        const r = riding.get(id);
        const l = this.b.loose.get(id);
        return r ? this.now(r) : l ? this.b.whereNow(raw, l) : { place: raw.place, i: raw };
    }

    //  What says where |id| is (who holds it, its flight): its own row, or
    //  that of what it goes along with
    rowOf(id: string): Loose | null {
        return this.riding().get(id)?.top ?? this.b.loose.get(id);
    }

    //  What's picked up when |id| is: itself where it says who may; else the
    //  nearest it's under that does, all of which comes; or itself, refused
    picked(id: string, get = (x: string): Instance | null => this.b.store.byId(x)): string {
        const seen = new Set<string>();
        for (let i = get(id); i && !seen.has(i.id); i = underOf(i) ? get(underOf(i)!.id) : null) {
            seen.add(i.id);
            if ('none' !== ((this.b.resolve(i).data.carry as Carry | undefined)?.by ?? 'none')) {
                return i.id;
            }
        }
        return id;
    }

    //  |list| about to be under nothing: those away along with something stay
    //  where they are, on their own
    leave(list: Instance[]): void {
        if (this.b.sp !== this.b.store || !list.length) {
            return;
        }
        const riding = this.riding();
        for (const raw of list) {
            const r = riding.get(raw.id);
            if (!r) {
                continue;
            }
            const { place, i } = this.now(r);
            const attrs = this.b.loose.get(raw.id)?.play?.attrs;
            const at = i.data.at as Point;
            this.b.loose.set({ id: raw.id, place, at: point(at.x, at.z, Math.max(0, at.y ?? 0)), facing: Number(i.data.facing), held: null, since: this.b.now(), ...(attrs ? { play: { attrs } } : {}) });
        }
    }
}
