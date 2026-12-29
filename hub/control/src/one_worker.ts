//  One piece of work done in a worker thread of its own, so the hub's own work
//  goes on meanwhile: |file| given |data|, ended if it takes longer than |ms|
//  or more than |memoryMb|. What it posts first is the answer.

import { Worker } from 'node:worker_threads';

export const inOneWorker = <T>(file: URL, data: unknown, ms: number, memoryMb: number): Promise<T> =>
    new Promise((resolve, reject) => {
        const worker = new Worker(file, {
            workerData: data,
            env: {},
            //  none of the hub's own Node flags (an inspector, say)
            execArgv: [],
            stdout: true,
            stderr: true,
            resourceLimits: { maxOldGenerationSizeMb: memoryMb, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 },
        });
        const end = (fn: () => void): void => {
            clearTimeout(timer);
            void worker.terminate();
            fn();
        };
        const timer = setTimeout(() => end(() => reject(new Error(`took longer than ${Math.round(ms / 1000)} seconds`))), ms);
        worker.once('message', (m: T) => end(() => resolve(m)));
        worker.once('error', e => end(() => reject(e)));
        worker.once('exit', () => end(() => reject(new Error('the worker ended'))));
    });
