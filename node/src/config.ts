//  A resource node's config (build_resource_nodes.md, decision 10): a JSON
//  file its owner writes.
//
//    {
//      "name": "anasnode",                  its name on the hub
//      "domain": "hub.cyberspace.nexus",    the hub's domain
//      "owner": "did:plc:...",              its owner, whom its files are for
//      "port": 8830,                        where it listens, on 127.0.0.1
//      "folders": [ { "name": "art", "path": "D:/Art", "uploads": true } ],
//      "sites": [ { "name": "news", "url": "https://example.org/feed.xml", "kind": "feed" } ],
//      "settingsPort": 8831,                its settings page, on loopback
//      "dataDir": "node-data",              what it keeps of its own
//      "dropbox": { "appFolderKey": "...", "fullKey": "..." },
//      "dropboxCacheMB": 1024,
//      "compute": { "stopped": ["wall"], "everySeconds": 2 }
//    }
//
//  The node only reads its folders, but for the one its inbox is and those
//  with "uploads", where its owner puts files from the hub's page. Sites (step 2a) are
//  fetched by the node, https only, each a feed or a picture. A station (a
//  radio stream: resource_node.md §1.2) is never fetched: listeners' own
//  browsers play it straight from its source. The node offers it in the
//  hub's places it names in "rooms" ("with me": wherever its owner is),
//  each place letting it, and reads what's on from "nowPlaying", if given
//  (AzuraCast's or Icecast's status, JSON):
//      { "name": "dizgraf", "kind": "station", "url": "https://.../radio.mp3",
//        "nowPlaying": "https://.../api/nowplaying/x", "credit": "DizGraf Radio",
//        "rooms": ["workshop"] } Dropbox (2b)
//  is connected on the settings page, with the app keys given here (they
//  are public; the node needs no app secret). A node needs at least one
//  folder, site or Dropbox key.

import { isAbsolute, resolve } from 'node:path';
import { MaxCredit, MaxDescription, MaxSites, MaxWord, MaxWords, ScreenStyles, WithMe, type SiteConfig } from './sites.ts';

//  A plain https:// address, or null
function httpsUrl(v: unknown): string | null {
    let u: URL | null = null;
    try {
        u = 'string' === typeof v ? new URL(v) : null;
    } catch {
        u = null;
    }
    return u && 'https:' === u.protocol && !u.username && !u.password && u.href.length <= 600 ? u.href : null;
}

export const DefaultPort = 8830;
//  the settings page's, registered with the Dropbox apps' redirect address
export const DefaultSettingsPort = 8831;

export interface Folder {
    //  how it's shown: the first part of each file's path
    name: string;
    path: string;
    //  its owner may put files in it from the hub's page (inbox.ts)
    uploads?: true;
    //  and may move, rename and delete what's in it from there (manage.ts)
    manage?: true;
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
    settingsPort: number;
    //  where it keeps its sealed tokens, its Dropbox listing and cache
    dataDir: string;
    //  the Dropbox apps' keys: the app folder's and full access's
    dropbox: { folder: string | null; full: string | null };
    dropboxCacheBytes: number;
    //  who may read which of its folders, besides its owner (resource_node.md
    //  §4: who, resource, do): anyone signed in to the hub, or people by DID
    rules: ShareRule[];
    //  the folder copies sent to it go into (inbox.ts), by name; none: it
    //  takes none. And the most one may be
    inbox?: string;
    receiveBytes: number;
    //  its own connection to the hub (line.ts), in place of a tunnel agent:
    //  the hub's site, and the file its token is in. None: an agent's
    direct?: { hub: string; tokenFile: string };
    //  what may run on it (screens.ts)
    compute: ComputeRules;
}

export interface ComputeRules {
    //  the screens whose programs its owner stopped, by name
    stopped: string[];
    //  the least time between two of a program's steps
    everySeconds: number;
}

export interface ShareRule {
    who: 'anyone' | string[];
    folder: string;
    //  people's handles as they were when named, by DID: only to show
    names?: Record<string, string>;
}

