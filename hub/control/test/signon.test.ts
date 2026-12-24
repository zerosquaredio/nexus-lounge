//  Signed in at the hub, signed in at its boards (build_hub_sign_on.md)

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { makeConfig, type HubConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';
import { SignIn, type Identity } from '../src/signin.ts';
import { portalOf, SessionSeconds, SignOn, TicketsPerMinute } from '../src/signon.ts';
import { hashToken } from '../src/tokens.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { Profiles } from '../src/profiles.ts';
import { BoardHeader, boardPath, OtherSysopDid, SysopDid } from './helpers.ts';
import { checkInput, checkOutput } from './lexicon_check.ts';

const Alice = 'did:plc:alicealicealicealicealic';

describe('sign-on tickets', () => {
    let clock: number;
    const on = (boards: 'all' | string[] = ['coolbbs'], enabled = true) =>
        new SignOn(makeConfig({ signOn: { enabled, boards } }), () => clock);
    beforeEach(() => (clock = Date.UTC(2026, 11, 2, 12)));

    it('are made only where the hub allows the board', () => {
        assert.equal(on(['coolbbs'], false).make({ did: Alice, handle: 'a.example' }, 'coolbbs'), null);
        assert.equal(on(['otherbbs']).make({ did: Alice, handle: 'a.example' }, 'coolbbs'), null);
        assert.ok(on('all').make({ did: Alice, handle: 'a.example' }, 'coolbbs'));
        assert.ok(on().make({ did: Alice, handle: 'a.example' }, 'coolbbs'));
    });

    it('are offered only to boards that also take them', () => {
        const s = on();
        assert.equal(s.offers('coolbbs'), false);
        s.reported('coolbbs', true);
        assert.equal(s.offers('coolbbs'), true);
        s.reported('otherbbs', true);
        assert.equal(s.offers('otherbbs'), false, 'not allowed by the hub');
        s.reported('coolbbs', false);
        assert.equal(s.offers('coolbbs'), false);
    });

    it('work once, for their own board, within the minute', () => {
        const s = on(['coolbbs', 'otherbbs']);
        const who = { did: Alice, handle: 'a.example' };
        const t = s.make(who, 'coolbbs')!;
        assert.match(t, /^[A-Za-z0-9_-]{43}$/);
        assert.deepEqual(s.peek(t, 'coolbbs'), who, 'a look leaves it');
        assert.equal(s.redeem(t, 'otherbbs'), null, 'another board');
        assert.equal(s.redeem(t, 'coolbbs'), null, 'gone once looked at by the wrong board');

        const u = s.make(who, 'coolbbs')!;
        assert.deepEqual(s.redeem(u, 'coolbbs'), { ...who, portal: null });
        assert.equal(s.redeem(u, 'coolbbs'), null, 'used');

        const v = s.make(who, 'coolbbs')!;
        clock += 61_000;
        assert.equal(s.peek(v, 'coolbbs'), null);
        assert.equal(s.redeem(v, 'coolbbs'), null, 'expired');

        for (const bad of [undefined, 1, '', 'x', `${t}x`, { t }]) {
            assert.equal(s.redeem(bad, 'coolbbs'), null);
        }
    });

    it("carry the portal they came through, one of the board's", () => {
        const s = on();
        const who = { did: Alice, handle: 'a.example' };
        const t = s.make(who, 'coolbbs', 'awake mud')!;
        assert.deepEqual(s.peek(t, 'coolbbs'), who, 'the page names only who');
        assert.deepEqual(s.redeem(t, 'coolbbs'), { ...who, portal: 'awake mud' });
        assert.equal(s.redeem(s.make(who, 'coolbbs', 'Bad!')!, 'coolbbs')!.portal, null);

        const places = [
            { portals: [{ name: 'awake mud', board: 'coolbbs' }] },
            { portals: [{ name: 'doors', board: 'otherbbs' }] },
            {},
        ];
        assert.equal(portalOf(places, 'coolbbs', 'awake mud'), 'awake mud');
        assert.equal(portalOf(places, 'coolbbs', 'doors'), null, "another board's");
        assert.equal(portalOf(places, 'coolbbs', 'nowhere'), null);
        assert.equal(portalOf(places, 'coolbbs', null), null);
        assert.equal(portalOf(undefined, 'coolbbs', 'awake mud'), null, 'no map');
    });

    it('stop working when the hub stops allowing the board', () => {
        const config = makeConfig({ signOn: { enabled: true, boards: ['coolbbs'] } });
        const s = new SignOn(config, () => clock);
        const t = s.make({ did: Alice, handle: null }, 'coolbbs')!;
        config.signOn.enabled = false;
        assert.equal(s.redeem(t, 'coolbbs'), null);
    });

    it('are limited per person, a minute', () => {
        const s = on();
        for (let i = 0; i < TicketsPerMinute; i++) {
            assert.ok(s.make({ did: Alice, handle: null }, 'coolbbs'));
        }
        assert.equal(s.make({ did: Alice, handle: null }, 'coolbbs'), null);
        assert.ok(s.make({ did: SysopDid, handle: null }, 'coolbbs'), 'others still get theirs');
        clock += 61_000;
        assert.ok(s.make({ did: Alice, handle: null }, 'coolbbs'));
    });

    it('start sessions that sign the browser in again, while its hub session lasts', () => {
        const config = makeConfig({ signOn: { enabled: true, boards: ['coolbbs', 'otherbbs'] } });
        const registry = new Registry(':memory:', config.registration);
        registry.add('coolbbs', SysopDid, null, {});
        registry.add('otherbbs', OtherSysopDid, null, {});
        const signin = new SignIn(registry.db, config, () => clock);
        const web = signin.createSession({ did: Alice, handle: 'a.example' });
        const s = new SignOn(config, () => clock, undefined, registry.db);
        const who = { did: Alice, handle: 'a.example' };

        assert.equal(s.session(s.make(who, 'coolbbs')!, 'coolbbs'), null, 'a ticket from no hub session');
        const t = s.make(who, 'coolbbs', null, hashToken(web))!;
        assert.equal(s.session(t, 'otherbbs'), null, "another board's");
        const first = s.session(t, 'coolbbs')!;
        assert.match(first, /^[A-Za-z0-9_-]{43}$/);
        assert.deepEqual(s.redeem(t, 'coolbbs'), { ...who, portal: null }, 'the ticket is still for the board to redeem');
        assert.deepEqual(s.resume(first, 'coolbbs'), who);
        assert.deepEqual(s.resume(first, 'coolbbs'), who, 'kept: again and again');
        assert.equal(s.resume(first, 'otherbbs'), null);
        for (const bad of [undefined, 1, '', 'x', `${first}x`, t]) {
            assert.equal(s.resume(bad, 'coolbbs'), null);
        }

        //  a new one from the same hub session, for the same board, replaces it
        const second = s.session(s.make(who, 'coolbbs', null, hashToken(web))!, 'coolbbs')!;
        assert.equal(s.resume(first, 'coolbbs'), null);
        assert.deepEqual(s.resume(second, 'coolbbs'), who);

        //  the hub no longer letting the board take sign-on
        config.signOn.boards = ['otherbbs'];
        assert.equal(s.resume(second, 'coolbbs'), null);
        config.signOn.boards = ['coolbbs', 'otherbbs'];

        //  up to SessionSeconds
        clock += SessionSeconds * 1000;
        assert.equal(s.resume(second, 'coolbbs'), null, 'run out');

        //  and no longer than the hub session: signing out ends it
        clock = Date.UTC(2026, 11, 2, 12);
        const third = s.session(s.make(who, 'coolbbs', null, hashToken(web))!, 'coolbbs')!;
        assert.deepEqual(s.resume(third, 'coolbbs'), who);
        signin.endSession(web);
        assert.equal(s.resume(third, 'coolbbs'), null, 'signed out of the hub');
        assert.equal((registry.db.prepare('SELECT COUNT(*) AS n FROM signon_session').get() as { n: number }).n, 0);
    });

    it('are set up by checked settings', () => {
        assert.throws(() => makeConfig({ signOn: { enabled: 'yes', boards: [] } }), /signOn/);
        assert.throws(() => makeConfig({ signOn: { enabled: true, boards: 'some' } }), /signOn/);
        assert.throws(() => makeConfig({ signOn: { enabled: true, boards: ['Bad Name'] } }), /signOn/);
        assert.throws(() => makeConfig({ site: { signInServer: 'http://bsky.social' } }), /signInServer/);
        assert.equal(makeConfig({ site: { signInServer: '' } }).site.signInServer, '');
        assert.deepEqual(makeConfig().signOn, { enabled: false, boards: [] });
    });
});

//  ── Through the site ─────────────────────────────────────────────────

class FakeSignIn extends SignIn {
    next: Identity = { did: Alice, handle: 'alice.example' };
    started: string[] = [];
    override async start(handle: string): Promise<string> {
        this.started.push(handle);
        return `https://account.example/authorize?for=${encodeURIComponent(handle)}`;
    }
    override async startAt(server: string): Promise<string> {
        this.started.push(`server:${server}`);
        return `https://account.example/authorize?at=${encodeURIComponent(server)}`;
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
let config: HubConfig;
let token: string;
let otherToken: string;
const Board = 'https://coolbbs.hub.test';
const Terminal = `${Board}/_enig/ws-term/?connect=1`;

interface Reply {
    status: number;
    location?: string;
    cookie?: string;
    cookies: string[];
    body: string;
}

function call(
    method: string,
    path: string,
    options: { host?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<Reply> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.host) {
        headers.Host = options.host;
    }
    if (undefined !== options.body) {
        headers['Content-Length'] = String(Buffer.byteLength(options.body));
    }
    return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, method, path, headers, agent: false }, res => {
            let text = '';
            res.on('data', d => (text += d));
            res.on('end', () =>
                resolve({
                    status: res.statusCode ?? 0,
                    location: res.headers.location,
                    cookie: res.headers['set-cookie']?.[0],
                    cookies: res.headers['set-cookie'] ?? [],
                    body: text,
                })
            );
        });
        req.on('error', reject);
        req.end(options.body ?? '');
    });
}

