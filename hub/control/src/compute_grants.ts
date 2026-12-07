//  What boards may run, set by the admin (build_compute_grants.md): which
//  boards may publish live objects and use value types of their own, and
//  which programs and types are approved. hub.json's compute settings are
//  the base; what the admin sets with hubctl is kept in the database, read
//  again every half minute, and overrides hub.json for a board (either
//  way) until cleared. Programs and types approved here add to hub.json's.
//
//  What boards' objects name that waits for the admin (a program not
//  approved, a type a board in "approve" must have approved) is noted, for
//  hubctl compute waiting.

import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { Sha256Re } from './input.ts';
import { Moderation } from './moderation.ts';
import { NoGrants, type Granted } from './access.ts';

export type TypesMode = 'none' | 'approve' | 'free';
export type VettedKind = 'program' | 'type';
const Modes: TypesMode[] = ['none', 'approve', 'free'];
//  a note: one line, short
const MaxNote = 300;
//  what waits leaves the list when no board has named it for this long
const WaitingForgetMs = 7 * 24 * 60 * 60 * 1000;

//  A board's settings as the database has them; null: as hub.json says
export interface BoardGrant {
    bbs: string;
    objects: boolean | null;
    types: TypesMode | null;
    note: string;
    updatedAt: string;
}

export interface Vetted {
    kind: VettedKind;
    sha256: string;
    note: string;
    vettedAt: string;
}

export interface Waiting {
    kind: VettedKind;
    sha256: string;
    bbs: string;
    did: string;
    name: string;
    firstSeen: string;
    lastSeen: string;
    //  when the admin was sent a DM about it (admin_notices.ts); null: not yet
    noticedAt: string | null;
}

const cleanNote = (note: string) => {
    const one = note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (one.length > MaxNote) {
        throw new HubError('usage', `A note can be up to ${MaxNote} characters`);
    }
    return one;
};

//  What the hub asks of the admin's settings
export interface Grants {
    objectsFor(bbs: string): boolean;
    typesFor(bbs: string): TypesMode;
    programApproved(sha256: string): boolean;
    typeApproved(sha256: string): boolean;
    note(w: { kind: VettedKind; sha256: string; bbs: string; did: string; name: string }): void;
}

//  hub.json's settings alone, where there is no database to add to them
export function configGrants(compute: HubConfig['compute']): Grants {
    return {
        objectsFor: bbs => 'registered' === compute.owners || compute.owners.includes(bbs),
        typesFor: bbs => (Object.hasOwn(compute.boardTypes, bbs) ? compute.boardTypes[bbs]! : 'none'),
        programApproved: sha256 => compute.programs.includes(sha256),
        typeApproved: sha256 => compute.types.includes(sha256),
        note: () => {},
    };
}

export class ComputeGrants implements Grants {
    db: DatabaseSync;
    compute: HubConfig['compute'];
    now: () => number;
    moderation: Moderation;
    //  what boards were granted on request (access.ts), beside hub.json's
    access: Granted;
    private boards = new Map<string, BoardGrant>();
    private vetted = new Set<string>();
    private seen = '';

    constructor(
        db: DatabaseSync,
        compute: HubConfig['compute'],
        now: () => number = Date.now,
        access: Granted = NoGrants
    ) {
        this.db = db;
        this.compute = compute;
        this.now = now;
        this.access = access;
        this.moderation = new Moderation(db, now);
        this.refresh();
    }

