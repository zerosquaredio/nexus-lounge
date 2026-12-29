//  A thing's model as it looks now, as one file to take to Blender or any other
//  tool (build_inspect.md §5, step 5): what was changed of its parts and
//  materials (building_parts.ts, building_materials.ts), which the views only
//  draw, made part of a copy of the file. What's hidden or taken off is left
//  out. The model stands in metres, as large as it's drawn, its thing's foot at
//  the file's middle, so it can be brought back to the same spot.
//
//  Drawn the same by web/model_parts.js and web/model_materials.js: a change
//  there is made here too. Pure work on bytes, run in a worker
//  (model_export_worker.ts).

import { Logger, NodeIO, type Document, type Material, type Mesh, type Node, type Primitive, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsEmissiveStrength } from '@gltf-transform/extensions';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { moveOf } from '../web/model_parts.js';
import type { MaterialChange, MaterialChanges } from './building_materials.ts';
import type { PartChange } from './building_parts.ts';
import { decode, prune } from './cutdown.ts';
import { invert } from './cutdown_vrm.ts';
import { type Box, boxOfModel, Identity, type Mat, multiply, spread } from './model_bounds.ts';

export interface ExportOrder {
    //  what's changed of it, by its nodes' and its materials' places in the file
    changed: Record<string, PartChange>;
    materials: MaterialChanges;
    //  the box it's fitted to where it stands, metres
    size: { x: number; y: number; z: number };
    title: string;
    //  whose it is, under what licence, and what was changed: in the file
    credit: string;
    about: Record<string, string>;
}

//  as near as makes no difference to a model already in metres at its thing's
//  foot: left as it is, so one that goes out and back gathers no wrappers
const Near = 0.02;
const JpegQuality = 95;

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const srgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const colourOf = (hex: string): [number, number, number] => [1, 3, 5].map(i => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
//  how light a recoloured dot is (look_colours.js coloured's shader)
const lightness = (r: number, g: number, b: number): number => Math.min(1, 0.12 + 1.1 * Math.sqrt(Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b)));

//  ---- parts ----

type TRS = Pick<Node, 'getTranslation' | 'getRotation' | 'getScale' | 'getMatrix'>;

//  What |node| is on, outermost first, as the file has it
function above(node: Node): Node[] {
    const out: Node[] = [];
    for (let p = node.getParentNode(); p; p = p.getParentNode()) {
        out.unshift(p);
    }
    return out;
}

const placeOf = (nodes: readonly TRS[]): Mat => nodes.reduce((m, n) => multiply(m, n.getMatrix()), Identity);

const below = (node: Node): Node[] => {
    const out: Node[] = [];
    node.traverse(n => out.push(n));
    return out;
};

//  The middle of |node| and all on it, in the model's space (as three.js has
//  a shape's box: as far out as its shape keys may take it)
function middleOf(node: Node): { x: number; y: number; z: number } {
    const box: Box = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    for (const n of below(node)) {
        const at = placeOf([...above(n), n]);
        for (const p of n.getMesh()?.listPrimitives() ?? []) {
            const a = p.getAttribute('POSITION');
            if (!a) {
                continue;
            }
            const lo = a.getMinNormalized([]);
            const hi = a.getMaxNormalized([]);
            const out = [0, 0, 0];
            for (const t of p.listTargets()) {
                const d = t.getAttribute('POSITION');
                const [least, most] = d ? [d.getMinNormalized([]), d.getMaxNormalized([])] : [out, out];
                out.forEach((v, i) => (out[i] = Math.max(v, Math.abs(least[i]!), Math.abs(most[i]!))));
            }
            spread(box, at, lo.map((v, i) => v - out[i]!), hi.map((v, i) => v + out[i]!));
        }
    }
    return Number.isFinite(box.lo[0]!) ? { x: (box.lo[0]! + box.hi[0]!) / 2, y: (box.lo[1]! + box.hi[1]!) / 2, z: (box.lo[2]! + box.hi[2]!) / 2 } : { x: 0, y: 0, z: 0 };
}

const quatTurn = ([x, y, z, w]: readonly number[], v: readonly number[]): [number, number, number] => {
    const t = [2 * (y! * v[2]! - z! * v[1]!), 2 * (z! * v[0]! - x! * v[2]!), 2 * (x! * v[1]! - y! * v[0]!)];
    return [v[0]! + w! * t[0]! + y! * t[2]! - z! * t[1]!, v[1]! + w! * t[1]! + z! * t[0]! - x! * t[2]!, v[2]! + w! * t[2]! + x! * t[1]! - y! * t[0]!];
};

