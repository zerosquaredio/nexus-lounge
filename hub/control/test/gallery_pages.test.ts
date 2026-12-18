//  The hub's pages drawn from its galleries (H47 step 2): a page's choices
//  in gallery order, under its headings, one tile an entry, the rest after

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Choice } from '../src/chooser_page.ts';
import { arrangeByGalleries, arrangeItems, galleryNameOrder, keptFromGallery, libraryChoices, libraryKeyOf, libraryNameOf } from '../src/gallery_pages.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HubLooks, libraryOf, lookLimits } from '../src/looks.ts';
import { makeConfig } from '../src/config.ts';
import { box, buildGlb } from './glb.ts';
import { manifestGallery } from '../src/board_manifests.ts';
import { filesSource, readGallery } from '../src/gallery.ts';
import { DeckChooser } from '../src/deck_page.ts';
import type { KeptGallery } from '../src/library_import.ts';

const choice = (value: string, current = false): Choice => ({ value, title: value, words: `${value}'s words`, current });
const deckKey = (look: { library: string } | { offered: string } | { ref: string }) => ('library' in look ? look.library : null);

const gallery: KeptGallery = {
    name: 'decks',
    title: 'Decks',
    about: 'Things to carry.',
    show: { backdrop: '#000000' },
    importedAt: '2026-12-17T00:00:00.000Z',
    from: 'gallery.hjson',
    items: [
        { kind: 'heading', heading: 'Hovering' },
        { kind: 'model', title: 'Core', words: 'a core', for: ['deck'], rating: 'general', tags: [], show: { glow: 2 }, look: { library: 'cyberdeck - hovering 2', n: 1 } },
        { kind: 'model', title: 'Orb', for: ['deck'], rating: 'general', tags: [], show: {}, look: { library: 'cyberdeck - hovering 1', n: 1 } },
        { kind: 'model', title: 'Spiky', for: ['deck'], rating: 'mature', tags: [], show: {}, look: { library: 'cyberdeck - hovering 3', n: 1 } },
        { kind: 'model', title: 'A thing', for: ['thing'], rating: 'general', tags: [], show: {}, look: { library: 'lamp', n: 1 } },
        { kind: 'model', title: 'Gone', for: ['deck'], rating: 'general', tags: [], show: {}, look: { library: 'cyberdeck - hovering 9', n: 1 } },
        { kind: 'heading', heading: 'At the hip' },
        { kind: 'model', title: 'Pad', for: ['deck'], rating: 'general', tags: [], show: {}, options: { Screen: 'On' }, look: { library: 'cyberdeck - hip worn 1', n: 1 } },
        { kind: 'model', title: 'Pad, again', for: ['deck'], rating: 'general', tags: [], show: {}, options: { Screen: 'Off' }, look: { library: 'cyberdeck - hip worn 1', n: 1 } },
    ],
};

