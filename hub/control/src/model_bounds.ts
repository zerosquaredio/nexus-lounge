//  A model's real size: the box round its meshes, as its default scene
//  places them (each node's translation, rotation, scale or matrix down the
//  tree, applied to its meshes' positions' bounds, which glTF requires a
//  model to state). So a built thing wearing it can be given the model's
//  own proportions (building.ts), and what the hub thinks of its size is
//  what people see: a table as tall as it's drawn, things on it resting on
//  it. One with bones is measured as they hold it when nothing plays (its own
//  shape may be in other units, or lying down); morph targets aren't followed.

export type Mat = number[];
//  the least and the most of each of x, y and z
export interface Box {
    lo: number[];
    hi: number[];
}

export const Identity: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiply(a: Mat, b: Mat): Mat {
    const out = new Array<number>(16).fill(0);
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
            let s = 0;
            for (let k = 0; k < 4; k++) {
                s += a[k * 4 + r]! * b[c * 4 + k]!;
            }
            out[c * 4 + r] = s;
        }
    }
    return out;
}

//  a node's own transform, column-major as glTF's matrix is
function local(node: Record<string, unknown>): Mat {
    if (Array.isArray(node.matrix) && 16 === node.matrix.length && node.matrix.every(n => 'number' === typeof n)) {
        return node.matrix as number[];
    }
    const [tx, ty, tz] = (Array.isArray(node.translation) ? node.translation : [0, 0, 0]) as number[];
    const [qx, qy, qz, qw] = (Array.isArray(node.rotation) ? node.rotation : [0, 0, 0, 1]) as number[];
    const [sx, sy, sz] = (Array.isArray(node.scale) ? node.scale : [1, 1, 1]) as number[];
    const x2 = qx! + qx!, y2 = qy! + qy!, z2 = qz! + qz!;
    const xx = qx! * x2, xy = qx! * y2, xz = qx! * z2;
    const yy = qy! * y2, yz = qy! * z2, zz = qz! * z2;
    const wx = qw! * x2, wy = qw! * y2, wz = qw! * z2;
    return [
        (1 - (yy + zz)) * sx!, (xy + wz) * sx!, (xz - wy) * sx!, 0,
        (xy - wz) * sy!, (1 - (xx + zz)) * sy!, (yz + wx) * sy!, 0,
        (xz + wy) * sz!, (yz - wx) * sz!, (1 - (xx + yy)) * sz!, 0,
        tx!, ty!, tz!, 1,
    ];
}

//  |box| made to hold what |lo| to |hi| is, placed by |m|
export function spread(box: Box, m: Mat, lo: readonly number[], hi: readonly number[]): void {
    for (let c = 0; c < 8; c++) {
        const v = [c & 1 ? hi[0]! : lo[0]!, c & 2 ? hi[1]! : lo[1]!, c & 4 ? hi[2]! : lo[2]!];
        for (let r = 0; r < 3; r++) {
            const w = m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]! + m[12 + r]!;
            box.lo[r] = Math.min(box.lo[r]!, w);
            box.hi[r] = Math.max(box.hi[r]!, w);
        }
    }
}

//  The model's size in its own units (metres, as glTF's are), width (x),
//  height (y) and depth (z); null when it can't be read
export function modelSize(glb: Buffer): { x: number; y: number; z: number } | null {
    const box = boxOfModel(glb);
    const [x, y, z] = [0, 1, 2].map(i => (box ? box.hi[i]! - box.lo[i]! : 0)) as [number, number, number];
    return x > 0 && y > 0 && z > 0 ? { x, y, z } : null;
}

interface Gltf {
    scene?: number;
    scenes?: { nodes?: number[] }[];
    nodes?: Record<string, unknown>[];
    meshes?: { primitives?: { attributes?: Record<string, number> }[] }[];
    skins?: { joints?: number[]; inverseBindMatrices?: number }[];
    accessors?: { bufferView?: number; byteOffset?: number; componentType?: number; count?: number; type?: string; normalized?: boolean; sparse?: unknown; min?: number[]; max?: number[] }[];
    bufferViews?: { buffer?: number; byteOffset?: number; byteStride?: number; extensions?: unknown }[];
}

const Reads: Record<number, { bytes: number; most: number; of: (d: DataView, at: number) => number }> = {
    5120: { bytes: 1, most: 127, of: (d, at) => d.getInt8(at) },
    5121: { bytes: 1, most: 255, of: (d, at) => d.getUint8(at) },
    5122: { bytes: 2, most: 32767, of: (d, at) => d.getInt16(at, true) },
    5123: { bytes: 2, most: 65535, of: (d, at) => d.getUint16(at, true) },
    5126: { bytes: 4, most: 1, of: (d, at) => d.getFloat32(at, true) },
};
const Wide: Record<string, number> = { VEC3: 3, VEC4: 4, MAT4: 16 };

