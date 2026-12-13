//  Shared clips for every VRM avatar (H43 step e, build_avatars.md): clips
//  of a rigged model (a .glb) made VRM Animation files (.vrma,
//  VRMC_vrm_animation 1.0), which three-vrm-animation plays on any VRM
//  avatar through its normalized bones.
//
//      node looks/tools/make_vrma.ts <in.glb> <description.json> <out folder>
//      node looks/tools/make_vrma.ts <in.glb> <description.json> --pose <clip> [<seconds>]
//
//  The description:
//      "bones":  { "<VRM bone>": "<node name>", ... }
//      "tpose":  { "clip": "<name>", "at": <seconds> }  (where the source
//                stands in a T-pose: arms out along x, facing +z; left
//                out, its rest pose)
//      "clips":  [ { "from": "<clip>", "as": "<file name>", "fps": 30 }, ... ]
//      "credit": "<text>"  (kept in each file's asset.copyright)
//
//  How: each frame, each mapped bone's world rotation is taken relative to
//  its own in the T-pose (so no skeleton's bone axes matter), and each
//  bone's local rotation is that of its nearest mapped ancestor's undone.
//  The file's skeleton is the mapped bones alone, at their T-pose places,
//  each unrotated: just what three-vrm's normalized bones are, so the clip
//  needs no converting there. The hips also move: their place in the clip,
//  in metres. --pose prints where the limbs point at one moment, to find a
//  T-pose (or see that a clip faces the right way).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

type Json = Record<string, any>;
type Q = [number, number, number, number]; //  x y z w
type V = [number, number, number];

const qmul = (a: Q, b: Q): Q => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (a: Q): Q => [-a[0], -a[1], -a[2], a[3]];
const qnorm = (a: Q): Q => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l, a[3] / l];
};
const qrot = (q: Q, v: V): V => {
    const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q));
    return [r[0], r[1], r[2]];
};
const slerp = (a: Q, b: Q, t: number): Q => {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = d < 0 ? -1 : 1;
    d *= s;
    if (d > 0.9995) {
        return qnorm([0, 1, 2, 3].map(i => a[i]! + (s * b[i]! - a[i]!) * t) as Q);
    }
    const th = Math.acos(d);
    const wa = Math.sin((1 - t) * th) / Math.sin(th);
    const wb = (s * Math.sin(t * th)) / Math.sin(th);
    return [0, 1, 2, 3].map(i => wa * a[i]! + wb * b[i]!) as Q;
};

function readGlb(b: Buffer): { json: Json; bin: Buffer } {
    const n = b.readUInt32LE(12);
    const json = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
    const at = 20 + n;
    return { json, bin: b.subarray(at + 8, at + 8 + b.readUInt32LE(at)) };
}

function floats(json: Json, bin: Buffer, index: number): Float32Array {
    const a = json.accessors[index];
    if (5126 !== a.componentType || a.sparse) {
        throw new Error(`accessor ${index}: only plain floats are read`);
    }
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type as string]!;
    const view = json.bufferViews[a.bufferView];
    const stride = view.byteStride ?? width * 4;
    const out = new Float32Array(a.count * width);
    for (let i = 0; i < a.count; i++) {
        for (let k = 0; k < width; k++) {
            out[i * width + k] = bin.readFloatLE((view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * stride + k * 4);
        }
    }
    return out;
}

function packGlb(json: Json, bin: Buffer): Buffer {
    let text = Buffer.from(JSON.stringify(json), 'utf8');
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const body = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
    const chunk = (type: number, data: Buffer) => {
        const h = Buffer.alloc(8);
        h.writeUInt32LE(data.length, 0);
        h.writeUInt32LE(type, 4);
        return Buffer.concat([h, data]);
    };
    const head = Buffer.alloc(12);
    head.writeUInt32LE(0x46546c67, 0);
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + 16 + text.length + body.length, 8);
    return Buffer.concat([head, chunk(0x4e4f534a, text), chunk(0x004e4942, body)]);
}

