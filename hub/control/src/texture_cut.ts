//  One of a model's textures taken out of its full file (build_textures.md, step
//  B), to be painted on something else: which material is where someone pointed,
//  whether its pictures repeat, how large one copy lies on the model, and its
//  pictures themselves, in the sizes the views ask for. Pure work on bytes, run
//  in a worker (texture_cut_worker.ts) under the hub's limits (texture_cuts.ts).

import { Logger, NodeIO, type Document, type Material, type Node, type Primitive, type Texture, TextureInfo } from '@gltf-transform/core';
import { ALL_EXTENSIONS, type Transform } from '@gltf-transform/extensions';
import jpeg from 'jpeg-js';
import { decode, type Pixels, shrink } from './cutdown.ts';
import { type Mat, multiply } from './model_bounds.ts';

//  the sizes its pictures are made in, pixels a side: the larger ones only
//  where the model's own are
export const TextureSides = [512, 1024, 2048] as const;
const Quality = { colour: 88, bumps: 92, rough: 88 } as const;
export type PictureOf = keyof typeof Quality;

//  Of what's pointed at: the point and which way it faces, both as the model's
//  file has them; or its material, where that's known
export interface TextureOrder {
    at?: number[];
    way?: number[];
    m?: number;
    //  how many metres one of its units is, as it stands there
    size?: number;
}
//  A square of a sheet that doesn't repeat: where, and how wide, of the sheet
//  in |PatchGrid| steps along its longer side
export type Patch = [number, number, number];
export const PatchGrid = 256;
export const textureId = (m: number, patch?: Patch): string => (patch ? `${m}:${patch.join(',')}` : String(m));
export interface TakenTexture {
    m: number;
    patch?: Patch;
    //  how much of the model one copy covers, in its units: across and up
    metres: [number, number];
    //  all its colours together, #rrggbb
    colour: string;
    //  how it takes the light, all over (with |rough|'s pictures: where each)
    finish: { metal: number; rough: number };
    pictures: { of: PictureOf; side: number; body: Uint8Array }[];
}
//  why not: it has no picture, or it's a sheet of pieces that doesn't repeat,
//  with no point said to take a patch at, or too small a piece there
export type NoTexture = { no: 'plain' | 'sheet' | 'small' | 'nothing'; m?: number };

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const srgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

type V3 = [number, number, number];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const long = (a: V3): number => Math.hypot(a[0], a[1], a[2]);

const moved = (m: Mat, x: number, y: number, z: number): V3 => [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];

//  ---- a model's surfaces ----

interface Piece {
    prim: Primitive;
    //  where each of its corners is, as the model stands when nothing plays
    at: Float32Array;
    corners: ArrayLike<number>;
}

//  Each shape of |doc|'s, where its scene has it; of |only| one material
function* pieces(doc: Document, only?: Material): Generator<Piece> {
    const root = doc.getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    const nodes: Node[] = [];
    scene?.traverse(n => nodes.push(n));
    for (const node of nodes) {
        const skin = node.getSkin();
        const bones = skin?.listJoints().map((j, i) => {
            const bind = skin.getInverseBindMatrices()?.getElement(i, []);
            return bind ? multiply(j.getWorldMatrix(), bind) : j.getWorldMatrix();
        });
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            const from = prim.getAttribute('POSITION');
            if (!from || 4 !== prim.getMode() || (only && prim.getMaterial() !== only)) {
                continue;
            }
            const count = from.getCount();
            const at = new Float32Array(count * 3);
            const joints = bones && prim.getAttribute('JOINTS_0');
            const weights = bones && prim.getAttribute('WEIGHTS_0');
            const world = node.getWorldMatrix() as Mat;
            const [p, j, w] = [[0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
            for (let i = 0; i < count; i++) {
                from.getElement(i, p);
                if (joints && weights) {
                    joints.getElement(i, j);
                    weights.getElement(i, w);
                    for (let k = 0; k < 4; k++) {
                        const bone = w[k]! > 0 ? bones![j[k]!] : undefined;
                        if (bone) {
                            moved(bone as Mat, p[0]!, p[1]!, p[2]!).forEach((v, c) => (at[i * 3 + c]! += v * w[k]!));
                        }
                    }
                } else {
                    at.set(moved(world, p[0]!, p[1]!, p[2]!), i * 3);
                }
            }
            yield { prim, at, corners: prim.getIndices()?.getArray() ?? Uint32Array.from({ length: count }, (_, i) => i) };
        }
    }
}

const cornerOf = (p: Piece, i: number): V3 => {
    const c = p.corners[i]! * 3;
    return [p.at[c]!, p.at[c + 1]!, p.at[c + 2]!];
};

//  How far |p| is from the triangle |a|, |b|, |c| (squared)
function farFrom(p: V3, a: V3, b: V3, c: V3): number {
    const [ab, ac, ap] = [minus(b, a), minus(c, a), minus(p, a)];
    const n = cross(ab, ac);
    const nn = dot(n, n);
    if (nn > 0) {
        const v = dot(cross(ap, ac), n) / nn;
        const w = dot(cross(ab, ap), n) / nn;
        if (v >= 0 && w >= 0 && v + w <= 1) {
            return dot(ap, n) ** 2 / nn;
        }
    }
    let least = Infinity;
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
        const way = minus(to, from);
        const along = Math.max(0, Math.min(1, dot(minus(p, from), way) / (dot(way, way) || 1)));
        const off: V3 = [p[0] - from[0] - way[0] * along, p[1] - from[1] - way[1] * along, p[2] - from[2] - way[2] * along];
        least = Math.min(least, dot(off, off));
    }
    return least;
}

