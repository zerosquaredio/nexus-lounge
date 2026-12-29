import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeConfig } from '../src/config.ts';
import { Registry } from '../src/registry.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { JwksPath } from '../src/oauth_client.ts';
import { clientMetadata, ClientMetadataPath, SignIn, type Identity } from '../src/signin.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { HubAccount, HubAccountMetadataPath, HubAccountWebCallbackPath } from '../src/hub_account.ts';
import { Profiles } from '../src/profiles.ts';
import { MemberAssets } from '../src/member_assets.ts';
import { BoardFiles } from '../src/board_files.ts';
import { HubLooks, lookLimits, WorldLooks } from '../src/looks.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
import { box, buildGlb, makePng, sphere } from './glb.ts';
import { checkGlb, hubCopyBudget } from '../src/gltf.ts';
import { LookPreviews } from '../src/look_preview.ts';
import { DefaultBudgets } from '../src/levels.ts';
import { createHash } from 'node:crypto';
import { AbuseReports } from '../src/abuse.ts';
import type { AtClient } from '../src/atproto.ts';
import { AssetLibrary } from '../src/assets.ts';
import { bake } from '../src/bake.ts';
import { pageThemeProblems, PageThemes } from '../src/page_themes.ts';
import { ViewPackages } from '../src/view_packages.ts';
import { stockPrivacy, stockTerms } from '../src/stock_policy.ts';
import { zip } from '../src/zip.ts';
import { OtherSysopDid, SysopDid, testConfig, testFont, testRegistry } from './helpers.ts';
import { checkDef, checkInput, checkOutput } from './lexicon_check.ts';

//  the AT step stood in for: "start" goes to a fake account host, and
//  "finish" reports whoever the test says signed in
class FakeSignIn extends SignIn {
    next: Identity = { did: SysopDid, handle: 'sysop.example' };
    started: string[] = [];
    override async start(handle: string): Promise<string> {
        this.started.push(handle);
        return `https://account.example/authorize?for=${encodeURIComponent(handle)}`;
    }
    override async finish(params: URLSearchParams): Promise<Identity> {
        if ('good' !== params.get('code')) {
            throw new Error('bad code');
        }
        return this.next;
    }
}

let server: Server;
let port: number;
let origin: string;
let registry: Registry;
let signin: FakeSignIn;
const logs: string[] = [];

interface Reply {
    status: number;
    location?: string;
    cookie?: string;
    headers: Record<string, string | string[] | undefined>;
    body: string;
}

function call(
    method: string,
    path: string,
    options: {
        form?: Record<string, string>;
        //  a body as it is (a file), with its type
        raw?: { body: Buffer; type: string };
        cookie?: string;
        origin?: string | null;
        forwardedFor?: string;
        headers?: Record<string, string>;
    } = {}
): Promise<Reply> {
    const body: string | Buffer = options.raw ? options.raw.body : options.form ? new URLSearchParams(options.form).toString() : '';
    const headers: Record<string, string> = {};
    if (options.form) {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        headers['Content-Length'] = String(Buffer.byteLength(body));
    }
    if (options.raw) {
        headers['Content-Type'] = options.raw.type;
        headers['Content-Length'] = String(options.raw.body.length);
    }
    if ('POST' === method && null !== options.origin) {
        headers.Origin = options.origin ?? origin;
    }
    if (options.cookie) {
        headers.Cookie = options.cookie;
    }
    if (options.forwardedFor) {
        headers['X-Forwarded-For'] = options.forwardedFor;
    }
    Object.assign(headers, options.headers ?? {});
    return new Promise((resolve, reject) => {
        //  a fresh connection each time: each test has its own server on this port
        const req = request({ host: '127.0.0.1', port, method, path, headers, agent: false }, res => {
            let text = '';
            res.on('data', d => (text += d));
            res.on('end', () => {
                const setCookie = res.headers['set-cookie']?.[0];
                resolve({
                    status: res.statusCode ?? 0,
                    location: res.headers.location,
                    cookie: setCookie?.split(';')[0],
                    headers: res.headers,
                    body: text,
                });
            });
        });
        req.on('error', reject);
        req.end(body);
    });
}

async function signedIn(
    identity: Identity = { did: SysopDid, handle: 'sysop.example' },
    home = '/bbs'
): Promise<string> {
    signin.next = identity;
    const reply = await call('GET', '/oauth/callback?code=good&state=x&iss=https://account.example');
    assert.equal(reply.status, 303);
    assert.equal(reply.location, home);
    assert.ok(reply.cookie?.startsWith('hub_session='));
    return reply.cookie as string;
}

before(async () => {
    //  a fixed port, as the site's public address names it
    const probe = (await import('node:net')).createServer();
    await new Promise<void>(r => probe.listen(0, '127.0.0.1', r));
    port = (probe.address() as AddressInfo).port;
    await new Promise<void>(r => probe.close(() => r()));
    origin = `http://127.0.0.1:${port}`;
});

beforeEach(() => start(false));

async function start(
    space: boolean,
    registration: Record<string, unknown> = {},
    at: AtClient | null = null,
    art: AssetLibrary | null = null,
    more: Record<string, unknown> = {},
    extra: (registry: Registry, config: ReturnType<typeof makeConfig>) => Record<string, unknown> = () => ({})
): Promise<void> {
    await stop();
    const config = makeConfig({
        database: ':memory:',
        site: { port, publicUrl: origin },
        space: { enabled: space },
        //  registering at once; approval and account age have their own tests
        registration: { approval: false, minAccountAgeDays: 0, ...registration },
        ...more,
    });
    registry = new Registry(':memory:', { ...config.registration, maxNodesPerPerson: config.nodes.maxPerPerson });
    signin = new FakeSignIn(registry.db, config);
    logs.length = 0;
    server = createSite({
        config,
        registry,
        signin: signin as SignInLike,
        at,
        art,
        log: line => logs.push(line),
        ...extra(registry, config),
    });
    await new Promise<void>(r => server.listen(port, '127.0.0.1', r));
}

after(() => stop());

function stop(): Promise<void> {
    if (!server) {
        return Promise.resolve();
    }
    server.closeAllConnections();
    return new Promise(r => server.close(() => r()));
}

describe('the hub site', () => {
    it('publishes its manifest, for programs and as a page', async () => {
        const m = await call('GET', '/.well-known/cyberspace');
        assert.equal(m.status, 200);
        assert.equal(m.headers['access-control-allow-origin'], '*');
        const manifest = JSON.parse(m.body) as { protocols: Record<string, { version: string }> };
        assert.equal(manifest.protocols.board!.version, '1.4');
        const page = await call('GET', '/protocol');
        assert.equal(page.status, 200);
        assert.ok(page.body.includes('<code>board</code></td><td>1.4</td>'));
        assert.ok(page.body.includes('href="/.well-known/cyberspace"'));
    });

    it('offers sign-in, and sends a handle to its account host', async () => {
        const home = await call('GET', '/signin');
        assert.equal(home.status, 200);
        assert.match(home.body, /Sign in with your Bluesky/);
        assert.match(String(home.headers['content-security-policy']), /frame-ancestors 'none'/);
        assert.equal(home.headers['referrer-policy'], 'same-origin');

        const go = await call('POST', '/signin', { form: { handle: '@Sysop.Example', agree: 'yes' } });
        assert.equal(go.status, 303);
        assert.equal(go.location, 'https://account.example/authorize?for=Sysop.Example');
    });

    it('asks people to confirm their age before signing in', async () => {
        const home = await call('GET', '/signin');
        assert.match(home.body, /name="agree" value="yes" required> I'm 16 or older, and I agree to this hub's <a href="\/terms">/);
        const refused = await call('POST', '/signin', { form: { handle: 'a.example' } });
        assert.equal(refused.status, 400);
        assert.match(refused.body, /tick the box/);
        assert.deepEqual(signin.started, []);
    });

    it('refuses things that are not handles', async () => {
        for (const handle of [
            '',
            'nodots',
            'a b.example',
            'https://evil.example',
            'x'.repeat(300) + '.com',
        ]) {
            assert.equal((await call('POST', '/signin', { form: { handle } })).status, 400, handle);
        }
        assert.deepEqual(signin.started, []);
    });

    it('accepts forms only from its own pages', async () => {
        assert.equal(
            (await call('POST', '/signin', { form: { handle: 'a.example' }, origin: 'https://evil.example' }))
                .status,
            403
        );
        assert.equal(
            (await call('POST', '/signin', { form: { handle: 'a.example' }, origin: null })).status,
            403
        );
        assert.deepEqual(signin.started, []);
    });

    it('limits sign-in attempts per address', async () => {
        for (let i = 0; i < 10; i++) {
            assert.equal(
                (
                    await call('POST', '/signin', {
                        form: { handle: 'a.example', agree: 'yes' },
                        forwardedFor: '203.0.113.9',
                    })
                ).status,
                303
            );
        }
        assert.equal(
            (
                await call('POST', '/signin', {
                    form: { handle: 'a.example', agree: 'yes' },
                    forwardedFor: '203.0.113.9',
                })
            ).status,
            429
        );
        assert.equal(
            (
                await call('POST', '/signin', {
                    form: { handle: 'a.example', agree: 'yes' },
                    forwardedFor: '203.0.113.10',
                })
            ).status,
            303
        );
    });

    it('signs in on a good callback only, with a cookie the page script cannot read', async () => {
        const bad = await call('GET', '/oauth/callback?code=forged');
        assert.equal(bad.status, 400);
        assert.equal(bad.cookie, undefined);

        signin.next = { did: SysopDid, handle: 'sysop.example' };
        const good = await call('GET', '/oauth/callback?code=good');
        const raw = String((good.headers['set-cookie'] as string[])[0]);
        assert.match(raw, /HttpOnly/);
        assert.match(raw, /SameSite=Lax/);
        assert.doesNotMatch(raw, /Secure/); //  plain http on 127.0.0.1 in development
    });

    it('needs a session to see or change BBSes', async () => {
        assert.equal((await call('GET', '/bbs')).location, '/signin');
        assert.equal((await call('POST', '/bbs', { form: { name: 'coolbbs' } })).location, '/signin');
        assert.equal((await call('GET', '/bbs', { cookie: 'hub_session=made-up' })).location, '/signin');
        assert.equal(registry.list().length, 0);
    });

    it('registers a BBS, showing its token and agent config once', async () => {
        const cookie = await signedIn();
        const reply = await call('POST', '/bbs', {
            cookie,
            form: { name: 'CoolBBS', webPort: '9080', wsPort: '9810', rating: 'yes' },
        });
        assert.equal(reply.status, 200);
        const bbs = registry.mustGet('coolbbs');
        assert.equal(bbs.sysopDid, SysopDid);
        assert.equal(bbs.webPort, 9080);
        const token = /metadatas\.token = &quot;(hub_[A-Za-z0-9_-]+)&quot;/.exec(reply.body)?.[1];
        assert.ok(token, 'the token is in the agent config');
        assert.equal(registry.authenticate('coolbbs', token)?.name, 'coolbbs');
        assert.match(reply.body, /localPort = 9810/);
        assert.equal(reply.headers['cache-control'], 'no-store');

        //  and never again
        const list = await call('GET', '/bbs', { cookie });
        assert.match(list.body, /coolbbs/);
        assert.doesNotMatch(list.body, new RegExp(token as string));
    });

    it('registers a MUD, with its one MUD route, and lets its sysop set its entrance', async () => {
        const cookie = await signedIn();
        const reply = await call('POST', '/bbs', {
            cookie,
            form: { name: 'shadow', kind: 'mud', mudPort: '4001', portal: 'Awake', rating: 'yes' },
        });
        assert.equal(reply.status, 200);
        assert.equal(registry.get('shadow'), null, 'no board');
        const mud = registry.system('shadow');
        assert.equal(mud?.kind, 'mud');
        assert.equal(registry.entrance('shadow')?.portal, 'awake');
        assert.match(reply.body, /type = &quot;tcpmux&quot;/);
        assert.match(reply.body, /routeByHTTPUser = &quot;awake&quot;/);
        assert.match(reply.body, /localPort = 4001/);
        assert.doesNotMatch(reply.body, /type = &quot;http&quot;/);

        const list = await call('GET', '/bbs', { cookie });
        assert.match(list.body, /shadow<\/strong>\.[^<]*<span class="dim">\(MUD\)/);
        assert.match(list.body, /shadow's entrance/);
        assert.equal(
            (await call('POST', '/bbs/entrance', { cookie, form: { name: 'shadow', title: 'Seattle, 2064', description: 'Rain.' } })).status,
            303
        );
        assert.deepEqual(
            [registry.entrance('shadow')?.title, registry.entrance('shadow')?.description],
            ['Seattle, 2064', 'Rain.']
        );
        //  New token gives the MUD's agent again
        const rotated = await call('POST', '/bbs/rotate', { cookie, form: { name: 'shadow' } });
        assert.match(rotated.body, /routeByHTTPUser = &quot;awake&quot;/);
        //  someone else's MUD isn't theirs to change
        const other = await signedIn({ did: OtherSysopDid, handle: 'other.example' });
        assert.equal((await call('POST', '/bbs/entrance', { cookie: other, form: { name: 'shadow', title: 'Mine' } })).status, 404);
    });

    it('explains a refused registration', async () => {
        const cookie = await signedIn();
        assert.match(
            (await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'admin' } })).body,
            /reserved/
        );
        assert.match(
            (await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'x', webPort: '8080' } }))
                .body,
            /2 to 32/
        );
        assert.match(
            (await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'ok', webPort: '99999' } }))
                .body,
            /Ports are/
        );
        await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'mine' } });
        const other = await signedIn({ did: OtherSysopDid, handle: 'other.example' });
        assert.match(
            (await call('POST', '/bbs', { cookie: other, form: { rating: 'yes', name: 'mine' } })).body,
            /already registered/
        );
    });

    it('lets a sysop rotate or remove only their own BBSes', async () => {
        const mine = await signedIn();
        await call('POST', '/bbs', { cookie: mine, form: { rating: 'yes', name: 'coolbbs' } });
        const theirs = await signedIn({ did: OtherSysopDid, handle: 'other.example' });

        assert.equal(
            (await call('POST', '/bbs/rotate', { cookie: theirs, form: { name: 'coolbbs' } })).status,
            404
        );
        assert.equal(
            (await call('POST', '/bbs/remove', { cookie: theirs, form: { name: 'coolbbs' } })).status,
            404
        );
        assert.ok(registry.get('coolbbs'));

        const rotated = await call('POST', '/bbs/rotate', { cookie: mine, form: { name: 'coolbbs' } });
        assert.equal(rotated.status, 200);
        assert.match(rotated.body, /old one has stopped working/);

        registry.setState('coolbbs', 'suspended');
        assert.equal(
            (await call('POST', '/bbs/remove', { cookie: mine, form: { name: 'coolbbs' } })).status,
            403
        );
        registry.setState('coolbbs', 'active');
        assert.equal(
            (await call('POST', '/bbs/remove', { cookie: mine, form: { name: 'coolbbs' } })).location,
            '/bbs'
        );
        assert.equal(registry.get('coolbbs'), null);
    });

    it('asks a sysop to confirm the rating, and holds a removed name', async () => {
        const cookie = await signedIn();
        const page = await call('GET', '/register', { cookie });
        assert.match(page.body, /name="rating" value="yes" required> My system is suitable for everyone/);
        const unrated = await call('POST', '/bbs', { cookie, form: { name: 'coolbbs' } });
        assert.equal(unrated.status, 400);
        assert.match(unrated.body, /Confirm your system/);
        assert.equal(registry.get('coolbbs'), null);

        await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'coolbbs' } });
        await call('POST', '/bbs/remove', { cookie, form: { name: 'coolbbs' } });
        const other = await signedIn({ did: OtherSysopDid, handle: 'other.example' });
        assert.match(
            (await call('POST', '/bbs', { cookie: other, form: { rating: 'yes', name: 'coolbbs' } })).body,
            /removed lately/
        );
        registry.release('coolbbs');
        assert.equal(
            (await call('POST', '/bbs', { cookie: other, form: { rating: 'yes', name: 'coolbbs' } })).status,
            200
        );
    });

    it('shows a sysop why their BBS was suspended', async () => {
        const cookie = await signedIn();
        await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'coolbbs' } });
        registry.setState('coolbbs', 'suspended', 'Reports of <spam>');
        const page = await call('GET', '/bbs', { cookie });
        assert.match(page.body, /suspended by the hub: Reports of &lt;spam&gt;/);
    });

    it('stops at the per-sysop limit', async () => {
        const cookie = await signedIn();
        for (const name of ['one', 'two', 'three']) {
            await call('POST', '/bbs', { cookie, form: { rating: 'yes', name } });
        }
        const page = await call('GET', '/register', { cookie });
        assert.match(page.body, /the most this hub allows/);
        assert.doesNotMatch(page.body, /Register a system/);
        assert.doesNotMatch((await call('GET', '/bbs', { cookie })).body, /Register another system/);
    });

    it('escapes what it shows', async () => {
        const cookie = await signedIn({ did: SysopDid, handle: '<script>x</script>.example' });
        const page = await call('GET', '/bbs', { cookie });
        assert.doesNotMatch(page.body, /<script>x/);
        assert.match(page.body, /&lt;script&gt;/);
    });

    it('signs out', async () => {
        const cookie = await signedIn();
        const out = await call('POST', '/signout', { cookie });
        assert.equal(out.location, '/');
        assert.match(String((out.headers['set-cookie'] as string[])[0]), /Max-Age=0/);
        assert.equal((await call('GET', '/bbs', { cookie })).location, '/signin');
    });
});

