//  An avatar's parts given colours (web/look_colours.js)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error: plain JS
import { colourParts, recolour } from '../web/look_colours.js';
// @ts-expect-error: plain JS
import { BufferGeometry, Group, Mesh, MeshStandardMaterial } from '../vendor/three/build/three.module.js';

describe('parts coloured', () => {
    it('on copies of its materials, those named and no others', () => {
        const [body, eyes] = ['Body', 'Eyes'].map(name => Object.assign(new MeshStandardMaterial(), { name }));
        const model = new Group();
        const [a, b, c] = [body, eyes, [eyes, body]].map(m => new Mesh(new BufferGeometry(), m));
        model.add(a, b, c);
        colourParts(model, { Body: '#ff0000', Eyes: 'javascript', toString: '#00ff00' });
        assert.notEqual(a.material, body);
        assert.equal(b.material, eyes);
        assert.deepEqual([c.material[0] === eyes, c.material[1] === a.material], [true, true]);
        assert.deepEqual([a, b, c].map(m => !!m.userData.ownMaterial), [true, false, true]);
        const shader = { uniforms: {} as Record<string, { value: { r: number } }>, fragmentShader: '#include <color_fragment>' };
        a.material.onBeforeCompile(shader);
        assert.equal(shader.uniforms.hubPart!.value.r, 1);
        assert.match(shader.fragmentShader, /hubPart \*/);
        assert.notEqual(a.material.customProgramCacheKey(), body.customProgramCacheKey());
        colourParts(model, undefined);
    });

    it('again and again as they are chosen, and back as made', () => {
        const body = Object.assign(new MeshStandardMaterial(), { name: 'Body' });
        const mesh = new Mesh(new BufferGeometry(), body);
        const model = new Group();
        model.add(mesh);
        recolour(model, { Body: '#ff0000' });
        const red = mesh.material;
        let gone = 0;
        red.addEventListener('dispose', () => gone++);
        recolour(model, { Body: '#0000ff' });
        const shader = { uniforms: {} as Record<string, { value: { r: number; b: number } }>, fragmentShader: '' };
        mesh.material.onBeforeCompile(shader);
        assert.deepEqual([shader.uniforms.hubPart!.value.r, shader.uniforms.hubPart!.value.b, gone], [0, 1, 1]);
        recolour(model, {});
        assert.equal(mesh.material, body);
    });
});