//  The triangle whose surface is nearest |at|, those facing |way| first; of
//  |only| one material
interface Near {
    piece: Piece;
    i: number;
}
function nearest(doc: Document, at: V3, way: V3 | null, only?: Material): Near | null {
    let best: Near | null = null;
    let least = Infinity;
    for (const p of pieces(doc, only)) {
        for (let i = 0; i + 2 < p.corners.length; i += 3) {
            const [a, b, c] = [cornerOf(p, i), cornerOf(p, i + 1), cornerOf(p, i + 2)];
            let far = farFrom(at, a, b, c);
            if (far >= least) {
                continue;
            }
            if (way) {
                const n = cross(minus(b, a), minus(c, a));
                //  (either side of it: some are seen from both) one across it
                //  counts as further off than it is
                far *= 1 + 8 * (1 - Math.abs(dot(n, way)) / (long(n) * long(way) || 1));
            }
            if (far < least) {
                least = far;
                best = { piece: p, i };
            }
        }
    }
    return best;
}

//  ---- how its pictures lie on it ----

export interface Lying {
    //  how much of the surface is of pieces longer than one copy of the picture,
    //  across and up (0 to 1)
    over: [number, number];
    //  how much of the model one copy covers
    metres: [number, number];
}

//  One shape's corners as they lie on |info|'s picture, and which of its pieces
//  each is of
function unwrap(p: Piece, info: TextureInfo): { laid: Float32Array; top: (i: number) => number } | null {
    const set = info.getExtension<Transform>('KHR_texture_transform');
    const [sx, sy] = set?.getScale() ?? [1, 1];
    const turn = set?.getRotation() ?? 0;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const [ox, oy] = set?.getOffset() ?? [0, 0];
    const uv = p.prim.getAttribute(`TEXCOORD_${set?.getTexCoord() ?? info.getTexCoord()}`);
    if (!uv) {
        return null;
    }
    const count = uv.getCount();
    const laid = new Float32Array(count * 2);
    const to = [0, 0];
    //  corners in the same spot on both are one: a piece goes on across them
    const same = new Map<string, number>();
    const on = new Uint32Array(count);
    const top = (i: number): number => {
        while (on[i] !== i) {
            i = on[i] = on[on[i]!]!;
        }
        return i;
    };
    for (let i = 0; i < count; i++) {
        uv.getElement(i, to);
        const [u, v] = [to[0]! * sx, to[1]! * sy];
        laid[i * 2] = cos * u + sin * v + ox;
        laid[i * 2 + 1] = cos * v - sin * u + oy;
        const key = `${laid[i * 2]!.toFixed(4)} ${laid[i * 2 + 1]!.toFixed(4)} ${p.at[i * 3]!.toPrecision(5)} ${p.at[i * 3 + 1]!.toPrecision(5)} ${p.at[i * 3 + 2]!.toPrecision(5)}`;
        const first = same.get(key);
        on[i] = first ?? i;
        if (undefined === first) {
            same.set(key, i);
        }
    }
    for (let i = 0; i + 2 < p.corners.length; i += 3) {
        on[top(p.corners[i + 1]!)] = top(p.corners[i]!);
        on[top(p.corners[i + 2]!)] = top(p.corners[i]!);
    }
    return { laid, top };
}

