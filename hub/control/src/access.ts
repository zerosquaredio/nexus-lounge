//  Access requests, stage 1 (build_access_requests.md): a board asks the
//  hub for something hub.json grants boards (rooms, live objects, its own
//  object types, sign-on, art, MUD clients), and the hub's admins approve or decline it
//  on the admin page or with hubctl. An approval is kept as a grant, with
//  who gave it and when, and can be taken back. hub.json stays the default:
//  what it grants holds whatever is here, and is changed only there.
//
//  Against floods: only a board's sysop asks for it; one open request per
//  board and thing asked; after a decline, 7 days before asking for that
//  again unless an admin invites it; an unanswered request lapses after 30
//  days; at most 10 open requests per sysop across their boards.
//
//  Kept in the registry's database and read again every half minute (and
//  at once after a change made in this process), so a decision made with
//  hubctl reaches the running hub without a restart.

import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { currentActor, Moderation, withActor } from './moderation.ts';
import type { Bbs } from './registry.ts';

//  What a board may ask for, each as a hub.json setting does today
export type BoardAsk =
    | 'rooms'
    | 'rooms-free'
    | 'rooms-offline'
    | 'objects'
    | 'types'
    | 'sign-on'
    | 'art'
    | 'mud-clients';
export const BoardAsks: readonly BoardAsk[] = [
    'rooms',
    'rooms-free',
    'rooms-offline',
    'objects',
    'types',
    'sign-on',
    'art',
    'mud-clients',
];

//  How each is named, to the sysop and the admins
export const AskNames: Record<BoardAsk, string> = {
    rooms: 'rooms, each approved by an admin',
    'rooms-free': 'rooms that open at once',
    'rooms-offline': 'its rooms staying open while it is offline',
    objects: 'live objects',
    types: 'object types of its own, each approved by an admin',
    'sign-on': 'sign-on from the hub',
    art: 'its art on the hub',
    'mud-clients': "MUD clients, through the hub's gate",
};

export type RequestStatus = 'open' | 'approved' | 'declined' | 'lapsed' | 'withdrawn';

export const MaxAskNote = 500;
export const MaxReason = 300;
export const DeclineWaitDays = 7;
export const LapseDays = 30;
export const MaxOpenPerOwner = 10;
const DayMs = 24 * 60 * 60 * 1000;

export interface AccessRequest {
    id: number;
    //  stage 1: a board asks the hub
    kind: 'board';
    area: 'hub';
    bbs: string;
    //  who asked: the board's sysop then
    owner: string;
    what: BoardAsk;
    note: string;
    askedAt: string;
    status: RequestStatus;
    //  as the log names them ("web:<DID>", "hubctl:<login>"), and when
    decidedBy: string | null;
    decidedAt: string | null;
    //  a decline's reason, which the sysop sees
    reason: string | null;
    //  an admin let it ask again before the wait was over
    invitedAt: string | null;
    //  when the admins were sent a DM about it
    noticedAt: string | null;
}

export interface AccessGrant {
    id: number;
    area: 'hub';
    bbs: string;
    what: BoardAsk;
    requestId: number | null;
    grantedBy: string;
    grantedAt: string;
    revokedBy: string | null;
    revokedAt: string | null;
}

interface RequestRow {
    id: number;
    kind: 'board';
    area: 'hub';
    bbs: string;
    owner: string;
    what: BoardAsk;
    note: string;
    asked_at: string;
    status: RequestStatus;
    decided_by: string | null;
    decided_at: string | null;
    reason: string | null;
    invited_at: string | null;
    noticed_at: string | null;
}

interface GrantRow {
    id: number;
    area: 'hub';
    bbs: string;
    what: BoardAsk;
    request_id: number | null;
    granted_by: string;
    granted_at: string;
    revoked_by: string | null;
    revoked_at: string | null;
}

const toRequest = (r: RequestRow): AccessRequest => ({
    id: r.id,
    kind: r.kind,
    area: r.area,
    bbs: r.bbs,
    owner: r.owner,
    what: r.what,
    note: r.note,
    askedAt: r.asked_at,
    status: r.status,
    decidedBy: r.decided_by,
    decidedAt: r.decided_at,
    reason: r.reason,
    invitedAt: r.invited_at,
    noticedAt: r.noticed_at,
});

const toGrant = (r: GrantRow): AccessGrant => ({
    id: r.id,
    area: r.area,
    bbs: r.bbs,
    what: r.what,
    requestId: r.request_id,
    grantedBy: r.granted_by,
    grantedAt: r.granted_at,
    revokedBy: r.revoked_by,
    revokedAt: r.revoked_at,
});

export const isBoardAsk = (v: unknown): v is BoardAsk => 'string' === typeof v && (BoardAsks as string[]).includes(v);

