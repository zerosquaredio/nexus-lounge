//  A rigged model's rest pose changed (2026-12-18): named bones turned to
//  point along an axis, and that pose made the one it stands in at rest,
//  as a VRM wants a T-pose (arms out along x) where a model was made in an
//  A-pose. Done in the file itself, not in Blender: each vertex moved to
//  where the new pose puts it and each joint's inverse bind matrix made
//  again, so the model looks as it did posed, and its own clips (whose
//  keys are each bone's whole turn, not a change from rest) play as they
//  did. Shape keys aren't moved, so a model with any is refused.
//
//      node looks/tools/pose_rest.ts IN.glb OUT.glb BONE=AXIS:TOWARD ...
//
//  BONE    a node's name; turned about where it stands
//  AXIS    +x, -x, +y, -y, +z or -z: the way it's to point, in the scene
//          (glTF's: +y up, the model facing +z)
//  TOWARD  the node whose place shows where BONE points now: the next
//          joint along (the forearm for an upper arm, the hand for a
//          forearm, a middle finger for a hand)
//
//  Bones are turned in the order given, so give each parent first.

import { readFileSync, writeFileSync } from 'node:fs';
import { Logger, NodeIO, type Accessor, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { apply, blend, invert, multiply } from '../../src/cutdown_vrm.ts';

type Vec3 = [number, number, number];
const Axes: Record<string, Vec3> = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };

//  the turn taking direction |a| to |b| (both of length one), as a matrix
function turnBetween(a: Vec3, b: Vec3): number[] {
    const [x, y, z] = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (c < -0.999999) {
        //  opposite: half a turn about any line across a
        const p: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        const q: Vec3 = [a[1] * p[2] - a[2] * p[1], a[2] * p[0] - a[0] * p[2], a[0] * p[1] - a[1] * p[0]];
        const l = Math.hypot(...q);
        const [u, v, w] = [q[0] / l, q[1] / l, q[2] / l];
        return [2 * u * u - 1, 2 * u * v, 2 * u * w, 0, 2 * u * v, 2 * v * v - 1, 2 * v * w, 0, 2 * u * w, 2 * v * w, 2 * w * w - 1, 0, 0, 0, 0, 1];
    }
    const k = 1 / (1 + c);
    //  Rodrigues', by columns
    return [x * x * k + c, x * y * k + z, x * z * k - y, 0, x * y * k - z, y * y * k + c, y * z * k + x, 0, x * z * k + y, y * z * k - x, z * z * k + c, 0, 0, 0, 0, 1];
}

const at = (m: readonly number[]): Vec3 => [m[12]!, m[13]!, m[14]!];
const translate = (p: Vec3): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1];

