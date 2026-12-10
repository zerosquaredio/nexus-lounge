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
//  real place, so others' changes meanwhile still show in it.
//
//  Places dug in a draft are its own (`places`): they exist only in the
//  draft, and the builder steps into them as private copies (the world
//  has them, marked as the draft's, seen and entered only by the builder
//  and those they share the draft with). Publishing makes them real. A
//  draft never changes another real place.
//
//  Publishing merges, item by item, as git does lines: when a draft first
//  touches a thing or one of the place's settings it keeps how that was
//  (its base), and at publish each is compared three ways: base, draft,
//  and the real place now. Changed only in the draft: the draft's goes in.
//  Changed only in the real place, or not by the draft: the real place's
//  stays. Changed in both, differently: a clash, kept in the draft for its
//  builder to settle (/conflicts, /keep mine|theirs|both); never settled
//  silently. Things made in the draft never clash.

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
    //  each real thing as it was when the draft first touched it (null:
    //  there was none); none on drafts begun before merging
    bases?: Record<string, Instance | null>;
    //  the place's settings when the draft first changed them
    rawBase?: Record<string, unknown> | null;
    //  whose changes its builder chose to keep theirs over (/keep mine)
    over?: string[];
    //  the real place's version when the draft began, as base moves on
    //  each publish that leaves clashes
    from?: number;
    //  places dug in the draft, by id: its own until published
    places?: Record<string, Record<string, unknown>>;
    //  who else builds in it (sets of people, as shared is), and everyone
    //  who has, for the version's credit
    team?: string[];
    editors?: string[];
}

export const isDraftId = (id: string) => /^d\d+$/.test(id);

//  ---- merging (three ways, item by item)

//  a base not known (a draft begun before merging, the place changed
//  since): equal to nothing, so a change both made is a clash
const Unknown = Symbol('unknown');
type Base<T> = T | typeof Unknown;

//  the same, whatever order the keys were kept in
function stable(v: unknown): string {
    if (Array.isArray(v)) {
        return `[${v.map(stable).join(',')}]`;
    }
    if (v && 'object' === typeof v) {
        return `{${Object.keys(v)
            .sort()
            .filter(k => undefined !== (v as Record<string, unknown>)[k])
            .map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
            .join(',')}}`;
    }
    return JSON.stringify(v ?? null);
}

const thingOf = (i: Instance | null) => (i ? { type: i.type, place: i.place, data: i.data } : null);
const sameThing = (a: Base<Instance | null>, b: Base<Instance | null>) => a !== Unknown && b !== Unknown && stable(thingOf(a)) === stable(thingOf(b));
const sameValue = (a: unknown, b: unknown) => a !== Unknown && b !== Unknown && stable(a) === stable(b);

//  'none': the real place's stays; 'mine': the draft's goes in
function three<T>(base: Base<T>, mine: T, theirs: T, same: (a: Base<T>, b: Base<T>) => boolean): 'none' | 'mine' | 'clash' {
    if (same(mine, base) || same(mine, theirs)) {
        return 'none';
    }
    return same(theirs, base) ? 'mine' : 'clash';
}

//  A place's settings, one item each: each named feature and each exit
//  its own, so a new exit doesn't clash with another's change to another
export function settingKeys(...raws: (Record<string, unknown> | null | undefined)[]): string[] {
    const keys = new Set<string>();
    for (const r of raws) {
        for (const k of Object.keys(r ?? {})) {
            if ('features' === k) {
                for (const f of Object.keys((r!.features ?? {}) as object)) {
                    keys.add(`features.${f}`);
                }
            } else if ('spots' === k && r!.spots && 'object' === typeof r!.spots) {
                for (const s of Object.keys(r!.spots as object)) {
                    keys.add(`spots.${s}`);
                }
            } else if ('exits' === k && Array.isArray(r!.exits)) {
                for (const e of r!.exits as { name?: string }[]) {
                    keys.add(`exits.${String(e.name)}`);
                }
            } else if ('id' !== k) {
                keys.add(k);
            }
        }
    }
    return [...keys].sort();
}

export function settingOf(raw: Record<string, unknown> | null | undefined, key: string): unknown {
    if (key.startsWith('features.')) {
        return ((raw?.features ?? {}) as Record<string, unknown>)[key.slice('features.'.length)];
    }
    if (key.startsWith('exits.')) {
        return ((raw?.exits ?? []) as { name?: string }[]).find(e => `exits.${String(e.name)}` === key);
    }
    if (key.startsWith('spots.')) {
        return ((raw?.spots ?? {}) as Record<string, unknown>)[key.slice('spots.'.length)];
    }
    return raw?.[key];
}

