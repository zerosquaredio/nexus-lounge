//  Access requests, stage 1 (build_access_requests.md): a board asks the
//  hub, its admins decide, and what they approve opens what hub.json would

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    Access,
    BoardAsks,
    fileHas,
    LapseDays,
    MaxOpenPerOwner,
    offeredAsks,
    roomSettingOf,
    type BoardAsk,
} from '../src/access.ts';
import { noticeText } from '../src/admin_notices.ts';
import { ComputeGrants } from '../src/compute_grants.ts';
import { BoardArt } from '../src/board_art.ts';
import { BoardPlaces } from '../src/board_places.ts';
import { makeConfig, type HubConfig } from '../src/config.ts';
import { Moderation, withActor } from '../src/moderation.ts';
import { Registry, type Bbs } from '../src/registry.ts';
import { SignIn, type Identity } from '../src/signin.ts';
import { SignOn } from '../src/signon.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { OtherSysopDid, SysopDid } from './helpers.ts';

const DayMs = 24 * 60 * 60 * 1000;

function hubConfig(more: Record<string, unknown> = {}): HubConfig {
    return makeConfig({
        domain: 'hub.test',
        database: ':memory:',
        space: { enabled: true },
        compute: { enabled: true },
        signOn: { enabled: true },
        ...more,
    });
}

