//  Who is around (hub plan H14), from what BBSes report (vision §8.6), and
//  who may join the common space (vision §8.7).
//
//  A BBS on this hub reports, over HTTPS with its tunnel token, every member
//  who has chosen to take part: whether they are on now, and since when they
//  have been a member. Each report replaces the last, so a member who turns
//  it off, or whom the sysop withholds, is simply left out of the next one.
//  A report only ever speaks for the BBS whose token sent it.
//
//  A BBS's word is only its word: a DID it reports is shown as the name the
//  BBS knows them by, "via" the BBS, until the person, signed in to the hub,
//  confirms that BBS. Then they are shown as their own account. They can
//  also deny it, and that BBS's claim about them is then ignored.
//
//  Who is shown is worked out when asked, never stored: someone is on only
//  while their BBS's tunnel is up and its reports keep coming.

import type { DatabaseSync } from 'node:sqlite';
import type { HubConfig } from './config.ts';
import type { Directory } from './directory.ts';
import { HubError } from './errors.ts';
import { Moderation, vouchedSubjects, type Block } from './moderation.ts';
import type { Profiles } from './profiles.ts';
import type { Bbs, Registry } from './registry.ts';
import { isDid } from './rules.ts';

//  the most members one report may carry
export const MaxReportMembers = 2000;
const MaxName = 64;
//  printable, no control or formatting characters
const NameRe = /^[^\p{C}]+$/u;

export interface ReportedMember {
    //  a member with a linked AT account
    did?: string;
    //  a member without one: their user name on the BBS
    user?: string;
    //  the name the BBS knows them by
    name: string;
    memberSince: string;
    online: boolean;
    //  one of the board's sysops besides its owner (build_voice.md §2f part
    //  6): the say over its rooms, as its owner has
    sysop?: true;
}

export interface Membership {
    bbs: string;
    name: string;
    memberSince: string;
    answer: 'confirmed' | 'denied' | null;
}

//  Someone shown in the common space
export interface PersonShown {
    //  how they appear: "@handle", "name via coolbbs", or "alice@coolbbs"
    label: string;
    //  their own AT account, when they have confirmed this BBS
    did: string | null;
    kind: 'account' | 'via' | 'vouched';
    bbs: string;
    onlineSince: string | null;
    //  what the hub's admin would block (moderation.ts): their DID (for
    //  "via", the BBS's word for it), or the BBS member without one. Never
    //  sent to anyone
    subject: string;
    //  how the BBS's report names them (memberKey()), for what it claims
    //  for them (member_assets.ts). Never sent to anyone either
    member: string;
}

interface MemberRow {
    bbs: string;
    member: string;
    did: string | null;
    name: string;
    member_since: string;
    online: number;
    online_since: string | null;
}

//  A member a report names that the hub couldn't take, and why
export interface MemberRefusal {
    member: string;
    why: string;
}

//  A BBS's report, checked: a report that isn't one is refused whole; a
//  member that's wrong is refused alone, and said so, and the rest taken
//  (build_versioned_interfaces.md decision 8)
export function parseReport(body: unknown): { members: ReportedMember[]; refused: MemberRefusal[] } {
    const fail = (why: string): never => {
        throw new HubError('bad-report', why);
    };
    if (!body || 'object' !== typeof body || Array.isArray(body)) {
        return fail('A report is a JSON object.');
    }
    const members = (body as { members?: unknown }).members;
    if (!Array.isArray(members)) {
        return fail('A report has a "members" list.');
    }
    if (members.length > MaxReportMembers) {
        return fail(`A report has at most ${MaxReportMembers} members.`);
    }
    const seen = new Set<string>();
    const taken: ReportedMember[] = [];
    const refused: MemberRefusal[] = [];
    members.forEach((m: unknown, i) => {
        //  who it is, as well as the report says
        const v = (m && 'object' === typeof m && !Array.isArray(m) ? m : {}) as Record<string, unknown>;
        const who = 'string' === typeof v.did ? v.did.slice(0, 300) : 'string' === typeof v.user ? v.user.slice(0, 64) : `members[${i}]`;
        try {
            taken.push(memberOf(m, i, seen));
        } catch (e) {
            if (!(e instanceof HubError)) {
                throw e;
            }
            refused.push({ member: who, why: e.message });
        }
    });
    return { members: taken, refused };
}

