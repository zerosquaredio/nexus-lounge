//  Groups: one way to name a set of people (build_groups.md). A permission
//  that names people takes a list of up to 10 sets, written the same way
//  everywhere; one check says whether someone is in any of them.
//
//  The check only consults what the hub already holds (its database and
//  settings): it never fetches while someone waits. An AT account's age,
//  for accountDays, is looked up in the background (learnAccounts) and
//  kept; until it is known, accountDays isn't met.

import type { DatabaseSync } from 'node:sqlite';
import { boardActedThrough } from './through_board.ts';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { isDid } from './rules.ts';

export const MaxSets = 10;
export const MaxGroupMembers = 500;
export const MaxGroups = 50;
export const MaxNote = 300;
const MaxDays = 3650;
const DayMs = 24 * 60 * 60 * 1000;
//  Bluesky lists (stage 2): read again this often; at most this many
//  members read from one, and this many lists held in all
const ListMs = 60 * 60 * 1000;
export const MaxListMembers = 500;
export const MaxLists = 100;
//  a list that couldn't be read is tried again after this long
const ListRetryMs = 10 * 60 * 1000;
//  a curation list, not a moderation list (build_groups.md §4)
const CurateList = 'app.bsky.graph.defs#curatelist';

export const BuiltIn = ['everyone', 'signed-in', 'guests', 'sysops', 'moderators'] as const;
export type BuiltInGroup = (typeof BuiltIn)[number];
export const GroupNameRe = /^[a-z][a-z0-9-]{0,23}$/;
const BoardRe = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const HandleRe = /^@?((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)$/;
const ListRe = /^list:at:\/\/(did:[a-z]+:[a-zA-Z0-9._:%-]{1,200})\/app\.bsky\.graph\.list\/([a-zA-Z0-9._:~-]{1,512})$/;

export interface Conditions {
    accountDays?: number;
    hubDays?: number;
    memberDays?: number;
}

export type SetHead =
    | { kind: 'person'; did: string }
    | { kind: 'handle'; handle: string }
    | { kind: 'builtin'; group: BuiltInGroup }
    | { kind: 'group'; name: string }
    | { kind: 'board'; board: string; sysop: boolean }
    | { kind: 'list'; uri: string; owner: string };
export type GroupSet = SetHead & { when: Conditions };

//  Someone as the world knows them: their DID if they have an AT account;
//  if not (a guest), their board and their name there
export interface GroupPerson {
    did: string | null;
    bbs?: string | null;
    user?: string | null;
}

//  One set, from its written form. A handle stays a handle here: settings
//  turn it into its DID when made (resolveSets)
export function parseSet(text: string): GroupSet {
    const given = text.trim();
    const q = given.indexOf('?');
    const head = q < 0 ? given : given.slice(0, q);
    const when = q < 0 ? {} : parseConditions(given.slice(q + 1), given);
    const set = parseHead(head, given);
    if (Object.keys(when).length) {
        if ('person' === set.kind || 'handle' === set.kind) {
            throw new HubError('group', `${given}: one person takes no conditions`);
        }
        if (undefined !== when.memberDays && 'board' !== set.kind) {
            throw new HubError('group', `${given}: memberDays goes with a board: board:NAME?memberDays=N`);
        }
    }
    return { ...set, when };
}

function parseHead(head: string, given: string): SetHead {
    if (isDid(head)) {
        return { kind: 'person', did: head };
    }
    if (head.startsWith('group:')) {
        const name = head.slice(6);
        if ((BuiltIn as readonly string[]).includes(name)) {
            return { kind: 'builtin', group: name as BuiltInGroup };
        }
        if (GroupNameRe.test(name)) {
            return { kind: 'group', name };
        }
        throw new HubError('group', `${given}: a group's name is a-z, 0-9 and -, starting with a letter, up to 24`);
    }
    if (head.startsWith('board:')) {
        const [board, rest] = head.slice(6).split('/', 2) as [string, string | undefined];
        if (!BoardRe.test(board) || (undefined !== rest && 'sysop' !== rest)) {
            throw new HubError('group', `${given}: a board is board:NAME, or board:NAME/sysop`);
        }
        return { kind: 'board', board, sysop: 'sysop' === rest };
    }
    if (head.startsWith('list:')) {
        const m = ListRe.exec(head);
        if (!m || !isDid(m[1] as string)) {
            throw new HubError('group', `${given}: a list is list:at://DID/app.bsky.graph.list/KEY`);
        }
        return { kind: 'list', uri: head.slice(5), owner: m[1] as string };
    }
    const handle = HandleRe.exec(head);
    if (handle && head.startsWith('@')) {
        return { kind: 'handle', handle: (handle[1] as string).toLowerCase() };
    }
    throw new HubError(
        'group',
        `${given}: not a set of people (a DID, @handle, group:NAME, board:NAME, board:NAME/sysop or list:at://…)`
    );
}

function parseConditions(text: string, given: string): Conditions {
    const out: Conditions = {};
    for (const pair of text.split('&')) {
        const [key, value] = pair.split('=', 2) as [string, string | undefined];
        if ('accountDays' !== key && 'hubDays' !== key && 'memberDays' !== key) {
            throw new HubError('group', `${given}: the conditions are accountDays, hubDays and memberDays`);
        }
        const days = Number(value);
        if (!value || !/^\d+$/.test(value) || days < 1 || days > MaxDays) {
            throw new HubError('group', `${given}: ${key} is a whole number of days, 1 to ${MaxDays}`);
        }
        if (undefined !== out[key]) {
            throw new HubError('group', `${given}: ${key} given twice`);
        }
        out[key] = days;
    }
    return out;
}

//  A set written back, as it is kept
export function formatSet(set: GroupSet): string {
    let head: string;
    switch (set.kind) {
        case 'person':
            head = set.did;
            break;
        case 'handle':
            head = `@${set.handle}`;
            break;
        case 'builtin':
            head = `group:${set.group}`;
            break;
        case 'group':
            head = `group:${set.name}`;
            break;
        case 'board':
            head = `board:${set.board}${set.sysop ? '/sysop' : ''}`;
            break;
        case 'list':
            head = `list:${set.uri}`;
            break;
    }
    const when = (['accountDays', 'hubDays', 'memberDays'] as const)
        .filter(k => undefined !== set.when[k])
        .map(k => `${k}=${set.when[k]}`);
    return when.length ? `${head}?${when.join('&')}` : head;
}

//  A permission's list of sets, from what a setting gives: each parsed,
//  handles turned into DIDs, at most MaxSets
export async function resolveSets(
    texts: readonly string[],
    resolveHandle: (handle: string) => Promise<string>
): Promise<GroupSet[]> {
    if (texts.length > MaxSets) {
        throw new HubError('group', `At most ${MaxSets} sets of people`);
    }
    const out: GroupSet[] = [];
    for (const text of texts) {
        const set = parseSet(text);
        out.push('handle' === set.kind ? { kind: 'person', did: await resolveHandle(set.handle), when: {} } : set);
    }
    return out;
}

//  Sets a record names (a board's, a keeper's), checked: up to MaxSets,
//  each a form the hub reads, none a handle (a record can't have one
//  turned into its DID), and any Bluesky list the record's own account's
//  (|did|), as decision 3 says. null if not
export function recordSets(value: unknown, did: string): string[] | null {
    if (!Array.isArray(value) || value.length > MaxSets) {
        return null;
    }
    const out: string[] = [];
    for (const v of value) {
        if ('string' !== typeof v || v.length > 600) {
            return null;
        }
        try {
            const set = parseSet(v);
            if ('handle' === set.kind || ('list' === set.kind && set.owner !== did)) {
                return null;
            }
        } catch {
            return null;
        }
        out.push(v.trim());
    }
    return out;
}

//  Sets the admin names in hub.json: as a record's, but any list will do,
//  and handles aren't turned into DIDs there either. Throws why not
export function settingSets(value: unknown, what: string): string[] {
    if (!Array.isArray(value) || value.length > MaxSets || !value.every(v => 'string' === typeof v)) {
        throw new HubError('config', `${what} is a list of up to ${MaxSets} sets of people`);
    }
    for (const v of value as string[]) {
        const set = parseSet(v);
        if ('handle' === set.kind) {
            throw new HubError('config', `${what}: name people by their DID here, not ${v}`);
        }
    }
    return (value as string[]).map(v => v.trim());
}

export interface GroupInfo {
    name: string;
    note: string;
    createdAt: string;
    members: number;
}

export interface GroupsDeps {
    db: DatabaseSync;
    config: HubConfig;
    now?: () => number;
    //  what settings name a group of the admin's, so it isn't deleted
    //  from under them
    usedBy?: (name: string) => string[];
    //  the moderation log (moderation.ts), for the admin's changes
    log?: (action: string, subject: string, detail: string) => void;
}

export class Groups {
    db: DatabaseSync;
    config: HubConfig;
    now: () => number;
    usedBy: (name: string) => string[];
    log: (action: string, subject: string, detail: string) => void;
    //  DIDs whose account age is wanted, for learnAccounts
    wanted = new Set<string>();
    //  Bluesky lists read (stage 2): their members the hub knows, kept in
    //  memory, when each was read, and how many people the hub knew then;
    //  and those asked about, for learnLists
    lists = new Map<string, { members: Set<string>; readAt: number; ok: boolean; known: number }>();
    wantedLists = new Set<string>();

    constructor(deps: GroupsDeps) {
        this.db = deps.db;
        this.config = deps.config;
        this.now = deps.now ?? Date.now;
        this.usedBy = deps.usedBy ?? (() => []);
        this.log = deps.log ?? (() => {});
    }

    //  Whether someone is in any of the sets
    inAny(person: GroupPerson, sets: readonly GroupSet[]): boolean {
        return sets.some(s => this.inSet(person, s));
    }

    inSet(person: GroupPerson, set: GroupSet): boolean {
        return this.matches(person, set) && this.meets(person, set);
    }

    private matches(p: GroupPerson, set: GroupSet): boolean {
        const guest = this.isGuest(p);
        //  through a board (through_board.ts), nobody is one of the hub's
        //  admins or moderators, nor another board's sysop
        const through = boardActedThrough(p.did);
        if (
            through &&
            (('builtin' === set.kind && 'moderators' === set.group) ||
                ('group' === set.kind && [this.config.admins.group, this.config.admins.moderators].includes(set.name)) ||
                ('board' === set.kind && set.sysop && set.board !== through))
        ) {
            return false;
        }
        switch (set.kind) {
            case 'person':
                return !!p.did && p.did === set.did;
            case 'handle':
                //  kept as a DID once made; a handle not yet turned into
                //  one names no one
                return false;
            case 'builtin':
                switch (set.group) {
                    case 'everyone':
                        return !!p.did || guest;
                    case 'signed-in':
                        return !!p.did;
                    case 'guests':
                        return guest;
                    case 'sysops':
                        return !!p.did && this.sysopOfActive(p.did);
                    case 'moderators':
                        return !!p.did && this.isModerator(p.did);
                }
                return false;
            case 'group':
                return (
                    !!p.did &&
                    !!this.db
                        .prepare('SELECT 1 FROM hub_group_member WHERE name = ? AND did = ?')
                        .get(set.name, p.did)
                );
            case 'board':
                if (!this.boardActive(set.board)) {
                    return false;
                }
                if (set.sysop) {
                    return !!p.did && p.did === this.sysopOf(set.board);
                }
                return null !== this.memberSince(p, set.board);
            case 'list': {
                //  as last read; until read once, it holds no one
                const l = this.lists.get(set.uri);
                const member = !!p.did && !!l?.members.has(p.did);
                const age = l ? this.now() - l.readAt : Infinity;
                //  due hourly; sooner, if it failed, or if someone the hub
                //  didn't know when it was read is asked about
                const due =
                    !l ||
                    age >= (l.ok ? ListMs : ListRetryMs) ||
                    (!member && !!p.did && age >= ListRetryMs && this.knownCount() > l.known);
                if (due && (l || this.lists.size < MaxLists)) {
                    this.wantedLists.add(set.uri);
                }
                return member;
            }
        }
    }

    private meets(p: GroupPerson, set: GroupSet): boolean {
        const { accountDays, hubDays, memberDays } = set.when;
        const now = this.now();
        const old = (at: string | null | undefined, days: number) =>
            !!at && !Number.isNaN(Date.parse(at)) && Date.parse(at) <= now - days * DayMs;
        if (undefined !== accountDays) {
            if (!p.did || !old(this.accountCreated(p.did), accountDays)) {
                return false;
            }
        }
        if (undefined !== hubDays) {
            const row = p.did
                ? (this.db.prepare('SELECT created_at FROM profile WHERE did = ?').get(p.did) as
                      | { created_at: string }
                      | undefined)
                : undefined;
            if (!old(row?.created_at, hubDays)) {
                return false;
            }
        }
        if (undefined !== memberDays) {
            if ('board' !== set.kind || !old(this.memberSince(p, set.board), memberDays)) {
                return false;
            }
        }
        return true;
    }

    //  Someone without an AT account, shown through a board the hub
    //  vouches for, and reported by it
    private isGuest(p: GroupPerson): boolean {
        if (p.did || !p.bbs || !p.user) {
            return false;
        }
        return (
            this.config.space.vouchedFrom.includes(p.bbs) &&
            this.boardActive(p.bbs) &&
            null !== this.memberSince(p, p.bbs)
        );
    }

    private boardActive(name: string): boolean {
        const row = this.db.prepare("SELECT state FROM bbs WHERE name = ? AND kind = 'bbs'").get(name) as { state: string } | undefined;
        return 'active' === row?.state;
    }

    private sysopOf(name: string): string | null {
        const row = this.db.prepare("SELECT sysop_did FROM bbs WHERE name = ? AND kind = 'bbs'").get(name) as
            | { sysop_did: string }
            | undefined;
        return row?.sysop_did ?? null;
    }

    private sysopOfActive(did: string): boolean {
        return !!this.db.prepare("SELECT 1 FROM bbs WHERE sysop_did = ? AND state = 'active' AND kind = 'bbs'").get(did);
    }

    //  The hub's moderators, its admins: the root admin (admins.root; else,
    //  as before there was one, those notices.dmTo names), by DID or by the
    //  handle they signed in here with, and the members of the admins'
    //  group (admins.group), whom the root adds
    isModerator(did: string): boolean {
        if (this.isRoot(did)) {
            return true;
        }
        return !!this.db
            .prepare('SELECT 1 FROM hub_group_member WHERE name = ? AND did = ?')
            .get(this.config.admins.group, did);
    }

    //  The hub's root admin (admins.root; else those notices.dmTo names),
    //  by DID or by the handle they signed in here with: who names the
    //  moderators
    isRoot(did: string): boolean {
        const root = this.config.admins.root;
        const admins = (root ? [root] : this.config.notices.dmTo).map(a => a.replace(/^@/, '').toLowerCase());
        if (admins.includes(did.toLowerCase())) {
            return true;
        }
        const row = this.db.prepare('SELECT handle FROM profile WHERE did = ?').get(did) as
            | { handle: string | null }
            | undefined;
        return !!row?.handle && admins.includes(row.handle.toLowerCase());
    }

    //  One of the hub's moderators below its admins (build_voice.md §2f,
    //  part 5): a member of the moderators' group (admins.moderators), whom
    //  the root names. They may turn someone's sound off across the hub,
    //  send them out of a place, and keep them out of the common space for
    //  a time; not the rest of an admin's powers
    isHubModerator(did: string): boolean {
        return !!this.db
            .prepare('SELECT 1 FROM hub_group_member WHERE name = ? AND did = ?')
            .get(this.config.admins.moderators, did);
    }

    //  Since when the board says someone is its member; null if it doesn't,
    //  or if they said they aren't. A guest counts only from a board the
    //  hub vouches for
    private memberSince(p: GroupPerson, board: string): string | null {
        if (p.did) {
            const row = this.db
                .prepare(
                    `SELECT m.member_since FROM bbs_member m
                     LEFT JOIN profile_bbs a ON a.did = m.did AND a.bbs = m.bbs
                     WHERE m.bbs = ? AND m.did = ? AND (a.answer IS NULL OR a.answer != 'denied')`
                )
                .get(board, p.did) as { member_since: string } | undefined;
            return row?.member_since ?? null;
        }
        if (!p.user || p.bbs !== board || !this.config.space.vouchedFrom.includes(board)) {
            return null;
        }
        const row = this.db
            .prepare('SELECT member_since FROM bbs_member WHERE bbs = ? AND member = ? AND did IS NULL')
            .get(board, `user:${p.user.toLowerCase()}`) as { member_since: string } | undefined;
        return row?.member_since ?? null;
    }

    //  When an AT account was made, if the hub has learnt it; asked about
    //  and not known, it is looked up in the background
    accountCreated(did: string): string | null {
        const row = this.db.prepare('SELECT created_at FROM account_age WHERE did = ?').get(did) as
            | { created_at: string | null }
            | undefined;
        if (!row) {
            this.wanted.add(did);
        }
        return row?.created_at ?? null;
    }

    //  Look up the accounts asked about (up to `limit` at a time): their
    //  first PLC operation. An account the directory can't say (did:web)
    //  is kept as unknown, and tried again after a week
    async learnAccounts(
        lookup: (did: string) => Promise<string | null>,
        limit = 10
    ): Promise<number> {
        const stale = new Date(this.now() - 7 * DayMs).toISOString();
        this.db.prepare('DELETE FROM account_age WHERE created_at IS NULL AND checked_at < ?').run(stale);
        let learnt = 0;
        for (const did of [...this.wanted].slice(0, limit)) {
            this.wanted.delete(did);
            let at: string | null = null;
            try {
                at = await lookup(did);
            } catch {
                at = null;
            }
            this.db
                .prepare('INSERT OR REPLACE INTO account_age (did, created_at, checked_at) VALUES (?, ?, ?)')
                .run(did, at, new Date(this.now()).toISOString());
            learnt++;
        }
        return learnt;
    }

    //  Whom the hub knows: those who signed in here, and those its boards
    //  report as members, by DID
    knownDids(): Set<string> {
        const rows = this.db
            .prepare('SELECT did FROM profile UNION SELECT did FROM bbs_member WHERE did IS NOT NULL')
            .all() as { did: string }[];
        return new Set(rows.map(r => r.did));
    }

    knownCount(): number {
        const row = this.db
            .prepare('SELECT COUNT(*) AS n FROM (SELECT did FROM profile UNION SELECT did FROM bbs_member WHERE did IS NOT NULL)')
            .get() as { n: number };
        return row.n;
    }

    //  Read the Bluesky lists asked about (up to |limit| at a time): a
    //  curation list's members, from its owner's account, keeping only
    //  those the hub knows (signed in here, or a member of one of its
    //  boards), up to MaxListMembers: nobody else's DID is held. A list
    //  that is gone, or a moderation list, holds no one; one that can't be
    //  read keeps what it held, and is tried again soon
    async learnLists(
        at: {
            getRecord(did: string, collection: string, rkey: string): Promise<{ value: unknown } | null>;
            listRecords(did: string, collection: string, max?: number): Promise<{ value: unknown }[]>;
        },
        limit = 5
    ): Promise<number> {
        let read = 0;
        const known = this.knownDids();
        for (const uri of [...this.wantedLists].slice(0, limit)) {
            this.wantedLists.delete(uri);
            const [, owner = '', , rkey = ''] = uri.replace(/^at:\/\//, '').match(/^([^/]+)\/([^/]+)\/(.+)$/) ?? [];
            const before = this.lists.get(uri);
            try {
                const list = await at.getRecord(owner, 'app.bsky.graph.list', rkey);
                const purpose = (list?.value as { purpose?: unknown } | undefined)?.purpose;
                const members = new Set<string>();
                if (list && CurateList === purpose) {
                    //  its items are records of their own in the owner's
                    //  account, each naming the list and one person
                    for (const item of await at.listRecords(owner, 'app.bsky.graph.listitem', 5000)) {
                        const v = item.value as { list?: unknown; subject?: unknown };
                        if (v?.list === uri && 'string' === typeof v.subject && known.has(v.subject)) {
                            members.add(v.subject);
                            if (members.size >= MaxListMembers) {
                                break;
                            }
                        }
                    }
                }
                this.lists.set(uri, { members, readAt: this.now(), ok: true, known: known.size });
            } catch {
                this.lists.set(uri, {
                    members: before?.members ?? new Set(),
                    readAt: this.now(),
                    ok: false,
                    known: before?.known ?? 0,
                });
            }
            read++;
        }
        return read;
    }

    //  The admin's groups

    list(): GroupInfo[] {
        return (
            this.db
                .prepare(
                    `SELECT g.name, g.note, g.created_at,
                            (SELECT COUNT(*) FROM hub_group_member m WHERE m.name = g.name) AS members
                     FROM hub_group g ORDER BY g.name`
                )
                .all() as unknown as { name: string; note: string; created_at: string; members: number }[]
        ).map(r => ({ name: r.name, note: r.note, createdAt: r.created_at, members: r.members }));
    }

    members(name: string): { did: string; handle: string | null; addedAt: string }[] {
        this.mustExist(name);
        return (
            this.db
                .prepare(
                    `SELECT m.did, p.handle, m.added_at FROM hub_group_member m
                     LEFT JOIN profile p ON p.did = m.did WHERE m.name = ? ORDER BY m.added_at, m.did`
                )
                .all(name) as unknown as { did: string; handle: string | null; added_at: string }[]
        ).map(r => ({ did: r.did, handle: r.handle, addedAt: r.added_at }));
    }

    //  Add people (DIDs) to a group, making it if it's new. Returns how
    //  many were new to it
    add(name: string, dids: readonly string[], note?: string): number {
        if (!GroupNameRe.test(name) || (BuiltIn as readonly string[]).includes(name)) {
            throw new HubError(
                'group',
                `"${name}" can't be a group's name: a-z, 0-9 and -, starting with a letter, up to 24, and not ${BuiltIn.join(', ')}`
            );
        }
        if (undefined !== note && note.length > MaxNote) {
            throw new HubError('group', `A group's note is at most ${MaxNote} characters`);
        }
        for (const did of dids) {
            if (!isDid(did)) {
                throw new HubError('group', `Not a DID: ${did}`);
            }
        }
        const at = new Date(this.now()).toISOString();
        const exists = !!this.db.prepare('SELECT 1 FROM hub_group WHERE name = ?').get(name);
        if (!exists && this.list().length >= MaxGroups) {
            throw new HubError('group', `At most ${MaxGroups} groups`);
        }
        const fresh = [...new Set(dids)].filter(
            d => !this.db.prepare('SELECT 1 FROM hub_group_member WHERE name = ? AND did = ?').get(name, d)
        );
        const count = exists
            ? (this.db.prepare('SELECT COUNT(*) AS n FROM hub_group_member WHERE name = ?').get(name) as { n: number }).n
            : 0;
        if (count + fresh.length > MaxGroupMembers) {
            throw new HubError('group', `A group has at most ${MaxGroupMembers} people (${name} has ${count})`);
        }
        this.db.exec('BEGIN');
        try {
            if (!exists) {
                this.db
                    .prepare('INSERT INTO hub_group (name, note, created_at) VALUES (?, ?, ?)')
                    .run(name, note ?? '', at);
            } else if (undefined !== note) {
                this.db.prepare('UPDATE hub_group SET note = ? WHERE name = ?').run(note, name);
            }
            const insert = this.db.prepare('INSERT INTO hub_group_member (name, did, added_at) VALUES (?, ?, ?)');
            for (const did of fresh) {
                insert.run(name, did, at);
            }
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        if (!exists) {
            this.log('group-new', `group:${name}`, note ?? '');
        }
        for (const did of fresh) {
            this.log('group-add', did, `group:${name}`);
        }
        return fresh.length;
    }

    //  Take people out of a group. Returns how many were in it
    remove(name: string, dids: readonly string[]): number {
        this.mustExist(name);
        let removed = 0;
        for (const did of new Set(dids)) {
            const r = this.db.prepare('DELETE FROM hub_group_member WHERE name = ? AND did = ?').run(name, did);
            if (r.changes) {
                removed++;
                this.log('group-remove', did, `group:${name}`);
            }
        }
        return removed;
    }

    delete(name: string): void {
        this.mustExist(name);
        const used = this.usedBy(name);
        if (used.length) {
            throw new HubError('group', `group:${name} is used by ${used.join(', ')}: change those first`);
        }
        this.db.exec('BEGIN');
        try {
            this.db.prepare('DELETE FROM hub_group_member WHERE name = ?').run(name);
            this.db.prepare('DELETE FROM hub_group WHERE name = ?').run(name);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
        this.log('group-delete', `group:${name}`, '');
    }

    private mustExist(name: string): void {
        if (!this.db.prepare('SELECT 1 FROM hub_group WHERE name = ?').get(name)) {
            throw new HubError('group', `No group "${name}" (hubctl group list shows them)`);
        }
    }
}
