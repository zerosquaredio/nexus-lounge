//  What each of the node's files is, worked out by the node itself (hub
//  plan H55), however the file came: its facts and credit, read from the
//  file and from a CREDITS.md beside it, and tags suggested from those, its
//  name and its folders. Read once for each file's contents and kept in the
//  node's own folder; told to the hub with the list (node 1.8).

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { licenceLink, licenceName, readCredits, readFolderWords, webLink, type Credited } from './credits.ts';
import { cleanTag, CorrectionError, OwnFields, oneLine, type Change, type Corrections } from './corrections.ts';
import type { Files, Known } from './files.ts';
import { readGlb, trianglesIn, type Gltf } from './glb.ts';
import { tagOf, TagWords } from './tag_words.ts';

export interface About {
    title?: string;
    by?: string;
    //  its short name: "CC-BY", "CC0"
    licence?: string;
    //  what it is, in a sentence or two (1.12)
    description?: string;
    //  where the work is to be found, where its licence is to be read, and
    //  what was changed in it (1.13)
    source?: string;
    //  each work it's made from, where there are several (1.14; credits.ts,
    //  worksIn): told as sources
    works?: string;
    licenceUrl?: string;
    changes?: string;
    triangles?: number;
    //  how many movements are in it
    clips?: number;
    //  whether its owner has said something of it (corrections.ts)
    own?: boolean;
    tags: string[];
}

//  what's kept is for this way of reading files: another, and they're read again
const Reading = 2;
export const MaxTags = 12;
//  and with its owner's own
const MaxTold = 20;
const MaxCredits = 1024 * 1024;
//  characters in a description, and folders described
const MostDescribed = 500;
const MostChanged = 1000;
//  said of a work nothing was changed in
const Unchanged = /^(none|nothing|no|no changes|unchanged|n\/a|[-\u2013\u2014])?\.?$/i;
const MaxFolders = 500;
//  files tagged in one go
export const MaxTagged = 2000;
//  a folder's own papers, which aren't what's in it
const Papers = /^(credits|readme|licen[cs]e|notice)\b.*\.(txt|md)$/i;

type Facts = Omit<About, 'tags' | 'own'>;

const text = (v: unknown, max = 120): string =>
    oneLine(v, max);
//  "Maker (https://...)", as Sketchfab writes it
const named = (v: unknown): string => text(v).replace(/\s*\(https?:[^)]*\)?$/, '');

const given = (o: Record<string, string | number | undefined>): Facts => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as Facts;

