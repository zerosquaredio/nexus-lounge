import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { BoardFiles, DayMs, type NamedFile } from '../src/board_files.ts';
import { manifest, protocolPage } from '../src/protocols.ts';

const hash = (body: Buffer) => createHash('sha256').update(body).digest('hex');
const file = (text: string, kind: NamedFile['kind'] = 'model') => {
    const body = Buffer.from(text);
    return { body, named: { sha256: hash(body), kind, size: body.length } };
};

function store(overrides: object = {}, clock = { now: 1_000_000 }) {
    const dir = mkdtempSync(join(tmpdir(), 'board-files-'));
    const config = makeConfig({ domain: 'hub.example', assets: { boardFiles: overrides } });
    const files = new BoardFiles(dir, () => config.assets.boardFiles, () => clock.now);
    return { dir, files, clock, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('the defaults, and sizes set kind by kind', () => {
    const d = makeConfig({ domain: 'hub.example' }).assets.boardFiles;
    assert.equal(d.totalBytes, 100 * 1024 * 1024);
    assert.equal(d.maxFiles, 500);
    assert.equal(d.keepDays, 30);
    assert.equal(d.maxBytes.model, 32 * 1024 * 1024);
    assert.equal(d.maxBytes.sound, 4 * 1024 * 1024);
    const c = makeConfig({ domain: 'hub.example', assets: { boardFiles: { maxBytes: { model: 32 * 1024 * 1024 } } } });
    assert.equal(c.assets.boardFiles.maxBytes.model, 32 * 1024 * 1024);
    assert.equal(c.assets.boardFiles.maxBytes.sound, 4 * 1024 * 1024);
    assert.throws(() => makeConfig({ domain: 'hub.example', assets: { boardFiles: { maxBytes: { video: 1 } } } }), /isn't a kind/);
    assert.throws(() => makeConfig({ domain: 'hub.example', assets: { boardFiles: { keepDays: -1 } } }), /keepDays/);
    assert.throws(() => makeConfig({ domain: 'hub.example', assets: { boardFiles: { maxFiles: 1.5 } } }), /maxFiles/);
});

test('files named are taken in order until a limit, the rest refused with why', () => {
    const s = store({ totalBytes: 10, maxFiles: 2, maxBytes: { sound: 3 } });
    try {
        const a = file('aaaa');
        const b = file('bbbb', 'sound');
        const c = file('cc');
        const d = file('dddd');
        const e = file('eeeeeee');
        const r = s.files.name('cool', [a.named, b.named, c.named, a.named, d.named, e.named]);
        assert.deepEqual(r.taken.map(f => f.sha256), [a.named.sha256, c.named.sha256]);
        assert.match(r.refused[0]!.reason, /more than this hub keeps for a sound/);
        assert.match(r.refused[1]!.reason, /past the 2 files/);
        assert.equal(r.refused.length, 3);
        assert.deepEqual(s.files.usage('cool'), { files: 2, bytes: 6, kept: 0 });
        assert.equal(s.files.wanted('cool').length, 2);
        const total = store({ totalBytes: 5 });
        try {
            const big = total.files.name('cool', [a.named, d.named]);
            assert.match(big.refused[0]!.reason, /past the 5 bytes/);
        } finally {
            total.done();
        }
    } finally {
        s.done();
    }
});

test('bad names are refused, not thrown', () => {
    const s = store();
    try {
        const r = s.files.name('cool', [
            { sha256: 'nope', kind: 'model', size: 3 },
            { sha256: 'a'.repeat(64), kind: 'video' as never, size: 3 },
            { sha256: 'b'.repeat(64), kind: 'model', size: 0 },
        ]);
        assert.equal(r.taken.length, 0);
        assert.deepEqual(
            r.refused.map(f => f.reason),
            ["isn't named by a SHA-256", "is of a kind this hub doesn't keep (video)", "doesn't say its size"]
        );
    } finally {
        s.done();
    }
});

test('a file is kept only when its bytes match the hash and size named', () => {
    const s = store();
    try {
        const a = file('a model');
        assert.throws(() => s.files.put(a.named.sha256, a.body), /no board here names it/);
        s.files.name('cool', [a.named]);
        assert.throws(() => s.files.put(a.named.sha256, Buffer.from('a modeL')), /another hash/);
        assert.throws(() => s.files.put(a.named.sha256, Buffer.from('short')), /not the 7/);
        s.files.put(a.named.sha256, a.body);
        assert.ok(s.files.has(a.named.sha256));
        assert.ok(existsSync(s.files.path(a.named.sha256)!));
        assert.deepEqual(s.files.wanted('cool'), []);
        assert.equal(s.files.usage('cool').kept, 1);
    } finally {
        s.done();
    }
});

test('a file two boards name is kept once, counted against each, and goes with the last', () => {
    const s = store();
    try {
        const a = file('shared');
        s.files.name('cool', [a.named]);
        s.files.name('warm', [a.named]);
        s.files.put(a.named.sha256, a.body);
        assert.equal(s.files.usage('cool').bytes, 6);
        assert.equal(s.files.usage('warm').bytes, 6);
        assert.equal(s.files.totalKept(), 6);
        s.files.name('cool', []);
        assert.ok(s.files.has(a.named.sha256));
        s.files.name('warm', []);
        assert.ok(!s.files.has(a.named.sha256));
        assert.equal(s.files.path(a.named.sha256), null);
    } finally {
        s.done();
    }
});

test('boards no longer registered go at once, and those gone keepDays', () => {
    const s = store({ keepDays: 30 });
    try {
        const a = file('one');
        const b = file('two');
        const c = file('three');
        s.files.name('cool', [a.named]);
        s.files.name('warm', [b.named]);
        s.files.name('gone', [c.named]);
        for (const f of [a, b, c]) {
            s.files.put(f.named.sha256, f.body);
        }
        assert.deepEqual(s.files.sweep(['cool', 'warm']), ['gone']);
        assert.ok(!s.files.has(c.named.sha256));
        s.clock.now += 20 * DayMs;
        s.files.seen('warm');
        s.clock.now += 15 * DayMs;
        assert.deepEqual(s.files.sweep(['cool', 'warm']), ['cool']);
        assert.ok(!s.files.has(a.named.sha256));
        assert.ok(s.files.has(b.named.sha256));
    } finally {
        s.done();
    }
});

test('kept across a restart; a file whose bytes went missing is wanted again', () => {
    const s = store();
    try {
        const a = file('kept');
        const b = file('lost');
        s.files.name('cool', [a.named, b.named]);
        s.files.put(a.named.sha256, a.body);
        s.files.put(b.named.sha256, b.body);
        rmSync(s.files.path(b.named.sha256)!);
        const again = new BoardFiles(s.dir, s.files.settings, s.files.now);
        assert.ok(again.has(a.named.sha256));
        assert.deepEqual(again.wanted('cool').map(f => f.sha256), [b.named.sha256]);
    } finally {
        s.done();
    }
});

test('the hub tells boards its terms in its manifest and on /protocol', () => {
    const config = makeConfig({ domain: 'hub.example' });
    const m = manifest(config) as { boards: { files: { totalBytes: number }; compute: string } };
    assert.equal(m.boards.files.totalBytes, 100 * 1024 * 1024);
    assert.equal(m.boards.compute, 'none');
    const page = protocolPage(config);
    assert.match(page, /up to 100\.0 MB and 500 files a board/);
    assert.match(page, /model 32\.0 MB/);
    assert.match(page, /one for <code>3d-low<\/code> 8\.0 MB/);
    assert.match(page, /doesn't run boards' programs/);
    const granted = makeConfig({ domain: 'hub.example', compute: { enabled: true, owners: ['test2'] } });
    assert.equal((manifest(granted) as { boards: { compute: string } }).boards.compute, 'approved programs, for boards the admin grants it');
    assert.match(protocolPage(granted), /for boards its admin grants it/);
});

test("a board's manifest, as the plan shapes it, is the lexicon's, and its kinds are the store's", async () => {
    const { checkRecord, lexicons } = await import('./lexicon_check.ts');
    const { FileKinds } = await import('../src/board_files.ts');
    const a = file('a room model');
    checkRecord('nexus.cyberspace.leaf.manifest', {
        $type: 'nexus.cyberspace.leaf.manifest',
        protocols: [{ name: 'board', version: '1.0' }],
        files: [{ ...a.named, mediaType: 'model/gltf-binary', for: 'slot:door' }],
        totalBytes: a.named.size,
        updatedAt: '2026-12-07T12:00:00.000Z',
    });
    const def = lexicons.getDefOrThrow('nexus.cyberspace.leaf.manifest#file') as unknown as {
        properties: { kind: { knownValues: string[] } };
    };
    assert.deepEqual(def.properties.kind.knownValues, [...FileKinds]);
});
