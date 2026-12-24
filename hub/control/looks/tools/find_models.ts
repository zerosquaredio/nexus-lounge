//  Finds models by tag, words, licence or triangles, in the folders given:
//  downloads, drafts, a node's shared folders, the hub's own library. There
//  is no index to keep up: the records beside the models are read each time.
//
//    node find_models.ts [WORD...] [--in DIR ...] [options]
//
//  WORD            each must be found: as a tag, or in the name, the words,
//                  the maker, the licence's or the file's own path
//  --tag TAG       has this very tag, ours or its maker's (repeat for more)
//  --licence L     cc0, cc-by, or any start of its name ("cc-by-nc"); cc-by
//                  is CC BY alone, not its NC, SA or ND kinds
//  --max-triangles N, --min-triangles N
//  --in DIR        where to look (repeat); else the folders of the
//                  CYBERSPACE_MODELS variable, set apart as a PATH is
//  --loose         models with no record too (working copies, mostly)
//  --untagged      only those with none of our tags
//  --tags          the tags, ours and then makers', with how many have each
//  --check         our tags that aren't in the short list (model_tags.hjson)
//  --json          the records as JSON
//
//  What is read, for a model:
//    gallery.hjson   its entries (docs/development/build_galleries.md)
//    CREDITS.md      its table: File, Work, Maker, Licence, Changes
//    library.json    a library's list
//    credit.json     one download's record (its model is the folder)
//    *.tags.hjson    our tags for models that have no gallery entry:
//                    { root: DIR (optional), models: { "PATH": [TAG, ...] } }

import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Hjson from 'hjson';
import { isReference, readGallery } from '../../src/gallery.ts';

export interface Found {
    //  the model's file, or a download's folder
    path: string;
    title: string;
    words: string;
    by: string;
    licence: string;
    url: string;
    //  our own tags, and its maker's
    ours: string[];
    makers: string[];
    triangles: number | null;
    //  the record it's from; '' for a loose file
    from: string;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => null !== v && 'object' === typeof v && !Array.isArray(v);
const text = (v: unknown): string => ('string' === typeof v ? v.trim() : '');
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const slashed = (p: string): string => p.split('\\').join('/');
export const tagOf = (v: string): string => v.trim().toLowerCase().replace(/[\s_]+/g, '-');
const isModel = (f: string): boolean => ['.glb', '.vrm'].includes(extname(f).toLowerCase());

//  A licence's short name, as SPDX writes it, from however it was written:
//  "CC Attribution", "[CC BY 4.0](...)", "CC-BY-4.0". Where more than one is
//  named (parts of a model, or a remark on another), the strictest, so that
//  a search for free ones never shows one that isn't
export function licenceName(written: string): string {
    const s = written.replace(/\]\([^)]*\)/g, ']').replace(/[[\]*]/g, '');
    const gpl = /GPL[\s-]*v?([\d.]+)?/i.exec(s);
    if (gpl) {
        return `GPL${gpl[1] ? '-' + gpl[1] : ''}`;
    }
    if (/CC[\s-]?BY|CC Attribution|Creative Commons Attribution/i.test(s)) {
        const kinds: [string, RegExp][] = [['NC', /\bNC\b|Non-?Commercial/i], ['SA', /\bSA\b|Share-?Alike/i], ['ND', /\bND\b|No-?Deriv/i]];
        return ['CC-BY', ...kinds.filter(([, re]) => re.test(s)).map(([k]) => k)].join('-');
    }
    return /CC[\s-]?0|public domain/i.test(s) ? 'CC0' : s.trim().slice(0, 40);
}

