//  The hub's starter looks (build_board_manifest.md step 5): plain models
//  for a few slots and three figures to offer people, made from the glTF
//  builder the tests use, so a hub has something to try before its admin
//  finds or makes its own. Written to hub/looks/; install with
//
//      hubctl look set door /path/to/hub/looks/door.glb
//      hubctl look offer /path/to/hub/looks/figure-teal.glb --title "Teal figure"
//
//  Run:  node test/starter_looks.ts [OUT_DIR]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkGlb } from '../src/gltf.ts';
import {
    box,
    buildGlb,
    sphere,
    tube,
    type Material,
    type Model,
    type Node,
    type Primitive,
    type Vec3,
    type Vec4,
} from './glb.ts';

export type Part = { shape: Primitive; at: Vec3; material: number; turn?: Vec4 };

//  one mesh a material, each part a node of its own
export function model(name: string, materials: Material[], parts: Part[]): Model {
    const meshes = parts.map((p, i) => ({
        name: `${name}-${i}`,
        primitives: [{ ...p.shape, material: p.material }],
    }));
    const nodes: Node[] = parts.map((p, i) => ({
        name: `${name}-${i}`,
        mesh: i,
        translation: p.at,
        ...(p.turn ? { rotation: p.turn } : {}),
    }));
    return { generator: 'nexus-lounge starter looks', materials, meshes, nodes };
}

export const colour = (r: number, g: number, b: number, a = 1): Material => ({
    colour: [r, g, b, a],
    doubleSided: true,
});
const Frame = colour(0.12, 0.75, 0.7);
const Panel = colour(0.05, 0.2, 0.22, 0.85);
const Stone = colour(0.35, 0.36, 0.42);

function door(): Model {
    //  a lintel and two posts round a dark panel, 1.4 m by 2.3 m
    return model(
        'door',
        [Frame, Panel],
        [
            { shape: box(0.12, 2.3, 0.2), at: [-0.64, 1.15, 0], material: 0 },
            { shape: box(0.12, 2.3, 0.2), at: [0.64, 1.15, 0], material: 0 },
            { shape: box(1.4, 0.14, 0.24), at: [0, 2.23, 0], material: 0 },
            { shape: box(1.16, 2.16, 0.06), at: [0, 1.08, 0], material: 1 },
        ]
    );
}

function portal(): Model {
    //  a plinth, a ring of posts, and a glowing core
    const posts: Part[] = [0, 1, 2, 3, 4, 5].map(i => {
        const a = (i / 6) * Math.PI * 2;
        return {
            shape: box(0.08, 2.6, 0.08),
            at: [Math.cos(a) * 0.55, 1.4, Math.sin(a) * 0.55] as Vec3,
            material: 0,
        };
    });
    return model(
        'portal',
        [Frame, colour(0.4, 1, 0.95, 0.5), Stone],
        [
            { shape: box(1.2, 0.1, 1.2), at: [0, 0.05, 0], material: 2 },
            ...posts,
            { shape: tube(0.3, 2.4, 12, 4), at: [0, 0.2, 0], material: 1 },
        ]
    );
}

function board(): Model {
    //  a slab on two feet, its face left plain for the emblem
    return model(
        'board',
        [Stone, Frame],
        [
            { shape: box(2.4, 1.3, 0.3), at: [0, 0.95, 0], material: 0 },
            { shape: box(2.5, 0.06, 0.34), at: [0, 1.62, 0], material: 1 },
            { shape: box(0.3, 0.3, 0.4), at: [-0.9, 0.15, 0], material: 0 },
            { shape: box(0.3, 0.3, 0.4), at: [0.9, 0.15, 0], material: 0 },
        ]
    );
}

function object(): Model {
    //  a pedestal for a live object's screen
    return model(
        'object',
        [Stone, Frame],
        [
            { shape: box(0.5, 0.08, 0.5), at: [0, 0.04, 0], material: 0 },
            { shape: tube(0.06, 1.0, 8, 2), at: [0, 0.08, 0], material: 1 },
            { shape: box(0.3, 0.06, 0.3), at: [0, 1.11, 0], material: 0 },
        ]
    );
}

function figure(body: Material): Model {
    //  legs, a body, arms and a head: 1.8 m tall, facing +z
    const skin = colour(0.85, 0.85, 0.82);
    return model(
        'figure',
        [body, skin],
        [
            { shape: box(0.16, 0.8, 0.18), at: [-0.12, 0.4, 0], material: 0 },
            { shape: box(0.16, 0.8, 0.18), at: [0.12, 0.4, 0], material: 0 },
            { shape: box(0.46, 0.62, 0.26), at: [0, 1.11, 0], material: 0 },
            { shape: box(0.12, 0.6, 0.14), at: [-0.31, 1.1, 0], material: 0 },
            { shape: box(0.12, 0.6, 0.14), at: [0.31, 1.1, 0], material: 0 },
            { shape: sphere(0.15, 12, 8), at: [0, 1.6, 0], material: 1 },
            //  a visor, so one can tell which way it faces
            { shape: box(0.2, 0.06, 0.04), at: [0, 1.62, 0.14], material: 0 },
        ]
    );
}

function mob(): Model {
    //  something squat on four legs, with eyes
    const hide = colour(0.45, 0.3, 0.55);
    const eye = colour(1, 0.85, 0.2);
    const legs: Part[] = [
        [-0.3, -0.35],
        [0.3, -0.35],
        [-0.3, 0.35],
        [0.3, 0.35],
    ].map(([x, z]) => ({ shape: box(0.16, 0.5, 0.16), at: [x!, 0.25, z!] as Vec3, material: 0 }));
    return model(
        'mob',
        [hide, eye],
        [
            ...legs,
            { shape: box(0.8, 0.5, 1.0), at: [0, 0.75, 0], material: 0 },
            { shape: box(0.5, 0.4, 0.4), at: [0, 1.05, 0.6], material: 0 },
            { shape: sphere(0.06, 8, 6), at: [-0.12, 1.12, 0.81], material: 1 },
            { shape: sphere(0.06, 8, 6), at: [0.12, 1.12, 0.81], material: 1 },
        ]
    );
}

export const StarterLooks: Record<string, () => Model> = {
    door,
    portal,
    board,
    object,
    mob,
    'figure-teal': () => figure(colour(0.1, 0.55, 0.55)),
    'figure-amber': () => figure(colour(0.8, 0.5, 0.1)),
    'figure-violet': () => figure(colour(0.45, 0.3, 0.75)),
};

if (import.meta.main) {
    const out = process.argv[2] ?? join(import.meta.dirname, '..', '..', 'looks');
    mkdirSync(out, { recursive: true });
    for (const [name, make] of Object.entries(StarterLooks)) {
        const glb = buildGlb(make());
        const checked = checkGlb(glb);
        writeFileSync(join(out, `${name}.glb`), checked.cleaned);
        console.log(`${name}.glb  ${checked.cleaned.length} bytes, ${checked.measured.triangles} triangles`);
    }
}
