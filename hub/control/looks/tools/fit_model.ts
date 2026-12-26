//  A model from elsewhere made ready for the hub as a thing or a creature
//  drawn as made (world.object#model): turned to face +z, scaled to metres,
//  its clips named as the hub plays them, and written as one .glb.
//
//    node fit_model.ts IN.(glb|gltf) OUT.glb [--turn DEGREES] [--tip DEGREES] [--height M |
//      --length M] [--clip FROM=TO ...] [--drop CLIP ...]
//      [--colour MATERIAL=#RRGGBB ...] [--glow MATERIAL=#RRGGBB[:GAIN] ...] [--max-side PIXELS] [--jpeg]
//      [--cut CLIP=NAME:START-END[:SECONDS] ...] [--opens near|use]
//      [--px-per-metre N] [--opaque MATERIAL ...] [--see-through MATERIAL=ALPHA ...]
//      [--double-sided MATERIAL ...] [--leave-out NODE ...]
//      [--thin MATERIAL=SHARE ...] [--thin-error E] [--thin-keep-seams MATERIAL ...]
//      [--spin NODE=SECONDS] [--opening X,UP,WIDTH,HEIGHT[,Z][,round][,whole]]
//      [--viewer-still] [--outdoors] [--pack] [--pad-pictures MATERIAL ...] [--strap-behind Z] [--strap-above Y]
//
//  --turn     degrees about the vertical, turning the model left (counter-
//             clockwise seen from above), so that its front faces +z
//  --tip      degrees about the side-to-side axis, before --turn: a model
//             lying down stood up (90: what faced up faces the front, +z;
//             -90: the back)
//  --height   its height in metres; or --length, its longest side along
//             the floor, for a creature longer than it is tall
//  --clip     a clip renamed: "Cat|Chilling=idle" (the hub plays idle, walk
//             and run by name)
//  --drop     a clip left out (a single pose, say)
//  --colour   a material's colour, by its name, as a web colour (sRGB; its
//             see-through kept): another colouring of the same model
//  --glow     what's painted near this hue in a material's colour picture
//             (a neon stripe, a lit eye) made to give its own light, GAIN
//             times as bright as painted (1); a plain material with no
//             picture glows all over in the colour given (a white door
//             kept white in the shade)
//  --max-side its pictures made no larger than this a side (each side a
//             multiple of four), PNG kept PNG and JPEG kept JPEG: for a
//             file over a board's limit, or pictures larger than wanted
//  --cut      a clip made from part of another, its seconds START to END
//             (END before START: played backwards, a close from an open),
//             played in SECONDS if given (faster or slower): "Door
//             Animation=open:0-8.33:2". The clip cut from is left out
//             (linear keys only)
//  --px-per-metre  each picture sized for N pixels per metre of the surface
//             it covers (measured: the surfaces' area in metres and in the
//             picture), never larger than it was or than --max-side; a big
//             wall's picture kept large, a small prop's made small
//  --leave-out a part left out, by its node's name: wings a look is better
//             without, say. Its pictures and data go too where nothing else
//             uses them; its bones stay (clean_rig.ts takes those out)
//  --leave-out-bone the triangles a bone and those below it mostly move,
//             left out: one thing of several sharing a part (a second
//             sword, stowed on wings that were left out)
//  --opaque   a material drawn solid, not blended (one exported as
//             transparent that needn't be; glass by transmission stays glass)
//  --see-through a material blended, at an alpha above 0 and below 1:
//             "Glass=0.25", for glass exported solid (an alpha cut-out
//             with no alpha in its picture, say)
//  --double-sided a material drawn from both sides: a room made to be seen
//             from inside (its faces turned in), so it is solid from outside
//  --thin     the parts drawn in a material thinned to about a SHARE of
//             their triangles (0.05: a twentieth), by the simplifier the
//             hub's lighter copies use: a bed sheet of a million, say.
//             --thin-error: how far the shape may move, a share of each
//             part's size (0.02 as the hub's; up to 0.2) where it can't
//             get near the share without; MATERIAL=SHARE:ERROR, that
//             material's own (a thin cloth whose dark underside lies
//             just below, which a larger error lets show through as
//             dark specks: 0.0005); --thin-keep-seams MATERIAL:
//             its parts never joined across their picture's seams, nor
//             their edges moved (for baked pictures with dark gaps
//             between their pieces, where thinning leaves dark specks)
//  --pack     each vertex in fewer bytes, drawn the same (cutdown.ts
//             packVertices): for a large place
//  --spin     a part turning slowly as the model's idle clip (a globe on
//             a stand): a part, by its node's name (one deeper in the tree
//             lifted to the root, standing where it stood), turning
//             once about the vertical every SECONDS round its middle
//  --pad-pictures  a material's colour picture's pure-black gaps between
//             its pieces filled from their edges, 16 pixels out, before
//             shrinking (baked pictures with no padding, whose black
//             bleeds into the pieces' edges as dark specks)
//  --strap-behind  a worn thing's strap made a part of its own, hidden but
//             where its wearer chooses it (a look option, Strap): every
//             triangle whose middle is behind Z metres (as fitted: front
//             +z, the middle 0); --strap-above Y: and every one above Y
//             metres from the floor (a strap over the top of the head)
//  --viewer-still  shown still at first on the models pages' stage, where
//             others turn (viewerSpin: false in the scene's extras): a
//             projector whose own globe turns
//  --opening  for a gate's frame (web/space_gates.js): where its opening
//             is, in metres as fitted: X its middle, UP its bottom above
//             the floor, WIDTH and HEIGHT; Z the depth that belongs at
//             the wall, if some of it goes behind, seen through the
//             opening as through a hole; "round" for a ring's; "whole"
//             for a frame that stands out of doors, drawn whole behind too
//  --stay     kept where it stands, neither stood on the floor nor put in the
//             middle: a place's own model that isn't lit as by day (a
//             street at night; --outdoors does this too)
//  --outdoors for a place's own model that is its ground and sky, not a
//             room: lit by the sun
//  --opens    for a door or gate with "open" and "close" clips: whether
//             it opens as someone comes near ("near", the default) or only
//             as someone goes through it ("use"); kept in the model
//  --jpeg     PNG pictures stored as JPEG (quality 92), far smaller, but for
//             normal maps (JPEG's blocks show in the shading) and any with
//             transparency; --jpeg-normals: normal maps too (at quality 95,
//             for a file that must be smaller)
//
//  Its JPEG pictures lose any colour profile (APP2 ICC_PROFILE segments),
//  byte for byte otherwise: the hub draws pictures as sRGB, and refuses a
//  profile it can't read.
//
//  Each clip also loses the tracks that never move their node from where
//  it stands (a scale of 1 throughout): the hub takes at most 256 a clip.
//  The model is otherwise as it was; check it after with the preview page.

