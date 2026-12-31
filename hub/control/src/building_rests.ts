//  What a thing stands on it goes under (build_tree.md, step 2, piece 5): a
//  mug its builder puts on a table goes where the table goes from then on, and
//  comes off it again when they put it elsewhere. One taken out by hand from
//  under what it stands on stays out until it has stood somewhere else
//  (|apart|, the id of that one, in its data).

import { type Stand, standsAt } from '../web/stands.js';
import type { Building } from './building.ts';
import { KindSizes } from './building_ops.ts';
import { replier, type T, title } from './building_text.ts';
import { isEmpty, underOf } from './building_under.ts';
import type { Was } from './building_undo.ts';
import { withArticle } from './placement.ts';
import type { Instance } from './world_store.ts';

type Vec = { x: number; y: number; z: number };

//  how far off a top a foot may be and stand on it: a model's shape is kept a
//  little simpler than it is, and spots are said to the centimetre
const Near = 0.06;
//  tops lower than this are for walking on (a rug, a kerb), as are those wider
//  than this both ways (a stage, a floor, a house)
const LeastHigh = 0.15;
const MostWide = 3;
//  how much longer than what it stands on a thing may be
const Overhang = 1.5;
//  what never holds anything up; and what's never held
const Bare = ['partition', 'figure', 'sign', 'light', 'tool'];

