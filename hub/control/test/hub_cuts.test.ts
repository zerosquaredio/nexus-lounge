//  The hub filling (build_asset_levels decision 10, step 6): its own
//  lighter copies of models, made (cutdown.ts) in a worker, kept and given
//  out (hub_cuts.ts); and the checker taking KTX2 pictures in those copies
//  alone (gltf.ts hubCopyBudget)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cutDown, shrink } from '../src/cutdown.ts';
import { budgetForLevel, checkGlb, checkKtx2, hubCopyBudget } from '../src/gltf.ts';
import { cutInWorker, HubCuts, type Cutter, type Made } from '../src/hub_cuts.ts';
import { DefaultBudgets, type LevelBudgets } from '../src/levels.ts';
import { box, buildGlb, makeJpeg, makePng, readGlb, sphere } from './glb.ts';

const MB = 1024 * 1024;

//  a ball of about 5,000 triangles with a 2048 by 1024 picture, and a box
//  with a JPEG: over `3d-low`'s share for an object, and its side
function heavy(): Buffer {
    return checkGlb(
        buildGlb({
            meshes: [{ primitives: [{ ...sphere(1, 64, 40), material: 0 }] }, { primitives: [{ ...box(), material: 1 }] }],
            materials: [
                { texture: makePng({ width: 2048, height: 1024, pixel: (x, y) => [x % 256, y % 256, (x + y) % 256] }) },
                { texture: makeJpeg({ width: 512, height: 512, colour: [200, 40, 40] }) },
            ],
            nodes: [{ mesh: 0 }, { mesh: 1, translation: [3, 0, 0] }],
        }),
        hubCopyBudget('3d', 32 * MB)
    ).cleaned;
}

const Target = { triangles: 1000, textureSide: 256 };

test('a copy: triangles simplified, pictures made KTX2 within the side, taken as the hub\'s and never from outside', async () => {
    const made = await cutDown(heavy(), Target);
    assert.ok(!('fits' in made));
    assert.ok(made.figures.trianglesBefore > 4000);
    assert.ok(made.figures.trianglesAfter <= Target.triangles, `${made.figures.trianglesAfter} triangles`);
    assert.ok(made.figures.trianglesAfter > Target.triangles / 4, 'not cut to nothing');
    assert.equal(made.figures.textures, 2);
    const { json } = readGlb(made.glb);
    assert.deepEqual(json.extensionsRequired, ['KHR_texture_basisu']);
    assert.deepEqual(
        (json.images as { mimeType: string }[]).map(i => i.mimeType),
        ['image/ktx2', 'image/ktx2']
    );
    const checked = checkGlb(made.glb, hubCopyBudget('3d-low', 8 * MB));
    assert.ok(checked.measured.maxTextureSide <= 256);
    assert.equal(checked.measured.triangles, made.figures.trianglesAfter);
    //  a board's file may not carry them
    assert.throws(() => checkGlb(made.glb, budgetForLevel('3d-low', 8 * MB)), /requires an extension the hub does not take/);
});

