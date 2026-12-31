//  Download what this hub holds about you (hub plan H40, build_your_data.md):
//  everything the hub keeps about one person, by their DID, as a ZIP of
//  JSON files with a README. No one else's data, and no secrets: no
//  tokens or their hashes, no sign-in sessions' values, no reports about
//  them (those protect whoever made them), and of the reports they made,
//  not what others said.
//
//  Forgetting (the second step, /me/forget) deletes what is theirs to
//  delete at once. What the hub keeps about what was done (bans, silences,
//  keep-outs, spectators, reports, the moderation log, a place's history)
//  stays: removing a profile doesn't lift a ban (the owner's, 2026-12-18).

import type { DatabaseSync } from 'node:sqlite';
import { zip } from './zip.ts';

//  What becomes of each table that names someone, by its column naming
//  them: in the download (export), deleted when they forget themselves
//  (forget), kept when they do (kept); or neither theirs nor about them
//  (not). A test holds every table with such a column to this list, so a
//  new one is decided on, not missed.
export const PersonTables: Record<string, { column: string; export: boolean; forget: boolean; why: string }> = {
    profile: { column: 'did', export: true, forget: true, why: 'your profile and choices' },
    profile_bbs: { column: 'did', export: true, forget: true, why: 'your answers to boards that say you are their member' },
    web_session: { column: 'did', export: true, forget: true, why: 'when you signed in, and until when (never the session itself)' },
    oauth_session: { column: 'did', export: false, forget: true, why: 'your AT sign-in session: a secret' },
    account_age: { column: 'did', export: true, forget: false, why: "your account's age, as the hub looked it up for its rules" },
    account_status: { column: 'did', export: true, forget: false, why: "your account's state, as the network says" },
    hub_group_member: { column: 'did', export: true, forget: true, why: "the hub's groups you are in" },
    hub_ban: { column: 'did', export: true, forget: false, why: 'a ban from running boards here: kept' },
    directory_hidden: { column: 'did', export: true, forget: false, why: 'your listing hidden from the directory: kept' },
    directory_entry: { column: 'did', export: true, forget: false, why: 'your listing, as the hub copied it from your account' },
    asset_publisher_block: { column: 'did', export: true, forget: false, why: 'your account refused as a publisher: kept' },
    space_block: { column: 'subject', export: true, forget: false, why: 'bans from the common space: kept' },
    sound_ban: { column: 'subject', export: true, forget: false, why: 'silences, keep-outs and spectator holds on you: kept' },
    space_mute: { column: 'did', export: true, forget: true, why: 'whom you muted' },
    space_volume: { column: 'did', export: true, forget: true, why: 'how loud you set others' },
    space_report: { column: 'reporter', export: true, forget: false, why: 'reports you made, without what others said: kept for the admins' },
    abuse_report: { column: 'reporter', export: true, forget: false, why: 'abuse reports you made, while open: kept for the admins' },
    access_request: { column: 'owner', export: true, forget: false, why: 'requests you made for your things: kept with their outcome' },
    bbs: { column: 'sysop_did', export: true, forget: false, why: 'the boards and nodes you run (never their tokens)' },
    bbs_application: { column: 'sysop_did', export: true, forget: false, why: 'your applications to run a board or node' },
    bbs_member: { column: 'did', export: true, forget: false, why: 'boards that report you as their member: theirs to say' },
    member_claim: { column: 'did', export: true, forget: false, why: 'files boards say are yours: theirs to say' },
    mud_key: { column: 'did', export: true, forget: true, why: 'your MUD client keys (never the keys themselves)' },
    house_rules_agreed: { column: 'did', export: true, forget: true, why: 'house rules you agreed to' },
    theme: { column: 'owner', export: true, forget: true, why: 'themes you made' },
    theme_choice: { column: 'did', export: true, forget: true, why: 'the themes you chose' },
    voice_file: { column: 'first_did', export: true, forget: false, why: 'voice files you were first to choose: kept for the admin' },
    compute_waiting: { column: 'did', export: true, forget: false, why: 'programs from your account waiting for the admin' },
    world_standing: { column: 'did', export: true, forget: true, why: 'where you last stood' },
    world_draft: { column: 'owner', export: true, forget: true, why: 'your drafts' },
    world_kit: { column: 'owner', export: true, forget: true, why: 'your kits' },
    gate_ask: { column: 'by_did', export: true, forget: true, why: 'gates you asked for' },
    world_version: { column: 'by', export: true, forget: false, why: "your edits in places' history: kept with the places" },
    world_removed: { column: 'by', export: true, forget: false, why: 'what you took away from places: kept 30 days, so their builders can bring it back' },
    moderation_log: { column: 'actor', export: false, forget: false, why: "what moderators did, about others too: kept, the admins'" },
    access_grant: { column: 'granted_by', export: false, forget: false, why: "the admins' grants" },
    hub_account: { column: 'did', export: false, forget: false, why: "the hub's own account" },
    hub_oauth_session: { column: 'did', export: false, forget: false, why: "the hub's own account's session" },
    observed_published: { column: 'subject', export: false, forget: false, why: "boards' publishing, as the hub saw it" },
    place_sound: { column: 'by_did', export: false, forget: false, why: "a place's sound, set for everyone there: the place's" },
};

