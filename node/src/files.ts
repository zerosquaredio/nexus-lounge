//  The files a node shows its owner: its folders, walked read-only
//  (resource_node.md §5.1). Links aren't followed at all, so nothing outside
//  a folder is reached; hidden and system files are left out. Each file is
//  named by its SHA-256, hashed again only when its size or time changes.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Folder } from './config.ts';

//  the most it lists, and how deep it goes
export const MaxFiles = 10_000;
export const MaxDepth = 16;
const MaxEmpty = 500;

//  Media types the hub can open, by extension; anything else is listed as
//  application/octet-stream
const Types: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.txt': 'text/plain',
    '.md': 'text/plain',
    //  galleries (H47, build_galleries.md): text the hub reads as a gallery
    '.hjson': 'text/plain',
    '.ans': 'text/x-ansi',
    '.glb': 'model/gltf-binary',
    //  an avatar: a binary glTF with VRM's extensions (H43)
    '.vrm': 'model/gltf-binary',
    //  audio, for a station of the node's own tracks (playlists.ts)
    '.opus': 'audio/ogg',
    '.ogg': 'audio/ogg',
    //  a Kokoro voice to speak one's typed lines in (the hub's voice_files.ts)
    '.kokoro': 'application/x-kokoro-voice',
};

//  files no one means to share: Windows' and macOS's own
const SystemFiles = new Set(['desktop.ini', 'thumbs.db', 'ehthumbs.db', 'icon\r']);

//  whether a file or folder called |name| is listed at all
export const isListed = (name: string): boolean => !name.startsWith('.') && !SystemFiles.has(name.toLowerCase());

export interface Listed {
    //  the folder's name, then the path within it, with "/"
    path: string;
    sha256: string;
    size: number;
    type: string;
}

export interface Known extends Listed {
    file: string;
    mtimeMs: number;
}

export function typeOf(name: string): string {
    return Types[extname(name).toLowerCase()] ?? 'application/octet-stream';
}

//  What its owner may add from the hub's page (inbox.ts): what the hub opens,
//  and what objects are made from. Not here, as a double click would run
//  them or they can hide what does: .js (Windows runs it), .html, .svg,
//  archives and game engines' packages. A program (.wasm) runs only where
//  the config names it, in its sandbox (screens.ts)
export const AddedKinds: ReadonlySet<string> = new Set([
    ...Object.keys(Types),
    //  objects' programs, their source and definitions
    '.wasm', '.ts', '.json',
    //  models as they're made, and their textures
    '.gltf', '.bin', '.fbx', '.obj', '.mtl', '.stl', '.ply', '.dae', '.blend',
    '.ktx2', '.hdr', '.exr', '.tga',
    //  animations
    '.vrma', '.bvh',
    '.wav', '.mp3', '.flac',
]);
export const mayBeAdded = (name: string): boolean => AddedKinds.has(extname(name).toLowerCase());

export function hashFile(file: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        createReadStream(file)
            .on('data', chunk => hash.update(chunk))
            .on('end', () => resolve(hash.digest('hex')))
            .on('error', reject);
    });
}

export class Files {
    private seen = new Map<string, Known>();
    private byHash = new Map<string, Known>();
    //  what went wrong on the last look, for the log
    problems: string[] = [];
    truncated = false;
    //  folders with nothing listed in them, so they can be shown
    empty: string[] = [];
    scannedAt: string | null = null;
    folders: Folder[];

    constructor(folders: Folder[]) {
        this.folders = folders;
    }

    //  The folders are now these: what was listed from any other is gone at
    //  once, a new one's files listed after the next look
    setFolders(folders: Folder[]): void {
        const gone = this.goneFrom(this.folders, folders);
        this.folders = folders;
        this.keep(new Map([...this.seen].filter(([path]) => !gone.has(path.split('/')[0]!))));
    }

    //  The names of |before|'s folders that |after| doesn't have as they were
    private goneFrom(before: Folder[], after: Folder[]): Set<string> {
        return new Set(before.filter(b => !after.some(a => a.name === b.name && a.path === b.path)).map(f => f.name));
    }

