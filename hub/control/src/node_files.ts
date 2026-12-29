//  Resource nodes' files on the hub (build_resource_nodes.md, decisions 5
//  to 8): each node's list, read through its tunnel while it's connected
//  and always kept; the files themselves fetched by hash when first opened
//  (small ones ahead of time), checked, and kept in a cache with a limit
//  for the whole hub, the least recently used leaving first; served to
//  those each file is for, who in this step are its node's owner alone.

import { fileAbout, fileTag, fileWords, saidOfFile, type FileAbout, type FileSaid } from './node_about.ts';
import type { NodeLines } from './node_lines.ts';
import { throughTunnel } from './tunnel_fetch.ts';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnsi } from './ansi.ts';
import { MaxImageSide } from './assets.ts';
import type { HubConfig } from './config.ts';
import { budgetForLevel } from './gltf.ts';
import { checkHere, type ModelCheck } from './model_check.ts';
import { pictureSize, webpSize } from './pictures.ts';
import type { Bbs, Registry } from './registry.ts';
import { isDid, LeafFilePath, NodePath } from './rules.ts';
import { negotiate, offered, versionText } from './protocols.ts';
import { Sha256Re } from './input.ts';
import { MaxSitesBytes, sitesOf, type NodeSite } from './node_sites.ts';
import { accountsOf, MaxAccountsBytes, type NodeAccount } from './node_accounts.ts';
import { NotBlocked, NotHeld } from './node_holds.ts';
import { mayShareFiles } from './stations.ts';
import { DefaultLimits, limitsQuery, nodeLimits, sizeName, type NodeLimitForm, type NodeLimits } from './node_limits.ts';
import { checkVoiceFile, VoiceFileBytes, VoiceMediaType, voiceFileTitle, type VoiceFileOffer } from './voice_files.ts';

//  the kinds of file a node lists, as its limits name them
export type NodeForm = NodeLimitForm;

//  What each listed media type opens as; the most each form may be is the
//  admin's to set (node_limits.ts)
export const Forms: Readonly<Record<string, { form: NodeForm }>> = {
    'image/png': { form: 'image' },
    'image/jpeg': { form: 'image' },
    'image/webp': { form: 'image' },
    'text/plain': { form: 'text' },
    'text/x-ansi': { form: 'ansi' },
    'model/gltf-binary': { form: 'model' },
    'audio/ogg': { form: 'audio' },
    //  a Kokoro voice (voice_files.ts), .kokoro on a node
    [VoiceMediaType]: { form: 'voice' },
};

//  How each form is served
const ServedAs: Readonly<Record<NodeForm, string>> = {
    image: '',
    text: 'text/plain; charset=utf-8',
    ansi: 'text/plain; charset=ibm437',
    model: 'model/gltf-binary',
    audio: 'audio/ogg',
    voice: 'application/octet-stream',
};

//  Files this small are fetched when the list is read, not when opened
export const AheadBytes = 256 * 1024;
//  How often a connected node's list is read again
export const ListEveryMs = 3 * 60 * 1000;
//  A node that says its list changed (watchFiles, node 1.6) has it read
//  again at once, but never sooner than this after its last reading: a
//  node changing all the time is read at most so often
export const ListGapMs = 10_000;
//  and, asked for by its owner, this
export const ReadOwnGapMs = 2_000;
//  The most a node's list may be, in bytes
export const MaxListBytes = 8 * 1024 * 1024;
const FetchMs = 15_000;

export interface NodeFile {
    node: string;
    path: string;
    sha256: string;
    size: number;
    type: string;
    //  what it opens as; null for a type the hub can't open
    form: NodeForm | null;
    cached: boolean;
    //  why it can't be opened, if it can't
    problem: string | null;
    //  what its node says it is, if it says (1.8)
    about?: FileAbout | null;
}

//  A model on a node, for a gallery: where it is, whose, and its picture's
//  hash where it has one
export interface NodeModel extends FileSaid {
    node: string;
    owner: string;
    path: string;
    sha256: string;
    size: number;
    picture: string | null;
}

//  A file someone else's node shares, for whom it's shared with
export interface SharedFile extends FileSaid {
    node: string;
    owner: string;
    path: string;
    sha256: string;
    size: number;
    form: NodeForm;
}

//  what's said of a file, from its row
const rowSaid = (about: string | null): FileSaid => saidOfFile(about ? (JSON.parse(about) as FileAbout) : null);

//  What a node lets its owner do with its files from the hub's page (1.10)
export interface NodeKeeping {
    //  the folders where they may move, rename and delete
    manages: string[];
    //  those others may see
    shared: string[];
    //  folders with nothing listed in them
    empty: string[];
    //  whether it takes tags for many files at once (1.11)
    tagsMany?: boolean;
    //  whether it keeps descriptions of files, and what it says of its
    //  folders, by path (1.12)
    describes?: boolean;
    //  whether it keeps where a file is from and what was changed (1.13)
    credits?: boolean;
    folderWords?: ReadonlyMap<string, string>;
    bin: { id: string; path: string; at: string; files: number; size: number; folder: boolean }[];
}

const NoKeeping: NodeKeeping = { manages: [], shared: [], empty: [], bin: [] };
const FolderRe = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/;
const strings = (v: unknown, most: number, ok: (s: string) => boolean): string[] => (Array.isArray(v) ? v.filter((s): s is string => 'string' === typeof s && ok(s)).slice(0, most) : []);
const okPath = (p: string) => !!p && p.length <= 1024 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(p);
const amount = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);

//  One thing arranged: where it is now, and whether its picture went with it
export interface Arranged {
    path: string;
    now: string | null;
    picture: boolean;
}

//  What a node says of the things it was asked to do
const saidOf = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []).filter((x): x is Record<string, unknown> & { path: string } => !!x && 'string' === typeof x.path);
const failedIn = (r: Record<string, unknown>) => saidOf(r.failed).map(f => ({ path: f.path, why: String(f.why ?? 'your node gave no reason').slice(0, 300) }));
const whyNot = (r: Record<string, unknown>) => ('string' === typeof r.why ? r.why.slice(0, 300) : 'your node gave no reason');

//  The picture beside a model, of |images|: the same name in the same folder
export function picturesBeside<T extends { node: string; path: string }>(images: readonly T[]): (model: { node: string; path: string }) => T | undefined {
    const stem = (f: { node: string; path: string }) => `${f.node}/${f.path.replace(/\.[^./]*$/, '').toLowerCase()}`;
    const pictures = new Map(images.map(i => [stem(i), i]));
    return model => pictures.get(stem(model));
}

