//  The settings page's parts that change the node's config file (plan H55),
//  the browsers it remembers, and what a running node takes up of a change

import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Browsers, MaxBrowsers, RememberMs } from '../src/browsers.ts';
import { forOf, makeConfig } from '../src/config.ts';
import { ConfigFile, differences, takeUp } from '../src/config_file.ts';
import { Files } from '../src/files.ts';
import { findPerson, PersonError, systemTxt } from '../src/people.ts';
import { ScreenPrograms, StoppedSays } from '../src/screens.ts';
import { openerPage, settingsHandler } from '../src/settings.ts';
import { ConfigPages, folderName, whyNotFolder } from '../src/settings_config.ts';

const Owner = 'did:plc:anaanaanaanaanaanaanaana';
const Ben = 'did:plc:benbenbenbenbenbenbenben';
const Cara = 'did:plc:caracaracaracaracaracara';
const Program = new URL('../../programs/screen/screen.wasm', import.meta.url);
const made: string[] = [];
let dir: string;
let art: string;
let music: string;
let file: ConfigFile;
const written = () => JSON.parse(readFileSync(file.file, 'utf8')) as Record<string, any>;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'node-set-'));
    made.push(dir);
    art = join(dir, 'things', 'Art');
    music = join(dir, 'things', 'Müsic!');
    mkdirSync(art, { recursive: true });
    mkdirSync(music);
    mkdirSync(join(dir, 'node', 'node-data'), { recursive: true });
    mkdirSync(join(dir, 'home', 'ana'), { recursive: true });
    writeFileSync(join(art, 'a.txt'), 'a');
    writeFileSync(join(music, 'b.txt'), 'b');
    file = new ConfigFile(join(dir, 'node', 'node.json'));
    writeFileSync(file.file, JSON.stringify({ name: 'anasnode', domain: 'hub.test', owner: Owner, mine: 'kept', folders: [{ name: 'art', path: art }] }));
});
after(() => made.forEach(d => rmSync(d, { recursive: true, force: true })));

const people: Record<string, string> = { 'ben.example': Ben, 'cara.example': Cara };
function pagesOf() {
    const config = file.read();
    const files = new Files(config.folders);
    const pages = new ConfigPages({
        config,
        file,
        apply: next => {
            takeUp(config, next);
            files.setFolders(config.folders);
        },
        folders: () => ({ counts: files.counts(), problems: files.problems, looking: false }),
        programs: () => [],
        find: async given => {
            if (!people[given]) {
                throw new PersonError(`couldn't find who ${given} is`);
            }
            return { did: people[given]!, handle: given };
        },
        home: join(dir, 'home', 'ana'),
    });
    const post = (path: string, form: string | Record<string, string>) => pages.post(path, new URLSearchParams(form));
    return { config, files, pages, post };
}

describe('the config file, changed', () => {
    it('keeps what else is in it, the file as it was beside it, and writes nothing a node would not start with', () => {
        const before = readFileSync(file.file, 'utf8');
        file.change(raw => void (raw.receiveMB = 5));
        assert.equal(written().mine, 'kept');
        assert.equal(written().receiveMB, 5);
        assert.equal(readFileSync(`${file.file}.last`, 'utf8'), before);
        const now = readFileSync(file.file, 'utf8');
        assert.throws(() => file.change(raw => void (raw.receiveMB = 0)), /receiveMB/);
        assert.equal(readFileSync(file.file, 'utf8'), now);
        assert.ok(!existsSync(`${file.file}.new`));
        file.undo();
        assert.equal(written().receiveMB, undefined);
        file.undo();
        assert.equal(written().receiveMB, 5, 'undone again, it is back');
    });

    it('says what a running node can take up, and what waits for a start', () => {
        const config = file.read();
        const next = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'art', path: art }], inbox: 'art', port: 9000 });
        assert.deepEqual(differences(config, { ...next, dataDir: config.dataDir }), { live: ['inbox'], restart: ['port'] });
        takeUp(config, next);
        assert.equal(config.inbox, 'art');
        assert.equal(config.port, 8830);
        delete next.inbox;
        takeUp(config, next);
        assert.equal('inbox' in config, false);
    });
});