describe('access requests', () => {
    let clock: number;
    let registry: Registry;
    let access: Access;
    let config: HubConfig;
    let cool: Bbs;
    //  what the board has, besides its grants: nothing, unless a test says
    let has: Set<BoardAsk>;
    const ask = (what: BoardAsk, note = '', bbs = cool, by = SysopDid) =>
        access.ask(bbs, by, what, note, w => has.has(w) || access.has(bbs.name, w), offeredAsks(config));

    beforeEach(() => {
        clock = Date.parse('2026-12-03T12:00:00Z');
        config = hubConfig();
        registry = new Registry(':memory:', { ...config.registration, now: () => new Date(clock) });
        access = new Access(registry.db, () => clock);
        cool = registry.add('coolbbs', SysopDid).bbs;
        has = new Set();
    });

    it('takes a request from the sysop alone, for what the hub offers and the board lacks', () => {
        assert.throws(() => ask('rooms', '', cool, OtherSysopDid), /Only coolbbs's sysop/);
        has.add('art');
        assert.throws(() => ask('art'), /has its art on the hub already/);
        assert.throws(() => ask('rooms-offline'), /needs rooms first/);
        assert.throws(() => ask('types'), /needs live objects first/);
        assert.throws(() => ask('rooms', 'x'.repeat(501)), /up to 500/);
        assert.throws(() => ask('nonsense' as BoardAsk), /doesn't offer/);
        config = hubConfig({ signOn: { enabled: false } });
        assert.throws(() => ask('sign-on'), /doesn't offer/);
        registry.setState('coolbbs', 'suspended', 'testing');
        assert.throws(() => ask('rooms', '', registry.get('coolbbs')!), /suspended/);

        const { request, already } = ask('rooms', '  A reading room\r\nand a\u0007 lounge ');
        assert.equal(already, false);
        assert.equal(request.status, 'open');
        assert.equal(request.note, 'A reading room\nand a  lounge');
        assert.equal(request.owner, SysopDid);
    });

    it('keeps one open request per thing asked: asking again changes nothing', () => {
        const first = ask('objects', 'first').request;
        clock += 1000;
        const again = ask('objects', 'second');
        assert.equal(again.already, true);
        assert.equal(again.request.id, first.id);
        assert.equal(again.request.note, 'first');
        assert.equal(access.open().length, 1);
    });

    it('opens what it grants as hub.json would, and shuts it when taken back', () => {
        const grants = () => new ComputeGrants(registry.db, config.compute, () => clock, access);
        const signOn = new SignOn(config, () => clock, access);
        assert.equal(grants().objectsFor('coolbbs'), false);
        assert.equal(signOn.allows('coolbbs'), false);
        assert.equal(roomSettingOf(config, 'coolbbs', w => access.has('coolbbs', w)), null);

        const ids: Record<string, number> = {};
        for (const what of ['rooms', 'objects', 'sign-on', 'art'] as BoardAsk[]) {
            ids[what] = access.approve(ask(what).request.id).grant.id;
        }
        access.approve(ask('rooms-offline').request.id);
        access.approve(ask('types').request.id);
        assert.equal(grants().objectsFor('coolbbs'), true);
        assert.equal(grants().typesFor('coolbbs'), 'approve');
        assert.equal(signOn.allows('coolbbs'), true);
        assert.deepEqual(roomSettingOf(config, 'coolbbs', w => access.has('coolbbs', w)), {
            rooms: 'approve',
            whileOffline: true,
        });
        assert.equal(access.has('coolbbs', 'art'), true);
        assert.equal(access.has('otherbbs', 'art'), false);

        access.revoke(ids.objects!);
        access.revoke(ids['sign-on']!);
        access.revoke(ids.rooms!);
        assert.equal(grants().objectsFor('coolbbs'), false);
        assert.equal(signOn.allows('coolbbs'), false);
        assert.equal(roomSettingOf(config, 'coolbbs', w => access.has('coolbbs', w)), null, 'offline alone is no rooms');
        assert.throws(() => access.revoke(ids.objects!), /no grant #\d+ in force/);
        //  hubctl compute board still has the last word
        access.approve(ask('objects').request.id);
        grants().setBoard('coolbbs', { objects: false });
        assert.equal(grants().objectsFor('coolbbs'), false);
    });

    it('lets the rooms and art the hub reads follow the grants', () => {
        const places = new BoardPlaces({ config, list: () => registry.list(), at: null, linked: () => true, access });
        const dir = mkdtempSync(join(tmpdir(), 'access-art-'));
        after(() => rmSync(dir, { recursive: true, force: true }));
        const art = new BoardArt({ config, list: () => registry.list(), artOf: () => null, access }, dir);
        assert.equal(places.allowed(cool), false);
        assert.equal(art.allowed(cool), false);
        const rooms = access.approve(ask('rooms').request.id).grant;
        access.approve(ask('art').request.id);
        assert.equal(places.allowed(cool), true);
        assert.deepEqual(places.setting('coolbbs'), { rooms: 'approve', whileOffline: false });
        assert.equal(art.allowed(cool), true);
        access.revoke(rooms.id);
        assert.equal(places.allowed(cool), false);
    });

    it("adds to hub.json's settings, which stay", () => {
        config = hubConfig({ space: { enabled: true, boardPlaces: { coolbbs: { rooms: 'approve', whileOffline: false, max: 3 } } } });
        assert.equal(fileHas(config, 'coolbbs', 'rooms'), true);
        assert.equal(fileHas(config, 'coolbbs', 'rooms-free'), false);
        access.approve(ask('rooms-free').request.id);
        assert.deepEqual(roomSettingOf(config, 'coolbbs', w => access.has('coolbbs', w)), {
            rooms: 'free',
            whileOffline: false,
            max: 3,
        });
        config = hubConfig({ compute: { enabled: true, boardTypes: { coolbbs: 'free' } } });
        assert.equal(new ComputeGrants(registry.db, config.compute, () => clock, access).typesFor('coolbbs'), 'free');
        assert.deepEqual(BoardAsks.filter(a => fileHas(config, 'coolbbs', a)), ['types']);
    });

    it('makes a declined board wait a week, unless invited', () => {
        const first = ask('sign-on').request;
        const declined = access.decline(first.id, 'Tell us more first');
        assert.equal(declined.status, 'declined');
        assert.equal(declined.reason, 'Tell us more first');
        assert.throws(() => access.approve(first.id), /declined already/);
        clock += 6 * DayMs;
        assert.throws(() => ask('sign-on'), /may ask for it again from 2026-12-10 12:00 UTC/);
        assert.equal(ask('art').already, false, 'other things may be asked');
        access.invite(first.id);
        assert.throws(() => access.invite(first.id), /invited already/);
        const second = ask('sign-on');
        assert.equal(second.already, false);
        access.decline(second.request.id);
        clock += 7 * DayMs + 1;
        assert.equal(ask('sign-on').already, false, 'after the week');
    });

    it('lets an unanswered request lapse after 30 days, and its sysop withdraw one', () => {
        const old = ask('rooms').request;
        clock += 10 * DayMs;
        const newer = ask('objects').request;
        assert.throws(() => access.withdraw(newer.id, OtherSysopDid), /no request/);
        assert.equal(access.withdraw(newer.id, SysopDid).status, 'withdrawn');
        assert.throws(() => access.withdraw(newer.id, SysopDid), /withdrawn already/);
        clock += (LapseDays - 10) * DayMs + 1;
        assert.deepEqual(access.open(), []);
        assert.equal(access.request(old.id)!.status, 'lapsed');
        assert.equal(ask('rooms').already, false, 'it may ask again at once');
        const log = new Moderation(registry.db).latest(10).map(e => `${e.action} ${e.actor}`);
        assert.ok(log.includes('access-lapse '), log.join());
    });

    it('holds a sysop to 10 open requests across their boards', () => {
        const boards = [cool, ...Array.from({ length: 2 }, (_, i) => registry.add(`board${i}`, SysopDid).bbs)];
        let n = 0;
        for (const bbs of boards) {
            for (const what of ['rooms', 'objects', 'sign-on', 'art'] as BoardAsk[]) {
                if (n++ < MaxOpenPerOwner) ask(what, '', bbs);
            }
        }
        assert.throws(() => ask('art', '', boards[2]!), /10 requests waiting already/);
        const other = registry.add('otherbbs', OtherSysopDid).bbs;
        assert.equal(ask('rooms', '', other, OtherSysopDid).already, false, 'another sysop');
    });

    it('logs each step as whoever took it', () => {
        const r = withActor(`web:${SysopDid}`, () => ask('rooms').request);
        withActor('hubctl:admin', () => access.decline(r.id, 'not yet'));
        withActor('web:did:plc:admin', () => access.invite(r.id));
        const second = ask('rooms').request;
        const g = withActor('web:did:plc:admin', () => access.approve(second.id).grant);
        assert.equal(g.grantedBy, 'web:did:plc:admin');
        assert.equal(access.request(r.id)!.decidedBy, 'hubctl:admin');
        withActor('hubctl:admin', () => access.revoke(g.id));
        const log = new Moderation(registry.db)
            .latest(10)
            .reverse()
            .map(e => `${e.action} ${e.subject} ${e.actor}`);
        assert.deepEqual(log, [
            `access-ask coolbbs web:${SysopDid}`,
            'access-decline coolbbs hubctl:admin',
            'access-invite coolbbs web:did:plc:admin',
            'access-ask coolbbs ',
            'access-approve coolbbs web:did:plc:admin',
            'access-revoke coolbbs hubctl:admin',
        ]);
    });

    it("goes with the board when it's removed", () => {
        access.approve(ask('art').request.id);
        ask('rooms');
        registry.remove('coolbbs');
        registry.release('coolbbs');
        access.refresh();
        assert.equal(access.has('coolbbs', 'art'), false);
        assert.deepEqual(access.requests(), []);
        const again = registry.add('coolbbs', OtherSysopDid);
        assert.ok(again.bbs, 'a new board of that name starts with nothing');
        assert.deepEqual(access.grants('coolbbs'), []);
    });

    it('tells the admins once, by DM', () => {
        const r = ask('rooms', 'please').request;
        assert.deepEqual(access.unnoticed().map(x => x.id), [r.id]);
        access.markNoticed(access.unnoticed());
        assert.deepEqual(access.unnoticed(), []);
        const text = noticeText('hub.test', [], true, [r]);
        assert.match(text, /^hub\.test: 1 waiting for you\./);
        assert.match(text, /coolbbs asks for rooms, each approved by an admin/);
        assert.match(text, /hubctl requests/);
        assert.doesNotMatch(text, /compute waiting/);
        assert.doesNotMatch(text, /please/, "the sysop's note isn't sent");
    });
});

describe('access grants made elsewhere', () => {
    it('reach the running hub at its next read, and its listeners hear which boards changed', () => {
        const dir = mkdtempSync(join(tmpdir(), 'access-'));
        try {
            const config = hubConfig({ database: join(dir, 'hub.db') });
            const hub = new Registry(config.database, config.registration);
            const running = new Access(hub.db);
            const heard: string[][] = [];
            running.onChange(boards => heard.push(boards));
            const bbs = hub.add('coolbbs', SysopDid).bbs;
            //  hubctl, in its own process
            const cli = new Registry(config.database, config.registration);
            const hubctl = new Access(cli.db);
            const r = hubctl.ask(bbs, SysopDid, 'art', '', () => false, offeredAsks(config)).request;
            const g = hubctl.approve(r.id).grant;
            assert.equal(running.has('coolbbs', 'art'), false, 'not yet read');
            assert.deepEqual(running.refresh(), ['coolbbs']);
            assert.equal(running.has('coolbbs', 'art'), true);
            assert.deepEqual(running.refresh(), [], 'nothing new');
            hubctl.revoke(g.id);
            running.refresh();
            assert.equal(running.has('coolbbs', 'art'), false);
            assert.deepEqual(heard, [['coolbbs'], ['coolbbs']]);
            cli.close();
            hub.close();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

//  On the site: the sysop asks on /bbs, an admin decides on /admin
describe('access requests on the site', () => {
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
        const config = hubConfig({
            site: { port, publicUrl: origin },
            admins: { root: Root, page: true },
            space: { enabled: false },
            signOn: { enabled: true },
            registration: { minAccountAgeDays: 0 },
        });
        registry = new Registry(':memory:', config.registration);
        signin = new FakeSignIn(registry.db, config);
        server = createSite({ config, registry, signin: signin as SignInLike, log: () => {} });
        await new Promise<void>(r => server!.listen(port, '127.0.0.1', r));
        registry.add('coolbbs', SysopDid);
    });
    after(() => {
        server?.closeAllConnections();
        server?.close();
    });

    it('takes a request from its sysop, which an admin approves, and can take back', async () => {
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        let mine = await call('GET', '/bbs', bob);
        assert.match(text(mine.body), /What your systems may do here/);
        assert.match(text(mine.body), /No: sign-on from the hub/);
        assert.doesNotMatch(mine.body, /value="rooms"/, 'the space is off here');

        const carol = await as({ did: OtherSysopDid, handle: 'carol.example' });
        const notHers = await call('POST', '/bbs/ask', carol, { name: 'coolbbs', what: 'sign-on' });
        assert.equal(notHers.status, 404);

        const asked = await call('POST', '/bbs/ask', bob, { name: 'coolbbs', what: 'sign-on', note: 'Our <b>members</b> want it' });
        assert.equal(asked.status, 200);
        assert.match(text(asked.body), /Asked\. coolbbs's request waits/);
        assert.match(text(asked.body), /Asked: sign-on from the hub/);

        const alice = await as({ did: Root, handle: 'alice.example' });
        const waits = await call('GET', '/admin', alice);
        assert.match(text(waits.body), /Systems and their mobs asking \(1\)/);
        assert.match(text(waits.body), /coolbbs asks for sign-on from the hub/);
        assert.match(waits.body, /Our &lt;b&gt;members&lt;\/b&gt; want it/);
        assert.ok(text(waits.body).includes(`Sysop: ${SysopDid}`));
        const id = /name="what" value="request"><input type="hidden" name="id" value="(\d+)">/.exec(waits.body)![1]!;
        const approved = await call('POST', '/admin/act', alice, { what: 'request', id, act: 'approve' });
        assert.equal(approved.location, `/admin?done=approved&x=${encodeURIComponent('coolbbs: sign-on from the hub')}`);

        mine = await call('GET', '/bbs', bob);
        assert.match(text(mine.body), /Yes: sign-on from the hub \(approved 2\d{3}-\d\d-\d\d\)/);
        const boards = await call('GET', '/admin/boards', alice);
        assert.match(text(boards.body), /sign-on: allowed/);
        assert.match(text(boards.body), /Granted on request:/);
        const grant = /name="what" value="grant"><input type="hidden" name="id" value="(\d+)">/.exec(boards.body)![1]!;
        const sure = await call('POST', '/admin/act', alice, { what: 'grant', id: grant, act: 'revoke' });
        assert.match(text(sure.body), /Take back sign-on from the hub from coolbbs\?/);
        const back = await call('POST', '/admin/act', alice, { what: 'grant', id: grant, act: 'revoke', confirm: 'yes' });
        assert.equal(back.location?.startsWith('/admin/boards?done=revoked'), true);
        assert.match(text((await call('GET', '/admin/boards', alice)).body), /sign-on: not allowed/);

        const log = text((await call('GET', '/admin/log', alice)).body);
        assert.match(log, new RegExp(`access-revoke coolbbs · grant #\\d+ sign-on \\(by ${Root}, on this page`));
        assert.match(log, new RegExp(`access-ask coolbbs · #\\d+ sign-on \\(by ${SysopDid}, on this page`));
    });

    it('shows a decline and its reason to the sysop, and an invitation lets them ask again', async () => {
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        const unconfirmed = await call('POST', '/bbs/ask', bob, { name: 'coolbbs', what: 'art' });
        assert.equal(unconfirmed.status, 400);
        assert.match(text(unconfirmed.body), /confirm it has the right to publish/);
        await call('POST', '/bbs/ask', bob, { name: 'coolbbs', what: 'art', rights: 'yes' });
        const alice = await as({ did: Root, handle: 'alice.example' });
        const waits = await call('GET', '/admin', alice);
        const id = /name="what" value="request"><input type="hidden" name="id" value="(\d+)">/.exec(waits.body)![1]!;
        await call('POST', '/admin/act', alice, { what: 'request', id, act: 'decline', reason: 'Publish a listing first' });
        const mine = text((await call('GET', '/bbs', bob)).body);
        assert.match(mine, /Declined: its art on the hub \(\d{4}-\d\d-\d\d: Publish a listing first; you may ask again from/);
        const again = await call('POST', '/bbs/ask', bob, { name: 'coolbbs', what: 'art', rights: 'yes' });
        assert.equal(again.status, 400);
        assert.match(text(again.body), /That was declined; coolbbs may ask for it again from/);

        const boards = await call('GET', '/admin/boards', alice);
        assert.match(text(boards.body), /Declined: its art on the hub/);
        await call('POST', '/admin/act', alice, { what: 'declined', id, act: 'invite' });
        assert.match(text((await call('GET', '/bbs', bob)).body), /the admins invite you to ask again/);
        assert.equal((await call('POST', '/bbs/ask', bob, { name: 'coolbbs', what: 'art', rights: 'yes' })).status, 200);
        const withdraw = /action="\/bbs\/ask\/withdraw"><input type="hidden" name="id" value="(\d+)">/.exec(
            (await call('GET', '/bbs', bob)).body
        )![1]!;
        assert.equal((await call('POST', '/bbs/ask/withdraw', bob, { id: withdraw })).location, '/bbs#access');
        assert.match(text((await call('GET', '/admin', alice)).body), /Systems and their mobs asking \(0\)/);
    });
});
