import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkLook, HubLooks, isOggAudio, slotInfo, slotOfFor, SlotNames } from '../src/looks.ts';
import { makeConfig } from '../src/config.ts';
import { manifest, protocolPage } from '../src/protocols.ts';
import { box, buildGlb, makePng } from './glb.ts';

const Limits = { model: 1024 * 1024, picture: 64 * 1024, sound: 64 * 1024 };
const door = () => buildGlb({ meshes: [{ primitives: [box(1.4, 2.3, 0.2)] }], nodes: [{ mesh: 0 }] });
const figure = () => buildGlb({ meshes: [{ primitives: [box(0.5, 1.8, 0.3)] }], nodes: [{ mesh: 0 }] });

//  the first page of an Ogg Opus stream: header, one segment, OpusHead
function ogg(codec = 'OpusHead'): Buffer {
    const head = Buffer.alloc(28);
    head.write('OggS', 0, 'latin1');
    head[26] = 1;
    head[27] = 19;
    return Buffer.concat([head, Buffer.from(codec, 'latin1'), Buffer.alloc(19)]);
}

function setup(now = { t: 0 }) {
    const dir = mkdtempSync(join(tmpdir(), 'hub-looks-'));
    const looks = new HubLooks(
        dir,
        () => Limits,
        () => now.t
    );
    return { dir, looks, now, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('slots: the list, object:<type>, and what a manifest file fills', () => {
    assert.ok(SlotNames.includes('door'));
    assert.equal(slotInfo('door')!.kind, 'model');
    assert.equal(slotInfo('floor')!.kind, 'picture');
    assert.equal(slotInfo('sound')!.kind, 'sound');
    assert.equal(slotInfo('object:robot-cat')!.kind, 'model');
    assert.equal(slotInfo('object:'), null);
    assert.equal(slotInfo('roof'), null);
    assert.equal(slotOfFor('slot:door'), 'door');
    assert.equal(slotOfFor('slot:roof'), null);
    assert.equal(slotOfFor('splash'), null);
    assert.equal(slotOfFor(7), null);
});

test('a file checked for its slot: a model cleaned, a picture and a sound by their headers, the rest refused', () => {
    const m = checkLook('model', door(), Limits.model);
    assert.equal(m.mediaType, 'model/gltf-binary');
    assert.match(m.sha256, /^[0-9a-f]{64}$/);
    const p = checkLook('picture', makePng({ width: 4, height: 4, colour: [1, 2, 3] }), Limits.picture);
    assert.equal(p.mediaType, 'image/png');
    assert.equal(checkLook('sound', ogg(), Limits.sound).mediaType, 'audio/ogg');
    assert.ok(isOggAudio(ogg('\x01vorbis')));
    assert.ok(!isOggAudio(ogg('FLAC')));
    assert.throws(() => checkLook('model', Buffer.from('not a model'), Limits.model));
    assert.throws(() => checkLook('picture', Buffer.from('GIF89a........'), Limits.picture), /PNG or a JPEG/);
    assert.throws(() => checkLook('sound', ogg('FLAC'), Limits.sound), /Ogg Vorbis or Ogg Opus/);
    assert.throws(() => checkLook('model', door(), 10), /more than the 10/);
});

test("the hub's looks: set, listed, served, cleared, and files no one names let go", () => {
    const s = setup();
    try {
        const f = s.looks.set('door', door(), 'door.glb');
        assert.equal(f.kind, 'model');
        assert.equal(s.looks.slots().door!.sha256, f.sha256);
        assert.equal(s.looks.file(f.sha256)!.type, 'model/gltf-binary');
        assert.ok(existsSync(s.looks.file(f.sha256)!.path));
        assert.throws(() => s.looks.set('roof', door(), 'x'), /isn't a slot/);
        assert.throws(() => s.looks.set('floor', door(), 'x'), /PNG or a JPEG/);
        const m = s.looks.manifest();
        assert.deepEqual(m.files, [
            {
                sha256: f.sha256,
                size: f.size,
                kind: 'model',
                mediaType: 'model/gltf-binary',
                for: 'slot:door',
                url: `/assets/${f.sha256}`,
            },
        ]);
        assert.equal(m.slots.floor!.kind, 'picture');
        assert.ok(s.looks.clear('door'));
        assert.ok(!s.looks.clear('door'));
        assert.equal(s.looks.file(f.sha256), null);
        assert.deepEqual(readdirSync(join(s.dir, 'files')), []);
    } finally {
        s.done();
    }
});

test('looks offered to people: titled, not twice, withdrawn by their first digits', () => {
    const s = setup();
    try {
        assert.throws(() => s.looks.offer(figure(), '', 'f.glb'), /--title/);
        const o = s.looks.offer(figure(), 'Plain figure', 'f.glb');
        assert.throws(() => s.looks.offer(figure(), 'Again', 'f.glb'), /offered already/);
        assert.deepEqual(
            s.looks.offered().map(x => x.title),
            ['Plain figure']
        );
        assert.equal(s.looks.manifest().offered[0]!.url, `/assets/${o.sha256}`);
        assert.equal(s.looks.withdraw(o.sha256.slice(0, 6)), null);
        assert.equal(s.looks.withdraw(o.sha256.slice(0, 12))!.title, 'Plain figure');
        assert.deepEqual(s.looks.offered(), []);
    } finally {
        s.done();
    }
});

test('what hubctl sets, the running hub reads within seconds', () => {
    const s = setup();
    try {
        const hub = new HubLooks(
            s.dir,
            () => Limits,
            () => s.now.t
        );
        assert.deepEqual(hub.slots(), {});
        s.looks.set('door', door(), 'door.glb');
        //  read at most every two seconds
        assert.deepEqual(hub.slots(), {});
        s.now.t += 2500;
        assert.ok(hub.slots().door);
    } finally {
        s.done();
    }
});

test("the hub's public manifest and /protocol say its looks", () => {
    const s = setup();
    try {
        const config = makeConfig({ domain: 'hub.example' });
        assert.equal((manifest(config) as { looks?: unknown }).looks, undefined);
        const f = s.looks.set('door', door(), 'door.glb');
        const m = manifest(config, s.looks) as { looks: { files: { for: string; sha256: string }[] } };
        assert.deepEqual(
            m.looks.files.map(x => [x.for, x.sha256]),
            [['slot:door', f.sha256]]
        );
        const page = protocolPage(config, s.looks);
        assert.match(page, /<h2>Looks<\/h2>/);
        assert.match(page, /<code>door<\/code><\/td><td>model<\/td><td>[^<]*<\/td><td>the hub's own/);
        assert.match(page, /<code>floor<\/code><\/td><td>picture<\/td><td>[^<]*<\/td><td>built in/);
    } finally {
        s.done();
    }
});