describe('sign-in sessions', () => {
    it('keep only a hash, and expire', () => {
        let clock = Date.UTC(2026, 10, 9);
        const db = new DatabaseSync(':memory:');
        new Registry(':memory:', makeConfig().registration).db.close();
        const reg = new Registry(':memory:', makeConfig().registration);
        const s = new SignIn(reg.db, makeConfig(), () => clock);
        const token = s.createSession({ did: SysopDid, handle: 'a.example' });
        assert.equal(s.session(token)?.did, SysopDid);
        assert.ok(!JSON.stringify(reg.db.prepare('SELECT * FROM web_session').all()).includes(token));
        clock += 8 * 24 * 60 * 60 * 1000;
        assert.equal(s.session(token), null);
        db.close();
    });

    it('use a loopback AT client in development', () => {
        const meta = clientMetadata(makeConfig({ site: { port: 7210, publicUrl: 'http://127.0.0.1:7210' } }));
        assert.equal(meta.scope, 'atproto');
        assert.deepEqual(meta.redirect_uris, ['http://127.0.0.1:7210/oauth/callback']);
        assert.match(meta.client_id, /^http:\/\/localhost\?redirect_uri=http%3A%2F%2F127\.0\.0\.1%3A7210/);
    });

    it('use a public AT client on an https:// address, served by the site', () => {
        const meta = clientMetadata(
            makeConfig({ domain: 'hub.example', site: { publicUrl: 'https://hub.example/' } })
        );
        assert.equal(meta.client_id, 'https://hub.example/oauth/client-metadata.json');
        assert.deepEqual(meta.redirect_uris, ['https://hub.example/oauth/callback']);
        assert.equal(meta.scope, 'atproto');
        assert.equal(meta.application_type, 'web');
        assert.equal(meta.token_endpoint_auth_method, 'private_key_jwt');
        assert.equal((meta as { jwks_uri?: string }).jwks_uri, 'https://hub.example/oauth/jwks.json');
        assert.equal((meta as { client_name?: string }).client_name, 'hub.example');
    });

    it('make the public signing key once, keep it private, and serve only its public half', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'hub-key-'));
        const keyPath = join(dir, 'data', 'oauth_signing_key.json');
        const config = makeConfig({
            domain: 'hub.example',
            database: ':memory:',
            site: { publicUrl: 'https://hub.example', signingKey: keyPath },
        });
        const reg = new Registry(':memory:', config.registration);
        try {
            const first = await new SignIn(reg.db, config).publicDocuments();
            assert.ok(first);
            if ('win32' !== process.platform) {
                assert.equal(statSync(keyPath).mode & 0o777, 0o600);
            }
            const saved = JSON.parse(readFileSync(keyPath, 'utf8')) as { d?: string; kid?: string };
            assert.ok(saved.d, 'the file holds the private key');
            const keys = (first.jwks as { keys: { kid?: string; d?: string }[] }).keys;
            assert.equal(keys.length, 1);
            assert.equal(keys[0]?.d, undefined, 'never the private part');
            assert.equal(keys[0]?.kid, saved.kid);
            const clientId = 'https://hub.example' + ClientMetadataPath;
            assert.equal((first.metadata as { client_id: string }).client_id, clientId);

            //  the next start uses the same key
            const again = await new SignIn(reg.db, config).publicDocuments();
            assert.equal((again?.jwks as { keys: { kid?: string }[] }).keys[0]?.kid, saved.kid);

            //  and the site serves both documents
            const site = createSite({ config, registry: reg, signin: new SignIn(reg.db, config) });
            await new Promise<void>(r => site.listen(0, '127.0.0.1', r));
            const at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
            try {
                const metaReply = await fetch(at + ClientMetadataPath);
                assert.equal(metaReply.status, 200);
                assert.equal(((await metaReply.json()) as { client_id: string }).client_id, clientId);
                const jwksReply = await fetch(at + JwksPath);
                assert.equal(jwksReply.status, 200);
                const served = (await jwksReply.json()) as { keys: { kid?: string; d?: string }[] };
                assert.equal(served.keys[0]?.kid, saved.kid);
                assert.equal(served.keys[0]?.d, undefined);
            } finally {
                site.closeAllConnections();
                await new Promise(r => site.close(r));
            }
        } finally {
            reg.close();
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('serve no client documents for a loopback client', async () => {
        assert.equal((await call('GET', ClientMetadataPath)).status, 404);
        assert.equal((await call('GET', JwksPath)).status, 404);
        assert.equal((await call('GET', HubAccountMetadataPath)).status, 404);
        assert.equal((await call('GET', HubAccountWebCallbackPath + '?code=good')).status, 404);
    });

    it("serve the hub account's own public client, with sign-in's key, and finish connecting it there", async () => {
        const dir = mkdtempSync(join(tmpdir(), 'hub-key-'));
        const keyPath = join(dir, 'data', 'oauth_signing_key.json');
        const config = makeConfig({
            domain: 'hub.example',
            database: ':memory:',
            site: { publicUrl: 'https://hub.example', signingKey: keyPath },
        });
        const reg = new Registry(':memory:', config.registration);
        const HubDid = 'did:plc:hubhubhubhubhubhubhubhubh';
        //  the real client for its documents; the AT step stood in for
        const account = new HubAccount(reg.db, config);
        const hubAccount = {
            publicMetadata: () => account.publicMetadata(),
            async finish(params: URLSearchParams) {
                if ('good' !== params.get('code')) {
                    throw new Error('bad code');
                }
                return { did: HubDid, handle: 'hubaccount.example', connectedAt: '2026-11-24T00:00:00.000Z' };
            },
        };
        const site = createSite({ config, registry: reg, signin: new SignIn(reg.db, config), hubAccount });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', r));
        const at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
        try {
            const reply = await fetch(at + HubAccountMetadataPath);
            assert.equal(reply.status, 200);
            const meta = (await reply.json()) as Record<string, unknown>;
            assert.equal(meta.client_id, 'https://hub.example' + HubAccountMetadataPath);
            assert.deepEqual(meta.redirect_uris, ['https://hub.example' + HubAccountWebCallbackPath]);
            assert.equal(meta.scope, 'atproto include:nexus.cyberspace.authHub');
            assert.equal(meta.token_endpoint_auth_method, 'private_key_jwt');
            assert.equal(meta.jwks_uri, 'https://hub.example' + JwksPath);

            //  one key for both clients: the one sign-in serves
            const saved = JSON.parse(readFileSync(keyPath, 'utf8')) as { kid?: string };
            const jwks = (await (await fetch(at + JwksPath)).json()) as { keys: { kid?: string }[] };
            assert.equal(jwks.keys.length, 1);
            assert.equal(jwks.keys[0]?.kid, saved.kid);

            const bad = await fetch(at + HubAccountWebCallbackPath + '?code=bad');
            assert.equal(bad.status, 400);
            const good = await fetch(at + HubAccountWebCallbackPath + '?code=good');
            assert.equal(good.status, 200);
            assert.match(await good.text(), new RegExp(HubDid));
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
            reg.close();
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('profiles, with the common space on', () => {
    beforeEach(() => start(true));

    it("aren't made, and have no page, while the space is off", async () => {
        await start(false);
        await signedIn();
        assert.equal((await call('GET', '/me', { cookie: await signedIn() })).status, 404);
        assert.equal(new Profiles(registry.db).get(SysopDid), null);
        assert.throws(() => makeConfig({ space: { enabled: 'yes' } }), /space\.enabled/);
    });

    it('keep their controls: the page, the map’s copy, saving, a bad save and a reset', async () => {
        assert.equal((await call('GET', '/me/controls.json')).status, 401);
        const cookie = await signedIn({ did: OtherSysopDid, handle: 'someone.example' }, '/me');
        const page = await call('GET', '/me/controls', { cookie });
        assert.equal(page.status, 200);
        assert.match(page.body, /src="\/me\/controls\.js"/);
        //  and its policy lets that script run, and read the controls
        assert.match(String(page.headers['content-security-policy']), /script-src 'self'/);
        assert.match(String(page.headers['content-security-policy']), /connect-src 'self'/);
        assert.equal((await call('GET', '/me/controls.js')).status, 200);
        const read = async () => JSON.parse((await call('GET', '/me/controls.json', { cookie })).body) as { keys: Record<string, string[]>; preset: string };
        assert.deepEqual((await read()).keys.jump, ['Space']);
        const saved = await call('POST', '/me/controls', {
            cookie,
            form: { controls: JSON.stringify({ keys: { jump: ['KeyJ'] }, pads: {}, preset: 'flight', dead: 0.1 }) },
        });
        assert.equal(saved.status, 200);
        assert.match(saved.body, /Saved/);
        const runs = (r: { headers: Record<string, unknown> }) => assert.match(String(r.headers['content-security-policy']), /script-src 'self'/);
        runs(saved);
        assert.deepEqual((await read()).keys.jump, ['KeyJ']);
        const bad = await call('POST', '/me/controls', { cookie, form: { controls: '{"keys":{"jump":["no way"]}}' } });
        assert.equal(bad.status, 400);
        assert.match(bad.body, /jump takes up to 4 keys/);
        runs(bad);
        const reset = await call('POST', '/me/controls', { cookie, form: { reset: 'yes' } });
        assert.equal(reset.status, 200);
        //  the page after a save or a reset still runs its script
        runs(reset);
        assert.equal((await read()).preset, 'controller');
        assert.match((await call('GET', '/me', { cookie })).body, /href="\/me\/controls"/);
    });

    it('are made at the first sign-in, with presence off', async () => {
        const cookie = await signedIn({ did: OtherSysopDid, handle: 'someone.example' }, '/me');
        const profile = new Profiles(registry.db).get(OtherSysopDid);
        assert.equal(profile?.handle, 'someone.example');
        assert.equal(profile?.presence, false);

        const me = await call('GET', '/me', { cookie });
        assert.equal(me.status, 200);
        assert.match(me.body, /@someone\.example/);
        assert.match(me.body, /<strong>Off:<\/strong>/);
        //  the hub's pages, in the header: Register, not Your BBSes, until they have one
        assert.match(me.body, /<nav class="hub-nav"[^>]*>.*<a href="\/register">Register<\/a>/);
        assert.doesNotMatch(me.body, /Your systems<\/a>/);
        assert.match(me.body, /<a href="\/me" aria-current="page">Your profile<\/a>/);
        assert.equal((await call('GET', '/signin', { cookie })).location, '/me');
    });

    it('turn presence on and off', async () => {
        const cookie = await signedIn(undefined, '/me');
        const on = await call('POST', '/me/presence', { cookie, form: { presence: 'on' } });
        assert.equal(on.location, '/me');
        assert.equal(new Profiles(registry.db).get(SysopDid)?.presence, true);
        assert.match((await call('GET', '/me', { cookie })).body, /<strong>On:<\/strong>/);

        await call('POST', '/me/presence', { cookie, form: { presence: 'off' } });
        assert.equal(new Profiles(registry.db).get(SysopDid)?.presence, false);

        assert.equal(
            (await call('POST', '/me/presence', { cookie, form: { presence: 'maybe' } })).status,
            400
        );
        assert.equal(
            (
                await call('POST', '/me/presence', {
                    cookie,
                    form: { presence: 'on' },
                    origin: 'https://evil.example',
                })
            ).status,
            403
        );
        assert.equal(new Profiles(registry.db).get(SysopDid)?.presence, false);
    });

    it('turn their picture on the map off and on', async () => {
        const cookie = await signedIn(undefined, '/me');
        assert.equal(new Profiles(registry.db).get(SysopDid)?.picture, true, 'on unless turned off');
        assert.equal((await call('POST', '/me/picture', { cookie, form: { picture: 'off' } })).location, '/me');
        assert.equal(new Profiles(registry.db).get(SysopDid)?.picture, false);
        await call('POST', '/me/picture', { cookie, form: { picture: 'on' } });
        assert.equal(new Profiles(registry.db).get(SysopDid)?.picture, true);
        assert.equal((await call('POST', '/me/picture', { cookie, form: { picture: 'maybe' } })).status, 400);
        assert.equal((await call('GET', '/pictures/' + 'ab'.repeat(32))).status, 404, 'none kept here');
    });

    it('need a session', async () => {
        assert.equal((await call('GET', '/me')).location, '/signin');
        assert.equal((await call('POST', '/me/presence', { form: { presence: 'on' } })).location, '/signin');
    });

    it('keep their setting when signing in again, with the latest handle', async () => {
        const cookie = await signedIn(undefined, '/me');
        await call('POST', '/me/presence', { cookie, form: { presence: 'on' } });
        await signedIn({ did: SysopDid, handle: 'renamed.example' }, '/me');
        const profile = new Profiles(registry.db).get(SysopDid);
        assert.equal(profile?.handle, 'renamed.example');
        assert.equal(profile?.presence, true);
    });

    it('can be removed, which signs the person out everywhere', async () => {
        const first = await signedIn(undefined, '/me');
        const second = await signedIn(undefined, '/me');
        const other = await signedIn({ did: OtherSysopDid, handle: 'other.example' }, '/me');
        const gone = await call('POST', '/me/forget', { cookie: first });
        assert.equal(gone.location, '/');
        assert.match(String((gone.headers['set-cookie'] as string[])[0]), /Max-Age=0/);
        assert.equal(new Profiles(registry.db).get(SysopDid), null);
        assert.equal((await call('GET', '/me', { cookie: second })).location, '/signin');
        assert.equal((await call('GET', '/me', { cookie: other })).status, 200);
    });

    it('are invited from the directory, and escaped', async () => {
        assert.match((await call('GET', '/')).body, /Sign in<\/a> to take part in the common space/);
        const cookie = await signedIn({ did: SysopDid, handle: '<b>x</b>.example' }, '/me');
        const me = await call('GET', '/me', { cookie });
        assert.doesNotMatch(me.body, /<b>x/);
        assert.match((await call('GET', '/', { cookie })).body, /href="\/me"/);
    });
});

describe('presence on the site', () => {
    beforeEach(() => start(true));

    const Alice = 'did:plc:alicealicealicealicealic';
    const since = '2026-01-01T00:00:00.000Z';

    function postReport(
        body: unknown,
        token: string | null,
        extra: Record<string, string> = {},
        at = '/xrpc/nexus.cyberspace.board.reportPresence',
        method = 'POST'
    ): Promise<Reply> {
        const text = JSON.stringify(body);
        return new Promise((resolve, reject) => {
            const headers: Record<string, string> = {
                'Content-Type': 'application/json',
                'Content-Length': String(Buffer.byteLength(text)),
                'Cyberspace-Protocol': 'board=1.0',
                ...extra,
            };
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }
            const req = request(
                { host: '127.0.0.1', port, method, path: at, headers, agent: false },
                res => {
                    let out = '';
                    res.on('data', d => (out += d));
                    res.on('end', () =>
                        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: out })
                    );
                }
            );
            req.on('error', reject);
            req.end(text);
        });
    }

    function aliceOn(bbs = 'coolbbs') {
        return { bbs, members: [{ did: Alice, name: 'alice', memberSince: since, online: true }] };
    }

    it('takes reports only with the BBS own token, from no web page', async () => {
        const { token } = registry.add('coolbbs', SysopDid, null, {});
        const other = registry.add('otherbbs', OtherSysopDid, null, {});
        registry.proxyOpened('coolbbs', 'coolbbs.web', null);

        assert.equal((await postReport(aliceOn(), null)).status, 401);
        assert.equal((await postReport(aliceOn(), other.token)).status, 401);
        assert.equal((await postReport(aliceOn('nosuch'), token)).status, 401);
        assert.equal(new Profiles(registry.db).get(Alice), null);

        const ok = await postReport(aliceOn(), token);
        assert.equal(ok.status, 200);
        assert.deepEqual(JSON.parse(ok.body), { ok: true, members: 1, active: [] });
        checkInput('nexus.cyberspace.board.reportPresence', aliceOn());
        checkOutput('nexus.cyberspace.board.reportPresence', JSON.parse(ok.body));

        //  a member that's wrong is refused alone, and said so
        const one = await postReport({ bbs: 'coolbbs', members: [{ did: 'nope' }] }, token);
        assert.equal(one.status, 200);
        assert.equal(JSON.parse(one.body).members, 0);
        assert.equal(JSON.parse(one.body).refused[0].member, 'nope');
        checkOutput('nexus.cyberspace.board.reportPresence', JSON.parse(one.body));
        //  what isn't a report is refused whole
        assert.equal((await postReport({ bbs: 'coolbbs', members: 'x' }, token)).status, 400);
        registry.setState('coolbbs', 'suspended');
        assert.equal((await postReport(aliceOn(), token)).status, 401);

        //  a resource node's token is for its tunnel, not a board's reports
        const node = registry.add('anasnode', SysopDid, null, {}, 'node');
        assert.equal((await postReport(aliceOn('anasnode'), node.token)).status, 401);
    });

    it('answers with the board protocol it speaks, and remembers what each board spoke', async () => {
        const { token } = registry.add('coolbbs', SysopDid, null, {});
        //  naming none is refused (step 5), saying how to name one
        const plain = await postReport(aliceOn(), token, { 'Cyberspace-Protocol': '' });
        assert.equal(plain.status, 400);
        assert.equal(JSON.parse(plain.body).error, 'UnsupportedProtocol');
        assert.ok(JSON.parse(plain.body).message.includes('such as board=1.4'));
        //  and the old paths answer no more
        const old = await postReport(aliceOn(), token, {}, '/api/bbs/presence');
        assert.equal(old.status, 404);
        assert.ok(JSON.parse(old.body).error.includes('XRPC name'));
        const named = await postReport(aliceOn(), token, { 'Cyberspace-Protocol': 'board=1.4' });
        assert.equal(named.status, 200);
        assert.equal(named.headers['cyberspace-protocol'], 'board=1.4');
        assert.equal(registry.protocolsSpoken()[0]!.version, '1.4');
        //  a version the hub doesn't speak is refused before anything else
        const nine = await postReport(aliceOn(), token, { 'Cyberspace-Protocol': 'board=9.0' });
        assert.equal(nine.status, 400);
        const why = JSON.parse(nine.body) as { error: string; message: string; manifest: string };
        assert.equal(why.error, 'UnsupportedProtocol');
        assert.ok(why.message.includes('speaks board 1.x; the call offered 9.0'), why.message);
        assert.ok(why.manifest.endsWith('/.well-known/cyberspace'), why.manifest);
        //  one of several it speaks will do
        assert.equal((await postReport(aliceOn(), token, { 'Cyberspace-Protocol': 'board=9.0, board=1.0' })).status, 200);
    });

    it('takes the board calls by their XRPC names too, with errors in AT shape', async () => {
        const { token } = registry.add('coolbbs', SysopDid, null, {});
        const Xrpc = '/xrpc/nexus.cyberspace.board.reportPresence';
        const ok = await postReport(aliceOn(), token, { 'Cyberspace-Protocol': 'board=1.0' }, Xrpc);
        assert.equal(ok.status, 200);
        checkOutput('nexus.cyberspace.board.reportPresence', JSON.parse(ok.body));
        assert.equal(ok.headers['cyberspace-protocol'], 'board=1.4');
        const wrong = await postReport(aliceOn(), 'wrong', {}, Xrpc);
        assert.equal(wrong.status, 401);
        assert.deepEqual(JSON.parse(wrong.body), { error: 'AuthenticationRequired', message: 'Not a BBS on this hub, or the wrong token.' });
        const none = await postReport({}, token, {}, '/xrpc/nexus.cyberspace.board.noSuchCall');
        assert.equal(none.status, 501);
        assert.equal(JSON.parse(none.body).error, 'MethodNotImplemented');
        assert.equal((await postReport(aliceOn(), token, {}, Xrpc, 'PUT')).status, 405);
        const nine = await postReport(aliceOn(), token, { 'Cyberspace-Protocol': 'board=9.0' }, Xrpc);
        assert.equal(JSON.parse(nine.body).error, 'UnsupportedProtocol');
    });

    it('limits how often a BBS reports', async () => {
        const { token } = registry.add('coolbbs', SysopDid, null, {});
        for (let i = 0; i < 30; i++) {
            assert.equal((await postReport(aliceOn(), token)).status, 200);
        }
        assert.equal((await postReport(aliceOn(), token)).status, 429);
    });

    it('lets members of a BBS see who is around, and confirm or deny it', async () => {
        const { token } = registry.add('coolbbs', SysopDid, null, {});
        registry.proxyOpened('coolbbs', 'coolbbs.web', null);
        const cookie = await signedIn({ did: Alice, handle: 'alice.example' }, '/me');

        assert.match((await call('GET', '/space', { cookie })).body, /for members of its systems/);
        assert.match((await call('GET', '/me', { cookie })).body, /No system on this hub has said/);

        await postReport(aliceOn(), token);
        const me = await call('GET', '/me', { cookie });
        assert.match(me.body, /shown as "alice via coolbbs"/);
        //  her own profile's presence is off, so she isn't shown yet
        assert.match((await call('GET', '/space', { cookie })).body, /Nobody is around/);

        await call('POST', '/me/presence', { cookie, form: { presence: 'on' } });
        assert.match((await call('GET', '/space', { cookie })).body, /alice via coolbbs/);

        const yes = await call('POST', '/me/bbs', { cookie, form: { bbs: 'coolbbs', answer: 'confirmed' } });
        assert.equal(yes.location, '/me');
        assert.match((await call('GET', '/space', { cookie })).body, /@alice\.example/);

        await call('POST', '/me/bbs', { cookie, form: { bbs: 'coolbbs', answer: 'denied' } });
        assert.match((await call('GET', '/space', { cookie })).body, /for members of its systems/);

        //  only about a BBS that has said something about her
        registry.add('otherbbs', OtherSysopDid, null, {});
        assert.equal(
            (await call('POST', '/me/bbs', { cookie, form: { bbs: 'otherbbs', answer: 'confirmed' } }))
                .status,
            400
        );
    });

    describe("members' portraits (build_members_assets.md)", () => {
        let dir: string;
        let memberAssets: MemberAssets;
        const files = new Map<string, Buffer>();
        const face = (() => {
            const b = Buffer.alloc(40);
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
            b.writeUInt32BE(13, 8);
            b.write('IHDR', 12, 'latin1');
            b.writeUInt32BE(48, 16);
            b.writeUInt32BE(48, 20);
            return b;
        })();
        const faceSha = createHash('sha256').update(face).digest('hex');
        const withPortrait = (bbs = 'coolbbs', extra: Record<string, unknown> = {}) => ({
            bbs,
            members: [
                {
                    did: Alice,
                    name: 'alice',
                    memberSince: since,
                    online: true,
                    assets: [
                        {
                            slot: 'portrait',
                            description: { short: 'a face' },
                            versions: [{ form: 'image', sha256: faceSha, size: face.length, mediaType: 'image/png' }],
                            ...extra,
                        },
                    ],
                },
            ],
        });

        beforeEach(async () => {
            dir = mkdtempSync(join(tmpdir(), 'hub-site-members-'));
            files.set(faceSha, face);
            await start(true, {}, null, null, { assets: { boardArt: ['coolbbs'], members: { enabled: true } } }, (r, config) => {
                memberAssets = new MemberAssets(
                    { config, db: r.db, list: () => r.list(), fetch: async (_b, hash) => files.get(hash) ?? Buffer.alloc(0) },
                    join(dir, 'member-assets')
                );
                return { memberAssets };
            });
        });

        it('takes a claim with the report, and says which it refused', async () => {
            const { token } = registry.add('coolbbs', SysopDid, null, {});
            registry.proxyOpened('coolbbs', 'coolbbs.web', null);
            const ok = await postReport(withPortrait(), token);
            assert.equal(ok.status, 200);
            assert.equal(JSON.parse(ok.body).refused, undefined);
            const bad = await postReport(withPortrait('coolbbs', { available: 'sometimes' }), token);
            assert.equal(bad.status, 200, 'the members are taken all the same');
            assert.deepEqual(JSON.parse(bad.body).refused.map((r: { member: string }) => r.member), [Alice]);

            //  from a board the hub doesn't take art from
            const other = registry.add('otherbbs', OtherSysopDid, null, {});
            const no = await postReport(withPortrait('otherbbs'), other.token);
            assert.equal(JSON.parse(no.body).refused[0].member, '*');
        });

        it("is used for someone's own account only once they choose it on /me", async () => {
            const { token } = registry.add('coolbbs', SysopDid, null, {});
            registry.proxyOpened('coolbbs', 'coolbbs.web', null);
            const cookie = await signedIn({ did: Alice, handle: 'alice.example' }, '/me');
            await postReport(withPortrait(), token);
            await memberAssets.refresh();

            //  not confirmed yet: listed, not offered to use
            let me = (await call('GET', '/me', { cookie })).body;
            assert.match(me, /Portraits your systems offer/);
            assert.match(me, /Confirm coolbbs below to use it/);
            assert.equal(
                (await call('POST', '/me/picture', { cookie, form: { picture: 'board:coolbbs' } })).status,
                400
            );

            await call('POST', '/me/bbs', { cookie, form: { bbs: 'coolbbs', answer: 'confirmed' } });
            me = (await call('GET', '/me', { cookie })).body;
            assert.match(me, /Use this portrait/);
            const chose = await call('POST', '/me/picture', { cookie, form: { picture: 'board:coolbbs' } });
            assert.equal(chose.location, '/me');
            const profile = new Profiles(registry.db).get(Alice);
            assert.equal(profile?.portraitFrom, 'coolbbs');
            assert.equal(profile?.picture, false);
            assert.match((await call('GET', '/me', { cookie })).body, /coolbbs's portrait:/);

            //  served by the hub, as the map draws it
            const got = await call('GET', `/pictures/${faceSha}`);
            assert.equal(got.status, 200);
            assert.equal(got.headers['content-type'], 'image/png');

            //  back to a dot
            await call('POST', '/me/picture', { cookie, form: { picture: 'off' } });
            assert.equal(new Profiles(registry.db).get(Alice)?.portraitFrom, null);
            //  a board that offers nothing
            assert.equal(
                (await call('POST', '/me/picture', { cookie, form: { picture: 'board:otherbbs' } })).status,
                400
            );
        });

        afterEach(() => rmSync(dir, { recursive: true, force: true }));
    });

    it('has no report endpoint while the space is off', async () => {
        await start(false);
        const { token } = registry.add('coolbbs', SysopDid, null, {});
        assert.equal((await postReport(aliceOn(), token)).status, 404);
        assert.equal((await call('GET', '/space')).status, 404);
    });
});

describe('registering with approval and an account age (H9)', () => {
    //  accounts made on these dates, as the PLC directory would say
    const made: Record<string, string | null> = {
        [SysopDid]: '2025-01-01T00:00:00.000Z',
        [OtherSysopDid]: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    };
    const at = {
        async accountCreated(did: string) {
            if (!(did in made)) {
                throw new Error('PLC directory unreachable');
            }
            return made[did] ?? null;
        },
    } as unknown as AtClient;

    it('sends an application to the admin, which the sysop sees, and approving it lets them in', async () => {
        await start(false, { approval: true, minAccountAgeDays: 30 }, at);
        const cookie = await signedIn();
        const form = await call('GET', '/register', { cookie });
        assert.match(form.body, /Apply to register a system/);
        assert.match(form.body, /at least 30 days old/);
        const sent = await call('POST', '/bbs', {
            cookie,
            form: { rating: 'yes', name: 'coolbbs', note: 'Retro games' },
        });
        assert.equal(sent.status, 303);
        assert.equal(registry.get('coolbbs'), null);
        assert.equal(registry.application('coolbbs')?.note, 'Retro games');
        const waiting = await call('GET', '/bbs', { cookie });
        assert.match(waiting.body, /coolbbs<\/strong>[^<]*<\/td><td>waiting for the hub's admin/);
        assert.match(waiting.body, /<a href="\/bbs" aria-current="page">Your systems<\/a>/, 'in the header once there is one');
        assert.match(waiting.body, /The answer appears here: the hub sends no email/);

        registry.approve('coolbbs');
        const approved = await call('GET', '/bbs', { cookie });
        assert.doesNotMatch(approved.body, /the hub sends no email/, 'nothing is waiting now');
        assert.match(approved.body, /press <strong>New token<\/strong> to get its agent config/);
        const token = await call('POST', '/bbs/rotate', { cookie, form: { name: 'coolbbs' } });
        assert.match(token.body, /metadatas\.token = /);
    });

    it('shows why an application was turned down, and lets a sysop withdraw one', async () => {
        await start(false, { approval: true, minAccountAgeDays: 0 }, at);
        const cookie = await signedIn();
        await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'coolbbs' } });
        registry.reject('coolbbs', 'Not a BBS');
        assert.match((await call('GET', '/bbs', { cookie })).body, /not approved: Not a BBS/);
        await call('POST', '/bbs', { cookie, form: { rating: 'yes', name: 'other' } });
        assert.equal(
            (await call('POST', '/bbs/withdraw', { cookie, form: { name: 'other' } })).location,
            '/bbs'
        );
        assert.equal(registry.application('other'), null);
    });

    it('turns away accounts that are too new, or whose age it cannot check', async () => {
        await start(false, { approval: false, minAccountAgeDays: 30 }, at);
        const young = await signedIn({ did: OtherSysopDid, handle: 'other.example' });
        const refused = await call('POST', '/bbs', { cookie: young, form: { rating: 'yes', name: 'young' } });
        assert.equal(refused.status, 403);
        assert.match(refused.body, /at least 30 days old\. Yours will be on \d{4}-\d\d-\d\d/);

        const old = await signedIn();
        assert.equal(
            (await call('POST', '/bbs', { cookie: old, form: { rating: 'yes', name: 'old' } })).status,
            200
        );

        delete made[SysopDid];
        const unknown = await call('POST', '/bbs', { cookie: old, form: { rating: 'yes', name: 'again' } });
        assert.equal(unknown.status, 403);
        assert.match(unknown.body, /couldn&#39;t check how old|couldn't check how old/);
        made[SysopDid] = '2025-01-01T00:00:00.000Z';
    });
});

describe('the art the hub offers (assets, a first slice)', () => {
    function library(): AssetLibrary {
        const dir = mkdtempSync(join(tmpdir(), 'hub-art-'));
        try {
            writeFileSync(join(dir, 'skull.ans'), Buffer.from('\x1b[1;32m\xdb\xdb SKULL', 'latin1'));
            bake(
                [join(dir, 'skull.ans')],
                join(dir, 'lib'),
                {
                    font: testFont(dir),
                    mci: false,
                    licence: { id: 'custom', text: 'Ask the artist' },
                    rating: 'general',
                    themes: [],
                    author: 'Ana',
                    group: 'ACiD',
                    note: '',
                },
                { name: 'Test art', description: 'Art for tests.' }
            );
            return AssetLibrary.load(join(dir, 'lib'));
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }

    it('shows a gallery and its list to anyone, with credit and licence', async () => {
        const art = library();
        await start(false, {}, null, art);
        const page = await call('GET', '/art');
        assert.equal(page.status, 200);
        assert.match(page.body, /<h3>skull<\/h3>/);
        assert.match(page.body, /By Ana of ACiD/);
        assert.match(page.body, /Licence: Ask the artist/);
        assert.match(page.body, /<img src="\/assets\/[0-9a-f]{64}"/);
        const list = JSON.parse((await call('GET', '/art.json')).body);
        assert.equal(list.items.length, 1);
        assert.equal(list.items[0].credit, 'Ana of ACiD');
        assert.equal(list.items[0].id, art.items[0]!.id);
    });

    it('serves its files by hash, kept for good and never run as a page', async () => {
        const art = library();
        await start(false, {}, null, art);
        const item = art.items[0]!;
        const png = await call('GET', item.thumb.url);
        assert.equal(png.status, 200);
        assert.equal(png.headers['content-type'], 'image/png');
        assert.equal(png.headers['cache-control'], 'public, max-age=31536000, immutable');
        assert.equal(png.headers['content-security-policy'], "default-src 'none'; sandbox");
        assert.equal(png.headers['x-content-type-options'], 'nosniff');
        assert.equal(png.headers['cross-origin-resource-policy'], 'same-site');
        assert.equal((await call('GET', item.ansi)).headers['content-type'], 'text/x-ansi');
        assert.equal((await call('GET', `/assets/${'0'.repeat(64)}`)).status, 404);
        assert.equal((await call('GET', '/assets/../library.json')).status, 404);
    });

    it('serves the VGA font for art drawn as characters', async () => {
        await start(false, {}, null, library());
        const font = await call('GET', '/fonts/vga-8x16.woff');
        assert.equal(font.status, 200);
        assert.equal(font.headers['content-type'], 'font/woff');
        assert.ok(font.body.startsWith('wOFF'));
    });

    it('has none of it when the hub offers no art', async () => {
        await start(false);
        assert.equal((await call('GET', '/art')).status, 404);
        assert.equal((await call('GET', '/art.json')).status, 404);
    });
});

describe("views others made (H42 step 2)", () => {
    const zipOf = (f: Record<string, string>) => zip(Object.entries(f).map(([name, data]) => ({ name, data })));
    const view = (more: Record<string, unknown> = {}) => ({
        'view.json': JSON.stringify({ name: 'Probe', words: 'A test.', version: '1', view: ['1.0'], runtime: ['canvas2d'], acts: ['move'], ...more }),
        'index.html': '<!doctype html><script type="module" src="v.js"></script>',
        'v.js': 'export {};',
    });

    it("lists the hub's own views to someone signed in, and serves each one's files by hash under its own policy", async () => {
        const views = new ViewPackages();
        const own = views.tryZip('did:plc:nobody', zipOf(view()));
        assert.ok('hash' in own);
        await start(false, {}, null, null, {}, () => ({ views }));
        assert.equal((await call('GET', '/views.json')).status, 401);
        const page = await call('GET', `/view/${own.hash}/`);
        assert.equal(page.status, 200);
        assert.match(page.body, /<script type="module" src="v.js">/);
        const csp = String(page.headers['content-security-policy']);
        assert.match(csp, /sandbox allow-scripts allow-pointer-lock/);
        assert.ok(csp.includes(`connect-src ${origin}/view/${own.hash}/`));
        assert.ok(csp.includes(`frame-ancestors ${origin}`));
        assert.equal(page.headers['access-control-allow-origin'], '*');
        assert.equal((await call('GET', `/view/${own.hash}/v.js`)).headers['content-type'], 'text/javascript; charset=utf-8');
        assert.equal((await call('GET', `/view/${own.hash}/missing.js`)).status, 404);
        assert.equal((await call('GET', `/view/${'0'.repeat(64)}/`)).status, 404);
        assert.equal((await call('GET', `/view/${own.hash}/..%2Fview.json`)).status, 404);
    });

    it("takes a view to try from someone's device, from the hub's own pages, listing it for them alone", async () => {
        await start(false);
        const ana = await signedIn();
        const zipped = { body: zipOf(view()), type: 'application/zip' };
        assert.equal((await call('POST', '/view/try', { raw: zipped })).status, 401);
        assert.equal((await call('POST', '/view/try', { raw: zipped, cookie: ana, origin: 'https://elsewhere.example' })).status, 403);
        const bad = await call('POST', '/view/try', { raw: { body: zipOf({ 'index.html': 'x' }), type: 'application/zip' }, cookie: ana });
        assert.equal(bad.status, 400);
        assert.match(JSON.parse(bad.body).error, /no view.json/);
        const tried = await call('POST', '/view/try', { raw: zipped, cookie: ana });
        assert.equal(tried.status, 200);
        const listing = JSON.parse(tried.body);
        assert.equal(listing.name, 'Probe');
        assert.deepEqual(listing.acts, ['move']);
        assert.equal(listing.source, 'tried');
        assert.equal(listing.url, `/view/${listing.hash}/`);
        const mine = JSON.parse((await call('GET', '/views.json', { cookie: ana })).body);
        assert.equal(mine.protocol, '1.0');
        assert.ok(mine.views.some((v: { hash: string }) => v.hash === listing.hash));
        const other = await signedIn({ did: OtherSysopDid, handle: 'other.example' });
        assert.ok(!JSON.parse((await call('GET', '/views.json', { cookie: other })).body).views.some((v: { hash: string }) => v.hash === listing.hash));
    });


});

describe('page themes (how a person sees the hub)', () => {
    it("the hub's own views can all be read", () => {
        for (const view of PageThemes) {
            assert.deepEqual(pageThemeProblems(view), [], view.id);
        }
        assert.match(
            pageThemeProblems({ ...PageThemes[1]!, colours: { ...PageThemes[1]!.colours!, dim: '#222222' } }).join(),
            /dim on the background has a contrast of 1\.\d, under 4\.5/
        );
    });

    it('sets a page theme for every page, from a menu that works without scripts', async () => {
        await start(false);
        const home = await call('GET', '/');
        assert.doesNotMatch(home.body, /<form class="inline view-pick"/, 'chosen on the profile, not in every header');
        assert.match(home.body, /<html lang="en" data-view="hub" data-art="pictures">/);
        const chose = await call('POST', '/theme', { form: { view: 'pink', back: '/terms' } });
        assert.equal(chose.status, 303);
        assert.equal(chose.location, '/terms');
        assert.match(chose.headers['set-cookie']?.[0] ?? '', /^hub_view=pink; Path=\/; SameSite=Lax/);
        const pink = await call('GET', '/', { cookie: 'hub_view=pink' });
        assert.match(pink.body, /data-view="pink" data-art="ansi"/);
        assert.match(pink.body, /--bg: #fff5f9;/);
        await start(true);
        const me = await call('GET', '/me', { cookie: `${await signedIn(undefined, '/me')}; hub_view=pink` });
        assert.match(me.body, /<h2>Page theme<\/h2>[\s\S]*<form class="inline view-pick" method="post" action="\/theme">/);
        assert.match(me.body, /<option value="pink" selected>/);
        assert.match(pink.headers['content-security-policy'] as string, /font-src 'self'/);
        const font = await call('GET', '/fonts/vga-8x16.woff');
        assert.equal(font.status, 200, 'the font views use is there without art');
    });

    it('follows the view where people sign in or see tokens too, and goes back only to this hub', async () => {
        await start(false);
        const signin = await call('GET', '/signin', { cookie: 'hub_view=bbs' });
        assert.match(signin.body, /data-view="bbs"[\s\S]*--bg: #000000/);
        const cookie = await signedIn();
        const bbs = await call('GET', '/bbs', { cookie: `${cookie}; hub_view=bbs` });
        assert.match(bbs.body, /data-view="bbs"[\s\S]*--bg: #000000/);
        //  the site here isn't at the hub's domain, so the cookie stays its own
        const chose = await call('POST', '/theme', { form: { view: 'bbs', back: '/' } });
        assert.doesNotMatch(String(chose.headers['set-cookie']), /Domain=/);
        for (const back of ['//evil.example/', 'https://evil.example/', '/\\evil.example']) {
            const away = await call('POST', '/view', /* the old address, still taken */ { form: { view: 'bbs', back } });
            assert.equal(away.location, '/', back);
        }
        const unknown = await call('POST', '/view', { form: { view: 'nope', back: '/' } });
        assert.equal(unknown.headers['set-cookie'], undefined);
    });
});

describe('abuse reports', () => {
    const report = (form: Record<string, string>, options: { cookie?: string; forwardedFor?: string } = {}) =>
        call('POST', '/report', { form, ...options });

    it('takes a report from anyone, about a BBS or the hub, and keeps what it says out of the logs', async () => {
        registry.add('coolbbs', SysopDid);
        const page = await call('GET', '/report?bbs=coolbbs');
        assert.equal(page.status, 200);
        assert.match(page.body, /<option value="coolbbs" selected>/);
        assert.match(page.body, /<option value="copyright">/);

        const sent = await report({
            bbs: 'coolbbs',
            kind: 'harassment',
            details: 'Threats in the\nmessage base',
            contact: 'me@example.com',
        });
        assert.equal(sent.status, 200);
        assert.match(sent.body, /Report 1 has gone/);
        assert.equal((await report({ bbs: '', kind: 'security', details: 'A hole' })).status, 200);

        const reports = new AbuseReports(registry.db).list();
        assert.deepEqual(
            reports.map(r => [r.bbs, r.kind, r.details, r.contact, r.reporter]),
            [
                ['coolbbs', 'harassment', 'Threats in the\nmessage base', 'me@example.com', null],
                [null, 'security', 'A hole', null, null],
            ]
        );
        assert.ok(logs.some(l => /abuse: report 1 about coolbbs/.test(l)));
        for (const line of logs) {
            assert.ok(!/Threats|me@example|A hole/.test(line), line);
        }
    });

    it("takes a report about a piece of art, by its hash, from the gallery's link", async () => {
        const hash = 'a'.repeat(64);
        const page = await call('GET', `/report?kind=art&asset=${hash}`);
        assert.match(page.body, /About the art <strong>aaaaaaaaaaaa<\/strong>/);
        assert.match(page.body, new RegExp(`<input type="hidden" name="asset" value="${hash}">`));
        assert.match(page.body, /<option value="art" selected>/);
        assert.match(page.body, /<option value="copied">Art copied without permission/);
        assert.doesNotMatch((await call('GET', '/report?asset=nothex')).body, /About the art/);
        assert.equal((await report({ kind: 'copied', asset: hash, details: 'My piece' })).status, 200);
        assert.equal((await report({ kind: 'art', asset: 'junk', details: 'x' })).status, 200);
        assert.deepEqual(
            new AbuseReports(registry.db).list().map(r => [r.kind, r.asset]),
            [
                ['copied', hash],
                ['art', null],
            ]
        );
    });

    it('says who sent it when they are signed in', async () => {
        registry.add('coolbbs', SysopDid);
        const cookie = await signedIn({ did: OtherSysopDid, handle: 'other.example' });
        assert.equal(
            (await report({ bbs: 'coolbbs', kind: 'spam', details: 'Ads' }, { cookie })).status,
            200
        );
        assert.equal(new AbuseReports(registry.db).list()[0]?.reporter, OtherSysopDid);
    });

    it('refuses forms from elsewhere, unknown or suspended BBSes, and empty or bad reports', async () => {
        registry.add('coolbbs', SysopDid);
        registry.add('gone', SysopDid);
        registry.setState('gone', 'suspended');
        const elsewhere = await call('POST', '/report', {
            form: { kind: 'spam', details: 'x' },
            origin: 'https://evil.example',
        });
        assert.equal(elsewhere.status, 403);
        assert.equal((await report({ bbs: 'nope', kind: 'spam', details: 'x' })).status, 400);
        assert.equal((await report({ bbs: 'gone', kind: 'spam', details: 'x' })).status, 400);
        assert.equal((await report({ bbs: 'coolbbs', kind: 'nonsense', details: 'x' })).status, 400);
        const empty = await report({ bbs: 'coolbbs', kind: 'spam', details: '   ' });
        assert.equal(empty.status, 400);
        assert.match(empty.body, /Say what/);
        assert.equal((await report({ kind: 'spam', details: 'x'.repeat(4001) })).status, 400);
        assert.equal(new AbuseReports(registry.db).list().length, 0);
    });

    it('takes a few an hour from one address', async () => {
        const from = (address: string, details: string) =>
            report({ kind: 'spam', details }, { forwardedFor: address }).then(r => r.status);
        for (let i = 0; i < 5; i++) {
            assert.equal(await from('203.0.113.9', `${i}`), 200);
        }
        assert.equal(await from('203.0.113.9', 'more'), 429);
        assert.equal(await from('203.0.113.10', 'other'), 200);
    });

    it('links to the form from the directory and from each BBS page', async () => {
        assert.match((await call('GET', '/')).body, /href="\/report"/);
    });
});

describe("the hub's terms", () => {
    it('serves its terms and privacy notice from files, and asks people to agree to them', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'hub-policy-'));
        const config = makeConfig({
            policy: { termsFile: join(dir, 'terms.html'), privacyFile: join(dir, 'privacy.html') },
        });
        const reg = testRegistry();
        const site = createSite({ config, registry: reg, signin: new SignIn(reg.db, config) });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', r));
        const at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
        try {
            assert.equal((await fetch(`${at}/terms`)).status, 503, 'the file is missing');
            writeFileSync(join(dir, 'terms.html'), '<p>Be kind.</p>');
            writeFileSync(join(dir, 'privacy.html'), '<p>We keep little.</p>');
            const terms = await fetch(`${at}/terms`);
            assert.equal(terms.status, 200);
            assert.match(await terms.text(), /<h1>Terms of service<\/h1>[\s\S]*<p>Be kind\.<\/p>/);
            assert.match(await (await fetch(`${at}/privacy`)).text(), /We keep little/);
            assert.match(
                await (await fetch(`${at}/signin`)).text(),
                /I'm 16 or older, and I agree to this hub's <a href="\/terms">terms of service<\/a> and <a href="\/privacy">privacy notice<\/a>\./
            );
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
            reg.close();
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('serves the standard terms and privacy notice, and asks people to agree to them, when a hub sets none', async () => {
        //  none of its own: the standard ones, with the hub's own particulars
        const terms = (await call('GET', '/terms')).body;
        assert.match(terms, /as a hobby[\s\S]*don't have the right to sell/);
        assert.doesNotMatch(terms, /under the law of/);
        assert.match((await call('GET', '/privacy')).body, /What it keeps/);
        const own = makeConfig({ policy: { operator: 'Ana & co', minimumAge: 18, law: 'Oregon, USA' }, contact: { abuse: 'help@example.org' }, directory: { ratings: ['general', 'adult'] } });
        assert.match(stockTerms(own), /Ana &amp; co[\s\S]*18 or older[\s\S]*isn't rated for it[\s\S]*help@example\.org[\s\S]*under the law of Oregon, USA/);
        assert.match(stockPrivacy(own), /under 18/);
        const config = makeConfig({ policy: { minimumAge: 0 } });
        const reg = testRegistry();
        const site = createSite({ config, registry: reg, signin: new SignIn(reg.db, config) });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', r));
        try {
            const page = await fetch(`http://127.0.0.1:${(site.address() as AddressInfo).port}/signin`);
            assert.match(await page.text(), /name="agree" value="yes" required> I agree to this hub's <a href="\/terms">/, 'no age asked, the terms all the same');
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
            reg.close();
        }
    });
});

describe('the status for monitors', () => {
    it('says whether the hub can carry tunnels and chat, and whether a BBS is up', async () => {
        const config = testConfig();
        const reg = testRegistry();
        reg.add('coolbbs', SysopDid);
        reg.add('quiet', OtherSysopDid);
        reg.add('gone', OtherSysopDid);
        reg.setState('gone', 'suspended');
        reg.proxyOpened('coolbbs', 'coolbbs.web', null);
        let tunnels = 'ok';
        const site = createSite({
            config,
            registry: reg,
            signin: new SignIn(reg.db, config),
            tunnels: () => tunnels,
        });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', r));
        const at = `http://127.0.0.1:${(site.address() as AddressInfo).port}/status.json`;
        const get = async (query = '') => {
            const r = await fetch(at + query);
            return { status: r.status, body: (await r.json()) as Record<string, unknown> };
        };
        try {
            const all = await get();
            assert.equal(all.status, 200);
            assert.equal(all.body.ok, true);
            assert.equal(all.body.chat, 'off');
            assert.deepEqual(
                all.body.bbses,
                { coolbbs: 'connected', quiet: 'disconnected' },
                'not suspended ones'
            );
            assert.equal((await get('?bbs=coolbbs')).status, 200);
            assert.equal((await get('?bbs=quiet')).status, 503);
            assert.equal((await get('?bbs=gone')).status, 404);
            assert.equal((await get('?bbs=nope')).status, 404);

            tunnels = 'down';
            const down = await get();
            assert.equal(down.status, 503);
            assert.equal(down.body.tunnels, 'down');
            assert.equal((await get('?bbs=coolbbs')).status, 503);
            assert.equal(site.liveViewers(), 0);
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
            reg.close();
        }
    });
});

describe("a resource node of one's own, on /me (build_resource_nodes.md)", () => {
    const Ana = { did: 'did:plc:anaanaanaanaanaanaanaana', handle: 'ana.example' };
    const Ben = { did: 'did:plc:benbenbenbenbenbenbenben', handle: 'ben.example' };

    it("isn't offered while nodes are off", async () => {
        await start(true);
        const cookie = await signedIn(Ana, '/me');
        assert.doesNotMatch((await call('GET', '/me', { cookie })).body, /Your node/);
        assert.equal((await call('POST', '/me/node', { cookie, form: { name: 'anasnode' } })).status, 404);
        assert.equal(registry.getLeaf('anasnode'), null);
    });

    it('has a page saying what one is, signed in or not', async () => {
        await start(true, {}, null, null, { nodes: { enabled: true } });
        const seen = await call('GET', '/node');
        assert.equal(seen.status, 200);
        assert.match(seen.body, /A node is a small program/);
        assert.match(seen.body, /<a href="\/signin">Sign in<\/a> to ask for a node/);
        const cookie = await signedIn(Ana, '/me');
        assert.match((await call('GET', '/node', { cookie })).body, /You have no node here\. <a href="\/register">/);
        assert.doesNotMatch((await call('GET', '/node', { cookie })).body, /Open my node/, 'none to set up yet');
    });

    it('is asked for, approved by an admin, then given its token and agent config', async () => {
        await start(true, {}, null, null, { nodes: { enabled: true } });
        const cookie = await signedIn(Ana, '/me');
        assert.match((await call('GET', '/register', { cookie })).body, /Ask for a node/);
        assert.doesNotMatch((await call('GET', '/me', { cookie })).body, /Your node<\/a>/, 'not in the header yet');

        const asked = await call('POST', '/me/node', { cookie, form: { name: 'anasnode', note: 'my art folder' } });
        assert.equal(asked.status, 303);
        assert.equal(asked.location, '/node');
        const mine = (await call('GET', '/node', { cookie })).body;
        assert.match(mine, /You asked for <strong>anasnode<\/strong>/);
        assert.match(mine, /<a href="\/node" aria-current="page">Your node<\/a>/);
        assert.equal(registry.applications(false).length, 0, "not among boards' applications");
        assert.deepEqual(registry.applications(false, 'node').map(a => a.name), ['anasnode']);
        //  one each
        const again = await call('POST', '/me/node', { cookie, form: { name: 'anasother' } });
        assert.equal(again.status, 400);
        assert.match(again.body, /already has a node/);

        registry.approve('anasnode');
        assert.equal(registry.getLeaf('anasnode')?.kind, 'node');
        assert.match((await call('GET', '/node', { cookie })).body, /not connected yet/);
        //  nowhere boards are
        assert.doesNotMatch((await call('GET', '/bbs', { cookie })).body, /anasnode/);

        const made = await call('POST', '/me/node/token', { cookie, form: { name: 'anasnode' } });
        assert.equal(made.status, 200);
        assert.match(made.body, /locations = \[ ?&quot;\/_node\/&quot;, &quot;\/xrpc\/nexus\.cyberspace\.&quot; ?\]/);
        const token = /metadatas\.token = &quot;(hub_[^&]+)&quot;/.exec(made.body)?.[1];
        assert.ok(token && registry.authenticate('anasnode', token));
        assert.match(made.body, /&quot;owner&quot;: &quot;did:plc:anaanaanaanaanaanaanaana&quot;/);
        assert.match(made.body, /<a download="anasnode-agent.toml" href="data:text\/plain;charset=utf-8,[^"]*metadatas.token%20%3D%20%22hub_/);
        assert.match(made.body, /<a download="node.json" href="data:/);

        //  not Ben's to change
        const bens = await signedIn(Ben, '/me');
        assert.equal((await call('POST', '/me/node/token', { cookie: bens, form: { name: 'anasnode' } })).status, 404);
        assert.equal((await call('POST', '/me/node/remove', { cookie: bens, form: { name: 'anasnode' } })).status, 404);

        const gone = await call('POST', '/me/node/remove', { cookie, form: { name: 'anasnode' } });
        assert.equal(gone.status, 303);
        assert.equal(registry.getLeaf('anasnode'), null);
    });

    it('is given its token as a file where nodes connect by themselves, and keeps its settings on a new one', async () => {
        await start(true, {}, null, null, { nodes: { enabled: true, approval: false, direct: true } });
        const cookie = await signedIn(Ana, '/me');
        const file = (body: string, name: string) => decodeURIComponent(new RegExp(`download="${name}" href="data:text/plain;charset=utf-8,([^"]*)"`).exec(body)?.[1] ?? '');
        const made = (await call('POST', '/me/node', { cookie, form: { name: 'anasnode' } })).body;
        assert.ok(registry.authenticate('anasnode', file(made, 'node-token.txt').trim()));
        const settings = JSON.parse(file(made, 'node.json'));
        assert.deepEqual(settings.direct, { tokenFile: 'node-token.txt' });
        assert.equal(settings.owner, Ana.did);
        assert.match(made, /Using the tunnel agent \(frpc\) instead/);
        assert.match(made, /Then start it/);

        //  once it has run, its own node.json isn't to be written over
        registry.proxyOpened('anasnode', 'node', 'run1');
        const next = (await call('POST', '/me/node/token', { cookie, form: { name: 'anasnode' } })).body;
        assert.ok(registry.authenticate('anasnode', file(next, 'node-token.txt').trim()));
        assert.match(next, /in place of the old one/);
        assert.match(next, /<details><summary>A new node\.json, if you’ve lost yours/);
        assert.doesNotMatch(next, /Then start it/);
    });

    it('can be had on a hub with no shared world', async () => {
        await start(true, {}, null, null, { space: { enabled: false }, nodes: { enabled: true, approval: false } });
        const cookie = await signedIn(Ana, '/bbs');
        assert.equal((await call('POST', '/me/node', { cookie, form: { name: 'anasnode' } })).status, 200);
        assert.equal((await call('POST', '/me/node/token', { cookie, form: { name: 'anasnode' } })).status, 200);
    });

    it('is registered at once when the hub asks no approval, and goes with the profile', async () => {
        await start(true, {}, null, null, { nodes: { enabled: true, approval: false } });
        const cookie = await signedIn(Ana, '/me');
        const made = await call('POST', '/me/node', { cookie, form: { name: 'anasnode' } });
        assert.equal(made.status, 200);
        assert.match(made.body, /only time the hub shows this token/);
        assert.equal(registry.getLeaf('anasnode')?.sysopDid, Ana.did);
        await call('POST', '/me/forget', { cookie });
        assert.equal(registry.getLeaf('anasnode'), null);
    });
});

describe("the files the hub keeps of a sysop's boards (build_board_manifest.md)", () => {
    it('shows what was taken from its manifest, how much is fetched, and what was refused and why', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-board-files-'));
        try {
            let files: BoardFiles | null = null;
            await start(false, {}, null, null, {}, (_registry, config) => {
                files = new BoardFiles(dir, () => config.assets.boardFiles);
                return { boardFiles: files };
            });
            registry.add('coolbbs', SysopDid, null, {});
            const cookie = await signedIn();
            const before = await call('GET', '/bbs', { cookie });
            assert.doesNotMatch(before.body, /Files the hub keeps/, 'nothing named yet');
            const model = Buffer.from('a model');
            files!.name('coolbbs', [
                { sha256: createHash('sha256').update(model).digest('hex'), kind: 'model', size: model.length },
                { sha256: 'a'.repeat(64), kind: 'sound', size: 50 * 1024 * 1024 },
            ]);
            const page = await call('GET', '/bbs', { cookie });
            assert.match(page.body, /<h2>Files the hub keeps<\/h2>/);
            assert.match(page.body, /1 file\(s\) taken from its manifest, 7 bytes of the 100\.0 MB/);
            assert.match(page.body, /0 fetched from the board so far\. The rest come while it is connected\./);
            assert.match(page.body, /<code>aaaaaaaaaaaa<\/code> \(sound\): it is 50\.0 MB, more than this hub keeps for a sound \(4\.0 MB\)/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('the preview page (build_asset_levels.md decision 11, step 3)', () => {
    const Ann = 'did:plc:annannannannannannannann';
    const Bob = 'did:plc:bobbobbobbobbobbobbobbob';
    const tryIt = (body: Buffer, cookie: string, cls = 'object', origin?: string | null) =>
        call('POST', `/looks/preview?class=${cls}`, { cookie, raw: { body, type: 'model/gltf-binary' }, ...(undefined !== origin ? { origin } : {}) });

    it("shows a builder what the hub makes of a file, the hub's copy beside it, to them alone", async () => {
        const copy = checkGlb(buildGlb({ meshes: [{ primitives: [box(0.5, 0.5, 0.5)] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d-low', 8 * 1024 * 1024)).cleaned;
        let previews: LookPreviews | null = null;
        await start(true, {}, null, null, { space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [10, 8], build: [Ann] }], building: { builders: [Ann] } } }, (_reg, config) => {
            previews = new LookPreviews({
                budgets: () => config.assets.levels.budgets,
                fill: () => config.assets.levels.fill,
                cut: async () => ({ glb: copy, figures: { trianglesBefore: 12, trianglesAfter: 12, drawCallsBefore: 3, drawCallsAfter: 1, textures: 0 } }),
            });
            return { lookPreviews: previews };
        });
        const ann = await signedIn({ did: Ann, handle: 'ann.example' }, '/me');
        const bob = await signedIn({ did: Bob, handle: 'bob.example' }, '/me');
        //  the page, with the model page's policy (the KTX2 transcoder)
        const pageReply = await call('GET', '/looks/preview', { cookie: ann });
        assert.equal(pageReply.status, 200);
        assert.match(pageReply.body, /<h2>Try a file<\/h2>/);
        assert.match(pageReply.body, /<script type="module" src="\/web\/look_preview\.js"><\/script>/);
        assert.match(String(pageReply.headers['content-security-policy']), /'wasm-unsafe-eval'; worker-src blob:/);
        //  for builders and sysops only; from the hub's own page; signed in
        assert.equal((await call('GET', '/looks/preview', { cookie: bob })).status, 403);
        assert.equal((await tryIt(Buffer.from('x'), bob)).status, 403);
        assert.equal((await tryIt(Buffer.from('x'), ann, 'object', 'https://elsewhere.example')).status, 403);
        assert.match((await tryIt(Buffer.from('x'), ann, 'dragon')).body, /a person, an object or a room/);
        //  a file the hub wouldn't take: why
        const refused = JSON.parse((await tryIt(Buffer.from('not a model'), ann)).body);
        assert.match(refused.original.refused, /./);
        assert.ok(refused.low.none);
        //  a model: measured, and the hub's copy
        const model = buildGlb({ meshes: [{ primitives: [sphere(1, 16, 10)] }], nodes: [{ mesh: 0 }] });
        const r = JSON.parse((await tryIt(model, ann, 'person')).body);
        assert.equal(r.cls, 'person');
        assert.ok(r.original.figures.triangles > 0);
        assert.deepEqual(r.original.over3d, []);
        assert.equal(r.low.by, 'hub');
        assert.equal(r.low.cut.drawCallsBefore, 3);
        //  its files: to Ann, not Bob
        const mine = await call('GET', r.original.url, { cookie: ann });
        assert.equal(mine.status, 200);
        assert.equal(mine.headers['content-type'], 'model/gltf-binary');
        assert.equal((await call('GET', r.low.url, { cookie: ann })).status, 200);
        assert.equal((await call('GET', r.low.url, { cookie: bob })).status, 404);
        assert.ok(logs.some(l => /preview: did:plc:ann\S* tried a \d+-byte model \(url\)/.test(l)));
        //  where the admin makes no copies: said so
        const off = new LookPreviews({ budgets: () => DefaultBudgets, fill: () => ({ enabled: false, seconds: 30 }) });
        const offReport = await off.tryFile(Ann, model, 'object');
        assert.match(offReport!.low && 'none' in offReport!.low ? offReport!.low.none : '', /doesn't make lighter copies/);
    });
});

describe("the preview page: a board's own looks", () => {
    it("shows a board's sysop each model look the hub keeps for it, with the lighter one a viewer at Low gets", async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-preview-'));
        try {
            const full = checkGlb(buildGlb({ meshes: [{ primitives: [sphere(1, 16, 10)] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d', 32 * 1024 * 1024));
            const low = checkGlb(buildGlb({ meshes: [{ primitives: [box()] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d-low', 8 * 1024 * 1024));
            writeFileSync(join(dir, 'full'), full.cleaned);
            writeFileSync(join(dir, 'low'), low.cleaned);
            const files: Record<string, string> = { [full.sha256]: join(dir, 'full'), [low.sha256]: join(dir, 'low') };
            const worldLooks = {
                boardLook: (board: string, slot: string) =>
                    'coolbbs' === board && 'door' === slot ? { url: `/assets/${full.sha256}`, sha256: full.sha256, low: { url: `/assets/${low.sha256}`, sha256: low.sha256, hub: true } } : null,
                file: (sha: string) => (files[sha] ? { path: files[sha]!, type: 'model/gltf-binary' } : null),
                cutState: () => 'made',
            };
            const boardManifests = { slotFiles: (b: string) => ('coolbbs' === b ? { door: { sha256: 'f'.repeat(64), kind: 'model' }, sound: { sha256: 'e'.repeat(64), kind: 'sound' } } : {}), measures: () => [], lookFiles: () => [], ruledOut: () => 'it has no version for 3D Low, which this hub requires' };
            await start(false, {}, null, null, {}, (_reg, config) => ({
                worldLooks,
                boardManifests,
                lookPreviews: new LookPreviews({ budgets: () => config.assets.levels.budgets, fill: () => config.assets.levels.fill }),
            }));
            registry.add('coolbbs', SysopDid, null, {});
            const cookie = await signedIn();
            const list = (await call('GET', '/looks/preview', { cookie })).body;
            assert.match(list, /Your boards' looks/);
            assert.match(list, /href="\/looks\/preview\?board=coolbbs&amp;slot=door"/);
            assert.doesNotMatch(list, /slot=sound/, 'models only');
            const one = (await call('GET', '/looks/preview?board=coolbbs&slot=door', { cookie })).body;
            const report = JSON.parse(/data-report="([^"]*)"/.exec(one)![1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
            assert.equal(report.original.url, `/assets/${full.sha256}`);
            assert.equal(report.low.by, 'hub');
            assert.equal(report.low.figures.triangles, 12);
            assert.match(one, /data-title="coolbbs: door"/);
            //  refused by this hub's rules: shown to its sysop all the same, saying why
            assert.match(one, /This hub&#39;s rules refuse it, so the hub&#39;s own look shows instead: it has no version for 3D Low/);
            //  not theirs: nothing shown
            assert.match((await call('GET', '/looks/preview?board=otherbbs&slot=door', { cookie })).body, /No look of yours to show/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe("builders' own looks (build_looks_content.md decision 5, looks step d)", () => {
    const Ann = 'did:plc:annannannannannannannann';
    const Cleo = 'did:plc:cleocleocleocleocleocleo';
    const Bob = 'did:plc:bobbobbobbobbobbobbobbob';
    const up = (q: Record<string, string>, body: Buffer, cookie: string, origin?: string | null) =>
        call('POST', `/space/library/upload?${new URLSearchParams(q).toString()}`, { cookie, raw: { body, type: 'image/png' }, ...(undefined !== origin ? { origin } : {}) });
    const oak = { name: 'oak', words: 'pale oak boards', for: 'floor', credit: 'Ann', right: 'own', licence: 'CC0-1.0' };

    it("takes a builder's picture or model as theirs at once, everyone's once a curator reviews it, within their quota", async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-uploads-'));
        try {
            const one = makePng({ width: 4, height: 4 });
            const two = makePng({ width: 6, height: 6, colour: [9, 9, 9] });
            let hub: HubLooks | null = null;
            const building = { builders: [Ann, Cleo], uploads: 'approve', uploadQuota: one.length + 10 };
            //  Cleo the hub's admin, and so a curator
            await start(true, {}, null, null, { admins: { root: Cleo }, space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [10, 8], build: [Ann] }], building } }, (_reg, config) => {
                hub = new HubLooks(join(dir, 'hub'), () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets));
                return { hubLooks: hub };
            });
            const ann = await signedIn({ did: Ann, handle: 'ann.example' }, '/me');
            const bob = await signedIn({ did: Bob, handle: 'bob.example' }, '/me');
            const cleo = await signedIn({ did: Cleo, handle: 'cleo.example' }, '/me');

            //  not a builder anywhere, from elsewhere, without a licence: refused
            assert.match((await up(oak, one, bob)).body, /Only those who build/);
            assert.equal((await up(oak, one, ann, 'https://elsewhere.example')).status, 403);
            assert.match((await up({ ...oak, licence: 'mine' }, one, ann)).body, /its licence/);
            //  what lets them use it: always said; by a licence, one that can be looked up
            assert.match((await up({ ...oak, right: 'unsure' }, one, ann)).body, /what lets you use it/);
            assert.match((await up({ ...oak, right: 'licence', licence: 'hub-only' }, one, ann)).body, /which licence/);
            assert.match((await up({ ...oak, right: 'licence' }, one, ann)).body, /where it comes from/);
            //  up, theirs, waiting for a curator
            const r = JSON.parse((await up(oak, one, ann)).body) as { ok: boolean; n: number; review: boolean; said: string };
            assert.deepEqual([r.ok, r.n, r.review], [true, 1, true]);
            assert.match(r.said, /yours to use now/);
            assert.deepEqual([hub!.variant('oak')!.variant.status, hub!.variant('oak')!.variant.by], ['proposed', Ann]);
            //  past their quota
            assert.match((await up({ ...oak, words: 'dark oak' }, two, ann)).body, /past your/);
            //  their page, and the curator's
            const mine = (await call('GET', '/space/library', { cookie: ann })).body;
            assert.match(mine, /Yours \(1\)/);
            assert.doesNotMatch(mine, /Waiting for review/);
            assert.match((await call('GET', '/space/library', { cookie: cleo })).body, /Waiting for review \(1\)[\s\S]*pale oak boards/);
            //  only a curator reviews; it's then everyone's, the name's default
            assert.equal((await call('POST', '/space/library/act', { cookie: bob, form: { name: 'oak', n: '1', act: 'review' } })).status, 403);
            assert.equal((await call('POST', '/space/library/act', { cookie: ann, form: { name: 'oak', n: '1', act: 'review' } })).status, 403);
            assert.match((await call('POST', '/space/library/act', { cookie: cleo, form: { name: 'oak', n: '1', act: 'review' } })).body, /is in the library for everyone/);
            assert.deepEqual([hub!.variant('oak')!.variant.status, hub!.variant('oak')!.name.default], ['reviewed', 1]);
            //  a curator's own: everyone's at once
            const c = JSON.parse((await up({ ...oak, name: 'slate', words: 'grey slate', credit: 'Cleo' }, two, cleo)).body) as { review: boolean };
            assert.equal(c.review, false);
            assert.equal(hub!.variant('slate')!.variant.status, 'reviewed');
            //  its uploader withdraws theirs, which frees their quota
            await call('POST', '/space/library/act', { cookie: ann, form: { name: 'oak', n: '1', act: 'withdraw' } });
            assert.equal(hub!.variant('oak', 1)!.variant.status, 'withdrawn');
            assert.equal(hub!.uploadedBytes(Ann), 0);
            assert.ok(logs.some(l => /library: did:plc:ann\S* uploaded "oak" 1/.test(l)));
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('takes none where the admin turned them off', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-uploads-'));
        try {
            await start(true, {}, null, null, { space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', build: [Ann] }], building: { builders: [Ann], uploads: 'off' } } }, (_reg, config) => ({
                hubLooks: new HubLooks(join(dir, 'hub'), () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets)),
            }));
            const ann = await signedIn({ did: Ann, handle: 'ann.example' }, '/me');
            assert.match((await up(oak, makePng({ width: 4, height: 4 }), ann)).body, /doesn't take builders' own looks/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('the look someone wears in 3D, chosen on /me (build_board_manifest.md decision 13)', () => {
    const Alice = 'did:plc:alicealicealicealicealic';
    it("offers their confirmed boards' looks and the hub's, and keeps the choice", async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-looks-'));
        //  the site's clock, moved on past an hour's changes below
        let clock = Date.now();
        try {
            const figure = buildGlb({ meshes: [{ primitives: [box(0.5, 1.8, 0.3)] }], nodes: [{ mesh: 0 }] });
            const other = buildGlb({ meshes: [{ primitives: [box(0.4, 1.7, 0.3)] }], nodes: [{ mesh: 0 }] });
            const sha = createHash('sha256').update(figure).digest('hex');
            let hub: HubLooks | null = null;
            await start(false, {}, null, null, { space: { enabled: true, live: { enabled: true } } }, (_registry, config) => {
                const limits = () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets);
                const files = new BoardFiles(join(dir, 'files'), () => config.assets.boardFiles);
                files.name('coolbbs', [{ sha256: sha, kind: 'model', size: figure.length }]);
                files.put(sha, figure);
                hub = new HubLooks(join(dir, 'hub'), limits);
                const worldLooks = new WorldLooks(
                    {
                        hub,
                        files,
                        slotsOf: (b): Record<string, { sha256: string; kind: 'model' }> => ('coolbbs' === b ? { person: { sha256: sha, kind: 'model' } } : {}),
                        maxBytes: limits,
                    },
                    join(dir, 'board-looks')
                );
                return { hubLooks: hub, worldLooks, now: () => clock };
            });
            registry.add('coolbbs', SysopDid, null, {});
            const offer = hub!.offer(other, 'Plain figure', 'other.glb', { text: 'Kenney, Mini Characters', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' });
            const cookie = await signedIn({ did: Alice, handle: 'alice.example' }, '/me');

            let me = (await call('GET', '/me', { cookie })).body;
            assert.match(me, /<h2>Your look in 3D<\/h2>/);
            assert.match(me, /<a href="\/me\/look">Choose your look<\/a>/);
            let looks = await call('GET', '/me/look', { cookie });
            assert.equal(looks.status, 200);
            assert.match(looks.body, /<script type="module" src="\/web\/chooser\.js"><\/script>/);
            //  whose each look offered is, with it, and its model for the stage
            assert.match(looks.body, /data-title="Plain figure" data-model="\/assets\/[0-9a-f]{64}" data-credit="Kenney, Mini Characters, CC0-1\.0"/);
            assert.match(looks.body, /Choose for me \(wearing\)/);
            assert.doesNotMatch(looks.body, /coolbbs's look/, 'not confirmed: not offered');
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: 'board:coolbbs' } })).status, 400);

            //  they confirm they're its member (as /me/bbs does, once it reports them)
            registry.db
                .prepare("INSERT INTO profile_bbs (did, bbs, answer, answered_at) VALUES (?, 'coolbbs', 'confirmed', '2026-12-08T00:00:00.000Z')")
                .run(Alice);
            me = (await call('GET', '/me', { cookie })).body;
            assert.match(me, /the look of coolbbs, the first of your boards that offers one/);
            looks = await call('GET', '/me/look', { cookie });
            assert.match(looks.body, /<span class="chooser-name">coolbbs&#39;s look<\/span>/);
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}` } })).location, '/me/look');
            assert.equal(new Profiles(registry.db).get(Alice)?.lookFrom, `offer:${offer.sha256}`);
            assert.match((await call('GET', '/me', { cookie })).body, /<strong>Plain figure,<\/strong> a look this hub offers/);
            assert.match((await call('GET', '/me/look', { cookie })).body, /Plain figure \(wearing\)/);
            await call('POST', '/me/look', { cookie, form: { look: 'auto' } });
            assert.equal(new Profiles(registry.db).get(Alice)?.lookFrom, null);
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: 'offer:nope' } })).status, 400);
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: 'board:otherbbs' } })).status, 400);

            //  how tall their look is drawn, whatever its file says
            me = (await call('GET', '/me', { cookie })).body;
            assert.match(me, /<h3>Your height<\/h3>/);
            assert.match(me, /As your look is made/);
            assert.equal((await call('POST', '/me/height', { cookie, form: { metres: '2' } })).location, '/me');
            assert.equal(new Profiles(registry.db).get(Alice)?.lookHeight, 200);
            assert.match((await call('GET', '/me', { cookie })).body, /Drawn <strong>2\.00 m<\/strong> tall/);
            assert.equal((await call('POST', '/me/height', { cookie, form: { metres: '9' } })).status, 400);
            assert.equal((await call('POST', '/me/height', { cookie, form: { metres: 'tall' } })).status, 400);
            assert.equal(new Profiles(registry.db).get(Alice)?.lookHeight, 200);
            assert.equal((await call('POST', '/me/height', { cookie, form: { metres: 'as-made' } })).location, '/me');
            assert.equal(new Profiles(registry.db).get(Alice)?.lookHeight, null);
            //  a look with its wearer's height, as the space protocol says it
            checkDef('nexus.cyberspace.space.defs#look', { url: `/assets/${sha}`, sha256: sha, heightCm: 200 });
            assert.throws(() => checkDef('nexus.cyberspace.space.defs#look', { url: `/assets/${sha}`, sha256: sha, heightCm: 1200 }));

            //  (an hour on: ten changes an hour)
            clock += 61 * 60 * 1000;
            //  what they chose of their look's options (H43, space 1.28): sent
            //  with the look they wear, kept while they wear it, cleared when
            //  they wear another
            assert.match((await call('GET', '/me/look', { cookie })).body, /<fieldset id="chooser-options" class="chooser-options" hidden>/);
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}`, options: '1,0,2' } })).location, '/me/look');
            assert.deepEqual(new Profiles(registry.db).get(Alice)?.lookOptions, [1, 0, 2]);
            assert.match((await call('GET', '/me/look', { cookie })).body, /data-options="1,0,2"/);
            //  choosing the same look again, without options: kept
            await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}` } });
            assert.deepEqual(new Profiles(registry.db).get(Alice)?.lookOptions, [1, 0, 2]);
            //  not choices: refused, and nothing changed
            for (const bad of ['1,9', 'a,b', '-1', Array.from({ length: 17 }, () => '0').join(',')]) {
                assert.equal((await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}`, options: bad } })).status, 400, bad);
            }
            assert.deepEqual(new Profiles(registry.db).get(Alice)?.lookOptions, [1, 0, 2]);
            //  all at their defaults: as made
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}`, options: '0,0,0' } })).location, '/me/look');
            assert.equal(new Profiles(registry.db).get(Alice)?.lookOptions, null);
            await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}`, options: '0,3' } });
            //  another look: cleared
            await call('POST', '/me/look', { cookie, form: { look: 'auto' } });
            assert.equal(new Profiles(registry.db).get(Alice)?.lookOptions, null);
            clock += 61 * 60 * 1000;
            //  its parts' colours, only of parts it has
            assert.match((await call('GET', '/me/look', { cookie })).body, /<fieldset id="chooser-colours"/);
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}`, colours: '{"No such part":"#ff0000"}' } })).status, 400);
            assert.equal((await call('POST', '/me/look', { cookie, form: { look: `offer:${offer.sha256}`, colours: 'red' } })).status, 400);
            checkDef('nexus.cyberspace.space.defs#look', { url: `/assets/${sha}`, sha256: sha, colours: { Body: '#ff0000' } });
            checkDef('nexus.cyberspace.space.defs#look', { url: `/assets/${sha}`, sha256: sha, options: [0, 3, 7] });
            assert.throws(() => checkDef('nexus.cyberspace.space.defs#look', { url: `/assets/${sha}`, sha256: sha, options: [8] }));
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('the deck someone carries, chosen on /me/deck (resource_node.md §1.2)', () => {
    const Alice = 'did:plc:alicealicealicealicealic';
    it('shows the decks on a strip, each a button that chooses it, and keeps the choice', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-decks-'));
        try {
            const tablet = buildGlb({ meshes: [{ primitives: [box(0.14, 0.22, 0.04)] }], nodes: [{ mesh: 0 }] });
            const orb = buildGlb({ meshes: [{ primitives: [box(0.2, 0.2, 0.2)] }], nodes: [{ mesh: 0 }] });
            let hub: HubLooks | null = null;
            await start(false, {}, null, null, { space: { enabled: true, live: { enabled: true } } }, (_registry, config) => {
                const limits = () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets);
                hub = new HubLooks(join(dir, 'hub'), limits);
                const worldLooks = new WorldLooks({ hub, files: new BoardFiles(join(dir, 'files'), () => config.assets.boardFiles), slotsOf: () => ({}), maxBytes: limits }, join(dir, 'board-looks'));
                return { hubLooks: hub, worldLooks };
            });
            const cookie = await signedIn({ did: Alice, handle: 'alice.example' }, '/me');
            //  none in the library: no deck to choose
            assert.doesNotMatch((await call('GET', '/me', { cookie })).body, /<h2>Your deck<\/h2>/);
            assert.equal((await call('GET', '/me/deck', { cookie })).status, 404);

            const credit = { text: 'Sci-fi Tablet by hirairmak', url: 'https://skfb.ly/osryn', licence: 'CC-BY-4.0' };
            hub!.addVariant('cyberdeck - hip worn 1', tablet, { words: 'a rugged tablet', about: 'a deck at the hip', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
            hub!.addVariant('cyberdeck - hovering 1', orb, { words: 'a glowing orb', about: 'a deck', suits: ['decoration'], credit: { text: 'Orb by Someone', licence: 'CC-BY-4.0' }, by: 'hubctl', reviewed: true });
            const me = (await call('GET', '/me', { cookie })).body;
            assert.match(me, /<h2>Your deck<\/h2>/);
            assert.match(me, /<strong>Chosen for you:<\/strong>/);
            assert.match(me, /<a href="\/me\/deck">Choose your deck<\/a>/);

            const page = await call('GET', '/me/deck', { cookie });
            assert.equal(page.status, 200);
            assert.match(page.headers['content-security-policy'] as string, /script-src 'self'/);
            assert.match(page.body, /<script type="module" src="\/web\/chooser\.js"><\/script>/);
            //  the default first, then none, then hovering decks before hip ones, by their models' names
            const names = [...page.body.matchAll(/<span class="chooser-name">([^<]*)<\/span>/g)].map(m => m[1]);
            assert.deepEqual(names, ['Chosen for you (carrying)', 'None', 'Orb', 'Sci-fi Tablet']);
            assert.match(page.body, /data-credit="Sci-fi Tablet by hirairmak, CC-BY-4\.0"/);
            assert.match(page.body, /<span class="chooser-source" data-for="cyberdeck - hip worn 1" hidden> \(<a href="https:\/\/skfb\.ly\/osryn" rel="nofollow noopener">its source<\/a>\)<\/span>/);

            assert.equal((await call('POST', '/me/deck', { cookie, form: { deck: 'cyberdeck - hip worn 1' } })).location, '/me/deck');
            assert.equal(new Profiles(registry.db).get(Alice)?.deckFrom, 'cyberdeck - hip worn 1');
            assert.match((await call('GET', '/me/deck', { cookie })).body, /Sci-fi Tablet \(carrying\)/);
            assert.match((await call('GET', '/me', { cookie })).body, /<strong>Sci-fi Tablet:<\/strong> a rugged tablet, worn at your hip/);
            await call('POST', '/me/deck', { cookie, form: { deck: 'none' } });
            assert.match((await call('GET', '/me', { cookie })).body, /<strong>None:<\/strong> you carry no deck/);
            await call('POST', '/me/deck', { cookie, form: { deck: 'auto' } });
            assert.equal(new Profiles(registry.db).get(Alice)?.deckFrom, null);
            assert.equal((await call('POST', '/me/deck', { cookie, form: { deck: 'lamp' } })).status, 400);
            //  where they plug in, beside it
            assert.match((await call('GET', '/me', { cookie })).body, /<option value="auto" selected>/);
            assert.equal((await call('POST', '/me/plug', { cookie, form: { plug: 'ear' } })).location, '/me#plug');
            assert.equal(new Profiles(registry.db).get(Alice)?.plug, 'ear');
            assert.match((await call('GET', '/me', { cookie })).body, /<option value="ear" selected>/);
            assert.equal((await call('POST', '/me/plug', { cookie, form: { plug: 'elbow' } })).status, 400);
            await call('POST', '/me/plug', { cookie, form: { plug: 'auto' } });
            assert.equal(new Profiles(registry.db).get(Alice)?.plug, null);
            //  signed out: to sign in
            assert.equal((await call('GET', '/me/deck')).location, '/signin');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

it("the hub's words in the reader's language (H39): the header, the frame and pages not found", async () => {
    const english = readFileSync(new URL('en.json', LocalesDir), 'utf8');
    const french = JSON.stringify({
        localeCode: 'fr',
        authors: ['A. Tester'],
        messages: {
            'nav.label': 'Les pages du hub',
            'nav.directory': 'Annuaire',
            'nav.signIn': 'Se connecter',
            'page.signOut': 'Se déconnecter',
            'page.notFound': 'Introuvable',
            'page.nothingHere': 'Rien ici.',
        },
    });
    await start(true, {}, null, null, {}, () => ({ strings: new Strings(new Map([['en', english], ['fr', french]])) }));

    const plain = await call('GET', '/');
    assert.match(plain.body, /<html lang="en"/);
    assert.match(plain.body, /aria-label="The hub(&#39;|&#x27;|')s pages"/);
    assert.match(plain.body, />Directory<\/a>/);

    const fr = { headers: { 'Accept-Language': 'fr-CA,fr;q=0.9,en;q=0.5' } };
    const home = await call('GET', '/', fr);
    assert.match(home.body, /<html lang="fr"/);
    assert.match(home.body, /aria-label="Les pages du hub"/);
    assert.match(home.body, />Annuaire<\/a>/);
    assert.match(home.body, />Se connecter<\/a>/);
    //  what French hasn't yet stays English
    assert.match(home.body, />Cyberspace<\/a>/);

    //  ?lang= for one page, over the browser's choice
    const asked = await call('GET', '/?lang=en', fr);
    assert.match(asked.body, /<html lang="en"/);
    assert.match(asked.body, />Directory<\/a>/);

    const missing = await call('GET', '/vendor/three/nothing-here', fr);
    assert.equal(missing.status, 404);
    assert.match(missing.body, /<title>Introuvable<\/title>/);
    assert.match(missing.body, /<p>Rien ici\.<\/p>/);

    //  the shared frame's own words, signed in
    const cookie = await signedIn({ did: SysopDid, handle: 'sysop.example' }, '/me');
    const me = await call('GET', '/me', { cookie, ...fr });
    assert.match(me.body, /<button>Se déconnecter<\/button>/);
    const meEn = await call('GET', '/me', { cookie });
    assert.match(meEn.body, /<button>Sign out<\/button>/);
});

describe('the session over https', () => {
    it("is believed only from the name no other site can set: a board's page can't plant one", async () => {
        const plain = await signedIn();
        const token = plain.split('=')[1]!;
        const https = { 'X-Forwarded-Proto': 'https' };
        const planted = await call('GET', '/bbs', { cookie: `hub_session=${token}`, headers: https });
        assert.equal(planted.status, 303);
        assert.equal(planted.location, '/signin');
        assert.equal((await call('GET', '/bbs', { cookie: `__Host-hub_session=${token}`, headers: https })).status, 200);
        //  whichever comes last
        assert.equal((await call('GET', '/bbs', { cookie: `__Host-hub_session=${token}; hub_session=planted`, headers: https })).status, 200);
    });
});

describe("a thing's model taken away and brought back (build_inspect.md §5, step 5)", () => {
    const Ann = 'did:plc:annannannannannannannann';
    const Bob = 'did:plc:bobbobbobbobbobbobbobbob';
    const crate = (wide: number, x = 0): Buffer => buildGlb({ materials: [{ name: 'Wood' }], meshes: [{ primitives: [{ ...box(wide, 1, 1), material: 0 }] }], nodes: [{ name: 'Crate', mesh: 0, translation: [x, 0.5, 0] }] });

    it('goes and comes by its builders alone, the credit kept, the thing drawn as it on the same spot', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'site-trips-'));
        try {
            let hub!: HubLooks;
            let store!: WorldStore;
            let world!: World;
            const more = { nodes: { enabled: true }, space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [10, 8], build: [Ann] }], building: { uploads: 'approve', uploadQuota: 2 * crate(1).length } } };
            await start(true, {}, null, null, more, (reg, config) => {
                hub = new HubLooks(join(dir, 'hub'), () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets));
                hub.addVariant('crate', crate(1), { words: 'a crate', about: 'a crate', suits: ['decoration'], credit: { text: 'Zed', licence: 'CC-BY-4.0', url: 'https://example.org/crate' }, by: 'hubctl', reviewed: true });
                hub.addVariant('idol', crate(1.5), { words: 'an idol', about: 'an idol', suits: ['decoration'], credit: { text: 'Yan', licence: 'CC-BY-ND-4.0' }, by: 'hubctl', reviewed: true });
                store = new WorldStore(reg.db);
                world = new World(store.configFor(config));
                const chat = new Proxy({}, { get: () => () => undefined });
                reg.add('annsnode', Ann, null, {}, 'node');
                reg.proxyOpened('annsnode', 'annsnode.node', null);
                const nodeFiles = new Proxy({ models: () => [], takesUploads: () => ['art'] } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => undefined) });
                return { nodeFiles, hubLooks: hub, worldLooks: new WorldLooks({ hub, files: null, slotsOf: () => ({}), maxBytes: () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets) }, dir), chat, world, worldStore: store };
            });
            const ann = await signedIn({ did: Ann, handle: 'ann.example' }, '/me');
            const bob = await signedIn({ did: Bob, handle: 'bob.example' }, '/me');
            world.enter(Ann);
            const thing = (look: string) => store.add('kind:decoration', 'garden', { kind: 'decoration', title: look, at: { x: 1, y: 0, z: 1 }, facing: 180, size: { x: 2, y: 2, z: 2 }, look: { name: look, n: 1 } }, Ann, 'made').id;
            const id = thing('crate');
            const data = () => store.instances('garden').find(i => i.id === id)!.data as { look: { name: string; n: number }; size: { x: number; y: number; z: number }; at: { x: number; y: number; z: number } };
            const back = (cookie: string, body: Buffer, q: Record<string, string> = {}) =>
                call('POST', `/space/model/back?${new URLSearchParams({ thing: id, size: 'file', ...q }).toString()}`, { cookie, raw: { body, type: 'model/gltf-binary' } });

            //  saved on their own node only by a link of their own
            const save = (cookie: string) => call('POST', '/space/model/save/nothing?in=art', { cookie });
            assert.deepEqual([(await save('')).status, (await save(ann)).status], [401, 404]);

            //  2 m wide, its middle half a metre to the model's left
            const r = await back(ann, crate(2, 0.5));
            assert.equal(r.status, 200, r.body);
            const now = data();
            assert.deepEqual([now.look, now.size, now.at], [{ name: 'crate - changed', n: 1 }, { x: 2, y: 1, z: 1 }, { x: 1.5, y: 0, z: 1 }]);
            const v = hub.variant('crate - changed', 1)!.variant;
            assert.deepEqual([v.credit.text, v.credit.licence, v.credit.url, v.right, v.status], ['Zed; changed by @ann.example', 'CC-BY-4.0', 'https://example.org/crate', 'licence', 'proposed']);
            //  again: the one before makes way, and the credit says it once
            assert.equal((await back(ann, crate(3))).status, 200);
            assert.deepEqual([data().look.n, hub.variant('crate - changed', 1)!.variant.status, hub.variant('crate - changed', 2)!.variant.credit.text], [2, 'withdrawn', 'Zed; changed by @ann.example']);
            //  as tall as the thing is
            assert.equal((await back(ann, crate(2), { size: 'thing' })).status, 200);
            assert.deepEqual(data().size, { x: 2, y: 1, z: 1 });
            //  the same file again, the other size: the one it has
            assert.equal((await back(ann, crate(2))).status, 200);
            assert.deepEqual([data().look.n, hub.variant('crate - changed', 3)!.variant.status], [3, 'proposed']);

            //  again and again: the last few are kept for Undo, not all of them
            for (let k = 0; k < 8; k++) {
                assert.equal((await back(ann, crate(4 + k / 10))).status, 200);
            }
            const kept = () => hub.variant('crate - changed', data().look.n)!.name.variants.map(x => [x.n, x.status]);
            assert.equal(data().look.n, 11);
            assert.deepEqual(kept().slice(-6), [...[6, 7, 8, 9, 10].map(n => [n, 'withdrawn']), [11, 'proposed']]);
            //  (older ones only where a kept version of the place has them)
            assert.ok(kept().every(([n]) => (n as number) > 5 || store.wears('crate - changed', n as number, true)));
            //  one that something else is drawn as stays up, and counts
            store.add('kind:decoration', 'garden', { ...data(), kind: 'decoration', title: 'copy' }, Ann, 'copied');
            assert.equal((await back(ann, crate(6))).status, 200);
            assert.deepEqual(kept().slice(-2), [[11, 'proposed'], [12, 'proposed']]);
            const at = data().look.n;

            //  not what isn't a model, nor another's, nor what may not be changed
            assert.match((await back(ann, Buffer.from('no model'))).body, /error/);
            assert.equal(data().look.n, at, 'left as it was');
            assert.equal((await back(bob, crate(4))).status, 403);
            assert.equal((await back('', crate(4))).status, 401);
            const idol = thing('idol');
            assert.match((await back(ann, crate(4), { thing: idol })).body, /may not be taken away: its licence is CC-BY-ND-4\.0/);
            assert.match((await back(ann, crate(4), { thing: 'i999' })).body, /error/);
            //  a link that's no one's
            assert.equal((await call('GET', '/space/model/out/nothing', { cookie: ann })).status, 404);
            assert.equal((await call('GET', '/space/model/out/nothing')).status, 401);
            assert.deepEqual(JSON.parse((await call('GET', '/space/model/mine', { cookie: ann })).body), { models: [], into: ['art'] });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
