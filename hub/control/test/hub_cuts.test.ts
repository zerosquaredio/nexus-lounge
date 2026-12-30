//  The hub filling (build_asset_levels decision 10, step 6): its own
//  lighter copies of models, made (cutdown.ts) in a worker, kept and given
//  out (hub_cuts.ts); and the checker taking KTX2 pictures in those copies
//  alone (gltf.ts hubCopyBudget)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { PNG } from 'pngjs';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { cutDown, glowOf, shrink } from '../src/cutdown.ts';
import { budgetForLevel, checkGlb, checkKtx2, hubCopyBudget } from '../src/gltf.ts';
import { cutInWorker, HubCuts, type Cutter, type Made } from '../src/hub_cuts.ts';
import { DefaultBudgets, type LevelBudgets } from '../src/levels.ts';
import { box, buildGlb, editGlb, makeJpeg, makePng, readGlb, sphere, type Json } from './glb.ts';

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
    assert.deepEqual([...json.extensionsRequired].sort(), ['KHR_mesh_quantization', 'KHR_texture_basisu']);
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

test('a place of many small pieces: its smallest go, its plain walls keep their corners; packed vertices drawn the same', async () => {
    //  a wall of two triangles a face, and 200 pebbles on the ground
    const place = checkGlb(
        buildGlb({
            meshes: [{ primitives: [box(10, 3, 0.2)] }, { primitives: [sphere(0.02, 24, 12)] }],
            nodes: [{ mesh: 0 }, ...Array.from({ length: 200 }, (_, i) => ({ mesh: 1, translation: [(i % 20) * 0.5, 0, 1 + Math.floor(i / 20) * 0.5] as [number, number, number] }))],
        }),
        hubCopyBudget('3d', 32 * MB)
    ).cleaned;
    const made = await cutDown(place, { triangles: 10_000, textureSide: 256, place: true });
    assert.ok(!('fits' in made));
    assert.ok(made.figures.trianglesBefore > 50_000 && made.figures.trianglesAfter <= 10_000, JSON.stringify(made.figures));
    const checked = checkGlb(made.glb, hubCopyBudget('3d-low', 8 * MB));
    assert.equal(checked.measured.triangles, made.figures.trianglesAfter);
    const json = readGlb(made.glb).json;
    assert.deepEqual(json.extensionsRequired, ['KHR_mesh_quantization']);
    const wall = (json.accessors as { min?: number[]; max?: number[] }[]).find(a => 3 === a.max?.length && a.max[0]! >= 5 && a.min![0]! <= -5);
    assert.ok(wall, 'the wall to its corners');
});

test('a picture that glows goes in the finer kind, others in the small one, and each can be read without Zstandard', async () => {
    const png = (glow: boolean) => {
        const p = new PNG({ width: 64, height: 64 });
        for (let i = 0; i < p.data.length; i += 4) {
            p.data.set(glow ? [(i / 4) % 7 ? 0 : 255, 0, 0, 255] : [90, (i / 16) % 200, 60, 255], i);
        }
        return PNG.sync.write(p);
    };
    const glb = buildGlb({
        meshes: [{ primitives: [{ ...box(), uvs: Array.from({ length: 48 }, (_, i) => (i >> 1) / 24), material: 0 }, { ...box(2), uvs: Array.from({ length: 48 }, (_, i) => (i >> 1) / 24), material: 1 }] }],
        materials: [{ colour: [1, 1, 1, 1], texture: png(false) }, { colour: [1, 1, 1, 1], texture: png(true) }],
        nodes: [{ mesh: 0 }],
    });
    const lit = editGlb(glb, j => {
        const m = (j.materials as { pbrMetallicRoughness: { baseColorTexture?: object }; emissiveTexture?: object; emissiveFactor?: number[] }[])[1]!;
        m.emissiveTexture = m.pbrMetallicRoughness.baseColorTexture!;
        m.emissiveFactor = [1, 1, 1];
        delete m.pbrMetallicRoughness.baseColorTexture;
    });
    const made = await cutDown(checkGlb(lit, hubCopyBudget('3d', 32 * MB)).cleaned, { triangles: 10_000, textureSide: 32 });
    assert.ok(!('fits' in made));
    checkGlb(made.glb, hubCopyBudget('3d-low', 8 * MB));
    const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).readBinary(made.glb);
    //  the kind, as the file's description says it (163 ETC1S, 166 UASTC),
    //  and how it's packed (1 as ETC1S is, 0 not at all)
    const kinds = (t: { getImage(): Uint8Array | null } | null) => {
        const b = Buffer.from(t!.getImage()!);
        return [b[b.readUInt32LE(48) + 12], b.readUInt32LE(44)];
    };
    const materials = doc.getRoot().listMaterials();
    assert.deepEqual(kinds(materials.map(m => m.getEmissiveTexture()).find(Boolean)!), [166, 0]);
    assert.deepEqual(kinds(materials.map(m => m.getBaseColorTexture()).find(Boolean)!), [163, 1]);
});

