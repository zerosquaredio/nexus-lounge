//  The models' textures people have painted with (build_textures.md, step B):
//  each taken out of its model's full file (texture_cut.ts) the first time
//  someone points the eyedropper at it, in a worker, one at a time, and its
//  pictures kept in a folder of their own, by their hashes. They go when their
//  model does, or, past the folder's limit, the longest unwanted first: one
//  that's wanted again is taken out again.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { keepWhole } from './kept_files.ts';
import { inOneWorker } from './one_worker.ts';
import { type NoTexture, type Patch, type PictureOf, type TakenTexture, textureId, type TextureOrder } from './texture_cut.ts';

//  the longest one may take, and the most asked for at once
const WorkMs = 60_000;
const MostWaiting = 6;
const MaxBytes = 512 * 1024 * 1024;
//  the taker's version: raised when it learns more, and all are taken again
const TakerVersion = 1;

//  a model's texture as it's kept: its pictures by what they're of and how
//  many pixels a side
export interface KeptTexture {
    metres: [number, number];
    colour: string;
    finish: { metal: number; rough: number };
    pictures: Partial<Record<PictureOf, Record<string, string>>>;
}
type Entry = { at: number; v: number; bytes: number } & (KeptTexture | { no: NoTexture['no'] });
export type Asked = { m: number; patch?: Patch; texture: KeptTexture } | { no: NoTexture['no'] | 'busy' | 'failed' };

type Taker = (body: Buffer, order: TextureOrder, had: string[], sheets: number[]) => Promise<TakenTexture | { had: string } | NoTexture | { error: string }>;
const inWorker: Taker = (body, order, had, sheets) => inOneWorker(new URL('./texture_cut_worker.ts', import.meta.url), { body, order, had, sheets }, WorkMs, 1024);

export interface TextureCutsDeps {
    log?: (line: string) => void;
    now?: () => number;
    //  the worker, by default; a test's stand-in
    take?: Taker;
    maxBytes?: number;
}

export class TextureCuts {
    private readonly index: Map<string, Entry>;
    private readonly deps: TextureCutsDeps;
    private readonly dir: string;
    private last: Promise<unknown> = Promise.resolve();
    private waiting = 0;

    constructor(deps: TextureCutsDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
        let had: Record<string, Entry> = {};
        try {
            had = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as Record<string, Entry>;
        } catch {
            //  none yet
        }
        this.index = new Map(Object.entries(had).filter(([, e]) => TakerVersion === e.v));
    }

    private now(): number {
        return this.deps.now?.() ?? Date.now();
    }

    private write(): void {
        mkdirSync(this.dir, { recursive: true });
        keepWhole(join(this.dir, 'index.json'), JSON.stringify(Object.fromEntries(this.index)));
    }

    //  The texture of the material |m| of the model |of|, or a |patch| of it, if
    //  it's been taken
    get(of: string, m: number, patch?: Patch): KeptTexture | null {
        const e = this.index.get(`${of}:${textureId(m, patch)}`);
        if (!e || 'no' in e) {
            return null;
        }
        e.at = this.now();
        return e;
    }

    //  What |order| points at in the model |of| (whose bytes |read| gives)
    async ask(of: string, order: TextureOrder, read: () => Buffer | null): Promise<Asked> {
        const known = undefined !== order.m ? this.index.get(`${of}:${order.m}`) : undefined;
        //  (a sheet, pointed at: a patch of it, which depends on where)
        if (known && !('no' in known && 'sheet' === known.no && order.at)) {
            return 'no' in known ? { no: known.no } : { m: order.m!, texture: this.get(of, order.m!)! };
        }
        if (this.waiting >= MostWaiting) {
            return { no: 'busy' };
        }
        this.waiting++;
        const mine = this.last.then(() => this.take(of, order, read));
        this.last = mine.catch(() => null);
        try {
            return await mine;
        } catch (e) {
            this.deps.log?.(`textures: none taken of ${of.slice(0, 12)}: ${(e as Error).message}`);
            return { no: 'failed' };
        } finally {
            this.waiting--;
        }
    }

