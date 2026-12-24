//  Signed in at the hub, signed in at its boards (build_hub_sign_on.md).
//
//  Someone signed in at the hub opens a board's terminal; the hub makes a
//  ticket, a random string that means nothing by itself, and keeps (under
//  its hash, in memory only) whom and which board it is for. The ticket
//  reaches the board in a cookie on the board's address, which the hub
//  serves, and the board sends it back with its tunnel token to learn who
//  it is. Each ticket lasts a minute, is for one board, and works once.
//
//  A ticket made from a portal on the map (/signon/<board>?portal=<name>)
//  also carries the portal's name, one the board's rooms list, so the board
//  can start them in that portal's menu (build_mud_trial.md).
//
//  The ticket also starts a sign-on session (schema 32): a second cookie,
//  hub_signon_session, on the board's address alone, with which the board
//  can ask again who someone is when its terminal reconnects or is
//  reloaded, for up to SessionSeconds. It is tied to the hub session it
//  was made from, and ends with it: signing out of the hub, or the hub
//  session running out, ends every board's session made from it. The
//  person's "sign me in to boards" setting is checked each time.
//
//  Three switches must all be on: the hub's (signOn.enabled), the hub's
//  allowing that board (signOn.boards), and the board's own
//  (atProto.hub.signOn, which it says in its presence reports).

import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import { hashToken } from './tokens.ts';
import { NoGrants, type Granted } from './access.ts';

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
//  its page's own script: on to the board without a press
export const SignOnScriptPath = '/signon.js';
export const SignOnScript = "document.getElementById('go').submit();\n";
//  a sign-on session's cookie, on the board's address alone, and how long
//  it lasts at most (the hub session it came from may end it sooner)
export const SessionCookie = 'hub_signon_session';
export const SessionSeconds = 12 * 60 * 60;
const TokenRe = /^[A-Za-z0-9_-]{43}$/;
//  a portal's name, as board_places.ts takes it
export const PortalRe = /^[a-z0-9][a-z0-9 -]{0,23}$/;

export interface SignOnIdentity {
    did: string;
    handle: string | null;
}

//  |portal| if it is one of |bbs|'s portals in |places| (the map's), else
//  null: what a sign-on ticket may carry
export function portalOf(
    places: readonly { portals?: readonly { name: string; board: string }[] }[] | undefined,
    bbs: string,
    portal: string | null
): string | null {
    return portal && PortalRe.test(portal) && places?.some(p => p.portals?.some(x => x.board === bbs && x.name === portal))
        ? portal
        : null;
}

//  what the board learns: who, and the portal they came through, if any
export interface SignOnTicket extends SignOnIdentity {
    portal: string | null;
}

interface Waiting extends SignOnTicket {
    bbs: string;
    expiresAt: number;
    //  the hub session it was made in (its token's hash), if any
    webSession: string | null;
}

export class SignOn {
    config: HubConfig;
    now: () => number;
    waiting = new Map<string, Waiting>();
    made = new Map<string, number[]>();
    //  boards that said, in their latest presence report, that they take
    //  sign-on (atProto.hub.signOn)
    takes = new Set<string>();

    //  boards granted sign-on on request (access.ts)
    access: Granted;

    //  where sign-on sessions are kept (the registry's); none, none made
    db: DatabaseSync | null;

    constructor(config: HubConfig, now: () => number = Date.now, access: Granted = NoGrants, db: DatabaseSync | null = null) {
        this.config = config;
        this.now = now;
        this.access = access;
        this.db = db;
    }

    //  Whether the hub lets this board take sign-on: its own switch, and
    //  the board among those allowed, or granted it. The board must also
    //  take it.
    allows(bbs: string): boolean {
        const { enabled, boards } = this.config.signOn;
        return enabled && ('all' === boards || boards.includes(bbs) || this.access.has(bbs, 'sign-on'));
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

    //  A ticket for |who| at |bbs|, through |portal| if given, or null: the
    //  hub doesn't let that board take sign-on, they've had their tickets
    //  for the minute, or too many wait. The caller checks the portal is
    //  one of the board's.
    make(who: SignOnIdentity, bbs: string, portal: string | null = null, webSession: string | null = null): string | null {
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
            portal: portal && PortalRe.test(portal) ? portal : null,
            bbs,
            expiresAt: now + TicketSeconds * 1000,
            webSession,
        });
        return ticket;
    }

    //  A sign-on session for the browser |ticket| is on its way to, at
    //  |bbs|: made from the ticket's hub session, replacing an earlier one
    //  from it for that board. Null without one, or for a ticket that isn't
    //  good; the ticket itself stays for the board to redeem
    session(ticket: unknown, bbs: string): string | null {
        if (!this.db || 'string' !== typeof ticket || !TokenRe.test(ticket)) {
            return null;
        }
        const found = this.waiting.get(hashToken(ticket));
        const now = this.now();
        if (!found || found.bbs !== bbs || found.expiresAt <= now || !found.webSession) {
            return null;
        }
        const token = randomBytes(32).toString('base64url');
        this.db.prepare('DELETE FROM signon_session WHERE expires_at <= ?').run(now);
        this.db.prepare('DELETE FROM signon_session WHERE web_session = ? AND bbs = ?').run(found.webSession, bbs);
        try {
            this.db
                .prepare('INSERT INTO signon_session (token_hash, web_session, bbs, expires_at) VALUES (?, ?, ?, ?)')
                .run(hashToken(token), found.webSession, bbs, now + SessionSeconds * 1000);
        } catch {
            //  the hub session has just ended, or the board has gone
            return null;
        }
        return token;
    }

    //  Whom a sign-on session is for, if it is for |bbs|, it and its hub
    //  session are still good, and the hub still lets that board take
    //  sign-on; null otherwise. Kept: it signs the browser in again
    resume(token: unknown, bbs: string): SignOnIdentity | null {
        if (!this.db || 'string' !== typeof token || !TokenRe.test(token)) {
            return null;
        }
        const now = this.now();
        const row = this.db
            .prepare(
                `SELECT s.bbs, s.expires_at, w.did, w.handle, w.expires_at AS web_expires
                 FROM signon_session s JOIN web_session w ON w.token_hash = s.web_session
                 WHERE s.token_hash = ?`
            )
            .get(hashToken(token)) as
            | { bbs: string; expires_at: number; did: string; handle: string | null; web_expires: number }
            | undefined;
        if (!row || row.bbs !== bbs || row.expires_at <= now || row.web_expires <= now || !this.allows(bbs)) {
            return null;
        }
        return { did: row.did, handle: row.handle };
    }

    //  Whom |ticket| is for, if it is for |bbs|, still good, and the hub
    //  still lets that board take sign-on; null otherwise. Gone either way:
    //  a ticket is looked at once.
    redeem(ticket: unknown, bbs: string): SignOnTicket | null {
        if ('string' !== typeof ticket || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) {
            return null;
        }
        const key = hashToken(ticket);
        const found = this.waiting.get(key);
        this.waiting.delete(key);
        if (!found || found.bbs !== bbs || found.expiresAt <= this.now() || !this.allows(bbs)) {
            return null;
        }
        return { did: found.did, handle: found.handle, portal: found.portal };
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
