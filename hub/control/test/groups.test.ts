import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig, type HubConfig } from '../src/config.ts';
import { formatSet, Groups, parseSet, resolveSets, type GroupPerson } from '../src/groups.ts';
import { Presence, type ReportedMember } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { BbsDid, OtherSysopDid, SysopDid } from './helpers.ts';

const Alice = 'did:plc:alicealicealicealicealic';
const Bob = 'did:plc:bobbobbobbobbobbobbobbob';
const Carol = 'did:plc:carolcarolcarolcarolcaro';
const DayMs = 24 * 60 * 60 * 1000;

let clock: number;
let config: HubConfig;
let registry: Registry;
let profiles: Profiles;
let presence: Presence;
let groups: Groups;
let logged: string[];

const daysAgo = (n: number) => new Date(clock - n * DayMs).toISOString();

function setUp(over: Record<string, unknown> = {}): void {
    clock = Date.UTC(2026, 11, 1, 12);
    config = makeConfig({
        database: ':memory:',
        space: { enabled: true, vouchedFrom: ['coolbbs'] },
        notices: { dmTo: ['admin.example.com'] },
        ...over,
    });
    registry = new Registry(':memory:', { ...config.registration, now: () => new Date(clock) });
    profiles = new Profiles(registry.db, () => new Date(clock));
    presence = new Presence(registry, config, profiles, null, () => clock);
    registry.add('coolbbs', SysopDid, BbsDid, {});
    registry.add('otherbbs', OtherSysopDid, null, {});
    logged = [];
    groups = new Groups({
        db: registry.db,
        config,
        now: () => clock,
        log: (action, subject, detail) => logged.push(`${action} ${subject} ${detail}`.trim()),
    });
}

function report(bbs: string, members: Partial<ReportedMember>[]): void {
    presence.report(
        registry.mustGet(bbs),
        members.map(m => ({ name: m.user ?? 'someone', memberSince: daysAgo(1), online: true, ...m }))
    );
}

function inSet(person: GroupPerson, text: string): boolean {
    return groups.inSet(person, parseSet(text));
}

const alice: GroupPerson = { did: Alice };
const guest: GroupPerson = { did: null, bbs: 'coolbbs', user: 'dave' };

