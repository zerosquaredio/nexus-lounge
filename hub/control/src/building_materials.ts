//  A model's materials changed where it stands (build_inspect.md §5, step 2),
//  everywhere it has one or on a single part (building_parts.ts keeps them):
//  its colour, how metallic, rough, clear and bright it is. The model's file
//  isn't touched; the views draw it (web/model_materials.js).

import { colourName, colourOf } from './building_ops.ts';
import type { T } from './building_text.ts';
import { type Patch, PatchGrid } from './texture_cut.ts';

//  How a colour is put on: tint, its picture seen through the colour; paint,
//  only how light and dark its picture is kept; plain, its pictures left off
export const Hows = ['tint', 'paint', 'plain'] as const;

//  What's changed of one; what isn't here is as made
export interface MaterialChange {
    colour?: string;
    how?: (typeof Hows)[number];
    metal?: number;
    rough?: number;
    //  0, solid, to 1, not seen at all
    clear?: number;
    //  the colour it glows, and how brightly (0: not at all)
    glow?: string;
    bright?: number;
}
export type MaterialChanges = Record<string, MaterialChange>;

//  A paint gun's, over whatever its builders set: |on| each material by its
//  place in the file of |of| (a model's sha256), or on all of it
export interface Paint {
    of: string;
    on: Record<string, Coat>;
}
export type Coat = { colour: string; how: 'paint' | 'plain'; texture?: PaintTexture; tint?: true } & Finish;
//  A library picture painted on (build_textures.md): which, and how large (1:
//  as the library says); in its own colours, or with |tint| the coat's too. Or a
//  model's: |of| which (its sha256), its material's place in its file, and how
//  many metres one of the model's units was where it was copied; |patch|, which
//  square of it, where it doesn't repeat
export type PaintTexture = ({ name: string; n: number } | { of: string; m: number; patch?: Patch; size?: number }) & { scale?: number };
export type TextureAsk = { name?: string; n?: number; of?: string; m?: number; patch?: Patch; size?: number; scale?: number };
export const textureKey = (x: PaintTexture): string => ('of' in x ? `${x.of} ${x.m}${x.patch ? ` ${x.patch}` : ''}` : `${x.name} ${x.n}`);
//  how many different ones may be painted on in one place: each is drawn from
//  three sides
export const MaxTextures = 8;
//  How a surface takes the light, copied from another with the eyedropper; it
//  glows, if it does, in the paint's own colour
export type Finish = { metal?: number; rough?: number; clear?: number; bright?: number };

//  As asked: each field in place of what it was, null as made; |ready|, one of
//  the ready ones first, in place of all; null in place of the lot, as made
export type MaterialAsk = { ready?: string; colour?: string | null; how?: string | null; metal?: number | null; rough?: number | null; clear?: number | null; glow?: string | null; bright?: number | null } | null;

export const MaxBright = 5;
const Most = { metal: 1, rough: 1, clear: 1, bright: MaxBright } as const;
const Numbers = ['metal', 'rough', 'clear', 'bright'] as const;
//  (paint never leaves a thing so clear that it can't be seen to be cleaned)
const ClearestPaint = 0.9;

export const Ready: Record<string, MaterialChange> = {
    chrome: { colour: '#e6e8ec', how: 'plain', metal: 1, rough: 0.06 },
    gold: { colour: '#ffc356', how: 'plain', metal: 1, rough: 0.2 },
    copper: { colour: '#e08a5a', how: 'plain', metal: 1, rough: 0.28 },
    glass: { colour: '#cfe6ee', how: 'plain', metal: 0, rough: 0.05, clear: 0.75 },
    neon: { colour: '#141018', how: 'plain', metal: 0, rough: 0.6, glow: '#ff2bd6', bright: 2 },
    matte: { metal: 0, rough: 0.95 },
    glossy: { metal: 0, rough: 0.12 },
};

const within = (v: unknown, most: number): v is number => 'number' === typeof v && Number.isFinite(v) && v >= 0 && v <= most;

//  |given| as a finish, or null
export function finishAsked(given: unknown): Finish | null {
    if (!given || 'object' !== typeof given || Array.isArray(given)) {
        return null;
    }
    const all = Object.entries(given);
    if (!all.length || !all.every(([k, v]) => (Numbers as readonly string[]).includes(k) && within(v, Most[k as keyof Finish]))) {
        return null;
    }
    const f: Finish = Object.fromEntries(all.map(([k, v]) => [k, Math.round((v as number) * 100) / 100]));
    if (undefined !== f.clear) {
        f.clear = Math.min(f.clear, ClearestPaint);
    }
    return f;
}

//  |given| as a texture asked for (its number, the default without one), or null
export function textureAsked(given: unknown): TextureAsk | null {
    if (!given || 'object' !== typeof given || Array.isArray(given)) {
        return null;
    }
    const { name, n, scale, of, m, patch, size, ...rest } = given as Record<string, unknown>;
    if (Object.keys(rest).length || (undefined !== scale && !(within(scale, 4) && scale >= 0.25))) {
        return null;
    }
    if (undefined !== of) {
        if ('string' !== typeof of || !/^[0-9a-f]{64}$/.test(of) || !Number.isInteger(m) || !within(m, 9999) || undefined !== name || undefined !== n || (undefined !== size && !(within(size, 10_000) && size > 0))) {
            return null;
        }
        if (undefined !== patch && !(Array.isArray(patch) && 3 === patch.length && patch.every(v => Number.isInteger(v) && within(v, PatchGrid)))) {
            return null;
        }
        return { of, m, ...(undefined !== patch ? { patch: patch as Patch } : {}), ...(undefined !== size && 1 !== size ? { size: Number(size.toPrecision(4)) } : {}), ...(undefined !== scale && 1 !== scale ? { scale: Math.round(scale * 100) / 100 } : {}) };
    }
    if (undefined !== m || undefined !== size || undefined !== patch || 'string' !== typeof name || !name.trim() || name.length > 40 || (undefined !== n && !(Number.isInteger(n) && (n as number) > 0 && (n as number) < 10_000))) {
        return null;
    }
    return { name: name.trim().toLowerCase(), ...(undefined !== n ? { n: n as number } : {}), ...(undefined !== scale && 1 !== scale ? { scale: Math.round(scale * 100) / 100 } : {}) };
}

