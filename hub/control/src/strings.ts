//  The hub's own words in other languages (hub plan H39,
//  docs/development/build_languages.md). One file a language in
//  locales/: its code, its translators by name, and each string by key,
//  in ICU MessageFormat (Unicode's standard), as Resonite's Locale
//  repository has them. English is the source; a string missing from a
//  language, or broken in it, falls back to English.
//
//  The formatter is a small subset of ICU MessageFormat, our own rather
//  than a library's, so the same code can later run in the pages'
//  scripts: plain arguments `{name}`, numbers `{n, number}`, plurals
//  `{n, plural, =0 {...} one {# thing} other {# things}}` (with `#` the
//  number), choices `{x, select, a {...} other {...}}`, and quantities
//  `{h, quantity, metre}` shown in the reader's units (decision 7).
//  Quotes as ICU has them: '' is a quote, and '{' starts quoted text.
//  Plural rules and number formats are the runtime's own (Intl).
//
//  Strings are plain text: a page escapes what it puts in HTML.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

//  A unit a quantity is stored in; what it's shown in follows the reader
export const Units = ['metre', 'degree', 'second', 'celsius', 'kilometre-per-hour'] as const;
export type Unit = (typeof Units)[number];
export type UnitSystem = 'metric' | 'imperial';

export type Arg = string | number;
export type Args = Record<string, Arg>;

type ArgType = 'text' | 'number' | 'plural' | 'select' | 'quantity';
type Part =
    | string
    | { arg: string; type: 'text' }
    | { arg: string; type: 'number' }
    | { arg: string; type: 'quantity'; unit: Unit }
    | { arg: string; type: 'plural'; options: Map<string, Part[]> }
    | { arg: string; type: 'select'; options: Map<string, Part[]> }
    | { hash: true };
export type Message = Part[];

export class MessageError extends Error {}

//  Parse |text| as a message, or throw MessageError saying why
export function parseMessage(text: string): Message {
    let i = 0;
    const fail = (why: string): never => {
        throw new MessageError(`${why} at ${i}`);
    };
    const space = () => {
        while (i < text.length && /\s/.test(text[i] ?? '')) i++;
    };
    const word = (): string => {
        space();
        const m = /^[A-Za-z0-9_=-]+/.exec(text.slice(i));
        if (!m) fail('expected a name');
        i += m![0].length;
        space();
        return m![0];
    };
    //  parts until a closing brace (|nested|) or the end; |inPlural|: # is the number
    const parts = (nested: boolean, inPlural: boolean): Part[] => {
        const out: Part[] = [];
        let lit = '';
        const flush = () => {
            if (lit) out.push(lit);
            lit = '';
        };
        while (i < text.length) {
            const c = text[i];
            if ("'" === c) {
                const next = text[i + 1];
                if ("'" === next) {
                    lit += "'";
                    i += 2;
                } else if ('{' === next || '}' === next || ('#' === next && inPlural)) {
                    //  quoted text, to the next lone quote
                    i++;
                    while (i < text.length) {
                        if ("'" === text[i]) {
                            if ("'" === text[i + 1]) {
                                lit += "'";
                                i += 2;
                                continue;
                            }
                            break;
                        }
                        lit += text[i++];
                    }
                    if (i >= text.length) fail('an unclosed quote');
                    i++;
                } else {
                    lit += c;
                    i++;
                }
            } else if ('{' === c) {
                flush();
                i++;
                out.push(argument());
            } else if ('}' === c) {
                if (!nested) fail('a } with no {');
                break;
            } else if ('#' === c && inPlural) {
                flush();
                out.push({ hash: true });
                i++;
            } else {
                lit += c;
                i++;
            }
        }
        flush();
        return out;
    };
    const argument = (): Part => {
        const arg = word();
        if ('}' === text[i]) {
            i++;
            return { arg, type: 'text' };
        }
        if (',' !== text[i]) fail('expected , or }');
        i++;
        const type = word();
        if ('number' === type) {
            if ('}' !== text[i]) fail('expected }');
            i++;
            return { arg, type: 'number' };
        }
        if ('quantity' === type) {
            if (',' !== text[i]) fail('a quantity needs its unit');
            i++;
            const unit = word() as Unit;
            if (!Units.includes(unit)) fail(`an unknown unit "${unit}"`);
            if ('}' !== text[i]) fail('expected }');
            i++;
            return { arg, type: 'quantity', unit };
        }
        if ('plural' !== type && 'select' !== type) fail(`an unknown type "${type}"`);
        if (',' !== text[i]) fail(`a ${type} needs its options`);
        i++;
        const options = new Map<string, Part[]>();
        space();
        while (i < text.length && '}' !== text[i]) {
            const key = word();
            if ('{' !== text[i]) fail(`expected { after ${key}`);
            i++;
            if (options.has(key)) fail(`${key} twice`);
            options.set(key, parts(true, 'plural' === type));
            if ('}' !== text[i]) fail('an unclosed option');
            i++;
            space();
        }
        if ('}' !== text[i]) fail(`an unclosed ${type}`);
        i++;
        if (!options.has('other')) fail(`a ${type} needs "other"`);
        return { arg, type: type as 'plural' | 'select', options };
    };
    const message = parts(false, false);
    if (i < text.length) fail('text after the end');
    return message;
}