describe('its folders', () => {
    it('are added, shown to the owner only, and taken away with who they were shared with', async () => {
        const { config, files, post } = pagesOf();
        await files.scan();
        assert.match((await post('/folders/add', { path: `"${music}"` }))!, /^M-sic- is added/);
        assert.deepEqual(config.folders.map(f => f.name), ['art', 'M-sic-']);
        await files.scan();
        assert.deepEqual(files.list().map(f => f.path), ['art/a.txt', 'M-sic-/b.txt']);
        assert.deepEqual(forOf(config, 'M-sic-/b.txt'), [Owner]);
        await post('/folders/share', { folder: 'M-sic-', who: 'anyone' });
        await post('/inbox', { inbox: 'M-sic-', mb: '10' });
        assert.deepEqual(forOf(config, 'M-sic-/b.txt'), [Owner, 'anyone']);
        await post('/folders/remove', { folder: 'M-sic-' });
        assert.deepEqual(files.list().map(f => f.path), ['art/a.txt'], 'gone at once, before another look');
        assert.equal(written().rules, undefined);
        assert.equal(written().inbox, undefined);
        assert.ok(existsSync(join(music, 'b.txt')), 'its files are left alone');
        await assert.rejects(post('/folders/remove', { folder: 'art' }), /needs a folder/, 'not the last thing it has');
    });

    it('a folder taken away while the node is looking is not brought back by that look', async () => {
        const { files } = pagesOf();
        const look = files.scan();
        files.setFolders([]);
        await look;
        assert.deepEqual(files.list(), []);
    });

    it('are not whole drives or homes, nor any holding the node’s own files', async () => {
        const own = { files: [file.file], dataDir: join(dir, 'node', 'node-data'), home: join(dir, 'home', 'ana') };
        assert.equal(await whyNotFolder(art, own), null);
        assert.match((await whyNotFolder(join(dir, 'node'), own))!, /password/);
        assert.match((await whyNotFolder(own.dataDir, own))!, /own files/);
        assert.match((await whyNotFolder(join(dir, 'home'), own))!, /home folder/);
        assert.match((await whyNotFolder(own.home, own))!, /home folder/);
        assert.match((await whyNotFolder(process.platform === 'win32' ? 'C:\\' : '/', own))!, /whole drive/);
        assert.match((await whyNotFolder('things', own))!, /whole path/);
        assert.match((await whyNotFolder(join(art, 'a.txt'), own))!, /not a folder/);
        assert.match((await whyNotFolder(join(dir, 'none'), own))!, /no folder there/);
    });

    it('take files from the hub’s page only once allowed here, and not after it’s stopped', async () => {
        const { config, post } = pagesOf();
        assert.equal(config.folders[0]!.uploads, undefined);
        await post('/folders/uploads', { folder: 'art', allow: 'yes' });
        assert.equal(config.folders[0]!.uploads, true);
        assert.equal(written().folders[0].uploads, true);
        await post('/folders/uploads', { folder: 'art', allow: '' });
        assert.equal(config.folders[0]!.uploads, undefined);
        assert.equal('uploads' in written().folders[0], false);
        //  a leave of its own: adding files gives none to move or delete them
        await post('/folders/uploads', { folder: 'art', allow: 'yes' });
        assert.equal(config.folders[0]!.manage, undefined);
        await post('/folders/manage', { folder: 'art', allow: 'yes' });
        assert.deepEqual([config.folders[0]!.manage, written().folders[0].manage], [true, true]);
        await post('/folders/manage', { folder: 'art', allow: '' });
        assert.deepEqual([config.folders[0]!.manage, config.folders[0]!.uploads], [undefined, true]);
        await assert.rejects(post('/folders/uploads', { folder: 'other', allow: 'yes' }), /isn’t one of your node/);
    });

    it('get a name of their own', () => {
        assert.equal(folderName('/x/Art', ['Art', 'Art 2']), 'Art 3');
        assert.equal(folderName('/x/..hidden', []), 'hidden');
        assert.equal(folderName('/x/日本', []), 'folder');
    });

    it('are chosen from those on this computer, never over the network', async () => {
        const { pages } = pagesOf();
        const page = await pages.choose(join(dir, 'things'));
        assert.match(page, /at=[^"]*Art">Art</);
        assert.match(await pages.choose(join(dir, 'node')), /password/);
        for (const at of ['\\\\evil.example\\share', '//evil.example/share', 'things']) {
            await assert.rejects(pages.choose(at), /isn’t a folder on this computer/);
        }
    });
});

describe('who can see a folder', () => {
    it('people by handle, kept by their DID; one not found changes nothing', async () => {
        const { config, pages, post } = pagesOf();
        await post('/folders/share', { folder: 'art', who: 'people', add: 'ben.example\ncara.example' });
        assert.deepEqual(forOf(config, 'art/a.txt'), [Owner, Ben, Cara]);
        assert.match(pages.sections(), /you and 2 others/);
        assert.match(pages.sections(), /ben\.example/);
        await assert.rejects(post('/folders/share', `folder=art&who=people&person=${Ben}&add=nobody.example`), /couldn't find who nobody/);
        assert.deepEqual(forOf(config, 'art/a.txt'), [Owner, Ben, Cara]);
        await post('/folders/share', `folder=art&who=people&person=${Ben}`);
        assert.deepEqual(forOf(config, 'art/a.txt'), [Owner, Ben]);
        assert.deepEqual(written().rules, [{ who: [Ben], names: { [Ben]: 'ben.example' }, resource: 'folder:art', do: ['read'] }]);
        await assert.rejects(post('/folders/share', { folder: 'art', who: 'people' }), /Name someone/);
        await assert.rejects(post('/folders/share', { folder: 'art' }), /Choose who/);
        await post('/folders/share', { folder: 'art', who: 'me' });
        assert.deepEqual(forOf(config, 'art/a.txt'), [Owner]);
    });

    it('finds a handle’s DID at its own domain: DNS first, then its site', async () => {
        const none = async () => Promise.reject(new Error('ENOTFOUND'));
        const site = (body: string) => async (url: URL) => {
            assert.equal(url.href, 'https://ben.example/.well-known/atproto-did');
            return { status: 200, location: null, type: 'text/plain', body: Buffer.from(body) };
        };
        assert.deepEqual(await findPerson('@Ben.example', { txt: async () => [['did=', Ben]], get: site(Cara) }), { did: Ben, handle: 'ben.example' });
        assert.deepEqual(await findPerson('ben.example', { txt: none, get: site(`${Ben}\n`) }), { did: Ben, handle: 'ben.example' });
        assert.deepEqual(await findPerson(Ben), { did: Ben });
        await assert.rejects(findPerson('ben.example', { txt: none, get: site('<html>') }), /couldn't find/);
        for (const bad of ['ben', '127.0.0.1', 'ben.example/x', 'did:key:abc']) {
            await assert.rejects(findPerson(bad, { txt: none, get: none }), /isn't a handle/, bad);
        }
    });
});

describe('looking a handle up on Windows', () => {
    it('asks Windows where Node can’t ask, but not where there’s no such record', async () => {
        const fails = (code: string) => async () => Promise.reject(Object.assign(new Error(code), { code }));
        const asked: string[] = [];
        const exec = async (_cmd: string, args: string[], input: string) => {
            assert.ok(!args.join(' ').includes('ben.example'));
            asked.push(input);
            return { code: 0, stdout: `did=${Ben}\r\n` };
        };
        const name = '_atproto.ben.example';
        assert.deepEqual(await systemTxt(name, { node: fails('ECONNREFUSED'), exec, platform: 'win32' }), [[`did=${Ben}`]]);
        await assert.rejects(systemTxt(name, { node: fails('ENOTFOUND'), exec, platform: 'win32' }));
        await assert.rejects(systemTxt(name, { node: fails('ECONNREFUSED'), exec, platform: 'linux' }));
        assert.deepEqual(asked, [name]);
    });
});

describe('what may run', () => {
    it('stops the programs left out, keeping others’ settings', async () => {
        const { post } = pagesOf();
        file.change(raw => void (raw.compute = { stopped: ['elsewhere'] }));
        await post('/compute', 'shown=wall&shown=door&run=door&every=30');
        assert.deepEqual(written().compute, { stopped: ['elsewhere', 'wall'], everySeconds: 30 });
        await assert.rejects(post('/compute', 'shown=wall&every=1'), /2 to 3600/);
    });

    it('a stopped screen shows nothing of its program, and goes on when let run', async () => {
        copyFileSync(Program, join(art, 'screen.wasm'));
        const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'art', path: art }], dataDir: dir, sites: [{ name: 'wall', kind: 'screen', words: ['One'], program: 'art/screen.wasm' }] });
        const screens = new ScreenPrograms(config.sites, config.folders, dir);
        const first = screens.after(0, 5000);
        await screens.start();
        assert.ok((await first).screens[0]!.values);
        screens.setRules({ stopped: ['wall'], everySeconds: 2 });
        const off = screens.list().screens[0]!;
        assert.equal(off.values, null);
        assert.equal(off.problem, StoppedSays);
        screens.watch(['wall']);
        assert.equal(screens.list().screens[0]!.compute.totalSteps, 1, 'watched, but still stopped');
        screens.setRules({ stopped: [], everySeconds: 2 });
        for (let seq = screens.list().seq; !screens.list().screens[0]!.values; seq = screens.list().seq) {
            await screens.after(seq, 5000);
        }
        assert.equal(screens.list().screens[0]!.problem, null);
        //  stopped while a run is under way: what it gives is dropped
        const r = (screens as unknown as { running: Map<string, { timer: NodeJS.Timeout | null; paused: boolean }> }).running.get('wall')!;
        clearTimeout(r.timer!);
        const run = screens.step(r as never);
        screens.setRules({ stopped: ['wall'], everySeconds: 2 });
        await run;
        assert.equal(screens.list().screens[0]!.values, null);
        assert.equal(r.paused, true);
        assert.equal(r.timer, null);
        screens.stop();
    });
});