test('parts made one draw call: plain colours put on the vertices, still parts where they stood, an animated part left alone', async () => {
    //  40 boxes in 40 plain colours, each on its own node, and one more
    //  that an animation moves: few triangles, too many draw calls
    const n = 40;
    const model = checkGlb(
        buildGlb({
            meshes: Array.from({ length: n + 1 }, (_, i) => ({ primitives: [{ ...box(0.5, 0.5, 0.5), material: i }] })),
            materials: Array.from({ length: n + 1 }, (_, i) => ({ colour: [i / n, 0.5, 1 - i / n, 1] as [number, number, number, number] })),
            nodes: Array.from({ length: n + 1 }, (_, i) => ({ mesh: i, translation: [i, 0, 0] as [number, number, number] })),
            animations: [{ channels: [{ node: n, path: 'translation', times: [0, 1], values: [n, 0, 0, n, 1, 0] }] }],
        }),
        hubCopyBudget('3d', 32 * MB)
    ).cleaned;
    const made = await cutDown(model, { triangles: 10_000, textureSide: 1024, drawCalls: 32 });
    assert.ok(!('fits' in made), 'over the draw calls: a copy');
    assert.equal(made.figures.drawCallsBefore, n + 1);
    assert.equal(made.figures.drawCallsAfter, 2, 'the still ones one, the moving one its own');
    assert.equal(made.figures.trianglesAfter, made.figures.trianglesBefore);
    const checked = checkGlb(made.glb, hubCopyBudget('3d-low', 8 * MB));
    assert.equal(checked.measured.drawCalls, 2);
    const { json, bin } = readGlb(made.glb);
    const prims = (json.meshes as { primitives: { attributes: Record<string, number> }[] }[]).flatMap(m => m.primitives);
    const accessors = json.accessors as { count: number; max?: number[]; min?: number[] }[];
    //  the merged one: the most vertices
    const together = prims.sort((x, y) => accessors[y.attributes.POSITION!]!.count - accessors[x.attributes.POSITION!]!.count)[0]!;
    assert.equal(accessors[together.attributes.POSITION!]!.count, 24 * n);
    assert.ok(undefined !== together.attributes.COLOR_0, 'the colours on the vertices');
    //  the last still box stood 39 m along: worked into its vertices
    assert.ok(Math.abs(accessors[together.attributes.POSITION!]!.max![0]! - (n - 1 + 0.25)) < 1e-4);
    assert.ok(Math.abs(accessors[together.attributes.POSITION!]!.min![0]! + 0.25) < 1e-4);
    assert.ok(bin.length > 0);
});

test('a model within the triangles and side but over the draw calls gets a copy; within all three, none', async () => {
    const parts = (count: number) =>
        checkGlb(
            buildGlb({
                meshes: [{ primitives: Array.from({ length: count }, () => ({ ...box(), material: 0 })) }],
                materials: [{ colour: [1, 0, 0, 1] }],
                nodes: [{ mesh: 0 }],
            }),
            hubCopyBudget('3d', 32 * MB)
        ).cleaned;
    const over = await cutDown(parts(40), { triangles: 10_000, textureSide: 1024, drawCalls: 32 });
    assert.ok(!('fits' in over));
    assert.equal(over.figures.drawCallsAfter, 1);
    assert.deepEqual(await cutDown(parts(4), { triangles: 10_000, textureSide: 1024, drawCalls: 32 }), { fits: true });
});

test('a model already within the target: no copy', async () => {
    const light = checkGlb(buildGlb({ meshes: [{ primitives: [box()] }], nodes: [{ mesh: 0 }] })).cleaned;
    assert.deepEqual(await cutDown(light, Target), { fits: true });
});

test('a picture made smaller: the average of what each pixel covers', () => {
    const rgba = new Uint8Array([0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 50, 50, 50, 255]);
    const small = shrink({ width: 2, height: 2, rgba }, 1);
    assert.deepEqual([small.width, small.height], [1, 1]);
    assert.deepEqual([...small.rgba], [88, 88, 88, 255]);
    assert.equal(shrink({ width: 2, height: 2, rgba }, 4).rgba, rgba, 'within the side: as it was');
});

