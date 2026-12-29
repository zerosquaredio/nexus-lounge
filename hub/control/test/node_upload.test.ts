//  Files someone puts on their own node from its page (node_upload.ts):
//  the hub's checks, and the whole way with the node's own program

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { makeConfig } from '../src/config.ts';
import { NodeAccepts, nodeFilesView } from '../src/node_page.ts';
import { NodeFiles } from '../src/node_files.ts';
import { NodeUploads } from '../src/node_upload.ts';
import { throughTunnel } from '../src/tunnel_fetch.ts';
import { makeConfig as nodeConfig, type NodeConfig } from '../../../node/src/config.ts';
import { AddedKinds, Files } from '../../../node/src/files.ts';
import { Inbox } from '../../../node/src/inbox.ts';
import { createNodeServer } from '../../../node/src/server.ts';
import { checkOutput } from './lexicon_check.ts';
import { OtherSysopDid as Ben, SysopDid as Ana, testRegistry } from './helpers.ts';

const Words = Buffer.from('Once upon a time');

describe('files put on one’s own node from the hub’s page', () => {
    let dir: string;
    let registry: ReturnType<typeof testRegistry>;
    let node: Server;
    let nc: NodeConfig;
    let nodeFiles: NodeFiles;
    let now: number;
    let links: string[];
    let fetchedBy: string;
    let rescan: () => Promise<void>;
    const make = (more: object = {}) => new NodeUploads({ config: makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true, ...more } }), registry, files: nodeFiles, now: () => now });

    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'node-up-'));
        for (const d of ['writing/old', 'pictures', 'cache']) {
            mkdirSync(join(dir, d), { recursive: true });
        }
        now = Date.UTC(2026, 11, 25, 12);
        links = [];
        fetchedBy = 'anasnode';
        registry = testRegistry();
        registry.add('anasnode', Ana, null, {}, 'node');
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        nc = nodeConfig({ name: 'anasnode', domain: 'hub.test', owner: Ana, folders: [{ name: 'writing', path: join(dir, 'writing'), uploads: true }, { name: 'pictures', path: join(dir, 'pictures') }] });
        const files = new Files(nc.folders);
        await files.scan();
        rescan = () => files.scan();
        //  the node fetches its copy from the hub, as over https
        const inbox = new Inbox(nc, {
            get: async url => {
                const token = url.pathname.split('/').pop()!;
                links.push(token);
                const body = await nodeFiles.delivered(token, fetchedBy);
                return { status: body ? 200 : 404, location: null, type: '', body: body ?? Buffer.alloc(0) };
            },
            disk: async () => 1e12,
        });
        node = createNodeServer(nc, files, () => {}, null, null, null, inbox, null, () => files.scan());
        await new Promise<void>(r => node.listen(0, '127.0.0.1', r));
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true }, tunnel: { vhostHttpPort: (node.address() as AddressInfo).port } });
        nodeFiles = new NodeFiles({ config, registry, dir: join(dir, 'cache'), fetch: throughTunnel(config, { protocol: 'node', who: 'the node', silentMs: 5000 }) });
        await nodeFiles.refresh();
    });
    afterEach(() => {
        node.close();
        node.closeAllConnections();
        rmSync(dir, { recursive: true, force: true });
    });

    const req = (body: Buffer, length: number | null = body.length) =>
        Object.assign(Readable.from([body]), { headers: null === length ? {} : { 'content-length': String(length) } }) as unknown as IncomingMessage;
    it('may be files the hub made, where the node takes them (model_trips.ts)', async () => {
        const up = make();
        assert.deepEqual(up.folders(Ana), ['writing']);
        assert.equal(up.folders(Ben), null, 'no node');
        assert.equal(up.away(Ana), false);
        assert.equal(make({ uploadMB: 0 }).folders(Ana), null, 'none passed on');
        const save = (into: string, last = true) => up.keep(Ana, { into, name: 'crate.glb', size: Words.length, last }, async () => Words);
        assert.deepEqual(await save('writing'), { status: 200, body: { kept: 'writing/crate.glb' } });
        assert.deepEqual(readFileSync(join(dir, 'writing', 'crate.glb')), Words);
        assert.deepEqual((await save('writing')).body, { kept: 'writing/crate.glb' }, 'the same again: kept once');
        assert.equal((await save('pictures')).status, 403);
        //  worked on there: its owner's asking has the list read again at once
        const listed = () => nodeFiles.files('anasnode').find(f => 'writing/crate.glb' === f.path)!.size;
        writeFileSync(join(dir, 'writing', 'crate.glb'), 'worked on since');
        await rescan();
        assert.equal(listed(), Words.length);
        await nodeFiles.readOwn(Ben);
        assert.equal(listed(), Words.length, 'no one else has it read');
        await nodeFiles.readOwn(Ana);
        assert.equal(listed(), 15);
        registry.proxyClosed('anasnode', 'anasnode.node');
        assert.equal(up.folders(Ana), null, 'not connected');
        assert.deepEqual([up.away(Ana), up.away(Ben), make({ uploadMB: 0 }).away(Ana)], [true, false, false]);
    });

    const put = (up: NodeUploads, into: string, name: string, did = Ana, body = Words) => up.take(req(body), did, new URLSearchParams({ in: into, name, last: '1' }));

    it('are kept there, checked, and listed at once; the link was for that one file, once', async () => {
        assert.deepEqual(nodeFiles.takesUploads('anasnode'), ['writing']);
        const up = make();
        assert.deepEqual(await put(up, 'writing', 'story.txt'), { status: 200, body: { kept: 'writing/story.txt' } });
        assert.deepEqual(readFileSync(join(dir, 'writing', 'story.txt')), Words);
        assert.deepEqual(nodeFiles.files('anasnode').map(f => f.path), ['writing/story.txt'], 'the hub has read its list again');
        assert.deepEqual((await put(up, 'writing/old', 'story.txt')).body, { kept: 'writing/old/story.txt' });
        assert.deepEqual((await put(up, 'writing', 'story.txt', Ana, Buffer.from('Another'))).body, { kept: 'writing/story (2).txt' });
        assert.deepEqual(readFileSync(join(dir, 'writing', 'story.txt')), Words, 'never replaced');
        assert.equal(await nodeFiles.delivered(links[0]!, 'anasnode'), null, 'spent');
        assert.equal(readdirSync(join(dir, 'cache')).some(f => /upload/.test(f)), false);
    });

    it('go only where the node’s owner allows, and only from them', async () => {
        const up = make();
        for (const into of ['pictures', '', 'nowhere', '../writing', '@dropbox', 'Writing']) {
            assert.equal((await put(up, into, 'story.txt')).status, 403, into);
        }
        assert.equal((await put(up, 'writing', 'story.txt', Ben)).status, 403, 'Ben has no node, and not hers');
        //  the hub let it by, but the node looks again
        for (const into of ['writing/../pictures', 'writing/none']) {
            assert.equal((await put(up, into, 'story.txt')).status, 422, into);
        }
        const run = await put(up, 'writing', 'story.exe');
        assert.equal(run.status, 422);
        assert.match((run.body as { error: string }).error, /not a kind of file this node takes/);
        //  stopped on the node since the hub last read its list
        delete nc.folders[0]!.uploads;
        assert.match(((await put(up, 'writing', 'story.txt')).body as { error: string }).error, /takes no files/);
        assert.deepEqual(readdirSync(join(dir, 'writing')), ['old']);
        assert.deepEqual(readdirSync(join(dir, 'pictures')), []);
        nc.folders[0]!.uploads = true;
        //  a link used by another node gives it nothing
        fetchedBy = 'bensnode';
        assert.equal((await put(up, 'writing', 'story.txt')).status, 422);
        registry.setState('anasnode', 'suspended', 'for a test');
        assert.equal((await put(up, 'writing', 'story.txt')).status, 403, 'a suspended node');
    });

    it('are held to a size, a day’s worth, and one at a time from each person', async () => {
        const up = make({ uploadMB: 1, uploadDayMB: 2 });
        const big = Buffer.alloc(1024 * 1024);
        const q = new URLSearchParams({ in: 'writing', name: 'a.txt' });
        assert.equal((await up.take(req(big, big.length + 1), Ana, q)).status, 413);
        assert.equal((await up.take(req(big, null), Ana, q)).status, 413, 'no size said');
        const [first, second] = await Promise.all([put(up, 'writing', 'a.txt', Ana, big), put(up, 'writing', 'b.txt', Ana, big)]);
        assert.equal(first.status, 200);
        assert.equal(second.status, 503);
        assert.equal((await put(up, 'writing', 'b.txt', Ana, big)).status, 200);
        assert.equal((await put(up, 'writing', 'c.txt')).status, 429);
        now += 24 * 3600_000;
        assert.equal((await put(up, 'writing', 'c.txt')).status, 200, 'the next day');
        assert.equal((await put(make({ uploadMB: 0 }), 'writing', 'd.txt')).status, 404, 'a hub that takes none');
        assert.throws(() => makeConfig({ domain: 'hub.test', nodes: { uploadMB: 9999 } }), /uploadMB/);
    });

    it('are answered as the node protocol says', async () => {
        const port = (node.address() as AddressInfo).port;
        const ask = async (path: string) =>
            JSON.parse((await throughTunnel(makeConfig({ domain: 'hub.test', tunnel: { vhostHttpPort: port } }), { protocol: 'node', who: 'the node', silentMs: 5000 })('anasnode', path, 1e6)).toString()) as unknown;
        checkOutput('nexus.cyberspace.node.listFiles', await ask('/xrpc/nexus.cyberspace.node.listFiles'));
        const refused = await ask(`/xrpc/nexus.cyberspace.node.receiveFile?token=${'a'.repeat(32)}&sha256=${'b'.repeat(64)}&size=1&name=a.txt&from=anasnode&owner=${Ana}&into=pictures`);
        checkOutput('nexus.cyberspace.node.receiveFile', refused);
        assert.equal((refused as { accepted: boolean }).accepted, false);
    });

    it('are of the kinds the node takes, as the page offers', () => {
        assert.deepEqual(NodeAccepts.split(',').sort(), [...AddedKinds].sort());
    });

    it('have a place on the page only where they’d be taken', () => {
        const view = (folder: string, adds: object = {}) => nodeFilesView([], new URLSearchParams({ in: folder }), { folders: ['writing', 'a b'], maxMB: 64, connected: true, ...adds });
        assert.match(view('writing'), /id="node-add"[^>]*data-in="writing"/);
        assert.match(view('writing'), /Nothing in it yet/);
        assert.match(view(''), /in=a\+b/, 'folders with nothing in them are shown');
        for (const page of [view(''), view('writing', { connected: false }), view('writing', { maxMB: 0 }), view('writing', { folders: ['other'] })]) {
            assert.doesNotMatch(page, /id="node-add"/);
        }
        assert.equal(nodeFilesView([], new URLSearchParams()), '');
    });
});