import { Logger, NodeIO, Primitive, getBounds, type Node, type Skin } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { packVertices, shrink, simplify } from '../../src/cutdown.ts';
import { apply, blend, multiply } from '../../src/cutdown_vrm.ts';

const args = process.argv.slice(2);
const [input, output] = args;
if (!input || !output) {
    console.error('node fit_model.ts IN OUT.glb [--turn DEG] [--tip DEG] [--height M | --length M] [--clip FROM=TO] [--drop CLIP] [--colour MATERIAL=#RRGGBB] [--glow MATERIAL=#RRGGBB[:GAIN]] [--max-side PIXELS] [--jpeg] [--cut CLIP=NAME:START-END[:SECONDS]] [--opens near|use] [--px-per-metre N] [--opaque MATERIAL] [--see-through MATERIAL=ALPHA] [--double-sided MATERIAL] [--leave-out NODE] [--thin MATERIAL=SHARE] [--thin-error E] [--spin NODE=SECONDS] [--opening X,UP,WIDTH,HEIGHT[,Z][,round][,whole]] [--viewer-still] [--outdoors] [--stay] [--pad-pictures MATERIAL] [--strap-behind Z] [--strap-above Y]');
    process.exit(2);
}
const option = (name: string): string[] => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
const turn = Number(option('--turn')[0] ?? 0);
const tip = Number(option('--tip')[0] ?? 0);
if (Number.isNaN(turn) || Number.isNaN(tip)) {
    console.error('--turn and --tip are degrees');
    process.exit(2);
}
const height = option('--height')[0];
const length = option('--length')[0];
const renames = new Map(option('--clip').map(c => c.split('=') as [string, string]));
const drops = new Set(option('--drop'));
const colours = new Map(
    option('--colour').map(c => {
        const m = /^(.+)=#([0-9a-fA-F]{6})$/.exec(c);
        if (!m) {
            console.error(`--colour ${c}: MATERIAL=#RRGGBB`);
            process.exit(2);
        }
        return [m[1]!, m[2]!] as [string, string];
    })
);

const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
//  where each joint of a skin carries what's bound to it, at rest
function carries(skin: Skin): number[][] | null {
    const binds = skin.getInverseBindMatrices();
    return binds ? skin.listJoints().map((j, i) => multiply(j.getWorldMatrix(), binds.getElement(i, []))) : null;
}
//  the box of skinned parts where their bones stand them at rest: their
//  own node's place and scale count for nothing (a skeleton in
//  centimetres, its mesh in metres, reads a hundredth of its size there)
function skinnedBounds(s: Parameters<typeof getBounds>[0]): ReturnType<typeof getBounds> | null {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    s.traverse(n => {
        const by = n.getSkin() && carries(n.getSkin()!);
        for (const p of by ? n.getMesh()!.listPrimitives() : []) {
            const [at, joints, weights] = ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map(k => p.getAttribute(k));
            if (!at || !joints || !weights) continue;
            for (let i = 0; i < at.getCount(); i++) {
                const v = apply(blend(joints.getElement(i, []).map(j => by![j]!), weights.getElement(i, [])), at.getElement(i, []), 1);
                for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, v[k]!); max[k] = Math.max(max[k]!, v[k]!); }
            }
        }
    });
    return Number.isFinite(min[0]!) ? ({ min, max } as ReturnType<typeof getBounds>) : null;
}
//  the scene's box for its size and its place on the floor: its unskinned
//  parts where it has any, as a skinned part's points are in its bones'
//  space, not its node's (a corgi's tongue, the rest rigid parts), which
//  the plain box would read at its node's scale
function sceneBounds(s: Parameters<typeof getBounds>[0]): ReturnType<typeof getBounds> {
    const plain: Node[] = [];
    let skinned = false;
    s.traverse(n => {
        if (n.getMesh() && n.getSkin()) skinned = true;
        else if (n.getMesh()) plain.push(n);
    });
    if (skinned && 0 === plain.length) {
        const held = skinnedBounds(s);
        if (held) return held;
    }
    if (!skinned || 0 === plain.length) return getBounds(s);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const n of plain) {
        const b = getBounds(n);
        for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i]!, b.min[i]!); max[i] = Math.max(max[i]!, b.max[i]!); }
    }
    return { min, max } as ReturnType<typeof getBounds>;
}
const doc = await io.read(input);
const root = doc.getRoot();
const scene = root.getDefaultScene() ?? root.listScenes()[0]!;

