//  A model's parts read from its file (model_parts.ts), changed on the thing
//  it's drawn as (building_parts.ts), drawn so (web/model_parts.js), and kept
//  in its light copy (cutdown.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import type { EditReply } from '../src/building_ops.ts';
import { MaxChanged, type PartedModel, partsAsked, type PartsData } from '../src/building_parts.ts';
import { makeConfig } from '../src/config.ts';
import { cutDown } from '../src/cutdown.ts';
import { Drafts } from '../src/drafts.ts';
import { readParts } from '../src/model_parts.ts';
import { Registry } from '../src/registry.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
// @ts-ignore: only one of its functions has its type said
import { applyParts, boxOf, movePart, nodeOf, partPlace, turnedBy } from '../web/model_parts.js';
// @ts-expect-error: plain JS
import { BoxGeometry, Group, Mesh, Vector3 } from '../vendor/three/build/three.module.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Sha = 'a'.repeat(64);

type Node = { name?: string; mesh?: number; skin?: number; children?: number[] };
const glb = (nodes: Node[], roots: number[]): Buffer => {
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: roots }], nodes, meshes: [{ name: 'shape' }] }));
    const head = Buffer.alloc(20);
    head.writeUInt32LE(0x46546c67, 0);
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(20 + json.length, 8);
    head.writeUInt32LE(json.length, 12);
    head.write('JSON', 16);
    return Buffer.concat([head, json]);
};

describe("a model's parts", () => {
    it('are its nodes with something to show, in a tree, its wrappers left out', () => {
        const r = readParts(
            glb(
                [
                    { name: 'Sketchfab_model', children: [1] },
                    { name: 'root', children: [2, 5, 6] },
                    { name: 'Door_Frame', children: [3] },
                    { name: 'Object_4', mesh: 0, children: [4] },
                    { name: 'handle', mesh: 0 },
                    { name: 'handle', mesh: 0 },
                    { name: 'an empty' },
                ],
                [0]
            )
        );
        assert.deepEqual(r.parts, [{ n: 3, name: 'Door Frame' }, { n: 4, name: 'handle', under: 3 }, { n: 5, name: 'handle 2' }]);
        assert.equal(r.more, 0);
    });

    it('that the bones hold, or that hold such, are marked', () => {
        const r = readParts(glb([{ name: 'cat', children: [1] }, { name: 'fur', mesh: 0, skin: 0 }, { name: 'bowl', mesh: 0 }, { name: 'both', children: [4, 5] }, { name: 'tail', mesh: 0, skin: 0 }, { name: 'bell', mesh: 0 }], [0, 2, 3]));
        assert.deepEqual(r.parts.map(p => [p.name, !!p.held]), [['fur', true], ['bowl', false], ['both', true], ['tail', true], ['bell', false]]);
    });

    it('come of any file without harm', () => {
        assert.deepEqual(readParts(Buffer.from('no such thing')).parts, []);
        //  going round, a child that isn't there, and very deep
        assert.ok(readParts(glb([{ name: 'a', mesh: 0, children: [1] }, { name: 'b', mesh: 0, children: [0, 9] }], [0])).parts.length <= 2);
        const deep = Array.from({ length: 20_000 }, (_, i): Node => ({ name: `n${i}`, mesh: 0, ...(i < 19_999 ? { children: [i + 1] } : {}) }));
        const r = readParts(glb(deep, [0]));
        assert.deepEqual([r.parts.length, r.more], [300, 19_700]);
    });
});

