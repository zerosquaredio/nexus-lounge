//  Views' packages (build_view_host.md, H42 step 2): read from the hub's own
//  folder or a ZIP someone tries, checked, kept, and served under their own
//  policy; and what each act a view declares lets it send

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { zip, unzip } from '../src/zip.ts';
// @ts-expect-error: a browser script, plain JavaScript without types
import { actOf as actOf0 } from '../web/view_api.js';

const actOf = actOf0 as (kind: string, op?: string) => string | null;
import { MostTried, MostTriedEach, packageHash, readViewManifest, TriedMs, ViewPackages, viewFileHeaders, viewTheme } from '../src/view_packages.ts';

const manifest = (more: Record<string, unknown> = {}) => JSON.stringify({ name: 'Top down', words: 'The room from above.', version: '1.0', view: ['1.0'], runtime: ['canvas2d'], acts: ['move'], ...more });
const files = (more: Record<string, string> = {}) => ({ 'view.json': manifest(), 'index.html': '<!doctype html><script type="module" src="view.js"></script>', 'view.js': 'export {};', ...more });
const zipOf = (f: Record<string, string>) => zip(Object.entries(f).map(([name, data]) => ({ name, data })));

describe("a view's package", () => {
    it('is read from a ZIP: stored or deflated, each checked', () => {
        const got = unzip(zipOf({ 'a.txt': 'hello', 'b/c.js': 'x'.repeat(5000) }), 1 << 20, 10);
        assert.equal(got.get('a.txt')!.toString(), 'hello');
        assert.equal(got.get('b/c.js')!.length, 5000);
        assert.throws(() => unzip(Buffer.from('not a zip at all, nothing like one'), 1 << 20, 10), /not a ZIP file/);
        //  more files, or more bytes unpacked, than allowed: refused before inflating
        assert.throws(() => unzip(zipOf({ a: '1', b: '2', c: '3' }), 1 << 20, 2), /more than 2 files/);
        assert.throws(() => unzip(zipOf({ big: 'x'.repeat(100_000) }), 50_000, 10), /more than 50000 bytes unpacked/);
    });

    it("refuses a ZIP whose names aren't plain paths, or that lies about what it holds", () => {
        //  a hand-made ZIP: one entry, its name and sizes as given
        const one = (name: string, data: Buffer, claimed = data.length) => {
            const packed = deflateRawSync(data);
            const n = Buffer.from(name);
            const local = Buffer.alloc(30);
            local.writeUInt32LE(0x04034b50, 0);
            local.writeUInt16LE(8, 8);
            local.writeUInt32LE(packed.length, 18);
            local.writeUInt32LE(claimed, 22);
            local.writeUInt16LE(n.length, 26);
            const central = Buffer.alloc(46);
            central.writeUInt32LE(0x02014b50, 0);
            central.writeUInt16LE(8, 10);
            central.writeUInt32LE(packed.length, 20);
            central.writeUInt32LE(claimed, 24);
            central.writeUInt16LE(n.length, 28);
            const end = Buffer.alloc(22);
            end.writeUInt32LE(0x06054b50, 0);
            end.writeUInt16LE(1, 8);
            end.writeUInt16LE(1, 10);
            const centralAt = 30 + n.length + packed.length;
            end.writeUInt32LE(46 + n.length, 12);
            end.writeUInt32LE(centralAt, 16);
            return Buffer.concat([local, n, packed, central, n, end]);
        };
        for (const bad of ['../escape.js', '/root.js', 'a/../b.js', 'a\\b.js', 'a//b.js']) {
            assert.throws(() => unzip(one(bad, Buffer.from('x')), 1 << 20, 10), /not a plain file name/, bad);
        }
        //  a ZIP bomb claiming to be small: inflating stops at what it claims
        assert.throws(() => unzip(one('bomb.txt', Buffer.alloc(1_000_000), 100), 1 << 20, 10));
    });

    it("has a manifest saying what it is, what it needs and what it may do, checked against its files", () => {
        const names = new Set(['view.json', 'index.html']);
        const ok = readViewManifest(JSON.parse(manifest({ acts: ['move', 'build', 'move'], level: '3d' })), names);
        assert.ok('manifest' in ok);
        assert.deepEqual(ok.manifest.acts, ['move', 'build']);
        assert.equal(ok.manifest.entry, 'index.html');
        assert.equal(ok.manifest.level, '3d');
        const problem = (raw: Record<string, unknown>) => {
            const r = readViewManifest(raw, names);
            return 'problem' in r ? r.problem : '';
        };
        assert.match(problem({ ...JSON.parse(manifest()), name: '' }), /no name/);
        assert.match(problem({ ...JSON.parse(manifest()), entry: 'main.html' }), /isn't an HTML file in the package/);
        assert.match(problem({ ...JSON.parse(manifest()), view: [] }), /no version of the view protocol/);
        assert.match(problem({ ...JSON.parse(manifest()), runtime: ['vulkan'] }), /no runtime/);
        assert.match(problem({ ...JSON.parse(manifest()), acts: ['move', 'admin'] }), /acts this hub doesn't know: admin/);
        assert.match(problem([] as unknown as Record<string, unknown>), /not an object/);
    });

    it('counts each space message as the act it is, and none for what only the host does', () => {
        assert.equal(actOf('walk'), 'move');
        assert.equal(actOf('go'), 'move');
        assert.equal(actOf('express'), 'move');
        assert.equal(actOf('use'), 'use');
        assert.equal(actOf('edit', 'sit'), 'use');
        assert.equal(actOf('edit', 'take'), 'carry');
        assert.equal(actOf('edit', 'throw'), 'carry');
        assert.equal(actOf('hold'), 'carry');
        assert.equal(actOf('edit', 'make'), 'build');
        assert.equal(actOf('edit', 'remove'), 'build');
        assert.equal(actOf('build'), 'build');
        assert.equal(actOf('edit'), null);
        assert.equal(actOf('at'), null, 'opening a board is the host\'s');
        assert.equal(actOf('nonsense'), null);
    });

    it("is known by a hash of its files, whatever their order", () => {
        const a = new Map([['x', Buffer.from('1')], ['y', Buffer.from('2')]]);
        const b = new Map([['y', Buffer.from('2')], ['x', Buffer.from('1')]]);
        assert.equal(packageHash(a), packageHash(b));
        assert.notEqual(packageHash(a), packageHash(new Map([['x', Buffer.from('1')]])));
    });

    it("loads the hub's own from a folder, each subfolder a view, saying why one can't be taken", () => {
        const dir = mkdtempSync(join(tmpdir(), 'views-'));
        try {
            for (const [name, f] of [['good', files()], ['bad', { 'index.html': 'x' }]] as const) {
                mkdirSync(join(dir, name, 'lib'), { recursive: true });
                for (const [p, body] of Object.entries(f)) {
                    writeFileSync(join(dir, name, p), body);
                }
                writeFileSync(join(dir, name, 'lib', 'more.js'), '//');
            }
            const logs: string[] = [];
            const views = new ViewPackages({ log: l => logs.push(l) });
            const loaded = views.loadDir(dir);
            assert.equal(loaded.length, 1);
            assert.equal(loaded[0]!.source, 'hub');
            assert.deepEqual(logs, ['views: bad: no view.json at its top']);
            assert.equal(views.file(loaded[0]!.hash, 'lib/more.js')!.body.toString(), '//');
            //  its entry, for its address alone
            assert.match(views.file(loaded[0]!.hash, '')!.body.toString(), /<script/);
            assert.ok(views.file(loaded[0]!.hash, '')!.document);
            assert.equal(views.list(null).length, 1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("is tried from someone's ZIP (of the folder, or of what's in it), kept a while for them, then let go", () => {
        let now = 1_000_000;
        const views = new ViewPackages({ now: () => now });
        const tried = views.tryZip('did:plc:ana', zipOf(files()));
        assert.ok('hash' in tried);
        //  a ZIP of its folder: the folder taken away
        const folder = views.tryZip('did:plc:ana', zipOf(Object.fromEntries(Object.entries(files()).map(([p, b]) => [`topdown/${p}`, b]))));
        assert.ok('hash' in folder && folder.hash === tried.hash);
        assert.equal(views.list('did:plc:ana').length, 1);
        assert.equal(views.list('did:plc:ben').length, 0, "not listed for another, though its address works");
        assert.ok(views.file(tried.hash, 'view.js'));
        assert.match((views.tryZip('did:plc:ana', zipOf({ 'view.json': manifest(), 'index.html': 'x', 'evil.exe': 'MZ' })) as { problem: string }).problem, /evil.exe isn't a kind of file/);
        now += TriedMs + 1;
        assert.equal(views.get(tried.hash), null);
        assert.equal(views.file(tried.hash, ''), null);
    });

    it(`keeps at most ${MostTried} tried, letting the oldest go first`, () => {
        let now = 0;
        const views = new ViewPackages({ now: () => now });
        const hashes: string[] = [];
        for (let i = 0; i < MostTried + 5; i++) {
            now += 1000;
            const p = views.tryZip(`did:plc:p${i}`, zipOf(files({ 'n.txt': String(i) })));
            assert.ok('hash' in p);
            hashes.push(p.hash);
        }
        assert.equal(views.get(hashes[0]!), null);
        assert.ok(views.get(hashes.at(-1)!));
        assert.ok(hashes.filter(h => views.get(h)).length <= MostTried);
    });

    it(`keeps ${MostTriedEach} of one person's, their oldest going first, and nobody else's for it`, () => {
        let now = 0;
        const views = new ViewPackages({ now: () => now });
        const tried = (did: string, n: string) => {
            now += 1000;
            const p = views.tryZip(did, zipOf(files({ 'n.txt': n })));
            assert.ok('hash' in p);
            return p.hash;
        };
        const bens = tried('did:plc:ben', 'ben');
        const anas = Array.from({ length: MostTriedEach + 3 }, (_, i) => tried('did:plc:ana', String(i)));
        assert.ok(views.get(bens));
        assert.deepEqual(anas.map(h => !!views.get(h)), anas.map((_, i) => i >= 3));
    });

    it('is served under its own policy: its own files alone, no network, sandboxed, framed by this hub alone', () => {
        const hash = 'a'.repeat(64);
        const doc = viewFileHeaders('https://hub.example/', hash, 'text/html; charset=utf-8', true);
        const csp = doc['Content-Security-Policy']!;
        const own = `https://hub.example/view/${hash}/`;
        assert.match(csp, /^default-src 'none'/);
        assert.ok(csp.includes(`script-src ${own} 'wasm-unsafe-eval'`));
        assert.ok(csp.includes(`connect-src ${own}`), 'its own files, nothing else');
        assert.ok(csp.includes("webrtc 'block'"));
        assert.ok(!/connect-src[^;]*(https?:\/\/(?!hub\.example\/view\/)|\*)/.test(csp), 'no other address to reach');
        assert.ok(csp.includes('frame-ancestors https://hub.example'));
        assert.ok(csp.includes('sandbox allow-scripts allow-pointer-lock'));
        assert.ok(!csp.includes('allow-same-origin'));
        assert.equal(doc['Access-Control-Allow-Origin'], '*');
        assert.match(doc['Cache-Control']!, /immutable/);
        //  a script keeps the same reach where it runs as a worker
        const script = viewFileHeaders('https://hub.example', hash, 'text/javascript; charset=utf-8', false)['Content-Security-Policy']!;
        assert.ok(script.includes(`connect-src ${own}`));
        assert.ok(!script.includes('sandbox'));
        //  anything else: nothing
        assert.equal(viewFileHeaders('https://hub.example', hash, 'image/png', false)['Content-Security-Policy'], "default-src 'none'; sandbox");
    });

    it("may bring a page theme for the hub's controls, checked as people's themes are; one that can't be read is left off, the view still taken", () => {
        const colours = { bg: '#101018', fg: '#e8e8f0', dim: '#a8a8bc', line: '#3a3a52', accent: '#7fd4c0', ok: '#6fdc8c', caution: '#ffd25a', danger: '#ff7a7a', board: '#4fb3ff', person: '#ff4fd8', person2: '#c9a227' };
        const good = viewTheme({ colours, fonts: { body: 'sans' } }, 'Top down');
        assert.ok('css' in good);
        assert.match(good.css, /--bg: #101018/);
        //  text that can't be read against its background
        const faint = viewTheme({ colours: { ...colours, fg: '#14141c' } }, 'Top down');
        assert.ok('problem' in faint);
        assert.equal((viewTheme('dark', 'x') as { problem: string }).problem, 'its theme gives no colours');
        assert.match((viewTheme({ colours, fonts: { body: 'comic-sans' } }, 'x') as { problem: string }).problem, /no font/);
        const views = new ViewPackages();
        const withBad = views.tryZip('did:plc:ana', zipOf(files({ 'view.json': manifest({ theme: { colours: { ...colours, fg: '#14141c' } } }) })));
        assert.ok('hash' in withBad);
        assert.ok(withBad.themeProblem && !withBad.themeCss);
        const withGood = views.tryZip('did:plc:ana', zipOf(files({ 'view.json': manifest({ theme: { colours } }) })));
        assert.ok('hash' in withGood && withGood.themeCss && !withGood.themeProblem);
    });
});
