//  Signed in at the hub, signed in at its boards (build_hub_sign_on.md).
//
//  Someone signed in at the hub opens a board's terminal; the hub makes a
//  ticket, a random string that means nothing by itself, and keeps (under
//  its hash, in memory only) whom and which board it is for. The ticket
//  reaches the board in a cookie on the board's address, which the hub
//  serves, and the board sends it back with its tunnel token to learn who
//  it is. Each ticket lasts a minute, is for one board, and works once.
//
//  Three switches must all be on: the hub's (signOn.enabled), the hub's
//  allowing that board (signOn.boards), and the board's own
//  (atProto.hub.signOn, which it says in its presence reports).

import { randomBytes } from 'node:crypto';
import type { HubConfig } from './config.ts';
import { hashToken } from './tokens.ts';

export const TicketSeconds = 60;
//  per person, a minute
export const TicketsPerMinute = 10;
//  waiting at once, across everyone
export const MaxWaiting = 1000;
//  the cookie that carries a ticket to the board, on its address alone
export const TicketCookie = 'hub_signon';
//  where the hub hands a ticket to a board's address (and the hub's own
//  route that makes one: /signon/<board>)
export const HandOffPath = '/_hub/signon';
export const SignOnPath = '/signon/';

export interface SignOnIdentity {
    did: string;
    handle: string | null;
}

interface Waiting extends SignOnIdentity {
    bbs: string;
    expiresAt: number;
}

export class SignOn {
    config: HubConfig;
    now: () => number;
    waiting = new Map<string, Waiting>();
    made = new Map<string, number[]>();
    //  boards that said, in their latest presence report, that they take
    //  sign-on (atProto.hub.signOn)
    takes = new Set<string>();

    constructor(config: HubConfig, now: () => number = Date.now) {
        this.config = config;
        this.now = now;
    }

    //  Whether the hub lets this board take sign-on: its own switch, and
    //  the board among those allowed. The board must also take it.
    allows(bbs: string): boolean {
        const { enabled, boards } = this.config.signOn;
        return enabled && ('all' === boards || boards.includes(bbs));
    }

    //  What a board's presence report said: whether it takes sign-on
    reported(bbs: string, takes: boolean): void {
        if (takes) {
            this.takes.add(bbs);
        } else {
            this.takes.delete(bbs);
        }
    }

    //  Whether people are sent to |bbs| the sign-on way: the hub lets it,
    //  and it takes it
    offers(bbs: string): boolean {
        return this.allows(bbs) && this.takes.has(bbs);
    }

    //  A ticket for |who| at |bbs|, or null: the hub doesn't let that
    //  board take sign-on, they've had their tickets for the minute, or too
    //  many wait.
    make(who: SignOnIdentity, bbs: string): string | null {
        if (!this.allows(bbs)) {
            return null;
        }
        const now = this.now();
        this.prune(now);
        const recent = (this.made.get(who.did) ?? []).filter(t => t > now - 60_000);
        if (recent.length >= TicketsPerMinute || this.waiting.size >= MaxWaiting) {
            this.made.set(who.did, recent);
            return null;
        }
        recent.push(now);
        this.made.set(who.did, recent);
        const ticket = randomBytes(32).toString('base64url');
        this.waiting.set(hashToken(ticket), {
            did: who.did,
            handle: who.handle,
            bbs,
            expiresAt: now + TicketSeconds * 1000,
        });
        return ticket;
    }

    //  Whom |ticket| is for, if it is for |bbs|, still good, and the hub
    //  still lets that board take sign-on; null otherwise. Gone either way:
    //  a ticket is looked at once.
    redeem(ticket: unknown, bbs: string): SignOnIdentity | null {
        if ('string' !== typeof ticket || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) {
            return null;
        }
        const key = hashToken(ticket);
        const found = this.waiting.get(key);
        this.waiting.delete(key);
        if (!found || found.bbs !== bbs || found.expiresAt <= this.now() || !this.allows(bbs)) {
            return null;
        }
        return { did: found.did, handle: found.handle };
    }

    //  Whom a ticket is for, without using it up: for the "Continue as"
    //  page, which names them before the browser goes on
    peek(ticket: unknown, bbs: string): SignOnIdentity | null {
        if ('string' !== typeof ticket || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) {
            return null;
        }
        const found = this.waiting.get(hashToken(ticket));
        return found && found.bbs === bbs && found.expiresAt > this.now()
            ? { did: found.did, handle: found.handle }
            : null;
    }

    prune(now: number): void {
        for (const [key, w] of this.waiting) {
            if (w.expiresAt <= now) {
                this.waiting.delete(key);
            }
        }
        for (const [did, times] of this.made) {
            if (!times.some(t => t > now - 60_000)) {
                this.made.delete(did);
            }
        }
    }
}
