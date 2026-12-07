//  Step 2b: the token store, the settings page's guards, and Dropbox against
//  a stand-in

import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
//  what the node answers, checked against the hub's node protocol
import { checkOutput } from '../../hub/control/test/lexicon_check.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { ApiUrl, AuthorizeUrl, ContentUrl, Dropbox, parseLimits, TokenUrl } from '../src/dropbox.ts';
import { Files } from '../src/files.ts';
import { createNodeServer } from '../src/server.ts';
import { DpapiStore, KeychainStore, KeyFileStore, KeyringStore, openTokenStore, type Run } from '../src/secrets.ts';
import { settingsHandler } from '../src/settings.ts';

const Owner = 'did:plc:anaanaanaanaanaanaanaana';
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
let dir: string;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'node-accounts-'));
});
after(() => {
    rmSync(dir, { recursive: true, force: true });
});

describe('where sign-ins are kept', () => {
    it('in a key file, sealed, where there is no key store', async () => {
        const store = new KeyFileStore(join(dir, 's'));
        await store.set('dropbox', 'refresh-é-token');
        assert.equal(await store.get('dropbox'), 'refresh-é-token');
        const sealed = readFileSync(join(dir, 's', 'dropbox.sealed'), 'utf8');
        assert.ok(!sealed.includes('refresh'), 'not in the clear');
        if ('win32' !== process.platform) {
            assert.equal(statSync(join(dir, 's', 'key')).mode & 0o077, 0, 'the key file is the node user’s alone');
        }
        //  a different key can't open it
        rmSync(join(dir, 's', 'key'));
        await assert.rejects(store.get('dropbox'), /can't be opened/);
        await store.delete('dropbox');
        assert.equal(await store.get('dropbox'), null);
        await assert.rejects(store.set('../up', 'x'), /not a secret's name/);
    });

    it('never puts a secret on a command line', async () => {
        const calls: { cmd: string; args: string[]; input: string }[] = [];
        const kept = new Map<string, string>();
        const exec: Run = async (cmd, args, input) => {
            calls.push({ cmd, args, input });
            if ('secret-tool' === cmd) {
                const name = args[args.length - 1]!;
                if ('store' === args[0]) {
                    kept.set(name, input);
                    return { code: 0, stdout: '' };
                }
                if ('lookup' === args[0]) {
                    return kept.has(name) ? { code: 0, stdout: kept.get(name)! } : { code: 1, stdout: '' };
                }
                kept.delete(name);
                return { code: 0, stdout: '' };
            }
            if ('security' === cmd) {
                if ('-i' === args[0]) {
                    const m = / -a (\S+) -w ([0-9a-f]+)\n$/.exec(input)!;
                    kept.set(m[1]!, m[2]!);
                    return { code: 0, stdout: '' };
                }
                const name = args[args.indexOf('-a') + 1]!;
                if ('find-generic-password' === args[0]) {
                    return kept.has(name) ? { code: 0, stdout: `${kept.get(name)}\n` } : { code: 44, stdout: '' };
                }
                kept.delete(name);
                return { code: 0, stdout: '' };
            }
            //  powershell: a stand-in DPAPI that reverses the bytes, either way
            return { code: 0, stdout: Buffer.from(input.trim(), 'base64').reverse().toString('base64') };
        };
        for (const store of [new KeyringStore(exec), new KeychainStore(exec), new DpapiStore(join(dir, 'd'), exec)]) {
            await store.set('dropbox', 'the-refresh-token');
            assert.equal(await store.get('dropbox'), 'the-refresh-token', store.kind);
            await store.delete('dropbox');
            assert.equal(await store.get('dropbox'), null, store.kind);
        }
        const secretHex = Buffer.from('the-refresh-token').toString('hex');
        for (const c of calls) {
            assert.ok(!c.args.join(' ').includes('the-refresh-token') && !c.args.join(' ').includes(secretHex), `${c.cmd} ${c.args[0]}`);
        }
    });

    it("uses the system's store when it works, the key file when not", async () => {
        const broken: Run = async () => ({ code: 1, stdout: '' });
        assert.equal((await openTokenStore(join(dir, 'x'), { platform: 'linux', exec: broken })).kind, 'a key file');
        assert.equal((await openTokenStore(join(dir, 'x'), { platform: 'freebsd', exec: broken })).kind, 'a key file');
        const missing: Run = async () => ({ code: -1, stdout: '' });
        assert.equal((await openTokenStore(join(dir, 'x'), { platform: 'win32', exec: missing })).kind, 'a key file');
    });

    it('on Windows, with DPAPI itself', { skip: 'win32' !== process.platform }, async () => {
        const store = await openTokenStore(join(dir, 'w'));
        assert.equal(store.kind, 'Windows DPAPI');
        await store.set('dropbox', 'sealed for this user');
        assert.ok(!readFileSync(join(dir, 'w', 'dropbox.dpapi'), 'utf8').includes('sealed'));
        assert.equal(await store.get('dropbox'), 'sealed for this user');
    });
});

//  A stand-in Dropbox: its sign-in, its API and its files
function standIn() {
    const box = {
        code: 'good-code-1234567890',
        challenges: new Map<string, string>(),
        refresh: 'ref-one',
        valid: new Set<string>(),
        issued: 0,
        revoked: false,
        files: new Map<string, { path: string; body: Buffer; hash: string }>(),
        folders: ['/Art', '/Notes'],
        downloads: 0,
        lastToken: null as URLSearchParams | null,
        //  Dropbox not answering as it should
        down: false,
    };
    const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
    const put = (id: string, path: string, body: Buffer | string) =>
        box.files.set(id, { path, body: Buffer.from(body), hash: sha(Buffer.from(body)).slice(0, 20) });
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (box.down) {
            return json(503, { error_summary: 'service_unavailable/' });
        }
        const auth = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
        if (TokenUrl === url) {
            const form = new URLSearchParams(String(init?.body));
            box.lastToken = form;
            if ('authorization_code' === form.get('grant_type')) {
                const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
                if (form.get('code') !== box.code || ![...box.challenges.values()].includes(challenge)) {
                    return json(400, { error: 'invalid_grant' });
                }
            } else if (form.get('refresh_token') !== box.refresh || box.revoked) {
                return json(400, { error: 'invalid_grant' });
            }
            const token = `acc-${++box.issued}`;
            box.valid.add(token);
            return json(200, { access_token: token, expires_in: 14400, token_type: 'bearer', ...('authorization_code' === form.get('grant_type') ? { refresh_token: box.refresh } : {}) });
        }
        if (!box.valid.has(auth)) {
            return json(401, { error_summary: 'expired_access_token/' });
        }
        if (`${ApiUrl}/auth/token/revoke` === url) {
            box.revoked = true;
            box.valid.clear();
            return json(200, null);
        }
        if (`${ApiUrl}/files/list_folder` === url || `${ApiUrl}/files/list_folder/continue` === url) {
            const arg = JSON.parse(String(init?.body)) as { path?: string; recursive?: boolean; cursor?: string };
            const root = arg.cursor ? arg.cursor.split('|')[0]! : arg.path!;
            const page = arg.cursor ? Number(arg.cursor.split('|')[1]) : 0;
            const all = [
                ...box.folders.filter(f => '' === root).map(f => ({ '.tag': 'folder', path_display: f })),
                ...[...box.files.entries()]
                    .filter(([, f]) => f.path.startsWith(`${root}/`))
                    .map(([id, f]) => ({ '.tag': 'file', id, path_display: f.path, size: f.body.length, content_hash: f.hash })),
            ];
            //  two to a page, to follow the cursor
            const entries = all.slice(page * 2, page * 2 + 2);
            const more = all.length > page * 2 + 2;
            return json(200, { entries, has_more: more, cursor: `${root}|${page + 1}` });
        }
        if (`${ContentUrl}/files/download` === url) {
            const { path } = JSON.parse(new Headers(init?.headers).get('dropbox-api-arg')!) as { path: string };
            const f = box.files.get(path);
            box.downloads++;
            return f ? new Response(new Uint8Array(f.body), { status: 200 }) : json(409, { error_summary: 'path/not_found/' });
        }
        return json(404, {});
    }) as typeof fetch;
    return { box, put, fetchFn };
}

