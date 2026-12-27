//  Adding to the hub's own library and offered looks from a list, by the
//  admin (hubctl): `library import` (a library.json), `look import` (a
//  figures.json) and `gallery import` (a gallery tree, gallery.ts) all come
//  here, so each adds the same way. Every file is checked as the library
//  checks any (HubLooks); what's there already is kept, its file put right
//  where it changed (the hub's own, never a builder's), and its credit,
//  height and picture for the map set as the list says now.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { keepWhole } from './kept_files.ts';
import { galleryPath, isReference, type Gallery, type GalleryModel, type GalleryShow } from './gallery.ts';
import { HipDeck, HoverDeck, type HubLooks, type LibraryCredit } from './looks.ts';

//  one variant of a library name, its files given whole
export interface ImportVariant {
    file: string;
    words: string;
    colour?: string;
    metres?: number;
    //  in metres (H46)
    height?: number;
    level?: string;
    made?: string;
    icon?: string;
    //  a model's lighter version made by hand, for Low
    low?: string;
    credit: LibraryCredit;
}

export interface ImportName {
    name: string;
    about?: string;
    suits?: string[];
    tags?: string[];
    default?: number;
    variants: ImportVariant[];
}

//  a look offered to people, its files given whole
export interface ImportFigure {
    file: string;
    title: string;
    icon?: string;
    credit?: LibraryCredit;
}

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

//  Library names and their variants: each added that isn't there (by its
//  words), the rest kept. Says how many, and where each variant went, in
//  order: { name, n }
export function importLibrary(looks: HubLooks, names: ImportName[]) {
    let added = 0;
    let kept = 0;
    let updated = 0;
    let icons = 0;
    let heights = 0;
    let lows = 0;
    let credits = 0;
    const setLow = (name: string, n: number, file: string): void => {
        const before = looks.variant(name, n)?.variant.low?.sha256;
        if (looks.setLow(name, n, readFileSync(file))!.sha256 !== before) {
            lows++;
        }
    };
    const placed: { name: string; n: number }[] = [];
    for (const n of names) {
        for (const v of n.variants) {
            const body = readFileSync(v.file);
            const had = looks.variant(n.name)?.name.variants ?? [];
            const same = had.find(x => x.words === v.words);
            const cm = v.height ? Math.round(v.height * 100) : null;
            if (same) {
                kept++;
                if ('hubctl' === same.by && same.sha256 !== looks.replaceVariant(n.name, same.n, body).sha256) {
                    updated++;
                }
                //  and its credit: a file changed may need another (CC BY asks
                //  that changes are said)
                if ('hubctl' === same.by && v.credit && looks.setVariantCredit(n.name, same.n, v.credit)) {
                    credits++;
                }
                //  and its height (H46), as the list says now
                if ('hubctl' === same.by && 'model' === same.kind && looks.setHeight(n.name, same.n, cm)) {
                    heights++;
                }
                if (v.icon) {
                    const icon = readFileSync(v.icon);
                    if (same.icon?.sha256 !== sha256(icon)) {
                        looks.setIcon({ name: n.name, n: same.n }, icon);
                        icons++;
                    }
                }
                if (v.low && 'hubctl' === same.by) {
                    setLow(n.name, same.n, v.low);
                }
                placed.push({ name: n.name, n: same.n });
                continue;
            }
            const made = looks.addVariant(n.name, body, {
                words: v.words,
                about: n.about ?? n.name,
                suits: n.suits ?? [],
                tags: n.tags ?? [],
                ...(v.colour ? { colour: v.colour } : {}),
                ...(v.metres ? { metres: v.metres } : {}),
                ...(cm ? { heightCm: cm } : {}),
                ...(v.level ? { level: v.level } : {}),
                ...(v.made ? { made: v.made } : {}),
                credit: v.credit,
                by: 'hubctl',
                reviewed: true,
            });
            if (v.icon) {
                looks.setIcon({ name: n.name, n: made.n }, readFileSync(v.icon));
                icons++;
            }
            if (v.low) {
                setLow(n.name, made.n, v.low);
            }
            added++;
            placed.push({ name: n.name, n: made.n });
        }
        if (n.default && looks.variant(n.name, n.default)) {
            looks.reviewVariant(n.name, n.default, 'default');
        }
    }
    return { added, kept, updated, icons, heights, lows, credits, placed };
}

