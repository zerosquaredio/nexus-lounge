//  Galleries (H47, build_galleries.md): one index format for every gallery,
//  `gallery.hjson` files that people edit by hand. A gallery's items run in
//  page order, each a heading, a model or another gallery file included at
//  that point; how each model is shown (`show`) is set for the whole file,
//  under a heading, or on the model, each over the one before.
//
//  This reads a gallery tree from files on disk (the hub's own library,
//  for `hubctl gallery`), expanding includes. Every file comes from
//  someone, so it's read as models are: each value held to its shape and
//  range, every path held to the folder of the top file, and anything else
//  left out with a note saying where. A problem in one item, or one
//  included file, is noted and the rest is read; only a top file that
//  can't be read at all is refused.

import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, posix, relative, resolve, sep } from 'node:path';
import Hjson from 'hjson';
import { HubError } from './errors.ts';
import type { Json } from './input.ts';

//  the format this reads, and its limits (§3)
export const GalleryFormat = 1;
export const MaxGalleryDepth = 6;
export const MaxGalleryFiles = 64;
export const MaxGalleryItems = 2000;
export const MaxGalleryFileBytes = 256 * 1024;

//  what a model is offered for, and a deck's kinds (§5)
export const GalleryUses = ['look', 'deck', 'thing', 'room', 'show'] as const;
export type GalleryUse = (typeof GalleryUses)[number];
export const DeckKinds = ['hovering', 'hip', 'forearm'] as const;
export const Ratings = ['general', 'mature', 'adult'] as const;
const Views = ['front', 'three-quarter', 'side', 'back', 'top'] as const;

//  How a model is shown on a gallery's stage (§4); a backdrop is a colour
//  ("#rrggbb") or a picture's path
export interface GalleryShow {
    backdrop?: string;
    light?: number;
    glow?: number;
    spin?: boolean;
    animation?: string;
    view?: (typeof Views)[number];
    zoom?: number;
}

export interface GalleryCredit {
    by: string;
    //  the whole credit line, as its maker asks it written, where given:
    //  shown as it is in place of "title by maker (changes)"
    text?: string;
    url?: string;
    licence?: string;
    licenceUrl?: string;
    changes?: string;
}

export interface GalleryHeading {
    kind: 'heading';
    heading: string;
    about?: string;
    //  how deep it is: 0 in the top file, one more in each file included
    //  (an include's heading is at the depth of the file including it), so
    //  folders of galleries read as folders within folders
    level: number;
}

//  A model's entry, its paths made whole (or a reference: hash:, library:),
//  its show settings with those above it merged in
export interface GalleryModel {
    kind: 'model';
    model: string;
    title: string;
    words?: string;
    for: GalleryUse[];
    deck?: (typeof DeckKinds)[number];
    picture?: string;
    height?: number;
    facing?: number;
    options?: Record<string, string>;
    credit?: GalleryCredit;
    tags: string[];
    rating: (typeof Ratings)[number];
    id?: string;
    //  the library name it's added under, where the gallery says
    name?: string;
    show: GalleryShow;
    //  the file it's written in, for notes
    from: string;
}

export type GalleryItem = GalleryHeading | GalleryModel;

export interface Gallery {
    //  a file's path as the gallery's own, from its root, with "/"
    pathOf(file: string): string;
    title: string;
    about?: string;
    by?: string;
    show: GalleryShow;
    items: GalleryItem[];
    //  what was left out or looked wrong, each saying where
    notes: string[];
    //  every file read, the top one first
    files: string[];
}

const isObject = (v: unknown): v is Json => null !== v && 'object' === typeof v && !Array.isArray(v);
const Control = /[\u0000-\u001f\u007f]/;
const Colour = /^#[0-9a-fA-F]{6}$/;
const IdLike = /^[A-Za-z0-9-]{1,60}$/;
//  references outside the gallery's files (§2.2)
const Reference = /^(?:hash:[0-9a-f]{64}|library:[^#\u0000-\u001f]{1,60}(?:#[1-9][0-9]{0,2})?)$/;
//  whether a model's file is a reference outside the gallery's files
export const isReference = (file: string): boolean => Reference.test(file);

//  a value that may have swallowed the rest of its line (HJSON's trap: an
//  unquoted value runs to the line's end)
//  unquoted value runs to the line's end): one ending in a } or ] it never
//  opened, or holding ", field:" for one of a gallery's own fields
const Fields = 'model|title|words|for|kind|picture|height|facing|options|credit|tags|rating|id|name|show|heading|about|include|by|text|url|licence|licenceUrl|changes|backdrop|light|glow|spin|animation|view|zoom';
const FieldAfterComma = new RegExp(`,\\s*(?:${Fields})\\s*:`);
const swallowed = (v: string): boolean => {
    const end = /([}\]])\s*$/.exec(v)?.[1];
    const opened = '}' === end ? v.includes('{') : ']' === end ? v.includes('[') : true;
    return !opened || FieldAfterComma.test(v);
};

