//  What each of the node's files is, worked out by the node itself (hub
//  plan H55), however the file came: its facts and credit, read from the
//  file and from a CREDITS.md beside it, and tags suggested from those, its
//  name and its folders. Read once for each file's contents and kept in the
//  node's own folder; told to the hub with the list (node 1.8).

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { licenceName, readCredits, type Credited } from './credits.ts';
import type { Files, Known } from './files.ts';
import { readGlb, trianglesIn, type Gltf } from './glb.ts';
import { tagOf, TagWords } from './tag_words.ts';

export interface About {
    title?: string;
    by?: string;
    //  its short name: "CC-BY", "CC0"
    licence?: string;
    triangles?: number;
    //  how many movements are in it
    clips?: number;
    tags: string[];
}

//  what's kept is for this way of reading files: another, and they're read again
const Reading = 1;
export const MaxTags = 12;
const MaxCredits = 1024 * 1024;

type Facts = Omit<About, 'tags'>;

const text = (v: unknown, max = 120): string =>
    'string' === typeof v ? Array.from(v.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim()).slice(0, max).join('') : '';
//  "Maker (https://...)", as Sketchfab writes it
const named = (v: unknown): string => text(v).replace(/\s*\(https?:[^)]*\)?$/, '');

const given = (o: Record<string, string | number | undefined>): Facts => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as Facts;

//  What a model says of itself
export function factsIn(g: Gltf): Facts {
    const x = g.asset?.extras ?? {};
    //  (a VRM's own name and makers, of either version)
    const vrm = g.extensions?.VRMC_vrm?.meta ?? g.extensions?.VRM?.meta ?? {};
    const makers = Array.isArray(vrm.authors) ? vrm.authors.map(a => text(a)).filter(Boolean).join(', ') : text(vrm.author);
    const licence = text(x.license) || text(vrm.otherLicenseUrl).replace(/^https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/([a-z-]+)\/.*/, (_, k: string) => ('zero' === k ? 'CC0' : `CC ${k}`));
    return given({
        //  (some say only their file's name)
        title: [x.title, vrm.name, vrm.title].map(t => text(t)).find(t => t && !/\.(glb|gltf|vrm|fbx|blend)$/i.test(t)),
        by: named(x.author) || text(makers),
        licence: /^https?:/.test(licence) ? 'its own terms' : licence ? licenceName(licence) : '',
        triangles: trianglesIn(g),
        clips: g.animations?.length ?? 0,
    });
}

const Vocabulary: ReadonlySet<string> = new Set(Object.values(TagWords).flat());
//  tags that are plain words too, which in a name mean something else as
//  often as not ("game ready", "light armor"): only a folder says these
const FolderOnly = new Set(['clean', 'food', 'game', 'ground', 'light', 'scan', 'space', 'stage', 'table', 'texture', 'modern', 'worn', 'city', 'button', 'pole', 'animation']);
//  other words for the same
const Same: Record<string, string> = {
    scifi: 'sci-fi', lowpoly: 'low-poly', cyber: 'cyberpunk', holo: 'hologram', holographic: 'hologram', holotable: 'hologram',
    sofa: 'seat', chair: 'seat', armchair: 'seat', couch: 'seat', stool: 'seat', bench: 'seat',
    visor: 'eyewear', glasses: 'eyewear', sunglasses: 'eyewear', goggles: 'eyewear', helmet: 'headgear', hat: 'headgear',
    android: 'robot', mech: 'robot', droid: 'robot', truck: 'vehicle', hovercar: 'car', ship: 'spaceship',
    pc: 'computer', monitor: 'display', screen: 'display', tv: 'display', television: 'display',
    lamp: 'light', archway: 'gate', torii: 'gate', gateway: 'gate', doorway: 'door', teleport: 'teleporter', bedroom: 'room',
    shack: 'house', ruined: 'derelict', abandoned: 'derelict', stylized: 'stylised', shop: 'shop', store: 'shop',
};
//  folders that say nothing of what's in them
const Plain = new Set(['object', 'model', 'file', 'misc', 'other', 'stuff', 'new', 'share', 'shared', 'test', 'from', 'utility',
    //  (a download's own, for each program it's made for)
    'gltf', 'glb', 'fbx', 'obj', 'blend', 'unity', 'unreal', 'unreal-godot', 'godot', 'converted', 'original', 'source', 'texture', 'all-together',
]);

const one = (w: string): string[] => [w, w.replace(/ies$/, 'y'), w.replace(/(s|x|ch|sh)es$/, '$1'), w.replace(/([^s])s$/, '$1')];
//  |w| as a tag of the short list, by itself, in the singular, or as another
//  word for one; null if it's none
const known = (w: string): string | null => {
    for (const v of one(w)) {
        const t = Object.hasOwn(Same, v) ? Same[v]! : v;
        if (Vocabulary.has(t)) {
            return t;
        }
    }
    return null;
};

