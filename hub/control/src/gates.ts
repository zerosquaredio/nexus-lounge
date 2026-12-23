//  Gates builders make (hub plan, room to room: a gate's look): where one
//  fits on a place's walls, and those asked for that wait for a yes.
//
//  A gate is two, one on each place's wall, joined (world.ts Gate): each
//  with its own spot, size and frame. Whoever builds in both places makes
//  it at once; whoever builds only in the one asks, and the other's owners
//  (or the hub's admins) accept or refuse. Nothing stands in either place
//  until then. The far side starts as the near one's twin, or small and
//  plain where that doesn't fit, for its place's builders to move and dress.

import type { DatabaseSync } from 'node:sqlite';
import { DefaultHeight } from './physics.ts';
import type { Gate, Place, Wall } from './world.ts';
import { outlineOf } from '../web/room_shape.js';
import type { Point } from './space.ts';

//  a gate where its maker says no size, and the small one tried where the
//  twin of another doesn't fit
export const GateSize = { width: 2, height: 2.5 };
export const SmallGate = { width: 1.2, height: 2.1 };
//  the wall left clear between openings, and what a door takes of its wall
const Between = 0.3;
const DoorHalf = 0.7;
const Step = 0.25;
//  a door's spot is this near a wall, or it isn't on it
const OnWallM = 1.5;

const cm = (v: number) => Math.round(v * 100) / 100;

export interface GateSpot {
    wall: Wall;
    at: number;
}

//  What's taken along |wall| of |place|: its other gates and its doors
//  (|spots|, its layout's), as [from, to]
function takenOn(place: Pick<Place, 'size' | 'gates'>, spots: Record<string, Point>, wall: Wall, except: string | null): [number, number][] {
    const o = outlineOf(place.size);
    const out: [number, number][] = (place.gates ?? []).filter(g => g.wall === wall && g.name !== except).map(g => [g.at - g.width / 2, g.at + g.width / 2]);
    for (const [name, p] of Object.entries(spots)) {
        if (!name.startsWith('exit:')) {
            continue;
        }
        const s = o.nearest(p);
        if (s.wall === wall && Math.abs(s.d) <= OnWallM) {
            out.push([s.at - DoorHalf, s.at + DoorHalf]);
        }
    }
    return out;
}

//  Where a gate of |size| fits on one of |walls| (tried in turn), as near
//  as may be to |at| along the first and to the middle of the others,
//  clear of doors and other gates; null where it fits on none
export function fitGate(
    place: Pick<Place, 'size' | 'height' | 'gates'>,
    spots: Record<string, Point>,
    size: { width: number; height: number },
    walls: readonly Wall[],
    at = 0,
    except: string | null = null
): GateSpot | null {
    if (size.height > (place.height ?? DefaultHeight) + 1e-6) {
        return null;
    }
    const o = outlineOf(place.size);
    for (const [n, wall] of walls.entries()) {
        if (!o.has(wall)) {
            continue;
        }
        const most = o.halfOf(wall) - size.width / 2;
        if (most < 0) {
            continue;
        }
        const taken = takenOn(place, spots, wall, except);
        const free = (a: number) => taken.every(([from, to]) => a + size.width / 2 + Between <= from + 1e-6 || a - size.width / 2 - Between >= to - 1e-6);
        const start = Math.max(-most, Math.min(most, n ? 0 : at));
        for (let r = 0; r <= 2 * most + Step; r += Step) {
            for (const a of r ? [start + r, start - r] : [start]) {
                if (Math.abs(a) <= most + 1e-6 && free(a)) {
                    //  (cut to the cm towards the middle, so it stays on its wall)
                    return { wall, at: Math.trunc(a * 100) / 100 };
                }
            }
        }
    }
    return null;
}

const Facing: Record<Wall, Wall> = {
    north: 'south',
    northeast: 'southwest',
    east: 'west',
    southeast: 'northwest',
    south: 'north',
    southwest: 'northeast',
    west: 'east',
    northwest: 'southeast',
};

//  The far side of a gate |near| in the place |far|: its twin, on the wall
//  across from |near|'s (going north, one comes in by the south) or
//  wherever it fits; else small and plain; null where not even that fits
export function farSide(
    far: Pick<Place, 'size' | 'height' | 'gates'>,
    spots: Record<string, Point>,
    near: Pick<Gate, 'wall' | 'width' | 'height' | 'frame'>
): (GateSpot & Pick<Gate, 'width' | 'height' | 'frame'>) | null {
    const all = outlineOf(far.size).walls as readonly Wall[];
    const walls = [Facing[near.wall], ...all.filter(w => w !== Facing[near.wall])];
    const twin = fitGate(far, spots, near, walls);
    if (twin) {
        return { ...twin, width: near.width, height: near.height, ...(near.frame ? { frame: near.frame } : {}) };
    }
    const small = { width: SmallGate.width, height: cm(Math.min(SmallGate.height, far.height ?? DefaultHeight)) };
    const spot = fitGate(far, spots, small, walls);
    return spot ? { ...spot, ...small } : null;
}

//  ---- asked for, waiting

//  one asks for so many at once, and a gate asked for lapses
export const MaxAsks = 5;
export const AskDays = 30;

//  A gate asked for: the near side as it will be made
export interface GateAsk {
    id: string;
    by: string;
    from: string;
    to: string;
    gate: Omit<Gate, 'to'>;
    askedAt: string;
}

type Row = { id: number; by_did: string; from_place: string; to_place: string; gate: string; asked_at: string };
const askOf = (r: Row): GateAsk => ({
    id: `g${r.id}`,
    by: r.by_did,
    from: r.from_place,
    to: r.to_place,
    gate: JSON.parse(r.gate) as GateAsk['gate'],
    askedAt: r.asked_at,
});

export class GateAsks {
    db: DatabaseSync;
    now: () => number;

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
    }

    //  Every one waiting, the oldest first; those lapsed are let go
    list(): GateAsk[] {
        this.db.prepare('DELETE FROM gate_ask WHERE asked_at < ?').run(new Date(this.now() - AskDays * 86_400_000).toISOString());
        return (this.db.prepare('SELECT * FROM gate_ask ORDER BY id').all() as Row[]).map(askOf);
    }

    get(id: string): GateAsk | null {
        const want = id.trim().toLowerCase().replace(/^g?/, 'g');
        return this.list().find(a => a.id === want) ?? null;
    }

    //  |by| asks for |gate| from |from| to |to|: in place of what they
    //  asked for between the two before
    add(by: string, from: string, to: string, gate: GateAsk['gate']): GateAsk {
        this.db.prepare('DELETE FROM gate_ask WHERE by_did = ? AND from_place = ? AND to_place = ?').run(by, from, to);
        const row = this.db
            .prepare('INSERT INTO gate_ask (by_did, from_place, to_place, gate, asked_at) VALUES (?, ?, ?, ?, ?) RETURNING *')
            .get(by, from, to, JSON.stringify(gate), new Date(this.now()).toISOString()) as Row;
        return askOf(row);
    }

    remove(id: string): void {
        this.db.prepare('DELETE FROM gate_ask WHERE id = ?').run(Number(id.slice(1)));
    }
}
