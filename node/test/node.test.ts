import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
//  what the node answers, checked against the hub's node protocol
import { checkOutput } from '../../hub/control/test/lexicon_check.ts';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, makeConfig, type NodeConfig } from '../src/config.ts';
import { Files } from '../src/files.ts';
import { createNodeServer } from '../src/server.ts';

const Owner = 'did:plc:anaanaanaanaanaanaanaana';
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

describe("a node's config", () => {
    const good = { name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'art', path: '/tmp/art' }] };

    it('takes a name, the hub, its owner and folders, with defaults', () => {
        const c = makeConfig(good);
        assert.equal(c.port, 8830);
        assert.equal(c.rescanSeconds, 60);
        assert.equal(c.folders[0]?.name, 'art');
    });

    it('refuses what it can\'t use', () => {
        for (const bad of [
            { ...good, name: 'Ana Node' },
            { ...good, owner: 'ana' },
            { ...good, domain: '' },
            { ...good, port: 0 },
            { ...good, folders: [] },
            { ...good, folders: [{ name: 'a', path: '/x' }, { name: 'a', path: '/y' }] },
            { ...good, folders: [{ name: '../up', path: '/x' }] },
        ]) {
            assert.throws(() => makeConfig(bad), ConfigError);
        }
    });
});

describe("a node's files and what it serves", () => {
    let dir: string;
    let outside: string;
    let config: NodeConfig;
    let files: Files;
    let server: Server;
    let port: number;
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');

    before(async () => {
        dir = mkdtempSync(join(tmpdir(), 'node-'));
        outside = mkdtempSync(join(tmpdir(), 'outside-'));
        const art = join(dir, 'art');
        mkdirSync(join(art, 'sketches'), { recursive: true });
        writeFileSync(join(art, 'cat.png'), png);
        writeFileSync(join(art, 'notes.txt'), 'hello');
        writeFileSync(join(art, 'sketches', 'dog.ans'), 'ANSI');
        writeFileSync(join(art, 'thing.bin'), 'x');
        //  a gallery, and an avatar (build_galleries.md, H43)
        writeFileSync(join(art, 'gallery.hjson'), '{ title: Art }');
        writeFileSync(join(art, 'me.vrm'), 'glTF');
        //  a voice of one's own (the hub's voice_files.ts)
        writeFileSync(join(art, 'neon-cat.kokoro'), 'voice');
        writeFileSync(join(art, '.hidden'), 'secret');
        writeFileSync(join(art, 'desktop.ini'), 'system');
        writeFileSync(join(outside, 'private.txt'), 'private');
        try {
            //  a link out of the folder (Windows may not allow making one)
            symlinkSync(outside, join(art, 'escape'), 'junction');
        } catch {}
        config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, port: 1, folders: [{ name: 'art', path: art }] });
        files = new Files(config.folders);
        await files.scan();
        server = createNodeServer({ ...config, port: 0 }, files);
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        port = (server.address() as AddressInfo).port;
    });

    after(() => {
        server.close();
        rmSync(dir, { recursive: true, force: true });
        rmSync(outside, { recursive: true, force: true });
    });

    const get = (path: string, host = 'anasnode.hub.test', method = 'GET'): Promise<{ status: number; body: Buffer }> =>
        new Promise((resolve, reject) => {
            request({ host: '127.0.0.1', port, path, method, headers: { Host: host }, agent: false }, res => {
                const chunks: Buffer[] = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
            })
                .on('error', reject)
                .end();
        });

    it('lists its folders\' files, by path and hash, for its owner; not hidden or system files, nor through links', async () => {
        const { status, body } = await get('/_node/files.json');
        assert.equal(status, 200);
        const list = JSON.parse(body.toString()) as { node: string; files: { path: string; sha256: string; type: string; for: string[] }[] };
        checkOutput('nexus.cyberspace.node.listFiles', list);
        assert.equal(list.node, 'anasnode');
        assert.deepEqual(
            list.files.map(f => [f.path, f.type]),
            [
                ['art/cat.png', 'image/png'],
                ['art/gallery.hjson', 'text/plain'],
                ['art/me.vrm', 'model/gltf-binary'],
                ['art/neon-cat.kokoro', 'application/x-kokoro-voice'],
                ['art/notes.txt', 'text/plain'],
                ['art/sketches/dog.ans', 'text/x-ansi'],
                ['art/thing.bin', 'application/octet-stream'],
            ]
        );
        assert.equal(list.files[0]?.sha256, sha(png));
        assert.ok(list.files.every(f => 1 === f.for.length && Owner === f.for[0]));
        assert.ok(!body.toString().includes('private'));
    });

    it("takes a copy only from the hub, not from a page in someone's browser", async () => {
        const ask = (headers: Record<string, string>): Promise<number> =>
            new Promise((resolve, reject) => {
                request({ host: '127.0.0.1', port, path: '/_node/receive?token=x', headers, agent: false }, res => {
                    res.resume();
                    resolve(res.statusCode ?? 0);
                })
                    .on('error', reject)
                    .end();
            });
        const Host = 'anasnode.hub.test';
        assert.equal(await ask({ Host }), 409, 'the hub: told why not (no inbox here)');
        assert.equal(await ask({ Host: 'localhost:0' }), 403, 'on this computer');
        for (const from of [{ Origin: 'https://evil.example' }, { Referer: 'https://evil.example/' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
            assert.equal(await ask({ Host, ...from } as unknown as Record<string, string>), 403);
        }
    });

    it('answers to its calls by their XRPC names too, saying the node protocol it speaks', async () => {
        const said = await new Promise<string | undefined>((resolve, reject) => {
            request({ host: '127.0.0.1', port, path: '/_node/files.json', headers: { Host: 'anasnode.hub.test' }, agent: false }, res => {
                res.resume();
                resolve(res.headers['cyberspace-protocol'] as string | undefined);
            })
                .on('error', reject)
                .end();
        });
        assert.equal(said, 'node=1.10');
        const listed = await get('/xrpc/nexus.cyberspace.node.listFiles');
        assert.equal(listed.status, 200);
        const list = JSON.parse(listed.body.toString());
        checkOutput('nexus.cyberspace.node.listFiles', list);
        assert.equal(list.files[0].sha256, sha(png));
        assert.equal((await get('/xrpc/nexus.cyberspace.node.listSites')).status, 200);
        assert.equal((await get('/xrpc/nexus.cyberspace.node.listAccounts')).status, 200);
        const file = await get(`/xrpc/nexus.cyberspace.leaf.getFile?sha256=${sha(png)}`);
        assert.equal(file.status, 200);
        assert.deepEqual(file.body, png);
        assert.equal((await get('/xrpc/nexus.cyberspace.leaf.getFile?sha256=nope')).status, 404);
        const none = await get('/xrpc/nexus.cyberspace.node.noSuchCall');
        assert.equal(none.status, 501);
        assert.equal(JSON.parse(none.body.toString()).error, 'MethodNotImplemented');
    });

    it('serves a file by its hash, and nothing else', async () => {
        const got = await get(`/_node/files/${sha(png)}`);
        assert.equal(got.status, 200);
        assert.deepEqual(got.body, png);
        assert.equal((await get(`/_node/files/${sha('private')}`)).status, 404);
        assert.equal((await get('/_node/files/../../etc/passwd')).status, 404);
        assert.equal((await get('/assets/x')).status, 404);
        assert.equal((await get('/_node/files.json', 'evil.example')).status, 421);
        assert.equal((await get('/_node/files.json', 'anasnode.hub.test', 'POST')).status, 405);
    });

    it('stops serving a file that changed since it was listed, until it looks again', async () => {
        const notes = join(dir, 'art', 'notes.txt');
        writeFileSync(notes, 'hello, changed');
        assert.equal((await get(`/_node/files/${sha('hello')}`)).status, 404);
        await files.scan();
        assert.equal((await get(`/_node/files/${sha('hello, changed')}`)).status, 200);
    });
});