//  |node| held in a frame that moves it as |change| says: |on|, what it's on,
//  and |middle|, both as the file has them
function frame(doc: Document, node: Node, change: PartChange, on: Node[], middle: { x: number; y: number; z: number }): void {
    const move = moveOf(change, middle).elements;
    const place = placeOf(on);
    if (on.some(n => n.getScale().some(v => !v))) {
        return;
    }
    const name = node.getName() || 'part';
    const whole = multiply(multiply(invert(place), move), place);
    const one = doc.createNode(`${name} (moved)`).setMatrix(whole as never);
    let chain = [one];
    //  what it's on may be stretched more one way than another: then no one
    //  node can say the move, and it's undone and done again a step at a time
    const size = Math.max(...whole.map(Math.abs));
    if (one.getMatrix().some((v, i) => Math.abs(v - whole[i]!) > 1e-4 * size)) {
        one.dispose();
        const step = (): Node => doc.createNode(`${name} (moved)`);
        chain = [
            ...[...on].reverse().flatMap(n => {
                const [x, y, z, w] = n.getRotation();
                const back: [number, number, number, number] = [-x, -y, -z, w];
                const t = quatTurn(back, n.getTranslation()).map(v => -v) as [number, number, number];
                return [step().setScale(n.getScale().map(v => 1 / v) as [number, number, number]), step().setRotation(back).setTranslation(t)];
            }),
            step().setMatrix(move as never),
            ...on.map(n => step().setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale())),
        ];
    }
    const parent = node.getParentNode();
    const scenes = parent ? [] : doc.getRoot().listScenes().filter(s => s.listChildren().includes(node));
    chain.reduce((a, b) => (a.addChild(b), b)).addChild(node);
    parent?.addChild(chain[0]!);
    scenes.forEach(s => s.addChild(chain[0]!));
}

//  What |tops| and all on them show, left out; bones and what a clip moves stay
function leaveOut(doc: Document, tops: Node[]): void {
    const root = doc.getRoot();
    const gone = new Set(tops.flatMap(below));
    for (const n of gone) {
        n.setMesh(null).setSkin(null).setCamera(null);
        n.listExtensions().forEach(e => n.setExtension(e.extensionName, null));
    }
    const clips = root.listAnimations();
    for (const c of clips.flatMap(a => a.listChannels())) {
        if ('weights' === c.getTargetPath() && gone.has(c.getTargetNode()!)) {
            c.dispose();
        }
    }
    const used = new Set<Node | null>([...clips.flatMap(a => a.listChannels().map(c => c.getTargetNode())), ...root.listSkins().flatMap(s => [s.getSkeleton(), ...s.listJoints()])]);
    //  (the farthest down first)
    for (const n of [...gone].reverse()) {
        if (!used.has(n) && !n.listChildren().length) {
            n.dispose();
        }
    }
    const worn = new Set(root.listNodes().map(n => n.getSkin()));
    for (const s of root.listSkins()) {
        if (!worn.has(s)) {
            s.dispose();
        }
    }
}

//  ---- materials ----

class Dresser {
    private readonly doc: Document;
    private readonly pictures = new Map<string, Texture | null>();
    private readonly made = new Map<string, Material>();
    private readonly places = new Map<Material, number>();

    constructor(doc: Document) {
        this.doc = doc;
        doc.getRoot().listMaterials().forEach((m, i) => this.places.set(m, i));
    }

    //  |texture|'s picture with each of its dots changed by |dot|, as another;
    //  null where it can't be read
    private repaint(texture: Texture, key: string, dot: (px: Uint8Array, i: number) => void, exact = false): Texture | null {
        const id = `${this.doc.getRoot().listTextures().indexOf(texture)} ${key}`;
        let own = this.pictures.get(id);
        if (undefined === own) {
            const type = texture.getMimeType();
            const image = texture.getImage();
            if (!image || !['image/png', 'image/jpeg'].includes(type)) {
                own = null;
            } else {
                const { width, height, rgba } = decode(image, type);
                const data = Buffer.from(rgba);
                for (let i = 0; i < data.length; i += 4) {
                    dot(data, i);
                }
                const photo = 'image/jpeg' === type && !exact;
                own = this.doc
                    .createTexture(texture.getName())
                    .setImage(photo ? jpeg.encode({ width, height, data }, JpegQuality).data : PNG.sync.write(Object.assign(new PNG({ width, height }), { data }), { deflateLevel: 6 }))
                    .setMimeType(photo ? 'image/jpeg' : 'image/png');
            }
            this.pictures.set(id, own);
        }
        return own;
    }