//  Words someone typed, as one paragraph at most |max| long
function cleanText(text: string, max: number, what: string): string {
    const one = text
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
        .trim();
    if (one.length > max) {
        throw new HubError('usage', `${what} can be up to ${max} characters`);
    }
    return one;
}

//  What this hub offers boards to ask for: what it has turned on
export function offeredAsks(config: HubConfig): BoardAsk[] {
    return BoardAsks.filter(a =>
        a.startsWith('rooms')
            ? config.space.enabled
            : 'objects' === a || 'types' === a
              ? config.compute.enabled
              : 'sign-on' === a
                ? config.signOn.enabled
                : 'mud-clients' === a
                  ? config.mudClients.enabled
                  : true
    );
}

//  Whether hub.json itself grants |bbs| this
export function fileHas(config: HubConfig, bbs: string, what: BoardAsk): boolean {
    const places = config.space.boardPlaces[bbs];
    switch (what) {
        case 'rooms':
            return !!places;
        case 'rooms-free':
            return 'free' === places?.rooms;
        case 'rooms-offline':
            return !!places?.whileOffline;
        case 'objects':
            return 'registered' === config.compute.owners || config.compute.owners.includes(bbs);
        case 'types':
            return 'none' !== (Object.hasOwn(config.compute.boardTypes, bbs) ? config.compute.boardTypes[bbs] : 'none');
        case 'sign-on':
            return 'all' === config.signOn.boards || config.signOn.boards.includes(bbs);
        case 'art':
            return config.assets.boardArt.includes(bbs);
        case 'mud-clients':
            return 'all' === config.mudClients.boards || config.mudClients.boards.includes(bbs);
    }
}

//  Whether |bbs| may take MUD clients through the hub's gate: the hub has
//  the gate on, and hub.json or a grant lets the board
export function takesMudClients(config: HubConfig, bbs: string, granted: (what: BoardAsk) => boolean): boolean {
    return config.mudClients.enabled && (fileHas(config, bbs, 'mud-clients') || granted('mud-clients'));
}

//  A board's rooms setting: hub.json's, with what it was granted here on
//  top (a grant only adds); null: it may not add rooms
export function roomSettingOf(
    config: HubConfig,
    bbs: string,
    granted: (what: BoardAsk) => boolean
): HubConfig['space']['boardPlaces'][string] | null {
    const file = config.space.boardPlaces[bbs];
    if (!file && !granted('rooms') && !granted('rooms-free')) {
        return null;
    }
    return {
        rooms: 'free' === file?.rooms || granted('rooms-free') ? 'free' : 'approve',
        whileOffline: !!file?.whileOffline || granted('rooms-offline'),
        ...(undefined !== file?.max ? { max: file.max } : {}),
    };
}

//  What the parts of the hub that grant things ask: whether a board was
//  granted this here (hub.json is asked apart)
export interface Granted {
    has(bbs: string, what: BoardAsk): boolean;
}
export const NoGrants: Granted = { has: () => false };