//  One member of a report, checked; |seen| the members before it
function memberOf(m: unknown, i: number, seen: Set<string>): ReportedMember {
    const fail = (why: string): never => {
        throw new HubError('bad-report', why);
    };
    if (!m || 'object' !== typeof m || Array.isArray(m)) {
        return fail(`members[${i}] is not an object.`);
    }
    const v = m as Record<string, unknown>;
    const did = v.did;
    const user = v.user;
    if ((undefined === did) === (undefined === user)) {
        return fail(`members[${i}] has either "did" or "user".`);
    }
    if (undefined !== did && ('string' !== typeof did || !isDid(did))) {
        return fail(`members[${i}].did is not a did:plc or did:web.`);
    }
    const name = v.name;
    for (const [what, value] of [
        ['name', name],
        ['user', user ?? 'x'],
    ] as const) {
        if ('string' !== typeof value || !value.trim() || value.length > MaxName || !NameRe.test(value)) {
            return fail(`members[${i}].${what} is 1 to ${MaxName} printable characters.`);
        }
    }
    const since = v.memberSince;
    if ('string' !== typeof since || Number.isNaN(Date.parse(since))) {
        return fail(`members[${i}].memberSince is a date and time.`);
    }
    if ('boolean' !== typeof v.online) {
        return fail(`members[${i}].online is true or false.`);
    }
    if (undefined !== v.sysop && ('boolean' !== typeof v.sysop || (v.sysop && undefined === did))) {
        return fail(`members[${i}].sysop is true or false, and true only for a member with an AT account.`);
    }
    const key = memberKey(did as string | undefined, user as string | undefined);
    if (seen.has(key)) {
        return fail(`members[${i}] appears twice.`);
    }
    seen.add(key);
    return {
        ...(undefined !== did ? { did: did as string } : { user: (user as string).trim() }),
        name: (name as string).trim(),
        memberSince: new Date(since).toISOString(),
        online: v.online,
        ...(true === v.sysop ? { sysop: true as const } : {}),
    };
}

export function memberKey(did: string | undefined, user: string | undefined): string {
    return did ? `did:${did}` : `user:${(user ?? '').trim().toLowerCase()}`;
}

//  A BBS's member looking at the space from inside the BBS (F19, the door)
export interface DoorAccess {
    bbs: string;
    //  set only where the hub knows this is them: they confirmed the BBS
    did: string | null;
    //  how the live model knows them, whether or not they are shown
    kind: 'account' | 'via' | 'vouched';
    label: string;
    //  only someone the hub knows as themselves may speak in the room
    chat: boolean;
}

export class Presence {
    db: DatabaseSync;
    registry: Registry;
    config: HubConfig;
    profiles: Profiles;
    directory: Directory | null;
    moderation: Moderation;
    now: () => number;
    //  whether someone is one of the hub's admins (groups.ts), set by
    //  whoever builds the site
    isAdmin: (did: string) => boolean = () => false;

    constructor(
        registry: Registry,
        config: HubConfig,
        profiles: Profiles,
        directory: Directory | null = null,
        now: () => number = Date.now
    ) {
        this.db = registry.db;
        this.registry = registry;
        this.config = config;
        this.profiles = profiles;
        this.directory = directory;
        this.now = now;
        this.moderation = new Moderation(this.db, now);
    }

    //  The hub admin's block on someone with an AT account, for the whole
    //  space, or (scope room) for its chat room
    blockOf(did: string, scope: 'space' | 'room' = 'space'): Block | null {
        return this.moderation.blockOf([did], scope);
    }