describe('the browsers remembered', () => {
    it('over restarts, by their keys’ hashes, for a month from their last use', () => {
        const at = join(dir, 'b', 'browsers.json');
        let now = 1_000_000;
        const b = new Browsers(at, () => now);
        const key = b.add();
        assert.ok(!readFileSync(at, 'utf8').includes(key));
        now += RememberMs - 1;
        const again = new Browsers(at, () => now);
        assert.ok(again.knows(key));
        assert.ok(!again.knows('x') && !again.knows(null));
        assert.equal(again.touch(key), true);
        assert.equal(again.touch(key), false, 'not written again at once');
        now += RememberMs - 1;
        assert.ok(again.knows(key));
        now += 1;
        assert.ok(!again.knows(key));
        for (let i = 0; i < MaxBrowsers + 3; i++) {
            again.add();
        }
        const last = again.add();
        assert.equal(again.count, MaxBrowsers);
        again.forget(last);
        assert.equal(again.count, 1);
        assert.ok(again.knows(last));
    });

    it('takes a new token where the hub refused the last, and says how it went', async () => {
        const server = createServer();
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as AddressInfo).port;
        try {
            const { config, pages } = pagesOf();
            config.settingsPort = port;
            const given: string[] = [];
            const said: string[] = [];
            let state: 'refused' | 'connected' = 'refused';
            const hub = { state: () => state, newToken: async (t: string): Promise<'connected'> => (given.push(t), (state = 'connected')) };
            server.on('request', settingsHandler({ config, dropbox: null, store: 'a key file', pages, hub, token: 't'.repeat(32), log: l => said.push(l) }).handle);
            const origin = `http://localhost:${port}`;
            const call = async (method: string, path: string, more: Record<string, string> = {}, body?: string) => {
                const opened = await fetch(`${origin}/?t=${'t'.repeat(32)}`, { redirect: 'manual' });
                const r = await fetch(`${origin}${path}`, { method, body, redirect: 'manual', headers: { cookie: opened.headers.get('set-cookie')!.split(';')[0]!, 'content-type': 'application/x-www-form-urlencoded', ...more } });
                return { status: r.status, body: await r.text() };
            };
            assert.match((await call('GET', '/')).body, /It needs a new token[\s\S]*https:\/\/hub\.test\/node/);
            assert.match((await call('POST', '/hub/token', { origin }, 'token=nonsense')).body, /isn’t a token from the hub/);
            const fresh = `hub_${'a1B2'.repeat(10)}`;
            assert.equal((await call('POST', '/hub/token', { origin: 'https://evil.example' }, `token=${fresh}`)).status, 403);
            assert.deepEqual(given, []);
            assert.equal((await call('POST', '/hub/token', { origin }, `token=+${fresh}+`)).status, 303);
            assert.deepEqual(given, [fresh]);
            const now = (await call('GET', '/')).body;
            assert.match(now, /The new token works\.[\s\S]*Connected to the hub/);
            assert.doesNotMatch(now, /It needs a new token/);
            assert.ok(!said.join().includes(fresh), 'never in the log');
        } finally {
            server.close();
        }
    });

    it('open the page by its plain address after the link, over a restart; posts change the file', async () => {
        const server = createServer();
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as AddressInfo).port;
        try {
            const { config, pages } = pagesOf();
            config.settingsPort = port;
            const browsersAt = join(dir, 'browsers.json');
            const start = () => {
                const s = settingsHandler({ config, dropbox: null, store: 'a key file', pages, browsers: new Browsers(browsersAt) });
                server.removeAllListeners('request');
                server.on('request', s.handle);
                return s.link;
            };
            const call = (method: string, path: string, headers: Record<string, string> = {}, body = '') =>
                new Promise<{ status: number; cookie: string; body: string }>((resolve, reject) => {
                    const req = request({ host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, ...headers } }, res => {
                        let b = '';
                        res.on('data', c => (b += c));
                        res.on('end', () => resolve({ status: res.statusCode!, cookie: String(res.headers['set-cookie'] ?? '').split(';')[0]!, body: b }));
                    });
                    req.on('error', reject);
                    req.end(body);
                });
            const link = start();
            assert.ok(openerPage(link).includes(link));
            assert.equal((await call('GET', '/')).status, 403);
            const token = new URL(link).searchParams.get('t')!;
            const opened = await call('GET', `/?t=${token}`);
            const cookie = opened.cookie;
            assert.ok(cookie && !cookie.includes(token), 'a key of its own, not the link’s');
            start();
            assert.equal((await call('GET', `/?t=${token}`)).status, 403, 'the old link is over');
            assert.equal((await call('GET', '/', { cookie })).status, 200);
            const origin = `http://localhost:${port}`;
            assert.equal((await call('POST', '/inbox', { cookie, origin: 'https://evil.example' }, 'inbox=art&mb=7')).status, 403);
            assert.equal((await call('POST', '/inbox', { origin }, 'inbox=art&mb=7')).status, 403);
            assert.equal(written().inbox, undefined);
            assert.equal((await call('POST', '/inbox', { cookie, origin }, 'inbox=art&mb=7')).status, 303);
            assert.equal(written().inbox, 'art');
            assert.match((await call('GET', '/', { cookie })).body, /Copies sent to you go into art/);
            assert.doesNotMatch((await call('GET', '/', { cookie })).body, /Copies sent to you go into art/, 'said once');
            assert.match((await call('POST', '/inbox', { cookie, origin }, 'inbox=%3Cb%3E&mb=7')).body, /inbox is one of the node/);
            assert.equal((await call('GET', '/folders/choose', { cookie, 'sec-fetch-site': 'cross-site' })).status, 404);
            assert.equal((await call('GET', '/folders/choose', { cookie, 'sec-fetch-site': 'same-origin' })).status, 200);
            assert.equal((await call('GET', '/folders/remove?folder=art', { cookie })).status, 404);
            assert.equal((await call('POST', '/accounts/dropbox/sync', { cookie, origin })).status, 404);
        } finally {
            server.close();
        }
    });
});
