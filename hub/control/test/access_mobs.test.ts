//  Access requests, stage 2 (build_access_requests.md §3): a mob asks a
//  place its rule keeps it out of, the place's admins or its board's sysop
//  decide, and a grant lets that mob in

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Access, askText, forAdmins, LapseDays, MaxOpenPerOwner } from '../src/access.ts';
import { noticeText } from '../src/admin_notices.ts';
import type { KeptObject } from '../src/board_objects.ts';
import { makeConfig, type HubConfig } from '../src/config.ts';
import { Mobs } from '../src/mobs.ts';
import { withActor } from '../src/moderation.ts';
import { Registry, type Bbs } from '../src/registry.ts';
import { World } from '../src/world.ts';
import { SignIn, type Identity } from '../src/signin.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { OtherSysopDid, SysopDid } from './helpers.ts';

const DayMs = 24 * 60 * 60 * 1000;
const Garden = { id: 'garden', title: 'The Garden' };
const Room = { id: 'otherbbs.reading', title: 'The Reading Room' };

describe("a mob's requests", () => {
    let clock: number;
    let registry: Registry;
    let access: Access;
    let cool: Bbs;
    const ask = (place = Garden, note = '', by = SysopDid, keptOut = true, rkey = 'dog') =>
        access.askMob(cool, rkey, by, place, note, keptOut);

    beforeEach(() => {
        clock = Date.parse('2026-12-05T12:00:00Z');
        const config = makeConfig({ domain: 'hub.test', database: ':memory:' });
        registry = new Registry(':memory:', { ...config.registration, now: () => new Date(clock) });
        cool = registry.add('coolbbs', SysopDid).bbs;
        registry.add('otherbbs', OtherSysopDid);
        access = new Access(registry.db, () => clock);
    });

    it('takes one from its keeper alone, for a place that keeps it out, once while open', () => {
        assert.throws(() => ask(Garden, '', OtherSysopDid), /Only coolbbs's sysop/);
        assert.throws(() => ask(Garden, '', SysopDid, false), /doesn't keep it out/);
        const { request, already } = ask(Garden, 'it only sniffs');
        assert.equal(already, false);
        assert.deepEqual(
            [request.kind, request.area, request.bbs, request.subject, request.what, request.note],
            ['mob', 'garden', 'coolbbs', 'dog', 'visit', 'it only sniffs']
        );
        assert.equal(ask().already, true);
        assert.equal(ask(Room).already, false, 'another place is another request');
        //  a board's own asks are apart
        assert.equal(access.latestFor('coolbbs').size, 0);
        assert.equal(access.latestMob('coolbbs', 'dog', 'garden')?.id, request.id);
    });

    it('lets the mob in once approved, and not once taken back; board grants stay apart', () => {
        const { request } = ask();
        assert.equal(access.mobMay('garden', 'coolbbs', 'dog'), false);
        const { grant } = withActor('hubctl:admin', () => access.approve(request.id));
        assert.equal(grant.subject, 'dog');
        assert.equal(grant.area, 'garden');
        assert.equal(access.mobMay('garden', 'coolbbs', 'dog'), true);
        assert.equal(access.mobMay('garden', 'coolbbs', 'cat'), false);
        assert.equal(access.mobMay('entry', 'coolbbs', 'dog'), false);
        assert.deepEqual(access.grants('coolbbs'), [], "not among the board's own");
        assert.deepEqual(access.mobGrants(['garden']).map(g => g.id), [grant.id]);
        access.revoke(grant.id);
        assert.equal(access.mobMay('garden', 'coolbbs', 'dog'), false);
    });

    it('makes its keeper wait a week after a decline, unless invited; lapses; counts against the ten', () => {
        const { request } = ask();
        access.decline(request.id, 'no dogs in the garden');
        assert.throws(() => ask(), /declined; it may ask The Garden again from 2026-12-12 12:00 UTC/);
        access.invite(request.id);
        const again = ask();
        assert.equal(again.already, false);
        clock += (LapseDays + 1) * DayMs;
        assert.equal(access.request(again.request.id)?.status, 'open', 'lapses when next read');
        access.open();
        assert.equal(access.request(again.request.id)?.status, 'lapsed');
        for (let i = 0; i < MaxOpenPerOwner; i++) {
            ask(Garden, '', SysopDid, true, `mob${i}`);
        }
        assert.throws(() => ask(Garden, '', SysopDid, true, 'one-more'), /10 requests waiting/);
    });

    it("tells the hub's admins of those into its places, not into a board's rooms", () => {
        const hub = ask().request;
        const room = ask(Room).request;
        assert.equal(forAdmins(hub), true);
        assert.equal(forAdmins(room), false);
        assert.deepEqual(access.unnoticed().map(r => r.id), [hub.id]);
        assert.match(noticeText('hub.test', [], false, [hub]), /coolbbs's mob dog asks to visit garden/);
        assert.equal(askText(room), "coolbbs's mob dog asks to visit otherbbs.reading");
    });

    it('logs each step, and goes with its board', () => {
        const { request } = withActor('web:did:plc:x', () => ask());
        withActor('web:did:plc:y', () => access.approve(request.id));
        const log = registry.db
            .prepare("SELECT action, subject AS target, detail FROM moderation_log WHERE action LIKE 'access-%' ORDER BY id")
            .all() as { action: string; target: string; detail: string }[];
        assert.deepEqual(
            log.map(l => [l.action, l.target, l.detail]),
            [
                ['access-ask', 'coolbbs/dog', `#${request.id} visit garden`],
                ['access-approve', 'coolbbs/dog', `#${request.id} visit garden`],
            ]
        );
        registry.remove('coolbbs');
        assert.deepEqual(access.mobGrants(), []);
    });
});

describe('a place that keeps a mob out', () => {
    const Places = [
        {
            id: 'entry',
            title: 'The Entryway',
            exits: [
                { name: 'north', to: 'garden', back: 'south' },
                { name: 'down', to: 'cellar', back: 'up' },
            ],
            //  the mob's home: it must take it
            mobs: { visitors: 'any', max: 5 },
        },
        { id: 'garden', title: 'The Garden', mobs: { visitors: 'own', max: 5 } },
        { id: 'cellar', title: 'The Cellar', mobs: { visitors: 'any', max: 5 } },
    ];
    let clock: number;
    let world: World;
    let granted: Set<string>;
    let config: HubConfig;
    const dog = (roams: string[] | 'any'): KeptObject => ({
        bbs: 'otherbbs',
        did: 'did:plc:otherotherotherotherothe',
        rkey: 'dog',
        cid: 'c1',
        title: 'The robot dog',
        program: 'a'.repeat(64),
        input: {},
        interval: 60,
        look: 'badge',
        mob: { home: 'entry', roams, short: 'A dog is here.', long: 'A dog.', handlers: [] },
    });
    const make = (o: KeptObject) =>
        new Mobs({
            config,
            world,
            objects: () => [o],
            labelOf: () => null,
            things: () => [],
            keeperOf: () => OtherSysopDid,
            granted: (place, m) => granted.has(`${place}/${m.rkey}`),
            now: () => clock,
        });

    beforeEach(() => {
        clock = Date.parse('2026-12-05T12:00:00Z');
        config = makeConfig({ database: ':memory:', space: { enabled: true, places: Places } });
        world = new World(config, () => clock);
        world.later = (_ms, fn) => fn();
        granted = new Set();
    });

    it('lets it in once granted, and is offered to its keeper while it keeps it out', () => {
        const d = dog(['entry', 'garden', 'cellar']);
        const mobs = make(d);
        assert.equal(mobs.standing(d)?.place, 'entry');
        const garden = world.place('garden')!;
        assert.equal(mobs.keptOut(garden, d), true);
        assert.equal(mobs.keptOut(world.place('cellar')!, d), false, 'the cellar takes any');
        assert.deepEqual(mobs.askable(d).map(a => [a.place.id, a.tried]), [['garden', null]]);
        assert.match(mobs.ask(d, { go: 'north' }, null) ?? '', /The Garden doesn't take The robot dog/);
        assert.deepEqual(mobs.askable(d).map(a => [a.place.id, a.tried]), [['garden', clock]]);

        granted.add('garden/dog');
        assert.equal(mobs.keptOut(garden, d), false);
        assert.deepEqual(mobs.askable(d), []);
        clock += 60_000;
        assert.equal(mobs.ask(d, { go: 'north' }, null), null);
        assert.equal(mobs.standing(d)?.place, 'garden');
        //  taken back: out it goes, home
        granted.clear();
        assert.equal(mobs.standing(d)?.place, 'entry');
    });

    it('offers a mob that roams anywhere only the places that kept it out lately', () => {
        const d = dog('any');
        const mobs = make(d);
        mobs.standing(d);
        assert.deepEqual(mobs.askable(d), []);
        mobs.ask(d, { go: 'north' }, null);
        assert.deepEqual(mobs.askable(d).map(a => a.place.id), ['garden']);
        clock += 8 * DayMs;
        assert.deepEqual(mobs.askable(d), [], 'a week on, forgotten');
    });
});

describe("mobs' requests on the site", () => {
    const Root = 'did:plc:alicealicealicealicealic';
    class FakeSignIn extends SignIn {
        next: Identity = { did: Root, handle: 'alice.example' };
        override async start(): Promise<string> {
            return 'https://account.example/authorize';
        }
        override async finish(): Promise<Identity> {
            return this.next;
        }
    }
    let server: Server | null = null;
    let port = 0;
    let origin = '';
    let registry: Registry;
    let signin: FakeSignIn;

    function call(method: string, path: string, cookie?: string, form?: Record<string, string>) {
        const body = form ? new URLSearchParams(form).toString() : '';
        const h: Record<string, string> = {};
        if (cookie) h.Cookie = cookie;
        if (form) {
            h['Content-Type'] = 'application/x-www-form-urlencoded';
            h['Content-Length'] = String(Buffer.byteLength(body));
            h.Origin = origin;
        }
        return new Promise<{ status: number; location?: string; body: string; cookie?: string }>((resolve, reject) => {
            const req = request({ host: '127.0.0.1', port, method, path, headers: h, agent: false }, res => {
                let text = '';
                res.on('data', d => (text += d));
                res.on('end', () =>
                    resolve({
                        status: res.statusCode ?? 0,
                        location: res.headers.location,
                        body: text,
                        cookie: res.headers['set-cookie']?.[0]?.split(';')[0],
                    })
                );
            });
            req.on('error', reject);
            req.end(body);
        });
    }
    async function as(identity: Identity): Promise<string> {
        signin.next = identity;
        return (await call('GET', '/oauth/callback?code=good&state=x&iss=https://account.example')).cookie!;
    }
    const text = (html: string) =>
        html
            .replace(/<style>[^]*?<\/style>/g, '')
            .replace(/<[^>]+>/g, '')
            .replace(/&#39;/g, "'")
            .replace(/\s+/g, ' ');

    before(async () => {
        const probe = (await import('node:net')).createServer();
        await new Promise<void>(r => probe.listen(0, '127.0.0.1', r));
        port = (probe.address() as AddressInfo).port;
        await new Promise<void>(r => probe.close(() => r()));
        origin = `http://127.0.0.1:${port}`;
        const config = makeConfig({
            domain: 'hub.test',
            database: ':memory:',
            site: { port, publicUrl: origin },
            admins: { root: Root, page: true },
            registration: { minAccountAgeDays: 0 },
        });
        registry = new Registry(':memory:', config.registration);
        signin = new FakeSignIn(registry.db, config);
        server = createSite({ config, registry, signin: signin as SignInLike, log: () => {} });
        await new Promise<void>(r => server!.listen(port, '127.0.0.1', r));
    });
    after(() => {
        server?.closeAllConnections();
        server?.close();
    });

    it("puts one into the hub's places before its admins, apart from a board's room, and lets them approve it", async () => {
        const cool = registry.add('coolbbs', SysopDid).bbs;
        registry.add('otherbbs', OtherSysopDid);
        const access = new Access(registry.db);
        const hub = access.askMob(cool, 'dog', SysopDid, Garden, 'it only sniffs', true).request;
        access.askMob(cool, 'dog', SysopDid, Room, '', true);
        const alice = await as({ did: Root, handle: 'alice.example' });
        const waits = text((await call('GET', '/admin', alice)).body);
        assert.match(waits, /Systems and their mobs asking \(1\)/);
        assert.match(waits, /dog, coolbbs's mob, asks to visit garden/);
        assert.match(waits, /it only sniffs/);
        assert.doesNotMatch(waits, /otherbbs\.reading/, "a board's room is its sysop's to decide");
        const done = await call('POST', '/admin/act', alice, { what: 'request', id: String(hub.id), act: 'approve' });
        assert.equal(done.location, `/admin?done=approved&x=${encodeURIComponent('coolbbs: dog to visit garden')}`);
        //  the running hub reads it within half a minute; a fresh read now
        assert.equal(new Access(registry.db).mobMay('garden', 'coolbbs', 'dog'), true);
        assert.match(text((await call('GET', '/admin/boards', alice)).body), /dog to visit garden/);

        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.equal((await call('GET', '/space/requests', bob)).status, 404, 'no rooms here');
        assert.equal((await call('POST', '/space/requests', bob, { id: '2', act: 'approve' })).status, 404);
    });
});
