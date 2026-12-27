//  Debug's look for a model (web/space_lines.js): lines, what's behind them
//  hidden, its own shapes and materials left as they were.

import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { Lines, seenOn, strengthOf, twiceOver } from '../web/space_lines.js';

const box = new BoxGeometry(1, 1, 1);
const wood = new MeshStandardMaterial();
const worn = (material: unknown, vrm?: object) => {
    const model = new Group();
    model.add(new Mesh(box, material));
    model.userData.vrm = vrm;
    return model;
};

test('a model is filled in the place\'s colour, then drawn as lines, its own shape and material left alone', () => {
    const lines = new Lines();
    let freed = 0;
    wood.addEventListener('dispose', () => freed++);
    const [a, b] = [worn(wood), worn(wood)];
    lines.draw(a, '#101018', '#e0e0e0', 'built');
    lines.draw(b, '#101018', '#e0e0e0', 'built');
    const [m, n] = [a.children[0], b.children[0]];
    assert.deepEqual(m.material.map((x: any) => x.wireframe), [false, true]);
    assert.equal(m.material[0].color.getHexString(), '101018');
    assert.ok(m.geometry !== box && m.geometry === n.geometry && m.geometry === twiceOver(box), 'one shape for all who share it');
    assert.ok(m.geometry.attributes.position === box.attributes.position);
    assert.equal(box.groups.length, 6);
    assert.equal(m.material[1], n.material[1]);
    assert.equal(freed, 0);
});

test('it can still be pointed at', () => {
    const model = worn(wood);
    new Lines().draw(model, '#101018', '#e0e0e0', 'built');
    model.updateMatrixWorld(true);
    const hits = new Raycaster(new Vector3(0.1, 0.2, 5), new Vector3(0, 0, -1)).intersectObject(model, true);
    assert.equal(hits[0].object, model.children[0]);
});

test('what is seen through hides nothing; what is not shown stays so', () => {
    const lines = new Lines();
    for (const m of [new MeshStandardMaterial({ transparent: true }), new MeshStandardMaterial({ alphaTest: 0.3 })]) {
        const model = worn(m);
        lines.draw(model, '#101018', '#e0e0e0', 'built');
        assert.equal(model.children[0].material.wireframe, true);
    }
    const hidden = new MeshStandardMaterial({ visible: false });
    const model = worn(hidden);
    lines.draw(model, '#101018', '#e0e0e0', 'built');
    assert.equal(model.children[0].material, hidden);
});

test("an avatar's materials, its own, are given back", () => {
    const own = new MeshStandardMaterial();
    let freed = 0;
    own.addEventListener('dispose', () => freed++);
    new Lines().draw(worn(own, {}), '#101018', '#e0e0e0', 'person');
    assert.equal(freed, 1);
    //  a deck's lit part's too, no longer its own to give back
    const lit = worn(own);
    lit.children[0].userData.ownMaterial = true;
    new Lines().draw(lit, '#101018', '#e0e0e0', 'built');
    assert.equal(freed, 2);
    assert.ok(!lit.children[0].userData.ownMaterial);
});

test('a shape drawn twice over goes with the one it is of', () => {
    const shape = new BoxGeometry(1, 1, 1);
    let gone = 0;
    twiceOver(shape).addEventListener('dispose', () => gone++);
    shape.dispose();
    assert.equal(gone, 1);
});

test('the more lines, the fainter, but never gone', () => {
    assert.equal(strengthOf('built', 500), 0.5);
    assert.ok(strengthOf('built', 40_000) < 0.5);
    assert.ok(strengthOf('person', 20_000) < strengthOf('built', 20_000));
    assert.equal(strengthOf('person', 1e7), 0.1);
});

test('lines are of a colour that shows on the place', () => {
    assert.equal(seenOn('#0c1210', '#40e0ff'), '#40e0ff');
    assert.equal(seenOn('#0c1210', '#1c1c1c'), '#c8d4e0');
    assert.equal(seenOn('#ffffff', '#e0e0e0'), '#303840');
});
