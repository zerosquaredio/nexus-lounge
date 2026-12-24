import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TunnelAnswer } from '../src/tunnel_fetch.ts';
import { makeConfig } from '../src/config.ts';
import { BoardFiles, fileOrBlob } from '../src/board_files.ts';
import { BoardManifests, manifestFiles } from '../src/board_manifests.ts';
import { RetrySoonMs } from '../src/follower.ts';
import type { AtClient } from '../src/atproto.ts';
import type { Bbs } from '../src/registry.ts';
import { box, buildGlb, makePng } from './glb.ts';

const hash = (body: Buffer) => createHash('sha256').update(body).digest('hex');
const Model = Buffer.from('a room model');
const Sound = Buffer.from('a hum');
const Manifest = 'nexus.cyberspace.leaf.manifest';

function setup(over: { connected?: boolean; files?: unknown[]; refused?: boolean; served?: [Buffer, Buffer][]; budgets?: object; rules?: object } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'board-manifests-'));
    const config = makeConfig({ domain: 'hub.example', assets: { boardFiles: { maxBytes: { sound: 3 } }, ...(over.budgets || over.rules ? { levels: { ...(over.budgets ? { budgets: over.budgets } : {}), ...(over.rules ? { rules: over.rules } : {}) } } : {}) } });
    const files = new BoardFiles(dir, () => config.assets.boardFiles);
    const board = {
        name: 'cool',
        kind: 'bbs',
        state: 'active',
        bbsDid: 'did:plc:cool',
        connected: over.connected ?? true,
    } as Bbs;
    const record = {
        $type: Manifest,
        files: over.files ?? [
            { sha256: hash(Model), size: Model.length, kind: 'model', for: 'slot:door' },
            { sha256: hash(Sound), size: Sound.length, kind: 'sound' },
        ],
        updatedAt: '2026-12-07T12:00:00.000Z',
    };
    const asked: string[] = [];
    const at = {
        getRecord: async (did: string, collection: string, rkey: string) => {
            asked.push(`${did} ${collection} ${rkey}`);
            return { cid: 'c', value: record };
        },
    } as unknown as AtClient;
    const served = new Map([[hash(Model), Model], [hash(Sound), Sound], ...(over.served ?? []).map(([k, v]) => [hash(k), v] as [string, Buffer])]);
    const fetched: string[] = [];
    let kept = 0;
    const manifests = new BoardManifests(
        {
            config,
            list: () => [board],
            at,
            linked: () => true,
            refused: () => over.refused ?? false,
            fetch: async (_b, sha256, max) => {
                fetched.push(sha256);
                const body = served.get(sha256);
                if (!body || body.length > max) {
                    throw new TunnelAnswer('the BBS', 404);
                }
                return body;
            },
            onKept: () => void (kept += 1),
        },
        files
    );
    return { dir, files, board, manifests, asked, fetched, served, kept: () => kept, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('a manifest record read as the files it names; anything not a file left out', () => {
    assert.deepEqual(manifestFiles({ files: [{ sha256: 'A'.repeat(64), size: 3, kind: 'model' }, 'junk', { size: 1 }] }), [
        { sha256: 'a'.repeat(64), kind: 'model', size: 3 },
    ]);
    assert.deepEqual(manifestFiles(null), []);
    assert.deepEqual(manifestFiles({ files: 'no' }), []);
});

test("a board's manifest read, what fits taken and fetched from the board, the rest refused", async () => {
    const s = setup();
    try {
        await s.manifests.refresh();
        assert.deepEqual(s.asked, [`did:plc:cool ${Manifest} self`]);
        assert.deepEqual(s.fetched, [hash(Model)]);
        assert.ok(s.files.has(hash(Model)));
        assert.match(s.files.refused('cool')[0]!.reason, /more than this hub keeps for a sound/);
        assert.equal(s.kept(), 1);
        assert.deepEqual(s.files.read(hash(Model)), Model);
    } finally {
        s.done();
    }
});

test("each look file measured against its level's budget (build_asset_levels.md step 2): reported on its page and to the admin once, not refused", async () => {
    const door = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.1)] }], nodes: [{ mesh: 0 }] });
    const sign = makePng({ width: 300, height: 200 });
    const s = setup({
        files: [
            { sha256: hash(door), size: door.length, kind: 'model', for: 'slot:door', level: '3d-low', made: 'checked' },
            { sha256: hash(sign), size: sign.length, kind: 'picture', for: 'slot:board' },
        ],
        served: [[door, door], [sign, sign]],
        //  a budget so small a box is over it
        budgets: { '3d-low': { object: 5 }, map: { sheetSide: 256 } },
    });
    try {
        await s.manifests.refresh();
        assert.deepEqual(s.manifests.slotFiles('cool').door!.level, '3d-low');
        const m = s.manifests.measures('cool');
        assert.deepEqual(
            m.map(x => [x.file.slot, x.file.level, x.file.made, x.measured, x.over]),
            [
                ['door', '3d-low', 'checked', '12 triangles', ["12 triangles, over 3D Low's 5 for an object"]],
                ['board', 'map', 'hand', '300 by 200 pixels', ["300 pixels a side, over the map's 256 for a sprite sheet"]],
            ]
        );
        assert.equal(s.files.has(hash(door)), true, 'kept: over budget is reported, not refused');
        //  the admin told once
        const told = s.manifests.unnoticedMeasures();
        assert.equal(told.length, 2);
        s.manifests.markMeasuresNoticed(told);
        assert.equal(s.manifests.unnoticedMeasures().length, 0);
    } finally {
        s.done();
    }
});

