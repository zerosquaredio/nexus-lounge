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
    kind: 'feed' | 'picture' | 'station';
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
    //  a station's (node 1.1; resource_node.md §1.2): the hub's places it's
    //  offered in (WithMe: wherever its node's owner is), its credit, and
    //  whether it's on the air and what's on, as its status said
    rooms?: string[];
    credit?: string;
    live?: boolean | null;
    playing?: string | null;
}

export const WithMe = 'with me';
const RoomRe = /^[a-z0-9][a-z0-9_-]{0,63}$/;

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
        const kind = 'feed' === r.kind || 'picture' === r.kind || 'station' === r.kind ? r.kind : null;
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
        if ('station' === kind) {
            site.rooms = Array.isArray(r.rooms) ? [...new Set(r.rooms.slice(0, 20).filter((x): x is string => 'string' === typeof x && (WithMe === x || RoomRe.test(x))))] : [];
            const credit = plain(r.credit, 200);
            if (credit) {
                site.credit = credit;
            }
            site.live = 'boolean' === typeof r.live ? r.live : null;
            site.playing = plain(r.playing, 200) || null;
        }
        out.push(site);
    }
    return out;
}