//  How |info|'s picture lies on all that's made of |material|; or on |one| of
//  its pieces alone
export function lying(doc: Document, material: Material, info: TextureInfo, one?: Near): Lying | null {
    let whole = 0;
    let told = 0;
    const logs = [0, 0];
    const over: [number, number] = [0, 0];
    for (const p of one ? [one.piece] : pieces(doc, material)) {
        const open = unwrap(p, info);
        if (!open) {
            continue;
        }
        const { laid, top } = open;
        const mine = one && top(p.corners[one.i]!);
        const found = new Map<number, { lo: V3; hi: V3; area: number }>();
        for (let i = 0; i + 2 < p.corners.length; i += 3) {
            if (undefined !== mine && top(p.corners[i]!) !== mine) {
                continue;
            }
            const [a, b, c] = [cornerOf(p, i), cornerOf(p, i + 1), cornerOf(p, i + 2)];
            const [e, f] = [minus(b, a), minus(c, a)];
            const area = long(cross(e, f)) / 2;
            const at = [0, 1, 2].map(k => p.corners[i + k]! * 2);
            const [du, dv, eu, ev] = [laid[at[1]!]! - laid[at[0]!]!, laid[at[1]! + 1]! - laid[at[0]! + 1]!, laid[at[2]!]! - laid[at[0]!]!, laid[at[2]! + 1]! - laid[at[0]! + 1]!];
            const det = du * ev - eu * dv;
            whole += area;
            if (!(area > 0) || !(Math.abs(det) > 1e-12)) {
                continue;
            }
            const across = long([0, 1, 2].map(k => (e[k]! * ev - f[k]! * dv) / det) as V3);
            const up = long([0, 1, 2].map(k => (f[k]! * du - e[k]! * eu) / det) as V3);
            if (across > 0 && up > 0) {
                told += area;
                logs[0]! += area * Math.log(across);
                logs[1]! += area * Math.log(up);
            }
            const key = top(p.corners[i]!);
            const piece = found.get(key) ?? { lo: [Infinity, Infinity, 0], hi: [-Infinity, -Infinity, 0], area: 0 };
            piece.area += area;
            for (const k of at) {
                for (const c of [0, 1]) {
                    piece.lo[c] = Math.min(piece.lo[c]!, laid[k + c]!);
                    piece.hi[c] = Math.max(piece.hi[c]!, laid[k + c]!);
                }
            }
            found.set(key, piece);
        }
        for (const x of found.values()) {
            for (const c of [0, 1]) {
                if (x.hi[c]! - x.lo[c]! > 1.05) {
                    over[c]! += x.area;
                }
            }
        }
    }
    return told > 0 ? { over: [over[0] / whole, over[1] / whole], metres: [Math.exp(logs[0]! / told), Math.exp(logs[1]! / told)] } : null;
}

//  How much more |p| changes where its edges meet than it does inside, across
//  and up: about 1 for one made to repeat
export function seams(p: Pixels): [number, number] {
    const apart = (i: number, j: number): number => Math.abs(p.rgba[i * 4]! - p.rgba[j * 4]!) + Math.abs(p.rgba[i * 4 + 1]! - p.rgba[j * 4 + 1]!) + Math.abs(p.rgba[i * 4 + 2]! - p.rgba[j * 4 + 2]!);
    const { width: w, height: h } = p;
    const of = (lines: number, along: number, at: (line: number, k: number) => number): number => {
        const between = (a: number, b: number): number => {
            let sum = 0;
            for (let k = 0; k < along; k++) {
                sum += apart(at(a, k), at(b, k));
            }
            return sum / along;
        };
        const inside = Array.from({ length: 32 }, (_, i) => Math.floor(((i + 0.5) * (lines - 1)) / 32)).map(i => between(i, i + 1)).sort((a, b) => a - b);
        return between(lines - 1, 0) / (inside[24]! + 1);
    };
    return [of(w, h, (x, y) => y * w + x), of(h, w, (y, x) => y * w + x)];
}