//  parts left out by their node's name: the part, and the pictures and data
//  nothing else uses, gone from the file (its bones stay; clean_rig.ts
//  takes out those that then move nothing)
//  (a node with no part of its own, a holder: each part beneath it, as a
//  Sketchfab export hangs each part, named for its material, on one)
const beneath = (n: Node): Node[] => [n, ...n.listChildren().flatMap(beneath)];
for (const name of option('--leave-out')) {
    const holder = root.listNodes().find(n => n.getName() === name);
    const parts = holder ? (holder.getMesh() ? [holder] : beneath(holder).filter(n => n.getMesh())) : [];
    if (!parts.length) {
        console.error(`--leave-out: no part on or beneath a node named ${name}`);
        process.exit(2);
    }
    for (const node of parts) {
        const mesh = node.getMesh()!;
        node.setMesh(null).setSkin(null);
        if (!root.listNodes().some(n => n.getMesh() === mesh)) {
            const prims = mesh.listPrimitives();
            mesh.dispose();
            for (const p of prims) {
                const used = [...p.listAttributes(), p.getIndices(), ...p.listTargets().flatMap(t => t.listAttributes())];
                const material = p.getMaterial();
                p.dispose();
                for (const a of used) {
                    if (a && a.listParents().every(x => x === root)) {
                        a.dispose();
                    }
                }
                if (material && material.listParents().every(x => x === root)) {
                    material.dispose();
                }
            }
        }
    }
    console.log(`part ${name}: left out${parts.length > 1 ? ` (${parts.length} parts)` : ''}`);
}
//  the triangles a bone (and those below it) mostly moves, left out: one
//  thing of several in a part, a sword stowed on wings left out, say
for (const name of option('--leave-out-bone')) {
    const bone = root.listNodes().find(n => n.getName() === name);
    if (!bone) {
        console.error(`--leave-out-bone: no node named ${name}`);
        process.exit(2);
    }
    const under = new Set<unknown>();
    bone.traverse(n => under.add(n));
    let gone = 0;
    for (const node of root.listNodes()) {
        const skin = node.getSkin();
        if (!skin || !node.getMesh()) {
            continue;
        }
        const joints = skin.listJoints();
        for (const prim of node.getMesh()!.listPrimitives()) {
            const js = prim.getAttribute('JOINTS_0');
            const ws = prim.getAttribute('WEIGHTS_0');
            const index = prim.getIndices();
            if (!js || !ws || !index) {
                continue;
            }
            //  each vertex's bone that moves it most
            const j: number[] = [];
            const w: number[] = [];
            const theirs = Array.from({ length: js.getCount() }, (_, v) => {
                js.getElement(v, j);
                ws.getElement(v, w);
                return under.has(joints[j[w.indexOf(Math.max(...w))]!]);
            });
            const kept: number[] = [];
            const all = index.getArray()!;
            for (let t = 0; t + 2 < all.length; t += 3) {
                if (theirs[all[t]!] && theirs[all[t + 1]!] && theirs[all[t + 2]!]) {
                    gone++;
                } else {
                    kept.push(all[t]!, all[t + 1]!, all[t + 2]!);
                }
            }
            index.setArray(all instanceof Uint16Array ? new Uint16Array(kept) : new Uint32Array(kept));
        }
    }
    console.log(`bone ${name}: ${gone} triangles it moved left out`);
}

//  (and the pictures no material uses any more)
if (option('--leave-out').length) {
    for (const t of root.listTextures()) {
        if (t.listParents().every(x => x === root)) {
            t.dispose();
        }
    }
}

//  clips cut from others, the others then left out
const cuts = option('--cut').map(c => {
    const m = /^(.+)=([A-Za-z0-9_ -]+):([0-9.]+)-([0-9.]+)(?::([0-9.]+))?$/.exec(c);
    if (!m) {
        console.error(`--cut ${c}: CLIP=NAME:START-END[:SECONDS]`);
        process.exit(2);
    }
    return { from: m[1]!, name: m[2]!, start: Number(m[3]), end: Number(m[4]), seconds: m[5] ? Number(m[5]) : null };
});
const cutFrom = new Set<string>();
for (const cut of cuts) {
    const source = root.listAnimations().find(a => a.getName() === cut.from);
    if (!source || cut.end === cut.start) {
        console.error(`--cut: no clip named ${cut.from}, or its start and end the same`);
        process.exit(2);
    }
    cutFrom.add(source.getName());
    //  backwards when END is before START: keys taken from the span, timed
    //  from its END-most second
    const [lo, hi] = [Math.min(cut.start, cut.end), Math.max(cut.start, cut.end)];
    const backwards = cut.end < cut.start;
    const scale = cut.seconds ? cut.seconds / (hi - lo) : 1;
    const clip = doc.createAnimation(cut.name);
    for (const channel of source.listChannels()) {
        const sampler = channel.getSampler()!;
        if ('LINEAR' !== sampler.getInterpolation() && 'STEP' !== sampler.getInterpolation()) {
            console.error(`--cut: ${cut.from} has ${sampler.getInterpolation()} keys; only linear and step are cut`);
            process.exit(2);
        }
        const input = sampler.getInput()!;
        const output = sampler.getOutput()!;
        const times: number[] = [];
        for (let i = 0; i < input.getCount(); i++) {
            times.push(input.getElement(i, [])[0]!);
        }
        //  the value at |t|, between keys
        const at = (t: number): number[] => {
            if (t <= times[0]!) {
                return output.getElement(0, []);
            }
            if (t >= times.at(-1)!) {
                return output.getElement(times.length - 1, []);
            }
            const i = times.findIndex(x => x > t) - 1;
            const a = output.getElement(i, []);
            const b = output.getElement(i + 1, []);
            const f = 'STEP' === sampler.getInterpolation() ? 0 : (t - times[i]!) / (times[i + 1]! - times[i]!);
            const v = a.map((x, k) => x + (b[k]! - x) * f);
            //  a turn kept a unit quaternion
            if ('rotation' === channel.getTargetPath()) {
                const len = Math.hypot(...v) || 1;
                return v.map(x => x / len);
            }
            return v;
        };
        const span = [lo, ...times.filter(t => t > lo && t < hi), hi];
        const keys = backwards ? span.reverse() : span;
        const newTimes = new Float32Array(keys.map(t => Math.abs(t - cut.start) * scale));
        const newValues = new Float32Array(keys.flatMap(t => at(t)));
        const buffer = root.listBuffers()[0];
        const inAcc = doc.createAccessor().setType('SCALAR').setArray(newTimes).setBuffer(buffer ?? null);
        const outAcc = doc.createAccessor().setType(output.getType()).setArray(newValues).setBuffer(buffer ?? null);
        const newSampler = doc.createAnimationSampler().setInput(inAcc).setOutput(outAcc).setInterpolation(sampler.getInterpolation());
        clip.addSampler(newSampler).addChannel(doc.createAnimationChannel().setTargetNode(channel.getTargetNode()).setTargetPath(channel.getTargetPath()).setSampler(newSampler));
    }
    console.log(`clip ${cut.name}: ${cut.from} from ${cut.start} s to ${cut.end} s, in ${((hi - lo) * scale).toFixed(2)} s${backwards ? ', backwards' : ''}`);
}
for (const a of root.listAnimations()) {
    if (cutFrom.has(a.getName())) {
        a.listChannels().forEach(c => c.dispose());
        a.listSamplers().forEach(x => x.dispose());
        a.dispose();
    }
}