//  The rules given, checked: each { "who": "anyone" | [DID...], "resource":
//  "folder:<name>", "do": ["read"] }; only reading folders, for now
function rulesOf(raw: unknown, folders: ReadonlySet<string>): ShareRule[] {
    if (undefined === raw) {
        return [];
    }
    if (!Array.isArray(raw) || raw.length > 50) {
        throw new ConfigError('rules lists up to 50 rules: [ { "who": "anyone", "resource": "folder:music", "do": ["read"] } ]');
    }
    return (raw as unknown[]).map((r, i) => {
        const { who, resource, do: does, names } = (r ?? {}) as Record<string, unknown>;
        const folder = 'string' === typeof resource && resource.startsWith('folder:') ? resource.slice(7) : '';
        if (!folders.has(folder)) {
            throw new ConfigError(`rule ${i + 1}'s resource is one of the node's folders: "folder:<name>"`);
        }
        if (!Array.isArray(does) || 1 !== does.length || 'read' !== does[0]) {
            throw new ConfigError(`rule ${i + 1} may only allow ["read"], for now`);
        }
        if ('anyone' === who) {
            return { who: 'anyone' as const, folder };
        }
        if (Array.isArray(who) && who.length > 0 && who.length <= 100 && who.every(d => 'string' === typeof d && DidRe.test(d))) {
            const said = Object.entries((names ?? {}) as Record<string, unknown>).filter(([did, n]) => who.includes(did) && 'string' === typeof n);
            return { who: [...new Set(who as string[])], folder, ...(said.length ? { names: Object.fromEntries(said) as Record<string, string> } : {}) };
        }
        throw new ConfigError(`rule ${i + 1}'s who is "anyone" or a list of people's DIDs`);
    });
}

//  The inbox named: one of its folders
function inboxOf(raw: unknown, folders: Folder[]): { inbox?: string } {
    if (undefined === raw) {
        return {};
    }
    if ('string' !== typeof raw || !folders.some(f => f.name === raw)) {
        throw new ConfigError('inbox is one of the node\'s folders, by name: copies sent to it go there');
    }
    return { inbox: raw };
}

//  "direct": { "tokenFile": "node-token.txt" }. The token crosses this
//  connection, so it's https, but to a hub on this machine (for trying one)
function directOf(raw: unknown, domain: string, base: string): { direct?: { hub: string; tokenFile: string } } {
    if (undefined === raw) {
        return {};
    }
    const { tokenFile, hub = `https://${domain}` } = (raw ?? {}) as Record<string, unknown>;
    if ('string' !== typeof tokenFile || !tokenFile) {
        throw new ConfigError('direct names the file the node\'s token is in: { "tokenFile": "node-token.txt" }');
    }
    let url: URL | null = null;
    try {
        url = new URL(String(hub));
    } catch {
        url = null;
    }
    const here = url && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (!url || !('https:' === url.protocol || ('http:' === url.protocol && here)) || url.username || url.password) {
        throw new ConfigError('direct.hub is the hub\'s site, https://, if it isn\'t at the domain itself');
    }
    return { direct: { hub: url.origin, tokenFile: isAbsolute(tokenFile) ? tokenFile : resolve(base, tokenFile) } };
}

function receiveOf(raw: unknown): number {
    if (undefined === raw) {
        return 64 * 1024 * 1024;
    }
    if (!Number.isInteger(raw) || (raw as number) < 1 || (raw as number) > 4096) {
        throw new ConfigError('receiveMB is the most a copy sent to it may be, 1 to 4096 MB');
    }
    return (raw as number) * 1024 * 1024;
}

