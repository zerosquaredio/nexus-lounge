//  What someone says of the files on their own node, on its page (/node, hub
//  plan H55): a title, maker, licence or description, tags of their own, and tags hidden
//  everywhere. The node keeps it (its corrections.ts; node 1.9), so it
//  outlives this hub's copy of the list; the hub passes on only what they
//  changed, and reads the list again.

import type { HubConfig } from './config.ts';
import { Limiter } from './limiter.ts';
import { fileLink, fileTag } from './node_about.ts';
import type { NodeFiles } from './node_files.ts';
import { HideTagPath, nodeFileLink, nodeTagLink } from './node_page.ts';
import type { Registry } from './registry.ts';

//  changes from one person in an hour
const PerHour = 600;

export interface NodeDescribesDeps {
    config: Pick<HubConfig, 'nodes'>;
    registry: Registry;
    files: NodeFiles;
    now?: () => number;
}

//  Where to go on to; or why not, and the page to say it on
export type Described = { to: string } | { status: number; why: string; query: URLSearchParams };

const tagsIn = (written: string): string[] => [...new Set(written.split(/[,\n]/).map(fileTag).filter(Boolean))];

//  What |form| changes, against what it was filled with when it was sent
//  out: so a suggestion made since then isn't taken for one refused
export function changesIn(form: URLSearchParams): [string, string][] {
    if (form.has('reset')) {
        return [['reset', 'true']];
    }
    const out: [string, string][] = [];
    for (const k of ['title', 'by', 'licence', 'description', 'source', 'changes']) {
        const v = (form.get(k) ?? '').trim();
        if (form.has(k) && v !== (form.get(`was-${k}`) ?? '').trim()) {
            out.push([k, v]);
        }
    }
    const was = tagsIn(form.get('was-tags') ?? '');
    const tags = form.has('tags') ? tagsIn(form.get('tags')!) : was;
    return [
        ...out,
        ...tags.filter(t => !was.includes(t)).map((t): [string, string] => ['add', t]),
        ...was.filter(t => !tags.includes(t)).map((t): [string, string] => ['remove', t]),
    ];
}

export class NodeDescribes {
    private deps: NodeDescribesDeps;
    private limit: Limiter;

    constructor(deps: NodeDescribesDeps) {
        this.deps = deps;
        this.limit = new Limiter(PerHour, 60 * 60 * 1000, deps.now ?? Date.now);
    }

    //  |did|'s |form|, sent to DescribePath or HideTagPath
    async take(path: string, did: string, form: URLSearchParams): Promise<Described> {
        const { config, registry, files } = this.deps;
        const about = HideTagPath === path;
        const file = (form.get('file') ?? '').slice(0, 512);
        const tag = fileTag(form.get('tag'));
        const hide = 'show' !== form.get('do');
        const query = new URLSearchParams(!about && file ? { file } : about && tag && hide ? { tag } : {});
        const no = (status: number, why: string): Described => ({ status, why, query });
        const node = config.nodes.enabled ? registry.leavesOf(did).find(l => 'node' === l.kind && l.sysopDid === did) : null;
        if (!node || 'active' !== node.state) {
            return no(403, 'You have no node here.');
        }
        if (!node.connected) {
            return no(409, "Your node isn't connected, and it's what keeps this: try again once it is.");
        }
        if (null === files.hiddenTags(node.name)) {
            return no(409, "Your node's program is too old for this, or has only just connected.");
        }
        if (!this.limit.allow(did)) {
            return no(429, 'Too many changes in an hour. Try again later.');
        }
        let said: [string, string][];
        if (about) {
            if (!tag) {
                return no(400, 'Say which tag.');
            }
            said = [['tag', tag], ['hidden', String(hide)]];
        } else {
            const sha256 = form.get('sha256') ?? '';
            if (!files.files(node.name).some(f => f.path === file && f.sha256 === sha256)) {
                return no(409, 'That file has changed or moved since the page was opened. Here it is as it is now, if it’s still there.');
            }
            said = changesIn(form);
            if (!said.length) {
                return { to: nodeFileLink(file) };
            }
            const from = said.find(([k]) => 'source' === k)?.[1];
            if (from && !fileLink(from)) {
                return no(400, 'Where it’s from must be a web address beginning https://, or left empty.');
            }
            said.push(['path', file], ['sha256', sha256]);
        }
        const why = await files.describe(node, about ? 'hideTag' : 'describeFile', said);
        if (why) {
            return no(422, `Your node didn't keep it: ${why}.`);
        }
        await files.readList(node);
        return { to: about ? (hide ? nodeTagLink('') : nodeTagLink(tag)) : nodeFileLink(file, true) };
    }
}