    //  ...on a BBS's member, named as the BBS names them
    memberBlock(bbs: string, did: string | null, user: string | null): Block | null {
        return did ? this.blockOf(did) : this.moderation.blockOf(vouchedSubjects(bbs, user ?? ''), 'space');
    }

    //  Whether someone may be in the chat room: in the space, and not
    //  blocked from the room
    mayChat(did: string): boolean {
        return this.mayJoin(did) && !this.blockOf(did, 'room');
    }

    //  A BBS's report replaces everything it said before, at once; with it,
    //  whether it takes sign-on from the hub (signon.ts)
    report(bbs: Bbs, members: ReportedMember[], signOn = false): void {
        const at = new Date(this.now()).toISOString();
        const before = new Map(
            (
                this.db
                    .prepare('SELECT member, online, online_since FROM bbs_member WHERE bbs = ?')
                    .all(bbs.name) as unknown as Pick<MemberRow, 'member' | 'online' | 'online_since'>[]
            ).map(r => [r.member, r])
        );
        const insert = this.db.prepare(
            `INSERT INTO bbs_member (bbs, member, did, name, member_since, online, online_since, sysop)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        this.db.exec('BEGIN');
        try {
            this.db.prepare('DELETE FROM bbs_member WHERE bbs = ?').run(bbs.name);
            for (const m of members) {
                const key = memberKey(m.did, m.user);
                const was = before.get(key);
                //  on since: kept from report to report while they stay on
                const since = m.online ? (was?.online && was.online_since ? was.online_since : at) : null;
                insert.run(bbs.name, key, m.did ?? null, m.name, m.memberSince, m.online ? 1 : 0, since, m.sysop ? 1 : 0);
            }
            this.db
                .prepare('INSERT OR REPLACE INTO bbs_report (bbs, reported_at, sign_on) VALUES (?, ?, ?)')
                .run(bbs.name, this.now(), signOn ? 1 : 0);
            this.db.exec('COMMIT');
        } catch (e) {
            this.db.exec('ROLLBACK');
            throw e;
        }
    }

    //  Whether |bbs| last reported |did| as one of its sysops (besides its
    //  owner, the registry's sysop)
    reportedSysop(bbs: string, did: string): boolean {
        return !!this.db.prepare('SELECT 1 FROM bbs_member WHERE bbs = ? AND did = ? AND sysop = 1').get(bbs, did);
    }

    //  Whether a BBS's word about who is on still holds: its tunnel is up
    //  and it reported recently
    live(bbs: Bbs): boolean {
        if ('active' !== bbs.state || !bbs.connected) {
            return false;
        }
        const row = this.db.prepare('SELECT reported_at FROM bbs_report WHERE bbs = ?').get(bbs.name) as
            { reported_at: number } | undefined;
        return !!row && row.reported_at >= this.now() - this.config.space.reportTimeoutSeconds * 1000;
    }

    //  The BBS's listing rating, for the rating rule: presence on a BBS is
    //  shown only where its rating is (hub spec §5.4)
    ratingAllowed(bbs: Bbs): boolean {
        const entry = bbs.bbsDid ? this.directory?.entry(bbs.bbsDid) : null;
        const rating = entry?.bbs?.name === bbs.name ? entry.listing.rating : 'general';
        return this.config.directory.ratings.includes(rating);
    }

    //  Whether a BBS's members count as members here
    counts(bbs: Bbs): boolean {
        if ('active' !== bbs.state) {
            return false;
        }
        if (this.config.space.excludeOpenBbses) {
            const entry = bbs.bbsDid ? this.directory?.entry(bbs.bbsDid) : null;
            //  without a listing, the hub can't tell, so it doesn't count it
            if (!entry || entry.bbs?.name !== bbs.name || entry.listing.admission.policy.includes('open')) {
                return false;
            }
        }
        return true;
    }

    //  Whether a BBS may show the space to one of its members, inside the
    //  BBS: a member it reported (by DID, or by user name), on a BBS that is
    //  live and shown here, who may join (by DID) or whose BBS this hub takes
    //  members without AT accounts from. Null if not
    doorAccess(bbs: Bbs, did: string | null, user: string | null): DoorAccess | null {
        if (!this.live(bbs) || !this.ratingAllowed(bbs)) {
            return null;
        }
        const row = this.db
            .prepare('SELECT * FROM bbs_member WHERE bbs = ? AND member = ?')
            .get(bbs.name, memberKey(did ?? undefined, user ?? undefined)) as unknown as MemberRow | undefined;
        if (!row) {
            return null;
        }
        if (!row.did) {
            if (
                !this.config.space.vouchedFrom.includes(bbs.name) ||
                !this.counts(bbs) ||
                this.moderation.blockOf(vouchedSubjects(bbs.name, row.member.slice(5)), 'space')
            ) {
                return null;
            }
            return { bbs: bbs.name, did: null, kind: 'vouched', label: `${row.name}@${bbs.name}`, chat: false };
        }
        const answer = (
            this.db.prepare('SELECT answer FROM profile_bbs WHERE did = ? AND bbs = ?').get(row.did, bbs.name) as
                | { answer: string }
                | undefined
        )?.answer;
        if ('denied' === answer || !this.mayJoin(row.did)) {
            return null;
        }
        const profile = this.profiles.get(row.did);
        if ('confirmed' === answer && profile) {
            return {
                bbs: bbs.name,
                did: row.did,
                kind: 'account',
                label: profile.handle ? `@${profile.handle}` : row.did,
                chat: true,
            };
        }
        return { bbs: bbs.name, did: null, kind: 'via', label: `${row.name} via ${bbs.name}`, chat: false };
    }

    //  What BBSes on this hub say about a DID, and the person's answers
    memberships(did: string): Membership[] {
        const rows = this.db
            .prepare(
                `SELECT m.bbs, m.name, m.member_since, p.answer FROM bbs_member m
                 LEFT JOIN profile_bbs p ON p.did = m.did AND p.bbs = m.bbs
                 WHERE m.did = ? ORDER BY m.bbs`
            )
            .all(did) as unknown as {
            bbs: string;
            name: string;
            member_since: string;
            answer: string | null;
        }[];
        return rows.map(r => ({
            bbs: r.bbs,
            name: r.name,
            memberSince: r.member_since,
            answer: r.answer as Membership['answer'],
        }));
    }

    //  Whether a BBS says one of its members is on now, while its word holds
    isOn(bbs: Bbs, member: string): boolean {
        if (!this.live(bbs)) {
            return false;
        }
        const row = this.db.prepare('SELECT online FROM bbs_member WHERE bbs = ? AND member = ?').get(bbs.name, member) as
            | { online: number }
            | undefined;
        return 1 === row?.online;
    }

    //  The boards someone confirmed they are a member of, by name
    confirmedBoards(did: string): string[] {
        return (
            this.db.prepare("SELECT bbs FROM profile_bbs WHERE did = ? AND answer = 'confirmed' ORDER BY bbs").all(did) as { bbs: string }[]
        ).map(r => r.bbs);
    }

    //  The answer someone gave about a BBS, if any
    answerOf(did: string, bbs: string): 'confirmed' | 'denied' | null {
        const row = this.db.prepare('SELECT answer FROM profile_bbs WHERE did = ? AND bbs = ?').get(did, bbs) as
            | { answer: string }
            | undefined;
        return (row?.answer as 'confirmed' | 'denied' | undefined) ?? null;
    }

    answer(did: string, bbs: string, answer: 'confirmed' | 'denied'): void {
        this.registry.mustGet(bbs);
        this.db
            .prepare('INSERT OR REPLACE INTO profile_bbs (did, bbs, answer, answered_at) VALUES (?, ?, ?, ?)')
            .run(did, bbs, answer, new Date(this.now()).toISOString());
    }

    //  Whether someone with an AT account may join the common space. By
    //  default: a member of a BBS on this hub that counts, for long enough,
    //  that they haven't denied
    mayJoin(did: string): boolean {
        if (this.blockOf(did)) {
            return false;
        }
        //  the hub's admins, member of a BBS or not
        if (this.isAdmin(did)) {
            return true;
        }
        if ('anyone' === this.config.space.join) {
            return true;
        }
        const waited = this.now() - this.config.space.memberDays * 24 * 60 * 60 * 1000;
        return this.memberships(did).some(m => {
            const bbs = this.registry.get(m.bbs);
            return !!bbs && 'denied' !== m.answer && this.counts(bbs) && Date.parse(m.memberSince) <= waited;
        });
    }

    //  Why someone who may not join is kept out, in words, where the hub
    //  knows more than "not a member": a BBS of theirs that is suspended,
    //  that doesn't count here, or that they haven't been a member of long
    //  enough. null if none says more (or they may join)
    joinHint(did: string): string | null {
        if (this.mayJoin(did) || this.blockOf(did)) {
            return null;
        }
        const waited = this.now() - this.config.space.memberDays * 24 * 60 * 60 * 1000;
        const hints: string[] = [];
        for (const m of this.memberships(did)) {
            const bbs = this.registry.get(m.bbs);
            if (!bbs || 'denied' === m.answer) {
                continue;
            }
            if ('suspended' === bbs.state) {
                hints.push(
                    `${bbs.name} is suspended on this hub for now, so its members can't join the common space until it's back.`
                );
            } else if (!this.counts(bbs)) {
                hints.push(`${bbs.name} lets anyone join it, so membership there doesn't count toward joining here.`);
            } else if (Date.parse(m.memberSince) > waited) {
                const from = new Date(Date.parse(m.memberSince) + this.config.space.memberDays * 24 * 60 * 60 * 1000);
                hints.push(
                    `You can join once you've been a member of ${bbs.name} for ${this.config.space.memberDays} days: from ${from
                        .toISOString()
                        .slice(0, 16)
                        .replace('T', ' ')} UTC.`
                );
            }
        }
        return hints.length ? hints.join(' ') : null;
    }

    //  Who is shown in the common space now
    around(): PersonShown[] {
        const out: PersonShown[] = [];
        const vouched = new Set(this.config.space.vouchedFrom);
        for (const bbs of this.registry.list()) {
            if (!this.live(bbs) || !this.ratingAllowed(bbs)) {
                continue;
            }
            const rows = this.db
                .prepare('SELECT * FROM bbs_member WHERE bbs = ? AND online = 1 ORDER BY name')
                .all(bbs.name) as unknown as MemberRow[];
            for (const row of rows) {
                if (!row.did) {
                    const subjects = vouchedSubjects(bbs.name, row.member.slice(5));
                    if (vouched.has(bbs.name) && !this.moderation.blockOf(subjects, 'space')) {
                        out.push({
                            label: `${row.name}@${bbs.name}`,
                            did: null,
                            kind: 'vouched',
                            bbs: bbs.name,
                            onlineSince: row.online_since,
                            subject: subjects[0] as string,
                            member: row.member,
                        });
                    }
                    continue;
                }
                const answer = (
                    this.db
                        .prepare('SELECT answer FROM profile_bbs WHERE did = ? AND bbs = ?')
                        .get(row.did, bbs.name) as { answer: string } | undefined
                )?.answer;
                if ('denied' === answer) {
                    continue;
                }
                //  the stricter setting wins: someone with a profile here
                //  has their own switch too
                const profile = this.profiles.get(row.did);
                if (profile && !profile.presence) {
                    continue;
                }
                if (!this.mayJoin(row.did)) {
                    continue;
                }
                const own = 'confirmed' === answer && profile;
                out.push({
                    label: own
                        ? profile.handle
                            ? `@${profile.handle}`
                            : row.did
                        : `${row.name} via ${bbs.name}`,
                    did: own ? row.did : null,
                    kind: own ? 'account' : 'via',
                    bbs: bbs.name,
                    onlineSince: row.online_since,
                    subject: row.did,
                    member: row.member,
                });
            }
        }
        return out;
    }
}
