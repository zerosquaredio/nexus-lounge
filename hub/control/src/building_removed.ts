//  Recently removed (build_tree.md §5, "Undo that lasts"): what a place's
//  builders took away, kept on disk for a while, so it can be brought back
//  after the hub restarts, or after others have changed the place since, when
//  Undo can't. Bringing back what's gone overwrites nobody's work.

import type { Building } from './building.ts';
import { type EditReply, type RemovedInfo } from './building_ops.ts';
import { replier, said, type T, title } from './building_text.ts';
import { plainName } from './placement.ts';
import type { Place } from './world.ts';
import type { Instance } from './world_store.ts';

//  how many a place keeps, and for how long
export const KeepRemoved = 20;
export const KeepRemovedMs = 30 * 24 * 60 * 60_000;

interface Row {
    id: number;
    at: number;
    by: string;
    title: string;
    things: string;
}

export class BuildingRemoved {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  |things| taken away from |place| at once, the one that was asked for first
    keep(did: string, place: string, things: Instance[]): void {
        if (!things.length) {
            return;
        }
        const { db } = this.b.store;
        const now = this.b.store.now();
        db.prepare('INSERT INTO world_removed (place, at, by, title, things) VALUES (?, ?, ?, ?, ?)').run(place, now, did, title(this.b.resolve(things[0]!)), JSON.stringify(things));
        db.prepare('DELETE FROM world_removed WHERE at < ?').run(now - KeepRemovedMs);
        db.prepare('DELETE FROM world_removed WHERE place = ? AND id NOT IN (SELECT id FROM world_removed WHERE place = ? ORDER BY id DESC LIMIT ?)').run(place, place, KeepRemoved);
    }

    //  Those of |place| still gone, the newest first, with what of each is
    private gone(place: string): { row: Row; things: Instance[] }[] {
        const rows = this.b.store.db.prepare('SELECT id, at, by, title, things FROM world_removed WHERE place = ? AND at >= ? ORDER BY id DESC').all(place, this.b.store.now() - KeepRemovedMs) as unknown as Row[];
        const seen = new Set<string>();
        return rows.flatMap(row => {
            //  (one brought back and removed again is in the newer alone)
            const things = (JSON.parse(row.things) as Instance[]).filter(i => !seen.has(i.id) && !this.b.sp.byId(i.id));
            things.forEach(i => seen.add(i.id));
            return things.length ? [{ row, things }] : [];
        });
    }

    list(place: Place, t: T): EditReply {
        const gone = this.gone(place.id);
        if (!gone.length) {
            return replier(t)('build.removed.none', { place: place.title });
        }
        const removed: RemovedInfo[] = gone.map(({ row, things }) => ({ id: `r${row.id}`, title: row.title, count: things.length, at: new Date(row.at).toISOString(), by: this.b.nameOf(row.by) }));
        const lines = removed.map((x, n) => t('build.removed.line', { n: n + 1, title: x.title, count: x.count - 1, at: x.at.slice(0, 16).replace('T', ' '), by: x.by }));
        return { ...said('build.removed.list', [t('build.removed.list', { place: place.title }), ...lines].join('\n')), removed };
    }

    //  |name|: its id (r5), its number in the list, or what it was called; none,
    //  the last one
    restore(did: string, name: string, place: Place, noRoom: (more: number) => EditReply | null, t: T): EditReply {
        const r = replier(t);
        const gone = this.gone(place.id);
        const want = plainName(name);
        const found = !want ? gone[0] : (gone.find(x => `r${x.row.id}` === want) ?? gone.find(x => plainName(x.row.title) === want) ?? (/^\d+$/.test(want) ? gone[Number(want) - 1] : undefined));
        if (!found) {
            return want && gone.length ? r('build.removed.unknown', { name }) : r('build.removed.none', { place: place.title });
        }
        const { things, row } = found;
        const full = noRoom(things.length) ?? this.b.figures.full(place, things.filter(i => 'figure' === this.b.resolve(i).data.kind).length, t);
        if (full) {
            return full;
        }
        const note = `brought back ${row.title}`;
        const act = () => {
            for (const i of things) {
                this.b.sp.restore(i, did, note);
            }
            //  its place is from what it's under, wherever that is by now
            this.b.under.mend(place.id, did, note);
        };
        if (this.b.sp === this.b.store) {
            this.b.store.batch(did, note, act);
        } else {
            act();
        }
        this.b.undoing.remember(did, { place: place.id, things: things.map(i => ({ before: null, id: i.id })) });
        this.b.last.set(did, things[0]!.id);
        this.b.deps.changed?.();
        return r('build.restored', { title: row.title, count: things.length - 1 }, things.map(i => i.id));
    }
}
