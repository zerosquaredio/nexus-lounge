//  A model's parts, as the panel lists them (build_inspect.md §5): its file's
//  nodes that have something to show, in a tree. A node that only holds one
//  other is left out, as makers' tools leave chains of them. A part is known by
//  its place in the file's list of nodes, which never changes: a file is served
//  by its hash.

import { readFileSync } from 'node:fs';
import { modelSize } from './model_bounds.ts';

//  the most a model's tree may list
export const MaxParts = 300;
const MaxName = 60;

export interface ModelPart {
    //  its place in the file's nodes
    n: number;
    name: string;
    //  the part it's on, where it's on one: it goes where that goes
    under?: number;
    //  it, or something on it, is held by the model's bones: it may only be
    //  hidden
    held?: true;
}
export interface ModelParts {
    parts: ModelPart[];
    //  how many more there are than are listed
    more: number;
    //  the model's own size, in its units
    size: { x: number; y: number; z: number } | null;
}

interface Gltf {
    scene?: number;
    scenes?: { nodes?: number[] }[];
    nodes?: { name?: unknown; mesh?: number; skin?: number; children?: number[] }[];
    meshes?: { name?: unknown; primitives?: { material?: number }[] }[];
    materials?: { name?: unknown }[];
}

//  names that say nothing of what a part is, as tools give them
const Nothing = /^(object|mesh|node|group|material|fitted|figure|riding|merged|defaultmaterial|rootnode|gltf_scenerootnode|sketchfab_model|root|scene|armature|.*\.(fbx|obj|gltf|glb|dae))[ _.\-\d]*$/i;

const nameOf = (v: unknown): string =>
    'string' === typeof v
        ? v
              .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '')
              //  (as Sketchfab ends each)
              .replace(/_0$/, '')
              .replace(/_/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, MaxName)
        : '';

export function readParts(glb: Buffer): ModelParts {
    const none: ModelParts = { parts: [], more: 0, size: null };
    let j: Gltf;
    try {
        j = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as Gltf;
    } catch {
        return none;
    }
    const nodes = j.nodes ?? [];
    const kids = (i: number): number[] => (Array.isArray(nodes[i]?.children) ? nodes[i]!.children! : []).filter(c => !!nodes[c]);
    //  which nodes show something, they or what's on them
    const shows = new Set<number>();
    const held = new Set<number>();
    const seen = new Set<number>();
    const look = (top: number): void => {
        //  (a list, not calls within calls: a file may be thousands deep)
        const order: number[] = [];
        const todo = [top];
        for (let i = todo.pop(); undefined !== i; i = todo.pop()) {
            if (!nodes[i] || seen.has(i)) {
                continue;
            }
            seen.add(i);
            order.push(i);
            todo.push(...kids(i));
        }
        for (const i of order.reverse()) {
            if ('number' === typeof nodes[i]!.mesh || kids(i).some(c => shows.has(c))) {
                shows.add(i);
            }
            if ('number' === typeof nodes[i]!.skin || kids(i).some(c => held.has(c))) {
                held.add(i);
            }
        }
    };
    const roots = (j.scenes?.[j.scene ?? 0]?.nodes ?? []).filter(i => !!nodes[i]);
    roots.forEach(look);

    const own = (i: number): string => nameOf(nodes[i]!.name) || nameOf(j.meshes?.[nodes[i]!.mesh ?? -1]?.name);
    //  or what it's made of, for one nobody named
    const stuff = (i: number): string => {
        const said = nameOf(j.materials?.[j.meshes?.[nodes[i]!.mesh ?? -1]?.primitives?.[0]?.material ?? -1]?.name);
        return Nothing.test(said) ? '' : said;
    };
    const parts: ModelPart[] = [];
    let more = 0;
    const listed = new Set<number>();
    const todo: [number, number | undefined][] = roots.map((i): [number, undefined] => [i, undefined]).reverse();
    for (let next = todo.pop(); next; next = todo.pop()) {
        let [i] = next;
        const [, under] = next;
        let name = '';
        //  down a chain to what it holds, by the best name on the way
        for (;;) {
            const said = own(i);
            if (said && !Nothing.test(said)) {
                name = said;
            }
            const on = kids(i).filter(c => shows.has(c));
            if ('number' === typeof nodes[i]!.mesh || 1 !== on.length || listed.has(i)) {
                break;
            }
            listed.add(i);
            i = on[0]!;
        }
        if (!shows.has(i) || listed.has(i)) {
            continue;
        }
        listed.add(i);
        const on = kids(i).filter(c => shows.has(c)).reverse();
        //  the whole model is no part of itself, nor what a tool put all of
        //  it in
        if (undefined === under && undefined === nodes[i]!.mesh && (1 === roots.length || Nothing.test(own(i)))) {
            todo.push(...on.map((c): [number, undefined] => [c, undefined]));
            continue;
        }
        if (parts.length >= MaxParts) {
            more++;
        } else {
            parts.push({ n: i, name: name || stuff(i), ...(undefined !== under ? { under } : {}), ...(held.has(i) ? { held: true as const } : {}) });
        }
        todo.push(...on.map((c): [number, number] => [c, i]));
    }
    //  each by a name of its own
    const used = new Set<string>();
    for (const p of parts) {
        const base = p.name || 'part';
        let name = base;
        for (let k = 2; used.has(name.toLowerCase()); k++) {
            name = `${base} ${k}`;
        }
        used.add(name.toLowerCase());
        p.name = name;
    }
    return { parts, more, size: modelSize(glb) };
}

//  The parts of the model kept at |path|; null where it can't be read
export function partsOfFile(path: string): ModelParts | null {
    try {
        return readParts(readFileSync(path));
    } catch {
        return null;
    }
}