//  How many triangles a .glb or .vrm has, from its header alone; null for
//  one that can't be read
export function trianglesOf(file: string): number | null {
    let fd: number | null = null;
    try {
        fd = openSync(file, 'r');
        const head = Buffer.alloc(20);
        readSync(fd, head, 0, 20, 0);
        const length = head.readUInt32LE(12);
        if ('glTF' !== head.toString('latin1', 0, 4) || length > 64 * 1024 * 1024) {
            return null;
        }
        const body = Buffer.alloc(length);
        readSync(fd, body, 0, length, 20);
        const g = JSON.parse(body.toString('utf8')) as {
            accessors?: { count: number }[];
            meshes?: { primitives: { mode?: number; indices?: number; attributes: Record<string, number> }[] }[];
        };
        let n = 0;
        for (const p of (g.meshes ?? []).flatMap(m => m.primitives)) {
            const count = g.accessors?.[p.indices ?? p.attributes.POSITION ?? -1]?.count ?? 0;
            const mode = p.mode ?? 4;
            n += 4 === mode ? Math.floor(count / 3) : 5 === mode || 6 === mode ? Math.max(0, count - 2) : 0;
        }
        return n;
    } catch {
        return null;
    } finally {
        if (null !== fd) {
            closeSync(fd);
        }
    }
}

const link = (cell: string): { text: string; url: string } => {
    const m = /\[([^\]]*)\]\(([^)]*)\)/.exec(cell);
    return m ? { text: m[1]!, url: m[2]! } : { text: cell, url: '' };
};