export async function poseRest(input: Uint8Array, turns: { bone: string; axis: string; toward: string }[]): Promise<{ glb: Uint8Array; turned: { bone: string; was: Vec3 }[] }> {
    const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
    const doc = await io.readBinary(input);
    const root = doc.getRoot();
    const named = (name: string): Node => {
        const n = root.listNodes().find(x => x.getName() === name);
        if (!n) {
            throw new Error(`no node named "${name}"`);
        }
        return n;
    };
    for (const mesh of root.listMeshes()) {
        if (mesh.listPrimitives().some(p => p.listTargets().length)) {
            throw new Error(`"${mesh.getName()}" has shape keys, which this doesn't move`);
        }
    }
    const skins = root.listSkins();
    //  where each joint holds a vertex at rest, before (world · inverse bind)
    const held = new Map<string, number[]>();
    for (const skin of skins) {
        const ibm = skin.getInverseBindMatrices();
        skin.listJoints().forEach((j, k) => held.set(`${skins.indexOf(skin)}:${k}`, multiply(j.getWorldMatrix(), ibm ? ibm.getElement(k, []) : invert(j.getWorldMatrix()))));
    }

    //  the turns, each parent's before its children's
    const turned: { bone: string; was: Vec3 }[] = [];
    for (const t of turns) {
        const axis = Axes[t.axis];
        if (!axis) {
            throw new Error(`"${t.axis}" isn't an axis (+x, -x, +y, -y, +z, -z)`);
        }
        const bone = named(t.bone);
        const world = bone.getWorldMatrix();
        const from = at(world);
        const to = at(named(t.toward).getWorldMatrix());
        const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
        const l = Math.hypot(...d);
        if (l < 1e-9) {
            throw new Error(`"${t.toward}" stands where "${t.bone}" does`);
        }
        const was: Vec3 = [d[0] / l, d[1] / l, d[2] / l];
        //  turned about its own place, in the scene
        const moved = multiply(translate(from), multiply(turnBetween(was, axis), multiply(translate([-from[0], -from[1], -from[2]]), world)));
        const parent = bone.getParentNode();
        bone.setMatrix((parent ? multiply(invert(parent.getWorldMatrix()), moved) : moved) as never);
        turned.push({ bone: t.bone, was: was.map(x => Math.round(x * 100) / 100) as Vec3 });
    }

    //  each vertex where the new pose puts it, in the skin's own space: the
    //  new rest's hold the old's (each joint's world · inverse bind kept),
    //  so where it stands is (Σ w · held)⁻¹ · (Σ w · world' · ibm) · v
    const done = new Set<Accessor>();
    for (const node of root.listNodes()) {
        const skin = node.getSkin();
        if (!skin) {
            continue;
        }
        const s = skins.indexOf(skin);
        const ibm = skin.getInverseBindMatrices();
        const list = skin.listJoints();
        const holds = list.map((_, k) => held.get(`${s}:${k}`)!);
        const poses = list.map((j, k) => multiply(j.getWorldMatrix(), ibm ? ibm.getElement(k, []) : invert(j.getWorldMatrix())));
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            const position = prim.getAttribute('POSITION');
            if (!position || done.has(position)) {
                continue;
            }
            const pairs = prim
                .listSemantics()
                .filter(x => x.startsWith('JOINTS_'))
                .map(x => [prim.getAttribute(x)!, prim.getAttribute(x.replace('JOINTS_', 'WEIGHTS_'))!] as const)
                .filter(p => !!p[1]);
            const directions = ['NORMAL', 'TANGENT'].map(x => prim.getAttribute(x)).filter((a): a is Accessor => !!a && !done.has(a));
            [position, ...directions].forEach(a => done.add(a));
            const jv: number[] = [];
            const wv: number[] = [];
            const el: number[] = [];
            for (let v = 0; v < position.getCount(); v++) {
                const hs: number[][] = [];
                const ps: number[][] = [];
                const ws: number[] = [];
                for (const [js, wts] of pairs) {
                    js.getElement(v, jv);
                    wts.getElement(v, wv);
                    jv.forEach((j, k) => {
                        if (wv[k]! > 0) {
                            hs.push(holds[j]!);
                            ps.push(poses[j]!);
                            ws.push(wv[k]!);
                        }
                    });
                }
                if (!ws.length) {
                    continue;
                }
                const total = ws.reduce((a, b) => a + b, 0);
                const norm = ws.map(x => x / total);
                const back = invert(blend(hs, norm));
                const now = blend(ps, norm);
                position.setElement(v, apply(back, apply(now, position.getElement(v, el), 1), 1));
                for (const d of directions) {
                    const x = d.getElement(v, el);
                    const n = apply(back, apply(now, x, 0), 0);
                    const l = Math.hypot(...n) || 1;
                    d.setElement(v, 4 === x.length ? [n[0] / l, n[1] / l, n[2] / l, x[3]!] : [n[0] / l, n[1] / l, n[2] / l]);
                }
            }
        }
    }
    //  each joint's inverse bind: world'⁻¹ · held, so it holds as before
    for (const skin of skins) {
        const s = skins.indexOf(skin);
        const fresh = doc.createAccessor().setType('MAT4').setArray(new Float32Array(skin.listJoints().length * 16));
        const old = skin.getInverseBindMatrices();
        fresh.setBuffer(old?.getBuffer() ?? root.listBuffers()[0] ?? null);
        skin.listJoints().forEach((j, k) => fresh.setElement(k, multiply(invert(j.getWorldMatrix()), held.get(`${s}:${k}`)!)));
        skin.setInverseBindMatrices(fresh);
        if (old && old.listParents().every(p => 'Root' === p.propertyType)) {
            old.dispose();
        }
    }
    return { glb: await io.writeBinary(doc), turned };
}

//  run from the command line (imported by its test otherwise)
if (/pose_rest\.ts$/.test(process.argv[1] ?? '')) {
    const [input, output, ...specs] = process.argv.slice(2);
    if (!input || !output || !specs.length) {
        console.error('node looks/tools/pose_rest.ts IN.glb OUT.glb BONE=AXIS:TOWARD ...');
        process.exit(2);
    }
    const turns = specs.map(s => {
        const m = /^(.+)=([+-][xyz]):(.+)$/.exec(s);
        if (!m) {
            console.error(`"${s}": give BONE=AXIS:TOWARD, as upperarm_l=+x:lowerarm_l`);
            process.exit(2);
        }
        return { bone: m[1]!, axis: m[2]!, toward: m[3]! };
    });
    const made = await poseRest(readFileSync(input), turns);
    for (const t of made.turned) {
        console.log(`${t.bone}: pointed (${t.was.join(', ')}), now along ${turns.find(x => x.bone === t.bone)!.axis}`);
    }
    writeFileSync(output, made.glb);
    console.log(`written ${output}`);
}
