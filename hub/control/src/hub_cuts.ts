//  The hub filling (build_asset_levels decision 10, step 6): its own
//  lighter copies of models made for `3d`, for the viewers whose Detail
//  asks for `3d-low` where the model's maker gave no `3d-low` of their own.
//
//  A copy is wanted the first time a look is given out without one; it's
//  made in the background, one at a time, in a worker thread
//  (cutdown_worker.ts) the hub ends when it takes longer than the admin's
//  limit (assets.levels.fill.seconds), and checked as the hub's own copy
//  before it's kept (gltf.ts hubCopyBudget). A model already within the
//  lower level's budget for what it is (levels.ts classOfSlot) gets none:
//  its own file serves every Detail. What happened to each is kept in the
//  folder's index, so nothing is made twice, nor tried again once failed,
//  until the budget changes; the copies aren't counted against any
//  board's quota, and go when their model does (prune).
//
//  Two copies of each: the `3d-low` one, and one for Medium (|mid|), the
//  model as made with its pictures compressed and at most 2048 a side, for
//  a file heavy enough to be worth it. Not for people's looks: compressed
//  pictures show first on a face. Each copy is also kept packed (gzip), as
//  it's sent: what a model weighs is mostly its shapes, which pack well.
//  A third, light but its parts not merged, only for a thing some of whose
//  parts are changed (building_parts.ts).
//  A heavy model itself is kept packed beside them (|packedModel|), for High.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { keepWhole } from './kept_files.ts';
import type { CutFigures, CutTarget } from './cutdown.ts';
import { budgetForLevel, checkGlb, FullBudget, hubCopyBudget, LightBudget } from './gltf.ts';
import type { LevelBudgets, LookClass } from './levels.ts';
import { inOneWorker } from './one_worker.ts';

const WorkerFile = new URL('./cutdown_worker.ts', import.meta.url);

export interface FillConfig {
    enabled: boolean;
    seconds: number; //  the longest one copy may take
}

//  what came of a model, by its hash and the target; |at|, when it was
//  last wanted (ms)
//  |v|, the copier's version that made it (none: 1)
type Entry = { at: number; v?: number } & (
    | { sha256: string; figures: CutFigures; bytes?: number } //  made, and kept; its bytes as sent (packed)
    | { fits: true } //  already within the level: none needed
    | { failed: string }
);

//  The copier's version: raised when it learns what it couldn't do before,
//  so what it failed at is tried again (2: avatars, H43, their bones folded
//  and their VRM parts kept; their plain copies made again too; 3: an
//  avatar's head keeps more of its triangles, so avatars are made again; 4: a
//  heavy file gets a copy though its triangles are few, so what fitted is
//  looked at again; 5: folded bones' skins are bound anew, so copies whose
//  bones were folded are made again, and only those; 6: a place of many small
//  pieces gets its copy, the smallest left out, so what failed is tried
//  again; 7: photos 4096 a side at full colour are read, and what failed is
//  tried again; 8: neon lettering keeps its outline, so objects with a part
//  that glows are made again; 9: a place's pictures have a larger allowance
//  and its painted edges are kept, so places are made again for Low; and
//  pictures that glow keep their letters, so objects and places with one are
//  made again)
export const CopierVersion = 9;

//  A file past this many bytes is heavy: a copy is made for its pictures alone
const HeavyBytes = 1024 * 1024;
//  and kept, where that's all it was made for, if it's sent in under this
//  share of the model's own bytes
const WorthIt = 0.8;
//  a model's own file is kept packed where that's under this share of it
const WorthPacking = 0.9;
//  A whole place at Low, in the hub's own copy: it is most of what's drawn
//  there, of the 300,000 triangles and 600 draw calls the view may take,
//  where a thing is one of many. (The Long Street at 30,000 lost letters
//  off its signs; at 80,000 its surfaces moved 3 cm, and walls came through
//  the shutters hung before them.)
const RoomTriangles = 120_000;
const RoomDrawCalls = 64;
//  and its pictures together: twice a thing's, as one place has dozens (the
//  Long Street 53, its shopfronts cut to an eighth and its dragon gate's
//  letters smeared, 2026-12-29). Packed for the graphics card they take a
//  byte a pixel at most, so less than a thing's may unpacked
const RoomTexturePixels = 2 * LightBudget.texturePixels;
//  and its file, before it's packed to be sent (to a third)
const RoomFileBytes = 16 * 1024 * 1024;
const RoomTextureBytes = 8 * 1024 * 1024;
//  Medium's pictures, a side
const MidSide = 2048;

