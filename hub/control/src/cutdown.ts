//  The hub's cut-down copy of a model (build_asset_levels decision 10, step
//  6, "the hub filling"): a model made for `3d`, already checked and
//  cleaned (gltf.ts), made light enough for a lower level by the hub
//  itself, for viewers whose Detail asks for less and where the model's
//  maker gave no lighter version of their own. Within the 3D family only:
//
//  - its triangles simplified, primitive by primitive, to the level's
//    share (meshoptimizer's simplifier, which keeps the vertices it keeps
//    as they were, so skins, morph targets and texture coordinates stay
//    right), the vertices no triangle uses left out;
//  - its pictures made no larger than the level's side and encoded as
//    Basis Universal textures in KTX2 files (ETC1S, with all their smaller
//    sizes), which the graphics card holds compressed: colour as sRGB,
//    normal maps with the encoder's own settings for them, the rest linear.
//
//  Pure work on bytes, run in a worker (cutdown_worker.ts) under the
//  admin's limit on time; what comes out is checked again before it's
//  served (gltf.ts hubCopyBudget). Its figures say what was done, for the
//  preview and the technical view, which show it as the hub's.

import { createRequire } from 'node:module';
import { Logger, NodeIO, type Accessor, type Document, type Material, type Node, type Primitive, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import jpeg from 'jpeg-js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { PNG } from 'pngjs';
import { LightBudget } from './gltf.ts';
import { foldBones, invert, markedMaterial, markedPicture, markedUse, planVrm, restoreVrm } from './cutdown_vrm.ts';

export interface CutTarget {
    triangles: number; //  of the whole model, each mesh counted for each node showing it
    textureSide: number; //  pixels, the longer side of any picture
    //  a file past this many bytes gets a copy though all else is within:
    //  its pictures compressed (none: bytes don't count)
    bytes?: number;
    //  the most bones and picture pixels, where not the light budget's
    bones?: number;
    texturePixels?: number;
    //  primitives, each once for each node showing it: `3d-low`'s checker
    //  ceiling (gltf.ts LightBudget)
    drawCalls?: number;
    //  its pictures left as they are (PNG, JPEG): for a model made light to
    //  go into the library, which takes no KTX2, not for the hub's own copy
    keepPictures?: boolean;
}

export interface CutFigures {
    trianglesBefore: number;
    trianglesAfter: number;
    drawCallsBefore: number;
    drawCallsAfter: number;
    textures: number; //  pictures encoded
    //  an avatar's bones folded (cutdown_vrm.ts), where they were
    bonesBefore?: number;
    bonesAfter?: number;
}

export interface CutModel {
    glb: Buffer;
    figures: CutFigures;
}

//  Basis Universal's encoder, as Binomial builds it for WebAssembly
//  (vendor/basis), loaded once a worker
type BasisModule = {
    initializeBasis(): void;
    BasisEncoder: new () => BasisEncoder;
};
type BasisEncoder = {
    setCreateKTX2File(on: boolean): void;
    setMipGen(on: boolean): void;
    setQualityLevel(level: number): void;
    setDebug(on: boolean): void;
    setStatusOutput(on: boolean): void;
    setSRGBPreset(): void;
    setLinearPreset(): void;
    setNormalMapPreset(): void;
    setKTX2AndBasisSRGBTransferFunc(on: boolean): void;
    setMipSRGB(on: boolean): void;
    setPerceptual(on: boolean): void;
    setCheckForAlpha(on: boolean): void;
    setSliceSourceImage(slice: number, data: Uint8Array, width: number, height: number, type: number): boolean;
    encode(out: Uint8Array): number;
    delete(): void;
};
let basis: Promise<BasisModule> | null = null;

function basisModule(): Promise<BasisModule> {
    if (!basis) {
        const require = createRequire(import.meta.url);
        const make = require('../vendor/basis/basis_encoder.cjs') as (args: object) => Promise<BasisModule>;
        basis = make({ print() {}, printErr() {} }).then(m => {
            m.initializeBasis();
            return m;
        });
    }
    return basis;
}

//  a picture's raw pixels, four bytes each
interface Pixels {
    width: number;
    height: number;
    rgba: Uint8Array;
}

//  The largest picture decoded, whatever the checker took: the checker
//  holds a `3d` model's to 4096 a side
const MaxDecodedPixels = 4096 * 4096;

function decode(bytes: Uint8Array, mediaType: string): Pixels {
    if ('image/png' === mediaType) {
        const png = PNG.sync.read(Buffer.from(bytes));
        return { width: png.width, height: png.height, rgba: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
    }
    const j = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: MaxDecodedPixels / 1e6 + 1, maxMemoryUsageInMB: 256 });
    return { width: j.width, height: j.height, rgba: j.data };
}

