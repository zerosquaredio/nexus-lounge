//  The hub's pages drawn from its galleries (H47 step 2): a page's choices
//  in gallery order, under its headings, one tile an entry, the rest after

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Choice } from '../src/chooser_page.ts';
import { arrangeByGalleries, libraryNameOf } from '../src/gallery_pages.ts';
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
});
