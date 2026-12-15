import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { modelSize } from '../src/model_bounds.ts';

//  a model's real size, from its meshes' bounds as its scene places them
describe("a model's size", () => {
    it('is read from the starter library as drawn', () => {
        const s = modelSize(readFileSync(new URL('../looks/library/desk-1.glb', import.meta.url)))!;
        assert.deepEqual([s.x, s.y, s.z].map(n => Math.round(n * 100) / 100), [0.73, 0.38, 0.39]);
        assert.equal(modelSize(Buffer.from('not a model')), null);
    });
});
