//  A MUD as a system of its own (build_headed_leaves.md): a headed leaf,
//  listed where systems are, but nowhere only a board belongs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decide, type Decision } from '../src/frp_plugin.ts';
import { mudAgentConfig } from '../src/generate.ts';
import { BoardPlaces } from '../src/board_places.ts';
import { makeConfig } from '../src/config.ts';
import { MudKeys } from '../src/mud_keys.ts';
import { Registry } from '../src/registry.ts';
import { createSite } from '../src/site.ts';
import { World } from '../src/world.ts';
import { OtherSysopDid, SysopDid, testConfig, testRegistry } from './helpers.ts';

const Ana = SysopDid;
const Carl = 'did:plc:carlcarlcarlcarlcarlcarl';

describe('a MUD in the registry', () => {
    it('is a system, but no board', () => {
        const registry = testRegistry();
        registry.add('coolbbs', Ana);
        registry.add('anasnode', Ana, null, {}, 'node');
        const { bbs: mud, token } = registry.add('shadow', Ana, null, {}, 'mud', 'awake');
        assert.equal(mud.kind, 'mud');

        //  nowhere a board is
        assert.equal(registry.get('shadow'), null);
        assert.deepEqual(registry.list().map(b => b.name), ['coolbbs']);
        assert.deepEqual(registry.listForSysop(Ana).map(b => b.name), ['coolbbs']);
        assert.deepEqual(registry.bbsesOf(Ana).map(b => b.name), ['coolbbs']);
        assert.equal(registry.authenticateBoard('shadow', token), null);
        //  but where systems are, and its tunnel logs in
        assert.equal(registry.system('shadow')?.kind, 'mud');
        assert.equal(registry.system('anasnode'), null);
        assert.deepEqual(registry.systems().map(b => b.name), ['coolbbs', 'shadow']);
        assert.deepEqual(registry.systems(OtherSysopDid), []);
        assert.equal(registry.authenticate('shadow', token)?.name, 'shadow');
    });

    it('has an entrance with its portal, whose title and description its sysop sets', () => {
        const registry = testRegistry();
        registry.add('shadow', Ana, null, {}, 'mud', 'awake');
        registry.add('other', Ana, null, {}, 'mud');
        assert.deepEqual(registry.entrance('shadow'), { name: 'shadow', portal: 'awake', title: 'shadow', description: '' });
        assert.equal(registry.entrance('other')?.portal, 'main', 'the default portal');
        const set = registry.setEntrance('shadow', '  Seattle,\n2064  ', 'Neon and rain.');
        assert.deepEqual([set.title, set.description], ['Seattle, 2064', 'Neon and rain.']);
        assert.throws(() => registry.setEntrance('shadow', '', ''), /needs a title/);
        assert.throws(() => registry.setEntrance('shadow', 'x'.repeat(61), ''), /up to 60/);
        registry.add('coolbbs', Ana);
        assert.equal(registry.entrance('coolbbs'), null);
        assert.throws(() => registry.setEntrance('coolbbs', 'x', ''), /No MUD/);
        //  removing the MUD takes its entrance
        registry.remove('shadow');
        assert.equal(registry.entrance('shadow'), null);
    });

    it('checks the kind and the portal', () => {
        const registry = testRegistry();
        assert.throws(() => registry.add('shadow', Ana, null, {}, 'mud', 'Bad Portal'), { code: 'bad-portal' });
        assert.throws(() => registry.add('coolbbs', Ana, null, {}, 'bbs', 'main'), { code: 'bad-portal' });
        assert.throws(() => registry.add('what', Ana, null, {}, 'world' as never), { code: 'bad-kind' });
    });

    it("counts as one of a sysop's systems, applications too", () => {
        const registry = testRegistry(); //  three each
        registry.add('one', Ana);
        registry.add('two', Ana, null, {}, 'mud');
        registry.apply('three', Ana, null, {}, '', 'mud', 'door');
        assert.throws(() => registry.apply('four', Ana), { code: 'limit' });
        assert.throws(() => registry.add('four', Ana, null, {}, 'mud'), { code: 'limit' });
        //  approving keeps its portal
        const app = registry.applications(false, 'mud')[0]!;
        assert.deepEqual([app.name, app.portal], ['three', 'door']);
        registry.approve('three');
        assert.equal(registry.entrance('three')?.portal, 'door');
    });
});