//  The models of a CREDITS.md's table, by its headings
export function readCredits(file: string): Found[] {
    const out: Found[] = [];
    let heads: string[] | null = null;
    //  one credit for the whole file ("Credit: **Maker, Work, CC BY 4.0**"),
    //  where its table has no column for it
    let whole = '';
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        whole = /^Credit:\s*(.+)/.exec(line)?.[1]?.replace(/\*/g, '') ?? whole;
        if (!line.startsWith('|')) {
            heads = null;
            continue;
        }
        const cells = line.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map(c => c.trim());
        if (!heads) {
            heads = cells.map(c => c.toLowerCase());
            continue;
        }
        if (cells.every(c => /^:?-+:?$/.test(c))) {
            continue;
        }
        const cell = (name: string): string => cells[heads!.indexOf(name)] ?? '';
        const work = link(cell('work'));
        for (const name of cell('file').replace(/`/g, '').split(/,\s*|<br>/).filter(isModel)) {
            out.push({ path: join(dirname(file), name), title: work.text || name, words: [cell('clips'), cell('changes')].filter(Boolean).join('; '), by: link(cell('maker')).text || whole.split(',')[0]!, licence: licenceName(cell('licence') || whole), url: work.url, ours: [], makers: [], triangles: null, from: file });
        }
    }
    return out;
}

//  Every model with a record under |roots|, each once; |loose|, those with
//  none too. What couldn't be read is said to |note|
export function findModels(roots: string[], loose = false, note: (s: string) => void = () => {}): Found[] {
    const found = new Map<string, Found>();
    const tagged: [string, string[]][] = [];
    const lone: string[] = [];
    const keyOf = (p: string): string => slashed(resolve(p)).toLowerCase();
    const add = (f: Found): void => {
        f.path = slashed(resolve(f.path));
        const was = found.get(keyOf(f.path));
        if (!was) {
            found.set(keyOf(f.path), f);
            return;
        }
        //  told of in two records: what the first leaves out, from the other
        was.words ||= f.words;
        was.by ||= f.by;
        was.licence ||= f.licence;
        was.url ||= f.url;
        was.ours = [...new Set([...was.ours, ...f.ours])];
    };
    const json = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const readers: [RegExp, (file: string) => void][] = [
        [/^gallery\.hjson$/, file => {
            for (const m of readGallery(file).items) {
                if ('model' === m.kind && !isReference(m.model)) {
                    const c = m.credit;
                    add({ path: resolve(dirname(file), m.model), title: m.title, words: m.words ?? '', by: c?.by ?? '', licence: licenceName(c?.licence ?? ''), url: c?.url ?? '', ours: m.tags.map(tagOf), makers: [], triangles: null, from: file });
                }
            }
        }],
        [/^CREDITS\.md$/, file => readCredits(file).filter(f => existsSync(f.path)).forEach(add)],
        [/^library\.json$/, file => {
            //  a plain list of entries, or names each with its variants
            const list = json(file);
            const names = (isObject(list) && Array.isArray(list.names) ? list.names : Array.isArray(list) ? list : []).filter(isObject);
            for (const e of names.flatMap(n => (Array.isArray(n.variants) ? n.variants.filter(isObject).map((v): Json => ({ ...n, ...v })) : [n]))) {
                const c = isObject(e.credit) ? e.credit : {};
                if (isModel(text(e.file))) {
                    add({ path: join(dirname(file), text(e.file)), title: text(e.name), words: text(e.words) || text(e.about), by: text(c.text), licence: licenceName(text(c.licence)), url: text(c.url), ours: texts(e.tags).map(tagOf), makers: [], triangles: null, from: file });
                }
            }
        }],
        [/^credit\.json$/, file => {
            const c = json(file);
            if (isObject(c)) {
                add({ path: dirname(file), title: text(c.name), words: text(c.description), by: text(c.author), licence: licenceName(text(c.licence)), url: text(c.url), ours: [], makers: texts(c.tags).map(tagOf), triangles: 'number' === typeof c.triangles ? c.triangles : null, from: file });
            }
        }],
        [/\.tags\.hjson$/, file => {
            const t: unknown = Hjson.parse(readFileSync(file, 'utf8'));
            const root = isObject(t) && t.root ? resolve(dirname(file), text(t.root)) : dirname(file);
            for (const [path, tags] of Object.entries(isObject(t) && isObject(t.models) ? t.models : {})) {
                tagged.push([resolve(root, path), texts(tags).map(tagOf)]);
            }
        }],
    ];
    const walk = (dir: string): void => {
        let entries;
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        } catch (e) {
            note(`${dir}: ${(e as Error).message}`);
            return;
        }
        //  a download's own files are its record's, not models of ours
        const download = entries.some(e => 'credit.json' === e.name);
        for (const e of entries) {
            const path = join(dir, e.name);
            if (e.isDirectory()) {
                if (!download && 'node_modules' !== e.name && !e.name.startsWith('.')) {
                    walk(path);
                }
                continue;
            }
            const read = readers.find(([re]) => re.test(e.name))?.[1];
            try {
                read?.(path);
            } catch (err) {
                note(`${path}: ${(err as Error).message}`);
            }
            if (isModel(e.name)) {
                lone.push(path);
            }
        }
    };
    roots.forEach(walk);
    if (loose) {
        for (const path of lone.filter(p => !found.has(keyOf(p)))) {
            add({ path, title: basename(path), words: '', by: '', licence: '', url: '', ours: [], makers: [], triangles: null, from: '' });
        }
    }
    for (const [path, tags] of tagged) {
        const f = found.get(keyOf(path));
        if (f) {
            f.ours = [...new Set([...f.ours, ...tags])];
        } else if (roots.some(r => keyOf(path).startsWith(keyOf(r) + '/'))) {
            note(`tags for a model that isn't there, or has no record: ${slashed(path)}`);
        }
    }
    return [...found.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export interface Wanted {
    words?: string[];
    tags?: string[];
    licence?: string;
    max?: number;
    min?: number;
    untagged?: boolean;
}

//  Whether |f| is what's wanted. Its triangles are counted only if asked for
export function suits(f: Found, w: Wanted): boolean {
    const tags = new Set([...f.ours, ...f.makers]);
    const all = [f.title, f.words, f.by, f.licence, f.path].join('\n').toLowerCase();
    if (!(w.words ?? []).every(t => tags.has(tagOf(t)) || all.includes(t.toLowerCase())) || !(w.tags ?? []).every(t => tags.has(tagOf(t)))) {
        return false;
    }
    if (w.untagged && f.ours.length) {
        return false;
    }
    if (w.licence) {
        const l = licenceName(w.licence).toLowerCase();
        const own = f.licence.toLowerCase();
        if ('cc-by' === l ? own !== l : !own.startsWith(l)) {
            return false;
        }
    }
    if (undefined !== w.max || undefined !== w.min) {
        f.triangles ??= trianglesOf(f.path);
        return null !== f.triangles && f.triangles <= (w.max ?? Infinity) && f.triangles >= (w.min ?? 0);
    }
    return true;
}

//  Our short list: every tag of its groups
export function shortList(file = join(dirname(fileURLToPath(import.meta.url)), 'model_tags.hjson')): Set<string> {
    const t: unknown = Hjson.parse(readFileSync(file, 'utf8'));
    return new Set(Object.values(isObject(t) ? t : {}).flatMap(texts).map(tagOf));
}

function main(args: string[]): void {
    const valued = ['--in', '--tag', '--licence', '--max-triangles', '--min-triangles'];
    const flags = ['--loose', '--untagged', '--tags', '--check', '--json'];
    const given = new Map<string, string[]>();
    const words: string[] = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i]!;
        if (valued.includes(a) && args[i + 1]) {
            given.set(a, [...(given.get(a) ?? []), args[++i]!]);
        } else if (flags.includes(a)) {
            given.set(a, []);
        } else if (a.startsWith('--')) {
            console.error(`not an option, or its value is missing: ${a}`);
            process.exit(2);
        } else {
            words.push(a);
        }
    }
    const roots = given.get('--in') ?? (process.env.CYBERSPACE_MODELS ?? '').split(delimiter).filter(Boolean);
    const missing = roots.filter(r => !existsSync(r) || !statSync(r).isDirectory());
    const number = (name: string): number | undefined => (given.has(name) ? Number(given.get(name)![0]) : undefined);
    const [max, min] = [number('--max-triangles'), number('--min-triangles')];
    if (!roots.length || missing.length || [max, min].some(n => undefined !== n && !(n >= 0))) {
        console.error(missing.length ? `not a folder: ${missing.join(', ')}` : roots.length ? 'triangles: a number' : 'say where to look: --in DIR, or CYBERSPACE_MODELS');
        process.exit(2);
    }
    const all = findModels(roots, given.has('--loose'), s => console.error(s));
    const hits = all.filter(f => suits(f, { words, tags: given.get('--tag'), licence: given.get('--licence')?.[0], max, min, untagged: given.has('--untagged') }));
    if (given.has('--check')) {
        const known = shortList();
        const odd = hits.flatMap(f => f.ours.filter(t => !known.has(t)).map(t => `${t}: ${f.path}`));
        console.log(odd.length ? odd.join('\n') : 'every tag of ours is in the short list');
        process.exitCode = odd.length ? 1 : 0;
        return;
    }
    if (given.has('--tags')) {
        for (const [whose, of] of [['Ours', (f: Found) => f.ours], ["Makers'", (f: Found) => f.makers]] as const) {
            const counts = new Map<string, number>();
            hits.flatMap(of).forEach(t => counts.set(t, (counts.get(t) ?? 0) + 1));
            console.log(`${whose}: ${[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => `${t} ${n}`).join(', ') || 'none'}`);
        }
        return;
    }
    hits.forEach(f => (f.triangles ??= trianglesOf(f.path)));
    if (given.has('--json')) {
        console.log(JSON.stringify(hits, null, 1));
        return;
    }
    for (const f of hits) {
        const facts = [f.by, f.licence || 'no licence recorded', null === f.triangles ? '' : `${f.triangles.toLocaleString('en')} triangles`].filter(Boolean).join(', ');
        console.log(`${f.title} (${facts})\n    ${f.ours.length ? f.ours.join(', ') : 'no tags of ours'}\n    ${f.path}`);
    }
    console.log(`${hits.length} of ${all.length} models`);
}

if (/find_models\.ts$/.test(process.argv[1] ?? '')) {
    main(process.argv.slice(2));
}
