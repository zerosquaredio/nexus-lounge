//  Turning someone's sound off (build_voice.md §2f, part 4): they still
//  hear others, and still type and read, but aren't heard. For a place's
//  owners, in that place, or in all the places they own; for the hub's
//  admins, everywhere on the hub. For a time or for good, until lifted,
//  each with who set it and why.
//
//  Kept in the registry's database. The hub enforces it (site.ts): a voice
//  pass to listen only, someone already talking silenced by the voice
//  sweep, spoken lines refused, and the person told why.
//
//  Keeping someone out of places (hub plan H48 step 5, Resonite's "ban
//  from my hosted sessions") has the same shape: in one place, or in all
//  the places an owner owns, by whom, why and until when. So both are a
//  PlaceBans, of a kind: sound or entry, in one table.

import type { DatabaseSync } from 'node:sqlite';
import { plain } from './input.ts';

//  place: one place; owner: every place |owner| owns (as they own them
//  when asked, so a place they own later counts too); hub: everywhere
export type SoundBanScope = 'place' | 'owner' | 'hub';

export interface SoundBan {
    id: number;
    kind: BanKind;
    //  their DID
    subject: string;
    scope: SoundBanScope;
    place: string | null;
    owner: string | null;
    byDid: string;
    by: string;
    reason: string;
    createdAt: string;
    //  null: for good, until lifted
    until: string | null;
}

export const MaxReason = 300;

//  sound: not heard; entry: kept out; build: a spectator, who may not
//  build (H48 step 6); soft: starts silenced on the whole hub, a place's
//  moderators letting them be heard there (heard, one such place)
export type BanKind = 'sound' | 'entry' | 'build' | 'soft' | 'heard';

export class PlaceBans {
    private readonly db: DatabaseSync;
    private readonly now: () => number;
    readonly kind: BanKind;

    constructor(db: DatabaseSync, kind: BanKind, now: () => number = Date.now) {
        this.db = db;
        this.kind = kind;
        this.now = now;
    }

