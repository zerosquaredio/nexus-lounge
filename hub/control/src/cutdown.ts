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
import { ALL_EXTENSIONS, KHRMeshQuantization, KHRTextureBasisu } from '@gltf-transform/extensions';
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
    //  a whole place, its size in metres: what gives way is what moves its
    //  surfaces least, alike all over
    place?: boolean;
    //  its pictures left as they are (PNG, JPEG): for a model made light to
    //  go into the library, which takes no KTX2, not for the hub's own copy
    keepPictures?: boolean;
    //  its nodes left each in its place in the file, none merged, so parts of
    //  it can still be told apart (building_parts.ts), and its materials too
    keepParts?: boolean;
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
    setUASTC(on: boolean): void;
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

//  jpeg-js's decoder, changed to take less memory (vendor/jpeg-js)
const decodeJpeg = createRequire(import.meta.url)('../vendor/jpeg-js/decoder.cjs') as typeof jpeg.decode;

//  a picture's raw pixels, four bytes each
export interface Pixels {
    width: number;
    height: number;
    rgba: Uint8Array;
}

//  The largest picture decoded, whatever the checker took: the checker
//  holds a `3d` model's to 4096 a side; and what the decoder may take for
//  one, by its own count: 257 MB for a photo that size at full colour
const MaxDecodedPixels = 4096 * 4096;
const MaxDecodeMb = 288;

export function decode(bytes: Uint8Array, mediaType: string): Pixels {
    if ('image/png' === mediaType) {
        const png = PNG.sync.read(Buffer.from(bytes));
        return { width: png.width, height: png.height, rgba: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
    }
    const j = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: MaxDecodedPixels / 1e6 + 1, maxMemoryUsageInMB: MaxDecodeMb });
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

//  A large picture that's dark, as a room's light painted into its walls is,
//  stays a photo: the compressed kind says a colour in steps of 8 of 255,
//  which in the dark are blotches of other colours, however well it's made
//  (2026-12-25). A photo is no more to send, though more to hold once
//  unpacked, so only the few that need it: this many pixels a side as the
//  model has it, and this dark, all its pixels together, of 255
const PhotoFromSide = 2048;
const PhotoBelow = 40;
const PhotoQuality = 90;

export function staysPhoto(p: Pixels, was: number, use: Use): boolean {
    if ('colour' !== use || was < PhotoFromSide) {
        return false;
    }
    let sum = 0;
    for (let i = 0; i < p.rgba.length; i += 4) {
        if (p.rgba[i + 3]! < 255) {
            return false; //  (a photo has no see-through)
        }
        sum += 0.3 * p.rgba[i]! + 0.59 * p.rgba[i + 1]! + 0.11 * p.rgba[i + 2]!;
    }
    return sum / (p.rgba.length / 4) < PhotoBelow;
}

//  the most pixels of one model in the finer kind, a byte and a third each
const FineMost = 8 * 1024 * 1024;