describe('pages from galleries', () => {
    it('puts the choices in gallery order, under its headings, the rest after', () => {
        const page = [choice('auto'), choice('none'), choice('cyberdeck - hovering 1'), choice('cyberdeck - hovering 2'), choice('cyberdeck - hovering 3'), choice('cyberdeck - hip worn 1', true), choice('cyberdeck - hip worn 2')];
        const out = arrangeByGalleries([gallery], 'deck', page, deckKey, 2);
        assert.deepEqual(
            out.map(c => `${c.heading ? `[${c.heading.title}] ` : ''}${c.title}`),
            ['auto', 'none', '[Hovering] Core', 'Orb', '[At the hip] Pad', 'Pad, again', '[More] cyberdeck - hovering 3', 'cyberdeck - hip worn 2']
        );
        //  each tile as its entry says: its words, show and options; the
        //  page's own words where the entry has none
        assert.equal(out[2]!.words, 'a core');
        assert.deepEqual(out[2]!.show, { glow: 2 });
        assert.equal(out[3]!.words, "cyberdeck - hovering 1's words");
        assert.deepEqual(out[4]!.preset, { Screen: 'On' });
        assert.deepEqual(out[5]!.preset, { Screen: 'Off' });
        //  one file twice is two tiles of one choice; the one chosen now
        //  marked once
        assert.equal(out[4]!.value, out[5]!.value);
        assert.equal(out[4]!.current, true);
        assert.equal(out[5]!.current, false);
        //  a mature entry is hidden from the gallery's order (it's still a
        //  choice on the page, after)
        assert.ok(!out.slice(2, 6).some(c => 'cyberdeck - hovering 3' === c.value));
    });

    it("takes the gallery's own title as the first heading where it has none", () => {
        const noHeading: KeptGallery = { ...gallery, items: gallery.items.slice(1, 3) };
        const out = arrangeByGalleries([noHeading], 'deck', [choice('cyberdeck - hovering 1'), choice('cyberdeck - hovering 2')], deckKey);
        assert.deepEqual(out[0]!.heading, { title: 'Decks', about: 'Things to carry.' });
    });

    it('leaves a page as it was where no gallery lists anything for it', () => {
        const page = [choice('auto'), choice('offer:abc')];
        assert.deepEqual(arrangeByGalleries([gallery], 'look', page, look => ('offered' in look ? `offer:${look.offered}` : null), 1), page);
        assert.deepEqual(arrangeByGalleries([], 'deck', page, deckKey), page);
    });

    it('draws headings on the strip, and each tile\'s show and preset for the stage', () => {
        const page = [choice('auto'), choice('cyberdeck - hovering 2'), choice('cyberdeck - hip worn 1')];
        const html = DeckChooser.page('<p>Intro</p>', arrangeByGalleries([gallery], 'deck', page, deckKey, 1));
        assert.match(html, /<li class="chooser-heading"><h3>Hovering<\/h3><\/li>\n<li><form/);
        //  the headings under one of their own (design pass step 4)
        assert.match(html, /<h2 class="sr">The choices<\/h2>\n<ul class="chooser-strip">/);
        assert.match(html, /data-title="Core"[^>]*data-show="\{&quot;glow&quot;:2\}"/);
        assert.match(html, /data-title="Pad"[^>]*data-preset="\{&quot;Screen&quot;:&quot;On&quot;\}"/);
        //  a heading's words escaped as any text
        const odd: KeptGallery = { ...gallery, items: [{ kind: 'heading', heading: '<b>Bold</b>' }, ...gallery.items.slice(1, 2)] };
        assert.match(DeckChooser.page('', arrangeByGalleries([odd], 'deck', page, deckKey, 1)), /<h3>&lt;b&gt;Bold&lt;\/b&gt;<\/h3>/);
    });

    it('matches an entry naming a library name to its choice', () => {
        assert.equal(libraryNameOf({ ref: 'library:cyberdeck - hip worn 1' }), 'cyberdeck - hip worn 1');
        assert.equal(libraryNameOf({ ref: 'library:cyberdeck - hip worn 1#2' }), 'cyberdeck - hip worn 1');
        assert.equal(libraryNameOf({ ref: `hash:${'a'.repeat(64)}` }), null);
        assert.equal(libraryNameOf({ offered: 'abc' }), null);
        const byRef: KeptGallery = { ...gallery, items: [{ kind: 'model', title: 'First pad', for: ['deck'], rating: 'general', tags: [], show: {}, look: { ref: 'library:cyberdeck - hip worn 1' } }] };
        assert.equal(arrangeByGalleries([byRef], 'deck', [choice('cyberdeck - hip worn 1')], libraryNameOf)[0]!.title, 'First pad');
    });

    it("lists the library to browse, and orders the build panel's looks as the galleries do", () => {
        const dir = mkdtempSync(join(tmpdir(), 'gallery-pages-'));
        try {
            const looks = new HubLooks(join(dir, 'looks'), () => lookLimits(makeConfig({ domain: 'hub.test' }).assets.boardFiles.maxBytes));
            const glb = (w: number) => buildGlb({ meshes: [{ primitives: [box(w, 0.5, 0.5)] }], nodes: [{ mesh: 0 }] });
            const credit = (text: string) => ({ text, licence: 'CC0-1.0' });
            for (const [name, w] of [['armchair', 0.8], ['bench', 1.2], ['crate', 0.6]] as [string, number][]) {
                looks.addVariant(name, glb(w), { words: `a ${name}`, about: `a ${name}`, suits: ['decoration'], tags: [], credit: credit(`${name} model by Maker`), by: 'hubctl', reviewed: true });
            }
            const offered = looks.offer(glb(0.4), 'A figure', 'figure.glb', credit('A figure by Kenney'));
            const all = libraryChoices(looks);
            assert.deepEqual(all.map(c => c.value), ['armchair#1', 'bench#1', 'crate#1', `offer:${offered.sha256}`]);
            assert.equal(all[0]!.title, 'armchair model', "its title from its credit's");
            assert.match(all[0]!.model!, /^\/assets\/[0-9a-f]{64}$/);
            //  a blocked file isn't shown
            assert.equal(libraryChoices(looks, sha => sha === offered.sha256).length, 3);
            //  laid out by a gallery naming them several ways
            const g: KeptGallery = {
                ...gallery,
                items: [
                    { kind: 'heading', heading: 'Seats' },
                    { kind: 'model', title: 'The bench', for: ['thing'], rating: 'general', tags: [], show: {}, look: { library: 'bench', n: 1 } },
                    { kind: 'model', title: 'The chair', for: ['thing'], rating: 'general', tags: [], show: {}, look: { ref: 'library:armchair' } },
                    { kind: 'model', title: 'Wear me', for: ['look'], rating: 'general', tags: [], show: {}, look: { offered: offered.sha256 } },
                ],
            };
            const laid = arrangeByGalleries([g], null, all, libraryKeyOf(looks));
            assert.deepEqual(laid.map(c => `${c.heading ? `[${c.heading.title}] ` : ''}${c.title}`), ['[Seats] The bench', 'The chair', 'Wear me', '[More] crate model']);
            //  the build panel's list: the galleries' names first, the rest after
            assert.deepEqual(galleryNameOrder([g]), ['bench', 'armchair']);
            const lib = libraryOf(looks, undefined, () => galleryNameOrder([g]));
            assert.deepEqual(lib.libraryList().map(l => l.name), ['bench', 'armchair', 'crate']);
            assert.deepEqual(libraryOf(looks).libraryList().map(l => l.name), ['armchair', 'bench', 'crate'], 'without galleries, as before');
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("reads a board's gallery from its manifest, and lays out its models by it (leaf 1.2)", () => {
        const h = (c: string) => c.repeat(64);
        const manifest = {
            files: [
                { sha256: h('a'), size: 10, kind: 'gallery', path: 'gallery.hjson' },
                { sha256: h('b'), size: 10, kind: 'gallery', path: 'room/gallery.hjson' },
                { sha256: h('c'), size: 10, kind: 'model', path: 'room/sofa.glb' },
                { sha256: h('d'), size: 10, kind: 'model', path: 'door.glb' },
                { sha256: h('e'), size: 10, kind: 'model', path: '../outside.glb' },
                { sha256: h('f'), size: 10, kind: 'gallery', path: '/etc/gallery.hjson' },
                { sha256: h('9'), size: 10, kind: 'model' },
            ],
        };
        const g = manifestGallery(manifest)!;
        assert.equal(g.top, 'gallery.hjson', 'the first gallery file named');
        assert.deepEqual(g.files.map(f => f.path), ['gallery.hjson', 'room/gallery.hjson'], 'none above the gallery\'s folder');
        assert.deepEqual([...g.models], [['room/sofa.glb', h('c')], ['door.glb', h('d')]]);
        assert.equal(manifestGallery({ files: [{ sha256: h('c'), size: 1, kind: 'model', path: 'x.glb' }] }), null, 'no gallery file, no gallery');
        //  read from the files, and the board's models laid out by it
        const files = new Map([
            ['gallery.hjson', Buffer.from('{\n title: The board\n items: [\n  {\n   model: door.glb\n   title: The door\n  }\n  { include: "room/gallery.hjson", heading: "The room" }\n ]\n}')],
            ['room/gallery.hjson', Buffer.from('{\n items: [\n  {\n   model: sofa.glb\n   title: A sofa\n   words: soft and red\n  }\n ]\n}')],
        ]);
        const kept = keptFromGallery(readGallery(g.top, filesSource(g.top, files)), 'test', path => g.models.get(path) ?? null);
        type Item = { raw: string; name: string; words: string; heading?: { title: string } };
        const items: Item[] = [
            { raw: h('c'), name: 'sofa', words: 'a sofa' },
            { raw: h('7'), name: 'lamp', words: 'a lamp' },
            { raw: h('d'), name: 'door', words: 'a door' },
        ];
        const laid = arrangeItems<Item>([kept], null, items, i => i.raw, look => ('ref' in look ? look.ref.slice(5) : null), (i, e, heading) => ({ ...i, name: e.title, ...(e.words ? { words: e.words } : {}), ...(heading ? { heading } : {}) }), i => ({ ...i, heading: { title: 'More' } }));
        assert.deepEqual(laid.map(i => `${i.heading ? `[${i.heading.title}] ` : ''}${i.name}: ${i.words}`), ['[The board] The door: a door', '[The room] A sofa: soft and red', '[More] lamp: a lamp']);
    });
});
