//  Files on one's own node arranged from its page (node_arrange.ts): the
//  hub's checks, and the whole way with the node's own program

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { backTo, inQueries, NodeArranges } from '../src/node_arrange.ts';
import { NodeFiles } from '../src/node_files.ts';
import { nodeFilesView } from '../src/node_page.ts';
import { throughTunnel } from '../src/tunnel_fetch.ts';
import { makeConfig as nodeConfig, type NodeConfig } from '../../../node/src/config.ts';
import { Abouts } from '../../../node/src/about.ts';
import { Corrections } from '../../../node/src/corrections.ts';
import { Files } from '../../../node/src/files.ts';
import { Manager } from '../../../node/src/manage.ts';
import { createNodeServer } from '../../../node/src/server.ts';
import { checkOutput } from './lexicon_check.ts';
import { OtherSysopDid as Ben, SysopDid as Ana, testRegistry } from './helpers.ts';

describe('files on one’s own node, arranged from its page', () => {
    let dir: string;
    let registry: ReturnType<typeof testRegistry>;
    let node: Server;
    let nc: NodeConfig;
    let nodeFiles: NodeFiles;
    let arranges: NodeArranges;
    const paths = () => nodeFiles.files('anasnode').map(f => f.path);
    const view = (q = '') => nodeFilesView(nodeFiles.files('anasnode'), new URLSearchParams(q), { folders: [], maxMB: 0, connected: true, hidden: [], ...nodeFiles.keeping('anasnode') });
    //  a form sent, where it leads, and what's said there
    const send = async (form: [string, string][], did = Ana) => {
        const to = await arranges.take(did, new URLSearchParams(form));
        return { to, ...nodeFiles.noteFor(did)! };
    };

    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'node-arr-'));
        for (const p of ['art/a.png', 'art/b.png', 'art/doors/c.png', 'plain/x.txt']) {
            mkdirSync(join(dir, p, '..'), { recursive: true });
            writeFileSync(join(dir, p), p);
        }
        registry = testRegistry();
        registry.add('anasnode', Ana, null, {}, 'node');
        registry.proxyOpened('anasnode', 'anasnode.node', null);
        nc = nodeConfig({ name: 'anasnode', domain: 'hub.test', owner: Ana, folders: [{ name: 'art', path: join(dir, 'art'), manage: true }, { name: 'plain', path: join(dir, 'plain') }], rules: [{ who: 'anyone', resource: 'folder:art', do: ['read'] }] });
        const files = new Files(nc.folders);
        await files.scan();
        const own = new Corrections(join(dir, 'data', 'c.json'));
        await own.load();
        const abouts = new Abouts(join(dir, 'data', 'a.json'), () => {}, own);
        const look = async () => {
            await files.scan();
            await abouts.learn(files);
        };
        await look();
        const manager = new Manager({ config: nc, abouts });
        node = createNodeServer(nc, files, () => {}, null, null, null, null, null, look, abouts, manager);
        await new Promise<void>(r => node.listen(0, '127.0.0.1', r));
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true }, tunnel: { vhostHttpPort: (node.address() as AddressInfo).port } });
        nodeFiles = new NodeFiles({ config, registry, dir: join(dir, 'cache'), fetch: throughTunnel(config, { protocol: 'node', who: 'the node', silentMs: 5000 }) });
        await nodeFiles.refresh();
        arranges = new NodeArranges({ config, registry, files: nodeFiles });
    });
    afterEach(() => {
        node.close();
        node.closeAllConnections();
        rmSync(dir, { recursive: true, force: true });
    });

    it('are moved, renamed, deleted and put back, the page saying how it went', async () => {
        const made = await send([['do', 'folder'], ['to', 'art'], ['name', 'new'], ['back', 'in=art']]);
        assert.deepEqual(made, { to: '/node?in=art%2Fnew#files', ok: true, text: 'Made the folder new.' });
        assert.match(view('in=art'), /in=art%2Fnew#files">new<\/a><\/td><td>0 files/);
        assert.match(view('in=art/new'), /Nothing in it yet/);
        const moved = await send([['do', 'move'], ['item', 'art/a.png'], ['item', 'art/gone.png'], ['to', 'art/doors'], ['back', 'in=art']]);
        assert.equal(moved.ok, false);
        assert.match(moved.text, /^Moved a\.png to art\/doors\. 1 thing not done: gone\.png \(it isn’t there any more\)\.$/);
        assert.deepEqual(paths(), ['art/b.png', 'art/doors/a.png', 'art/doors/c.png', 'plain/x.txt'], 'read again at once');
        const renamed = await send([['do', 'rename'], ['item', 'art/doors'], ['name', 'gates'], ['back', 'in=art/doors']]);
        assert.deepEqual([renamed.to, renamed.text], ['/node?in=art%2Fgates#files', 'doors is now called gates.']);
        assert.match((await send([['do', 'delete'], ['item', 'art/gates'], ['back', 'in=art']])).text, /Moved gates to the bin on your node/);
        assert.match(view(), /\?bin=1#files">Bin<\/a>/);
        const bin = view('bin=1');
        assert.match(bin, /<strong>gates<\/strong> <small>\(a folder, 2 files\)/);
        const back = await send([['do', 'restore'], ['item', /name="item" value="([^"]+)"/.exec(bin)![1]!], ['back', 'bin=1']]);
        assert.deepEqual([back.to, back.text], ['/node?bin=1#files', 'Put gates back in art.']);
        assert.equal(readFileSync(join(dir, 'art/gates/a.png'), 'utf8'), 'art/a.png');
    });

    it('have boxes and buttons only where it’s allowed, and never without the node there', () => {
        const art = view('in=art');
        assert.match(art, /name="item" value="art\/doors" aria-label="Choose doors"/);
        assert.match(art, /<option value="art\/doors">art\/doors \(others can see it\)/);
        assert.doesNotMatch(view('in=plain'), /value="move"|New folder|Rename/);
        assert.match(view('in=plain'), /name="item" value="plain\/x\.txt"[^]*value="tag"/, 'to be tagged');
        assert.doesNotMatch(view(), /value="move"/, 'the node’s own folders');
        const old = nodeFilesView(nodeFiles.files('anasnode'), new URLSearchParams('in=plain'), { folders: [], maxMB: 0, connected: true, hidden: [], ...nodeFiles.keeping('anasnode'), tagsMany: false });
        assert.doesNotMatch(old, /name="item"/, 'nor tagged on a node from before 1.11');
        assert.match(view('find=png'), /name="item" value="art\/doors\/c\.png"/, 'among those found too');
        const off = nodeFilesView(nodeFiles.files('anasnode'), new URLSearchParams('in=art'), { folders: [], maxMB: 0, connected: false, ...nodeFiles.keeping('anasnode') });
        assert.doesNotMatch(off, /name="item"|New folder/);
    });

    it('are theirs alone to arrange, and what makes no sense is said', async () => {
        const del: [string, string][] = [['do', 'delete'], ['item', 'art/a.png']];
        assert.match((await send(del, Ben)).text, /You have no node/);
        assert.match((await send([['do', 'delete']])).text, /Choose some files/);
        assert.match((await send([['do', 'move'], ['item', 'art/a.png'], ['to', '']])).text, /Choose which folder/);
        assert.match((await send([['do', 'empty'], ['item', 'art/a.png']])).text, /wasn’t understood/);
        assert.match((await send([['do', 'delete'], ['item', 'plain/x.txt']])).text, /isn’t allowed in plain/);
        registry.setState('anasnode', 'suspended', 'for a test');
        assert.match((await send(del)).text, /You have no node/);
        assert.ok(existsSync(join(dir, 'art/a.png')) && existsSync(join(dir, 'plain/x.txt')));
    });

    it('go back only to this page, and many are asked for in parts', async () => {
        assert.equal(backTo('in=art&next=https://evil.test&page=2'), '/node?in=art&page=2#files');
        assert.equal(backTo('https://evil.test/'), '/node#files');
        const many = Array.from({ length: 150 }, (_, i) => `art/${'long '.repeat(20)}${i}.png`);
        assert.deepEqual(inQueries(many).flat(), many);
        assert.ok(inQueries(many).length > 1 && inQueries(many).every(q => new URLSearchParams(q.map(p => ['path', p])).toString().length < 12_000));
        for (const p of many) {
            writeFileSync(join(dir, p), p);
        }
        const r = await send([['do', 'delete'], ...many.map((p): [string, string] => ['item', p])]);
        assert.match(r.text, /Moved 150 things to the bin/);
    });

    it('the node takes from the hub alone, of its owner alone, as its protocol says', async () => {
        const ask = (call: string, q: Record<string, string>, headers: Record<string, string> = {}, method = 'GET') =>
            new Promise<{ status: number; body: string }>((resolve, reject) => {
                request({ host: '127.0.0.1', port: (node.address() as AddressInfo).port, method, path: `/xrpc/nexus.cyberspace.node.${call}?${new URLSearchParams(q)}`, headers: { Host: 'anasnode.hub.test', ...headers } }, res => {
                    let body = '';
                    res.on('data', d => (body += d)).on('end', () => resolve({ status: res.statusCode!, body }));
                }).on('error', reject).end();
            });
        const del = { owner: Ana, do: 'delete', path: 'art/a.png' };
        for (const headers of [{ Origin: 'https://evil.test' }, { 'Sec-Fetch-Site': 'same-origin' }, { Referer: 'https://evil.test/' }, { Host: 'localhost' }] as Record<string, string>[]) {
            assert.notEqual((await ask('arrangeFiles', del, headers)).status, 200, JSON.stringify(headers));
        }
        assert.notEqual((await ask('arrangeFiles', del, {}, 'HEAD')).status, 200);
        for (const q of [{ ...del, owner: Ben }, { ...del, do: 'empty' }, { ...del, do: 'constructor' }]) {
            const r = JSON.parse((await ask('arrangeFiles', q)).body);
            checkOutput('nexus.cyberspace.node.arrangeFiles', r);
            assert.equal(r.accepted, false);
        }
        assert.ok(existsSync(join(dir, 'art/a.png')));
        const done = JSON.parse((await ask('arrangeFiles', del)).body);
        checkOutput('nexus.cyberspace.node.arrangeFiles', done);
        assert.equal(done.done.length, 1);
        const list = JSON.parse((await ask('listFiles', {})).body);
        checkOutput('nexus.cyberspace.node.listFiles', list);
        assert.equal(list.bin.length, 1);
        const tag = { owner: Ana, path: 'plain', add: 'one' };
        for (const headers of [{ Origin: 'https://evil.test' }, { Host: 'localhost' }] as Record<string, string>[]) {
            assert.notEqual((await ask('tagFiles', tag, headers)).status, 200);
        }
        for (const [q, accepted] of [[{ ...tag, owner: Ben }, false], [{ ...tag, add: '' }, false], [tag, true], [{ ...tag, path: 'gone' }, true]] as [Record<string, string>, boolean][]) {
            const r = JSON.parse((await ask('tagFiles', q)).body);
            checkOutput('nexus.cyberspace.node.tagFiles', r);
            assert.equal(r.accepted, accepted, JSON.stringify(r));
        }
    });

    it('are tagged many at once, whole folders too, and a model’s picture goes with it', async () => {
        const said = await send([['do', 'tag'], ['item', 'art'], ['item', 'plain/x.txt'], ['tags', 'Neon City, old'], ['back', '']]);
        assert.deepEqual([said.ok, said.text], [true, 'Added the tags neon-city, old to 4 files.']);
        assert.match(view('tag=neon-city'), /4 files tagged/);
        assert.equal((await send([['do', 'untag'], ['item', 'art/doors'], ['tags', 'old'], ['back', '']])).text, 'Took the tag old off 1 file.');
        assert.match((await send([['do', 'tag'], ['item', 'art'], ['tags', ' , '], ['back', '']])).text, /Write a tag first/);
        assert.match((await send([['do', 'tag'], ['item', 'art/gone'], ['tags', 'x'], ['back', '']])).text, /^Not done: gone \(there’s nothing there to tag\)\.$/);
        writeFileSync(join(dir, 'art/m.glb'), 'm');
        writeFileSync(join(dir, 'art/m.png'), 'p');
        assert.equal((await send([['do', 'move'], ['item', 'art/m.glb'], ['to', 'art/doors'], ['back', 'in=art']])).text, 'Moved m.glb to art/doors, and its picture with it.');
        assert.ok(paths().includes('art/doors/m.png'));
    });
});
