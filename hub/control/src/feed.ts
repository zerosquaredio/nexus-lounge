//  What the hub's outside feeds share (H50: the satellites' orbits from
//  CelesTrak, orbits.ts; the Earth's pictures from NASA's EPIC, epic.ts):
//  a download held to a size and a time, naming no one; a file kept beside
//  the database whole or not at all; a tag for what's served; and a timer
//  that looks every so often whether something is due, never two looks at
//  once. Each feed is off unless the hub's admin turns it on.

import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

//  |url|'s body, at most |maxBytes|, within |timeoutMs|; no redirects (a
//  feed's address is its own), and a plain client naming no one
export async function fetchCapped(url: string, accept: string, maxBytes: number, timeoutMs: number, client: string): Promise<Buffer> {
    const res = await fetch(url, {
        headers: { 'user-agent': client, accept },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const said = Number(res.headers.get('content-length'));
    if (said > maxBytes) {
        throw new Error('too big');
    }
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > maxBytes) {
        throw new Error('too big');
    }
    return body;
}

//  |body| kept as |dir|/|name|: written beside it, then moved over it, so a
//  reader finds the old file or the new, never half of one
export function keepFile(dir: string, name: string, body: Buffer | string): void {
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `${name}.tmp`);
    writeFileSync(tmp, body);
    renameSync(tmp, join(dir, name));
}

//  A body as served, with a tag of its contents
export function served(body: Buffer): { body: Buffer; etag: string } {
    return { body, etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"` };
}

//  A feed that looks every |lookMs| whether anything is due (poll), at
//  once when started, one look at a time
export abstract class Poller {
    private timer: ReturnType<typeof setInterval> | null = null;
    private busy = false;
    private readonly lookMs: number;

    protected constructor(lookMs: number) {
        this.lookMs = lookMs;
    }

    start(): void {
        void this.tick();
        this.timer = setInterval(() => void this.tick(), this.lookMs);
        this.timer.unref?.();
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
        }
    }

    //  A look now, unless one is under way
    async tick(): Promise<void> {
        if (this.busy) {
            return;
        }
        this.busy = true;
        try {
            await this.poll();
        } finally {
            this.busy = false;
        }
    }

    protected abstract poll(): Promise<void>;
}
