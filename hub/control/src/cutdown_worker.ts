//  One cut-down copy made (cutdown.ts), in a worker thread of its own so
//  the hub's own work goes on meanwhile; the hub ends the thread when it
//  takes longer than the admin allows (hub_cuts.ts)

import { parentPort, workerData } from 'node:worker_threads';
import { cutDown, type CutTarget } from './cutdown.ts';

const job = workerData as { body: Uint8Array; target: CutTarget };
cutDown(job.body, job.target).then(
    made => parentPort!.postMessage('fits' in made ? { fits: true } : { glb: made.glb, figures: made.figures }),
    (e: unknown) => parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) })
);
