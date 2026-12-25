//  Copies sent to a node (resource_node.md §5.5): into its inbox alone,
//  fetched from the hub by the link it made, checked, never overwriting
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { Inbox, KeepFreeBytes, safeName } from '../src/inbox.ts';
import type { Reply } from '../src/net.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Token = 'a'.repeat(32);

describe("a node's inbox", () => {
    it('takes a copy sent to it into its inbox, checked, beside a note of where it came from; never overwriting', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'inbox-'));
        try {
            const body = Buffer.from('a song, say');
            const sha256 = createHash('sha256').update(body).digest('hex');
            const asked: string[] = [];
            const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'got', path: dir }], inbox: 'got' });
            const inbox = new Inbox(config, {
                get: async (url: URL): Promise<Reply> => {
                    asked.push(url.href);
                    return { status: 200, location: null, type: '', body };
                },
            });
            const d = { token: Token, sha256, size: body.length, name: '../../song.ogg', from: 'hubnode', owner: 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb', path: 'radio/song.ogg' };
            const first = await inbox.receive(d);
            assert.deepEqual(asked, [`https://hub.test/node/deliver/${Token}?node=anasnode`]);
            assert.equal(first, join(dir, 'hubnode', 'song.ogg'));
            assert.deepEqual(readFileSync(first), body);
            assert.match(readFileSync(first + '.from.txt', 'utf8'), /from the node hubnode, owned by did:plc:b+\nwhere it was radio\/song\.ogg/);
            const second = await inbox.receive(d);
            assert.equal(second, join(dir, 'hubnode', 'song (2).ogg'));
            //  not what was offered: not kept
            await assert.rejects(inbox.receive({ ...d, sha256: 'b'.repeat(64) }), /not the file offered/);
            assert.ok(!existsSync(join(dir, 'hubnode', 'song (3).ogg')));
            //  too large, a bad token, or no inbox at all
            assert.match(inbox.refuse({ ...d, size: 65 * 1024 * 1024 }) ?? '', /larger than this node takes/);
            assert.equal(inbox.refuse({ ...d, token: 'short' }), 'not a delivery');
            assert.match(new Inbox(makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'got', path: dir }] })).refuse(d) ?? '', /has no inbox/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('keeps what its owner puts on the hub’s page, only in a folder marked for it, and only kinds it knows', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'inbox-'));
        try {
            for (const d of ['art/sketches', 'art/.secret', 'plain', 'outside']) {
                mkdirSync(join(dir, d), { recursive: true });
            }
            symlinkSync(join(dir, 'outside'), join(dir, 'art', 'way out'), 'junction');
            const body = Buffer.from('a picture, say');
            const sha256 = createHash('sha256').update(body).digest('hex');
            let asked = 0;
            let free = KeepFreeBytes * 2;
            const config = makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'art', path: join(dir, 'art'), uploads: true }, { name: 'plain', path: join(dir, 'plain') }], inbox: 'plain' });
            const inbox = new Inbox(config, {
                get: async (): Promise<Reply> => (asked++, { status: 200, location: null, type: '', body }),
                disk: async () => free,
            });
            const d = { token: Token, sha256, size: body.length, name: 'a.png', from: 'anasnode', owner: Owner };
            assert.equal(await inbox.put(d, 'art'), 'art/a.png');
            assert.equal(await inbox.put(d, 'art/sketches'), 'art/sketches/a.png');
            assert.deepEqual(readFileSync(join(dir, 'art', 'sketches', 'a.png')), body);
            if ('win32' === process.platform) {
                assert.match(readFileSync(join(dir, 'art', 'a.png:Zone.Identifier'), 'utf8'), /ZoneId=3/, 'Windows told it came from the internet');
            }
            //  the same again isn't kept twice; another by its name gets a number
            assert.equal(await inbox.put(d, 'art'), 'art/a.png');
            writeFileSync(join(dir, 'art', 'a.png'), 'another by it');
            assert.equal(await inbox.put(d, 'art'), 'art/a (2).png');
            assert.equal(readFileSync(join(dir, 'art', 'a.png'), 'utf8'), 'another by it', 'never replaced');
            //  nowhere else: not a folder unmarked, the inbox, nor out of it
            for (const into of ['plain', 'nowhere', '', 'art/..', 'art/../plain', 'art/sketches/../..', 'art//sketches', 'art/way out', 'art/.secret', 'art/none', 'art\\..\\plain', 'art/C:', join(dir, 'art')]) {
                await assert.rejects(inbox.put(d, into), /takes no files|not a folder|isn't there/, into);
            }
            //  nothing that runs or acts, whatever it's called
            for (const name of ['x.exe', 'x.png.lnk', 'desktop.ini', 'x.bat', 'x.html', 'x.svg', 'x.js', 'x.mjs', 'x.vbs', 'x.ps1', 'x.py', 'x.zip', 'x.unitypackage', 'x', 'png', 'a.exe:b.png.url']) {
                await assert.rejects(inbox.put({ ...d, name }, 'art'), /not a kind of file/, name);
            }
            assert.equal(await inbox.put({ ...d, name: '../../../CON.png' }, 'art/sketches'), 'art/sketches/_CON.png');
            for (const name of ['lamp.wasm', 'lamp.ts', 'lamp.type.json', 'lamp.FBX', 'wave.vrma', 'wave.bvh']) {
                assert.equal(await inbox.put({ ...d, name }, 'art'), `art/${name}`);
            }
            const then = asked;
            await assert.rejects(inbox.put({ ...d, owner: 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb' }, 'art'), /only its owner/);
            const { owner: _, ...unnamed } = d;
            await assert.rejects(inbox.put(unnamed, 'art'), /only its owner/);
            await assert.rejects(inbox.put({ ...d, size: 65 * 1024 * 1024 }, 'art'), /larger than/);
            free = KeepFreeBytes + 3;
            await assert.rejects(inbox.put(d, 'art'), /nearly full/);
            free = KeepFreeBytes * 2;
            assert.equal(asked, then, 'none of those was even fetched');
            await assert.rejects(inbox.put({ ...d, name: 'b.png', sha256: 'b'.repeat(64) }, 'art'), /not the file offered/);
            assert.ok(!existsSync(join(dir, 'art', 'b.png')));
            assert.deepEqual(readdirSync(join(dir, 'outside')), []);
            assert.deepEqual(readdirSync(join(dir, 'plain')), []);
            //  its owner stops it: nothing more is taken, from that moment
            delete config.folders[0]!.uploads;
            await assert.rejects(inbox.put(d, 'art'), /takes no files/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('keeps names plain', () => {
        assert.deepEqual([safeName('../x/.hidden'), safeName('a\\b\\c.ogg'), safeName('Song: one?.ogg'), safeName('')], ['hidden', 'c.ogg', 'Song_ one_.ogg', 'file']);
        assert.throws(() => makeConfig({ name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'got', path: tmpdir() }], inbox: 'elsewhere' }), /inbox is one of the node's folders/);
    });
});
