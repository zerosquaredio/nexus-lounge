//  hubctl library (build_looks_content.md decisions 4 and 11): the hub's
//  named looks, added one at a time or imported from a list

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { run } from '../src/cli.ts';
import { HubLooks, lookLimits } from '../src/looks.ts';
import { makeConfig } from '../src/config.ts';
import { box, buildGlb, makePng } from './glb.ts';

describe('hubctl library', () => {
    let dir: string;
    let configFile: string;
    let out: string[];
    const log = console.log;
    const cli = (...args: string[]) => run(['--config', configFile, ...args]);

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'hub-library-'));
        configFile = join(dir, 'hub.json');
        writeFileSync(configFile, JSON.stringify({ domain: 'hub.test', database: join(dir, 'hub.db') }));
        out = [];
        console.log = (...args: unknown[]) => void out.push(args.join(' '));
    });
    afterEach(() => {
        console.log = log;
        rmSync(dir, { recursive: true, force: true });
    });

    it('imports a gallery tree: decks named by their place, looks offered, kept for the pages', async () => {
        const glb = (w: number) => buildGlb({ meshes: [{ primitives: [box(w, 0.2, 0.2)] }], nodes: [{ mesh: 0 }] });
        mkdirSync(join(dir, 'g', 'hip'), { recursive: true });
        writeFileSync(join(dir, 'g', 'core.glb'), glb(0.2));
        writeFileSync(join(dir, 'g', 'orb.glb'), glb(0.21));
        writeFileSync(join(dir, 'g', 'hip', 'pad.glb'), glb(0.14));
        writeFileSync(join(dir, 'g', 'figure.glb'), buildGlb({ meshes: [{ primitives: [box(0.5, 1.8, 0.3)] }], nodes: [{ mesh: 0 }] }));
        writeFileSync(join(dir, 'g', 'lamp.glb'), glb(0.3));
        writeFileSync(join(dir, 'g', 'core.png'), makePng({ width: 4, height: 4 }));
        writeFileSync(
            join(dir, 'g', 'gallery.hjson'),
            `{
  # the test library
  title: Test Library
  show: { backdrop: "#101010" }
  items: [
    { heading: "Decks" }
    {
      model: core.glb
      title: Core
      words: a glowing core
      for: deck
      kind: hovering
      picture: core.png
      height: 0.18
      credit: { by: "Maker", url: "https://example.org/core", licence: "CC-BY-4.0", changes: "smaller" }
    }
    {
      model: orb.glb
      title: Orb [v2]
      for: deck
    }
    { include: "hip/gallery.hjson", heading: "At the hip" }
    {
      model: figure.glb
      title: A figure
      for: look
      options: { Build: "Slim" }
      credit: { by: "Kenney", licence: "CC0-1.0" }
    }
    {
      model: figure.glb
      title: The figure, tall
      for: look
      options: { Build: "Tall" }
      credit: { by: "Kenney", licence: "CC0-1.0" }
    }
    {
      model: lamp.glb
      title: Lamp
      name: desk lamp
      for: thing
      show: { glow: 2 }
    }
  ]
}`
        );
        writeFileSync(join(dir, 'g', 'hip', 'gallery.hjson'), `{\n title: Hip\n items: [\n  {\n   model: pad.glb\n   title: Pad\n   for: deck\n   kind: hip\n  }\n ]\n}`);
        await cli('gallery', 'check', join(dir, 'g', 'gallery.hjson'));
        let said = out.join('\n');
        assert.match(said, /Test Library: 2 files/);
        assert.match(said, /Core {2}\(deck, hovering\) {2}core\.glb/);
        assert.match(said, /Pad {2}\(deck, hip\) {2}hip\/pad\.glb/);
        assert.doesNotMatch(said, /Left out/, 'a quoted "[v2]" is no mistake');
        out = [];
        await cli('gallery', 'import', join(dir, 'g', 'gallery.hjson'));
        said = out.join('\n');
        assert.match(said, /Gallery "test-library" kept: 6 models\./);
        assert.match(said, /Library: 4 variants added, 1 icons set\./);
        assert.match(said, /Looks: 1 offered\./);
        const looks = new HubLooks(join(dir, 'hub-looks'), () => lookLimits(makeConfig({ domain: 'hub.test' }).assets.boardFiles.maxBytes));
        assert.equal(looks.variant('cyberdeck - hovering 1')?.variant.words, 'a glowing core');
        assert.equal(looks.variant('cyberdeck - hovering 1')?.variant.credit?.text, 'Core by Maker (smaller)');
        assert.equal(looks.variant('cyberdeck - hovering 1')?.variant.heightCm, 18);
        assert.equal(looks.variant('cyberdeck - hovering 2')?.variant.words, 'Orb [v2]');
        assert.equal(looks.variant('cyberdeck - hip worn 1')?.variant.words, 'Pad');
        assert.ok(looks.variant('desk lamp'));
        //  one file twice: one look, as its first entry says
        assert.deepEqual(looks.offered().map(o => o.title), ['A figure']);
        assert.equal(looks.offered()[0]!.credit?.text, 'A figure by Kenney');
        //  kept, in order, each pointing at what it became
        const kept = JSON.parse(readFileSync(join(dir, 'galleries', 'test-library.json'), 'utf8'));
        assert.deepEqual(kept.items.map((i: { heading?: string; title?: string }) => i.heading ?? i.title), ['Decks', 'Core', 'Orb [v2]', 'At the hip', 'Pad', 'A figure', 'The figure, tall', 'Lamp']);
        assert.equal(kept.items[6].look.offered, kept.items[5].look.offered, 'both tiles the one look');
        assert.deepEqual(kept.items[6].options, { Build: 'Tall' });
        assert.deepEqual(kept.items[1].look, { library: 'cyberdeck - hovering 1', n: 1 });
        assert.deepEqual(kept.items[5].options, { Build: 'Slim' });
        assert.match(kept.items[5].look.offered, /^[0-9a-f]{64}$/);
        assert.deepEqual(kept.items[7].show, { backdrop: '#101010', glow: 2 });
        //  again: nothing new
        out = [];
        await cli('gallery', 'import', join(dir, 'g', 'gallery.hjson'));
        assert.match(out.join('\n'), /Library: 0 variants added, 4 there already\./);
        assert.match(out.join('\n'), /Looks: 0 offered\./);
        out = [];
        await cli('galleries');
        assert.match(out.join('\n'), /^test-library {2}Test Library {2}6 models, imported /);
        await cli('gallery', 'remove', 'test-library');
        assert.match(out.at(-1)!, /forgotten; its models stay/);
        assert.ok(looks.variant('desk lamp'), 'its models stay');
    });

    it('writes a library list as a gallery that imports to the same names', async () => {
        writeFileSync(join(dir, 'core.glb'), buildGlb({ meshes: [{ primitives: [box(0.2, 0.2, 0.2)] }], nodes: [{ mesh: 0 }] }));
        const credit = { text: 'Cyber Core by Someone', licence: 'CC-BY-4.0', url: 'https://example.org/c' };
        writeFileSync(join(dir, 'library.json'), JSON.stringify({ names: [{ name: 'cyberdeck - hovering 1', about: 'a deck', suits: ['decoration'], variants: [{ file: 'core.glb', words: 'a core', height: 0.18, credit }] }] }));
        await cli('library', 'import', join(dir, 'library.json'));
        out = [];
        await cli('gallery', 'convert', join(dir, 'library.json'), '--title', 'Decks');
        writeFileSync(join(dir, 'gallery.hjson'), out.join('\n'));
        assert.match(out.join('\n'), /title: "Cyber Core"/);
        out = [];
        await cli('gallery', 'import', join(dir, 'gallery.hjson'));
        assert.match(out.join('\n'), /Library: 0 variants added, 1 there already\./);
        const looks = new HubLooks(join(dir, 'hub-looks'), () => lookLimits(makeConfig({ domain: 'hub.test' }).assets.boardFiles.maxBytes));
        assert.equal(looks.variant('cyberdeck - hovering 1')?.variant.credit?.text, 'Cyber Core by Someone', 'its credit as it was');
    });

    it('imports a list, leaves what is there already, lists and sets the default', async () => {
        writeFileSync(join(dir, 'chair.glb'), buildGlb({ meshes: [{ primitives: [box(0.5, 0.9, 0.5)] }], nodes: [{ mesh: 0 }] }));
        writeFileSync(join(dir, 'bench.glb'), buildGlb({ meshes: [{ primitives: [box(1.4, 0.5, 0.4)] }], nodes: [{ mesh: 0 }] }));
        writeFileSync(join(dir, 'oak.png'), makePng({ width: 4, height: 4 }));
        const credit = { text: 'Kenney', licence: 'CC0-1.0', url: 'https://kenney.nl' };
        writeFileSync(
            join(dir, 'library.json'),
            JSON.stringify({
                names: [
                    { name: 'chair', about: 'a chair', suits: ['seat'], variants: [{ file: 'chair.glb', words: 'a plain wooden chair', credit }, { file: 'bench.glb', words: 'a low bench', credit }] },
                    { name: 'oak', about: 'oak boards', suits: ['floor'], variants: [{ file: 'oak.png', words: 'pale oak boards', colour: '#c8a165', credit }] },
                ],
            })
        );
        await cli('library', 'import', join(dir, 'library.json'));
        assert.match(out.at(-1)!, /^3 variants added\.$/);
        await cli('library', 'import', join(dir, 'library.json'));
        assert.match(out.at(-1)!, /0 variants added, 3 there already/);
        out = [];
        await cli('library');
        assert.match(out.join('\n'), /chair {2}\(seat\) {2}a chair\n {4}1\. a plain wooden chair \(the default\) {2}reviewed/);
        await cli('library', 'default', 'chair', '2');
        assert.match(out.at(-1)!, /2\. a low bench \(the default\)/);
        await assert.rejects(cli('library', 'add', 'stool', join(dir, 'chair.glb'), '--words', 'a stool', '--credit', 'Kenney', '--licence', 'CC0-1.0'), /says what it suits/);
        await cli('library', 'add', 'stool', join(dir, 'chair.glb'), '--words', 'a stool', '--credit', 'Kenney', '--licence', 'CC0-1.0', '--suits', 'seat');
        assert.match(out.at(-1)!, /"stool" 1: a stool .*reviewed/);
    });

    it("puts a changed file right in place, sets pictures for the map, and offers figures with theirs", async () => {
        const credit = { text: 'Kenney', licence: 'CC0-1.0' };
        writeFileSync(join(dir, 'tree.glb'), buildGlb({ meshes: [{ primitives: [box(0.5, 2, 0.5)] }], nodes: [] }));
        const list = (icon?: string) =>
            writeFileSync(
                join(dir, 'library.json'),
                JSON.stringify({ names: [{ name: 'tree', about: 'a tree', suits: ['decoration'], variants: [{ file: 'tree.glb', words: 'an oak', credit, ...(icon ? { icon } : {}) }] }] })
            );
        list();
        await cli('library', 'import', join(dir, 'library.json'));
        const looks = () => new HubLooks(join(dir, 'hub-looks'), () => lookLimits(makeConfig({ domain: 'hub.test' }).assets.boardFiles.maxBytes));
        const before = looks().variant('tree', 1)!.variant;
        //  the file fixed (its scene names its mesh now), and an icon: the
        //  same variant, its number kept, its file and picture new
        writeFileSync(join(dir, 'tree.glb'), buildGlb({ meshes: [{ primitives: [box(0.5, 2, 0.5)] }], nodes: [{ mesh: 0 }] }));
        writeFileSync(join(dir, 'tree.png'), makePng({ width: 32, height: 32, colour: [20, 140, 40] }));
        list('tree.png');
        await cli('library', 'import', join(dir, 'library.json'));
        assert.match(out.at(-1)!, /0 variants added, 1 there already, 1 of them with their file put right, 1 icons set\./);
        const after = looks().variant('tree', 1)!.variant;
        assert.equal(after.n, 1);
        assert.notEqual(after.sha256, before.sha256);
        assert.ok(after.icon);
        assert.equal(looks().file(after.icon!.sha256)!.type, 'image/png');
        assert.equal(looks().file(before.sha256), null, 'the old file let go');
        //  again: nothing to do
        await cli('library', 'import', join(dir, 'library.json'));
        assert.match(out.at(-1)!, /^0 variants added, 1 there already\.$/);
        //  its credit put right alone, its file as it was; one with no licence refused
        const text = readFileSync(join(dir, 'library.json'), 'utf8');
        const long = `Kenney (changed: ${'a scene of its own, '.repeat(30)}all named)`;
        writeFileSync(join(dir, 'library.json'), text.replace('"Kenney"', `"${long}"`));
        await cli('library', 'import', join(dir, 'library.json'));
        assert.match(out.at(-1)!, /^0 variants added, 1 there already, 1 credits put right\.$/);
        assert.deepEqual(looks().variant('tree', 1)!.variant.credit, { ...credit, text: long });
        assert.equal(looks().variant('tree', 1)!.variant.sha256, after.sha256);
        writeFileSync(join(dir, 'library.json'), text.replace('CC0-1.0', ' '));
        await assert.rejects(cli('library', 'import', join(dir, 'library.json')), /needs its credit .* and its licence/);
        writeFileSync(join(dir, 'library.json'), text);
        await cli('library', 'import', join(dir, 'library.json'));
        //  one at a time, and taken away
        await cli('library', 'icon', 'tree', '1');
        assert.equal(looks().variant('tree', 1)!.variant.icon, undefined);
        //  people's figures from their list, with their pictures
        writeFileSync(join(dir, 'ada.glb'), buildGlb({ meshes: [{ primitives: [box(0.4, 1.7, 0.3)] }], nodes: [{ mesh: 0 }] }));
        writeFileSync(join(dir, 'figures.json'), JSON.stringify({ figures: [{ file: 'ada.glb', title: 'Ada', icon: 'tree.png' }] }));
        await cli('look', 'import', join(dir, 'figures.json'));
        assert.match(out.at(-1)!, /1 figures offered, 1 icons set\./);
        await cli('look', 'import', join(dir, 'figures.json'));
        assert.match(out.at(-1)!, /0 figures offered, 0 icons set\./);
        assert.ok(looks().offered()[0]!.icon);
        //  its credit, given later: set on the one offered
        const figureCredit = { text: 'Kenney, Mini Characters', licence: 'CC0-1.0', url: 'https://kenney.nl' };
        writeFileSync(join(dir, 'figures.json'), JSON.stringify({ figures: [{ file: 'ada.glb', title: 'Ada', icon: 'tree.png', credit: figureCredit }] }));
        await cli('look', 'import', join(dir, 'figures.json'));
        assert.match(out.at(-1)!, /0 figures offered, 0 icons set, 1 credits set\./);
        assert.deepEqual(looks().offered()[0]!.credit, figureCredit);
        out = [];
        await cli('looks');
        assert.match(out.join('\n'), /Ada .*Kenney, Mini Characters, CC0-1\.0/);
        //  one offered by hand: its credit with it, and refused without a licence
        writeFileSync(join(dir, 'bea.glb'), buildGlb({ meshes: [{ primitives: [box(0.4, 1.6, 0.3)] }], nodes: [{ mesh: 0 }] }));
        await assert.rejects(cli('look', 'offer', join(dir, 'bea.glb'), '--title', 'Bea', '--credit', 'Senti'), /its licence/);
        await cli('look', 'offer', join(dir, 'bea.glb'), '--title', 'Bea', '--credit', 'Sentinel and the Council of Birbs', '--licence', 'free, non-commercial', '--url', 'https://example.com/bea');
        assert.equal(looks().offered().find(o => 'Bea' === o.title)!.credit!.licence, 'free, non-commercial');
    });
});
