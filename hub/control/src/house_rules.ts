//  A place's house rules, shown at its door before one goes in (hub plan
//  H48 step 7; Resonite shows a session's rules only after joining, their
//  issue 1452). The rules are the place's own (its owners', or a board's
//  room record's); here, who agreed to which wording. Agreeing again is
//  asked only when the wording changes.

import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const MaxHouseRules = 1000;

//  House rules as given: their text, cleaned, or null for none
export function houseRulesOf(value: unknown): string | null {
    if ('string' !== typeof value) {
        return null;
    }
    const text = value
        .replace(/\r\n?/g, '\n')
        .replace(/[\x00-\x09\x0b-\x1f\x7f]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return text ? Array.from(text).slice(0, MaxHouseRules).join('') : null;
}

const shaOf = (text: string) => createHash('sha256').update(text).digest('hex');

export class HouseRules {
    private readonly db: DatabaseSync;
    private readonly now: () => number;

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
    }

    //  Whether |did| agreed to |text| as |place|'s rules
    agreed(did: string, place: string, text: string): boolean {
        const row = this.db.prepare('SELECT sha256 FROM house_rules_agreed WHERE did = ? AND place = ?').get(did, place) as { sha256: string } | undefined;
        return row?.sha256 === shaOf(text);
    }

    agree(did: string, place: string, text: string): void {
        this.db
            .prepare(
                `INSERT INTO house_rules_agreed (did, place, sha256, agreed_at) VALUES (?, ?, ?, ?)
                 ON CONFLICT (did, place) DO UPDATE SET sha256 = excluded.sha256, agreed_at = excluded.agreed_at`
            )
            .run(did, place, shaOf(text), new Date(this.now()).toISOString());
    }

    //  Someone gone (their data deleted): what they agreed to goes too
    forget(did: string): void {
        this.db.prepare('DELETE FROM house_rules_agreed WHERE did = ?').run(did);
    }
}
