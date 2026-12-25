//  "Your node" (node_page.ts): its files as folders

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NodeFile, NodeForm } from '../src/node_files.ts';
import { inFolder, nodeFilesView, PerPage } from '../src/node_page.ts';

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

    it('is nothing when the node lists nothing', () => {
        assert.equal(view([]), '');
    });
});