function made(licence?: string) {
    const config = makeConfig({ space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [20, 20], owners: [Ana] }] } });
    const registry = new Registry(':memory:', config.registration);
    const now = Date.UTC(2026, 11, 28);
    const store = new WorldStore(registry.db, () => now);
    const world = new World(store.configFor(config));
    const rights = new BuildRights({ store, config, inAny: (p, sets) => sets.some(s => 'person' === s.kind && s.did === p.did), isAdmin: () => false });
    //  drawn as a model 2 units a side, whatever thing it is
    const model: PartedModel = { sha256: Sha, size: { x: 2, y: 2, z: 2 }, more: 0, materials: [{ m: 0, name: 'Wood', colour: '#ffffff', metal: 0, rough: 1, clear: 0 }, { m: 2, name: 'Wood Trim', colour: '#ffffff', metal: 1, rough: 1, clear: 0 }], parts: [{ n: 3, name: 'Door Frame', of: [0] }, { n: 4, name: 'handle', under: 3, of: [0, 2] }, { n: 7, name: 'cat', held: true }], ...(licence ? { licence } : {}) };
    const building = new Building({ config, store, rights, world, strings: Strings.fromDir(LocalesDir), now: () => now, drafts: new Drafts(registry.db, () => now), partsOf: () => model, nameOf: () => '@ana' });
    world.enter(Ana);
    const edit = (op: Record<string, unknown>): Promise<EditReply> => building.edit(Ana, op);
    const parts = () => (building.entities()[0]!.parts as PartsData | undefined)?.changed;
    return { building, model, edit, parts, thing: async () => (await edit({ op: 'make', kind: 'decoration', title: 'gate', at: { x: 1, z: 1 }, size: { x: 1, y: 1, z: 1 } })).ids![0]! };
}

