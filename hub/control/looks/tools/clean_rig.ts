//  A rigged model's skeleton cut to the bones that move its mesh
//  (2026-12-18): a rig made for animating in Blender (Rigify's, say) carries
//  hundreds of bones that only steer others (its controls, its mechanism),
//  and its moving bones (DEF-*) hang from those, not from each other, so
//  the legs needn't hang from the hips nor the arms from the chest, as a
//  VRM's humanoid wants. Every joint that moves no vertex is taken out, and
//  each bone left is hung from the nearest bone above it that stays, or
//  from the one a STANDS_FOR names, kept where it stands: nothing in the
//  model moves at rest. A clip's tracks on bones taken out are dropped, and
//  each bone hung anew has its moves baked from where the old skeleton put
//  it at each of the clip's keys (2026-12-19, Duane's hands, hung from IK
//  controls: they move with the clip as they did). Step and linear tracks.
//
//      node looks/tools/clean_rig.ts IN.glb OUT.glb [NODE=BONE ...]
//
//  NODE=BONE  NODE, a bone taken out, stands for BONE, one that stays: what
//             hung beneath NODE hangs beneath BONE ("ORG-spine.003=
//             DEF-spine.003", the arms onto the chest); or NODE, one that
//             stays, is hung from BONE directly
//
//  --bind-pose  the rest pose made the pose the mesh was bound in, from
//             each joint's inverse bind (all of them meaningful once the
//             joints that move nothing are gone): for a model saved posed,
//             an arm raised, whose bind pose is the T-pose it was made in
//  --hide BONE  BONE (a prop a clip brings out) at size 0 at rest, so seen
//             only where a clip sizes it; the hub's own clips leave it hidden
//  --z-up     with --bind-pose: the bind pose turned up from +z, where an
//             export from Blender didn't carry its axes onto the part
//
//  A node that isn't a joint (a part, a holder for a part) always stays,
//  and is hung anew as a bone would be when what was above it goes.

import { readFileSync, writeFileSync } from 'node:fs';
import { Document, Logger, MathUtils, NodeIO, type Animation, type AnimationChannel, type AnimationSampler, type mat4, type Node, type vec3, type vec4 } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { invert, multiply } from '../../src/cutdown_vrm.ts';

