//  Places put back as they were built: asked for, every so often, or once empty
//  (build_building.md §10.4).

import { Building } from './building.ts';
import type { EditReply } from './building_ops.ts';
import { type Input, replier, type T } from './building_text.ts';
import { resetIn } from './carrying.ts';
import type { Point } from './space.ts';
import type { Place } from './world.ts';

export class BuildingResets {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private emptySince = new Map<string, number>();
    private resetWhileEmpty = new Set<string>();

    //  Place |placeId| put back as built: everything whose home it is, and
    //  everything lying in it from elsewhere, goes home (flights stop); what
    //  someone holds stays in their hands. Returns how many went
    resetPlace(placeId: string, by: string): number {
        const homes = new Map(this.b.store.instances().map(i => [i.id, i.place]));
        const went = resetIn(this.b.loose, this.b.resets, homes, placeId, this.b.now());
        for (const l of went) {
            const home = homes.get(l.id);
            const raw = home ? this.b.store.byId(l.id) : null;
            this.b.carrying.event({ thing: l.id, event: 'home', by, place: home ?? placeId, at: (raw?.data.at as Point | undefined) ?? l.at });
        }
        if (went.length) {
            this.b.deps.changed?.();
        }
        return went.length;
    }

    //  A reset's rule, in words
    private resetWords(rule: { every?: number; empty?: number } | undefined, t: T): string {
        return t('build.reset.rule', { every: rule?.every ?? 0, empty: rule?.empty ?? 0 });
    }

    //  /build reset: what it is; now; or its schedule (owners)
    resetEdit(did: string, rest: string, input: Input, place: Place, t: T): EditReply {
        const r = replier(t);
        const root = place.draftOf ? this.b.deps.world.place(place.draftOf.place) : place;
        if (!root) {
            return r('build.notInWorld');
        }
        let op: { now?: boolean; every?: number; empty?: number; never?: boolean } = {};
        if ('line' in input) {
            for (const part of rest.toLowerCase().split(/\s+and\s+|\s*,\s*/).filter(Boolean)) {
                const every = /^every\s+(\d+)\s*(hours?|hrs?|h|days?|d)?$/.exec(part);
                const empty = /^when\s+empty(?:\s+(?:after|for)\s+(\d+)\s*(minutes?|mins?|m|hours?|h)?)?$/.exec(part);
                if ('now' === part) {
                    op.now = true;
                } else if ('never' === part || 'off' === part) {
                    op.never = true;
                } else if (every) {
                    op.every = Number(every[1]) * (/^d/.test(every[2] ?? '') ? 24 : 1);
                } else if (empty) {
                    op.empty = empty[1] ? Number(empty[1]) * (/^h/.test(empty[2] ?? '') ? 60 : 1) : 10;
                } else {
                    return r('build.usage.reset');
                }
            }
        } else {
            const o = input.op;
            op = { ...(o.now ? { now: true } : {}), ...(undefined !== o.every ? { every: o.every } : {}), ...(undefined !== o.empty ? { empty: o.empty } : {}), ...(o.remove ? { never: true } : {}) };
        }
        if (!op.now && !op.never && undefined === op.every && undefined === op.empty) {
            return r('build.reset', { place: root.title, rule: this.resetWords(root.reset, t) });
        }
        if (!this.b.deps.rights.owns({ did }, root.id)) {
            return r('build.reset.owners', { place: root.title });
        }
        if (op.now) {
            const n = this.resetPlace(root.id, did);
            this.b.tellRoom(did, root.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'build.room.reset', { who: this.b.nameOf(did), place: root.title }));
            return r('build.reset.done', { place: root.title, count: n });
        }
        //  a board's rooms say their own, in their records
        if (root.owner) {
            return r('build.reset.boardRecords', { board: root.owner });
        }
        const whole = (n: number | undefined, max: number) => undefined === n || (Number.isInteger(n) && n >= 1 && n <= max);
        if (!whole(op.every, 720) || !whole(op.empty, 1440)) {
            return r('build.usage.reset');
        }
        const next = op.never ? {} : { ...(root.reset ?? {}), ...(undefined !== op.every ? { every: op.every } : {}), ...(undefined !== op.empty ? { empty: op.empty } : {}) };
        const words = this.resetWords(next, t);
        this.b.store.setPlaceSetting(this.b.deps.config, root.id, 'reset', Object.keys(next).length ? next : undefined, did, `reset: ${words}`);
        //  a schedule of hours counts from now
        this.b.resets.set(root.id, this.b.now());
        this.b.reload();
        return r('build.reset.set', { place: root.title, rule: words });
    }

    //  The places' reset schedules (§10.4): every so many hours, and once
    //  one has been empty so many minutes (once each time it empties)
    scheduledResets(): void {
        const now = this.b.now();
        const occupied = new Set([...this.b.deps.world.where.values()].map(s => s.place));
        for (const p of this.b.deps.world.places) {
            if (!p.reset || p.draftOf) {
                continue;
            }
            if (p.reset.every) {
                const last = this.b.resets.get(p.id);
                if (null === last) {
                    this.b.resets.set(p.id, now);
                } else if (now - last >= p.reset.every * 60 * 60_000) {
                    this.resetPlace(p.id, 'the hub');
                }
            }
            if (p.reset.empty) {
                if (occupied.has(p.id)) {
                    this.emptySince.delete(p.id);
                    this.resetWhileEmpty.delete(p.id);
                    continue;
                }
                const since = this.emptySince.get(p.id) ?? now;
                this.emptySince.set(p.id, since);
                if (!this.resetWhileEmpty.has(p.id) && now - since >= p.reset.empty * 60_000) {
                    this.resetPlace(p.id, 'the hub');
                    this.resetWhileEmpty.add(p.id);
                }
            }
        }
    }
}