function keepingOf(raw: Record<string, unknown>): NodeKeeping {
    return {
        manages: strings(raw.manages, 20, s => FolderRe.test(s)),
        shared: strings(raw.shared, 20, s => FolderRe.test(s)),
        empty: strings(raw.empty, 500, okPath),
        tagsMany: true === raw.tagsMany,
        describes: true === raw.describes,
        credits: true === raw.credits,
        folderWords: new Map(
            (Array.isArray(raw.folders) ? raw.folders.slice(0, 500) : []).flatMap(f => {
                const { path, description } = (f ?? {}) as Record<string, unknown>;
                const words = fileWords(description);
                return 'string' === typeof path && okPath(path) && words ? [[path, words] as const] : [];
            })
        ),
        bin: (Array.isArray(raw.bin) ? raw.bin.slice(0, 100) : []).flatMap(b => {
            const { id, path, at, files, size, folder } = (b ?? {}) as Record<string, unknown>;
            return 'string' === typeof id && /^[0-9a-f-]{1,40}$/.test(id) && 'string' === typeof path && okPath(path) && 'string' === typeof at && !Number.isNaN(Date.parse(at))
                ? [{ id, path, at: new Date(at).toISOString(), files: amount(files), size: amount(size), folder: true === folder }]
                : [];
        }),
    };
}

export interface NodeFilesDeps {
    config: Pick<HubConfig, 'nodes' | 'domain' | 'tunnel'>;
    registry: Registry;
    dir: string;
    log?: (line: string) => void;
    now?: () => Date;
    //  the model checker (model_check.ts); on this thread, if none
    check?: ModelCheck;
    //  nodes connected by themselves (node_lines.ts), asked over their own
    //  lines rather than the tunnel
    lines?: NodeLines | null;
    //  a node's path, through its tunnel (tests stand one in)
    fetch?: (node: string, path: string, maxBytes: number, heldMs?: number) => Promise<Buffer>;
}

export class NodeFiles {
    deps: NodeFilesDeps;
    private fetching = new Map<string, Promise<Buffer | null>>();
    private listing = new Set<string>();
    //  a reading put off to its node's ListGapMs, one at most for each node
    private listSoon = new Map<string, ReturnType<typeof setTimeout>>();
    //  Copies on their way to someone's node (resource_node.md §5.5): each
    //  link made for one copy to one node, for a little while, then gone
    private deliveries = new Map<string, { node: string; sha256: string; to: string; until: number; body?: Buffer }>();
    //  the folders each node takes its owner's files into, as its list last
    //  said (its owner's to choose, on the node): none until it has said
    private uploads = new Map<string, string[]>();
    //  when each node's owner last asked for its list to be read (readOwn)
    private askedAt = new Map<string, number>();
    //  the tags its owner hid everywhere (1.9); null from a node that takes no
    //  corrections
    private hidden = new Map<string, string[] | null>();
    private kept = new Map<string, NodeKeeping>();
    //  how something went, for the next page of whoever asked for it
    private notes = new Map<string, { ok: boolean; text: string }>();
    static readonly DeliverMs = 10 * 60_000;
    //  how long a node may take to fetch and keep a file from its owner
    static readonly UploadMs = 4 * 60_000;

    constructor(deps: NodeFilesDeps) {
        this.deps = deps;
        mkdirSync(deps.dir, { recursive: true });
    }

    private get db() {
        return this.deps.registry.db;
    }

    private stamp(): string {
        return (this.deps.now ?? (() => new Date()))().toISOString();
    }

    private log(line: string): void {
        this.deps.log?.(`node files: ${line}`);
    }

    //  The most of each form the hub opens, as the admin set them
    limits(): NodeLimits {
        return nodeLimits(this.deps.registry);
    }

    //  A node's old path by its name in the node and leaf protocols
    //  (build_versioned_interfaces.md step 4)
    static xrpcOf(path: string): string | null {
        const q = path.indexOf('?');
        const [p, query] = q < 0 ? [path, ''] : [path.slice(0, q), path.slice(q + 1)];
        const names: Record<string, string> = {
            [`${NodePath}files.json`]: 'nexus.cyberspace.node.listFiles',
            [`${NodePath}sites.json`]: 'nexus.cyberspace.node.listSites',
            [`${NodePath}accounts.json`]: 'nexus.cyberspace.node.listAccounts',
            [`${NodePath}screens.json`]: 'nexus.cyberspace.node.watchScreens',
            [`${NodePath}changes.json`]: 'nexus.cyberspace.node.watchFiles',
            [`${NodePath}receive`]: 'nexus.cyberspace.node.receiveFile',
            [`${NodePath}describeFile`]: 'nexus.cyberspace.node.describeFile',
            [`${NodePath}hideTag`]: 'nexus.cyberspace.node.hideTag',
            [`${NodePath}arrangeFiles`]: 'nexus.cyberspace.node.arrangeFiles',
            [`${NodePath}tagFiles`]: 'nexus.cyberspace.node.tagFiles',
        };
        if (names[p]) {
            return `/xrpc/${names[p]}${query ? `?${query}` : ''}`;
        }
        const file = /^\/_node\/files\/([0-9a-f]{64})$/.exec(p);
        return file ? `${LeafFilePath}?sha256=${file[1]}` : null;
    }

    //  by its name in the node and leaf protocols (the old paths went in
    //  step 5 of build_versioned_interfaces.md)
    //  (|heldMs|: how long the node was asked to hold the question)
    private fetchVia(node: string, path: string, max: number, heldMs = 0): Promise<Buffer> {
        return this.fetchOne(node, NodeFiles.xrpcOf(path) ?? path, max, heldMs);
    }

    private fetchOne(node: string, path: string, max: number, heldMs: number): Promise<Buffer> {
        //  the version of the node protocol the node answered with, kept
        //  for the admin's Versions page ("0.0" when it named none)
        const spoke = (header: string | string[] | undefined): string | null => {
            const v = offered(header, 'node');
            this.deps.registry.spoke(node, 'node', v.length ? versionText(v[0]!) : '0.0');
            //  none, or one the hub doesn't speak: its reads fail, the owner
            //  told why in the node's panel (decision 7)
            return null === negotiate('node', v)
                ? v.length
                    ? `it speaks node ${v.map(versionText).join(', ')}, which this hub doesn't: it needs an update (see /protocol)`
                    : "it doesn't say which version of the node protocol it speaks: it needs an update (see /protocol)"
                : null;
        };
        if (this.deps.lines?.has(node)) {
            return this.deps.lines.fetch(node, path, max, FetchMs + heldMs, spoke);
        }
        return (this.deps.fetch ?? fetchThroughNode(this.deps.config, spoke))(node, path, max, heldMs);
    }

