//  A binary glTF avatar made a VRM 1.0 (H43, build_avatars.md): its
//  humanoid bones named, its shape keys given as VRM's expressions, and its
//  maker's terms, from a small description, so the hub (vrm.ts) and every
//  VRM tool reads it as an avatar. What's already there is kept.
//
//      node looks/tools/make_vrm.ts <in.glb> <description.json> <out.vrm>
//
//  The description:
//      "meta":        VRMC_vrm's meta (name, authors, licenseUrl, the terms)
//      "humanoid":    { "<VRM bone>": "<node name>", ... }
//      "expressions": { "preset": { "<preset>": [ "<shape key>", ... ] },
//                       "custom": { "<name>": [ "<shape key>" ] } }
//      "lookAt":      { "type": "expression" | "bone", "offsetFromHeadBone": [x, y, z] }
//      "alphaModes":  { "<material>": "OPAQUE" | "MASK" | "BLEND" }
//  A shape key is looked for in each mesh by its name (Blender's exporter
//  keeps them in a mesh's extras.targetNames); one missing is said, not
//  fatal. Each binds at weight 1.

import { readFileSync, writeFileSync } from 'node:fs';

type Json = Record<string, any>;

function readGlb(b: Buffer): { json: Json; bin: Buffer } {
    if (b.readUInt32LE(0) !== 0x46546c67) {
        throw new Error('not a binary glTF');
    }
    const jsonLength = b.readUInt32LE(12);
    const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8'));
    const at = 20 + jsonLength;
    const bin = at < b.length ? b.subarray(at + 8, at + 8 + b.readUInt32LE(at)) : Buffer.alloc(0);
    return { json, bin };
}

function packGlb(json: Json, bin: Buffer): Buffer {
    let text = Buffer.from(JSON.stringify(json), 'utf8');
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const body = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
    const head = Buffer.alloc(12);
    head.writeUInt32LE(0x46546c67, 0);
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + 8 + text.length + (body.length ? 8 + body.length : 0), 8);
    const chunk = (type: number, data: Buffer) => {
        const h = Buffer.alloc(8);
        h.writeUInt32LE(data.length, 0);
        h.writeUInt32LE(type, 4);
        return Buffer.concat([h, data]);
    };
    return Buffer.concat([head, chunk(0x4e4f534a, text), ...(body.length ? [chunk(0x004e4942, body)] : [])]);
}

const [input, descriptionPath, output] = process.argv.slice(2);
if (!input || !descriptionPath || !output) {
    console.error('usage: node looks/tools/make_vrm.ts <in.glb> <description.json> <out.vrm>');
    process.exit(2);
}
const { json, bin } = readGlb(readFileSync(input));
const d = JSON.parse(readFileSync(descriptionPath, 'utf8')) as Json;

const nodes: Json[] = json.nodes ?? [];
const nodeByName = new Map<string, number>(nodes.map((n, i) => [n.name, i] as [string, number]));

const humanBones: Json = {};
for (const [bone, name] of Object.entries(d.humanoid as Record<string, string>)) {
    const node = nodeByName.get(name);
    if (undefined === node) {
        throw new Error(`no node named "${name}" for ${bone}`);
    }
    humanBones[bone] = { node };
}

//  each shape key, by name: the nodes showing a mesh with it, and its place
const keyIn = (key: string): { node: number; index: number; weight: number }[] => {
    const out: { node: number; index: number; weight: number }[] = [];
    nodes.forEach((n, node) => {
        const names: string[] = undefined === n.mesh ? [] : (json.meshes[n.mesh].extras?.targetNames ?? []);
        const index = names.indexOf(key);
        if (index >= 0) {
            out.push({ node, index, weight: 1 });
        }
    });
    if (!out.length) {
        console.warn(`no shape key "${key}": left out`);
    }
    return out;
};
const expression = (keys: string[]) => ({ morphTargetBinds: keys.flatMap(keyIn) });
const group = (set: Record<string, string[]> = {}) =>
    Object.fromEntries(Object.entries(set).map(([name, keys]) => [name, expression(keys)]).filter(([, e]) => (e as Json).morphTargetBinds.length));

//  materials named, given an alpha mode (Blender's "hashed" comes out
//  blended, which draws an opaque body in the wrong order)
for (const [name, alphaMode] of Object.entries((d.alphaModes ?? {}) as Record<string, string>)) {
    const m = (json.materials ?? []).find((x: Json) => x.name === name);
    if (!m) {
        console.warn(`no material "${name}"`);
        continue;
    }
    m.alphaMode = alphaMode;
    if ('OPAQUE' === alphaMode) {
        delete m.alphaCutoff;
    }
}

const vrm: Json = {
    specVersion: '1.0',
    meta: d.meta,
    humanoid: { humanBones },
    ...(d.expressions ? { expressions: { preset: group(d.expressions.preset), custom: group(d.expressions.custom) } } : {}),
    ...(d.lookAt ? { lookAt: d.lookAt } : {}),
};
json.extensions = { ...(json.extensions ?? {}), VRMC_vrm: vrm };
json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'VRMC_vrm'])];
writeFileSync(output, packGlb(json, bin));
console.log(`${output}: ${Object.keys(humanBones).length} bones, ${Object.keys(vrm.expressions?.preset ?? {}).length} preset and ${Object.keys(vrm.expressions?.custom ?? {}).length} custom expressions`);