//  the clips: dropped, renamed, and their still tracks left out
for (const clip of root.listAnimations()) {
    if (drops.has(clip.getName())) {
        clip.listChannels().forEach(c => c.dispose());
        clip.listSamplers().forEach(s => s.dispose());
        clip.dispose();
        continue;
    }
    const to = renames.get(clip.getName());
    if (to) {
        clip.setName(to);
    }
    let still = 0;
    for (const channel of clip.listChannels()) {
        const node = channel.getTargetNode();
        const path = channel.getTargetPath();
        const values = channel.getSampler()?.getOutput();
        if (!node || !values || 'weights' === path) {
            continue;
        }
        const rest = 'translation' === path ? node.getTranslation() : 'rotation' === path ? node.getRotation() : node.getScale();
        //  a cubic spline's values come as in-tangent, value, out-tangent:
        //  still where each value is the rest and each tangent nothing
        const spline = 'CUBICSPLINE' === channel.getSampler()?.getInterpolation();
        const el: number[] = [];
        let moves = false;
        for (let i = 0; i < values.getCount() && !moves; i++) {
            values.getElement(i, el);
            const want = spline && 1 !== i % 3 ? rest.map(() => 0) : rest;
            moves = el.some((v, k) => Math.abs(v - want[k]!) > 1e-5);
        }
        if (!moves) {
            const sampler = channel.getSampler();
            channel.dispose();
            sampler?.dispose();
            still++;
        }
    }
    console.log(`clip ${clip.getName()}: ${clip.listChannels().length} tracks (${still} still ones left out)`);
}

