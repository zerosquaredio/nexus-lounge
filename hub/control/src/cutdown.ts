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
import { NodeIO, type Accessor, type Document, type Primitive, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import jpeg from 'jpeg-js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { PNG } from 'pngjs';

export interface CutTarget {
    triangles: number; //  of the whole model, each mesh counted for each node showing it
    textureSide: number; //  pixels, the longer side of any picture
}

export interface CutFigures {
    trianglesBefore: number;
    trianglesAfter: number;
    textures: number; //  pictures encoded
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
    const scale = side / Math.max(p.width, p.height);
    if (scale >= 1) {
        return p;
    }
    const width = Math.max(1, Math.round(p.width * scale));
    const height = Math.max(1, Math.round(p.height * scale));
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
        for (let c = 0; c < 4; c++) {
            rgba[i * 4 + c] = Math.round(sums[i * 4 + c]! / counts[i]!);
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
//  The most a primitive's shape may move, as a share of its size: parts
//  laid close over one another (a helmet over a head) are simplified each
//  on its own, and past this the one beneath shows through. A model already
//  lean may so stay over its share (the room as a whole sees to that: §7)
const MaxShapeError = 0.02;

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
//  cut to those still used
function simplify(doc: Document, prim: Primitive, ratio: number): void {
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
    //  Texture coordinates and normals weigh in each collapse: many models
    //  colour their faces from small cells of one picture (an atlas), and
    //  a collapse that drags a corner into another cell smears its colour
    //  over the face. So the shape gives way first, the coordinates
    //  hardly at all
    const uv = prim.getAttribute('TEXCOORD_0');
    const normal = prim.getAttribute('NORMAL');
    const attributes = new Float32Array(vertices * 5);
    for (let i = 0; i < vertices; i++) {
        if (uv) {
            attributes.set(uv.getElement(i, el).slice(0, 2), i * 5);
        }
        if (normal) {
            attributes.set(normal.getElement(i, el).slice(0, 3), i * 5 + 2);
        }
    }
    const [out] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, attributes, 5, [UvWeight, UvWeight, NormalWeight, NormalWeight, NormalWeight], null, target, MaxShapeError);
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

//  ---- the whole ----

//  The copy of |bytes| within |target|; or none, if it's within already
export async function cutDown(bytes: Uint8Array, target: CutTarget): Promise<CutModel | { fits: true }> {
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const doc = await io.readBinary(bytes);
    if (doc.getRoot().listBuffers().length < 1) {
        doc.createBuffer();
    }

    const trianglesBefore = shownTriangles(doc);
    const largest = Math.max(0, ...doc.getRoot().listTextures().map(t => Math.max(...(t.getSize() ?? [0, 0]))));
    if (trianglesBefore <= target.triangles && largest <= target.textureSide) {
        return { fits: true };
    }
    if (trianglesBefore > target.triangles) {
        await MeshoptSimplifier.ready;
        //  a little under, as each primitive lands near its own share
        const ratio = (target.triangles * 0.95) / trianglesBefore;
        for (const mesh of doc.getRoot().listMeshes()) {
            for (const prim of mesh.listPrimitives()) {
                simplify(doc, prim, ratio);
            }
        }
    }

    let textures = 0;
    const basisu = doc.createExtension(KHRTextureBasisu).setRequired(true);
    for (const texture of doc.getRoot().listTextures()) {
        const type = texture.getMimeType();
        const image = texture.getImage();
        if (!image || ('image/png' !== type && 'image/jpeg' !== type)) {
            continue;
        }
        const pixels = shrink(decode(image, type), target.textureSide);
        texture.setImage(await encodeKtx2(pixels, useOf(doc, texture))).setMimeType('image/ktx2');
        textures++;
    }
    if (0 === textures) {
        basisu.dispose();
    }

    const glb = Buffer.from(await io.writeBinary(doc));
    return { glb, figures: { trianglesBefore, trianglesAfter: shownTriangles(doc), textures } };
}
