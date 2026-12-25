//  The owner's files moved, renamed and deleted from the hub's page (hub
//  plan H55, node 1.10), in the folders they allowed it for on the node
//  itself ("manage"), and nowhere else. Held to what can be put back:
//
//  - nothing is ever replaced: a name that's taken gets a number;
//  - deleting puts a file in a bin, a hidden folder inside the shared one it
//    was in, and the hub has no way to empty it: that's done on the settings
//    page, at the computer;
//  - a name keeps its ending, so nothing turns into a program;
//  - no links are gone through (place.ts), and what the node's own settings
//    use stays where it is.

import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, rename, rm, statfs, unlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import type { Abouts } from './about.ts';
import type { Folder, NodeConfig } from './config.ts';
import { hashFile, MaxDepth } from './files.ts';
import { KeepFreeBytes, safeName } from './inbox.ts';
import { entryAt, folderAt } from './place.ts';

//  hidden, so never listed, and no path the hub names reaches it
export const BinName = '.node-bin';
//  the most of the bin the hub is told of, the latest first
export const BinTold = 100;
export const MaxAtOnce = 200;
const IdRe = /^[0-9]{13}-[0-9a-f]{8}$/;

export class ManageError extends Error {}

export interface Binned {
    id: string;
    //  where it was, as listed
    path: string;
    at: string;
    files: number;
    size: number;
    folder: boolean;
}

export type Asked =
    | { do: 'folder'; to: string; name: string }
    | { do: 'rename'; paths: string[]; name: string }
    | { do: 'move'; paths: string[]; to: string }
    | { do: 'delete' | 'restore'; paths: string[] };

export interface Arranged {
    done: { path: string; now?: string }[];
    failed: { path: string; why: string }[];
}

interface Found {
    folder: Folder;
    //  its place in the folder, and on this computer
    parts: string[];
    dir: string;
    file: string;
    isFolder: boolean;
}

export interface ManagerDeps {
    config: Pick<NodeConfig, 'folders' | 'sites'>;
    abouts?: Abouts | null;
    log?: (line: string) => void;
    now?: () => number;
    //  (tests stand in another disk)
    rename?: typeof rename;
    disk?: (dir: string) => Promise<number>;
}

const code = (e: unknown) => (e as NodeJS.ErrnoException).code ?? '';

export class Manager {
    private deps: ManagerDeps;
    private binned: Binned[] = [];
    private turn: Promise<unknown> = Promise.resolve();

    constructor(deps: ManagerDeps) {
        this.deps = deps;
    }

    //  The folders it's allowed in, by name
    get manages(): string[] {
        return this.deps.config.folders.filter(f => f.manage).map(f => f.name);
    }

    //  What's in the bins of those folders, the latest first
    get bin(): Binned[] {
        const mine = new Set(this.manages);
        return this.binned.filter(b => mine.has(b.path.split('/')[0]!)).slice(0, BinTold);
    }

    get binSize(): { things: number; size: number } {
        return { things: this.binned.length, size: this.binned.reduce((n, b) => n + b.size, 0) };
    }

    //  What |asked| comes to, thing by thing: one that fails stops no other
    arrange(asked: Asked): Promise<Arranged> {
        const next = this.turn.then(async () => {
            const out: Arranged = { done: [], failed: [] };
            const paths = 'folder' === asked.do ? [asked.to] : asked.paths;
            if (!paths.length || paths.length > MaxAtOnce) {
                throw new ManageError(paths.length ? `at most ${MaxAtOnce} at once` : 'nothing was chosen');
            }
            for (const path of new Set(paths)) {
                try {
                    const now = await this.one(asked, path);
                    out.done.push({ path, ...(now ? { now } : {}) });
                } catch (e) {
                    out.failed.push({ path, why: this.why(e, path) });
                }
            }
            await this.readBins();
            return out;
        });
        this.turn = next.catch(() => {});
        return next;
    }

