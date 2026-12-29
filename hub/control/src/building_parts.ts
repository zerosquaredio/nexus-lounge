//  A thing's model changed where it stands (build_inspect.md §5), its
//  materials (building_materials.ts) and part by part:
//  each hidden, taken off, moved, turned or sized. The model's file isn't
//  touched: the thing keeps a list of what's changed, so it can all be put
//  back as made, and nothing new is stored. The views draw it
//  (web/model_parts.js).

import type { Building } from './building.ts';
import { type EditOp, type EditReply, KindSizes } from './building_ops.ts';
import { cap, replier, type T, title, unquote } from './building_text.ts';
import { type MaterialAsk, type MaterialChanges, materialsAsked, materialTyped, materialWith, materialWords, Ready } from './building_materials.ts';
import type { FileCredit } from './looks.ts';
import type { Leaving } from './model_trips.ts';
import type { ModelMaterial, ModelPart, ModelParts } from './model_parts.ts';
import { withArticle } from './placement.ts';
import type { Instance } from './world_store.ts';

//  the most parts of one thing that may be changed
export const MaxChanged = 64;
//  how much smaller or larger a part may be made
const Sizes = [0.05, 20] as const;
//  how far one may be moved: so many times the model's longest side
const Reach = 5;

type Three = [number, number, number];
//  What's changed of one part: |hide|, not shown; |gone|, taken off (not shown,
//  nor listed). |at|: moved, to the model's right, up and forward, in the
//  file's units, so it stays right as the thing is resized; |turn|: degrees
//  about the same (leaning forward, turning right, leaning right); |size|:
//  times as large; the last two about the part's own middle
export interface PartChange {
    hide?: true;
    gone?: true;
    at?: Three;
    turn?: Three;
    size?: number;
    //  the materials it's made of, on it alone, by their places in the file's
    materials?: MaterialChanges;
}
//  As a thing keeps it: the model it's of (by hash: another model's parts are
//  others), and each part's changes by its place in the file's nodes
export interface PartsData {
    of: string;
    changed: Record<string, PartChange>;
    //  its materials, wherever it has them
    materials?: MaterialChanges;
}

//  As asked for: each field put in place of what it was, null taking it away
//  (|at| in metres as the thing is drawn); null in place of all of them
export type PartAsk = { hide?: boolean; gone?: boolean; at?: Three | null; turn?: Three | null; size?: number | null; materials?: Record<string, MaterialAsk> | null } | null;

//  The model a thing is drawn as, for its parts
export interface PartedModel extends ModelParts {
    sha256: string;
    //  its licence, where it's known, and its credit whole
    licence?: string;
    credit?: FileCredit;
}

//  What there is to change of one (space.edited's parting)
export interface Parting {
    thing: string;
    parts: ModelPart[];
    more: number;
    //  the materials they're made of, and the ready ones there are
    materials: ModelMaterial[];
    ready: string[];
    //  metres one of the file's units is drawn as
    per: number;
}

export const partsOf = (data: Record<string, unknown>): PartsData | null => {
    const kept = data.parts as PartsData | undefined;
    return kept && (Object.keys(kept.changed ?? {}).length || Object.keys(kept.materials ?? {}).length) ? kept : null;
};

const three = (v: unknown, most: number): v is Three => Array.isArray(v) && 3 === v.length && v.every(n => 'number' === typeof n && Number.isFinite(n) && Math.abs(n) <= most);

//  |given| as a facts edit's parts, or null: by each part's place, or all: null
export function partsAsked(given: unknown): Record<string, PartAsk> | null {
    if (!given || 'object' !== typeof given || Array.isArray(given)) {
        return null;
    }
    const entries = Object.entries(given);
    if (!entries.length || entries.length > MaxChanged) {
        return null;
    }
    for (const [n, c] of entries) {
        if (null === c && ('all' === n || /^\d{1,5}$/.test(n))) {
            continue;
        }
        const a = c as Record<string, unknown> | null;
        if (
            !/^\d{1,5}$/.test(n) ||
            !a ||
            'object' !== typeof a ||
            Array.isArray(a) ||
            !Object.keys(a).length ||
            !Object.keys(a).every(k => ['hide', 'gone', 'at', 'turn', 'size', 'materials'].includes(k)) ||
            ['hide', 'gone'].some(k => k in a && 'boolean' !== typeof a[k]) ||
            ('at' in a && null !== a.at && !three(a.at, 1000)) ||
            ('turn' in a && null !== a.turn && !three(a.turn, 3600)) ||
            ('materials' in a && null !== a.materials && !materialsAsked(a.materials, false)) ||
            ('size' in a && null !== a.size && !('number' === typeof a.size && Number.isFinite(a.size) && a.size > 0))
        ) {
            return null;
        }
    }
    return Object.fromEntries(entries) as Record<string, PartAsk>;
}

