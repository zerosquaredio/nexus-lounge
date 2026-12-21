//  Telling the hub its list of files changed (watchFiles, node 1.6): the
//  hub holds a question open, /_node/changes.json?since=N, which the node
//  answers as soon as its list differs (or after a wait), and asks again;
//  the hub then reads the list. So a file put in a shared folder reaches
//  the hub's pages within seconds, not at its next reading of the list.
//
//  Never a flood: the folders are watched, but a burst of changes (a
//  folder of files copied in) is gathered until they've been quiet a few
//  seconds, then looked at once (FolderWatch); the list's fingerprint is
//  what's compared, so a look that changed nothing says nothing; and the
//  hub reads the list at most so often for each node, however often asked.

import { createHash } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';

//  The longest the hub may hold a question
export const MaxWaitMs = 30_000;

//  The node's list, by its fingerprint: seq goes up each time it changes
export class ListChanges {
    seq = 0;
    private print = '';
    private waiters = new Set<() => void>();
    private listed: () => unknown;

    //  |listed|: the list as the hub reads it (listFiles' files)
    constructor(listed: () => unknown) {
        this.listed = listed;
    }

    //  The list looked at again: seq up, and those waiting told, where it
    //  differs from the last look
    check(): void {
        const print = createHash('sha256').update(JSON.stringify(this.listed())).digest('hex');
        if (print === this.print) {
            return;
        }
        this.print = print;
        this.seq++;
        for (const wake of [...this.waiters]) {
            wake();
        }
    }

    //  seq, once it differs from |since|, or after |wait| ms (at most
    //  MaxWaitMs)
    after(since: number, wait: number): Promise<number> {
        if (since !== this.seq || wait <= 0) {
            return Promise.resolve(this.seq);
        }
        return new Promise(resolve => {
            const done = () => {
                clearTimeout(timer);
                this.waiters.delete(done);
                resolve(this.seq);
            };
            const timer = setTimeout(done, Math.min(wait, MaxWaitMs));
            this.waiters.add(done);
        });
    }
}

//  Quiet this long after a change before looking; and never longer than
//  the most since the first change of a burst (a copy that goes on and on)
export const QuietMs = 5_000;
export const BurstMs = 30_000;

//  The shared folders watched for changes (the system's own notices, each
//  folder and all below it): |changed| called once a burst has been quiet
//  QuietMs, or BurstMs after it began. Where the system can't watch a
//  folder, it's said, and the node's regular look (rescanSeconds) still
//  finds its changes
export class FolderWatch {
    private watchers: FSWatcher[] = [];
    private timer: ReturnType<typeof setTimeout> | null = null;
    private began: number | null = null;
    private changed: () => void;
    private now: () => number;

    constructor(changed: () => void, now: () => number = Date.now) {
        this.changed = changed;
        this.now = now;
    }

    start(paths: string[], log: (line: string) => void = () => {}): void {
        for (const path of paths) {
            try {
                const w = watch(path, { recursive: true }, () => this.poke());
                w.on('error', e => {
                    log(`stopped watching ${path} (${e.message}); its changes are still found each look`);
                    w.close();
                });
                this.watchers.push(w);
            } catch (e) {
                log(`can't watch ${path} (${(e as Error).message}); its changes are found each look`);
            }
        }
    }

    //  A change seen: the look put off until things are quiet, but no
    //  later than BurstMs after the burst began
    poke(): void {
        const now = this.now();
        this.began ??= now;
        if (this.timer) {
            clearTimeout(this.timer);
        }
        const wait = Math.max(0, Math.min(QuietMs, this.began + BurstMs - now));
        this.timer = setTimeout(() => {
            this.timer = null;
            this.began = null;
            this.changed();
        }, wait);
        this.timer.unref?.();
    }

    stop(): void {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        for (const w of this.watchers) {
            w.close();
        }
        this.watchers = [];
    }
}
