//  What someone says of the files on their own node, on its page
//  (node_describe.ts): the hub's checks, and the whole way with the node's
//  own program

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { changesIn, NodeDescribes } from '../src/node_describe.ts';
import { fileAbout } from '../src/node_about.ts';
import { NodeFiles } from '../src/node_files.ts';
import { DescribePath, HideTagPath, nodeFilesView } from '../src/node_page.ts';
import { throughTunnel } from '../src/tunnel_fetch.ts';
import { Abouts } from '../../../node/src/about.ts';
import { makeConfig as nodeConfig } from '../../../node/src/config.ts';
import { Corrections } from '../../../node/src/corrections.ts';
import { Files } from '../../../node/src/files.ts';
import { createNodeServer } from '../../../node/src/server.ts';
import { checkOutput } from './lexicon_check.ts';
import { OtherSysopDid as Ben, SysopDid as Ana, testRegistry } from './helpers.ts';

const form = (o: Record<string, string>) => new URLSearchParams(o);

describe('what one says of the files on one’s own node', () => {
    let dir: string;
    let registry: ReturnType<typeof testRegistry>;
    let node: Server;
    let nodeFiles: NodeFiles;
    let describes: NodeDescribes;
    let abouts: Abouts | null;
    const File = 'art/doors/a.png';
    const now = () => nodeFiles.files('anasnode').find(f => f.path === File)!;
    const say = (more: Record<string, string>, did = Ana) => describes.take(DescribePath, did, form({ file: File, sha256: now().sha256, ...more }));

    const start = async (keeps = true) => {
        const nc = nodeConfig({ name: 'anasnode', domain: 'hub.test', owner: Ana, folders: [{ name: 'art', path: join(dir, 'art') }] });
        const files = new Files(nc.folders);
        await files.scan();
        const own = new Corrections(join(dir, 'data', 'corrections.json'));
        await own.load();
        abouts = new Abouts(join(dir, 'data', 'about.json'), () => {}, keeps ? own : null);
        await abouts.learn(files);
        node = createNodeServer(nc, files, () => {}, null, null, null, null, null, null, abouts);
        await new Promise<void>(r => node.listen(0, '127.0.0.1', r));
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true }, tunnel: { vhostHttpPort: (node.address() as AddressInfo).port } });
        nodeFiles = new NodeFiles({ config, registry, dir: join(dir, 'cache'), fetch: throughTunnel(config, { protocol: 'node', who: 'the node', silentMs: 5000 }) });
        await nodeFiles.refresh();
        describes = new NodeDescribes({ config, registry, files: nodeFiles });
    };
    const stop = () => {
        node.close();
        node.closeAllConnections();
    };

    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'node-say-'));
        mkdirSync(join(dir, 'art', 'doors'), { recursive: true });
        writeFileSync(join(dir, 'art', 'doors', 'a.png'), 'a picture');
        registry = testRegistry();
        registry.add('anasnode', Ana, null, {}, 'node');
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        await start();
    });
    afterEach(() => {
        stop();
        rmSync(dir, { recursive: true, force: true });
    });

    it('is only what they changed on the form', () => {
        assert.deepEqual(changesIn(form({ title: 'A', 'was-title': 'A', by: '', 'was-by': 'Bo', tags: 'Sci Fi, door,,DOOR', 'was-tags': 'door, art' })), [['by', ''], ['add', 'sci-fi'], ['remove', 'art']]);
        assert.deepEqual(changesIn(form({ title: 'A', 'was-title': 'A' })), [], 'fields not sent say nothing');
    });

    it('is kept by the node, and shown at once', async () => {
        assert.deepEqual(now().about, { tags: ['door', 'art'] });
        const done = await say({ title: 'Blue & <b>', 'was-title': '', tags: 'door, blue', 'was-tags': 'door, art' });
        assert.deepEqual(done, { to: '/node?file=art%2Fdoors%2Fa.png&saved=1#files' });
        assert.deepEqual(now().about, { title: 'Blue & <b>', own: true, tags: ['blue', 'door'] });
        const adds = { folders: [], maxMB: 0, connected: true, hidden: nodeFiles.hiddenTags('anasnode') };
        const html = nodeFilesView([now()], form({ file: File, saved: '1' }), adds);
        assert.match(html, /Saved on your node/);
        assert.match(html, /name="title"[^>]*value="Blue &amp; &lt;b&gt;"/);
        assert.match(html, /Undo all my changes/);
        assert.match(nodeFilesView([now()], form({ in: 'art/doors' }), adds), /href="\/node\?file=art%2Fdoors%2Fa\.png#files" aria-label="Edit/);
        assert.match(nodeFilesView([now()], form({ file: 'art/none.png' }), adds), /isn’t on your node now/);
        await say({ reset: '1' });
        assert.deepEqual(now().about, { tags: ['door', 'art'] });
    });

    it('is where it’s from and what was changed too, linked, https alone', async () => {
        const adds = () => ({ folders: [], maxMB: 0, connected: true, hidden: nodeFiles.hiddenTags('anasnode'), ...nodeFiles.keeping('anasnode') });
        assert.deepEqual(await say({ source: 'javascript:x', 'was-source': '' }).then(d => 'status' in d && d.status), 400);
        const done = await say({ licence: 'CC BY 4.0', source: 'https://x.test/?a=1&b=2', changes: 'made <b>taller</b>' });
        assert.ok('to' in done);
        const a = now().about!;
        assert.deepEqual([a.source, a.licenceUrl, a.changes], ['https://x.test/?a=1&b=2', 'https://creativecommons.org/licenses/by/4.0/', 'made <b>taller</b>']);
        const one = nodeFilesView([now()], form({ file: File }), adds());
        assert.match(one, /name="source"[^>]*value="https:\/\/x\.test\/\?a=1&amp;b=2"/);
        assert.match(one, /<textarea id="file-changes"[^>]*>made &lt;b&gt;taller/);
        assert.match(nodeFilesView([now()], form({ in: 'art/doors' }), adds()), /<a href="https:\/\/x\.test\/\?a=1&amp;b=2" rel="nofollow noopener">its source<\/a>/);
        checkOutput('nexus.cyberspace.node.listFiles', JSON.parse((await nodeFiles['fetchVia']('anasnode', '/_node/files.json', 1e6)).toString()));
        assert.doesNotMatch(nodeFilesView([now()], form({ file: File }), { ...adds(), credits: false }), /file-changes|name="source"/, 'an older node isn’t asked');
        //  made from several works: each linked by its name
        stop();
        writeFileSync(join(dir, 'art', 'doors', 'CREDITS.md'), '| File | Work |\n|---|---|\n| a.png | [Lamp <1>](https://x.test/1), [Earth](https://x.test/2) |\n');
        await start();
        await say({ reset: '1' });
        assert.deepEqual(now().about!.sources, [{ title: 'Lamp <1>', url: 'https://x.test/1' }, { title: 'Earth', url: 'https://x.test/2' }]);
        assert.match(nodeFilesView([now()], form({ in: 'art/doors' }), adds()), /<a href="https:\/\/x\.test\/1" rel="nofollow noopener">Lamp &lt;1&gt;<\/a>, <a href="https:\/\/x\.test\/2"[^>]*>Earth<\/a>/);
        checkOutput('nexus.cyberspace.node.listFiles', JSON.parse((await nodeFiles['fetchVia']('anasnode', '/_node/files.json', 1e6)).toString()));
        assert.deepEqual(fileAbout({ title: 'T', sources: [null, { title: 'A', url: 'javascript:x' }, { title: 'B', url: 'https://x.test/' }] }), { title: 'T', tags: [] });
        //  whatever a node sends, only a safe link is kept
        assert.deepEqual(fileAbout({ source: 'http://x.test/', licenceUrl: 'https://u:p@x.test/', title: 'T' }), { title: 'T', tags: [] });
    });

    it('is a description too: the folder’s CREDITS.md’s, or their own over it', async () => {
        writeFileSync(join(dir, 'art', 'doors', 'CREDITS.md'), 'Description: Doors & <i>.\n\n| File | Description |\n|---|---|\n| a.png | A green door |\n');
        stop();
        await start();
        assert.equal(now().about?.description, 'A green door');
        const adds = () => ({ folders: [], maxMB: 0, connected: true, hidden: nodeFiles.hiddenTags('anasnode'), ...nodeFiles.keeping('anasnode') });
        const all = () => nodeFiles.files('anasnode');
        assert.match(nodeFilesView(all(), form({ in: 'art/doors' }), adds()), /<p>Doors &amp; &lt;i&gt;\.<\/p>[^]*A green door/);
        assert.match(nodeFilesView(all(), form({ in: 'art' }), adds()), /Doors &amp; &lt;i&gt;/, 'beside it in the folder above');
        assert.match(nodeFilesView(all(), form({ find: 'green' }), adds()), /1 file with/);
        const long = 'Blue. ' + '界'.repeat(494);
        assert.ok('to' in (await say({ description: long, 'was-description': 'A green door' })));
        assert.equal(now().about?.description, long, 'as long as may be');
        assert.match(nodeFilesView(all(), form({ file: File }), adds()), /<textarea id="file-description"[^>]*>Blue\. 界/);
        await say({ description: '', 'was-description': long });
        assert.equal(now().about?.description, 'A green door', 'emptied, as the folder says');
        checkOutput('nexus.cyberspace.node.listFiles', JSON.parse((await nodeFiles['fetchVia']('anasnode', '/_node/files.json', 1e6)).toString()));
        //  a node from before descriptions isn't asked for one
        assert.doesNotMatch(nodeFilesView(all(), form({ file: File }), { ...adds(), describes: false }), /file-description/);
    });

    it('hides a tag everywhere, and shows it again', async () => {
        assert.deepEqual(await describes.take(HideTagPath, Ana, form({ tag: 'art', do: 'hide' })), { to: '/node#files' });
        assert.deepEqual(now().about?.tags, ['door']);
        const adds = { folders: [], maxMB: 0, connected: true, hidden: nodeFiles.hiddenTags('anasnode') };
        assert.match(nodeFilesView([now()], form({}), adds), /Hidden tags \(1\)/);
        assert.match(nodeFilesView([now()], form({ tag: 'door' }), adds), /Hide the tag “door” everywhere/);
        const refused = await say({ tags: 'door, art', 'was-tags': 'door' });
        assert.match((refused as { why: string }).why, /show it again first/);
        assert.deepEqual(await describes.take(HideTagPath, Ana, form({ tag: 'art', do: 'show' })), { to: '/node?tag=art#files' });
        assert.deepEqual(now().about?.tags, ['door', 'art']);
    });

    it('is theirs alone to say, of a file that’s there, to a node that takes it', async () => {
        const status = async (d: ReturnType<typeof say>) => ((await d) as { status?: number }).status;
        const x = { title: 'x', 'was-title': '' };
        assert.equal(await status(say(x, Ben)), 403);
        assert.equal(await status(say({ ...x, sha256: 'b'.repeat(64) })), 409);
        assert.equal(await status(say({ ...x, file: '../a' })), 409);
        assert.match((await say({ tags: Array.from({ length: 100 }, (_, i) => `${'界'.repeat(36)}${i}`).join(), 'was-tags': '' }) as { why: string }).why, /too much at once/);
        registry.setState('anasnode', 'suspended', 'for a test');
        assert.equal(await status(say(x)), 403);
        registry.setState('anasnode', 'active');
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        //  a node from before corrections
        stop();
        await start(false);
        assert.equal(nodeFiles.hiddenTags('anasnode'), null);
        assert.equal(await status(say(x)), 409);
        assert.match(nodeFilesView([now()], form({ file: File }), { folders: [], maxMB: 0, connected: true, hidden: null }), /can’t be changed from here/);
        assert.equal(now().about?.title, undefined);
    });

    it('the node takes from the hub alone, of its owner alone, and answers as its protocol says', async () => {
        const ask = (query: string, headers: Record<string, string> = {}, method = 'GET', call = 'describeFile') =>
            new Promise<{ status: number; body: string }>((resolve, reject) => {
                request({ host: '127.0.0.1', port: (node.address() as AddressInfo).port, method, path: `/xrpc/nexus.cyberspace.node.${call}?${query}`, headers: { Host: 'anasnode.hub.test', ...headers } }, res => {
                    let body = '';
                    res.on('data', d => (body += d)).on('end', () => resolve({ status: res.statusCode!, body }));
                }).on('error', reject).end();
            });
        const q = (owner: string) => form({ owner, path: File, sha256: now().sha256, title: 'x' }).toString();
        for (const headers of [{ Origin: 'https://evil.test' }, { 'Sec-Fetch-Site': 'cross-site' }, { Referer: 'https://evil.test/' }, { Host: 'localhost' }] as Record<string, string>[]) {
            assert.notEqual((await ask(q(Ana), headers)).status, 200, JSON.stringify(headers));
        }
        assert.notEqual((await ask(q(Ana), {}, 'HEAD')).status, 200);
        const bens = JSON.parse((await ask(q(Ben))).body);
        checkOutput('nexus.cyberspace.node.describeFile', bens);
        assert.equal(bens.accepted, false);
        assert.equal(abouts!.of(File)?.title, undefined, 'none of them kept');
        checkOutput('nexus.cyberspace.node.hideTag', JSON.parse((await ask(form({ owner: Ana, tag: 'door' }).toString(), {}, 'GET', 'hideTag')).body));
        checkOutput('nexus.cyberspace.node.listFiles', JSON.parse((await ask('', {}, 'GET', 'listFiles')).body));
    });
});