//  Where a gallery's files come from: the disk (fileSource), or files
//  fetched beforehand (filesSource: a node's, through the hub's cache)
export interface GallerySource {
    //  a file's own place, null where it isn't there
    real(path: string): string | null;
    size(place: string): number;
    text(place: string): string;
    //  a path written in |from|, made whole
    resolve(from: string, written: string): string;
    //  whether a whole path is in the gallery's folder (the top file's)
    inside(place: string): boolean;
    //  a whole path from the gallery's folder, with "/"
    pathOf(place: string): string;
}

//  A gallery tree on the disk, from |top|
export function fileSource(top: string): GallerySource {
    const root = realDir(top);
    return {
        real: path => {
            try {
                return realpathSync(path);
            } catch {
                return null;
            }
        },
        size: place => statSync(place).size,
        text: place => readFileSync(place, 'utf8'),
        resolve: (from, written) => resolve(dirname(from), written),
        inside: place => inside(root, place),
        pathOf: place => relative(root, place).split(sep).join('/'),
    };
}

//  A gallery tree from |files| fetched beforehand, by path with "/" (a
//  node's: "share/gallery.hjson"), from |top|
export function filesSource(top: string, files: Map<string, Buffer>): GallerySource {
    const root = posix.dirname(top);
    const within = (place: string) => {
        const r = posix.relative(root, place);
        return '' === r || (!r.startsWith('..') && !posix.isAbsolute(r));
    };
    return {
        real: path => (files.has(posix.normalize(path)) ? posix.normalize(path) : null),
        size: place => files.get(place)?.length ?? 0,
        text: place => files.get(place)?.toString('utf8') ?? '',
        resolve: (from, written) => posix.normalize(posix.join(posix.dirname(from), written)),
        inside: within,
        pathOf: place => posix.relative(root, place),
    };
}