    //  Read the settings again. Returns whether they changed, and whether
    //  the change lets anything more in (a board turned on, a mode
    //  loosened, something approved), so the boards are read again
    refresh(): { changed: boolean; more: boolean } {
        const boards = (
            this.db
                .prepare('SELECT bbs, objects, types, note, updated_at FROM compute_board ORDER BY bbs')
                .all() as {
                bbs: string;
                objects: number | null;
                types: TypesMode | null;
                note: string;
                updated_at: string;
            }[]
        ).map(r => ({
            bbs: r.bbs,
            objects: null === r.objects ? null : 1 === r.objects,
            types: r.types,
            note: r.note,
            updatedAt: r.updated_at,
        }));
        const vetted = (
            this.db.prepare('SELECT kind, sha256 FROM compute_vetted ORDER BY kind, sha256').all() as {
                kind: VettedKind;
                sha256: string;
            }[]
        ).map(r => `${r.kind}:${r.sha256}`);
        const now = JSON.stringify([boards.map(b => [b.bbs, b.objects, b.types]), vetted]);
        if (now === this.seen) {
            return { changed: false, more: false };
        }
        const before = { boards: this.boards, vetted: this.vetted, first: '' === this.seen };
        this.seen = now;
        this.boards = new Map(boards.map(b => [b.bbs, b]));
        this.vetted = new Set(vetted);
        const loosened =
            [...this.vetted].some(v => !before.vetted.has(v)) ||
            boards.some(b => {
                const was = before.boards.get(b.bbs);
                return (
                    (true === b.objects && true !== was?.objects) ||
                    (null !== b.types && Modes.indexOf(b.types) > Modes.indexOf(was?.types ?? 'none'))
                );
            });
        return { changed: true, more: !before.first && loosened };
    }

    //  Whether the hub takes |bbs|'s live objects: its setting here, or
    //  hub.json's compute.owners, or a grant on request
    objectsFor(bbs: string): boolean {
        const set = this.boards.get(bbs)?.objects;
        if (null !== set && undefined !== set) {
            return set;
        }
        return this.fromConfig(bbs).objects || this.access.has(bbs, 'objects');
    }

    //  Whether |bbs|'s objects may use types of its own, and how: its
    //  setting here, or hub.json's compute.boardTypes, or a grant on
    //  request (each type approved)
    typesFor(bbs: string): TypesMode {
        const set = this.boards.get(bbs)?.types;
        if (set) {
            return set;
        }
        const file = this.fromConfig(bbs).types;
        return 'none' !== file ? file : this.access.has(bbs, 'types') ? 'approve' : 'none';
    }

    programApproved(sha256: string): boolean {
        return this.compute.programs.includes(sha256) || this.vetted.has(`program:${sha256}`);
    }

    typeApproved(sha256: string): boolean {
        return this.compute.types.includes(sha256) || this.vetted.has(`type:${sha256}`);
    }

    //  hub.json's settings for a board, for saying where a setting comes from
    fromConfig(bbs: string): { objects: boolean; types: TypesMode } {
        const owners = this.compute.owners;
        return {
            objects: 'registered' === owners || owners.includes(bbs),
            types: Object.hasOwn(this.compute.boardTypes, bbs) ? this.compute.boardTypes[bbs]! : 'none',
        };
    }

    boardGrants(): BoardGrant[] {
        return [...this.boards.values()];
    }

    //  Set a board's settings; undefined leaves one as it is
    setBoard(bbs: string, change: { objects?: boolean; types?: TypesMode; note?: string }): BoardGrant {
        if (!/^[a-z0-9-]{1,63}$/.test(bbs)) {
            throw new HubError('usage', `Not a BBS name: ${bbs}`);
        }
        if (undefined !== change.types && !Modes.includes(change.types)) {
            throw new HubError('usage', `--types is none, approve or free`);
        }
        const note = cleanNote(change.note ?? '');
        const had = this.boards.get(bbs);
        const objects = undefined === change.objects ? (had?.objects ?? null) : change.objects;
        const types = undefined === change.types ? (had?.types ?? null) : change.types;
        const at = new Date(this.now()).toISOString();
        this.db
            .prepare(
                'INSERT OR REPLACE INTO compute_board (bbs, objects, types, note, updated_at) VALUES (?, ?, ?, ?, ?)'
            )
            .run(bbs, null === objects ? null : objects ? 1 : 0, types, note || had?.note || '', at);
        this.moderation.log(
            'compute-board',
            bbs,
            JSON.stringify({ objects, types, ...(note ? { note } : {}) })
        );
        this.refresh();
        return this.boards.get(bbs)!;
    }

    //  Back to what hub.json says for a board
    resetBoard(bbs: string): boolean {
        const changed = this.db.prepare('DELETE FROM compute_board WHERE bbs = ?').run(bbs).changes > 0;
        if (changed) {
            this.moderation.log('compute-board-reset', bbs, '');
            this.refresh();
        }
        return changed;
    }