//  The arguments a message takes, with their types
export function argsOf(message: Message, into = new Map<string, ArgType>()): Map<string, ArgType> {
    for (const p of message) {
        if ('string' === typeof p || 'hash' in p) continue;
        into.set(p.arg, p.type);
        if ('options' in p) {
            for (const option of p.options.values()) argsOf(option, into);
        }
    }
    return into;
}

//  Whether |lang|'s readers use imperial units by default: by the
//  language's region, or the region its speakers most likely live in
export function unitSystemOf(lang: string): UnitSystem {
    let system = unitSystems.get(lang);
    if (!system) {
        system = unitSystemNow(lang);
        //  (a language is as a browser says it: not kept without end)
        if (unitSystems.size >= 200) {
            unitSystems.clear();
        }
        unitSystems.set(lang, system);
    }
    return system;
}
//  asked for every string filled in, and slow to work out: kept
const unitSystems = new Map<string, UnitSystem>();

function unitSystemNow(lang: string): UnitSystem {
    let region: string | undefined;
    try {
        region = new Intl.Locale(lang).maximize().region;
    } catch {
        region = undefined;
    }
    return region && ['US', 'LR', 'MM'].includes(region) ? 'imperial' : 'metric';
}

//  How a stored quantity is shown: the unit Intl names and the factor
const Shown: Record<Unit, Record<UnitSystem, { unit: string; scale: (v: number) => number }>> = {
    metre: { metric: { unit: 'meter', scale: v => v }, imperial: { unit: 'foot', scale: v => v / 0.3048 } },
    degree: { metric: { unit: 'degree', scale: v => v }, imperial: { unit: 'degree', scale: v => v } },
    second: { metric: { unit: 'second', scale: v => v }, imperial: { unit: 'second', scale: v => v } },
    celsius: { metric: { unit: 'celsius', scale: v => v }, imperial: { unit: 'fahrenheit', scale: v => (v * 9) / 5 + 32 } },
    'kilometre-per-hour': {
        metric: { unit: 'kilometer-per-hour', scale: v => v },
        imperial: { unit: 'mile-per-hour', scale: v => v / 1.609344 },
    },
};

//  |value|, stored in |unit|, as |lang|'s readers write it in |system|
export function formatQuantity(lang: string, value: number, unit: Unit, system: UnitSystem = unitSystemOf(lang)): string {
    const shown = Shown[unit][system];
    return new Intl.NumberFormat(lang, {
        style: 'unit',
        unit: shown.unit,
        unitDisplay: 'short',
        maximumFractionDigits: 1,
    }).format(shown.scale(value));
}

//  |message| filled in with |args|, for readers of |lang|
export function formatMessage(lang: string, message: Message, args: Args = {}, system?: UnitSystem, hash?: number): string {
    let out = '';
    for (const p of message) {
        if ('string' === typeof p) {
            out += p;
        } else if ('hash' in p) {
            out += undefined === hash ? '#' : new Intl.NumberFormat(lang).format(hash);
        } else {
            const v = args[p.arg];
            if ('text' === p.type) {
                out += undefined === v ? `{${p.arg}}` : String(v);
            } else if ('number' === p.type) {
                out += 'number' === typeof v ? new Intl.NumberFormat(lang).format(v) : String(v ?? `{${p.arg}}`);
            } else if ('quantity' === p.type) {
                out += 'number' === typeof v ? formatQuantity(lang, v, p.unit, system) : String(v ?? `{${p.arg}}`);
            } else if ('plural' === p.type) {
                const n = Number(v);
                const exact = p.options.get(`=${n}`);
                const option = exact ?? p.options.get(new Intl.PluralRules(lang).select(n)) ?? p.options.get('other')!;
                out += formatMessage(lang, option, args, system, n);
            } else {
                const option = p.options.get(String(v)) ?? p.options.get('other')!;
                out += formatMessage(lang, option, args, system, hash);
            }
        }
    }
    return out;
}

//  A language's file, as read
export interface Locale {
    code: string;
    authors: string[];
    messages: Map<string, Message>;
}

export const Source = 'en';
const CodeRe = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/;

