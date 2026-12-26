//  The admin page (build_admin_page.md), stages 1 and 2

import { nodeLimits } from '../src/node_limits.ts';
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { makeConfig, type HubConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';
import { Profiles } from '../src/profiles.ts';
import { SignIn, type Identity } from '../src/signin.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { AbuseReports } from '../src/abuse.ts';
import { AssetBlocks } from '../src/asset_blocks.ts';
import { ComputeGrants } from '../src/compute_grants.ts';
import { Moderation } from '../src/moderation.ts';
import { noticeText } from '../src/admin_notices.ts';
import { OtherSysopDid, SysopDid } from './helpers.ts';
import { Usage as UsageTrends } from '../src/usage.ts';
import { withActor } from '../src/moderation.ts';
import type { BoardPlaces, BoardRoom, RoomStatus } from '../src/board_places.ts';

//  boards' rooms as the page needs them: one board's, with their say-so
function fakePlaces(rooms: BoardRoom[]) {
    const status: Record<string, RoomStatus> = {};
    return {
        status,
        boards: () => ['coolbbs'],
        roomsOf: (b: string) => ('coolbbs' === b ? rooms : []),
        statusOf: (id: string) => status[id] ?? 'waiting',
        //  none let open before, so nothing changed since
        changesOf: () => null,
        setStatus(id: string, s: RoomStatus) {
            if (!rooms.some(r => `coolbbs.${r.id}` === id)) {
                return `There's no board room ${id}`;
            }
            status[id] = s;
            return null;
        },
        onChange() {},
        find: (id: string) => rooms.find(r => `coolbbs.${r.id}` === id) ?? null,
        blocked: () => false,
        setting: () => null,
    };
}
let places: ReturnType<typeof fakePlaces> | null = null;

const Root = 'did:plc:alicealicealicealicealic';
const Sha = 'a'.repeat(64);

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
let port: number;
let origin: string;
let registry: Registry;
let signin: FakeSignIn;

interface Reply {
    status: number;
    location?: string;
    body: string;
}

function call(method: string, path: string, cookie?: string, form?: Record<string, string>, headers: Record<string, string> = {}): Promise<Reply> {
    const body = form ? new URLSearchParams(form).toString() : '';
    const h: Record<string, string> = { ...headers };
    if (cookie) {
        h.Cookie = cookie;
    }
    if (form) {
        h['Content-Type'] = 'application/x-www-form-urlencoded';
        h['Content-Length'] = String(Buffer.byteLength(body));
        h.Origin ??= origin;
    }
    return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, method, path, headers: h, agent: false }, res => {
            let text = '';
            res.on('data', d => (text += d));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, body: text }));
        });
        req.on('error', reject);
        req.end(body);
    });
}

const act = (cookie: string, form: Record<string, string>, headers: Record<string, string> = {}) =>
    call('POST', '/admin/act', cookie, form, headers);

async function start(admins: Partial<HubConfig['admins']> = {}, space = false, more: Record<string, unknown> = {}): Promise<void> {
    await stop();
    const config = makeConfig({
        database: ':memory:',
        site: { port, publicUrl: origin },
        admins: { root: Root, page: true, ...admins },
        space: { enabled: space, ...more },
        registration: { approval: true, minAccountAgeDays: 0 },
    });
    registry = new Registry(':memory:', config.registration);
    signin = new FakeSignIn(registry.db, config);
    server = createSite({
        config,
        registry,
        signin: signin as SignInLike,
        boardPlaces: places as unknown as BoardPlaces | null,
        log: () => {},
    });
    await new Promise<void>(r => server!.listen(port, '127.0.0.1', r));
}

function stop(): Promise<void> {
    const s = server;
    server = null;
    if (!s) {
        return Promise.resolve();
    }
    s.closeAllConnections();
    return new Promise(r => s.close(() => r()));
}

before(async () => {
    const probe = (await import('node:net')).createServer();
    await new Promise<void>(r => probe.listen(0, '127.0.0.1', r));
    port = (probe.address() as AddressInfo).port;
    await new Promise<void>(r => probe.close(() => r()));
    origin = `http://127.0.0.1:${port}`;
});
after(() => stop());

//  sign in, keeping the session cookie
async function as(identity: Identity): Promise<string> {
    signin.next = identity;
    return new Promise((resolve, reject) => {
        const req = request(
            { host: '127.0.0.1', port, method: 'GET', path: '/oauth/callback?code=good&state=x&iss=https://account.example', agent: false },
            res => {
                res.resume();
                res.on('end', () => resolve(res.headers['set-cookie']![0]!.split(';')[0]!));
            }
        );
        req.on('error', reject);
        req.end();
    });
}

