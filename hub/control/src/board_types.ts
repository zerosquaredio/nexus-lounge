//  Value types boards define themselves (build_board_types.md; value types
//  §4). A type is an asset: an asset.item record of kind "type" whose one
//  version is a small JSON file, keyed by that file's SHA-256, so a type
//  is named by its content and never changes once published. The file
//  gives its version, its category and its fields; the record its name,
//  description, tags, rating, licence and credit.
//
//  The hub checks the file here, field by field, and refuses a file that
//  breaks a rule whole, saying why. Its fields become the same specs the
//  shared types have (object_types.ts), so values of a board type are
//  checked as theirs are: by kind, with nothing of the board's running.

import { Categories, type ValueSpec } from './object_types.ts';
import type { Rating } from './listing.ts';

//  the most a type's file may be
export const MaxTypeBytes = 16 * 1024;
export const MaxFields = 16;
//  tags shown and searched, of those the record gives
export const MaxTags = 5;
const Big = 1e15;
const TenYears = 10 * 365 * 24 * 3600;
const FieldNameRe = /^[a-z][A-Za-z0-9]{0,31}$/;
const WordRe = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const TagRe = /^[a-z0-9][a-z0-9-]{0,31}$/;

//  A field of a board type: its name, how it is labelled, and its spec
export interface TypeField {
    name: string;
    label: string;
    spec: ValueSpec;
}

//  What a type's file says
export interface TypeFile {
    version: number;
    category: string;
    fields: TypeField[];
}

//  A board type the hub keeps: its file's content, and its record's
export interface KeptType extends TypeFile {
    sha256: string; //  its file's, and its record's key
    did: string; //     the account that publishes it
    cid: string; //     its record's version, as last read
    name: string;
    description: string;
    tags: string[];
    rating: Rating;
    licence: { id: string; url?: string };
    credit: { author?: string };
    //  the type it was based on, or the version before, if its record says
    basedOn?: string;
    //  true once its record is gone: its objects keep working on the copy
    withdrawn?: boolean;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && 'object' === typeof v && !Array.isArray(v) ? (v as Json) : {});
//  text shown to everyone: plain, as chat is, and cut short
export const plain = (v: unknown, max: number): string | undefined => {
    if ('string' !== typeof v) {
        return undefined;
    }
    const clean = v
        .replace(/(?!‍)[\p{Cc}\p{Cf}]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return Array.from(clean).slice(0, max).join('').trim() || undefined;
};
const whole = (v: unknown, min: number, max: number) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

//  A field, or why it can't be one
function fieldOf(value: unknown, i: number): TypeField | string {
    const f = obj(value);
    const name = f.name;
    if ('string' !== typeof name || !FieldNameRe.test(name)) {
        return `field ${i + 1}'s "name" is a letter, then letters and digits, at most 32 (as "caught")`;
    }
    const label = plain(f.label, 40) ?? name;
    const field = (spec: ValueSpec): TypeField => ({ name, label, spec });
    switch (f.kind) {
        case 'number': {
            const ok = (n: unknown) => 'number' === typeof n && Number.isFinite(n) && Math.abs(n) <= Big;
            if (!ok(f.min) || !ok(f.max) || !((f.min as number) < (f.max as number))) {
                return `${name}: a number has a "min" below its "max", both within 10^15 either way`;
            }
            if (undefined !== f.unit && !plain(f.unit, 16)) {
                return `${name}: its "unit" is text, at most 16`;
            }
            const unit = plain(f.unit, 16);
            return field({
                kind: 'number',
                min: f.min as number,
                max: f.max as number,
                ...(unit ? { unit } : {}),
            });
        }
        case 'text':
            if (!whole(f.maxLength, 1, 200)) {
                return `${name}: text has a "maxLength", 1 to 200`;
            }
            return field({ kind: 'label', maxLength: f.maxLength as number });
        case 'choice': {
            const of = f.of;
            if (
                !Array.isArray(of) ||
                of.length < 1 ||
                of.length > 16 ||
                of.some(w => 'string' !== typeof w || !WordRe.test(w)) ||
                new Set(of).size !== of.length
            ) {
                return `${name}: a choice is "of" 1 to 16 words, each once, lowercase letters, digits and "-"`;
            }
            return field({ kind: 'choice', of: of as string[] });
        }
        case 'boolean':
            return field({ kind: 'boolean' });
        case 'time':
            if (!whole(f.maxAge, 60, TenYears)) {
                return `${name}: a time has a "maxAge" in seconds, 60 to ten years`;
            }
            return field({ kind: 'time', maxAgeMs: (f.maxAge as number) * 1000 });
        default:
            return `${name}: its "kind" is number, text, choice, boolean or time`;
    }
}

//  A type's file, or why the hub won't take it
export function typeFileOf(body: Buffer): TypeFile | string {
    if (body.length > MaxTypeBytes) {
        return `the file is over ${MaxTypeBytes / 1024} KB`;
    }
    let v: Json;
    try {
        const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
        if (!parsed || 'object' !== typeof parsed || Array.isArray(parsed)) {
            return 'the file is not a JSON object';
        }
        v = parsed as Json;
    } catch {
        return 'the file is not JSON';
    }
    if (!whole(v.version, 1, 1_000_000)) {
        return 'its "version" is a whole number, 1 to 1000000';
    }
    const category = v.category;
    if ('string' !== typeof category || !TagRe.test(category)) {
        return `its "category" is one of ${Categories.join(', ')}`;
    }
    const given = v.fields;
    if (!Array.isArray(given) || given.length < 1 || given.length > MaxFields) {
        return `it has 1 to ${MaxFields} "fields"`;
    }
    const fields: TypeField[] = [];
    for (const [i, f] of given.entries()) {
        const field = fieldOf(f, i);
        if ('string' === typeof field) {
            return field;
        }
        if (fields.some(x => x.name === field.name)) {
            return `two fields are named ${field.name}`;
        }
        fields.push(field);
    }
    return { version: v.version as number, category, fields };
}

//  A type's category as this hub shows it: one it doesn't know yet is other
export const categoryShown = (c: string) => (Categories.includes(c) ? c : 'other');

//  A kept type's fields as the specs checkValues takes
export function specsOf(t: TypeFile): Record<string, ValueSpec> {
    return Object.fromEntries(t.fields.map(f => [f.name, f.spec]));
}

//  A board type's address in a manifest's "values": the account, the
//  collection (an asset.item), and the file's hash; null if it's a shared
//  type's name, or not an address
const AddressRe =
    /^at:\/\/(did:[a-z]+:[a-zA-Z0-9._:%-]{1,200})\/([a-zA-Z0-9.-]{1,200}\.asset\.item)\/([0-9a-f]{64})$/;
export function boardTypeOf(values: string): { did: string; collection: string; sha256: string } | null {
    const m = AddressRe.exec(values);
    return m ? { did: m[1]!, collection: m[2]!, sha256: m[3]! } : null;
}

//  The tags shown of those a record gives (its "themes")
export function tagsOf(themes: unknown): string[] {
    const out: string[] = [];
    for (const t of Array.isArray(themes) ? themes.slice(0, 20) : []) {
        const tag = 'string' === typeof t ? t.trim().toLowerCase() : '';
        if (TagRe.test(tag) && !out.includes(tag)) {
            out.push(tag);
        }
    }
    return out.slice(0, MaxTags);
}
