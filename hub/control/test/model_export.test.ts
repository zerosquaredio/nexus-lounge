//  A thing's model taken away as it looks and brought back (model_export.ts,
//  model_trips.ts): the same as the views draw it, with its credit.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { stoodAs } from '../src/building_apply.ts';
import type { PartChange } from '../src/building_parts.ts';
import type { MaterialChanges } from '../src/building_materials.ts';
import { decode } from '../src/cutdown.ts';
import { checkGlb, FullBudget } from '../src/gltf.ts';
import { exportModel, type ExportOrder } from '../src/model_export.ts';
import { changedName, changesIn, exportInWorker, type Leaving, mayPass, ModelTrips } from '../src/model_trips.ts';
import { boxOfModel } from '../src/model_bounds.ts';
import { readParts } from '../src/model_parts.ts';
import { box, buildGlb, fullModel, makePng, type Model } from './glb.ts';
// @ts-ignore: only one of its functions has its type said
import { applyParts, markNodes } from '../web/model_parts.js';
// @ts-expect-error: plain JS
import { fit } from '../web/space_common.js';
// @ts-expect-error: plain JS
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
// @ts-expect-error: plain JS
import { Vector3 } from '../vendor/three/build/three.module.js';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const order = (o: Partial<ExportOrder>): ExportOrder => ({ changed: {}, materials: {}, size: { x: 3, y: 3, z: 3 }, title: 'Gate', credit: 'Ann (CC-BY-4.0)', about: { title: 'Gate' }, ...o });

//  a frame turned and stretched, a post on it, and a bell on that
const turned: [number, number, number, number] = [0, Math.sin(0.4), 0, Math.cos(0.4)];
const gate = (scale: [number, number, number] = [1, 1, 1]): Model => ({
    materials: [{ name: 'Wood', colour: [0.5, 0.25, 0.1, 1] }, { name: 'Brass', colour: [0.8, 0.6, 0.2, 1] }],
    meshes: [{ primitives: [{ ...box(1, 2, 0.5), material: 0 }] }, { primitives: [{ ...box(0.3, 0.2, 0.6), material: 1 }] }],
    nodes: [
        { name: 'Frame', mesh: 0, rotation: turned, scale, translation: [1, 2, 3], children: [1] },
        { name: 'Post', mesh: 1, translation: [0.5, 1, 0.2], rotation: [Math.sin(0.3), 0, 0, Math.cos(0.3)], children: [2] },
        { name: 'Bell', mesh: 1, translation: [0, 0.7, 0] },
        { name: 'Step', mesh: 0, translation: [-3, 0, 0] },
    ],
});
type Seen = { visible: boolean; isMesh?: boolean; parent: Seen | null; matrixWorld: unknown; geometry: { attributes: { position: { count: number } } } };
const sorted = (list: number[][]): number[][] => list.map(p => p.map(v => Math.round(v * 1000) / 1000 + 0)).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!);

//  where every corner is, as the views draw |glb| changed so
async function drawn(glb: Buffer, changed: Record<string, PartChange>, size: { x: number; y: number; z: number }): Promise<number[][]> {
    const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
    markNodes(gltf);
    fit(gltf.scene, [size.x, size.y, size.z]);
    applyParts(gltf.scene, changed);
    gltf.scene.updateMatrixWorld(true);
    const out: number[][] = [];
    gltf.scene.traverseVisible((o: Seen) => {
        for (let i = 0; o.isMesh && i < o.geometry.attributes.position.count; i++) {
            const v = new Vector3().fromBufferAttribute(o.geometry.attributes.position, i).applyMatrix4(o.matrixWorld);
            out.push([v.x, v.y, v.z]);
        }
    });
    return sorted(out);
}
function corners(doc: Document): number[][] {
    const out: number[][] = [];
    for (const n of doc.getRoot().listNodes()) {
        const m = n.getWorldMatrix();
        for (const p of n.getMesh()?.listPrimitives() ?? []) {
            const a = p.getAttribute('POSITION')!;
            for (let i = 0; i < a.getCount(); i++) {
                const [x, y, z] = a.getElement(i, []) as number[];
                out.push([0, 1, 2].map(r => m[r]! * x! + m[4 + r]! * y! + m[8 + r]! * z! + m[12 + r]!));
            }
        }
    }
    return sorted(out);
}