//  the colours asked for: sRGB to the linear values glTF keeps
const maxSide = option('--max-side')[0] ? Number(option('--max-side')[0]) : null;
if (null !== maxSide && !(Number.isInteger(maxSide) && maxSide >= 4)) {
    console.error('--max-side is a whole number of pixels, at least 4');
    process.exit(2);
}
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
for (const [name, hex] of colours) {
    const m = root.listMaterials().find(x => x.getName() === name);
    if (!m) {
        console.error(`--colour: no material named ${name} (${root.listMaterials().map(x => x.getName()).join(', ')})`);
        process.exit(2);
    }
    const rgb = [0, 2, 4].map(i => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
    m.setBaseColorFactor([rgb[0]!, rgb[1]!, rgb[2]!, m.getBaseColorFactor()[3]!]);
    console.log(`material ${name}: #${hex}`);
}

//  parts painted in a colour made to glow: a picture of only those
//  pixels, black elsewhere, as the material's own light
for (const given of option('--glow')) {
    const parts = /^(.+)=#([0-9a-fA-F]{6})(?::([\d.]+))?$/.exec(given);
    const gain = Number(parts?.[3] ?? 1);
    const m = parts && root.listMaterials().find(x => x.getName() === parts[1]);
    const picture = m?.getBaseColorTexture();
    if (!parts || !(gain > 0 && gain <= 8) || !m) {
        console.error(`--glow ${given}: MATERIAL=#RRGGBB[:GAIN], the gain above 0, at most 8`);
        process.exit(2);
    }
    //  a plain material, with no picture: all of it, in that colour
    if (!picture?.getImage()) {
        const linear = (k: number) => {
            const v = parseInt(parts[2]!.slice(k * 2, k * 2 + 2), 16) / 255;
            return Math.min(1, gain * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        };
        m.setEmissiveFactor([linear(0), linear(1), linear(2)]);
        console.log(`material ${parts[1]}: glows all over`);
        continue;
    }
    if (m.getEmissiveTexture()) {
        console.error(`--glow: ${parts[1]} has a glow of its own`);
        process.exit(2);
    }
    //  hue in degrees, how far from grey, and how bright, 0 to 1
    const hsv = (r: number, g: number, b: number): [number, number, number] => {
        const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
        const d = hi - lo;
        const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return [h * 60, hi ? d / hi : 0, hi / 255];
    };
    const ramp = (v: number, from: number, to: number) => Math.max(0, Math.min(1, (v - from) / (to - from)));
    const [hue] = hsv(...([0, 2, 4].map(i => parseInt(parts[2]!.slice(i, i + 2), 16)) as [number, number, number]));
    const image = Buffer.from(picture.getImage()!);
    const { width, height: tall, data } = 'image/png' === picture.getMimeType() ? PNG.sync.read(image) : jpeg.decode(image, { maxMemoryUsageInMB: 2048 });
    const lit = Buffer.alloc(data.length);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
        const [h, s, v] = hsv(data[i]!, data[i + 1]!, data[i + 2]!);
        const off = Math.abs(((h - hue + 540) % 360) - 180);
        const share = ramp(off, 28, 14) * ramp(s, 0.3, 0.5) * ramp(v, 0.16, 0.3);
        for (let k = 0; k < 3; k++) {
            lit[i + k] = Math.min(255, Math.round(data[i + k]! * share * gain));
        }
        lit[i + 3] = 255;
        count += share > 0.5 ? 1 : 0;
    }
    const glow = doc.createTexture(`${parts[1]}_glow`).setImage(new Uint8Array(jpeg.encode({ width, height: tall, data: lit }, 92).data)).setMimeType('image/jpeg');
    m.setEmissiveTexture(glow).setEmissiveFactor([1, 1, 1]);
    m.getEmissiveTextureInfo()!.setTexCoord(m.getBaseColorTextureInfo()!.getTexCoord());
    console.log(`material ${parts[1]}: ${((100 * count) / (width * tall)).toFixed(2)}% of its picture glows`);
}

//  JPEGs without their colour profiles
const withoutProfile = (jpeg: Uint8Array): Uint8Array => {
    const b = Buffer.from(jpeg);
    const parts: Buffer[] = [b.subarray(0, 2)];
    let at = 2;
    while (at + 4 <= b.length && 0xff === b[at]) {
        const marker = b[at + 1]!;
        //  the picture's data follows the start of scan: kept as it is
        if (0xda === marker) {
            break;
        }
        const length = b.readUInt16BE(at + 2);
        const icc = 0xe2 === marker && 'ICC_PROFILE' === b.toString('latin1', at + 4, at + 15);
        if (!icc) {
            parts.push(b.subarray(at, at + 2 + length));
        }
        at += 2 + length;
    }
    parts.push(b.subarray(at));
    return Buffer.concat(parts);
};
for (const t of root.listTextures()) {
    const image = t.getImage();
    if (image && 'image/jpeg' === t.getMimeType()) {
        const plain = withoutProfile(image);
        if (plain.length !== image.length) {
            t.setImage(plain);
            console.log(`picture ${t.getName() || t.getURI() || '(unnamed)'}: its colour profile left out`);
        }
    }
}

//  materials in the old specular-glossiness form (KHR_materials_pbr
//  SpecularGlossiness, which the hub refuses) made metal-roughness: the
//  diffuse its base colour, not metal, its roughness one less its
//  glossiness. A specular-glossiness picture can't carry over, so is said
for (const m of root.listMaterials()) {
    const sg = m.getExtension<{
        getDiffuseFactor(): [number, number, number, number];
        getDiffuseTexture(): ReturnType<typeof m.getBaseColorTexture>;
        getDiffuseTextureInfo(): ReturnType<typeof m.getBaseColorTextureInfo>;
        getGlossinessFactor(): number;
        getSpecularGlossinessTexture(): unknown;
    } & import('@gltf-transform/core').ExtensionProperty>('KHR_materials_pbrSpecularGlossiness');
    if (!sg) {
        continue;
    }
    m.setBaseColorFactor(sg.getDiffuseFactor());
    const tex = sg.getDiffuseTexture();
    if (tex) {
        m.setBaseColorTexture(tex);
        m.getBaseColorTextureInfo()!.setTexCoord(sg.getDiffuseTextureInfo()!.getTexCoord());
    }
    m.setMetallicFactor(0);
    m.setRoughnessFactor(1 - sg.getGlossinessFactor());
    const lost = sg.getSpecularGlossinessTexture() ? ' (its specular-glossiness picture left out)' : '';
    m.setExtension('KHR_materials_pbrSpecularGlossiness', null);
    console.log(`material ${m.getName()}: specular-glossiness made metal-roughness, roughness ${(1 - sg.getGlossinessFactor()).toFixed(2)}${lost}`);
}
for (const ext of root.listExtensionsUsed()) {
    if ('KHR_materials_pbrSpecularGlossiness' === ext.extensionName) {
        ext.dispose();
    }
}

//  materials drawn solid, or see-through
const material = (flag: string, name: string) => {
    const m = root.listMaterials().find(x => x.getName() === name);
    if (!m) {
        console.error(`${flag}: no material named ${name} (${root.listMaterials().map(x => x.getName()).join(', ')})`);
        process.exit(2);
    }
    return m;
};
for (const name of option('--opaque')) {
    material('--opaque', name).setAlphaMode('OPAQUE');
    console.log(`material ${name}: opaque`);
}
for (const name of option('--double-sided')) {
    material('--double-sided', name).setDoubleSided(true);
    console.log(`material ${name}: drawn from both sides`);
}
for (const given of option('--see-through')) {
    const at = given.lastIndexOf('=');
    const alpha = Number(given.slice(at + 1));
    if (at < 1 || !(alpha > 0 && alpha < 1)) {
        console.error('--see-through is MATERIAL=ALPHA, the alpha above 0 and below 1');
        process.exit(2);
    }
    const name = given.slice(0, at);
    const m = material('--see-through', name);
    const [r, g, b] = m.getBaseColorFactor();
    m.setBaseColorFactor([r, g, b, alpha]).setAlphaMode('BLEND');
    console.log(`material ${name}: see-through, alpha ${alpha}`);
}

//  parts far finer than they need be (a bed sheet of a million triangles)
//  thinned to about a share of their triangles, by the simplifier the
//  hub's lighter copies use, the shape let move up to --thin-error of
//  each part's size
const thinError = Number(option('--thin-error')[0] ?? 0.02);
//  --thin-keep-seams MATERIAL: that material's parts never joined across
//  their picture's seams (cutdown.ts), for baked pictures with dark gaps
const keepSeams = new Set(option('--thin-keep-seams'));
if (!(thinError > 0 && thinError <= 0.2)) {
    console.error('--thin-error is above 0, at most 0.2');
    process.exit(2);
}
if (option('--thin').length) {
    await MeshoptSimplifier.ready;
}
for (const given of option('--thin')) {
    //  MATERIAL=SHARE, or MATERIAL=SHARE:ERROR for that material's own
    //  error (a thin cloth whose dark underside is millimetres below)
    const at = given.lastIndexOf('=');
    const [shareText, errorText] = given.slice(at + 1).split(':');
    const share = Number(shareText);
    const error = undefined === errorText ? thinError : Number(errorText);
    if (at < 1 || !(share > 0 && share < 1) || !(error > 0 && error <= 0.2)) {
        console.error('--thin is MATERIAL=SHARE or MATERIAL=SHARE:ERROR, the share above 0 and below 1, the error above 0, at most 0.2');
        process.exit(2);
    }
    const name = given.slice(0, at);
    const m = material('--thin', name);
    const tris = (p: Primitive) => (p.getIndices() ?? p.getAttribute('POSITION'))!.getCount() / 3;
    let before = 0;
    let after = 0;
    for (const mesh of root.listMeshes()) {
        for (const prim of mesh.listPrimitives().filter(p => p.getMaterial() === m)) {
            before += tris(prim);
            simplify(doc, prim, share, error, keepSeams.has(name));
            after += tris(prim);
        }
    }
    console.log(`material ${name}: thinned from ${before} to ${after} triangles`);
}

//  each picture's pixels per metre of what it covers: the surfaces using it
//  (in the world, as placed), their area in square metres and in the
//  picture (UV units), so side * sqrt(uv / area)
const perMetre = option('--px-per-metre')[0] ? Number(option('--px-per-metre')[0]) : null;
if (null !== perMetre && !(perMetre >= 16 && perMetre <= 8192)) {
    console.error('--px-per-metre is 16 to 8192');
    process.exit(2);
}
const wanted = new Map<object, number>();
if (null !== perMetre) {
    //  measured at the size it will be: the scale --height or --length
    //  sets, below (the turn can't change a height; a length it may a
    //  little, the longest side along the floor taken before turning; a
    //  tip swaps height and depth, as the box tipped has them)
    const was = sceneBounds(scene);
    const box = was.max.map((v, i) => v - was.min[i]!);
    const [c, s] = [Math.abs(Math.cos((tip * Math.PI) / 180)), Math.abs(Math.sin((tip * Math.PI) / 180))];
    const extent = [box[0]!, c * box[1]! + s * box[2]!, s * box[1]! + c * box[2]!];
    const fit = height ? Number(height) / (extent[1] || 1) : length ? Number(length) / (Math.max(extent[0]!, extent[2]!) || 1) : 1;
    const areas = new Map<object, { world: number; uv: number }>();
    const v = (a: number[], b: number[]) => [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
    const len = (a: number[]) => Math.hypot(a[0]!, a[1]!, a[2]!);
    const apply = (m: number[], p: number[]) => [0, 1, 2].map(i => m[i]! * p[0]! + m[4 + i]! * p[1]! + m[8 + i]! * p[2]! + m[12 + i]!);
    for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) {
            continue;
        }
        const world = node.getWorldMatrix() as unknown as number[];
        for (const prim of mesh.listPrimitives()) {
            const mat = prim.getMaterial();
            const pos = prim.getAttribute('POSITION');
            if (!mat || !pos) {
                continue;
            }
            const slots = [
                [mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
                [mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
                [mat.getNormalTexture(), mat.getNormalTextureInfo()],
                [mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
                [mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
            ] as const;
            const idx = prim.getIndices();
            const count = idx ? idx.getCount() : pos.getCount();
            const at = (i: number) => (idx ? idx.getScalar(i) : i);
            for (const [tex, info] of slots) {
                if (!tex || !info) {
                    continue;
                }
                const uvs = prim.getAttribute(`TEXCOORD_${info.getTexCoord()}`);
                if (!uvs) {
                    continue;
                }
                let worldArea = 0;
                let uvArea = 0;
                for (let i = 0; i + 2 < count; i += 3) {
                    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
                    const [pa, pb, pc] = [a, b, c].map(k => apply(world, pos.getElement(k, [])));
                    worldArea += len(cross(v(pa!, pb!), v(pa!, pc!))) / 2;
                    const [ua, ub, uc] = [a, b, c].map(k => uvs.getElement(k, []));
                    uvArea += Math.abs((ub![0]! - ua![0]!) * (uc![1]! - ua![1]!) - (uc![0]! - ua![0]!) * (ub![1]! - ua![1]!)) / 2;
                }
                const had = areas.get(tex) ?? { world: 0, uv: 0 };
                areas.set(tex, { world: had.world + worldArea * fit * fit, uv: had.uv + uvArea });
            }
        }
    }
    for (const t of root.listTextures()) {
        const a = areas.get(t);
        const size = t.getSize();
        if (!a || !size || a.world <= 0 || a.uv <= 0) {
            continue;
        }
        const side = Math.max(size[0], size[1]);
        const density = side * Math.sqrt(a.uv / a.world);
        const target = Math.max(64, Math.min(side, Math.round((side * perMetre) / density / 4) * 4));
        wanted.set(t, target);
        console.log(`picture ${t.getName() || t.getURI() || '(unnamed)'}: ${Math.round(density)} px/m over ${a.world.toFixed(2)} m², ${side} to ${target}`);
    }
}

//  a PNG's or JPEG's pixels, and back
const decodePicture = (image: Uint8Array, type: string) =>
    'image/png' === type
        ? (() => {
              const png = PNG.sync.read(Buffer.from(image));
              return { width: png.width, height: png.height, rgba: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
          })()
        : (() => {
              //  room for an 8192 px picture, which some downloads have
              const j = jpeg.decode(image, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048 });
              return { width: j.width, height: j.height, rgba: j.data };
          })();
const encodePicture = (p: { width: number; height: number; rgba: Uint8Array }, type: string) =>
    'image/png' === type
        ? PNG.sync.write(Object.assign(new PNG({ width: p.width, height: p.height }), { data: Buffer.from(p.rgba) }))
        : Buffer.from(jpeg.encode({ width: p.width, height: p.height, data: Buffer.from(p.rgba) }, 90).data);

//  --pad-pictures MATERIAL: its colour picture's empty gaps (pure black
//  between the pieces, as baked pictures come with no padding) filled
//  from the pieces' edges, 16 pixels out, before anything is shrunk: so
//  shrinking, and the graphics card's smaller copies, don't bleed black
//  into the pieces' edges (dark specks along a sheet's thin sides)
const PadPixels = 16;
for (const name of option('--pad-pictures')) {
    const t = material('--pad-pictures', name).getBaseColorTexture();
    const image = t?.getImage();
    const type = t?.getMimeType() ?? '';
    if (!t || !image || ('image/png' !== type && 'image/jpeg' !== type)) {
        console.error(`--pad-pictures: ${name} has no PNG or JPEG colour picture`);
        process.exit(2);
    }
    const p = decodePicture(image, type);
    const { width: w, height: h, rgba } = p;
    //  empty: pure black (a JPEG's, nearly), and seen-through pixels kept as they are
    const most = 'image/png' === type ? 0 : 3;
    const filled = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        filled[i] = rgba[i * 4]! > most || rgba[i * 4 + 1]! > most || rgba[i * 4 + 2]! > most ? 1 : 0;
    }
    let padded = 0;
    for (let pass = 0; pass < PadPixels; pass++) {
        const next: number[] = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (filled[i]) {
                    continue;
                }
                let r = 0;
                let g = 0;
                let b = 0;
                let n = 0;
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx >= 0 && yy >= 0 && xx < w && yy < h && 1 === filled[yy * w + xx]) {
                        const k = (yy * w + xx) * 4;
                        r += rgba[k]!;
                        g += rgba[k + 1]!;
                        b += rgba[k + 2]!;
                        n++;
                    }
                }
                if (n) {
                    rgba[i * 4] = Math.round(r / n);
                    rgba[i * 4 + 1] = Math.round(g / n);
                    rgba[i * 4 + 2] = Math.round(b / n);
                    next.push(i);
                }
            }
        }
        //  filled this pass, counted as filled from the next (so it grows a pixel a pass)
        for (const i of next) {
            filled[i] = 1;
        }
        padded += next.length;
    }
    t.setImage(new Uint8Array(encodePicture(p, type)));
    console.log(`material ${name}: its picture's gaps padded, ${padded} pixels`);
}