//  |p| made no larger than |side| a side, each new pixel the average of
//  those it covers (in the stored values: near enough at these scales)
export function shrink(p: Pixels, side: number): Pixels {
    const scale = Math.min(1, side / Math.max(p.width, p.height));
    //  each side a multiple of four, as compressed textures must be (a
    //  graphics card refuses one that isn't), rounded down
    const fours = (n: number) => Math.max(4, Math.floor(n / 4) * 4);
    const width = fours(Math.round(p.width * scale));
    const height = fours(Math.round(p.height * scale));
    if (width === p.width && height === p.height) {
        return p;
    }
    const sums = new Float64Array(width * height * 4);
    const counts = new Uint32Array(width * height);
    for (let y = 0; y < p.height; y++) {
        const row = Math.min(height - 1, Math.floor((y * height) / p.height)) * width;
        for (let x = 0; x < p.width; x++) {
            const to = row + Math.min(width - 1, Math.floor((x * width) / p.width));
            const from = (y * p.width + x) * 4;
            for (let c = 0; c < 4; c++) {
                sums[to * 4 + c]! += p.rgba[from + c]!;
            }
            counts[to]!++;
        }
    }
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        //  (a picture under four a side made larger: the nearest pixel)
        const from = counts[i] ? -1 : (Math.min(p.height - 1, Math.floor(((Math.floor(i / width) + 0.5) * p.height) / height)) * p.width + Math.min(p.width - 1, Math.floor((((i % width) + 0.5) * p.width) / width))) * 4;
        for (let c = 0; c < 4; c++) {
            rgba[i * 4 + c] = from < 0 ? Math.round(sums[i * 4 + c]! / counts[i]!) : p.rgba[from + c]!;
        }
    }
    return { width, height, rgba };
}

//  how a texture is used, from the names of the entries that show it
type Use = 'colour' | 'normal' | 'data';
const ColourEntries = new Set(['baseColorTexture', 'emissiveTexture', 'sheenColorTexture', 'specularColorTexture']);
const NormalEntries = new Set(['normalTexture', 'clearcoatNormalTexture']);

function useOf(doc: Document, texture: Texture): Use {
    const names = doc
        .getGraph()
        .listParentEdges(texture)
        .map(edge => edge.getName());
    if (names.some(n => ColourEntries.has(n))) {
        return 'colour';
    }
    //  one an avatar's MToon shows, as it shows it
    const marked = markedUse(texture.getExtras());
    if (marked && !names.some(n => NormalEntries.has(n))) {
        return marked;
    }
    return names.some(n => NormalEntries.has(n)) ? 'normal' : 'data';
}

async function encodeKtx2(p: Pixels, use: Use): Promise<Uint8Array> {
    const m = await basisModule();
    const enc = new m.BasisEncoder();
    try {
        enc.setDebug(false);
        enc.setStatusOutput(false);
        enc.setCreateKTX2File(true);
        enc.setMipGen(true);
        enc.setQualityLevel(128);
        enc.setCheckForAlpha(true);
        if ('colour' === use) {
            enc.setSRGBPreset();
        } else if ('normal' === use) {
            enc.setNormalMapPreset();
        } else {
            enc.setLinearPreset();
        }
        enc.setKTX2AndBasisSRGBTransferFunc('colour' === use);
        enc.setMipSRGB('colour' === use);
        enc.setPerceptual('colour' === use);
        enc.setSliceSourceImage(0, p.rgba, p.width, p.height, 0);
        //  ETC1S is far smaller than the pixels; room for the worst case
        const out = new Uint8Array(p.width * p.height * 2 + 65536);
        const n = enc.encode(out);
        if (n < 1) {
            throw new Error('the texture encoder failed');
        }
        return out.slice(0, n);
    } finally {
        enc.delete();
    }
}

//  ---- triangles ----

const Triangles = 4; //  a primitive's mode
//  how much a change of texture coordinates or normal costs a collapse,
//  against its change of shape as a share of the mesh's size
const UvWeight = 4;
const NormalWeight = 0.5;
const ColourWeight = 1;
//  The most a primitive's shape may move, as a share of its size: parts
//  laid close over one another (a helmet over a head) are simplified each
//  on its own, and past this the one beneath shows through. A model already
//  lean may so stay over its share (the room as a whole sees to that: §7)
const MaxShapeError = 0.02;

//  An avatar's head, which is what people look at: how many times its size
//  it counts for as triangles are given up, so they go from its clothes
//  before its face, and how much more of its own than of the rest a part
//  that's all head (a face of its own) keeps
const HeadSize = 4;
const HeadShare = 2;

