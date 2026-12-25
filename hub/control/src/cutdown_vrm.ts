//  An avatar's lighter copy (build_avatars.md, H43): what the hub's cut-down
//  copy (cutdown.ts) needs to keep a VRM a VRM.
//
//  - **Its bones folded** to the level's ceiling: a bone that nothing moves
//    on its own (not one of the humanoid's, not a spring bone's, not one an
//    animation names) gives its vertices to the nearest bone above it that
//    stays, which changes nothing anyone sees; then spring bones are kept
//    from each chain's root down, those carrying the most of the body
//    first, as room allows; and only where the humanoid's own bones are
//    too many, its fingers folded into the hands, the tips first.
//  - **Its VRM parts carried across:** glTF Transform drops extensions it
//    doesn't know, so the nodes, materials and pictures the VRM parts name
//    are marked (in their `extras`) before the copy is made, found again
//    after, and the parts written back naming them where they are now;
//    spring chains cut where their bones were folded, MToon's pictures
//    kept (and made KTX2 with the rest).
//
//  VRM 1.0 (`VRMC_vrm`); a 0.x avatar's copy is a plain model still.

import type { Accessor, Document, Node, Primitive, Skin } from '@gltf-transform/core';

type Json = Record<string, any>;

const NodeTag = 'hubNode';
const MaterialTag = 'hubMaterial';
const ImageTag = 'hubImage';
const UseTag = 'hubUse';

//  ---- the file ----

export function glbParts(bytes: Uint8Array): { json: Json; bin: Buffer | null } {
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = b.readUInt32LE(12);
    const json = JSON.parse(b.toString('utf8', 20, 20 + length)) as Json;
    const at = 20 + length;
    const bin = at + 8 <= b.length ? b.subarray(at + 8, at + 8 + b.readUInt32LE(at)) : null;
    return { json, bin };
}

export function glbOf(json: Json, bin: Buffer | null): Buffer {
    const text = Buffer.from(JSON.stringify(json), 'utf8');
    const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const chunks = [Buffer.alloc(8), jsonChunk];
    chunks[0]!.writeUInt32LE(jsonChunk.length, 0);
    chunks[0]!.writeUInt32LE(0x4e4f534a, 4);
    if (bin) {
        const padded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4, 0)]);
        const head = Buffer.alloc(8);
        head.writeUInt32LE(padded.length, 0);
        head.writeUInt32LE(0x004e4942, 4);
        chunks.push(head, padded);
    }
    const body = Buffer.concat(chunks);
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + body.length, 8);
    return Buffer.concat([header, body]);
}

//  ---- before: what the VRM parts name, marked ----

export interface VrmPlan {
    json: Json; //  the original's JSON, as it was
    humanoid: Set<number>; //  nodes
    head: number[]; //  the head's nodes, with its eyes and jaw
    fingers: number[]; //  the humanoid's finger nodes, the first to fold first
    springs: number[][]; //  each spring's joints, root first
}

//  the MToon entries that are pictures, and how each is used
const MToonTextures: Record<string, 'colour' | 'data'> = {
    shadeMultiplyTexture: 'colour',
    shadingShiftTexture: 'data',
    matcapTexture: 'colour',
    rimMultiplyTexture: 'colour',
    //  (not outlineWidthMultiplyTexture: the copy draws no outlines)
    uvAnimationMaskTexture: 'data',
};

const imageOfTexture = (t: Json | undefined): number | undefined => t?.extensions?.KHR_texture_basisu?.source ?? t?.extensions?.EXT_texture_webp?.source ?? t?.source;

function tag(o: Json, key: string, value: unknown): void {
    o.extras = { ...(o.extras && 'object' === typeof o.extras && !Array.isArray(o.extras) ? o.extras : {}), [key]: value };
}