describe("a thing's model as it looks, as one file", () => {
    for (const [what, scale] of [['', [1, 1, 1]], [', stretched more one way than another', [2, 0.5, 1]]] as [string, [number, number, number]][]) {
        it(`has its parts where the views draw them${what}, in metres, its foot in the middle`, async () => {
            const glb = buildGlb(gate(scale));
            const size = { x: 4, y: 2.5, z: 4 };
            const changed: Record<string, PartChange> = { 0: { turn: [10, 40, 0], at: [0.5, 0, 0.25] }, 1: { at: [0.2, 0.3, -0.4], turn: [20, 35, 50], size: 1.5 }, 2: { size: 2 }, 3: { hide: true } };
            const out = await exportModel(glb, order({ changed, size }));
            const [is, should] = [corners(await io.readBinary(out)), await drawn(glb, changed, size)];
            assert.equal(is.length, should.length);
            is.forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(v - should[i]![k]!) < 0.003, `corner ${i}: ${p} is not ${should[i]}`)));
            //  a file the hub takes
            checkGlb(out, { ...FullBudget, fileBytes: 32 << 20 });
        });
    }

    it('leaves out what is hidden or taken off, with all on it, and refuses one with nothing left', async () => {
        const glb = buildGlb(gate());
        const doc = await io.readBinary(await exportModel(glb, order({ changed: { 1: { gone: true } } })));
        const names = doc.getRoot().listNodes().map(n => n.getName());
        assert.ok(names.includes('Step') && !names.includes('Post') && !names.includes('Bell'), names.join());
        assert.deepEqual(doc.getRoot().listMaterials().map(m => m.getName()), ['Wood'], 'nor what only they were made of');
        await assert.rejects(exportModel(glb, order({ changed: { 0: { hide: true }, 3: { gone: true } } })), /all of it is hidden/);
    });

    it('keeps its bones and clips, one of its meshes hidden', async () => {
        const glb = buildGlb(fullModel());
        const was = (await io.readBinary(glb)).getRoot();
        const skinned = was.listNodes().findIndex(n => n.getSkin());
        const now = (await io.readBinary(await exportModel(glb, order({ size: { x: 9, y: 9, z: 9 } })))).getRoot();
        assert.deepEqual([now.listSkins()[0]!.listJoints().length, now.listAnimations().map(a => a.getName())], [was.listSkins()[0]!.listJoints().length, ['idle']]);
        const less = await exportModel(glb, order({ changed: { [skinned]: { hide: true } } }));
        assert.equal((await io.readBinary(less)).getRoot().listAnimations().length, 1);
        checkGlb(less, { ...FullBudget, fileBytes: 32 << 20 });
    });

    it('is left as it is where it is in metres and stands at its foot already', async () => {
        const glb = await exportModel(buildGlb(gate()), order({}));
        const b = boxOfModel(glb)!;
        const size = { x: b.hi[0]! - b.lo[0]!, y: b.hi[1]! - b.lo[1]!, z: b.hi[2]! - b.lo[2]! };
        assert.ok(Math.abs(b.lo[1]!) < 1e-5 && Math.abs(b.hi[0]! + b.lo[0]!) < 1e-5);
        const count = async (g: Buffer) => (await io.readBinary(g)).getRoot().listNodes().length;
        assert.equal(await count(await exportModel(glb, order({ size }))), await count(glb), 'no wrapper for each time it goes');
    });

    it('has its materials as changed, on one part or on all', async () => {
        const materials: MaterialChanges = { 0: { colour: '#ff0000', metal: 0.25, rough: 0.5, clear: 0.25 } };
        const changed: Record<string, PartChange> = { 2: { materials: { 1: { glow: '#00ff00', bright: 3 } } } };
        const doc = await io.readBinary(await exportModel(buildGlb(gate()), order({ materials, changed })));
        const of = (name: string) => doc.getRoot().listNodes().find(n => name === n.getName())!.getMesh()!.listPrimitives()[0]!.getMaterial()!;
        const wood = of('Frame');
        assert.deepEqual([wood.getBaseColorFactor(), wood.getMetallicFactor(), wood.getRoughnessFactor(), wood.getAlphaMode()], [[1, 0, 0, 0.75], 0.25, 0.5, 'BLEND']);
        assert.equal(of('Step'), wood);
        assert.deepEqual(of('Post').getEmissiveFactor(), [0, 0, 0], 'the other made of it as it was');
        assert.deepEqual(of('Bell').getEmissiveFactor(), [0, 1, 0]);
        assert.equal((of('Bell').getExtension('KHR_materials_emissive_strength') as unknown as { getEmissiveStrength(): number }).getEmissiveStrength(), 3);
    });

    it('has a picture recoloured as light and dark, or left off', async () => {
        const model = gate();
        const prim = { ...box(1, 2, 0.5), material: 0 };
        prim.uvs = Array.from({ length: (prim.positions.length / 3) * 2 }, () => 0.5);
        model.materials = [{ name: 'Wood', texture: makePng({ width: 2, height: 2, colour: [188, 188, 188] }) }, { name: 'Brass' }];
        model.meshes![0] = { primitives: [prim] };
        const one = async (materials: MaterialChanges) => (await io.readBinary(await exportModel(buildGlb(model), order({ materials })))).getRoot().listMaterials().find(m => 'Wood' === m.getName())!;
        const painted = await one({ 0: { colour: '#0000ff', how: 'paint' } });
        assert.deepEqual(painted.getBaseColorFactor(), [0, 0, 1, 1]);
        //  half as light, by the shader's sum: 0.12 + 1.1 * sqrt(0.5) = 0.898
        const t = painted.getBaseColorTexture()!;
        assert.ok(Math.abs(decode(t.getImage()!, t.getMimeType()).rgba[0]! - 243) <= 2, String(decode(t.getImage()!, t.getMimeType()).rgba[0]));
        assert.equal((await one({ 0: { colour: '#0000ff', how: 'plain' } })).getBaseColorTexture(), null);
        assert.ok((await one({ 0: { colour: '#0000ff' } })).getBaseColorTexture(), 'seen through the colour');
    });

    it('says whose it is, under what licence, and what was changed', async () => {
        const doc = await io.readBinary(await exportModel(buildGlb(gate()), order({ credit: 'Ann (CC-BY-4.0). Changed: x.' })));
        assert.equal(doc.getRoot().getAsset().copyright, 'Ann (CC-BY-4.0). Changed: x.');
        assert.equal(doc.getRoot().listScenes()[0]!.getExtras().credit, 'Ann (CC-BY-4.0). Changed: x.');
    });
});

