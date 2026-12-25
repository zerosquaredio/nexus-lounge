//  Copies others shared with this node's owner, sent to it (resource_node.md
//  §5.5, browse and send): into the one folder its owner named as its inbox,
//  and nowhere else. The hub says what to fetch, with a link it made for this
//  one copy; the node fetches it from the hub over https (the hub's own name,
//  nothing else), checks its size and hash, and keeps it, beside a note of
//  where it came from (its credit). Nothing is overwritten: a name taken
//  gets a number.
//
//  Files its owner puts on it from the hub's page come the same way (put,
//  node 1.7), into a folder marked for it ("uploads"), and nowhere else.

import { createHash } from 'node:crypto';
import { lstat, mkdir, stat, statfs, writeFile } from 'node:fs/promises';
import { extname, basename, join } from 'node:path';
import type { Folder } from './config.ts';
import { hashFile, isKnownKind, MaxDepth } from './files.ts';
import { FetchError, fetchListed, httpsGet, type Getter } from './net.ts';

export const DefaultReceiveBytes = 64 * 1024 * 1024;
const TokenRe = /^[A-Za-z0-9_-]{20,100}$/;
const Sha256Re = /^[0-9a-f]{64}$/;

export interface Delivery {
    token: string;
    sha256: string;
    size: number;
    //  its name where it came from, the node it came from, that node's
    //  owner, and its path there
    name: string;
    from: string;
    owner?: string;
    path?: string;
}

//  A name safe to keep: no folders, no leading dot, plain characters
export function safeName(name: string): string {
    const base = basename(name.replace(/\\/g, '/'))
        .replace(/[^\p{L}\p{N} ._()-]/gu, '_')
        .replace(/^\.+/, '')
        .trim()
        .slice(0, 120);
    const plain = base.replace(/[. ]+$/, '');
    return Devices.test(plain) ? `_${plain}` : plain || 'file';
}

export interface InboxConfig {
    name: string;
    domain: string;
    //  whose it is
    owner: string;
    inbox?: string;
    folders: Folder[];
    receiveBytes?: number;
}

//  Kept free on the disk, whatever's put here
export const KeepFreeBytes = 2 * 1024 ** 3;
//  names Windows keeps for devices, whatever comes after the dot
const Devices = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

export class Inbox {
    private domain: string;
    private config: InboxConfig;
    private get: Getter;
    private log: (line: string) => void;
    //  what's free where a folder is, in bytes
    private disk: (dir: string) => Promise<number>;
    private name: string;

    constructor(
        config: InboxConfig,
        opts: { get?: Getter; log?: (line: string) => void; disk?: (dir: string) => Promise<number> } = {}
    ) {
        this.domain = config.domain;
        this.name = config.name;
        this.config = config;
        this.get = opts.get ?? httpsGet;
        this.log = opts.log ?? (() => {});
        this.disk = opts.disk ?? (dir => statfs(dir).then(s => s.bavail * s.bsize));
    }

    //  (as the config says now: the settings page may change them)
    private get folder(): string | null {
        const { inbox, folders } = this.config;
        return inbox ? (folders.find(f => f.name === inbox)?.path ?? null) : null;
    }

    private get maxBytes(): number {
        return this.config.receiveBytes ?? DefaultReceiveBytes;
    }

    get open(): boolean {
        return null !== this.folder;
    }

    //  Why |d| can't be taken, or null
    refuse(d: Delivery): string | null {
        if (!this.folder) {
            return 'this node has no inbox: its owner names one of its folders as "inbox"';
        }
        return this.wrong(d);
    }

    //  Why |d| can't be fetched, wherever it's to go, or null
    private wrong(d: Delivery): string | null {
        if (!TokenRe.test(d.token) || !Sha256Re.test(d.sha256)) {
            return 'not a delivery';
        }
        if (!Number.isSafeInteger(d.size) || d.size < 0 || d.size > this.maxBytes) {
            return `larger than this node takes (${Math.round(this.maxBytes / 1024 / 1024)} MB)`;
        }
        return null;
    }