//  pictures no larger than --max-side, or than their pixels per metre want
for (const t of null === maxSide && !wanted.size ? [] : root.listTextures()) {
    const image = t.getImage();
    const type = t.getMimeType();
    if (!image || ('image/png' !== type && 'image/jpeg' !== type)) {
        continue;
    }
    const decoded = decodePicture(image, type);
    const limit = Math.min(maxSide ?? Infinity, wanted.get(t) ?? Infinity);
    if (Math.max(decoded.width, decoded.height) <= limit) {
        continue;
    }
    const small = shrink(decoded, limit);
    const body = encodePicture(small, type);
    t.setImage(new Uint8Array(body));
    console.log(`picture ${t.getName() || t.getURI() || '(unnamed)'}: ${decoded.width}x${decoded.height} to ${small.width}x${small.height}`);
}

//  PNGs as JPEG, but normal maps and those with transparency
if (args.includes('--jpeg') || args.includes('--jpeg-normals')) {
    const normals = new Set(args.includes('--jpeg-normals') ? [] : root.listMaterials().map(m => m.getNormalTexture()).filter(Boolean));
    const normalMaps = new Set(root.listMaterials().map(m => m.getNormalTexture()).filter(Boolean));
    for (const t of root.listTextures()) {
        const image = t.getImage();
        if (!image || 'image/png' !== t.getMimeType() || normals.has(t)) {
            continue;
        }
        const png = PNG.sync.read(Buffer.from(image));
        let clear = false;
        for (let i = 3; i < png.data.length && !clear; i += 4) {
            clear = png.data[i]! < 255;
        }
        if (clear) {
            continue;
        }
        const body = Buffer.from(jpeg.encode({ width: png.width, height: png.height, data: png.data }, normalMaps.has(t) ? 95 : 92).data);
        t.setImage(new Uint8Array(body)).setMimeType('image/jpeg');
        if (t.getURI()) {
            t.setURI(t.getURI().replace(/\.png$/i, '.jpg'));
        }
        console.log(`picture ${t.getName() || t.getURI() || '(unnamed)'}: as JPEG, ${(image.length / 1e6).toFixed(2)} to ${(body.length / 1e6).toFixed(2)} MB`);
    }
}