test("neon lettering keeps its outline in a copy, its needless triangles gone; what else there is makes room for it", async () => {
    //  a flat ring, its outline 60 corners, its face in 8 rings of triangles
    const around = 60;
    const rings = 9;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (let r = 0; r < rings; r++) {
        for (let i = 0; i < around; i++) {
            const a = (i / around) * 2 * Math.PI;
            const d = 1 + (r / (rings - 1)) * 0.15;
            positions.push(d * Math.cos(a), d * Math.sin(a), 0);
            normals.push(0, 0, 1);
            if (r) {
                const [p, q] = [r * around + i, r * around + ((i + 1) % around)];
                indices.push(p - around, p, q, p - around, q, q - around);
            }
        }
    }
    const model = (glow: boolean) => {
        const glb = buildGlb({
            meshes: [{ primitives: [{ positions, normals, indices, material: 0 }] }, { primitives: [{ ...sphere(1, 64, 40), material: 1 }] }],
            materials: [{ colour: [0, 0, 0, 1] }, { colour: [0.5, 0.5, 0.5, 1] }],
            nodes: [{ mesh: 0 }, { mesh: 1, translation: [3, 0, 0] }],
        });
        return checkGlb(glow ? editGlb(glb, j => ((j.materials as Json[])[0]!.emissiveFactor = [1, 0.4, 0])) : glb, hubCopyBudget('3d', 32 * MB)).cleaned;
    };
    const areaIn = async (glow: boolean) => {
        const made = await cutDown(model(glow), { triangles: 900, textureSide: 256, drawCalls: 32 });
        assert.ok(!('fits' in made));
        assert.ok(made.figures.trianglesAfter <= 900, `${made.figures.trianglesAfter} triangles`);
        const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).readBinary(made.glb);
        const prim = doc.getRoot().listNodes().flatMap(n => n.getMesh()?.listPrimitives() ?? []).find(p => Math.max(...(p.getMaterial()?.getEmissiveFactor() ?? [0])) > 0);
        if (!prim) {
            return null;
        }
        const at = prim.getAttribute('POSITION')!;
        const ix = prim.getIndices()!;
        let area = 0;
        for (let t = 0; t < ix.getCount(); t += 3) {
            const [a, b, c] = [0, 1, 2].map(k => at.getElement(ix.getScalar(t + k), []));
            area += Math.abs((b![0]! - a![0]!) * (c![1]! - a![1]!) - (c![0]! - a![0]!) * (b![1]! - a![1]!)) / 2;
        }
        return { area, triangles: ix.getCount() / 3 };
    };
    const whole = Math.PI * (1.15 ** 2 - 1);
    const neon = await areaIn(true);
    assert.ok(neon && Math.abs(neon.area - whole) < whole * 0.04, `${neon?.area} of ${whole}`);
    assert.ok(neon.triangles < 200, `${neon.triangles} triangles`);
    assert.equal(await areaIn(false), null);
});

test('a model already within the target: no copy', async () => {
    const light = checkGlb(buildGlb({ meshes: [{ primitives: [box()] }], nodes: [{ mesh: 0 }] })).cleaned;
    assert.deepEqual(await cutDown(light, Target), { fits: true });
});

test('a picture made smaller: the average of what each pixel covers, each side a multiple of four', () => {
    //  8 by 8, each 2 by 2 block one of four greys: down to 4 a side, each
    //  pixel its block's average
    const grey = (x: number, y: number) => [0, 100, 200, 50][(x % 2) + 2 * (y % 2)]!;
    const rgba = new Uint8Array(8 * 8 * 4);
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            rgba.set([grey(x, y), grey(x, y), grey(x, y), 255], (y * 8 + x) * 4);
        }
    }
    const small = shrink({ width: 8, height: 8, rgba }, 4);
    assert.deepEqual([small.width, small.height], [4, 4]);
    assert.deepEqual([...small.rgba.subarray(0, 4)], [88, 88, 88, 255]);
    assert.equal(shrink({ width: 8, height: 8, rgba }, 8).rgba, rgba, 'within the side and in fours: as it was');
    //  within the side but not in fours (486 by 453, as a sticker came):
    //  down to the fours below
    const odd = shrink({ width: 486, height: 453, rgba: new Uint8Array(486 * 453 * 4).fill(9) }, 1024);
    assert.deepEqual([odd.width, odd.height], [484, 452]);
    assert.ok(odd.rgba.every(v => 9 === v));
    //  under four a side: made four, from the nearest pixels
    const tiny = shrink({ width: 2, height: 1, rgba: new Uint8Array([10, 10, 10, 255, 20, 20, 20, 255]) }, 1024);
    assert.deepEqual([tiny.width, tiny.height], [4, 4]);
    assert.deepEqual([...tiny.rgba.subarray(0, 4)], [10, 10, 10, 255]);
    assert.deepEqual([...tiny.rgba.subarray(12, 16)], [20, 20, 20, 255]);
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

test("a copy gone from the disk is noticed within a minute, not looked for with every look", async () => {
    const s = setup();
    try {
        s.cuts.low(Source, 'object', () => Body);
        await s.cuts.idle();
        const { sha256 } = s.cuts.low(Source, 'object', () => Body)!;
        rmSync(join(s.dir, sha256));
        assert.ok(s.cuts.low(Source, 'object', () => Body), 'not looked for again yet');
        s.clock.now += 60_000;
        assert.equal(s.cuts.low(Source, 'object', () => Body), null);
    } finally {
        s.done();
    }
});