const boxOf = (i: Instance): Vec => (i.data.size as Vec | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
const longest = (v: Vec): number => Math.max(v.x, v.z);

export class BuildingRests {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private mayHold(i: Instance): boolean {
        const box = boxOf(i);
        return !Bare.includes(String(i.data.kind)) && !isEmpty(i) && !i.data.globe && box.y >= LeastHigh && Math.min(box.x, box.z) <= MostWide;
    }

    //  How far |i|, its foot at |foot|, is off a top of |on|, which stands at
    //  |stand|; null if it isn't on it
    private off(i: Instance, foot: Vec, on: Instance, stand: Stand): number | null {
        const box = boxOf(on);
        const mine = boxOf(i);
        const dx = foot.x - stand.at.x;
        const dz = foot.z - stand.at.z;
        if (longest(mine) > longest(box) * Overhang || Math.hypot(dx, dz) > Math.hypot(box.x, box.y, box.z)) {
            return null;
        }
        //  under its middle, or near that where there's a gap (a rack's bars)
        const r = Math.min(mine.x, mine.z) / 4;
        const spots = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([x, z]) => ({ x: foot.x + x!, z: foot.z + z! }));
        const offs = spots.flatMap(s => this.b.throwing.topsOf(on, stand, s)).filter(y => y - stand.at.y >= LeastHigh).map(y => Math.abs(y - foot.y));
        const least = Math.min(...offs, Infinity);
        return least <= Near ? least : null;
    }

    //  What |id| stands on in |raws|, its foot at |foot|, other than |but|
    private under(place: string, raws: Instance[], i: Instance, foot: Vec, but: Set<string>): string | null {
        let best: { id: string; off: number } | null = null;
        for (const raw of raws) {
            const on = this.b.resolve(raw);
            const stand = but.has(raw.id) || !this.mayHold(on) ? null : this.b.under.liesNow(place, raw);
            const off = stand && this.off(i, foot, on, stand);
            if (null !== off && (!best || off < best.off - 0.001)) {
                best = { id: raw.id, off };
            }
        }
        return best?.id ?? null;
    }

    //  Those of |put| (each as it was before) their builder has just placed in
    //  |place|: put under what they now stand on, or out from under what they
    //  stood on and no longer do
    follow(did: string, place: string, put: Was<Instance>[]): void {
        if (!put.length) {
            return;
        }
        this.b.throwing.read(place);
        const here = this.b.under.rawsIn(place);
        const byId = new Map(here.map(i => [i.id, i]));
        const together = new Set(put.map(x => x.id));
        for (const { before, id } of put) {
            //  (one put under something a moment ago may be what this is on)
            const raws = this.b.under.rawsIn(place);
            const raw = raws.find(i => i.id === id);
            if (!raw) {
                continue;
            }
            const i = this.b.resolve(raw);
            const at = i.data.at as Partial<Vec> | undefined;
            const u = underOf(raw);
            if (!at || 'partition' === i.data.kind || isEmpty(i) || (u && together.has(u.id))) {
                continue;
            }
            const foot = { x: at.x ?? 0, y: at.y ?? 0, z: at.z ?? 0 };
            const over = u ? byId.get(u.id) : undefined;
            const group = !!over && isEmpty(this.b.resolve(over));
            if (over && !group) {
                const on = this.b.resolve(over);
                const stand = this.b.under.liesNow(place, over);
                const was = before && underOf(before);
                //  put there by hand, not standing on it, it stays; and so
                //  does one still on it
                if (!stand || (was && null === this.off(i, standsAt(stand, was).at, on, stand)) || null !== this.off(i, foot, on, stand)) {
                    continue;
                }
            }
            const own = new Set([id, ...this.b.under.below(place, id, raws).map(x => x.id)]);
            const on = this.under(place, raws, i, foot, own);
            //  (a copy stays under what the first is under, if on nothing else)
            if (over && !before && !on) {
                continue;
            }
            //  (in a group, only what's in that group too)
            if (on && (!group || underOf(raws.find(x => x.id === on)!)?.id === over!.id) && raw.data.apart !== on && this.b.under.mayGo(place, id, on)) {
                this.b.under.putUnder(did, place, [raw], raws.find(x => x.id === on)!);
            } else if (over && !group) {
                this.b.under.release([raw], did, 'taken off what it stood on');
            } else if (raw.data.apart && raw.data.apart !== on) {
                const { apart: _, ...data } = raw.data;
                this.b.sp.update(id, place, data, did, 'stood elsewhere');
            }
        }
    }

    //  What |raw| stands on, if that's what it's under: which it's kept apart
    //  from when taken out by hand
    apartFrom(place: string, raw: Instance): string | null {
        const u = underOf(raw);
        const over = u && this.b.under.rawsIn(place).find(i => i.id === u.id);
        const stand = over && this.b.under.liesNow(place, over);
        return stand && null !== this.off(this.b.resolve(raw), standsAt(stand, u!).at, this.b.resolve(over), stand) ? over.id : null;
    }

    //  |reply|, and what came of where |ids| were put: |was|, what each was
    //  under before
    said<R extends { ok: boolean; said: string }>(reply: R, place: string, ids: string[], was: Map<string, string | undefined>, t: T): R {
        const r = replier(t);
        const raws = new Map(this.b.under.rawsIn(place).map(i => [i.id, i]));
        const name = (id: string) => withArticle(title(this.b.resolve(raws.get(id)!)), 'the');
        const to = ids.filter(id => raws.has(id) && underOf(raws.get(id)!) && underOf(raws.get(id)!)!.id !== was.get(id));
        const off = ids.filter(id => raws.has(id) && was.get(id) && !underOf(raws.get(id)!) && raws.has(was.get(id)!));
        const more = [
            ...(to.length ? [1 === ids.length ? r('build.rests.on', { top: name(underOf(raws.get(to[0]!)!)!.id) }) : r('build.rests.on.many', { count: to.length })] : []),
            ...(off.length ? [1 === ids.length ? r('build.rests.off', { top: name(was.get(off[0]!)!) }) : r('build.rests.off.many', { count: off.length })] : []),
        ];
        return more.length ? { ...reply, said: [reply.said, ...more.map(x => x.said)].join(' ') } : reply;
    }

    //  What each of |ids| is under now, to say what changed (said)
    unders(place: string, ids: string[]): Map<string, string | undefined> {
        const by = new Map(this.b.under.rawsIn(place).map(i => [i.id, i]));
        return new Map(ids.map(id => [id, by.has(id) ? underOf(by.get(id)!)?.id : undefined]));
    }
}