    //  ---- lists ----

    //  Read again the lists of connected, active nodes not read lately
    async refresh(): Promise<void> {
        const due = new Date(Date.parse(this.stamp()) - ListEveryMs).toISOString();
        for (const node of this.deps.registry.leaves('node')) {
            if ('active' !== node.state || !node.connected || this.listing.has(node.name)) {
                continue;
            }
            const last = this.db.prepare('SELECT listed_at FROM node_list WHERE node = ?').get(node.name) as
                { listed_at: string | null } | undefined;
            if (last?.listed_at && last.listed_at > due && this.uploads.has(node.name)) {
                continue;
            }
            await this.readList(node);
        }
        //  no copy is kept of what the admin blocked
        this.db.exec('DELETE FROM node_cache WHERE sha256 IN (SELECT sha256 FROM asset_block)');
        this.prune();
    }

    //  |did|'s own nodes' lists read again now, for them; each no sooner than
    //  ReadOwnGapMs after the last time they asked
    async readOwn(did: string): Promise<void> {
        const now = (this.deps.now ?? (() => new Date()))().getTime();
        const due = this.deps.registry.leavesOf(did).filter(n => 'node' === n.kind && n.sysopDid === did && 'active' === n.state && n.connected && now - (this.askedAt.get(n.name) ?? 0) >= ReadOwnGapMs);
        due.forEach(n => this.askedAt.set(n.name, now));
        await Promise.all(due.map(n => this.readList(n)));
    }