//  how a door opens, kept in the scene's extras
const opens = option('--opens')[0];
if (opens) {
    if ('near' !== opens && 'use' !== opens) {
        console.error('--opens is near or use');
        process.exit(2);
    }
    scene.setExtras({ ...(scene.getExtras() ?? {}), opens });
    console.log(`opens: ${opens}`);
}

//  where a gate's frame is open, kept in the scene's extras
const opening = option('--opening')[0];
if (opening) {
    const parts = opening.split(',').map(s => s.trim());
    const round = parts.includes('round');
    const whole = parts.includes('whole');
    const [x, up, width, height, z, ...more] = parts.filter(p => 'round' !== p && 'whole' !== p).map(Number);
    const all = [x, up, width, height, z ?? 0] as number[];
    if (more.length || !all.every(Number.isFinite) || up! < 0 || !(width! > 0) || !(height! > 0)) {
        console.error('--opening is X,UP,WIDTH,HEIGHT[,Z][,round][,whole], in metres');
        process.exit(2);
    }
    scene.setExtras({ ...(scene.getExtras() ?? {}), opening: { width, height, x, up, ...(undefined === z ? {} : { z }), ...(round ? { round } : {}), ...(whole ? { whole } : {}) } });
    console.log(`opening: ${width} by ${height} m${round ? ', round' : ''}${undefined === z ? '' : `, at the wall from ${z}`}`);
}

//  shown still at first where viewers would turn it (the models pages'
//  stage): a projector whose globe turns by itself, kept in the scene's
//  extras as viewerSpin: false
if (args.includes('--outdoors')) {
    scene.setExtras({ ...(scene.getExtras() ?? {}), outdoors: true });
}
if (args.includes('--viewer-still')) {
    scene.setExtras({ ...(scene.getExtras() ?? {}), viewerSpin: false });
    console.log('viewers: still at first');
}

//  a part turning slowly as the model's idle clip (a globe, say): a root
//  of the scene, by its node's name, wrapped in a node turning once about
//  the vertical every SECONDS, round the middle of the part
for (const given of option('--spin')) {
    const at = given.lastIndexOf('=');
    const seconds = Number(given.slice(at + 1));
    const name = given.slice(0, at);
    if (at < 1 || !(seconds >= 1 && seconds <= 3600)) {
        console.error('--spin is NODE=SECONDS, the seconds 1 to 3600');
        process.exit(2);
    }
    if (root.listAnimations().some(a => 'idle' === a.getName())) {
        console.error('--spin: the model has an idle clip already');
        process.exit(2);
    }
    const named = root.listNodes().filter(n => n.getName() === name);
    const part = scene.listChildren().find(n => n.getName() === name) ?? (1 === named.length ? named[0] : undefined);
    if (!part) {
        console.error(`--spin: no part named ${name}, or more than one`);
        process.exit(2);
    }
    //  a part deeper in the tree lifted to the scene's root first, standing
    //  where it stood (its world placement as its own), so that it turns
    //  about the world's vertical whatever turned and scaled its holders
    const holder = part.getParentNode();
    if (holder) {
        const world = part.getWorldMatrix();
        holder.removeChild(part);
        part.setMatrix(world);
        scene.addChild(part);
    }
    const b = getBounds(part);
    const middle = [0, 1, 2].map(i => (b.min[i]! + b.max[i]!) / 2) as [number, number, number];
    //  spin (at the middle, turning) > offset (back from the middle) > the part
    const spin = doc.createNode('spin').setTranslation(middle);
    const offset = doc.createNode('spin-offset').setTranslation([-middle[0], -middle[1], -middle[2]]);
    scene.removeChild(part);
    offset.addChild(part);
    spin.addChild(offset);
    scene.addChild(spin);
    //  a quarter turn a key, so each step between keys is the short way round
    const quarters = [0, 1, 2, 3, 4];
    const buffer = root.listBuffers()[0] ?? null;
    const times = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(quarters.map(q => (q * seconds) / 4))).setBuffer(buffer);
    const turns = doc
        .createAccessor()
        .setType('VEC4')
        .setArray(new Float32Array(quarters.flatMap(q => [0, Math.sin((q * Math.PI) / 4), 0, Math.cos((q * Math.PI) / 4)])))
        .setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(times).setOutput(turns).setInterpolation('LINEAR');
    doc.createAnimation('idle').addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(spin).setTargetPath('rotation').setSampler(sampler));
    console.log(`${name}: turning once every ${seconds} s, as its idle clip`);
}

