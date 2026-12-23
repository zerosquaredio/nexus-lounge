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

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { CutFigures, CutTarget } from './cutdown.ts';
import { budgetForLevel, checkGlb, hubCopyBudget } from './gltf.ts';
import type { LevelBudgets, LookClass } from './levels.ts';

const WorkerFile = new URL('./cutdown_worker.ts', import.meta.url);

export interface FillConfig {
    enabled: boolean;
    seconds: number; //  the longest one copy may take
}

//  what came of a model, by its hash and the target; |at|, when it was
//  last wanted (ms)
//  |v|, the copier's version that made it (none: 1)
type Entry = { at: number; v?: number } & (
    | { sha256: string; figures: CutFigures } //  made, and kept
    | { fits: true } //  already within the level: none needed
    | { failed: string }
);

//  The copier's version: raised when it learns what it couldn't do before,
//  so what it failed at is tried again (2: avatars, H43, their bones folded
//  and their VRM parts kept; their plain copies made again too; 3: an
//  avatar's head keeps more of its triangles, so avatars are made again)
export const CopierVersion = 3;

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
export const cutInWorker: Cutter = (body, target, ms) =>
    new Promise(resolve => {
        let done = false;
        const finish = (m: Made): void => {
            if (!done) {
                done = true;
                clearTimeout(timer);
                void worker.terminate();
                resolve(m);
            }
        };
        const worker = new Worker(WorkerFile, {
            workerData: { body, target },
            env: {},
            execArgv: [],
            stdout: true,
            stderr: true,
            //  the pictures' pixels are the most it holds: a 4096 square
            //  is 64 MB unpacked
            resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 },
        });
        const timer = setTimeout(() => finish({ error: `took longer than ${Math.round(ms / 1000)} seconds` }), ms);
        worker.once('message', (m: { glb?: Uint8Array; figures?: CutFigures; error?: string }) => {
            if (m.glb && m.figures) {
                return finish({ glb: Buffer.from(m.glb), figures: m.figures });
            }
            finish(m.error ? { error: m.error } : { fits: true });
        });
        worker.once('error', e => finish({ error: e.message }));
        worker.once('exit', () => finish({ error: 'the worker ended' }));
    });

export class HubCuts {
    private readonly deps: HubCutsDeps;
    private readonly dir: string;
    private readonly index: Map<string, Entry>;
    private readonly queue: { key: string; source: string; target: CutTarget; read: () => Buffer | null }[] = [];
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
        writeFileSync(`${path}.tmp`, JSON.stringify(Object.fromEntries(this.index)));
        renameSync(`${path}.tmp`, path);
    }

    //  `3d-low`'s share for a look of class |cls|
    private target(cls: LookClass): CutTarget {
        const b = this.deps.budgets()['3d-low'];
        return { triangles: b[cls], textureSide: b.textureSide, drawCalls: budgetForLevel('3d-low', b.fileBytes).drawCalls };
    }

    private keyOf(source: string, target: CutTarget): string {
        return `${source}:3d-low:${target.triangles}:${target.textureSide}:${target.drawCalls}`;
    }

    //  The hub's lighter copy of the served model |source| (whose bytes
    //  |read| gives) for a look of class |cls|, if it's made; otherwise
    //  null, and asked for if it may be wanted
    low(source: string, cls: LookClass, read: () => Buffer | null): { url: string; sha256: string } | null {
        if (!this.deps.fill().enabled) {
            return null;
        }
        const target = this.target(cls);
        const key = this.keyOf(source, target);
        let e = this.index.get(key);
        //  made by an older copier: what it failed at, and an avatar's
        //  plain copy, made again
        if (e && (e.v ?? 1) < CopierVersion) {
            if ('failed' in e || ('sha256' in e && isVrm(read()))) {
                this.index.delete(key);
                e = undefined;
            } else {
                e.v = CopierVersion;
            }
        }
        if (e) {
            e.at = this.now();
            return 'sha256' in e && existsSync(join(this.dir, e.sha256)) ? { url: `/assets/${e.sha256}`, sha256: e.sha256 } : null;
        }
        if (!this.waiting.has(key) && this.queue.length < MaxQueued) {
            this.waiting.add(key);
            this.queue.push({ key, source, target, read });
            void this.next();
        }
        return null;
    }

    //  how it went for |source|, for the preview and the technical view
    state(source: string, cls: LookClass): 'made' | 'fits' | 'failed' | 'waiting' | null {
        const key = this.keyOf(source, this.target(cls));
        const e = this.index.get(key);
        return e ? ('sha256' in e ? 'made' : 'fits' in e ? 'fits' : 'failed') : this.waiting.has(key) ? 'waiting' : null;
    }

    //  Waits for the copies asked for so far (for tests and the CLI)
    async idle(): Promise<void> {
        while (this.running || this.queue.length > 0) {
            await new Promise(r => setTimeout(r, 10));
        }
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

    private async make(job: { key: string; source: string; target: CutTarget; read: () => Buffer | null }): Promise<void> {
        const body = job.read();
        if (!body) {
            return; //  gone meanwhile: asked again if wanted
        }
        const cut = this.deps.cut ?? cutInWorker;
        const started = Date.now();
        const made = await cut(body, job.target, this.deps.fill().seconds * 1000);
        let e: Entry;
        const at = this.now();
        const v = CopierVersion;
        if ('fits' in made) {
            e = { at, v, fits: true };
        } else if ('error' in made) {
            e = { at, v, failed: made.error };
        } else {
            try {
                const checked = checkGlb(made.glb, hubCopyBudget('3d-low', this.deps.budgets()['3d-low'].fileBytes));
                mkdirSync(this.dir, { recursive: true });
                const path = join(this.dir, checked.sha256);
                writeFileSync(`${path}.tmp`, checked.cleaned);
                renameSync(`${path}.tmp`, path);
                e = { at, v, sha256: checked.sha256, figures: made.figures };
            } catch (err) {
                e = { at, v, failed: `its copy didn't pass the check: ${(err as Error).message}` };
            }
        }
        this.index.set(job.key, e);
        this.writeIndex();
        const short = job.source.slice(0, 12);
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        if ('sha256' in e) {
            this.deps.log?.(`looks: made a 3d-low copy of ${short} in ${seconds} s (${e.figures.trianglesBefore} to ${e.figures.trianglesAfter} triangles, ${e.figures.drawCallsBefore} to ${e.figures.drawCallsAfter} draw calls, ${e.figures.textures} textures)`);
        } else if ('failed' in e) {
            this.deps.log?.(`looks: no 3d-low copy of ${short}: ${e.failed}`);
        }
    }

    //  A copy's file, to serve; null if it isn't one
    file(sha256: string): { path: string; type: string } | null {
        if (!/^[0-9a-f]{64}$/.test(sha256)) {
            return null;
        }
        for (const e of this.index.values()) {
            if ('sha256' in e && e.sha256 === sha256) {
                const path = join(this.dir, sha256);
                return existsSync(path) ? { path, type: 'model/gltf-binary' } : null;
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
            if (/^[0-9a-f]{64}$/.test(f) && !named.has(f)) {
                rmSync(join(this.dir, f), { force: true });
            }
        }
    }
}