test('one for Medium too, after the light ones; none for a person; each kept packed as well, and let go with it', async () => {
    const s = setup();
    try {
        assert.equal(s.cuts.mid(Source, 'person', () => Body), null);
        assert.equal(s.cuts.mid(Source, 'object', () => Body), null);
        s.cuts.mid('b'.repeat(64), 'object', () => Buffer.from('another'));
        s.cuts.low('c'.repeat(64), 'object', () => Buffer.from('a third'));
        await s.cuts.idle();
        assert.deepEqual(s.calls.map(String), ['the model', 'a third', 'another'], 'the light one before the Medium one waiting');
        const mid = s.cuts.mid(Source, 'object', () => Body)!;
        const file = s.cuts.file(mid.sha256)!;
        assert.deepEqual(gunzipSync(readFileSync(file.packed!)), readFileSync(file.path));
        assert.equal(mid.bytes, readFileSync(file.packed!).length);
        s.clock.now += 30 * 24 * 60 * 60_000;
        s.cuts.prune(() => false);
        assert.ok(!existsSync(file.path) && !existsSync(file.packed!));
    } finally {
        s.done();
    }
});

test('a heavy model is packed when first sent, where that saves; let go once unwanted', async () => {
    const s = setup();
    try {
        const model = join(s.dir, 'model');
        const body = Buffer.alloc(2 * MB, 'shape');
        writeFileSync(model, body);
        assert.equal(s.cuts.packedModel(Source, model), null, 'sent as it is meanwhile');
        await s.cuts.idle();
        const packed = s.cuts.packedModel(Source, model)!;
        assert.deepEqual(gunzipSync(readFileSync(packed)), body);
        //  a light one, and one that packs badly
        writeFileSync(model, 'light');
        s.cuts.packedModel('b'.repeat(64), model);
        await s.cuts.idle();
        assert.equal(s.cuts.packedModel('b'.repeat(64), model), null);
        writeFileSync(model, randomBytes(2 * MB));
        s.cuts.packedModel('c'.repeat(64), model);
        await s.cuts.idle();
        assert.equal(s.cuts.packedModel('c'.repeat(64), model), null);
        s.clock.now = Date.now();
        s.cuts.prune(() => false);
        assert.ok(existsSync(packed));
        s.clock.now += 8 * 24 * 60 * 60_000;
        s.cuts.prune(() => true);
        assert.ok(existsSync(packed), 'still served');
        s.cuts.prune(() => false);
        assert.ok(!existsSync(packed));
    } finally {
        s.done();
    }
});

test('a copy made before copies were packed is packed when next wanted, and what an older copier thought fitted looked at again', async () => {
    const s = setup();
    try {
        s.cuts.low(Source, 'object', () => Body);
        await s.cuts.idle();
        const { sha256 } = s.cuts.low(Source, 'object', () => Body)!;
        const index = join(s.dir, 'index.json');
        const old = JSON.parse(readFileSync(index, 'utf8'));
        const text = JSON.stringify(old, (k, v) => ('bytes' === k ? undefined : 'v' === k ? 3 : v));
        writeFileSync(index, text);
        rmSync(join(s.dir, `${sha256}.gz`));
        const again = s.make();
        assert.equal(again.low(Source, 'object', () => Body)!.bytes, undefined, 'given out meanwhile');
        for (let i = 0; i < 100 && undefined === again.low(Source, 'object', () => Body)!.bytes; i++) {
            await new Promise(done => setTimeout(done, 10));
        }
        assert.ok(again.file(sha256)!.packed);
        assert.equal(s.calls.length, 1, 'not made again');
        //  one that glows is, for its glow's colour
        writeFileSync(index, text);
        assert.equal(s.make().low(Source, 'object', () => Buffer.from('{"emissiveTexture":0}')), null);
    } finally {
        s.done();
    }
});

test('a heavy file gets a copy though its triangles are few; a glow says its colour beside its compressed picture', async () => {
    const light = checkGlb(buildGlb({ meshes: [{ primitives: [{ ...box(), material: 0 }] }], materials: [{ texture: makePng({ width: 64, height: 64, colour: [200, 40, 40] }) }], nodes: [{ mesh: 0 }] })).cleaned;
    assert.deepEqual(await cutDown(light, { ...Target, bytes: MB }), { fits: true });
    const made = await cutDown(light, { ...Target, bytes: 100 });
    assert.ok(!('fits' in made));
    assert.equal(made.figures.trianglesAfter, made.figures.trianglesBefore);
    assert.equal(made.figures.textures, 1);
    //  the lit pixels alone, on average
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 255, 153, 0, 0, 255, 10, 10, 10, 255]);
    assert.deepEqual(glowOf({ width: 2, height: 2, rgba }), [0.8, 0, 0]);
    assert.equal(glowOf({ width: 1, height: 1, rgba: new Uint8Array([9, 9, 9, 255]) }), null);
});

//  ---- an avatar's copy (cutdown_vrm.ts, H43) ----