//  The file marked for the copy, and what its VRM parts need; null where
//  it's no VRM 1.0
export function planVrm(bytes: Uint8Array): { bytes: Buffer; plan: VrmPlan } | null {
    const { json, bin } = glbParts(bytes);
    const vrm = json.extensions?.VRMC_vrm as Json | undefined;
    if (!vrm) {
        return null;
    }
    const original = structuredClone(json) as Json;
    const bones = (vrm.humanoid?.humanBones ?? {}) as Record<string, { node: number }>;
    const humanoid = new Set(Object.values(bones).map(b => b.node));
    //  tips, then middles, then the roots of the fingers; thumbs last
    const fingerOrder = (name: string): number => {
        const joint = /Distal$/.test(name) ? 0 : /Intermediate$/.test(name) ? 1 : 2;
        return (name.includes('Thumb') ? 3 : 0) + joint;
    };
    const fingers = Object.keys(bones)
        .filter(name => /(Thumb|Index|Middle|Ring|Little)(Metacarpal|Proximal|Intermediate|Distal)$/.test(name))
        .sort((a, b) => fingerOrder(a) - fingerOrder(b))
        .map(name => bones[name]!.node);
    const head = ['head', 'leftEye', 'rightEye', 'jaw'].flatMap(name => (bones[name] ? [bones[name].node] : []));
    const springs = ((json.extensions?.VRMC_springBone?.springs ?? []) as Json[]).map(s => ((s.joints ?? []) as Json[]).map(j => j.node as number));

    (json.nodes ?? []).forEach((n: Json, i: number) => tag(n, NodeTag, i));
    //  materials MToon dresses, or an expression changes, kept as they are
    const materials = new Set<number>();
    (json.materials ?? []).forEach((m: Json, i: number) => {
        if (m.extensions?.VRMC_materials_mtoon) {
            materials.add(i);
            for (const [entry, use] of Object.entries(MToonTextures)) {
                const image = imageOfTexture(json.textures?.[m.extensions.VRMC_materials_mtoon[entry]?.index]);
                if (undefined !== image && json.images?.[image]) {
                    tag(json.images[image], ImageTag, image);
                    if (!json.images[image].extras[UseTag] || 'colour' === use) {
                        tag(json.images[image], UseTag, use);
                    }
                }
            }
        }
    });
    for (const e of [...Object.values(vrm.expressions?.preset ?? {}), ...Object.values(vrm.expressions?.custom ?? {})] as Json[]) {
        for (const b of [...(e.materialColorBinds ?? []), ...(e.textureTransformBinds ?? [])] as Json[]) {
            materials.add(b.material);
        }
    }
    for (const i of materials) {
        if (json.materials?.[i]) {
            tag(json.materials[i], MaterialTag, i);
        }
    }
    return { bytes: glbOf(json, bin), plan: { json: original, humanoid, head, fingers, springs } };
}

//  how a picture MToon uses is used, as marked; null for any other
export function markedUse(extras: Json | null | undefined): 'colour' | 'data' | null {
    const use = extras?.[UseTag];
    return 'colour' === use || 'data' === use ? use : null;
}

//  a picture MToon uses, kept though nothing glTF Transform knows shows it
export function markedPicture(extras: Json | null | undefined): boolean {
    return 'number' === typeof extras?.[ImageTag];
}

//  a material the VRM parts name, not to be made one with another
export function markedMaterial(extras: Json | null | undefined): boolean {
    return 'number' === typeof extras?.[MaterialTag];
}

//  ---- the bones folded ----

type Mat4 = number[];