const png = (n: number) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(30, n)]);

describe('Dropbox', () => {
    async function connected(kind: 'folder' | 'full') {
        const s = standIn();
        const store = new KeyFileStore(join(dir, 'secrets'));
        const logs: string[] = [];
        const dropbox = new Dropbox({ folder: 'folderkey123', full: 'fullkey12345' }, store, dir, { fetch: s.fetchFn, log: l => logs.push(l) });
        const { url, state } = dropbox.begin(kind, 'http://localhost:8831/accounts/dropbox');
        const q = new URL(url).searchParams;
        s.box.challenges.set(state, q.get('code_challenge')!);
        return { ...s, store, dropbox, url, state, logs };
    }

    it('signs in with PKCE, keeps only the refresh token, sealed', async () => {
        const { box, store, dropbox, url, state } = await connected('folder');
        const q = new URL(url).searchParams;
        assert.ok(url.startsWith(`${AuthorizeUrl}?`));
        assert.equal(q.get('client_id'), 'folderkey123');
        assert.equal(q.get('code_challenge_method'), 'S256');
        assert.equal(q.get('token_access_type'), 'offline');
        assert.equal(q.get('redirect_uri'), 'http://localhost:8831/accounts/dropbox');
        await assert.rejects(dropbox.finish('not-the-state', box.code), /started too long ago, or not here/);
        await dropbox.finish(state, box.code);
        assert.equal(box.lastToken?.get('redirect_uri'), 'http://localhost:8831/accounts/dropbox');
        assert.equal(box.lastToken?.get('client_secret'), null, 'no secret');
        assert.equal(dropbox.kind, 'folder');
        assert.equal(await store.get('dropbox'), 'ref-one');
        const saved = readFileSync(join(dir, 'dropbox.json'), 'utf8');
        assert.ok(!saved.includes('ref-one') && !saved.includes('acc-'), 'no token in its listing');
        await assert.rejects(dropbox.finish(state, box.code), /started too long ago, or not here/, 'a state is used once');
    });

    it('lists the files the hub opens, downloads them once, and lets go of what goes', async () => {
        const { box, put, dropbox, state } = await connected('folder');
        put('id:a', '/Pics/cat.png', png(1));
        put('id:b', '/notes.txt', 'hello');
        put('id:c', '/big.png', Buffer.alloc(3 * 1024 * 1024, 1));
        put('id:d', '/song.mp3', 'not a kind the hub opens');
        put('id:e', '/Pics/dog.png', png(2));
        await dropbox.finish(state, box.code);
        await dropbox.sync();
        assert.deepEqual(
            dropbox.list().map(f => [f.path, f.type, f.sha256]),
            [
                ['@dropbox/Pics/cat.png', 'image/png', sha(png(1))],
                ['@dropbox/notes.txt', 'text/plain', sha('hello')],
                ['@dropbox/Pics/dog.png', 'image/png', sha(png(2))],
            ]
        );
        assert.equal(box.downloads, 3);
        const found = await dropbox.find(sha('hello'));
        assert.equal(readFileSync(found!.file, 'utf8'), 'hello');

        //  unchanged: not fetched again; changed: fetched; gone: let go
        put('id:b', '/notes.txt', 'hello again');
        box.files.delete('id:e');
        await dropbox.sync();
        assert.equal(box.downloads, 4);
        assert.deepEqual(dropbox.list().map(f => f.path), ['@dropbox/Pics/cat.png', '@dropbox/notes.txt']);
        assert.equal(await dropbox.find(sha(png(2))), null);
        assert.equal(readdirSync(join(dir, 'dropbox-cache')).length, 2);

        //  kept across a restart
        const again = new Dropbox({ folder: 'folderkey123', full: null }, new KeyFileStore(join(dir, 'secrets')), dir);
        await again.load();
        assert.equal(again.kind, 'folder');
        assert.equal(again.list().length, 2);
    });

    it('signs in again when its access expires, and forgets the account when Dropbox has', async () => {
        const { box, put, dropbox, state, store } = await connected('folder');
        put('id:a', '/a.txt', 'a');
        await dropbox.finish(state, box.code);
        box.valid.clear();
        await dropbox.sync();
        assert.equal(dropbox.list().length, 1, 'renewed with the refresh token');
        assert.equal(box.lastToken?.get('grant_type'), 'refresh_token');
        box.valid.clear();
        box.revoked = true;
        await dropbox.sync();
        assert.equal(dropbox.kind, null);
        assert.match(dropbox.problem!, /no longer lets the node in/);
        assert.equal(await store.get('dropbox'), null);
        assert.equal(dropbox.list().length, 0);
    });

    it('with full access, shows only the folders chosen', async () => {
        const { box, put, dropbox, state } = await connected('full');
        put('id:a', '/Art/cat.png', png(1));
        put('id:b', '/Notes/n.txt', 'n');
        put('id:c', '/Taxes/2026.txt', 'private');
        await dropbox.finish(state, box.code);
        await dropbox.sync();
        assert.equal(dropbox.list().length, 0, 'nothing until folders are chosen');
        assert.deepEqual(await dropbox.topFolders(), ['/Art', '/Notes']);
        await dropbox.chooseFolders(['/Art', '/Taxes', '/../etc']);
        assert.deepEqual(dropbox.folders, ['/Art'], 'only folders at its top');
        await dropbox.sync();
        assert.deepEqual(dropbox.list().map(f => f.path), ['@dropbox/Art/cat.png']);
    });

    it('disconnects: revoked at Dropbox, deleted here, its cache emptied', async () => {
        const { box, put, dropbox, state, store } = await connected('folder');
        put('id:a', '/a.txt', 'a');
        await dropbox.finish(state, box.code);
        await dropbox.sync();
        await dropbox.disconnect();
        assert.equal(box.revoked, true);
        assert.equal(await store.get('dropbox'), null);
        assert.equal(existsSync(join(dir, 'dropbox-cache')), false);
        assert.equal(dropbox.kind, null);
    });

    it("says when Dropbox stops answering, still serving what's cached, and when it answers again", async () => {
        const { box, put, dropbox, state } = await connected('folder');
        put('id:a', '/a.txt', 'a');
        await dropbox.finish(state, box.code);
        await dropbox.sync();
        assert.equal((dropbox.accounts()[0] as Record<string, unknown>).state, 'ok');
        box.down = true;
        await dropbox.sync();
        const a = dropbox.accounts()[0] as Record<string, unknown>;
        assert.equal(a.state, 'failing');
        assert.ok(a.since);
        assert.match(String(a.problem), /503/);
        assert.equal(dropbox.list().length, 1, "what's cached is still listed");
        assert.ok(await dropbox.find(sha('a')));
        //  still failing: it keeps the time it began
        await dropbox.sync();
        assert.equal((dropbox.accounts()[0] as Record<string, unknown>).since, a.since);
        box.down = false;
        await dropbox.sync();
        assert.deepEqual(
            [(dropbox.accounts()[0] as Record<string, unknown>).state, (dropbox.accounts()[0] as Record<string, unknown>).since],
            ['ok', null]
        );
    });

    it("says when Dropbox withdrew it, and nothing once the owner disconnects", async () => {
        const { box, put, dropbox, state } = await connected('folder');
        put('id:a', '/a.txt', 'a');
        await dropbox.finish(state, box.code);
        box.valid.clear();
        box.revoked = true;
        await dropbox.sync();
        const a = dropbox.accounts()[0] as Record<string, unknown>;
        assert.deepEqual([a.state, a.access], ['withdrawn', null]);
        //  across a restart too
        const again = new Dropbox({ folder: 'folderkey123', full: null }, new KeyFileStore(join(dir, 'secrets')), dir);
        await again.load();
        assert.equal((again.accounts()[0] as Record<string, unknown>).state, 'withdrawn');
        await again.disconnect();
        assert.deepEqual(again.accounts(), []);
    });

    it("fetches within the hub's limits, as the hub says them", async () => {
        assert.deepEqual(parseLimits('image:1024,text:99999999999,ansi:x,bogus:5000,model:512'), { image: 1024 });
        assert.equal(parseLimits('nothing:1'), null);
        const { box, put, dropbox, state } = await connected('folder');
        put('id:t', '/t.txt', 'x'.repeat(3000));
        await dropbox.finish(state, box.code);
        dropbox.setLimits({ text: 2048 });
        await dropbox.sync();
        assert.equal(dropbox.list().length, 0, 'larger than the hub opens');
        //  raising one looks again at once, without waiting for the next look
        await dropbox.setLimits({ text: 4096 });
        assert.equal(dropbox.list().length, 1);
    });

    it('is told the limits with the list, and answers how its accounts are', async () => {
        const { box, put, dropbox, state } = await connected('folder');
        put('id:t', '/t.txt', 'x'.repeat(3000));
        await dropbox.finish(state, box.code);
        const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, sites: [{ name: 'n', url: 'https://n.example/', kind: 'feed' }] });
        const server = createNodeServer(config, new Files([]), () => {}, null, dropbox);
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        const port = (server.address() as AddressInfo).port;
        const get = (path: string) =>
            new Promise<string>((resolve, reject) => {
                request({ host: '127.0.0.1', port, path, headers: { host: 'anasnode.hub.test' } }, res => {
                    let b = '';
                    res.on('data', c => (b += c));
                    res.on('end', () => resolve(b));
                })
                    .on('error', reject)
                    .end();
            });
        try {
            await get('/_node/files.json?max=image:2097152,text:2048,ansi:65536,model:8388608');
            await dropbox.sync();
            assert.equal(dropbox.list().length, 0, 'the hub said text is at most 2 KB');
            const said = JSON.parse(await get('/_node/accounts.json')) as { accounts: Record<string, unknown>[]; for: string[] };
            checkOutput('nexus.cyberspace.node.listAccounts', said);
            assert.deepEqual([said.accounts[0]!.service, said.accounts[0]!.state, said.accounts[0]!.access], ['dropbox', 'ok', 'folder']);
            assert.deepEqual(said.for, [Owner]);
        } finally {
            server.close();
        }
    });

    it('keeps within its cache', async () => {
        const s = standIn();
        const dropbox = new Dropbox({ folder: 'folderkey123', full: null }, new KeyFileStore(join(dir, 'secrets')), dir, { fetch: s.fetchFn, cacheBytes: 50 });
        const { url, state } = dropbox.begin('folder', null);
        assert.equal(new URL(url).searchParams.get('redirect_uri'), null, 'the code is pasted');
        s.box.challenges.set(state, new URL(url).searchParams.get('code_challenge')!);
        s.put('id:a', '/a.png', png(1));
        s.put('id:b', '/b.png', png(2));
        await dropbox.finish(state, s.box.code);
        await dropbox.sync();
        assert.equal(dropbox.list().length, 1);
        assert.match(dropbox.problem!, /cache is full/);
    });
});