    approve(kind: VettedKind, sha256: string, note = ''): Vetted {
        if (!Sha256Re.test(sha256)) {
            throw new HubError('usage', `Not a SHA-256 hash: ${sha256}`);
        }
        const why = cleanNote(note);
        const at = new Date(this.now()).toISOString();
        this.db
            .prepare(
                'INSERT OR REPLACE INTO compute_vetted (kind, sha256, note, vetted_at) VALUES (?, ?, ?, ?)'
            )
            .run(kind, sha256, why, at);
        this.db.prepare('DELETE FROM compute_waiting WHERE kind = ? AND sha256 = ?').run(kind, sha256);
        this.moderation.log(`compute-approve-${kind}`, sha256, why);
        this.refresh();
        return { kind, sha256, note: why, vettedAt: at };
    }

    //  Take back an approval given here; one in hub.json is taken off there
    unapprove(kind: VettedKind, sha256: string): boolean {
        const list = 'program' === kind ? this.compute.programs : this.compute.types;
        if (list.includes(sha256)) {
            throw new HubError(
                'usage',
                `That ${kind} is approved in hub.json (compute.${'program' === kind ? 'programs' : 'types'}): take it off there, and restart the hub`
            );
        }
        const changed =
            this.db.prepare('DELETE FROM compute_vetted WHERE kind = ? AND sha256 = ?').run(kind, sha256)
                .changes > 0;
        if (changed) {
            this.moderation.log(`compute-unapprove-${kind}`, sha256, '');
            this.refresh();
        }
        return changed;
    }

    approvedHere(): Vetted[] {
        return (
            this.db
                .prepare('SELECT kind, sha256, note, vetted_at FROM compute_vetted ORDER BY vetted_at')
                .all() as {
                kind: VettedKind;
                sha256: string;
                note: string;
                vetted_at: string;
            }[]
        ).map(r => ({ kind: r.kind, sha256: r.sha256, note: r.note, vettedAt: r.vetted_at }));
    }

    //  Something a board's object names that waits for the admin
    note(w: { kind: VettedKind; sha256: string; bbs: string; did: string; name: string }): void {
        const at = new Date(this.now()).toISOString();
        this.db
            .prepare(
                `INSERT INTO compute_waiting (kind, sha256, bbs, did, name, first_seen, last_seen)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (kind, sha256, bbs) DO UPDATE SET did = excluded.did, name = excluded.name,
                     last_seen = excluded.last_seen`
            )
            .run(w.kind, w.sha256, w.bbs, w.did, w.name.slice(0, 80), at, at);
    }

    //  What waits, oldest first: not approved since, and named in the last week
    waiting(): Waiting[] {
        const since = new Date(this.now() - WaitingForgetMs).toISOString();
        this.db.prepare('DELETE FROM compute_waiting WHERE last_seen < ?').run(since);
        return (
            this.db
                .prepare(
                    'SELECT kind, sha256, bbs, did, name, first_seen, last_seen, noticed_at FROM compute_waiting ORDER BY first_seen'
                )
                .all() as {
                kind: VettedKind;
                sha256: string;
                bbs: string;
                did: string;
                name: string;
                first_seen: string;
                last_seen: string;
                noticed_at: string | null;
            }[]
        )
            .map(r => ({
                kind: r.kind,
                sha256: r.sha256,
                bbs: r.bbs,
                did: r.did,
                name: r.name,
                firstSeen: r.first_seen,
                lastSeen: r.last_seen,
                noticedAt: r.noticed_at,
            }))
            .filter(
                w => !('program' === w.kind ? this.programApproved(w.sha256) : this.typeApproved(w.sha256))
            );
    }

    //  What waits that the admin hasn't been told of yet
    unnoticed(): Waiting[] {
        return this.waiting().filter(w => null === w.noticedAt);
    }

    markNoticed(items: Waiting[]): void {
        const at = new Date(this.now()).toISOString();
        const mark = this.db.prepare(
            'UPDATE compute_waiting SET noticed_at = ? WHERE kind = ? AND sha256 = ? AND bbs = ?'
        );
        for (const w of items) mark.run(at, w.kind, w.sha256, w.bbs);
    }
}
