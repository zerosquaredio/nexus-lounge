//  What a .glb or .vrm says of itself, from its header alone (its JSON, not
//  its meshes): how heavy it is, its movements, and its credit, where its
//  maker or the site it came from wrote one in. Used by the node (about.ts)
//  and by the hub's model search (looks/tools/find_models.ts).

import { open } from 'node:fs/promises';
import { closeSync, openSync, readSync } from 'node:fs';

type Json = Record<string, unknown>;
export interface Gltf {
    asset?: { extras?: Json; copyright?: string };
    accessors?: { count: number }[];
    meshes?: { primitives: { mode?: number; indices?: number; attributes: Record<string, number> }[] }[];
    animations?: unknown[];
    extensions?: Record<string, { meta?: Json } | undefined>;
}

//  the most its JSON may be to be read
const MaxHeader = 64 * 1024 * 1024;
const HeadBytes = 20;

const lengthIn = (head: Buffer): number | null => {
    const length = head.readUInt32LE(12);
    return 'glTF' === head.toString('latin1', 0, 4) && length <= MaxHeader ? length : null;
};

export function readGlbSync(file: string): Gltf | null {
    let fd: number | null = null;
    try {
        fd = openSync(file, 'r');
        const head = Buffer.alloc(HeadBytes);
        readSync(fd, head, 0, HeadBytes, 0);
        const length = lengthIn(head);
        if (null === length) {
            return null;
        }
        const body = Buffer.alloc(length);
        readSync(fd, body, 0, length, HeadBytes);
        return JSON.parse(body.toString('utf8')) as Gltf;
    } catch {
        return null;
    } finally {
        if (null !== fd) {
            closeSync(fd);
        }
    }
}

export async function readGlb(file: string): Promise<Gltf | null> {
    const f = await open(file, 'r').catch(() => null);
    if (!f) {
        return null;
    }
    try {
        const head = Buffer.alloc(HeadBytes);
        await f.read(head, 0, HeadBytes, 0);
        const length = lengthIn(head);
        //  (no more than the file has, whatever it says)
        if (null === length || length > (await f.stat()).size) {
            return null;
        }
        const body = Buffer.alloc(length);
        await f.read(body, 0, length, HeadBytes);
        return JSON.parse(body.toString('utf8')) as Gltf;
    } catch {
        return null;
    } finally {
        await f.close();
    }
}

export function trianglesIn(g: Gltf): number {
    let n = 0;
    for (const p of (g.meshes ?? []).flatMap(m => m.primitives)) {
        const count = g.accessors?.[p.indices ?? p.attributes.POSITION ?? -1]?.count ?? 0;
        const mode = p.mode ?? 4;
        n += 4 === mode ? Math.floor(count / 3) : 5 === mode || 6 === mode ? Math.max(0, count - 2) : 0;
    }
    return n;
}