    private why(e: unknown, path: string): string {
        if (e instanceof ManageError) {
            return e.message;
        }
        this.deps.log?.(`${path}: ${(e as Error).message}`);
        return ['EBUSY', 'EPERM', 'EACCES'].includes(code(e)) ? 'it’s open in a program, or the node may not change it' : 'it couldn’t be done; the node’s log says why';
    }

    private async one(asked: Asked, path: string): Promise<string | null> {
        switch (asked.do) {
            case 'folder':
                return this.makeFolder(path, asked.name);
            case 'rename':
                return this.renameTo(path, asked.name);
            case 'move':
                return this.moveTo(path, asked.to);
            case 'delete':
                return this.remove(path);
            case 'restore':
                return this.restore(path);
        }
    }

    private allowed(name: string): Folder {
        const folder = this.deps.config.folders.find(f => f.name === name);
        if (!folder?.manage) {
            throw new ManageError(`moving and deleting isn’t allowed in ${name || 'that folder'}: the node’s own settings page says where it is`);
        }
        return folder;
    }

    //  The folder |path| names, there to put things in
    private async into(path: string): Promise<{ dir: string; parts: string[] }> {
        const [first = '', ...parts] = path.split('/');
        const dir = await folderAt(this.allowed(first).path, parts);
        if (!dir) {
            throw new ManageError('that folder isn’t there any more');
        }
        return { dir, parts };
    }

    //  The file or folder |path| names, inside one of the node's
    private async find(path: string): Promise<Found> {
        const [first = '', ...parts] = path.split('/');
        const folder = this.allowed(first);
        if (!parts.length) {
            throw new ManageError('it’s one of your node’s own folders: change those on its settings page');
        }
        const dir = await folderAt(folder.path, parts.slice(0, -1));
        const entry = dir ? await entryAt(dir, parts.at(-1)!) : null;
        if (!dir || !entry || !(entry.isFile() || entry.isDirectory())) {
            throw new ManageError('it isn’t there any more');
        }
        const file = join(dir, entry.name);
        this.unused(path, file);
        return { folder, parts, dir, file, isFolder: entry.isDirectory() };
    }

    //  What the node's settings name stays put, or they'd be wrong
    private unused(path: string, file: string): void {
        const { sites, folders } = this.deps.config;
        const holds = (used: string | undefined) => !!used && (used === path || used.startsWith(`${path}/`));
        const site = sites.find(s => holds(s.program) || holds(s.tracks) || (s.tracks && path === `${s.tracks}/tracks.json`));
        if (site) {
            throw new ManageError(`your node’s settings use it, for ${site.name}`);
        }
        const other = folders.find(f => {
            const rel = relative(file, f.path);
            return !isAbsolute(rel) && '..' !== rel && !rel.startsWith(`..${sep}`);
        });
        if (other) {
            throw new ManageError(`your node’s folder ${other.name} is in it`);
        }
    }

    private async makeFolder(to: string, written: string): Promise<string> {
        const { dir, parts } = await this.into(to);
        if (!written.trim()) {
            throw new ManageError('give the folder a name');
        }
        if (parts.length + 1 >= MaxDepth) {
            throw new ManageError('that’s too many folders deep');
        }
        const name = safeName(written);
        try {
            await mkdir(join(dir, name));
        } catch (e) {
            throw 'EEXIST' === code(e) ? new ManageError(`there’s a ${name} there already`) : e;
        }
        this.deps.log?.(`made the folder ${to}/${name}, from the hub's page`);
        return `${to}/${name}`;
    }

