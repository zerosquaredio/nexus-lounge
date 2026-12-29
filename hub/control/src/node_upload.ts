//  Files someone puts on their own node from its page (/node, hub plan
//  H55), from whatever device they're signed in on. A node takes no
//  connections from outside, so a file goes by way of the hub: the browser
//  sends it here, and the node fetches it by a link made for that one file
//  (NodeFiles.upload), checks it and keeps it. The hub holds it in memory
//  meanwhile, writes it nowhere, and so takes only a few at once.
//
//  Whether a folder takes files is its owner's choice, made on the node
//  itself; the node checks everything again, and never replaces a file.

import type { IncomingMessage } from 'node:http';
import type { HubConfig } from './config.ts';
import type { NodeFiles } from './node_files.ts';
import { pageScript } from './page_script.ts';
import type { Registry } from './registry.ts';
import { readRaw } from './site_http.ts';

export const NodeUploadPath = '/node/upload';
export const NodeUploadScriptPath = '/node/upload.js';
export const NodeUploadScript = pageScript(['node_upload.js'], {});

const MB = 1024 * 1024;
//  the most taken at once: one from each person, and of all
export const MaxAtOnce = 3;

export interface NodeUploadsDeps {
    config: Pick<HubConfig, 'nodes'>;
    registry: Registry;
    files: NodeFiles;
    log?: (line: string) => void;
    now?: () => number;
}

interface Said {
    status: number;
    body: { kept: string } | { error: string };
}

export class NodeUploads {
    private deps: NodeUploadsDeps;
    //  whose are under way
    private busy = new Set<string>();
    //  what each has sent today, in bytes
    private day = '';
    private sent = new Map<string, number>();

    constructor(deps: NodeUploadsDeps) {
        this.deps = deps;
    }

    //  The folders of |did|'s own node, connected now, that take files from
    //  here; null where they have none, or the hub passes none on
    folders(did: string): readonly string[] | null {
        const { config, registry, files } = this.deps;
        const node = registry.leavesOf(did).find(l => 'node' === l.kind && l.sysopDid === did);
        return config.nodes.enabled && config.nodes.uploadMB && node?.connected && 'active' === node.state ? files.takesUploads(node.name) : null;
    }

    //  Whether |did| has a node that would take files, but isn't connected now
    away(did: string): boolean {
        const { config, registry } = this.deps;
        const node = registry.leavesOf(did).find(l => 'node' === l.kind && l.sysopDid === did);
        return !!(config.nodes.enabled && config.nodes.uploadMB && node && 'active' === node.state && !node.connected);
    }

    //  |req|'s body, a file |did| puts in their own node's folder ?in, as
    //  ?name; with ?last, the node's list read again after it
    async take(req: IncomingMessage, did: string, query: URLSearchParams): Promise<Said> {
        const size = Number(req.headers['content-length'] ?? NaN);
        return this.keep(did, { into: query.get('in') ?? '', name: query.get('name') ?? '', size, last: query.has('last') }, max => readRaw(req, max));
    }

    //  A file of |size| bytes, which |bytes| gives, put in |did|'s own node's
    //  folder |into| as |name|
    async keep(did: string, file: { into: string; name: string; size: number; last: boolean }, bytes: (max: number) => Promise<Buffer>): Promise<Said> {
        const { config, registry, files } = this.deps;
        const { into, name, size } = file;
        const no = (status: number, error: string): Said => ({ status, body: { error } });
        const max = config.nodes.uploadMB * MB;
        if (!config.nodes.enabled || !max) {
            return no(404, "This hub doesn't take files for nodes.");
        }
        const node = registry.leavesOf(did).find(l => 'node' === l.kind && l.sysopDid === did);
        if (!node || 'active' !== node.state) {
            return no(403, 'You have no node here.');
        }
        if (!node.connected) {
            return no(409, "Your node isn't connected.");
        }
        if (!name || name.length > 200 || into.length > 512) {
            return no(400, 'Say what the file is called, and which folder it goes in.');
        }
        if (!files.takesUploads(node.name).includes(into.split('/')[0]!)) {
            return no(403, "Your node doesn't take files into that folder: its own settings page says which do.");
        }
        if (!Number.isSafeInteger(size) || size > max) {
            return no(413, `That file is larger than ${config.nodes.uploadMB} MB, the most the hub passes on.`);
        }
        const today = new Date((this.deps.now ?? Date.now)()).toISOString().slice(0, 10);
        if (today !== this.day) {
            this.day = today;
            this.sent.clear();
        }
        if ((this.sent.get(did) ?? 0) + size > config.nodes.uploadDayMB * MB) {
            return no(429, "That's all the hub passes on for one person in a day. Try again tomorrow, or copy the files on the computer itself.");
        }
        if (this.busy.has(did) || this.busy.size >= MaxAtOnce) {
            return no(503, 'The hub is busy with other files: try again in a minute.');
        }
        this.busy.add(did);
        try {
            this.sent.set(did, (this.sent.get(did) ?? 0) + size);
            let body: Buffer;
            try {
                body = await bytes(max);
            } catch (e) {
                return no(413, (e as Error).message);
            }
            const said = await files.upload(node, into, name, body);
            if ('why' in said) {
                return no(422, `Your node didn't keep it: ${said.why}.`);
            }
            this.deps.log?.(`node upload: ${node.name} kept a ${body.length}-byte file from its owner`);
            if (file.last) {
                await files.readList(node);
            }
            return { status: 200, body: said };
        } finally {
            this.busy.delete(did);
        }
    }
}