describe("a thing's parts changed", () => {
    it('are kept with it, in the file’s units, each undone, and copied with it', async () => {
        const { building, edit, parts, thing } = made();
        const id = await thing();
        await edit({ op: 'facts', thing: id, size: { x: 1, y: 1, z: 1 } });
        const set = (p: unknown) => edit({ op: 'facts', thing: id, parts: p });
        const r = await set({ 4: { at: [0.1, 0, -0.2], turn: [0, 370, 0], size: 1.5 }, 7: { hide: true } });
        assert.equal(r.code, 'build.part.changed', r.said);
        assert.match(r.said, /handle: moved, turned, 1\.5 times its size; cat: hidden/);
        assert.deepEqual(parts(), { 4: { at: [0.2, 0, -0.4], turn: [0, 10, 0], size: 1.5 }, 7: { hide: true } });
        //  one more, the rest left
        await set({ 4: { size: null, gone: true } });
        assert.deepEqual(parts()![4], { at: [0.2, 0, -0.4], turn: [0, 10, 0], gone: true });
        await edit({ op: 'undo' });
        assert.equal(parts()![4]!.size, 1.5);
        const copy = await edit({ op: 'clone', thing: id });
        assert.deepEqual((building.entities().find(e => e.id.endsWith(copy.ids![0]!))!.parts as PartsData).changed, parts());
        await set({ 4: null });
        assert.deepEqual(parts(), { 7: { hide: true } });
        await set({ all: null });
        assert.equal(parts(), undefined);
    });

    it('go into a kit made of it', async () => {
        const { building, edit, parts, thing } = made();
        await edit({ op: 'facts', thing: await thing(), parts: { 3: { hide: true } } });
        const k = await edit({ op: 'kit', name: 'gate', thing: building.entities()[0]!.id.replace('built:', '') });
        assert.ok(k.ok, k.said);
        assert.ok((await edit({ op: 'make', kit: 'gate', at: { x: 4, z: 4 } })).ok);
        assert.deepEqual(building.entities().map(e => (e.parts as PartsData).changed), [parts(), parts()]);
    });

    it('are begun anew when it is drawn as another model', async () => {
        const { model, edit, parts, thing } = made();
        const id = await thing();
        await edit({ op: 'facts', thing: id, parts: { 3: { hide: true } } });
        model.sha256 = 'b'.repeat(64);
        await edit({ op: 'facts', thing: id, parts: { 4: { hide: true } } });
        assert.deepEqual(parts(), { 4: { hide: true } });
    });

    it('are refused where they may not be', async () => {
        const { edit, parts, thing } = made();
        const id = await thing();
        const code = async (p: unknown) => (await edit({ op: 'facts', thing: id, parts: p })).code;
        assert.equal(await code({ 5: { hide: true } }), 'build.part.unknown');
        assert.equal(await code({ 7: { size: 2 } }), 'build.part.held');
        assert.equal(await code({ 3: { size: 21 } }), 'build.part.size');
        assert.equal(await code({ 3: { at: [900, 0, 0] } }), 'build.part.far');
        for (const bad of [{}, [], 'x', { 3: {} }, { 3: { hide: 1 } }, { 3: { at: [1, 2] } }, { 3: { at: [1, 2, null] } }, { 3: { paint: true } }, { all: { hide: true } }, { __proto__x: null }]) {
            assert.equal(partsAsked(bad), null, JSON.stringify(bad));
            assert.equal((await edit({ op: 'facts', thing: id, parts: bad })).ok, false);
        }
        assert.equal(partsAsked(Object.fromEntries(Array.from({ length: MaxChanged + 1 }, (_, i) => [i, null]))), null);
        assert.equal(parts(), undefined);
        const nd = made('CC-BY-ND-4.0');
        assert.equal((await nd.edit({ op: 'facts', thing: await nd.thing(), parts: { 3: { hide: true } } })).code, 'build.part.licence');
    });

    it('are listed, and take typed words', async () => {
        const { building, edit, parts, thing } = made();
        const id = await thing();
        const p = (await edit({ op: 'parting', thing: id })).parting!;
        assert.deepEqual([p.parts.length, p.more], [3, 0]);
        assert.ok(p.per > 0);
        const say = (w: string) => building.say(Ana, w);
        assert.match(await say('/part gate'), /Door Frame, handle, cat/);
        assert.match(await say('/part gate door frame up 0.2'), /Door Frame: moved/);
        await say('/part gate door frame up 0.2');
        assert.ok(Math.abs(parts()![3]!.at![1] * p.per - 0.4) < 1e-4);
        await say('/part gate handle turn 30');
        await say('/part gate handle turn -40');
        assert.deepEqual(parts()![4]!.turn, [0, 350, 0]);
        assert.match(await say('/part gate handle remove'), /taken off/);
        assert.match(await say('/part gate handle show'), /put back/);
        assert.match(await say('/part gate knob hide'), /no part "knob/);
        assert.match(await say('/part gate handle dance'), /\/part THING lists/);
        assert.match(await say('/part gate as made'), /every part as made/);
        assert.equal(parts(), undefined);
    });
});

const near = (v: { x: number; y: number; z: number }, to: number[]) => [v.x, v.y, v.z].forEach((n, i) => assert.ok(Math.abs(n - to[i]!) < 1e-5, `${[v.x, v.y, v.z]} is not ${to}`));

describe('a model drawn with its parts changed', () => {
    //  a stand scaled and turned as makers' files are, an arm on it, a lamp on that
    const model = () => {
        const cube = (n: number, x: number, y: number) => {
            const m = new Mesh(new BoxGeometry(1, 1, 1));
            m.position.set(x, y, 0);
            m.userData.hubNode = n;
            return m;
        };
        const root = new Group();
        const wrap = new Group();
        wrap.rotation.y = Math.PI / 2;
        wrap.scale.setScalar(0.5);
        const [stand, arm, lamp] = [cube(1, 0, 0), cube(2, 0, 2), cube(3, 2, 0)];
        arm.add(lamp);
        stand.add(arm);
        wrap.add(stand);
        root.add(wrap);
        //  fitted to its thing
        root.scale.setScalar(3);
        root.position.set(5, 0, 5);
        return root;
    };
    const middle = (m: unknown, n: number) => boxOf(m, nodeOf(m, n)).getCenter(new Vector3());

    it('moves a part to its right, up and ahead, with what is on it', () => {
        const [was, m] = [model(), model()];
        applyParts(m, { 2: { at: [0.3, 0.2, 0.1] } });
        for (const n of [2, 3]) {
            const a = middle(was, n);
            near(middle(m, n), [a.x - 0.3, a.y + 0.2, a.z + 0.1]);
        }
        //  what it's on stays
        near(new Vector3().setFromMatrixPosition(nodeOf(m, 1).matrixWorld), new Vector3().setFromMatrixPosition(nodeOf(was, 1).matrixWorld).toArray());
    });

    it('turns and sizes one about its own middle, what is on it moved by both', () => {
        const [was, m] = [model(), model()];
        applyParts(m, { 3: { size: 2, turn: [0, 90, 0] } });
        near(middle(m, 3), middle(was, 3).toArray());
        near(boxOf(m, nodeOf(m, 3)).getSize(new Vector3()), [1, 1, 1]);
        //  turned right: what's ahead (+z) goes to its right (-x)
        const t = new Group();
        const pole = new Group();
        pole.userData.hubNode = 1;
        for (const z of [0, 2]) {
            const c = new Mesh(new BoxGeometry(1, 1, 1));
            c.position.z = z;
            c.userData.hubNode = 5 + z;
            pole.add(c);
        }
        t.add(pole);
        applyParts(t, { 1: { turn: [0, 90, 0] } });
        near(middle(t, 7), [-1, 0, 1]);
        near(middle(t, 5), [1, 0, 1]);
    });

    it('dragged about, is where it would be drawn in the end, whatever came first', () => {
        const [once, m] = [model(), model()];
        const changes = { 2: { at: [0.3, 0.2, 0.1], turn: [10, 40, -5] }, 3: { at: [0, 0.5, 0], turn: [0, 30, 0], size: 2 } };
        applyParts(once, changes);
        for (const at of [[1, 1, 1], [0.2, 0, 0]]) {
            movePart(m, nodeOf(m, 3), { at, size: 3 });
            movePart(m, nodeOf(m, 2), { at });
        }
        movePart(m, nodeOf(m, 3), changes[3]);
        movePart(m, nodeOf(m, 2), changes[2]);
        for (const n of [1, 2, 3]) {
            nodeOf(m, n).matrixWorld.elements.forEach((v: number, i: number) => assert.ok(Math.abs(v - nodeOf(once, n).matrixWorld.elements[i]) < 1e-6, `${n} ${i} ${v} ${nodeOf(once, n).matrixWorld.elements[i]}`));
        }
        //  its handles at its middle there, whatever it's on
        const p = partPlace(m, nodeOf(m, 3));
        assert.deepEqual(p.change, changes[3]);
        near(new Vector3(p.middle.x, p.middle.y + 0.5, p.middle.z).applyMatrix4(p.world), new Vector3().setFromMatrixPosition(nodeOf(m, 3).matrixWorld).toArray());
        //  and back as made
        movePart(m, nodeOf(m, 3), {});
        movePart(m, nodeOf(m, 2), {});
        const was = model();
        near(middle(m, 3), middle(was, 3).toArray());
    });

    it('turned more about one way, whichever ways it was turned before', () => {
        const [up, right] = [new Vector3(0, 1, 0), new Vector3(-1, 0, 0)];
        assert.deepEqual(turnedBy(undefined, up, -90), [0, 90, 0]);
        assert.deepEqual(turnedBy([0, 90, 0], up, 90), [0, 0, 0]);
        assert.deepEqual(turnedBy(turnedBy([20, 0, 30], right, 45), right, -45), [20, 0, 30]);
    });

    it('hides one and what is on it, leaving the rest', () => {
        const m = model();
        applyParts(m, { 2: { gone: true }, 9: { hide: true } });
        assert.deepEqual([nodeOf(m, 1).visible, nodeOf(m, 2).visible], [true, false]);
    });
});

describe('a light copy with its parts kept', () => {
    it('has each node in its place, where the usual one merges them', async () => {
        const doc = new Document();
        const buffer = doc.createBuffer();
        const scene = doc.createScene();
        const top = doc.createNode('top');
        scene.addChild(top);
        //  forty fine sheets, each a plain colour
        const side = 24;
        for (let k = 0; k < 40; k++) {
            const at: number[] = [];
            const index: number[] = [];
            for (let i = 0; i <= side; i++) {
                for (let j = 0; j <= side; j++) {
                    at.push(i / side, Math.sin(i / 4) * 0.05, j / side);
                    if (i < side && j < side) {
                        const a = i * (side + 1) + j;
                        index.push(a, a + 1, a + side + 1, a + 1, a + side + 2, a + side + 1);
                    }
                }
            }
            const prim = doc
                .createPrimitive()
                .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(at)).setBuffer(buffer))
                .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(index)).setBuffer(buffer))
                .setMaterial(doc.createMaterial(`m${k}`).setBaseColorFactor([k / 40, 0.5, 0.5, 1]));
            top.addChild(doc.createNode(`sheet ${k}`).setMesh(doc.createMesh().addPrimitive(prim)).setTranslation([k, 0, 0]));
        }
        const body = Buffer.from(await new NodeIO().writeBinary(doc));
        const target = { triangles: 5000, textureSide: 512, drawCalls: 256 };
        const was = readParts(body).parts;
        assert.equal(was.length, 40);
        const kept = await cutDown(body, { ...target, keepParts: true });
        const merged = await cutDown(body, target);
        assert.ok('glb' in kept && 'glb' in merged);
        assert.deepEqual(readParts(Buffer.from(kept.glb)).parts, was);
        assert.ok(kept.figures.trianglesAfter <= 5000);
        assert.ok(merged.figures.drawCallsAfter < 40);
    });
});
