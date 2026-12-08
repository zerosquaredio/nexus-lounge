//  The parts every asset record shares (assets.md §3: art, models, live
//  objects' programs and types): files named by their hash, with a blob to
//  fetch when the board attached one, a licence and a credit. Each kind's reader takes these from here
//  and adds only its own fields, so a check made for one kind is made for
//  all of them.

import { clean, obj, Sha256Re, type Json } from './input.ts';

//  A file a record names: its hash and size, and the blob to fetch it by
//  when the record has one (a board's files come from the board, so a
//  blob is optional: board manifest decision 4)
export interface NamedFile {
    sha256: string;
    size: number;
    cid: string | null;
}

export interface Licence {
    id: string;
    url?: string;
    text?: string;
}

export interface Credit {
    author?: string;
    group?: string;
    note?: string;
}

//  the longest blob address taken
const MaxCidLength = 200;
//  a licence's address: https, nothing that could end it early in a page
const LicenceUrlRe = /^https:\/\/[^\s"'<>]+$/;

//  The file one of a record's versions names, if it is a whole one no
//  larger than |maxBytes| (and of |mediaType|, when one is required). A
//  blob, when the version has one, must be a whole one too
export function namedFile(version: Json, maxBytes: number, mediaType?: string): NamedFile | null {
    const file = obj(version.file);
    const blob = undefined === version.blob ? null : obj(obj(version.blob).ref);
    const size = file.size;
    if (
        'string' !== typeof file.sha256 ||
        !Sha256Re.test(file.sha256) ||
        (undefined !== mediaType && mediaType !== file.mediaType) ||
        !Number.isInteger(size) ||
        (size as number) < 1 ||
        (size as number) > maxBytes ||
        (null !== blob && ('string' !== typeof blob.$link || blob.$link.length > MaxCidLength))
    ) {
        return null;
    }
    return { sha256: file.sha256, size: size as number, cid: null === blob ? null : (blob.$link as string) };
}

//  A record's licence: its id ("custom" when none), an https address, and
//  its text when |withText|
export function licenceOf(record: Json, withText = true): Licence {
    const licence = obj(record.licence);
    const url = clean(licence.url, 512);
    const text = withText ? clean(licence.text, 500) : undefined;
    return {
        id: clean(licence.id, 64) ?? 'custom',
        ...(url && LicenceUrlRe.test(url) ? { url } : {}),
        ...(text ? { text } : {}),
    };
}

//  A record's credit: its author, and its group and note when |full|
export function creditOf(record: Json, full = true): Credit {
    const credit = obj(record.credit);
    const author = clean(credit.author, 80);
    const group = full ? clean(credit.group, 80) : undefined;
    const note = full ? clean(credit.note, 200) : undefined;
    return {
        ...(author ? { author } : {}),
        ...(group ? { group } : {}),
        ...(note ? { note } : {}),
    };
}