//  What accessor |n| holds, one row after another, from the file's own part
//  |bin|; null where it's packed some way this doesn't read
function rowsOf(j: Gltf, bin: DataView, n: number | undefined): { count: number; wide: number; at: (row: number, k: number) => number } | null {
    const a = undefined === n ? undefined : j.accessors?.[n];
    const v = undefined === a?.bufferView ? undefined : j.bufferViews?.[a.bufferView];
    const read = Reads[a?.componentType ?? 0];
    const wide = Wide[a?.type ?? ''];
    if (!a || !v || !read || !wide || a.sparse || v.buffer || v.extensions) {
        return null;
    }
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = v.byteStride ?? wide * read.bytes;
    const by = a.normalized ? read.most : 1;
    return { count: a.count ?? 0, wide, at: (row, k) => read.of(bin, start + row * stride + k * read.bytes) / by };
}

//  |box| made to hold a shape as the bones |bones| (each its place, and how
//  the shape lay to it when bound) hold it; false where it can't be read
function spreadHeld(box: Box, j: Gltf, bin: DataView, attributes: Record<string, number>, bones: Mat[]): boolean {
    const [at, joint, weight] = ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map(k => rowsOf(j, bin, attributes[k]));
    if (!at || !joint || !weight || joint.count !== at.count || weight.count !== at.count) {
        return false;
    }
    const own: Box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    for (let i = 0; i < at.count; i++) {
        const [x, y, z] = [at.at(i, 0), at.at(i, 1), at.at(i, 2)];
        const w = [0, 0, 0];
        let all = 0;
        for (let k = 0; k < 4; k++) {
            const much = weight.at(i, k);
            const m = much ? bones[joint.at(i, k)] : undefined;
            if (!m) {
                continue;
            }
            all += much;
            for (let r = 0; r < 3; r++) {
                w[r]! += much * (m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!);
            }
        }
        for (let r = 0; all && r < 3; r++) {
            own.lo[r] = Math.min(own.lo[r]!, w[r]! / all);
            own.hi[r] = Math.max(own.hi[r]!, w[r]! / all);
        }
    }
    if (!own.lo.every((l, i) => Number.isFinite(own.hi[i]! - l))) {
        return false;
    }
    spread(box, Identity, own.lo, own.hi);
    return true;
}

//  The box itself, flat or not; null when it can't be read
export function boxOfModel(glb: Buffer): Box | null {
    try {
        if (glb.length < 20 || 'glTF' !== glb.toString('latin1', 0, 4)) {
            return null;
        }
        const length = glb.readUInt32LE(12);
        const j = JSON.parse(glb.toString('utf8', 20, 20 + length)) as Gltf;
        const bin = new DataView(glb.buffer, glb.byteOffset + Math.min(28 + length, glb.length));
        const nodes = j.nodes ?? [];
        const roots = j.scenes?.[j.scene ?? 0]?.nodes ?? nodes.map((_, i) => i);
        const box: Box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
        const placed = new Map<number, Mat>();
        const held: { attributes: Record<string, number>; skin: number; m: Mat; lo: number[]; hi: number[] }[] = [];
        const walk = (i: number, parent: Mat) => {
            const node = nodes[i];
            if (!node || placed.has(i) || placed.size > 10_000) {
                return;
            }
            const m = multiply(parent, local(node));
            placed.set(i, m);
            const mesh = 'number' === typeof node.mesh ? j.meshes?.[node.mesh] : undefined;
            for (const p of mesh?.primitives ?? []) {
                const a = 'number' === typeof p.attributes?.POSITION ? j.accessors?.[p.attributes.POSITION] : undefined;
                if (!a?.min || !a.max || a.min.length < 3 || a.max.length < 3) {
                    continue;
                }
                if ('number' === typeof node.skin) {
                    held.push({ attributes: p.attributes!, skin: node.skin, m, lo: a.min, hi: a.max });
                } else {
                    spread(box, m, a.min, a.max);
                }
            }
            for (const c of (Array.isArray(node.children) ? node.children : []) as number[]) {
                walk(c, m);
            }
        };
        for (const r of roots) {
            walk(r, Identity);
        }
        //  (their bones' places known, all of them walked)
        const bones = new Map<number, Mat[]>();
        for (const h of held) {
            if (!bones.has(h.skin)) {
                const skin = j.skins?.[h.skin];
                const bound = rowsOf(j, bin, skin?.inverseBindMatrices);
                bones.set(h.skin, (skin?.joints ?? []).map((n, i) => multiply(placed.get(n) ?? Identity, bound && i < bound.count ? Identity.map((_, k) => bound.at(i, k)) : Identity)));
            }
            if (!spreadHeld(box, j, bin, h.attributes, bones.get(h.skin)!)) {
                spread(box, h.m, h.lo, h.hi);
            }
        }
        return box.lo.every((l, i) => Number.isFinite(box.hi[i]! - l)) ? box : null;
    } catch {
        return null;
    }
}
