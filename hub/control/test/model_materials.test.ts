//  A model's materials read (model_parts.ts), changed on a thing
//  (building_materials.ts), drawn so (web/model_materials.js), and kept in its
//  light copy (cutdown.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import { materialsAsked, materialTyped, materialWith, Ready } from '../src/building_materials.ts';
import type { EditReply } from '../src/building_ops.ts';
import type { PartedModel, PartsData } from '../src/building_parts.ts';
import { makeConfig } from '../src/config.ts';
import { cutDown } from '../src/cutdown.ts';
import { Drafts } from '../src/drafts.ts';
import { checkGlb, FullBudget } from '../src/gltf.ts';
import { readParts } from '../src/model_parts.ts';
import { Registry } from '../src/registry.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
// @ts-expect-error: plain JS
import { applyMaterials, changedMaterial, coatOn } from '../web/model_materials.js';
// @ts-expect-error: plain JS
import { plainMetal } from '../web/model_load.js';
// @ts-expect-error: plain JS
import { BufferGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Texture } from '../vendor/three/build/three.module.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

//  forty fine sheets, each a plain colour, and a material nothing uses first
async function sheets(): Promise<Buffer> {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const top = doc.createNode('top');
    doc.createScene().addChild(top);
    doc.createMaterial('unused');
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
        const material = doc.createMaterial(`m${k}`).setBaseColorFactor([k / 40, 0.5, 0.5, 1]).setMetallicFactor(0.25).setRoughnessFactor(0.5);
        if (1 === k) {
            material.setEmissiveFactor([1, 0, 0]);
        }
        const prim = doc
            .createPrimitive()
            .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(at)).setBuffer(buffer))
            .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(index)).setBuffer(buffer))
            .setMaterial(material);
        top.addChild(doc.createNode(`sheet ${k}`).setMesh(doc.createMesh().addPrimitive(prim)).setTranslation([k, 0, 0]));
    }
    return Buffer.from(await new NodeIO().writeBinary(doc));
}

describe("a model's materials", () => {
    it('are those its parts are made of, by their places, and stay so in its light copy, checked as it is served', async () => {
        const body = await sheets();
        const was = readParts(body);
        assert.equal(was.materials.length, 40);
        assert.deepEqual(was.materials[1], { m: 2, name: 'm1', colour: '#2cbcbc', metal: 0.25, rough: 0.5, clear: 0, glow: '#ff0000', bright: 1 });
        assert.deepEqual(was.parts[1]!.of, [2]);
        const cut = await cutDown(body, { triangles: 5000, textureSide: 512, drawCalls: 256, keepParts: true });
        assert.ok('glb' in cut);
        const kept = readParts(checkGlb(Buffer.from(cut.glb), { ...FullBudget }).cleaned);
        assert.deepEqual([kept.parts, kept.materials], [was.parts, was.materials]);
    });
});

function made() {
    const config = makeConfig({ space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [20, 20], owners: [Ana] }] } });
    const registry = new Registry(':memory:', config.registration);
    const now = Date.UTC(2026, 11, 28);
    const store = new WorldStore(registry.db, () => now);
    const world = new World(store.configFor(config));
    const rights = new BuildRights({ store, config, inAny: (p, sets) => sets.some(s => 'person' === s.kind && s.did === p.did), isAdmin: () => false });
    const wood = { colour: '#ffffff', metal: 0, rough: 1, clear: 0 };
    const model: PartedModel = { sha256: 'a'.repeat(64), size: { x: 1, y: 1, z: 1 }, more: 0, materials: [{ m: 0, name: 'Wood', ...wood }, { m: 2, name: 'Wood Trim', ...wood }], parts: [{ n: 3, name: 'frame', of: [0] }, { n: 4, name: 'handle', of: [0, 2] }, { n: 5, name: 'bare' }] };
    const shaped = { plain: false };
    const building = new Building({ config, store, rights, world, strings: Strings.fromDir(LocalesDir), now: () => now, drafts: new Drafts(registry.db, () => now), partsOf: () => (shaped.plain ? null : model), nameOf: () => '@ana' });
    world.enter(Ana);
    const edit = (op: Record<string, unknown>): Promise<EditReply> => building.edit(Ana, op);
    const kept = () => building.entities()[0]!.parts as PartsData | undefined;
    return { building, model, shaped, edit, kept, thing: async () => (await edit({ op: 'make', kind: 'decoration', title: 'gate', at: { x: 1, z: 1 } })).ids![0]! };
}

