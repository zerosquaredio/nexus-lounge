//  The shape of a model as a thrown thing meets it (build_places_physics.md):
//  its triangles alone, all in one, cut down to a few thousand, stood on the
//  floor in the middle as the views stand it. Read once per file (a file is
//  known by its hash) in a worker (shape_worker.ts), one at a time, and kept
//  in memory; till it's there, whatever asked makes do with a box.

import { Worker } from 'node:worker_threads';
import { Logger, NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

export interface ModelShape {
    //  x, y, z of each corner, the model's own units, y from its foot
    verts: Float32Array;
    //  three corners a triangle
    tris: Uint32Array;
    size: { x: number; y: number; z: number };
}

export const ShapeTriangles = 2000;
//  the most kept of one the simplifier can't bring within that
const MostTriangles = 12_000;
//  how far a simplified face may stray, as a share of the model's size
const Stray = 0.03;
const MostShapes = 300;
const WorkerMs = 30_000;

//  The shape of the model |glb|; null for one with none (or moved by bones,
//  whose standing shape its file doesn't say)
export async function readShape(glb: Uint8Array, target = ShapeTriangles): Promise<ModelShape | null> {
    const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
    const root = (await io.readBinary(glb)).getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    if (!scene) {
        return null;
    }
    const verts: number[] = [];
    const tris: number[] = [];
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    let boned = false;
    const add = (prim: Primitive, m: ArrayLike<number>) => {
        const at = prim.getAttribute('POSITION');
        if (!at || 4 !== prim.getMode()) {
            return;
        }
        //  corners at one spot are one: faces meet, and simplify together
        const same = new Map<string, number>();
        const to = new Uint32Array(at.getCount());
        const p = [0, 0, 0];
        for (let i = 0; i < to.length; i++) {
            at.getElement(i, p);
            const w = [0, 1, 2].map(k => m[k]! * p[0]! + m[4 + k]! * p[1]! + m[8 + k]! * p[2]! + m[12 + k]!);
            const key = w.map(v => v.toFixed(4)).join();
            let n = same.get(key);
            if (undefined === n) {
                n = verts.length / 3;
                same.set(key, n);
                for (let k = 0; k < 3; k++) {
                    verts.push(w[k]!);
                    lo[k] = Math.min(lo[k]!, w[k]!);
                    hi[k] = Math.max(hi[k]!, w[k]!);
                }
            }
            to[i] = n;
        }
        const index = prim.getIndices();
        const count = index ? index.getCount() : to.length;
        for (let i = 0; i + 2 < count; i += 3) {
            const t = [0, 1, 2].map(k => to[index ? index.getScalar(i + k) : i + k]!);
            if (t[0] !== t[1] && t[1] !== t[2] && t[2] !== t[0]) {
                tris.push(...t);
            }
        }
    };
    scene.traverse(node => {
        boned ||= !!node.getSkin();
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            add(prim, node.getWorldMatrix());
        }
    });
    if (boned || !tris.length || !verts.every(Number.isFinite)) {
        return null;
    }
    const at = new Float32Array(verts);
    for (let i = 0; i < at.length; i += 3) {
        at[i]! -= (lo[0]! + hi[0]!) / 2;
        at[i + 1]! -= lo[1]!;
        at[i + 2]! -= (lo[2]! + hi[2]!) / 2;
    }
    let kept: Uint32Array = new Uint32Array(tris);
    if (kept.length / 3 > target) {
        await MeshoptSimplifier.ready;
        kept = MeshoptSimplifier.simplify(kept, at, 3, target * 3, Stray)[0];
        if (kept.length / 3 > target) {
            //  many small pieces, none simple by itself: by its outline
            const rough = MeshoptSimplifier.simplifySloppy(kept, at, 3, null, target * 3, Stray)[0];
            kept = rough.length ? rough : kept;
        }
        if (kept.length / 3 > MostTriangles) {
            return null;
        }
    }
    //  only the corners still used
    const now = new Map<number, number>();
    const used: number[] = [];
    const index = kept.map(i => {
        let n = now.get(i);
        if (undefined === n) {
            n = now.size;
            now.set(i, n);
            used.push(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!);
        }
        return n;
    });
    return { verts: new Float32Array(used), tris: index, size: { x: hi[0]! - lo[0]!, y: hi[1]! - lo[1]!, z: hi[2]! - lo[2]! } };
}

export type ShapeReader = (glb: Buffer) => Promise<ModelShape | null>;

export const shapeInWorker: ShapeReader = glb =>
    new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./shape_worker.ts', import.meta.url), {
            workerData: glb,
            env: {},
            execArgv: [],
            stdout: true,
            stderr: true,
            resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 },
        });
        const end = (fn: () => void) => {
            clearTimeout(timer);
            void worker.terminate();
            fn();
        };
        const timer = setTimeout(() => end(() => reject(new Error('took too long'))), WorkerMs);
        worker.once('message', (m: { shape?: ModelShape | null; error?: string }) => end(() => (m.error ? reject(new Error(m.error)) : resolve(m.shape ?? null))));
        worker.once('error', e => end(() => reject(e)));
        worker.once('exit', () => end(() => reject(new Error('the worker ended'))));
    });

export class ModelShapes {
    private readonly known = new Map<string, ModelShape | null>();
    private readonly waiting = new Set<string>();
    private going: Promise<void> | null = null;
    private readonly read: (sha256: string) => Buffer | null;
    private readonly reader: ShapeReader;
    private readonly log: (line: string) => void;

    constructor(read: (sha256: string) => Buffer | null, log: (line: string) => void = () => {}, reader: ShapeReader = shapeInWorker) {
        this.read = read;
        this.log = log;
        this.reader = reader;
    }

    //  The shape of the file |sha256|, if it has been read; null too for one
    //  that has none
    get(sha256: string): ModelShape | null {
        return this.known.get(sha256) ?? null;
    }

    //  Have these read, those not yet known; done when all are
    want(files: Iterable<string>): Promise<void> {
        for (const f of files) {
            if (!this.known.has(f)) {
                this.waiting.add(f);
            }
        }
        return (this.going ??= this.work().finally(() => (this.going = null)));
    }

    private async work(): Promise<void> {
        for (const f of this.waiting) {
            let shape: ModelShape | null = null;
            try {
                const body = this.read(f);
                shape = body && (await this.reader(body));
            } catch (e) {
                this.log(`shapes: ${f.slice(0, 12)}: ${(e as Error).message}`);
            }
            this.waiting.delete(f);
            if (this.known.size >= MostShapes) {
                this.known.delete(this.known.keys().next().value!);
            }
            this.known.set(f, shape);
        }
    }
}
