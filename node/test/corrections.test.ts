//  What a node's owner says of their files, over what it works out
//  (corrections.ts, about.ts): kept, followed when a file moves, never lost
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Abouts } from '../src/about.ts';
import { CorrectionError, Corrections, MaxOwnTags } from '../src/corrections.ts';
import { Files } from '../src/files.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe("the owner's corrections", () => {
    let dir: string;
    let art: string;
    let files: Files;
    let kept: string;
    let abouts: Abouts;
    const put = (path: string, body: string) => writeFileSync(join(art, path), body);
    const look = async () => {
        await files.scan();
        await abouts.learn(files);
    };
    //  as at the node's start
    const start = async (log: (l: string) => void = () => {}) => {
        const own = new Corrections(kept, log);
        await own.load();
        abouts = new Abouts(join(dir, 'data', 'about.json'), () => {}, own);
        await look();
    };
    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'own-'));
        art = join(dir, 'art');
        mkdirSync(join(art, 'doors'), { recursive: true });
        kept = join(dir, 'data', 'corrections.json');
        put('doors/neon.png', 'one');
        files = new Files([{ name: 'art', path: art }] as never);
        await start();
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('go over what was worked out, and are there after a restart', async () => {
        assert.deepEqual(abouts.of('art/doors/neon.png'), { tags: ['door', 'art', 'neon'] });
        await abouts.change('art/doors/neon.png', sha('one'), { title: ' My\ndoor ', licence: 'CC0', add: ['Night City!', 'door'], remove: ['art'] });
        const mine = { title: 'My door', licence: 'CC0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', own: true, tags: ['night-city', 'door', 'neon'] };
        assert.deepEqual(abouts.of('art/doors/neon.png'), mine);
        await start();
        assert.deepEqual(abouts.of('art/doors/neon.png'), mine);
        //  a title emptied, a tag put back, its own taken off
        await abouts.change('art/doors/neon.png', sha('one'), { title: '', add: ['art'], remove: ['night-city'] });
        assert.deepEqual(abouts.of('art/doors/neon.png'), { licence: 'CC0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', own: true, tags: ['door', 'art', 'neon'] });
        await abouts.change('art/doors/neon.png', sha('one'), { reset: true });
        assert.deepEqual(abouts.of('art/doors/neon.png'), { tags: ['door', 'art', 'neon'] });
        assert.equal(JSON.parse(readFileSync(kept, 'utf8')).files.length, 0);
        assert.equal(JSON.parse(readFileSync(`${kept}.last`, 'utf8')).files.length, 1);
    });

    it('follow a file that moves, and a newer version in its place, but not another file', async () => {
        await abouts.change('art/doors/neon.png', sha('one'), { title: 'Mine' });
        renameSync(join(art, 'doors/neon.png'), join(art, 'moved.png'));
        put('doors/neon.png', 'something else');
        await look();
        assert.equal(abouts.of('art/moved.png')?.title, 'Mine');
        assert.equal(abouts.of('art/doors/neon.png')?.title, undefined, 'another file, where it was');
        await abouts.change('art/moved.png', sha('one'), { by: 'Ana' });
        assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')).files.map((f: { path: string }) => f.path), ['art/moved.png'], 'one record, moved with it');
        put('moved.png', 'one, mended');
        await look();
        assert.deepEqual(abouts.of('art/moved.png'), { title: 'Mine', by: 'Ana', own: true, tags: ['art'] });
        //  gone for a while (a disk not plugged in), nothing is forgotten
        rmSync(join(art, 'moved.png'));
        await look();
        put('moved.png', 'one');
        await look();
        assert.equal(abouts.of('art/moved.png')?.title, 'Mine');
    });

    it('of one copy are its own, once said', async () => {
        put('copy.png', 'one');
        await look();
        await abouts.change('art/doors/neon.png', sha('one'), { title: 'Mine' });
        assert.equal(abouts.of('art/copy.png')?.title, 'Mine', 'the same contents');
        await abouts.change('art/copy.png', sha('one'), { title: 'The copy' });
        assert.equal(abouts.of('art/doors/neon.png')?.title, 'Mine');
        await abouts.change('art/copy.png', sha('one'), { reset: true });
        assert.equal(abouts.of('art/copy.png')?.title, undefined);
        assert.equal(abouts.of('art/doors/neon.png')?.title, 'Mine');
    });

    it('hide a tag on everything, until shown again', async () => {
        put('lamp.png', 'two');
        await look();
        await abouts.hideTag('Art', true);
        assert.deepEqual([abouts.of('art/lamp.png')?.tags, abouts.of('art/doors/neon.png')?.tags], [[], ['door', 'neon']]);
        await start();
        assert.deepEqual(abouts.of('art/lamp.png')?.tags, []);
        await assert.rejects(abouts.change('art/lamp.png', sha('two'), { add: ['art'] }), /show it again first/);
        await abouts.hideTag('art', false);
        assert.deepEqual(abouts.of('art/lamp.png')?.tags, ['art']);
    });

    it('are refused for a file not there, or too many, and one after another all kept', async () => {
        await assert.rejects(abouts.change('art/doors/neon.png', sha('two'), { title: 'x' }), CorrectionError);
        await assert.rejects(abouts.change('../node.json', sha('one'), { title: 'x' }), CorrectionError);
        await assert.rejects(abouts.change('art/doors/neon.png', sha('one'), { add: Array.from({ length: MaxOwnTags + 1 }, (_, i) => `t${i}`) }), /at most 20/);
        await Promise.all([1, 2, 3, 4, 5].map(i => abouts.change('art/doors/neon.png', sha('one'), { add: [`t${i}`] })));
        assert.deepEqual(abouts.of('art/doors/neon.png')?.tags.slice(0, 5), ['t1', 't2', 't3', 't4', 't5']);
    });

    it('in a damaged file are left for their owner to mend, never written over', async () => {
        await abouts.change('art/doors/neon.png', sha('one'), { title: 'Mine' });
        writeFileSync(kept, '{"files":[');
        const said: string[] = [];
        await start(l => said.push(l));
        assert.match(said.join(), /is damaged/);
        await assert.rejects(abouts.change('art/doors/neon.png', sha('one'), { title: 'x' }), /can't read the corrections/);
        assert.equal(readFileSync(kept, 'utf8'), '{"files":[');
        assert.ok(existsSync(join(dir, 'data', 'about.json')));
    });
});
