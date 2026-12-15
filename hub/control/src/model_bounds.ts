//  A model's real size: the box round its meshes, as its default scene
//  places them (each node's translation, rotation, scale or matrix down the
//  tree, applied to its meshes' positions' bounds, which glTF requires a
//  model to state). So a built thing wearing it can be given the model's
//  own proportions (building.ts), and what the hub thinks of its size is
//  what people see: a table as tall as it's drawn, things on it resting on
//  it. Skins and morph targets aren't followed: a model's resting shape.

type Mat = number[];

const Identity: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a: Mat, b: Mat): Mat {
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

//  The model's size in its own units (metres, as glTF's are), width (x),
//  height (y) and depth (z); null when it can't be read
export function modelSize(glb: Buffer): { x: number; y: number; z: number } | null {
    try {
        if (glb.length < 20 || 'glTF' !== glb.toString('latin1', 0, 4)) {
            return null;
        }
        const length = glb.readUInt32LE(12);
        const j = JSON.parse(glb.toString('utf8', 20, 20 + length)) as {
            scene?: number;
            scenes?: { nodes?: number[] }[];
            nodes?: Record<string, unknown>[];
            meshes?: { primitives?: { attributes?: { POSITION?: number } }[] }[];
            accessors?: { min?: number[]; max?: number[] }[];
        };
        const nodes = j.nodes ?? [];
        const roots = j.scenes?.[j.scene ?? 0]?.nodes ?? nodes.map((_, i) => i);
        const lo = [Infinity, Infinity, Infinity];
        const hi = [-Infinity, -Infinity, -Infinity];
        const seen = new Set<number>();
        const walk = (i: number, parent: Mat) => {
            const node = nodes[i];
            if (!node || seen.has(i) || seen.size > 10_000) {
                return;
            }
            seen.add(i);
            const m = multiply(parent, local(node));
            const mesh = 'number' === typeof node.mesh ? j.meshes?.[node.mesh] : undefined;
            for (const p of mesh?.primitives ?? []) {
                const a = 'number' === typeof p.attributes?.POSITION ? j.accessors?.[p.attributes.POSITION] : undefined;
                if (!a?.min || !a.max || a.min.length < 3 || a.max.length < 3) {
                    continue;
                }
                for (let c = 0; c < 8; c++) {
                    const v = [c & 1 ? a.max[0]! : a.min[0]!, c & 2 ? a.max[1]! : a.min[1]!, c & 4 ? a.max[2]! : a.min[2]!];
                    for (let r = 0; r < 3; r++) {
                        const w = m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]! + m[12 + r]!;
                        lo[r] = Math.min(lo[r]!, w);
                        hi[r] = Math.max(hi[r]!, w);
                    }
                }
            }
            for (const c of (Array.isArray(node.children) ? node.children : []) as number[]) {
                walk(c, m);
            }
        };
        for (const r of roots) {
            walk(r, Identity);
        }
        const size = { x: hi[0]! - lo[0]!, y: hi[1]! - lo[1]!, z: hi[2]! - lo[2]! };
        return [size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0) ? size : null;
    } catch {
        return null;
    }
}
