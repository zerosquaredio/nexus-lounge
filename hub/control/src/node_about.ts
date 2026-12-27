//  What a node says each of its files is (node 1.8; the node's about.ts):
//  a title, maker, licence and description, a model's triangles and movements, and tags.
//  A node's words, so checked and cleaned before they're kept, and shown as
//  words alone: all of it to its owner; to others who may see the file, its
//  credit and description (saidOfFile), never its tags.

import { esc } from './html.ts';

export interface FileAbout {
    title?: string;
    by?: string;
    licence?: string;
    //  what it is, in a sentence or two (1.12)
    description?: string;
    //  the work's own page and its licence's, https alone, and what was
    //  changed in it (1.13)
    source?: string;
    licenceUrl?: string;
    changes?: string;
    triangles?: number;
    clips?: number;
    //  its owner has said something of it (1.9)
    own?: boolean;
    tags: string[];
}

//  What's said of a file to whoever may see it: whose it is, in a line, as
//  a maker's licence mostly asks, and what it is
export interface FileSaid {
    credit?: string;
    description?: string;
    source?: string;
    licenceUrl?: string;
    changes?: string;
}

export function saidOfFile(a: FileAbout | null | undefined): FileSaid {
    const work = [a?.title, a?.by && `by ${a.by}`].filter(Boolean).join(' ');
    const credit = [work, a?.licence].filter(Boolean).join(', ');
    return onlySaid({ ...a, credit });
}

//  of |f|, what's said of it alone
export const onlySaid = (f: FileSaid): FileSaid =>
    Object.fromEntries((['credit', 'description', 'source', 'licenceUrl', 'changes'] as const).flatMap(k => (f[k] ? [[k, f[k]]] : [])));

//  The links a credit has, as HTML, before |more|; '' for none
export const creditLinks = (f: Pick<FileSaid, 'source' | 'licenceUrl'>): string =>
    [f.source && `<a href="${esc(f.source)}" rel="nofollow noopener">its source</a>`, f.licenceUrl && `<a href="${esc(f.licenceUrl)}" rel="nofollow noopener">its licence</a>`].filter(Boolean).join(', ');

export const MaxFileTags = 20;
export const MaxDescription = 500;
export const MaxChanges = 1000;

const clean = (v: unknown, max: number): string =>
    'string' === typeof v ? Array.from(v.slice(0, max * 8).replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()).slice(0, max).join('') : '';
//  A description, of a file or a folder
export const fileWords = (v: unknown): string => clean(v, MaxDescription);
const whole = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : 0);

//  A link a node gave: https, with nobody's name or password in it
export function fileLink(v: unknown): string {
    if ('string' !== typeof v || v.length > 500) {
        return '';
    }
    try {
        const u = new URL(v);
        return 'https:' === u.protocol && !u.username && !u.password && u.href.length <= 500 ? u.href : '';
    } catch {
        return '';
    }
}

//  A tag as it's kept and asked for: lowercase, with hyphens
export const fileTag = (v: unknown): string =>
    clean(v, 40)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');

//  |raw| as far as it's usable; null when it says nothing
export function fileAbout(raw: unknown): FileAbout | null {
    if (!raw || 'object' !== typeof raw) {
        return null;
    }
    const r = raw as Record<string, unknown>;
    const said = Object.entries({
        title: clean(r.title, 120),
        by: clean(r.by, 120),
        licence: clean(r.licence, 40),
        description: fileWords(r.description),
        source: fileLink(r.source),
        licenceUrl: fileLink(r.licenceUrl),
        changes: clean(r.changes, MaxChanges),
        triangles: whole(r.triangles),
        clips: whole(r.clips),
        own: true === r.own,
    }).filter(([, v]) => v);
    const tags = Array.isArray(r.tags) ? [...new Set(r.tags.slice(0, 100).map(fileTag).filter(Boolean))].slice(0, MaxFileTags) : [];
    return said.length || tags.length ? { ...Object.fromEntries(said), tags } : null;
}