//  Looks offered to people: each offered that isn't yet (by its file, as
//  |check| names it), its credit and picture for the map set as given.
//  Says how many, and each look's file in order
export function importFigures(looks: HubLooks, figures: ImportFigure[], check: (body: Buffer) => string) {
    let offered = 0;
    let icons = 0;
    let credits = 0;
    const shas: string[] = [];
    for (const f of figures) {
        const body = readFileSync(f.file);
        const sha = check(body);
        if (!looks.offered().some(o => o.sha256 === sha)) {
            looks.offer(body, f.title, f.file.split(/[\\/]/).pop() ?? f.file, f.credit);
            offered++;
        } else if (f.credit && JSON.stringify(looks.offered().find(o => o.sha256 === sha)?.credit) !== JSON.stringify(f.credit)) {
            looks.setCredit(sha, f.credit);
            credits++;
        }
        if (f.icon) {
            const icon = readFileSync(f.icon);
            const had = looks.offered().find(o => o.sha256 === sha)?.icon;
            if (!had || had.sha256 !== sha256(icon)) {
                looks.setIcon({ offered: sha }, icon);
                icons++;
            }
        }
        shas.push(sha);
    }
    return { offered, icons, credits, shas };
}

//  ── A gallery tree into the library (H47, build_galleries.md §6) ──────

//  A model entry's credit as the library keeps one: "Title by Maker (what
//  was changed)"; its licence as written, else "unknown"
export function libraryCreditOf(m: GalleryModel): LibraryCredit | undefined {
    const c = m.credit;
    if (!c) {
        return undefined;
    }
    return {
        text: c.text ?? `${m.title} by ${c.by}${c.changes ? ` (${c.changes})` : ''}`,
        licence: c.licence ?? 'unknown',
        ...(c.url ? { url: c.url } : {}),
        ...(c.licenceUrl ? { licenceUrl: c.licenceUrl } : {}),
    };
}

//  Where each of a gallery's models goes: a look people may wear is
//  offered; the rest are library variants, under the name the entry gives,
//  else a deck's name by its kind and place in the gallery
//  ("cyberdeck - hovering 1" is the first hovering deck, so the gallery's
//  order is the decks' order and default), else its id or title. A
//  reference (hash:, library:) is the hub's already and isn't added
//  (where: for each item, its library name and its variant's place among
//  that name's, an offered look's place, or a reference)
type Where = { library: string; v: number } | { figure: number } | { ref: string } | null;
export function planGalleryImport(g: Gallery): { names: ImportName[]; figures: ImportFigure[]; where: Where[] } {
    const names = new Map<string, ImportName>();
    const figures: ImportFigure[] = [];
    const where: Where[] = [];
    const decks: Record<string, number> = {};
    //  one file listed more than once (set up differently each time) is
    //  one look, or one variant, as its first entry says: each entry keeps
    //  its own tile, but not its own credit or words in the library
    const figureOf = new Map<string, number>();
    const variantOf = new Map<string, { library: string; v: number }>();
    for (const item of g.items) {
        if ('model' !== item.kind) {
            where.push(null);
            continue;
        }
        if (isReference(item.model)) {
            where.push({ ref: item.model });
            continue;
        }
        const credit = libraryCreditOf(item);
        if (item.for.includes('look') && figureOf.has(item.model)) {
            where.push({ figure: figureOf.get(item.model)! });
            continue;
        }
        if (!item.for.includes('look') && variantOf.has(item.model)) {
            where.push(variantOf.get(item.model)!);
            continue;
        }
        if (item.for.includes('look')) {
            figureOf.set(item.model, figures.length);
            figures.push({ file: item.model, title: item.title, ...(item.picture ? { icon: item.picture } : {}), ...(credit ? { credit } : {}) });
            where.push({ figure: figures.length - 1 });
            continue;
        }
        let name = item.name;
        if (!name && item.for.includes('deck')) {
            const kind = item.deck ?? 'hovering';
            decks[kind] = (decks[kind] ?? 0) + 1;
            name = `${'hip' === kind ? HipDeck : 'forearm' === kind ? 'cyberdeck - forearm' : HoverDeck} ${decks[kind]}`;
        }
        name ??= item.id ?? item.title.toLowerCase();
        const n = names.get(name) ?? { name, about: item.words ?? item.title, suits: ['decoration'], tags: item.tags, variants: [] };
        n.variants.push({ file: item.model, words: item.words ?? item.title, ...(item.height ? { height: item.height } : {}), ...(item.picture ? { icon: item.picture } : {}), credit: credit ?? { text: item.title, licence: 'unknown' } });
        names.set(name, n);
        const at = { library: name, v: n.variants.length - 1 };
        variantOf.set(item.model, at);
        where.push(at);
    }
    return { names: [...names.values()], figures, where };
}