//  how much of each of |prim|'s vertices the |head|'s bones hold, 0 to 1,
//  vertices at one spot alike (a seam's two sides must stay together); or
//  null where they hold none
function headHold(doc: Document, prim: Primitive, head: ReadonlySet<Node>): Float32Array | null {
    const at = prim.getAttribute('POSITION');
    const joints = prim.getAttribute('JOINTS_0');
    const weights = prim.getAttribute('WEIGHTS_0');
    const skin = doc.getRoot().listNodes().find(n => n.getSkin() && n.getMesh()?.listPrimitives().includes(prim))?.getSkin();
    if (!at || !joints || !weights || !skin) {
        return null;
    }
    const theirs = skin.listJoints().map(j => head.has(j));
    if (!theirs.includes(true)) {
        return null;
    }
    const hold = new Float32Array(at.getCount());
    const spots = new Map<string, number>();
    let any = false;
    for (let i = 0; i < hold.length; i++) {
        const spot = at.getElement(i, []).join();
        const w = weights.getElement(i, []);
        const h = spots.get(spot) ?? Math.min(1, joints.getElement(i, []).reduce((n, j, k) => n + (theirs[j] ? w[k]! : 0), 0));
        spots.set(spot, h);
        hold[i] = h;
        any ||= h > 0;
    }
    return any ? hold : null;
}

//  a primitive's triangles (lists only: strips and fans are left as they are)
function trianglesOf(prim: Primitive): number {
    if (Triangles !== prim.getMode()) {
        return 0;
    }
    const count = prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION')?.getCount() ?? 0;
    return Math.floor(count / 3);
}

//  the model's triangles, each mesh once for each node showing it, as the
//  checker counts them
function shownTriangles(doc: Document): number {
    let n = 0;
    for (const node of doc.getRoot().listNodes()) {
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            n += trianglesOf(prim);
        }
    }
    return n;
}

//  |a|'s elements at |keep|, in that order, as a new accessor
function picked(doc: Document, a: Accessor, keep: Uint32Array): Accessor {
    //  the same kind of array as |a|'s
    const Same = a.getArray()!.constructor as unknown as new (n: number) => Float32Array<ArrayBuffer>;
    const out = doc
        .createAccessor()
        .setType(a.getType())
        .setNormalized(a.getNormalized())
        .setArray(new Same(keep.length * a.getElementSize()))
        .setBuffer(a.getBuffer());
    const el: number[] = [];
    for (let i = 0; i < keep.length; i++) {
        out.setElement(i, a.getElement(keep[i]!, el));
    }
    return out;
}

function letGo(a: Accessor | null): void {
    if (a && a.listParents().every(p => 'Root' === p.propertyType)) {
        a.dispose();
    }
}