//  round to 0 to 360, to the tenth (a ring's turn is seldom a whole one each way)
const degrees = (v: number): number => (((Math.round(v * 10) % 3600) + 3600) % 3600) / 10;
const fine = (v: number): number => Number(v.toPrecision(6));

export class BuildingParts {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private modelOf(thing: Instance): PartedModel | null {
        return 'figure' === thing.data.kind || 'partition' === thing.data.kind || thing.data.globe ? null : (this.b.deps.partsOf?.(thing.data) ?? null);
    }

    private boxOf(thing: Instance): { x: number; y: number; z: number } {
        return (thing.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
    }

    //  metres one of |model|'s units is drawn as on |thing| (as the views fit
    //  it: web/space_common.js fit)
    private per(thing: Instance, model: PartedModel): number {
        const box = this.boxOf(thing);
        const m = model.size;
        return (m && Math.min(box.x / (m.x || 1), box.y / (m.y || 1), box.z / (m.z || 1))) || 1;
    }

    //  |asks| done to |was|, each of a material there is (|has|), one new to it
    //  begun as it is |over| all; or why not
    private dressed(was: MaterialChanges | undefined, asks: Record<string, MaterialAsk>, has: number[], t: T, over?: MaterialChanges): MaterialChanges | EditReply {
        const r = replier(t);
        const out: MaterialChanges = 'all' in asks ? {} : { ...was };
        for (const [m, ask] of Object.entries(asks)) {
            if ('all' === m) {
                continue;
            }
            if (!has.includes(Number(m))) {
                return r('build.material.unknown', { material: m });
            }
            const c = materialWith(out[m] ?? over?.[m], ask);
            if (c && 'unknown' in c) {
                return r('build.material.word', { word: c.unknown, ready: Object.keys(Ready).join(', ') });
            }
            c ? (out[m] = c) : delete out[m];
        }
        return out;
    }

    //  |asked| of its parts, and |stuff| of its materials, put into |data|;
    //  why not, if it can't be
    change(thing: Instance, asked: Record<string, PartAsk>, stuff: Record<string, MaterialAsk>, data: Record<string, unknown>, t: T): EditReply | null {
        const r = replier(t);
        const the = cap(withArticle(title(thing), 'the'));
        const model = this.modelOf(thing);
        if (!model?.parts.length) {
            return r('build.part.none', { thing: the });
        }
        //  a licence with no derivatives lets nothing of it be changed
        if (/\bND\b|no[ -]?deriv/i.test(model.licence ?? '') && ![...Object.values(asked), ...Object.values(stuff)].every(a => null === a)) {
            return r('build.part.licence', { thing: the, licence: model.licence! });
        }
        const was = partsOf(data);
        const changed: Record<string, PartChange> = was?.of === model.sha256 && !('all' in asked) ? { ...was.changed } : {};
        const per = this.per(thing, model);
        const far = Reach * Math.max(model.size?.x ?? 1, model.size?.y ?? 1, model.size?.z ?? 1);
        for (const [n, a] of Object.entries(asked)) {
            if ('all' === n) {
                continue;
            }
            const part = model.parts.find(p => String(p.n) === n);
            if (!part) {
                return r('build.part.unknown', { thing: the, part: n });
            }
            if (!a) {
                delete changed[n];
                continue;
            }
            if (part.held && (a.at || a.turn || a.size)) {
                return r('build.part.held', { part: part.name });
            }
            const c: PartChange = { ...changed[n] };
            for (const k of ['hide', 'gone'] as const) {
                if (undefined !== a[k]) {
                    a[k] ? (c[k] = true) : delete c[k];
                }
            }
            if (undefined !== a.at) {
                const at = a.at && (a.at.map(v => fine(v / per)) as Three);
                if (at?.some(v => Math.abs(v) > far)) {
                    return r('build.part.far', { part: part.name, most: Math.round(far * per * 10) / 10 });
                }
                at?.some(Boolean) ? (c.at = at) : delete c.at;
            }
            if (undefined !== a.turn) {
                const turn = a.turn && (a.turn.map(degrees) as Three);
                turn?.some(Boolean) ? (c.turn = turn) : delete c.turn;
            }
            if (undefined !== a.size) {
                if (null !== a.size && !(a.size >= Sizes[0] && a.size <= Sizes[1])) {
                    return r('build.part.size', { least: Sizes[0], most: Sizes[1] });
                }
                null !== a.size && 1 !== a.size ? (c.size = fine(a.size)) : delete c.size;
            }
            if (undefined !== a.materials) {
                const worn = a.materials ? this.dressed(c.materials, a.materials, part.of ?? [], t, was?.of === model.sha256 ? was.materials : undefined) : {};
                if ('said' in worn) {
                    return worn as EditReply;
                }
                Object.keys(worn).length ? (c.materials = worn as MaterialChanges) : delete c.materials;
            }
            if (Object.keys(c).length) {
                changed[n] = c;
            } else {
                delete changed[n];
            }
        }
        if (Object.keys(changed).length > MaxChanged) {
            return r('build.part.many', { most: MaxChanged });
        }
        const materials = this.dressed(was?.of === model.sha256 ? was.materials : undefined, stuff, model.materials.map(m => m.m), t);
        if ('said' in materials) {
            return materials as EditReply;
        }
        const dressed = Object.keys(materials).length ? { materials: materials as MaterialChanges } : {};
        if (Object.keys(changed).length || dressed.materials) {
            data.parts = { of: model.sha256, changed, ...dressed } satisfies PartsData;
        } else {
            delete data.parts;
        }
        return null;
    }

    //  What was |asked| of |after|, in words
    changed(asked: Record<string, PartAsk>, stuff: Record<string, MaterialAsk>, after: Instance, t: T): string {
        const model = this.modelOf(after);
        const named = (m: string): string => model?.materials.find(x => String(x.m) === m)?.name ?? m;
        const parts = 'all' in asked ? t('build.part.all') : this.partWords(asked, model, named, t);
        const materials = 'all' in stuff ? t('build.material.all') : Object.entries(stuff).map(([m, a]) => `${named(m)}: ${materialWords(a, t)}`).join('; ');
        return [parts, materials].filter(Boolean).join('; ');
    }

    private partWords(asked: Record<string, PartAsk>, model: PartedModel | null, named: (m: string) => string, t: T): string {
        return Object.entries(asked)
            .map(([n, a]) => {
                const what = !a
                    ? [t('build.part.made')]
                    : [
                          undefined !== a.hide && t(a.hide ? 'build.part.hidden' : 'build.part.shown'),
                          undefined !== a.gone && t(a.gone ? 'build.part.gone' : 'build.part.back'),
                          undefined !== a.at && t('build.part.moved'),
                          undefined !== a.turn && t('build.part.turned'),
                          undefined !== a.size && t('build.part.sized', { times: a.size ?? 1 }),
                          null === a.materials && t('build.material.all'),
                          ...Object.entries(a.materials ?? {}).map(([m, ask]) => `${named(m)} ${materialWords(ask, t)}`),
                      ].filter(Boolean);
                return `${model?.parts.find(p => String(p.n) === n)?.name ?? n}: ${what.join(', ')}`;
            })
            .join('; ');
    }

    //  |thing|'s model as it looks now, to be taken by a link for |did| alone
    //  (model_trips.ts); or why not
    exporting(did: string, thing: Instance | null, t: T): EditReply {
        const r = replier(t);
        if (!thing) {
            return r('build.usage.export');
        }
        const the = cap(withArticle(title(thing), 'the'));
        const model = this.modelOf(thing);
        if (!model || !this.b.deps.takeModel) {
            return r('build.export.none', { thing: the });
        }
        const look = thing.data.look as { name: string; n: number } | undefined;
        const leaving: Leaving = { title: title(thing), model, parts: partsOf(thing.data), size: this.boxOf(thing), ...(look ? { look } : {}), ...(model.credit ? { credit: model.credit } : {}) };
        const left = this.b.deps.takeModel(did, leaving);
        if ('no' in left) {
            return 'licence' === left.no ? r('build.export.licence', { thing: the, licence: left.licence! }) : r('build.export.unknown', { thing: the });
        }
        return { ...r('build.export', { thing: the, url: `${this.b.deps.config.site.publicUrl}${left.url}` }), taking: left };
    }

    //  What parts |thing| has, for its panel and in words
    parting(thing: Instance | null, t: T): EditReply {
        const r = replier(t);
        if (!thing) {
            return r('build.usage.part');
        }
        const the = cap(withArticle(title(thing), 'the'));
        const model = this.modelOf(thing);
        if (!model?.parts.length) {
            return r('build.part.none', { thing: the });
        }
        const gone = partsOf(thing.data)?.changed ?? {};
        const names = model.parts.filter(p => !gone[p.n]?.gone).map(p => p.name);
        const more = model.more + Math.max(0, names.length - 40);
        const parting: Parting = { thing: thing.id, parts: model.parts, more: model.more, materials: model.materials, ready: Object.keys(Ready), per: this.per(thing, model) };
        return { ...r('build.part.parting', { thing: the, parts: `${names.slice(0, 40).join(', ')}${more ? ` ${t('build.part.more', { count: more })}` : ''}` }), parting };
    }

    //  The one of |list| that |words| begin with by name ("in quotes" where it
    //  needs them), and what's after it
    private named<P extends { name: string }>(list: P[], words: string): [P, string] | null {
        const quoted = /^"([^"]+)"\s*([\s\S]*)$/.exec(words.trim());
        const text = (quoted ? quoted[1]! : words).trim().toLowerCase();
        const one = list.filter(p => (quoted ? text === p.name.toLowerCase() : text.startsWith(`${p.name.toLowerCase()} `))).sort((a, b) => b.name.length - a.name.length)[0];
        return one ? [one, (quoted ? quoted[2]! : words.trim().slice(one.name.length)).trim().toLowerCase()] : null;
    }

    //  "/material THING MATERIAL WORDS" as typed; alone, what it has
    materialTyped(thing: Instance | null, words: string, t: T): Record<string, MaterialAsk> | EditReply {
        const r = replier(t);
        if (!thing) {
            return r('build.usage.material', { ready: Object.keys(Ready).join(', ') });
        }
        const model = this.modelOf(thing);
        const the = cap(withArticle(title(thing), 'the'));
        if (!model?.materials.length) {
            return r('build.part.none', { thing: the });
        }
        if (!words.trim()) {
            return r('build.material.list', { thing: the, materials: model.materials.map(m => m.name).join(', '), ready: Object.keys(Ready).join(', ') });
        }
        if (/^(as made|own)$/i.test(words.trim())) {
            return { all: null };
        }
        const at = this.named(model.materials, words);
        const ask = at && materialTyped(at[1]);
        return !at ? r('build.material.unknown', { material: unquote(words.trim()) }) : undefined === ask ? r('build.usage.material', { ready: Object.keys(Ready).join(', ') }) : { [at[0].m]: ask };
    }

    //  "/part THING PART WORDS" as typed: |words|, the part and what to do
    typed(thing: Instance, words: string, t: T): Record<string, PartAsk> | EditReply {
        const usage = replier(t)('build.usage.part');
        const made = /^(as made|own)$/i;
        if (made.test(words.trim())) {
            return { all: null };
        }
        const model = this.modelOf(thing);
        if (!model?.parts.length) {
            return replier(t)('build.part.none', { thing: cap(withArticle(title(thing), 'the')) });
        }
        const at0 = this.named(model.parts, words);
        if (!at0) {
            return replier(t)('build.part.unknown', { thing: cap(withArticle(title(thing), 'the')), part: unquote(words.trim()) });
        }
        const [part, what] = at0;
        const n = String(part.n);
        if (made.test(what)) {
            return { [n]: null };
        }
        const flat: Record<string, PartAsk> = { hide: { hide: true }, show: { hide: false, gone: false }, remove: { gone: true } };
        if (Object.hasOwn(flat, what)) {
            return { [n]: flat[what]! };
        }
        const m = /^(up|down|left|right|forward|back|turn|size)\s+(-?\d*\.?\d+)\s*(m|metres|°|degrees|times)?$/.exec(what);
        if (!m) {
            //  what it's made of, on it alone
            const ask = part.of && materialTyped(what);
            return ask ? { [n]: { materials: Object.fromEntries(part.of!.map(k => [k, ask])) } } : usage;
        }
        const by = Number(m[2]);
        const kept = partsOf(thing.data);
        const now = (kept?.of === model.sha256 && kept.changed[n]) || {};
        if ('size' === m[1]) {
            return { [n]: { size: by } };
        }
        if ('turn' === m[1]) {
            const turn = now.turn ?? [0, 0, 0];
            return { [n]: { turn: [turn[0], turn[1] + by, turn[2]] } };
        }
        const per = this.per(thing, model);
        const at = (now.at ?? [0, 0, 0]).map(v => v * per) as Three;
        const [axis, way] = { right: [0, 1], left: [0, -1], up: [1, 1], down: [1, -1], forward: [2, 1], back: [2, -1] }[m[1]!] as [number, number];
        at[axis]! += by * way;
        return { [n]: { at } };
    }
}
