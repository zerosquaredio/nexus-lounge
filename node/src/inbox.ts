//  Copies others shared with this node's owner, sent to it (resource_node.md
//  §5.5, browse and send): into the one folder its owner named as its inbox,
//  and nowhere else. The hub says what to fetch, with a link it made for this
//  one copy; the node fetches it from the hub over https (the hub's own name,
//  nothing else), checks its size and hash, and keeps it, beside a note of
//  where it came from (its credit). Nothing is overwritten: a name taken
//  gets a number.

import { createHash } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { extname, basename, join } from 'node:path';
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
    return base || 'file';
}

export interface InboxConfig {
    name: string;
    domain: string;
    inbox?: string;
    folders: { name: string; path: string }[];
    receiveBytes?: number;
}

export class Inbox {
    private domain: string;
    private config: InboxConfig;
    private get: Getter;
    private log: (line: string) => void;
    private name: string;

    constructor(
        config: InboxConfig,
        opts: { get?: Getter; log?: (line: string) => void } = {}
    ) {
        this.domain = config.domain;
        this.name = config.name;
        this.config = config;
        this.get = opts.get ?? httpsGet;
        this.log = opts.log ?? (() => {});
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
        const reply = await fetchListed(`https://${this.domain}/node/deliver/${d.token}?node=${encodeURIComponent(this.name)}`, new Set([this.domain]), { maxBytes: d.size + 1, timeoutMs: 120_000 }, this.get);
        if (reply.body.length !== d.size || createHash('sha256').update(reply.body).digest('hex') !== d.sha256) {
            throw new FetchError('what came is not the file offered');
        }
        const from = safeName(d.from);
        const dir = join(into, from);
        await mkdir(dir, { recursive: true });
        const name = safeName(d.name);
        const ext = extname(name);
        const stem = name.slice(0, name.length - ext.length);
        let file = join(dir, name);
        for (let n = 2; await exists(file); n++) {
            file = join(dir, `${stem} (${n})${ext}`);
        }
        await writeFile(file, reply.body, { flag: 'wx' });
        //  where it came from, beside it (not listed as audio, a model...)
        const note = [`${basename(file)}`, `from the node ${d.from}${d.owner ? `, owned by ${d.owner}` : ''}`, ...(d.path ? [`where it was ${d.path}`] : []), `received ${new Date().toISOString()}`, `sha256 ${d.sha256}`].join('\n');
        await writeFile(`${file}.from.txt`, note + '\n', { flag: 'w' });
        this.log(`inbox: kept ${basename(file)} from ${d.from} (${d.size} bytes)`);
        return file;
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
