//  Where an arcade terminal's wire leaves it (web/space_wires.js).

import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { backCorner } from '../web/space_wires.js';

test('from the corner of its back and its top, not a front that stands higher', () => {
    const cabinet = new Group();
    const part = (depth: number, height: number, z: number) => {
        const m = new Mesh(new BoxGeometry(0.6, height, depth), new MeshBasicMaterial());
        m.position.set(0, height / 2, z);
        cabinet.add(m);
    };
    //  its back at z -0.3, 1.7 m high; its sign in front, to 1.9 m
    part(0.6, 1.7, 0);
    part(0.1, 1.9, 0.35);
    cabinet.position.set(4, 1, 5);
    cabinet.rotation.y = Math.PI / 2;
    const c = backCorner(cabinet, cabinet.position, new Vector3(-1, 0, 0));
    assert.ok(Math.abs(c.out - 0.3) < 1e-6 && Math.abs(c.up - 1.7) < 1e-6, JSON.stringify(c));
    assert.deepEqual(backCorner(new Group(), new Vector3(), new Vector3(0, 0, 1)), { out: 0, up: 0 });
});
