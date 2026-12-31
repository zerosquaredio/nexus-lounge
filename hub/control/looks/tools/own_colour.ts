//  Parts of a model given the material "own colour" (2026-12-31): the view
//  draws that one in the colour of the thing itself, as set or painted
//  (web/space_people.js), so a paint gun's cup shows the paint in it. A copy
//  of what they wear now, so their light and dark stay.
//
//      node looks/tools/own_colour.ts IN.glb OUT.glb NODE [NODE ...]

import { Logger, NodeIO, type Material } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [input, output, ...names] = process.argv.slice(2);
if (!input || !output || !names.length) {
    throw new Error('own_colour.ts IN.glb OUT.glb NODE [NODE ...]');
}
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const made = new Map<Material, Material>();
for (const name of names) {
    const mesh = doc.getRoot().listNodes().find(n => n.getName() === name && n.getMesh())?.getMesh();
    if (!mesh) {
        throw new Error(`no node with a mesh named "${name}"`);
    }
    for (const p of mesh.listPrimitives()) {
        const was = p.getMaterial();
        if (was) {
            made.set(was, made.get(was) ?? was.clone().setName('own colour'));
            p.setMaterial(made.get(was)!);
        }
    }
}
if (made.size > 1) {
    throw new Error('those wear more than one material: one at a time');
}
await io.write(output, doc);
