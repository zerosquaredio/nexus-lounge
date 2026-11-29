//  Accounts that are deactivated, taken down, suspended or deleted (AT's
//  account spec): the hub doesn't show anything of theirs. AT asks every
//  service not to redistribute an inactive account's records, files or
//  anything made from them, and to remove what it holds when the account is
//  deleted (AT Protocol review, §3.1).
//
//  The hub learns of a change from the stream's account events
//  (jetstream.ts), and asks each account's host hourly in case it missed one
//  (getRepoStatus). An inactive account counts as refused wherever art,
//  models, live objects and pictures are taken, so what the hub took of it
//  is let go at their next reading, as when the admin refuses it; its
//  listing leaves the directory, and is deleted when the account is.
//  Becoming active again undoes it all at the next reading.

import type { DatabaseSync } from 'node:sqlite';
import type { AtClient } from './atproto.ts';

export interface AccountState {
    did: string;
    active: boolean;
    //  why it isn't, as its host says: deactivated, takendown, suspended,
    //  deleted, desynchronized, throttled, or another word
    status: string | null;
    updatedAt: string;
}

//  "desynchronized" and "throttled" are states of the stream, not of the
//  account: AT says such an account may still be active, so those alone
//  don't hide it
const StillActive = new Set(['desynchronized', 'throttled']);

export class AccountStatuses {
    db: DatabaseSync;
    now: () => Date;
    private inactiveDids = new Set<string>();

    constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
        this.db = db;
        this.now = now;
        this.reload();
    }

    reload(): void {
        const rows = this.db.prepare('SELECT did FROM account_status WHERE active = 0').all() as { did: string }[];
        this.inactiveDids = new Set(rows.map(r => r.did));
    }

    inactive(did: string): boolean {
        return this.inactiveDids.has(did);
    }

    get(did: string): AccountState | null {
        const row = this.db.prepare('SELECT * FROM account_status WHERE did = ?').get(did) as
            | { did: string; active: number; status: string | null; updated_at: string }
            | undefined;
        return row ? { did: row.did, active: 1 === row.active, status: row.status, updatedAt: row.updated_at } : null;
    }

    //  Record what an account's host or the stream says; true if it changed
    //  whether the account is shown
    set(did: string, active: boolean, status: string | null): boolean {
        const shown = active || (null !== status && StillActive.has(status));
        const was = !this.inactiveDids.has(did);
        if (shown) {
            //  active accounts aren't kept: only the hidden ones are
            this.db.prepare('DELETE FROM account_status WHERE did = ?').run(did);
            this.inactiveDids.delete(did);
        } else {
            this.db
                .prepare(
                    `INSERT INTO account_status (did, active, status, updated_at) VALUES (?, 0, ?, ?)
                     ON CONFLICT (did) DO UPDATE SET active = 0, status = excluded.status, updated_at = excluded.updated_at`
                )
                .run(did, status, this.now().toISOString());
            this.inactiveDids.add(did);
        }
        return was !== shown;
    }

    //  Whether the hub holds anything of |did|: a BBS registered here, a
    //  listing in the directory, a person who has signed in, or an account
    //  it already holds as not active. The stream tells of every account on
    //  the network; only these are recorded.
    concerns(did: string): boolean {
        return !!this.db
            .prepare(
                `SELECT 1 WHERE EXISTS (SELECT 1 FROM bbs WHERE bbs_did = ?1)
                 OR EXISTS (SELECT 1 FROM directory_entry WHERE did = ?1)
                 OR EXISTS (SELECT 1 FROM profile WHERE did = ?1)
                 OR EXISTS (SELECT 1 FROM account_status WHERE did = ?1)`
            )
            .get(did);
    }

    //  Every account concerns() holds true of, as many as |limit|: whose
    //  account events the stream is asked for, and whose hosts are asked
    //  hourly
    concerned(limit = 2000): string[] {
        return (
            this.db
                .prepare(
                    `SELECT bbs_did AS did FROM bbs WHERE bbs_did IS NOT NULL
                     UNION SELECT did FROM directory_entry
                     UNION SELECT did FROM profile
                     UNION SELECT did FROM account_status
                     LIMIT ?`
                )
                .all(limit) as { did: string }[]
        ).map(r => r.did);
    }

    list(): AccountState[] {
        return (
            this.db.prepare('SELECT * FROM account_status ORDER BY did').all() as {
                did: string;
                active: number;
                status: string | null;
                updated_at: string;
            }[]
        ).map(r => ({ did: r.did, active: 1 === r.active, status: r.status, updatedAt: r.updated_at }));
    }
}

//  An account event from the stream, as { did, active, status }, if it is
//  one: { kind: "account", did, account: { active, status? } }
export function accountEvent(event: unknown): { did: string; active: boolean; status: string | null } | null {
    const e = (event && 'object' === typeof event ? event : {}) as Record<string, unknown>;
    const account = (e.account && 'object' === typeof e.account ? e.account : {}) as Record<string, unknown>;
    if ('account' !== e.kind || 'string' !== typeof e.did || 'boolean' !== typeof account.active) {
        return null;
    }
    const status = 'string' === typeof account.status ? account.status.slice(0, 32) : null;
    return { did: e.did, active: account.active, status };
}

//
//  Ask each account's host whether it is active, a few at a time, and pass
//  on what each says (|record|: AccountStatuses.set, and whatever follows a
//  change). An account its host doesn't have is passed on as not active (it
//  may be moving, or gone); one that can't be asked (its host down, its DID
//  not found) is left as it was.
//
export async function checkAccounts(
    at: AtClient,
    dids: string[],
    record: (did: string, active: boolean, status: string | null) => void,
    pauseMs = 100
): Promise<{ checked: number; failed: number }> {
    let checked = 0;
    let failed = 0;
    for (const did of [...new Set(dids)]) {
        try {
            const state = await at.getRepoStatus(did);
            checked++;
            record(did, state.active, state.status);
        } catch {
            failed++;
        }
        if (pauseMs) {
            await new Promise(resolve => setTimeout(resolve, pauseMs));
        }
    }
    return { checked, failed };
}