//  15 humanoid bones, 80 feathers that nothing moves on their own (the
//  first bound where it doesn't stand, as a part modelled bent is), and a
//  tail of 5 spring bones: 100 bones, over Low's 64. A triangle on each.
//  |moving|: a clip that turns every humanoid bone and every feather, 95
//  tracks
function featheredAvatar(moving = false): Buffer {
    const human = ['hips', 'spine', 'head', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];
    type N = { name: string; translation: [number, number, number]; children?: number[] };
    const nodes: N[] = human.map((name, i) => ({ name, translation: [0, i ? 0.1 : 1, 0] }));
    const feather = (k: number) => human.length + k;
    const tail = (k: number) => human.length + 80 + k;
    nodes[0]!.children = human.slice(1).map((_, i) => i + 1);
    nodes[1]!.children = Array.from({ length: 80 }, (_, k) => feather(k));
    for (let k = 0; k < 80; k++) {
        nodes.push({ name: `feather${k}`, translation: [0.01 * k, 0.05, 0] });
    }
    nodes[0]!.children.push(tail(0));
    for (let k = 0; k < 5; k++) {
        nodes.push({ name: `tail${k}`, translation: [0, 0, -0.1], ...(k < 4 ? { children: [tail(k + 1)] } : {}) });
    }
    //  where each stands, at rest
    const parent = new Map<number, number>();
    nodes.forEach((n, i) => (n.children ?? []).forEach(c => parent.set(c, i)));
    const place = (i: number): [number, number, number] => {
        const p: [number, number, number] = [0, 0, 0];
        for (let at: number | undefined = i; undefined !== at; at = parent.get(at)) {
            nodes[at]!.translation.forEach((v, c) => (p[c] = p[c]! + v));
        }
        return p;
    };
    const joints = nodes.map((_, i) => i);
    //  feather 0 bound half a metre above where it stands
    const matrices = joints.flatMap(i => {
        const p = place(i);
        const lift = i === feather(0) ? 0.5 : 0;
        return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1] - lift, -p[2], 1];
    });
    const positions: number[] = [];
    const vjoints: number[] = [];
    const weights: number[] = [];
    joints.forEach(i => {
        const [x, y, z] = place(i);
        const lift = i === feather(0) ? 0.5 : 0;
        positions.push(x, y + lift, z, x + 0.01, y + lift, z, x, y + lift + 0.01, z);
        for (let v = 0; v < 3; v++) {
            vjoints.push(i, 0, 0, 0);
            weights.push(1, 0, 0, 0);
        }
    });
    const glb = buildGlb({
        meshes: [{ primitives: [{ positions, joints: vjoints, weights, material: 0 }] }],
        materials: [{ colour: [1, 1, 1, 1] }],
        nodes: [...nodes, { name: 'body', mesh: 0, skin: 0 }],
        skins: [{ joints, inverseBindMatrices: matrices }],
        ...(moving
            ? {
                  animations: [
                      {
                          name: 'idle',
                          channels: [...human.map((_, i) => i), ...Array.from({ length: 80 }, (_, k) => feather(k))].map(node => ({
                              node,
                              path: 'rotation' as const,
                              times: [0, 1],
                              values: [0, 0, 0, 1, 0, 0.0998, 0, 0.995],
                          })),
                      },
                  ],
              }
            : {}),
    });
    return editGlb(glb, json => {
        json.extensionsUsed = ['VRMC_vrm', 'VRMC_springBone'];
        json.extensions = {
            VRMC_vrm: {
                specVersion: '1.0',
                meta: { name: 'Feathers', authors: ['Ana'], licenseUrl: 'https://vrm.dev/licenses/1.0/', avatarPermission: 'everyone', allowRedistribution: true },
                humanoid: { humanBones: Object.fromEntries(human.map((b, i) => [b, { node: i }])) },
            },
            VRMC_springBone: { specVersion: '1.0', springs: [{ name: 'tail', joints: [0, 1, 2, 3, 4].map(k => ({ node: tail(k), stiffness: 1 })) }] },
        };
    });
}

//  each vertex where its skin holds it, at rest
async function restPlaces(glb: Uint8Array): Promise<number[][]> {
    const { NodeIO, Logger } = await import('@gltf-transform/core');
    const doc = await new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).readBinary(glb);
    const out: number[][] = [];
    for (const node of doc.getRoot().listNodes()) {
        const skin = node.getSkin();
        for (const prim of node.getMesh()?.listPrimitives() ?? []) {
            const pos = prim.getAttribute('POSITION')!;
            const js = prim.getAttribute('JOINTS_0')!;
            const ws = prim.getAttribute('WEIGHTS_0')!;
            for (let v = 0; v < pos.getCount(); v++) {
                const p = pos.getElement(v, []);
                const j = js.getElement(v, []);
                const w = ws.getElement(v, []);
                const at = [0, 0, 0];
                j.forEach((joint, k) => {
                    if (!w[k]) {
                        return;
                    }
                    const world = skin!.listJoints()[joint]!.getWorldMatrix();
                    const ibm = skin!.getInverseBindMatrices()!.getElement(joint, []);
                    const local = [0, 1, 2].map(r => ibm[r]! * p[0]! + ibm[4 + r]! * p[1]! + ibm[8 + r]! * p[2]! + ibm[12 + r]!);
                    [0, 1, 2].forEach(r => (at[r]! += w[k]! * (world[r]! * local[0]! + world[4 + r]! * local[1]! + world[8 + r]! * local[2]! + world[12 + r]!)));
                });
                out.push(at);
            }
        }
    }
    return out;
}

