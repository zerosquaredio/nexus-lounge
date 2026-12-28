//  A thing's model changed part by part where it stands (build_inspect.md §5):
//  each hidden, taken off, moved, turned or sized. The model's file isn't
//  touched: the thing keeps a list of what's changed, so it can all be put
//  back as made, and nothing new is stored. The views draw it
//  (web/model_parts.js).

import type { Building } from './building.ts';
import { type EditOp, type EditReply, KindSizes } from './building_ops.ts';
import { cap, norm, replier, type T, title, unquote } from './building_text.ts';
import type { ModelPart, ModelParts } from './model_parts.ts';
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
}
//  As a thing keeps it: the model it's of (by hash: another model's parts are
//  others), and each part's changes by its place in the file's nodes
export interface PartsData {
    of: string;
    changed: Record<string, PartChange>;
}

//  As asked for: each field put in place of what it was, null taking it away
//  (|at| in metres as the thing is drawn); null in place of all of them
export type PartAsk = { hide?: boolean; gone?: boolean; at?: Three | null; turn?: Three | null; size?: number | null } | null;

//  The model a thing is drawn as, for its parts
export interface PartedModel extends ModelParts {
    sha256: string;
    //  its licence, where it's known
    licence?: string;
}

//  What there is to change of one (space.edited's parting)
export interface Parting {
    thing: string;
    parts: ModelPart[];
    more: number;
    //  metres one of the file's units is drawn as
    per: number;
}

export const partsOf = (data: Record<string, unknown>): PartsData | null => (data.parts && Object.keys((data.parts as PartsData).changed ?? {}).length ? (data.parts as PartsData) : null);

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
            !Object.keys(a).every(k => ['hide', 'gone', 'at', 'turn', 'size'].includes(k)) ||
            ['hide', 'gone'].some(k => k in a && 'boolean' !== typeof a[k]) ||
            ('at' in a && null !== a.at && !three(a.at, 1000)) ||
            ('turn' in a && null !== a.turn && !three(a.turn, 3600)) ||
            ('size' in a && null !== a.size && !('number' === typeof a.size && Number.isFinite(a.size) && a.size > 0))
        ) {
            return null;
        }
    }
    return Object.fromEntries(entries) as Record<string, PartAsk>;
}

const fine = (v: number): number => Number(v.toPrecision(6));

export class BuildingParts {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private modelOf(thing: Instance): PartedModel | null {
        return 'figure' === thing.data.kind || 'partition' === thing.data.kind || thing.data.globe ? null : (this.b.deps.partsOf?.(thing.data) ?? null);
    }

    //  metres one of |model|'s units is drawn as on |thing| (as the views fit
    //  it: web/space_common.js fit)
    private per(thing: Instance, model: PartedModel): number {
        const box = (thing.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
        const m = model.size;
        return (m && Math.min(box.x / (m.x || 1), box.y / (m.y || 1), box.z / (m.z || 1))) || 1;
    }

    //  |asked| put into |data|; why not, if it can't be
    change(thing: Instance, asked: Record<string, PartAsk>, data: Record<string, unknown>, t: T): EditReply | null {
        const r = replier(t);
        const the = cap(withArticle(title(thing), 'the'));
        const model = this.modelOf(thing);
        if (!model?.parts.length) {
            return r('build.part.none', { thing: the });
        }
        //  a licence with no derivatives lets nothing of it be changed
        if (/\bND\b|no[ -]?deriv/i.test(model.licence ?? '') && !Object.values(asked).every(a => null === a)) {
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
                const turn = a.turn && (a.turn.map(v => norm(Math.round(v * 10) / 10)) as Three);
                turn?.some(Boolean) ? (c.turn = turn) : delete c.turn;
            }
            if (undefined !== a.size) {
                if (null !== a.size && !(a.size >= Sizes[0] && a.size <= Sizes[1])) {
                    return r('build.part.size', { least: Sizes[0], most: Sizes[1] });
                }
                null !== a.size && 1 !== a.size ? (c.size = fine(a.size)) : delete c.size;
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
        if (Object.keys(changed).length) {
            data.parts = { of: model.sha256, changed } satisfies PartsData;
        } else {
            delete data.parts;
        }
        return null;
    }

    //  What was |asked| of |after|, in words
    changed(asked: Record<string, PartAsk>, after: Instance, t: T): string {
        if ('all' in asked) {
            return t('build.part.all');
        }
        const model = this.modelOf(after);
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
                      ].filter(Boolean);
                return `${model?.parts.find(p => String(p.n) === n)?.name ?? n}: ${what.join(', ')}`;
            })
            .join('; ');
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
        const parting: Parting = { thing: thing.id, parts: model.parts, more: model.more, per: this.per(thing, model) };
        return { ...r('build.part.parting', { thing: the, parts: `${names.slice(0, 40).join(', ')}${more ? ` ${t('build.part.more', { count: more })}` : ''}` }), parting };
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
        const quoted = /^"([^"]+)"\s*([\s\S]*)$/.exec(words.trim());
        const text = (quoted ? quoted[1]! : words).trim().toLowerCase();
        const part = model.parts
            .filter(p => (quoted ? text === p.name.toLowerCase() : text.startsWith(`${p.name.toLowerCase()} `)))
            .sort((a, b) => b.name.length - a.name.length)[0];
        if (!part) {
            return replier(t)('build.part.unknown', { thing: cap(withArticle(title(thing), 'the')), part: unquote(words.trim()) });
        }
        const what = (quoted ? quoted[2]! : words.trim().slice(part.name.length)).trim().toLowerCase();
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
            return usage;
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