describe('the admin page', () => {
    beforeEach(() => start());

    it('is there only for admins, with the page on', async () => {
        assert.equal((await call('GET', '/admin')).status, 404, 'signed out');
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.equal((await call('GET', '/admin', bob)).status, 404, 'not an admin');
        assert.equal((await act(bob, { what: 'application', id: 'x', act: 'approve' })).status, 404);
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = await call('GET', '/admin', alice);
        assert.equal(page.status, 200);
        assert.match(page.body, /Nothing waits for an admin/);

        await start({ page: false });
        const again = await as({ did: Root, handle: 'alice.example' });
        assert.equal((await call('GET', '/admin', again)).status, 404, 'page off');
    });

    it("is linked from an admin's profile only", async () => {
        await start({}, true);
        const alice = await as({ did: Root, handle: 'alice.example' });
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.match((await call('GET', '/me', alice)).body, /href="\/admin">Admin</);
        assert.doesNotMatch((await call('GET', '/me', bob)).body, /href="\/admin"/);
    });

    it('wants a fresh sign-in, to look or to act', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        registry.db.prepare('UPDATE web_session SET created_at = ?').run(new Date(Date.now() - 13 * 3600e3).toISOString());
        const stale = await call('GET', '/admin', alice);
        assert.equal(stale.status, 403);
        assert.match(stale.body, /Sign in again/);
        assert.equal((await act(alice, { what: 'application', id: 'x', act: 'approve' })).status, 403);
        const out = await call('POST', '/admin/again', alice, {});
        assert.equal(out.location, '/signin');
        assert.equal((await call('GET', '/admin', alice)).status, 404, 'signed out');
    });

    it('takes forms only from its own pages', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        registry.apply('coolbbs', SysopDid);
        const form = { what: 'application', id: 'coolbbs', act: 'approve' };
        assert.equal((await act(alice, form, { Origin: 'https://evil.example' })).status, 403);
        assert.equal((await act(alice, form, { 'Sec-Fetch-Site': 'cross-site' })).status, 404);
        assert.equal((await call('GET', '/admin/act?what=application&id=coolbbs&act=approve', alice)).status, 404);
        assert.equal(registry.applications(false).length, 1, 'still waiting');
    });

    it('approves and rejects applications, rejecting only once confirmed', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        registry.apply('coolbbs', SysopDid, null, {}, 'Door games <b>and</b> art');
        registry.apply('otherbbs', OtherSysopDid);
        const page = await call('GET', '/admin', alice);
        assert.match(page.body, /Systems applying \(2\)/);
        assert.match(page.body, /Door games &lt;b&gt;and&lt;\/b&gt; art/);

        const ok = await act(alice, { what: 'application', id: 'coolbbs', act: 'approve' }, { 'Sec-Fetch-Site': 'same-origin' });
        assert.equal(ok.location, '/admin?done=approved&x=coolbbs');
        assert.match((await call('GET', ok.location!, alice)).body, /Approved: coolbbs\./);
        assert.equal(registry.get('coolbbs')?.state, 'active');

        const ask = await act(alice, { what: 'application', id: 'otherbbs', act: 'reject', reason: 'No art yet' });
        assert.equal(ask.status, 200);
        assert.match(ask.body, /Reject the application for otherbbs\?.*No art yet/);
        assert.equal(registry.applications(false).filter(a => 'pending' === a.status).length, 1, 'not yet');
        const done = await act(alice, { what: 'application', id: 'otherbbs', act: 'reject', reason: 'No art yet', confirm: 'yes' });
        assert.equal(done.location, '/admin?done=rejected&x=otherbbs');
        assert.equal(registry.applications(true).find(a => 'otherbbs' === a.name)?.reason, 'No art yet');

        const log = new Moderation(registry.db).history(10);
        assert.deepEqual(
            log.filter(e => ['approve', 'reject'].includes(e.action)).map(e => [e.action, e.subject, e.actor]),
            [
                ['approve', 'coolbbs', `web:${Root}`],
                ['reject', 'otherbbs', `web:${Root}`],
            ]
        );
    });

    it('approves programs, and closes reports, logged as the admin', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const grants = new ComputeGrants(registry.db, makeConfig().compute);
        grants.note({ kind: 'program', sha256: Sha, bbs: 'coolbbs', did: SysopDid, name: 'The pond' });
        const report = new AbuseReports(registry.db).file({
            bbs: null,
            kind: 'spam',
            details: 'Spam in the room',
            contact: '',
            reporter: SysopDid,
        });
        const page = (await call('GET', '/admin', alice)).body;
        assert.match(page, /The pond/);
        assert.match(page, /hubctl program check a{64}/);
        assert.match(page, /Spam in the room/);

        const ok = await act(alice, { what: 'program', id: Sha, act: 'approve', note: 'checked' });
        assert.equal(ok.status, 303);
        assert.ok(new ComputeGrants(registry.db, makeConfig().compute).programApproved(Sha));
        const closed = await act(alice, { what: 'abuse', id: String(report.id), act: 'close', outcome: 'Warned them' });
        assert.equal(closed.location, `/admin?done=closed&x=report%20${report.id}`);
        assert.equal(new AbuseReports(registry.db).list(false).length, 0);

        const log = new Moderation(registry.db).history(10);
        assert.ok(log.some(e => 'compute-approve-program' === e.action && `web:${Root}` === e.actor));
        assert.ok(log.some(e => 'close-abuse' === e.action && `web:${Root}` === e.actor));
        assert.ok(log.every(e => e.actor === '' || e.actor === `web:${Root}`), 'and nothing else changed whose');

        //  what isn't there, or isn't understood, is said
        const bad = await act(alice, { what: 'abuse', id: String(report.id), act: 'close' });
        assert.equal(bad.status, 400);
        assert.match(bad.body, /already closed/);
        assert.equal((await act(alice, { what: 'room', id: 'x.y', act: 'approve' })).status, 400);
        assert.equal((await act(alice, { what: 'nonsense', id: '1', act: 'approve' })).status, 400);
    });

    it("opens and refuses boards' rooms, refusing only once confirmed", async () => {
        const room = (id: string, title: string): BoardRoom => ({
            bbs: 'coolbbs',
            id,
            title,
            description: 'Shelves of <i>old</i> manuals',
            size: null,
            spots: {},
            exits: [],
            door: 'reading' === id ? 'coolbbs' : null,
            portals: [{ name: 'terminal', title: 'The Old Terminal', description: '' }],
        });
        places = fakePlaces([room('reading', 'The Reading Room'), room('hall', 'The Hall')]);
        await start();
        places.status['coolbbs.hall'] = 'open';
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = (await call('GET', '/admin', alice)).body;
        assert.match(page, /Systems&#39; rooms waiting \(1\)/);
        assert.match(page, /The Reading Room/);
        assert.match(page, /Portals: The Old Terminal/);
        assert.match(page, /Shelves of &lt;i&gt;old/);
        assert.doesNotMatch(page, /The Hall/, 'open already');

        const ok = await act(alice, { what: 'room', id: 'coolbbs.reading', act: 'approve' });
        assert.equal(ok.location, '/admin?done=opened&x=coolbbs.reading');
        assert.equal(places.status['coolbbs.reading'], 'open');

        places.status['coolbbs.reading'] = 'waiting';
        const ask = await act(alice, { what: 'room', id: 'coolbbs.reading', act: 'refuse' });
        assert.match(ask.body, /Refuse the room coolbbs\.reading\?/);
        assert.equal(places.status['coolbbs.reading'], 'waiting');
        await act(alice, { what: 'room', id: 'coolbbs.reading', act: 'refuse', confirm: 'yes' });
        assert.equal(places.status['coolbbs.reading'], 'refused');
        const log = new Moderation(registry.db).history(10).filter(e => 'room' === e.action);
        assert.deepEqual(log.map(e => [e.subject, e.detail, e.actor]), [
            ['coolbbs.reading', 'approve', `web:${Root}`],
            ['coolbbs.reading', 'refuse', `web:${Root}`],
        ]);
        places = null;
    });

    it('says nothing a link makes up', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = await call('GET', '/admin?done=approved&x=<script>', alice);
        assert.doesNotMatch(page.body, /Approved/);
        const other = await call('GET', '/admin?done=visit%20evil&x=a', alice);
        assert.doesNotMatch(other.body, /visit evil/);
    });
});