//  A gallery as the hub keeps it once imported, for its pages to show
//  (§6): its items in order, each model pointing at what it became in the
//  library (a variant, an offered look, or a reference as written)
export interface KeptGalleryModel {
    kind: 'model';
    title: string;
    words?: string;
    for: GalleryModel['for'];
    deck?: GalleryModel['deck'];
    rating: GalleryModel['rating'];
    tags: string[];
    id?: string;
    height?: number;
    facing?: number;
    options?: Record<string, string>;
    show: GalleryShow;
    look: { library: string; n: number } | { offered: string } | { ref: string };
}

export interface KeptGallery {
    name: string;
    title: string;
    about?: string;
    by?: string;
    show: GalleryShow;
    //  (a heading's level: how deep it is, as the gallery's; none kept
    //  before 2026-12-21 reads as 0)
    items: ({ kind: 'heading'; heading: string; about?: string; level?: number } | KeptGalleryModel)[];
    importedAt: string;
    //  the top file, as the admin gave it
    from: string;
}

//  a backdrop picture is a file on the admin's machine, not yet a library
//  picture: colours only, for now
function keptShow(show: GalleryShow): GalleryShow {
    const { backdrop, ...rest } = show;
    return backdrop && backdrop.startsWith('#') ? { ...rest, backdrop } : rest;
}

//  The galleries the hub keeps, one file each, by name (`galleries/`)
export class HubGalleries {
    readonly dir: string;

    constructor(dir: string) {
        this.dir = dir;
    }

    static nameOf(given: string): string {
        const name = given.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
        if (!name) {
            throw new Error('a gallery needs a name: letters or numbers');
        }
        return name;
    }

    list(): KeptGallery[] {
        if (!existsSync(this.dir)) {
            return [];
        }
        return readdirSync(this.dir)
            .filter(f => f.endsWith('.json'))
            .sort()
            .map(f => JSON.parse(readFileSync(join(this.dir, f), 'utf8')) as KeptGallery);
    }

    get(name: string): KeptGallery | null {
        const file = join(this.dir, `${HubGalleries.nameOf(name)}.json`);
        return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as KeptGallery) : null;
    }

    put(kept: KeptGallery): void {
        mkdirSync(this.dir, { recursive: true });
        const file = join(this.dir, `${kept.name}.json`);
        keepWhole(file, `${JSON.stringify(kept, null, 1)}\n`);
    }

    remove(name: string): boolean {
        const file = join(this.dir, `${HubGalleries.nameOf(name)}.json`);
        if (!existsSync(file)) {
            return false;
        }
        rmSync(file);
        return true;
    }
}

//  A gallery tree imported: its models added (importLibrary,
//  importFigures) and the gallery kept under |name|. Says what happened
export function importGallery(looks: HubLooks, galleries: HubGalleries, g: Gallery, name: string, check: (body: Buffer) => string, now = new Date()) {
    const plan = planGalleryImport(g);
    const library = importLibrary(looks, plan.names);
    const figures = importFigures(looks, plan.figures, check);
    //  each library name's variants, in the order they were placed
    const placedByName = new Map<string, { name: string; n: number }[]>();
    for (const p of library.placed) {
        placedByName.set(p.name, [...(placedByName.get(p.name) ?? []), p]);
    }
    const items: KeptGallery['items'] = [];
    g.items.forEach((item, i) => {
        if ('heading' === item.kind) {
            items.push({ kind: 'heading', heading: item.heading, ...(item.about ? { about: item.about } : {}), level: item.level });
            return;
        }
        const w = plan.where[i];
        let look: KeptGalleryModel['look'];
        if (w && 'library' in w) {
            const p = placedByName.get(w.library)?.[w.v];
            if (!p) {
                return;
            }
            look = { library: p.name, n: p.n };
        } else if (w && 'figure' in w) {
            look = { offered: figures.shas[w.figure]! };
        } else if (w && 'ref' in w) {
            look = { ref: w.ref };
        } else {
            return;
        }
        items.push({
            kind: 'model',
            title: item.title,
            ...(item.words ? { words: item.words } : {}),
            for: item.for,
            ...(item.deck ? { deck: item.deck } : {}),
            rating: item.rating,
            tags: item.tags,
            ...(item.id ? { id: item.id } : {}),
            ...(item.height ? { height: item.height } : {}),
            ...(undefined !== item.facing ? { facing: item.facing } : {}),
            ...(item.options ? { options: item.options } : {}),
            show: keptShow(item.show),
            look,
        });
    });
    const kept: KeptGallery = {
        name,
        title: g.title,
        ...(g.about ? { about: g.about } : {}),
        ...(g.by ? { by: g.by } : {}),
        show: keptShow(g.show),
        items,
        importedAt: now.toISOString(),
        from: g.files[0]!,
    };
    galleries.put(kept);
    return { library, figures, kept, models: g.items.filter(i => 'model' === i.kind).map(m => galleryPath(g, (m as GalleryModel).model)) };
}