//  |fine|: in the larger kind (UASTC, not packed with Zstandard, which
//  three.js's transcoder can't read: the hub packs the whole copy to send
//  it), for a picture that glows: the small kind has two shades of one colour to each 4 by 4
//  pixels, and thin red letters on black came out as blots (2026-12-29)
async function encodeKtx2(p: Pixels, use: Use, fine = false): Promise<Uint8Array> {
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
        if (fine) {
            enc.setUASTC(true);
        }
        //  a byte a pixel at most, and a third for its smaller sizes; room to spare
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
//  the same for a part of a place, in metres of shape: a whole picture's
//  width at the least (more where it spans more: pictureSpan), a normal
//  turned about, black to white (as the eye has it: a night street's light
//  is all near black)
const PlaceWeights = [1, 1, 0.05, 0.05, 0.05, 1.5, 1.5, 1.5];
//  How far a place's surfaces are let move, in metres: a little, then more,
//  until it's light enough or past the most (the first figure, while no part
//  may lose its surface)
const PlaceFirst = 0.004;
const PlaceStep = 1.15;
const PlaceCareful = 0.05;
const PlaceMost = 0.6;
//  A lit sign's, as a share of the rest's: thin edges and letters
const PlaceSign = 0.5;
//  and the least of its surface a part keeps
const PlaceArea = 0.85;
//  The most a primitive's shape may move, as a share of its size: parts
//  laid close over one another (a helmet over a head) are simplified each
//  on its own, and past this the one beneath shows through. A model already
//  lean may so stay over its share (the room as a whole sees to that: §7)
const MaxShapeError = 0.02;

//  Parts that glow all over in one colour (neon lettering), whose outline is
//  all there is to see: cut to a share like the rest, the letters come out
//  jagged (the Lucky Cat's, 2026-12-27). So they're let move less, a finer
//  step tried while one costs them their surface, and what they keep beyond
//  their share comes from the other parts; but where all of them together
//  would take more than this much of the whole, they're cut like the rest
const GlowSteps = [0.003, 0.001, 0.0003];
const GlowArea = 0.97;
const GlowMost = 1 / 3;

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

//  A primitive as the simplifier takes it; null for what it can't
interface Weighed {
    indices: Uint32Array;
    positions: Float32Array;
    attributes: Float32Array;
}
function weigh(prim: Primitive): Weighed | null {
    const position = prim.getAttribute('POSITION');
    if (!position || Triangles !== prim.getMode()) {
        return null;
    }
    const vertices = position.getCount();
    const given = prim.getIndices();
    const indices = new Uint32Array(given ? given.getCount() : vertices);
    for (let i = 0; i < indices.length; i++) {
        indices[i] = given ? given.getScalar(i) : i;
    }
    const positions = new Float32Array(vertices * 3);
    const el: number[] = [];
    for (let i = 0; i < vertices; i++) {
        positions.set(position.getElement(i, el).slice(0, 3), i * 3);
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
    return { indices, positions, attributes };
}

//  |prim| drawn by |out| of its triangles' corners alone, its other
//  vertices let go
function keepOnly(doc: Document, prim: Primitive, out: Uint32Array): void {
    //  a small part simplified away is kept as it was: a primitive needs
    //  something to draw
    if (out.length < 3) {
        return;
    }
    const given = prim.getIndices();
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
        .setBuffer(prim.getAttribute('POSITION')!.getBuffer() ?? doc.getRoot().listBuffers()[0]!);
    prim.setIndices(index);
    letGo(given);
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
    const weighed = weigh(prim);
    if (!weighed) {
        return;
    }
    const { indices, positions, attributes } = weighed;
    const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
    if (target >= indices.length) {
        return;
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
    keepOnly(doc, prim, out);
}

//  the area |indices| draw, in square metres
function areaOf(positions: Float32Array, indices: Uint32Array): number {
    let sum = 0;
    const p = (i: number, k: number) => positions[indices[i]! * 3 + k]!;
    for (let t = 0; t + 2 < indices.length; t += 3) {
        const u = [0, 1, 2].map(k => p(t + 1, k) - p(t, k));
        const v = [0, 1, 2].map(k => p(t + 2, k) - p(t, k));
        sum += Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
    }
    return sum;
}

//  whether |prim| glows all over in its one colour
function glowsPlain(prim: Primitive): boolean {
    const m = prim.getMaterial();
    return !!m && !m.getEmissiveTexture() && Math.max(...m.getEmissiveFactor()) > 0;
}

//  |prim|'s corners at the fewest triangles that keep its outline; all of
//  them, where none fewer do
function outlined(prim: Primitive): Uint32Array | null {
    const w = weigh(prim);
    if (!w) {
        return null;
    }
    const area = areaOf(w.positions, w.indices);
    //  (its normals and place in a picture don't show: it's all one colour)
    for (const step of GlowSteps) {
        const [out] = MeshoptSimplifier.simplify(w.indices, w.positions, 3, 3, step);
        if (out.length >= 3 && areaOf(w.positions, out) >= area * GlowArea) {
            return out;
        }
    }
    return w.indices;
}

//  How many metres of |w|'s surface one width of its picture covers, on the
//  whole; 0 where it has none. A slip in the picture is then reckoned as it
//  shows: the Long Street's dragon gate, ten metres of it from one picture,
//  had the blue of its trim dragged into the orange beside it (2026-12-29)
function pictureSpan(w: Weighed): number {
    const flat = new Float32Array((w.attributes.length / 8) * 3);
    for (let i = 0; i < flat.length / 3; i++) {
        flat[i * 3] = w.attributes[i * 8]!;
        flat[i * 3 + 1] = w.attributes[i * 8 + 1]!;
    }
    const covered = areaOf(flat, w.indices);
    return covered > 1e-6 ? Math.sqrt(areaOf(w.positions, w.indices) / covered) : 0;
}

//  A whole place made at most |most| triangles. Not a share of each part: a
//  plain wall would lose the corners it needs (a doorway) while a carved
//  front kept what no one sees. All its surfaces are let move the same few
//  millimetres, then more; a part that would lose its surface so (thin
//  panels, wires) less than the rest, unless that isn't enough
async function thinPlace(doc: Document, most: number): Promise<void> {
    await MeshoptSimplifier.ready;
    const shown = (p: Primitive) => doc.getRoot().listNodes().filter(n => n.getMesh()?.listPrimitives().includes(p)).length;
    const parts = [...new Set(doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()))].flatMap(prim => {
        const w = weigh(prim);
        w?.attributes.forEach((v, i) => i % 8 > 4 && (w.attributes[i] = Math.sqrt(Math.max(0, v))));
        //  the weights are against the part's size: here, against a metre
        const size = w ? MeshoptSimplifier.getScale(w.positions, 3) || 1 : 1;
        const span = w ? Math.max(1, pictureSpan(w)) : 1;
        return w && w.indices.length ? [{ prim, w, shown: shown(prim), area: areaOf(w.positions, w.indices), weights: PlaceWeights.map((v, i) => (v * (i < 2 ? span : 1)) / size), out: w.indices, held: false, share: prim.getMaterial()?.getEmissiveTexture() ? PlaceSign : 1 }] : [];
    });
    const total = () => parts.reduce((n, p) => n + (p.shown * p.out.length) / 3, 0);
    for (const careful of [true, false]) {
        for (let metres = PlaceFirst; metres < (careful ? PlaceCareful : PlaceMost) && total() > most; metres *= PlaceStep) {
            for (const p of parts.filter(q => !careful || !q.held)) {
                const [out] = MeshoptSimplifier.simplifyWithAttributes(p.w.indices, p.w.positions, 3, p.w.attributes, 8, p.weights, null, 3, metres * p.share, ['ErrorAbsolute', 'Permissive', 'Prune']);
                if (careful && areaOf(p.w.positions, out) < p.area * PlaceArea) {
                    p.held = true;
                } else if (out.length < p.out.length) {
                    //  (gone altogether, a corner of it: a primitive needs
                    //  something to draw)
                    p.out = out.length ? out : p.w.indices.slice(0, 3);
                }
            }
        }
    }
    for (const p of parts) {
        keepOnly(doc, p.prim, p.out);
    }
}

//  Each vertex in fewer bytes, drawn the same: its normal in 8 bits a part,
//  and where it is in its picture in 16, where that's within the picture
//  (a picture that repeats needs more). Not of a part that bends or is
//  skinned, whose shapes and bones work on them as they are; nor its light
//  or place, whose steps would show
export function packVertices(doc: Document): void {
    const made = new Map<Accessor, Accessor>();
    const quantized = doc.createExtension(KHRMeshQuantization);
    let normals = false;
    for (const prim of new Set(doc.getRoot().listMeshes().flatMap(m => m.listPrimitives()))) {
        if (prim.listTargets().length || prim.getAttribute('JOINTS_0')) {
            continue;
        }
        for (const semantic of prim.listSemantics()) {
            const a = prim.getAttribute(semantic)!;
            const values = a.getArray();
            const normal = 'NORMAL' === semantic;
            if (!(values instanceof Float32Array) || !(normal || semantic.startsWith('TEXCOORD_')) || !values.every(v => v >= (normal ? -1.001 : 0) && v <= (normal ? 1.001 : 1))) {
                continue;
            }
            let packed = made.get(a);
            if (!packed) {
                const most = normal ? 127 : 65535;
                const array = normal ? new Int8Array(values.length) : new Uint16Array(values.length);
                values.forEach((v, i) => (array[i] = Math.round(Math.max(-1, Math.min(1, v)) * most)));
                packed = doc.createAccessor().setType(a.getType()).setNormalized(true).setArray(array).setBuffer(a.getBuffer());
                made.set(a, packed);
            }
            normals ||= normal;
            prim.setAttribute(semantic, packed);
            letGo(a);
        }
    }
    if (normals) {
        quantized.setRequired(true);
    } else {
        quantized.dispose();
    }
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
//  (|materials|: those kept, so each stays in its place)
export function prune(doc: Document, materials = false): void {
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
        if (!materials && unused(m)) {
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
    if (!target.keepParts) {
        skinRiders(doc, bones);
    }
    //  plain colours onto the vertices first, so the simplifier weighs them
    if (!target.keepParts) {
        foldColours(doc);
    }
    if (target.place && trianglesBefore > target.triangles) {
        await thinPlace(doc, target.triangles);
    } else if (trianglesBefore > target.triangles) {
        await MeshoptSimplifier.ready;
        const head = new Set((vrm?.plan.head ?? []).map(i => nodes[i]!));
        const parts = doc.getRoot().listMeshes().flatMap(mesh => {
            const shown = doc.getRoot().listNodes().filter(n => n.getMesh() === mesh).length;
            return mesh.listPrimitives().map(prim => {
                const hold = head.size ? headHold(doc, prim, head) : null;
                const held = hold ? hold.reduce((n, h) => n + h, 0) / hold.length : 0;
                return { prim, hold, triangles: shown * trianglesOf(prim), keen: 1 + (HeadShare - 1) * held };
            });
        });
        //  neon first, by its outline (an avatar's glowing parts are its
        //  own, and cut like the rest of it)
        const neon = new Map(vrm ? [] : parts.filter(p => glowsPlain(p.prim)).map(p => [p, outlined(p.prim)] as const));
        const kept = [...neon].reduce((n, [p, out]) => n + (out ? (p.triangles / (trianglesOf(p.prim) || 1)) * (out.length / 3) : 0), 0);
        if (kept > target.triangles * GlowMost) {
            neon.clear();
        }
        const rest = parts.filter(p => !neon.get(p));
        for (const [p, out] of neon) {
            if (out) {
                keepOnly(doc, p.prim, out);
            }
        }
        //  a little under, as each primitive lands near its own share
        const triangles = rest.reduce((n, p) => n + p.triangles, 0);
        const ratio = (target.triangles * 0.95 - (neon.size ? kept : 0)) / (triangles || 1);
        //  the keener parts' extra taken from all alike, the whole as before
        const even = triangles / (rest.reduce((n, p) => n + p.triangles * p.keen, 0) || 1);
        for (const p of rest) {
            simplify(doc, p.prim, ratio * p.keen * even, MaxShapeError, false, p.hold);
        }
    }

    //  then the parts made fewer draw calls: after simplifying, since the
    //  shape's limit is a share of each part's own size, and of a merged
    //  whole a small part (an eye) would lose its shape
    if (!target.keepParts) {
        mergeParts(doc);
    }
    prune(doc, target.keepParts);
    packVertices(doc);

    let textures = 0;
    const basisu = doc.createExtension(KHRTextureBasisu).setRequired(true);
    //  each picture's side: the level's, and where together they'd be more
    //  pixels than the checker takes (an avatar's many), the largest halved
    //  until they aren't; in a place, those of its lit signs only once
    //  nothing else is as large as half of them: they're what's read there
    const pictures = doc.getRoot().listTextures().filter(t => t.getImage() && ['image/png', 'image/jpeg'].includes(t.getMimeType()));
    const sides = new Map(pictures.map(t => [t, Math.min(target.textureSide, Math.max(...(t.getSize() ?? [target.textureSide, target.textureSide])))]));
    const area = (t: Texture) => {
        const [w, h] = t.getSize() ?? [1, 1];
        const scale = Math.min(1, sides.get(t)! / Math.max(w, h));
        return Math.round(w * scale) * Math.round(h * scale);
    };
    const signs = new Set(target.place ? doc.getRoot().listMaterials().filter(m => m.getEmissiveTexture()).flatMap(m => [m.getEmissiveTexture(), m.getBaseColorTexture()]) : []);
    const weight = (t: Texture) => area(t) / (signs.has(t) ? 4 : 1);
    while (pictures.reduce((n, t) => n + area(t), 0) > (target.texturePixels ?? LightBudget.texturePixels)) {
        const largest = pictures.reduce((a, b) => (weight(b) > weight(a) ? b : a));
        if (sides.get(largest)! <= 64) {
            break;
        }
        sides.set(largest, Math.floor(sides.get(largest)! / 2));
    }
    //  those that glow go in the finer kind, the smallest first, while they're
    //  few enough for the limits on its file (a thing's at Low: 2 million
    //  pixels, 2.8 MB of the 4 its pictures may take)
    const fine = new Set<Texture>();
    let left = Math.min((target.texturePixels ?? LightBudget.texturePixels) / 4, FineMost);
    for (const t of pictures.filter(p => doc.getRoot().listMaterials().some(m => m.getEmissiveTexture() === p)).sort((a, b) => area(a) - area(b))) {
        left -= area(t);
        if (left >= 0) {
            fine.add(t);
        }
    }
    for (const texture of target.keepPictures ? [] : doc.getRoot().listTextures()) {
        const type = texture.getMimeType();
        const image = texture.getImage();
        if (!image || ('image/png' !== type && 'image/jpeg' !== type)) {
            continue;
        }
        const was = Math.max(...(texture.getSize() ?? [0, 0]));
        const pixels = shrink(decode(image, type), sides.get(texture) ?? target.textureSide);
        //  a compressed picture can't be read in the browser, so the colour a
        //  part glows, for the light it gives, is said beside it
        const glows = doc.getRoot().listMaterials().filter(m => m.getEmissiveTexture() === texture);
        const glow = glows.length ? glowOf(pixels) : null;
        for (const m of glow ? glows : []) {
            m.setExtras({ ...m.getExtras(), hubGlow: glow });
        }
        const use = useOf(doc, texture);
        if (staysPhoto(pixels, was, use)) {
            texture.setImage(jpeg.encode({ width: pixels.width, height: pixels.height, data: pixels.rgba }, PhotoQuality).data).setMimeType('image/jpeg');
            continue;
        }
        texture.setImage(await encodeKtx2(pixels, use, fine.has(texture))).setMimeType('image/ktx2');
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