//  "compute": { "stopped": ["wall"], "everySeconds": 10 }: a program named on
//  a screen runs unless it's stopped here
function computeOf(raw: unknown): ComputeRules {
    const { stopped = [], everySeconds = 2 } = (raw ?? {}) as Record<string, unknown>;
    if (!Array.isArray(stopped) || stopped.length > MaxSites || !stopped.every(n => 'string' === typeof n)) {
        throw new ConfigError('compute.stopped lists the screens whose programs don\'t run, by name');
    }
    if (!Number.isInteger(everySeconds) || (everySeconds as number) < 2 || (everySeconds as number) > 3600) {
        throw new ConfigError('compute.everySeconds is the least time between a program\'s runs, 2 to 3600 seconds');
    }
    return { stopped: [...new Set(stopped as string[])], everySeconds: everySeconds as number };
}

//  Whom |path| (a file in "<folder>/...") is for: its owner, and whoever
//  the rules let read its folder
export function forOf(config: Pick<NodeConfig, 'owner' | 'rules'>, path: string): string[] {
    const folder = path.split('/')[0];
    const out = new Set([config.owner]);
    for (const r of config.rules) {
        if (r.folder !== folder) {
            continue;
        }
        for (const w of 'anyone' === r.who ? ['anyone'] : r.who) {
            out.add(w);
        }
    }
    return [...out];
}

const AppKeyRe = /^[a-z0-9]{8,40}$/;

const NameRe = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;
const DomainRe = /^[a-z0-9.-]{1,253}$/;
export const DidRe = /^did:(plc:[a-z2-7]{24}|web:[a-z0-9.-]+)$/;
//  a node's token, as the hub makes them
export const TokenRe = /^hub_[A-Za-z0-9_-]{20,200}$/;
export const FolderNameRe = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/;

export class ConfigError extends Error {}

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
        const { name, path, uploads, manage } = (f ?? {}) as Record<string, unknown>;
        if ('string' !== typeof name || !FolderNameRe.test(name) || folders.some(x => x.name === name)) {
            throw new ConfigError('each folder has a name of its own: letters, digits, spaces, _ . -, up to 40');
        }
        if ('string' !== typeof path || !path) {
            throw new ConfigError(`folder ${name} needs a path`);
        }
        if (undefined !== uploads && 'boolean' !== typeof uploads) {
            throw new ConfigError(`folder ${name}'s uploads is true or false`);
        }
        if (undefined !== manage && 'boolean' !== typeof manage) {
            throw new ConfigError(`folder ${name}'s manage is true or false`);
        }
        folders.push({ name, path: isAbsolute(path) ? path : resolve(base, path), ...(uploads ? { uploads } : {}), ...(manage ? { manage } : {}) });
    }
    const sites = sitesOf(c.sites, new Set(folders.map(f => f.name)));
    const settingsPort = undefined === c.settingsPort ? DefaultSettingsPort : c.settingsPort;
    if (!Number.isInteger(settingsPort) || (settingsPort as number) < 1 || (settingsPort as number) > 65535 || settingsPort === port) {
        throw new ConfigError('settingsPort is where its settings page listens on loopback, 1 to 65535, not the same as port');
    }
    if (undefined !== c.dataDir && ('string' !== typeof c.dataDir || !c.dataDir)) {
        throw new ConfigError('dataDir is a folder for what the node keeps of its own');
    }
    const dataDir = 'string' === typeof c.dataDir ? c.dataDir : 'node-data';
    const box = (c.dropbox ?? {}) as Record<string, unknown>;
    const key = (v: unknown, which: string): string | null => {
        if (undefined === v || '' === v) {
            return null;
        }
        if ('string' !== typeof v || !AppKeyRe.test(v.trim())) {
            throw new ConfigError(`dropbox.${which} is a Dropbox app's key, as its App Console shows it (never its secret)`);
        }
        return v.trim();
    };
    const dropbox = { folder: key(box.appFolderKey, 'appFolderKey'), full: key(box.fullKey, 'fullKey') };
    const cacheMb = undefined === c.dropboxCacheMB ? 1024 : c.dropboxCacheMB;
    if (!Number.isInteger(cacheMb) || (cacheMb as number) < 10 || (cacheMb as number) > 1_000_000) {
        throw new ConfigError('dropboxCacheMB is from 10 to 1000000');
    }
    if (!folders.length && !sites.length && !dropbox.folder && !dropbox.full) {
        throw new ConfigError('a node needs a folder, a site or Dropbox: "folders": [ { "name": "art", "path": "D:/Art" } ]');
    }
    return {
        name: c.name,
        domain: c.domain.toLowerCase(),
        owner: c.owner,
        port: port as number,
        folders,
        sites,
        rescanSeconds: rescan as number,
        settingsPort: settingsPort as number,
        dataDir: isAbsolute(dataDir) ? dataDir : resolve(base, dataDir),
        dropbox,
        dropboxCacheBytes: (cacheMb as number) * 1024 * 1024,
        rules: rulesOf(c.rules, new Set(folders.map(f => f.name))),
        ...inboxOf(c.inbox, folders),
        receiveBytes: receiveOf(c.receiveMB),
        ...directOf(c.direct, c.domain.toLowerCase(), base),
        compute: computeOf(c.compute),
    };
}

