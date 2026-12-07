//  Leaves of two kinds (resource_node.md §1.1; build_resource_nodes.md,
//  step 1): a resource node shares a board's name, token, tunnel, states
//  and bans, but is nowhere a board is shown, and its tunnel serves the
//  hub alone

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { request, type Server } from 'node:http';
import { decide, type Decision } from '../src/frp_plugin.ts';
import { nodeAgentConfig } from '../src/generate.ts';
import { buildState } from '../src/live.ts';
import { makeConfig } from '../src/config.ts';
import { Presence } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { createControlServer } from '../src/server.ts';
import { OtherSysopDid, SysopDid, testConfig, testRegistry } from './helpers.ts';

const Ana = SysopDid;

describe('a resource node in the registry', () => {
    it('is a leaf, but no board: found only when leaves are asked for', () => {
        const registry = testRegistry();
        registry.add('coolbbs', Ana);
        const { bbs: node, token } = registry.add('anasnode', Ana, null, {}, 'node');
        assert.equal(node.kind, 'node');
        assert.equal(registry.mustGet('coolbbs').kind, 'bbs');

        assert.equal(registry.get('anasnode'), null);
        assert.deepEqual(registry.list().map(b => b.name), ['coolbbs']);
        assert.deepEqual(registry.listForSysop(Ana).map(b => b.name), ['coolbbs']);
        assert.deepEqual(registry.bbsesOf(Ana).map(b => b.name), ['coolbbs']);
        assert.throws(() => registry.mustGet('anasnode'), /No BBS/);

        assert.equal(registry.getLeaf('anasnode')?.kind, 'node');
        assert.deepEqual(registry.leaves().map(b => b.name), ['anasnode', 'coolbbs']);
        assert.deepEqual(registry.leaves('node').map(b => b.name), ['anasnode']);
        assert.deepEqual(registry.leavesOf(Ana).map(b => b.name), ['anasnode', 'coolbbs']);

        //  its tunnel's token works; what only a board may do, doesn't
        assert.equal(registry.authenticate('anasnode', token)?.name, 'anasnode');
        assert.equal(registry.authenticateBoard('anasnode', token), null);
    });

    it('shares names with boards: neither takes the other\'s', () => {
        const registry = testRegistry();
        registry.add('coolbbs', Ana);
        registry.add('anasnode', Ana, null, {}, 'node');
        assert.throws(() => registry.add('anasnode', OtherSysopDid), /already registered/);
        assert.throws(() => registry.add('coolbbs', OtherSysopDid, null, {}, 'node'), /already registered/);
        registry.remove('anasnode');
        assert.throws(() => registry.add('anasnode', OtherSysopDid), /removed lately/);
    });

    it("doesn't count against a sysop's boards", () => {
        const registry = testRegistry();
        registry.add('one', Ana);
        registry.add('two', Ana);
        registry.add('anasnode', Ana, null, {}, 'node');
        registry.add('three', Ana);
        assert.throws(() => registry.add('four', Ana), /allows 3/);
    });

    it('is suspended, given a new token, removed and banned as a board is', () => {
        const registry = testRegistry();
        const { token } = registry.add('anasnode', Ana, null, {}, 'node');
        assert.equal(registry.setState('anasnode', 'suspended', 'why').state, 'suspended');
        assert.equal(registry.authenticate('anasnode', token), null);
        registry.setState('anasnode', 'active');
        const next = registry.rotateToken('anasnode');
        assert.equal(registry.authenticate('anasnode', token), null);
        assert.equal(registry.authenticate('anasnode', next)?.name, 'anasnode');

        registry.add('coolbbs', Ana);
        const { removed } = registry.banDid(Ana, 'spam');
        assert.deepEqual(removed.sort(), ['anasnode', 'coolbbs']);
        assert.equal(registry.getLeaf('anasnode'), null);
    });

    it('comes to an older registry: its boards stay boards', () => {
        const dir = mkdtempSync(join(tmpdir(), 'leafkinds-'));
        try {
            const path = join(dir, 'hub.sqlite');
            //  a registry as schema 23 left it, without the kind column
            const old = new DatabaseSync(path);
            old.exec(`CREATE TABLE bbs (
                name TEXT PRIMARY KEY, sysop_did TEXT NOT NULL, bbs_did TEXT,
                state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'suspended')),
                state_reason TEXT, token_hash TEXT NOT NULL, created_at TEXT NOT NULL,
                web_port INTEGER NOT NULL DEFAULT 8080, ws_port INTEGER NOT NULL DEFAULT 8810,
                last_connected_at TEXT, last_disconnected_at TEXT);
                INSERT INTO bbs (name, sysop_did, token_hash, created_at) VALUES ('coolbbs', '${Ana}', 'x', '2026-12-01T00:00:00Z');
                PRAGMA user_version = 23;`);
            old.close();
            const registry = new Registry(path, testConfig().registration);
            assert.equal(registry.get('coolbbs')?.kind, 'bbs');
            assert.equal(registry.add('anasnode', Ana, null, {}, 'node').bbs.kind, 'node');
            assert.ok((registry.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version >= 24);
            registry.close();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('asking for a resource node', () => {
    it("waits apart from boards' applications, one node each, and is approved as a node", () => {
        const registry = testRegistry();
        registry.apply('coolbbs', Ana);
        registry.apply('anasnode', Ana, null, {}, 'a folder of art', 'node');
        assert.deepEqual(registry.applications().map(a => a.name), ['coolbbs']);
        assert.deepEqual(registry.applications(false, 'node').map(a => [a.name, a.kind, a.note]), [['anasnode', 'node', 'a folder of art']]);
        assert.deepEqual(registry.applicationsFor(Ana).map(a => a.name), ['coolbbs']);
        assert.deepEqual(registry.applicationsFor(Ana, 'node').map(a => a.name), ['anasnode']);
        assert.throws(() => registry.apply('anasother', Ana, null, {}, '', 'node'), /already has a node/);
        assert.throws(() => registry.add('anasother', Ana, null, {}, 'node'), /already has a node/);

        assert.equal(registry.approve('anasnode').kind, 'node');
        assert.equal(registry.get('anasnode'), null);
        assert.throws(() => registry.add('anasother', Ana, null, {}, 'node'), /already has a node/);
        //  a board's application isn't held up by the node
        assert.equal(registry.approve('coolbbs').kind, 'bbs');
    });

    it("follows the hub's count, none at all included", () => {
        const two = new Registry(':memory:', { ...testConfig().registration, maxNodesPerPerson: 2 });
        two.add('one', Ana, null, {}, 'node');
        two.add('two', Ana, null, {}, 'node');
        assert.throws(() => two.add('three', Ana, null, {}, 'node'), /allows 2/);
        const none = new Registry(':memory:', { ...testConfig().registration, maxNodesPerPerson: 0 });
        assert.throws(() => none.add('one', Ana, null, {}, 'node'), /takes no nodes/);
    });

    it("gets an agent config with one proxy, to /_node/ and its XRPC names on the node's own port", () => {
        const text = nodeAgentConfig(testConfig(), { name: 'anasnode', token: 'hub_x' });
        assert.match(text, /user = "anasnode"/);
        assert.equal(text.match(/\[\[proxies\]\]/g)?.length, 1);
        assert.match(text, /locations = \[ ?"\/_node\/", "\/xrpc\/nexus\.cyberspace\." ?\]/);
        assert.ok(text.includes('metadatas.protocol = "tunnel=1.0"'), 'the tunnel protocol it speaks');
        assert.match(text, /localPort = 8830/);
        assert.match(text, /subdomain = "anasnode"/);
    });
});

describe("a resource node's tunnel", () => {
    const registry = testRegistry();
    const { token } = registry.add('anasnode', Ana, null, {}, 'node');
    const boardToken = registry.add('coolbbs', OtherSysopDid).token;
    const run = (content: Record<string, unknown>): Decision => decide('NewProxy', content, { registry });
    const nodeProxy = (overrides: Record<string, unknown> = {}) => ({
        user: { user: 'anasnode', metas: { token }, run_id: 'r1' },
        proxy_name: 'anasnode.node',
        proxy_type: 'http',
        subdomain: 'anasnode',
        locations: ['/_node/'],
        ...overrides,
    });
    const refused = (d: Decision, why: RegExp) => {
        assert.equal(d.reject, true);
        assert.match((d as { reject_reason: string }).reject_reason, why);
    };

    it('logs in, and opens its one proxy, at /_node/ and its XRPC names', () => {
        assert.equal(decide('Login', { user: 'anasnode', metas: { token, protocol: 'tunnel=1.0' } }, { registry }).reject, false);
        assert.equal(run(nodeProxy()).reject, false);
        assert.equal(run(nodeProxy({ locations: ['/_node/', '/xrpc/nexus.cyberspace.'] })).reject, false);
        refused(run(nodeProxy({ locations: ['/xrpc/nexus.cyberspace.'] })), /nothing else/);
        refused(run(nodeProxy({ locations: ['/_node/', '/_node/'] })), /nothing else/);
        assert.equal(registry.getLeaf('anasnode')?.connected, true);
    });

    it("opens nothing a board's agent would: other paths, WebSockets, MUD routes, others' names", () => {
        refused(run(nodeProxy({ locations: ['/assets/'] })), /and nothing else/);
        refused(run(nodeProxy({ locations: ['/ws'] })), /and nothing else/);
        refused(run(nodeProxy({ locations: ['/_node/', '/assets/'] })), /nothing else/);
        refused(run(nodeProxy({ locations: ['/'] })), /nothing else/);
        refused(run(nodeProxy({ locations: [] })), /nothing else/);
        refused(run(nodeProxy({ subdomain: 'coolbbs' })), /not this node's/);
        refused(
            run(nodeProxy({ proxy_type: 'tcpmux', multiplexer: 'httpconnect', route_by_http_user: 'awakemud', locations: undefined })),
            /multiplexer is not allowed/
        );
        refused(run(nodeProxy({ proxy_type: 'tcpmux' })), /not allowed for a node; only http/);
        refused(run(nodeProxy({ custom_domains: ['evil.example'] })), /custom_domains is not allowed/);
    });

    it("and a board can't serve a node's path", () => {
        refused(
            run({
                user: { user: 'coolbbs', metas: { token: boardToken }, run_id: 'r2' },
                proxy_name: 'coolbbs.web',
                proxy_type: 'http',
                subdomain: 'coolbbs',
                locations: ['/_node/'],
            }),
            /Path \/_node\/ is not one a BBS may serve/
        );
    });
});

describe('a resource node, seen from outside', () => {
    let server: Server;
    let port: number;
    const registry = testRegistry();
    registry.add('coolbbs', Ana);
    registry.add('anasnode', Ana, null, {}, 'node');
    registry.setBbsDid('coolbbs', 'did:plc:cccccccccccccccccccccccc');

    before(async () => {
        server = createControlServer({ config: testConfig(), registry, log: () => {} });
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        port = (server.address() as AddressInfo).port;
    });
    after(() => new Promise(r => server.close(r)));

    const status = (path: string): Promise<number> =>
        new Promise((resolve, reject) => {
            request({ host: '127.0.0.1', port, path, agent: false }, res => {
                res.resume();
                resolve(res.statusCode ?? 0);
            })
                .on('error', reject)
                .end();
        });

    it('gets no certificate for its name', async () => {
        assert.equal(await status('/tls/allowed?domain=coolbbs.hub.test'), 200);
        assert.equal(await status('/tls/allowed?domain=anasnode.hub.test'), 404);
    });

    it("isn't on the map", () => {
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', space: { enabled: true } });
        const profiles = new Profiles(registry.db);
        const presence = new Presence(registry, config, profiles);
        const state = buildState({ config, registry, presence, profiles });
        const leaves = state.entities.filter(e => 'leaf' === e.type).map(e => e.id);
        assert.deepEqual(leaves, ['leaf:coolbbs']);
    });
});