    //  |prim|'s colours at its corners: taken off, or kept as light and dark
    //  alone (a new list of them); what they come to on the whole
    private corners(prim: Primitive, how: 'plain' | 'paint', factor: readonly number[], pictured: boolean): number[] {
        const was = prim.getAttribute('COLOR_0');
        if (!was) {
            return [1, 1, 1];
        }
        const n = was.getCount();
        const mean = [0, 0, 0];
        const c: number[] = [];
        const grey = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
            was.getElement(i, c);
            mean.forEach((v, k) => (mean[k] = v + c[k]! / n));
            const light = lightness(c[0]! * factor[0]!, c[1]! * factor[1]!, c[2]! * factor[2]!);
            grey.set([light, light, light, 4 === was.getElementSize() ? c[3]! : 1], i * 4);
        }
        //  (with a picture too the two can't be told apart in a file: the
        //  picture then carries it, all of it as light as they are overall)
        prim.setAttribute('COLOR_0', 'plain' === how || pictured ? null : this.doc.createAccessor().setType('VEC4').setArray(grey).setBuffer(was.getBuffer()));
        return mean;
    }

    private changed(material: Material, change: MaterialChange, prim: Primitive): Material {
        const key = `${this.places.get(material)} ${JSON.stringify(change)}`;
        const factor = material.getBaseColorFactor();
        const picture = material.getBaseColorTexture();
        const paint = 'paint' === change.how && !!change.colour;
        const plain = 'plain' === change.how;
        const corners = plain || paint ? this.corners(prim, plain ? 'plain' : 'paint', factor, !!picture) : [1, 1, 1];
        const hasCorners = !!prim.getAttribute('COLOR_0');
        const had = this.made.get(`${key} ${hasCorners}`);
        if (had) {
            return had;
        }
        const own = material.clone();
        this.made.set(`${key} ${hasCorners}`, own);
        if (change.colour) {
            const to = colourOf(change.colour);
            let light = 1;
            if (paint && picture) {
                const f = corners.map((v, k) => v * factor[k]!);
                const table = Float32Array.from({ length: 256 }, (_, v) => linear(v / 255));
                own.setBaseColorTexture(
                    this.repaint(picture, `paint ${f.join()}`, (px, i) => {
                        px[i] = px[i + 1] = px[i + 2] = Math.round(255 * srgb(lightness(table[px[i]!]! * f[0]!, table[px[i + 1]!]! * f[1]!, table[px[i + 2]!]! * f[2]!)));
                    }) ?? picture
                );
            } else if (paint && !hasCorners) {
                light = lightness(factor[0], factor[1], factor[2]);
            }
            own.setBaseColorFactor([to[0] * light, to[1] * light, to[2] * light, factor[3]]);
        }
        if (plain) {
            own.setBaseColorTexture(null);
        }
        if (!own.getExtension('KHR_materials_unlit')) {
            this.shine(own, change);
            this.glow(own, change);
        }
        if (undefined !== change.clear) {
            const [r, g, b] = own.getBaseColorFactor();
            own.setBaseColorFactor([r, g, b, 1 - change.clear]).setAlphaMode(change.clear > 0 ? 'BLEND' : 'OPAQUE');
            own.setExtension('KHR_materials_transmission', null).setExtension('KHR_materials_volume', null);
        }
        return own;
    }

    //  how metallic and rough: one picture says both, so where only one is set
    //  its share of the picture is made to say nothing
    private shine(own: Material, change: MaterialChange): void {
        const picture = own.getMetallicRoughnessTexture();
        const { metal, rough } = change;
        if (undefined !== metal) {
            own.setMetallicFactor(metal);
        }
        if (undefined !== rough) {
            own.setRoughnessFactor(rough);
        }
        if (picture && undefined !== metal && undefined !== rough) {
            own.setMetallicRoughnessTexture(null);
        } else if (picture && (undefined !== metal || undefined !== rough)) {
            const at = undefined !== metal ? 2 : 1;
            own.setMetallicRoughnessTexture(this.repaint(picture, `only ${at}`, (px, i) => (px[i + at] = 255), true) ?? picture);
        }
    }

    private glow(own: Material, change: MaterialChange): void {
        if (change.glow) {
            own.setEmissiveFactor(colourOf(change.glow));
        }
        if (0 === change.bright) {
            own.setEmissiveFactor([0, 0, 0]).setEmissiveTexture(null).setExtension('KHR_materials_emissive_strength', null);
        } else if (undefined !== change.bright) {
            const strength = this.doc.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(change.bright);
            own.setExtension('KHR_materials_emissive_strength', strength);
        }
    }

    //  |nodes| (each at its place in the file) given what's changed: a part's
    //  own in place of the whole's
    dress(nodes: Node[], whole: MaterialChanges, parts: Record<string, PartChange>): void {
        const meshes = new Map<string, Mesh>();
        const all = this.doc.getRoot().listMeshes();
        nodes.forEach((node, n) => {
            const mesh = node.isDisposed() ? null : node.getMesh();
            if (!mesh) {
                return;
            }
            const its = parts[n]?.materials ?? {};
            const asked = mesh.listPrimitives().map(p => {
                const at = this.places.get(p.getMaterial()!);
                return undefined === at ? null : (its[at] ?? whole[at] ?? null);
            });
            if (!asked.some(Boolean)) {
                return;
            }
            const key = `${all.indexOf(mesh)} ${JSON.stringify(asked)}`;
            let own = meshes.get(key);
            if (!own) {
                own = mesh.clone();
                mesh.listPrimitives().forEach(p => own!.removePrimitive(p));
                mesh.listPrimitives().forEach((p, i) => {
                    const prim = asked[i] ? p.clone() : p;
                    if (asked[i]) {
                        prim.setMaterial(this.changed(p.getMaterial()!, asked[i]!, prim));
                    }
                    own!.addPrimitive(prim);
                });
                meshes.set(key, own);
            }
            node.setMesh(own);
        });
    }
}

