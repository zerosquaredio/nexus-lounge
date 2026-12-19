//  A rigged model's skeleton cut to the bones that move its mesh
//  (2026-12-18): a rig made for animating in Blender (Rigify's, say) carries
//  hundreds of bones that only steer others (its controls, its mechanism),
//  and its moving bones (DEF-*) hang from those, not from each other, so
//  the legs needn't hang from the hips nor the arms from the chest, as a
//  VRM's humanoid wants. Every joint that moves no vertex is taken out, and
//  each bone left is hung from the nearest bone above it that stays, or
//  from the one a STANDS_FOR names, kept where it stands: nothing in the
//  model moves at rest. A clip that moves a bone taken out or hung anew is
//  refused (its keys would be from the old parent).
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
//  --z-up     with --bind-pose: the bind pose turned up from +z, where an
//             export from Blender didn't carry its axes onto the part
//
//  A node that isn't a joint (a part, a holder for a part) always stays,
//  and is hung anew as a bone would be when what was above it goes.

import { readFileSync, writeFileSync } from 'node:fs';
import { Logger, NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { invert, multiply } from '../../src/cutdown_vrm.ts';

export async function cleanRig(input: Uint8Array, standsFor: Record<string, string>, options: { bindPose?: boolean; zUp?: boolean } = {}): Promise<{ glb: Uint8Array; kept: number; removed: number; rehung: number; rested: number }> {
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
    for (const anim of root.listAnimations()) {
        for (const ch of anim.listChannels()) {
            const t = ch.getTargetNode();
            if (t && (!stays(t) || rehang.includes(t))) {
                throw new Error(`clip "${anim.getName()}" moves "${t.getName()}", which is ${stays(t) ? 'hung anew' : 'taken out'}`);
            }
        }
    }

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
    for (const n of going) {
        n.dispose();
    }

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
    return { glb: await io.writeBinary(doc), kept: nodes.length - going.length, removed: going.length, rehung: rehang.length, rested };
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
    const options = { bindPose: args.includes('--bind-pose'), zUp: args.includes('--z-up') };
    const [input, output, ...pairs] = args.filter(a => !a.startsWith('--'));
    if (!input || !output) {
        console.error('node looks/tools/clean_rig.ts IN.glb OUT.glb [NODE=BONE ...] [--bind-pose [--z-up]]');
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
    console.log(`${r.removed} joints that move no vertex taken out, ${r.kept} nodes kept, ${r.rehung} hung anew${options.bindPose ? `, ${r.rested} put at their bind pose` : ''}`);
    console.log(`written ${output}`);
}