//  |prim| simplified to about |ratio| of its triangles, and its vertices
//  cut to those still used; |maxError| the most its shape may move, as a
//  share of its size (looks/tools/fit_model.ts's --thin lets it move more,
//  for a part far finer than it need be). |keepSeams|: never joined across
//  its picture's seams, nor its edges moved (meshoptimizer's LockBorder),
//  for a part whose picture has dark gaps between its pieces (baked
//  light), where a corner dragged over a seam shows as a dark speck.
//  MeshoptSimplifier.ready first
export function simplify(doc: Document, prim: Primitive, ratio: number, maxError = MaxShapeError, keepSeams = false, hold: Float32Array | null = null): void {
    const position = prim.getAttribute('POSITION');
    if (!position || Triangles !== prim.getMode()) {
        return;
    }
    const vertices = position.getCount();
    const given = prim.getIndices();
    const indices = new Uint32Array(given ? given.getCount() : vertices);
    for (let i = 0; i < indices.length; i++) {
        indices[i] = given ? given.getScalar(i) : i;
    }
    const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
    if (target >= indices.length) {
        return;
    }
    const positions = new Float32Array(vertices * 3);
    const el: number[] = [];
    for (let i = 0; i < vertices; i++) {
        positions.set(position.getElement(i, el).slice(0, 3), i * 3);
    }
    //  the head as if it were larger, about its own middle, easing off down
    //  the neck: for the simplifier's reckoning alone, as the vertices it
    //  keeps are the model's own
    if (hold) {
        const middle = [0, 0, 0];
        let sum = 0;
        hold.forEach((h, i) => {
            sum += h;
            middle.forEach((_, k) => (middle[k]! += h * positions[i * 3 + k]!));
        });
        hold.forEach((h, i) => middle.forEach((m, k) => (positions[i * 3 + k]! += h * (HeadSize - 1) * (positions[i * 3 + k]! - m / sum))));
    }
    //  Texture coordinates and normals weigh in each collapse: many models
    //  colour their faces from small cells of one picture (an atlas), and
    //  a collapse that drags a corner into another cell smears its colour
    //  over the face. So the shape gives way first, the coordinates
    //  hardly at all
    //  (and colours on the vertices, as merged parts have: foldColours)
    const uv = prim.getAttribute('TEXCOORD_0');
    const normal = prim.getAttribute('NORMAL');
    const colour = prim.getAttribute('COLOR_0');
    const attributes = new Float32Array(vertices * 8);
    for (let i = 0; i < vertices; i++) {
        if (uv) {
            attributes.set(uv.getElement(i, el).slice(0, 2), i * 8);
        }
        if (normal) {
            attributes.set(normal.getElement(i, el).slice(0, 3), i * 8 + 2);
        }
        if (colour) {
            attributes.set(colour.getElement(i, el).slice(0, 3), i * 8 + 5);
        }
    }
    const weights = [UvWeight, UvWeight, NormalWeight, NormalWeight, NormalWeight, ColourWeight, ColourWeight, ColourWeight];
    let [out] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, attributes, 8, weights, null, target, maxError, keepSeams ? ['LockBorder'] : []);
    //  hard edges everywhere (a vertex for each face it touches, as flat
    //  shaded models come) leave it little it may join: tried again letting
    //  it join across them, where that gets much nearer the share
    if (!keepSeams && out.length > target * 1.5) {
        const [across] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, attributes, 8, weights, null, target, maxError, ['Permissive']);
        if (across.length < out.length * 0.8) {
            out = across;
        }
    }
    //  a small part simplified away is kept as it was: a primitive needs
    //  something to draw
    if (out.length < 3) {
        return;
    }
    //  the vertices kept, in their order of first use
    const [remap, kept] = MeshoptSimplifier.compactMesh(out);
    const keep = new Uint32Array(kept);
    for (let i = 0; i < remap.length; i++) {
        if (remap[i]! !== 0xffffffff) {
            keep[remap[i]!] = i;
        }
    }
    for (const semantic of prim.listSemantics()) {
        const a = prim.getAttribute(semantic)!;
        prim.setAttribute(semantic, picked(doc, a, keep));
        letGo(a);
    }
    for (const t of prim.listTargets()) {
        for (const semantic of t.listSemantics()) {
            const a = t.getAttribute(semantic)!;
            t.setAttribute(semantic, picked(doc, a, keep));
            letGo(a);
        }
    }
    const index = doc
        .createAccessor()
        .setType('SCALAR')
        .setArray(kept < 65536 ? new Uint16Array(out) : new Uint32Array(out))
        .setBuffer(position.getBuffer() ?? doc.getRoot().listBuffers()[0]!);
    prim.setIndices(index);
    letGo(given);
}

//  ---- fewer draw calls ----

//  A material with no pictures and no extensions, as what it is besides
//  its colour; null for any other
function plainKey(m: Material): string | null {
    if (m.getBaseColorTexture() || m.getMetallicRoughnessTexture() || m.getNormalTexture() || m.getOcclusionTexture() || m.getEmissiveTexture() || m.listExtensions().length > 0 || markedMaterial(m.getExtras())) {
        return null;
    }
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return JSON.stringify([m.getAlphaMode(), r(m.getAlphaCutoff()), m.getDoubleSided(), r(m.getMetallicFactor()), r(m.getRoughnessFactor()), m.getEmissiveFactor().map(r)]);
}

//  Plain materials differing only in colour, made one: each primitive's
//  colour put on its vertices (COLOR_0, times any it had), so the parts
//  can then be drawn together
function foldColours(doc: Document): void {
    const prims = new Set(doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()));
    const groups = new Map<string, Set<Material>>();
    for (const prim of prims) {
        const m = prim.getMaterial();
        const key = m ? plainKey(m) : null;
        if (m && null !== key) {
            groups.set(key, (groups.get(key) ?? new Set()).add(m));
        }
    }
    for (const materials of groups.values()) {
        if (materials.size < 2) {
            continue;
        }
        const shared = [...materials][0]!.clone().setName('colours').setBaseColorFactor([1, 1, 1, 1]);
        for (const prim of prims) {
            const m = prim.getMaterial();
            const position = prim.getAttribute('POSITION');
            if (!m || !materials.has(m) || !position) {
                continue;
            }
            const colour = m.getBaseColorFactor();
            const had = prim.getAttribute('COLOR_0');
            const n = position.getCount();
            const out = doc.createAccessor().setType('VEC4').setArray(new Float32Array(n * 4)).setBuffer(position.getBuffer());
            const el: number[] = [];
            for (let i = 0; i < n; i++) {
                const c = had ? had.getElement(i, el) : [1, 1, 1, 1];
                out.setElement(i, [c[0]! * colour[0], c[1]! * colour[1], c[2]! * colour[2], (c[3] ?? 1) * colour[3]]);
            }
            prim.setAttribute('COLOR_0', out).setMaterial(shared);
            letGo(had);
        }
    }
}