describe('groups: the forms', () => {
    it('reads each form and writes it back the same', () => {
        for (const text of [
            Alice,
            'group:everyone',
            'group:signed-in',
            'group:guests',
            'group:sysops',
            'group:moderators',
            'group:friends',
            'board:coolbbs',
            'board:coolbbs/sysop',
            'board:coolbbs?memberDays=30',
            'group:signed-in?accountDays=30&hubDays=7',
            `list:at://${Alice}/app.bsky.graph.list/3kabc`,
        ]) {
            assert.equal(formatSet(parseSet(text)), text);
        }
        assert.equal(formatSet(parseSet('@Ana.Example.com')), '@ana.example.com');
        //  conditions are written back in one order
        assert.equal(formatSet(parseSet('group:everyone?hubDays=2&accountDays=1')), 'group:everyone?accountDays=1&hubDays=2');
    });

    it('turns down what is not a set', () => {
        for (const [text, why] of [
            ['everyone', /not a set/],
            ['group:Friends', /group's name/],
            ['group:', /group's name/],
            ['board:Cool_bbs', /board:NAME/],
            ['board:coolbbs/admin', /board:NAME/],
            ['list:at://did:plc:x/app.bsky.feed.post/1', /list:at/],
            [`${Alice}?hubDays=3`, /one person/],
            ['@ana.example.com?hubDays=3', /one person/],
            ['group:everyone?memberDays=3', /memberDays goes with a board/],
            ['group:everyone?days=3', /accountDays, hubDays and memberDays/],
            ['group:everyone?hubDays=0', /1 to 3650/],
            ['group:everyone?hubDays=3651', /1 to 3650/],
            ['group:everyone?hubDays=1.5', /whole number/],
            ['group:everyone?hubDays=2&hubDays=3', /twice/],
        ] as const) {
            assert.throws(() => parseSet(text), why, text);
        }
    });

    it('turns handles into DIDs when a setting is made, ten sets at most', async () => {
        const sets = await resolveSets(['@ana.example.com', 'group:guests'], async h => {
            assert.equal(h, 'ana.example.com');
            return Alice;
        });
        assert.deepEqual(sets.map(formatSet), [Alice, 'group:guests']);
        await assert.rejects(resolveSets(Array(11).fill('group:everyone'), async () => Alice), /At most 10/);
    });
});

describe('groups: the check', () => {
    beforeEach(() => setUp());

    it('one person, by DID', () => {
        assert.ok(inSet(alice, Alice));
        assert.ok(!inSet({ did: Bob }, Alice));
        assert.ok(!inSet(guest, Alice));
    });

    it('everyone, signed-in and guests', () => {
        report('coolbbs', [{ user: 'dave' }]);
        assert.ok(inSet(alice, 'group:everyone'));
        assert.ok(inSet(guest, 'group:everyone'));
        assert.ok(inSet(alice, 'group:signed-in'));
        assert.ok(!inSet(guest, 'group:signed-in'));
        assert.ok(inSet(guest, 'group:guests'));
        assert.ok(!inSet(alice, 'group:guests'));
    });

    it('a guest only from a board the hub vouches for, that reports them', () => {
        report('otherbbs', [{ user: 'erin' }]);
        const erin = { did: null, bbs: 'otherbbs', user: 'erin' };
        assert.ok(!inSet(erin, 'group:guests'));
        assert.ok(!inSet(erin, 'group:everyone'));
        //  vouched, but not reported
        assert.ok(!inSet(guest, 'group:guests'));
        report('coolbbs', [{ user: 'Dave' }]);
        assert.ok(inSet(guest, 'group:guests'));
        registry.setState('coolbbs', 'suspended');
        assert.ok(!inSet(guest, 'group:guests'));
    });

    it('sysops of active boards, and one board\'s sysop', () => {
        assert.ok(inSet({ did: SysopDid }, 'group:sysops'));
        assert.ok(inSet({ did: SysopDid }, 'board:coolbbs/sysop'));
        assert.ok(!inSet({ did: SysopDid }, 'board:otherbbs/sysop'));
        assert.ok(!inSet(alice, 'group:sysops'));
        registry.setState('coolbbs', 'suspended');
        assert.ok(!inSet({ did: SysopDid }, 'group:sysops'));
        assert.ok(!inSet({ did: SysopDid }, 'board:coolbbs/sysop'));
    });

    it("moderators: the admin's accounts, by DID or the handle they signed in with", () => {
        assert.ok(!inSet(alice, 'group:moderators'));
        profiles.signedIn({ did: Alice, handle: 'Admin.Example.com' });
        assert.ok(inSet(alice, 'group:moderators'));
        setUp({ notices: { dmTo: [Bob] } });
        assert.ok(inSet({ did: Bob }, 'group:moderators'));
        assert.ok(!inSet(alice, 'group:moderators'));
    });

    it('admins: the root admin, and those the root adds to the admins group, who may always join', () => {
        setUp({ admins: { root: 'admin.example.com' }, notices: { dmTo: [Bob] } });
        profiles.signedIn({ did: Alice, handle: 'admin.example.com' });
        assert.ok(inSet(alice, 'group:moderators'), 'the root');
        assert.ok(!inSet({ did: Bob }, 'group:moderators'), 'notices.dmTo only gets the DMs, with a root');
        groups.add('admins', [Bob]);
        assert.ok(inSet({ did: Bob }, 'group:moderators'), 'added by the root');
        //  in the common space, a member of no BBS
        assert.equal(presence.mayJoin(Bob), false);
        presence.isAdmin = did => groups.inAny({ did }, [parseSet('group:moderators')]);
        assert.equal(presence.mayJoin(Bob), true);
        assert.throws(() => makeConfig({ admins: { root: 'not a handle!' } }), /admins.root/);
        assert.throws(() => makeConfig({ admins: { group: 'Bad Name' } }), /admins.group/);
    });

    it("a board's members, as its reports say, unless they said they aren't", () => {
        report('coolbbs', [{ did: Alice, name: 'alice' }, { user: 'dave' }]);
        assert.ok(inSet(alice, 'board:coolbbs'));
        assert.ok(inSet(guest, 'board:coolbbs'));
        assert.ok(!inSet(alice, 'board:otherbbs'));
        assert.ok(!inSet({ did: Bob }, 'board:coolbbs'));
        presence.answer(Alice, 'coolbbs', 'denied');
        assert.ok(!inSet(alice, 'board:coolbbs'));
    });

    it("a guest of a board the hub doesn't vouch for is in none of its sets", () => {
        report('otherbbs', [{ user: 'erin' }]);
        assert.ok(!inSet({ did: null, bbs: 'otherbbs', user: 'erin' }, 'board:otherbbs'));
    });

    it('memberDays: how long the board says they have been a member', () => {
        report('coolbbs', [
            { did: Alice, name: 'alice', memberSince: daysAgo(40) },
            { did: Bob, name: 'bob', memberSince: daysAgo(10) },
            { user: 'dave', memberSince: daysAgo(31) },
        ]);
        assert.ok(inSet(alice, 'board:coolbbs?memberDays=30'));
        assert.ok(!inSet({ did: Bob }, 'board:coolbbs?memberDays=30'));
        assert.ok(inSet(guest, 'board:coolbbs?memberDays=30'));
    });

    it('hubDays: since they first signed in here', () => {
        profiles.signedIn({ did: Alice, handle: 'alice.example.com' });
        assert.ok(!inSet(alice, 'group:signed-in?hubDays=7'));
        clock += 7 * DayMs;
        profiles.signedIn({ did: Alice, handle: 'alice.example.com' });
        assert.ok(inSet(alice, 'group:signed-in?hubDays=7'));
        //  never signed in here, and guests, have no days here
        assert.ok(!inSet({ did: Bob }, 'group:signed-in?hubDays=1'));
        report('coolbbs', [{ user: 'dave' }]);
        assert.ok(!inSet(guest, 'group:everyone?hubDays=1'));
    });

    it("accountDays: not met until the account's age is learnt, never fetched in the check", async () => {
        const asked: string[] = [];
        assert.ok(!inSet(alice, 'group:signed-in?accountDays=30'));
        assert.ok(!inSet({ did: Bob }, 'group:signed-in?accountDays=30'));
        assert.deepEqual([...groups.wanted].sort(), [Alice, Bob].sort());
        const learnt = await groups.learnAccounts(async did => {
            asked.push(did);
            if (Bob === did) {
                throw new Error('the directory is down');
            }
            return daysAgo(31);
        });
        assert.equal(learnt, 2);
        assert.equal(groups.wanted.size, 0);
        assert.ok(inSet(alice, 'group:signed-in?accountDays=30'));
        assert.ok(!inSet(alice, 'group:signed-in?accountDays=60'));
        //  not known: kept as unknown, and asked again after a week
        assert.ok(!inSet({ did: Bob }, 'group:signed-in?accountDays=30'));
        assert.equal(groups.wanted.size, 0);
        clock += 8 * DayMs;
        await groups.learnAccounts(async () => daysAgo(100));
        assert.ok(!inSet({ did: Bob }, 'group:signed-in?accountDays=30'));
        await groups.learnAccounts(async () => daysAgo(100));
        assert.ok(inSet({ did: Bob }, 'group:signed-in?accountDays=30'));
        assert.equal(asked.length, 2);
        //  guests have no AT account to be old
        report('coolbbs', [{ user: 'dave' }]);
        assert.ok(!inSet(guest, 'group:everyone?accountDays=1'));
    });

    it('every condition must hold, any set may', () => {
        profiles.signedIn({ did: Alice, handle: 'alice.example.com' });
        registry.db
            .prepare('INSERT INTO account_age (did, created_at, checked_at) VALUES (?, ?, ?)')
            .run(Alice, daysAgo(400), daysAgo(0));
        assert.ok(!inSet(alice, 'group:signed-in?accountDays=30&hubDays=7'));
        clock += 7 * DayMs;
        assert.ok(inSet(alice, 'group:signed-in?accountDays=30&hubDays=7'));
        assert.ok(groups.inAny({ did: Bob }, [parseSet('group:guests'), parseSet(Bob)]));
        assert.ok(!groups.inAny({ did: Bob }, []));
    });

    it("a Bluesky list: no one until it's read, then its members; a moderation list no one", async () => {
        const uri = `at://${Bob}/app.bsky.graph.list/3kabc`;
        const mod = `at://${Bob}/app.bsky.graph.list/3kmod`;
        const Stranger = `did:plc:${'s'.repeat(24)}`;
        const Newcomer = `did:plc:${'n'.repeat(24)}`;
        profiles.signedIn({ did: Alice, handle: 'alice.example' });
        assert.ok(!inSet(alice, `list:${uri}`));
        assert.deepEqual([...groups.wantedLists], [uri]);
        let down = false;
        const at = {
            async getRecord(did: string, collection: string, rkey: string) {
                if (down) {
                    throw new Error('unreachable');
                }
                assert.deepEqual([did, collection], [Bob, 'app.bsky.graph.list']);
                return { value: { purpose: '3kmod' === rkey ? 'app.bsky.graph.defs#modlist' : 'app.bsky.graph.defs#curatelist' } };
            },
            async listRecords() {
                return [
                    { value: { list: uri, subject: Alice } },
                    //  on the list, but not known to the hub: not kept
                    { value: { list: uri, subject: Stranger } },
                    { value: { list: uri, subject: Newcomer } },
                    { value: { list: mod, subject: Alice } },
                    { value: { list: `at://${Bob}/app.bsky.graph.list/other`, subject: OtherSysopDid } },
                ];
            },
        };
        assert.equal(await groups.learnLists(at), 1);
        assert.ok(inSet(alice, `list:${uri}`));
        assert.deepEqual([...groups.lists.get(uri)!.members], [Alice], "only those the hub knows");
        //  someone new to the hub, on the list: read again soon, not hourly
        profiles.signedIn({ did: Newcomer, handle: 'new.example' });
        assert.ok(!inSet({ did: Newcomer }, `list:${uri}`));
        assert.equal(groups.wantedLists.has(uri), false, 'not at once');
        clock += 11 * 60 * 1000;
        assert.ok(!inSet({ did: Newcomer }, `list:${uri}`));
        assert.ok(groups.wantedLists.has(uri), 'ten minutes on');
        await groups.learnLists(at);
        assert.ok(inSet({ did: Newcomer }, `list:${uri}`));
        assert.ok(!inSet({ did: OtherSysopDid }, `list:${uri}`), 'on another list');
        assert.ok(!inSet(guest, `list:${uri}`));
        assert.ok(!inSet(alice, `list:${mod}`));
        await groups.learnLists(at);
        assert.ok(!inSet(alice, `list:${mod}`), 'a moderation list holds no one');
        //  read again after an hour; unreachable then, it keeps its members
        clock += 61 * 60 * 1000;
        inSet(alice, `list:${uri}`);
        down = true;
        await groups.learnLists(at);
        assert.ok(inSet(alice, `list:${uri}`));
    });
});

describe("groups: the admin's own", () => {
    beforeEach(() => setUp());

    it('adds, shows, removes and deletes, each change in the log', () => {
        assert.equal(groups.add('friends', [Alice, Bob, Alice], 'people I trust'), 2);
        assert.equal(groups.add('friends', [Bob, Carol]), 1);
        assert.deepEqual(groups.list().map(g => [g.name, g.members, g.note]), [['friends', 3, 'people I trust']]);
        assert.deepEqual(groups.members('friends').map(m => m.did), [Alice, Bob, Carol]);
        assert.ok(inSet(alice, 'group:friends'));
        assert.ok(!inSet(alice, 'group:others'));
        assert.equal(groups.remove('friends', [Alice, Alice]), 1);
        assert.ok(!inSet(alice, 'group:friends'));
        groups.delete('friends');
        assert.deepEqual(groups.list(), []);
        assert.ok(!inSet({ did: Bob }, 'group:friends'));
        assert.deepEqual(logged, [
            'group-new group:friends people I trust',
            `group-add ${Alice} group:friends`,
            `group-add ${Bob} group:friends`,
            `group-add ${Carol} group:friends`,
            `group-remove ${Alice} group:friends`,
            'group-delete group:friends',
        ]);
    });

    it('turns down bad names, built-in names, non-DIDs and too many', () => {
        assert.throws(() => groups.add('Friends', [Alice]), /can't be a group's name/);
        assert.throws(() => groups.add('everyone', [Alice]), /can't be a group's name/);
        assert.throws(() => groups.add('friends', ['ana.example.com']), /Not a DID/);
        assert.throws(() => groups.members('nobody'), /No group/);
        const b32 = 'abcdefghijklmnopqrstuvwxyz234567';
        const many = Array.from({ length: 501 }, (_, i) => `did:plc:${'a'.repeat(22)}${b32[i >> 5]}${b32[i & 31]}`);
        assert.throws(() => groups.add('crowd', many), /at most 500/);
        for (let i = 0; i < 50; i++) {
            groups.add(`g${i}`, [Alice]);
        }
        assert.throws(() => groups.add('one-more', [Alice]), /At most 50 groups/);
    });

    it("isn't deleted while a setting names it", () => {
        const used = new Groups({ db: registry.db, config, usedBy: n => ('friends' === n ? ['the dog\'s handlers'] : []) });
        used.add('friends', [Alice]);
        assert.throws(() => used.delete('friends'), /used by the dog's handlers/);
        assert.equal(used.list().length, 1);
    });
});
