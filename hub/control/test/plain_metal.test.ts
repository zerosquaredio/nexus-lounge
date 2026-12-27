import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a vendored browser module without types
import * as three from '../vendor/three/build/three.module.js';
// @ts-expect-error: a browser script, plain JavaScript without types
import { plainGlass, plainMetal } from '../web/model_load.js';

const { Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk, Texture } = three as any;

test('metal is drawn as painted at Low, and as made again above it', () => {
    const metal = new MeshStandardMaterial({ metalness: 0.9 });
    const paint = new MeshStandardMaterial({ metalness: 0 });
    const sign = new MeshBasicMaterial();
    const glass = new MeshPhysicalMaterial({ metalness: 0.5, transmission: 1, transmissionMap: new Texture(), map: new Texture() });
    const root = new Group();
    root.add(...[metal, paint, sign, glass].map(m => new Mesh(undefined, m)));
    plainGlass(root, true);
    const glassShader = glass.onBeforeCompile;
    plainMetal(root, true);
    plainMetal(root, true);
    assert.deepEqual([metal.metalness, glass.metalness], [0, 0]);
    const shader = { fragmentShader: '#include <color_fragment>' };
    metal.onBeforeCompile(shader);
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= 3\.0 \/ \(1\.0 \+ 5\.0/);
    assert.ok(ShaderChunk.meshphysical_frag.includes('#include <color_fragment>'), 'three.js still has the place it goes');
    assert.equal(glass.onBeforeCompile, glassShader, "glass keeps its own shader");
    assert.ok(!Object.hasOwn(paint, 'onBeforeCompile') && !Object.hasOwn(sign, 'onBeforeCompile'));
    //  Medium: metal again, glass still plain
    plainMetal(root, false);
    assert.deepEqual([metal.metalness, glass.metalness], [0.9, 0.5]);
    assert.ok(!Object.hasOwn(metal, 'onBeforeCompile') && !Object.hasOwn(metal, 'customProgramCacheKey'));
    assert.equal(glass.onBeforeCompile, glassShader);
});
