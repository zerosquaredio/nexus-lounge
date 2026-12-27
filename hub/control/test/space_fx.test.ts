//  High's effects (web/space_fx.js): what is cut out by its picture (twigs
//  on a flat card) is cut out of the glow and the corner shadows too.

import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShaderLib, Texture } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { cutNormals, Effects } from '../web/space_fx.js';

const map = new Texture();
const twigs = new MeshStandardMaterial({ map, alphaTest: 0.2 });
const bark = new MeshStandardMaterial({ map });
const of = () => Object.assign(Object.create(Effects.prototype), { glows: new WeakMap(), facings: new WeakMap(), black: new MeshBasicMaterial({ color: 0 }) });

test('a card with no glow is black only where it is drawn', () => {
    const fx = of();
    const cut = fx.glowOf(twigs);
    assert.deepEqual([cut.map, cut.alphaTest, cut.color.equals(new Color(0))], [map, 0.2, true]);
    assert.equal(fx.glowOf(bark), fx.black);
});

test('it faces as it does only where it is drawn, and its own material comes back', () => {
    const fx = of();
    const scene = new Group();
    const both = [bark, twigs];
    const [a, b, c] = [bark, twigs, both].map(m => new Mesh(undefined, m));
    scene.add(a, b, c);
    const swapped = fx.swap(scene, (m: any) => fx.facingOf(m));
    assert.equal(a.material, bark);
    assert.equal(b.material.allowOverride, false);
    assert.deepEqual(c.material, [bark, b.material]);
    assert.equal(swapped.length, 2);
    for (const [o, m] of swapped) {
        o.material = m;
    }
    assert.ok(b.material === twigs && c.material === both);
});

test("its shader still has the places the cut goes in three.js's", () => {
    const shader = { uniforms: {} as any, vertexShader: ShaderLib.normal.vertexShader, fragmentShader: ShaderLib.normal.fragmentShader };
    cutNormals(twigs).onBeforeCompile(shader);
    assert.match(shader.vertexShader, /varying vec2 vCut;[^]*vCut = /);
    assert.match(shader.fragmentShader, /varying vec2 vCut;[^]*discard/);
    assert.equal(shader.uniforms.cutBelow.value, 0.2);
});

test('what is cut out and thin has no corner shadows; what is solid keeps them', () => {
    const fx = of();
    const seen = (o: object) => fx.facingOf(new MeshStandardMaterial(o)).visible;
    assert.equal(seen({ map, alphaTest: 0.2, side: DoubleSide }), false);
    assert.equal(seen({ map, alphaTest: 0.2, userData: { thin: true } }), false);
    assert.equal(seen({ map, side: DoubleSide }), true);
    assert.equal(seen({ map, alphaTest: 0.2 }), true);
});
