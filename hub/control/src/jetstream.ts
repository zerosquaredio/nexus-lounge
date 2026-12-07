//  Following the AT network's changes to listings and status, live, through
//  a Jetstream v2 (a JSON form of the network's event stream, filtered to our
//  record types; network.bsky.jetstream.subscribeEvents). Resumes from where
//  it stopped after a restart; if it was away longer than the stream keeps
//  (about 36 hours on Bluesky's), main.ts runs a sweep. Changes to the art
//  accounts publish (assets, live objects, rooms) are passed on to |onAsset|,
//  with the kind of record, so only that kind's readers read that account
//  again (follower.ts).
//
//  Two sockets: one for our records' changes, from every account (or, in
//  "hub" scope, the hub's BBSes), and one for account events (active or not;
//  account_status.ts) from only the accounts the hub holds something of.
//  v2 filters account events by account, which v1 couldn't.

import { accountEvent } from './account_status.ts';
import { collections, type Directory } from './directory.ts';

//  An event, as the rest of the hub reads it (readFrame makes one of a v2
//  frame): the account, the stream's sequence number (its cursor), when the
//  stream saw it, and what it is
export interface JetstreamEvent {
    did?: unknown;
    seq?: unknown;
    time?: unknown;
    kind?: unknown;
    commit?: { operation?: unknown; collection?: unknown; rkey?: unknown; cid?: unknown; record?: unknown };
    account?: unknown;
}

const EventType = 'network.bsky.jetstream.subscribeEvents#';
const Subprotocol = 'xrpc.v1.json';

//  A v2 frame, {"$type": "message", "payload": {"$type": "...#commit", did,
//  seq, time, operation, collection, rkey, cid, record}} (or "#account" with
//  an "account": {active, status}), as an event; or a note from the stream
//  (an "info" frame, such as a cursor older than it keeps; or an error)
export function readFrame(frame: unknown): { event?: JetstreamEvent; note?: string } {
    const f = (frame && 'object' === typeof frame ? frame : {}) as Record<string, unknown>;
    const payload = (f.payload && 'object' === typeof f.payload ? f.payload : {}) as Record<string, unknown>;
    if ('message' === f.$type) {
        const type = 'string' === typeof payload.$type ? payload.$type : '';
        if (!type.startsWith(EventType)) {
            return {};
        }
        const kind = type.slice(EventType.length);
        const event: JetstreamEvent = { did: payload.did, seq: payload.seq, time: payload.time, kind };
        if ('commit' === kind) {
            const { operation, collection, rkey, cid, record } = payload;
            event.commit = { operation, collection, rkey, cid, record };
        } else if ('account' === kind) {
            event.account = payload.account;
        }
        return { event };
    }
    const said = (v: unknown) => ('string' === typeof v ? v.slice(0, 200) : '');
    const name = said(f.error) || said(payload.name) || said(f.name) || said(f.$type);
    const message = said(f.message) || said(payload.message);
    return name || message ? { note: `${name}${name && message ? ': ' : ''}${message}` } : {};
}

//  Apply one event; true if it changed the directory
export function applyEvent(directory: Directory, event: JetstreamEvent): boolean {
    if ('commit' !== event.kind || 'string' !== typeof event.did || !event.commit) {
        return false;
    }
    const { operation, collection, rkey, cid, record } = event.commit;
    if ('self' !== rkey) {
        return false;
    }
    const names = collections(directory.config);
    const did = event.did;
    if (names.listing === collection) {
        if ('delete' === operation) {
            directory.deleteListing(did);
            return true;
        }
        return 'string' === typeof cid && directory.putListing(did, cid, record);
    }
    if (names.status === collection && directory.entry(did)) {
        if ('delete' === operation) {
            directory.deleteStatus(did);
        } else if ('string' === typeof cid) {
            directory.putStatus(did, cid, record);
        }
        return true;
    }
    return false;
}

//  A cursor saved before v2 is a time in microseconds; v2 still takes one
//  (any value from 10^15 up), so it carries over
const isTimeCursor = (cursor: number) => cursor >= 1e15;

