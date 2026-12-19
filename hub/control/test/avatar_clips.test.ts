//  An avatar's own clips played through its normalized bones (2026-12-18,
//  web/model_load.js normalizedClips): three-vrm sets each humanoid bone
//  from its normalized one every update, so a clip on the raw bones would
//  be undone; converted, it puts the raw bones where the clip says.

import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { AnimationMixer, Quaternion, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { normalizedClips, normalizedTurn, parseGlb } from '../web/model_load.js';
import { buildGlb, editGlb, turn } from './glb.ts';

test('normalizedTurn is three-vrm\'s rig turned back: raw = parent⁻¹ · normalized · parent · rest', () => {
    const parent = new Quaternion(...turn([1, 2, 0.5], 40));
    const rest = new Quaternion(...turn([0, 1, 1], -70));
    const raw = new Quaternion(...turn([3, -1, 2], 25));
    const norm = normalizedTurn(parent, rest, raw);
    const again = norm.clone().multiply(parent).premultiply(parent.clone().invert()).multiply(rest);
    assert.ok(Math.abs(Math.abs(again.dot(raw)) - 1) < 1e-6);
});

//  A small humanoid whose bones are turned at rest (as a rig from
//  elsewhere is, not VRM's own way), with a clip of its own turning its
//  hips, spine and left arm and moving its hips, and an eyelid that
//  isn't a humanoid bone
function avatar(): Buffer {
    const human = ['hips', 'spine', 'head', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];
    const parentOf: Record<string, string> = { spine: 'hips', head: 'spine', leftUpperLeg: 'hips', leftLowerLeg: 'leftUpperLeg', leftFoot: 'leftLowerLeg', rightUpperLeg: 'hips', rightLowerLeg: 'rightUpperLeg', rightFoot: 'rightLowerLeg', leftUpperArm: 'spine', leftLowerArm: 'leftUpperArm', leftHand: 'leftLowerArm', rightUpperArm: 'spine', rightLowerArm: 'rightUpperArm', rightHand: 'rightLowerArm' };
    const names = [...human, 'eyelid'];
    const nodes = names.map((name, i) => ({
        name,
        translation: [0.05 * (i % 3), 'hips' === name ? 1 : 0.2, 0] as [number, number, number],
        rotation: turn([1, i % 2, 0.3 * i], 15 + 7 * i),
        children: names.map((n, k) => ((parentOf[n] ?? ('eyelid' === n ? 'head' : null)) === name ? k : -1)).filter(k => k >= 0),
    }));
    const at = (n: string) => names.indexOf(n);
    const joints = names.map((_, i) => i);
    const glb = buildGlb({
        meshes: [{ primitives: [{ positions: [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0], joints: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], weights: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], material: 0 }] }],
        materials: [{ colour: [1, 1, 1, 1] }],
        nodes: [...nodes.map(n => (n.children.length ? n : { ...n, children: undefined })), { name: 'body', mesh: 0, skin: 0 }] as never,
        skins: [{ joints, inverseBindMatrices: joints.flatMap(() => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) }],
        animations: [
            {
                name: 'walk',
                channels: [
                    { node: at('hips'), path: 'rotation', times: [0, 1], values: [...turn([0, 1, 0], 10), ...turn([0, 1, 0], 50)] },
                    { node: at('hips'), path: 'translation', times: [0, 1], values: [0, 1, 0, 0.3, 0.9, 0.2] },
                    { node: at('spine'), path: 'rotation', times: [0, 1], values: [...turn([1, 0, 0], 5), ...turn([1, 0, 1], 35)] },
                    { node: at('leftUpperArm'), path: 'rotation', times: [0, 1], values: [...turn([0, 0, 1], -60), ...turn([1, 1, 0], 80)] },
                    { node: at('eyelid'), path: 'rotation', times: [0, 1], values: [...turn([1, 0, 0], 0), ...turn([1, 0, 0], 30)] },
                ],
            },
        ],
    });
    return editGlb(glb, json => {
        json.extensionsUsed = ['VRMC_vrm'];
        json.extensions = {
            VRMC_vrm: {
                specVersion: '1.0',
                meta: { name: 'Turned', authors: ['Ana'], licenseUrl: 'https://vrm.dev/licenses/1.0/' },
                humanoid: { humanBones: Object.fromEntries(human.map(b => [b, { node: at(b) }])) },
            },
        };
    });
}

//  the avatar as parseGlb takes it
function bytes(): ArrayBuffer {
    const b = avatar();
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
}

//  where each named node stands and turns in the world, |seconds| into the
//  clip: played on the raw bones with three-vrm's rig left alone, or
//  converted and played through it
async function posed(seconds: number, converted: boolean): Promise<Map<string, { q: Quaternion; p: Vector3 }>> {
    const gltf = await parseGlb(bytes());
    const vrm = gltf.userData.vrm;
    assert.ok(vrm, 'read as a VRM');
    const clips = converted ? normalizedClips(vrm, gltf.animations) : gltf.animations;
    const mixer = new AnimationMixer(gltf.scene);
    mixer.clipAction(clips[0]).play();
    mixer.update(seconds);
    if (converted) {
        vrm.update(0);
    }
    gltf.scene.updateWorldMatrix(true, true);
    const out = new Map<string, { q: Quaternion; p: Vector3 }>();
    gltf.scene.traverse((o: { name: string; getWorldQuaternion(q: Quaternion): Quaternion; getWorldPosition(v: Vector3): Vector3 }) => {
        if (['hips', 'spine', 'head', 'leftUpperArm', 'leftHand', 'eyelid'].includes(o.name)) {
            out.set(o.name, { q: o.getWorldQuaternion(new Quaternion()), p: o.getWorldPosition(new Vector3()) });
        }
    });
    return out;
}

test("an avatar's own clip, converted, puts its bones where the clip on the raw bones does", async () => {
    for (const seconds of [0, 0.4, 1]) {
        const raw = await posed(seconds, false);
        const made = await posed(seconds, true);
        assert.equal(made.size, 6);
        for (const [name, want] of raw) {
            const got = made.get(name)!;
            assert.ok(Math.abs(Math.abs(got.q.dot(want.q)) - 1) < 1e-5, `${name} turned as the clip says at ${seconds} s`);
            assert.ok(got.p.distanceTo(want.p) < 1e-5, `${name} where the clip puts it at ${seconds} s`);
        }
    }
});

test("an avatar's own clip unconverted is undone by three-vrm's rig (why it's converted)", async () => {
    const gltf = await parseGlb(bytes());
    const vrm = gltf.userData.vrm;
    const mixer = new AnimationMixer(gltf.scene);
    mixer.clipAction(gltf.animations[0]).play();
    mixer.update(1);
    const arm = vrm.humanoid.getRawBoneNode('leftUpperArm');
    const clipped = arm.quaternion.clone();
    vrm.update(0);
    assert.ok(Math.abs(Math.abs(arm.quaternion.dot(clipped)) - 1) > 1e-3);
});