//  The short list's tags in |said|, two words together first ("food stand")
function tagsIn(said: string): string[] {
    const words = said
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
    const out: string[] = [];
    for (let i = 0; i < words.length; i++) {
        const pair = words[i + 1] ? known(`${words[i]}-${words[i + 1]}`) : null;
        if (pair) {
            out.push(pair);
            i++;
            continue;
        }
        const t = known(words[i]!);
        if (t && !FolderOnly.has(t)) {
            out.push(t);
        }
    }
    return out;
}

//  Tags for the file at |path|, of what's known of it: its folders' names,
//  the nearest first (one's own way of sorting, whatever they're called),
//  then what the short list has in its name and title
export function tagsFor(path: string, facts: Facts): string[] {
    const parts = path.split('/');
    const name = parts.pop()!;
    //  a folder's own papers aren't what's in it
    if (/^(credits|readme|licen[cs]e|notice)\b.*\.(txt|md)$/i.test(name)) {
        return [];
    }
    const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
    const folders = parts.reverse().flatMap(p => {
        const tag = tagOf(p).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
        //  (a name such as "Quaternius" isn't the plural of anything)
        const t = known(tag) ?? (/(us|is|ss)$/.test(tag) ? tag : one(tag).at(-1)!);
        return t && !Plain.has(t) ? [t] : [];
    });
    return [
        ...new Set([
            ...('vrm' === ext ? ['avatar'] : ['vrma', 'bvh'].includes(ext) ? ['animation'] : 'wasm' === ext ? ['program'] : []),
            ...folders,
            ...tagsIn(name.replace(/\.[^.]+$/, '')),
            ...tagsIn(facts.title ?? ''),
            ...(facts.clips ? ['animated'] : []),
        ]),
    ].slice(0, MaxTags);
}

export class Abouts {
    private file: string;
    private log: (line: string) => void;
    //  by the file's hash: what it says of itself
    private facts = new Map<string, Facts>();
    //  by its path, whole
    private now = new Map<string, About>();
    private loaded = false;

    constructor(file: string, log: (line: string) => void = () => {}) {
        this.file = file;
        this.log = log;
    }

    of(path: string): About | undefined {
        return this.now.get(path);
    }

    //  What's known of |files| as they now are: those not read before, read
    async learn(files: Files): Promise<void> {
        if (!this.loaded) {
            await this.load();
        }
        const all = files.known();
        const credits = await this.credits(all);
        const next = new Map<string, About>();
        const kept = new Map<string, Facts>();
        let read = 0;
        for (const f of all) {
            let facts = kept.get(f.sha256) ?? this.facts.get(f.sha256);
            if (!facts) {
                const g = /\.(glb|vrm)$/i.test(f.path) ? await readGlb(f.file) : null;
                facts = g ? factsIn(g) : {};
                read++;
            }
            kept.set(f.sha256, facts);
            //  its owner's own record of it before what the file says
            const c = credits.get(f.path);
            const whole = c ? { ...facts, ...given({ title: c.title === c.name ? '' : text(c.title), by: text(c.by), licence: text(c.licence, 40) }) } : facts;
            next.set(f.path, { ...whole, tags: tagsFor(f.path, whole) });
        }
        const changed = read > 0 || kept.size !== this.facts.size;
        this.facts = kept;
        this.now = next;
        if (changed) {
            await this.keep();
        }
    }

    //  The credits written in each folder's CREDITS.md, by the path of the
    //  file each is for
    private async credits(all: Known[]): Promise<Map<string, Credited>> {
        const out = new Map<string, Credited>();
        for (const f of all.filter(f => 'CREDITS.md' === basename(f.path) && f.size <= MaxCredits)) {
            const written = await readFile(f.file, 'utf8').catch(() => '');
            for (const c of readCredits(written)) {
                out.set(`${dirname(f.path)}/${c.name}`, c);
            }
        }
        return out;
    }

    private async load(): Promise<void> {
        this.loaded = true;
        try {
            const raw = JSON.parse(await readFile(this.file, 'utf8')) as { reading?: number; facts?: Record<string, Facts> };
            if (Reading === raw.reading && raw.facts) {
                this.facts = new Map(Object.entries(raw.facts));
            }
        } catch {
            //  none yet: every file is read
        }
    }

    private async keep(): Promise<void> {
        try {
            await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
            await writeFile(`${this.file}.new`, JSON.stringify({ reading: Reading, facts: Object.fromEntries(this.facts) }));
            await rename(`${this.file}.new`, this.file);
        } catch (e) {
            this.log(`couldn't keep what's known of the files: ${(e as Error).message}`);
        }
    }
}
