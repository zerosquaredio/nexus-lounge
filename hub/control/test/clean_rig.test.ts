//  looks/tools/clean_rig.ts (2026-12-18): a rig cut to the bones that move
//  its mesh, each left hung where a humanoid wants it, nothing moved.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Logger, NodeIO, type Document } from '@gltf-transform/core';
import { cleanRig } from '../looks/tools/clean_rig.ts';
import { apply, blend, multiply } from '../src/cutdown_vrm.ts';
import { buildGlb, turn } from './glb.ts';

//  Blender's way: the bones that move the mesh (DEF-) hung from controls
//  that move nothing. root > ctrl > DEF-body; root > ctrlArm > DEF-arm >
//  DEF-arm2. Each moving bone a triangle's worth of vertices; |posed|, the
//  arm saved turned up 90° though bound level.
function blenderRig(posed = false, clip = false, partScale = 1): Buffer {
    const nodes = [
        { name: 'root', children: [1, 3] },
        { name: 'ctrl', children: [2] },
        { name: 'DEF-body', translation: [0, 1, 0] as [number, number, number] },
        { name: 'ctrlArm', translation: [0, 1.4, 0] as [number, number, number], children: [4] },
        { name: 'DEF-arm', translation: [0.2, 0, 0] as [number, number, number], children: [5], ...(posed ? { rotation: turn([0, 0, 1], 90) } : {}) },
        { name: 'DEF-arm2', translation: [0.3, 0, 0] as [number, number, number] },
    ];
    //  bound level: each joint's inverse bind its place, negated
    const places: [number, number, number][] = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
        [0, 1.4, 0],
        [0.2, 1.4, 0],
        [0.5, 1.4, 0],
    ];
    const ibm = places.flatMap(p => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1]);
    const positions: number[] = [];
    const joints: number[] = [];
    const weights: number[] = [];
    for (const i of [2, 4, 5]) {
        const p = places[i]!;
        positions.push(p[0], p[1], p[2], p[0] + 0.05, p[1], p[2], p[0], p[1] + 0.05, p[2]);
        for (let v = 0; v < 3; v++) {
            joints.push(i, 0, 0, 0);
            weights.push(1, 0, 0, 0);
        }
    }
    return buildGlb({
        meshes: [{ primitives: [{ positions, joints, weights, material: 0 }] }],
        materials: [{ colour: [1, 1, 1, 1] }],
        nodes: [...nodes, { name: 'skin', mesh: 0, skin: 0, ...(1 !== partScale ? { scale: [partScale, partScale, partScale] as [number, number, number] } : {}) }],
        skins: [{ joints: [0, 1, 2, 3, 4, 5], inverseBindMatrices: ibm }],
        ...(clip ? { animations: [{ name: 'wave', channels: [{ node: 3, path: 'rotation' as const, times: [0, 1], values: [...turn([0, 0, 1], 0), ...turn([0, 0, 1], 30)] }] }] } : {}),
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
                out.push(apply(blend(js.getElement(v, []).map(x => ms[x]!), ws.getElement(v, [])), pos.getElement(v, []), 1));
            }
        }
    }
    return out;
}

const near = (a: number[][], b: number[][]) => a.length === b.length && a.every((p, i) => Math.hypot(p[0]! - b[i]![0]!, p[1]! - b[i]![1]!, p[2]! - b[i]![2]!) < 1e-5);
const named = (doc: Document, n: string) => doc.getRoot().listNodes().find(x => x.getName() === n);

test('takes out the joints that move no vertex, every vertex where it was', async () => {
    const made = await cleanRig(blenderRig(), {});
    assert.equal(made.removed, 3);
    const doc = await read(made.glb);
    assert.deepEqual(
        doc.getRoot().listSkins()[0]!.listJoints().map(j => j.getName()),
        ['DEF-body', 'DEF-arm', 'DEF-arm2'],
    );
    for (const n of ['root', 'ctrl', 'ctrlArm']) {
        assert.equal(named(doc, n), undefined, n);
    }
    assert.ok(near(skinned(doc), skinned(await read(blenderRig()))));
});

