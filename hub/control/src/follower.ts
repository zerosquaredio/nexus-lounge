//  What every reader of boards' records shares (art, models, live objects,
//  rooms): readings one at a time; a board read again soon after the
//  network says its records changed, once however many changes come and
//  no sooner than a minute after its last reading; what failed left an
//  hour before it's tried again; and an hourly allowance of bytes fetched
//  from each board. Each reader holds one and keeps only its own work: what
//  a record says, what it takes and what it lets go.

import type { Bbs } from './registry.ts';

//  a failure, and the hourly allowance's window
export const RetryMs = 60 * 60 * 1000;
//  what failed only for not being there yet (a board just started, still
//  publishing: it answered 404), tried again sooner
export const RetrySoonMs = 2 * 60 * 1000;
export const FetchWindowMs = 60 * 60 * 1000;
//  the least time between two readings of one board's records
export const MinReadGapMs = 60 * 1000;

export interface FollowerDeps {
    //  the reader's name, for the log
    name: string;
    list: () => Bbs[];
    now: () => number;
    log: (line: string) => void;
}

export class BoardFollower {
    deps: FollowerDeps;
    //  how long changes settle before a board is read again
    settleMs = 5_000;
    //  by the reader's key: when it last failed
    failed = new Map<string, number>();
    //  those of them to try again after RetrySoonMs
    private soonKeys = new Set<string>();
    private queue: Promise<void> = Promise.resolve();
    private soon = new Map<string, ReturnType<typeof setTimeout>>();
    private lastRead = new Map<string, number>();
    private fetchedIn = new Map<string, { since: number; bytes: number }>();

    constructor(deps: FollowerDeps) {
        this.deps = deps;
    }

    //  |task| after the readings before it, one at a time
    run(task: () => Promise<void>): Promise<void> {
        const run = this.queue.then(task);
        this.queue = run.catch(() => {});
        return run;
    }

    //  The board of account |did|, read again by |refresh| soon: once
    //  however many changes come, and a minute at least after its last
    //  reading. Nothing when it isn't a board's, or |wanted| says no
    later(did: string, refresh: (names: string[]) => Promise<void>, wanted: (bbs: Bbs) => boolean = () => true): void {
        const bbs = this.deps.list().find(b => b.bbsDid === did);
        if (!bbs || this.soon.has(bbs.name) || !wanted(bbs)) {
            return;
        }
        const wait = Math.max(this.settleMs, (this.lastRead.get(bbs.name) ?? -Infinity) + MinReadGapMs - this.deps.now());
        const timer = setTimeout(() => {
            this.soon.delete(bbs.name);
            void refresh([bbs.name]).catch(e => this.deps.log(`${this.deps.name}: ${(e as Error).message}`));
        }, wait);
        timer.unref?.();
        this.soon.set(bbs.name, timer);
    }

    //  A board's records being read now
    reading(bbs: Bbs): void {
        this.lastRead.set(bbs.name, this.deps.now());
    }

    //  Failures an hour old forgotten, to be tried again
    forgetOldFailures(): void {
        for (const [key, at] of this.failed) {
            if (this.deps.now() - at >= this.waitFor(key)) {
                this.failed.delete(key);
                this.soonKeys.delete(key);
            }
        }
    }

    //  Whether |key| failed within the hour
    failedLately(key: string): boolean {
        return this.deps.now() - (this.failed.get(key) ?? -Infinity) < this.waitFor(key);
    }

    //  |soon|: it failed for not being there yet, tried again after
    //  RetrySoonMs, not the hour
    fail(key: string, soon = false): void {
        this.failed.set(key, this.deps.now());
        if (soon) {
            this.soonKeys.add(key);
        } else {
            this.soonKeys.delete(key);
        }
    }

    private waitFor(key: string): number {
        return this.soonKeys.has(key) ? RetrySoonMs : RetryMs;
    }

    //  Count |bytes| against what |bbs| may have had fetched this hour,
    //  |allowance| in all; refused if it would go over
    spend(bbs: Bbs, bytes: number, allowance: number): void {
        const now = this.deps.now();
        let spent = this.fetchedIn.get(bbs.name);
        if (!spent || now - spent.since >= FetchWindowMs) {
            spent = { since: now, bytes: 0 };
            this.fetchedIn.set(bbs.name, spent);
        }
        if (spent.bytes + bytes > allowance) {
            throw new Error(`${bbs.name} has had the hub fetch ${spent.bytes} bytes this hour, its limit`);
        }
        spent.bytes += bytes;
    }
}
