//  The play layer (build_building.md §10, steps 10a and 10b, §10.9): what
//  play imposed on a built thing, kept apart from its defaults (what
//  building set) and across a restart. First where it is when it isn't
//  where it was built: lying elsewhere, in someone's hand, or in the air
//  (its flight); then any attribute play changes (attrs). A thing with no
//  row here is as built. Building.ts decides who may do what; this keeps
//  it.

import type { DatabaseSync } from 'node:sqlite';
import type { Piece } from './physics.ts';
import { point, type Point } from './space.ts';
import type { Lies } from './throwing.ts';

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
    //  when it was last taken or put down, or lands (ms)
    since: number;
    //  thrown (10b): its flight's legs, place by place through gates; and
    //  what play changed of it (later steps: colour, size...)
    play?: Play;
}

export interface Play {
    legs?: PlayLeg[];
    attrs?: Record<string, unknown>;
    //  thrown among what's there (throwing.ts): its middle's height above its
    //  foot, as it flies; and how it lies after, unless it stands, when it was
    //  |scale| times its size
    half?: number;
    lies?: Lies & { scale: number };
}

//  One leg of a flight, in one place: its pieces from |start| (ms since
//  the epoch) to |end|, coming to rest at |at| (or into the next leg)
export interface PlayLeg {
    place: string;
    start: number;
    end: number;
    at: Point;
    pieces: Piece[];
}

type Row = { id: string; place: string; at: string; facing: number; held: string | null; since: number; play: string | null };
const looseOf = (r: Row): Loose => {
    const a = JSON.parse(r.at) as { x: number; y?: number; z: number };
    const play = r.play ? (JSON.parse(r.play) as Play) : null;
    return { id: r.id, place: r.place, at: point(a.x, a.z, a.y ?? 0), facing: r.facing, held: r.held, since: r.since, ...(play ? { play } : {}) };
};

//  The leg of |l|'s flight at |now|, if it's in the air
export function legAt(l: Loose, now: number): PlayLeg | null {
    const legs = l.play?.legs;
    if (!legs?.length || now >= legs[legs.length - 1]!.end) {
        return null;
    }
    let leg = legs[0]!;
    for (const x of legs) {
        if (x.start <= now) {
            leg = x;
        }
    }
    return leg;
}

//  When each place was last reset (§10.4), kept across a restart
export class ResetTimes {
    db: DatabaseSync;

    constructor(db: DatabaseSync) {
        this.db = db;
    }

    get(place: string): number | null {
        const r = this.db.prepare('SELECT at FROM world_reset WHERE place = ?').get(place) as { at: number } | undefined;
        return r ? r.at : null;
    }

    set(place: string, at: number): void {
        this.db.prepare('INSERT INTO world_reset (place, at) VALUES (?, ?) ON CONFLICT (place) DO UPDATE SET at = excluded.at').run(place, at);
    }
}

//  Place |placeId| put back as built (§10.4): every thing not in someone's
//  hands whose home it is (|homes|: instance id to home place), or lying in
//  it, home again; the time kept. Returns those that went
export function resetIn(loose: LooseThings, times: ResetTimes, homes: Map<string, string>, placeId: string, now: number): Loose[] {
    const went: Loose[] = [];
    for (const l of loose.all()) {
        if (l.held || (homes.get(l.id) !== placeId && l.place !== placeId)) {
            continue;
        }
        loose.forget(l.id);
        went.push(l);
    }
    times.set(placeId, now);
    return went;
}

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

    //  What |did| holds, if anything (one thing at a time), not counting
    //  what they hold with a grabber (10d)
    heldBy(did: string): Loose | null {
        return this.allHeldBy(did).find(l => !l.play?.attrs?.grabbed) ?? null;
    }

    //  What |did| holds with a grabber, if anything
    grabbedBy(did: string): Loose | null {
        return this.allHeldBy(did).find(l => !!l.play?.attrs?.grabbed) ?? null;
    }

    allHeldBy(did: string): Loose[] {
        return (this.db.prepare('SELECT * FROM world_loose WHERE held = ?').all(did) as Row[]).map(looseOf);
    }

    //  Those lying or held in |place|
    in(place: string): Loose[] {
        return (this.db.prepare('SELECT * FROM world_loose WHERE place = ?').all(place) as Row[]).map(looseOf);
    }

    set(l: Loose): void {
        this.db
            .prepare(
                'INSERT INTO world_loose (id, place, at, facing, held, since, play) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
                    'ON CONFLICT (id) DO UPDATE SET place = excluded.place, at = excluded.at, facing = excluded.facing, held = excluded.held, since = excluded.since, play = excluded.play'
            )
            .run(
                l.id,
                l.place,
                JSON.stringify({ x: l.at.x, y: l.at.y ?? 0, z: l.at.z }),
                l.facing,
                l.held,
                l.since,
                l.play && (l.play.legs?.length || l.play.lies || (l.play.attrs && Object.keys(l.play.attrs).length)) ? JSON.stringify(l.play) : null
            );
    }

    //  Home again: no longer loose. Returns whether it was
    forget(id: string): boolean {
        return Number(this.db.prepare('DELETE FROM world_loose WHERE id = ?').run(id).changes) > 0;
    }
}