//  ---- a patch of a sheet ----

//  the widest a patch is, in metres as it's seen, or twice the least dots,
//  where those are wider (a street's coarse walls); the least of the sheet, in
//  steps, and the least dots
const PatchMetres = 0.5;
const PatchLeast = 6;
const PatchDots = 32;
const PatchSnap = 8;
//  how much of it its far edge is blended over, so that it carries on
const PatchBlend = 0.25;

//  The largest square of the piece at |near| that has |at| in it, no wider than
//  |most| steps: the middle one, where there are several. In steps of a sheet |w|
//  by |h| of them
function squareAt(near: Near, info: TextureInfo, at: V3, w: number, h: number, most: number): Patch | null {
    const open = unwrap(near.piece, info);
    if (!open) {
        return null;
    }
    const { laid, top } = open;
    const { corners } = near.piece;
    const mine = top(corners[near.i]!);
    const steps = (i: number): [number, number] => [laid[corners[i]! * 2]! * w, laid[corners[i]! * 2 + 1]! * h];
    const tris: [number, number][][] = [];
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (let i = 0; i + 2 < corners.length; i += 3) {
        if (top(corners[i]!) === mine) {
            const t = [steps(i), steps(i + 1), steps(i + 2)];
            tris.push(t);
            for (const p of t) {
                for (const c of [0, 1]) {
                    lo[c] = Math.min(lo[c]!, Math.floor(p[c]!));
                    hi[c] = Math.max(hi[c]!, Math.ceil(p[c]!));
                }
            }
        }
    }
    const [wide, high] = [hi[0]! - lo[0]!, hi[1]! - lo[1]!];
    if (!(wide > 0 && high > 0 && wide <= 4 * PatchGrid && high <= 4 * PatchGrid)) {
        return null;
    }
    //  the steps whose middles are on it
    const on = new Uint8Array(wide * high);
    for (const [a, b, c] of tris as [[number, number], [number, number], [number, number]][]) {
        const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        if (!area) {
            continue;
        }
        for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y < Math.max(a[1], b[1], c[1]); y++) {
            for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x < Math.max(a[0], b[0], c[0]); x++) {
                const [px, py] = [x + 0.5, y + 0.5];
                const v = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area;
                const u = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
                if (v >= -0.001 && u >= -0.001 && v + u <= 1.001) {
                    on[(y - lo[1]!) * wide + x - lo[0]!] = 1;
                }
            }
        }
    }
    //  where |at| is on it
    const [a, b, c] = [cornerOf(near.piece, near.i), cornerOf(near.piece, near.i + 1), cornerOf(near.piece, near.i + 2)];
    const n = cross(minus(b, a), minus(c, a));
    const nn = dot(n, n) || 1;
    const v = Math.max(0, Math.min(1, dot(cross(minus(at, a), minus(c, a)), n) / nn));
    const u = Math.max(0, Math.min(1 - v, dot(cross(minus(b, a), minus(at, a)), n) / nn));
    const [pa, pb, pc] = [steps(near.i), steps(near.i + 1), steps(near.i + 2)];
    const [px, py] = [0, 1].map(k => Math.floor(pa[k]! + v * (pb[k]! - pa[k]!) + u * (pc[k]! - pa[k]!)) - lo[k]!) as [number, number];
    //  (two clicks side by side: the same one, where it's wide enough)
    const [mx, my] = [px + lo[0]!, py + lo[1]!].map((v, k) => Math.round(v / PatchSnap) * PatchSnap - lo[k]!) as [number, number];
    //  the largest square whose far corner is each step
    const size = new Uint16Array(wide * high);
    let best: { x: number; y: number; side: number; off: number } | null = null;
    for (let y = 0; y < high; y++) {
        for (let x = 0; x < wide; x++) {
            const i = y * wide + x;
            if (!on[i]) {
                continue;
            }
            const side = Math.min(most, x && y ? 1 + Math.min(size[i - 1]!, size[i - wide]!, size[i - wide - 1]!) : 1);
            size[i] = x && y ? 1 + Math.min(size[i - 1]!, size[i - wide]!, size[i - wide - 1]!) : 1;
            if (x >= px && y >= py && x - side < px && y - side < py) {
                const off = Math.abs(x + 0.5 - side / 2 - mx) + Math.abs(y + 0.5 - side / 2 - my);
                if (!best || side > best.side || (side === best.side && off < best.off)) {
                    best = { x: x - side + 1, y: y - side + 1, side, off };
                }
            }
        }
    }
    const within = (i: number, of: number): number => ((i % of) + of) % of;
    return best && best.side >= PatchLeast ? [within(best.x + lo[0]!, w), within(best.y + lo[1]!, h), best.side] : null;
}