//  the draw calls, each primitive once for each node showing it, as the
//  checker counts them
function shownDrawCalls(doc: Document): number {
    return doc
        .getRoot()
        .listNodes()
        .reduce((n, node) => n + (node.getMesh()?.listPrimitives().length ?? 0), 0);
}

type Mat4 = readonly number[];

//  |m|'s upper 3x3 applied to (x, y, z), with |w| for the translation
function apply(m: Mat4, v: readonly number[], w: number): [number, number, number] {
    return [m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]! + m[12]! * w, m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]! + m[13]! * w, m[2]! * v[0]! + m[6]! * v[1]! + m[10]! * v[2]! + m[14]! * w];
}

//  the 3x3's determinant, and its cofactors laid out as a Mat4's columns
//  (the inverse transpose times the determinant: what turns normals)
function cofactors(m: Mat4): { det: number; c: Mat4 } {
    const [a, b, c, d, e, f, g, h, i] = [m[0]!, m[1]!, m[2]!, m[4]!, m[5]!, m[6]!, m[8]!, m[9]!, m[10]!];
    const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
    //  columns of the cofactor matrix of [[a d g] [b e h] [c f i]]
    return { det, c: [e * i - f * h, f * g - d * i, d * h - e * g, 0, c * h - b * i, a * i - c * g, b * g - a * h, 0, b * f - c * e, c * d - a * f, a * e - b * d, 0, 0, 0, 0, 1] };
}

function unit(v: [number, number, number]): [number, number, number] {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
}

//  Primitives drawn the same way, made one: those with the same material
//  and the same attributes, either skinned by the same skin from the same
//  place, or still (no node above them moved by an animation), these with
//  where they stand worked into their vertices and drawn from a new node.
//  Morph targets, other modes, and parts an animation moves stay as they
//  are. The triangles are the same; each group is one draw call
function mergeParts(doc: Document): void {
    const root = doc.getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    if (!scene) {
        return;
    }
    const moved = new Set(root.listAnimations().flatMap(a => a.listChannels().map(c => c.getTargetNode())));
    const animated = (node: Node | null): boolean => {
        for (let n = node; n; n = n.getParentNode()) {
            if (moved.has(n)) {
                return true;
            }
        }
        return false;
    };
    type Part = { node: Node; prim: Primitive };
    const groups = new Map<string, Part[]>();
    for (const node of root.listNodes()) {
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            if (Triangles !== prim.getMode() || !prim.getAttribute('POSITION') || prim.listTargets().length > 0) {
                continue;
            }
            const skin = node.getSkin();
            const place = skin ? `skin ${root.listSkins().indexOf(skin)} ${node.getWorldMatrix().map(v => v.toFixed(5)).join(',')}` : animated(node) ? null : 'still';
            if (null === place) {
                continue;
            }
            const joints = prim.listSemantics().filter(s => s.startsWith('JOINTS_'));
            if (joints.some(s => prim.getAttribute(s)!.getArray()!.some(v => v > 65535))) {
                continue;
            }
            const attributes = prim
                .listSemantics()
                .sort()
                .map(s => `${s}:${prim.getAttribute(s)!.getType()}`)
                .join(',');
            const key = `${place}|${root.listMaterials().indexOf(prim.getMaterial()!)}|${attributes}`;
            groups.set(key, [...(groups.get(key) ?? []), { node, prim }]);
        }
    }
    //  what each node keeps, and what's added to it
    const merged = new Map<Node, Set<Primitive>>();
    const added = new Map<Node, Primitive[]>();
    for (const [key, parts] of groups) {
        if (parts.length < 2) {
            continue;
        }
        const still = key.startsWith('still');
        const first = parts[0]!.prim;
        const semantics = first.listSemantics();
        const vertices = parts.reduce((n, p) => n + p.prim.getAttribute('POSITION')!.getCount(), 0);
        const triangles = parts.reduce((n, p) => n + (p.prim.getIndices()?.getCount() ?? p.prim.getAttribute('POSITION')!.getCount()), 0);
        const buffer = first.getAttribute('POSITION')!.getBuffer();
        const out = new Map<string, Accessor>();
        for (const s of semantics) {
            const a = first.getAttribute(s)!;
            const size = a.getElementSize();
            const array = s.startsWith('JOINTS_') ? new Uint16Array(vertices * size) : new Float32Array(vertices * size);
            out.set(s, doc.createAccessor().setType(a.getType()).setArray(array).setBuffer(buffer));
        }
        const indices = new Uint32Array(triangles);
        let base = 0;
        let at = 0;
        const el: number[] = [];
        for (const { node, prim } of parts) {
            const n = prim.getAttribute('POSITION')!.getCount();
            const m = still ? node.getWorldMatrix() : null;
            const turn = m ? cofactors(m) : null;
            for (const s of semantics) {
                const from = prim.getAttribute(s)!;
                const to = out.get(s)!;
                for (let i = 0; i < n; i++) {
                    let v = from.getElement(i, el).slice();
                    if (m && 'POSITION' === s) {
                        v = apply(m, v, 1);
                    } else if (m && turn && 'NORMAL' === s) {
                        v = unit(apply(turn.c, v, 0).map(x => x * Math.sign(turn.det)) as [number, number, number]);
                    } else if (m && turn && 'TANGENT' === s) {
                        v = [...unit(apply(m, v, 0)), v[3]! * Math.sign(turn.det)];
                    }
                    to.setElement(base + i, v);
                }
            }
            const given = prim.getIndices();
            const count = given ? given.getCount() : n;
            //  a mirrored node turns its triangles inside out once worked in
            const flip = !!turn && turn.det < 0;
            for (let t = 0; t < count; t += 3) {
                const tri = [0, 1, 2].map(k => base + (given ? given.getScalar(t + k) : t + k));
                indices.set(flip ? [tri[0]!, tri[2]!, tri[1]!] : tri, at);
                at += 3;
            }
            base += n;
            merged.set(node, (merged.get(node) ?? new Set()).add(prim));
        }
        const prim = doc
            .createPrimitive()
            .setMode(Triangles)
            .setMaterial(first.getMaterial())
            .setIndices(doc.createAccessor().setType('SCALAR').setArray(vertices < 65536 ? new Uint16Array(indices) : indices).setBuffer(buffer));
        for (const [s, a] of out) {
            prim.setAttribute(s, a);
        }
        //  still parts from a node of their own at the scene's root; skinned
        //  ones from the first part's node, which has the skin
        const host = still ? doc.createNode('merged') : parts[0]!.node;
        if (still) {
            scene.addChild(host);
        }
        added.set(host, [...(added.get(host) ?? []), prim]);
    }
    for (const node of new Set([...merged.keys(), ...added.keys()])) {
        const mesh = node.getMesh();
        const gone = merged.get(node) ?? new Set();
        const keep = (mesh?.listPrimitives() ?? []).filter(p => !gone.has(p)).map(p => p.clone());
        const prims = [...keep, ...(added.get(node) ?? [])];
        if (0 === prims.length) {
            node.setMesh(null);
            continue;
        }
        const fresh = doc.createMesh(mesh?.getName() ?? 'merged');
        if (keep.some(p => p.listTargets().length > 0) && mesh) {
            fresh.setWeights(mesh.getWeights());
        }
        for (const p of prims) {
            fresh.addPrimitive(p);
        }
        node.setMesh(fresh);
    }
}