    private async renameTo(path: string, written: string): Promise<string> {
        const f = await this.find(path);
        const old = f.parts.at(-1)!;
        if (!written.trim()) {
            throw new ManageError('give it a name');
        }
        const name = safeName(written);
        if (!f.isFolder && extname(name).toLowerCase() !== extname(old).toLowerCase()) {
            throw new ManageError(extname(old) ? `its name has to keep its ending, ${extname(old)}` : 'its name can’t be given an ending');
        }
        if (name === old) {
            return path;
        }
        const target = join(f.dir, name);
        //  (only its capitals changed: that's itself, where they don't count)
        if (await isTaken(target) && !(name.toLowerCase() === old.toLowerCase() && (await sameFile(target, f.file)))) {
            throw new ManageError(`there’s a ${name} there already`);
        }
        await (this.deps.rename ?? rename)(f.file, target);
        return this.moved(path, [...path.split('/').slice(0, -1), name].join('/'));
    }

    private async moveTo(path: string, to: string): Promise<string> {
        const f = await this.find(path);
        const { dir, parts } = await this.into(to);
        if (path.split('/').slice(0, -1).join('/') === to) {
            throw new ManageError('it’s in that folder already');
        }
        if (f.isFolder && (to === path || to.startsWith(`${path}/`))) {
            throw new ManageError('a folder can’t go inside itself');
        }
        if (parts.length + 1 >= MaxDepth) {
            throw new ManageError('that’s too many folders deep');
        }
        const name = await freeName(dir, f.parts.at(-1)!, f.isFolder);
        await this.carry(f, join(dir, name));
        return this.moved(path, `${to}/${name}`);
    }

    //  |f| taken to |target|: a file to another disk copied, checked, and only
    //  then gone from here
    private async carry(f: Found, target: string): Promise<void> {
        try {
            await (this.deps.rename ?? rename)(f.file, target);
            return;
        } catch (e) {
            if ('EXDEV' !== code(e)) {
                throw e;
            }
        }
        if (f.isFolder) {
            throw new ManageError('that’s on another disk: move the files in it instead');
        }
        const size = (await lstat(f.file)).size;
        const free = await (this.deps.disk ?? (d => statfs(d).then(s => s.bavail * s.bsize)))(join(target, '..'));
        if (free - size < KeepFreeBytes) {
            throw new ManageError('the disk that folder is on is nearly full');
        }
        await copyFile(f.file, target, constants.COPYFILE_EXCL);
        if ((await hashFile(target)) !== (await hashFile(f.file))) {
            await unlink(target);
            throw new ManageError('the copy on the other disk came out wrong, so it was left where it was');
        }
        await unlink(f.file);
    }

    private async moved(from: string, to: string): Promise<string> {
        //  what its owner said of it, and its credit, go with it
        await this.deps.abouts?.moved(from, to).catch((e: Error) => this.deps.log?.(`${to}: its corrections didn't follow it: ${e.message}`));
        this.deps.log?.(`moved ${from} to ${to}, from the hub's page`);
        return to;
    }

    private async remove(path: string): Promise<null> {
        const f = await this.find(path);
        const bin = join(f.folder.path, BinName);
        await mkdir(bin, { recursive: true });
        if ((await lstat(bin)).isSymbolicLink()) {
            throw new ManageError('the bin there is a link to somewhere else');
        }
        const at = (this.deps.now ?? Date.now)();
        const id = `${at}-${randomBytes(4).toString('hex')}`;
        const record = join(bin, `${id}.json`);
        await mkdir(join(bin, id));
        //  written first, so nothing is in the bin that can't be put back
        await writeFile(record, JSON.stringify({ was: f.parts.join('/'), at: new Date(at).toISOString(), ...(await measure(f.file)), folder: f.isFolder }));
        try {
            await (this.deps.rename ?? rename)(f.file, join(bin, id, f.parts.at(-1)!));
        } catch (e) {
            await rm(record, { force: true });
            await rm(join(bin, id), { recursive: true, force: true });
            throw e;
        }
        this.deps.log?.(`put ${path} in the bin, from the hub's page`);
        return null;
    }

