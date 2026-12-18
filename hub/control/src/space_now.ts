//  Who is in the common space now, as the running hub sees it, written
//  beside its database for `hubctl space users` (H48: Resonite's `users`).
//  Only the running hub knows where people stand; the command line reads
//  what it last wrote. Written when it changes, at most every few seconds.

import { renameSync, writeFileSync } from 'node:fs';

export const SpaceNowFile = 'space-now.json';

export interface SpaceNow {
    at: string;
    people: { did: string; label: string; place: string }[];
}

export class SpaceNowWriter {
    private readonly path: string;
    private last = '';

    constructor(path: string) {
        this.path = path;
    }

    //  Writes |people| if they changed since the last write
    write(people: SpaceNow['people'], at: Date): void {
        const sorted = [...people].sort((a, b) => a.label.localeCompare(b.label));
        const key = JSON.stringify(sorted);
        if (key === this.last) {
            return;
        }
        const body: SpaceNow = { at: at.toISOString(), people: sorted };
        writeFileSync(`${this.path}.tmp`, `${JSON.stringify(body, null, 1)}\n`, { mode: 0o640 });
        renameSync(`${this.path}.tmp`, this.path);
        this.last = key;
    }
}
