//  Builders' drafts (hub plan H36, build_building.md step 3b). A draft is
//  one person's own version of a place: its settings (description, size,
//  features) and what stands in it, edited by the same building commands
//  but seen only by them and those they share it with, drawn faded over
//  the real place. /publish makes it real for everyone as one version;
//  /discard throws it away. Anyone may draft, even where they can't build:
//  publishing needs the rights, so a visitor shares their draft with an
//  owner instead.
//
//  A draft keeps only what it changed: the place's settings, if changed,
//  and each thing changed, made (ids d1, d2…, given real ids when
//  published) or taken away. Everything else is read through from the
//  real place, so others' changes meanwhile still show in it. Publishing
//  refuses when the place changed since the draft began, unless told to
//  anyway. Drafting a new place (digging) needs a private copy to step
//  into, which comes next; until then a draft changes only its own place.

import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { checkWorld, placesOf } from './world.ts';
import type { Instance, WorldStore } from './world_store.ts';

//  What building reads and writes: the real store, or a draft over it
export interface Space {
    instances(place?: string): Instance[];
    byId(id: string): Instance | null;
    add(type: string, place: string, data: Record<string, unknown>, by: string, note: string): Instance;
    update(id: string, place: string, data: Record<string, unknown>, by: string, note: string): Instance;
    removeId(id: string, by: string, note: string): boolean;
    restore(i: Instance, by: string, note: string): void;
    rawPlaces(): unknown[];
    importPlaces(config: HubConfig, raw: unknown[], by: string, note: string): { changed: string[]; added: string[]; removed: string[] };
    versionOf(place: string): number;
}

export interface DraftData {
    place: string;
    //  the real place's version when the draft began
    base: number;
    //  the place's settings as drafted; null while unchanged
    raw: Record<string, unknown> | null;
    //  things changed or made (by id), or taken away (null)
    things: Record<string, Instance | null>;
    //  the next new thing's number (d1, d2…)
    next: number;
    //  who else sees it: sets of people
    shared: string[];
    started: string;
    //  edits so far, a version of the draft's own, for undo
    edits: number;
}

export const isDraftId = (id: string) => /^d\d+$/.test(id);

//  A draft over the real store: reads through, writes into the draft
export class DraftSpace implements Space {
    store: WorldStore;
    data: DraftData;

    constructor(store: WorldStore, data: DraftData) {
        this.store = store;
        this.data = data;
    }

    instances(place?: string): Instance[] {
        const real = this.store.instances(place);
        if (undefined !== place && place !== this.data.place) {
            return real;
        }
        const out: Instance[] = [];
        for (const i of real) {
            if (i.place !== this.data.place) {
                out.push(i);
                continue;
            }
            if (i.id in this.data.things) {
                const d = this.data.things[i.id];
                if (d) {
                    out.push(d);
                }
            } else {
                out.push(i);
            }
        }
        for (const [id, d] of Object.entries(this.data.things)) {
            if (d && isDraftId(id)) {
                out.push(d);
            }
        }
        return out;
    }

    byId(id: string): Instance | null {
        if (id in this.data.things) {
            return this.data.things[id] ?? null;
        }
        return this.store.byId(id);
    }

    add(type: string, place: string, data: Record<string, unknown>): Instance {
        const id = `d${this.data.next++}`;
        const i: Instance = { id, key: null, type, place, data };
        this.data.things[id] = i;
        this.data.edits++;
        return i;
    }

    update(id: string, place: string, data: Record<string, unknown>): Instance {
        const was = this.byId(id);
        if (!was) {
            throw new HubError('not-found', `There's no ${id}.`);
        }
        const i: Instance = { ...was, place, data };
        this.data.things[id] = i;
        this.data.edits++;
        return i;
    }

    removeId(id: string): boolean {
        if (!this.byId(id)) {
            return false;
        }
        if (isDraftId(id)) {
            delete this.data.things[id];
        } else {
            this.data.things[id] = null;
        }
        this.data.edits++;
        return true;
    }

    restore(i: Instance): void {
        this.data.things[i.id] = i;
        this.data.edits++;
    }

    rawPlaces(): unknown[] {
        const raws = this.store.rawPlaces() as Record<string, unknown>[];
        return this.data.raw ? raws.map(r => (r.id === this.data.place ? this.data.raw! : r)) : raws;
    }

    //  The places with this one's settings as drafted: checked as hub.json's
    //  were; a draft changes only its own place
    importPlaces(config: HubConfig, raw: unknown[]): { changed: string[]; added: string[]; removed: string[] } {
        const trial = { ...config, space: { ...config.space, places: raw } } as HubConfig;
        placesOf(trial);
        checkWorld(trial);
        const real = new Map((this.store.rawPlaces() as Record<string, unknown>[]).map(r => [String(r.id), JSON.stringify(r)]));
        const next = raw as Record<string, unknown>[];
        const others = next.filter(r => r.id !== this.data.place);
        if (others.length !== real.size - 1 || others.some(r => real.get(String(r.id)) !== JSON.stringify(r))) {
            throw new HubError('usage', 'draft-own-place');
        }
        this.data.raw = next.find(r => r.id === this.data.place) ?? null;
        this.data.edits++;
        return { changed: [this.data.place], added: [], removed: [] };
    }

    versionOf(): number {
        return this.data.edits;
    }
}

//  The drafts, kept in the registry and held in memory
export class Drafts {
    db: DatabaseSync;
    now: () => number;
    private byKey = new Map<string, DraftData & { owner: string }>();

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
        for (const row of this.db.prepare('SELECT owner, data FROM world_draft').all() as { owner: string; data: string }[]) {
            try {
                const d = JSON.parse(row.data) as DraftData;
                this.byKey.set(`${row.owner} ${d.place}`, { ...d, owner: row.owner });
            } catch {
                //  unreadable: left out
            }
        }
    }

    get(owner: string, place: string): DraftData | null {
        return this.byKey.get(`${owner} ${place}`) ?? null;
    }

    of(owner: string): DraftData[] {
        return [...this.byKey.values()].filter(d => d.owner === owner);
    }

    all(): (DraftData & { owner: string })[] {
        return [...this.byKey.values()];
    }

    start(owner: string, place: string, base: number): DraftData {
        const d: DraftData = { place, base, raw: null, things: {}, next: 1, shared: [], started: new Date(this.now()).toISOString(), edits: 0 };
        this.save(owner, d);
        return d;
    }

    save(owner: string, d: DraftData): void {
        this.byKey.set(`${owner} ${d.place}`, { ...d, owner });
        this.db
            .prepare(
                'INSERT INTO world_draft (owner, place, data, updated_at) VALUES (?, ?, ?, ?) ' +
                    'ON CONFLICT (owner, place) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'
            )
            .run(owner, d.place, JSON.stringify(d), new Date(this.now()).toISOString());
    }

    remove(owner: string, place: string): void {
        this.byKey.delete(`${owner} ${place}`);
        this.db.prepare('DELETE FROM world_draft WHERE owner = ? AND place = ?').run(owner, place);
    }
}
