//  The sites a node's owner lists (build_resource_nodes_2.md, 2a), as the
//  hub keeps them: read from the node's /_node/sites.json with its files,
//  each field checked again here whatever the node says, and the last of
//  each kept (node_list.sites), so the owner's panel shows them while the
//  node is off. A site's picture is one of the node's files, fetched,
//  checked and kept as any file is; here it's named by its hash only.

import { clean, iso, link as linkOf, Sha256Re } from './input.ts';

export const MaxSites = 20;
export const MaxItems = 20;
export const MaxSitesBytes = 512 * 1024;

export interface SiteItem {
    title: string;
    link: string | null;
    date: string | null;
}

export interface NodeSite {
    name: string;
    kind: 'feed' | 'picture';
    url: string;
    //  what it is, in its owner's words
    description?: string;
    fetchedAt: string | null;
    problem: string | null;
    //  a feed's
    title?: string;
    items?: SiteItem[];
    //  a picture's, by the hash it's listed under among the node's files
    picture?: { sha256: string; size: number; type: 'image/png' | 'image/jpeg' | 'image/webp' };
}

const NameRe = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/;

//  Plain text, at most |max| characters, or null
function plain(v: unknown, max: number): string | null {
    return 'string' === typeof v ? (clean(v, max, { spaces: true }) ?? '') : null;
}

//  A link to open: http or https, no sign-in in it, at most 600
function link(v: unknown, https = false): string | null {
    return linkOf(v, !https);
}

//  What a node said of its sites, checked: what can't be read is left out
export function sitesOf(raw: unknown): NodeSite[] {
    const list = (raw as { sites?: unknown } | null)?.sites;
    if (!Array.isArray(list)) {
        return [];
    }
    const out: NodeSite[] = [];
    for (const s of list.slice(0, MaxSites)) {
        const r = (s ?? {}) as Record<string, unknown>;
        const name = 'string' === typeof r.name && NameRe.test(r.name) ? r.name : null;
        const kind = 'feed' === r.kind || 'picture' === r.kind ? r.kind : null;
        const url = link(r.url, true);
        if (!name || !kind || !url || out.some(x => x.name === name)) {
            continue;
        }
        const site: NodeSite = { name, kind, url, fetchedAt: iso(r.fetchedAt), problem: plain(r.problem, 200) || null };
        const description = plain(r.description, 300);
        if (description) {
            site.description = description;
        }
        if ('feed' === kind && Array.isArray(r.items)) {
            site.title = plain(r.title, 200) ?? '';
            site.items = r.items.slice(0, MaxItems).map(i => {
                const item = (i ?? {}) as Record<string, unknown>;
                return { title: plain(item.title, 200) || '(untitled)', link: link(item.link), date: iso(item.date) };
            });
        }
        const p = (r.picture ?? null) as Record<string, unknown> | null;
        if (
            'picture' === kind &&
            p &&
            'string' === typeof p.sha256 &&
            Sha256Re.test(p.sha256) &&
            Number.isSafeInteger(p.size) &&
            (p.size as number) > 0 &&
            ('image/png' === p.type || 'image/jpeg' === p.type || 'image/webp' === p.type)
        ) {
            site.picture = { sha256: p.sha256, size: p.size as number, type: p.type };
        }
        out.push(site);
    }
    return out;
}