//  The socket for our records' changes
export function streamUrl(directory: Directory, cursor: string | null): string | null {
    const names = collections(directory.config);
    const url = new URL(directory.config.directory.jetstream);
    url.searchParams.set('kinds', 'commit');
    //  identity events too, only to keep the cursor current: our records
    //  are rare, and a cursor hours old would be too old after a day away
    //  (they come every second or so, and are otherwise not used)
    url.searchParams.append('kinds', 'identity');
    url.searchParams.append('collections', names.listing);
    url.searchParams.append('collections', names.status);
    url.searchParams.append('collections', names.asset);
    url.searchParams.append('collections', names.manifest);
    if (directory.config.compute.enabled) {
        url.searchParams.append('collections', names.object);
    }
    //  boards' rooms: from those hub.json lets, or granted rooms on request
    if (directory.config.space.enabled) {
        url.searchParams.append('collections', names.place);
    }
    if ('hub' === directory.config.directory.scope) {
        const dids = directory.registry
            .list()
            .map(b => b.bbsDid)
            .filter((d): d is string => !!d);
        if (!dids.length) {
            return null; //  nothing to follow yet
        }
        //  sent in the address, which keeps it to a few hundred accounts;
        //  a larger hub uses "network" scope
        for (const did of dids.slice(0, 200)) {
            url.searchParams.append('dids', did);
        }
    }
    const n = Number(cursor);
    if (cursor && Number.isSafeInteger(n) && n > 0) {
        //  from where it stopped (the stream starts at the cursor itself:
        //  events seen twice change nothing); a time, a few seconds back
        url.searchParams.set('cursor', String(isTimeCursor(n) ? n - 5_000_000 : n));
    }
    return url.toString();
}

//  More accounts than this, and the socket for account events takes every
//  account's, leaving it to AccountStatuses.concerns to pick ours
export const AccountsInAddress = 300;

//  The socket for account events: those of |dids|, or of everyone if they
//  are too many to name in the address
export function accountsUrl(directory: Directory, dids: string[], cursor: number | null): string | null {
    const wanted = [...new Set(dids)];
    if (!wanted.length) {
        return null;
    }
    const url = new URL(directory.config.directory.jetstream);
    url.searchParams.set('kinds', 'account');
    if (wanted.length <= AccountsInAddress) {
        for (const did of wanted) {
            url.searchParams.append('dids', did);
        }
    }
    if (cursor) {
        url.searchParams.set('cursor', String(cursor));
    }
    return url.toString();
}

//  The kinds of a board's records the hub reads: assets (art, models,
//  programs and types), live objects and rooms
export type RecordKind = 'asset' | 'object' | 'place' | 'manifest';

//  The account whose assets, live objects or rooms an event changes, and
//  which of them, if it is one
export function recordChange(directory: Directory, event: JetstreamEvent): { did: string; kind: RecordKind } | null {
    if ('commit' !== event.kind || 'string' !== typeof event.did) {
        return null;
    }
    const names = collections(directory.config);
    const collection = String(event.commit?.collection ?? '');
    const kind = (['asset', 'object', 'place', 'manifest'] as const).find(k => names[k] === collection);
    return kind ? { did: event.did, kind } : null;
}

//  The account whose assets, live objects or rooms an event changes
export function assetChange(directory: Directory, event: JetstreamEvent): string | null {
    return recordChange(directory, event)?.did ?? null;
}

//  Why the stream refused to open |url|: it answers the same address over
//  HTTP with its error, such as {"error": "CursorTooOld", ...}
export async function refusal(url: string, get: typeof fetch = fetch): Promise<string | null> {
    try {
        const reply = await get(url.replace(/^ws/, 'http'), { signal: AbortSignal.timeout(10_000) });
        if (reply.ok) {
            return null;
        }
        const body = (await reply.json().catch(() => ({}))) as { error?: unknown };
        return 'string' === typeof body.error ? body.error : `HTTP ${reply.status}`;
    } catch {
        return null;
    }
}