describe('the admin page, stage 2', () => {
    beforeEach(() => start());

    it('is there only for admins', async () => {
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.equal((await call('GET', '/admin/boards', bob)).status, 404);
        assert.equal((await call('GET', '/admin/people', bob)).status, 404);
        assert.equal((await act(bob, { what: 'block', id: OtherSysopDid, act: 'block', for: '1d' })).status, 404);
        assert.equal(new Moderation(registry.db).blocks().length, 0);
    });

    it('suspends a board once confirmed, and resumes it', async () => {
        registry.apply('coolbbs', SysopDid);
        registry.approve('coolbbs');
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = (await call('GET', '/admin/boards', alice)).body;
        assert.match(page, /Systems \(1\)/);
        assert.match(page, /coolbbs/);
        assert.match(page, /never connected/);
        assert.match(page, /Rooms: no/);
        assert.match(page, /sign-on: off/);

        const ask = await act(alice, { what: 'board', id: 'coolbbs', act: 'suspend', reason: 'Spam rooms' });
        assert.equal(ask.status, 200);
        assert.match(ask.body, /Suspend coolbbs\?.*Spam rooms/);
        assert.equal(registry.get('coolbbs')?.state, 'active', 'not yet');
        const done = await act(alice, { what: 'board', id: 'coolbbs', act: 'suspend', reason: 'Spam rooms', confirm: 'yes' });
        assert.equal(done.location, '/admin/boards?done=suspended&x=coolbbs');
        assert.equal(registry.get('coolbbs')?.state, 'suspended');
        assert.equal(registry.get('coolbbs')?.stateReason, 'Spam rooms');
        assert.match((await call('GET', done.location!, alice)).body, /Suspended: coolbbs\.[\s\S]*Resume/);

        const back = await act(alice, { what: 'board', id: 'coolbbs', act: 'resume' });
        assert.equal(back.location, '/admin/boards?done=resumed&x=coolbbs');
        assert.equal(registry.get('coolbbs')?.state, 'active');
        const log = new Moderation(registry.db).history(10).filter(e => ['suspend', 'resume'].includes(e.action));
        assert.deepEqual(log.map(e => [e.action, e.subject, e.actor]), [
            ['suspend', 'coolbbs', `web:${Root}`],
            ['resume', 'coolbbs', `web:${Root}`],
        ]);
        assert.equal((await act(alice, { what: 'board', id: 'nosuch', act: 'resume' })).status, 400);
    });

    it("holds back a node's folder, or all of it, and lets go again; a report says which node a file is on", async () => {
        registry.add('bobsnode', SysopDid, null, {}, 'node');
        const alice = await as({ did: Root, handle: 'alice.example' });
        const node = { what: 'node', id: 'bobsnode' };
        const done = await act(alice, { ...node, act: 'hold', path: 'objects/lamps', reason: 'its maker <asked>' });
        assert.match(done.location!, /done=held/);
        await act(alice, { ...node, act: 'hold', path: '' });
        const held = (await call('GET', '/admin/boards', alice)).body;
        assert.match(held, /Held back: <code>objects\/lamps<\/code>[^\n]*its maker &lt;asked&gt;/);
        assert.match(held, /On probation:/);
        await act(alice, { ...node, act: 'release', path: '' });
        const after = (await call('GET', '/admin/boards', alice)).body;
        assert.doesNotMatch(after, /On probation:/);
        assert.match(after, /<code>objects\/lamps<\/code>/);
        assert.equal((await act(alice, { ...node, act: 'release', path: 'nosuch' })).status, 400);

        const sha = 'ab'.repeat(32);
        registry.db.prepare("INSERT INTO node_file (node, path, sha256, size, type, for_dids) VALUES ('bobsnode', 'cars/taxi.glb', ?, 9, 'model/gltf-binary', ?)").run(sha, JSON.stringify([SysopDid, 'anyone']));
        new AbuseReports(registry.db).file({ bbs: null, kind: 'selling', asset: sha, details: 'Mine', contact: '', reporter: null });
        assert.match((await call('GET', '/admin', alice)).body, /Selling what isn[\s\S]*Shared from bobsnode: cars\/taxi\.glb[\s\S]*Block this file/);
        await act(alice, { what: 'art', id: sha.slice(0, 12), act: 'block', reason: 'its maker asked' });
        assert.equal(new AssetBlocks(registry.db).has(sha), true, 'found by the start of its hash');
    });

    it("sets the most of each kind of file the hub opens from nodes, logged as the admin's", async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = (await call('GET', '/admin/boards', alice)).body;
        assert.match(page, /What the hub opens from nodes/);
        assert.match(page, /name="image"[^>]*value="2048"/);
        assert.match(page, /name="model"[^>]*value="32768"/);
        const done = await act(alice, { what: 'nodes', id: 'limits', act: 'set', image: '4096', text: '256', ansi: '64', model: '16384' });
        assert.equal(done.location, `/admin/boards?done=set&x=${encodeURIComponent('node file limits')}`);
        assert.deepEqual(nodeLimits(registry), { image: 4 * 1024 * 1024, text: 256 * 1024, ansi: 64 * 1024, model: 16 * 1024 * 1024, audio: 16 * 1024 * 1024, voice: 522_240 });
        assert.match((await call('GET', done.location!, alice)).body, /Saved: node file limits\.[\s\S]*name="image"[^>]*value="4096"/);
        const log = new Moderation(registry.db).history(10).filter(e => 'node-limits' === e.action);
        assert.deepEqual(log.map(e => e.actor), [`web:${Root}`]);
        const tooBig = await act(alice, { what: 'nodes', id: 'limits', act: 'set', image: '999999' });
        assert.equal(tooBig.status, 400);
        assert.equal(nodeLimits(registry).image, 4 * 1024 * 1024, 'unchanged');
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.equal((await act(bob, { what: 'nodes', id: 'limits', act: 'set', image: '1' })).status, 404, 'admins only');
        assert.equal(nodeLimits(registry).image, 4 * 1024 * 1024);
    });

    it('bans a DID only once confirmed, naming the systems it removes, and lifts it', async () => {
        registry.apply('coolbbs', SysopDid);
        registry.approve('coolbbs');
        const alice = await as({ did: Root, handle: 'alice.example' });
        assert.match((await call('GET', '/admin/people', alice)).body, /Banned from the hub \(0\)/);
        const ask = await act(alice, { what: 'ban', id: SysopDid, act: 'ban', reason: 'Scams' });
        assert.equal(ask.status, 200);
        assert.match(ask.body, /Ban did:plc:\S+ from the hub for good\? It removes coolbbs at once[\s\S]*Scams/);
        assert.equal(registry.ban(SysopDid), null, 'not yet');
        assert.ok(registry.get('coolbbs'));
        const done = await act(alice, { what: 'ban', id: SysopDid, act: 'ban', reason: 'Scams', confirm: 'yes' });
        assert.equal(done.location, `/admin/people?done=banned&x=${encodeURIComponent(SysopDid)}`);
        assert.equal(registry.ban(SysopDid)?.reason, 'Scams');
        assert.equal(registry.get('coolbbs'), null, 'removed');
        assert.match((await call('GET', done.location!, alice)).body, /Banned: did:plc:[\s\S]*Banned from the hub \(1\)[\s\S]*Lift the ban/);
        assert.equal((await act(alice, { what: 'ban', id: 'not-a-did', act: 'ban', confirm: 'yes' })).status, 400);

        const lifted = await act(alice, { what: 'ban', id: SysopDid, act: 'unban' });
        assert.equal(lifted.location, `/admin/people?done=unbanned&x=${encodeURIComponent(SysopDid)}`);
        assert.equal(registry.ban(SysopDid), null);
        const log = new Moderation(registry.db).history(10).filter(e => ['ban', 'unban'].includes(e.action));
        assert.deepEqual(log.map(e => [e.action, e.subject, e.actor]), [
            ['ban', SysopDid, `web:${Root}`],
            ['unban', SysopDid, `web:${Root}`],
        ]);
        const bob = await as({ did: OtherSysopDid, handle: 'bob.example' });
        assert.equal((await act(bob, { what: 'ban', id: SysopDid, act: 'ban', confirm: 'yes' })).status, 404, 'admins only');
        assert.equal(registry.ban(SysopDid), null);
    });

    it('blocks people, for good only once confirmed, and lifts blocks', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const day = await act(alice, { what: 'block', id: SysopDid, act: 'block', for: '1d', scope: 'space', reason: 'Shouting' });
        assert.equal(day.location, `/admin/people?done=blocked&x=${encodeURIComponent(SysopDid)}`);
        const moderation = new Moderation(registry.db);
        const [block] = moderation.blocks();
        assert.equal(block?.subject, SysopDid);
        assert.ok(block?.until, 'for a day');
        assert.equal(block?.reason, 'Shouting');

        const again = await act(alice, { what: 'block', id: SysopDid, act: 'block', for: '1d' });
        assert.equal(again.status, 400, 'blocked already');

        const ask = await act(alice, { what: 'block', id: '*@coolbbs', act: 'block', for: 'forever', scope: 'room' });
        assert.equal(ask.status, 200);
        assert.match(ask.body, /Block \*@coolbbs from the chat room for good\?/);
        assert.match(ask.body, /name="scope" value="room"/);
        assert.equal(moderation.blocks().length, 1, 'not yet');
        await act(alice, { what: 'block', id: '*@coolbbs', act: 'block', for: 'forever', scope: 'room', confirm: 'yes' });
        const good = moderation.blocks().find(b => 'vouched:coolbbs' === b.subject);
        assert.equal(good?.scope, 'room');
        assert.equal(good?.until, null);

        const page = (await call('GET', '/admin/people', alice)).body;
        assert.match(page, /People blocked \(2\)/);
        assert.match(page, /Shouting/);
        assert.match(page, /\*@coolbbs/);

        const lifted = await act(alice, { what: 'block', id: String(block!.id), act: 'lift' });
        assert.equal(lifted.status, 303);
        assert.equal(moderation.blocks().length, 1);

        const admin = await act(alice, { what: 'block', id: Root, act: 'block', for: '1d' });
        assert.equal(admin.status, 400);
        assert.match(admin.body, /one of this hub&#39;s admins/);
        assert.equal((await act(alice, { what: 'block', id: 'nobody', act: 'block', for: '1d' })).status, 400);
        assert.equal((await act(alice, { what: 'block', id: SysopDid, act: 'block', for: '2y' })).status, 400);

        const log = new Moderation(registry.db).history(10).filter(e => ['block', 'unblock'].includes(e.action));
        assert.equal(log.length, 3);
        assert.ok(log.every(e => `web:${Root}` === e.actor));
    });

    it('names moderators, by the root admin alone (build_voice.md §2f part 5)', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        new Profiles(registry.db).signedIn({ did: SysopDid, handle: 'bob.example' });
        assert.match((await call('GET', '/admin/people', alice)).body, /Moderators \(0\)[\s\S]*Make them a moderator/);
        //  by the handle of someone who signed in here
        const made = await act(alice, { what: 'moderator', id: '@bob.example', act: 'add' });
        assert.equal(made.status, 303, made.body.match(/class="notice[^>]*>([^<]*)/)?.[1]);
        assert.equal(made.location, `/admin/people?done=added&x=${encodeURIComponent(SysopDid)}`);
        const page = (await call('GET', '/admin/people', alice)).body;
        assert.match(page, /Moderators \(1\)/);
        assert.match(page, /@bob\.example<\/strong>, a moderator since/);
        //  not a moderator's to see; nobody unknown, nor an admin
        assert.equal((await call('GET', '/admin/people', bob)).status, 404);
        assert.equal((await act(alice, { what: 'moderator', id: '@nobody.example', act: 'add' })).status, 400);
        assert.equal((await act(alice, { what: 'moderator', id: Root, act: 'add' })).status, 400);
        //  an admin who isn't the root sees them, and can't name them
        await start({ root: Root, page: true, group: 'admins' });
        const carl = await as({ did: OtherSysopDid, handle: 'carl.example' });
        registry.db.prepare("INSERT INTO hub_group (name, note, created_at) VALUES ('admins', '', ?)").run(new Date().toISOString());
        registry.db.prepare("INSERT INTO hub_group_member (name, did, added_at) VALUES ('admins', ?, ?)").run(OtherSysopDid, new Date().toISOString());
        assert.doesNotMatch((await call('GET', '/admin/people', carl)).body, /Make them a moderator/);
        assert.equal((await act(carl, { what: 'moderator', id: SysopDid, act: 'add' })).status, 400);
        const log = new Moderation(registry.db).history(10).filter(e => 'moderator-add' === e.action);
        assert.equal(log.length, 0, 'a new hub');
    });

    it('hides listings, blocks art and refuses accounts, and undoes each', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const ok = (form: Record<string, string>) => act(alice, form).then(r => assert.equal(r.status, 303, r.body));
        await ok({ what: 'listing', id: SysopDid, act: 'hide', reason: 'Not a BBS' });
        await ok({ what: 'art', id: Sha, act: 'block', reason: 'Gore' });
        await ok({ what: 'publisher', id: OtherSysopDid, act: 'refuse', reason: 'Repeated' });
        const page = (await call('GET', '/admin/people', alice)).body;
        assert.match(page, /Listings hidden from the directory \(1\)[\s\S]*Not a BBS/);
        assert.match(page, new RegExp(`Art blocked \\(1\\)[\\s\\S]*${Sha}[\\s\\S]*Gore`));
        assert.match(page, /Accounts whose art is refused \(1\)[\s\S]*Repeated/);

        await ok({ what: 'listing', id: SysopDid, act: 'unhide' });
        await ok({ what: 'art', id: Sha, act: 'unblock' });
        await ok({ what: 'publisher', id: OtherSysopDid, act: 'accept' });
        assert.match((await call('GET', '/admin/people', alice)).body, /No listings are hidden[\s\S]*No art is blocked[\s\S]*No account&#39;s art is refused/);

        const actions = new Moderation(registry.db).history(20).filter(e => `web:${Root}` === e.actor).map(e => e.action);
        assert.deepEqual(actions, [
            'directory-hide',
            'asset-block',
            'asset-refuse',
            'directory-unhide',
            'asset-unblock',
            'asset-accept',
        ]);
        assert.equal((await act(alice, { what: 'art', id: Sha, act: 'unblock' })).status, 400, "wasn't blocked");
        assert.equal((await act(alice, { what: 'listing', id: 'bob', act: 'hide' })).status, 400);
        assert.equal((await act(alice, { what: 'publisher', id: Root, act: 'refuse' })).status, 400);
    });
});