const AskKeys = ['ready', 'colour', 'how', 'metal', 'rough', 'clear', 'glow', 'bright'];
const MaxMaterials = 64;

//  |given| as materials to change, or null: by each one's place in the file,
//  or, where |all| may be said, all: null
export function materialsAsked(given: unknown, all = true): Record<string, MaterialAsk> | null {
    if (!given || 'object' !== typeof given || Array.isArray(given)) {
        return null;
    }
    const entries = Object.entries(given);
    const word = (v: unknown): boolean => 'string' === typeof v && v.length > 0 && v.length <= 40;
    const good = ([m, c]: [string, unknown]): boolean => {
        if (null === c) {
            return /^\d{1,4}$/.test(m) || (all && 'all' === m);
        }
        const a = c as Record<string, unknown>;
        return (
            /^\d{1,4}$/.test(m) &&
            'object' === typeof a &&
            !Array.isArray(a) &&
            Object.keys(a).length > 0 &&
            Object.keys(a).every(k => AskKeys.includes(k)) &&
            (!('ready' in a) || word(a.ready)) &&
            ['colour', 'glow', 'how'].every(k => !(k in a) || null === a[k] || word(a[k])) &&
            (null === (a.how ?? null) || (Hows as readonly unknown[]).includes(a.how)) &&
            Numbers.every(k => !(k in a) || null === a[k] || within(a[k], Most[k]))
        );
    };
    return entries.length && entries.length <= MaxMaterials && entries.every(good) ? (Object.fromEntries(entries) as Record<string, MaterialAsk>) : null;
}

//  |was| with |ask| done to it: none where nothing's then changed; or the word
//  that isn't a colour or a ready one
export function materialWith(was: MaterialChange | undefined, ask: MaterialAsk): MaterialChange | { unknown: string } | null {
    if (!ask) {
        return null;
    }
    const ready = undefined === ask.ready ? null : ask.ready.toLowerCase();
    if (null !== ready && !Object.hasOwn(Ready, ready)) {
        return { unknown: ask.ready! };
    }
    const c: MaterialChange = { ...(ready ? Ready[ready] : was) };
    for (const k of ['colour', 'glow'] as const) {
        const said = ask[k];
        if (null === said) {
            delete c[k];
        } else if (undefined !== said) {
            const hex = colourOf(said);
            if (!hex) {
                return { unknown: said };
            }
            c[k] = hex;
        }
    }
    if (undefined !== ask.how) {
        null !== ask.how ? (c.how = ask.how as MaterialChange['how']) : delete c.how;
    }
    for (const k of Numbers) {
        const v = ask[k];
        if (undefined !== v) {
            null !== v ? (c[k] = Math.round(v * 100) / 100) : delete c[k];
        }
    }
    return Object.keys(c).length ? c : null;
}

//  What was |ask|ed of one, in words
export function materialWords(ask: MaterialAsk, t: T): string {
    if (!ask) {
        return t('build.part.made');
    }
    const said = (k: string, v: string | number | null): string => t(`build.material.${k}`, { value: null === v ? t('build.part.made') : v });
    return [
        ask.ready,
        undefined !== ask.colour && said('colour', ask.colour && colourName(colourOf(ask.colour) ?? ask.colour)),
        undefined !== ask.how && t(`build.material.how.${ask.how ?? 'tint'}`),
        undefined !== ask.glow && said('glow', ask.glow && colourName(colourOf(ask.glow) ?? ask.glow)),
        ...Numbers.map(k => undefined !== ask[k] && said(k, ask[k]!)),
    ]
        .filter(Boolean)
        .join(', ');
}

//  What's typed to be done to one: "chrome", "colour red", "metal 0.8", "glow
//  teal 3", "plain", "as made"; undefined if it's none of those
export function materialTyped(what: string): MaterialAsk | undefined {
    const words = what.trim().toLowerCase();
    const own = /^(as made|own|none)$/;
    if (own.test(words)) {
        return null;
    }
    if (Object.hasOwn(Ready, words)) {
        return { ready: words };
    }
    if ((Hows as readonly string[]).includes(words)) {
        return { how: words };
    }
    let m = /^(metal|rough|clear|bright) (\d*\.?\d+|as made)$/.exec(words);
    if (m) {
        return { [m[1]!]: own.test(m[2]!) ? null : Number(m[2]) };
    }
    m = /^glow (.+?)(?: (\d*\.?\d+))?$/.exec(words);
    if (m) {
        return 'off' === m[1] ? { bright: 0 } : own.test(m[1]!) ? { glow: null, bright: null } : { glow: m[1]!, ...(m[2] ? { bright: Number(m[2]) } : {}) };
    }
    m = /^colou?r (.+)$/.exec(words);
    return m ? { colour: own.test(m[1]!) ? null : m[1]! } : undefined;
}