//  an affine matrix's inverse
export function invert(m: readonly number[]): Mat4 {
    const [a, b, c, d, e, f, g, h, i] = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!];
    const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e) || 1;
    //  the 3x3's inverse, by columns
    const r = [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det, (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det, (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det];
    const [tx, ty, tz] = [m[12]!, m[13]!, m[14]!];
    return [r[0]!, r[1]!, r[2]!, 0, r[3]!, r[4]!, r[5]!, 0, r[6]!, r[7]!, r[8]!, 0, -(r[0]! * tx + r[3]! * ty + r[6]! * tz), -(r[1]! * tx + r[4]! * ty + r[7]! * tz), -(r[2]! * tx + r[5]! * ty + r[8]! * tz), 1];
}

export interface Folded {
    before: number;
    after: number;
    fingers: number; //  of the humanoid's, folded into the hands
    moved: number; //  bones a clip moves, not the humanoid's, folded all the same
    springJoints: { kept: number; of: number };
}

//  |doc|'s bones (every skin's joints, together) made no more than |limit|,
//  as above; |nodes| its nodes as read, in the file's order. Null where
//  they're within it; throws where even the humanoid's own, less its
//  fingers, and the bones nothing is above are too many
export function foldBones(doc: Document, nodes: readonly Node[], limit: number, plan: VrmPlan | null): Folded | null {
    const root = doc.getRoot();
    const skins = root.listSkins();
    const joints = new Set(skins.flatMap(s => s.listJoints()));
    if (joints.size <= limit) {
        return null;
    }
    const jointAbove = (n: Node): Node | null => {
        for (let p = n.getParentNode(); p; p = p.getParentNode()) {
            if (joints.has(p)) {
                return p;
            }
        }
        return null;
    };
    //  what must stay: the humanoid's, what an animation moves, and the
    //  bones nothing is above (they've nowhere to fold to)
    const moved = new Set(root.listAnimations().flatMap(a => a.listChannels().map(c => c.getTargetNode())));
    const humanoid = new Set([...(plan?.humanoid ?? [])].map(i => nodes[i]).filter((n): n is Node => !!n));
    const kept = new Set([...joints].filter(j => humanoid.has(j) || moved.has(j) || !jointAbove(j)));
    let fingers = 0;
    for (const i of plan?.fingers ?? []) {
        const n = nodes[i];
        if (kept.size <= limit) {
            break;
        }
        if (n && kept.has(n) && !moved.has(n)) {
            kept.delete(n);
            fingers++;
        }
    }
    //  each bone's share of the body: the vertex weights it carries
    const carried = new Map<Node, number>();
    for (const node of root.listNodes()) {
        const skin = node.getSkin();
        if (!skin) {
            continue;
        }
        const list = skin.listJoints();
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            for (const s of prim.listSemantics().filter(x => x.startsWith('JOINTS_'))) {
                const js = prim.getAttribute(s)!;
                const ws = prim.getAttribute(s.replace('JOINTS_', 'WEIGHTS_'));
                if (!ws) {
                    continue;
                }
                const j: number[] = [];
                const w: number[] = [];
                for (let v = 0; v < js.getCount(); v++) {
                    js.getElement(v, j);
                    ws.getElement(v, w);
                    for (let k = 0; k < j.length; k++) {
                        const bone = list[j[k]!];
                        if (bone && w[k]! > 0) {
                            carried.set(bone, (carried.get(bone) ?? 0) + w[k]!);
                        }
                    }
                }
            }
        }
    }
    //  bones a clip moves that aren't the humanoid's (a face's, a twist
    //  bone, a finger's on a model with no plan), the least of the body
    //  first: folded too, where that's what it takes. Their tracks stay,
    //  cheap to play: the node still moves, and whatever is kept below it
    //  with it; only the skin it carried goes to the bone above
    let stilled = 0;
    if (kept.size > limit) {
        const movable = [...kept]
            .filter(j => moved.has(j) && !humanoid.has(j) && jointAbove(j))
            .sort((a, b) => (carried.get(a) ?? 0) - (carried.get(b) ?? 0));
        for (const n of movable) {
            if (kept.size <= limit) {
                break;
            }
            kept.delete(n);
            stilled++;
        }
    }
    if (kept.size > limit) {
        throw new Error(`its bones are ${joints.size}, and even folded as far as they go ${kept.size}, over ${limit}`);
    }

    //  what a bone would carry if kept: its own and every bone's below it
    //  that would fold into it
    const gain = (n: Node): number => {
        let sum = carried.get(n) ?? 0;
        for (const c of n.listChildren()) {
            if (!kept.has(c)) {
                sum += gain(c);
            }
        }
        return sum;
    };
    //  spring bones, from each chain's root down, the most carried first
    const springs = (plan?.springs ?? []).map(s => s.map(i => nodes[i]).filter((n): n is Node => !!n));
    const springJoints = new Set(springs.flat().filter(n => joints.has(n)));
    const next = springs.map(() => 0);
    while (kept.size < limit) {
        let best: { s: number; n: Node; g: number } | null = null;
        springs.forEach((chain, s) => {
            //  past what's kept already, or isn't a bone
            while (next[s]! < chain.length && (kept.has(chain[next[s]!]!) || !joints.has(chain[next[s]!]!))) {
                next[s]!++;
            }
            const n = chain[next[s]!];
            if (n) {
                const g = gain(n);
                if (g > 0 && (!best || g > best.g)) {
                    best = { s, n, g };
                }
            }
        });
        if (!best) {
            break;
        }
        kept.add((best as { n: Node }).n);
    }

    //  each folded bone's place: the nearest kept above it
    const target = (n: Node): Node => {
        for (let p: Node | null = n; p; p = p.getParentNode()) {
            if (kept.has(p)) {
                return p;
            }
        }
        return n; //  (not reached: every bone with none above is kept)
    };
    //  a kept bone's matrix, from a skin that has it, or where it stands
    const bindOf = new Map<Node, number[]>();
    for (const skin of skins) {
        const ibm = skin.getInverseBindMatrices();
        skin.listJoints().forEach((j, k) => {
            if (ibm && !bindOf.has(j)) {
                bindOf.set(j, ibm.getElement(k, []));
            }
        });
    }
    const matrixOf = (n: Node): number[] => bindOf.get(n) ?? invert(n.getWorldMatrix());

    const done = new Set<Accessor>();
    for (const skin of skins) {
        const old = skin.listJoints();
        const fresh: Node[] = [];
        const at = new Map<Node, number>();
        const place = (n: Node): number => {
            if (!at.has(n)) {
                at.set(n, fresh.length);
                fresh.push(n);
            }
            return at.get(n)!;
        };
        //  the kept ones first, in their order, then any a fold adds
        old.filter(j => kept.has(j)).forEach(place);
        const map = old.map(j => place(target(j)));
        //  each joint's matrix in this skin (its own, where it has one)
        const ibm = skin.getInverseBindMatrices();
        const own = new Map(old.map((j, k) => [j, ibm ? ibm.getElement(k, []) : invert(j.getWorldMatrix())]));
        const bind = (n: Node): number[] => own.get(n) ?? matrixOf(n);
        //  where each joint holds a vertex as it stands. Where a folded
        //  bone holds it elsewhere than the one it folds into (a part
        //  modelled bent, and straightened by its bones), the whole skin is
        //  bound anew as it stands. (Until 2026-12-25 only such vertices
        //  were moved, to where their new joints would hold them there: by
        //  joints bound half a turn apart, that's nearly nowhere, and they
        //  flew metres off as soon as the avatar moved)
        const before = old.map(j => multiply(j.getWorldMatrix(), bind(j)));
        const after = fresh.map(j => multiply(j.getWorldMatrix(), bind(j)));
        const anew = before.some((m, k) => !alike(m, after[map[k]!]!));
        const wearers = root.listNodes().filter(n => n.getSkin() === skin);
        const elsewhere = new Set(
            root
                .listNodes()
                .filter(n => n.getMesh() && n.getSkin() !== skin)
                .flatMap(n => n.getMesh()!.listPrimitives().flatMap(p => [p, ...p.listTargets()].flatMap(x => x.listAttributes())))
        );
        for (const node of wearers) {
            for (const prim of node.getMesh()?.listPrimitives() ?? []) {
                refold(doc, prim, map, anew ? before : null, done, elsewhere);
            }
        }
        rebuild(doc, skin, fresh, anew ? n => invert(n.getWorldMatrix()) : bind);
    }
    const after = new Set(skins.flatMap(s => s.listJoints())).size;
    return { before: joints.size, after, fingers, moved: stilled, springJoints: { kept: [...springJoints].filter(n => kept.has(n)).length, of: springJoints.size } };
}

