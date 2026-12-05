//  Resource nodes' files on the hub (build_resource_nodes.md, decisions 5 to
//  8), against a stand-in node

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { checkNodeFile, NodeFiles } from '../src/node_files.ts';
import type { Registry } from '../src/registry.ts';
import type { WebSession } from '../src/signin.ts';
import { createSite, type SignInLike } from '../src/site.ts';
import { OtherSysopDid, SysopDid, testRegistry } from './helpers.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
//  a PNG's signature and header, as much as the hub reads of one
const png = (n: number) =>
    Buffer.concat([
        Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'),
        Buffer.from([n]),
    ]);
//  a PNG bigger than is fetched ahead of time
const bigPng = (n: number) => Buffer.concat([png(n), Buffer.alloc(300 * 1024, n)]);
const same = (a: Buffer | undefined, b: Buffer) => assert.ok(a && a.equals(b), 'the same bytes');

interface Fake {
    files: Map<string, Buffer>;
    listed: { path: string; sha256: string; size: number; type: string; for: string[] }[];
    asked: string[];
    down: boolean;
}

describe("resource nodes' files on the hub", () => {
    let registry: Registry;
    let dir: string;
    let fake: Fake;
    let clock: Date;
    let logs: string[];

    const add = (path: string, body: Buffer, type: string, forDids = [Ana]) => {
        fake.files.set(sha(body), body);
        fake.listed.push({ path, sha256: sha(body), size: body.length, type, for: forDids });
        return sha(body);
    };

    const hub = (cacheBytes = 1024 * 1024, maxListed = 100) =>
        new NodeFiles({
            config: makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true, cacheBytes, maxListed } }),
            registry,
            dir,
            now: () => clock,
            log: line => logs.push(line),
            fetch: async (node, path) => {
                fake.asked.push(`${node}${path}`);
                if (fake.down) {
                    throw new Error('connect ECONNREFUSED');
                }
                if ('/_node/files.json' === path) {
                    return Buffer.from(JSON.stringify({ node, files: fake.listed }));
                }
                const body = fake.files.get(path.slice('/_node/files/'.length));
                if (!body) {
                    throw new Error('the node answered 404');
                }
                return body;
            },
        });

    beforeEach(() => {
        registry = testRegistry();
        registry.add('anasnode', Ana, null, {}, 'node');
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        dir = mkdtempSync(join(tmpdir(), 'nodefiles-'));
        fake = { files: new Map(), listed: [], asked: [], down: false };
        clock = new Date('2026-12-04T12:00:00Z');
        logs = [];
    });

    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('reads a connected node\'s list, for its owner alone, and fetches small files ahead', async () => {
        const cat = add('art/cat.png', png(1), 'image/png');
        add('art/notes.txt', Buffer.from('hello'), 'text/plain');
        add('art/thing.bin', Buffer.from('x'), 'application/octet-stream');
        add('art/bens.png', png(2), 'image/png', [Ben]);
        fake.listed.push({ path: '../../etc', sha256: 'nope', size: 1, type: 'text/plain', for: [Ana] });
        const files = hub();
        await files.refresh();
        const listed = files.files('anasnode');
        assert.deepEqual(
            listed.map(f => [f.path, f.form, f.cached, f.problem]),
            [
                ['art/cat.png', 'image', true, null],
                ['art/notes.txt', 'text', true, null],
                ['art/thing.bin', null, false, "a kind of file the hub can't open yet"],
            ]
        );
        assert.equal(files.listState('anasnode').listedAt, clock.toISOString());
        assert.match(files.listState('anasnode').problem ?? '', /1 file was listed for someone other than its owner, and left out: .owner. in its node.json should be did:plc:/)
        assert.ok(existsSync(join(dir, cat)));

        //  its owner opens it; nobody else does
        const opened = await files.open(Ana, cat);
        assert.deepEqual(opened?.body, png(1));
        assert.equal(opened?.type, 'image/png');
        assert.equal(await files.open(Ben, cat), null);
        assert.equal(await files.open(Ana, sha(png(2))), null, "a file the node said was Ben's isn't listed");
        assert.equal((await files.open(Ana, sha(Buffer.from('hello'))))?.type, 'text/plain; charset=utf-8');
    });

    it("doesn't read a node that isn't connected, or is suspended, or isn't due", async () => {
        add('art/cat.png', png(1), 'image/png');
        const files = hub();
        registry.proxyClosed('anasnode', 'anasnode.node');
        await files.refresh();
        assert.equal(fake.asked.length, 0);
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        registry.setState('anasnode', 'suspended');
        await files.refresh();
        assert.equal(fake.asked.length, 0);
        registry.setState('anasnode', 'active');
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        await files.refresh();
        const read = fake.asked.length;
        assert.ok(read > 0);
        clock = new Date(clock.getTime() + 60_000);
        await files.refresh();
        assert.equal(fake.asked.length, read, 'not again within three minutes');
        clock = new Date(clock.getTime() + 3 * 60_000);
        await files.refresh();
        assert.ok(fake.asked.length > read);
    });

    it('fetches a bigger file when first opened, and refuses one that isn\'t what was listed', async () => {
        const big = bigPng(7);
        const bigSha = add('art/big.png', big, 'image/png');
        const fakePng = add('art/fake.png', Buffer.from('not a png at all'), 'image/png');
        const files = hub();
        await files.refresh();
        assert.equal(files.files('anasnode').find(f => f.sha256 === bigSha)?.cached, false, 'not ahead of time');
        same((await files.open(Ana, bigSha))?.body, big);
        assert.equal(await files.open(Ana, fakePng), null);
        assert.equal(files.files('anasnode').find(f => f.sha256 === fakePng)?.problem, 'not a PNG image');
        //  a node that sends other bytes than it listed
        const swapped = add('art/swapped.txt', Buffer.from('one'), 'text/plain');
        fake.files.set(swapped, Buffer.from('two'));
        clock = new Date(clock.getTime() + 4 * 60_000);
        await files.refresh();
        assert.equal(await files.open(Ana, swapped), null);
        assert.equal(files.files('anasnode').find(f => f.sha256 === swapped)?.problem, 'not the file its node listed');
    });

    it('keeps what was opened while the node is offline; the rest waits for it', async () => {
        const cat = add('art/cat.png', png(1), 'image/png');
        const big = add('art/big.png', bigPng(8), 'image/png');
        const files = hub();
        await files.refresh();
        registry.proxyClosed('anasnode', 'anasnode.node');
        fake.down = true;
        assert.deepEqual((await files.open(Ana, cat))?.body, png(1));
        assert.equal(await files.open(Ana, big), null);
        assert.equal(files.files('anasnode').length, 2, 'the list is kept');
    });

    it('lets the least recently used go past the limit, and what the node no longer lists', async () => {
        const one = add('a/one.png', bigPng(1), 'image/png');
        const two = add('a/two.png', bigPng(2), 'image/png');
        const three = add('a/three.png', bigPng(3), 'image/png');
        const files = hub(700 * 1024);
        await files.refresh();
        await files.open(Ana, one);
        clock = new Date(clock.getTime() + 1000);
        await files.open(Ana, two);
        clock = new Date(clock.getTime() + 1000);
        await files.open(Ana, one);
        clock = new Date(clock.getTime() + 1000);
        await files.open(Ana, three);
        const cached = files.files('anasnode').filter(f => f.cached).map(f => f.sha256).sort();
        assert.deepEqual(cached, [one, three].sort(), 'two, the least recently used, went');
        assert.ok(!existsSync(join(dir, two)));

        fake.listed = fake.listed.filter(f => f.sha256 !== one);
        clock = new Date(clock.getTime() + 4 * 60_000);
        await files.refresh();
        assert.ok(!existsSync(join(dir, one)), 'no longer listed, no longer kept');
        assert.equal(await files.open(Ana, one), null);
    });

    it('keeps no more than the hub allows a node to list, and forgets a removed node', async () => {
        for (let i = 0; i < 5; i++) {
            add(`a/${i}.txt`, Buffer.from(`file ${i}`), 'text/plain');
        }
        const files = hub(1024 * 1024, 3);
        await files.refresh();
        assert.equal(files.files('anasnode').length, 3);
        assert.match(files.listState('anasnode').problem ?? '', /more than the 3 files/);
        registry.remove('anasnode');
        files.prune();
        assert.deepEqual(readdirSync(dir), []);
    });

    it('are served on the site to their owner alone, the same 404 for anyone else', async () => {
        const cat = add('art/cat.png', png(1), 'image/png');
        add('art/thing.bin', Buffer.from('x'), 'application/octet-stream');
        const glb = add('models/still.glb', readFileSync(join(import.meta.dirname, 'fixtures', 'models', 'still.glb')), 'model/gltf-binary');
        const ans = add('art/hi.ans', Buffer.from('[1;31mHi[0m'), 'text/x-ansi');
        const files = hub();
        await files.refresh();
        const expires = Date.now() + 3_600_000;
        const sessions = new Map<string, WebSession>([
            ['ana', { did: Ana, handle: 'ana.example', expiresAt: expires }],
            ['ben', { did: Ben, handle: 'ben.example', expiresAt: expires }],
        ]);
        const signin = {
            start: async () => '',
            finish: async () => {
                throw new Error('not used');
            },
            createSession: () => '',
            session: (t: string | undefined) => (t && sessions.get(t)) || null,
            endSession: () => {},
        } as unknown as SignInLike;
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true } });
        const site = createSite({ config, registry, signin, nodeFiles: files });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', r));
        const port = (site.address() as AddressInfo).port;
        const get = (path: string, session?: string): Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }> =>
            new Promise((resolve, reject) => {
                request(
                    { host: '127.0.0.1', port, path, agent: false, headers: session ? { Cookie: `hub_session=${session}` } : {} },
                    res => {
                        const chunks: Buffer[] = [];
                        res.on('data', c => chunks.push(c));
                        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
                    }
                )
                    .on('error', reject)
                    .end();
            });
        try {
            const mine = await get(`/node/files/${cat}`, 'ana');
            assert.equal(mine.status, 200);
            assert.ok(mine.body.equals(png(1)));
            assert.equal(mine.headers['cache-control'], 'private, no-store');
            assert.equal(mine.headers['x-content-type-options'], 'nosniff');
            assert.match(String(mine.headers['content-security-policy']), /sandbox/);
            assert.equal((await get(`/node/files/${cat}`, 'ben')).status, 404);
            assert.equal((await get(`/node/files/${cat}`)).status, 404);
            assert.equal((await get(`/assets/${cat}`, 'ana')).status, 404, 'never at the public address');

            const list = JSON.parse((await get('/node/files.json', 'ana')).body.toString()) as {
                nodes: { name: string; files: { path: string; url: string | null }[] }[];
            };
            assert.deepEqual(
                list.nodes.map(n => [n.name, n.files.map(f => [f.path, f.url])]),
                [['anasnode', [['art/cat.png', `/node/files/${cat}`], ['art/hi.ans', `/node/files/${ans}`], ['art/thing.bin', null], ['models/still.glb', `/node/files/${glb}`]]]]
            );
            //  a model in the hub's viewer, for its owner alone
            const model = await get(`/node/model/${glb}`, 'ana');
            assert.equal(model.status, 200);
            assert.match(model.body.toString(), new RegExp(`data-model="/node/files/${glb}"`));
            assert.match(model.body.toString(), /Only you see it/);
            assert.equal((await get(`/node/model/${glb}`, 'ben')).status, 404);
            assert.equal((await get(`/node/model/${cat}`, 'ana')).status, 404, 'a picture is no model');
            //  ANSI art as plain text, for the panel
            const art = await get(`/node/files/${ans}?as=text`, 'ana');
            assert.equal(art.status, 200);
            assert.equal(art.headers['content-type'], 'text/plain; charset=utf-8');
            assert.match(art.body.toString(), /Hi/);
            assert.doesNotMatch(art.body.toString(), //);

            const bens = JSON.parse((await get('/node/files.json', 'ben')).body.toString()) as { nodes: unknown[] };
            assert.deepEqual(bens.nodes, []);
            assert.equal((await get('/node/files.json')).status, 401);
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });

    it('checks each form', () => {
        const check = (b: Buffer, type: string) => checkNodeFile(b, sha(b), b.length, type);
        assert.equal(check(png(1), 'image/png'), null);
        assert.equal(check(png(1), 'image/jpeg'), 'not a JPEG image');
        assert.equal(check(Buffer.from('café'), 'text/plain'), null);
        assert.equal(check(Buffer.from([0xff, 0xfe]), 'text/plain'), 'not UTF-8 text');
        assert.equal(check(Buffer.from('a\u0000b'), 'text/plain'), 'not text');
        assert.equal(check(Buffer.from('\u001b[1;31mHi'), 'text/x-ansi'), null);
        assert.match(check(Buffer.from('glTF nope'), 'model/gltf-binary') ?? '', /not a model/);
        assert.equal(check(Buffer.from('x'), 'application/zip'), "a kind of file the hub can't open");
    });
});