//  One socket, opened again when it closes (backing off), and every
//  |refreshMs| so |address| can change; |failed| hears of each try that
//  didn't open
function keepOpen(
    address: () => string | null,
    onOpen: () => void,
    onFrame: (frame: unknown) => void,
    refreshMs: number,
    failed: (url: string) => Promise<void> = async () => {}
): { stop(): void } {
    let socket: WebSocket | null = null;
    let stopped = false;
    let delay = 1_000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
        if (stopped) {
            return;
        }
        const url = address();
        if (!url) {
            timer = setTimeout(connect, 10 * 60 * 1000);
            return;
        }
        let opened = false;
        socket = new WebSocket(url, [Subprotocol]);
        socket.onopen = () => {
            opened = true;
            delay = 1_000;
            onOpen();
        };
        socket.onmessage = message => {
            let frame: unknown;
            try {
                frame = JSON.parse(String(message.data));
            } catch {
                return;
            }
            onFrame(frame);
        };
        socket.onclose = () => {
            socket = null;
            if (stopped) {
                return;
            }
            const again = () => {
                timer = setTimeout(connect, delay);
                delay = Math.min(delay * 2, 60_000);
            };
            if (opened) {
                again();
            } else {
                void failed(url).finally(again);
            }
        };
        socket.onerror = () => {}; //  onclose follows
    };

    connect();
    const refresh = setInterval(() => socket?.close(), refreshMs);

    return {
        stop() {
            stopped = true;
            clearInterval(refresh);
            if (timer) {
                clearTimeout(timer);
            }
            socket?.close();
        },
    };
}

export function followStream(
    directory: Directory,
    log: (line: string) => void,
    onAsset: (did: string, kind: RecordKind) => void = () => {},
    //  an account became active or not (account_status.ts)
    onAccount: (did: string, active: boolean, status: string | null) => void = () => {},
    //  the accounts whose account events to follow (AccountStatuses.concerned)
    accounts: () => string[] = () => [],
    //  it was away longer than the stream keeps: what it missed wants a sweep
    onTooOld: () => void = () => {},
    get: typeof fetch = fetch
): { stop(): void } {
    let lastSaved = 0;
    const note = (said: string | undefined) => said && log(`directory: the stream says ${said}`);

    const records = keepOpen(
        () => streamUrl(directory, directory.getState('cursor')),
        () => log('directory: following the network'),
        frame => {
            const { event, note: said } = readFrame(frame);
            note(said);
            if (!event) {
                return;
            }
            if (applyEvent(directory, event)) {
                log(
                    `directory: ${String(event.commit?.operation)} ${String(event.commit?.collection)} from ${String(event.did)}`
                );
            }
            const changed = recordChange(directory, event);
            if (changed) {
                onAsset(changed.did, changed.kind);
            }
            if ('number' === typeof event.seq && Date.now() - lastSaved > 5_000) {
                directory.setState('cursor', String(event.seq));
                if ('string' === typeof event.time) {
                    directory.setState('cursorAt', event.time);
                }
                lastSaved = Date.now();
            }
        },
        //  in "hub" scope the set of accounts changes as sysops register
        'hub' === directory.config.directory.scope ? 10 * 60 * 1000 : 24 * 60 * 60 * 1000,
        async url => {
            if (!new URL(url).searchParams.has('cursor')) {
                return;
            }
            const why = await refusal(url, get);
            if ('CursorTooOld' === why) {
                log('directory: away longer than the stream keeps; starting from now, and sweeping');
                directory.setState('cursor', '');
                onTooOld();
            }
        }
    );

    //  account events: no saved cursor, as the hourly question to each
    //  account's host covers a restart; kept across the socket's refreshes
    let accountCursor: number | null = null;
    const accountEvents = keepOpen(
        () => accountsUrl(directory, accounts(), accountCursor),
        () => {},
        frame => {
            const { event, note: said } = readFrame(frame);
            note(said);
            const account = event && accountEvent(event);
            if ('number' === typeof event?.seq) {
                accountCursor = event.seq;
            }
            if (account) {
                onAccount(account.did, account.active, account.status);
            }
        },
        //  the accounts the hub holds something of change
        10 * 60 * 1000,
        async () => {
            accountCursor = null; //  perhaps too old: from now
        }
    );

    return {
        stop() {
            records.stop();
            accountEvents.stop();
        },
    };
}