export async function cleanRig(input: Uint8Array, standsFor: Record<string, string>, options: { bindPose?: boolean; zUp?: boolean; hide?: string[] } = {}): Promise<{ glb: Uint8Array; kept: number; removed: number; rehung: number; rested: number; rebaked: number; pinned: number }> {
    const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
    const doc = await io.readBinary(input);
    const root = doc.getRoot();
    const nodes = root.listNodes();
    const named = (name: string): Node => {
        const n = nodes.find(x => x.getName() === name);
        if (!n) {
            throw new Error(`no node named "${name}"`);
        }
        return n;
    };

    //  the joints that move a vertex, by any weight
    const joints = new Set<Node>();
    const moving = new Set<Node>();
    for (const node of nodes) {
        const skin = node.getSkin();
        const mesh = node.getMesh();
        if (!skin || !mesh) {
            continue;
        }
        const list = skin.listJoints();
        list.forEach(j => joints.add(j));
        for (const prim of mesh.listPrimitives()) {
            for (let set = 0; ; set++) {
                const js = prim.getAttribute(`JOINTS_${set}`);
                const ws = prim.getAttribute(`WEIGHTS_${set}`);
                if (!js || !ws) {
                    break;
                }
                const j: number[] = [];
                const w: number[] = [];
                for (let v = 0; v < js.getCount(); v++) {
                    js.getElement(v, j);
                    ws.getElement(v, w);
                    j.forEach((k, i) => {
                        if (w[i]! > 0) {
                            moving.add(list[k]!);
                        }
                    });
                }
            }
        }
    }
    for (const skin of root.listSkins()) {
        skin.listJoints().forEach(j => joints.add(j));
    }
    const stays = (n: Node): boolean => !joints.has(n) || moving.has(n);
    const stand = new Map<Node, Node>();
    for (const [from, to] of Object.entries(standsFor)) {
        const target = named(to);
        if (!stays(target)) {
            throw new Error(`"${to}" moves no vertex, so is taken out; name one that stays`);
        }
        stand.set(named(from), target);
    }

    //  each node's parent, and where each stands, before anything moves
    const parentOf = new Map<Node, Node>();
    for (const n of nodes) {
        for (const c of n.listChildren()) {
            parentOf.set(c, n);
        }
    }
    const world = new Map(nodes.map(n => [n, n.getWorldMatrix() as number[]]));
    //  the parent a node that stays is to hang from: null for the scene
    const hangFrom = (n: Node): Node | null => {
        if (stays(n) && stand.has(n)) {
            return stand.get(n)!;
        }
        //  (a bone that stays is its own children's parent, whatever it's
        //  hung from itself)
        for (let p = parentOf.get(n); p; p = parentOf.get(p)) {
            if (stays(p)) {
                return p;
            }
            if (stand.has(p)) {
                return stand.get(p)!;
            }
        }
        return null;
    };

    const going = nodes.filter(n => !stays(n));
    const rehang = nodes.filter(n => stays(n) && hangFrom(n) !== (parentOf.get(n) ?? null));
    //  each clip's moves on the bones hung anew, from where the old skeleton
    //  put them at every key, before anything is hung anew
    const baked = root.listAnimations().map(anim => bakeClip(anim, nodes, parentOf, rehang, hangFrom));

    //  hang each anew, parents first, kept where it stands
    const depth = (n: Node): number => {
        let d = 0;
        for (let p = parentOf.get(n); p; p = parentOf.get(p)) {
            d++;
        }
        return d;
    };
    const scene = root.listScenes()[0]!;
    for (const n of rehang.sort((a, b) => depth(a) - depth(b))) {
        const to = hangFrom(n);
        const old = parentOf.get(n);
        if (old) {
            old.removeChild(n);
        } else {
            scene.removeChild(n);
        }
        if (to) {
            to.addChild(n);
            n.setMatrix(multiply(invert(world.get(to)!), world.get(n)!) as never);
        } else {
            scene.addChild(n);
            n.setMatrix(world.get(n)! as never);
        }
    }

    //  each skin's joints cut to those that stay, the vertices' joint
    //  numbers and the inverse binds with them
    for (const skin of root.listSkins()) {
        const list = skin.listJoints();
        const keep = list.map((j, k) => [j, k] as const).filter(([j]) => stays(j));
        const number = new Map(keep.map(([, k], i) => [k, i]));
        const ibm = skin.getInverseBindMatrices();
        if (ibm) {
            const m: number[] = [];
            const out = new Float32Array(keep.length * 16);
            keep.forEach(([, k], i) => out.set(ibm.getElement(k, m), i * 16));
            ibm.setArray(out);
        }
        for (const [j] of list.map((j, k) => [j, k] as const).filter(([j]) => !stays(j))) {
            skin.removeJoint(j);
        }
        const skel = skin.getSkeleton();
        if (skel && !stays(skel)) {
            skin.setSkeleton(null);
        }
        for (const node of nodes.filter(n => n.getSkin() === skin && n.getMesh())) {
            for (const prim of node.getMesh()!.listPrimitives()) {
                for (let set = 0; ; set++) {
                    const js = prim.getAttribute(`JOINTS_${set}`);
                    const ws = prim.getAttribute(`WEIGHTS_${set}`);
                    if (!js || !ws) {
                        break;
                    }
                    const j: number[] = [];
                    const w: number[] = [];
                    for (let v = 0; v < js.getCount(); v++) {
                        js.getElement(v, j);
                        ws.getElement(v, w);
                        js.setElement(v, j.map((k, i) => (w[i]! > 0 ? number.get(k)! : 0)));
                    }
                }
            }
        }
    }
    //  the clips: tracks on bones taken out dropped, those hung anew baked
    let rebaked = 0;
    root.listAnimations().forEach((anim, i) => {
        for (const ch of anim.listChannels()) {
            const t = ch.getTargetNode();
            if (t && (!stays(t) || baked[i]!.has(t))) {
                const sampler = ch.getSampler();
                ch.dispose();
                if (sampler && !anim.listChannels().some(c => c.getSampler() === sampler)) {
                    const acc = [sampler.getInput(), sampler.getOutput()];
                    sampler.dispose();
                    acc.forEach(a => a && a.listParents().length <= 1 && a.dispose());
                }
            }
        }
        for (const [node, tracks] of baked[i]!) {
            for (const tr of tracks) {
                addTrack(anim, node, tr);
                rebaked++;
            }
        }
    });
    for (const n of going) {
        n.dispose();
    }

    //  each bone's rest as the clips knew it: a clip leaves out a track that
    //  never leaves the rest, so where the rest moves below (the bind pose,
    //  a bone hidden) such a track is put back, held, and the clip plays as
    //  it did
    const left = root.listNodes();
    const before = new Map(left.map(n => [n, { translation: [...n.getTranslation()], rotation: [...n.getRotation()], scale: [...n.getScale()] }]));

    //  the rest pose made the pose the mesh was bound in: each joint put
    //  where its inverse bind says, parents first, relative to the skinned
    //  part (turned up from +z where Blender's axes weren't carried over)
    let rested = 0;
    if (options.bindPose) {
        const part = root.listNodes().find(n => n.getSkin() && n.getMesh());
        if (part) {
            let bind = part.getWorldMatrix() as number[];
            if (options.zUp) {
                bind = multiply([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1], bind);
            }
            const skin = part.getSkin()!;
            const ibm = skin.getInverseBindMatrices();
            const list = skin.listJoints();
            if (ibm) {
                const m: number[] = [];
                //  the part's own scale can differ from the skeleton's (an
                //  FBX export's centimetres): the size each joint holds the
                //  mesh at (a pose turns, it doesn't scale), the middle one
                const det = (a: number[]) => a[0]! * (a[5]! * a[10]! - a[6]! * a[9]!) - a[4]! * (a[1]! * a[10]! - a[2]! * a[9]!) + a[8]! * (a[1]! * a[6]! - a[2]! * a[5]!);
                const sizes = list.map((j, k) => Math.cbrt(Math.abs(det(multiply(j.getWorldMatrix() as number[], ibm.getElement(k, m))) / det(bind)))).sort((a, b) => a - b);
                const s = sizes[Math.floor(sizes.length / 2)] ?? 1;
                if (Math.abs(s - 1) > 1e-3) {
                    bind = multiply(bind, [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
                }
                const order = list.map((j, k) => [j, k] as const).sort(([a], [b]) => depthNow(a) - depthNow(b));
                for (const [j, k] of order) {
                    const want = multiply(bind, invert(ibm.getElement(k, m)));
                    const p = j.getParentNode();
                    j.setMatrix(multiply(p ? invert(p.getWorldMatrix() as number[]) : Identity, want) as never);
                    rested++;
                }
            }
        }
    }
    //  bones hidden at rest, shown only where a clip sizes them (props a
    //  clip brings out, which the hub's own clips would leave showing)
    for (const name of options.hide ?? []) {
        const n = left.find(x => x.getName() === name);
        if (!n) {
            throw new Error(`no node named "${name}"`);
        }
        n.setScale([0, 0, 0]);
    }

    let pinned = 0;
    for (const anim of root.listAnimations()) {
        const all = anim.listChannels().flatMap(c => [...((c.getSampler()?.getInput()?.getArray() as Float32Array | undefined) ?? [])]);
        if (!all.length) {
            continue;
        }
        const span = new Float32Array([Math.min(...all), Math.max(...all)]);
        const has = new Set(anim.listChannels().map(c => `${left.indexOf(c.getTargetNode()!)} ${c.getTargetPath()}`));
        for (const n of left) {
            const was = before.get(n)!;
            const now = { translation: n.getTranslation(), rotation: n.getRotation(), scale: n.getScale() };
            for (const path of ['translation', 'rotation', 'scale'] as const) {
                if (has.has(`${left.indexOf(n)} ${path}`) || was[path].every((v, i) => Math.abs(v - now[path][i]!) < 1e-6)) {
                    continue;
                }
                addTrack(anim, n, { path, times: span, values: new Float32Array([...was[path], ...was[path]]) });
                pinned++;
            }
        }
    }
    return { glb: await io.writeBinary(doc), pinned, kept: nodes.length - going.length, removed: going.length, rehung: rehang.length, rested, rebaked };
}

//  a track put on a clip, its keys kept in the file's first buffer
function addTrack(anim: Animation, node: Node, tr: Track): void {
    const doc = Document.fromGraph(anim.getGraph())!;
    const buffer = doc.getRoot().listBuffers()[0] ?? null;
    const input = doc.createAccessor().setType('SCALAR').setArray(tr.times).setBuffer(buffer);
    const output = doc.createAccessor().setType(tr.path === 'rotation' ? 'VEC4' : 'VEC3').setArray(tr.values).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(tr.path).setSampler(sampler));
}

type Track = { path: 'translation' | 'rotation' | 'scale'; times: Float32Array<ArrayBuffer>; values: Float32Array<ArrayBuffer> };

//  A clip's moves on each bone hung anew, as it will be hung: at every key
//  time of the clip, the bone's place under its new parent (where the old
//  skeleton, as the clip moves it, puts both); a part of its move (place,
//  turn, size) that never leaves its rest is left out, and a bone the clip
//  doesn't move at all gets no tracks.
function bakeClip(anim: Animation, nodes: Node[], parentOf: Map<Node, Node>, rehang: Node[], hangFrom: (n: Node) => Node | null): Map<Node, Track[]> {
    const channels = anim.listChannels().filter(c => c.getTargetNode() && c.getSampler() && c.getTargetPath() !== 'weights');
    const out = new Map<Node, Track[]>();
    if (!channels.length || !rehang.length) {
        return out;
    }
    for (const c of channels) {
        if (c.getSampler()!.getInterpolation() === 'CUBICSPLINE') {
            throw new Error(`clip "${anim.getName()}" has a cubic-spline track on "${c.getTargetNode()!.getName()}", which isn't baked`);
        }
    }
    const times = [...new Set(channels.flatMap(c => [...(c.getSampler()!.getInput()!.getArray() as Float32Array)]))].sort((a, b) => a - b);
    const byNode = new Map<Node, AnimationChannel[]>();
    for (const c of channels) {
        byNode.set(c.getTargetNode()!, [...(byNode.get(c.getTargetNode()!) ?? []), c]);
    }
    const local = (n: Node, t: number): number[] => {
        const trs = { translation: n.getTranslation() as number[], rotation: n.getRotation() as number[], scale: n.getScale() as number[] };
        for (const c of byNode.get(n) ?? []) {
            trs[c.getTargetPath() as keyof typeof trs] = sample(c.getSampler()!, t, c.getTargetPath() === 'rotation');
        }
        return MathUtils.compose(trs.translation as vec3, trs.rotation as vec4, trs.scale as vec3, [] as unknown as mat4) as number[];
    };
    const frames = times.map(t => {
        const w = new Map<Node, number[]>();
        const worldAt = (n: Node): number[] => {
            let m = w.get(n);
            if (!m) {
                const p = parentOf.get(n);
                m = p ? multiply(worldAt(p), local(n, t)) : local(n, t);
                w.set(n, m);
            }
            return m;
        };
        return worldAt;
    });
    for (const n of rehang) {
        const to = hangFrom(n);
        const tracks: Record<Track['path'], number[]> = { translation: [], rotation: [], scale: [] };
        let prev: number[] | null = null;
        for (const worldAt of frames) {
            const m = to ? multiply(invert(worldAt(to)), worldAt(n)) : worldAt(n);
            const t: vec3 = [0, 0, 0], r: vec4 = [0, 0, 0, 1], s: vec3 = [1, 1, 1];
            MathUtils.decompose(m as unknown as mat4, t, r, s);
            //  the shorter way round from the last key
            if (prev && prev[0]! * r[0] + prev[1]! * r[1] + prev[2]! * r[2] + prev[3]! * r[3] < 0) {
                r.forEach((v, i) => (r[i] = -v));
            }
            prev = r;
            tracks.translation.push(...t);
            tracks.rotation.push(...r);
            tracks.scale.push(...s);
        }
        const moved = (vals: number[], size: number) => vals.some((v, i) => Math.abs(v - vals[i % size]!) > 1e-5);
        const kept: Track[] = [];
        for (const path of ['translation', 'rotation', 'scale'] as const) {
            const size = path === 'rotation' ? 4 : 3;
            if (moved(tracks[path], size)) {
                kept.push({ path, times: new Float32Array(times), values: new Float32Array(tracks[path]) });
            }
        }
        //  still, but not at its new rest: one key (its rest stays as hung)
        if (kept.length) {
            out.set(n, kept);
        } else if (frames.length) {
            const m0 = to ? multiply(invert(frames[0]!(to)), frames[0]!(n)) : frames[0]!(n);
            const rest = multiply(invert(to ? (to.getWorldMatrix() as number[]) : Identity), n.getWorldMatrix() as number[]);
            if (m0.some((v, i) => Math.abs(v - rest[i]!) > 1e-5)) {
                out.set(n, (['translation', 'rotation', 'scale'] as const).map(path => ({ path, times: new Float32Array(times), values: new Float32Array(tracks[path]) })));
            }
        }
    }
    return out;
}

//  a sampler's value at time t (step or linear; turns the short way)
function sample(s: AnimationSampler, t: number, turn: boolean): number[] {
    const input = s.getInput()!.getArray() as Float32Array;
    const output = s.getOutput()!.getArray() as Float32Array;
    const size = output.length / input.length;
    const at = (k: number) => Array.from(output.subarray(k * size, k * size + size));
    if (t <= input[0]!) {
        return at(0);
    }
    if (t >= input[input.length - 1]!) {
        return at(input.length - 1);
    }
    let k = 0;
    while (input[k + 1]! < t) {
        k++;
    }
    const a = at(k);
    if (s.getInterpolation() === 'STEP') {
        return a;
    }
    const b = at(k + 1);
    const f = (t - input[k]!) / (input[k + 1]! - input[k]!);
    if (!turn) {
        return a.map((v, i) => v + (b[i]! - v) * f);
    }
    let dot = a.reduce((sum, v, i) => sum + v * b[i]!, 0);
    if (dot < 0) {
        b.forEach((v, i) => (b[i] = -v));
        dot = -dot;
    }
    if (dot > 0.9995) {
        const q = a.map((v, i) => v + (b[i]! - v) * f);
        const len = Math.hypot(...q);
        return q.map(v => v / len);
    }
    const th = Math.acos(dot);
    const sa = Math.sin((1 - f) * th) / Math.sin(th);
    const sb = Math.sin(f * th) / Math.sin(th);
    return a.map((v, i) => v * sa + b[i]! * sb);
}

const Identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const depthNow = (n: Node): number => {
    let d = 0;
    for (let p = n.getParentNode(); p; p = p.getParentNode()) {
        d++;
    }
    return d;
};

if (/clean_rig\.ts$/.test(process.argv[1] ?? '')) {
    const args = process.argv.slice(2);
    const hide = args.flatMap((a, i) => (a === '--hide' && args[i + 1] ? [args[i + 1]!] : []));
    const options = { bindPose: args.includes('--bind-pose'), zUp: args.includes('--z-up'), hide };
    const [input, output, ...pairs] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--hide');
    if (!input || !output) {
        console.error('node looks/tools/clean_rig.ts IN.glb OUT.glb [NODE=BONE ...] [--bind-pose [--z-up]] [--hide BONE ...]');
        process.exit(2);
    }
    const standsFor: Record<string, string> = {};
    for (const p of pairs) {
        const [from, to] = p.split('=');
        if (!from || !to) {
            console.error(`"${p}" isn't NODE=BONE`);
            process.exit(2);
        }
        standsFor[from] = to;
    }
    const r = await cleanRig(new Uint8Array(readFileSync(input)), standsFor, options);
    writeFileSync(output, r.glb);
    console.log(`${r.removed} joints that move no vertex taken out, ${r.kept} nodes kept, ${r.rehung} hung anew${options.bindPose ? `, ${r.rested} put at their bind pose` : ''}${r.rebaked ? `, ${r.rebaked} tracks baked` : ''}${r.pinned ? `, ${r.pinned} still tracks held` : ''}`);
    console.log(`written ${output}`);
}
