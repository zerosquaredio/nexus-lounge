//  Models from outside checked in a thread of their own (gltf.ts checkGlb):
//  unpacking a file's pictures takes a while, and the hub's own thread has
//  everyone's moves to answer. One at a time, each within |ms|: past that
//  the thread is ended, and the file refused. The thread is kept for the
//  next one, and never holds the hub open.

import { Worker } from 'node:worker_threads';
import { HubError } from './errors.ts';
import { checkGlb, type CheckedModel, type ModelBudget } from './gltf.ts';

export type ModelCheck = (body: Buffer, budget: ModelBudget) => Promise<CheckedModel>;

//  on the caller's own thread: for the command line and tests
export const checkHere: ModelCheck = async (body, budget) => checkGlb(body, budget);

const WorkerFile = new URL('./model_check_worker.ts', import.meta.url);
const CheckMs = 20_000;
//  as it's told: what checkGlb gave, or its refusal
export type Told = { cleaned: Uint8Array; sha256: string; measured: CheckedModel['measured'] } | { code: string; message: string };

export class ModelChecks {
    private worker: Worker | null = null;
    private turn: Promise<unknown> = Promise.resolve();
    private readonly ms: number;
    private readonly file: URL;

    constructor(ms = CheckMs, file = WorkerFile) {
        this.ms = ms;
        this.file = file;
    }

    check: ModelCheck = (body, budget) => {
        const mine = this.turn.then(() => this.ask(body, budget));
        this.turn = mine.catch(() => {});
        return mine;
    };

    stop(): void {
        void this.worker?.terminate();
        this.worker = null;
    }

    private ask(body: Buffer, budget: ModelBudget): Promise<CheckedModel> {
        return new Promise((resolve, reject) => {
            const worker = (this.worker ??= new Worker(this.file, {
                env: {},
                execArgv: [],
                stdout: true,
                stderr: true,
                resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 },
            }));
            const done = (): void => {
                clearTimeout(timer);
                worker.off('message', heard);
                worker.off('error', failed);
                worker.off('exit', ended);
                worker.unref();
            };
            const lost = (why: string): void => {
                done();
                //  (an error after this one isn't the hub's to fall over)
                worker.on('error', () => {});
                void worker.terminate();
                if (this.worker === worker) {
                    this.worker = null;
                }
                reject(new HubError('bad_model', why));
            };
            const heard = (m: Told): void => {
                done();
                if ('code' in m) {
                    return reject(new HubError(m.code, m.message));
                }
                resolve({ ...m, cleaned: Buffer.from(m.cleaned.buffer, m.cleaned.byteOffset, m.cleaned.byteLength) });
            };
            const failed = (e: Error): void => lost(`It couldn't be checked: ${e.message}.`);
            const ended = (): void => lost("It couldn't be checked.");
            const timer = setTimeout(() => lost(`It took longer than ${this.ms / 1000} seconds to check.`), this.ms);
            worker.ref();
            worker.on('message', heard);
            worker.on('error', failed);
            worker.on('exit', ended);
            worker.postMessage({ body, budget });
        });
    }
}