//  Parts riding what an animation moves (a robot's pieces hung on its bones
//  rather than skinned to them, as many models from elsewhere come), made
//  skinned to what they ride: worked into where they stand, each vertex
//  wholly the nearest moved node's above it, on one node of their own with
//  a skin of those nodes. They move as before; and, now skinned by one skin
//  from one place, those of a material can be drawn together (mergeParts).
//  Not where any has morph targets, or the nodes would be over |bones|
function skinRiders(doc: Document, bones: number): void {
    const root = doc.getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    const moved = new Set(root.listAnimations().flatMap(a => a.listChannels().map(c => c.getTargetNode())));
    if (!scene || !moved.size) {
        return;
    }
    const riders: { node: Node; joint: Node }[] = [];
    for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh || node.getSkin()) {
            continue;
        }
        let joint: Node | null = null;
        for (let n: Node | null = node; n && !joint; n = n.getParentNode()) {
            joint = moved.has(n) ? n : null;
        }
        if (joint) {
            riders.push({ node, joint });
        }
    }
    const joints = [...new Set(riders.map(r => r.joint))];
    const usable = (prim: Primitive) => Triangles === prim.getMode() && !!prim.getAttribute('POSITION') && 0 === prim.listTargets().length;
    const bonesNow = new Set([...root.listSkins().flatMap(x => x.listJoints()), ...joints]).size;
    if (riders.length < 2 || bonesNow > bones || riders.some(r => !r.node.getMesh()!.listPrimitives().every(usable))) {
        return;
    }
    const buffer = root.listBuffers()[0]!;
    const skin = doc.createSkin('riding');
    const matrices = doc.createAccessor().setType('MAT4').setArray(new Float32Array(joints.length * 16)).setBuffer(buffer);
    joints.forEach((j, k) => {
        skin.addJoint(j);
        matrices.setElement(k, invert(j.getWorldMatrix()));
    });
    skin.setInverseBindMatrices(matrices);
    const mesh = doc.createMesh('riding');
    const holder = doc.createNode('riding').setMesh(mesh).setSkin(skin);
    scene.addChild(holder);
    const el: number[] = [];
    for (const { node, joint } of riders) {
        const m = node.getWorldMatrix();
        const turn = cofactors(m);
        const k = joints.indexOf(joint);
        for (const from of node.getMesh()!.listPrimitives()) {
            const prim = from.clone();
            const n = from.getAttribute('POSITION')!.getCount();
            for (const s of from.listSemantics()) {
                const a = from.getAttribute(s)!;
                if (!['POSITION', 'NORMAL', 'TANGENT'].includes(s)) {
                    continue;
                }
                const to = doc.createAccessor().setType(a.getType()).setArray(new Float32Array(n * a.getElementSize())).setBuffer(buffer);
                for (let i = 0; i < n; i++) {
                    const v = a.getElement(i, el).slice();
                    to.setElement(
                        i,
                        'POSITION' === s
                            ? apply(m, v, 1)
                            : 'NORMAL' === s
                              ? unit(apply(turn.c, v, 0).map(x => x * Math.sign(turn.det)) as [number, number, number])
                              : [...unit(apply(m, v, 0)), v[3]! * Math.sign(turn.det)]
                    );
                }
                prim.setAttribute(s, to);
            }
            prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(new Uint16Array(n * 4).map((_, i) => (0 === i % 4 ? k : 0))).setBuffer(buffer));
            prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(new Float32Array(n * 4).map((_, i) => (0 === i % 4 ? 1 : 0))).setBuffer(buffer));
            //  a mirrored node turns its triangles inside out once worked in
            if (turn.det < 0) {
                const given = from.getIndices();
                const count = given ? given.getCount() : n;
                const flipped = new Uint32Array(count);
                for (let t = 0; t < count; t += 3) {
                    const tri = [0, 1, 2].map(j => (given ? given.getScalar(t + j) : t + j));
                    flipped.set([tri[0]!, tri[2]!, tri[1]!], t);
                }
                prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(n < 65536 ? new Uint16Array(flipped) : flipped).setBuffer(buffer));
            }
            mesh.addPrimitive(prim);
        }
        node.setMesh(null);
    }
}

