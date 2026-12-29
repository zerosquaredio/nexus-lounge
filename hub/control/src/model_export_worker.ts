//  One model made ready to take away (model_export.ts), in a worker thread of
//  its own (one_worker.ts)

import { parentPort, workerData } from 'node:worker_threads';
import { exportModel, type ExportOrder } from './model_export.ts';

const job = workerData as { body: Uint8Array; order: ExportOrder };
exportModel(job.body, job.order).then(
    glb => parentPort!.postMessage({ glb }),
    (e: unknown) => parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) })
);