//  |over|'s words where it has any, else |base|'s: a licence with its own
//  link, never another's, and works with their own source
function laid<T extends Facts>(base: T, over: Facts): T {
    const { licenceUrl, works, ...rest } = base;
    const keeps = !over.licence || (over.licence === base.licence && !over.licenceUrl);
    return { ...rest, ...(keeps && licenceUrl ? { licenceUrl } : {}), ...(!over.source && works ? { works } : {}), ...over } as T;
}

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
        source: webLink(x.source),
        licenceUrl: licenceLink(text(x.license, 500) || text(vrm.otherLicenseUrl, 500)),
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
    if (Papers.test(name)) {
        return [];
    }
    const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
    const folders = parts.reverse().flatMap(p => {
        const tag = cleanTag(tagOf(p));
        //  (a name such as "Quaternius" isn't the plural of anything)
        const t = known(tag) ?? (/(us|is|ss)$/.test(tag) ? tag : (one(tag).find(v => v !== tag) ?? tag));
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
    //  by its path, as worked out; and as its owner has it
    private made = new Map<string, { sha256: string; about: About }>();
    private now = new Map<string, About>();
    private hashes = new Set<string>();
    private described: { path: string; description: string }[] = [];
    private loaded = false;
    readonly own: Corrections | null;

    constructor(file: string, log: (line: string) => void = () => {}, own: Corrections | null = null) {
        this.file = file;
        this.own = own;
        this.log = log;
    }

    //  the folders said something of, in their CREDITS.md (1.12)
    get folders(): readonly { path: string; description: string }[] {
        return this.described;
    }

    of(path: string): About | undefined {
        return this.now.get(path);
    }

    //  Each as worked out, with its owner's corrections over it
    private correct(): void {
        const hidden = new Set(this.own?.hidden ?? []);
        const listed = (h: string) => this.hashes.has(h);
        this.now = new Map(
            [...this.made].map(([path, { sha256, about }]) => {
                const c = this.own?.of(path, sha256, listed);
                const said = !!c && (c.add.length > 0 || c.hide.length > 0 || OwnFields.some(k => c[k]));
                const tags = [...new Set([...(c?.add ?? []), ...about.tags.filter(t => !c?.hide.includes(t))])].filter(t => !hidden.has(t)).slice(0, MaxTold);
                const whole = laid(about, c ? given(Object.fromEntries(OwnFields.map(k => [k, c[k]]))) : {});
                if (Unchanged.test(whole.changes ?? '')) {
                    delete whole.changes;
                }
                return [path, { ...whole, ...(said ? { own: true } : {}), tags }];
            })
        );
    }

    //  Its owner's |change| to the file |sha256| at |path|; throws a
    //  CorrectionError saying why not
    async change(path: string, sha256: string, change: Change): Promise<void> {
        const made = this.made.get(path);
        if (!this.own || !made || made.sha256 !== sha256) {
            throw new CorrectionError('that file has changed, moved or gone: look at the page again');
        }
        await this.own.change(path, sha256, made.about.tags, change, h => this.hashes.has(h), (p, s) => this.made.get(p)?.sha256 === s);
        this.correct();
    }

    //  Tags of its owner's added to and taken off the files at |paths|, and
    //  all that's in those of them that are folders (1.11): how many files,
    //  and which it couldn't be done to
    async tagAll(paths: readonly string[], { add = [], remove = [] }: Pick<Change, 'add' | 'remove'>): Promise<{ tagged: number; failed: { path: string; why: string }[] }> {
        if (!this.own) {
            throw new CorrectionError('this node keeps no corrections');
        }
        if (![...add, ...remove].some(cleanTag)) {
            throw new CorrectionError('that is no tag');
        }
        const chosen = new Set<string>();
        const failed: { path: string; why: string }[] = [];
        for (const p of new Set(paths)) {
            const under = this.made.has(p) ? [p] : [...this.made.keys()].filter(k => p && k.startsWith(`${p}/`) && !Papers.test(basename(k)) && !/\.hjson$/i.test(k));
            under.forEach(k => chosen.add(k));
            if (!under.length) {
                failed.push({ path: p, why: 'there’s nothing there to tag' });
            }
        }
        if (chosen.size > MaxTagged) {
            throw new CorrectionError(`that’s ${chosen.size} files: at most ${MaxTagged} are tagged at once`);
        }
        const files = [...chosen].map(path => ({ path, sha256: this.made.get(path)!.sha256, suggested: this.made.get(path)!.about.tags }));
        const not = await this.own.changeAll(files, { add, remove }, h => this.hashes.has(h), (p, s) => this.made.get(p)?.sha256 === s);
        this.correct();
        return { tagged: files.length - not.length, failed: [...failed, ...not] };
    }

    //  What was at |from| is now at |to|. A credit from the CREDITS.md it
    //  leaves goes with it, as its owner's word
    async moved(from: string, to: string): Promise<void> {
        const m = this.made.get(from);
        const facts = m ? this.facts.get(m.sha256) : undefined;
        const left = m && dirname(from) !== dirname(to) ? OwnFields.filter(k => m.about[k] && (m.about[k] !== facts?.[k] || ('licenceUrl' === k && m.about.licence !== facts?.licence))) : [];
        await this.own?.moved(from, to, Object.fromEntries(left.map(k => [k, m!.about[k]])), m?.sha256 ?? '');
    }

    async hideTag(tag: string, hide: boolean): Promise<void> {
        if (!this.own) {
            throw new CorrectionError('this node keeps no corrections');
        }
        await this.own.hideTag(tag, hide);
        this.correct();
    }

    //  What's known of |files| as they now are: those not read before, read
    async learn(files: Files): Promise<void> {
        if (!this.loaded) {
            await this.load();
        }
        const all = files.known();
        const credits = await this.credits(all);
        const next = new Map<string, { sha256: string; about: About }>();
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
            const whole = c ? laid(facts, given({ title: c.title === c.name ? '' : text(c.title), by: text(c.by), licence: text(c.licence, 40), licenceUrl: c.licenceUrl, source: webLink(c.url), works: c.works, description: text(c.description, MostDescribed), changes: text(c.changes, MostChanged) })) : facts;
            next.set(f.path, { sha256: f.sha256, about: { ...whole, tags: tagsFor(f.path, whole) } });
        }
        const changed = read > 0 || kept.size !== this.facts.size;
        this.facts = kept;
        this.made = next;
        this.hashes = new Set(kept.keys());
        this.correct();
        if (changed) {
            await this.keep();
        }
    }

    //  The credits written in each folder's CREDITS.md, by the path of the
    //  file each is for; and what's said there of the folder
    private async credits(all: Known[]): Promise<Map<string, Credited>> {
        const out = new Map<string, Credited>();
        const folders: { path: string; description: string }[] = [];
        for (const f of all.filter(f => 'CREDITS.md' === basename(f.path) && f.size <= MaxCredits)) {
            const written = await readFile(f.file, 'utf8').catch(() => '');
            for (const c of readCredits(written)) {
                out.set(`${dirname(f.path)}/${c.name}`, c);
            }
            const description = text(readFolderWords(written), MostDescribed);
            if (description && folders.length < MaxFolders) {
                folders.push({ path: dirname(f.path), description });
            }
        }
        this.described = folders;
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