//  The colour of a glow picture's lit pixels on average, each part 0 to 1,
//  as the 3D view reads it from a plain picture (glowColour); null for one
//  all dark
export function glowOf(p: Pixels): [number, number, number] | null {
    const sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < p.rgba.length; i += 4) {
        const c = [p.rgba[i]!, p.rgba[i + 1]!, p.rgba[i + 2]!];
        if (Math.max(...c) > 60) {
            c.forEach((v, k) => (sum[k] = sum[k]! + v));
            n++;
        }
    }
    return n ? (sum.map(v => Math.round((v / n / 255) * 1000) / 1000) as [number, number, number]) : null;
}

//  What nothing uses any more, let go, so it isn't written
function prune(doc: Document): void {
    const root = doc.getRoot();
    const unused = (p: { listParents(): { propertyType: string }[] }) => p.listParents().every(q => 'Root' === q.propertyType);
    for (const m of root.listMeshes()) {
        if (unused(m)) {
            for (const p of m.listPrimitives()) {
                p.dispose();
            }
            m.dispose();
        }
    }
    for (const m of root.listMaterials()) {
        if (unused(m)) {
            m.dispose();
        }
    }
    for (const t of root.listTextures()) {
        if (unused(t) && !markedPicture(t.getExtras())) {
            t.dispose();
        }
    }
    for (const a of root.listAccessors()) {
        if (unused(a)) {
            a.dispose();
        }
    }
}

//  ---- the whole ----

