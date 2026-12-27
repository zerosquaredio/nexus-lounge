//  What a node says each of its files is (node 1.8; the node's about.ts):
//  a title, maker, licence and description, a model's triangles and movements, and tags.
//  A node's words, so checked and cleaned before they're kept, and shown as
//  words alone: all of it to its owner; to others who may see the file, its
//  credit and description (saidOfFile), never its tags.

export interface FileAbout {
    title?: string;
    by?: string;
    licence?: string;
    //  what it is, in a sentence or two (1.12)
    description?: string;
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
}

export function saidOfFile(a: FileAbout | null | undefined): FileSaid {
    const work = [a?.title, a?.by && `by ${a.by}`].filter(Boolean).join(' ');
    const credit = [work, a?.licence].filter(Boolean).join(', ');
    return { ...(credit ? { credit } : {}), ...(a?.description ? { description: a.description } : {}) };
}

export const MaxFileTags = 20;
export const MaxDescription = 500;

const clean = (v: unknown, max: number): string =>
    'string' === typeof v ? Array.from(v.slice(0, max * 8).replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()).slice(0, max).join('') : '';
//  A description, of a file or a folder
export const fileWords = (v: unknown): string => clean(v, MaxDescription);
const whole = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : 0);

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
        triangles: whole(r.triangles),
        clips: whole(r.clips),
        own: true === r.own,
    }).filter(([, v]) => v);
    const tags = Array.isArray(r.tags) ? [...new Set(r.tags.slice(0, 100).map(fileTag).filter(Boolean))].slice(0, MaxFileTags) : [];
    return said.length || tags.length ? { ...Object.fromEntries(said), tags } : null;
}