//  |raw| with |key| set (undefined: taken away)
export function withSetting(raw: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
    if (key.startsWith('features.')) {
        const name = key.slice('features.'.length);
        const { [name]: _, ...others } = (raw.features ?? {}) as Record<string, unknown>;
        const features = undefined === value ? others : { ...others, [name]: value };
        const { features: __, ...without } = raw;
        return Object.keys(features).length ? { ...raw, features } : without;
    }
    if (key.startsWith('spots.')) {
        const name = key.slice('spots.'.length);
        const { [name]: _, ...others } = (raw.spots ?? {}) as Record<string, unknown>;
        const spots = undefined === value ? others : { ...others, [name]: value };
        const { spots: __, ...without } = raw;
        return Object.keys(spots).length ? { ...raw, spots } : without;
    }
    if (key.startsWith('exits.')) {
        const was = (raw.exits ?? []) as { name?: string }[];
        const at = was.findIndex(e => `exits.${String(e.name)}` === key);
        const exits = undefined === value ? was.filter((_, i) => i !== at) : at < 0 ? [...was, value] : was.map((e, i) => (i === at ? value : e));
        return { ...raw, exits };
    }
    const { [key]: _, ...without } = raw;
    return undefined === value ? without : { ...raw, [key]: value };
}

//  A clash: the same thing or setting changed in the draft and, since it
//  began, in the real place
export interface Clash {
    //  a thing's id, or a setting's key
    key: string;
    thing: boolean;
    mine: unknown;
    theirs: unknown;
}

export interface Merge {
    //  real things the draft's version replaces (mine null: taken away)
    apply: { id: string; mine: Instance | null; theirs: Instance | null }[];
    //  things made in the draft
    adds: Instance[];
    //  the place's settings merged, if the draft's change any
    raw: Record<string, unknown> | null;
    //  places dug in the draft: never clash
    places: Record<string, unknown>[];
    clashes: Clash[];
}

//  What publishing |d| now would do
export function mergeDraft(store: WorldStore, d: DraftData): Merge {
    const unchanged = store.versionOf(d.place) === d.base;
    const out: Merge = { apply: [], adds: [], raw: null, places: Object.values(d.places ?? {}), clashes: [] };
    for (const [id, mine] of Object.entries(d.things)) {
        if (isDraftId(id)) {
            if (mine) {
                out.adds.push(mine);
            }
            continue;
        }
        const theirs = store.byId(id);
        const base: Base<Instance | null> = d.bases && id in d.bases ? d.bases[id]! : unchanged ? theirs : Unknown;
        const r = three(base, mine, theirs, sameThing);
        if ('mine' === r) {
            out.apply.push({ id, mine, theirs });
        } else if ('clash' === r) {
            out.clashes.push({ key: id, thing: true, mine, theirs });
        }
    }
    if (d.raw) {
        const real = (store.rawPlaces() as Record<string, unknown>[]).find(r => r.id === d.place) ?? { id: d.place };
        const base: Base<Record<string, unknown> | null> = undefined !== d.rawBase ? d.rawBase : unchanged ? real : Unknown;
        let merged = real;
        let any = false;
        for (const key of settingKeys(base === Unknown ? null : base, d.raw, real)) {
            const b = base === Unknown ? Unknown : settingOf(base, key);
            const mine = settingOf(d.raw, key);
            const theirs = settingOf(real, key);
            const r = three(b, mine, theirs, sameValue);
            if ('mine' === r) {
                merged = withSetting(merged, key, mine);
                any = true;
            } else if ('clash' === r) {
                out.clashes.push({ key, thing: false, mine, theirs });
            }
        }
        out.raw = any ? merged : null;
    }
    return out;
}