describe('registry upgrade to schema 29', () => {
    it('drops the kind check and keeps every row, and what cascades from them', () => {
        const dir = mkdtempSync(join(tmpdir(), 'hub-reg29-'));
        const file = join(dir, 'hub.sqlite');
        //  a schema 28 registry: made by today's code, then given back the
        //  old tables with their CHECK, as a hub at 28 has them
        new Registry(file, { reservedNames: [], maxBbsPerSysop: 3 }).close();
        const old = new DatabaseSync(file);
        old.exec(`PRAGMA foreign_keys = OFF;
            DROP TABLE mud_entrance;
            DROP TABLE bbs;
            CREATE TABLE bbs (
                name TEXT PRIMARY KEY, sysop_did TEXT NOT NULL, bbs_did TEXT,
                state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'suspended')),
                state_reason TEXT, token_hash TEXT NOT NULL, created_at TEXT NOT NULL,
                web_port INTEGER NOT NULL DEFAULT 8080, ws_port INTEGER NOT NULL DEFAULT 8810,
                last_connected_at TEXT, last_disconnected_at TEXT,
                kind TEXT NOT NULL DEFAULT 'bbs' CHECK (kind IN ('bbs', 'node')));
            CREATE INDEX bbs_by_sysop ON bbs (sysop_did);
            DROP TABLE bbs_application;
            CREATE TABLE bbs_application (
                name TEXT PRIMARY KEY, sysop_did TEXT NOT NULL, bbs_did TEXT,
                web_port INTEGER NOT NULL, ws_port INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'rejected')),
                reason TEXT, decided_at TEXT,
                kind TEXT NOT NULL DEFAULT 'bbs' CHECK (kind IN ('bbs', 'node')));
            INSERT INTO bbs (name, sysop_did, token_hash, created_at, kind) VALUES
                ('test2', '${Ana}', 'x', 'then', 'bbs'), ('anasnode', '${Ana}', 'y', 'then', 'node');
            INSERT INTO bbs_application (name, sysop_did, web_port, ws_port, created_at) VALUES ('later', '${OtherSysopDid}', 8080, 8810, 'then');
            INSERT INTO tunnel_proxy (name, proxy, opened_at) VALUES ('test2', 'web', 'then');
            INSERT INTO node_list (node, listed_at) VALUES ('anasnode', 'then');
            PRAGMA user_version = 28;`);
        assert.throws(() => old.exec("INSERT INTO bbs (name, sysop_did, token_hash, created_at, kind) VALUES ('m', 'd', 't', 'c', 'mud')"));
        old.close();

        const registry = new Registry(file, { reservedNames: [], maxBbsPerSysop: 3 });
        assert.deepEqual(registry.leaves().map(b => `${b.name}:${b.kind}`), ['anasnode:node', 'test2:bbs']);
        assert.equal(registry.application('later')?.portal, null);
        assert.equal(registry.openProxies('test2'), 1, 'its open proxy is kept');
        assert.equal(
            (registry.db.prepare('SELECT COUNT(*) AS n FROM node_list').get() as { n: number }).n,
            1,
            "the node's list is kept"
        );
        //  a MUD can be added now
        registry.add('shadow', Ana, null, {}, 'mud');
        assert.equal(registry.system('shadow')?.kind, 'mud');
        //  and foreign keys still hold
        registry.remove('test2');
        assert.equal(registry.openProxies('test2'), 0);
        assert.equal((registry.db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys, 1);
        registry.close();

        //  opening it again changes nothing
        const again = new Registry(file, { reservedNames: [], maxBbsPerSysop: 3 });
        assert.deepEqual(again.leaves().map(b => b.name), ['anasnode', 'shadow']);
        again.close();
        rmSync(dir, { recursive: true, force: true });
    });
});

describe("a MUD's tunnel", () => {
    const registry = testRegistry();
    const { token } = registry.add('shadow', Ana, null, {}, 'mud', 'awake');
    const mudClients = (name: string) => 'shadow' === name;
    const run = (content: Record<string, unknown>): Decision => decide('NewProxy', content, { registry, mudClients });
    const mudProxy = (overrides: Record<string, unknown> = {}) => ({
        user: { user: 'shadow', metas: { token }, run_id: 'r1' },
        proxy_name: 'shadow.mud-awake',
        proxy_type: 'tcpmux',
        multiplexer: 'httpconnect',
        subdomain: 'shadow',
        route_by_http_user: 'awake',
        ...overrides,
    });
    const refused = (d: Decision, why: RegExp) => {
        assert.equal(d.reject, true);
        assert.match((d as { reject_reason: string }).reject_reason, why);
    };

    it('opens its one MUD route, for its portal, and is connected', () => {
        assert.equal(run(mudProxy()).reject, false);
        assert.equal(registry.system('shadow')?.connected, true);
        assert.deepEqual(registry.mudRoutes('shadow'), ['awake']);
    });

    it("opens nothing else: web paths, another portal, another's name", () => {
        refused(
            run({ ...mudProxy(), proxy_type: 'http', multiplexer: undefined, route_by_http_user: undefined, locations: ['/'] }),
            /not allowed for a MUD; only tcpmux/
        );
        refused(run(mudProxy({ route_by_http_user: 'other' })), /for its portal, "awake"/);
        refused(run(mudProxy({ subdomain: 'coolbbs' })), /not this BBS's/);
    });

    it('has an agent config with that route and nothing else', () => {
        const toml = mudAgentConfig(testConfig(), { name: 'shadow', token: 'secret', portal: 'awake', localPort: 18820 });
        assert.match(toml, /user = "shadow"/);
        assert.match(toml, /type = "tcpmux"/);
        assert.match(toml, /routeByHTTPUser = "awake"/);
        assert.match(toml, /localPort = 18820/);
        assert.doesNotMatch(toml, /type = "http"/);
        assert.equal(toml.match(/\[\[proxies\]\]/g)?.length, 1);
    });
});

describe("a MUD's entrance on the map, and the gate to it", () => {
    it('stands behind a door in the entryway, its portal letting players through while the MUD is active', async () => {
        const config = makeConfig({
            domain: 'hub.test',
            database: ':memory:',
            site: { publicUrl: 'https://hub.test' },
            space: {
                enabled: true,
                join: 'anyone',
                chat: { enabled: true },
                live: { enabled: true },
                places: [{ id: 'entry', title: 'The Entryway' }],
            },
            mudClients: { enabled: true },
        });
        const registry = new Registry(':memory:', config.registration);
        registry.add('shadow', Ana, null, {}, 'mud', 'awake');
        registry.setEntrance('shadow', 'Seattle, 2064', 'Neon and rain.');
        const world = new World(config);
        world.later = (_ms, fn) => fn();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0,
            setRooms() {}, holds: () => true,
        };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: () => null, endSession() {},
        };
        const at = { listRecords: async () => [] } as never;
        const boardPlaces = new BoardPlaces({ config, list: () => registry.list(), at, linked: () => true });
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, boardPlaces, mudKeys: new MudKeys(registry.db), log: () => {} });
        try {
            const entrance = world.place('shadow.entrance');
            assert.equal(entrance?.title, 'Seattle, 2064');
            assert.deepEqual(entrance?.portals?.map(p => `${p.board}:${p.name}`), ['shadow:awake']);
            assert.ok(world.entry.exits.some(e => 'shadow' === e.name && 'shadow.entrance' === e.to && 'shadow' === e.board));
            assert.equal(world.isOpen('shadow.entrance'), true);

            //  the gate lets a player through to its portal, and no other
            assert.equal(site.mudShut(Carl, 'shadow', 'awake'), null);
            assert.match(site.mudShut(Carl, 'shadow', 'other')!, /no portal called "other"/);
            //  suspended: shut, and its entrance closed
            registry.setState('shadow', 'suspended');
            assert.match(site.mudShut(Carl, 'shadow', 'awake')!, /isn't open on this hub/);
            assert.equal(world.isOpen('shadow.entrance'), false);
            registry.setState('shadow', 'active');
            //  the gate off: no MUD clients
            config.mudClients.enabled = false;
            assert.match(site.mudShut(Carl, 'shadow', 'awake')!, /doesn't take MUD clients/);
        } finally {
            site.close();
        }
    });
});
