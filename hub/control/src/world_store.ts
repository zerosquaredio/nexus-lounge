//  The world store (hub plan H36, build_building.md step 1): the hub's own
//  places, and the things placed in the world as instances of types, in
//  the registry's database, each change of a place kept as a version.
//
//  - **Places:** the hub's own, as `space.places` in hub.json had them, in
//    order (the first is the entryway). On the first start with the store,
//    hub.json's are imported; from then on the store is what the hub uses,
//    edited with `hubctl world export` and `import` until building comes,
//    and taken up when the hub restarts, as hub.json's were.
//  - **Instances:** one thing placed in a place, of a type, with an id of
//    its own (`i<n>`, never reused). Step 1 makes one for each board's
//    door and MUD's entrance (`door:<name>`), and for each board object and
//    mob (`object:<did>/<rkey>`, as the live model names them), keyed so
//    the hub finds them again. A type is named as its record is: an AT
//    URI for a board's object, `hub.json: space.mobs <name>` for the
//    hub's, `board:<name>` for a door.
//  - **Versions:** every change to a place, or to what stands in it, keeps
//    a snapshot of the place and its instances (the last KeepVersions),
//    with who made it and why, so a place can be put back as it was.
//
//  Boards' rooms stay their boards' records (board_places.ts); where people
//  stand stays in world_standing; programs' running state stays theirs.

import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { checkWorld, placesOf } from './world.ts';

export const KeepVersions = 20;
//  how far apart one person's edits to a place may be and still be kept as
//  one version
export const FoldMs = 2 * 60_000;

//  Whether a change by |by| noted |note| may be folded into a run: a
//  person's edits, not the hub's or hubctl's, nor a publish, an import or
//  a going back
const folds = (by: string, note: string) => by.startsWith('did:') && !/^(published|imported|back to version)/.test(note);

//  A run's note: its first edit's, and how many more
export function foldNote(prev: string): string {
    const m = /^(.*) \(and (\d+) more\)$/.exec(prev);
    return m ? `${m[1]} (and ${Number(m[2]) + 1} more)` : `${prev} (and 1 more)`;
}

export interface Instance {
    id: string;
    //  what the hub knows it by, for those it makes itself
    key: string | null;
    type: string;
    place: string;
    data: Record<string, unknown>;
}

//  A kit (build_building.md step 5c, decision 12b): a type its owner (the
//  hub, for its places) offers, a thing's kind, look and facts saved under a
//  name. Its instances are of type `kit:<id>` and keep only what's their
//  own; the rest they follow. |draft|: the draft ("owner place") it exists
//  only in, until published
export interface Kit {
    id: string;
    owner: string;
    name: string;
    draft: string | null;
    data: KitData;
    madeAt: string;
    changedAt: string;
}

export interface KitData {
    kind: string;
    title: string;
    description?: string;
    text?: string;
    size?: { x: number; y: number; z: number };
    front?: number;
    tilt?: { forward: number; side: number };
    seats?: { at: { x: number; y: number; z: number }; facing?: number }[];
    holds?: { at: { x: number; y: number; z: number }; facing?: number }[];
    //  a partition's doorways and windows (web/partition.js)
    openings?: { at: number; width: number; height: number; sill?: number }[];
    //  what of it stops walking: its whole size box, or parts of it
    //  its model's parts changed (building_parts.ts)
    parts?: { of: string; changed: Record<string, unknown>; materials?: Record<string, unknown> };
    solid?: true | { at: { x: number; z: number }; size: { x: number; z: number } }[];
    //  who may carry it and where it may go (build_building.md §10)
    carry?: { by: string; leaves: string | string[] };
    //  its own physics (§10.9): kilograms, the share of its speed kept at
    //  a bounce, slowing per second where there's no gravity
    weight?: number;
    bounce?: number;
    drag?: number;
    //  step 10d: its colour, what play may change of it and by whom, and
    //  for a tool, which
    colour?: string;
    changes?: { colour?: string; size?: string };
    tool?: string;
    //  step 10e: what it does when things happen to it, and how it flies
    reacts?: { on: string; do: string; value?: string }[];
    lift?: number;
    drift?: number;
    //  looks step c: a look from the hub's library, by name and number, or
    //  a built-in shape
    look?: { name: string; n: number };
    shape?: string;
    //  H50: the globe it is, how its satellites' heights start, the groups
    //  it shows; and the files it's made of (the hub wrote them: each
    //  one's path, SHA-256, size and credit), so a copy is whole
    globe?: string;
    heights?: string;
    satellites?: string[];
    files?: { path: string; sha256: string; bytes: number; credit: string }[];
    //  named sizes (small, large), each a size box
    sizes?: Record<string, { x: number; y: number; z: number }>;
    //  who made it, credited; and what it was made from, witnessed (the hub
    //  wrote it: decision 4's provenance)
    by: string;
    from?: { thing: string; place: string; version: number };
}