//  The copy of |bytes| within |target|; or none, if it's within already
export async function cutDown(bytes: Uint8Array, target: CutTarget): Promise<CutModel | { fits: true }> {
    //  (quiet about the VRM extensions it doesn't know: they're carried below)
    const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
    //  an avatar's VRM parts, which glTF Transform doesn't know, marked
    //  to be written back after
    const vrm = planVrm(bytes);
    const doc = await io.readBinary(vrm?.bytes ?? bytes);
    const nodes = doc.getRoot().listNodes();
    const bonesBefore = new Set(doc.getRoot().listSkins().flatMap(s => s.listJoints())).size;
    if (doc.getRoot().listBuffers().length < 1) {
        doc.createBuffer();
    }

    const trianglesBefore = shownTriangles(doc);
    const largest = Math.max(0, ...doc.getRoot().listTextures().map(t => Math.max(...(t.getSize() ?? [0, 0]))));
    const drawCallsBefore = shownDrawCalls(doc);
    const bones = target.bones ?? LightBudget.bones;
    const heavy = undefined !== target.bytes && bytes.length > target.bytes;
    if (!heavy && trianglesBefore <= target.triangles && largest <= target.textureSide && drawCallsBefore <= (target.drawCalls ?? LightBudget.drawCalls) && bonesBefore <= bones) {
        return { fits: true };
    }
    //  bones first, so what's simplified is weighted as it'll be drawn
    const folded = foldBones(doc, nodes, bones, vrm?.plan ?? null);
    //  parts riding moved nodes skinned to them, so they can be merged
    skinRiders(doc, bones);
    //  plain colours onto the vertices first, so the simplifier weighs them
    foldColours(doc);
    if (trianglesBefore > target.triangles) {
        await MeshoptSimplifier.ready;
        //  a little under, as each primitive lands near its own share
        const ratio = (target.triangles * 0.95) / trianglesBefore;
        const head = new Set((vrm?.plan.head ?? []).map(i => nodes[i]!));
        const parts = doc.getRoot().listMeshes().flatMap(mesh => {
            const shown = doc.getRoot().listNodes().filter(n => n.getMesh() === mesh).length;
            return mesh.listPrimitives().map(prim => {
                const hold = head.size ? headHold(doc, prim, head) : null;
                const held = hold ? hold.reduce((n, h) => n + h, 0) / hold.length : 0;
                return { prim, hold, triangles: shown * trianglesOf(prim), keen: 1 + (HeadShare - 1) * held };
            });
        });
        //  the keener parts' extra taken from all alike, the whole as before
        const even = parts.reduce((n, p) => n + p.triangles, 0) / (parts.reduce((n, p) => n + p.triangles * p.keen, 0) || 1);
        for (const p of parts) {
            simplify(doc, p.prim, ratio * p.keen * even, MaxShapeError, false, p.hold);
        }
    }

    //  then the parts made fewer draw calls: after simplifying, since the
    //  shape's limit is a share of each part's own size, and of a merged
    //  whole a small part (an eye) would lose its shape
    mergeParts(doc);
    prune(doc);

    let textures = 0;
    const basisu = doc.createExtension(KHRTextureBasisu).setRequired(true);
    //  each picture's side: the level's, and where together they'd be more
    //  pixels than the checker takes (an avatar's many), the largest halved
    //  until they aren't
    const pictures = doc.getRoot().listTextures().filter(t => t.getImage() && ['image/png', 'image/jpeg'].includes(t.getMimeType()));
    const sides = new Map(pictures.map(t => [t, Math.min(target.textureSide, Math.max(...(t.getSize() ?? [target.textureSide, target.textureSide])))]));
    const area = (t: Texture) => {
        const [w, h] = t.getSize() ?? [1, 1];
        const scale = Math.min(1, sides.get(t)! / Math.max(w, h));
        return Math.round(w * scale) * Math.round(h * scale);
    };
    while (pictures.reduce((n, t) => n + area(t), 0) > (target.texturePixels ?? LightBudget.texturePixels)) {
        const largest = pictures.reduce((a, b) => (area(b) > area(a) ? b : a));
        if (sides.get(largest)! <= 64) {
            break;
        }
        sides.set(largest, Math.floor(sides.get(largest)! / 2));
    }
    for (const texture of target.keepPictures ? [] : doc.getRoot().listTextures()) {
        const type = texture.getMimeType();
        const image = texture.getImage();
        if (!image || ('image/png' !== type && 'image/jpeg' !== type)) {
            continue;
        }
        const pixels = shrink(decode(image, type), sides.get(texture) ?? target.textureSide);
        //  a compressed picture can't be read in the browser, so the colour a
        //  part glows, for the light it gives, is said beside it
        const glows = doc.getRoot().listMaterials().filter(m => m.getEmissiveTexture() === texture);
        const glow = glows.length ? glowOf(pixels) : null;
        for (const m of glow ? glows : []) {
            m.setExtras({ ...m.getExtras(), hubGlow: glow });
        }
        texture.setImage(await encodeKtx2(pixels, useOf(doc, texture))).setMimeType('image/ktx2');
        textures++;
    }
    if (0 === textures) {
        basisu.dispose();
    }

    const written = Buffer.from(await io.writeBinary(doc));
    const glb = vrm ? restoreVrm(written, vrm.plan) : written;
    return {
        glb,
        figures: { trianglesBefore, trianglesAfter: shownTriangles(doc), drawCallsBefore, drawCallsAfter: shownDrawCalls(doc), textures, ...(folded ? { bonesBefore: folded.before, bonesAfter: folded.after } : {}) },
    };
}