//  turned and scaled: the scene's roots under one new node
const holder = doc.createNode('fitted');
for (const child of scene.listChildren()) {
    scene.removeChild(child);
    holder.addChild(child);
}
scene.addChild(holder);
//  the tip about x first, then the turn about y: qy * qx
const [sy, cy] = [Math.sin((turn * Math.PI) / 360), Math.cos((turn * Math.PI) / 360)];
const [sx, cx] = [Math.sin((tip * Math.PI) / 360), Math.cos((tip * Math.PI) / 360)];
holder.setRotation([cy * sx, cx * sy, -sy * sx, cy * cx]);
const before = sceneBounds(scene);
const size = before.max.map((v, i) => v - before.min[i]!);
const scale = height ? Number(height) / (size[1] || 1) : length ? Number(length) / (Math.max(size[0]!, size[2]!) || 1) : 1;
holder.setScale([scale, scale, scale]);
//  standing on the floor, in the middle (a place's ground and sky stays where
//  it was made: its floor is at 0, whatever lies lower)
const after = sceneBounds(scene);
holder.setTranslation(args.includes('--outdoors') || args.includes('--stay') ? [0, 0, 0] : [-(after.min[0]! + after.max[0]!) / 2, -after.min[1]!, -(after.min[2]! + after.max[2]!) / 2]);
const done = sceneBounds(scene);
console.log(`size ${done.max.map((v, i) => (v - done.min[i]!).toFixed(3)).join(' by ')} m (x, y, z)`);

//  --strap-behind Z: a worn thing's strap (over or round the head, which
//  won't fit every look's head and hair) made a part of its own, hidden
//  unless its wearer chooses it: every triangle whose middle is behind Z
//  (metres, front to back, as fitted: the front +z, the middle 0) moved to
//  a part beside its own ("strap", "strap-2", ...), and a look option,
//  Strap, Off at first, On showing them (look_options.js). With
//  --strap-above Y too, every triangle whose middle is above Y metres
//  (from the floor, as fitted): a strap over the top of the head
const strapAt = option('--strap-behind')[0];
const strapAbove = option('--strap-above')[0];
if (undefined !== strapAt || undefined !== strapAbove) {
    const z0 = undefined === strapAt ? -Infinity : Number(strapAt);
    const y0 = undefined === strapAbove ? Infinity : Number(strapAbove);
    if (Number.isNaN(z0) || Number.isNaN(y0)) {
        console.error('--strap-behind and --strap-above are distances, in metres');
        process.exit(2);
    }
    const buffer = root.listBuffers()[0] ?? null;
    const straps: string[] = [];
    let moved = 0;
    for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh || node.getSkin() || straps.includes(node.getName())) {
            continue;
        }
        const world = node.getWorldMatrix();
        const strapMesh = doc.createMesh(`${mesh.getName() || node.getName()}-strap`);
        for (const prim of mesh.listPrimitives()) {
            const pos = prim.getAttribute('POSITION');
            if (!pos || Primitive.Mode.TRIANGLES !== prim.getMode()) {
                continue;
            }
            const idx = prim.getIndices();
            const n = idx ? idx.getCount() : pos.getCount();
            const at = (i: number) => (idx ? idx.getScalar(i) : i);
            const along = (k: number, j: number) => {
                const p = pos.getElement(k, []);
                return world[j]! * p[0]! + world[4 + j]! * p[1]! + world[8 + j]! * p[2]! + world[12 + j]!;
            };
            const mid = (t: number[], j: number) => (along(t[0]!, j) + along(t[1]!, j) + along(t[2]!, j)) / 3;
            const front: number[] = [];
            const back: number[] = [];
            for (let i = 0; i + 2 < n; i += 3) {
                const t = [at(i), at(i + 1), at(i + 2)];
                (mid(t, 2) < z0 || mid(t, 1) > y0 ? back : front).push(...t);
            }
            if (!back.length) {
                continue;
            }
            moved += back.length / 3;
            const indices = (list: number[]) => doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(buffer);
            if (!front.length) {
                mesh.removePrimitive(prim);
                strapMesh.addPrimitive(prim);
                continue;
            }
            const strap = prim.clone().setIndices(indices(back));
            prim.setIndices(indices(front));
            strapMesh.addPrimitive(strap);
        }
        if (strapMesh.listPrimitives().length) {
            const name = straps.length ? `strap-${straps.length + 1}` : 'strap';
            //  beside its own part, where it stood (no turn or move of its own)
            node.addChild(doc.createNode(name).setMesh(strapMesh));
            straps.push(name);
        } else {
            strapMesh.dispose();
        }
    }
    if (!straps.length) {
        console.error(`--strap-behind, --strap-above: nothing is behind ${z0} m or above ${y0} m`);
        process.exit(2);
    }
    const options = [{ name: 'Strap', choices: [{ label: 'Off', shapes: [], show: [], hide: [] }, { label: 'On', shapes: [], show: straps, hide: [] }] }];
    root.setExtras({ ...(root.getExtras() ?? {}), hubLookOptions: options });
    console.log(`strap: ${moved} triangles behind ${z0} m or above ${y0} m made ${straps.join(', ')}, an option off at first`);
}

//  a skinned part's node stood at the scene's root where its bones hold the
//  part at rest: drawn the same (skinning leaves the node's place out), and
//  measured right by what reads only nodes (the hub's model_bounds.ts)
for (const n of root.listNodes()) {
    const by = n.getMesh() && n.getSkin() && !n.listChildren().length ? carries(n.getSkin()!) : null;
    if (!by?.length || !by.every(m => m.every((v, i) => Math.abs(v - by[0]![i]!) < 0.002))) continue;
    n.getParentNode()?.removeChild(n);
    scene.addChild(n);
    n.setMatrix(by[0]! as Parameters<Node['setMatrix']>[0]);
}

//  what the dropped clips and tracks used, let go
for (const a of root.listAccessors()) {
    if (a.listParents().every(q => 'Root' === q.propertyType)) {
        a.dispose();
    }
}
if (args.includes('--pack')) {
    packVertices(doc);
}
await io.write(output, doc);
console.log(`written ${output}`);
