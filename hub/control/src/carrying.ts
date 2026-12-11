//  Carrying (build_building.md §10, step 10a): where a built thing is
//  when it isn't where it was built. Building sets a thing's home (its
//  place, position, facing and lean); in play it may lie elsewhere or be
//  in someone's hand, kept here apart from its home and across a restart.
//  A thing with no row here is at home. Building.ts decides who may take
//  what and where it may go; this keeps where it is.

import type { DatabaseSync } from 'node:sqlite';
import { point, type Point } from './space.ts';

//  a thing left away from home goes home after this (build_mobs.md §8)
export const AwayMs = 24 * 60 * 60_000;
//  how near one must stand to pick a thing up; farther, one walks to it
export const ReachM = 1.5;

export interface Loose {
    //  the instance's id: i12
    id: string;
    place: string;
    at: Point;
    facing: number;
    //  who holds it (a DID), or null: it lies at |at|
    held: string | null;
    //  when it was last taken or put down (ms)
    since: number;
}

type Row = { id: string; place: string; at: string; facing: number; held: string | null; since: number };
const looseOf = (r: Row): Loose => {
    const a = JSON.parse(r.at) as { x: number; y?: number; z: number };
    return { id: r.id, place: r.place, at: point(a.x, a.z, a.y ?? 0), facing: r.facing, held: r.held, since: r.since };
};

export class LooseThings {
    db: DatabaseSync;

    constructor(db: DatabaseSync) {
        this.db = db;
    }

    all(): Loose[] {
        return (this.db.prepare('SELECT * FROM world_loose ORDER BY since').all() as Row[]).map(looseOf);
    }

    get(id: string): Loose | null {
        const r = this.db.prepare('SELECT * FROM world_loose WHERE id = ?').get(id) as Row | undefined;
        return r ? looseOf(r) : null;
    }

    //  What |did| holds, if anything (one thing at a time)
    heldBy(did: string): Loose | null {
        const r = this.db.prepare('SELECT * FROM world_loose WHERE held = ?').get(did) as Row | undefined;
        return r ? looseOf(r) : null;
    }

    //  Those lying or held in |place|
    in(place: string): Loose[] {
        return (this.db.prepare('SELECT * FROM world_loose WHERE place = ?').all(place) as Row[]).map(looseOf);
    }

    set(l: Loose): void {
        this.db
            .prepare(
                'INSERT INTO world_loose (id, place, at, facing, held, since) VALUES (?, ?, ?, ?, ?, ?) ' +
                    'ON CONFLICT (id) DO UPDATE SET place = excluded.place, at = excluded.at, facing = excluded.facing, held = excluded.held, since = excluded.since'
            )
            .run(l.id, l.place, JSON.stringify({ x: l.at.x, y: l.at.y ?? 0, z: l.at.z }), l.facing, l.held, l.since);
    }

    //  Home again: no longer loose. Returns whether it was
    forget(id: string): boolean {
        return Number(this.db.prepare('DELETE FROM world_loose WHERE id = ?').run(id).changes) > 0;
    }
}
