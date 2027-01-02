//  A model's texture taken out of its file (texture_cut.ts), kept
//  (texture_cuts.ts), and laid on something else (web/space_textures.js).
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { PNG } from 'pngjs';
import { decode } from '../src/cutdown.ts';
import { HubLooks, type LookLimits, WorldLooks } from '../src/looks.ts';
import { patched, takeTexture } from '../src/texture_cut.ts';
import { TextureCuts } from '../src/texture_cuts.ts';
// @ts-expect-error: plain JS
import { sideFor, Textures } from '../web/space_textures.js';

const dir = mkdtempSync(join(tmpdir(), 'textures-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const picture = (side: number, at: (x: number, y: number) => number[]): Uint8Array => {
    const png = new PNG({ width: side, height: side });
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
            png.data.set([...at(x, y), 255], (y * side + x) * 4);
        }
    }
    return new Uint8Array(PNG.sync.write(png));
};

//  Three floors 4 by 4, side by side: brick laid over 8 times, a sheet laid
//  once, and one plain; its top node twice the size
async function floors(): Promise<Buffer> {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const top = doc.createNode('top').setScale([2, 2, 2]);
    doc.createScene().addChild(top);
    const wave = (x: number) => 128 + Math.round(60 * Math.sin((x / 1024) * Math.PI * 2 * 8));
    const brick = doc.createTexture('brick').setMimeType('image/png').setImage(picture(1024, (x, y) => [wave(x), wave(y), 90]));
    const bumps = doc.createTexture('bumps').setMimeType('image/png').setImage(picture(64, () => [128, 128, 255]));
    const rough = doc.createTexture('rough').setMimeType('image/png').setImage(picture(64, () => [0, 128, 255]));
    const sheet = doc.createTexture('sheet').setMimeType('image/png').setImage(picture(512, x => (x < 256 ? [255, 0, 0] : [0, 0, 255])));
    const materials = [
        doc.createMaterial('plain'),
        doc.createMaterial('brick').setBaseColorTexture(brick).setBaseColorFactor([1, 1, 0, 1]).setNormalTexture(bumps).setMetallicRoughnessTexture(rough).setMetallicFactor(0.5),
        doc.createMaterial('sheet').setBaseColorTexture(sheet),
    ];
    for (const m of materials) {
        m.getBaseColorTextureInfo()?.setWrapS(10497).setWrapT(10497);
    }
    materials.forEach((material, k) => {
        const n = 1 === k ? 8 : 1;
        const a = (type: 'VEC3' | 'VEC2', v: number[]) => doc.createAccessor().setType(type).setArray(new Float32Array(v)).setBuffer(buffer);
        const prim = doc
            .createPrimitive()
            .setAttribute('POSITION', a('VEC3', [0, 0, 0, 2, 0, 0, 0, 0, 2, 2, 0, 2]))
            .setAttribute('TEXCOORD_0', a('VEC2', [0, 0, n, 0, 0, n, n, n]))
            .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 2, 1, 1, 2, 3])).setBuffer(buffer))
            .setMaterial(material);
        top.addChild(doc.createNode(`floor ${k}`).setMesh(doc.createMesh().addPrimitive(prim)).setTranslation([k * 2, 0, 0]));
    });
    return Buffer.from(await new NodeIO().writeBinary(doc));
}

