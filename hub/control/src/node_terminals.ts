//  Node terminals (resource_node.md §1.2): things in a room through which
//  anyone there uses the nodes merged into its node interface, those its
//  owner chose. Step 1, the hub's default view, which a terminal's own
//  interface may take the place of later: each node it opens a drive,
//  listing what that node shares with the one using it, by that node's
//  own rules (all of it, where the node is theirs). The trusted parts
//  (offers, permissions, sign-ins) stay the hub's either way.

import type { Bbs } from './registry.ts';
import { linksOf, type Entity } from './live.ts';
import type { NodeFiles } from './node_files.ts';
import { saidOfFile, type FileSaid } from './node_about.ts';
import { creditOf } from './chooser_page.ts';
import type { KeptGallery } from './library_import.ts';
import { assetUrl, type LibraryName, type OfferedLook } from './looks.ts';

export interface TerminalFile extends FileSaid {
    path: string;
    sha256: string;
    size: number;
    form: string;
    url: string;
}

export interface TerminalDrive {
    //  the node as the links name it: hub, or leaf:<name>
    node: string;
    //  every name the wires give it (the hub's own node is hub on built
    //  things' wires, leaf:<name> on what it offers)
    ids: string[];
    title: string;
    own: boolean;
    online: boolean;
    //  connected since, while it is (ISO time)
    since?: string;
    files: TerminalFile[];
    //  what its node says of the folders they're in, by path
    folders?: Record<string, string>;
    //  why it lists nothing, where that isn't its rules
    note?: string;
    //  the hub's library: open to all, nothing in it copied to a node yet
    library?: true;
}

export interface TerminalView {
    thing: string;
    title: string;
    drives: TerminalDrive[];
}

export interface NodeTerminalsDeps {
    nodeFiles: Pick<NodeFiles, 'files' | 'sharedWith' | 'folderWords'>;
    leaves: () => Pick<Bbs, 'name' | 'kind' | 'sysopDid' | 'connected' | 'lastConnectedAt'>[];
    //  the hub's own node's name, if it has one
    hubNode: string | null;
    //  where someone is: a place's id, or null
    placeOf: (did: string) => string | null;
    //  the things in a zone (built things, a board's objects and mobs)
    thingsIn: (zone: string) => Entity[];
    //  a zone as the links read it (its stations and screens)
    zone: (zone: string) => Entity;
    //  the hub's library as files in folders (libraryFiles), shown as a
    //  drive of its own on a terminal opening the hub's node
    library?: () => TerminalFile[];
}

//  a file's address for the one it's shared with: a model in the hub's viewer
const urlOf = (form: string, sha256: string) => ('model' === form ? `/node/model/${sha256}` : `/node/files/${sha256}`);

export class NodeTerminals {
    private readonly deps: NodeTerminalsDeps;

    constructor(deps: NodeTerminalsDeps) {
        this.deps = deps;
    }

    //  |thing|'s drives for |did|, who must be in its room; a string says why not
    view(did: string, thing: string): TerminalView | string {
        const place = this.deps.placeOf(did);
        const zone = place ? `zone:${place}` : null;
        const things = zone ? this.deps.thingsIn(zone) : [];
        const t = things.find(e => e.id === thing) as { id: string; title?: string; terminal?: unknown } | undefined;
        if (!t) {
            return place ? "There's no node terminal by that name here." : 'Go to its room to use it.';
        }
        if (!t.terminal) {
            return "That isn't a node terminal.";
        }
        const opens = linksOf([this.deps.zone(zone!), ...things]).find(l => l.from === thing && 'terminal' === l.kind)?.nodes ?? [];
        const drives = opens.map(n => this.drive(did, n));
        //  the hub's library, beside the hub's own node (the owner's,
        //  2026-12-21)
        const hub = this.deps.hubNode;
        if (this.deps.library && opens.some(n => 'hub' === n || (hub && n === `leaf:${hub}`))) {
            drives.push({ node: 'library', ids: [], title: "The hub's library", own: false, online: true, files: this.deps.library(), library: true });
        }
        return { thing, title: t.title ?? 'A node terminal', drives };
    }

    //  one node it opens, as a drive for |did|
    private drive(did: string, node: string): TerminalDrive {
        const hub = this.deps.hubNode;
        const name = 'hub' === node ? hub : node.replace(/^leaf:/, '');
        const ids = name && name === hub ? ['hub', `leaf:${hub}`] : [node];
        const leaf = name ? this.deps.leaves().find(l => l.name === name) : undefined;
        const title = name && name === hub ? "The hub's own node" : (name ?? "The hub's own node");
        if (!leaf) {
            return { node, ids, title, own: false, online: false, files: [], note: 'hub' === node ? 'The hub has no node of its own yet.' : 'Not a node the hub knows.' };
        }
        if ('node' !== leaf.kind) {
            return { node, ids, title, own: false, online: leaf.connected, files: [], note: "A board: its files aren't reached through terminals yet." };
        }
        const own = leaf.sysopDid === did;
        const since = leaf.connected && leaf.lastConnectedAt ? { since: leaf.lastConnectedAt } : {};
        const files = own
            ? this.deps.nodeFiles
                  .files(leaf.name)
                  .filter(f => !f.path.startsWith('@') && f.form && !f.problem)
                  .map(f => ({ path: f.path, sha256: f.sha256, size: f.size, form: f.form!, url: urlOf(f.form!, f.sha256), ...saidOfFile(f.about) }))
            : this.deps.nodeFiles
                  .sharedWith(did, leaf.sysopDid)
                  .filter(f => f.node === leaf.name && !f.path.startsWith('@'))
                  .map(f => ({ path: f.path, sha256: f.sha256, size: f.size, form: f.form, url: urlOf(f.form, f.sha256), ...(f.credit ? { credit: f.credit } : {}), ...(f.description ? { description: f.description } : {}) }));
        const folders = this.deps.nodeFiles.folderWords(leaf.name, files.map(f => f.path));
        return { node, ids, title, own, online: leaf.connected, ...since, files, ...(Object.keys(folders).length ? { folders } : {}) };
    }