test('a KTX2 picture is held to its parts', async () => {
    const made = await cutDown(heavy(), Target);
    assert.ok(!('fits' in made));
    const { json, bin } = readGlb(made.glb);
    const view = (json.bufferViews as { byteOffset?: number; byteLength: number }[])[(json.images as { bufferView: number }[])[0]!.bufferView]!;
    const ktx2 = Buffer.from(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
    const picture = checkKtx2(ktx2);
    assert.equal(picture.mediaType, 'image/ktx2');
    assert.ok(Math.max(picture.width, picture.height) <= 256);
    const broken = (edit: (b: Buffer) => void): Buffer => {
        const b = Buffer.from(ktx2);
        edit(b);
        return b;
    };
    assert.throws(() => checkKtx2(Buffer.concat([ktx2, Buffer.from([0])])), /bytes after its end/);
    assert.throws(() => checkKtx2(broken(b => b.writeUInt32LE(37, 12))), /of a kind the hub does not take/);
    assert.throws(() => checkKtx2(broken(b => b.writeUInt32LE(ktx2.length, 80))), /out of range/);
    assert.throws(() => checkKtx2(broken(b => b.writeUInt32LE(1, 84))), /out of range/);
    assert.throws(() => checkKtx2(broken(b => b.writeUInt32LE(40, 40))), /wrong number of sizes/);
    assert.throws(() => checkKtx2(ktx2.subarray(0, 60)), /cut short/);
    assert.throws(() => checkKtx2(ktx2, () => assert.fail('over the side')), /over the side/);
});

test('made in a worker thread, and ended when it takes too long', async () => {
    const made = await cutInWorker(heavy(), Target, 60_000);
    assert.ok('glb' in made, JSON.stringify('error' in made ? made.error : made));
    checkGlb(made.glb, hubCopyBudget('3d-low', 8 * MB));
    const slow = await cutInWorker(heavy(), Target, 1);
    assert.deepEqual(slow, { error: 'took longer than 0 seconds' });
});

//  ---- the copies kept ----

function setup(options: { cut?: (body: Buffer) => Made; enabled?: boolean; at?: number } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'hub-cuts-'));
    const copy = checkGlb(buildGlb({ meshes: [{ primitives: [box(0.5, 0.5, 0.5)] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d-low', 8 * MB)).cleaned;
    const calls: Buffer[] = [];
    const cut: Cutter = async body => {
        calls.push(body);
        return options.cut ? options.cut(body) : { glb: copy, figures: { trianglesBefore: 50, trianglesAfter: 12, drawCallsBefore: 1, drawCallsAfter: 1, textures: 0 } };
    };
    const logged: string[] = [];
    let budgets: LevelBudgets = DefaultBudgets;
    const clock = { now: options.at ?? 1_000_000 };
    const make = () =>
        new HubCuts(
            {
                fill: () => ({ enabled: options.enabled ?? true, seconds: 30 }),
                budgets: () => budgets,
                log: l => logged.push(l),
                cut,
                now: () => clock.now,
            },
            dir
        );
    return {
        dir,
        calls,
        logged,
        clock,
        make,
        cuts: make(),
        setBudgets: (b: LevelBudgets) => (budgets = b),
        done: () => rmSync(dir, { recursive: true, force: true }),
    };
}

const Source = 'a'.repeat(64);
const Body = Buffer.from('the model');

test("a copy is asked for when first wanted, made in the background, then given out and served", async () => {
    const s = setup();
    try {
        assert.equal(s.cuts.low(Source, 'object', () => Body), null);
        assert.equal(s.cuts.state(Source, 'object'), 'waiting');
        //  asked again while waiting: once
        s.cuts.low(Source, 'object', () => Body);
        await s.cuts.idle();
        assert.equal(s.calls.length, 1);
        assert.equal(s.calls[0], Body);
        const low = s.cuts.low(Source, 'object', () => Body)!;
        assert.equal(low.url, `/assets/${low.sha256}`);
        assert.equal(s.cuts.state(Source, 'object'), 'made');
        assert.deepEqual(readFileSync(s.cuts.file(low.sha256)!.path), readFileSync(join(s.dir, low.sha256)));
        assert.equal(s.cuts.file(low.sha256)!.type, 'model/gltf-binary');
        assert.equal(s.cuts.file('b'.repeat(64)), null);
        assert.match(s.logged[0]!, /made a 3d-low copy of aaaaaaaaaaaa .* \(50 to 12 triangles, 1 to 1 draw calls, 0 textures\)/);
        //  each class its own share: a person's is asked for apart
        assert.equal(s.cuts.low(Source, 'person', () => Body), null);
        await s.cuts.idle();
        assert.equal(s.calls.length, 2);
        //  kept over a restart: nothing made again
        const again = s.make();
        assert.equal(again.low(Source, 'object', () => Body)!.sha256, low.sha256);
        await again.idle();
        assert.equal(s.calls.length, 2);
    } finally {
        s.done();
    }
});

test('a model that fits gets none, and one that failed is not tried again until the budget changes', async () => {
    const s = setup({ cut: body => (body.equals(Body) ? { fits: true } : { error: 'no good' }) });
    try {
        s.cuts.low(Source, 'object', () => Body);
        s.cuts.low('b'.repeat(64), 'object', () => Buffer.from('another'));
        await s.cuts.idle();
        assert.equal(s.cuts.low(Source, 'object', () => Body), null);
        assert.equal(s.cuts.state(Source, 'object'), 'fits');
        assert.equal(s.cuts.low('b'.repeat(64), 'object', () => Buffer.from('another')), null);
        assert.equal(s.cuts.state('b'.repeat(64), 'object'), 'failed');
        assert.match(s.logged.join('\n'), /no 3d-low copy of bbbbbbbbbbbb: no good/);
        await s.cuts.idle();
        assert.equal(s.calls.length, 2, 'neither asked again');
        s.setBudgets({ ...DefaultBudgets, '3d-low': { ...DefaultBudgets['3d-low'], object: 4000 } });
        s.cuts.low('b'.repeat(64), 'object', () => Buffer.from('another'));
        await s.cuts.idle();
        assert.equal(s.calls.length, 3, 'a new budget, a new try');
    } finally {
        s.done();
    }
});

test("a copy that doesn't pass the check isn't kept", async () => {
    const s = setup({ cut: () => ({ glb: Buffer.from('not a model'), figures: { trianglesBefore: 1, trianglesAfter: 1, drawCallsBefore: 1, drawCallsAfter: 1, textures: 0 } }) });
    try {
        s.cuts.low(Source, 'object', () => Body);
        await s.cuts.idle();
        assert.equal(s.cuts.low(Source, 'object', () => Body), null);
        assert.match(s.logged[0]!, /its copy didn't pass the check/);
    } finally {
        s.done();
    }
});

test('none made while the admin has filling off, or for a model gone meanwhile', async () => {
    const off = setup({ enabled: false });
    try {
        assert.equal(off.cuts.low(Source, 'object', () => Body), null);
        await off.cuts.idle();
        assert.equal(off.calls.length, 0);
    } finally {
        off.done();
    }
    const gone = setup();
    try {
        gone.cuts.low(Source, 'object', () => null);
        await gone.cuts.idle();
        assert.equal(gone.calls.length, 0);
        assert.equal(gone.cuts.state(Source, 'object'), null, 'asked again when next wanted');
    } finally {
        gone.done();
    }
});

test("copies of models no longer served are let go once unwanted for a week", async () => {
    const s = setup();
    try {
        s.cuts.low(Source, 'object', () => Body);
        await s.cuts.idle();
        const low = s.cuts.low(Source, 'object', () => Body)!;
        //  not served, but wanted lately: kept
        s.cuts.prune(() => false);
        assert.ok(existsSync(join(s.dir, low.sha256)));
        //  served: kept however long
        s.clock.now += 30 * 24 * 60 * 60_000;
        s.cuts.prune(() => true);
        assert.ok(existsSync(join(s.dir, low.sha256)));
        s.cuts.prune(() => false);
        assert.ok(!existsSync(join(s.dir, low.sha256)));
        assert.equal(s.cuts.file(low.sha256), null);
        assert.equal(s.cuts.state(Source, 'object'), null);
    } finally {
        s.done();
    }
});
