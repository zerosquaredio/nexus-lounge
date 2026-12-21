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

//  Items of any kind arranged by galleries: those an entry names (by
//  |keyOf| an item, |entryKey| an entry; null: one this page can't show),
//  in gallery order, each made as |made| says from the item, its entry and
//  the heading it starts (the gallery's title before its first entry where
//  it gives none), once for each entry; then the rest, as they were, the
//  first starting "More" (or, with |restOf|, as it makes them: a page's own
//  headings for what no gallery lists, used with no galleries too). The
//  first |fixed| items stay first. Entries for another |use| (null: any),
//  or rated mature or adult, aren't laid out
export function arrangeItems<T>(
    galleries: KeptGallery[],
    use: GalleryUse | null,
    all: T[],
    keyOf: (item: T) => string,
    entryKey: (look: KeptGalleryModel['look']) => string | null,
    made: (item: T, entry: KeptGalleryModel, heading: { title: string; about?: string } | undefined, again: boolean) => T,
    more: (item: T) => T,
    fixed = 0,
    restOf?: (rest: T[]) => T[]
): T[] {
    const first = all.slice(0, fixed);
    const rest0 = all.slice(fixed);
    const byKey = new Map(rest0.map(c => [keyOf(c), c] as [string, T]));
    const listed = new Set<string>();
    const out: T[] = [];
    for (const g of galleries) {
        let heading: { title: string; about?: string } | undefined = { title: g.title, ...(g.about ? { about: g.about } : {}) };
        for (const item of g.items) {
            if ('heading' === item.kind) {
                heading = { title: item.heading, ...(item.about ? { about: item.about } : {}) };
                continue;
            }
            if ((use && !item.for.includes(use)) || 'general' !== item.rating) {
                continue;
            }
            const key = entryKey(item.look);
            const found = null === key ? undefined : byKey.get(key);
            if (null === key || !found) {
                continue;
            }
            out.push(made(found, item, heading, listed.has(key)));
            heading = undefined;
            listed.add(key);
        }
    }
    if (!out.length) {
        return restOf ? [...first, ...restOf(rest0)] : all;
    }
    const rest = rest0.filter(c => !listed.has(keyOf(c)));
    return [...first, ...out, ...(restOf ? restOf(rest) : rest.map((c, i) => (0 === i ? more(c) : c)))];
}

//  |choices| for a page offering what galleries list |for: use| (null: a
//  page that shows all, whatever each is for), each matched to an entry by
//  its value and |entryKey|: a tile of its own for each entry, with the
//  entry's title, words, show and options (the page's own words where the
//  entry gives none; the one chosen now marked on its first tile). The
//  first |fixed| choices (the page's own: chosen for you, none) stay first;
//  |restOf| heads those no gallery lists (arrangeItems)
export function arrangeByGalleries(
    galleries: KeptGallery[],
    use: GalleryUse | null,
    all: Choice[],
    entryKey: (look: KeptGalleryModel['look']) => string | null,
    fixed = 0,
    restOf?: (rest: Choice[]) => Choice[]
): Choice[] {
    return arrangeItems(
        galleries,
        use,
        all,
        c => c.value,
        entryKey,
        (choice, item, heading, again) => ({
            ...choice,
            title: item.title,
            ...(item.words ? { words: item.words } : {}),
            ...(Object.keys(item.show).length ? { show: item.show } : {}),
            ...(item.options ? { preset: item.options } : {}),
            current: choice.current && !again,
            ...(heading ? { heading } : {}),
        }),
        c => ({ ...c, heading: { title: 'More' } }),
        fixed,
        restOf
    );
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
            items.push({ kind: 'heading', heading: item.heading, ...(item.about ? { about: item.about } : {}), level: item.level });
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