//  A model's nodes, posed by a clip at a moment
class Poser {
    json: Json;
    bin: Buffer;
    nodes: Json[];
    parent: number[];
    constructor(json: Json, bin: Buffer) {
        this.json = json;
        this.bin = bin;
        this.nodes = json.nodes;
        this.parent = this.nodes.map(() => -1);
        this.nodes.forEach((n, i) => (n.children ?? []).forEach((c: number) => (this.parent[c] = i)));
        for (const n of this.nodes) {
            if (n.matrix) {
                throw new Error(`node ${n.name} is given by a matrix, which isn't read`);
            }
        }
    }
    clip(name: string): Json {
        const a = (this.json.animations ?? []).find((x: Json) => x.name === name);
        if (!a) {
            throw new Error(`no clip named ${name}`);
        }
        return a;
    }
    length(clip: Json): number {
        return Math.max(...clip.samplers.map((s: Json) => this.json.accessors[s.input].max[0]));
    }
    //  each node's local rotation, place and scale at |t| seconds of |clip|
    locals(clip: Json | null, t: number): { r: Q; p: V; s: V }[] {
        const out = this.nodes.map(n => ({ r: (n.rotation ?? [0, 0, 0, 1]) as Q, p: (n.translation ?? [0, 0, 0]) as V, s: (n.scale ?? [1, 1, 1]) as V }));
        for (const ch of clip?.channels ?? []) {
            const sampler = clip!.samplers[ch.sampler];
            const times = floats(this.json, this.bin, sampler.input);
            const values = floats(this.json, this.bin, sampler.output);
            const width = 'rotation' === ch.target.path ? 4 : 3;
            const cubic = 'CUBICSPLINE' === sampler.interpolation;
            const at = (i: number) => {
                const k = cubic ? (i * 3 + 1) * width : i * width;
                return Array.from(values.subarray(k, k + width));
            };
            let i = 0;
            while (i < times.length - 1 && times[i + 1]! <= t) {
                i++;
            }
            let v: number[];
            if (t <= times[0]! || i >= times.length - 1) {
                v = at(t <= times[0]! ? 0 : times.length - 1);
            } else {
                const f = 'STEP' === sampler.interpolation ? 0 : (t - times[i]!) / (times[i + 1]! - times[i]!);
                const a = at(i);
                const b = at(i + 1);
                v = 4 === width ? slerp(a as Q, b as Q, f) : a.map((x, k) => x + (b[k]! - x) * f);
            }
            const node = out[ch.target.node]!;
            if ('rotation' === ch.target.path) {
                node.r = qnorm(v as Q);
            } else if ('translation' === ch.target.path) {
                node.p = v as V;
            } else if ('scale' === ch.target.path) {
                node.s = v as V;
            }
        }
        return out;
    }
    //  each node's world rotation and place (scales taken as even)
    worlds(clip: Json | null, t: number): { r: Q; p: V }[] {
        const local = this.locals(clip, t);
        const out: { r: Q; p: V; s: number }[] = [];
        const get = (i: number): { r: Q; p: V; s: number } => {
            if (out[i]) {
                return out[i]!;
            }
            const l = local[i]!;
            const up = this.parent[i]! >= 0 ? get(this.parent[i]!) : { r: [0, 0, 0, 1] as Q, p: [0, 0, 0] as V, s: 1 };
            const moved = qrot(up.r, l.p);
            out[i] = { r: qnorm(qmul(up.r, l.r)), p: [up.p[0] + moved[0] * up.s, up.p[1] + moved[1] * up.s, up.p[2] + moved[2] * up.s], s: up.s * l.s[0] };
            return out[i]!;
        };
        this.nodes.forEach((_, i) => get(i));
        return out;
    }
}

const [input, descriptionPath, third, poseClip, poseAt] = process.argv.slice(2);
if (!input || !descriptionPath || !third) {
    console.error('usage: node looks/tools/make_vrma.ts <in.glb> <description.json> <out folder> | --pose <clip> [<seconds>]');
    process.exit(2);
}
const { json, bin } = readGlb(readFileSync(input));
const d = JSON.parse(readFileSync(descriptionPath, 'utf8')) as Json;
const poser = new Poser(json, bin);
const byName = new Map<string, number>(poser.nodes.map((n, i) => [n.name, i] as [string, number]));
const bones = Object.entries(d.bones as Record<string, string>).map(([bone, name]) => {
    const node = byName.get(name);
    if (undefined === node) {
        throw new Error(`no node named ${name} for ${bone}`);
    }
    return { bone, node };
});
const mapped = new Map(bones.map(b => [b.node, b.bone]));
//  each mapped bone's nearest mapped ancestor
const upOf = new Map<string, string | null>();
for (const { bone, node } of bones) {
    let at = poser.parent[node]!;
    while (at >= 0 && !mapped.has(at)) {
        at = poser.parent[at]!;
    }
    upOf.set(bone, at >= 0 ? mapped.get(at)! : null);
}
if (null !== upOf.get('hips')) {
    throw new Error('the hips must be the top of the mapped bones');
}

const fmt = (v: V) => v.map(x => x.toFixed(2)).join(' ');
if ('--pose' === third) {
    const clip = poseClip && '-' !== poseClip ? poser.clip(poseClip) : null;
    const w = poser.worlds(clip, Number(poseAt ?? 0));
    const at = (bone: string) => w[bones.find(b => b.bone === bone)!.node]!.p;
    const dir = (a: string, b: string): V => {
        const p = at(a);
        const q = at(b);
        const v: V = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        const l = Math.hypot(...v) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
    };
    console.log('hips at', fmt(at('hips')), ' head at', fmt(at('head')));
    console.log('left arm', fmt(dir('leftUpperArm', 'leftLowerArm')), ' forearm', fmt(dir('leftLowerArm', 'leftHand')));
    console.log('right arm', fmt(dir('rightUpperArm', 'rightLowerArm')), ' forearm', fmt(dir('rightLowerArm', 'rightHand')));
    console.log('left leg', fmt(dir('leftUpperLeg', 'leftLowerLeg')), ' shin', fmt(dir('leftLowerLeg', 'leftFoot')));
    if (bones.find(b => 'leftToes' === b.bone)) {
        console.log('left foot (faces)', fmt(dir('leftFoot', 'leftToes')));
    }
    process.exit(0);
}