describe('a paint gun on a model (1.71)', () => {
    it('paints the part clicked or all of it, over what its builders set, and comes off', async () => {
        const { building, model, edit, kept, thing } = made();
        const id = await thing();
        await edit({ op: 'facts', thing: id, materials: { 0: { colour: 'red', rough: 0.3 } } });
        const built = kept();
        const gun = (await edit({ op: 'make', kind: 'tool', tool: 'paint', title: 'gun', at: { x: 0, z: 1.5 } })).ids![0]!;
        const e = () => building.entities().find(x => `built:${id}` === x.id)!;
        const use = async (m: object) => (await edit({ op: 'use', thing: id, ...m })).code;
        await edit({ op: 'take', thing: gun });
        assert.equal(building.loose.heldBy(Ana)?.id, gun);
        //  as built, no one paints it: a builder is told how it might be
        assert.equal(await use({ colour: '#0000ff', material: 2 }), 'tool.mayNot.colour.builder');
        assert.equal(await use({ remove: true }), 'tool.mayNot.colour.builder');
        await edit({ op: 'facts', thing: id, changes: { colour: 'any' } });
        assert.equal(await use({ remove: true }), 'tool.unpainted');
        //  a part, then another, solid: the thing's own colour isn't changed
        assert.equal(await use({ colour: '#0000ff', material: 2 }), 'tool.painted.part');
        assert.equal(await use({ colour: '#00ff00', material: 0, how: 'plain' }), 'tool.painted.part');
        const on = { 0: { colour: '#00ff00', how: 'plain' }, 2: { colour: '#0000ff', how: 'paint' } };
        assert.deepEqual([e().play, kept()], [{ paint: { of: model.sha256, on } }, built]);
        //  a material it hasn't, or none said: all of it
        for (const m of [{}, { material: 1 }]) {
            assert.equal(await use({ colour: '#ff0000', ...m }), 'tool.painted');
            assert.deepEqual(e().play, { colour: '#ff0000', paint: { of: model.sha256, on: { all: { colour: '#ff0000', how: 'paint' } } } });
        }
        assert.equal(await use({ colour: '#ff0000', how: 'spray' }), 'tool.usage.paint');
        assert.equal(await use({ remove: true }), 'tool.cleaned');
        assert.deepEqual([e().play, kept()], [undefined, built]);
        //  typed
        await building.edit(Ana, { op: 'use', thing: id, colour: '#0000ff', material: 2 });
        assert.match(await building.say(Ana, '/paint gate off'), /as it was/);
        //  its builders' own change of it is over the paint's
        await use({ colour: '#0000ff', material: 2 });
        await edit({ op: 'facts', thing: id, solid: true });
        assert.ok(e().play?.paint, 'another change leaves it');
        await edit({ op: 'facts', thing: id, materials: { 2: { metal: 1 } } });
        assert.equal(e().play, undefined);
        //  another model since: none of it is kept from the last
        await use({ colour: '#0000ff', material: 2 });
        model.sha256 = 'b'.repeat(64);
        await use({ colour: '#00ff00', material: 0 });
        assert.deepEqual(e().play!.paint, { of: model.sha256, on: { 0: { colour: '#00ff00', how: 'paint' } } });
    });

    it('takes a finish with the colour, on a plain shape too (1.72)', async () => {
        const { building, model, edit, thing, shaped } = made();
        const id = await thing();
        await edit({ op: 'facts', thing: id, changes: { colour: 'any' } });
        const gun = (await edit({ op: 'make', kind: 'tool', tool: 'paint', title: 'gun', at: { x: 0, z: 1.5 } })).ids![0]!;
        const play = () => building.entities().find(x => `built:${id}` === x.id)!.play;
        const use = async (m: object) => (await edit({ op: 'use', thing: id, colour: '#0000ff', ...m })).code;
        await edit({ op: 'take', thing: gun });
        //  (never quite clear)
        assert.equal(await use({ material: 2, finish: { metal: 1, rough: 0.123, clear: 1, bright: 0 } }), 'tool.painted.part');
        assert.deepEqual(play()!.paint, { of: model.sha256, on: { 2: { colour: '#0000ff', how: 'paint', metal: 1, rough: 0.12, clear: 0.9, bright: 0 } } });
        //  painted again without one: its own
        await use({ material: 2 });
        assert.deepEqual(play()!.paint!.on, { 2: { colour: '#0000ff', how: 'paint' } });
        const before = play();
        for (const bad of [{}, [], 'chrome', { metal: 2 }, { rough: -1 }, { glow: 1 }, { bright: 'very' }]) {
            await use({ finish: bad });
            assert.deepEqual(play(), before, JSON.stringify(bad));
        }
        //  drawn as a plain shape: kept with no model's name, and only where said
        shaped.plain = true;
        await use({ finish: { metal: 1 } });
        assert.deepEqual(play(), { colour: '#0000ff', paint: { of: '', on: { all: { colour: '#0000ff', how: 'paint', metal: 1 } } } });
        await use({});
        assert.deepEqual(play(), { colour: '#0000ff' });
    });

    it("lays the library's textures on, eight different ones in a place (1.73)", async () => {
        const { building, model, edit, thing } = made();
        const id = await thing();
        await edit({ op: 'facts', thing: id, changes: { colour: 'any' } });
        const gun = (await edit({ op: 'make', kind: 'tool', tool: 'paint', title: 'gun', at: { x: 0, z: 1.5 } })).ids![0]!;
        await edit({ op: 'take', thing: gun });
        const play = () => building.entities().find(x => `built:${id}` === x.id)!.play;
        const use = async (m: object) => (await edit({ op: 'use', thing: id, ...m })).code;
        assert.equal(await use({ texture: { name: 'wood' } }), 'tool.texture.none');
        const variants = Array.from({ length: 10 }, (_, i) => ({ n: i + 1, words: `oak ${i + 1}`, url: '/assets/x', colour: '#9b7b5d', metres: 2 }));
        building.deps.libraryList = () => [
            { name: 'wood', about: 'wood', suits: ['floor'], kind: 'picture', default: 1, variants },
            { name: 'a view', about: 'through a gate', suits: ['wall'], kind: 'picture', default: 1, variants: [{ n: 1, words: 'a street' }] },
        ];
        building.deps.library = (name, n = 1, kind) => ('wood' === name && 'picture' === kind && variants[n - 1] ? { name, n, words: `oak ${n}`, suits: ['floor'], colour: '#9b7b5d' } : null);
        assert.deepEqual((await edit({ op: 'library', suits: 'paint' })).library!.map(l => l.name), ['wood'], 'only what repeats');
        //  in its own colours; or tinted, on a part, and another size
        assert.equal(await use({ texture: { name: 'Wood', n: 2 } }), 'tool.covered');
        assert.deepEqual(play(), { colour: '#9b7b5d', paint: { of: model.sha256, on: { all: { colour: '#9b7b5d', how: 'plain', texture: { name: 'wood', n: 2 } } } } });
        assert.equal(await use({ texture: { name: 'wood', n: 1, scale: 2 }, colour: 'blue', material: 2 }), 'tool.covered.part');
        assert.deepEqual(play()!.paint!.on[2], { colour: '#3b7dd8', how: 'plain', texture: { name: 'wood', n: 1, scale: 2 }, tint: true });
        assert.equal(await use({ texture: { name: 'fur' } }), 'tool.texture.unknown');
        const before = play();
        for (const bad of [{}, 'wood', { name: '' }, { name: 'wood', n: 0 }, { name: 'wood', scale: 9 }, { name: 'wood', url: 'https://example.com' }]) {
            await use({ texture: bad });
            assert.deepEqual(play(), before, JSON.stringify(bad));
        }
        //  (drawn too simply to show it, its finish is still known)
        assert.deepEqual(changedMaterial(new MeshBasicMaterial(), { metal: 1, rough: 0.2 }).userData.finish, { metal: 1, rough: 0.2 });
        //  a model's own (1.74), where it's been taken
        const of = 'a'.repeat(64);
        assert.equal(await use({ texture: { of, m: 3 } }), 'tool.texture.gone');
        building.deps.takenTexture = (o, m, p) => (of === o && 3 === m && (!p || 9 === p[2]) ? { from: 'sofa', colour: '#332211' } : null);
        assert.match((await edit({ op: 'use', thing: id, texture: { of, m: 3, size: 0.5, scale: 2 } })).said, /covered in the sofa's texture/);
        assert.deepEqual(play()!.paint!.on, { all: { colour: '#332211', how: 'plain', texture: { of, m: 3, size: 0.5, scale: 2 } } });
        assert.equal(await use({ texture: { of, m: 3, patch: [1, 2, 9] } }), 'tool.covered');
        assert.deepEqual((play()!.paint!.on.all!.texture as { patch: number[] }).patch, [1, 2, 9]);
        for (const bad of [{ of, m: 3, patch: [1, 2] }, { of, m: 3, patch: [1, 2, 300] }, { of }, { of: 'x', m: 1 }, { of, m: -1 }, { of, m: 3, name: 'wood' }, { of, m: 3, size: 0 }, { name: 'wood', m: 3 }]) {
            await use({ texture: bad });
            assert.equal((play()!.paint!.on.all!.texture as { m: number }).m, 3, JSON.stringify(bad));
        }
        //  typed
        assert.match(await building.say(Ana, '/paint gate with wood 3'), /covered in oak 3/);
        assert.match(await building.say(Ana, '/paint gate red'), /is red now/);
        //  a ninth, on something else, once eight are on others
        for (let i = 0; i < 8; i++) {
            const { ids } = await edit({ op: 'make', kind: 'decoration', title: `box ${i}`, at: { x: i - 4, z: -2 } });
            await edit({ op: 'facts', thing: ids![0], changes: { colour: 'any' } });
            assert.equal(await use({ thing: ids![0], texture: { name: 'wood', n: i + 1 } }), 'tool.covered');
        }
        assert.equal(await use({ texture: { name: 'wood', n: 9 } }), 'tool.texture.many');
        assert.equal(await use({ texture: { name: 'wood', n: 8 } }), 'tool.covered', 'one there already may');
    });

    it('draws a finish: glowing in the paint, and a picture cut out kept so', () => {
        const bare = new MeshStandardMaterial({ roughness: 1, emissiveMap: new Texture(), alphaTest: 0.5 });
        const neon = changedMaterial(bare, coatOn(bare, { colour: '#ff00ff', how: 'plain', metal: 1, rough: 0.1, clear: 0, bright: 2 }));
        assert.deepEqual([neon.emissive.getHexString(), neon.emissiveIntensity, neon.emissiveMap, neon.metalness, neon.roughness, neon.alphaTest], ['ff00ff', 2, null, 1, 0.1, 0.5]);
        const glass = changedMaterial(bare, coatOn(bare, { colour: '#ffffff', how: 'plain', clear: 0.75, bright: 0 }));
        assert.deepEqual([glass.opacity, glass.transparent, glass.emissiveIntensity], [0.25, true, 0]);
        //  and solid paint over glass is solid
        assert.equal(changedMaterial(glass, coatOn(glass, { colour: '#ffffff', how: 'plain', clear: 0 })).opacity, 1);
    });

    it('is drawn over a part changed by its builders, whose other changes stay', () => {
        const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ map: new Texture(), roughness: 1 }));
        mesh.material.userData.hubMaterial = 0;
        const other = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ map: new Texture() }));
        other.material.userData.hubMaterial = 1;
        const model = new Group().add(mesh, other);
        const was = other.material;
        applyMaterials(model, { 0: { colour: '#ff0000', rough: 0.25 } }, null, { 0: { colour: '#0000ff', how: 'plain' } });
        assert.deepEqual([mesh.material.color.getHexString(), mesh.material.roughness, mesh.material.map, other.material === was], ['0000ff', 0.25, null, true]);
        applyMaterials(model, null, null, { all: { colour: '#00ff00', how: 'paint' } });
        assert.deepEqual([other.material.userData.painted, !!other.material.map], ['#00ff00', true], 'its pattern kept');
    });
});