    private keep(known: Map<string, Known>): void {
        this.seen = known;
        this.byHash = new Map([...known.values()].map(k => [k.sha256, k]));
    }

    //  How many files each folder has listed
    counts(): Map<string, number> {
        const out = new Map<string, number>();
        for (const path of this.seen.keys()) {
            const folder = path.split('/')[0]!;
            out.set(folder, (out.get(folder) ?? 0) + 1);
        }
        return out;
    }

    //  Each, with where it is on this computer
    known(): Known[] {
        return [...this.seen.values()];
    }

    list(): Listed[] {
        return [...this.seen.values()]
            .map(({ path, sha256, size, type }) => ({ path, sha256, size, type }))
            .sort((a, b) => a.path.localeCompare(b.path));
    }

    //  The file named |sha256|, if it's still as it was listed
    async find(sha256: string): Promise<{ file: string; size: number; type: string } | null> {
        const k = this.byHash.get(sha256);
        if (!k) {
            return null;
        }
        try {
            const s = await lstat(k.file);
            if (!s.isFile() || s.size !== k.size || s.mtimeMs !== k.mtimeMs) {
                return null;
            }
        } catch {
            return null;
        }
        return { file: k.file, size: k.size, type: k.type };
    }

    //  Walk the folders again
    async scan(): Promise<void> {
        const next = new Map<string, Known>();
        const problems: string[] = [];
        let truncated = false;
        const empty: string[] = [];
        const walk = async (folder: Folder, dir: string, rel: string, depth: number): Promise<void> => {
            if (depth > MaxDepth) {
                problems.push(`${folder.name}/${rel}: deeper than ${MaxDepth} folders; not looked into`);
                return;
            }
            let entries;
            try {
                entries = await readdir(dir, { withFileTypes: true });
            } catch (e) {
                problems.push(`${folder.name}/${rel}: ${(e as Error).message}`);
                return;
            }
            entries.sort((a, b) => a.name.localeCompare(b.name));
            for (const entry of entries) {
                if (next.size >= MaxFiles) {
                    truncated = true;
                    return;
                }
                const name = entry.name;
                if (!isListed(name)) {
                    continue;
                }
                const file = join(dir, name);
                const path = `${folder.name}/${rel ? `${rel}/` : ''}${name}`;
                //  links, and anything but files and folders, are left alone
                if (entry.isSymbolicLink()) {
                    continue;
                }
                if (entry.isDirectory()) {
                    const before = next.size;
                    await walk(folder, file, rel ? `${rel}/${name}` : name, depth + 1);
                    if (next.size === before && !truncated && empty.length < MaxEmpty) {
                        empty.push(path);
                    }
                    continue;
                }
                if (!entry.isFile()) {
                    continue;
                }
                try {
                    const s = await lstat(file);
                    const old = this.seen.get(path);
                    const sha256 =
                        old && old.size === s.size && old.mtimeMs === s.mtimeMs ? old.sha256 : await hashFile(file);
                    next.set(path, { path, sha256, size: s.size, type: typeOf(name), file, mtimeMs: s.mtimeMs });
                } catch (e) {
                    problems.push(`${path}: ${(e as Error).message}`);
                }
            }
        };
        const walked = this.folders;
        for (const folder of walked) {
            try {
                const s = await lstat(folder.path);
                if (!s.isDirectory()) {
                    problems.push(`${folder.name}: ${folder.path} is not a folder`);
                    continue;
                }
            } catch (e) {
                problems.push(`${folder.name}: ${(e as Error).message}`);
                continue;
            }
            await walk(folder, folder.path, '', 0);
        }
        //  (a folder taken away during the look isn't brought back by it)
        const gone = this.goneFrom(walked, this.folders);
        this.keep(new Map([...next].filter(([path]) => !gone.has(path.split('/')[0]!))));
        this.empty = empty.filter(path => !gone.has(path.split('/')[0]!));
        this.problems = problems;
        this.truncated = truncated;
        this.scannedAt = new Date().toISOString();
    }
}
