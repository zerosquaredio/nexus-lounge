//  hubctl library (build_looks_content.md decisions 4 and 11): the hub's
//  named looks, added one at a time or imported from a list

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