    //  Fetch |d| from the hub, saying which node asks (the hub gives a copy
    //  only to the one it was sent to), and keep it; the path it's kept at
    async receive(d: Delivery): Promise<string> {
        const why = this.refuse(d);
        if (why) {
            throw new FetchError(why);
        }
        const into = this.folder!;
        const body = await this.fetch(d);
        const from = safeName(d.from);
        const dir = join(into, from);
        await mkdir(dir, { recursive: true });
        const file = await this.freeName(dir, safeName(d.name));
        await this.write(file, body);
        //  where it came from, beside it (not listed as audio, a model...)
        const note = [`${basename(file)}`, `from the node ${d.from}${d.owner ? `, owned by ${d.owner}` : ''}`, ...(d.path ? [`where it was ${d.path}`] : []), `received ${new Date().toISOString()}`, `sha256 ${d.sha256}`].join('\n');
        await writeFile(`${file}.from.txt`, note + '\n', { flag: 'w' });
        this.log(`inbox: kept ${basename(file)} from ${d.from} (${d.size} bytes)`);
        return file;
    }

    //  |d|, which its owner put on the hub's page, kept in |into| (a folder
    //  marked for it, or one inside it: "art/sketches"); its path as listed.
    //  The same file there already isn't kept twice
    async put(d: Delivery, into: string): Promise<string> {
        const why = this.wrong(d);
        if (why) {
            throw new FetchError(why);
        }
        //  (the hub says whose session it was: checked here too)
        if (d.owner !== this.config.owner) {
            throw new FetchError('only its owner puts files on this node');
        }
        //  only kinds that are looked at or listened to: nothing that runs,
        //  no shortcuts, no archives
        const name = safeName(d.name);
        if (!isKnownKind(name)) {
            throw new FetchError('not a kind of file this node takes: pictures, text, ANSI art, models (.glb, .vrm), Ogg sound and voices');
        }
        const dir = await this.placeFor(into);
        const disk = await this.disk(dir);
        if (disk - d.size < KeepFreeBytes) {
            throw new FetchError('the disk that folder is on is nearly full');
        }
        const body = await this.fetch(d);
        const there = join(dir, name);
        const same = await stat(there).then(s => s.isFile() && s.size === d.size, () => false);
        if (same && (await hashFile(there)) === d.sha256) {
            return `${into}/${name}`;
        }
        const file = await this.freeName(dir, name);
        await this.write(file, body);
        this.log(`put here by its owner: ${into}/${basename(file)} (${d.size} bytes)`);
        return `${into}/${basename(file)}`;
    }

    //  Where |into| is on this computer: a folder that's there already, with
    //  no link on the way to it
    private async placeFor(into: string): Promise<string> {
        const [first, ...inside] = into.split('/');
        const folder = this.config.folders.find(f => f.name === first && f.uploads);
        if (!folder) {
            throw new FetchError('that folder takes no files from the hub: its owner marks those that do on the node\'s settings page');
        }
        if (inside.length > MaxDepth || inside.some(p => !p || p.startsWith('.') || /[\\/:\0]/.test(p))) {
            throw new FetchError('not a folder on this node');
        }
        let at = folder.path;
        for (const part of ['', ...inside]) {
            at = part ? join(at, part) : at;
            if (!(await lstat(at).then(s => s.isDirectory() && !s.isSymbolicLink(), () => false))) {
                throw new FetchError('that folder isn\'t there any more');
            }
        }
        return at;
    }

    //  |d|'s bytes from the hub, checked
    private async fetch(d: Delivery): Promise<Buffer> {
        const { body } = await fetchListed(`https://${this.domain}/node/deliver/${d.token}?node=${encodeURIComponent(this.name)}`, new Set([this.domain]), { maxBytes: d.size + 1, timeoutMs: 120_000 }, this.get);
        if (body.length !== d.size || createHash('sha256').update(body).digest('hex') !== d.sha256) {
            throw new FetchError('what came is not the file offered');
        }
        return body;
    }

    private async freeName(dir: string, name: string): Promise<string> {
        const ext = extname(name);
        const stem = name.slice(0, name.length - ext.length);
        let file = join(dir, name);
        for (let n = 2; await exists(file); n++) {
            file = join(dir, `${stem} (${n})${ext}`);
        }
        return file;
    }

    //  A new file, marked on Windows as come from the internet, as a browser
    //  marks a download, so Windows is careful with it
    private async write(file: string, body: Buffer): Promise<void> {
        await writeFile(file, body, { flag: 'wx' });
        if ('win32' === process.platform) {
            await writeFile(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
        }
    }
}

async function exists(file: string): Promise<boolean> {
    try {
        await stat(file);
        return true;
    } catch {
        return false;
    }
}
