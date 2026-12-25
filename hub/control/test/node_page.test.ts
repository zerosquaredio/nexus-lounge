//  "Your node" (node_page.ts): its files as folders

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NodeFile, NodeForm } from '../src/node_files.ts';
import { findFiles, inFolder, nodeFilesView, PerPage } from '../src/node_page.ts';

let n = 0;
const file = (path: string, form: NodeForm | null = 'image', problem: string | null = null, size = 1024): NodeFile => ({
    node: 'anasnode', path, sha256: (++n).toString(16).padStart(64, '0'), size, type: 'x', form, cached: false, problem,
});
const view = (files: NodeFile[], q = '') => nodeFilesView(files, new URLSearchParams(q));

describe('the files on a node, as folders', () => {
    const files = [
        file('art/cat.png'), file('art/old/dog 10.png'), file('art/old/dog 2.png'), file('art/old/deep/x.txt', 'text'),
        file('artful.png'), file('models/robot.glb', 'model'), file('@dropbox/pic.png'), file('@sites/abc.png'),
        file('models/big.glb', 'model', 'larger than the hub opens (8 MB)'), file('models/thing.bin', null, "a kind of file the hub can't open yet"),
        file('sound/hum.kokoro', 'voice'),
    ];

    it('starts with the folders, each with all that is under it', () => {
        const top = inFolder(files, '')!;
        assert.deepEqual(top.folders.map(f => [f.name, f.files, f.size]), [['@dropbox', 1, 1024], ['art', 4, 4096], ['models', 3, 3072], ['sound', 1, 1024]]);
        assert.deepEqual(top.files.map(f => f.path), ['artful.png'], 'a site\'s picture left out');
        const html = view(files);
        assert.match(html, /<a href="\/node\?in=%40dropbox#files">Dropbox<\/a>/);
        assert.match(html, /<a href="\/node\?in=art#files">art<\/a><\/td><td>4 files<\/td>/);
    });

    it('opens a folder, its files in the order people expect, with the way back', () => {
        const old = inFolder(files, 'art/old')!;
        assert.deepEqual(old.folders.map(f => f.name), ['deep']);
        assert.deepEqual(old.files.map(f => f.path), ['art/old/dog 2.png', 'art/old/dog 10.png']);
        const html = view(files, 'in=art/old');
        assert.match(html, /<a href="\/node#files">All folders<\/a> \/ <a href="\/node\?in=art#files">art<\/a> \/ <strong>old<\/strong>/);
    });

    it('links what the hub can open, and says why not for the rest', () => {
        const html = view(files, 'in=models');
        assert.match(html, /<a href="\/node\/model\/[0-9a-f]{64}">robot\.glb<\/a>/);
        assert.doesNotMatch(html, /<a [^>]*>big\.glb/);
        assert.match(html, /big\.glb<\/td><td>3D model<br><span class="dim">Can’t be opened: larger than the hub opens \(8 MB\)/);
        assert.doesNotMatch(view(files, 'in=sound'), /<a [^>]*>hum\.kokoro/);
    });

    it('says so when a folder has gone, and shows the top', () => {
        const html = view(files, 'in=art/ol');
        assert.match(html, /isn’t on your node now/);
        assert.match(html, />models<\/a>/);
    });

    it('takes no markup from names or the address', () => {
        const odd = [file('a<b>&"/x<script>.png')];
        for (const html of [view(odd), view(odd, new URLSearchParams({ in: 'a<b>&"' }).toString()), view(odd, 'in=<script>x')]) {
            assert.doesNotMatch(html, /<script|<b>/);
        }
        assert.match(view(odd, new URLSearchParams({ in: 'a<b>&"' }).toString()), /x&lt;script&gt;\.png/);
    });

    it('shows a long folder a page at a time', () => {
        const many = Array.from({ length: PerPage + 5 }, (_, i) => file(`art/${i}.png`));
        assert.equal(view(many, 'in=art').match(/\/node\/files\//g)?.length, PerPage);
        const last = view(many, 'in=art&page=2');
        assert.equal(last.match(/\/node\/files\//g)?.length, 5);
        assert.match(last, /Page 2 of 2/);
        for (const page of ['999', '-3', 'x']) {
            assert.match(view(many, `in=art&page=${page}`), /Page [12] of 2/);
        }
    });

    it('finds files by words and by tag, wherever they are, and says what each is', () => {
        const about = (path: string, a: object) => ({ ...file(path, 'model'), about: { tags: [], ...a } });
        const some = [
            about('objects/doors/a.glb', { title: 'Blast <b>door', by: 'Eve', licence: 'CC-BY', triangles: 5312, clips: 1, tags: ['door', 'sci-fi'] }),
            about('rooms/b.glb', { tags: ['room', 'sci-fi'] }), file('art/cat.png'), { ...file('@sites/door.png'), about: { tags: ['door'] } },
        ];
        assert.deepEqual(findFiles(some, { find: 'EVE blast' }).map(f => f.path), ['objects/doors/a.glb']);
        assert.deepEqual(findFiles(some, { tag: 'sci-fi' }).length, 2);
        assert.deepEqual(findFiles(some, { tag: 'sci-fi', find: 'room' }).map(f => f.path), ['rooms/b.glb']);
        const html = view(some, 'find=eve');
        assert.match(html, /1 file with “eve”/);
        assert.match(html, /Blast &lt;b&gt;door · by Eve · CC-BY · 5,312 triangles · 1 movement</);
        assert.match(html, /in <a href="\/node\?in=objects%2Fdoors#files">objects\/doors<\/a>/);
        assert.match(view(some), /<a href="\/node\?tag=sci-fi#files">sci-fi<\/a> <span class="dim">2</);
        assert.match(view(some, 'tag=Sci+Fi'), /2 files tagged <strong>sci-fi/);
        assert.match(view(some, 'find=nowhere'), /Nothing found/);
        assert.doesNotMatch(view(some, 'find="><script>x&tag=<script>'), /<script/);
        const many = Array.from({ length: PerPage + 1 }, (_, i) => about(`art/${i}.glb`, { tags: ['neon'] }));
        assert.match(view(many, 'tag=neon'), /href="\/node\?tag=neon&amp;page=2#files">Next/);
    });

    it('is nothing when the node lists nothing', () => {
        assert.equal(view([]), '');
    });

    it('shows a model by the picture beside it, which has then no line of its own', () => {
        const [glb, png, lone, other] = [file('m/Robot.glb', 'model'), file('m/robot.png'), file('m/lone.vrm', 'model'), file('m/cat.png')];
        const some = [glb, png, lone, other, file('n/robot.png'), file('m/big.glb', 'model', 'larger than the hub opens'), file('m/big.png')];
        const html = view(some, 'in=m');
        assert.match(html, new RegExp(`<a class="node-pic" href="/node/model/${glb.sha256}" data-model="/node/files/${glb.sha256}"[^>]*><img src="/node/files/${png.sha256}"`));
        assert.match(html, new RegExp(`href="/node/model/${lone.sha256}"[^>]*><span`), 'one without a picture turns too');
        assert.doesNotMatch(html, />robot\.png</);
        assert.match(html, />cat\.png<[^]*|>big\.png</);
        assert.match(html, />big\.png</, 'as the model isn’t shown');
        assert.equal(html.match(/files\.js"/g)?.length, 1);
        assert.match(view(some, 'find=robot'), /2 files with/);
        assert.match(view(some, 'in=n'), />robot\.png</);
        assert.doesNotMatch(view(some, 'in=n'), /files\.js/);
        const one = view(some, 'file=m/Robot.glb');
        assert.match(one, /class="node-pic large"/);
        assert.match(one, /Its picture is <a href="[^"]*robot\.png#files">robot\.png/);
    });
});
