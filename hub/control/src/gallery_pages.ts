//  The hub's pages drawn from its galleries (H47 step 2, build_galleries.md
//  §6): a page's choices (the decks on /me/deck, the looks offered on
//  /me/look) arranged as the galleries the hub keeps list them: in their
//  order, under their headings, one tile for each entry (so one file set
//  up two ways is two tiles), with the entry's title, words, how the stage
//  shows it and the options it starts with. Entries rated mature or adult
//  stay hidden (the owner's, 2026-12-17: until people can ask to see
//  them). Choices no gallery lists follow, as they were, under "More".

import { Chooser, type Choice } from './chooser_page.ts';
import { assetUrl, type HubLooks, type LibraryCredit } from './looks.ts';
import { galleryPath, isReference, type Gallery, type GalleryUse } from './gallery.ts';
import type { KeptGallery, KeptGalleryModel } from './library_import.ts';

//  |choices| for a page offering what galleries list |for: use| (null: a
//  page that shows all, whatever each is for), each
//  matched to an entry by |keyOf| (the choice's value) and |entryKey| (the
//  same for an entry; null for one this page can't offer). The first
//  |fixed| choices (the page's own: chosen for you, none) stay first
export function arrangeByGalleries(galleries: KeptGallery[], use: GalleryUse | null, all: Choice[], entryKey: (look: KeptGalleryModel['look']) => string | null, fixed = 0): Choice[] {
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
            if ((use && !item.for.includes(use)) || 'general' !== item.rating) {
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

//  The library names the galleries list, in their order (each once): for
//  lists that follow them (the build panel's looks)
export function galleryNameOrder(galleries: KeptGallery[]): string[] {
    const out: string[] = [];
    for (const g of galleries) {
        for (const item of g.items) {
            const name = 'model' === item.kind && 'general' === item.rating ? libraryNameOf(item.look) : null;
            if (name && !out.includes(name)) {
                out.push(name);
            }
        }
    }
    return out;
}

//  ── Browsing the hub's library (/space/library) ──────────────────────

//  a page that only shows: no form, each picture without scripts a link
//  to its file
export const LibraryBrowser = new Chooser({ path: null, field: 'show', choose: '', chosen: '', current: '' });

//  a credit's line and source, as a tile shows them
const tileCredit = (c: LibraryCredit | undefined) =>
    c ? { credit: `${c.text}${c.licence ? `, ${c.licence}` : ''}`, ...(c.url ? { source: c.url } : {}) } : {};
//  a model's title: its credit's, before "by", else the given
const titleOf = (c: LibraryCredit | undefined, otherwise: string) => {
    const at = c?.text.lastIndexOf(' by ') ?? -1;
    return (at > 0 ? c!.text.slice(0, at).trim() : '') || otherwise;
};

//  Everything the hub's library shows: each reviewed model of each name
//  ("NAME#N"), then each look offered to people ("offer:SHA"); none
//  blocked
export function libraryChoices(looks: HubLooks, blocked?: (sha256: string) => boolean): Choice[] {
    const out: Choice[] = [];
    for (const l of looks.library()) {
        for (const v of l.variants) {
            if ('model' !== v.kind || 'reviewed' !== v.status || blocked?.(v.sha256)) {
                continue;
            }
            out.push({
                value: `${l.name}#${v.n}`,
                title: titleOf(v.credit, l.variants.length > 1 ? `${l.name} ${v.n}` : l.name),
                words: v.words,
                ...(v.icon ? { picture: assetUrl(v.icon.sha256) } : {}),
                model: assetUrl(v.sha256),
                open: assetUrl(v.sha256),
                ...tileCredit(v.credit),
                current: false,
            });
        }
    }
    for (const o of looks.offered()) {
        if (blocked?.(o.sha256)) {
            continue;
        }
        out.push({
            value: `offer:${o.sha256}`,
            title: o.title,
            words: 'a look people may wear',
            ...(o.icon ? { picture: assetUrl(o.icon.sha256) } : {}),
            model: assetUrl(o.sha256),
            open: assetUrl(o.sha256),
            ...tileCredit(o.credit),
            current: false,
        });
    }
    return out;
}

//  A gallery entry's key among libraryChoices: its variant, a library
//  name it names (its default, without a number), or an offered look
export function libraryKeyOf(looks: HubLooks): (look: KeptGalleryModel['look']) => string | null {
    return look => {
        if ('library' in look) {
            return `${look.library}#${look.n}`;
        }
        if ('offered' in look) {
            return `offer:${look.offered}`;
        }
        const m = /^library:(.+?)(?:#(\d+))?$/.exec(look.ref);
        if (!m) {
            return null;
        }
        const n = m[2] ? Number(m[2]) : looks.variant(m[1]!)?.name.default;
        return undefined === n ? null : `${m[1]}#${n}`;
    };
}

//  ── A node's gallery, read where it is (/me/models) ──────────────────

//  A gallery read from a node, as a kept one for arranging: each model
//  named by its file's hash (|hashOf| its path; a hash: reference as it
//  is), and one whose file the person can't open (not there, not shared
//  with them, the node away) left out without a word (the owner's,
//  2026-12-17)
export function keptFromGallery(g: Gallery, name: string, hashOf: (path: string) => string | null): KeptGallery {
    const items: KeptGallery['items'] = [];
    for (const item of g.items) {
        if ('heading' === item.kind) {
            items.push({ kind: 'heading', heading: item.heading, ...(item.about ? { about: item.about } : {}) });
            continue;
        }
        const sha = isReference(item.model) ? (item.model.startsWith('hash:') ? item.model.slice(5) : null) : hashOf(galleryPath(g, item.model));
        if (!sha) {
            continue;
        }
        items.push({
            kind: 'model',
            title: item.title,
            ...(item.words ? { words: item.words } : {}),
            for: item.for,
            rating: item.rating,
            tags: item.tags,
            ...(item.options ? { options: item.options } : {}),
            show: Object.fromEntries(Object.entries(item.show).filter(([k, v]) => 'backdrop' !== k || String(v).startsWith('#'))),
            look: { ref: `hash:${sha}` },
        });
    }
    return { name, title: g.title, ...(g.about ? { about: g.about } : {}), show: {}, items, importedAt: '', from: name };
}
