import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { boxOfModel, modelSize } from '../src/model_bounds.ts';
// @ts-expect-error: plain JS
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
// @ts-expect-error: plain JS
import { Box3 } from '../vendor/three/build/three.module.js';

const starter = (path: string): Buffer => readFileSync(new URL(`../looks/${path}`, import.meta.url));

//  |glb| without its pictures, which there's nothing here to draw
function plain(glb: Buffer): ArrayBuffer {
    const length = glb.readUInt32LE(12);
    const j = JSON.parse(glb.toString('utf8', 20, 20 + length));
    delete j.images;
    delete j.textures;
    delete j.materials;
    for (const p of j.meshes.flatMap((m: { primitives: object[] }) => m.primitives)) {
        delete p.material;
    }
    const text = Buffer.from(JSON.stringify(j).padEnd(length));
    const out = Buffer.concat([glb.subarray(0, 20), text, glb.subarray(20 + length)]);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer;
}

//  a model's real size, from its meshes' bounds as its scene places them
describe("a model's size", () => {
    it('is read from the starter library as drawn', () => {
        const s = modelSize(starter('library/desk-1.glb'))!;
        assert.deepEqual([s.x, s.y, s.z].map(n => Math.round(n * 100) / 100), [0.73, 0.38, 0.39]);
        assert.equal(modelSize(Buffer.from('not a model')), null);
    });

    it('is what the views measure, with bones too', async () => {
        for (const f of ['library/desk-1.glb', 'figures/knight.glb', 'figures/female-a.glb']) {
            const glb = starter(f);
            const seen = new Box3().setFromObject((await new GLTFLoader().parseAsync(plain(glb), '')).scene);
            const box = boxOfModel(glb)!;
            for (const [i, k] of (['x', 'y', 'z'] as const).entries()) {
                assert.ok(Math.abs(box.lo[i]! - seen.min[k]) < 0.002 && Math.abs(box.hi[i]! - seen.max[k]) < 0.002, `${f} ${k}: ${box.lo[i]} to ${box.hi[i]}, seen ${seen.min[k]} to ${seen.max[k]}`);
            }
        }
    });
});