//  ---- the whole ----

//  The model in |glb| as |order| says it looks
export async function exportModel(glb: Uint8Array, order: ExportOrder): Promise<Buffer> {
    const box = boxOfModel(Buffer.from(glb.buffer, glb.byteOffset, glb.byteLength));
    const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
    const doc = await io.readBinary(glb);
    const root = doc.getRoot();
    const nodes = root.listNodes();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    if (!scene || !box) {
        throw new Error('it has nothing to show');
    }
    const parts = Object.entries(order.changed).flatMap(([n, change]) => (nodes[Number(n)] ? [{ node: nodes[Number(n)]!, change }] : []));
    //  each as the file has it, before any is moved
    const moved = parts.filter(({ change: c }) => (c.at || c.turn || c.size) && !c.hide && !c.gone).map(p => ({ ...p, on: above(p.node), middle: middleOf(p.node) }));
    new Dresser(doc).dress(nodes, order.materials, order.changed);
    for (const m of moved) {
        frame(doc, m.node, m.change, m.on, m.middle);
    }
    const gone = parts.filter(({ change: c }) => c.hide || c.gone).map(p => p.node);
    if (gone.length) {
        leaveOut(doc, gone);
    }
    if (!root.listNodes().some(n => n.getMesh())) {
        throw new Error('all of it is hidden or taken off');
    }
    //  as the views fit it (web/space_common.js fit), all of it as made
    const wide = box.hi.map((h, i) => h - box.lo[i]!);
    const per = Math.min(order.size.x / (wide[0] || 1), order.size.y / (wide[1] || 1), order.size.z / (wide[2] || 1));
    const foot = [(box.lo[0]! + box.hi[0]!) / 2, box.lo[1]!, (box.lo[2]! + box.hi[2]!) / 2].map(v => -v * per) as [number, number, number];
    if (Math.abs(per - 1) > Near || foot.some(v => Math.abs(v) > Near)) {
        const whole = doc.createNode(order.title).setScale([per, per, per]).setTranslation(foot);
        for (const n of scene.listChildren()) {
            whole.addChild(n);
        }
        scene.addChild(whole);
    }
    //  (Blender shows these among a scene's own properties)
    scene.setName(order.title).setExtras({ ...scene.getExtras(), credit: order.credit });
    const asset = root.getAsset();
    asset.copyright = order.credit;
    asset.extras = order.about;
    prune(doc);
    return Buffer.from(await io.writeBinary(doc));
}