export class Access implements Granted {
    db: DatabaseSync;
    now: () => number;
    moderation: Moderation;
    private active = new Map<string, Set<BoardAsk>>();
    private seen = '';
    private listeners: ((boards: string[]) => void)[] = [];

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
        this.moderation = new Moderation(db, now);
        this.refresh();
    }

    stamp(): string {
        return new Date(this.now()).toISOString();
    }

    //  Told the boards whose grants changed, whether here or by hubctl
    onChange(listener: (boards: string[]) => void): void {
        this.listeners.push(listener);
    }

    has(bbs: string, what: BoardAsk): boolean {
        return this.active.get(bbs)?.has(what) ?? false;
    }

    //  Read the grants again, and let lapse what waited too long. Returns
    //  the boards whose grants changed, and tells the listeners
    refresh(): string[] {
        this.lapse();
        const rows = this.db
            .prepare('SELECT bbs, what FROM access_grant WHERE revoked_at IS NULL ORDER BY bbs, what')
            .all() as { bbs: string; what: BoardAsk }[];
        const seen = JSON.stringify(rows);
        if (seen === this.seen) {
            return [];
        }
        const first = '' === this.seen;
        const before = this.active;
        const active = new Map<string, Set<BoardAsk>>();
        for (const r of rows) {
            if (!active.has(r.bbs)) active.set(r.bbs, new Set());
            active.get(r.bbs)!.add(r.what);
        }
        this.seen = seen;
        this.active = active;
        const boards = [...new Set([...before.keys(), ...active.keys()])].filter(
            b => [...(before.get(b) ?? [])].sort().join() !== [...(active.get(b) ?? [])].sort().join()
        );
        if (!first && boards.length) {
            for (const listener of this.listeners) listener(boards);
        }
        return boards;
    }

    //  Open requests asked longer ago than LapseDays lapse, logged as the hub's
    private lapse(): void {
        const before = new Date(this.now() - LapseDays * DayMs).toISOString();
        const old = this.db
            .prepare("SELECT * FROM access_request WHERE status = 'open' AND asked_at < ?")
            .all(before) as unknown as RequestRow[];
        if (!old.length) {
            return;
        }
        const at = this.stamp();
        const mark = this.db.prepare(
            "UPDATE access_request SET status = 'lapsed', decided_at = ?, decided_by = '' WHERE id = ? AND status = 'open'"
        );
        withActor('', () => {
            for (const r of old) {
                if (mark.run(at, r.id).changes) {
                    this.moderation.log('access-lapse', r.bbs, `#${r.id} ${r.what}`);
                }
            }
        });
    }

    request(id: number): AccessRequest | null {
        const row = this.db.prepare('SELECT * FROM access_request WHERE id = ?').get(id) as RequestRow | undefined;
        return row ? toRequest(row) : null;
    }

    //  Requests, oldest first: all, or by status, board or owner
    requests(filter: { status?: RequestStatus; bbs?: string; owner?: string } = {}): AccessRequest[] {
        const where: string[] = [];
        const args: string[] = [];
        for (const [column, value] of [
            ['status', filter.status],
            ['bbs', filter.bbs],
            ['owner', filter.owner],
        ] as const) {
            if (undefined !== value) {
                where.push(`${column} = ?`);
                args.push(value);
            }
        }
        return (
            this.db
                .prepare(`SELECT * FROM access_request ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id`)
                .all(...args) as unknown as RequestRow[]
        ).map(toRequest);
    }

    //  What waits for the admins, oldest first
    open(): AccessRequest[] {
        this.lapse();
        return this.requests({ status: 'open' });
    }

    //  Each thing's latest request from |bbs|, for its sysop's page
    latestFor(bbs: string): Map<BoardAsk, AccessRequest> {
        const latest = new Map<BoardAsk, AccessRequest>();
        for (const r of this.requests({ bbs })) latest.set(r.what, r);
        return latest;
    }

    //  When a declined request's board may ask for that again; null: now
    askAgainAt(r: AccessRequest): string | null {
        if ('declined' !== r.status || r.invitedAt || !r.decidedAt) {
            return null;
        }
        const at = Date.parse(r.decidedAt) + DeclineWaitDays * DayMs;
        return at > this.now() ? new Date(at).toISOString() : null;
    }

    grant(id: number): AccessGrant | null {
        const row = this.db.prepare('SELECT * FROM access_grant WHERE id = ?').get(id) as GrantRow | undefined;
        return row ? toGrant(row) : null;
    }

    //  Grants in force, of one board or all
    grants(bbs?: string): AccessGrant[] {
        return (
            (undefined === bbs
                ? this.db.prepare('SELECT * FROM access_grant WHERE revoked_at IS NULL ORDER BY bbs, id').all()
                : this.db
                      .prepare('SELECT * FROM access_grant WHERE revoked_at IS NULL AND bbs = ? ORDER BY id')
                      .all(bbs)) as unknown as GrantRow[]
        ).map(toGrant);
    }

    //  |by| (its sysop) asks for |what| for |bbs|. |has| says what the board
    //  has now, from hub.json or here; |offered|, what this hub offers.
    //  Asking for something already open changes nothing: that request is
    //  given back, with |already|
    ask(
        bbs: Bbs,
        by: string,
        what: BoardAsk,
        note: string,
        has: (what: BoardAsk) => boolean,
        offered: readonly BoardAsk[]
    ): { request: AccessRequest; already: boolean } {
        if (bbs.sysopDid !== by) {
            throw new HubError('forbidden', `Only ${bbs.name}'s sysop may ask for it.`);
        }
        if ('active' !== bbs.state) {
            throw new HubError('usage', `${bbs.name} is suspended; ask the hub's admin.`);
        }
        if (!isBoardAsk(what) || !offered.includes(what)) {
            throw new HubError('usage', "This hub doesn't offer that to boards.");
        }
        if (has(what)) {
            throw new HubError('usage', `${bbs.name} has ${AskNames[what]} already.`);
        }
        if ('rooms-offline' === what && !has('rooms')) {
            throw new HubError('usage', `${bbs.name} needs rooms first.`);
        }
        if ('types' === what && !has('objects')) {
            throw new HubError('usage', `${bbs.name} needs live objects first.`);
        }
        const text = cleanText(note, MaxAskNote, 'A note');
        this.lapse();
        const open = this.requests({ bbs: bbs.name, status: 'open' }).find(r => r.what === what);
        if (open) {
            return { request: open, already: true };
        }
        const last = this.requests({ bbs: bbs.name }).filter(r => r.what === what).pop();
        const wait = last ? this.askAgainAt(last) : null;
        if (wait) {
            throw new HubError(
                'usage',
                `That was declined; ${bbs.name} may ask for it again from ${wait.slice(0, 16).replace('T', ' ')} UTC.`
            );
        }
        if (this.requests({ owner: by, status: 'open' }).length >= MaxOpenPerOwner) {
            throw new HubError(
                'usage',
                `You have ${MaxOpenPerOwner} requests waiting already; ask again once the admins have answered some.`
            );
        }
        const id = Number(
            this.db
                .prepare(
                    `INSERT INTO access_request (kind, area, bbs, owner, what, note, asked_at, status)
                     VALUES ('board', 'hub', ?, ?, ?, ?, ?, 'open')`
                )
                .run(bbs.name, by, what, text, this.stamp()).lastInsertRowid
        );
        this.moderation.log('access-ask', bbs.name, `#${id} ${what}`);
        return { request: this.request(id)!, already: false };
    }

    //  An open request, or an error saying why it can't be acted on
    private openOne(id: number): AccessRequest {
        const r = this.request(id);
        if (!r) {
            throw new HubError('not-found', `There's no request #${id}.`);
        }
        if ('open' !== r.status) {
            throw new HubError('usage', `Request #${id} is ${r.status} already.`);
        }
        return r;
    }

    //  Its sysop takes back a request they made
    withdraw(id: number, by: string): AccessRequest {
        const r = this.request(id);
        if (!r || r.owner !== by) {
            throw new HubError('not-found', `You have no request #${id}.`);
        }
        this.openOne(id);
        this.decide(id, 'withdrawn', null);
        this.moderation.log('access-withdraw', r.bbs, `#${id} ${r.what}`);
        return this.request(id)!;
    }

    private decide(id: number, status: RequestStatus, reason: string | null): void {
        this.db
            .prepare('UPDATE access_request SET status = ?, decided_by = ?, decided_at = ?, reason = ? WHERE id = ?')
            .run(status, currentActor(), this.stamp(), reason, id);
    }

    //  Approve: the board gets it at once, as a grant
    approve(id: number): { request: AccessRequest; grant: AccessGrant } {
        const r = this.openOne(id);
        const at = this.stamp();
        this.decide(id, 'approved', null);
        const grantId = Number(
            this.db
                .prepare(
                    `INSERT INTO access_grant (area, bbs, what, request_id, granted_by, granted_at)
                     VALUES ('hub', ?, ?, ?, ?, ?)`
                )
                .run(r.bbs, r.what, id, currentActor(), at).lastInsertRowid
        );
        this.moderation.log('access-approve', r.bbs, `#${id} ${r.what}`);
        this.refresh();
        return { request: this.request(id)!, grant: this.grant(grantId)! };
    }

    //  Decline, with a reason its sysop sees; they wait DeclineWaitDays
    //  before asking for that again
    decline(id: number, reason = ''): AccessRequest {
        const r = this.openOne(id);
        const why = cleanText(reason, MaxReason, 'A reason');
        this.decide(id, 'declined', why || null);
        this.moderation.log('access-decline', r.bbs, `#${id} ${r.what}${why ? `: ${why}` : ''}`);
        return this.request(id)!;
    }

    //  Let a declined request's board ask again before the wait is over
    invite(id: number): AccessRequest {
        const r = this.request(id);
        if (!r) {
            throw new HubError('not-found', `There's no request #${id}.`);
        }
        if ('declined' !== r.status || r.invitedAt) {
            throw new HubError('usage', `Request #${id} isn't declined, or its board was invited already.`);
        }
        this.db.prepare('UPDATE access_request SET invited_at = ? WHERE id = ?').run(this.stamp(), id);
        this.moderation.log('access-invite', r.bbs, `#${id} ${r.what}`);
        return this.request(id)!;
    }

    //  Take a grant back: the board loses it at once
    revoke(id: number): AccessGrant {
        const g = this.grant(id);
        if (!g || g.revokedAt) {
            throw new HubError('not-found', `There's no grant #${id} in force.`);
        }
        this.db
            .prepare('UPDATE access_grant SET revoked_by = ?, revoked_at = ? WHERE id = ?')
            .run(currentActor(), this.stamp(), id);
        this.moderation.log('access-revoke', g.bbs, `grant #${id} ${g.what}`);
        this.refresh();
        return this.grant(id)!;
    }

    //  Open requests the admins haven't been sent a DM about
    unnoticed(): AccessRequest[] {
        return this.open().filter(r => null === r.noticedAt);
    }

    markNoticed(items: AccessRequest[]): void {
        const mark = this.db.prepare('UPDATE access_request SET noticed_at = ? WHERE id = ?');
        const at = this.stamp();
        for (const r of items) mark.run(at, r.id);
    }
}