//  the T-pose
const tclip = d.tpose?.clip ? poser.clip(d.tpose.clip) : null;
const T = poser.worlds(tclip, d.tpose?.at ?? 0);

mkdirSync(third, { recursive: true });
for (const c of d.clips as Json[]) {
    const clip = poser.clip(c.from);
    const fps = c.fps ?? 30;
    const length = poser.length(clip);
    const frames = Math.max(2, Math.round(length * fps) + 1);
    const times = new Float32Array(frames);
    const rot = new Map(bones.map(b => [b.bone, new Float32Array(frames * 4)]));
    const hips = new Float32Array(frames * 3);
    const hipsNode = bones.find(b => 'hips' === b.bone)!.node;
    for (let f = 0; f < frames; f++) {
        const t = Math.min(length, f / fps);
        times[f] = t;
        const w = poser.worlds(clip, t);
        //  each bone's turn from its T-pose, in the world
        const turn = new Map(bones.map(({ bone, node }) => [bone, qnorm(qmul(w[node]!.r, qinv(T[node]!.r)))]));
        for (const { bone } of bones) {
            const up = upOf.get(bone);
            let q = up ? qnorm(qmul(qinv(turn.get(up)!), turn.get(bone)!)) : turn.get(bone)!;
            //  the shorter way round from the last frame's, so the clip
            //  doesn't spin between them
            const last = rot.get(bone)!;
            if (f > 0 && last[(f - 1) * 4]! * q[0] + last[(f - 1) * 4 + 1]! * q[1] + last[(f - 1) * 4 + 2]! * q[2] + last[(f - 1) * 4 + 3]! * q[3] < 0) {
                q = [-q[0], -q[1], -q[2], -q[3]];
            }
            last.set(q, f * 4);
        }
        hips.set(w[hipsNode]!.p, f * 3);
    }

    //  the file: the mapped bones, unrotated, at their T-pose places
    const parts: Buffer[] = [];
    let offset = 0;
    const out: Json = {
        asset: { version: '2.0', generator: 'hub looks/tools/make_vrma.ts', ...(d.credit ? { copyright: d.credit } : {}) },
        extensionsUsed: ['VRMC_vrm_animation'],
        extensions: { VRMC_vrm_animation: { specVersion: '1.0', humanoid: { humanBones: {} as Json } } },
        scene: 0,
        scenes: [{ nodes: [] as number[] }],
        nodes: [] as Json[],
        buffers: [{ byteLength: 0 }],
        bufferViews: [] as Json[],
        accessors: [] as Json[],
        animations: [{ name: c.as, channels: [] as Json[], samplers: [] as Json[] }],
    };
    const add = (data: Float32Array, type: string, extra: Json = {}) => {
        const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
        out.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: b.length });
        parts.push(b);
        offset += b.length;
        out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType: 5126, count: data.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type]!, type, ...extra });
        return out.accessors.length - 1;
    };
    const index = new Map<string, number>();
    for (const { bone, node } of bones) {
        index.set(bone, out.nodes.length);
        out.nodes.push({ name: bone });
        out.extensions.VRMC_vrm_animation.humanoid.humanBones[bone] = { node: index.get(bone) };
        void node;
    }
    for (const { bone, node } of bones) {
        const up = upOf.get(bone);
        const me = out.nodes[index.get(bone)!];
        const p = T[node]!.p;
        if (up) {
            const q = T[bones.find(b => b.bone === up)!.node]!.p;
            me.translation = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
            const parent = out.nodes[index.get(up)!];
            (parent.children ??= []).push(index.get(bone));
        } else {
            me.translation = [...p];
            out.scenes[0].nodes.push(index.get(bone));
        }
    }
    const input = add(times, 'SCALAR', { min: [0], max: [times[frames - 1]] });
    for (const { bone } of bones) {
        out.animations[0].samplers.push({ input, output: add(rot.get(bone)!, 'VEC4'), interpolation: 'LINEAR' });
        out.animations[0].channels.push({ sampler: out.animations[0].samplers.length - 1, target: { node: index.get(bone), path: 'rotation' } });
    }
    out.animations[0].samplers.push({ input, output: add(hips, 'VEC3'), interpolation: 'LINEAR' });
    out.animations[0].channels.push({ sampler: out.animations[0].samplers.length - 1, target: { node: index.get('hips'), path: 'translation' } });
    const body = Buffer.concat(parts);
    out.buffers[0].byteLength = body.length;
    const file = join(third, `${c.as}.vrma`);
    writeFileSync(file, packGlb(out, body));
    console.log(`${file}: ${c.from}, ${length.toFixed(2)} s, ${frames} frames, ${body.length} bytes`);
}