describe('the settings page', () => {
    let server: Server;
    let port: number;
    let box: ReturnType<typeof standIn>;
    let dropbox: Dropbox;
    const token = 'a'.repeat(48);

    before(async () => {
        box = standIn();
        const d = mkdtempSync(join(tmpdir(), 'node-settings-'));
        dropbox = new Dropbox({ folder: 'folderkey123', full: 'fullkey12345' }, new KeyFileStore(join(d, 's')), d, { fetch: box.fetchFn });
        server = createServer();
        await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
        port = (server.address() as AddressInfo).port;
        const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'art', path: '/tmp/art' }], settingsPort: port });
        const { handle, link } = settingsHandler({ config, dropbox, store: 'a key file', token });
        assert.equal(link, `http://localhost:${port}/?t=${token}`);
        server.on('request', handle);
    });
    after(() => {
        server.close();
    });

    const call = (method: string, path: string, headers: Record<string, string> = {}, body = '') =>
        new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
            const req = request(
                { host: '127.0.0.1', port, method, path, headers: { host: `localhost:${port}`, ...headers } },
                res => {
                    let b = '';
                    res.on('data', c => (b += c));
                    res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: b }));
                }
            );
            req.on('error', reject);
            req.end(body);
        });
    const cookie = () => `cnx_node_${port}=${token}`;
    const origin = () => `http://localhost:${port}`;

    it('takes its token from the printed link, as a cookie, and nothing without it', async () => {
        assert.equal((await call('GET', '/')).status, 403);
        assert.equal((await call('GET', `/?t=${'b'.repeat(48)}`)).status, 403);
        const r = await call('GET', `/?t=${token}`);
        assert.equal(r.status, 303);
        assert.equal(r.headers.location, '/');
        assert.match(String(r.headers['set-cookie']), /HttpOnly; SameSite=Lax/);
        const home = await call('GET', '/', { cookie: cookie() });
        assert.equal(home.status, 200);
        assert.match(home.body, /Connect: Its own folder/);
        assert.match(home.body, /Connect: All of Dropbox, read-only/);
        assert.match(String(home.headers['content-security-policy']), /default-src 'none'/);
    });

    it('answers only to its own Host', async () => {
        for (const host of ['evil.example', `localhost:${port + 1}`, `127.0.0.2:${port}`, 'anasnode.hub.test']) {
            assert.equal((await call('GET', '/', { host, cookie: cookie() })).status, 421, host);
        }
        assert.equal((await call('GET', '/', { host: `127.0.0.1:${port}`, cookie: cookie() })).status, 200);
    });

    it('changes nothing but by a POST from its own page', async () => {
        const body = 'kind=folder';
        const form = { 'content-type': 'application/x-www-form-urlencoded' };
        assert.equal((await call('GET', '/accounts/dropbox/connect', { cookie: cookie() })).status, 404);
        assert.equal((await call('POST', '/accounts/dropbox/connect', { ...form, cookie: cookie() }, body)).status, 403, 'no Origin');
        assert.equal((await call('POST', '/accounts/dropbox/connect', { ...form, cookie: cookie(), origin: 'https://evil.example' }, body)).status, 403);
        assert.equal(
            (await call('POST', '/accounts/dropbox/connect', { ...form, cookie: cookie(), origin: origin(), 'sec-fetch-site': 'cross-site' }, body)).status,
            403
        );
        assert.equal((await call('POST', '/accounts/dropbox/connect', { ...form, origin: origin() }, body)).status, 403, 'no token');
        assert.equal((await call('PUT', '/', { cookie: cookie(), origin: origin() })).status, 405);
    });

    it('connects Dropbox: off to its sign-in, back with the code, the state checked', async () => {
        const form = { 'content-type': 'application/x-www-form-urlencoded', cookie: cookie(), origin: origin() };
        //  this test's port isn't the registered one: the code is pasted
        const r = await call('POST', '/accounts/dropbox/connect', form, 'kind=folder');
        assert.equal(r.status, 200);
        const href = /href="(https:\/\/www\.dropbox\.com[^"]+)"/.exec(r.body)![1]!.replace(/&amp;/g, '&');
        const q = new URL(href).searchParams;
        box.box.challenges.set(q.get('state')!, q.get('code_challenge')!);
        const wrong = await call('POST', '/accounts/dropbox/code', form, `state=nope&code=${box.box.code}`);
        assert.match(wrong.body, /started too long ago, or not here/);
        const ok = await call('POST', '/accounts/dropbox/code', form, `state=${q.get('state')}&code=${box.box.code}`);
        assert.equal(ok.status, 303);
        assert.equal(dropbox.kind, 'folder');
        assert.match((await call('GET', '/', { cookie: cookie() })).body, /Connected: its own folder/);
        //  Dropbox's return, as a GET, takes only a state it gave
        const back = await call('GET', `/accounts/dropbox?state=forged&code=${box.box.code}`, { cookie: cookie() });
        assert.match(back.body, /started too long ago, or not here/);
        assert.equal((await call('POST', '/accounts/dropbox/disconnect', form)).status, 303);
        assert.equal(dropbox.kind, null);
    });
});