type CopyLevel = '3d-low' | '3d-mid' | '3d-parts';
const zipped = promisify(gzip);

//  a copy as it's given out: |bytes|, what fetching it takes
export interface Copy {
    url: string;
    sha256: string;
    bytes?: number;
}

//  a model with VRM's parts (a glance at its JSON's start)
function isVrm(body: Buffer | null): boolean {
    return !!body && body.length > 20 && body.toString('utf8', 20, 20 + Math.min(body.readUInt32LE(12), body.length - 20)).includes('"VRMC_vrm"');
}

//  how long the copies of a model no longer seen are kept: a model is only
//  known to be served once it's wanted again after a restart
const KeepUnwantedMs = 7 * 24 * 60 * 60_000;

export type Made = { glb: Buffer; figures: CutFigures } | { fits: true } | { error: string };
export type Cutter = (body: Buffer, target: CutTarget, ms: number) => Promise<Made>;

export interface HubCutsDeps {
    fill: () => FillConfig;
    budgets: () => LevelBudgets;
    log?: (line: string) => void;
    //  the worker, by default; a test's stand-in
    cut?: Cutter;
    now?: () => number;
}

//  the most waiting at once; more are asked for again when next wanted
const MaxQueued = 200;

//  The worker: a copy, a model already within |target|, or why not
//  (the pictures' pixels are the most it holds: a 4096 square is 64 MB unpacked)
export const cutInWorker: Cutter = async (body, target, ms) => {
    try {
        const m = await inOneWorker<{ glb?: Uint8Array; figures?: CutFigures; error?: string }>(WorkerFile, { body, target }, ms, 1024);
        return m.glb && m.figures ? { glb: Buffer.from(m.glb), figures: m.figures } : m.error ? { error: m.error } : { fits: true };
    } catch (e) {
        return { error: (e as Error).message };
    }
};

interface Job {
    key: string;
    source: string;
    level: CopyLevel;
    target: CutTarget;
    read: () => Buffer | null;
}

export class HubCuts {
    private readonly deps: HubCutsDeps;
    private readonly dir: string;
    private readonly index: Map<string, Entry>;
    private readonly queue: Job[] = [];
    private readonly packing = new Set<string>();
    //  models looked at for packing since the hub started, and the last's work
    private readonly looked = new Set<string>();
    private packingModels: Promise<void> = Promise.resolve();
    //  copies seen on the disk lately: asked for with every look, whenever
    //  anyone moves, so not looked for there each time
    private there = new Set<string>();
    private thereSince = 0;
    private readonly waiting = new Set<string>();
    private running = false;

    constructor(deps: HubCutsDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
        this.index = new Map(Object.entries(this.readIndex()));
    }

    private now(): number {
        return this.deps.now?.() ?? Date.now();
    }

    private readIndex(): Record<string, Entry> {
        try {
            return JSON.parse(readFileSync(join(this.dir, 'index.json'), 'utf8')) as Record<string, Entry>;
        } catch {
            return {};
        }
    }

    private writeIndex(): void {
        mkdirSync(this.dir, { recursive: true });
        const path = join(this.dir, 'index.json');
        keepWhole(path, JSON.stringify(Object.fromEntries(this.index)));
    }

