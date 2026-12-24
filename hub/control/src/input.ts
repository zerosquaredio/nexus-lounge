//  Checking what comes from outside: boards' records and reports, nodes'
//  lists, people's settings. One copy of each small check, so they can't
//  drift apart; the differences that are meant (refusing text that's too
//  long rather than cutting it, keeping a listing's lines) are options.

export type Json = Record<string, unknown>;

//  An object's fields, or none when it isn't an object
export function obj(v: unknown): Json {
    return v && 'object' === typeof v && !Array.isArray(v) ? (v as Json) : {};
}

//  An object, or null when it isn't one
export function objOrNull(v: unknown): Json | null {
    return v && 'object' === typeof v && !Array.isArray(v) ? (v as Json) : null;
}

//  Characters never shown as they came: control characters and format
//  characters (direction marks and overrides, invisible spaces, the byte
//  order mark), which could turn a page's text around or hide in it. The
//  zero-width joiner stays, as emoji are made with it
const Unsafe = /(?!\u200d)[\p{Cc}\p{Cf}]/gu;
//  the same, keeping line breaks and tabs
const UnsafeKeepingLines = /(?![\u200d\n\t])[\p{Cc}\p{Cf}]/gu;

export interface CleanOptions {
    //  spaces and line breaks run together into one space, as chat does
    spaces?: boolean;
    //  line breaks and tabs kept (a listing's description)
    lines?: boolean;
}

//  Text with its unsafe characters as spaces, trimmed, however long: for
//  what is then measured or cut by its own rules
export function plain(text: string, options: CleanOptions = {}): string {
    const t = text.replace(options.lines ? UnsafeKeepingLines : Unsafe, ' ');
    return (options.spaces ? t.replace(/\s+/g, ' ') : t).trim();
}

//  Text from outside, made safe to show: unsafe characters as spaces,
//  trimmed, cut to |max| characters (not UTF-16 units); undefined when
//  it isn't text or nothing is left
export function clean(v: unknown, max: number, options: CleanOptions = {}): string | undefined {
    if ('string' !== typeof v) {
        return undefined;
    }
    const cut = Array.from(plain(v, options)).slice(0, max).join('').trim();
    return cut || undefined;
}

//  The same, but refused (null) when longer than |max| rather than cut,
//  for what is a name or a key, where a cut one would be another; empty
//  only when |empty| allows it
export function fits(v: unknown, max: number, empty = false): string | null {
    if ('string' !== typeof v) {
        return null;
    }
    const t = v.replace(Unsafe, ' ').trim();
    return (t || empty) && Array.from(t).length <= max ? t : null;
}

//  A time, as the hub writes it, or null
export function iso(v: unknown): string | null {
    if ('string' !== typeof v || v.length > 40) {
        return null;
    }
    const at = Date.parse(v);
    return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

//  A link to open: https (or http when |http| allows it), no sign-in in
//  it, at most |max| characters; as the URL parser writes it, or null
export function link(v: unknown, http = false, max = 600): string | null {
    if ('string' !== typeof v || v.length > max) {
        return null;
    }
    try {
        const u = new URL(v);
        return ('https:' === u.protocol || (http && 'http:' === u.protocol)) && !u.username && !u.password ? u.href : null;
    } catch {
        return null;
    }
}

//  A file's name by its contents: SHA-256, as lowercase hex
export const Sha256Re = /^[0-9a-f]{64}$/;

export function isSha256(v: unknown): v is string {
    return 'string' === typeof v && Sha256Re.test(v);
}