describe("a thing's materials changed", () => {
    it('everywhere or on one part, each undone, back as made', async () => {
        const { edit, kept, thing } = made();
        const id = await thing();
        const r = await edit({ op: 'facts', thing: id, materials: { 0: { colour: 'red', rough: 0.333 } } });
        assert.equal(r.code, 'build.part.changed', r.said);
        assert.match(r.said, /Wood: colour red, roughness 0\.333/);
        const red = kept()!.materials![0]!;
        assert.match(red.colour!, /^#/);
        assert.equal(red.rough, 0.33);
        //  on the handle alone, begun as it is everywhere
        await edit({ op: 'facts', thing: id, parts: { 4: { materials: { 0: { metal: 1 } } } } });
        assert.deepEqual(kept()!.changed[4]!.materials, { 0: { ...red, metal: 1 } });
        //  a ready one takes the place of all of it
        await edit({ op: 'facts', thing: id, parts: { 4: { materials: { 0: { ready: 'Chrome' } } } } });
        assert.deepEqual(kept()!.changed[4]!.materials, { 0: Ready.chrome });
        await edit({ op: 'undo' });
        assert.equal(kept()!.changed[4]!.materials![0]!.metal, 1);
        await edit({ op: 'facts', thing: id, parts: { 4: { materials: null } } });
        assert.deepEqual(kept()!.changed, {});
        await edit({ op: 'facts', thing: id, materials: { 0: { colour: null, rough: null } } });
        assert.equal(kept(), undefined);
        //  parts put back leave materials, and the other way about
        await edit({ op: 'facts', thing: id, parts: { 3: { hide: true } }, materials: { 2: { ready: 'glass' } } });
        await edit({ op: 'facts', thing: id, parts: { all: null } });
        assert.deepEqual([kept()!.changed, kept()!.materials], [{}, { 2: Ready.glass }]);
        await edit({ op: 'facts', thing: id, materials: { all: null } });
        assert.equal(kept(), undefined);
    });

    it('are refused where they may not be', async () => {
        const { model, edit, kept, thing } = made();
        const id = await thing();
        const code = async (f: Record<string, unknown>) => (await edit({ op: 'facts', thing: id, ...f })).code;
        assert.equal(await code({ materials: { 1: { metal: 1 } } }), 'build.material.unknown');
        assert.equal(await code({ parts: { 3: { materials: { 2: { metal: 1 } } } } }), 'build.material.unknown');
        assert.equal(await code({ parts: { 5: { materials: { 0: { metal: 1 } } } } }), 'build.material.unknown');
        assert.equal(await code({ materials: { 0: { colour: 'plaid' } } }), 'build.material.word');
        assert.equal(await code({ materials: { 0: { ready: 'constructor' } } }), 'build.material.word');
        for (const bad of [{}, [], 'x', { 0: {} }, { 0: { metal: 2 } }, { 0: { metal: '1' } }, { 0: { bright: 6 } }, { 0: { how: 'spray' } }, { 0: { map: 'x' } }, { all: { metal: 1 } }, { x: null }]) {
            assert.equal(materialsAsked(bad), null, JSON.stringify(bad));
            assert.equal((await edit({ op: 'facts', thing: id, materials: bad })).ok, false);
        }
        assert.equal(materialsAsked({ all: null }, false), null);
        assert.equal(kept(), undefined);
        model.licence = 'CC-BY-ND-4.0';
        assert.equal(await code({ materials: { 0: { metal: 1 } } }), 'build.part.licence');
    });

    it('take typed words', async () => {
        const { building, edit, kept, thing } = made();
        const id = await thing();
        const say = (w: string) => building.say(Ana, w);
        const p = (await edit({ op: 'parting', thing: id })).parting!;
        assert.deepEqual([p.materials.length, p.ready[0]], [2, 'chrome']);
        assert.match(await say('/material gate'), /Wood, Wood Trim.*chrome, gold/);
        assert.match(await say('/material gate wood trim glow teal 3'), /Wood Trim: glow teal, brightness 3/);
        assert.equal(kept()!.materials![2]!.bright, 3);
        await say('/part gate handle neon');
        assert.deepEqual(kept()!.changed[4]!.materials, { 0: Ready.neon, 2: Ready.neon });
        assert.match(await say('/material gate wood dance'), /\/material THING lists/);
        assert.match(await say('/material gate stone chrome'), /no material "stone/);
        assert.match(await say('/material gate as made'), /every material as made/);
        assert.equal(kept()!.materials, undefined);
        assert.deepEqual([materialTyped('glow off'), materialTyped('Color as made'), materialTyped('rough .2'), materialTyped('up 2')], [{ bright: 0 }, { colour: null }, { rough: 0.2 }, undefined]);
        assert.equal(materialWith({ metal: 1 }, { metal: null }), null);
    });
});

describe('a model drawn with its materials changed', () => {
    const standard = (at: number, more = {}) => {
        const m = new MeshStandardMaterial({ color: '#808080', roughness: 1, map: new Texture(), metalnessMap: new Texture(), ...more });
        m.userData.hubMaterial = at;
        return m;
    };

    it('on copies, a part’s own in place of the whole’s, the rest left', () => {
        const [a, b] = [standard(0), standard(1)];
        const model = new Group();
        const part = (n: number, m: unknown) => Object.assign(new Mesh(new BufferGeometry(), m), { userData: { hubNode: n } });
        const [x, y, z] = [part(1, a), part(2, a), part(3, b)];
        //  one of two materials: a mesh each, under its node
        const both = new Group();
        both.userData.hubNode = 4;
        const inner = new Mesh(new BufferGeometry(), a);
        both.add(inner);
        model.add(x, y, z, both);
        assert.equal(applyMaterials(model, { 0: { colour: '#ff0000', metal: 1 } }, { 2: { materials: { 0: { clear: 0.75 } } }, 4: { materials: { 0: { rough: 0.2 } } } }), 3);
        assert.deepEqual([x.material.color.getHexString(), x.material.metalness, x.material.metalnessMap, !!x.material.map], ['ff0000', 1, null, true]);
        assert.deepEqual([y.material.color.getHexString(), y.material.opacity, y.material.transparent, y.material.depthWrite], ['808080', 0.25, true, false]);
        assert.equal(inner.material.roughness, 0.2);
        assert.equal(z.material, b);
        assert.deepEqual([a.color.getHexString(), a.opacity, !!a.metalnessMap], ['808080', 1, true]);
        assert.deepEqual([x, y, z, inner].map(o => !!o.userData.ownMaterial), [true, true, false, true]);
    });

    it('of every kind a file may have, and metal at Low as the rest of its metal', () => {
        const all = { colour: '#00ff00', how: 'paint', metal: 1, rough: 0, clear: 0.5, glow: '#0000ff', bright: 2 };
        const basic = changedMaterial(new MeshBasicMaterial(), { ...all, how: 'plain' });
        assert.deepEqual([basic.color.getHexString(), basic.opacity], ['00ff00', 0.5]);
        const glass = changedMaterial(new MeshPhysicalMaterial({ transmission: 1 }), all);
        assert.deepEqual([glass.transmission, glass.emissive.getHexString(), glass.emissiveIntensity], [0, '0000ff', 2]);
        const plain = changedMaterial(standard(0, { vertexColors: true }), { how: 'plain' });
        assert.deepEqual([plain.map, plain.vertexColors], [null, false]);
        //  one the view had already drawn as paint is metal again, then painted
        const model = new Group();
        const mesh = new Mesh(new BufferGeometry(), standard(0, { metalness: 0.5 }));
        model.add(mesh);
        plainMetal(model, true);
        applyMaterials(model, { 0: { rough: 0.1 } }, null);
        assert.equal(mesh.material.metalness, 0.5);
        plainMetal(model, true);
        assert.deepEqual([mesh.material.metalness, mesh.material.userData.metal], [0, 0.5]);
    });
});
