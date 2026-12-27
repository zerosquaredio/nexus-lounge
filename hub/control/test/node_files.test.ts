//  Resource nodes' files on the hub (build_resource_nodes.md, decisions 5 to
//  8), against a stand-in node

import { filesSource, readGallery } from '../src/gallery.ts';
import { arrangeByGalleries, keptFromGallery } from '../src/gallery_pages.ts';
import { modelChoices } from '../src/models_page.ts';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { AssetBlocks } from '../src/asset_blocks.ts';
import { Moderation } from '../src/moderation.ts';
import { NodeHolds, sharedOnNodes } from '../src/node_holds.ts';
import { checkNodeFile, ListGapMs, NodeFiles } from '../src/node_files.ts';
import { box, buildGlb } from './glb.ts';
import { VoiceFileBytes, VoiceMediaType } from '../src/voice_files.ts';
import { DefaultLimits, limitsQuery, nodeLimits, setNodeLimits } from '../src/node_limits.ts';
import { webpSize } from '../src/pictures.ts';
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
    refuse?: boolean;
    down: boolean;
    //  what it says of its sites, if it says anything
    sites?: unknown;
    //  and of its owner's accounts
    accounts?: unknown;
}

//  A call by its name in the node and leaf protocols, as the node's old path
function oldPathOf(asked: string): string {
    const [p, query = ''] = asked.split('?');
    const lists: Record<string, string> = {
        '/xrpc/nexus.cyberspace.node.listFiles': '/_node/files.json',
        '/xrpc/nexus.cyberspace.node.listSites': '/_node/sites.json',
        '/xrpc/nexus.cyberspace.node.listAccounts': '/_node/accounts.json',
    };
    if (lists[p!]) {
        return `${lists[p!]}${query ? `?${query}` : ''}`;
    }
    if ('/xrpc/nexus.cyberspace.leaf.getFile' === p) {
        return `/_node/files/${new URLSearchParams(query).get('sha256')}`;
    }
    return asked;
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

    const hub = (cacheBytes = 1024 * 1024, maxListed = 100, more: object = {}) =>
        new NodeFiles({
            config: makeConfig({ domain: 'hub.test', database: ':memory:', nodes: { enabled: true, cacheBytes, maxListed, ...more } }),
            registry,
            dir,
            now: () => clock,
            log: line => logs.push(line),
            fetch: async (node, asked) => {
                fake.asked.push(`${node}${asked}`);
                //  the hub asks by the node protocol's names; the fake
                //  answers as the node's old paths did
                const path = oldPathOf(asked);
                if (fake.down) {
                    throw new Error('connect ECONNREFUSED');
                }
                if (path.startsWith('/xrpc/nexus.cyberspace.node.receiveFile')) {
                    if (fake.refuse) {
                        throw new Error('the node answered 409');
                    }
                    return Buffer.from(JSON.stringify({ node, accepted: true }));
                }
                if (path.startsWith('/_node/files.json')) {
                    return Buffer.from(JSON.stringify({ node, files: fake.listed }));
                }
                if ('/_node/accounts.json' === path) {
                    if (undefined === fake.accounts) {
                        throw new Error('the node answered 404');
                    }
                    return Buffer.from(JSON.stringify(fake.accounts));
                }
                if ('/_node/sites.json' === path) {
                    if (undefined === fake.sites) {
                        throw new Error('the node answered 404');
                    }
                    return Buffer.from(JSON.stringify(fake.sites));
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

    it('keeps what a node says each file is, cleaned, and only what is usable', async () => {
        add('art/a.png', png(1), 'image/png');
        add('art/b.png', png(2), 'image/png');
        add('art/c.png', png(3), 'image/png');
        const said = fake.listed as unknown as Record<string, unknown>[];
        said[0]!.about = { title: ' A\u202e cat\n', by: 'x'.repeat(500), licence: 7, triangles: -1, clips: 2, tags: ['Sci Fi!', 'sci-fi', '', 4, ...Array.from({ length: 50 }, (_, i) => `t${i}`)], evil: 1 };
        said[1]!.about = 'words';
        const files = hub();
        await files.refresh();
        const [a, b, c] = files.files('anasnode');
        assert.equal(a!.about!.title, 'A cat');
        assert.equal(a!.about!.by!.length, 120);
        assert.deepEqual(Object.keys(a!.about!), ['title', 'by', 'clips', 'tags']);
        assert.deepEqual(a!.about!.tags.slice(0, 2), ['sci-fi', 't0']);
        assert.equal(a!.about!.tags.length, 20);
        assert.equal(b!.about, null);
        assert.equal(c!.about, null);
    });

    it('reads a node\'s list again when it says it changed, never sooner than ListGapMs after its last reading, once for a burst', async () => {
        add('art/a.png', png(1), 'image/png');
        const files = hub();
        await files.refresh();
        const reads = () => fake.asked.filter(a => a.includes('listFiles')).length;
        assert.equal(reads(), 1);
        mock.timers.enable({ apis: ['setTimeout'] });
        try {
            //  said 3 s after its reading, three times: one reading, at ListGapMs
            clock = new Date(clock.getTime() + 3000);
            files.listChanged('anasnode');
            files.listChanged('anasnode');
            files.listChanged('anasnode');
            mock.timers.tick(ListGapMs - 3000 - 1);
            await new Promise(r => setImmediate(r));
            assert.equal(reads(), 1);
            mock.timers.tick(1);
            await new Promise(r => setImmediate(r));
            await new Promise(r => setImmediate(r));
            assert.equal(reads(), 2);
            //  said long after: read at once
            clock = new Date(clock.getTime() + 60_000);
            files.listChanged('anasnode');
            mock.timers.tick(0);
            await new Promise(r => setImmediate(r));
            await new Promise(r => setImmediate(r));
            assert.equal(reads(), 3);
            //  a node away isn't read
            clock = new Date(clock.getTime() + 60_000);
            registry.proxyClosed('anasnode', 'anasnode.node');
            files.listChanged('anasnode');
            mock.timers.tick(0);
            await new Promise(r => setImmediate(r));
            assert.equal(reads(), 3);
        } finally {
            mock.timers.reset();
        }
    });

    it('keeps back what the admin says: a file from everyone, a folder or the whole node from all but its owner', async () => {
        const [a, b, c] = [bigPng(1), bigPng(2), bigPng(3)];
        add('objects/lamps/a.png', a, 'image/png', [Ana, 'anyone']);
        add('objects/lamps2/b.png', b, 'image/png', [Ana, 'anyone']);
        add('own/c.png', c, 'image/png');
        const files = hub(8 * 1024 * 1024, 100, { share: 'open' });
        await files.refresh();
        const seen = () => files.sharedWith(Ben).map(f => f.path);
        assert.deepEqual(seen(), ['objects/lamps/a.png', 'objects/lamps2/b.png']);
        const holds = new NodeHolds(registry.db);

        //  a folder: at once, and not one whose name only begins the same
        holds.hold('anasnode', '/objects/lamps/', 'its maker asked');
        assert.deepEqual(seen(), ['objects/lamps2/b.png']);
        assert.equal(await files.open(Ben, sha(a)), null);
        assert.equal(await files.openListed('anasnode', sha(a)), null, 'nor on its way to another node');
        same((await files.open(Ana, sha(a)))?.body, a);
        assert.deepEqual(sharedOnNodes(registry.db).map(f => [f.path, f.state]), [['objects/lamps/a.png', 'held'], ['objects/lamps2/b.png', 'shown']], "what's its owner's alone isn't listed");

        //  all of it (probation), then let go
        assert.equal(holds.onProbation('anasnode'), false);
        holds.hold('anasnode', '', '');
        assert.equal(holds.onProbation('anasnode'), true);
        assert.deepEqual(seen(), []);
        same((await files.open(Ana, sha(b)))?.body, b);
        assert.equal(holds.release('anasnode', ''), true);
        assert.equal(holds.release('anasnode', 'objects/lamps'), true);
        assert.equal(holds.release('anasnode', 'objects/lamps'), false);
        assert.deepEqual(seen().length, 2);

        //  a file blocked by its hash: nobody's here, its owner told, its copy gone
        assert.ok(existsSync(join(dir, sha(a))));
        new AssetBlocks(registry.db).block(sha(a), 'its maker asked');
        assert.deepEqual(seen(), ['objects/lamps2/b.png']);
        assert.equal(await files.open(Ana, sha(a)), null);
        assert.equal(files.files('anasnode')[0]!.problem, "blocked by this hub's admin: its maker asked");
        await files.refresh();
        assert.ok(!existsSync(join(dir, sha(a))));

        assert.throws(() => holds.hold('nosuch', '', ''), /No node/);
        assert.deepEqual(new Moderation(registry.db).latest(10, null).map(e => e.action).sort(), ['asset-block', 'node-hold', 'node-hold', 'node-release', 'node-release']);
    });

    it("keeps a node's sites, each field checked again, its picture as one of its files", async () => {
        const cam = add('@sites/cam.png', png(7), 'image/png');
        fake.sites = {
            sites: [
                {
                    name: 'news',
                    kind: 'feed',
                    url: 'https://news.example/feed.xml',
                    description: 'What\u202e the\n news says ' + 'x'.repeat(400),
                    fetchedAt: '2026-12-05T10:00:00Z',
                    problem: null,
                    title: 'News\u202e & notes',
                    items: [
                        { title: 'One', link: 'https://news.example/1', date: '2026-12-05T09:00:00Z' },
                        { title: 'Two', link: 'javascript:alert(1)', date: 'soon' },
                        ...Array.from({ length: 30 }, (_, i) => ({ title: `x${i}`, link: null, date: null })),
                    ],
                },
                { name: 'cam', kind: 'picture', url: 'https://cam.example/now.png', fetchedAt: null, problem: 'HTTP 503', picture: { sha256: cam, size: 30, type: 'image/png' } },
                { name: 'bad', kind: 'page', url: 'https://x.example/' },
                { name: 'plain', kind: 'feed', url: 'http://x.example/' },
                { name: 'news', kind: 'feed', url: 'https://dupe.example/' },
            ],
        };
        const files = hub();
        await files.refresh();
        const sites = files.sites('anasnode');
        assert.deepEqual(sites.map(x => x.name), ['news', 'cam'], 'only what it can read, each name once');
        const news = sites[0]!;
        assert.equal(news.title, 'News & notes');
        assert.equal(news.description, ('What the news says ' + 'x'.repeat(400)).slice(0, 300));
        assert.equal(sites[1]!.description, undefined);
        assert.equal(news.items!.length, 20);
        assert.deepEqual(news.items![1], { title: 'Two', link: null, date: null });
        assert.equal(sites[1]!.problem, 'HTTP 503');
        assert.equal(sites[1]!.pictureUrl, `/node/files/${cam}`);

        //  a node that can't say keeps what it said last
        fake.sites = undefined;
        clock = new Date(clock.getTime() + 10 * 60_000);
        await files.refresh();
        assert.deepEqual(files.sites('anasnode').map(x => x.name), ['news', 'cam']);
    });

    it("tells the node the admin's limits, and holds to them", async () => {
        const files = hub();
        const text = add('notes/long.txt', Buffer.from('x'.repeat(3000)), 'text/plain');
        await files.refresh();
        assert.ok(fake.asked.includes(`anasnode/xrpc/nexus.cyberspace.node.listFiles?max=${limitsQuery(DefaultLimits)}`));
        assert.equal(files.files('anasnode').find(f => f.sha256 === text)?.problem, null);

        assert.throws(() => setNodeLimits(registry, { text: '0' }, 'web:x'), /from 1 to 4096 KB/);
        assert.throws(() => setNodeLimits(registry, { model: '1000000' }, 'web:x'), /from 1 to 65536 KB/);
        assert.throws(() => setNodeLimits(registry, { image: '2.5' }, 'web:x'), /whole number of KB/);
        setNodeLimits(registry, { text: '2', image: '' }, 'web:x');
        assert.deepEqual(nodeLimits(registry), { ...DefaultLimits, text: 2048 }, 'only what was given changes');
        assert.equal(files.files('anasnode').find(f => f.sha256 === text)?.problem, 'larger than the hub opens (2 KB)');
        assert.equal(await files.open(Ana, text), null);
        clock = new Date(clock.getTime() + 10 * 60_000);
        await files.refresh();
        assert.ok(fake.asked.some(a => a.endsWith('text:2048,ansi:65536,model:33554432,audio:16777216')), 'the node is told');
        assert.equal(await checkNodeFile(Buffer.from('xyz'), sha(Buffer.from('xyz')), 3, 'text/plain', { ...DefaultLimits, text: 2 }), 'larger than the hub opens');
    });

    it("keeps how its owner's accounts are, each field checked again", async () => {
        add('a.txt', Buffer.from('a'), 'text/plain');
        fake.accounts = {
            accounts: [
                { service: 'dropbox', access: 'folder', state: 'failing', since: '2026-12-04T11:00:00Z', problem: 'Dropbox answered 503\u202e', syncedAt: 'later', files: 4 },
                { service: 'dropbox', access: 'full', state: 'ok' },
                { service: 'twitch', state: 'ok' },
                { service: 'dropbox', state: 'on fire' },
            ],
        };
        const files = hub();
        await files.refresh();
        assert.deepEqual(files.accounts('anasnode'), [
            { service: 'dropbox', access: 'folder', state: 'failing', since: '2026-12-04T11:00:00.000Z', problem: 'Dropbox answered 503', syncedAt: null, files: 4 },
        ]);
        //  a node that can't say keeps what it said last
        fake.accounts = undefined;
        clock = new Date(clock.getTime() + 10 * 60_000);
        await files.refresh();
        assert.equal(files.accounts('anasnode')[0]?.state, 'failing');
        fake.accounts = { accounts: [] };
        clock = new Date(clock.getTime() + 10 * 60_000);
        await files.refresh();
        assert.deepEqual(files.accounts('anasnode'), []);
    });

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

    it("shares a node's files with whom its rules say, where the hub lets it share (resource_node.md §4)", async () => {
        const song = add('music/song.ogg', Buffer.concat([Buffer.from('OggS'), Buffer.alloc(30), Buffer.from('OpusHead'), Buffer.alloc(40)]), 'audio/ogg', [Ana, 'anyone']);
        const note = add('notes/for-ben.txt', Buffer.from('hi Ben'), 'text/plain', [Ana, Ben]);
        add('private/diary.txt', Buffer.from('mine'), 'text/plain', [Ana]);
        //  trusted, the default: this node isn't, so its files are its owner's alone
        const closed = hub();
        await closed.refresh();
        assert.equal(await closed.open(Ben, note), null);
        assert.deepEqual(closed.sharedWith(Ben), []);
        //  open: whom its rules say, and anyone signed in
        const files = hub(1024 * 1024, 100, { share: 'open' });
        clock = new Date(clock.getTime() + 10 * 60_000);
        await files.refresh();
        assert.equal((await files.open(Ben, note))?.type, 'text/plain; charset=utf-8');
        assert.ok(await files.open(Ben, song), 'anyone');
        assert.equal(await files.open(Ben, sha(Buffer.from('mine'))), null, "its owner's alone");
        assert.deepEqual(files.sharedWith(Ben).map(f => [f.path, f.form]), [['music/song.ogg', 'audio'], ['notes/for-ben.txt', 'text']]);
        assert.deepEqual(files.sharedWith(Ana), [], 'not their own');
    });

    it("lists the models someone may open on nodes, with the picture beside each, for a gallery (/me/models)", async () => {
        const model = readFileSync(join(import.meta.dirname, 'fixtures', 'models', 'still.glb'));
        const still = add('models/still.glb', model, 'model/gltf-binary');
        const picture = add('models/Still.png', png(1), 'image/png');
        const theirs = add('shared/gift.glb', Buffer.concat([model, Buffer.alloc(4)]), 'model/gltf-binary', [Ana, Ben]);
        add('private/mine.glb', Buffer.concat([model, Buffer.alloc(8)]), 'model/gltf-binary', [Ana]);
        add('private/mine.png', png(2), 'image/png', [Ana]);
        const files = hub(1024 * 1024, 100, { share: 'open' });
        await files.refresh();
        assert.deepEqual(
            files.models(Ana).map(m => [m.path, m.picture]),
            [['models/still.glb', picture], ['private/mine.glb', sha(png(2))], ['shared/gift.glb', null]],
            'the same name, whatever its case, a picture'
        );
        assert.deepEqual(files.models(Ben).map(m => [m.path, m.sha256, m.owner, m.picture]), [['shared/gift.glb', theirs, Ana, null]], 'only what is shared with them');
        assert.ok(files.models(Ana).some(m => m.sha256 === still));
    });

    it("tells whoever may see a file what it is and whose, not its tags, and of no folder but theirs", async () => {
        const model = readFileSync(join(import.meta.dirname, 'fixtures', 'models', 'still.glb'));
        const gift = add('shared/gifts/gift.glb', model, 'model/gltf-binary', [Ana, Ben]);
        add('private/diary.txt', Buffer.from('mine'), 'text/plain', [Ana]);
        for (const f of fake.listed as { about?: object }[]) {
            f.about = { title: 'Gift', by: 'Dee', licence: 'CC-BY', description: 'A small gift', tags: ['for-ben-s-birthday'] };
        }
        const files = hub(1024 * 1024, 100, { share: 'open' });
        await files.refresh();
        const words = new Map([['shared', 'For friends'], ['shared/gifts', 'Presents'], ['private', 'My diary']]);
        files.keeping = () => ({ manages: [], shared: [], empty: [], bin: [], folderWords: words });
        const said = { credit: 'Gift by Dee, CC-BY', description: 'A small gift' };
        const seen = [files.sharedWith(Ben), files.models(Ben), [files.mayOpen(Ben, gift)!]];
        for (const [f, ...more] of seen) {
            assert.equal(more.length, 0);
            assert.deepEqual({ credit: f!.credit, description: f!.description }, said);
            assert.doesNotMatch(JSON.stringify(f), /birthday|"about"/, 'its tags are its owner\'s alone');
        }
        assert.deepEqual(files.folderWords('anasnode', files.sharedWith(Ben).map(f => f.path)), { shared: 'For friends', 'shared/gifts': 'Presents' });
        assert.equal(files.mayOpen('did:plc:cccccccccccccccccccccccc', gift), null, 'nothing of it to anyone else');
    });

    it("lists the voice files someone may speak in on nodes, named from their files, and opens one checked (build_voice.md §2e)", async () => {
        const voice = Buffer.alloc(VoiceFileBytes);
        for (let i = 0; i < voice.length; i += 4) {
            voice.writeFloatLE(Math.cos(i) * 0.4, i);
        }
        const mine = add('voices/neon-cat.kokoro', voice, VoiceMediaType);
        const shared = Buffer.from(voice);
        shared.writeFloatLE(0.1, 0);
        const gift = add('shared/deep_hum.kokoro', shared, VoiceMediaType, [Ana, Ben]);
        //  the wrong size: not listed as a voice
        add('voices/short.kokoro', Buffer.alloc(64), VoiceMediaType);
        //  its numbers out of range: listed by its size, refused when opened
        const wild = Buffer.from(voice);
        wild.writeFloatLE(Number.NaN, 8);
        const bad = add('voices/wild.kokoro', wild, VoiceMediaType);
        const files = hub(1024 * 1024, 100, { share: 'open' });
        await files.refresh();
        assert.deepEqual(
            files.voices(Ana).map(v => [v.title, v.sha256, v.source]),
            [['Deep hum', gift, 'node'], ['Neon cat', mine, 'node'], ['Wild', bad, 'node']]
        );
        assert.deepEqual(files.voices(Ben).map(v => v.title), ['Deep hum'], 'only what is shared with them');
        const node = files.voices(Ana)[0]!.origin;
        assert.deepEqual(await files.openVoice(node, mine), voice);
        assert.equal(await files.openVoice(node, bad), null, 'not a voice');
        assert.equal(await files.openVoice(node, sha(Buffer.from('nothing'))), null);
        assert.equal(await checkNodeFile(wild, bad, wild.length, VoiceMediaType), 'not a Kokoro voice (its numbers are out of range)');
    });

    it("reads a node's gallery for its models page: its top one, its includes, only what's shared (H47)", async () => {
        const model = readFileSync(join(import.meta.dirname, 'fixtures', 'models', 'still.glb'));
        const a = add('share/models/a.glb', model, 'model/gltf-binary');
        const b = add('share/models/b.glb', Buffer.concat([model, Buffer.alloc(4)]), 'model/gltf-binary', [Ana, Ben]);
        add('share/gallery.hjson', Buffer.from('{\n title: Ana\'s models\n items: [\n  { heading: "First" }\n  {\n   model: models/b.glb\n   title: Bee\n  }\n  { include: "more/gallery.hjson" }\n ]\n}'), 'text/plain', [Ana, Ben]);
        //  the include is Ana's alone
        add('share/more/gallery.hjson', Buffer.from('{\n items: [\n  {\n   model: ../models/a.glb\n   title: Ay\n  }\n ]\n}'), 'text/plain');
        const files = hub(1024 * 1024, 100, { share: 'open' });
        await files.refresh();
        const mine = await files.galleries(Ana);
        assert.deepEqual(mine.map(g => [g.node, g.top, [...g.files.keys()].sort()]), [['anasnode', 'share/gallery.hjson', ['share/gallery.hjson', 'share/more/gallery.hjson']]]);
        assert.deepEqual([...(await files.galleries(Ben))[0]!.files.keys()], ['share/gallery.hjson'], "the include isn't shared with Ben");
        const laidOut = async (did: string) => {
            const g = (await files.galleries(did))[0]!;
            const read = readGallery(g.top, filesSource(g.top, g.files));
            const own = new Map(files.models(did).map(m => [m.path, m.sha256] as [string, string]));
            const kept = keptFromGallery(read, g.node, path => own.get(`share/${path}`) ?? null);
            return arrangeByGalleries([kept], null, modelChoices(files.models(did), did), look => ('ref' in look ? look.ref.slice(5) : null)).map(c => `${c.heading ? `[${c.heading.title}] ` : ''}${c.title}=${c.value.slice(0, 6)}`);
        };
        assert.deepEqual(await laidOut(Ana), [`[First] Bee=${b.slice(0, 6)}`, `Ay=${a.slice(0, 6)}`]);
        //  for Ben: what he can't open isn't there, without a word
        assert.deepEqual(await laidOut(Ben), [`[First] Bee=${b.slice(0, 6)}`]);
    });

    it("copies a file shared with someone into their own node, by a link made for that one copy (resource_node.md §5.5)", async () => {
        const note = add('notes/for-ben.txt', Buffer.from('hi Ben'), 'text/plain', [Ana, Ben]);
        add('private/diary.txt', Buffer.from('mine'), 'text/plain', [Ana]);
        const files = hub(1024 * 1024, 100, { share: 'open' });
        await files.refresh();
        assert.match((await files.copy(Ben, 'for-ben.txt')).said, /node of your own/, 'Ben has no node yet');
        registry.add('bensnode', Ben, null, {}, 'node');
        registry.proxyOpened('bensnode', 'bensnode.node', null);
        assert.match((await files.copy(Ben, 'diary.txt')).said, /Nothing called "diary.txt"/, 'not shared with him');
        //  by its name, any case; the node is told where it's from and the link
        const sent = await files.copy(Ben, 'FOR-BEN.TXT');
        assert.ok(sent.ok, sent.said);
        const asked = fake.asked.filter(a => a.startsWith('bensnode/xrpc/nexus.cyberspace.node.receiveFile'));
        assert.equal(asked.length, 1);
        const q = new URLSearchParams(asked[0]!.split('?')[1]);
        assert.deepEqual([q.get('sha256'), q.get('size'), q.get('name'), q.get('from'), q.get('owner'), q.get('path')], [note, '6', 'for-ben.txt', 'anasnode', Ana, 'notes/for-ben.txt']);
        const token = q.get('token')!;
        assert.match(token, /^[A-Za-z0-9_-]{32}$/);
        assert.equal((await files.delivered(token, 'bensnode'))?.toString(), 'hi Ben');
        assert.equal(await files.delivered(token), null, 'once');
        //  a link shown to another's node gives that node nothing
        await files.copy(Ben, note);
        const lent = new URLSearchParams(fake.asked.filter(a => a.startsWith('bensnode/xrpc/nexus.cyberspace.node.receiveFile'))[1]!.split('?')[1]).get('token')!;
        assert.equal(await files.delivered(lent, 'anasnode'), null);
        assert.equal(await files.delivered(lent, 'bensnode'), null, 'and is spent');
        //  by its hash; a link lasts ten minutes
        await files.copy(Ben, note);
        const late = new URLSearchParams(fake.asked.filter(a => a.startsWith('bensnode/xrpc/nexus.cyberspace.node.receiveFile'))[2]!.split('?')[1]).get('token')!;
        clock = new Date(clock.getTime() + NodeFiles.DeliverMs + 1000);
        assert.equal(await files.delivered(late), null, 'too late');
        //  a node that won't take it: no link is left behind
        fake.refuse = true;
        const refused = await files.copy(Ben, 'notes/for-ben.txt');
        assert.equal(refused.ok, false);
        assert.match(refused.said, /didn't take it/);
        assert.equal(await files.delivered('x'.repeat(32)), null);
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
            assert.equal((await get(`/node/deliver/${'x'.repeat(32)}`)).status, 404, 'no copy was sent by that link');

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
            assert.match(model.body.toString(), /data-now="true"/, 'shown at once');
            assert.equal((await get(`/node/model/${glb}`, 'ben')).status, 404);
            assert.equal((await get(`/node/model/${cat}`, 'ana')).status, 404, 'a picture is no model');
            assert.match(model.body.toString(), /href="\/me\/models"/);
            //  all of them as a gallery: a stage over a strip that only shows
            const gallery = await get('/me/models', 'ana');
            assert.equal(gallery.status, 200);
            const g = gallery.body.toString();
            assert.match(g, new RegExp(`<a class="chooser-tile" href="/node/model/${glb}" data-value="${glb}" data-title="still" data-model="/node/files/${glb}">`));
            assert.match(g, /models\/still\.glb, \d+ KB, on your node anasnode/);
            assert.doesNotMatch(g, /chooser-choose/, 'nothing to choose');
            //  a model with no picture beside it says so (2026-12-18, was "3D")
            assert.match(g, /<span class="chooser-pic chooser-blank">no picture<\/span>/);
            assert.match(g, /\/web\/chooser\.js/);
            assert.match(String(gallery.headers['content-security-policy']), /script-src 'self'/);
            assert.doesNotMatch((await get('/me/models', 'ben')).body.toString(), /class="chooser-tile"|chooser\.js/, 'none for them');
            assert.equal((await get('/me/models')).status, 303, 'to sign in');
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

    it('checks each form', async () => {
        const check = (b: Buffer, type: string) => checkNodeFile(b, sha(b), b.length, type);
        assert.equal(await check(png(1), 'image/png'), null);
        assert.equal(await check(png(1), 'image/jpeg'), 'not a JPEG image');
        assert.equal(await check(png(1), 'image/webp'), 'not a WEBP image');
        //  a WebP of each kind: lossy, lossless, extended
        const riff = (chunk: string, data: Buffer) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP' + chunk + '\0\0\0\0', 'latin1'), data]);
        const lossy = riff('VP8 ', Buffer.from('0000009d012a40000300' + '00'.repeat(4), 'hex'));
        const lossless = riff('VP8L', Buffer.from('2f' + '3fc00000' + '00'.repeat(5), 'hex'));
        const extended = riff('VP8X', Buffer.from('00000000' + 'ff0f00' + '0f0000' + '00'.repeat(4), 'hex'));
        assert.deepEqual(webpSize(lossy), { width: 64, height: 3 });
        assert.deepEqual(webpSize(lossless), { width: 64, height: 4 });
        assert.deepEqual(webpSize(extended), { width: 4096, height: 16 });
        assert.equal(await check(lossy, 'image/webp'), null);
        assert.equal(await check(lossless, 'image/png'), 'not a PNG image');
        assert.equal(await check(riff('VP8X', Buffer.from('00000000' + 'ff1f00' + '0f0000' + '00'.repeat(4), 'hex')), 'image/webp'), 'larger than 4096 pixels across');
        assert.equal(await check(Buffer.from('café'), 'text/plain'), null);
        assert.equal(await check(Buffer.from([0xff, 0xfe]), 'text/plain'), 'not UTF-8 text');
        assert.equal(await check(Buffer.from('a\u0000b'), 'text/plain'), 'not text');
        assert.equal(await check(Buffer.from('\u001b[1;31mHi'), 'text/x-ansi'), null);
        assert.match((await check(Buffer.from('glTF nope'), 'model/gltf-binary')) ?? '', /not a model/);
        //  a model is held to 3D's ceilings, not Low's (2026-12-18: models of
        //  64+ bones, 30,000+ triangles or 32+ parts wouldn't open)
        const parts = (n: number) => buildGlb({ meshes: [{ primitives: Array.from({ length: n }, () => box(0.1, 0.1, 0.1)) }], nodes: [{ mesh: 0 }] });
        assert.equal(await check(parts(40), 'model/gltf-binary'), null);
        assert.match((await check(parts(300), 'model/gltf-binary')) ?? '', /300 draw calls, over the limit of 256/);
        assert.equal(await check(Buffer.from('x'), 'application/zip'), "a kind of file the hub can't open");
    });
});
