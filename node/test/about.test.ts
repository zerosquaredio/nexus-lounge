//  What each file is, as the node works it out (about.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Abouts, factsIn, MaxTags, tagsFor } from '../src/about.ts';
import { Files } from '../src/files.ts';

function glb(json: object): Buffer {
    const text = JSON.stringify(json);
    const body = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
    const head = Buffer.alloc(20);
    head.write('glTF', 0, 'latin1');
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(20 + body.length, 8);
    head.writeUInt32LE(body.length, 12);
    head.write('JSON', 16, 'latin1');
    return Buffer.concat([head, body]);
}
const door = {
    asset: { version: '2.0', extras: { title: 'SCI-FI\nDoor', author: 'Bo (https://sketchfab.com/bo)', license: 'CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)' } },
    accessors: [{ count: 36 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    animations: [{}, {}],
};

describe('what a file is', () => {
    it("reads a model's own title, maker, licence, triangles and movements", () => {
        assert.deepEqual(factsIn(door as never), { title: 'SCI-FI Door', by: 'Bo', licence: 'CC-BY', triangles: 12, clips: 2 });
        const vrm = { asset: { version: '2.0' }, extensions: { VRMC_vrm: { meta: { name: 'Ana', authors: ['Cy', 'Di'], otherLicenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } } } };
        assert.deepEqual(factsIn(vrm as never), { title: 'Ana', by: 'Cy, Di', licence: 'CC0' });
        assert.deepEqual(factsIn({ asset: { extras: { title: 'dog.glb', author: 7 } } } as never), {}, "a file's name isn't a title");
    });

    it('suggests tags from folders, the name, the title and the facts', () => {
        assert.deepEqual(tagsFor('objects/doors/sci-fi/blast.glb', { clips: 1 }), ['sci-fi', 'door', 'animated']);
        assert.deepEqual(tagsFor('stuff/NeonFoodStand.glb', {}), ['neon', 'food-stand']);
        assert.deepEqual(tagsFor('objects/x.glb', { title: 'Game ready armchair' }), ['seat'], 'plain words only from folders');
        assert.deepEqual(tagsFor('Quaternius/Kit[Standard]/walk.vrma', {}), ['animation', 'kit-standard', 'quaternius']);
        assert.equal(tagsFor(`${Array.from({ length: 30 }, (_, i) => `f${i}`).join('/')}/x.png`, {}).length, MaxTags);
        assert.deepEqual(tagsFor('constructor/toString.png', {}), ['constructor']);
    });

    it('has none for a folder\'s own papers', () => assert.deepEqual(tagsFor('objects/doors/CREDITS.md', {}), []));

    it('puts a CREDITS.md first, keeps what it read by contents, and stands a broken file', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'about-'));
        try {
            const art = join(dir, 'art');
            mkdirSync(join(art, 'doors'), { recursive: true });
            writeFileSync(join(art, 'doors', 'a.glb'), glb(door));
            writeFileSync(join(art, 'doors', 'b.glb'), glb(door));
            writeFileSync(join(art, 'doors', 'bad.glb'), 'glTF, or not');
            writeFileSync(join(art, 'doors', 'CREDITS.md'), '| File | Work | Maker | Licence |\n|---|---|---|---|\n| b.glb | Blue door | Eve | CC0 |\n| a.glb | | Bo | CC0 |\n');
            const files = new Files([{ name: 'art', path: art }] as never);
            await files.scan();
            const kept = join(dir, 'data', 'about.json');
            const abouts = new Abouts(kept);
            await abouts.learn(files);
            assert.equal(abouts.of('art/doors/a.glb')?.title, 'SCI-FI Door');
            assert.deepEqual(abouts.of('art/doors/bad.glb')?.tags, ['door', 'art']);
            assert.deepEqual(abouts.of('art/doors/b.glb'), { title: 'Blue door', by: 'Eve', licence: 'CC0', triangles: 12, clips: 2, tags: ['door', 'art', 'animated'] });
            assert.ok(Object.keys(JSON.parse(readFileSync(kept, 'utf8')).facts).length >= 3);
            //  a damaged record is only read again
            writeFileSync(kept, '{"reading":1,');
            const again = new Abouts(kept);
            await again.learn(files);
            assert.equal(again.of('art/doors/a.glb')?.by, 'Bo');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
