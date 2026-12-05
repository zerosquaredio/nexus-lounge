//  A resource node's config (build_resource_nodes.md, decision 10): a JSON
//  file its owner writes.
//
//    {
//      "name": "anasnode",                  its name on the hub
//      "domain": "hub.cyberspace.nexus",    the hub's domain
//      "owner": "did:plc:...",              its owner, whom its files are for
//      "port": 8830,                        where it listens, on 127.0.0.1
//      "folders": [ { "name": "art", "path": "D:/Art" } ],
//      "sites": [ { "name": "news", "url": "https://example.org/feed.xml", "kind": "feed" } ]
//    }
//
//  Folders are read-only: the node only reads them. Sites (step 2a) are
//  fetched by the node, https only, each a feed or a picture; a node needs
//  at least one folder or site.

import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { MaxDescription, MaxSites, type SiteConfig } from './sites.ts';

export const DefaultPort = 8830;

export interface Folder {
    //  how it's shown: the first part of each file's path
    name: string;
    path: string;
}

export interface NodeConfig {
    name: string;
    domain: string;
    owner: string;
    port: number;
    folders: Folder[];
    sites: SiteConfig[];
    //  seconds between looks at the folders
    rescanSeconds: number;
}

const NameRe = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
const DomainRe = /^[a-z0-9.-]{1,253}$/;
const DidRe = /^did:(plc:[a-z2-7]{24}|web:[a-z0-9.-]+)$/;
const FolderNameRe = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/;

export class ConfigError extends Error {}

export function readConfig(file: string): NodeConfig {
    let raw: unknown;
    try {
        raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
        throw new ConfigError(`can't read ${file}: ${(e as Error).message}`);
    }
    return makeConfig(raw, resolve(file, '..'));
}

//  |raw| checked, with folders' paths made absolute from |base|
export function makeConfig(raw: unknown, base = process.cwd()): NodeConfig {
    const c = (raw ?? {}) as Record<string, unknown>;
    if ('string' !== typeof c.name || !NameRe.test(c.name)) {
        throw new ConfigError('name is the node\'s name on the hub: lower-case letters, digits and hyphens');
    }
    if ('string' !== typeof c.domain || !DomainRe.test(c.domain)) {
        throw new ConfigError('domain is the hub\'s domain: "hub.cyberspace.nexus"');
    }
    if ('string' !== typeof c.owner || !DidRe.test(c.owner)) {
        throw new ConfigError('owner is your DID: "did:plc:..."');
    }
    const port = undefined === c.port ? DefaultPort : c.port;
    if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) {
        throw new ConfigError('port is where the node listens on 127.0.0.1, 1 to 65535');
    }
    const rescan = undefined === c.rescanSeconds ? 60 : c.rescanSeconds;
    if (!Number.isInteger(rescan) || (rescan as number) < 5 || (rescan as number) > 86_400) {
        throw new ConfigError('rescanSeconds is from 5 to 86400');
    }
    const rawFolders = undefined === c.folders ? [] : c.folders;
    if (!Array.isArray(rawFolders) || rawFolders.length > 20) {
        throw new ConfigError('folders lists up to 20 folders: [ { "name": "art", "path": "D:/Art" } ]');
    }
    const folders: Folder[] = [];
    for (const f of rawFolders as unknown[]) {
        const { name, path } = (f ?? {}) as Record<string, unknown>;
        if ('string' !== typeof name || !FolderNameRe.test(name) || folders.some(x => x.name === name)) {
            throw new ConfigError('each folder has a name of its own: letters, digits, spaces, _ . -, up to 40');
        }
        if ('string' !== typeof path || !path) {
            throw new ConfigError(`folder ${name} needs a path`);
        }
        folders.push({ name, path: isAbsolute(path) ? path : resolve(base, path) });
    }
    const sites = sitesOf(c.sites);
    if (!folders.length && !sites.length) {
        throw new ConfigError('a node needs a folder or a site: "folders": [ { "name": "art", "path": "D:/Art" } ]');
    }
    return {
        name: c.name,
        domain: c.domain.toLowerCase(),
        owner: c.owner,
        port: port as number,
        folders,
        sites,
        rescanSeconds: rescan as number,
    };
}

//  The sites listed: each a name of its own, a plain https:// address, and
//  "feed" or "picture", and perhaps a description
function sitesOf(raw: unknown): SiteConfig[] {
    if (undefined === raw) {
        return [];
    }
    if (!Array.isArray(raw) || raw.length > MaxSites) {
        throw new ConfigError(`sites lists up to ${MaxSites} sites: [ { "name": "news", "url": "https://...", "kind": "feed" } ]`);
    }
    const sites: SiteConfig[] = [];
    for (const s of raw as unknown[]) {
        const { name, url, kind, description } = (s ?? {}) as Record<string, unknown>;
        if ('string' !== typeof name || !FolderNameRe.test(name) || sites.some(x => x.name === name)) {
            throw new ConfigError('each site has a name of its own: letters, digits, spaces, _ . -, up to 40');
        }
        if ('feed' !== kind && 'picture' !== kind) {
            throw new ConfigError(`site ${name}'s kind is "feed" or "picture"`);
        }
        let target: URL | null = null;
        try {
            target = 'string' === typeof url ? new URL(url) : null;
        } catch {
            target = null;
        }
        if (!target || 'https:' !== target.protocol || target.username || target.password || target.href.length > 600) {
            throw new ConfigError(`site ${name}'s url is a plain https:// address`);
        }
        if (undefined !== description && ('string' !== typeof description || Array.from(description).length > MaxDescription)) {
            throw new ConfigError(`site ${name}'s description is text, up to ${MaxDescription} characters`);
        }
        const said = 'string' === typeof description ? description.replace(/\s+/g, ' ').trim() : '';
        sites.push({ name, url: target.href, kind, ...(said ? { description: said } : {}) });
    }
    return sites;
}
