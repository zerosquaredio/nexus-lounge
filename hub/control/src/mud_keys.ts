//  MUD clients' keys (build_mud_clients.md): personal, for one board's MUD
//  (named by its portal), made at the hub by someone who may go through
//  that portal. Shown once; only the hash is kept. Making one again
//  replaces it; removing it, or the board, ends it.
//
//  A key only says who. Whether they may still go in is checked by the
//  gate at every connection (mud_gate.ts), against the room's list.

import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Moderation } from './moderation.ts';
import { hashToken } from './tokens.ts';

export const MudKeyPrefix = 'mud_';
//  the hub's page for someone's key to a board's MUD (site.ts)
export const MudPagePath = '/mud';
//  what a key looks like, so a line that can't be one isn't looked up
export const MudKeyRe = /^mud_[A-Za-z0-9_-]{32}$/;

export interface MudKey {
    id: number;
    did: string;
    bbs: string;
    portal: string;
    madeAt: string;
    usedAt: string | null;
}

interface Row {
    id: number;
    did: string;
    bbs: string;
    portal: string;
    made_at: string;
    used_at: string | null;
}

const toKey = (r: Row): MudKey => ({
    id: r.id,
    did: r.did,
    bbs: r.bbs,
    portal: r.portal,
    madeAt: r.made_at,
    usedAt: r.used_at,
});

export class MudKeys {
    db: DatabaseSync;
    now: () => Date;
    moderation: Moderation;
    private ended: ((id: number) => void)[] = [];

    constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
        this.db = db;
        this.now = now;
        this.moderation = new Moderation(db, () => now().getTime());
    }

    //  Told when a key ends here (replaced or removed), so the gate closes
    //  what was opened with it at once. Ends made by another process
    //  (hubctl) are found by the gate's own check, within a minute
    onEnded(listener: (id: number) => void): void {
        this.ended.push(listener);
    }

    private tell(id: number): void {
        for (const listener of this.ended) {
            listener(id);
        }
    }

    //  A new key for |did| at |bbs|'s MUD through |portal|, in place of any
    //  they had: the key itself, shown once
    make(did: string, bbs: string, portal: string): { key: string; made: MudKey } {
        const key = `${MudKeyPrefix}${randomBytes(24).toString('base64url')}`;
        const old = this.mine(did, bbs, portal);
        const stamp = this.now().toISOString();
        this.db.exec('BEGIN');
        try {
            if (old) {
                this.db.prepare('DELETE FROM mud_key WHERE id = ?').run(old.id);
            }
            this.db
                .prepare('INSERT INTO mud_key (hash, did, bbs, portal, made_at) VALUES (?, ?, ?, ?, ?)')
                .run(hashToken(key), did, bbs, portal, stamp);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        if (old) {
            this.tell(old.id);
        }
        return { key, made: this.mine(did, bbs, portal)! };
    }

    //  The key someone gave, if it is one
    find(key: string): MudKey | null {
        if (!MudKeyRe.test(key)) {
            return null;
        }
        const row = this.db.prepare('SELECT * FROM mud_key WHERE hash = ?').get(hashToken(key)) as Row | undefined;
        return row ? toKey(row) : null;
    }

    get(id: number): MudKey | null {
        const row = this.db.prepare('SELECT * FROM mud_key WHERE id = ?').get(id) as Row | undefined;
        return row ? toKey(row) : null;
    }

    //  |did|'s key for |bbs|'s MUD through |portal|, if they have one
    mine(did: string, bbs: string, portal: string): MudKey | null {
        const row = this.db
            .prepare('SELECT * FROM mud_key WHERE did = ? AND bbs = ? AND portal = ?')
            .get(did, bbs, portal) as Row | undefined;
        return row ? toKey(row) : null;
    }

    //  Everyone's, or one person's, or one board's
    list(filter: { did?: string; bbs?: string } = {}): MudKey[] {
        const where: string[] = [];
        const args: string[] = [];
        if (filter.did) {
            where.push('did = ?');
            args.push(filter.did);
        }
        if (filter.bbs) {
            where.push('bbs = ?');
            args.push(filter.bbs);
        }
        const sql = `SELECT * FROM mud_key${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY bbs, portal, made_at`;
        return (this.db.prepare(sql).all(...args) as unknown as Row[]).map(toKey);
    }

    used(id: number): void {
        this.db.prepare('UPDATE mud_key SET used_at = ? WHERE id = ?').run(this.now().toISOString(), id);
    }

    //  The key gone: by its owner (on their page), or taken back by an admin
    //  (logged); what was removed, or null
    remove(id: number, byAdmin = false): MudKey | null {
        const key = this.get(id);
        if (!key) {
            return null;
        }
        this.db.prepare('DELETE FROM mud_key WHERE id = ?').run(id);
        if (byAdmin) {
            this.moderation.log('mud-key-revoke', key.bbs, `#${id} ${key.did} ${key.portal}`);
        }
        this.tell(id);
        return key;
    }
}
