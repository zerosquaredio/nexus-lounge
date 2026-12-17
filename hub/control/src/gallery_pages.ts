//  The hub's pages drawn from its galleries (H47 step 2, build_galleries.md
//  §6): a page's choices (the decks on /me/deck, the looks offered on
//  /me/look) arranged as the galleries the hub keeps list them: in their
//  order, under their headings, one tile for each entry (so one file set
//  up two ways is two tiles), with the entry's title, words, how the stage
//  shows it and the options it starts with. Entries rated mature or adult
//  stay hidden (the owner's, 2026-12-17: until people can ask to see
//  them). Choices no gallery lists follow, as they were, under "More".

import type { Choice } from './chooser_page.ts';
import type { GalleryUse } from './gallery.ts';
import type { KeptGallery, KeptGalleryModel } from './library_import.ts';

//  |choices| for a page offering what galleries list |for: use|, each
//  matched to an entry by |keyOf| (the choice's value) and |entryKey| (the
//  same for an entry; null for one this page can't offer). The first
//  |fixed| choices (the page's own: chosen for you, none) stay first
export function arrangeByGalleries(galleries: KeptGallery[], use: GalleryUse, all: Choice[], entryKey: (look: KeptGalleryModel['look']) => string | null, fixed = 0): Choice[] {
    const first = all.slice(0, fixed);
    const choices = all.slice(fixed);
    const byKey = new Map(choices.map(c => [c.value, c] as [string, Choice]));
    const listed = new Set<string>();
    const out: Choice[] = [];
    for (const g of galleries) {
        //  the heading waiting for this gallery's next entry here
        let heading: Choice['heading'] | undefined = { title: g.title, ...(g.about ? { about: g.about } : {}) };
        for (const item of g.items) {
            if ('heading' === item.kind) {
                heading = { title: item.heading, ...(item.about ? { about: item.about } : {}) };
                continue;
            }
            if (!item.for.includes(use) || 'general' !== item.rating) {
                continue;
            }
            const key = entryKey(item.look);
            const choice = key ? byKey.get(key) : undefined;
            if (!choice) {
                continue;
            }
            //  a tile of its own, as the entry says; the page's own words
            //  where the entry has none
            const tile: Choice = {
                ...choice,
                title: item.title,
                ...(item.words ? { words: item.words } : {}),
                ...(Object.keys(item.show).length ? { show: item.show } : {}),
                ...(item.options ? { preset: item.options } : {}),
                //  the one chosen now, once: on its first tile
                current: choice.current && !listed.has(choice.value),
                ...(heading ? { heading } : {}),
            };
            heading = undefined;
            listed.add(choice.value);
            out.push(tile);
        }
    }
    if (!out.length) {
        return all;
    }
    const rest = choices.filter(c => !listed.has(c.value));
    return [...first, ...out, ...rest.map((c, i) => (0 === i ? { ...c, heading: { title: 'More' } } : c))];
}

//  A gallery entry's library name: the variant it became, or a library
//  name it names (library:NAME, library:NAME#N); null for anything else
export function libraryNameOf(look: KeptGalleryModel['look']): string | null {
    if ('library' in look) {
        return look.library;
    }
    if ('ref' in look && look.ref.startsWith('library:')) {
        return look.ref.slice(8).replace(/#\d+$/, '');
    }
    return null;
}
