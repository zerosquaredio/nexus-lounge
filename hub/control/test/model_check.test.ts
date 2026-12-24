import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkGlb, FullBudget } from '../src/gltf.ts';
import { ModelChecks } from '../src/model_check.ts';
import { HubError } from '../src/errors.ts';
import { box, buildGlb } from './glb.ts';

const model = (n: number) => buildGlb({ meshes: [{ primitives: Array.from({ length: n }, () => box(0.1, 0.1, 0.1)) }], nodes: [{ mesh: 0 }] });

describe('models checked in a thread of their own', () => {
    const checks = new ModelChecks();
    after(() => checks.stop());

    it('gives what the checker gives, or its refusal, however many are asked at once', async () => {
        const [a, b, c] = await Promise.allSettled([checks.check(model(2), FullBudget), checks.check(model(300), FullBudget), checks.check(model(3), FullBudget)]);
        assert.deepEqual((a as PromiseFulfilledResult<unknown>).value, checkGlb(model(2), FullBudget));
        const why = (b as PromiseRejectedResult).reason as HubError;
        assert.ok(why instanceof HubError);
        assert.throws(() => checkGlb(model(300), FullBudget), (e: unknown) => (e as HubError).message === why.message && (e as HubError).code === why.code);
        assert.deepEqual((c as PromiseFulfilledResult<unknown>).value, checkGlb(model(3), FullBudget));
    });

    it('is ended when it takes too long or falls over, and the next one is checked', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'check-'));
        try {
            const file = join(dir, 'w.mjs');
            writeFileSync(
                file,
                `import { parentPort } from 'node:worker_threads';
parentPort.on('message', ({ body }) => { if (1 === body[0]) { for (;;) {} } if (2 === body[0]) { throw new Error('oh'); } if (3 === body[0]) { process.exit(1); } parentPort.postMessage({ cleaned: body, sha256: 'x', measured: {} }); });`
            );
            const some = new ModelChecks(1000, pathToFileURL(file));
            const ask = (n: number) => some.check(Buffer.from([n]), FullBudget);
            const got = await Promise.allSettled([ask(1), ask(0), ask(2), ask(0), ask(3), ask(0)]);
            assert.deepEqual(got.map(g => g.status), ['rejected', 'fulfilled', 'rejected', 'fulfilled', 'rejected', 'fulfilled']);
            assert.match(String((got[0] as PromiseRejectedResult).reason), /longer than 1 seconds/);
            some.stop();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