    //  |subject|'s sound off, in |scope| (one place, or all the places
    //  |owner| owns, or the hub), by |by|, for |forMs| (null: for good).
    //  One like it already in force is replaced
    ban(
        subject: string,
        scope: SoundBanScope,
        where: { place?: string | null; owner?: string | null },
        by: { did: string; label: string },
        forMs: number | null,
        reason = ''
    ): SoundBan {
        const place = 'place' === scope ? (where.place ?? null) : null;
        const owner = 'owner' === scope ? (where.owner ?? null) : null;
        if (('place' === scope && !place) || ('owner' === scope && !owner)) {
            throw new Error(`a ${scope} sound ban needs its ${scope}`);
        }
        for (const b of this.active(subject)) {
            if (b.scope === scope && b.place === place && b.owner === owner) {
                this.lift(b.id);
            }
        }
        const now = this.now();
        const result = this.db
            .prepare(
                'INSERT INTO sound_ban (kind, subject, scope, place, owner, by_did, by_label, reason, created_at, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )
            .run(
                this.kind,
                subject,
                scope,
                place,
                owner,
                by.did,
                by.label.slice(0, 200),
                plain(reason).slice(0, MaxReason),
                new Date(now).toISOString(),
                null === forMs ? null : new Date(now + forMs).toISOString()
            );
        return this.get(Number(result.lastInsertRowid))!;
    }

    lift(id: number): boolean {
        const r = this.db
            .prepare('UPDATE sound_ban SET lifted_at = ? WHERE id = ? AND kind = ? AND lifted_at IS NULL')
            .run(new Date(this.now()).toISOString(), id, this.kind);
        return r.changes > 0;
    }

    get(id: number): SoundBan | null {
        const r = this.db.prepare('SELECT * FROM sound_ban WHERE id = ? AND kind = ?').get(id, this.kind) as Row | undefined;
        return r ? fromRow(r) : null;
    }

    //  Those in force on |subject| (or on anyone, without one), the newest first
    active(subject?: string): SoundBan[] {
        const at = new Date(this.now()).toISOString();
        const rows = (
            subject
                ? this.db
                      .prepare('SELECT * FROM sound_ban WHERE kind = ? AND subject = ? AND lifted_at IS NULL AND (until IS NULL OR until > ?) ORDER BY id DESC')
                      .all(this.kind, subject, at)
                : this.db.prepare('SELECT * FROM sound_ban WHERE kind = ? AND lifted_at IS NULL AND (until IS NULL OR until > ?) ORDER BY id DESC').all(this.kind, at)
        ) as unknown as Row[];
        return rows.map(fromRow);
    }

    //  The one keeping |subject| from being heard in |place|, if any: the
    //  hub's first, then the place's, then an owner's (|owns| says whether
    //  an owner owns the place now)
    of(subject: string, place: string, owns: (owner: string, place: string) => boolean): SoundBan | null {
        const all = this.active(subject);
        return (
            all.find(b => 'hub' === b.scope) ??
            all.find(b => 'place' === b.scope && b.place === place) ??
            all.find(b => 'owner' === b.scope && !!b.owner && owns(b.owner, place)) ??
            null
        );
    }
}

//  Someone's sound off (build_voice.md §2f part 4)
export class SoundBans extends PlaceBans {
    constructor(db: DatabaseSync, now: () => number = Date.now) {
        super(db, 'sound', now);
    }
}

//  Someone kept out of a place, or of all an owner's places (H48 step 5);
//  never the hub's (that's a ban from the space, moderation.ts)
export class EntryBans extends PlaceBans {
    constructor(db: DatabaseSync, now: () => number = Date.now) {
        super(db, 'entry', now);
    }
}

//  A spectator (H48 step 6, Resonite's role): may not build or draft, on
//  the hub, in a place, or in an owner's places
export class BuildBans extends PlaceBans {
    constructor(db: DatabaseSync, now: () => number = Date.now) {
        super(db, 'build', now);
    }
}

interface Row {
    id: number;
    kind: BanKind;
    subject: string;
    scope: SoundBanScope;
    place: string | null;
    owner: string | null;
    by_did: string;
    by_label: string;
    reason: string;
    created_at: string;
    until: string | null;
}

function fromRow(r: Row): SoundBan {
    return {
        id: r.id,
        kind: r.kind,
        subject: r.subject,
        scope: r.scope,
        place: r.place,
        owner: r.owner,
        byDid: r.by_did,
        by: r.by_label,
        reason: r.reason,
        createdAt: r.created_at,
        until: r.until,
    };
}

//  What the person is told: |where|, the place's title
export function soundBanText(b: SoundBan, where: string): string {
    const until = b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : '';
    const why = b.reason ? ` (${b.reason})` : '';
    if ('soft' === b.kind) {
        return `You start silenced in each place on this hub${until}${why}: its moderators or owners may let you be heard there. You can still listen, and type.`;
    }
    if ('hub' === b.scope) {
        return `You can't be heard on this hub${until}: its moderators turned your sound off${why}. You can still listen, and type.`;
    }
    const whom = 'owner' === b.scope ? `${b.by} turned your sound off in their places` : `${b.by} turned your sound off there`;
    return `You can't be heard in ${where}${until}: ${whom}${why}. You can still listen, and type.`;
}

//  What someone kept out is told: |where|, the place's title
export function entryBanText(b: SoundBan, where: string): string {
    const until = b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : '';
    const why = b.reason ? ` (${b.reason})` : '';
    return 'owner' === b.scope
        ? `${b.by} has asked you to keep out of their places${until}${why}.`
        : `${b.by} has asked you to keep out of ${where}${until}${why}.`;
}

//  What a spectator is told when they try to build
export function buildBanText(b: SoundBan, where: string): string {
    const until = b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : '';
    const why = b.reason ? ` (${b.reason})` : '';
    const whom = 'hub' === b.scope ? "this hub's moderators" : b.by;
    const there = 'hub' === b.scope ? 'on this hub' : 'owner' === b.scope ? `in ${b.by}'s places` : `in ${where}`;
    return `You can look and play ${there}${until}, but not build: ${whom} made you a spectator${why}.`;
}