//  Read and check a language file's text, against English's messages
//  (none when it is English). Strings that don't parse, aren't English's,
//  or take arguments English's don't are left out, each with a problem
export function readLocale(
    code: string,
    text: string,
    english: Map<string, Message> | null
): { locale: Locale; problems: string[] } {
    const problems: string[] = [];
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch (e) {
        throw new MessageError(`${code}.json: not JSON (${(e as Error).message})`);
    }
    const d = data as { localeCode?: unknown; authors?: unknown; messages?: unknown };
    if (!d || 'object' !== typeof d || d.localeCode !== code) {
        throw new MessageError(`${code}.json: its localeCode must be "${code}"`);
    }
    if (!Array.isArray(d.authors) || !d.authors.every(a => 'string' === typeof a)) {
        throw new MessageError(`${code}.json: authors must be a list of names`);
    }
    if (!d.messages || 'object' !== typeof d.messages || Array.isArray(d.messages)) {
        throw new MessageError(`${code}.json: messages must be an object`);
    }
    const messages = new Map<string, Message>();
    for (const [key, value] of Object.entries(d.messages)) {
        if ('string' !== typeof value) {
            problems.push(`${code}.json: ${key} isn't text`);
            continue;
        }
        let message: Message;
        try {
            message = parseMessage(value);
        } catch (e) {
            problems.push(`${code}.json: ${key}: ${(e as Error).message}`);
            continue;
        }
        if (english) {
            const source = english.get(key);
            if (!source) {
                problems.push(`${code}.json: ${key} isn't one of English's`);
                continue;
            }
            const theirs = argsOf(source);
            const wrong = [...argsOf(message)].filter(([arg, type]) => theirs.get(arg) !== type);
            if (wrong.length) {
                problems.push(`${code}.json: ${key} takes ${wrong.map(([a]) => `{${a}}`).join(', ')}, which English's doesn't`);
                continue;
            }
        }
        messages.set(key, message);
    }
    return { locale: { code, authors: d.authors as string[], messages }, problems };
}

//  The languages in a folder of files, English first and required
export class Strings {
    locales = new Map<string, Locale>();
    problems: string[] = [];

    constructor(files: Map<string, string>) {
        const en = files.get(Source);
        if (undefined === en) {
            throw new MessageError(`${Source}.json is missing`);
        }
        const english = readLocale(Source, en, null);
        if (english.problems.length) {
            throw new MessageError(english.problems.join('; '));
        }
        this.locales.set(Source, english.locale);
        for (const [code, text] of files) {
            if (Source === code) continue;
            if (!CodeRe.test(code)) {
                this.problems.push(`${code}.json: not a language code`);
                continue;
            }
            try {
                const read = readLocale(code, text, english.locale.messages);
                this.locales.set(code, read.locale);
                this.problems.push(...read.problems);
            } catch (e) {
                this.problems.push((e as Error).message);
            }
        }
    }

    //  The files in |dir|, by their language codes
    static fromDir(dir: URL | string): Strings {
        const root = dir instanceof URL ? fileURLToPath(dir) : dir;
        const files = new Map<string, string>();
        for (const name of readdirSync(root)) {
            if (name.endsWith('.json')) {
                files.set(name.slice(0, -5).toLowerCase(), readFileSync(join(root, name), 'utf8'));
            }
        }
        return new Strings(files);
    }

    languages(): string[] {
        return [...this.locales.keys()];
    }

    has(key: string): boolean {
        return this.locales.get(Source)!.messages.has(key);
    }

    //  The language to use: one asked for (?lang=, a saved choice) if the
    //  hub has it, else the browser's best (Accept-Language), else English.
    //  A language matches by its whole code, then by its base (pt by pt-br)
    choose(asked: (string | null | undefined)[], acceptLanguage?: string): string {
        const match = (tag: string): string | null => {
            const t = tag.trim().toLowerCase();
            if (!t || '*' === t) return null;
            if (this.locales.has(t)) return t;
            const base = t.split('-')[0] ?? t;
            if (this.locales.has(base)) return base;
            return [...this.locales.keys()].find(code => code.split('-')[0] === base) ?? null;
        };
        for (const a of asked) {
            const m = a ? match(a) : null;
            if (m) return m;
        }
        const wanted = (acceptLanguage ?? '')
            .split(',')
            .map((part, order) => {
                const [tag, ...params] = part.split(';');
                const q = params.map(p => /^\s*q=([0-9.]+)\s*$/.exec(p)).find(Boolean);
                return { tag, q: q ? Number(q[1]) : 1, order };
            })
            .filter(w => w.q > 0)
            .sort((a, b) => b.q - a.q || a.order - b.order);
        for (const w of wanted) {
            const m = match(w.tag ?? '');
            if (m) return m;
        }
        return Source;
    }

    //  The string |key| for |lang|'s readers, filled in with |args|;
    //  English's when |lang| lacks it; the key itself when nobody has it
    t(lang: string, key: string, args?: Args, system?: UnitSystem): string {
        const message = this.locales.get(lang)?.messages.get(key) ?? this.locales.get(Source)!.messages.get(key);
        if (!message) return key;
        const shownIn = this.locales.get(lang)?.messages.has(key) ? lang : Source;
        return formatMessage(shownIn, message, args, system ?? unitSystemOf(lang));
    }
}

//  The hub's own languages, from locales/ beside the code
export const LocalesDir = new URL('../locales/', import.meta.url);