    //  |id| back where it was, its folders made again if they've gone
    private async restore(id: string): Promise<string> {
        const b = this.binned.find(b => b.id === id);
        if (!b || !IdRe.test(id)) {
            throw new ManageError('it isn’t in the bin any more');
        }
        const [first = '', ...parts] = b.path.split('/');
        const folder = this.allowed(first);
        const name = parts.pop()!;
        const held = join(folder.path, BinName, id);
        if (!(await entryAt(held, name))) {
            throw new ManageError('it isn’t in the bin any more');
        }
        let dir = folder.path;
        for (const [i, part] of parts.entries()) {
            await mkdir(join(dir, part)).catch(e => {
                if ('EEXIST' !== code(e)) {
                    throw e;
                }
            });
            const next = await folderAt(folder.path, parts.slice(0, i + 1));
            if (!next) {
                throw new ManageError(`there’s something else where its folder ${part} was`);
            }
            dir = next;
        }
        const as = await freeName(dir, name, b.folder);
        await (this.deps.rename ?? rename)(join(held, name), join(dir, as));
        await rm(`${held}.json`, { force: true });
        await rm(held, { recursive: true, force: true });
        this.deps.log?.(`put ${b.path} back from the bin, from the hub's page`);
        return [first, ...parts, as].join('/');
    }

    //  What's in every folder's bin now
    async readBins(): Promise<void> {
        const all: Binned[] = [];
        for (const f of this.deps.config.folders) {
            const bin = join(f.path, BinName);
            if (!(await lstat(bin).then(s => s.isDirectory(), () => false))) {
                continue;
            }
            for (const name of await readdir(bin).catch(() => [])) {
                const id = name.replace(/\.json$/, '');
                if (id === name || !IdRe.test(id)) {
                    continue;
                }
                try {
                    const r = JSON.parse(await readFile(join(bin, name), 'utf8')) as Record<string, unknown>;
                    if ('string' === typeof r.was && r.was && 'string' === typeof r.at) {
                        all.push({ id, path: `${f.name}/${r.was}`, at: r.at, files: Number(r.files) || 0, size: Number(r.size) || 0, folder: true === r.folder });
                    }
                } catch {
                    //  not one of ours, or damaged: its owner can still look
                }
            }
        }
        this.binned = all.sort((a, b) => b.id.localeCompare(a.id));
    }

    //  Everything in the bins gone for good: from the settings page alone
    emptyBins(): Promise<void> {
        const next = this.turn.then(async () => {
            for (const f of this.deps.config.folders) {
                const bin = join(f.path, BinName);
                if (await lstat(bin).then(s => s.isDirectory(), () => false)) {
                    await rm(bin, { recursive: true, force: true });
                }
            }
            await this.readBins();
        });
        this.turn = next.catch(() => {});
        return next;
    }
}

const isTaken = (file: string) => lstat(file).then(() => true, () => false);

async function sameFile(a: string, b: string): Promise<boolean> {
    const [x, y] = await Promise.all([lstat(a, { bigint: true }), lstat(b, { bigint: true })]);
    return x.ino === y.ino && x.dev === y.dev;
}

//  |name|, or with a number where it's taken in |dir|
async function freeName(dir: string, name: string, isFolder: boolean): Promise<string> {
    const ext = isFolder ? '' : extname(name);
    const stem = name.slice(0, name.length - ext.length);
    let free = name;
    for (let n = 2; await isTaken(join(dir, free)); n++) {
        free = `${stem} (${n})${ext}`;
    }
    return free;
}

async function measure(file: string): Promise<{ files: number; size: number }> {
    const s = await lstat(file);
    if (!s.isDirectory()) {
        return { files: 1, size: s.size };
    }
    let [files, size] = [0, 0];
    for (const e of await readdir(file, { withFileTypes: true, recursive: true })) {
        if (e.isFile()) {
            files++;
            size += await lstat(join(e.parentPath, e.name)).then(s => s.size, () => 0);
        }
    }
    return { files, size };
}