//  ── Today's lists as galleries (build_galleries.md §6) ────────────────

//  a value written so HJSON reads it back as it was (every word quoted)
const q = (v: unknown): string => JSON.stringify(v);

//  the maker's name out of a whole credit line ("Cyber Core by Tycho")
const makerOf = (text: string): string => {
    const at = text.lastIndexOf(' by ');
    return (at >= 0 ? text.slice(at + 4) : text).replace(/\s*\(.*\)\s*$/, '').trim() || text;
};

function creditText(c: LibraryCredit | undefined, indent: string): string[] {
    if (!c) {
        return [];
    }
    return [
        `${indent}credit: {`,
        `${indent}  by: ${q(makerOf(c.text))}`,
        `${indent}  text: ${q(c.text)}`,
        ...(c.url ? [`${indent}  url: ${q(c.url)}`] : []),
        `${indent}  licence: ${q(c.licence)}`,
        ...(c.licenceUrl ? [`${indent}  licenceUrl: ${q(c.licenceUrl)}`] : []),
        `${indent}}`,
    ];
}

//  A library.json or figures.json written as a gallery, beside it (its
//  paths as they were): each library name a heading, its variants under
//  it, each keeping its library name (so importing the gallery finds them
//  there already); each figure a look to wear
export function galleryFromList(list: unknown, title: string): string {
    const given = (list ?? {}) as { names?: ImportName[]; figures?: { file: string; title: string; icon?: string; credit?: LibraryCredit }[] };
    const out: string[] = [
        '# ============================================================================',
        `#  ${title}`,
        '#  Written from a library list by hubctl gallery convert. Edit it as any',
        '#  gallery: the template (docs/templates/gallery.hjson) says what each field',
        '#  does. Each model keeps the library name it had (name), so importing this',
        '#  gallery finds them there already.',
        '# ============================================================================',
        '',
        '{',
        '  format: 1',
        `  title: ${q(title)}`,
        '',
        '  items: [',
    ];
    const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    //  a model's title: its credit's, before "by", else its name's
    const titleOf = (n: ImportName, v: ImportVariant, i: number): string => {
        const at = v.credit?.text.lastIndexOf(' by ') ?? -1;
        const own = at > 0 ? v.credit!.text.slice(0, at).trim() : '';
        return (own || ((n.variants ?? []).length > 1 ? `${capital(n.name)} ${i + 1}` : capital(n.name))).slice(0, 60);
    };
    for (const n of given.names ?? []) {
        //  a heading for a name with several variants, over them
        if ((n.variants ?? []).length > 1) {
            out.push('', `    { heading: ${q(capital(n.name).slice(0, 60))}${n.about && n.about !== n.name ? `, about: ${q(n.about.slice(0, 280))}` : ''} }`);
        } else {
            out.push('');
        }
        const deck = n.name.startsWith(HipDeck) ? 'hip' : n.name.startsWith(HoverDeck) || 'deck' === n.name ? 'hovering' : null;
        (n.variants ?? []).forEach((v, i) => {
            if (!/\.(glb|vrm)$/i.test(v.file)) {
                out.push(`    # (${q(v.file)}: a picture for floors or walls, not yet in galleries)`);
                return;
            }
            out.push(
                '    {',
                `      model: ${q(v.file)}`,
                `      title: ${q(titleOf(n, v, i))}`,
                `      words: ${q(v.words)}`,
                `      name: ${q(n.name)}`,
                `      for: ${q(deck ? 'deck' : 'thing')}`,
                ...(deck ? [`      kind: ${q(deck)}`] : []),
                ...(v.icon ? [`      picture: ${q(v.icon)}`] : []),
                ...(v.height ? [`      height: ${v.height}`] : []),
                ...(n.tags?.length ? [`      tags: [ ${n.tags.map(q).join(', ')} ]`] : []),
                ...creditText(v.credit, '      '),
                '    }'
            );
        });
    }
    if (given.figures?.length) {
        out.push('', '    { heading: "Looks", about: "Looks people may wear." }');
        for (const f of given.figures) {
            out.push(
                '    {',
                `      model: ${q(f.file)}`,
                `      title: ${q(f.title.slice(0, 60))}`,
                '      for: "look"',
                ...(f.icon ? [`      picture: ${q(f.icon)}`] : []),
                ...creditText(f.credit, '      '),
                '    }'
            );
        }
    }
    out.push('  ]', '}', '');
    return out.join('\n');
}