export function multiply(a: readonly number[], b: readonly number[]): Mat4 {
    const out = new Array<number>(16).fill(0);
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) {
                sum += a[k * 4 + r]! * b[c * 4 + k]!;
            }
            out[c * 4 + r] = sum;
        }
    }
    return out;
}

//  |m| applied to (x, y, z), |w| 1 for a point and 0 for a direction
export function apply(m: readonly number[], v: readonly number[], w: number): [number, number, number] {
    return [m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]! + m[12]! * w, m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]! + m[13]! * w, m[2]! * v[0]! + m[6]! * v[1]! + m[10]! * v[2]! + m[14]! * w];
}

//  Whether |a| and |b| put things in the same place, near enough
function alike(a: readonly number[], b: readonly number[]): boolean {
    const size = Math.max(...a.slice(0, 12).map(Math.abs));
    return a.every((x, i) => Math.abs(x - b[i]!) <= (i < 12 ? 1e-4 * size : 1e-5));
}

//  the weighted sum of matrices
export function blend(ms: readonly (readonly number[])[], ws: readonly number[]): Mat4 {
    const out = new Array<number>(16).fill(0);
    ms.forEach((m, i) => m.forEach((x, k) => (out[k]! += x * ws[i]!)));
    return out;
}

//  |prim|'s vertices given to the joints that stay: each one's joints
//  renumbered by |map|, the weights of those made one added, the largest
//  kept, made to sum to one again. |before|, where the skin is bound anew:
//  where each old joint holds a vertex as it stands; the vertex, and what
//  goes with it, is moved there, as every joint then holds it as it is
function refold(doc: Document, prim: Primitive, map: number[], before: Mat4[] | null, done: Set<Accessor>, elsewhere: Set<Accessor>): void {
    const pairs = prim
        .listSemantics()
        .filter(x => x.startsWith('JOINTS_'))
        .map(x => [prim.getAttribute(x)!, prim.getAttribute(x.replace('JOINTS_', 'WEIGHTS_'))] as const)
        .filter((p): p is readonly [Accessor, Accessor] => !!p[1]);
    if (!pairs.length || done.has(pairs[0]![0])) {
        return;
    }
    pairs.forEach(([j]) => done.add(j));
    //  its places, and its shapes' moves of them; those another skin's
    //  parts, or none's, use too are copied first
    const places = before ? [prim, ...prim.listTargets()].flatMap((at, k) =>
        ['POSITION', 'NORMAL', 'TANGENT'].flatMap(name => {
            const a = at.getAttribute(name);
            if (!a || done.has(a)) {
                return [];
            }
            const size = a.getElementSize();
            const values = new Float32Array(a.getCount() * size);
            const el: number[] = [];
            for (let v = 0; v < a.getCount(); v++) {
                values.set(a.getElement(v, el).slice(0, size), v * size);
            }
            const to = elsewhere.has(a) ? doc.createAccessor().setType(a.getType()).setBuffer(a.getBuffer()) : a;
            to.setNormalized(false).setSparse(false).setArray(values);
            if (to !== a) {
                at.setAttribute(name, to);
            }
            done.add(to);
            //  a direction is turned only, kept a length of one; a shape's
            //  move of a place is turned and sized, but not put anywhere
            return [{ values, size, point: 0 === k && 'POSITION' === name, unit: 0 === k && 'POSITION' !== name }];
        })
    ) : [];
    const count = pairs[0]![0].getCount();
    const j: number[] = [];
    const w: number[] = [];
    for (let v = 0; v < count; v++) {
        const sum = new Map<number, number>();
        const was: Mat4[] = [];
        const wasW: number[] = [];
        for (const [js, ws] of pairs) {
            js.getElement(v, j);
            ws.getElement(v, w);
            for (let k = 0; k < j.length; k++) {
                if (w[k]! > 0) {
                    const to = map[j[k]!] ?? 0;
                    sum.set(to, (sum.get(to) ?? 0) + w[k]!);
                    if (before) {
                        was.push(before[j[k]!] ?? before[0]!);
                        wasW.push(w[k]!);
                    }
                }
            }
        }
        const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, pairs.length * 4);
        const total = top.reduce((t, [, x]) => t + x, 0) || 1;
        pairs.forEach(([js, ws], set) => {
            const part = top.slice(set * 4, set * 4 + 4);
            while (part.length < 4) {
                part.push([0, 0]);
            }
            js.setElement(v, part.map(([to]) => to));
            ws.setElement(v, part.map(([, x]) => x / total));
        });
        if (!before) {
            continue;
        }
        //  (one no joint holds is drawn as the first one's)
        const wasTotal = wasW.reduce((t, x) => t + x, 0) || 1;
        const held = was.length ? blend(was, wasW.map(x => x / wasTotal)) : before[0]!;
        for (const { values, size, point, unit } of places) {
            const at = v * size;
            const p = apply(held, [values[at]!, values[at + 1]!, values[at + 2]!], point ? 1 : 0);
            const l = unit ? Math.hypot(...p) || 1 : 1;
            values.set([p[0] / l, p[1] / l, p[2] / l], at);
        }
    }
}