    //  |level|'s share for a look of class |cls|
    private target(level: CopyLevel, cls: LookClass): CutTarget {
        if ('3d-mid' === level) {
            return { triangles: FullBudget.triangles, textureSide: MidSide, drawCalls: FullBudget.drawCalls, bytes: HeavyBytes, bones: FullBudget.bones, texturePixels: FullBudget.texturePixels };
        }
        const b = this.deps.budgets()['3d-low'];
        if ('3d-parts' === level) {
            return { triangles: b[cls], textureSide: b.textureSide, drawCalls: FullBudget.drawCalls, bytes: HeavyBytes, keepParts: true };
        }
        return { triangles: 'room' === cls ? Math.max(b.room, RoomTriangles) : b[cls], textureSide: b.textureSide, drawCalls: 'room' === cls ? RoomDrawCalls : budgetForLevel('3d-low', b.fileBytes).drawCalls, bytes: HeavyBytes, ...('room' === cls ? { place: true, texturePixels: RoomTexturePixels } : {}) };
    }

    private keyOf(source: string, level: CopyLevel, target: CutTarget): string {
        //  (those with parts: made again since their materials are kept too)
        return `${source}:${level}:${target.triangles}:${target.textureSide}:${target.drawCalls}${target.keepParts ? ':2' : ''}`;
    }

    //  The hub's lighter copy of the served model |source| (whose bytes
    //  |read| gives) for a look of class |cls|, if it's made; otherwise
    //  null, and asked for if it may be wanted
    low(source: string, cls: LookClass, read: () => Buffer | null): Copy | null {
        return this.copy('3d-low', source, cls, read);
    }

    //  The same for Medium; none for a person's look
    mid(source: string, cls: LookClass, read: () => Buffer | null): Copy | null {
        return 'person' === cls ? null : this.copy('3d-mid', source, cls, read);
    }

    //  A light one of a model whose parts are changed, for every Detail but
    //  High: its parts not merged, as |low|'s are
    parts(source: string, cls: LookClass, read: () => Buffer | null): Copy | null {
        return this.copy('3d-parts', source, cls, read);
    }

    private copy(level: CopyLevel, source: string, cls: LookClass, read: () => Buffer | null): Copy | null {
        if (!this.deps.fill().enabled) {
            return null;
        }
        const target = this.target(level, cls);
        const key = this.keyOf(source, level, target);
        let e = this.index.get(key);
        //  made by an older copier: what it failed at or thought fitted,
        //  an avatar's plain copy, and one that glows (its glow's colour now
        //  said in the copy), made again
        if (e && (e.v ?? 1) < CopierVersion) {
            const v = e.v ?? 1;
            const folded = 'sha256' in e && (e.figures.bonesAfter ?? 0) < (e.figures.bonesBefore ?? 0);
            if ((v < 5 && folded) || 'failed' in e || (v < 4 && ('fits' in e || (v < 3 && isVrm(read())) || !!read()?.includes('"emissiveTexture"'))) || (v < 8 && 'sha256' in e && 'object' === cls && !!read()?.includes('"emissiveFactor"')) || ('sha256' in e && 'person' !== cls && (('3d-low' === level && 'room' === cls) || !!read()?.includes('"emissiveTexture"')))) {
                this.index.delete(key);
                e = undefined;
            } else {
                e.v = CopierVersion;
            }
        }
        if (e) {
            e.at = this.now();
            if (!('sha256' in e) || !this.isThere(e.sha256)) {
                return null;
            }
            if (undefined === e.bytes) {
                void this.pack(e);
            }
            return { url: `/assets/${e.sha256}`, sha256: e.sha256, ...(undefined !== e.bytes ? { bytes: e.bytes } : {}) };
        }
        if (!this.waiting.has(key) && this.queue.length < MaxQueued) {
            this.waiting.add(key);
            const job = { key, source, level, target, read };
            //  the light ones first: they're what a visitor sees first
            const at = '3d-mid' !== level ? this.queue.findIndex(j => '3d-mid' === j.level) : -1;
            this.queue.splice(at < 0 ? this.queue.length : at, 0, job);
            void this.next();
        }
        return null;
    }

