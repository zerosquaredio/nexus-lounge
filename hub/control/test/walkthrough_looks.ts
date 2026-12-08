//  The board manifest walkthrough's looks (build_board_manifest.md step 9):
//  test2's own models, made from boxes as the starter looks are. Its
//  Reading Room's shell (a floor, walls and shelves, 18 m by 12 m, the
//  room's size, drawn at its own size), its door where it stands in a hub
//  place, and the look its members wear. Written to hub/looks/walkthrough/,
//  to copy to test2's config and name in its atProto.publishing.
//
//  Run:  node test/walkthrough_looks.ts [OUT_DIR]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkGlb } from '../src/gltf.ts';
import { box, buildGlb, sphere, type Material, type Model, type Primitive, type Vec3 } from './glb.ts';
import { colour, type Part } from './starter_looks.ts';

//  A model of |parts|, each material's parts joined into one shape: a draw
//  call a material, as the light budget asks (parts aren't turned here)
function model(name: string, materials: Material[], parts: Part[]): Model {
    const byMaterial = materials.map((_, m) => parts.filter(p => p.material === m));
    const meshes = byMaterial.flatMap((group, m) => {
        if (!group.length) {
            return [];
        }
        const joined: Required<Pick<Primitive, 'positions' | 'normals' | 'uvs' | 'indices'>> = {
            positions: [],
            normals: [],
            uvs: [],
            indices: [],
        };
        for (const p of group) {
            const first = joined.positions.length / 3;
            const at = p.at;
            p.shape.positions.forEach((v, i) => joined.positions.push(v + at[i % 3]!));
            joined.normals.push(...(p.shape.normals ?? []));
            joined.uvs.push(...(p.shape.uvs ?? []));
            joined.indices.push(...(p.shape.indices ?? []).map(i => i + first));
        }
        return [{ name: `${name}-${m}`, primitives: [{ ...joined, material: m }] }];
    });
    return {
        generator: 'nexus-lounge walkthrough looks',
        materials,
        meshes,
        nodes: meshes.map((mesh, i) => ({ name: mesh.name, mesh: i })),
    };
}

const Wood = colour(0.36, 0.22, 0.12);
const DarkWood = colour(0.2, 0.12, 0.07);
const Plaster = colour(0.78, 0.74, 0.66);
const Brass = colour(0.85, 0.65, 0.25);
const Magenta = colour(0.75, 0.2, 0.55);
const Skin = colour(0.85, 0.85, 0.82);

function readingRoom(): Model {
    //  the room's own size: 18 m across (x), 12 m deep (z), its floor's top
    //  at 0; walls 3 m high; shelves of books along the back (north) wall
    const w = 18;
    const d = 12;
    const h = 3;
    const books: Part[] = [];
    const spines = [colour(0.55, 0.1, 0.1), colour(0.1, 0.3, 0.5), colour(0.15, 0.4, 0.2), colour(0.6, 0.5, 0.2)];
    for (let shelf = 0; shelf < 4; shelf++) {
        for (let i = 0; i < 15; i++) {
            const x = -6.65 + i * 0.95;
            if (Math.abs(x) < 2) {
                continue; //  a gap in the middle, by the exit
            }
            books.push({
                shape: box(0.8, 0.45, 0.3),
                at: [x, 0.45 + shelf * 0.6, -d / 2 + 0.45] as Vec3,
                material: 4 + ((i + shelf) % spines.length),
            });
        }
    }
    return model(
        'reading-room',
        [Wood, Plaster, DarkWood, Brass, ...spines],
        [
            { shape: box(w, 0.1, d), at: [0, -0.05, 0], material: 0 },
            { shape: box(w, h, 0.3), at: [0, h / 2, -d / 2], material: 1 },
            { shape: box(w, h, 0.3), at: [0, h / 2, d / 2], material: 1 },
            { shape: box(0.3, h, d), at: [-w / 2, h / 2, 0], material: 1 },
            { shape: box(0.3, h, d), at: [w / 2, h / 2, 0], material: 1 },
            //  the shelves' frame
            { shape: box(14, 2.6, 0.1), at: [0, 1.3, -d / 2 + 0.25], material: 2 },
            ...[0, 1, 2, 3, 4].map(s => ({
                shape: box(14, 0.05, 0.5),
                at: [0, 0.2 + s * 0.6, -d / 2 + 0.45] as Vec3,
                material: 2,
            })),
            ...books,
            //  a rug and a reading table in the middle
            { shape: box(6, 0.02, 4), at: [0, 0.01, 1], material: 4 },
            { shape: box(3, 0.08, 1.4), at: [0, 0.78, 1], material: 2 },
            ...[
                [-1.3, 0.5],
                [1.3, 0.5],
                [-1.3, 1.5],
                [1.3, 1.5],
            ].map(([x, z]) => ({ shape: box(0.1, 0.74, 0.1), at: [x!, 0.37, z!] as Vec3, material: 2 })),
            { shape: sphere(0.15, 10, 8), at: [0.9, 1.0, 1], material: 3 },
        ]
    );
}

function door(): Model {
    //  a dark wooden door in a brass frame, 1.4 m by 2.3 m, a round handle
    return model(
        'test2-door',
        [Brass, DarkWood, Wood],
        [
            { shape: box(0.12, 2.3, 0.22), at: [-0.64, 1.15, 0], material: 0 },
            { shape: box(0.12, 2.3, 0.22), at: [0.64, 1.15, 0], material: 0 },
            { shape: box(1.4, 0.16, 0.26), at: [0, 2.22, 0], material: 0 },
            { shape: box(1.16, 2.14, 0.08), at: [0, 1.07, 0], material: 1 },
            { shape: box(0.9, 0.06, 0.1), at: [0, 1.6, 0.02], material: 2 },
            { shape: box(0.9, 0.06, 0.1), at: [0, 0.6, 0.02], material: 2 },
            { shape: sphere(0.06, 10, 8), at: [0.42, 1.05, 0.08], material: 0 },
        ]
    );
}

function member(): Model {
    //  a figure in test2's colours: magenta, with a brass visor; 1.8 m,
    //  facing +z
    return model(
        'test2-member',
        [Magenta, Skin, Brass],
        [
            { shape: box(0.16, 0.8, 0.18), at: [-0.12, 0.4, 0], material: 0 },
            { shape: box(0.16, 0.8, 0.18), at: [0.12, 0.4, 0], material: 0 },
            { shape: box(0.46, 0.62, 0.26), at: [0, 1.11, 0], material: 0 },
            { shape: box(0.12, 0.6, 0.14), at: [-0.31, 1.1, 0], material: 0 },
            { shape: box(0.12, 0.6, 0.14), at: [0.31, 1.1, 0], material: 0 },
            { shape: sphere(0.15, 12, 8), at: [0, 1.6, 0], material: 1 },
            { shape: box(0.24, 0.07, 0.05), at: [0, 1.63, 0.14], material: 2 },
        ]
    );
}

export const WalkthroughLooks: Record<string, () => Model> = {
    'reading-room': readingRoom,
    'test2-door': door,
    'test2-member': member,
};

if (import.meta.main) {
    const out = process.argv[2] ?? join(import.meta.dirname, '..', '..', 'looks', 'walkthrough');
    mkdirSync(out, { recursive: true });
    for (const [name, make] of Object.entries(WalkthroughLooks)) {
        const checked = checkGlb(buildGlb(make()));
        writeFileSync(join(out, `${name}.glb`), checked.cleaned);
        console.log(`${name}.glb  ${checked.cleaned.length} bytes, ${checked.measured.triangles} triangles`);
    }
}