//  |patch| of |p|, a picture of a sheet |w| by |h| steps: made to repeat, its far
//  edges blended into its near ones (as strong there as elsewhere)
export function patched(p: Pixels, [x0, y0, side]: Patch, w: number, h: number): Pixels {
    const [fw, fh] = [Math.max(2, Math.floor((side * p.width) / w)), Math.max(2, Math.floor((side * p.height) / h))];
    const [ox, oy] = [Math.round((x0 * p.width) / w), Math.round((y0 * p.height) / h)];
    const cut = new Uint8Array(fw * fh * 4);
    for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
            const from = (((oy + y) % p.height) * p.width + ((ox + x) % p.width)) * 4;
            cut.set(p.rgba.subarray(from, from + 4), (y * fw + x) * 4);
        }
    }
    const whole = { width: fw, height: fh, rgba: cut };
    const middle = mean(whole).map(v => v * 255);
    //  across, then up
    const fold = (q: Pixels, across: boolean): Pixels => {
        const long = across ? q.width : q.height;
        const over = Math.max(1, Math.floor(long * PatchBlend));
        const keep = long - over;
        const out = across ? { width: keep, height: q.height } : { width: q.width, height: keep };
        const rgba = new Uint8Array(out.width * out.height * 4);
        for (let y = 0; y < out.height; y++) {
            for (let x = 0; x < out.width; x++) {
                const along = across ? x : y;
                const i = (y * q.width + x) * 4;
                const j = across ? i + keep * 4 : i + keep * q.width * 4;
                const k = along < over ? along / over : 1;
                const s = k * k * (3 - 2 * k);
                const even = Math.hypot(s, 1 - s);
                for (let c = 0; c < 4; c++) {
                    const v = s < 1 ? s * q.rgba[i + c]! + (1 - s) * q.rgba[j + c]! : q.rgba[i + c]!;
                    const m = c < 3 ? middle[c]! : 255;
                    rgba[(y * out.width + x) * 4 + c] = Math.round(Math.max(0, Math.min(255, s < 1 ? m + (v - m) / even : v)));
                }
            }
        }
        return { ...out, rgba };
    };
    return fold(fold(whole, true), false);
}

//  |p|'s light and dark evened out, across it: what's painted into a sheet of
//  the light on its model would show as blotches, over and over
const EvenSide = 32;
export function evened(p: Pixels): Pixels {
    const small = new Float64Array(EvenSide * EvenSide);
    const counts = new Float64Array(EvenSide * EvenSide);
    const light = (i: number): number => 0.3 * p.rgba[i]! + 0.59 * p.rgba[i + 1]! + 0.11 * p.rgba[i + 2]! + 1;
    for (let y = 0; y < p.height; y++) {
        for (let x = 0; x < p.width; x++) {
            const k = Math.floor((y * EvenSide) / p.height) * EvenSide + Math.floor((x * EvenSide) / p.width);
            small[k]! += light((y * p.width + x) * 4);
            counts[k]!++;
        }
    }
    let soft = small.map((v, k) => (counts[k] ? v / counts[k]! : 0));
    const all = soft.reduce((a, v) => a + v, 0) / (counts.filter(n => n).length || 1);
    soft = soft.map(v => v || all);
    const at = (a: Float64Array, x: number, y: number): number => a[((y + EvenSide) % EvenSide) * EvenSide + ((x + EvenSide) % EvenSide)]!;
    for (let pass = 0; pass < 2; pass++) {
        const was = soft;
        soft = was.map((_, k) => {
            let sum = 0;
            for (let dy = -3; dy <= 3; dy++) {
                for (let dx = -3; dx <= 3; dx++) {
                    sum += at(was, (k % EvenSide) + dx, Math.floor(k / EvenSide) + dy);
                }
            }
            return sum / 49;
        });
    }
    const rgba = new Uint8Array(p.rgba);
    for (let y = 0; y < p.height; y++) {
        for (let x = 0; x < p.width; x++) {
            const [fx, fy] = [((x + 0.5) * EvenSide) / p.width - 0.5, ((y + 0.5) * EvenSide) / p.height - 0.5];
            const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
            const [tx, ty] = [fx - ix, fy - iy];
            const here = (at(soft, ix, iy) * (1 - tx) + at(soft, ix + 1, iy) * tx) * (1 - ty) + (at(soft, ix, iy + 1) * (1 - tx) + at(soft, ix + 1, iy + 1) * tx) * ty;
            const k = Math.max(0.5, Math.min(2, all / here));
            const i = (y * p.width + x) * 4;
            for (let c = 0; c < 3; c++) {
                rgba[i + c] = Math.min(255, Math.round(rgba[i + c]! * k));
            }
        }
    }
    return { ...p, rgba };
}