//  Columns that name someone, to find tables PersonTables must decide on
export const PersonColumns = ['did', 'subject', 'reporter', 'owner', 'sysop_did', 'first_did', 'by', 'actor', 'granted_by', 'by_did'];

//  What the hub holds about them beyond its database, from site.ts
export interface Elsewhere {
    //  lines they said in the last few minutes, while the hub holds them
    chat?: { time: string; room: string | null; text: string }[];
    //  the hub's places that name them as owner, builder or moderator
    places?: { id: string; title: string; as: string[] }[];
    //  their uploads to the hub's library
    uploads?: { name: string; n: number; sha256: string; status: string; addedAt: string }[];
    //  their picture, if the hub keeps a copy
    picture?: { sha256: string } | null;
}

type Row = Record<string, unknown>;

export class YourData {
    private readonly db: DatabaseSync;
    private readonly now: () => number;

    constructor(db: DatabaseSync, now: () => number = Date.now) {
        this.db = db;
        this.now = now;
    }

    private rows(sql: string, ...args: (string | number)[]): Row[] {
        return this.db.prepare(sql).all(...args) as Row[];
    }

    //  JSON in a column, read
    private static parsed(r: Row, ...cols: string[]): Row {
        const out = { ...r };
        for (const c of cols) {
            if ('string' === typeof out[c]) {
                try {
                    out[c] = JSON.parse(out[c] as string);
                } catch {
                    // left as text
                }
            }
        }
        return out;
    }

    //  Each file of the download, by name
    files(did: string, elsewhere: Elsewhere = {}): Record<string, unknown> {
        const q = (sql: string) => this.rows(sql, did);
        return {
            'profile.json': {
                profile: q('SELECT * FROM profile WHERE did = ?').map(r => YourData.parsed(r, 'controls', 'look_options', 'look_colours', 'voice')),
                boardAnswers: q('SELECT bbs, answer, answered_at FROM profile_bbs WHERE did = ?'),
                themeChosen: q('SELECT view FROM theme_choice WHERE did = ?'),
                picture: elsewhere.picture ?? null,
                account: {
                    age: q('SELECT created_at, checked_at FROM account_age WHERE did = ?'),
                    status: q('SELECT active, status, updated_at FROM account_status WHERE did = ?'),
                },
            },
            'sessions.json': {
                signedIn: q('SELECT handle, created_at, expires_at FROM web_session WHERE did = ?'),
                note: 'Your sign-ins here, with when they end; the sessions themselves are secrets, so not here.',
            },
            'groups.json': { groups: q('SELECT name, added_at FROM hub_group_member WHERE did = ?') },
            'boards.json': {
                run: this.rows('SELECT name, kind, state, state_reason, created_at, last_connected_at, last_disconnected_at FROM bbs WHERE sysop_did = ? OR bbs_did = ?', did, did),
                applications: q('SELECT name, kind, note, created_at, status, reason, decided_at FROM bbs_application WHERE sysop_did = ?'),
                memberOf: q('SELECT bbs, member, name, member_since, online, sysop FROM bbs_member WHERE did = ?'),
                filesBoardsSayAreYours: q('SELECT bbs, member, slot, sha256, form, size, media_type, description, claimed_at FROM member_claim WHERE did = ?'),
                mudKeys: q('SELECT id, bbs, portal, made_at, used_at FROM mud_key WHERE did = ?'),
                programsWaiting: q('SELECT kind, sha256, bbs, name, first_seen, last_seen FROM compute_waiting WHERE did = ?'),
                accessRequests: q('SELECT kind, area, bbs, what, note, asked_at, status, decided_at, reason FROM access_request WHERE owner = ?'),
            },
            'space.json': {
                youMuted: q('SELECT person, label, sound, created_at FROM space_mute WHERE did = ?'),
                volumes: q('SELECT person, volume FROM space_volume WHERE did = ?'),
                houseRulesAgreed: q('SELECT place, agreed_at FROM house_rules_agreed WHERE did = ?'),
                lastStood: q('SELECT standing, left_at FROM world_standing WHERE did = ?').map(r => YourData.parsed(r, 'standing')),
                recentChat: elsewhere.chat ?? [],
            },
            'building.json': {
                places: elsewhere.places ?? [],
                drafts: q('SELECT place, data, updated_at FROM world_draft WHERE owner = ?').map(r => YourData.parsed(r, 'data')),
                kits: q('SELECT id, name, draft, data, made_at, changed_at FROM world_kit WHERE owner = ?').map(r => YourData.parsed(r, 'data')),
                avatarsStanding: q("SELECT id, place, data FROM world_instance WHERE json_extract(data, '$.figure.of') = ?").map(r => YourData.parsed(r, 'data')),
                gatesAskedFor: q('SELECT from_place, to_place, gate, asked_at FROM gate_ask WHERE by_did = ?').map(r => YourData.parsed(r, 'gate')),
                edits: q('SELECT place, version, at, note FROM world_version WHERE by = ? ORDER BY seq'),
                takenAway: q('SELECT place, title, at FROM world_removed WHERE by = ? ORDER BY id'),
                themesMade: q('SELECT name, body, shared, stopped, created_at, updated_at FROM theme WHERE owner = ?').map(r => YourData.parsed(r, 'body')),
                uploads: elsewhere.uploads ?? [],
                voiceFilesFirstChosen: q('SELECT sha256, source, title, credit, created_at, stopped FROM voice_file WHERE first_did = ?'),
            },
            'moderation.json': {
                note:
                    'What the hub holds about you in moderation, as you were told it. These are kept if you remove your profile. ' +
                    'Reports about you are not here: they protect whoever made them (the privacy notice says how to ask).',
                spaceBans: q('SELECT scope, reason, created_at, until, lifted_at FROM space_block WHERE subject = ?'),
                silencesKeepOutsAndSpectator: q('SELECT kind, scope, place, owner, by_label, reason, created_at, until, lifted_at FROM sound_ban WHERE subject = ?').map(r => ({
                    ...r,
                    //  the hub's own: as "its moderators", as you were told
                    by_label: 'hub' === r.scope ? "the hub's moderators" : r.by_label,
                    //  a place where a moderator let you be heard
                    ...('heard' === r.kind ? { kind: 'heard (let be heard there)' } : {}),
                })),
                runningBoardsBan: q('SELECT reason, banned_at FROM hub_ban WHERE did = ?'),
                directoryHidden: q('SELECT reason, hidden_at FROM directory_hidden WHERE did = ?'),
                publisherRefused: q('SELECT reason, refused_at FROM asset_publisher_block WHERE did = ?'),
                reportsYouMade: q('SELECT label, note, place, created_at, closed_at, outcome FROM space_report WHERE reporter = ?'),
                abuseReportsYouMade: q('SELECT bbs, asset, kind, details, contact, created_at, closed_at, outcome FROM abuse_report WHERE reporter = ?'),
            },
            'cached.json': {
                note: 'Copies the hub keeps of what is yours elsewhere; the originals are in your AT account, board or node.',
                listing: q('SELECT listing, status, updated_at FROM directory_entry WHERE did = ?').map(r => YourData.parsed(r, 'listing', 'status')),
            },
        };
    }