describe("a model's texture", () => {
    it('is found at a point, with how large it lies, its factors in its pictures', async () => {
        const body = await floors();
        const got = await takeTexture(body, { at: [6, 0.02, 2], way: [0, 1, 0] });
        assert.ok('pictures' in got);
        assert.equal(got.m, 1);
        assert.deepEqual(got.metres.map(v => Math.round(v * 1000) / 1000), [0.5, 0.5], '4 metres, 8 copies');
        assert.deepEqual(got.pictures.map(p => `${p.of} ${p.side}`), ['colour 512', 'colour 1024', 'bumps 512', 'rough 512']);
        const p = decode(got.pictures[0]!.body, 'image/jpeg');
        assert.equal(p.width, 512);
        assert.ok(p.rgba[2]! < 8, 'its blue is off, as its factor says');
        assert.deepEqual(got.finish, { metal: 0.5, rough: 0.5 });
        assert.match(got.colour, /^#[0-9a-f]{4}00$/);
        assert.deepEqual(await takeTexture(body, { m: 1 }, ['1']), { had: '1' });
    });
    it('is refused where there is none, or a sheet that does not repeat', async () => {
        const body = await floors();
        assert.deepEqual(await takeTexture(body, { at: [1, 0, 1] }), { no: 'plain', m: 0 });
        assert.deepEqual(await takeTexture(body, { m: 2 }), { no: 'sheet', m: 2 }, 'with no point to take a patch at');
        assert.deepEqual(await takeTexture(body, { m: 9 }), { no: 'nothing' });
    });
});

describe("a patch of a sheet that doesn't repeat", () => {
    it('is the largest square there, no wider than half a metre as it is seen', async () => {
        const body = await floors();
        //  the sheet is 4 by 4 units, 256 steps a side: at a metre a unit, 32 steps
        const got = await takeTexture(body, { at: [9, 0, 1] });
        assert.ok('pictures' in got, JSON.stringify(got));
        assert.deepEqual([got.m, got.patch], [2, [48, 48, 32]]);
        assert.deepEqual(got.metres.map(v => Math.round(v * 1000) / 1000), [0.375, 0.375]);
        assert.equal(got.colour, '#ff0000', 'its red half');
        //  seen an eighth the size: all of it
        const all = await takeTexture(body, { at: [9, 0, 1], size: 0.125 });
        assert.deepEqual('patch' in all && all.patch, [0, 0, 256]);
        assert.deepEqual(await takeTexture(body, { at: [9, 0, 1] }, ['2:48,48,32'], [2]), { had: '2:48,48,32' });
        //  a giant's: as many dots as make a picture
        const coarse = await takeTexture(body, { at: [9, 0, 1], size: 1000 });
        assert.equal('patch' in coarse && coarse.patch![2], 32);
    });
    it('goes on from its far edge to its near one', () => {
        const side = 64;
        const rgba = new Uint8Array(side * side * 4);
        for (let i = 0; i < side * side; i++) {
            rgba.set([2 * (i % side), 100, 0, 255], i * 4);
        }
        const p = patched({ width: side, height: side, rgba }, [0, 0, side], side, side);
        assert.deepEqual([p.width, p.height], [48, 48]);
        assert.ok(Math.abs(p.rgba[0]! - p.rgba[47 * 4]!) < 8, `${p.rgba[0]} and ${p.rgba[47 * 4]}`);
        assert.equal(p.rgba[1], 100);
    });
});

describe('the textures kept', () => {
    const limits = (): LookLimits => ({ model: 32e6, picture: 8e6, sound: 8e6 });
    it('are taken once, in a worker, served with credit, and only of what may be copied', async () => {
        const hub = new HubLooks(join(dir, 'looks'), limits);
        const body = await floors();
        const credit = { text: 'Floors by Ann', licence: 'CC-BY-4.0', url: 'https://example.org/' };
        const v = hub.addVariant('floors', body, { words: 'floors', suits: ['decoration'], credit, by: 'hubctl', reviewed: true });
        const lines: string[] = [];
        const textures = new TextureCuts({ log: l => lines.push(l) }, join(dir, 'kept'));
        const blocked = new Set<string>();
        const world = new WorldLooks({ hub, files: null, slotsOf: () => ({}), maxBytes: limits, textures, blocked: s => blocked.has(s) }, join(dir, 'board'));
        assert.equal(world.texture(v.sha256, 1), null, 'not before it is asked for');
        const [one, two] = await Promise.all([world.askTexture('did:plc:a', v.sha256, { at: [6, 0, 2] }), world.askTexture('did:plc:b', v.sha256, { m: 1 })]);
        assert.ok('texture' in one && 'texture' in two, JSON.stringify(one));
        assert.equal(one.m, 1);
        assert.equal(lines.filter(l => /took material 1/.test(l)).length, 1, lines.join('\n'));
        assert.equal(one.texture.from, 'floors');
        assert.match(one.texture.credit.text, /^Floors by Ann; a texture/);
        const url = one.texture.pictures.colour!['512']!;
        assert.equal(world.file(url.slice('/assets/'.length))?.type, 'image/jpeg');
        assert.deepEqual(await world.askTexture('did:plc:a', v.sha256, { m: 2 }), { no: 'sheet' });
        //  a patch of it, and the same again, not taken twice
        const patch = await world.askTexture('did:plc:a', v.sha256, { m: 2, at: [9, 0, 1] });
        assert.deepEqual(await world.askTexture('did:plc:a', v.sha256, { at: [9, 0, 1] }), patch);
        assert.ok('texture' in patch && patch.patch);
        assert.match(world.texture(v.sha256, 2, patch.patch)!.credit.text, /made to repeat/);
        assert.equal(lines.filter(l => /a patch/.test(l)).length, 1);
        assert.deepEqual(await world.askTexture('did:plc:a', 'f'.repeat(64), { m: 1 }), { no: 'notYours' });
        //  kept over a restart
        assert.ok(new TextureCuts({}, join(dir, 'kept')).get(v.sha256, 1));
        //  a file blocked takes its textures with it
        blocked.add(v.sha256);
        assert.equal(world.texture(v.sha256, 1), null);
        assert.equal(world.file(url.slice('/assets/'.length)), null);
        blocked.clear();
        textures.prune(() => false);
        assert.deepEqual(readdirSync(join(dir, 'kept')), ['index.json']);
    });
    it("are not of others' uploads, nor of what may not be passed on", async () => {
        const hub = new HubLooks(join(dir, 'looks2'), limits);
        const body = await floors();
        const textures = new TextureCuts({ take: async () => ({ no: 'sheet' as const, m: 0 }) }, join(dir, 'kept2'));
        const world = new WorldLooks({ hub, files: null, slotsOf: () => ({}), maxBytes: limits, textures }, join(dir, 'board2'));
        const own = hub.addVariant('mine', body, { words: 'mine', suits: ['decoration'], credit: { text: 'me', licence: 'CC0-1.0' }, by: 'did:plc:a', reviewed: true });
        assert.deepEqual(await world.askTexture('did:plc:b', own.sha256, { m: 0 }), { no: 'notYours' });
        assert.deepEqual(await world.askTexture('did:plc:a', own.sha256, { m: 0 }), { no: 'sheet' });
        const hub3 = new HubLooks(join(dir, 'looks3'), limits);
        hub3.addVariant('kept', body, { words: 'kept', suits: ['decoration'], credit: { text: 'x', licence: 'hub-only' }, by: 'hubctl', reviewed: true });
        const world3 = new WorldLooks({ hub: hub3, files: null, slotsOf: () => ({}), maxBytes: limits, textures }, join(dir, 'board3'));
        assert.deepEqual(await world3.askTexture('did:plc:a', own.sha256, { m: 0 }), { no: 'notYours' });
    });
    it('stay within the limit, the longest unwanted let go', async () => {
        let now = 1;
        const taken = (m: number) => ({ m, metres: [1, 1] as [number, number], colour: '#000000', finish: { metal: 0, rough: 1 }, pictures: [{ of: 'colour' as const, side: 512, body: new Uint8Array(100).fill(m) }] });
        const t = new TextureCuts({ now: () => now++, maxBytes: 250, take: async (_, o) => taken(o.m!) }, join(dir, 'kept4'));
        for (const m of [1, 2]) {
            await t.ask('a', { m }, () => Buffer.alloc(1));
        }
        t.get('a', 1);
        await t.ask('a', { m: 3 }, () => Buffer.alloc(1));
        assert.deepEqual([1, 2, 3].map(m => !!t.get('a', m)), [true, false, true]);
    });
    it('are drawn at the size the Detail asks for', () => {
        assert.equal(sideFor({ 512: 'a', 1024: 'b', 2048: 'c' }, 1024), 'b');
        assert.equal(sideFor({ 1024: 'b' }, 512), 'b');
        assert.equal(sideFor(undefined, 512), null);
    });
    it('are in their own colours, or as light and dark as they are in the one chosen', () => {
        const map = { colorSpace: '' };
        const textures = new Textures({ detail: 'low', draws: () => ({ lit: false }), textures: { load: () => map }, renderer: { capabilities: { getMaxAnisotropy: () => 1 } } });
        const drawn = (coat: object): { fragment: string; key: string } => {
            const m = { addEventListener: () => {}, userData: {} } as { onBeforeCompile?: (s: object) => void; customProgramCacheKey?: () => string };
            textures.lay(m, { colour: '#3b7dd8', texture: { url: `/assets/${'a'.repeat(64)}` }, ...coat }, {});
            const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <color_fragment>' };
            m.onBeforeCompile!(shader);
            return { fragment: shader.fragmentShader, key: m.customProgramCacheKey!() };
        };
        const own = drawn({});
        const tinted = drawn({ tint: true });
        assert.match(own.fragment, /diffuseColor\.rgb = laidOn\(laidMap\);/);
        //  (not only multiplied: blue on dark leather would be black)
        assert.match(tinted.fragment, /diffuseColor\.rgb = laidTint \* min\(1\.0, 0\.12 \+ /);
        assert.notEqual(own.key, tinted.key);
    });
});