//  ---- one taken ----

//  how much of the surface must be longer than one copy for it to be one that
//  repeats, and the most its edges may show where it isn't
const Repeating = 0.2;
const SeamMost = 1.6;
const Repeat = 10497;

const sameWay = (a: TextureInfo, b: TextureInfo): boolean => {
    const how = (i: TextureInfo) => {
        const set = i.getExtension<Transform>('KHR_texture_transform');
        return JSON.stringify([set?.getTexCoord() ?? i.getTexCoord(), set?.getScale() ?? [1, 1], set?.getRotation() ?? 0, i.getWrapS(), i.getWrapT()]);
    };
    return how(a) === how(b);
};

const pixelsOf = (t: Texture): Pixels => decode(t.getImage()!, t.getMimeType());

//  |p| with each dot's red, green and blue changed by |by| (0 to 1, as kept)
function through(p: Pixels, by: ((v: number) => number)[]): Pixels {
    const told = by.map(f => Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * Math.min(1, Math.max(0, f(v / 255))))));
    const rgba = new Uint8Array(p.rgba);
    for (let i = 0; i < rgba.length; i += 4) {
        for (let c = 0; c < 3; c++) {
            rgba[i + c] = told[c]![rgba[i + c]!]!;
        }
        rgba[i + 3] = 255;
    }
    return { ...p, rgba };
}

//  What |p| comes to all together, each of its three, |as| it's added up; only
//  the dots that show, where |solid| says from how solid
function mean(p: Pixels, as = (v: number): number => v, solid = 0): V3 {
    const told = Array.from({ length: 256 }, (_, v) => as(v / 255));
    const sum: V3 = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < p.rgba.length; i += 4) {
        if (p.rgba[i + 3]! >= solid) {
            n++;
            for (let c = 0; c < 3; c++) {
                sum[c]! += told[p.rgba[i + c]!]!;
            }
        }
    }
    return n ? (sum.map(v => v / n) as V3) : [0.5, 0.5, 0.5];
}

//  |p| in each size there's enough of it for
function sizes(of: PictureOf, p: Pixels): TakenTexture['pictures'] {
    const most = Math.max(p.width, p.height);
    return TextureSides.filter((side, i) => !i || side <= most).map(side => {
        const s = shrink(p, side);
        return { of, side, body: new Uint8Array(jpeg.encode({ width: s.width, height: s.height, data: s.rgba }, Quality[of]).data) };
    });
}