    private async take(of: string, order: TextureOrder, read: () => Buffer | null): Promise<Asked> {
        const body = read();
        if (!body) {
            return { no: 'nothing' };
        }
        const started = this.now();
        const mine = [...this.index].filter(([k]) => k.startsWith(`${of}:`)).map(([k, e]) => ({ id: k.slice(of.length + 1), no: 'no' in e ? e.no : null }));
        const got = await (this.deps.take ?? inWorker)(body, order, mine.filter(x => 'sheet' !== x.no).map(x => x.id), mine.filter(x => 'sheet' === x.no).map(x => Number(x.id)));
        if ('error' in got) {
            throw new Error(got.error);
        }
        const at = this.now();
        if ('had' in got) {
            const e = this.index.get(`${of}:${got.had}`)!;
            const [m, at] = got.had.split(':') as [string, string?];
            return 'no' in e ? { no: e.no } : { m: Number(m), ...(at ? { patch: at.split(',').map(Number) as Patch } : {}), texture: e };
        }
        if ('no' in got) {
            //  (too small a piece there: it may not be elsewhere)
            if (undefined !== got.m && 'small' !== got.no) {
                this.index.set(`${of}:${got.m}`, { at, v: TakerVersion, bytes: 0, no: got.no });
                this.write();
            }
            return { no: got.no };
        }
        mkdirSync(this.dir, { recursive: true });
        const pictures: KeptTexture['pictures'] = {};
        let bytes = 0;
        for (const p of got.pictures) {
            const body = Buffer.from(p.body);
            const sha256 = createHash('sha256').update(body).digest('hex');
            keepWhole(join(this.dir, sha256), body);
            (pictures[p.of] ??= {})[p.side] = sha256;
            bytes += body.length;
        }
        const e: Entry & KeptTexture = { at, v: TakerVersion, bytes, metres: got.metres, colour: got.colour, finish: got.finish, pictures };
        this.index.set(`${of}:${textureId(got.m, got.patch)}`, e);
        if (got.patch) {
            this.index.set(`${of}:${got.m}`, { at, v: TakerVersion, bytes: 0, no: 'sheet' });
        }
        this.fit();
        this.write();
        this.deps.log?.(`textures: took ${got.patch ? `a patch (${got.patch.join(', ')}) of ` : ''}material ${got.m} of ${of.slice(0, 12)} in ${((at - started) / 1000).toFixed(1)} s (${got.pictures.length} pictures, ${Math.round(bytes / 1024)} KB)`);
        return { m: got.m, ...(got.patch ? { patch: got.patch } : {}), texture: e };
    }

    //  Within the limit: the longest unwanted let go, but never the newest
    private fit(): void {
        let all = [...this.index.values()].reduce((n, e) => n + e.bytes, 0);
        const old = [...this.index].filter(([, e]) => e.bytes).sort(([, a], [, b]) => a.at - b.at).slice(0, -1);
        for (const [key, e] of old) {
            if (all <= (this.deps.maxBytes ?? MaxBytes)) {
                break;
            }
            this.index.delete(key);
            all -= e.bytes;
        }
        this.sweep();
    }

    private named(): Set<string> {
        return new Set([...this.index.values()].flatMap(e => ('no' in e ? [] : Object.values(e.pictures).flatMap(p => Object.values(p)))));
    }

    //  The files nothing kept names, let go
    private sweep(): void {
        const named = this.named();
        for (const f of existsSync(this.dir) ? readdirSync(this.dir) : []) {
            if (/^[0-9a-f]{64}$/.test(f) && !named.has(f)) {
                rmSync(join(this.dir, f), { force: true });
            }
        }
    }

    //  Those of models the hub has no more, let go
    prune(live: (sha256: string) => boolean): void {
        for (const key of [...this.index.keys()]) {
            if (!live(key.slice(0, key.indexOf(':')))) {
                this.index.delete(key);
            }
        }
        if (this.index.size || existsSync(join(this.dir, 'index.json'))) {
            this.write();
            this.sweep();
        }
    }

    //  A picture's file, to serve, and the model it's of; null if it isn't one
    file(sha256: string): { path: string; type: string; of: string } | null {
        if (!/^[0-9a-f]{64}$/.test(sha256)) {
            return null;
        }
        for (const [key, e] of this.index) {
            if (!('no' in e) && Object.values(e.pictures).some(p => Object.values(p).includes(sha256))) {
                const path = join(this.dir, sha256);
                return existsSync(path) ? { path, type: 'image/jpeg', of: key.slice(0, key.indexOf(':')) } : null;
            }
        }
        return null;
    }
}