    //  The ZIP: the files, and a README saying what each is
    zip(did: string, handle: string | null, elsewhere: Elsewhere = {}): Buffer {
        const at = new Date(this.now());
        const files = this.files(did, elsewhere);
        const readme = [
            'What this hub holds about you',
            '',
            `For ${handle ? `@${handle} (${did})` : did}, made ${at.toISOString()}.`,
            '',
            'Each file is JSON:',
            '',
            '- profile.json: your profile and choices on /me, your answers to boards, your themes chosen, your picture, and what the hub looked up about your account.',
            '- sessions.json: when you signed in, and until when.',
            "- groups.json: the hub's groups you are in.",
            '- boards.json: boards and nodes you run, your applications, boards that say you are their member and files they say are yours, MUD keys, programs waiting, requests you made.',
            '- space.json: whom you muted, how loud you set others, house rules you agreed to, where you last stood, and what you said in the last few minutes.',
            "- building.json: the hub's places that name you, your drafts, kits, edits, themes, uploads and voice files.",
            '- moderation.json: bans, silences, keep-outs and spectator holds on you, and reports you made.',
            '- cached.json: what the hub copied of yours from elsewhere.',
            '',
            'Not here: anyone else\'s data; secrets (sessions, tokens, keys); reports about you; what others said; and the',
            "hub's logs, kept three months as its privacy notice says (ask its admin for the lines that name you).",
            '',
            'Removing your profile on /me deletes your profile, choices, sessions, groups, mutes, drafts, kits, themes,',
            'node and keys at once. Bans, silences, keep-outs and spectator holds, reports, the moderation log and your',
            "edits in places' history are kept.",
            '',
        ].join('\n');
        return zip(
            [{ name: 'README.txt', data: readme }, ...Object.entries(files).map(([name, value]) => ({ name, data: `${JSON.stringify(value, null, 2)}\n` }))],
            at
        );
    }

    //  What is theirs to delete at once, deleted: the tables PersonTables
    //  marks forget, beyond those other stores already clear
    forget(did: string): void {
        for (const [table, t] of Object.entries(PersonTables)) {
            if (t.forget) {
                this.db.prepare(`DELETE FROM ${table} WHERE ${t.column} = ?`).run(did);
            }
        }
        //  lines they typed in a room's own story stay, no longer theirs
        //  (story_lines.ts)
        this.db.prepare("UPDATE game_save SET lines = replace(lines, ?, '') WHERE instr(lines, ?)").run(did, did);
    }
}
