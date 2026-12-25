import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a vendored browser module without types
import * as three from '../vendor/three/build/three.module.js';
// @ts-expect-error: a browser script, plain JavaScript without types
import { plainGlass } from '../web/model_load.js';

const { Group, Mesh, MeshPhysicalMaterial, Texture } = three as any;

test('real glass is drawn as plain see-through below High, and as made again at High', () => {
    const whole = new MeshPhysicalMaterial({ transmission: 0.8, opacity: 1 });
    const parts = new MeshPhysicalMaterial({ transmission: 1, transmissionMap: new Texture(), map: new Texture(), transparent: true });
    const unplaced = new MeshPhysicalMaterial({ transmission: 1, transmissionMap: new Texture() });
    const wall = new MeshPhysicalMaterial({ opacity: 1 });
    const root = new Group();
    root.add(...[whole, parts, unplaced, wall].map(m => new Mesh(undefined, m)));
    plainGlass(root, true);
    plainGlass(root, true);
    assert.equal(whole.transmission, 0);
    assert.ok(whole.transparent && Math.abs(whole.opacity - 0.4) < 1e-9);
    assert.equal(parts.transmission, 0);
    assert.equal(parts.opacity, 1, 'clear only where its picture says');
    const shader = { uniforms: {} as any, fragmentShader: '#include <common>\n#include <alphamap_fragment>' };
    parts.onBeforeCompile(shader);
    assert.equal(shader.uniforms.glassMap.value, parts.transmissionMap);
    assert.match(shader.fragmentShader, /diffuseColor\.a \*= 1\.0 - 0\.750/);
    assert.equal(unplaced.transmission, 1, 'left, with no picture to place it by');
    assert.ok(!wall.transparent && 1 === wall.opacity);
    plainGlass(root, false);
    assert.deepEqual([whole.transmission, whole.opacity, whole.transparent], [0.8, 1, false]);
    assert.equal(parts.transmission, 1);
    assert.ok(!Object.hasOwn(parts, 'onBeforeCompile'));
});