export function readGallery(top: string, source: GallerySource = fileSource(top)): Gallery {
    const notes: string[] = [];
    const files: string[] = [];
    const seen = new Set<string>();
    let count = 0;
    let over = false;

    const where = (file: string, at?: number): string => `${source.pathOf(file) || 'gallery.hjson'}${undefined === at ? '' : `, item ${at + 1}`}`;
    const note = (file: string, at: number | undefined, what: string): void => {
        if (notes.length < 200) {
            notes.push(`${where(file, at)}: ${what}`);
        }
    };

    //  a text of up to |max| characters, else left out with a note
    const text = (v: unknown, max: number, file: string, at: number | undefined, field: string): string | undefined => {
        if (undefined === v) {
            return undefined;
        }
        if ('string' !== typeof v || !v.trim() || v.length > max || Control.test(v)) {
            note(file, at, `${field} isn't a text of 1 to ${max} characters: left out`);
            return undefined;
        }
        if (swallowed(v)) {
            note(file, at, `${field} "${v.slice(0, 40)}" looks as if it ran on past its end: on one line inside { } or [ ], quote each word`);
        }
        return v.trim();
    };
    const number = (v: unknown, min: number, max: number, file: string, at: number | undefined, field: string): number | undefined => {
        if (undefined === v) {
            return undefined;
        }
        if ('number' !== typeof v || !Number.isFinite(v) || v < min || v > max) {
            note(file, at, `${field} isn't a number from ${min} to ${max}: left out`);
            return undefined;
        }
        return v;
    };
    const known = (o: Json, fields: readonly string[], file: string, at: number | undefined): void => {
        const unknown = Object.keys(o).filter(k => !fields.includes(k));
        if (unknown.length) {
            note(file, at, `not known, so not read: ${unknown.slice(0, 8).join(', ')}`);
        }
    };

    //  a path written in |file|, made whole and held to the root; or a
    //  reference outside the files (hash:, library:) as it is
    const path = (v: unknown, file: string, at: number | undefined, field: string): string | undefined => {
        const p = text(v, 300, file, at, field);
        if (!p) {
            return undefined;
        }
        if (Reference.test(p)) {
            return p;
        }
        if (isAbsolute(p) || /^[A-Za-z]:/.test(p) || /^[a-z][a-z0-9+.-]*:/i.test(p) || p.includes('\\')) {
            note(file, at, `${field} "${p}" isn't a path inside the gallery (relative, with forward slashes): left out`);
            return undefined;
        }
        const whole = source.resolve(file, p);
        if (!source.inside(whole)) {
            note(file, at, `${field} "${p}" is outside the gallery's folder: left out`);
            return undefined;
        }
        return whole;
    };

    const showOf = (v: unknown, file: string, at: number | undefined): GalleryShow => {
        if (undefined === v) {
            return {};
        }
        if (!isObject(v)) {
            note(file, at, 'show isn\'t a set of settings: left out');
            return {};
        }
        known(v, ['backdrop', 'light', 'glow', 'spin', 'animation', 'view', 'zoom'], file, at);
        const out: GalleryShow = {};
        //  a colour, or a picture's path
        if (undefined !== v.backdrop) {
            if ('string' === typeof v.backdrop && Colour.test(v.backdrop)) {
                out.backdrop = v.backdrop.toLowerCase();
            } else if ('string' === typeof v.backdrop && /\.(png|jpe?g|webp)$/i.test(v.backdrop)) {
                const b = path(v.backdrop, file, at, 'show.backdrop');
                if (b) {
                    out.backdrop = b;
                }
            } else {
                note(file, at, `show.backdrop "${String(v.backdrop).slice(0, 40)}" isn't a colour ("#rrggbb") or a picture (PNG, JPEG, WebP): left out`);
            }
        }
        const light = number(v.light, 0.25, 2, file, at, 'show.light');
        const glow = number(v.glow, 0, 3, file, at, 'show.glow');
        const zoom = number(v.zoom, 0.5, 2, file, at, 'show.zoom');
        if (undefined !== light) {
            out.light = light;
        }
        if (undefined !== glow) {
            out.glow = glow;
        }
        if (undefined !== zoom) {
            out.zoom = zoom;
        }
        if (undefined !== v.spin) {
            if ('boolean' === typeof v.spin) {
                out.spin = v.spin;
            } else {
                note(file, at, 'show.spin isn\'t true or false: left out');
            }
        }
        const animation = text(v.animation, 60, file, at, 'show.animation');
        if (animation) {
            out.animation = animation;
        }
        if (undefined !== v.view) {
            if (Views.includes(v.view as (typeof Views)[number])) {
                out.view = v.view as (typeof Views)[number];
            } else {
                note(file, at, `show.view isn't one of ${Views.join(', ')}: left out`);
            }
        }
        return out;
    };

    const creditOf = (v: unknown, file: string, at: number): GalleryCredit | undefined => {
        if (undefined === v) {
            return undefined;
        }
        if (!isObject(v)) {
            note(file, at, 'credit isn\'t a set of fields: left out');
            return undefined;
        }
        known(v, ['by', 'text', 'url', 'licence', 'licenceUrl', 'changes'], file, at);
        const by = text(v.by, 200, file, at, 'credit.by');
        if (!by) {
            note(file, at, 'credit has no "by": left out');
            return undefined;
        }
        const url = text(v.url, 300, file, at, 'credit.url');
        const licenceUrl = text(v.licenceUrl, 300, file, at, 'credit.licenceUrl');
        const licence = text(v.licence, 120, file, at, 'credit.licence');
        const line = text(v.text, 280, file, at, 'credit.text');
        //  an empty "changes" says nothing was changed
        const changes = '' === v.changes ? undefined : text(v.changes, 280, file, at, 'credit.changes');
        const https = (u: string | undefined, field: string) => {
            if (u && !/^https:\/\/[^\s]+$/.test(u)) {
                note(file, at, `${field} isn't an https address: left out`);
                return undefined;
            }
            return u;
        };
        return {
            by,
            ...(line ? { text: line } : {}),
            ...(https(url, 'credit.url') ? { url } : {}),
            ...(licence ? { licence } : {}),
            ...(https(licenceUrl, 'credit.licenceUrl') ? { licenceUrl } : {}),
            ...(changes ? { changes } : {}),
        };
    };

    const modelOf = (o: Json, file: string, at: number, show: GalleryShow): GalleryModel | null => {
        known(o, ['model', 'title', 'words', 'for', 'kind', 'picture', 'height', 'facing', 'options', 'credit', 'tags', 'rating', 'id', 'name', 'show'], file, at);
        const model = path(o.model, file, at, 'model');
        const title = text(o.title, 60, file, at, 'title');
        if (!model || !title) {
            note(file, at, 'a model needs its file (model) and its name (title): left out');
            return null;
        }
        if (!isReference(model) && !/\.(glb|vrm)$/i.test(model)) {
            note(file, at, `model "${source.pathOf(model)}" isn't a .glb or .vrm file: left out`);
            return null;
        }
        const uses = (Array.isArray(o.for) ? o.for : undefined === o.for ? ['show'] : [o.for]).filter(u => {
            const ok = GalleryUses.includes(u as GalleryUse);
            if (!ok) {
                note(file, at, `for "${String(u)}" isn't one of ${GalleryUses.join(', ')}: left out`);
            }
            return ok;
        }) as GalleryUse[];
        const m: GalleryModel = { kind: 'model', model, title, for: uses.length ? [...new Set(uses)] : ['show'], tags: [], rating: 'general', show: { ...show, ...showOf(o.show, file, at) }, from: file };
        const words = text(o.words, 280, file, at, 'words');
        if (words) {
            m.words = words;
        }
        if (undefined !== o.kind) {
            if (DeckKinds.includes(o.kind as (typeof DeckKinds)[number])) {
                m.deck = o.kind as (typeof DeckKinds)[number];
            } else {
                note(file, at, `kind isn't one of ${DeckKinds.join(', ')}: left out`);
            }
        }
        const picture = path(o.picture, file, at, 'picture');
        if (picture) {
            if (/\.(png|jpe?g|webp)$/i.test(picture)) {
                m.picture = picture;
            } else {
                note(file, at, 'picture isn\'t a PNG, JPEG or WebP: left out');
            }
        }
        const height = number(o.height, 0.1, 10, file, at, 'height');
        if (undefined !== height) {
            m.height = height;
        }
        const facing = number(o.facing, -180, 180, file, at, 'facing');
        if (undefined !== facing) {
            m.facing = facing;
        }
        if (undefined !== o.options) {
            if (isObject(o.options) && Object.keys(o.options).length <= 16) {
                const set: Record<string, string> = {};
                for (const [k, v] of Object.entries(o.options)) {
                    const name = text(k, 80, file, at, 'an option\'s name');
                    const choice = text(v, 80, file, at, `options.${k}`);
                    if (name && choice) {
                        set[name] = choice;
                    }
                }
                if (Object.keys(set).length) {
                    m.options = set;
                }
            } else {
                note(file, at, 'options isn\'t a set of up to 16 "name: choice" pairs: left out');
            }
        }
        const credit = creditOf(o.credit, file, at);
        if (credit) {
            m.credit = credit;
        }
        if (undefined !== o.tags) {
            if (Array.isArray(o.tags)) {
                m.tags = [...new Set(o.tags.slice(0, 12).map((t, i) => text(t, 30, file, at, `tags[${i}]`)).filter((t): t is string => !!t))];
            } else {
                note(file, at, 'tags isn\'t a list: left out');
            }
        }
        if (undefined !== o.rating) {
            if (Ratings.includes(o.rating as (typeof Ratings)[number])) {
                m.rating = o.rating as (typeof Ratings)[number];
            } else {
                note(file, at, `rating isn't one of ${Ratings.join(', ')}: left out`);
            }
        }
        if (undefined !== o.id) {
            if ('string' === typeof o.id && IdLike.test(o.id)) {
                m.id = o.id;
            } else {
                note(file, at, 'id isn\'t letters, numbers and - (up to 60): left out');
            }
        }
        const name = text(o.name, 60, file, at, 'name');
        if (name) {
            m.name = name;
        }
        return m;
    };

    //  one file's items, at |depth|, under |show|, into |items|
    const items: GalleryItem[] = [];
    const read = (file: string, depth: number, show: GalleryShow, top: boolean): Json | null => {
        const real = source.real(file);
        if (!real) {
            if (top) {
                throw new HubError('usage', `Can't read ${file}`);
            }
            note(file, undefined, 'not there: left out');
            return null;
        }
        if (!source.inside(real)) {
            note(file, undefined, 'outside the gallery\'s folder: left out');
            return null;
        }
        if (seen.has(real)) {
            note(file, undefined, 'already included above: shown there only');
            return null;
        }
        if (files.length >= MaxGalleryFiles) {
            note(file, undefined, `past ${MaxGalleryFiles} files: left out`);
            return null;
        }
        if (source.size(real) > MaxGalleryFileBytes) {
            if (top) {
                throw new HubError('usage', `${file} is over ${MaxGalleryFileBytes / 1024} KB`);
            }
            note(file, undefined, `over ${MaxGalleryFileBytes / 1024} KB: left out`);
            return null;
        }
        seen.add(real);
        files.push(real);
        let g: unknown;
        try {
            g = Hjson.parse(source.text(real));
        } catch (e) {
            //  (HJSON's trap named where it's the likely cause)
            const said = String((e as Error).message).split('\n')[0] ?? '';
            const why = /punctuator|quoteless/.test(said) ? `${said}. On one line inside { } or [ ], quote each word` : said;
            if (top) {
                throw new HubError('usage', `${file} isn't a gallery: ${why}`);
            }
            note(real, undefined, `can't be read: ${why}`);
            return null;
        }
        if (!isObject(g)) {
            if (top) {
                throw new HubError('usage', `${file} isn't a gallery: no { } around it`);
            }
            note(real, undefined, 'not a gallery: left out');
            return null;
        }
        known(g, ['format', 'title', 'about', 'by', 'show', 'items'], real, undefined);
        if (undefined !== g.format && (!Number.isInteger(g.format) || (g.format as number) > GalleryFormat)) {
            if (top) {
                throw new HubError('usage', `${file} is written in a later format (${String(g.format)}) than this hub reads (${GalleryFormat})`);
            }
            note(real, undefined, `a later format (${String(g.format)}) than this hub reads: left out`);
            return null;
        }
        const fileShow = { ...show, ...showOf(g.show, real, undefined) };
        let under = fileShow;
        const list = Array.isArray(g.items) ? g.items : [];
        if (!Array.isArray(g.items) && undefined !== g.items) {
            note(real, undefined, 'items isn\'t a list: none read');
        }
        list.forEach((raw, at) => {
            if (over) {
                return;
            }
            if (count >= MaxGalleryItems) {
                over = true;
                note(real, at, `past ${MaxGalleryItems} items: the rest left out`);
                return;
            }
            if (!isObject(raw)) {
                note(real, at, 'not a heading, model or include: left out');
                return;
            }
            //  an include (which may carry its own heading), a model, or a
            //  heading; a model with an include, or with a heading, is none
            const kind = 'include' in raw ? ('model' in raw ? null : 'include') : 'model' in raw ? ('heading' in raw ? null : 'model') : 'heading' in raw ? 'heading' : null;
            if (!kind) {
                note(real, at, 'should be one of a heading, a model or an include: left out');
                return;
            }
            if ('heading' === kind) {
                known(raw, ['heading', 'about', 'show'], real, at);
                const heading = text(raw.heading, 60, real, at, 'heading');
                if (!heading) {
                    return;
                }
                const about = text(raw.about, 280, real, at, 'about');
                items.push({ kind: 'heading', heading, ...(about ? { about } : {}), level: depth });
                count++;
                under = { ...fileShow, ...showOf(raw.show, real, at) };
            } else if ('model' === kind) {
                const m = modelOf(raw, real, at, under);
                if (m) {
                    items.push(m);
                    count++;
                }
            } else {
                known(raw, ['include', 'heading'], real, at);
                const child = path(raw.include, real, at, 'include');
                if (!child || isReference(child)) {
                    return;
                }
                if (depth + 1 > MaxGalleryDepth) {
                    note(real, at, `nested past ${MaxGalleryDepth} deep: left out`);
                    return;
                }
                //  its heading: as given, else the included file's title
                const given = text(raw.heading, 60, real, at, 'heading');
                const at0 = items.length;
                const inner = read(child, depth + 1, under, false);
                const heading = given ?? (inner ? text(inner.title, 60, child, undefined, 'title') : undefined);
                if (heading && inner) {
                    items.splice(at0, 0, { kind: 'heading', heading, level: depth });
                    count++;
                }
            }
        });
        return g;
    };

    const g = read(top, 0, {}, true)!;
    const title = text(g.title, 80, files[0]!, undefined, 'title') ?? 'A gallery';
    const about = text(g.about, 280, files[0]!, undefined, 'about');
    const by = text(g.by, 120, files[0]!, undefined, 'by');
    return { pathOf: source.pathOf, title, ...(about ? { about } : {}), ...(by ? { by } : {}), show: showOf(g.show, files[0]!, undefined), items, notes, files };
}

//  the real folder of a gallery's top file: its root
function realDir(file: string): string {
    try {
        return dirname(realpathSync(file));
    } catch {
        throw new HubError('usage', `Can't read ${file}`);
    }
}

//  whether |path| is |root| or inside it
function inside(root: string, path: string): boolean {
    const r = relative(root, path);
    return '' === r || (!r.startsWith('..') && !isAbsolute(r));
}

//  A model's path as the gallery's own (relative to its root, forward
//  slashes), for what's kept and said
export function galleryPath(gallery: Gallery, file: string): string {
    return isReference(file) ? file : gallery.pathOf(file);
}