test("an avatar's copy (H43): bones folded to Low's 64, each vertex where it stood, the VRM parts carried and the spring tail kept", async () => {
    const original = featheredAvatar();
    const made = await cutDown(original, { triangles: 10_000, textureSide: 1024 });
    assert.ok(!('fits' in made));
    assert.equal(made.figures.bonesBefore, 100);
    assert.ok(made.figures.bonesAfter! <= 64);
    const checked = checkGlb(made.glb, hubCopyBudget('3d-low', 8 * 1024 * 1024));
    assert.ok(checked.measured.bones <= 64);
    assert.equal(checked.measured.vrm?.name, 'Feathers');
    const json = readGlb(checked.cleaned).json;
    const names = (i: number) => json.nodes[i].name;
    const bones = json.extensions.VRMC_vrm.humanoid.humanBones;
    assert.equal(names(bones.hips.node), 'hips');
    assert.equal(names(bones.rightHand.node), 'rightHand');
    //  the tail first among what's left room for: all five of its bones
    const spring = json.extensions.VRMC_springBone.springs[0];
    assert.deepEqual(spring.joints.map((j: Json) => names(j.node)), ['tail0', 'tail1', 'tail2', 'tail3', 'tail4']);
    assert.ok(json.skins[0].joints.some((j: number) => 'tail4' === names(j)));
    //  every vertex stands where it did, the lifted feather's too
    const before = await restPlaces(original);
    const after = await restPlaces(made.glb);
    assert.equal(after.length, before.length);
    const key = (q: number[]) => q.map(x => (Math.round(x * 1e4) / 1e4 + 0).toFixed(4)).join(',');
    assert.deepEqual(after.map(key).sort(), before.map(key).sort());
    //  no marks left behind
    assert.ok(!JSON.stringify(json).includes('hubNode'));
});

test("an avatar whose clip moves 95 bones (2026-12-18): Low's copy folds the moved ones that aren't the humanoid's, the clip kept whole", async () => {
    const original = featheredAvatar(true);
    //  taken at 3d: 95 tracks, within 256 a clip
    checkGlb(original, hubCopyBudget('3d', 8 * 1024 * 1024));
    const made = await cutDown(original, { triangles: 10_000, textureSide: 1024 });
    assert.ok(!('fits' in made));
    assert.equal(made.figures.bonesBefore, 100);
    assert.ok(made.figures.bonesAfter! <= 64);
    const checked = checkGlb(made.glb, hubCopyBudget('3d-low', 8 * 1024 * 1024));
    assert.ok(checked.measured.bones <= 64);
    const json = readGlb(checked.cleaned).json;
    const names = (i: number) => json.nodes[i].name;
    //  every humanoid bone still a bone; the clip's tracks all there
    const skinned = new Set(json.skins[0].joints.map(names));
    for (const b of ['hips', 'spine', 'head', 'leftHand', 'rightFoot']) {
        assert.ok(skinned.has(b), b);
    }
    assert.equal(json.animations[0].channels.length, 95);
    //  every vertex stands where it did
    const before = await restPlaces(original);
    const after = await restPlaces(made.glb);
    const key = (q: number[]) => q.map(x => (Math.round(x * 1e4) / 1e4 + 0).toFixed(4)).join(',');
    assert.deepEqual(after.map(key).sort(), before.map(key).sort());
});

//  two alike balls in one mesh, one on the hips' bone and one on the head's
function twoBalls(vrm: boolean): Buffer {
    const human = ['hips', 'spine', 'head', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];
    const ball = sphere(0.3, 48, 32);
    const count = ball.positions.length / 3;
    const each = <T>(of: (joint: number) => T[]) => [0, 2].flatMap(of);
    const glb = buildGlb({
        meshes: [{ primitives: [{
            positions: each(j => ball.positions.map((v, i) => (1 === i % 3 ? v + (j ? 1.6 : 0.6) : v))),
            normals: each(() => ball.normals!),
            indices: each(j => ball.indices!.map(i => i + (j ? count : 0))),
            joints: each(j => Array.from({ length: count }, () => [j, 0, 0, 0]).flat()),
            weights: each(() => Array.from({ length: count }, () => [1, 0, 0, 0]).flat()),
            material: 0,
        }] }],
        materials: [{ colour: [1, 1, 1, 1] }],
        nodes: [{ name: 'hips', children: human.slice(1).map((_, i) => i + 1) }, ...human.slice(1).map(name => ({ name })), { name: 'body', mesh: 0, skin: 0 }],
        skins: [{ joints: human.map((_, i) => i), inverseBindMatrices: human.flatMap(() => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) }],
    });
    return vrm ? editGlb(glb, json => {
        json.extensionsUsed = ['VRMC_vrm'];
        json.extensions = { VRMC_vrm: {
            specVersion: '1.0',
            meta: { name: 'Balls', authors: ['Ana'], licenseUrl: 'https://vrm.dev/licenses/1.0/' },
            humanoid: { humanBones: Object.fromEntries(human.map((b, i) => [b, { node: i }])) },
        } };
    }) : glb;
}

