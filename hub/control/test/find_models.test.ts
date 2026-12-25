import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { findModels, shortList, suits, type Found } from '../looks/tools/find_models.ts';
import { licenceName } from '../../../node/src/credits.ts';

//  a .glb of one part with |n| triangles, its header only
function glb(n: number): Buffer {
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, accessors: [{ count: n * 3 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] }));
    const head = Buffer.alloc(20);
    head.write('glTF', 0, 'latin1');
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(20 + json.length, 8);
    head.writeUInt32LE(json.length, 12);
    head.write('JSON', 16, 'latin1');
    return Buffer.concat([head, json]);
}

function folder(files: Record<string, string | Buffer>): string {
    const dir = mkdtempSync(join(tmpdir(), 'find-models-'));
    for (const [name, data] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, name)), { recursive: true });
        writeFileSync(join(dir, name), data);
    }
    return dir;
}

const titles = (l: Found[]): string[] => l.map(f => f.title);

describe('finding models by their records', () => {
    it('names a licence however it was written, and the strictest where several are', () => {
        assert.equal(licenceName('CC Attribution'), 'CC-BY');
        assert.equal(licenceName('[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)'), 'CC-BY');
        assert.equal(licenceName('CC0-1.0'), 'CC0');
        assert.equal(licenceName('[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)'), 'CC-BY-NC-SA');
        assert.equal(licenceName('CC Attribution-NonCommercial-ShareAlike'), 'CC-BY-NC-SA');
        assert.equal(licenceName("**[GPL 3.0](https://www.gnu.org/) or GPL 2.0**; not for our own CC BY art"), 'GPL-3.0');
        assert.equal(licenceName('CC BY 4.0, its pictures CC0'), 'CC-BY');
    });

    it('reads every kind of record, each model once, and answers by tag, words, licence and triangles', () => {
        const dir = folder({
            'portals/CREDITS.md': '# Credits\n\n| File | Work | Maker | Licence | Changes |\n|---|---|---|---|---|\n| rift.glb | [Rift](https://example.com/r) | Fridge | [CC BY 4.0](https://x/) | a tear in the air |\n| orb.glb | Orb | Cat | CC BY-NC 4.0 | |\n| gone.glb | Gone | Cat | CC0 | |\n',
            'portals/rift.glb': glb(100),
            'portals/orb.glb': glb(9000),
            'decks/gallery.hjson': '{\n format: 1\n title: "Decks"\n items: [ { model: "core.glb", title: "Core", for: "deck", tags: [ "Sci Fi", "cyberdeck" ], credit: { by: "Ty", licence: "CC-BY-4.0" } } ]\n}',
            'decks/library.json': JSON.stringify({ names: [{ name: 'core again', about: 'a glowing core', variants: [{ file: 'core.glb', credit: { text: 'Ty', licence: 'CC-BY-4.0' } }] }] }),
            'decks/core.glb': glb(5),
            'downloads/car/credit.json': JSON.stringify({ name: 'Old car', author: 'Ann', licence: 'CC Attribution', triangles: 700, tags: ['Rusty Car', 'vintage'] }),
            'downloads/car/files/scene.glb': glb(1),
            'loose.glb': glb(3),
            'ours.tags.hjson': '{ models: { "portals/rift.glb": [ "portal", "sci-fi" ], "downloads/car": [ "car", "derelict" ], "nowhere.glb": [ "car" ] } }',
        });
        try {
            const notes: string[] = [];
            const all = findModels([dir, join(dir, 'decks')], false, s => notes.push(s));
            assert.deepEqual(titles(all), ['Core', 'Old car', 'Orb', 'Rift']);
            assert.equal(notes.length, 1);
            assert.match(notes[0]!, /nowhere\.glb/);
            const find = (w: Parameters<typeof suits>[1]): string[] => titles(all.filter(f => suits(f, w)));
            assert.deepEqual(find({ tags: ['sci fi'] }), ['Core', 'Rift']);
            assert.deepEqual(find({ tags: ['rusty-car'] }), ['Old car']);
            assert.deepEqual(find({ tags: ['portal', 'car'] }), []);
            assert.deepEqual(find({ words: ['TEAR', 'portal'] }), ['Rift']);
            assert.deepEqual(find({ words: ['glowing'] }), ['Core']);
            //  CC BY alone never answers with its non-commercial kind
            assert.deepEqual(find({ licence: 'cc-by' }), ['Core', 'Old car', 'Rift']);
            assert.deepEqual(find({ licence: 'cc-by-nc' }), ['Orb']);
            assert.deepEqual(find({ max: 700 }), ['Core', 'Old car', 'Rift']);
            assert.deepEqual(find({ min: 701 }), ['Orb']);
            assert.deepEqual(find({ untagged: true }), ['Orb']);
            assert.deepEqual(titles(findModels([dir], true)), ['Core', 'loose.glb', 'Old car', 'Orb', 'Rift']);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('says what it could not read, and goes on', () => {
        const dir = folder({ 'a/credit.json': '{ not json', 'b/credit.json': JSON.stringify({ name: 'B', licence: 'CC0' }) });
        try {
            const notes: string[] = [];
            assert.deepEqual(titles(findModels([dir], false, s => notes.push(s))), ['B']);
            assert.match(notes.join(), /credit\.json/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('has a short list of tags, each written as tags are', () => {
        const list = [...shortList()];
        assert.ok(list.includes('portal') && list.includes('derelict'));
        assert.ok(list.every(t => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(t)), list.join());
    });
});