//  The sites listed: each a name of its own, a plain https:// address, and
//  "feed" or "picture", and perhaps a description
function sitesOf(raw: unknown, folderNames: ReadonlySet<string> = new Set()): SiteConfig[] {
    if (undefined === raw) {
        return [];
    }
    if (!Array.isArray(raw) || raw.length > MaxSites) {
        throw new ConfigError(`sites lists up to ${MaxSites} sites: [ { "name": "news", "url": "https://...", "kind": "feed" } ]`);
    }
    const sites: SiteConfig[] = [];
    for (const s of raw as unknown[]) {
        const { name, url, kind, description, nowPlaying, credit, rooms, tracks, download, style, words, wordsFrom, program } = (s ?? {}) as Record<string, unknown>;
        if ('string' !== typeof name || !FolderNameRe.test(name) || sites.some(x => x.name === name)) {
            throw new ConfigError('each site has a name of its own: letters, digits, spaces, _ . -, up to 40');
        }
        if ('feed' !== kind && 'picture' !== kind && 'station' !== kind && 'screen' !== kind) {
            throw new ConfigError(`site ${name}'s kind is "feed", "picture", "station" or "screen"`);
        }
        //  a screen (resource_node.md §1.2): what a screen in a room shows, in
        //  a style the views draw, with words to show in it (listed here, or
        //  from one of the node's feeds); it has no url
        if ('screen' === kind) {
            if (undefined !== url || undefined !== tracks || undefined !== nowPlaying) {
                throw new ConfigError(`screen ${name} has no url, tracks or nowPlaying`);
            }
            if (!(ScreenStyles as readonly unknown[]).includes(style ?? 'rain')) {
                throw new ConfigError(`screen ${name}'s style is ${ScreenStyles.join(' or ')}`);
            }
            if (undefined !== words && (!Array.isArray(words) || words.length > MaxWords || !words.every(w => 'string' === typeof w && w.trim() && Array.from(w).length <= MaxWord))) {
                throw new ConfigError(`screen ${name}'s words are up to ${MaxWords} lines of up to ${MaxWord} characters`);
            }
            if (undefined !== wordsFrom && ('string' !== typeof wordsFrom || !(raw as { name?: unknown; kind?: unknown }[]).some(x => x?.name === wordsFrom && 'feed' === x?.kind))) {
                throw new ConfigError(`screen ${name}'s wordsFrom names one of the node's feeds`);
            }
            if (undefined !== rooms && (!Array.isArray(rooms) || rooms.length > 20 || !rooms.every(r => 'string' === typeof r && (WithMe === r || /^[a-z0-9][a-z0-9_-]{0,63}$/.test(r))))) {
                throw new ConfigError(`screen ${name}'s rooms are the hub's places' ids, or "${WithMe}"`);
            }
            //  its program, run on this node: a WebAssembly file in one of its folders
            if (undefined !== program && ('string' !== typeof program || !/^[^/\\]+(\/[^/\\]+)*\.wasm$/.test(program) || program.split('/').includes('..') || !folderNames.has(program.split('/')[0]!))) {
                throw new ConfigError(`screen ${name}'s program is a .wasm file in one of the node's folders: "<folder>/<path>.wasm"`);
            }
            const said = 'string' === typeof description ? description.replace(/\s+/g, ' ').trim().slice(0, MaxDescription) : '';
            sites.push({
                name,
                url: '',
                kind,
                ...(said ? { description: said } : {}),
                style: (style ?? 'rain') as (typeof ScreenStyles)[number],
                rooms: [...new Set((rooms as string[] | undefined) ?? [])],
                ...(words ? { words: (words as string[]).map(w => w.replace(/\s+/g, ' ').trim()) } : {}),
                ...(wordsFrom ? { wordsFrom: wordsFrom as string } : {}),
                ...(program ? { program: program as string } : {}),
            });
            continue;
        }
        //  a station of the node's own tracks has them in place of a url
        const own = 'station' === kind && undefined !== tracks;
        if (own && ('string' !== typeof tracks || !/^[^/\\]+(\/[^/\\]+)*$/.test(tracks) || tracks.split('/').includes('..') || !folderNames.has(tracks.split('/')[0]!))) {
            throw new ConfigError(`station ${name}'s tracks are in one of the node's folders: "<folder>/<path>"`);
        }
        if (own && undefined !== url) {
            throw new ConfigError(`station ${name} has a url or tracks, not both`);
        }
        if (undefined !== download && (!own || 'boolean' !== typeof download)) {
            throw new ConfigError(`station ${name}: download (true or false) is for a station of the node's own tracks`);
        }
        let target: URL | null = null;
        try {
            target = 'string' === typeof url ? new URL(url) : null;
        } catch {
            target = null;
        }
        if (!own && (!target || 'https:' !== target.protocol || target.username || target.password || target.href.length > 600)) {
            throw new ConfigError(`site ${name}'s url is a plain https:// address`);
        }
        if (undefined !== description && ('string' !== typeof description || Array.from(description).length > MaxDescription)) {
            throw new ConfigError(`site ${name}'s description is text, up to ${MaxDescription} characters`);
        }
        const said = 'string' === typeof description ? description.replace(/\s+/g, ' ').trim() : '';
        const station: Partial<SiteConfig> = {};
        if ('station' === kind) {
            if (undefined !== nowPlaying) {
                const np = httpsUrl(nowPlaying);
                if (!np) {
                    throw new ConfigError(`station ${name}'s nowPlaying is a plain https:// address`);
                }
                station.nowPlaying = np;
            }
            if (undefined !== credit && ('string' !== typeof credit || Array.from(credit).length > MaxCredit)) {
                throw new ConfigError(`station ${name}'s credit is text, up to ${MaxCredit} characters`);
            }
            if ('string' === typeof credit && credit.trim()) {
                station.credit = credit.replace(/\s+/g, ' ').trim();
            }
            if (undefined !== rooms && (!Array.isArray(rooms) || rooms.length > 20 || !rooms.every(r => 'string' === typeof r && (WithMe === r || /^[a-z0-9][a-z0-9_-]{0,63}$/.test(r))))) {
                throw new ConfigError(`station ${name}'s rooms are the hub's places' ids, or "${WithMe}"`);
            }
            station.rooms = [...new Set((rooms as string[] | undefined) ?? [])];
        } else if (undefined !== nowPlaying || undefined !== credit || undefined !== rooms) {
            throw new ConfigError(`site ${name}: nowPlaying, credit and rooms are a station's`);
        }
        if (own) {
            station.tracks = tracks as string;
            if (download) {
                station.download = true;
            }
        }
        sites.push({ name, url: target ? target.href : '', kind, ...(said ? { description: said } : {}), ...station });
    }
    return sites;
}
