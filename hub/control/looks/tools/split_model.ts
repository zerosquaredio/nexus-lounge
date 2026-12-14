//  A model made as one scene (a furnished room, say) split into parts, each
//  its own .glb: the furniture as things to place, and the rest (the room
//  itself, its "shell") as one more. Each part keeps its size and turn, and
//  is moved to stand on the floor in the middle; layout.json says where
//  each stood in the whole (its middle on the floor, in metres), so the
//  room can be furnished as it was made.
//
//    node split_model.ts IN.(glb|gltf) OUTDIR --part NAME=PREFIX[,PREFIX...]
//      [--part ...] [--drop PREFIX[,PREFIX...]] [--rest NAME]
//
//  --part  a part: the nodes whose names start with any of the prefixes
//          (and what's under them); a node in two parts goes to the first
//  --drop  nodes left out of every part (another's artwork, say)
//  --rest  the name of the part with everything else (default "room"),
//          left where it stood, not moved
//
//  Clips go with the part whose nodes they move. Each part is otherwise as
//  the model was: fit_model.ts after, to turn, shrink or rename its clips.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger, NodeIO, getBounds, type Document, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const args = process.argv.slice(2);
const [input, outDir] = args;
const option = (name: string): string[] => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
if (!input || !outDir || !option('--part').length) {
    console.error('node split_model.ts IN OUTDIR --part NAME=PREFIX[,PREFIX...] [--drop PREFIX,...] [--rest NAME]');
    process.exit(2);
}
const parts = option('--part').map(p => {
    const [name, list] = p.split('=');
    if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name) || !list) {
        console.error(`--part ${p}: NAME=PREFIX[,PREFIX...], the name in lower case`);
        process.exit(2);
    }
    return { name, prefixes: list.split(',').filter(Boolean) };
});
const drops = option('--drop').flatMap(d => d.split(',')).filter(Boolean);
const rest = option('--rest')[0] ?? 'room';

const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS);
const starts = (n: Node, prefixes: string[]) => prefixes.some(p => n.getName().startsWith(p));

//  which part each mesh node is in, by the first named ancestor or itself
function partOf(n: Node): string | null {
    for (let at: Node | null = n; at; at = at.getParentNode()) {
        if (starts(at, drops)) {
            return null;
        }
        const p = parts.find(q => starts(at!, q.prefixes));
        if (p) {
            return p.name;
        }
    }
    return rest;
}

//  |doc| with only the mesh nodes of |name|; what they don't use let go
function keepOnly(doc: Document, name: string): number {
    const root = doc.getRoot();
    let kept = 0;
    for (const n of root.listNodes()) {
        if (n.getMesh()) {
            if (partOf(n) === name) {
                kept += 1;
            } else {
                n.setMesh(null);
            }
        }
    }
    //  each clip's tracks that move nothing kept let go, and a clip left
    //  with none
    for (const a of root.listAnimations()) {
        for (const c of a.listChannels()) {
            const target = c.getTargetNode();
            let used = false;
            for (let at: Node | null = target; at && !used; at = at.getParentNode()) {
                used = !!at.getMesh();
            }
            //  a node moved whose own mesh, or a mesh under it, is kept
            const under = (x: Node | null): boolean => !!x && (!!x.getMesh() || x.listChildren().some(under));
            if (!used && !under(target)) {
                c.getSampler()?.dispose();
                c.dispose();
            }
        }
        if (!a.listChannels().length) {
            a.listSamplers().forEach(s => s.dispose());
            a.dispose();
        }
    }
    //  let go of what nothing uses: meshes, materials, pictures, data
    const unused = (x: { listParents(): { propertyType: string }[] }) => x.listParents().every(p => 'Root' === p.propertyType);
    for (const m of root.listMeshes().filter(unused)) {
        m.listPrimitives().forEach(p => p.dispose());
        m.dispose();
    }
    root.listMaterials().filter(unused).forEach(m => m.dispose());
    root.listTextures().filter(unused).forEach(t => t.dispose());
    root.listAccessors().filter(unused).forEach(a => a.dispose());
    return kept;
}

mkdirSync(outDir, { recursive: true });
const layout: Record<string, { at: [number, number, number]; size: [number, number, number] }> = {};
const read = () => io.read(input);
const counts = new Map<string, number>();
{
    const doc = await read();
    for (const n of doc.getRoot().listNodes()) {
        if (n.getMesh()) {
            const p = partOf(n) ?? '(dropped)';
            counts.set(p, (counts.get(p) ?? 0) + 1);
        }
    }
}
console.log([...counts].map(([k, v]) => `${k}: ${v}`).join(', '));
for (const name of [...parts.map(p => p.name), rest]) {
    const doc = await read();
    const kept = keepOnly(doc, name);
    if (!kept) {
        console.log(`${name}: nothing in it, not written`);
        continue;
    }
    const root = doc.getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0]!;
    const b = getBounds(scene);
    const size = b.max.map((v, i) => v - b.min[i]!) as [number, number, number];
    const at: [number, number, number] = [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2];
    if (name !== rest) {
        //  to stand on the floor in the middle: the scene's roots under one
        //  node, moved
        const holder = doc.createNode('part');
        for (const child of scene.listChildren()) {
            scene.removeChild(child);
            holder.addChild(child);
        }
        scene.addChild(holder);
        holder.setTranslation([-at[0], -at[1], -at[2]]);
    }
    const round = (v: number) => Math.round(v * 1000) / 1000;
    layout[name] = { at: at.map(round) as [number, number, number], size: size.map(round) as [number, number, number] };
    const tris = root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0), 0);
    await io.write(join(outDir, `${name}.glb`), doc);
    console.log(`${name}: ${kept} part(s), ${tris} triangles, ${size.map(v => v.toFixed(2)).join(' by ')} m, at ${layout[name]!.at.join(', ')}`);
}
writeFileSync(join(outDir, 'layout.json'), JSON.stringify({ from: input, rest, parts: layout }, null, 2) + '\n');
console.log(`written ${join(outDir, 'layout.json')}`);