test("an avatar's head keeps more of its triangles than its body does, the whole no more than before; a model with no VRM is cut evenly", async () => {
    const cut = async (vrm: boolean) => {
        const made = await cutDown(twoBalls(vrm), { triangles: 1500, textureSide: 256 });
        assert.ok(made && 'glb' in made);
        const places = await restPlaces(made.glb);
        for (const [x, y, z] of places) {
            const r = Math.hypot(x!, y! - (y! > 1.1 ? 1.6 : 0.6), z!);
            assert.ok(Math.abs(r - 0.3) < 0.002, `each kept vertex is where it was (${r})`);
        }
        const head = places.filter(p => p[1]! > 1.1).length;
        return { head, body: places.length - head, all: made.figures.trianglesAfter };
    };
    const [avatar, plain] = [await cut(true), await cut(false)];
    assert.ok(avatar.head > 1.5 * avatar.body, JSON.stringify(avatar));
    assert.ok(plain.head < 1.2 * plain.body && plain.body < 1.2 * plain.head, JSON.stringify(plain));
    assert.ok(avatar.all <= 1500 && Math.abs(avatar.all - plain.all) < 100, `${avatar.all}, ${plain.all}`);
});

test('a photo as large as a model may carry, at full colour, is read (2026-12-25)', async () => {
    const { decode } = await import('../src/cutdown.ts');
    const jpeg = (await import('jpeg-js')).default;
    const side = 4096;
    //  (this encoder keeps every pixel's colour, none shared)
    const photo = jpeg.encode({ width: side, height: side, data: new Uint8Array(side * side * 4).fill(120) }, 50).data;
    const p = decode(photo, 'image/jpeg');
    assert.deepEqual([p.width, p.height, p.rgba.length], [side, side, side * side * 4]);
});