function rebuild(doc: Document, skin: Skin, joints: Node[], matrixOf: (n: Node) => number[]): void {
    const old = skin.getInverseBindMatrices();
    for (const j of skin.listJoints()) {
        skin.removeJoint(j);
    }
    const ibm = doc.createAccessor().setType('MAT4').setArray(new Float32Array(joints.length * 16));
    if (old?.getBuffer()) {
        ibm.setBuffer(old.getBuffer());
    } else {
        ibm.setBuffer(doc.getRoot().listBuffers()[0] ?? null);
    }
    joints.forEach((n, k) => {
        skin.addJoint(n);
        ibm.setElement(k, matrixOf(n));
    });
    skin.setInverseBindMatrices(ibm);
    if (old && old.listParents().every(p => 'Root' === p.propertyType)) {
        old.dispose();
    }
}

//  ---- after: the VRM parts written back ----

//  The copy |glb| with |plan|'s VRM parts, naming its nodes, materials and
//  pictures where they are now; the marks taken off. Throws where a part
//  the avatar can't be without (a humanoid bone) isn't found
export function restoreVrm(glb: Uint8Array, plan: VrmPlan): Buffer {
    const { json, bin } = glbParts(glb);
    const was = plan.json;
    const find = (list: Json[] | undefined, key: string): Map<number, number> => {
        const m = new Map<number, number>();
        (list ?? []).forEach((o, i) => {
            const v = o.extras?.[key];
            if ('number' === typeof v && !m.has(v)) {
                m.set(v, i);
            }
        });
        return m;
    };
    const nodes = find(json.nodes, NodeTag);
    const materials = find(json.materials, MaterialTag);
    const images = find(json.images, ImageTag);
    const node = (i: number): number => {
        const n = nodes.get(i);
        if (undefined === n) {
            throw new Error(`its node ${i}, which its VRM parts name, is gone`);
        }
        return n;
    };
    //  the bones the copy's skins still move
    const bones = new Set<number>((json.skins ?? []).flatMap((s: Json) => s.joints as number[]));

    const vrm = structuredClone(was.extensions.VRMC_vrm) as Json;
    //  its picture for choosers isn't the copy's to show
    if (vrm.meta) {
        delete vrm.meta.thumbnailImage;
    }
    for (const b of Object.values(vrm.humanoid?.humanBones ?? {}) as Json[]) {
        b.node = node(b.node);
    }
    for (const group of ['preset', 'custom']) {
        for (const e of Object.values(vrm.expressions?.[group] ?? {}) as Json[]) {
            if (e.morphTargetBinds) {
                e.morphTargetBinds = (e.morphTargetBinds as Json[]).filter(b => nodes.has(b.node) && undefined !== json.nodes[nodes.get(b.node)!].mesh).map(b => ({ ...b, node: nodes.get(b.node) }));
            }
            for (const key of ['materialColorBinds', 'textureTransformBinds']) {
                if (e[key]) {
                    e[key] = (e[key] as Json[]).filter(b => materials.has(b.material)).map(b => ({ ...b, material: materials.get(b.material) }));
                }
            }
        }
    }
    if (vrm.firstPerson?.meshAnnotations) {
        vrm.firstPerson.meshAnnotations = (vrm.firstPerson.meshAnnotations as Json[]).filter(a => nodes.has(a.node) && undefined !== json.nodes[nodes.get(a.node)!].mesh).map(a => ({ ...a, node: nodes.get(a.node) }));
    }
    json.extensions = { ...(json.extensions ?? {}), VRMC_vrm: vrm };
    const used = new Set<string>([...(json.extensionsUsed ?? []), 'VRMC_vrm']);

    //  spring bones: each chain to where its bones were folded, the last
    //  kept one's child (folded or not) where it points
    const sb = was.extensions.VRMC_springBone as Json | undefined;
    if (sb) {
        const out = structuredClone(sb) as Json;
        const wasBone = new Set<number>((was.skins ?? []).flatMap((s: Json) => s.joints as number[]));
        out.colliders = ((out.colliders ?? []) as Json[]).map(c => ({ ...c, node: node(c.node) }));
        out.springs = ((out.springs ?? []) as Json[])
            .map(s => {
                const joints = s.joints as Json[];
                let k = 0;
                //  kept: a bone still, or never one
                while (k < joints.length && (bones.has(node(joints[k]!.node)) || !wasBone.has(joints[k]!.node))) {
                    k++;
                }
                const kept = joints.slice(0, Math.min(joints.length, k + 1)).map(j => ({ ...j, node: node(j.node) }));
                return { ...s, joints: kept, ...(undefined !== s.center ? { center: node(s.center) } : {}) };
            })
            .filter(s => s.joints.length >= 2);
        json.extensions.VRMC_springBone = out;
        used.add('VRMC_springBone');
    }

    //  MToon, its pictures found again (a texture made for any that only
    //  it shows)
    const samplers = new Map<number, number>();
    const textureFor = (oldTexture: number): number | null => {
        const t = was.textures?.[oldTexture] as Json | undefined;
        const img = images.get(imageOfTexture(t) as number);
        if (!t || undefined === img) {
            return null;
        }
        let sampler: number | undefined;
        if (undefined !== t.sampler && was.samplers?.[t.sampler]) {
            if (!samplers.has(t.sampler)) {
                //  one the copy has already with the same settings, else a copy
                const settings = (x: Json) => JSON.stringify([x.magFilter, x.minFilter, x.wrapS ?? 10497, x.wrapT ?? 10497]);
                const want = settings(was.samplers[t.sampler]);
                let found = ((json.samplers ?? []) as Json[]).findIndex(x => settings(x) === want);
                if (found < 0) {
                    json.samplers = [...(json.samplers ?? []), structuredClone(was.samplers[t.sampler])];
                    found = json.samplers.length - 1;
                }
                samplers.set(t.sampler, found);
            }
            sampler = samplers.get(t.sampler);
        }
        const ktx2 = 'image/ktx2' === json.images[img].mimeType;
        const source = (x: Json) => (ktx2 ? x.extensions?.KHR_texture_basisu?.source : x.source);
        const same = ((json.textures ?? []) as Json[]).findIndex(x => source(x) === img && x.sampler === sampler);
        if (same >= 0) {
            return same;
        }
        json.textures = [...(json.textures ?? []), { ...(undefined !== sampler ? { sampler } : {}), ...(ktx2 ? { extensions: { KHR_texture_basisu: { source: img } } } : { source: img }) }];
        return json.textures.length - 1;
    };
    for (const [oldIndex, newIndex] of materials) {
        const m = was.materials?.[oldIndex]?.extensions?.VRMC_materials_mtoon as Json | undefined;
        if (!m) {
            continue;
        }
        const mtoon = structuredClone(m) as Json;
        //  no outlines at Low: a second drawing of each part, and on a
        //  simplified surface the outline's shell shows through it in patches
        mtoon.outlineWidthMode = 'none';
        delete mtoon.outlineWidthMultiplyTexture;
        for (const entry of Object.keys(MToonTextures)) {
            if (mtoon[entry]) {
                const t = textureFor(mtoon[entry].index);
                if (null === t) {
                    delete mtoon[entry];
                } else {
                    mtoon[entry].index = t;
                }
            }
        }
        const material = json.materials[newIndex];
        material.extensions = { ...(material.extensions ?? {}), VRMC_materials_mtoon: mtoon };
        used.add('VRMC_materials_mtoon');
        if (JSON.stringify(mtoon).includes('KHR_texture_transform')) {
            used.add('KHR_texture_transform');
        }
    }

    //  node constraints (a twist bone turning with its arm), sources found
    (was.nodes ?? []).forEach((n: Json, i: number) => {
        const c = n.extensions?.VRMC_node_constraint as Json | undefined;
        const at = nodes.get(i);
        if (!c || undefined === at) {
            return;
        }
        const out = structuredClone(c) as Json;
        for (const kind of Object.values(out.constraint ?? {}) as Json[]) {
            if ('number' === typeof kind.source) {
                const s = nodes.get(kind.source);
                if (undefined === s) {
                    return;
                }
                kind.source = s;
            }
        }
        json.nodes[at].extensions = { ...(json.nodes[at].extensions ?? {}), VRMC_node_constraint: out };
        used.add('VRMC_node_constraint');
    });

    //  the marks taken off
    for (const list of [json.nodes, json.materials, json.images] as (Json[] | undefined)[]) {
        for (const o of list ?? []) {
            if (o.extras) {
                for (const key of [NodeTag, MaterialTag, ImageTag, UseTag]) {
                    delete o.extras[key];
                }
                if (0 === Object.keys(o.extras).length) {
                    delete o.extras;
                }
            }
        }
    }
    json.extensionsUsed = [...used];
    return glbOf(json, bin);
}