//  What |order| points at in the model |bytes|: its texture, or a patch of it
//  where it doesn't repeat, unless |had| has it already (textureId); or why not.
//  |sheets|: the materials known not to repeat
export async function takeTexture(bytes: Uint8Array, order: TextureOrder, had: readonly string[] = [], sheets: readonly number[] = []): Promise<TakenTexture | { had: string } | NoTexture> {
    const doc = await new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS).readBinary(bytes);
    const materials = doc.getRoot().listMaterials();
    const at = order.at as V3 | undefined;
    const way = (order.way as V3 | undefined) ?? null;
    const known = undefined !== order.m ? materials[order.m] : undefined;
    let near = at && undefined === order.m ? nearest(doc, at, way) : null;
    const material = known ?? near?.piece.prim.getMaterial();
    if (!material) {
        return { no: 'nothing' };
    }
    const m = materials.indexOf(material);
    if (had.includes(textureId(m))) {
        return { had: textureId(m) };
    }
    const info = material.getBaseColorTextureInfo();
    const picture = material.getBaseColorTexture();
    if (!picture?.getImage() || !info || !['image/png', 'image/jpeg'].includes(picture.getMimeType())) {
        return { no: 'plain', m };
    }
    const all = sheets.includes(m) ? null : lying(doc, material, info);
    let lies = all && info.getWrapS() === Repeat && info.getWrapT() === Repeat && all.over.some(v => v >= Repeating) ? all : null;
    let raw = lies ? pixelsOf(picture) : null;
    if (lies && raw) {
        const edges = seams(shrink(raw, 1024));
        if (lies.over.some((v, i) => v < Repeating && edges[i]! > SeamMost)) {
            lies = null;
        }
    }
    //  a sheet: the piece pointed at, and the square of it to take
    const [wide, high] = picture.getSize() ?? [1, 1];
    const [w, h] = [wide, high].map(v => Math.max(1, Math.round((v * PatchGrid) / Math.max(wide, high)))) as [number, number];
    let patch: Patch | undefined;
    if (!lies) {
        if (!at) {
            return { no: 'sheet', m };
        }
        near ??= nearest(doc, at, way, material);
        const its = near && lying(doc, material, info, near);
        if (!near || !its) {
            return { no: 'small', m };
        }
        const step = Math.sqrt((its.metres[0] / w) * (its.metres[1] / h)) * (order.size ?? 1);
        const most = Math.max(PatchLeast, Math.min(PatchGrid, Math.max(Math.floor(PatchMetres / step), Math.ceil((2 * PatchDots * w) / wide))));
        const found = squareAt(near, info, at, w, h, most);
        if (!found || (found[2] * wide) / w < PatchDots) {
            return { no: 'small', m };
        }
        patch = found;
        if (had.includes(textureId(m, patch))) {
            return { had: textureId(m, patch) };
        }
        const kept = 1 - PatchBlend;
        lies = { over: its.over, metres: [(its.metres[0] * patch[2] * kept) / w, (its.metres[1] * patch[2] * kept) / h] };
    }
    raw ??= pixelsOf(picture);
    const cut = (p: Pixels): Pixels => (patch ? patched(p, patch, w, h) : p);
    //  its holes filled with the rest's colour: it's laid on what has none
    const holes = 'MASK' === material.getAlphaMode();
    const solid = mean(raw, linear, holes ? 128 : 0);
    if (holes) {
        const fill = solid.map(v => Math.round(255 * srgb(v)));
        for (let i = 0; i < raw.rgba.length; i += 4) {
            if (raw.rgba[i + 3]! < 128) {
                raw.rgba.set(fill, i);
            }
        }
    }
    const tint = material.getBaseColorFactor();
    const shown = patch ? evened(cut(raw)) : raw;
    const told = patch ? mean(shown, linear) : solid;
    const pictures = sizes('colour', through(shown, [0, 1, 2].map(c => (v: number) => srgb(linear(v) * tint[c]!))));
    const bumps = material.getNormalTexture();
    if (bumps?.getImage() && sameWay(info, material.getNormalTextureInfo()!)) {
        const k = material.getNormalScale();
        const as = (v: number): number => 0.5 + (v - 0.5) * k;
        pictures.push(...sizes('bumps', through(cut(pixelsOf(bumps)), [as, as, v => v])));
    }
    const finish = { metal: material.getMetallicFactor(), rough: material.getRoughnessFactor() };
    const rough = material.getMetallicRoughnessTexture();
    if (rough?.getImage()) {
        const p = through(cut(pixelsOf(rough)), [() => 1, v => v * finish.rough, v => v * finish.metal]);
        [, finish.rough, finish.metal] = mean(p);
        if (sameWay(info, material.getMetallicRoughnessTextureInfo()!)) {
            pictures.push(...sizes('rough', p));
        }
    }
    const round = (v: number): number => Math.round(v * 100) / 100;
    return {
        m,
        ...(patch ? { patch } : {}),
        metres: lies.metres,
        colour: `#${told.map((v, c) => Math.round(255 * srgb(Math.min(1, v * tint[c]!))).toString(16).padStart(2, '0')).join('')}`,
        finish: { metal: round(finish.metal), rough: round(finish.rough) },
        pictures,
    };
}