//  What's left of |d| once published with |m|: only its clashes, now
//  over the place as it is
export function afterPublish(store: WorldStore, d: DraftData, m: Merge): void {
    const thingClashes = new Set(m.clashes.filter(c => c.thing).map(c => c.key));
    const bases = d.bases ?? {};
    const things: Record<string, Instance | null> = {};
    const kept: Record<string, Instance | null> = {};
    for (const id of thingClashes) {
        things[id] = d.things[id]!;
        //  an unknown base stays unknown: a base that's never the same
        kept[id] = id in bases ? bases[id]! : { id, key: null, type: 'unknown', place: '', data: {} };
    }
    d.things = things;
    d.bases = kept;
    const settingClashes = m.clashes.filter(c => !c.thing);
    if (settingClashes.length) {
        const real = (store.rawPlaces() as Record<string, unknown>[]).find(r => r.id === d.place) ?? { id: d.place };
        let raw = real;
        let base = real;
        for (const c of settingClashes) {
            raw = withSetting(raw, c.key, c.mine);
            const b = undefined !== d.rawBase ? settingOf(d.rawBase, c.key) : '\u0000unknown';
            base = withSetting(base, c.key, b);
        }
        d.raw = raw;
        d.rawBase = base;
    } else {
        d.raw = null;
        d.rawBase = null;
    }
    d.base = store.versionOf(d.place);
    d.places = {};
    d.over = [];
    d.edits++;
}

//  A draft over the real store: reads through, writes into the draft
export class DraftSpace implements Space {
    store: WorldStore;
    data: DraftData;

    constructor(store: WorldStore, data: DraftData) {
        this.store = store;
        this.data = data;
    }

    //  Whether |place| is the draft's: its own place, or one dug in it
    covers(place: string): boolean {
        return place === this.data.place || !!this.data.places?.[place];
    }

    instances(place?: string): Instance[] {
        const real = this.store.instances(place);
        if (undefined !== place && !this.covers(place)) {
            return real;
        }
        const out: Instance[] = [];
        for (const i of real) {
            if (!this.covers(i.place)) {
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
            if (d && isDraftId(id) && (undefined === place || d.place === place)) {
                out.push(d);
            }
        }
        return out;
    }

    //  A real thing first touched: kept as it is, its base for merging
    private touch(id: string): void {
        const bases = this.data.bases;
        if (bases && !isDraftId(id) && !(id in bases)) {
            bases[id] = this.store.byId(id);
        }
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
        this.touch(id);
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
            this.touch(id);
            this.data.things[id] = null;
        }
        this.data.edits++;
        return true;
    }

    restore(i: Instance): void {
        this.touch(i.id);
        this.data.things[i.id] = i;
        this.data.edits++;
    }

    rawPlaces(): unknown[] {
        const raws = this.store.rawPlaces() as Record<string, unknown>[];
        const own = this.data.raw ? raws.map(r => (r.id === this.data.place ? this.data.raw! : r)) : raws;
        return [...own, ...Object.values(this.data.places ?? {})];
    }

    //  The places with this one's settings as drafted: checked as hub.json's
    //  were. A draft changes only its own place, and places dug in it
    importPlaces(config: HubConfig, raw: unknown[]): { changed: string[]; added: string[]; removed: string[] } {
        const trial = { ...config, space: { ...config.space, places: raw } } as HubConfig;
        placesOf(trial);
        checkWorld(trial);
        const real = new Map((this.store.rawPlaces() as Record<string, unknown>[]).map(r => [String(r.id), JSON.stringify(r)]));
        const next = raw as Record<string, unknown>[];
        const others = next.filter(r => r.id !== this.data.place && real.has(String(r.id)));
        if (others.length !== real.size - 1 || others.some(r => real.get(String(r.id)) !== JSON.stringify(r))) {
            throw new HubError('usage', 'draft-own-place');
        }
        const was = Object.keys(this.data.places ?? {});
        const places: Record<string, Record<string, unknown>> = {};
        for (const r of next.filter(r => !real.has(String(r.id)))) {
            places[String(r.id)] = r;
        }
        this.data.places = places;
        if (!this.data.raw && null === (this.data.rawBase ?? null) && this.data.bases) {
            this.data.rawBase = (this.store.rawPlaces() as Record<string, unknown>[]).find(r => r.id === this.data.place) ?? null;
        }
        this.data.raw = next.find(r => r.id === this.data.place) ?? null;
        this.data.edits++;
        return {
            changed: [this.data.place],
            added: Object.keys(places).filter(id => !was.includes(id)),
            removed: was.filter(id => !(id in places)),
        };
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
        const d: DraftData = {
            place,
            base,
            raw: null,
            things: {},
            next: 1,
            shared: [],
            started: new Date(this.now()).toISOString(),
            edits: 0,
            bases: {},
            rawBase: null,
            over: [],
            from: base,
        };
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