test("the hub's own JPEG decoder gives jpeg-js's pixels, byte for byte (2026-12-26)", async () => {
    const { decode } = await import('../src/cutdown.ts');
    const jpeg = (await import('jpeg-js')).default;
    //  37 by 21, so the last blocks are part empty
    const photos = [
        ['full colour', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAVACUDAREAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDhba38rD/ezxjGK+klSWV/vr819Lbed+vYIPm0NW30/wA3E3Tvj6VzTTrf7de3Xl/w9L+dux0wq8vumpbaT9qx8u3b+NccsUs01+Hl+e/3djqjifZmrbaF5oEPl47Z+lck8z9svqG3S/8Ah8vO3c6YYzl965Hf6VLZyi3t15A3McDv25H+c1VHMI5avZSXNfXe3l+h4uacR1YVVToytbfr+a7fmcpptv5WG+9njHSvXrUnlf75Pmvpbbz8+xMnzaHV6dp/m7ZsY77celePiI+2/wBvva2vL/h8/l20MXW5fdNOe7tbVxB5RluFAJRTwM+p7cc9D+Ga5Y0552m/gUfne/bbsdeFw9Soua9o9/8AIjFzql4jI0rQxp82IPlxtH59uhNW6lGo/qCjr8PM9dtb226HquOFwlN1mr2Teuvn6fgc+2m21tIReTQJJJ8+JJApx04B7cV6LzGWWfuIRc1vfby7PsfF1MdXxk5VrN3fRNlLRIRDtYndniujEUXln72/NfTt5+fY9qs+bQ6u6nbT9MW7gA8x3CLkZ28E59+leTHBrGVfrknZL3uXvy6Wv0v6GWEpKvW9nLZK/wDX3kOi2MVyV/h2/jVYurLM3/Ly/O9/u7Ht1qsqYzxRqtxBP/YlpiBCAHmXl2wAce3UdOeOtPAxjiV9Wnula/8Ahe9vO3fqebmUYrCwqS1529Omj/HX/KxR0/SreCDYRuzznGK3q5jPK5ewtzX1vt5W69j5+piZzdz/2Q=='],
        ['shared colour', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAVACUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDhba38rD/ezxjGK1bfT/NxN074+lQ6bb+VhvvZ4x0rq9O0/wA3bNjHfbj0r2MTV9n+75bW15b7f3ubr6DVX2etzOttJ+1Y+Xbt/GtW20LzQIfLx2z9Kvz3drauIPKMtwoBKKeBn1PbjnofwzUYudUvEZGlaGNPmxB8uNo/Pt0JrypYmrUXPfSWl/5+lrfZ7X07npYerWcee/LFdyhf6VLZyi3t15A3McDv25H+c0VnNpttbSEXk0CSSfPiSQKcdOAe3FFdMcSqK9n9Y5LdOTmt8+p83XzLFVakpwrSs9rXWn3lLRIRDtYndniurup20/TFu4APMdwi5GdvBOffpRRWuLoweLeHa9xLmS8/z/Q9BJSrxUurIdFsYrkr/Dt/GmeKNVuIJ/7EtMQIQA8y8u2ADj26jpzx1oorhot1a1Oc9XO6l5q9vy7HbjG3Tq36LT70v1KOn6VbwQbCN2ec4xRRRXPisyxWHrSpUp2inpt+p8m6k27tn//Z'],
        ['in passes', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wgARCAAVACUDASIAAhEBAxEB/8QAGQABAAMBAQAAAAAAAAAAAAAAAAIDBAUB/8QAGAEAAwEBAAAAAAAAAAAAAAAAAwQFAAL/2gAMAwEAAhADEAAAAeFqh1nNm13xUZoZhZtPVOmIeAD0Acn/xAAbEAACAwEBAQAAAAAAAAAAAAACAwABERITBP/aAAgBAQABBQIRyCvYKuoKNhqsLWORa9lkIzppzzEbTWQr81pCin1NKrWoar//xAAcEQACAgMBAQAAAAAAAAAAAAABAgADERIxBDL/2gAIAQMBAT8B21lbPjPBH9NrMSHM64zLvlpsZ//EACQRAAEDAQcFAAAAAAAAAAAAAAIAAQMREhMhIjFBgQRRocHR/9oACAECAQE/AZCs5ace6p5CLHv5+JpLGW8pxVSg17d7aoMxi776qXqZYzcRfBf/xAAfEAABAwQDAQAAAAAAAAAAAAARAAEQAhIxYRMhIlH/2gAIAQEABj8CRgBW0wUAalkNpe3Yv9eLmzHDT1uP/8QAHRAAAgICAwEAAAAAAAAAAAAAATEAESFBEFFhof/aAAgBAQABPyFh8D06rgVQPTHHMD5h9RoSgQSFnVQ4h5ETHLhwvGh5KzVRD+xZlDc//9oADAMBAAIAAwAAABBm81+IL//EABwRAQACAgMBAAAAAAAAAAAAAAEAESExQVGRwf/aAAgBAwEBPxA3XFZaO5UmOqsx7ABcmJbeDHofYq2s/8QAIBEAAQMDBQEAAAAAAAAAAAAAAQARITFBUWFxkbHBgf/aAAgBAgEBPxDGGmVOzZBpxB+LNweMoIWNqX26NMhEMGvfiIzMvGoO3WEwHAxT1f/EACEQAAIDAQACAQUAAAAAAAAAAAERACExQVFhcYGRwdHw/9oACAEBAAE/EKvaklKOOr4lT8iLijj+IO2AGId5Y/nKPSlkyi7TxBl4gJNQfk8q8P0cGSosk+/MJhMMMgJZQPKgmDaoEsJuDwS/eQn+xKXnAFxQBXrRl1sa4tbSn//Z'],
        ['grey', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//wAALCAAVACUBAREA/8QAGAAAAwEBAAAAAAAAAAAAAAAAAwUGBAL/xAArEAAABQMEAQIGAwAAAAAAAAABAgMEEQAFIRITMUEiMoEGFBVRYXFCkfD/2gAIAQEAAD8AhWzfag/qnERFNW9v3YW47j9U0bWn5qPHTp96atrFugCO3HU/qhv7UqzVBu3LkA1GGA76yH+mpS2t9qDeqcRxVXbrfu6VojvTH2pmu7atTghtCq4KACJCjgJ+49YzwPtNDBzdHhDEMqZFMnlCHjGkP764EanzW1s2UEHiyBFFPOFFAKMcYAesVisiII6TCOqcVVulzW+2FdoAG4c4ELITpwIz+eKDZWKTkS/x0+9cfFF1cIL/AERpCBBAAOsXJzQADH45DjOOaw2+1N0ENAhqnMxFf//Z'],
    ] as const;
    for (const [name, base64] of photos) {
        const bytes = Buffer.from(base64, 'base64');
        const want = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
        const got = decode(bytes, 'image/jpeg');
        assert.deepEqual([got.width, got.height], [37, 21], name);
        assert.ok(Buffer.from(got.rgba).equals(Buffer.from(want.data)), name);
    }
});

test("a large dark picture stays a photo in a copy; a light one, a small one, one that's see-through and a normal map don't (2026-12-25)", async () => {
    const { staysPhoto } = await import('../src/cutdown.ts');
    const p = (grey: number, alpha = 255) => ({ width: 8, height: 8, rgba: new Uint8Array(256).map((_, i) => (3 === i % 4 ? alpha : grey)) });
    assert.equal(staysPhoto(p(20), 4096, 'colour'), true);
    assert.equal(staysPhoto(p(120), 4096, 'colour'), false);
    assert.equal(staysPhoto(p(20), 1024, 'colour'), false);
    assert.equal(staysPhoto(p(20, 128), 4096, 'colour'), false);
    assert.equal(staysPhoto(p(20), 4096, 'normal'), false);
});

test("a place's copy for Low by the copier before is made again, with more pixels for its pictures; its Medium one and a thing's kept", async () => {
    const s = setup();
    try {
        s.cuts.low(Source, 'room', () => Body);
        s.cuts.mid(Source, 'room', () => Body);
        s.cuts.low('b'.repeat(64), 'object', () => Buffer.from('{"emissiveFactor":1}'));
        await s.cuts.idle();
        const path = join(s.dir, 'index.json');
        writeFileSync(path, readFileSync(path, 'utf8').replaceAll('"v":9', '"v":8'));
        const again = s.make();
        assert.ok(again.mid(Source, 'room', () => Body));
        assert.ok(again.low('b'.repeat(64), 'object', () => Buffer.from('{"emissiveFactor":1}')));
        assert.equal(again.low(Source, 'room', () => Body), null);
        await again.idle();
        assert.equal(s.calls.length, 4);
        assert.ok(again.low(Source, 'room', () => Body));
    } finally {
        s.done();
    }
});

test("an older copier's failure is tried again, and an avatar's plain copy made again; others' copies kept", async () => {
    const s = setup({ cut: body => (body.equals(Body) ? { error: 'too many bones' } : { glb: checkGlb(buildGlb({ meshes: [{ primitives: [box(0.5, 0.5, 0.5)] }], nodes: [{ mesh: 0 }] }), hubCopyBudget('3d-low', 8 * MB)).cleaned, figures: { trianglesBefore: 50, trianglesAfter: 12, drawCallsBefore: 1, drawCallsAfter: 1, textures: 0 } }) });
    try {
        const avatar = featheredAvatar();
        const plain = Buffer.from('a plain model');
        s.cuts.low(Source, 'person', () => Body);
        s.cuts.low('b'.repeat(64), 'person', () => avatar);
        s.cuts.low('c'.repeat(64), 'person', () => plain);
        await s.cuts.idle();
        assert.equal(s.calls.length, 3);
        //  as an older copier left them
        const path = join(s.dir, 'index.json');
        const index = JSON.parse(readFileSync(path, 'utf8')) as Record<string, { v?: number }>;
        for (const e of Object.values(index)) {
            delete e.v;
        }
        writeFileSync(path, JSON.stringify(index));
        const again = s.make();
        for (const [source, body] of [[Source, Body], ['b'.repeat(64), avatar], ['c'.repeat(64), plain]] as const) {
            again.low(source, 'person', () => body);
        }
        await again.idle();
        assert.equal(s.calls.length, 5, 'the failure and the avatar, not the plain model');
        assert.ok(s.calls.slice(3).some(b => b.equals(avatar)));
        assert.ok(!s.calls.slice(3).some(b => b.equals(plain)));
    } finally {
        s.done();
    }
});

test("folded bones: a vertex held by joints bound half a turn apart stays with the body as it moves (2026-12-25)", async () => {
    const { Document } = await import('@gltf-transform/core');
    const { apply, blend, foldBones, multiply } = await import('../src/cutdown_vrm.ts');
    const doc = new Document();
    const buffer = doc.createBuffer();
    //  a hip; a thigh hanging from it, turned over, bound as if it weren't;
    //  and a twist bone in the thigh, bound a little elsewhere again
    const hip = doc.createNode('hip');
    const thigh = doc.createNode('thigh').setRotation([0, 0, 1, 0]);
    const twist = doc.createNode('twist').setTranslation([0, 0.1, 0]);
    hip.addChild(thigh);
    thigh.addChild(twist);
    const acc = (type: 'VEC3' | 'VEC4' | 'MAT4', a: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer);
    const one = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const skin = doc.createSkin().setInverseBindMatrices(acc('MAT4', new Float32Array([...one, ...one, ...one])));
    [hip, thigh, twist].forEach(n => skin.addJoint(n));
    const position = acc('VEC3', new Float32Array([0.1, 0.5, 0, 0.2, 0.5, 0, 0.1, 0.4, 0.1]));
    const prim = doc.createPrimitive().setAttribute('POSITION', position).setAttribute('JOINTS_0', acc('VEC4', new Uint16Array([0, 1, 2, 0, 0, 1, 2, 0, 0, 1, 2, 0]))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array([0.5, 0.48, 0.02, 0, 0.5, 0.49, 0.01, 0, 0.5, 0.47, 0.03, 0])));
    doc.createScene().addChild(hip).addChild(doc.createNode('body').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin));
    const held = (): number[][] => {
        const s = doc.getRoot().listSkins()[0]!;
        const ms = s.listJoints().map((j, k) => multiply(j.getWorldMatrix(), s.getInverseBindMatrices()!.getElement(k, [])));
        return [0, 1, 2].map(v => {
            const js = prim.getAttribute('JOINTS_0')!.getElement(v, []);
            return apply(blend(js.map(j => ms[j]!), prim.getAttribute('WEIGHTS_0')!.getElement(v, [])), prim.getAttribute('POSITION')!.getElement(v, []), 1);
        });
    };
    const far = (a: number[][], b: number[][]) => Math.max(...a.map((p, v) => Math.hypot(...p.map((x, i) => x - b[v]![i]!))));
    const bend = (on: boolean) => thigh.setRotation(on ? [Math.sin(0.4), 0, Math.cos(0.4), 0] : [0, 0, 1, 0]);
    const stood = held();
    bend(true);
    const bent = held();
    bend(false);
    const nodes = doc.getRoot().listNodes();
    assert.equal(foldBones(doc, nodes, 2, { humanoid: new Set([0, 1]), fingers: [], springs: [], head: [], json: {} } as never)?.after, 2);
    assert.ok(far(held(), stood) < 1e-5, 'stands as it did');
    bend(true);
    assert.ok(far(held(), bent) < 0.5, `bends with the leg, not metres off it: ${far(held(), bent)}`);
});
