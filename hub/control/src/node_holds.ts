//  What the hub keeps back from others of what's on people's nodes. The files
//  are on their owner's own machine, so the hub can't take them down: it can
//  only not show them. By steps, each undone as easily:
//    - a file blocked by its hash (asset_blocks.ts): from no node, to nobody;
//    - a folder or a file of one node held back: its owner alone has it;
//    - the whole node on probation (held back by no path): connected, and its
//      owner's as ever, but nothing of it reaches anyone else;
//    - then suspended, removed or banned, as any system (registry.ts).
//  Read by the running hub at each question, so what the admin does, on the
//  page or by hubctl, holds at once. Its owner is shown each, with the reason.

import type { DatabaseSync } from 'node:sqlite';
import { type ArtOnHub, MaxBlockReason } from './asset_blocks.ts';
import { HubError } from './errors.ts';
import { plain } from './input.ts';
import { Moderation } from './moderation.ts';

//  Conditions for a query over node_file f: not blocked for everyone; and not
//  held back from those who aren't its owner
export const NotBlocked = 'NOT EXISTS (SELECT 1 FROM asset_block k WHERE k.sha256 = f.sha256)';
export const NotHeld = `NOT EXISTS (SELECT 1 FROM node_hold h WHERE h.node = f.node
    AND (h.path = '' OR h.path = f.path OR substr(f.path, 1, length(h.path) + 1) = h.path || '/'))`;

export interface NodeHold {
    node: string;
    //  a folder or a file as its list names it; '' for the whole node
    path: string;
    reason: string;
    heldAt: string;
}

export class NodeHolds {
    private db: DatabaseSync;
    private now: () => number;

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
    }

    //  |path| as a list names it: no slash at its ends
    private static path(typed: string): string {
        const path = typed.trim().replace(/^\/+|\/+$/g, '');
        if (path.length > 512 || /[\p{Cc}\p{Cf}]/u.test(path)) {
            throw new HubError('usage', 'Name a folder or a file as the node lists it, such as objects/lamps or objects/lamps/red.glb');
        }
        return path;
    }

    hold(node: string, typed: string, reason: string): NodeHold {
        const path = NodeHolds.path(typed);
        const why = plain(reason);
        if (why.length > MaxBlockReason) {
            throw new HubError('usage', `A reason can be up to ${MaxBlockReason} characters`);
        }
        if (!this.db.prepare("SELECT 1 FROM bbs WHERE name = ? AND kind = 'node'").get(node)) {
            throw new HubError('not-found', `No node called ${node}`);
        }
        const heldAt = new Date(this.now()).toISOString();
        this.db.prepare('INSERT OR REPLACE INTO node_hold (node, path, reason, held_at) VALUES (?, ?, ?, ?)').run(node, path, why, heldAt);
        new Moderation(this.db, this.now).log('node-hold', path ? `${node}: ${path}` : node, why);
        return { node, path, reason: why, heldAt };
    }

    release(node: string, typed: string): boolean {
        const path = NodeHolds.path(typed);
        const changed = this.db.prepare('DELETE FROM node_hold WHERE node = ? AND path = ?').run(node, path).changes > 0;
        if (changed) {
            new Moderation(this.db, this.now).log('node-release', path ? `${node}: ${path}` : node, '');
        }
        return changed;
    }

    list(node?: string): NodeHold[] {
        return this.db
            .prepare('SELECT node, path, reason, held_at AS heldAt FROM node_hold WHERE ? IS NULL OR node = ? ORDER BY node, path')
            .all(node ?? null, node ?? null) as unknown as NodeHold[];
    }

    //  Whether nothing of |node| reaches anyone but its owner
    onProbation(node: string): boolean {
        return !!this.db.prepare("SELECT 1 FROM node_hold WHERE node = ? AND path = ''").get(node);
    }
}

//  What nodes share with others, blocked and held back too, as the admin's
//  list of art (artOnHub) has the rest: of |node| alone, or with |sha256|
//  alone, where given. What a node keeps to its owner isn't the admin's to see.
export function sharedOnNodes(db: DatabaseSync, only: { node?: string; sha256?: string } = {}): (ArtOnHub & { node: string; path: string; state: 'shown' | 'blocked' | 'held' })[] {
    const rows = db
        .prepare(
            `SELECT f.node, f.path, f.sha256, ${NotBlocked} AS open, ${NotHeld} AS free
             FROM node_file f JOIN bbs b ON b.name = f.node
             WHERE (? IS NULL OR f.node = ?) AND (? IS NULL OR f.sha256 = ?)
               AND EXISTS (SELECT 1 FROM json_each(f.for_dids) WHERE value != b.sysop_did)
             ORDER BY f.node, f.path`
        )
        .all(only.node ?? null, only.node ?? null, only.sha256 ?? null, only.sha256 ?? null) as { node: string; path: string; sha256: string; open: number; free: number }[];
    return rows.map(r => ({
        owner: `shared from the node ${r.node}`,
        name: r.path,
        id: r.sha256,
        files: [r.sha256],
        node: r.node,
        path: r.path,
        state: !r.open ? 'blocked' : r.free ? 'shown' : 'held',
    }));
}