test("a look this hub's rules refuse (decision 7, step 4): said on its measure, to the admin once, and by ruledOut", async () => {
    const door = buildGlb({ meshes: [{ primitives: [box(1, 2, 0.1)] }], nodes: [{ mesh: 0 }] });
    const s = setup({
        files: [{ sha256: hash(door), size: door.length, kind: 'model', for: 'slot:door' }],
        served: [[door, door]],
        rules: { required: ['text', 'map'], missing: 'refuse' },
    });
    try {
        await s.manifests.refresh();
        const [m] = s.manifests.measures('cool');
        assert.equal(m!.refused, 'it has no version for the map, which this hub requires');
        assert.equal(s.manifests.ruledOut('cool', 'door'), m!.refused);
        assert.equal(s.manifests.ruledOut('cool', 'gate'), null, 'no look there');
        //  within budget, but refused: told all the same, once
        assert.deepEqual(m!.over, []);
        assert.equal(s.manifests.unnoticedMeasures().length, 1);
    } finally {
        s.done();
    }
});

test('a board not connected: named now, fetched once it connects, and seen then', async () => {
    const s = setup({ connected: false });
    try {
        await s.manifests.refresh();
        assert.deepEqual(s.fetched, []);
        assert.equal(s.files.wanted('cool').length, 1);
        await s.manifests.take();
        assert.deepEqual(s.fetched, []);
        s.board.connected = true;
        await s.manifests.take();
        assert.deepEqual(s.fetched, [hash(Model)]);
        assert.ok(s.files.has(hash(Model)));
    } finally {
        s.done();
    }
});

test('a file the board serves wrong is not kept, and not asked again within the hour', async () => {
    const s = setup();
    try {
        s.served.set(hash(Model), Buffer.from('another model'));
        await s.manifests.refresh();
        assert.ok(!s.files.has(hash(Model)));
        await s.manifests.take();
        assert.equal(s.fetched.length, 1);
        assert.equal(s.kept(), 0);
    } finally {
        s.done();
    }
});

test("a file the board hasn't listed again yet (404, a board just started) is tried again in minutes, not the hour", async () => {
    const s = setup();
    try {
        let clock = Date.parse('2026-12-14T08:00:00Z');
        s.manifests.now = () => clock;
        const model = s.served.get(hash(Model))!;
        s.served.delete(hash(Model));
        await s.manifests.refresh();
        assert.ok(!s.files.has(hash(Model)), 'answered 404');
        //  served now; a minute on, still waiting
        s.served.set(hash(Model), model);
        clock += 60_000;
        await s.manifests.take();
        assert.ok(!s.files.has(hash(Model)));
        //  past the short wait: kept
        clock += RetrySoonMs;
        await s.manifests.take();
        assert.ok(s.files.has(hash(Model)));
        //  one served wrong still waits the hour
        const other = setup();
        try {
            other.manifests.now = () => clock;
            other.served.set(hash(Model), Buffer.alloc(Model.length, 1));
            await other.manifests.refresh();
            clock += RetrySoonMs + 1;
            await other.manifests.take();
            assert.equal(other.fetched.filter(h => h === hash(Model)).length, 1);
        } finally {
            other.done();
        }
    } finally {
        s.done();
    }
});

test('a board whose files the hub refuses is not read; one no longer allowed is let go', async () => {
    const s = setup({ refused: true });
    try {
        await s.manifests.refresh();
        assert.deepEqual(s.asked, []);
    } finally {
        s.done();
    }
    const t = setup();
    try {
        await t.manifests.refresh();
        assert.ok(t.files.has(hash(Model)));
        t.board.state = 'suspended';
        await t.manifests.take();
        assert.ok(!t.files.has(hash(Model)));
    } finally {
        t.done();
    }
});

test("readers take a file from the hub's store before its blob, and the blob when it isn't kept", async () => {
    const s = setup();
    try {
        await s.manifests.refresh();
        const blobs: string[] = [];
        const at = {
            getBlob: async (_did: string, cid: string) => {
                blobs.push(cid);
                return Buffer.from('from the blob');
            },
        } as unknown as AtClient;
        assert.deepEqual(await fileOrBlob(s.files, at, 'did:plc:cool', { sha256: hash(Model), cid: 'cid1' }, 1000), Model);
        assert.deepEqual(blobs, []);
        assert.deepEqual(
            await fileOrBlob(s.files, at, 'did:plc:cool', { sha256: 'b'.repeat(64), cid: 'cid2' }, 1000),
            Buffer.from('from the blob')
        );
        assert.deepEqual(blobs, ['cid2']);
        await assert.rejects(fileOrBlob(s.files, at, 'did:plc:cool', { sha256: 'c'.repeat(64) }, 1000), /isn't here yet, and has no blob/);
        //  kept but larger than this reader takes: the blob, which the reader checks
        assert.deepEqual(await fileOrBlob(s.files, at, 'did:plc:cool', { sha256: hash(Model), cid: 'cid3' }, 3), Buffer.from('from the blob'));
    } finally {
        s.done();
    }
});