    //  whether a copy is on the disk, looked for again after a minute
    private isThere(sha256: string): boolean {
        const now = this.now();
        if (now - this.thereSince >= 60_000 || now < this.thereSince) {
            this.there.clear();
            this.thereSince = now;
        }
        if (this.there.has(sha256)) {
            return true;
        }
        const is = existsSync(join(this.dir, sha256));
        if (is) {
            this.there.add(sha256);
        }
        return is;
    }

    //  A copy made before copies were packed: packed now
    private async pack(e: Entry & { sha256: string; bytes?: number }): Promise<void> {
        if (this.packing.has(e.sha256)) {
            return;
        }
        this.packing.add(e.sha256);
        try {
            const packed = await zipped(readFileSync(join(this.dir, e.sha256)), { level: 9 });
            this.keep(`${e.sha256}.gz`, packed);
            e.bytes = packed.length;
            this.writeIndex();
        } catch (err) {
            this.deps.log?.(`looks: a copy couldn't be packed: ${(err as Error).message}`);
        } finally {
            this.packing.delete(e.sha256);
        }
    }

    //  The served model |sha256| (its file at |path|) packed, to send in its
    //  place; null while it isn't, or where that would save little. Packed
    //  when first asked for, one at a time
    packedModel(sha256: string, path: string): string | null {
        const to = join(this.dir, `${sha256}.whole.gz`);
        if (this.isThere(`${sha256}.whole.gz`)) {
            return to;
        }
        if (this.deps.fill().enabled && !this.looked.has(sha256)) {
            this.looked.add(sha256);
            this.packingModels = this.packingModels.then(async () => {
                try {
                    if (statSync(path).size <= HeavyBytes) {
                        return;
                    }
                    const body = await readFile(path);
                    const packed = await zipped(body, { level: 9 });
                    if (packed.length < body.length * WorthPacking) {
                        this.keep(`${sha256}.whole.gz`, packed);
                        this.there.add(`${sha256}.whole.gz`);
                    }
                } catch (err) {
                    this.deps.log?.(`looks: a model couldn't be packed: ${(err as Error).message}`);
                }
            });
        }
        return null;
    }

    private keep(name: string, body: Buffer): void {
        mkdirSync(this.dir, { recursive: true });
        const path = join(this.dir, name);
        keepWhole(path, body);
    }

    //  how it went for |source|, for the preview and the technical view
    state(source: string, cls: LookClass): 'made' | 'fits' | 'failed' | 'waiting' | null {
        const key = this.keyOf(source, '3d-low', this.target('3d-low', cls));
        const e = this.index.get(key);
        return e ? ('sha256' in e ? 'made' : 'fits' in e ? 'fits' : 'failed') : this.waiting.has(key) ? 'waiting' : null;
    }

    //  Waits for the copies asked for so far (for tests and the CLI)
    async idle(): Promise<void> {
        while (this.running || this.queue.length > 0) {
            await new Promise(r => setTimeout(r, 10));
        }
        await this.packingModels;
    }

    private async next(): Promise<void> {
        if (this.running) {
            return;
        }
        this.running = true;
        try {
            for (let job = this.queue.shift(); job; job = this.queue.shift()) {
                await this.make(job);
                this.waiting.delete(job.key);
            }
        } finally {
            this.running = false;
        }
    }

