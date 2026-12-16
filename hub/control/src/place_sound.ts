//  A place's own sound (build_voice.md §2f, part 3): how loud everyone's
//  voices are there (say lowered while a stream or a film is shown), or
//  voices off altogether, so everyone uses text until it's turned back on.
//  Set by those with the say over the place (its owners, the hub's admins,
//  a board's sysop for its rooms), for a time or until lifted, and kept in
//  the registry's database, so it holds across a restart.
//
//  The hub enforces it: voices off, nobody gets a pass to the place's voice
//  room and anyone in it is sent out, and lines said aloud aren't taken;
//  lowered, every listener's voice there plays at that level. Everyone in
//  the place is told when it changes, and anyone arriving while it lasts
//  (the place's `sound` in the live model).

import type { DatabaseSync } from 'node:sqlite';

export interface Sound {
    //  0 to 100, a percentage of as loud as they are
    volume: number;
    //  voices off: text only
    off: boolean;
    //  who set it, as they are named
    by: string;
    byDid: string;
    setAt: string;
    //  when it lifts by itself (ISO), or null: until lifted
    until: string | null;
}

//  As loud as they are, voices on: kept as no row
export const Normal = { volume: 100, off: false };

export class PlaceSound {
    private readonly db: DatabaseSync;
    private readonly now: () => number;

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
    }

    //  The place's sound now, or null where it's as it is (or has lifted)
    of(place: string): Sound | null {
        const r = this.db.prepare('SELECT * FROM place_sound WHERE place = ?').get(place) as Row | undefined;
        const s = r ? fromRow(r) : null;
        return s && (!s.until || Date.parse(s.until) > this.now()) ? s : null;
    }

    //  |place|'s sound set by |by| (a DID, and their name), for |forMs| (null:
    //  until lifted); as loud as they are with voices on, it's lifted
    set(place: string, sound: { volume: number; off: boolean }, by: { did: string; label: string }, forMs: number | null): Sound | null {
        const volume = Math.round(Math.max(0, Math.min(100, sound.volume)));
        if (100 === volume && !sound.off) {
            this.lift(place);
            return null;
        }
        const now = this.now();
        const until = null === forMs ? null : new Date(now + forMs).toISOString();
        this.db
            .prepare('INSERT OR REPLACE INTO place_sound (place, volume, off, by_did, by_label, set_at, until) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(place, volume, sound.off ? 1 : 0, by.did, by.label.slice(0, 200), new Date(now).toISOString(), until);
        return this.of(place);
    }

    lift(place: string): void {
        this.db.prepare('DELETE FROM place_sound WHERE place = ?').run(place);
    }

    //  Those that lifted by themselves since last asked: taken away, and
    //  their places returned, to tell those there
    expired(): string[] {
        const rows = this.db.prepare('SELECT place, until FROM place_sound WHERE until IS NOT NULL').all() as { place: string; until: string }[];
        const gone = rows.filter(r => Date.parse(r.until) <= this.now()).map(r => r.place);
        for (const p of gone) {
            this.lift(p);
        }
        return gone;
    }

    //  Every place whose sound isn't as it is
    all(): Map<string, Sound> {
        const out = new Map<string, Sound>();
        for (const r of this.db.prepare('SELECT * FROM place_sound').all() as unknown as Row[]) {
            const s = this.of(r.place);
            if (s) {
                out.set(r.place, s);
            }
        }
        return out;
    }
}

interface Row {
    place: string;
    volume: number;
    off: number;
    by_did: string;
    by_label: string;
    set_at: string;
    until: string | null;
}

function fromRow(r: Row): Sound {
    return { volume: r.volume, off: 1 === r.off, by: r.by_label, byDid: r.by_did, setAt: r.set_at, until: r.until };
}

//  The words for a place's sound, as told to those there: |who| set it
export function soundSaid(s: Sound | null, who: string | null = null): string {
    const by = who ? `${who} ` : '';
    const until = s?.until ? ` until ${s.until.slice(11, 16)} UTC` : '';
    if (!s) {
        return who ? `${who} turned voices back on here.` : 'Voices are back on here.';
    }
    if (s.off) {
        return who ? `${by}turned voices off here: text only for now${until}.` : `Voices are off here: text only for now${until} (set by ${s.by}).`;
    }
    return who ? `${by}lowered voices here to ${s.volume}%${until}.` : `Voices are lowered here to ${s.volume}%${until} (set by ${s.by}).`;
}
