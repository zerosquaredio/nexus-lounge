//  Where people stood, kept across a restart: put back as having left when
//  the hub stopped (or when they did), for as long as the world remembers
//  someone who left (world.ts, RememberMs).
//
//  Someone walking and turning changes where they stand ten times a second,
//  and each write waits for the disk; so the latest of each is held here and
//  written together every couple of seconds, and at once as they leave.

import type { DatabaseSync } from 'node:sqlite';
import { RememberMs, type Standing, type World } from './world.ts';

const WriteMs = 2_000;
//  the privacy notice says those who left more than half an hour ago go
const SweepMs = 5 * 60_000;

export class Standings {
    private db: DatabaseSync;
    private world: World;
    private now: () => number;
    //  those not written yet: how each stands, and when they left if they did
    private waiting = new Map<string, { standing: Standing; left: number | null }>();
    private timer: NodeJS.Timeout | null = null;

    constructor(db: DatabaseSync, world: World, now: () => number) {
        this.db = db;
        this.world = world;
        this.now = now;
        this.recall();
        setInterval(() => this.quietly(() => this.sweep(this.now())), SweepMs).unref();
        world.listeners.push(m => {
            const standing = m.to ?? m.from;
            if (standing) {
                this.waiting.set(m.did, { standing, left: m.to ? null : this.now() });
                if (!m.to) {
                    this.write();
                } else if (!this.timer) {
                    this.timer = setTimeout(() => this.write(), WriteMs);
                    this.timer.unref();
                }
            }
        });
    }

    private recall(): void {
        const started = this.now();
        for (const row of this.db.prepare('SELECT did, standing, left_at FROM world_standing').all() as { did: string; standing: string; left_at: number | null }[]) {
            try {
                this.world.recall(row.did, JSON.parse(row.standing) as Standing, row.left_at ?? started);
            } catch {
                //  unreadable: they start at the entrance
            }
        }
        this.db.prepare('DELETE FROM world_standing WHERE COALESCE(left_at, ?) < ?').run(started, started - RememberMs);
    }

    private sweep(now: number): void {
        this.db.prepare('DELETE FROM world_standing WHERE left_at IS NOT NULL AND left_at < ?').run(now - RememberMs);
    }

    //  What's waiting, written in one go: every couple of seconds, as
    //  someone leaves, and as the hub stops
    write(): void {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (!this.waiting.size) {
            return;
        }
        const rows = [...this.waiting];
        this.waiting.clear();
        this.quietly(() => {
            const keep = this.db.prepare(
                'INSERT INTO world_standing (did, standing, left_at) VALUES (?, ?, ?) ' +
                    'ON CONFLICT (did) DO UPDATE SET standing = excluded.standing, left_at = excluded.left_at'
            );
            //  (someone else's transaction may be open: then within it)
            const own = !this.db.isTransaction;
            if (own) {
                this.db.exec('BEGIN');
            }
            try {
                for (const [did, { standing, left }] of rows) {
                    keep.run(did, JSON.stringify({ ...standing, at: this.world.whereNow(standing), from: null }), left);
                }
            } finally {
                if (own) {
                    this.db.exec('COMMIT');
                }
            }
        });
    }

    //  |did|'s, let go of (their data removed)
    forget(did: string): void {
        this.waiting.delete(did);
        this.db.prepare('DELETE FROM world_standing WHERE did = ?').run(did);
    }

    private quietly(fn: () => void): void {
        try {
            fn();
        } catch {
            //  the registry closed as the hub stopped: what was kept stands
        }
    }
}