test('hangs a bone from the one its control stands for, or from one named, and its children stay with it', async () => {
    //  ctrlArm stands for DEF-body: the arm onto the body
    const onto = await read((await cleanRig(blenderRig(), { ctrlArm: 'DEF-body' })).glb);
    assert.equal(named(onto, 'DEF-arm')!.getParentNode()!.getName(), 'DEF-body');
    assert.equal(named(onto, 'DEF-arm2')!.getParentNode()!.getName(), 'DEF-arm');
    assert.ok(near(skinned(onto), skinned(await read(blenderRig()))));
    //  a bone that stays, hung directly: what hangs from it still does
    const direct = await read((await cleanRig(blenderRig(), { 'DEF-arm': 'DEF-body' })).glb);
    assert.equal(named(direct, 'DEF-arm')!.getParentNode()!.getName(), 'DEF-body');
    assert.equal(named(direct, 'DEF-arm2')!.getParentNode()!.getName(), 'DEF-arm');
    //  moving the body now moves the arm
    named(direct, 'DEF-body')!.setRotation(turn([0, 1, 0], 90));
    const [x, , z] = named(direct, 'DEF-arm2')!.getWorldTranslation();
    assert.ok(Math.abs(x) < 1e-6 && Math.abs(z + 0.5) < 1e-6);
});

test('a clip that moves a joint taken out is baked onto the bones hung anew, which move as they did', async () => {
    //  the clip turns ctrlArm 30° about z; the arm is hung from the body
    const made = await cleanRig(blenderRig(false, true), { ctrlArm: 'DEF-body' });
    assert.ok(made.rebaked > 0);
    const doc = await read(made.glb);
    const anim = doc.getRoot().listAnimations()[0]!;
    const targets = anim.listChannels().map(c => `${c.getTargetNode()!.getName()} ${c.getTargetPath()}`);
    //  (it swung about the control's pivot, so its place moves as well)
    assert.deepEqual(targets, ['DEF-arm translation', 'DEF-arm rotation'], 'the control track gone, the arm baked');
    //  the clip's last key put on: the arm's end where the old rig put it
    for (const ch of anim.listChannels()) {
        const out = ch.getSampler()!.getOutput()!.getArray() as Float32Array;
        const size = ch.getTargetPath() === 'rotation' ? 4 : 3;
        const last = Array.from(out.subarray(out.length - size)) as never;
        if (size === 4) {
            named(doc, 'DEF-arm')!.setRotation(last);
        } else {
            named(doc, 'DEF-arm')!.setTranslation(last);
        }
    }
    const [x, y] = named(doc, 'DEF-arm2')!.getWorldTranslation();
    const a = (30 * Math.PI) / 180;
    assert.ok(Math.abs(x - 0.5 * Math.cos(a)) < 1e-5 && Math.abs(y - (1.4 + 0.5 * Math.sin(a))) < 1e-5, `${x} ${y}`);
});

test('--hide sizes a bone 0 at rest, and a clip that left it still holds it as it was', async () => {
    const made = await cleanRig(blenderRig(false, true), { ctrlArm: 'DEF-body' }, { hide: ['DEF-arm2'] });
    const doc = await read(made.glb);
    assert.deepEqual(named(doc, 'DEF-arm2')!.getScale(), [0, 0, 0], 'hidden at rest');
    const held = doc.getRoot().listAnimations()[0]!.listChannels().find(c => c.getTargetNode()!.getName() === 'DEF-arm2');
    assert.equal(held?.getTargetPath(), 'scale');
    assert.deepEqual(Array.from(held!.getSampler()!.getOutput()!.getArray()!), [1, 1, 1, 1, 1, 1], 'shown while the clip plays');
    assert.equal(made.pinned, 1);
});

test('with --bind-pose, a model saved posed stands as it was bound', async () => {
    const posed = await read(blenderRig(true));
    const [px, py] = named(posed, 'DEF-arm2')!.getWorldTranslation();
    assert.ok(Math.abs(px - 0.2) < 1e-6 && Math.abs(py - 1.7) < 1e-6, 'saved with the arm up');
    const doc = await read((await cleanRig(blenderRig(true), { ctrlArm: 'DEF-body' }, { bindPose: true })).glb);
    const [x, y] = named(doc, 'DEF-arm2')!.getWorldTranslation();
    assert.ok(Math.abs(x - 0.5) < 1e-6 && Math.abs(y - 1.4) < 1e-6, 'the arm level again');
    assert.ok(near(skinned(doc), skinned(await read(blenderRig()))), 'drawn as bound');
});

test('with --bind-pose, a part scaled unlike its skeleton (centimetres from FBX) still stands at the size of the skeleton', async () => {
    const doc = await read((await cleanRig(blenderRig(true, false, 0.01), { ctrlArm: 'DEF-body' }, { bindPose: true })).glb);
    const [x, y] = named(doc, 'DEF-arm2')!.getWorldTranslation();
    assert.ok(Math.abs(x - 0.5) < 1e-6 && Math.abs(y - 1.4) < 1e-6, 'the arm level, at full size');
});
