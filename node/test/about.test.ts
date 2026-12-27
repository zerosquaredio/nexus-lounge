//  What each file is, as the node works it out (about.ts)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Abouts, factsIn, MaxTags, tagsFor } from '../src/about.ts';
import { licenceLink, readCredits, readFolderWords, webLink } from '../src/credits.ts';
import { Corrections } from '../src/corrections.ts';
import { Files } from '../src/files.ts';
import { listedFiles } from '../src/server.ts';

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
        assert.deepEqual(factsIn(door as never), { title: 'SCI-FI Door', by: 'Bo', licence: 'CC-BY', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', triangles: 12, clips: 2 });
        const vrm = { asset: { version: '2.0' }, extensions: { VRMC_vrm: { meta: { name: 'Ana', authors: ['Cy', 'Di'], otherLicenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } } } };
        assert.deepEqual(factsIn(vrm as never), { title: 'Ana', by: 'Cy, Di', licence: 'CC0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' });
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

    it('says a plural folder in the singular', () => {
        assert.deepEqual(tagsFor('hobbies/boxes/x.png', {}), ['box', 'hobby']);
        assert.deepEqual(tagsFor('utilities/x.png', {}), [], 'a word that says nothing, in the plural too');
    });

    it("takes a CREDITS.md's word on any kind of file, and on its folder", async () => {
        const written = '# Fonts: credits\n\nEach was made by someone else.\n\nDescription: Fonts for signs,\nin Japanese.\n\nMore.\n\n| File | Work | Maker | Licence | Description |\n|---|---|---|---|---|\n| `a.ttf` | [Rounded](https://x.test) | Eve | SIL OFL 1.1 | A bold font |\n';
        assert.equal(readFolderWords(written), 'Fonts for signs, in Japanese.');
        assert.equal(readFolderWords('# Doors: credits\n\nEach was made by someone else.\n\n| Description: | x |\n'), '', 'only where it says so, before the table');
        assert.equal(readFolderWords('**Description:** Doors.\r\n| File |\r\n'), 'Doors.');
        assert.equal(readCredits(written)[0]!.description, 'A bold font');
        const dir = mkdtempSync(join(tmpdir(), 'about-'));
        try {
            mkdirSync(join(dir, 'art', 'fonts'), { recursive: true });
            writeFileSync(join(dir, 'art', 'fonts', 'a.ttf'), 'a font');
            writeFileSync(join(dir, 'art', 'fonts', 'CREDITS.md'), written);
            const files = new Files([{ name: 'art', path: join(dir, 'art') }] as never);
            await files.scan();
            const abouts = new Abouts(join(dir, 'about.json'));
            await abouts.learn(files);
            assert.deepEqual(abouts.of('art/fonts/a.ttf'), { title: 'Rounded', by: 'Eve', licence: 'SIL OFL 1.1', source: 'https://x.test/', description: 'A bold font', tags: ['font', 'art'] });
            assert.deepEqual(abouts.folders, [{ path: 'art/fonts', description: 'Fonts for signs, in Japanese.' }]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('has none for a folder\'s own papers', () => assert.deepEqual(tagsFor('objects/doors/CREDITS.md', {}), []));

    it('links every work a file is made from, and takes them along when it moves', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'about-'));
        try {
            const art = join(dir, 'art');
            mkdirSync(join(art, 'a'), { recursive: true });
            mkdirSync(join(art, 'b'));
            writeFileSync(join(art, 'a', 'x.png'), 'a picture');
            writeFileSync(join(art, 'a', 'CREDITS.md'), '| File | Work | Maker | Licence |\n|---|---|---|---|\n| x.png | [Lamp](https://x.test/1) and [Earth [new\\] \\| Grid](https://x.test/2), [bad](http://x.test/3) | Bo; Cy | CC BY 4.0 |\n');
            const files = new Files([{ name: 'art', path: art }] as never);
            await files.scan();
            const own = new Corrections(join(dir, 'own.json'));
            await own.load();
            const abouts = new Abouts(join(dir, 'about.json'), () => {}, own);
            await abouts.learn(files);
            const both = [{ title: 'Lamp', url: 'https://x.test/1' }, { title: 'Earth [new] | Grid', url: 'https://x.test/2' }];
            const told = () => (listedFiles({ owner: 'did:plc:x', rules: [] } as never, files, null, null, abouts).find(f => f.path.endsWith('x.png')) as { about: { source?: string; sources?: object[]; works?: string } }).about;
            assert.deepEqual([told().source, told().sources, told().works], ['https://x.test/1', both, undefined]);
            const hash = files.known().find(f => f.path.endsWith('x.png'))!.sha256;
            await abouts.change('art/a/x.png', hash, { source: 'https://y.test/' });
            assert.deepEqual([told().source, told().sources], ['https://y.test/', undefined], "its owner's one address for them all");
            await abouts.change('art/a/x.png', hash, { source: '' });
            assert.deepEqual(told().sources, both);
            renameSync(join(art, 'a', 'x.png'), join(art, 'b', 'x.png'));
            await abouts.moved('art/a/x.png', 'art/b/x.png');
            rmSync(join(art, 'a', 'CREDITS.md'));
            await files.scan();
            await abouts.learn(files);
            assert.deepEqual([told().source, told().sources], ['https://x.test/1', both]);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('reads as words, without the marks they were written with', () => {
        const [c] = readCredits('| File | Work | Maker | Licence | Description | Changes |\n|---|---|---|---|---|---|\n| `a_b.glb` | [Earth \\| Grid](https://x.test/a) | [Bo](https://x.test/bo) | CC0 | A **big** globe | its `idle` clip; [a picture](https://x.test/p) by Cy, screen_1 |\n');
        assert.deepEqual([c!.name, c!.title, c!.url, c!.by, c!.description, c!.changes], ['a_b.glb', 'Earth | Grid', 'https://x.test/a', 'Bo', 'A big globe', 'its idle clip; a picture (https://x.test/p) by Cy, screen_1']);
        assert.equal(readFolderWords('Description: **Doors**, from [here](https://x.test/).\n'), 'Doors, from here (https://x.test/).');
    });

    it("links a licence to its own page, never another's", () => {
        const by = 'https://creativecommons.org/licenses/by/4.0/';
        assert.equal(licenceLink('[CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) (both)'), by, 'words after it');
        assert.equal(licenceLink('[CC BY 4.0](http://creativecommons.org/licenses/by/4.0/)'), by);
        assert.equal(licenceLink('CC BY 4.0'), by);
        assert.equal(licenceLink('CC-BY-NC-SA-3.0'), 'https://creativecommons.org/licenses/by-nc-sa/3.0/');
        assert.equal(licenceLink('CC BY'), '', 'which version?');
        assert.equal(licenceLink('[CC BY 4.0](https://a.test/), its sounds CC BY-NC 4.0'), '', 'the strictest counts, and has no link');
        assert.equal(licenceLink('SIL OFL 1.1'), '');
        assert.equal(webLink('http://a.test/'), '');
        assert.equal(webLink('javascript:alert(1)'), '');
        assert.equal(webLink('https://me:pw@a.test/'), '');
    });

    it("says where a file is from and what was changed, its owner's word first, and takes both along when it moves", async () => {
        const by = 'https://creativecommons.org/licenses/by/4.0/';
        const dir = mkdtempSync(join(tmpdir(), 'about-'));
        try {
            const art = join(dir, 'art');
            mkdirSync(join(art, 'doors'), { recursive: true });
            mkdirSync(join(art, 'other'), { recursive: true });
            writeFileSync(join(art, 'doors', 'a.glb'), glb(door));
            writeFileSync(join(art, 'doors', 'b.png'), 'a picture');
            const row = (f: string, changes: string) => `| ${f} | [Blue door](https://x.test/blue) | Eve | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | ${changes} |\n`;
            writeFileSync(join(art, 'doors', 'CREDITS.md'), `| File | Work | Maker | Licence | Changes |\n|---|---|---|---|---|\n${row('a.glb', 'made 3 m tall')}${row('b.png', 'None')}`);
            const files = new Files([{ name: 'art', path: art }] as never);
            await files.scan();
            const own = new Corrections(join(dir, 'own.json'));
            await own.load();
            const abouts = new Abouts(join(dir, 'about.json'), () => {}, own);
            await abouts.learn(files);
            const links = (p: string) => { const a = abouts.of(p)!; return [a.source, a.licence, a.licenceUrl, a.changes]; };
            const sa = 'https://creativecommons.org/licenses/by-sa/4.0/';
            assert.deepEqual(links('art/doors/a.glb'), ['https://x.test/blue', 'CC-BY-SA', sa, 'made 3 m tall'], "not the file's own licence's link");
            assert.equal(abouts.of('art/doors/b.png')!.changes, undefined, 'none made, none said');
            const hash = files.known().find(f => f.path.endsWith('a.glb'))!.sha256;
            await assert.rejects(abouts.change('art/doors/a.glb', hash, { source: 'x.test' }), /beginning https/);
            await abouts.change('art/doors/a.glb', hash, { licence: 'CC BY 4.0', source: 'https://y.test/', changes: 'None' });
            assert.deepEqual(links('art/doors/a.glb'), ['https://y.test/', 'CC BY 4.0', by, undefined]);
            await abouts.change('art/doors/a.glb', hash, { licence: 'My own terms' });
            assert.equal(abouts.of('art/doors/a.glb')!.licenceUrl, undefined, "another licence's link goes");
            await abouts.change('art/doors/a.glb', hash, { reset: true });
            assert.deepEqual(links('art/doors/a.glb')[2], sa);
            //  moved away from its CREDITS.md
            renameSync(join(art, 'doors', 'a.glb'), join(art, 'other', 'a.glb'));
            await abouts.moved('art/doors/a.glb', 'art/other/a.glb');
            await files.scan();
            await abouts.learn(files);
            assert.deepEqual(links('art/other/a.glb'), ['https://x.test/blue', 'CC-BY-SA', sa, 'made 3 m tall']);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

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
            assert.deepEqual(abouts.of('art/doors/b.glb'), { title: 'Blue door', by: 'Eve', licence: 'CC0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', triangles: 12, clips: 2, tags: ['door', 'art', 'animated'] });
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