type KitRow = { id: number; owner: string; name: string; draft: string | null; data: string; made_at: string; changed_at: string };
const kitOf = (r: KitRow): Kit => ({
    id: `k${r.id}`,
    owner: r.owner,
    name: r.name,
    draft: r.draft,
    data: JSON.parse(r.data) as KitData,
    madeAt: r.made_at,
    changedAt: r.changed_at,
});
const kitIdOf = (id: string): number | null => (/^k[0-9]+$/.test(id) ? Number(id.slice(1)) : null);

export interface Version {
    place: string;
    version: number;
    at: string;
    by: string;
    note: string;
}

interface Snapshot {
    data: unknown;
    instances: Instance[];
    seq: number;
}

type Row = { id: number; key: string | null; type: string; place: string; data: string };
const instanceOf = (r: Row): Instance => ({
    id: `i${r.id}`,
    key: r.key,
    type: r.type,
    place: r.place,
    data: JSON.parse(r.data) as Record<string, unknown>,
});
const idOf = (id: string): number | null => (/^i[0-9]+$/.test(id) ? Number(id.slice(1)) : null);

export class WorldStore {
    db: DatabaseSync;
    now: () => number;

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
    }

    //  ---- places

    hasPlaces(): boolean {
        return !!this.db.prepare('SELECT 1 FROM world_place LIMIT 1').get();
    }

    //  The hub's own places, as space.places has them, in order
    rawPlaces(): unknown[] {
        return (this.db.prepare('SELECT data FROM world_place ORDER BY position').all() as { data: string }[]).map(
            r => JSON.parse(r.data) as unknown
        );
    }

    hasPlace(id: string): boolean {
        return !!this.db.prepare('SELECT 1 FROM world_place WHERE id = ?').get(id);
    }

    //  The first place's id: the entryway, where a door goes back to
    entryId(): string {
        const first = this.db.prepare('SELECT id FROM world_place ORDER BY position LIMIT 1').get() as
            | { id: string }
            | undefined;
        return first?.id ?? 'lounge';
    }

    //  The config the world is made from: the store's places, after
    //  importing hub.json's the first time. Says so when hub.json still
    //  has places that aren't the store's
    configFor(config: HubConfig, log: (line: string) => void = () => {}): HubConfig {
        const given = (config.space as { places?: unknown[] }).places;
        if (!this.hasPlaces()) {
            if (Array.isArray(given) && given.length) {
                this.importPlaces(config, given, 'hub.json', 'imported from hub.json');
                log(`world: ${given.length} places imported from hub.json into the world store; edit them now with hubctl world export and import`);
            }
            return config;
        }
        const raw = this.rawPlaces();
        if (Array.isArray(given) && given.length && JSON.stringify(given) !== JSON.stringify(raw)) {
            log(
                "world: hub.json's space.places isn't what the world store holds, and the store is what's used: " +
                    'change places with hubctl world export and import, and take space.places out of hub.json'
            );
        }
        return { ...config, space: { ...config.space, places: raw } } as HubConfig;
    }

    //  Make |raw| the hub's places, checked as hub.json's were (it throws
    //  saying why not). Each place that changed, came or went gets a
    //  version. Returns which
    importPlaces(
        config: HubConfig,
        raw: unknown[],
        by: string,
        note = ''
    ): { changed: string[]; added: string[]; removed: string[] } {
        const trial = { ...config, space: { ...config.space, places: raw } } as HubConfig;
        const places = placesOf(trial);
        checkWorld(trial);
        const before = new Map(
            (this.db.prepare('SELECT id, data FROM world_place').all() as { id: string; data: string }[]).map(r => [r.id, r.data])
        );
        const result = { changed: [] as string[], added: [] as string[], removed: [] as string[] };
        this.db.exec('BEGIN');
        try {
            const put = this.db.prepare(
                'INSERT INTO world_place (id, position, data) VALUES (?, ?, ?) ' +
                    'ON CONFLICT (id) DO UPDATE SET position = excluded.position, data = excluded.data'
            );
            places.forEach((p, i) => {
                const data = JSON.stringify(raw[i]);
                const was = before.get(p.id);
                put.run(p.id, i, data);
                if (undefined === was) {
                    result.added.push(p.id);
                } else if (was !== data) {
                    result.changed.push(p.id);
                }
                before.delete(p.id);
            });
            for (const id of before.keys()) {
                this.db.prepare('DELETE FROM world_place WHERE id = ?').run(id);
                result.removed.push(id);
            }
            for (const id of [...result.added, ...result.changed, ...result.removed]) {
                this.snapshot(id, by, note || (result.removed.includes(id) ? 'removed' : result.added.includes(id) ? 'added' : 'changed'));
            }
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return result;
    }

    //  One of the hub's places' owners or builders (build_building.md step
    //  2): its |field| set to |sets| (none: taken out), checked and kept
    //  as a version, as an import is. Used at once by who may build; the
    //  rest of the place, as ever, when the hub restarts
    setPlaceSets(config: HubConfig, id: string, field: 'owners' | 'build' | 'mods', sets: string[], by: string): boolean {
        const raw = this.rawPlaces() as Record<string, unknown>[];
        const at = raw.findIndex(p => p?.id === id);
        if (at < 0) {
            throw new HubError('not-found', `${id} isn't one of the hub's places: hubctl world places lists them`);
        }
        const next = raw.map((p, i) => {
            if (i !== at) {
                return p;
            }
            const { [field]: _, ...rest } = p;
            return sets.length ? { ...rest, [field]: sets } : rest;
        });
        const what = 'owners' === field ? 'owners' : 'builders';
        const done = this.importPlaces(config, next, by, sets.length ? `${what}: ${sets.join(', ')}` : `no ${what}`);
        return done.changed.length > 0;
    }

    //  What typing may do in place |id| (build_building.md step 5c): all
    //  it can (the default, kept as nothing), kits only, or nothing that
    //  places or shapes things. Returns whether it changed
    setPlaceRules(config: HubConfig, id: string, text: 'all' | 'kits' | 'exact', by: string): boolean {
        return this.setPlaceSetting(config, id, 'rules', 'all' === text ? undefined : { text }, by, `typing: ${text}`);
    }

    //  One of place |id|'s settings |value| (none: taken out), checked as
    //  hub.json's were; returns whether it changed
    setPlaceSetting(config: HubConfig, id: string, key: string, value: unknown, by: string, note: string): boolean {
        const raw = this.rawPlaces() as Record<string, unknown>[];
        if (!raw.some(p => p?.id === id)) {
            throw new HubError('not-found', `${id} isn't one of the hub's places: hubctl world places lists them`);
        }
        const next = raw.map(p => {
            if (p?.id !== id) {
                return p;
            }
            const { [key]: _, ...rest } = p;
            return undefined === value ? rest : { ...rest, [key]: value };
        });
        return this.importPlaces(config, next, by, note).changed.length > 0;
    }

    //  ---- instances

    instances(place?: string): Instance[] {
        const rows = (
            undefined === place
                ? this.db.prepare('SELECT id, key, type, place, data FROM world_instance ORDER BY id').all()
                : this.db.prepare('SELECT id, key, type, place, data FROM world_instance WHERE place = ? ORDER BY id').all(place)
        ) as Row[];
        return rows.map(instanceOf);
    }

    //  Whether anything is drawn as the library's |name| |n|: something placed,
    //  a kit or a draft; with |before|, a kept version of a place too
    wears(name: string, n: number, before = false): boolean {
        const said = `"name":${JSON.stringify(name)}`;
        const tables = [['world_instance', 'data'], ['world_kit', 'data'], ['world_draft', 'data'], ...(before ? [['world_version', 'instances']] : [])];
        return tables.some(([table, column]) =>
            [`${said},"n":${n}}`, `${said},"n":${n},`].some(w => !!this.db.prepare(`SELECT 1 FROM ${table} WHERE instr(${column}, ?) > 0 LIMIT 1`).get(w))
        );
    }

    byKey(key: string): Instance | null {
        const row = this.db.prepare('SELECT id, key, type, place, data FROM world_instance WHERE key = ?').get(key) as Row | undefined;
        return row ? instanceOf(row) : null;
    }

    byId(id: string): Instance | null {
        const n = idOf(id);
        const row =
            null === n
                ? undefined
                : (this.db.prepare('SELECT id, key, type, place, data FROM world_instance WHERE id = ?').get(n) as Row | undefined);
        return row ? instanceOf(row) : null;
    }

    //  The instance the hub knows by |key|, made, moved or changed to be
    //  of |type| in |place| with |data|. A change keeps a version of each
    //  place it touched; none is kept when nothing changed
    ensure(key: string, type: string, place: string, data: Record<string, unknown>, by: string, note = ''): Instance {
        const was = this.byKey(key);
        const json = JSON.stringify(data);
        if (was && was.type === type && was.place === place && JSON.stringify(was.data) === json) {
            return was;
        }
        this.db.exec('BEGIN');
        try {
            if (was) {
                this.db.prepare('UPDATE world_instance SET type = ?, place = ?, data = ? WHERE id = ?').run(type, place, json, idOf(was.id));
            } else {
                this.db
                    .prepare('INSERT INTO world_instance (key, type, place, data, created) VALUES (?, ?, ?, ?, ?)')
                    .run(key, type, place, json, this.latest());
            }
            if (was && was.place !== place) {
                this.snapshot(was.place, by, note || `${key} moved to ${place}`);
            }
            this.snapshot(place, by, note || (was ? (was.place !== place ? `${key} moved here` : `${key} changed`) : `${key} placed`));
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return this.byKey(key)!;
    }

    //  ---- things builders make (build_building.md step 3): no key; known
    //  by their id

    //  A new instance of |type| in |place|, kept as a version of it
    add(type: string, place: string, data: Record<string, unknown>, by: string, note: string): Instance {
        this.db.exec('BEGIN');
        try {
            const row = this.db
                .prepare('INSERT INTO world_instance (key, type, place, data, created) VALUES (NULL, ?, ?, ?, ?) RETURNING id')
                .get(type, place, JSON.stringify(data), this.latest()) as { id: number };
            this.snapshot(place, by, note);
            this.db.exec('COMMIT');
            return this.byId(`i${row.id}`)!;
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
    }

    //  Instance |id| now in |place| with |data|, a version of each place it
    //  touched
    update(id: string, place: string, data: Record<string, unknown>, by: string, note: string): Instance {
        const was = this.byId(id);
        if (!was) {
            throw new HubError('not-found', `There's no ${id}.`);
        }
        this.db.exec('BEGIN');
        try {
            this.db.prepare('UPDATE world_instance SET place = ?, data = ? WHERE id = ?').run(place, JSON.stringify(data), idOf(id));
            if (was.place !== place) {
                this.snapshot(was.place, by, note);
            }
            this.snapshot(place, by, note);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return this.byId(id)!;
    }

    //  Take away instance |id|, a version of its place
    removeId(id: string, by: string, note: string): boolean {
        const was = this.byId(id);
        if (!was) {
            return false;
        }
        this.db.exec('BEGIN');
        try {
            this.db.prepare('DELETE FROM world_instance WHERE id = ?').run(idOf(id));
            this.snapshot(was.place, by, note);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return true;
    }

    //  Instance |i| put back as it was, under its own id (an undo): never
    //  another's, since ids aren't used again
    restore(i: Instance, by: string, note: string): void {
        this.db.exec('BEGIN');
        try {
            this.db
                .prepare(
                    'INSERT INTO world_instance (id, key, type, place, data, created) VALUES (?, ?, ?, ?, ?, ?) ' +
                        'ON CONFLICT (id) DO UPDATE SET type = excluded.type, place = excluded.place, data = excluded.data'
                )
                .run(idOf(i.id), i.key, i.type, i.place, JSON.stringify(i.data), this.latest());
            this.snapshot(i.place, by, note);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
    }

    //  The latest version of |place|, 0 for none
    versionOf(place: string): number {
        const row = this.db.prepare('SELECT MAX(version) AS v FROM world_version WHERE place = ?').get(place) as { v: number | null };
        return row.v ?? 0;
    }

    //  How many places |by| made (each place whose first version is theirs)
    placesMadeBy(by: string): number {
        const row = this.db
            .prepare(
                'SELECT COUNT(*) AS n FROM world_version v JOIN world_place p ON p.id = v.place WHERE v.version = 1 AND v.by = ?'
            )
            .get(by) as { n: number };
        return row.n;
    }

    //  Take away the instance known by |key|, keeping a version of its place
    remove(key: string, by: string, note = ''): boolean {
        const was = this.byKey(key);
        if (!was) {
            return false;
        }
        this.db.exec('BEGIN');
        try {
            this.db.prepare('DELETE FROM world_instance WHERE id = ?').run(idOf(was.id));
            this.snapshot(was.place, by, note || `${key} taken away`);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return true;
    }

    //  ---- versions

    //  The highest version kept of anything: it grows with every change
    latest(): number {
        const row = this.db.prepare('SELECT MAX(seq) AS seq FROM world_version').get() as { seq: number | null };
        return row.seq ?? 0;
    }

    //  |place|'s versions, the newest first
    history(place: string): Version[] {
        return (
            this.db
                .prepare('SELECT place, version, at, by, note FROM world_version WHERE place = ? ORDER BY version DESC')
                .all(place) as unknown as Version[]
        ).map(v => ({ ...v }));
    }

    //  Put |place| back as it was at |version|: its own data (for one of
    //  the hub's places), and its instances where they stood then; things
    //  placed in it since are taken away; things moved here since from
    //  elsewhere stay. Returns why not, if not
    revert(config: HubConfig, place: string, version: number, by: string): string | null {
        const row = this.db
            .prepare('SELECT seq, data, instances FROM world_version WHERE place = ? AND version = ?')
            .get(place, version) as { seq: number; data: string | null; instances: string } | undefined;
        if (!row) {
            return `${place} has no version ${version}: hubctl world history ${place} lists them`;
        }
        const then: Snapshot = {
            seq: row.seq,
            data: null === row.data ? null : (JSON.parse(row.data) as unknown),
            instances: JSON.parse(row.instances) as Instance[],
        };
        //  the hub's places, with this one as it was: checked as an import is
        if (null !== then.data) {
            const raw = this.rawPlaces();
            const ids = this.db.prepare('SELECT id FROM world_place ORDER BY position').all() as { id: string }[];
            const at = ids.findIndex(r => r.id === place);
            const next = [...raw];
            if (at >= 0) {
                next[at] = then.data;
            } else {
                next.push(then.data);
            }
            try {
                const trial = { ...config, space: { ...config.space, places: next } } as HubConfig;
                placesOf(trial);
                checkWorld(trial);
            } catch (e) {
                return `${place} can't go back to version ${version}: ${(e as Error).message}`;
            }
        }
        this.db.exec('BEGIN');
        try {
            if (null !== then.data) {
                const position =
                    (this.db.prepare('SELECT position FROM world_place WHERE id = ?').get(place) as { position: number } | undefined)
                        ?.position ??
                    ((this.db.prepare('SELECT MAX(position) AS p FROM world_place').get() as { p: number | null }).p ?? -1) + 1;
                this.db
                    .prepare(
                        'INSERT INTO world_place (id, position, data) VALUES (?, ?, ?) ' +
                            'ON CONFLICT (id) DO UPDATE SET data = excluded.data'
                    )
                    .run(place, position, JSON.stringify(then.data));
            }
            const kept = new Set(then.instances.map(i => idOf(i.id)));
            for (const i of then.instances) {
                this.db
                    .prepare(
                        'INSERT INTO world_instance (id, key, type, place, data, created) VALUES (?, ?, ?, ?, ?, ?) ' +
                            'ON CONFLICT (id) DO UPDATE SET key = excluded.key, type = excluded.type, place = excluded.place, data = excluded.data'
                    )
                    .run(idOf(i.id), i.key, i.type, place, JSON.stringify(i.data), then.seq);
            }
            for (const r of this.db.prepare('SELECT id, created FROM world_instance WHERE place = ?').all(place) as {
                id: number;
                created: number;
            }[]) {
                if (!kept.has(r.id) && r.created > then.seq) {
                    this.db.prepare('DELETE FROM world_instance WHERE id = ?').run(r.id);
                }
            }
            this.snapshot(place, by, `back to version ${version}`);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        return null;
    }

    //  ---- kits (step 5c)

    //  Every kit of |owner|'s, real and drafted, by name
    kits(owner = 'hub'): Kit[] {
        return (this.db.prepare('SELECT * FROM world_kit WHERE owner = ? ORDER BY name, id').all(owner) as KitRow[]).map(kitOf);
    }

    kit(id: string): Kit | null {
        const n = kitIdOf(id);
        const row = null === n ? undefined : (this.db.prepare('SELECT * FROM world_kit WHERE id = ?').get(n) as KitRow | undefined);
        return row ? kitOf(row) : null;
    }

    addKit(name: string, data: KitData, draft: string | null, owner = 'hub'): Kit {
        const at = new Date(this.now()).toISOString();
        const row = this.db
            .prepare('INSERT INTO world_kit (owner, name, draft, data, made_at, changed_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
            .get(owner, name, draft, JSON.stringify(data), at, at) as { id: number };
        return this.kit(`k${row.id}`)!;
    }

    updateKit(id: string, fields: { name?: string; data?: KitData; draft?: string | null }): Kit {
        const was = this.kit(id);
        if (!was) {
            throw new HubError('not-found', `There's no kit ${id}.`);
        }
        this.db
            .prepare('UPDATE world_kit SET name = ?, draft = ?, data = ?, changed_at = ? WHERE id = ?')
            .run(
                fields.name ?? was.name,
                undefined === fields.draft ? was.draft : fields.draft,
                JSON.stringify(fields.data ?? was.data),
                new Date(this.now()).toISOString(),
                kitIdOf(id)
            );
        return this.kit(id)!;
    }

    removeKit(id: string): boolean {
        const n = kitIdOf(id);
        return null !== n && Number(this.db.prepare('DELETE FROM world_kit WHERE id = ?').run(n).changes) > 0;
    }

    //  A kit put back as it was (undo), under its own id
    restoreKit(k: Kit): void {
        this.db
            .prepare(
                'INSERT INTO world_kit (id, owner, name, draft, data, made_at, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
                    'ON CONFLICT (id) DO UPDATE SET name = excluded.name, draft = excluded.draft, data = excluded.data, changed_at = excluded.changed_at'
            )
            .run(kitIdOf(k.id), k.owner, k.name, k.draft, JSON.stringify(k.data), k.madeAt, k.changedAt);
    }

    //  Several changes kept as one version of each place they touched (a
    //  draft published): |fn| makes them; then one snapshot a place
    private quiet = false;
    private touched = new Set<string>();
    batch(by: string, note: string, fn: () => void): string[] {
        this.quiet = true;
        this.touched.clear();
        try {
            fn();
        } finally {
            this.quiet = false;
        }
        const places = [...this.touched];
        this.touched.clear();
        for (const p of places) {
            this.snapshot(p, by, note);
        }
        return places;
    }

    //  Keep a version of |place| as it is now (inside a transaction)
    snapshot(place: string, by: string, note: string): void {
        if (this.quiet) {
            this.touched.add(place);
            return;
        }
        const data = this.db.prepare('SELECT data FROM world_place WHERE id = ?').get(place) as { data: string } | undefined;
        const last = this.db.prepare('SELECT version, at, by, note FROM world_version WHERE place = ? ORDER BY version DESC LIMIT 1').get(place) as
            | { version: number; at: string; by: string; note: string }
            | undefined;
        const version = (last?.version ?? 0) + 1;
        //  a run of one person's edits is kept as one version (build_building.md
        //  §8.2): the run's newest takes the place of the one before, under a
        //  new number, so whoever watches the numbers sees a change
        if (last && folds(last.by, last.note) && folds(by, note) && last.by === by && this.now() - Date.parse(last.at) < FoldMs) {
            this.db.prepare('DELETE FROM world_version WHERE place = ? AND version = ?').run(place, last.version);
            note = foldNote(last.note);
        }
        this.db
            .prepare('INSERT INTO world_version (place, version, data, instances, at, by, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(place, version, data?.data ?? null, JSON.stringify(this.instances(place)), new Date(this.now()).toISOString(), by, note);
        this.db.prepare('DELETE FROM world_version WHERE place = ? AND version <= ?').run(place, version - KeepVersions);
    }
}

//  Boards' doors kept in the store (board_places.ts Doors): each an
//  instance `door:<name>` of type `board:<name>` in the hub place it opens
//  from. A door in a place the hub no longer has is in none (the entryway)
export function storeDoors(store: WorldStore, by = 'admin'): { get(bbs: string): string | null; set(bbs: string, place: string | null): void } {
    return {
        get: bbs => {
            const place = store.byKey(`door:${bbs}`)?.place ?? null;
            return place && store.hasPlace(place) ? place : null;
        },
        set: (bbs, place) => void store.ensure(`door:${bbs}`, `board:${bbs}`, place ?? store.entryId(), { kind: 'door' }, by),
    };
}
