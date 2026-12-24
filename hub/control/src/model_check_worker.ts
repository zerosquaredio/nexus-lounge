//  The thread models are checked in (model_check.ts)

import { parentPort } from 'node:worker_threads';
import { HubError } from './errors.ts';
import { checkGlb, type ModelBudget } from './gltf.ts';
import type { Told } from './model_check.ts';

parentPort!.on('message', ({ body, budget }: { body: Uint8Array; budget: ModelBudget }) => {
    let told: Told;
    try {
        told = checkGlb(Buffer.from(body.buffer, body.byteOffset, body.byteLength), budget);
    } catch (e) {
        told = { code: e instanceof HubError ? e.code : 'bad_model', message: (e as Error).message };
    }
    parentPort!.postMessage(told);
});