const json = (path: string, body: unknown, bearer: string) =>
    call('POST', boardPath(path), {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}`, ...BoardHeader },
        body: JSON.stringify(body),
    });

const report = (takes: boolean, bearer = token, bbs = 'coolbbs') =>
    json('/api/bbs/presence', { bbs, members: [], ...(takes ? { signOn: true } : {}) }, bearer);

const redeem = (ticket: string, bearer = token, bbs = 'coolbbs') =>
    json('/api/bbs/signon', { bbs, ticket }, bearer);

async function signedIn(identity: Identity = { did: Alice, handle: 'alice.example' }): Promise<string> {
    signin.next = identity;
    const reply = await call('GET', '/oauth/callback?code=good&state=x&iss=https://account.example');
    assert.equal(reply.status, 303);
    return reply.cookie!.split(';')[0]!;
}

//  /signon/<board> opened from one of the hub's own pages
const go = (cookie: string, query = '') =>
    call('GET', `/signon/coolbbs${query}`, { headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' } });

//  the ticket on the hub's page, which posts it to the board's hand-off
const ticketIn = (reply: Reply) => {
    assert.match(reply.body, /<form id="go" method="post" action="https:\/\/coolbbs\.hub\.test\/_hub\/signon">/);
    assert.match(reply.body, /<script src="\/signon\.js"><\/script>/);
    const m = /name="t" value="([A-Za-z0-9_-]{43})"/.exec(reply.body);
    assert.ok(m, 'a hand-off');
    return m[1]!;
};

//  as the hub's page posts it, or another
const handOver = (t: string, from = origin) =>
    call('POST', '/_hub/signon', {
        host: 'coolbbs.hub.test',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: from },
        body: `t=${t}`,
    });

async function start(signOn: Partial<HubConfig['signOn']> = {}, publicUrl = origin): Promise<void> {
    await stop();
    config = makeConfig({
        database: ':memory:',
        site: { port, publicUrl },
        space: { enabled: true },
        signOn: { enabled: true, boards: ['coolbbs'], ...signOn },
        edge: { httpsPort: 443 },
    });
    registry = new Registry(':memory:', config.registration);
    signin = new FakeSignIn(registry.db, config);
    token = registry.add('coolbbs', SysopDid, null, {}).token;
    otherToken = registry.add('otherbbs', OtherSysopDid, null, {}).token;
    registry.proxyOpened('coolbbs', 'coolbbs.web', null);
    server = createSite({ config, registry, signin: signin as SignInLike, log: () => {} });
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

describe('sign-on through the site', () => {
    beforeEach(() => start());

    it('goes straight to the terminal unless everything is in place', async () => {
        assert.equal((await call('GET', '/signon/coolbbs')).location, Terminal, 'not signed in');
        const cookie = await signedIn();
        assert.equal((await go(cookie)).location, Terminal, "the board hasn't said it takes it");
        assert.equal((await report(true)).status, 200);
        const kept = () =>
            (registry.db.prepare('SELECT sign_on FROM bbs_report WHERE bbs = ?').get('coolbbs') as { sign_on: number })
                .sign_on;
        assert.equal(kept(), 1, 'kept with the report, for hubctl');
        ticketIn(await go(cookie));
        registry.proxyClosed('coolbbs', 'coolbbs.web');
        assert.equal((await go(cookie)).location, Terminal, 'offline');
        assert.equal((await call('GET', '/signon/nosuch', { headers: { Cookie: cookie } })).status, 404);
    });

    it('hands the ticket to the board, which learns whom it is for, once', async () => {
        await report(true);
        const cookie = await signedIn();
        const t = ticketIn(await go(cookie));

        //  from the hub's own page: into a cookie for that address
        const handed = await handOver(t);
        assert.equal(handed.status, 303);
        assert.equal(handed.location, Terminal);
        assert.match(handed.cookie ?? '', new RegExp(`^hub_signon=${t}; Path=/ws; Max-Age=60; HttpOnly; SameSite=Strict`));

        assert.equal((await redeem(t, otherToken)).status, 401, "another board's token");
        assert.equal((await redeem(t, otherToken, 'otherbbs')).status, 404, "another board's ticket");
        const t2 = ticketIn(await go(cookie));
        const ok = await redeem(t2);
        assert.equal(ok.status, 200);
        assert.deepEqual(JSON.parse(ok.body), { did: Alice, handle: 'alice.example' });
        checkInput('nexus.cyberspace.board.signOn', { bbs: 'coolbbs', ticket: t2 });
        checkOutput('nexus.cyberspace.board.signOn', JSON.parse(ok.body));
        assert.equal((await redeem(t2)).status, 404, 'used');

        //  a portal the map doesn't have (here, no map at all) isn't carried
        const t3 = ticketIn(await go(cookie, '?portal=mud'));
        assert.deepEqual(JSON.parse((await redeem(t3)).body), { did: Alice, handle: 'alice.example' });
    });

    it('keeps the browser signed in at the board until the hub session ends', async () => {
        await report(true);
        const cookie = await signedIn();
        const t = ticketIn(await go(cookie));
        const handed = await handOver(t);
        const kept = handed.cookies.find(c => c.startsWith('hub_signon_session='));
        assert.ok(kept, 'a session cookie beside the ticket');
        assert.match(kept, /^hub_signon_session=[A-Za-z0-9_-]{43}; Path=\/ws; Max-Age=43200; HttpOnly; SameSite=Strict/);
        const session = kept.split(';')[0]!.split('=')[1]!;
        assert.equal(handed.cookies.length, 2, 'no prefixed names without https');
        const resume = (bearer = token, bbs = 'coolbbs') => json('/api/bbs/signon', { bbs, session }, bearer);

        //  the board redeems the ticket as before, then the session, as often as it reconnects
        assert.equal((await redeem(t)).status, 200);
        for (let i = 0; i < 2; i++) {
            const back = await resume();
            assert.equal(back.status, 200);
            checkOutput('nexus.cyberspace.board.signOn', JSON.parse(back.body));
            assert.deepEqual(JSON.parse(back.body), { did: Alice, handle: 'alice.example' });
        }
        assert.equal((await resume(otherToken)).status, 401, "another board's token");
        assert.equal((await resume(otherToken, 'otherbbs')).status, 404, "another board's session");

        //  turned off by the person: no longer
        const form = { Cookie: cookie, Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' };
        await call('POST', '/me/signon', { headers: form, body: 'signon=off' });
        assert.equal((await resume()).status, 404);
        await call('POST', '/me/signon', { headers: form, body: 'signon=on' });
        assert.equal((await resume()).status, 200, 'and back on');

        //  signing out of the hub ends it
        assert.equal((await call('POST', '/signout', { headers: form, body: '' })).status, 303);
        assert.equal((await resume()).status, 404);
    });

    it('over https, sets both cookies by the names no other address can set, too', async () => {
        const hub = 'https://hub.test';
        await start({}, hub);
        await report(true);
        const t = ticketIn(await go(await signedIn()));
        const { cookies } = await handOver(t, hub);
        assert.equal(cookies.length, 4);
        const [old, ticket, oldSession, session] = cookies;
        assert.equal(old, `hub_signon=${t}; Path=/ws; Max-Age=60; HttpOnly; SameSite=Strict; Secure`);
        assert.equal(ticket, `__Host-hub_signon=${t}; Path=/; Max-Age=60; HttpOnly; SameSite=Strict; Secure`);
        const kept = /^hub_signon_session=([A-Za-z0-9_-]{43}); Path=\/ws; /.exec(oldSession ?? '')?.[1];
        assert.ok(kept);
        assert.equal(
            session,
            `__Host-hub_signon_session=${kept}; Path=/; Max-Age=43200; HttpOnly; SameSite=Strict; Secure`
        );
    });

    it('asks first when the browser does not say the hub sent it', async () => {
        await report(true);
        const cookie = await signedIn({ did: Alice, handle: '<i>alice</i>.example' });
        const t = ticketIn(await go(cookie));

        for (const site of [undefined, 'cross-site', 'none', 'same-site']) {
            const page = await call('GET', `/_hub/signon?t=${t}`, {
                host: 'coolbbs.hub.test',
                headers: site ? { 'Sec-Fetch-Site': site } : {},
            });
            assert.equal(page.status, 200, String(site));
            assert.equal(page.cookie, undefined);
            assert.match(page.body, /Continue as @&lt;i&gt;alice&lt;\/i&gt;\.example/);
        }
        const post = (o: string) => handOver(t, o);
        assert.equal((await post('https://evil.example')).status, 403);
        assert.equal((await post('https://otherbbs.hub.test')).status, 403);
        const ok = await post(Board);
        assert.equal(ok.location, Terminal);
        assert.match(ok.cookie ?? '', /^hub_signon=/);

        //  a ticket that isn't good just opens the terminal
        const bad = await call('GET', '/_hub/signon?t=nope', { host: 'coolbbs.hub.test' });
        assert.equal(bad.location, Terminal);
        assert.equal(bad.cookie, undefined);
    });

    it('asks on the hub first when not begun on its own pages, so no board learns who one is by a link', async () => {
        await report(true);
        const cookie = await signedIn();
        for (const site of [undefined, 'cross-site', 'none', 'same-site']) {
            const asked = await call('GET', '/signon/coolbbs', { headers: { Cookie: cookie, ...(site ? { 'Sec-Fetch-Site': site } : {}) } });
            assert.equal(asked.status, 200, String(site));
            assert.match(asked.body, /Continue as @alice\.example/);
            assert.doesNotMatch(asked.body, /name="t"|<script/, 'no ticket yet');
        }
        const yes = (from: string) =>
            call('POST', '/signon/coolbbs', { headers: { Cookie: cookie, Origin: from, 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' });
        assert.equal((await yes(Board)).status, 403, "not a board's own form");
        const t = ticketIn(await yes(origin));
        assert.match((await handOver(t)).cookie ?? '', /^hub_signon=/);
        assert.equal((await call('GET', '/signon.js')).body, "document.getElementById('go').submit();\n");
    });

    it('is turned off by the person, or by the hub', async () => {
        await report(true);
        const cookie = await signedIn();
        const me = await call('GET', '/me', { headers: { Cookie: cookie } });
        assert.match(me.body, /Signing in to boards/);
        const off = await call('POST', '/me/signon', {
            headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'signon=off',
        });
        assert.equal(off.status, 303);
        assert.equal(new Profiles(registry.db).get(Alice)?.signOn, false);
        assert.equal((await call('GET', '/signon/coolbbs', { headers: { Cookie: cookie } })).location, Terminal);

        await start({ enabled: false });
        await report(true);
        const again = await signedIn({ did: SysopDid, handle: 's.example' });
        assert.equal((await call('GET', '/signon/coolbbs', { headers: { Cookie: again } })).location, Terminal);
        assert.equal((await redeem('A'.repeat(43))).status, 404);
    });

});

describe('signing in with no handle', () => {
    beforeEach(() => start());
    const form = (body: string) =>
        call('POST', '/signin', {
            headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' },
            body,
        });

    it('starts at the sign-in server, unless a handle was typed', async () => {
        assert.match((await call('GET', '/signin')).body, /Sign in with Bluesky<\/button>/);
        const r = await form('agree=yes&via=server&handle=');
        assert.equal(r.location, 'https://account.example/authorize?at=https%3A%2F%2Fbsky.social');
        const h = await form('agree=yes&via=server&handle=bob.example');
        assert.equal(h.location, 'https://account.example/authorize?for=bob.example');
        assert.deepEqual(signin.started, ['server:https://bsky.social', 'bob.example']);
        assert.equal((await form('via=server&handle=')).status, 400, 'the box not ticked');
        assert.equal((await form('agree=yes&via=handle&handle=')).status, 400);
    });
});
