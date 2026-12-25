//  The browsers the settings page remembers over the node's restarts, so its
//  owner opens it by its plain address. Each is given a key of its own as a
//  cookie when it opens a link the node made; only the key's hash is kept
//  here, and a browser not used for a month is forgotten.

import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const RememberMs = 30 * 24 * 3600_000;
//  the most remembered: the longest unused goes first
export const MaxBrowsers = 10;
//  a browser's last use is written down at most this often
const TouchMs = 24 * 3600_000;

interface Known {
    hash: string;
    usedAt: number;
}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');

export class Browsers {
    private file: string;
    private now: () => number;
    private known: Known[] = [];

    constructor(file: string, now: () => number = Date.now) {
        this.file = file;
        this.now = now;
        try {
            const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
            if (Array.isArray(raw)) {
                this.known = (raw as Known[]).filter(b => /^[0-9a-f]{64}$/.test(String(b?.hash)) && Number.isFinite(b.usedAt));
            }
        } catch {
            //  none yet, or not readable: each is asked for a link again
        }
    }

    get count(): number {
        return this.live().length;
    }

    private live(): Known[] {
        return this.known.filter(b => this.now() - b.usedAt < RememberMs);
    }

    private find(key: string | null): Known | undefined {
        if (!key) {
            return undefined;
        }
        const hash = hashOf(key);
        return this.live().find(b => b.hash === hash);
    }

    private keep(list: Known[]): void {
        this.known = list;
        mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
        writeFileSync(this.file, JSON.stringify(list), { mode: 0o600 });
    }

    //  A new browser's key
    add(): string {
        const key = randomBytes(24).toString('hex');
        const rest = this.live()
            .sort((a, b) => b.usedAt - a.usedAt)
            .slice(0, MaxBrowsers - 1);
        this.keep([{ hash: hashOf(key), usedAt: this.now() }, ...rest]);
        return key;
    }

    knows(key: string | null): boolean {
        return undefined !== this.find(key);
    }

    //  Whether its month starts again now, its cookie to be given again
    touch(key: string | null): boolean {
        const b = this.find(key);
        if (!b || this.now() - b.usedAt < TouchMs) {
            return false;
        }
        b.usedAt = this.now();
        this.keep(this.live());
        return true;
    }

    //  All forgotten, but the one whose key is |but|
    forget(but: string | null): void {
        const mine = this.find(but);
        this.keep(mine ? [mine] : []);
    }
}
