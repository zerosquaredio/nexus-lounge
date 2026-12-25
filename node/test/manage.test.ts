//  Files moved, renamed and deleted from the hub's page (manage.ts): only
//  where it's allowed, nothing replaced, nothing lost
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Abouts } from '../src/about.ts';
import { Corrections } from '../src/corrections.ts';
import { Files } from '../src/files.ts';
import { BinName, Manager, type Asked, type ManagerDeps } from '../src/manage.ts';

describe("the owner's files, arranged from the hub's page", () => {
    let dir: string;
    let config: { folders: { name: string; path: string; manage?: true }[]; sites: object[] };
    let files: Files;
    let abouts: Abouts;
    let manager: Manager;
    const at = (...p: string[]) => join(dir, ...p);
    const put = (path: string, body = path) => {
        mkdirSync(at(path, '..'), { recursive: true });
        writeFileSync(at(path), body);
    };
    const read = (path: string) => readFileSync(at(path), 'utf8');
    const make = (more: Partial<ManagerDeps> = {}) => new Manager({ config: config as never, abouts, ...more });
    const look = async () => {
        await files.scan();
        await abouts.learn(files);
    };
    const ask = async (asked: Asked, m = manager) => {
        const r = await m.arrange(asked);
        await look();
        return r;
    };
    //  why the one thing asked wasn't done
    const refused = async (asked: Asked, why: RegExp, m = manager) => {
        const r = await ask(asked, m);
        assert.equal(r.done.length, 0, JSON.stringify(r));
        assert.match(r.failed[0]!.why, why);
    };

    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'manage-'));
        for (const p of ['art/a.png', 'art/doors/b.glb', 'art/doors/deep/c.txt', 'music/song.ogg', 'plain/x.txt', 'outside/secret.txt']) {
            put(p);
        }
        config = { folders: [{ name: 'art', path: at('art'), manage: true }, { name: 'music', path: at('music'), manage: true }, { name: 'plain', path: at('plain') }], sites: [] };
        files = new Files(config.folders);
        const own = new Corrections(at('data/corrections.json'));
        await own.load();
        abouts = new Abouts(at('data/about.json'), () => {}, own);
        manager = make();
        await look();
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('makes folders, moves and renames, never in place of anything', async () => {
        assert.deepEqual(await ask({ do: 'folder', to: 'art', name: 'New ones' }), { done: [{ path: 'art', now: 'art/New ones' }], failed: [] });
        assert.deepEqual(files.empty, ['art/New ones'], 'shown though nothing is in it');
        assert.deepEqual((await ask({ do: 'move', paths: ['art/a.png', 'art/doors', 'art/none.png'], to: 'art/New ones' })), {
            done: [{ path: 'art/a.png', now: 'art/New ones/a.png' }, { path: 'art/doors', now: 'art/New ones/doors' }],
            failed: [{ path: 'art/none.png', why: 'it isn’t there any more' }],
        });
        assert.equal(read('art/New ones/doors/deep/c.txt'), 'art/doors/deep/c.txt');
        //  a name that's taken
        put('art/a.png', 'another');
        put('art/doors/z.txt');
        await look();
        assert.equal((await ask({ do: 'move', paths: ['art/a.png'], to: 'art/New ones' })).done[0]!.now, 'art/New ones/a (2).png');
        assert.equal((await ask({ do: 'move', paths: ['art/doors'], to: 'art/New ones' })).done[0]!.now, 'art/New ones/doors (2)');
        assert.equal(read('art/New ones/a.png'), 'art/a.png');
        assert.equal(read('art/New ones/a (2).png'), 'another');
        await refused({ do: 'rename', paths: ['art/New ones/a (2).png'], name: 'a.png' }, /there’s a a\.png there already/);
        await refused({ do: 'folder', to: 'art', name: 'New ones' }, /already/);
        assert.equal((await ask({ do: 'rename', paths: ['art/New ones/a (2).png'], name: 'A cat.PNG' })).done[0]!.now, 'art/New ones/A cat.PNG');
        assert.equal((await ask({ do: 'rename', paths: ['art/New ones/a.png'], name: 'A.png' })).done[0]!.now, 'art/New ones/A.png', 'only its capitals');
        assert.ok(readdirSync(at('art/New ones')).includes('A.png'));
        await refused({ do: 'move', paths: ['art/New ones/A.png'], to: 'art/New ones' }, /in that folder already/);
        await refused({ do: 'move', paths: ['art/New ones'], to: 'art/New ones/doors' }, /inside itself/);
    });

    it('keeps a name’s ending, and makes a name safe', async () => {
        for (const name of ['a.exe', 'a', 'a.png.lnk', 'a.png.', 'a.png:x.exe']) {
            const r = await ask({ do: 'rename', paths: ['art/a.png'], name });
            for (const d of r.done) {
                assert.match(d.now!, /\.png$/, name);
            }
        }
        const now = files.list().find(f => /^art\/[^/]*\.png$/.test(f.path))!.path;
        assert.equal((await ask({ do: 'rename', paths: [now], name: '../../out.png' })).done[0]!.now, 'art/out.png');
        assert.equal((await ask({ do: 'folder', to: 'art', name: '..' })).done[0]!.now, 'art/file');
        assert.equal((await ask({ do: 'folder', to: 'art', name: '.hidden/con' })).done[0]!.now, 'art/_con');
        assert.equal(read('outside/secret.txt'), 'outside/secret.txt');
    });

    it('reaches nothing it isn’t allowed: other folders, links, hidden things, other spellings', async () => {
        symlinkSync(at('outside'), at('art/link'), 'junction');
        put('art/.git/config');
        await refused({ do: 'delete', paths: ['plain/x.txt'] }, /isn’t allowed in plain/);
        await refused({ do: 'move', paths: ['art/a.png'], to: 'plain' }, /isn’t allowed in plain/);
        for (const path of ['art', 'music']) {
            await refused({ do: 'delete', paths: [path] }, /own folders/);
        }
        const odd = ['art/link', 'art/link/secret.txt', 'art/.git', 'art/.git/config', 'art/../outside/secret.txt', 'art/doors/../../outside/secret.txt', 'art/doors\\..\\..\\outside', 'art//a.png', 'art/a.png::$DATA', 'art/a.png.', 'art/a.png ', 'art/A.PNG', 'art/DOORS/b.glb', 'art/', '', '/', `${at('outside')}/secret.txt`, 'art/a.png\0'];
        for (const path of odd) {
            await refused({ do: 'delete', paths: [path] }, /./);
            await refused({ do: 'move', paths: ['art/a.png'], to: path }, /./);
        }
        await ask({ do: 'delete', paths: ['music/song.ogg'] });
        await refused({ do: 'move', paths: [`music/${BinName}`], to: 'art' }, /isn’t there/);
        assert.equal(read('outside/secret.txt'), 'outside/secret.txt');
        assert.equal(read('art/a.png'), 'art/a.png');
        assert.ok(existsSync(at('art/.git/config')));
        //  its owner stops allowing it
        delete config.folders[0]!.manage;
        await refused({ do: 'delete', paths: ['art/a.png'] }, /isn’t allowed in art/);
        await assert.rejects(manager.arrange({ do: 'delete', paths: [] }), /nothing was chosen/);
        await assert.rejects(manager.arrange({ do: 'delete', paths: Array.from({ length: 201 }, (_, i) => `art/${i}`) }), /at most 200/);
    });

    it('puts what’s deleted in a bin, never listed, and back again', async () => {
        assert.equal((await ask({ do: 'delete', paths: ['art/doors', 'art/a.png'] })).done.length, 2);
        assert.deepEqual(files.list().map(f => f.path), ['music/song.ogg', 'plain/x.txt']);
        assert.deepEqual(manager.bin.map(b => [b.path, b.files, b.folder]).sort(), [['art/a.png', 1, false], ['art/doors', 2, true]]);
        //  known again after a restart
        manager = make();
        await manager.readBins();
        const id = (path: string) => manager.bin.find(b => b.path === path)!.id;
        put('art/a.png', 'a newer one');
        assert.equal((await ask({ do: 'restore', paths: [id('art/a.png')] })).done[0]!.now, 'art/a (2).png');
        assert.equal(read('art/a.png'), 'a newer one');
        assert.equal((await ask({ do: 'restore', paths: [id('art/doors')] })).done[0]!.now, 'art/doors');
        assert.equal(read('art/doors/deep/c.txt'), 'art/doors/deep/c.txt');
        assert.deepEqual(manager.bin, []);
        //  its folder gone meanwhile
        await ask({ do: 'delete', paths: ['art/doors/deep/c.txt'] });
        await ask({ do: 'delete', paths: ['art/doors'] });
        assert.equal((await ask({ do: 'restore', paths: [id('art/doors/deep/c.txt')] })).done[0]!.now, 'art/doors/deep/c.txt');
        await refused({ do: 'restore', paths: ['../../outside'] }, /isn’t in the bin/);
        //  for good, from the settings page
        assert.equal(manager.binSize.things, 1);
        await manager.emptyBins();
        assert.equal(manager.binSize.things, 0);
        assert.equal(existsSync(at('art', BinName)), false);
        assert.equal(read('art/doors/deep/c.txt'), 'art/doors/deep/c.txt');
    });

    it('puts nothing back from a record made to point elsewhere', async () => {
        await ask({ do: 'delete', paths: ['art/a.png'] });
        const id = manager.bin[0]!.id;
        writeFileSync(at('art', BinName, `${id}.json`), JSON.stringify({ was: '../outside/a.png', at: new Date().toISOString() }));
        await manager.readBins();
        await refused({ do: 'restore', paths: [id] }, /something else/);
        assert.deepEqual(readdirSync(at('outside')), ['secret.txt']);
        assert.ok(existsSync(at('art', BinName, id, 'a.png')), 'still in the bin');
    });

    it('to another disk copies, checks, and only then lets go', async () => {
        let copies = 0;
        const other = { rename: (async (a: string, b: string) => {
            if (/music/.test(b)) {
                copies++;
                throw Object.assign(new Error('cross-device'), { code: 'EXDEV' });
            }
            return rename(a, b);
        }) as typeof rename };
        await refused({ do: 'move', paths: ['art/a.png'], to: 'music' }, /nearly full/, make({ ...other, disk: async () => 1e6 }));
        assert.equal(read('art/a.png'), 'art/a.png');
        const m = make({ ...other, disk: async () => 1e12 });
        await refused({ do: 'move', paths: ['art/doors'], to: 'music' }, /another disk/, m);
        assert.equal((await ask({ do: 'move', paths: ['art/a.png'], to: 'music' }, m)).done[0]!.now, 'music/a.png');
        assert.equal(read('music/a.png'), 'art/a.png');
        assert.equal(existsSync(at('art/a.png')), false);
        assert.equal(copies, 3);
    });

    it('leaves what the node’s own settings use', async () => {
        config.sites.push({ name: 'rain', kind: 'screen', program: 'art/doors/deep/rain.wasm' }, { name: 'radio', kind: 'station', tracks: 'music/radio' });
        put('art/doors/deep/rain.wasm');
        put('music/radio/tracks.json');
        put('music/radio/one.ogg');
        config.folders.push({ name: 'inner', path: at('art/inner') });
        mkdirSync(at('art/inner'));
        for (const path of ['art/doors', 'art/doors/deep/rain.wasm', 'music/radio', 'music/radio/tracks.json']) {
            await refused({ do: 'delete', paths: [path] }, /settings use it, for r/);
        }
        await refused({ do: 'rename', paths: ['art/inner'], name: 'other' }, /folder inner is in it/);
        assert.equal((await ask({ do: 'move', paths: ['music/radio/one.ogg'], to: 'music' })).done.length, 1);
    });

    it('takes a file’s credit and corrections with it', async () => {
        put('art/doors/CREDITS.md', '| File | Work | Maker | Licence |\n|---|---|---|---|\n| b.glb | Blue door | Eve | CC-BY |\n');
        await look();
        const sha = files.list().find(f => f.path === 'art/doors/deep/c.txt')!.sha256;
        await abouts.change('art/doors/deep/c.txt', sha, { title: 'Mine', add: ['own'] });
        await ask({ do: 'move', paths: ['art/doors/b.glb'], to: 'music' });
        const b = abouts.of('music/b.glb')!;
        assert.deepEqual([b.title, b.by, b.licence], ['Blue door', 'Eve', 'CC-BY'], 'though its CREDITS.md stayed');
        await ask({ do: 'rename', paths: ['art/doors'], name: 'gates' });
        assert.equal(abouts.of('art/gates/deep/c.txt')!.title, 'Mine');
        assert.ok(abouts.of('art/gates/deep/c.txt')!.tags.includes('own'));
        assert.ok(!read('data/corrections.json').includes('art/doors'), 'no record left behind');
    });

    it('takes a model’s picture wherever the model goes, and brings it back', async () => {
        for (const p of ['art/m/x.glb', 'art/m/X.png', 'art/m/x.txt', 'art/to/x.png', 'art/m/two.glb', 'art/m/two.vrm', 'art/m/two.webp']) {
            put(p);
        }
        await look();
        await abouts.tagAll(['art/m/X.png'], { add: ['mine'] });
        //  a picture there already isn't taken for its own
        assert.deepEqual(await ask({ do: 'move', paths: ['art/m/x.glb'], to: 'art/to' }), { done: [{ path: 'art/m/x.glb', now: 'art/to/x (2).glb', picture: true }], failed: [] });
        assert.equal(read('art/to/x (2).png'), 'art/m/X.png');
        assert.ok(abouts.of('art/to/x (2).png')!.tags.includes('mine'), 'with what was said of it');
        assert.ok(existsSync(at('art/m/x.txt')) && 'art/to/x.png' === read('art/to/x.png'));
        assert.deepEqual((await ask({ do: 'rename', paths: ['art/to/x (2).glb'], name: 'door.glb' })).done, [{ path: 'art/to/x (2).glb', now: 'art/to/door.glb', picture: true }]);
        await refused({ do: 'rename', paths: ['art/to/door.glb'], name: 'x.glb' }, /there’s a x\.png there already/);
        assert.ok(existsSync(at('art/to/door.glb')) && existsSync(at('art/to/door.png')));
        //  both chosen, the picture first: once each
        const both = await ask({ do: 'move', paths: ['art/to/door.png', 'art/to/door.glb'], to: 'art/m' });
        assert.deepEqual(both, { done: [{ path: 'art/to/door.glb', now: 'art/m/door.glb', picture: true }, { path: 'art/to/door.png', now: 'art/m/door.png' }], failed: [] });
        //  one thing in the bin, and back
        assert.equal((await ask({ do: 'delete', paths: ['art/m/door.glb'] })).done[0]!.picture, true);
        assert.ok(!existsSync(at('art/m/door.png')));
        assert.deepEqual(manager.bin.map(b => [b.path, b.files, b.folder]), [['art/m/door.glb', 2, false]]);
        put('art/m/door.png', 'new');
        assert.equal((await ask({ do: 'restore', paths: [manager.bin[0]!.id] })).done[0]!.now, 'art/m/door (2).glb');
        assert.deepEqual([read('art/m/door (2).png'), read('art/m/door.png')], ['art/m/X.png', 'new']);
        //  while another model has the same picture, it stays with that one
        assert.equal((await ask({ do: 'move', paths: ['art/m/two.glb'], to: 'art/to' })).done[0]!.picture, undefined);
        assert.ok(existsSync(at('art/m/two.webp')));
        assert.equal((await ask({ do: 'move', paths: ['art/m/two.vrm'], to: 'art/to' })).done[0]!.picture, true);
    });

    it('says so when a picture can’t go with its model', async () => {
        put('art/m/x.glb');
        put('art/m/x.png');
        await look();
        const m = make({ rename: async (a, b) => (String(a).endsWith('.png') ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : rename(a, b)) });
        const r = await ask({ do: 'move', paths: ['art/m/x.glb'], to: 'art/doors' }, m);
        assert.deepEqual(r.done, [{ path: 'art/m/x.glb', now: 'art/doors/x.glb' }]);
        assert.equal(r.failed[0]!.path, 'art/m/x.png');
        assert.match(r.failed[0]!.why, /open in a program/);
        assert.ok(existsSync(at('art/m/x.png')));
    });

    it('tags all in a folder at once, but not its papers, and takes tags off', async () => {
        for (const p of ['art/set/a.glb', 'art/set/in/b.glb', 'art/set/CREDITS.md', 'art/set/gallery.hjson', 'art/setting.png']) {
            put(p);
        }
        await look();
        assert.deepEqual(await abouts.tagAll(['art/set', 'art/a.png', 'art/none'], { add: ['Neon City'] }), { tagged: 3, failed: [{ path: 'art/none', why: 'there’s nothing there to tag' }] });
        const tagged = files.known().map(f => f.path).filter(p => abouts.of(p)?.tags.includes('neon-city'));
        assert.deepEqual(tagged.sort(), ['art/a.png', 'art/set/a.glb', 'art/set/in/b.glb']);
        //  one the node suggests itself goes too
        assert.ok(abouts.of('art/set/a.glb')!.tags.includes('art'));
        assert.equal((await abouts.tagAll(['art/set'], { remove: ['neon-city', 'art'] })).tagged, 2);
        assert.ok(!abouts.of('art/set/in/b.glb')!.tags.some(t => ['neon-city', 'art'].includes(t)));
        await abouts.hideTag('dull', true);
        const no = await abouts.tagAll(['art/set'], { add: ['dull'] });
        assert.equal(no.tagged, 0);
        assert.match(no.failed[0]!.why, /hidden the tag/);
        await assert.rejects(abouts.tagAll(['art/set'], { add: ['!!'] }), /no tag/);
    });
});
