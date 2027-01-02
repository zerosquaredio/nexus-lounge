//  One of a model's textures taken out (texture_cut.ts), in a worker thread of
//  its own (one_worker.ts)

import { parentPort, workerData } from 'node:worker_threads';
import { takeTexture, type TextureOrder } from './texture_cut.ts';

const job = workerData as { body: Uint8Array; order: TextureOrder; had: string[]; sheets: number[] };
takeTexture(job.body, job.order, job.had, job.sheets).then(
    taken => parentPort!.postMessage(taken),
    (e: unknown) => parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) })
);
