//  looks/tools/pose_rest.ts (2026-12-18): a model's rest pose changed in
//  the file itself, so its own clips play as they did.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Logger, NodeIO, type Document } from '@gltf-transform/core';
import { poseRest } from '../looks/tools/pose_rest.ts';
import { apply, blend, multiply } from '../src/cutdown_vrm.ts';
import { buildGlb, turn } from './glb.ts';

//  a body and one arm hanging 45° down (an A-pose), each bone a triangle's
//  worth of vertices bound where it stands; the forearm's vertices shared
//  half with the upper arm
function aPosed(): Buffer {
    const s = Math.SQRT1_2;
    const nodes = [
        { name: 'body', translation: [0, 1, 0] as [number, number, number], children: [1] },
        //  the upper arm turned so its child stands down and out
        { name: 'upper', translation: [0.2, 0.4, 0] as [number, number, number], rotation: turn([0, 0, 1], -45), children: [2] },
        { name: 'lower', translation: [0.3, 0, 0] as [number, number, number], children: [3] },
        { name: 'hand', translation: [0.25, 0, 0] as [number, number, number] },
    ];
    //  where each joint stands at rest, and its inverse bind
    const places: [number, number, number][] = [
        [0, 1, 0],
        [0.2, 1.4, 0],
        [0.2 + 0.3 * s, 1.4 - 0.3 * s, 0],
        [0.2 + 0.55 * s, 1.4 - 0.55 * s, 0],
    ];
    const turns = [0, -45, -45, -45];
    const ibm = places.flatMap((p, i) => {
        const c = Math.cos((-turns[i]! * Math.PI) / 180);
        const n = Math.sin((-turns[i]! * Math.PI) / 180);
        //  inverse of T(p) · Rz(turn)
        const r = [c, n, 0, 0, -n, c, 0, 0, 0, 0, 1, 0];
        const t = [-(r[0]! * p[0] + r[4]! * p[1]), -(r[1]! * p[0] + r[5]! * p[1]), -p[2]];
        return [...r, t[0]!, t[1]!, t[2]!, 1];
    });
    const positions: number[] = [];
    const joints: number[] = [];
    const weights: number[] = [];
    places.forEach((p, i) => {
        positions.push(p[0], p[1], p[2], p[0] + 0.05, p[1], p[2], p[0], p[1] + 0.05, p[2]);
        for (let v = 0; v < 3; v++) {
            joints.push(i, 2 === i ? 1 : 0, 0, 0);
            weights.push(2 === i ? 0.5 : 1, 2 === i ? 0.5 : 0, 0, 0);
        }
    });
    return buildGlb({
        meshes: [{ primitives: [{ positions, joints, weights, material: 0 }] }],
        materials: [{ colour: [1, 1, 1, 1] }],
        nodes: [...nodes, { name: 'skin', mesh: 0, skin: 0 }],
        skins: [{ joints: [0, 1, 2, 3], inverseBindMatrices: ibm }],
    });
}

async function read(glb: Uint8Array): Promise<Document> {
    return new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).readBinary(glb);
}

//  each vertex where the skin holds it in the scene, the bones as they stand
function skinned(doc: Document): number[][] {
    const out: number[][] = [];
    for (const node of doc.getRoot().listNodes()) {
        const skin = node.getSkin();
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            const pos = prim.getAttribute('POSITION')!;
            const js = prim.getAttribute('JOINTS_0')!;
            const ws = prim.getAttribute('WEIGHTS_0')!;
            const ms = skin!.listJoints().map((j, k) => multiply(j.getWorldMatrix(), skin!.getInverseBindMatrices()!.getElement(k, [])));
            for (let v = 0; v < pos.getCount(); v++) {
                const j = js.getElement(v, []);
                const w = ws.getElement(v, []);
                out.push(apply(blend(j.map(x => ms[x]!), w), pos.getElement(v, []), 1));
            }
        }
    }
    return out;
}

const near = (a: number[][], b: number[][]) => a.every((p, i) => Math.hypot(p[0]! - b[i]![0]!, p[1]! - b[i]![1]!, p[2]! - b[i]![2]!) < 1e-5);

test('turns the arm out along +x at rest, each vertex where that pose puts it', async () => {
    const made = await poseRest(aPosed(), [
        { bone: 'upper', axis: '+x', toward: 'lower' },
        { bone: 'lower', axis: '+x', toward: 'hand' },
    ]);
    assert.deepEqual(made.turned[0]!.was, [0.71, -0.71, 0]);
    const doc = await read(made.glb);
    const node = (n: string) => doc.getRoot().listNodes().find(x => x.getName() === n)!;
    const [hx, hy] = node('hand').getWorldTranslation();
    assert.ok(Math.abs(hy - 1.4) < 1e-6 && Math.abs(hx - 0.75) < 1e-6, 'the hand out level with the shoulder');
    //  as drawn at rest: the old model posed the same way
    const old = await read(aPosed());
    const oldNode = (n: string) => old.getRoot().listNodes().find(x => x.getName() === n)!;
    for (const n of ['upper', 'lower', 'hand']) {
        oldNode(n).setMatrix(node(n).getMatrix());
    }
    assert.ok(near(skinned(doc), skinned(old)));
});

test('a clip on the new rest moves every vertex where it did on the old', async () => {
    const made = await read((await poseRest(aPosed(), [{ bone: 'upper', axis: '+x', toward: 'lower' }])).glb);
    const old = await read(aPosed());
    //  a clip's keys are each bone's whole turn: the same on both
    for (const doc of [made, old]) {
        const node = (n: string) => doc.getRoot().listNodes().find(x => x.getName() === n)!;
        node('upper').setRotation(turn([1, 1, 0], 30));
        node('lower').setRotation(turn([0, 0, 1], 50));
    }
    assert.ok(near(skinned(made), skinned(old)));
});