describe('the admin page, stage 3', () => {
    beforeEach(() => start());

    it('is there only for admins', async () => {
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.equal((await call('GET', '/admin/log', bob)).status, 404);
    });

    it('shows the version of each protocol each system last spoke', async () => {
        const bob = await as({ did: SysopDid, handle: 'bob.example' });
        assert.equal((await call('GET', '/admin/versions', bob)).status, 404);
        const alice = await as({ did: Root, handle: 'alice.example' });
        assert.match((await call('GET', '/admin/versions', alice)).body, /No system has called since versions were kept/);
        registry.add('coolbbs', SysopDid, null, {});
        registry.add('anasnode', SysopDid, null, {}, 'node');
        registry.spoke('coolbbs', 'board', '1.0');
        registry.spoke('anasnode', 'node', '0.0');
        const page = (await call('GET', '/admin/versions', alice)).body;
        assert.ok(page.includes('<strong>Versions</strong>'));
        assert.ok(page.includes('<td>coolbbs</td><td>bbs</td><td><code>board</code></td><td>1.0</td>'));
        assert.match(page, /anasnode[^]*no version yet/);
        assert.ok(page.includes('<code>board</code></td><td>1.4</td><td>1.0: 1</td>'), 'the counts per version');
    });

    it('shows the log newest first, a page at a time, saying who did what', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const moderation = new Moderation(registry.db);
        moderation.log('suspend', 'coolbbs', 'Spam <rooms>');
        withActor('hubctl:alice', () => moderation.log('resume', 'coolbbs', ''));
        withActor(`web:${Root}`, () => moderation.log('block', `did:${SysopDid.slice(4)}`, 'for 1d'));
        const page = (await call('GET', '/admin/log', alice)).body;
        assert.match(page, /<strong>Log<\/strong>/, 'its own link, current');
        const at = (text: string) => page.indexOf(text);
        assert.ok(at('block') < at('resume') && at('resume') < at('suspend'), 'newest first');
        assert.match(page, /\(by the hub\)/);
        assert.match(page, /\(by alice, with hubctl\)/);
        assert.match(page, /, on this page\)/);
        assert.match(page, /Spam &lt;rooms&gt;/, 'what was said, escaped');
        assert.doesNotMatch(page, /Older/, 'one page');

        for (let i = 0; i < 60; i++) {
            moderation.log('hide', `did:plc:${String(i).padStart(24, 'x')}`, `n${i}`);
        }
        const first = (await call('GET', '/admin/log', alice)).body;
        assert.match(first, /n59/);
        assert.doesNotMatch(first, /n9\b/);
        const older = /href="\/admin\/log\?before=(\d+)"/.exec(first);
        assert.ok(older, 'a link to older entries');
        const second = (await call('GET', `/admin/log?before=${older[1]}`, alice)).body;
        assert.match(second, /n9\b/);
        assert.match(second, /suspend/);
        assert.doesNotMatch(second, /n59/);
        assert.equal((await call('GET', '/admin/log?before=x', alice)).status, 200, 'a bad page is the first');
    });

    it('shows the usage totals, with no one named', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        assert.match((await call('GET', '/admin/log', alice)).body, /Nothing counted yet/);
        registry.apply('coolbbs', SysopDid);
        registry.approve('coolbbs');
        new UsageTrends(registry).sample({ live: 3, chat: 2 });
        const page = (await call('GET', '/admin/log', alice)).body;
        assert.match(page, /<th>most connected<\/th>/);
        assert.match(page, /<td>\d{4}-\d{2}-\d{2}<\/td><td>1<\/td>/, "today's row: one BBS");
    });
});