    //  Read |node|'s list now; returns why not, if it couldn't
    async readList(node: Bbs): Promise<string | null> {
        this.listing.add(node.name);
        try {
            let body: Buffer;
            try {
                //  telling it the limits, so it fetches nothing larger from
                //  its owner's accounts
                body = await this.fetchVia(node.name, `${NodePath}files.json?max=${limitsQuery(this.limits())}`, MaxListBytes);
            } catch (e) {
                return this.listProblem(node.name, `couldn't read its list: ${(e as Error).message}`);
            }
            let parsed: unknown;
            try {
                parsed = JSON.parse(body.toString('utf8'));
            } catch {
                return this.listProblem(node.name, "its list isn't JSON");
            }
            const files = (parsed as { files?: unknown })?.files;
            if (!Array.isArray(files)) {
                return this.listProblem(node.name, 'its list has no files');
            }
            const takes = (parsed as { uploads?: unknown }).uploads;
            this.uploads.set(node.name, Array.isArray(takes) ? takes.filter((f): f is string => 'string' === typeof f && /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(f)).slice(0, 20) : []);
            const hidden = (parsed as { hidden?: unknown }).hidden;
            this.hidden.set(node.name, Array.isArray(hidden) ? hidden.slice(0, 200).map(fileTag).filter(Boolean) : null);
            this.kept.set(node.name, keepingOf(parsed as Record<string, unknown>));
            const max = this.deps.config.nodes.maxListed;
            const rows: { path: string; sha256: string; size: number; type: string; for: string[]; about: FileAbout | null }[] = [];
            const seen = new Set<string>();
            let elsewhere = 0;
            for (const raw of files.slice(0, max)) {
                const f = (raw ?? {}) as Record<string, unknown>;
                const path = 'string' === typeof f.path ? f.path : '';
                const type = 'string' === typeof f.type ? f.type : '';
                //  for its owner, and where the hub lets this node share
                //  (nodes.share), whoever its rules name: people by DID, or
                //  anyone signed in (resource_node.md §4)
                const sharing = mayShareFiles(this.deps.config, node.name);
                const forDids = Array.isArray(f.for)
                    ? [
                          ...new Set(
                              f.for.filter(
                                  (d): d is string =>
                                      'string' === typeof d && (d === node.sysopDid || (sharing && ('anyone' === d || isDid(d))))
                              )
                          ),
                      ]
                    : [];
                if (
                    !path ||
                    path.length > 512 ||
                    /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path) ||
                    seen.has(path) ||
                    'string' !== typeof f.sha256 ||
                    !Sha256Re.test(f.sha256) ||
                    !Number.isSafeInteger(f.size) ||
                    (f.size as number) < 0 ||
                    !type ||
                    type.length > 100
                ) {
                    continue;
                }
                if (!forDids.length) {
                    //  most often its node.json names another account
                    elsewhere++;
                    continue;
                }
                seen.add(path);
                if (!forDids.includes(node.sysopDid)) {
                    elsewhere++;
                    continue;
                }
                rows.push({ path, sha256: f.sha256, size: f.size as number, type, for: forDids.slice(0, 101), about: fileAbout(f.about) });
            }
            this.db.exec('BEGIN');
            try {
                this.db.prepare('DELETE FROM node_file WHERE node = ?').run(node.name);
                const add = this.db.prepare(
                    'INSERT INTO node_file (node, path, sha256, size, type, for_dids, about) VALUES (?, ?, ?, ?, ?, ?, ?)'
                );
                for (const r of rows) {
                    add.run(node.name, r.path, r.sha256, r.size, r.type, JSON.stringify(r.for), r.about ? JSON.stringify(r.about) : null);
                }
                //  what it no longer lists leaves the cache
                this.db
                    .prepare(
                        'DELETE FROM node_cache WHERE node = ? AND sha256 NOT IN (SELECT sha256 FROM node_file WHERE node = ?)'
                    )
                    .run(node.name, node.name);
                this.db
                    .prepare(
                        'DELETE FROM node_refused WHERE node = ? AND sha256 NOT IN (SELECT sha256 FROM node_file WHERE node = ?)'
                    )
                    .run(node.name, node.name);
                this.db
                    .prepare(
                        'INSERT INTO node_list (node, listed_at, problem) VALUES (?, ?, ?) ' +
                            'ON CONFLICT (node) DO UPDATE SET listed_at = excluded.listed_at, problem = excluded.problem'
                    )
                    .run(
                        node.name,
                        this.stamp(),
                        [
                            ...(elsewhere
                                ? [
                                      `${elsewhere} file${1 === elsewhere ? ' was' : 's were'} listed for someone other than its owner, and left out: "owner" in its node.json should be ${node.sysopDid}`,
                                  ]
                                : []),
                            ...(files.length > max ? [`it lists more than the ${max} files this hub keeps`] : []),
                        ].join('; ') || null
                    );
                this.db.exec('COMMIT');
            } catch (e) {
                this.db.exec('ROLLBACK');
                throw e;
            }
            //  its sites (step 2a), with its files; a node without any, or
            //  one from before sites, answers nothing to keep
            await this.readSites(node);
            //  and its owner's accounts (step 2b), likewise
            await this.readAccounts(node);
            //  small files ahead of time, so the panel has them
            for (const f of this.files(node.name).filter(f => f.form && !f.cached && !f.problem && f.size <= AheadBytes)) {
                if (!node.connected) {
                    break;
                }
                await this.take(node.name, f.sha256, f.type, f.size);
            }
            return null;
        } finally {
            this.listing.delete(node.name);
        }
    }

    private listProblem(node: string, problem: string): string {
        this.db
            .prepare(
                'INSERT INTO node_list (node, listed_at, problem) VALUES (?, NULL, ?) ' +
                    'ON CONFLICT (node) DO UPDATE SET problem = excluded.problem'
            )
            .run(node, problem);
        this.log(`${node}: ${problem}`);
        return problem;
    }

    //  Read |node|'s sites, keeping the last read if it can't be now
    private async readSites(node: Bbs): Promise<void> {
        let sites: NodeSite[];
        try {
            const body = await this.fetchVia(node.name, `${NodePath}sites.json`, MaxSitesBytes);
            sites = sitesOf(JSON.parse(body.toString('utf8')));
        } catch {
            return;
        }
        this.db.prepare('UPDATE node_list SET sites = ? WHERE node = ?').run(JSON.stringify(sites), node.name);
    }

    //  Read |node|'s accounts, keeping the last read if it can't be now
    private async readAccounts(node: Bbs): Promise<void> {
        let accounts: NodeAccount[];
        try {
            const body = await this.fetchVia(node.name, `${NodePath}accounts.json`, MaxAccountsBytes);
            accounts = accountsOf(JSON.parse(body.toString('utf8')));
        } catch {
            return;
        }
        this.db.prepare('UPDATE node_list SET accounts = ? WHERE node = ?').run(JSON.stringify(accounts), node.name);
    }

    //  Its screens' programs' values, once newer than |since| (node 1.2),
    //  the node holding the question at most 10 s
    //  (|watched|: the screens someone is in a room with, which alone run;
    //  null says nothing, and all run)
    async watchScreens(node: string, since: number, watched: string[] | null = null, wait = 10_000): Promise<unknown> {
        const named = null === watched ? '' : `&watched=${encodeURIComponent(watched.join(','))}`;
        const body = await this.fetchVia(node, `${NodePath}screens.json?since=${since}&wait=${wait}${named}`, 256 * 1024, wait);
        return JSON.parse(body.toString('utf8'));
    }

    //  Whether |node|'s list changed since |since| (its seq; -1 for now),
    //  the node holding the question up to |wait| ms (watchFiles, 1.6)
    async watchFiles(node: string, since: number, wait = 25_000): Promise<unknown> {
        const body = await this.fetchVia(node, `${NodePath}changes.json?since=${since}&wait=${wait}`, 4096, wait);
        return JSON.parse(body.toString('utf8'));
    }

    //  |node| said its list changed: read again now, or, if it was read
    //  within ListGapMs, once that's up (a burst of sayings, one reading)
    listChanged(name: string): void {
        if (this.listSoon.has(name)) {
            return;
        }
        const last = this.db.prepare('SELECT listed_at FROM node_list WHERE node = ?').get(name) as { listed_at: string | null } | undefined;
        const since = last?.listed_at ? Date.parse(this.stamp()) - Date.parse(last.listed_at) : Infinity;
        const later = (ms: number) => this.listSoon.set(name, setTimeout(read, ms).unref());
        const read = () => {
            this.listSoon.delete(name);
            const node = this.deps.registry.leaves('node').find(n => n.name === name);
            if (!node || 'active' !== node.state || !node.connected) {
                return;
            }
            //  one being read now: read again after it, as it may predate the change
            if (this.listing.has(name)) {
                later(1000);
                return;
            }
            void this.readList(node).catch(e => this.log(`${name}: couldn't read its list: ${(e as Error).message}`));
        };
        later(Math.max(0, ListGapMs - since));
    }

    //  What nodes not |did|'s own share with them (resource_node.md §4):
    //  each file they may open, of |owner|'s nodes where given
    sharedWith(did: string, owner?: string): SharedFile[] {
        const rows = this.db
            .prepare(
                `SELECT f.node, b.sysop_did AS owner, f.path, f.sha256, f.size, f.type, f.about FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE b.kind = 'node' AND b.state = 'active' AND b.sysop_did != ? AND (? IS NULL OR b.sysop_did = ?)
                   AND ${NotBlocked} AND EXISTS (SELECT 1 FROM json_each(f.for_dids) WHERE (value = ? OR value = 'anyone') AND (value = b.sysop_did OR ${NotHeld}))
                 ORDER BY f.node, f.path LIMIT 500`
            )
            .all(did, owner ?? null, owner ?? null, did) as { node: string; owner: string; path: string; sha256: string; size: number; type: string; about: string | null }[];
        return rows.flatMap(r => (Forms[r.type] ? [{ node: r.node, owner: r.owner, path: r.path, sha256: r.sha256, size: r.size, form: Forms[r.type]!.form, ...rowSaid(r.about) }] : []));
    }

    //  The models |did| may open on nodes, their own nodes' first and then
    //  those others share with them, each no larger than the hub opens and
    //  with the picture beside it where there's one they may open too (the
    //  same name, a PNG, JPEG or WebP): for a gallery (resource_node.md §5.5)
    models(did: string): NodeModel[] {
        const rows = this.db
            .prepare(
                `SELECT f.node, b.sysop_did AS owner, f.path, f.sha256, f.size, f.type, f.about FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE b.kind = 'node' AND b.state = 'active'
                   AND ${NotBlocked} AND EXISTS (SELECT 1 FROM json_each(f.for_dids) WHERE (value = ? OR value = 'anyone') AND (value = b.sysop_did OR ${NotHeld}))
                 ORDER BY b.sysop_did != ?, f.node, f.path LIMIT 5000`
            )
            .all(did, did) as { node: string; owner: string; path: string; sha256: string; size: number; type: string; about: string | null }[];
        const pictureOf = picturesBeside(rows.filter(r => 'image' === Forms[r.type]?.form && !r.path.startsWith('@') && r.size <= this.limits().image));
        const max = this.limits().model;
        return rows
            .filter(r => 'model' === Forms[r.type]?.form && !r.path.startsWith('@') && r.size <= max)
            .map(r => ({ node: r.node, owner: r.owner, path: r.path, sha256: r.sha256, size: r.size, picture: pictureOf(r)?.sha256 ?? null, ...rowSaid(r.about) }));
    }

    //  The galleries on nodes |did| may see (H47, build_galleries.md §6):
    //  for each node, its top gallery.hjson (the one nearest the top of
    //  its folders) and the .hjson files they may open there, fetched now
    //  (from the cache, else through the node), for the reader. A file
    //  that can't be fetched (the node away, not shared with them) is
    //  simply not there: what includes it shows without it
    async galleries(did: string): Promise<{ node: string; owner: string; top: string; files: Map<string, Buffer> }[]> {
        const rows = this.db
            .prepare(
                `SELECT f.node, b.sysop_did AS owner, f.path, f.sha256, f.size, f.type FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE b.kind = 'node' AND b.state = 'active' AND f.type = 'text/plain' AND lower(f.path) LIKE '%.hjson'
                   AND ${NotBlocked} AND EXISTS (SELECT 1 FROM json_each(f.for_dids) WHERE (value = ? OR value = 'anyone') AND (value = b.sysop_did OR ${NotHeld}))
                 ORDER BY b.sysop_did != ?, f.node, f.path LIMIT 2000`
            )
            .all(did, did) as { node: string; owner: string; path: string; sha256: string; size: number; type: string }[];
        const byNode = new Map<string, typeof rows>();
        for (const r of rows) {
            byNode.set(r.node, [...(byNode.get(r.node) ?? []), r]);
        }
        const out: { node: string; owner: string; top: string; files: Map<string, Buffer> }[] = [];
        for (const [node, list] of byNode) {
            const tops = list.filter(r => /(^|\/)gallery\.hjson$/i.test(r.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
            if (!tops.length) {
                continue;
            }
            const files = new Map<string, Buffer>();
            //  (at most a gallery tree's files, none over a gallery's size)
            for (const r of list.filter(r => r.size <= 256 * 1024).slice(0, 64)) {
                const body = await this.take(node, r.sha256, r.type, r.size).catch(() => null);
                if (body) {
                    files.set(r.path, body);
                }
            }
            if (files.has(tops[0]!.path)) {
                out.push({ node, owner: list[0]!.owner, top: tops[0]!.path, files });
            }
        }
        return out;
    }

    //  A node's owner's accounts as last read
    accounts(node: string): NodeAccount[] {
        const row = this.db.prepare('SELECT accounts FROM node_list WHERE node = ?').get(node) as
            { accounts: string | null } | undefined;
        try {
            return row?.accounts ? accountsOf({ accounts: JSON.parse(row.accounts) }) : [];
        } catch {
            return [];
        }
    }

    //  A node's sites as last read, each picture with where its owner opens
    //  it (if it's one of the node's files the hub can show); without
    //  |pictures|, only the sites, which needs none of the node's files read
    sites(node: string, pictures = true): (NodeSite & { pictureUrl?: string | null })[] {
        const row = this.db.prepare('SELECT sites FROM node_list WHERE node = ?').get(node) as { sites: string | null } | undefined;
        let sites: NodeSite[] = [];
        try {
            sites = row?.sites ? sitesOf({ sites: JSON.parse(row.sites) }) : [];
        } catch {
            sites = [];
        }
        if (!pictures || !sites.some(s => s.picture)) {
            return sites;
        }
        const files = new Map(this.files(node).map(f => [f.sha256, f]));
        return sites.map(s => {
            if (!s.picture) {
                return s;
            }
            const f = files.get(s.picture.sha256);
            return { ...s, pictureUrl: f && f.form && !f.problem ? `/node/files/${f.sha256}` : null };
        });
    }

    //  A node's files as last listed
    files(node: string): NodeFile[] {
        const limits = this.limits();
        return (
            this.db
                .prepare(
                    `SELECT f.node, f.path, f.sha256, f.size, f.type, f.about,
                            EXISTS (SELECT 1 FROM node_cache c WHERE c.node = f.node AND c.sha256 = f.sha256) AS cached,
                            COALESCE((SELECT rtrim('blocked by this hub''s admin: ' || k.reason, ': ') FROM asset_block k WHERE k.sha256 = f.sha256),
                                (SELECT problem FROM node_refused r WHERE r.node = f.node AND r.sha256 = f.sha256)) AS problem
                     FROM node_file f WHERE f.node = ? ORDER BY f.path`
                )
                .all(node) as unknown as (Omit<NodeFile, 'form' | 'cached' | 'about'> & { cached: number; about: string | null })[]
        ).map(f => {
            const form = Forms[f.type] ?? null;
            const max = form ? limits[form.form] : 0;
            const tooBig = form && f.size > max ? `larger than the hub opens (${sizeName(max)})` : null;
            return {
                ...f,
                form: form?.form ?? null,
                cached: !!f.cached,
                about: f.about ? (JSON.parse(f.about) as FileAbout) : null,
                problem: f.problem ?? tooBig ?? (form ? null : "a kind of file the hub can't open yet"),
            };
        });
    }

    //  When |node|'s list was last read, and what went wrong if it did
    listState(node: string): { listedAt: string | null; problem: string | null } {
        const row = this.db.prepare('SELECT listed_at, problem FROM node_list WHERE node = ?').get(node) as
            { listed_at: string | null; problem: string | null } | undefined;
        return { listedAt: row?.listed_at ?? null, problem: row?.problem ?? null };
    }

    //  ---- opening ----

    //  The file |sha256| for |did|, if it's for them: its bytes and how to
    //  serve it; null for anything they may not have, or can't now
    async open(did: string, sha256: string): Promise<{ body: Buffer; type: string; form: NodeForm } | null> {
        const row = this.mayOpen(did, sha256);
        if (!row) {
            return null;
        }
        const body = await this.take(row.node, sha256, row.type, row.size);
        if (!body) {
            return null;
        }
        const form = Forms[row.type]!;
        return { body, type: ServedAs[form.form] || row.type, form: form.form };
    }

    //  Tell |node| to fetch a copy (node 1.4, its inbox): what it said
    async sendTo(node: string, d: { token: string; sha256: string; size: number; name: string; from: string; owner: string; path: string }): Promise<unknown> {
        const q = new URLSearchParams({ token: d.token, sha256: d.sha256, size: String(d.size), name: d.name, from: d.from, owner: d.owner, path: d.path });
        const body = await this.fetchVia(node, `${NodePath}receive?${q.toString()}`, 64 * 1024);
        return JSON.parse(body.toString('utf8'));
    }

    //  A file shared with |did| (by its hash, path or name) sent to their own
    //  node's inbox (resource_node.md §5.5): the hub tells their node to fetch
    //  it by a link made for this one copy (delivered)
    async copy(did: string, file: string): Promise<{ ok: boolean; said: string }> {
        const want = file.trim().replace(/^["']|["']$/g, '');
        const shared = this.sharedWith(did).filter(f => !f.path.startsWith('@'));
        const f =
            shared.find(x => x.sha256 === want) ??
            shared.find(x => x.path === want) ??
            shared.find(x => x.path.split('/').pop()!.toLowerCase() === want.toLowerCase());
        if (!f) {
            return { ok: false, said: `Nothing called "${want.slice(0, 80)}" is shared with you: /files lists what is.` };
        }
        const mine = this.deps.registry.leaves('node').find(n => n.sysopDid === did && 'active' === n.state && n.connected);
        if (!mine) {
            return { ok: false, said: 'You need a node of your own, connected, to copy into.' };
        }
        const token = NodeFiles.link();
        this.deliver(token, { node: f.node, sha256: f.sha256, to: mine.name });
        const name = f.path.split('/').pop()!;
        try {
            await this.sendTo(mine.name, { token, sha256: f.sha256, size: f.size, name, from: f.node, owner: f.owner, path: f.path });
        } catch (e) {
            this.deliveries.delete(token);
            this.log(`copy: ${mine.name} refused ${f.node}/${f.path}: ${(e as Error).message}`);
            return { ok: false, said: `Your node ${mine.name} didn't take it: it may have no inbox folder (its node.json names one as "inbox"), or it's larger than it takes.` };
        }
        this.log(`copy: ${f.node}/${f.path} to ${mine.name}`);
        return { ok: true, said: `Your node ${mine.name} is fetching ${name} into its inbox, beside a note of where it came from.` };
    }

    private static link(): string {
        return randomBytes(24).toString('base64url');
    }

    private deliver(token: string, d: { node: string; sha256: string; to: string; body?: Buffer }): void {
        const at = (this.deps.now ?? (() => new Date()))().getTime();
        for (const [k, v] of this.deliveries) {
            if (v.until < at) {
                this.deliveries.delete(k);
            }
        }
        this.deliveries.set(token, { ...d, until: at + NodeFiles.DeliverMs });
    }

    //  The folders |node|'s owner may put files in from the hub's page
    takesUploads(node: string): readonly string[] {
        return this.uploads.get(node) ?? [];
    }

    //  The tags |node|'s owner hid everywhere; null where it can't be told
    hiddenTags(node: string): readonly string[] | null {
        return this.hidden.get(node) ?? null;
    }

    //  What |node| says of the folders |paths| are in, at any depth: for
    //  someone who may see those files, and of no folder but theirs
    folderWords(node: string, paths: Iterable<string>): Record<string, string> {
        const words = this.keeping(node).folderWords;
        const out: Record<string, string> = {};
        if (!words?.size) {
            return out;
        }
        for (const path of paths) {
            for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) {
                const folder = path.slice(0, at);
                const said = words.get(folder);
                if (said) {
                    out[folder] = said;
                }
            }
        }
        return out;
    }

    keeping(node: string): NodeKeeping {
        return this.kept.get(node) ?? NoKeeping;
    }

    note(did: string, n: { ok: boolean; text: string }): void {
        this.notes.set(did, n);
    }

    //  once
    noteFor(did: string): { ok: boolean; text: string } | null {
        const n = this.notes.get(did) ?? null;
        this.notes.delete(did);
        return n;
    }

    //  What |node|'s owner |asked| done with its files (node 1.10)
    async arrange(node: Bbs, asked: [string, string][]): Promise<{ done: Arranged[]; failed: { path: string; why: string }[] } | { why: string }> {
        const q = new URLSearchParams([['owner', node.sysopDid], ...asked]);
        try {
            const r = JSON.parse((await this.fetchVia(node.name, `${NodePath}arrangeFiles?${q}`, 1024 * 1024, NodeFiles.UploadMs)).toString('utf8')) as Record<string, unknown>;
            return true === r.accepted
                ? { done: saidOf(r.done).map(d => ({ path: d.path, now: 'string' === typeof d.now ? d.now.slice(0, 1024) : null, picture: true === d.picture })), failed: failedIn(r) }
                : { why: whyNot(r) };
        } catch (e) {
            this.log(`${node.name}: arrangeFiles wasn't answered: ${(e as Error).message}`);
            return { why: 'your node didn’t answer: look at whether it’s still running, and at the folder, as it may have been done' };
        }
    }

    //  Tags |node|'s owner |asked| be added to many files, or taken off
    //  (node 1.11): how many it was done to
    async tagMany(node: Bbs, asked: [string, string][]): Promise<{ tagged: number; failed: { path: string; why: string }[] } | { why: string }> {
        const q = new URLSearchParams([['owner', node.sysopDid], ...asked]);
        try {
            const r = JSON.parse((await this.fetchVia(node.name, `${NodePath}tagFiles?${q}`, 1024 * 1024, NodeFiles.UploadMs)).toString('utf8')) as Record<string, unknown>;
            return true === r.accepted ? { tagged: amount(r.tagged), failed: failedIn(r) } : { why: whyNot(r) };
        } catch (e) {
            this.log(`${node.name}: tagFiles wasn't answered: ${(e as Error).message}`);
            return { why: 'your node didn’t answer: look at whether it’s still running' };
        }
    }

    //  What |node|'s owner |said| of a file or a tag, for the node to keep
    //  (node 1.9); why it didn't, or null
    async describe(node: Bbs, call: 'describeFile' | 'hideTag', said: [string, string][]): Promise<string | null> {
        const q = new URLSearchParams([['owner', node.sysopDid], ...said]).toString();
        //  (asked in an address, which has its limits)
        if (q.length > 12_000) {
            return "that's too much at once: change a few tags at a time";
        }
        try {
            const r = JSON.parse((await this.fetchVia(node.name, `${NodePath}${call}?${q}`, 64 * 1024)).toString('utf8')) as Record<string, unknown>;
            return true === r.accepted ? null : 'string' === typeof r.why ? r.why.slice(0, 300) : 'it gave no reason';
        } catch (e) {
            this.log(`${node.name}: ${call} wasn't answered: ${(e as Error).message}`);
            return "it didn't answer: look at whether it's still running";
        }
    }

    //  |body|, which |node|'s owner put on the hub's page, sent on to the node
    //  to keep in |into| (node 1.7): where it's kept, or why it isn't. The hub
    //  holds it only until the node has fetched it
    async upload(node: Bbs, into: string, name: string, body: Buffer): Promise<{ kept: string } | { why: string }> {
        const token = NodeFiles.link();
        const sha256 = createHash('sha256').update(body).digest('hex');
        this.deliver(token, { node: node.name, sha256, to: node.name, body });
        try {
            const q = new URLSearchParams({ token, sha256, size: String(body.length), name, from: node.name, owner: node.sysopDid, into });
            const said = JSON.parse((await this.fetchVia(node.name, `${NodePath}receive?${q}`, 64 * 1024, NodeFiles.UploadMs)).toString('utf8')) as Record<string, unknown>;
            if (true === said.accepted && 'string' === typeof said.kept) {
                return { kept: said.kept.slice(0, 512) };
            }
            return { why: 'string' === typeof said.why ? said.why.slice(0, 300) : "your node didn't keep it" };
        } catch (e) {
            this.log(`${node.name}: a file from its owner didn't arrive: ${(e as Error).message}`);
            return { why: "your node didn't answer: look at whether it's still running" };
        } finally {
            this.deliveries.delete(token);
        }
    }

    //  The copy a delivery link was made for: once, while it lasts, and to
    //  the node it was made for, by the name the node gives (|to|; a node
    //  from before 2026-12-24 gives none)
    async delivered(token: string, to: string | null = null): Promise<Buffer | null> {
        const d = this.deliveries.get(token);
        this.deliveries.delete(token);
        if (!d || (null !== to && to !== d.to) || d.until < (this.deps.now ?? (() => new Date()))().getTime()) {
            return null;
        }
        return d.body ?? (await this.openListed(d.node, d.sha256))?.body ?? null;
    }

    //  |node|'s file |sha256| as listed, of a kind the hub opens, for a copy
    //  the caller found may be made: its bytes and type
    async openListed(node: string, sha256: string): Promise<{ body: Buffer; type: string } | null> {
        if (!Sha256Re.test(sha256)) {
            return null;
        }
        const row = this.db
            .prepare(`SELECT f.type, f.size FROM node_file f JOIN bbs b ON b.name = f.node WHERE f.node = ? AND f.sha256 = ? AND b.kind = 'node' AND b.state = 'active' AND ${NotBlocked} AND ${NotHeld} LIMIT 1`)
            .get(node, sha256) as { type: string; size: number } | undefined;
        if (!row || !Forms[row.type]) {
            return null;
        }
        const body = await this.take(node, sha256, row.type, row.size);
        return body ? { body, type: row.type } : null;
    }

    //  The voice files |did| may speak in from nodes (build_voice.md §2e,
    //  decision 4.4): their own nodes' first, then those others share with
    //  them; each named from its file
    voices(did: string): VoiceFileOffer[] {
        const rows = this.db
            .prepare(
                `SELECT f.node, f.path, f.sha256 FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE b.kind = 'node' AND b.state = 'active' AND f.type = ? AND f.size = ?
                   AND ${NotBlocked} AND EXISTS (SELECT 1 FROM json_each(f.for_dids) WHERE (value = ? OR value = 'anyone') AND (value = b.sysop_did OR ${NotHeld}))
                 ORDER BY b.sysop_did != ?, f.node, f.path LIMIT 200`
            )
            .all(VoiceMediaType, VoiceFileBytes, did, did) as { node: string; path: string; sha256: string }[];
        const seen = new Set<string>();
        return rows.flatMap(r => (seen.has(r.sha256) || r.path.startsWith('@') ? [] : (seen.add(r.sha256), [{ sha256: r.sha256, source: 'node' as const, origin: r.node, title: voiceFileTitle(r.path) }])));
    }

    //  A voice file's bytes, |node|'s |sha256|, for those who hear the one
    //  who chose it: from the cache, else fetched, and checked
    async openVoice(node: string, sha256: string): Promise<Buffer | null> {
        if (!Sha256Re.test(sha256)) {
            return null;
        }
        const row = this.db
            .prepare(
                `SELECT f.type, f.size FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE f.node = ? AND f.sha256 = ? AND f.type = ? AND b.kind = 'node' AND b.state = 'active' AND ${NotBlocked} AND ${NotHeld} LIMIT 1`
            )
            .get(node, sha256, VoiceMediaType) as { type: string; size: number } | undefined;
        return row ? this.take(node, sha256, row.type, row.size) : null;
    }

    //  A station's track, |node|'s file |sha256|, for a listener the caller
    //  found may hear it (stations.ts): its bytes, as the node listed them
    async openTrack(node: string, sha256: string): Promise<Buffer | null> {
        if (!Sha256Re.test(sha256)) {
            return null;
        }
        const row = this.db
            .prepare(
                `SELECT f.type, f.size FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE f.node = ? AND f.sha256 = ? AND f.type = 'audio/ogg' AND b.kind = 'node' AND b.state = 'active' AND ${NotBlocked} AND ${NotHeld} LIMIT 1`
            )
            .get(node, sha256) as { type: string; size: number } | undefined;
        return row ? this.take(node, sha256, row.type, row.size) : null;
    }

    //  Whether |did| may open |sha256|: which node lists it for them, as
    //  what, without fetching it
    mayOpen(did: string, sha256: string): ({ node: string; type: string; size: number; path: string } & FileSaid) | null {
        if (!Sha256Re.test(sha256)) {
            return null;
        }
        const row = this.db
            .prepare(
                `SELECT f.node, f.type, f.size, f.path, f.about FROM node_file f JOIN bbs b ON b.name = f.node
                 WHERE f.sha256 = ? AND b.kind = 'node' AND b.state = 'active'
                   AND ${NotBlocked} AND EXISTS (SELECT 1 FROM json_each(f.for_dids) WHERE (value = ? OR value = 'anyone') AND (value = b.sysop_did OR ${NotHeld}))
                 ORDER BY EXISTS (SELECT 1 FROM node_cache c WHERE c.node = f.node AND c.sha256 = f.sha256) DESC
                 LIMIT 1`
            )
            .get(sha256, did) as { node: string; type: string; size: number; path: string; about: string | null } | undefined;
        if (!row || !Forms[row.type]) {
            return null;
        }
        const { about, ...file } = row;
        return { ...file, ...rowSaid(about) };
    }

    //  |node|'s file |sha256|, from the cache or fetched, checked and kept
    private take(node: string, sha256: string, type: string, size: number): Promise<Buffer | null> {
        const key = `${node}/${sha256}`;
        const running = this.fetching.get(key);
        if (running) {
            return running;
        }
        const job = this.takeNow(node, sha256, type, size).finally(() => this.fetching.delete(key));
        this.fetching.set(key, job);
        return job;
    }

    private async takeNow(node: string, sha256: string, type: string, size: number): Promise<Buffer | null> {
        const form = Forms[type];
        const limits = this.limits();
        if (!form || size > limits[form.form] || this.db.prepare('SELECT 1 FROM asset_block WHERE sha256 = ?').get(sha256)) {
            return null;
        }
        const file = join(this.deps.dir, sha256);
        const kept = this.db.prepare('SELECT 1 FROM node_cache WHERE node = ? AND sha256 = ?').get(node, sha256);
        if (kept && existsSync(file)) {
            this.db.prepare('UPDATE node_cache SET used_at = ? WHERE node = ? AND sha256 = ?').run(this.stamp(), node, sha256);
            return readFileSync(file);
        }
        if (this.db.prepare('SELECT 1 FROM node_refused WHERE node = ? AND sha256 = ?').get(node, sha256)) {
            return null;
        }
        //  asked of the node though another gave the same bytes: a node
        //  listing a file's hash hasn't shown that it has the file
        if (!this.deps.registry.getLeaf(node)?.connected) {
            return null;
        }
        let body: Buffer;
        try {
            body = await this.fetchVia(node, `${NodePath}files/${sha256}`, limits[form.form]);
        } catch (e) {
            this.log(`${node}: couldn't fetch ${sha256.slice(0, 12)}…: ${(e as Error).message}`);
            return null;
        }
        const problem = await checkNodeFile(body, sha256, size, type, limits, this.deps.check);
        if (problem) {
            this.db
                .prepare('INSERT OR REPLACE INTO node_refused (node, sha256, problem) VALUES (?, ?, ?)')
                .run(node, sha256, problem);
            this.log(`${node}: refused ${sha256.slice(0, 12)}…: ${problem}`);
            return null;
        }
        writeFileSync(file, body);
        this.db
            .prepare('INSERT OR REPLACE INTO node_cache (node, sha256, size, used_at) VALUES (?, ?, ?, ?)')
            .run(node, sha256, body.length, this.stamp());
        this.evict(node);
        return body;
    }

    //  ---- the cache's limit ----

    //  Least recently used out first: for the whole hub, and for |node|
    //  past its share (the limit over the nodes with files kept)
    private evict(node: string): void {
        const limit = this.deps.config.nodes.cacheBytes;
        const { nodes } = this.db.prepare('SELECT COUNT(DISTINCT node) AS nodes FROM node_cache').get() as { nodes: number };
        const share = Math.floor(limit / Math.max(1, nodes));
        const total = (where: string, ...args: string[]) =>
            (this.db.prepare(`SELECT COALESCE(SUM(size), 0) AS n FROM node_cache ${where}`).get(...args) as { n: number }).n;
        const oldest = (where: string, ...args: string[]) =>
            this.db.prepare(`SELECT node, sha256 FROM node_cache ${where} ORDER BY used_at, sha256 LIMIT 1`).get(...args) as
                { node: string; sha256: string } | undefined;
        const drop = (r: { node: string; sha256: string }) =>
            this.db.prepare('DELETE FROM node_cache WHERE node = ? AND sha256 = ?').run(r.node, r.sha256);
        while (total('WHERE node = ?', node) > share) {
            const r = oldest('WHERE node = ?', node);
            if (!r) break;
            drop(r);
        }
        while (total('') > limit) {
            const r = oldest('');
            if (!r) break;
            drop(r);
        }
        this.prune();
    }

    //  Delete files on disk nothing keeps any more (nodes removed, files
    //  no longer listed, those evicted)
    prune(): void {
        const kept = new Set(
            (this.db.prepare('SELECT DISTINCT sha256 FROM node_cache').all() as { sha256: string }[]).map(r => r.sha256)
        );
        for (const name of readdirSync(this.deps.dir)) {
            if (Sha256Re.test(name) && !kept.has(name)) {
                rmSync(join(this.deps.dir, name), { force: true });
            }
        }
    }
}

//  Why a node's file can't be opened, or null: the bytes are what the list
//  named, and of the form its type says
export async function checkNodeFile(body: Buffer, sha256: string, size: number, type: string, limits: NodeLimits = DefaultLimits, check: ModelCheck = checkHere): Promise<string | null> {
    const form = Forms[type];
    if (!form) {
        return "a kind of file the hub can't open";
    }
    if (body.length !== size || sha256 !== createHash('sha256').update(body).digest('hex')) {
        return 'not the file its node listed';
    }
    if (body.length > limits[form.form]) {
        return 'larger than the hub opens';
    }
    switch (form.form) {
        case 'image': {
            const known = pictureSize(body);
            const pic = 'image/webp' === type ? webpSize(body) : known && `image/${known.type}` === type ? known : null;
            if (!pic) {
                return `not a ${type.slice(6).toUpperCase()} image`;
            }
            if (pic.width < 1 || pic.height < 1 || pic.width > MaxImageSide || pic.height > MaxImageSide) {
                return `larger than ${MaxImageSide} pixels across`;
            }
            return null;
        }
        case 'text':
            try {
                new TextDecoder('utf-8', { fatal: true }).decode(body);
            } catch {
                return 'not UTF-8 text';
            }
            return body.includes(0) ? 'not text' : null;
        case 'ansi':
            try {
                parseAnsi(body);
            } catch {
                return 'not ANSI art the hub can read';
            }
            return null;
        case 'model':
            //  as made, a look's full 3D ceilings (as an uploaded look's),
            //  not Low's: a viewer at Low is given the hub's lighter copy
            try {
                await check(body, budgetForLevel('3d', limits.model));
            } catch (e) {
                return `not a model the hub takes: ${(e as Error).message}`.slice(0, 200);
            }
            return null;
        case 'audio': {
            //  Ogg, carrying Opus or Vorbis, from its first page
            const head = body.subarray(0, 4096);
            return 'OggS' === body.toString('latin1', 0, 4) && (head.includes('OpusHead') || head.includes('\x01vorbis', 0, 'latin1')) ? null : 'not Ogg audio (Opus or Vorbis)';
        }
        case 'voice':
            return checkVoiceFile(body);
    }
}

//  A node's path, through its tunnel: frps routes by the node's host name;
//  only the hub reaches frps's vhost port
export function fetchThroughNode(
    config: Pick<HubConfig, 'domain' | 'tunnel'>,
    //  the header of the node's answer, with the version it speaks; why the
    //  answer can't be taken, if it can't
    spoke: (header: string | string[] | undefined) => string | null = () => null
) {
    return throughTunnel(config, { protocol: 'node', who: 'the node', silentMs: FetchMs, spoke });
}
