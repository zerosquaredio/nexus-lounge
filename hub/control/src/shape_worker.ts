//  One model's shape read (shapes.ts), in a worker thread of its own so the
//  hub's own work goes on meanwhile

import { parentPort, workerData } from 'node:worker_threads';
import { readShape } from './shapes.ts';

readShape(workerData as Uint8Array).then(
    shape => parentPort!.postMessage({ shape }),
    (e: unknown) => parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) })
);
