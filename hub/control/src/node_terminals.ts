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

export interface TerminalFile {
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
    //  why it lists nothing, where that isn't its rules
    note?: string;
}

export interface TerminalView {
    thing: string;
    title: string;
    drives: TerminalDrive[];
}

export interface NodeTerminalsDeps {
    nodeFiles: Pick<NodeFiles, 'files' | 'sharedWith'>;
    leaves: () => Pick<Bbs, 'name' | 'kind' | 'sysopDid' | 'connected' | 'lastConnectedAt'>[];
    //  the hub's own node's name, if it has one
    hubNode: string | null;
    //  where someone is: a place's id, or null
    placeOf: (did: string) => string | null;
    //  the things in a zone (built things, a board's objects and mobs)
    thingsIn: (zone: string) => Entity[];
    //  a zone as the links read it (its stations and screens)
    zone: (zone: string) => Entity;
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
        return { thing, title: t.title ?? 'A node terminal', drives: opens.map(n => this.drive(did, n)) };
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
                  .map(f => ({ path: f.path, sha256: f.sha256, size: f.size, form: f.form!, url: urlOf(f.form!, f.sha256) }))
            : this.deps.nodeFiles
                  .sharedWith(did, leaf.sysopDid)
                  .filter(f => f.node === leaf.name && !f.path.startsWith('@'))
                  .map(f => ({ path: f.path, sha256: f.sha256, size: f.size, form: f.form, url: urlOf(f.form, f.sha256) }));
        return { node, ids, title, own, online: leaf.connected, ...since, files };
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
                    .map(f => `${f.path} (${f.form}, ${size(f.size)})`)
                    .join('; ')}${d.files.length > 30 ? `; and ${d.files.length - 30} more` : ''}.`;
            }),
        ].join('\n');
    }
}