describe("the admins' DMs", () => {
    it('point to the admin page, without a link, when it is on', () => {
        const items = [
            { kind: 'program' as const, sha256: Sha, bbs: 'coolbbs', did: SysopDid, name: 'x', firstSeen: '', lastSeen: '', noticedAt: null },
        ];
        assert.doesNotMatch(noticeText('hub.test', items), /admin page/);
        const on = noticeText('hub.test', items, true);
        assert.match(on, /admin page/);
        assert.doesNotMatch(on, /https?:/);
    });
});


describe("the admin page's places (build_building.md step 2)", () => {
    const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
    beforeEach(() =>
        start({}, true, {
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                { id: 'garden', title: 'The Garden' },
            ],
        })
    );

    it('lists the places with their owners and builders, and sets them', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = await call('GET', '/admin/places', alice);
        assert.equal(page.status, 200);
        assert.match(page.body, /The Garden <span class="dim">garden<\/span>/);
        assert.match(page.body, /space.building.builders<\/code>: group:signed-in/);

        const set = await act(alice, { what: 'place', id: 'garden', act: 'set', owners: `${Ana}, group:keepers` });
        assert.equal(set.status, 303);
        const after = await call('GET', set.location!, alice);
        assert.match(after.body, new RegExp(`name="owners" size="48" value="${Ana}, group:keepers"`));
        const moderation = new Moderation(registry.db);
        assert.ok(moderation.latest(5).some(e => 'place-owners' === e.action && 'garden' === e.subject));

        //  a list is refused, saying why, and nothing changes
        const bad = await act(alice, { what: 'place', id: 'garden', act: 'set', build: 'list:at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.bsky.graph.list/3kabc' });
        const shown = bad.location ? await call('GET', bad.location, alice) : bad;
        assert.match(shown.body, /Bluesky list can(&#39;|')t give power/);
        assert.doesNotMatch(shown.body, /name="build" size="48" value="list:/);
    });

    it('sets when a place is reset, and resets it now (step 10c)', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const set = await act(alice, { what: 'place', id: 'garden', act: 'set', 'reset-every': '6', 'reset-empty': '' });
        assert.equal(set.status, 303);
        const after = await call('GET', set.location!, alice);
        assert.match(after.body, /name="reset-every" type="number" min="0" max="720" size="4" value="6"/);
        const now = await act(alice, { what: 'place', id: 'garden', act: 'reset' });
        assert.equal(now.status, 303, now.body);
        const moderation = new Moderation(registry.db).latest(5);
        assert.ok(moderation.some(e => 'place-reset' === e.action && 'garden' === e.subject));
        assert.ok(moderation.some(e => 'place-reset-now' === e.action && 'garden' === e.subject));
        const bad = await act(alice, { what: 'place', id: 'garden', act: 'set', 'reset-every': '9999', 'reset-empty': '' });
        const shown = bad.location ? await call('GET', bad.location, alice) : bad;
        assert.match(shown.body, /every 1 to 720 hours/);
    });

    it('sets what typing may do in a place (step 5c)', async () => {
        const alice = await as({ did: Root, handle: 'alice.example' });
        const page = await call('GET', '/admin/places', alice);
        assert.match(page.body, /<option value="all" selected>do all it can/);
        const set = await act(alice, { what: 'place', id: 'garden', act: 'set', rules: 'kits' });
        assert.equal(set.status, 303);
        const after = await call('GET', set.location!, alice);
        assert.match(after.body, /<option value="kits" selected>make only kits/);
        assert.ok(new Moderation(registry.db).latest(5).some(e => 'place-rules' === e.action && 'garden' === e.subject));
        const bad = await act(alice, { what: 'place', id: 'garden', act: 'set', rules: 'loose' });
        const shown = bad.location ? await call('GET', bad.location, alice) : bad;
        assert.match(shown.body, /all, kits or exact, not &quot;loose&quot;|all, kits or exact, not "loose"/);
    });
});
