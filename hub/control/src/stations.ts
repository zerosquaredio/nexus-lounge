//  The stations a room has on offer (resource_node.md §1.2): radio streams
//  that nodes in it offer, for a player there (the Workshop's radio) to
//  step through. A station is offered in a hub's place when its node is
//  connected and its owner names the place (or "with me", wherever they
//  are now: their deck), the place lets that node offer things, and its
//  stream is on a site the hub's admin allows (space.streamHosts). The
//  stream itself goes from the station straight to each listener's browser,
//  never through the node or the hub.

import type { HubConfig } from './config.ts';
import { WithMe, type NodeSite } from './node_sites.ts';
import type { Bbs } from './registry.ts';
import type { Place } from './world.ts';

//  whose node it is, for its wire's colours: the hub's own node, a
//  board's, or a person's (their deck)
export type NodeOf = 'hub' | 'board' | 'person';

export interface RoomStation {
    //  <node>/<name>
    id: string;
    //  its node, as a leaf (leaf:<name>), whose it is, and its owner's DID
    //  when it's offered where they are (their deck carries it)
    node: string;
    of: NodeOf;
    with?: string;
    name: string;
    url: string;
    credit?: string;
    live: boolean | null;
    playing: string | null;
}

export interface StationDeps {
    config: Pick<HubConfig, 'space' | 'nodes'>;
    nodes: () => Bbs[];
    sites: (node: string) => NodeSite[];
    place: (id: string) => Place | null;
    //  where someone is now, by their DID: a place's id
    whereIs: (did: string) => string | null;
}

//  Whether a place lets |node| offer things there
export function offersIn(place: Place | null, node: string): boolean {
    return !!place?.offers && ('any' === place.offers || place.offers.includes(node));
}

//  A stream's address on a site the admin allows, else null
export function allowedStream(url: string, hosts: readonly string[]): string | null {
    try {
        const u = new URL(url);
        return 'https:' === u.protocol && !u.username && !u.password && hosts.includes(u.hostname.toLowerCase()) ? u.href : null;
    } catch {
        return null;
    }
}

//  Each zone's stations (zone:<place>), in a fixed order: by node, then name
export function stationsByZone(deps: StationDeps): Map<string, RoomStation[]> {
    const out = new Map<string, RoomStation[]>();
    const hosts = deps.config.space.streamHosts;
    if (!hosts.length) {
        return out;
    }
    for (const node of deps.nodes()) {
        if ('node' !== node.kind || 'active' !== node.state || !node.connected) {
            continue;
        }
        const of: NodeOf = node.name === deps.config.nodes.hubNode ? 'hub' : 'person';
        for (const s of deps.sites(node.name)) {
            const url = 'station' === s.kind ? allowedStream(s.url, hosts) : null;
            if (!url) {
                continue;
            }
            const rooms = new Map<string, string | undefined>();
            for (const r of s.rooms ?? []) {
                if (WithMe === r) {
                    const here = deps.whereIs(node.sysopDid);
                    if (here) {
                        rooms.set(here, node.sysopDid);
                    }
                } else if (!rooms.has(r)) {
                    rooms.set(r, undefined);
                }
            }
            for (const [place, carried] of rooms) {
                if (!offersIn(deps.place(place), node.name)) {
                    continue;
                }
                const zone = `zone:${place}`;
                const list = out.get(zone) ?? [];
                list.push({
                    id: `${node.name}/${s.name}`,
                    node: `leaf:${node.name}`,
                    of,
                    ...(carried ? { with: carried } : {}),
                    name: s.name,
                    url,
                    ...(s.credit ? { credit: s.credit } : {}),
                    live: s.live ?? null,
                    playing: s.playing ?? null,
                });
                out.set(zone, list);
            }
        }
    }
    for (const list of out.values()) {
        list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    return out;
}

//  A player's station after |step| (1 next, -1 previous) from |tuned|, in
//  |ids|; the first where it's not among them
export function stepStation(ids: readonly string[], tuned: string | undefined, step: number): string | undefined {
    if (!ids.length) {
        return undefined;
    }
    const at = tuned ? ids.indexOf(tuned) : -1;
    if (at < 0) {
        return ids[0];
    }
    return ids[(at + step + ids.length * 2) % ids.length];
}
