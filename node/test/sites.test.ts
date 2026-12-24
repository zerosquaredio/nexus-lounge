//  The sites a node's owner lists (build_resource_nodes_2.md, 2a): reading
//  feeds, the checks on every fetch, the schedule, and what the node serves

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
//  what the node answers, checked against the hub's node protocol
import { checkOutput } from '../../hub/control/test/lexicon_check.ts';
import type { AddressInfo } from 'node:net';
import { request } from 'node:http';
import { makeConfig } from '../src/config.ts';
import { parseFeed } from '../src/feeds.ts';
import { Files } from '../src/files.ts';
import { checkTarget, fetchListed, isPublicAddress, type Getter, type Reply } from '../src/net.ts';
import { createNodeServer } from '../src/server.ts';
import { FeedEveryMs, PictureEveryMs, Sites, StationEveryMs, stationStatus } from '../src/sites.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const Webp = Buffer.concat([Buffer.from('RIFF\x22\0\0\0WEBPVP8L', 'latin1'), Buffer.alloc(30, 1)]);

const Rss = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>News &amp; notes</title>
<atom:link href="https://news.example/feed.xml" rel="self" type="application/rss+xml"/>
<item><title><![CDATA[First <b>thing</b>]]></title><link>https://news.example/1</link><pubDate>Sat, 05 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Second &#8212; &lt;script&gt;x&lt;/script&gt;</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

const Atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">A blog</title>
<entry><title>Post</title><link rel="alternate" href="/posts/1"/><link rel="edit" href="/edit/1"/><updated>2026-12-04T08:00:00Z</updated></entry>
</feed>`;

const reply = (status: number, body: string | Buffer = '', location: string | null = null): Reply => ({
    status,
    location,
    type: '',
    body: Buffer.isBuffer(body) ? body : Buffer.from(body),
});

describe('a feed', () => {
    it('reads RSS: its title, and each item as plain text, a safe link and a date', () => {
        const feed = parseFeed(Rss, 'https://news.example/feed.xml');
        assert.equal(feed.title, 'News & notes');
        assert.deepEqual(feed.items[0], {
            title: 'First thing',
            link: 'https://news.example/1',
            date: '2026-12-05T10:00:00.000Z',
        });
        assert.equal(feed.items[1]!.title, 'Second — x');
        assert.equal(feed.items[1]!.link, null, 'no javascript: links');
        assert.equal(feed.items[1]!.date, null);
    });

    it('reads a hostile one as fast as any other', () => {
        const began = performance.now();
        const wrap = (s: string) => `<rss><channel><title>x</title>${s}</channel></rss>`;
        for (const s of ['<item><title>' + '<'.repeat(900_000) + '</title></item>', '<item>'.repeat(150_000), '<item>' + '<title>'.repeat(130_000) + '</item>', '<title '.repeat(130_000)]) {
            parseFeed(wrap(s), 'https://news.example/feed.xml');
        }
        assert.ok(performance.now() - began < 3000, `${Math.round(performance.now() - began)} ms`);
    });

    it('reads Atom, its links made whole from the feed address', () => {
        const feed = parseFeed(Atom, 'https://blog.example/atom.xml');
        assert.equal(feed.title, 'A blog');
        assert.deepEqual(feed.items, [{ title: 'Post', link: 'https://blog.example/posts/1', date: '2026-12-04T08:00:00.000Z' }]);
    });

    it("refuses what isn't a feed, or declares entities of its own", () => {
        assert.throws(() => parseFeed('<html><body>hi</body></html>', 'https://x.example/'), /not an RSS or Atom feed/);
        assert.throws(() => parseFeed('<!DOCTYPE rss [<!ENTITY x "y">]><rss></rss>', 'https://x.example/'), /DOCTYPE/);
    });

    it('keeps at most 20 items, each title cut to 200', () => {
        const items = Array.from({ length: 30 }, (_, i) => `<item><title>${'x'.repeat(300)}${i}</title></item>`).join('');
        const feed = parseFeed(`<rss><channel><title>t</title>${items}</channel></rss>`, 'https://x.example/');
        assert.equal(feed.items.length, 20);
        assert.equal(feed.items[0]!.title.length, 200);
    });
});

describe('fetching a listed site', () => {
    const hosts = new Set(['news.example', 'cdn.example']);

    it('takes plain https to a listed name only, and no private address', () => {
        assert.equal(checkTarget('https://news.example/feed', hosts).hostname, 'news.example');
        assert.throws(() => checkTarget('http://news.example/', hosts), /only plain https/);
        assert.throws(() => checkTarget('https://user:pw@news.example/', hosts), /only plain https/);
        assert.throws(() => checkTarget('https://evil.example/', hosts), /isn't one of the sites listed/);
        assert.throws(() => checkTarget('https://10.0.0.1/', new Set(['10.0.0.1'])), /not a public address/);
        for (const ip of ['127.0.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '::7f00:1', '::ffff:a9fe:a9fe', '2002:7f00:1::', '2002:a9fe:a9fe::1', 'fec0::1', '2001:db8::1', '2001:0:1::1']) {
            assert.equal(isPublicAddress(ip), false, ip);
        }
        assert.equal(isPublicAddress('93.184.216.34'), true);
    });

    it('follows a redirect to a listed name, checked again, and no other', async () => {
        const asked: string[] = [];
        const get: Getter = async target => {
            asked.push(target.href);
            if ('news.example' === target.hostname) return reply(302, '', 'https://cdn.example/feed');
            if ('/feed' === target.pathname) return reply(200, 'ok');
            return reply(404);
        };
        assert.equal((await fetchListed('https://news.example/', hosts, { maxBytes: 10, timeoutMs: 10 }, get)).body.toString(), 'ok');
        assert.deepEqual(asked, ['https://news.example/', 'https://cdn.example/feed']);
        const away: Getter = async () => reply(301, '', 'https://169.254.169.254/latest/meta-data');
        await assert.rejects(fetchListed('https://news.example/', hosts, { maxBytes: 10, timeoutMs: 10 }, away), /isn't one of the sites listed/);
        const loop: Getter = async t => reply(302, '', t.href);
        await assert.rejects(fetchListed('https://news.example/', hosts, { maxBytes: 10, timeoutMs: 10 }, loop), /more than 3 redirects/);
        await assert.rejects(fetchListed('https://news.example/', hosts, { maxBytes: 10, timeoutMs: 10 }, async () => reply(500)), /HTTP 500/);
    });
});

describe("a node's sites", () => {
    it('fetches each on its schedule, keeps the last good answer, and says what went wrong', async () => {
        let clock = Date.parse('2026-12-05T12:00:00Z');
        let feedBody: string = Rss;
        let picture: Buffer = Png;
        let gets = 0;
        const get: Getter = async target => {
            gets++;
            return 'news.example' === target.hostname ? reply(200, feedBody) : reply(200, picture);
        };
        const sites = new Sites(
            [
                { name: 'news', url: 'https://news.example/feed.xml', kind: 'feed' },
                { name: 'cam', url: 'https://cam.example/now.png', kind: 'picture' },
            ],
            { get, now: () => clock }
        );
        await sites.fetchDue();
        assert.equal(gets, 2);
        const [news, cam] = sites.list() as Record<string, unknown>[];
        assert.equal(news!.title, 'News & notes');
        assert.equal((news!.items as unknown[]).length, 2);
        assert.equal((cam!.picture as { type: string }).type, 'image/png');
        assert.deepEqual(sites.files().map(f => f.path), ['@sites/cam.png']);
        assert.equal(sites.picture(sites.files()[0]!.sha256)?.body.length, Png.length);

        //  a WebP is a picture too
        picture = Webp;
        clock += PictureEveryMs;
        await sites.fetchDue();
        assert.equal(gets, 3, 'only the picture is due');
        assert.deepEqual(sites.files().map(f => [f.path, f.type]), [['@sites/cam.webp', 'image/webp']]);
        clock += FeedEveryMs;
        feedBody = '<html>gone</html>';
        picture = Buffer.from('not a picture');
        await sites.fetchDue();
        const [news2, cam2] = sites.list() as Record<string, unknown>[];
        assert.match(String(news2!.problem), /not an RSS or Atom feed/);
        assert.equal(news2!.title, 'News & notes', 'the last good answer stays');
        assert.match(String(cam2!.problem), /not a PNG, JPEG or WebP/);
        assert.ok(cam2!.picture);
    });

    it('are read in node.json: https only, a kind, a name of their own; a node may have sites and no folders', () => {
        const base = { name: 'anasnode', domain: 'hub.test', owner: Owner };
        const c = makeConfig({ ...base, sites: [{ name: 'news', url: 'https://news.example/feed.xml', kind: 'feed' }] });
        assert.deepEqual(c.folders, []);
        assert.equal(c.sites[0]!.kind, 'feed');
        assert.throws(() => makeConfig(base), /needs a folder, a site or Dropbox/);
        const described = makeConfig({ ...base, sites: [{ name: 'cam', url: 'https://cam.example/', kind: 'picture', description: '  The harbour,\n looking west ' }] });
        assert.equal(described.sites[0]!.description, 'The harbour, looking west');
        assert.equal(new Sites(described.sites, { get: async () => reply(500) }).list().map(x => (x as { description?: string }).description)[0], 'The harbour, looking west');
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', url: 'https://x.example/', kind: 'feed', description: 'x'.repeat(301) }] }), /up to 300/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', url: 'http://x.example/', kind: 'feed' }] }), /plain https/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'n', url: 'https://x.example/', kind: 'page' }] }), /"feed", "picture", "station" or "screen"/);
        assert.throws(
            () =>
                makeConfig({
                    ...base,
                    sites: [
                        { name: 'n', url: 'https://x.example/', kind: 'feed' },
                        { name: 'n', url: 'https://y.example/', kind: 'feed' },
                    ],
                }),
            /a name of its own/
        );
    });

    it("are stations too (resource_node.md §1.2): never fetched, their status read for what's on, offered in the rooms named", async () => {
        const base = { name: 'anasnode', domain: 'hub.test', owner: Owner };
        const station = { name: 'radio', kind: 'station', url: 'https://radio.example/live.mp3', nowPlaying: 'https://api.example/np', credit: ' Radio  X ', rooms: ['workshop', 'with me'] };
        const c = makeConfig({ ...base, sites: [station] });
        assert.deepEqual(c.sites[0], { ...station, credit: 'Radio X' });
        assert.throws(() => makeConfig({ ...base, sites: [{ ...station, rooms: ['Bad Room'] }] }), /rooms are/);
        assert.throws(() => makeConfig({ ...base, sites: [{ ...station, nowPlaying: 'http://api.example/np' }] }), /nowPlaying is a plain https/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'f', kind: 'feed', url: 'https://x.example/', rooms: [] }] }), /a station's/);
        //  only its status is fetched, never the stream
        const asked: string[] = [];
        let now = 1_000_000;
        const sites = new Sites(c.sites, {
            now: () => now,
            get: async (url: URL) => {
                asked.push(url.href);
                return reply(200, JSON.stringify({ is_online: true, now_playing: { song: { artist: 'Ana', title: 'Night\u0007 drive' } } }));
            },
        });
        await sites.fetchDue();
        assert.deepEqual(asked, ['https://api.example/np']);
        const listed = sites.list()[0] as Record<string, unknown>;
        assert.deepEqual([listed.kind, listed.live, listed.playing, listed.credit, listed.rooms], ['station', true, 'Ana - Night drive', 'Radio X', ['workshop', 'with me']]);
        //  read again each minute
        await sites.fetchDue();
        assert.equal(asked.length, 1);
        now += StationEveryMs;
        await sites.fetchDue();
        assert.equal(asked.length, 2);
        //  without a status, nothing is fetched and nothing is known
        const quiet = new Sites(makeConfig({ ...base, sites: [{ ...station, nowPlaying: undefined }] }).sites, { get: async () => assert.fail('fetched') });
        await quiet.fetchDue();
        assert.equal((quiet.list()[0] as { live: unknown }).live, null);
        //  Icecast's status too
        assert.deepEqual(stationStatus({ icestats: { source: { title: 'Track one' } } }), { live: true, playing: 'Track one' });
        assert.deepEqual(stationStatus({ icestats: {} }), { live: false, playing: null });
        assert.deepEqual(stationStatus('nonsense'), { live: null, playing: null });
    });

    it("are screens too (resource_node.md §1.2): a style, words listed or from a feed, offered in the rooms named", async () => {
        const base = { name: 'anasnode', domain: 'hub.test', owner: Owner };
        const c = makeConfig({
            ...base,
            sites: [
                { name: 'news', url: 'https://news.example/feed.xml', kind: 'feed' },
                { name: 'wall', kind: 'screen', rooms: ['workshop'], words: ['  WAKE   UP '], wordsFrom: 'news' },
            ],
        });
        assert.deepEqual(c.sites[1], { name: 'wall', url: '', kind: 'screen', style: 'rain', rooms: ['workshop'], words: ['WAKE UP'], wordsFrom: 'news' });
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'w', kind: 'screen', style: 'cartoons' }] }), /style is rain/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'w', kind: 'screen', url: 'https://x.example/' }] }), /has no url/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'w', kind: 'screen', wordsFrom: 'nothing' }] }), /one of the node's feeds/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'w', kind: 'screen', words: ['x'.repeat(61)] }] }), /up to 60/);
        //  never fetched itself; its feed's titles follow its own words
        const sites = new Sites(c.sites, { get: async () => reply(200, Rss) });
        await sites.fetchDue();
        const wall = sites.list()[1] as Record<string, unknown>;
        assert.deepEqual([wall.kind, wall.style, wall.rooms, wall.words], ['screen', 'rain', ['workshop'], ['WAKE UP', 'First thing', 'Second — x']]);
    });

    it('are served to the hub: the list, and pictures among the files', async () => {
        const config = makeConfig({
            name: 'anasnode',
            domain: 'hub.test',
            owner: Owner,
            sites: [{ name: 'cam', url: 'https://cam.example/now.png', kind: 'picture' }],
        });
        const sites = new Sites(config.sites, { get: async () => reply(200, Png) });
        await sites.fetchDue();
        const server = createNodeServer(config, new Files([]), () => {}, sites);
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as AddressInfo).port;
        const get = (path: string) =>
            new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
                request({ host: '127.0.0.1', port, path, headers: { Host: 'anasnode.hub.test' }, agent: false }, res => {
                    const chunks: Buffer[] = [];
                    res.on('data', c => chunks.push(c));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
                })
                    .on('error', reject)
                    .end();
            });
        try {
            const list = JSON.parse((await get('/_node/sites.json')).body.toString());
            checkOutput('nexus.cyberspace.node.listSites', list);
            assert.equal(list.sites[0].name, 'cam');
            assert.deepEqual(list.for, [Owner]);
            const files = JSON.parse((await get('/_node/files.json')).body.toString());
            checkOutput('nexus.cyberspace.node.listFiles', files);
            assert.equal(files.files[0].path, '@sites/cam.png');
            assert.deepEqual(files.files[0].for, [Owner]);
            const pic = await get(`/_node/files/${files.files[0].sha256}`);
            assert.equal(pic.status, 200);
            assert.ok(pic.body.equals(Png));
        } finally {
            server.close();
        }
    });
});