    //  The same in words, for the text views (the door's `use TERMINAL`)
    text(did: string, thing: string): string {
        const v = this.view(did, thing);
        if ('string' === typeof v) {
            return v;
        }
        const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${Math.round(n / 104857.6) / 10} MB`);
        return [
            `${v.title} opens ${v.drives.length} ${1 === v.drives.length ? 'drive' : 'drives'}.`,
            ...v.drives.map(d => {
                const head = `${d.title}${d.own ? ' (yours)' : ''}${d.online ? '' : ' (away)'}`;
                if (d.note) {
                    return `${head}: ${d.note}`;
                }
                if (!d.files.length) {
                    return `${head}: ${d.own ? 'nothing on it the hub can open' : 'nothing on it is shared with you'}.`;
                }
                return `${head}: ${d.files
                    .slice(0, 30)
                    .map(f => `${f.path} (${f.form}, ${size(f.size)}${f.credit ? `; ${f.credit}` : ''})`)
                    .join('; ')}${d.files.length > 30 ? `; and ${d.files.length - 30} more` : ''}.`;
            }),
        ].join('\n');
    }
}

//  The hub's library as files in folders (the owner's, 2026-12-21): each
//  model where its galleries put it, a heading a folder and a deeper one a
//  folder within it (a gallery's included files); a model in no gallery
//  under Unsorted, the looks people wear under Avatars, floors' and walls'
//  pictures under Surfaces. Only what the library offers everyone
//  (reviewed, not blocked), each once, where it's first listed
export function libraryFiles(galleries: KeptGallery[], library: LibraryName[], offered: OfferedLook[], blocked?: (sha256: string) => boolean): TerminalFile[] {
    const out: TerminalFile[] = [];
    const seen = new Set<string>();
    const named = new Map(library.map(l => [l.name, l]));
    const clean = (s: string) => s.replace(/[/\\]+/g, '-').trim() || 'untitled';
    const add = (folders: string[], title: string, sha256: string, size: number, form: string, look: Parameters<typeof creditOf>[0]) => {
        if (seen.has(sha256) || blocked?.(sha256)) {
            return;
        }
        seen.add(sha256);
        out.push({ path: [...folders.map(clean), clean(title)].join('/'), sha256, size, form, url: 'model' === form ? libraryModelUrl(sha256) : assetUrl(sha256), ...(look.credit ? { credit: creditOf(look).credit! } : {}) });
    };
    for (const g of galleries) {
        const stack: string[] = [];
        for (const item of g.items) {
            if ('heading' === item.kind) {
                const level = item.level ?? 0;
                stack.length = Math.min(stack.length, level);
                stack[level] = item.heading;
                continue;
            }
            const look = item.look;
            const folders = stack.filter(Boolean);
            //  by name and number, as a reference (library:NAME#N, its
            //  default without one) or a file's hash
            const ref = 'ref' in look ? /^library:(.+?)(?:#(\d+))?$/.exec(look.ref) : null;
            const hash = 'ref' in look && look.ref.startsWith('hash:') ? look.ref.slice(5) : 'offered' in look ? look.offered : null;
            const name = 'library' in look ? look.library : ref ? ref[1]! : null;
            const l = name ? named.get(name) : undefined;
            const n = 'library' in look ? look.n : ref ? (ref[2] ? Number(ref[2]) : (l?.default ?? 1)) : 0;
            const v = l?.variants.find(x => x.n === n) ?? (hash ? library.flatMap(x => x.variants).find(x => x.sha256 === hash) : undefined);
            if (v && 'model' === v.kind && 'reviewed' === v.status) {
                add(folders, item.title, v.sha256, v.size, 'model', v);
            } else if (hash) {
                const o = offered.find(x => x.sha256 === hash);
                if (o) {
                    add(folders, item.title, o.sha256, o.size, 'model', o);
                }
            }
        }
    }
    for (const l of library) {
        for (const v of l.variants) {
            if ('reviewed' !== v.status) {
                continue;
            }
            const title = l.variants.length > 1 ? `${l.name} ${v.n}` : l.name;
            if ('model' === v.kind) {
                add(['Unsorted'], title, v.sha256, v.size, 'model', v);
            } else {
                add(['Surfaces', l.suits.includes('floor') ? 'Floors' : 'Walls'], `${title} (${v.words})`, v.sha256, v.size, 'image', v);
            }
        }
    }
    for (const o of offered) {
        add(['Avatars'], o.title, o.sha256, o.size, 'model', o);
    }
    return out;
}

//  a library model in the hub's viewer
export const libraryModelUrl = (sha256: string): string => `/space/library/model/${sha256}`;