describe('taking a model away', () => {
    const glb = buildGlb(gate());
    const model = { ...readParts(glb), sha256: 'a'.repeat(64) };
    const leaving = (o: Partial<Leaving> = {}): Leaving => ({ title: 'The Gate!', model: { ...model, licence: 'CC-BY-4.0' }, parts: null, size: { x: 2, y: 2, z: 2 }, credit: { text: 'Ann', licence: 'CC-BY-4.0' }, ...o });

    it('is for licences that let a file be passed on, changed', () => {
        for (const l of ['CC0-1.0', 'CC0', 'CC-BY-4.0', 'CC BY 4.0', 'cc-by', 'CC Attribution', 'CC-BY-SA-4.0', 'CC-BY-NC-4.0', 'MIT', 'Public domain']) {
            assert.ok(mayPass(l), l);
        }
        for (const l of ['CC-BY-ND-4.0', 'CC BY-NC-ND 4.0', 'hub-only', 'all rights reserved', 'mine', 'unknown', 'VRM Public License (its terms in the file)', '', undefined]) {
            assert.ok(!mayPass(l), String(l));
        }
    });

    it('is by a link of one’s own, for a while', async () => {
        let now = 0;
        let made = 0;
        const variant = { sha256: model.sha256, by: 'did:ann', right: 'own' };
        const trips = new ModelTrips({ read: () => glb, hub: { variant: (n: string) => ('mine' === n ? ({ name: { name: 'mine' }, variant } as never) : null) }, site: 'https://hub.test', now: () => now, make: async b => (made++, b) });
        const left = trips.out('did:ann', leaving());
        assert.ok('url' in left && 'the-gate.glb' === left.name);
        const token = left.url.split('/').pop()!;
        assert.equal(await trips.file('did:ben', token), null, "another's");
        assert.ok(await trips.file('did:ann', token));
        assert.ok(await trips.file('did:ann', token));
        assert.equal(made, 1);
        now += 11 * 60_000;
        assert.equal(await trips.file('did:ann', token), null);
        //  all rights kept: its maker's alone to take
        const kept = leaving({ model: { ...model, licence: 'hub-only' }, look: { name: 'mine', n: 1 } });
        assert.deepEqual(trips.out('did:ben', kept), { no: 'licence', licence: 'hub-only' });
        assert.ok('url' in trips.out('did:ann', kept));
        assert.deepEqual(trips.out('did:ben', leaving({ model })), { no: 'unknown' });
    });

    it('is made in a thread of its own, which says why where it can’t', async () => {
        assert.ok((await exportInWorker(glb, order({}))).length > 500);
        await assert.rejects(exportInWorker(Buffer.from('nothing'), order({})), /nothing to show|Invalid|glTF/i);
    });

    it('says what was changed, by its parts’ names, and names what comes back', () => {
        const parts = { of: model.sha256, changed: { 1: { at: [1, 0, 0] as [number, number, number] }, 3: { hide: true as const } }, materials: { 0: { metal: 1 } } };
        assert.equal(changesIn(leaving({ parts })), 'left out: Step; moved, turned or sized: Post; materials changed: Wood; made the size it is in the world');
        assert.equal(changesIn(leaving({ parts: { ...parts, of: 'b' } })), 'made the size it is in the world', "another model's changes");
        assert.equal(changedName('Lucky Cat', () => false), 'lucky cat - changed');
        assert.equal(changedName('lucky cat - changed', () => false), 'lucky cat - changed');
        assert.equal(changedName('lucky cat', n => 'lucky cat - changed' === n), 'lucky cat - changed 2');
        assert.match(changedName('a very long name for a model that goes on', () => false), /^[a-z0-9][a-z0-9 -]{0,29} - changed$/);
    });
});

describe('what a brought-back model stands over', () => {
    it('is where the thing was, however it is turned', () => {
        const near = (a: { x: number; y: number; z: number }, b: number[]) => [a.x, a.y, a.z].forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-9, `${[a.x, a.y, a.z]} is not ${b}`));
        //  a model's front is +z: north (−z) at facing 0, east at 90
        near(stoodAs({ facing: 0 }, { x: 0, y: 0, z: 1 }), [0, 0, -1]);
        near(stoodAs({ facing: 90 }, { x: 0, y: 1, z: 1 }), [1, 1, 0]);
        near(stoodAs({ facing: 90, front: 90 }, { x: 0, y: 0, z: 1 }), [0, 0, 1]);
        near(stoodAs({ facing: 180, tilt: { forward: 90, side: 0 } }, { x: 0, y: 1, z: 0 }), [0, 0, 1]);
    });
});