    private async make(job: Job): Promise<void> {
        const body = job.read();
        if (!body) {
            return; //  gone meanwhile: asked again if wanted
        }
        const cut = this.deps.cut ?? cutInWorker;
        const started = Date.now();
        //  (Medium's larger pictures take about three times as long, and a
        //  place's many: 88 s of 120 on the owner's server for half as many)
        const mid = '3d-mid' === job.level;
        const made = await cut(body, job.target, this.deps.fill().seconds * (mid || job.target.place ? 3000 : 1000));
        let e: Entry;
        const at = this.now();
        const v = CopierVersion;
        if ('fits' in made) {
            e = { at, v, fits: true };
        } else if ('error' in made) {
            e = { at, v, failed: made.error };
        } else {
            try {
                const as = mid ? '3d' : '3d-low';
                const checked = checkGlb(made.glb, { ...hubCopyBudget(as, Math.max(this.deps.budgets()[as].fileBytes, job.target.place ? RoomFileBytes : 0)), ...(job.target.drawCalls ? { drawCalls: job.target.drawCalls } : {}), ...(RoomTriangles === job.target.triangles ? { triangles: RoomTriangles } : {}), ...(job.target.place ? { texturePixels: RoomTexturePixels, textureBytes: RoomTextureBytes } : {}) });
                const packed = await zipped(checked.cleaned, { level: 9 });
                if (body.length > HeavyBytes && made.figures.trianglesAfter >= made.figures.trianglesBefore && packed.length > body.length * WorthIt) {
                    e = { at, v, fits: true };
                } else {
                    this.keep(checked.sha256, checked.cleaned);
                    this.keep(`${checked.sha256}.gz`, packed);
                    e = { at, v, sha256: checked.sha256, figures: made.figures, bytes: packed.length };
                }
            } catch (err) {
                e = { at, v, failed: `its copy didn't pass the check: ${(err as Error).message}` };
            }
        }
        this.index.set(job.key, e);
        this.writeIndex();
        const short = job.source.slice(0, 12);
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        if ('sha256' in e) {
            this.deps.log?.(`looks: made a ${job.level} copy of ${short} in ${seconds} s (${e.figures.trianglesBefore} to ${e.figures.trianglesAfter} triangles, ${e.figures.drawCallsBefore} to ${e.figures.drawCallsAfter} draw calls, ${e.figures.textures} textures)`);
        } else if ('failed' in e) {
            this.deps.log?.(`looks: no ${job.level} copy of ${short}: ${e.failed}`);
        }
    }

    //  A copy's file, to serve, and the same packed (gzip) where it is;
    //  null if it isn't one
    file(sha256: string): { path: string; type: string; packed?: string } | null {
        if (!/^[0-9a-f]{64}$/.test(sha256)) {
            return null;
        }
        for (const e of this.index.values()) {
            if ('sha256' in e && e.sha256 === sha256) {
                const path = join(this.dir, sha256);
                return existsSync(path) ? { path, type: 'model/gltf-binary', ...(undefined !== e.bytes && existsSync(`${path}.gz`) ? { packed: `${path}.gz` } : {}) } : null;
            }
        }
        return null;
    }

    //  What's kept for models no longer served (|live| says which are, of
    //  those seen since the hub started) and not wanted for a while, let
    //  go; and files the index doesn't name
    prune(live: (sha256: string) => boolean): void {
        const now = this.now();
        for (const [key, e] of [...this.index]) {
            if (!live(key.slice(0, key.indexOf(':'))) && now - (e.at ?? 0) > KeepUnwantedMs) {
                this.index.delete(key);
            }
        }
        if (this.index.size > 0 || existsSync(join(this.dir, 'index.json'))) {
            this.writeIndex(); //  with the times each was last wanted
        }
        const named = new Set([...this.index.values()].flatMap(e => ('sha256' in e ? [e.sha256] : [])));
        let kept: string[] = [];
        try {
            kept = readdirSync(this.dir);
        } catch {
            return;
        }
        for (const f of kept) {
            if (/^[0-9a-f]{64}(\.gz)?$/.test(f) && !named.has(f.slice(0, 64))) {
                rmSync(join(this.dir, f), { force: true });
                this.there.delete(f);
            }
            //  a model's own, packed: gone with it
            if (/^[0-9a-f]{64}\.whole\.gz$/.test(f) && !live(f.slice(0, 64)) && now - statSync(join(this.dir, f)).mtimeMs > KeepUnwantedMs) {
                rmSync(join(this.dir, f), { force: true });
                this.there.delete(f);
                this.looked.delete(f.slice(0, 64));
            }
        }
    }
}
