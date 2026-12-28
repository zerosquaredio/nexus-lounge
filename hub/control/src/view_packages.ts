//  Views' packages (build_view_host.md, H42 step 2): a view someone made,
//  as a manifest (view.json) and its files, each package known by a hash
//  of its files. The hub's own views are folders beside this code
//  (hub/control/views/<name>/); a person may try one from their own
//  device (a ZIP), kept for a while and served to whoever has its hash.
//
//  Its files are served at /view/<hash>/<path> under a policy of their own
//  (viewFileHeaders): its own files and nothing else, no network, run only
//  in a sandboxed frame. What it may do as its viewer is what its manifest
//  declares (acts), checked by the page that hosts it (web/view_frame.js)
//  against the kinds of space message each act covers (view_api.js).

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { unzip } from './zip.ts';
import { MaxThemeName, themeFromForm } from './themes.ts';
import { ColourRoles, pageThemeCss } from './page_themes.ts';

export const ViewPath = '/view/';
//  the view protocol this hub speaks (web/view_api.js)
export const ViewProtocol = '1.0';

//  The most a package may be (decision 7: the hub's admin may change them)
export interface ViewLimits {
    bytes: number;
    files: number;
}
export const DefaultViewLimits: ViewLimits = { bytes: 64 * 1024 * 1024, files: 1000 };

//  What a view may declare it does as its viewer (decision 3); which
//  space messages each covers is the host's to check, in the browser
//  (web/view_api.js, actOf)
export const ViewActs = ['move', 'use', 'carry', 'build'] as const;
export type ViewAct = (typeof ViewActs)[number];

//  What a package is: a view of the world, or a game an arcade's terminal
//  runs (arcade.ts); each with its manifest's own file
export type PackageKind = 'view' | 'game';
const ManifestFile: Record<PackageKind, string> = { view: 'view.json', game: 'game.json' };
//  the script every game is given, which its page asks for first (<script
//  src="hub_game.js">): it hands its picture to the hub's page
//  (games/hub_game.js)
export const GameBridge = 'hub_game.js';

//  What it needs to run, the hard requirement (vision §8.3)
export const ViewRuntimes = ['canvas2d', 'webgl2', 'webgpu', 'webxr'] as const;

export interface ViewManifest {
    name: string;
    words: string;
    version: string;
    author?: string;
    credit?: string;
    licence?: string;
    //  its document, a path in the package
    entry: string;
    //  the versions of the view protocol it speaks
    view: string[];
    runtime: string[];
    acts: ViewAct[];
    //  where it is one of the hub's levels, the level
    level?: '2d' | '3d-low' | '3d';
    //  a game's still picture, a path in the package: shown while nobody
    //  plays it
    picture?: string;
    //  a game played by turns, that saves as it goes (a story): at a
    //  terminal that casts it's the room's own (arcade.ts)
    turns?: true;
    //  a game's own colour (#rrggbb), for its words on a wall
    colour?: string;
    //  a page theme for the hub's controls around it while it's in use
    //  (decision 6): its colours for the page's slots, fonts and art, as a
    //  theme someone makes on /me/theme; checked as theirs are (viewTheme)
    theme?: unknown;
}

//  A view's page theme (decision 6), checked as a theme someone makes on
//  /me/theme is (themes.ts themeFromForm: colours that are colours, text
//  that can be read against them, fonts the hub has), and made into the
//  CSS the hub's pages take (page_themes.ts pageThemeCss): the CSS, or why
//  it can't be used
export function viewTheme(raw: unknown, name: string): { css: string } | { problem: string } {
    const t = (raw ?? {}) as { colours?: Record<string, unknown>; fonts?: Record<string, unknown>; art?: unknown };
    if ('object' !== typeof raw || null === raw || 'object' !== typeof t.colours || null === t.colours) {
        return { problem: 'its theme gives no colours' };
    }
    const form = new URLSearchParams({ name: name.slice(0, MaxThemeName) });
    for (const r of ColourRoles) {
        const c = t.colours[r.slot];
        if ('string' === typeof c) {
            form.set(`c_${r.slot}`, c);
        }
    }
    for (const at of ['body', 'heading'] as const) {
        const f = t.fonts?.[at];
        if ('string' === typeof f) {
            form.set(`font_${at}`, f);
        }
    }
    if ('string' === typeof t.art) {
        form.set('art', t.art);
    }
    const made = themeFromForm(form, name);
    if (made.problems.length) {
        return { problem: made.problems[0]! };
    }
    const v = made.values;
    return { css: pageThemeCss({ id: 'view', name: made.name, credit: v.by, colours: v.colours, fonts: v.fonts, art: v.art }) };
}

const text = (v: unknown, most: number): string | null =>
    'string' === typeof v && v.trim() && v.length <= most && !/[\u0000-\u001f‪-‮⁦-⁩]/.test(v) ? v.trim() : null;

//  What any package's manifest says, read from |file| and checked against
//  the package's |files|
function readBasics(raw: unknown, files: Set<string>, file: string): { m: Record<string, unknown>; name: string; entry: string } | { problem: string } {
    const m = (raw ?? {}) as Record<string, unknown>;
    if ('object' !== typeof raw || null === raw || Array.isArray(raw)) {
        return { problem: `${file} is not an object` };
    }
    const name = text(m.name, 60);
    if (!name) {
        return { problem: `${file} has no name (at most 60 characters)` };
    }
    const entry = text(m.entry ?? 'index.html', 200) ?? '';
    if (!files.has(entry) || !/\.html?$/i.test(entry)) {
        return { problem: `its entry, ${entry}, isn't an HTML file in the package` };
    }
    return { m, name, entry };
}
const aboutOf = (m: Record<string, unknown>) => ({
    words: text(m.words, 300) ?? '',
    version: text(m.version, 30) ?? '0',
    ...(text(m.author, 200) ? { author: text(m.author, 200)! } : {}),
    ...(text(m.credit, 300) ? { credit: text(m.credit, 300)! } : {}),
    ...(text(m.licence, 100) ? { licence: text(m.licence, 100)! } : {}),
});

//  A game's manifest: what it's called and who made it, its page and its
//  still picture. It speaks no view protocol and acts for nobody
export function readGameManifest(raw: unknown, files: Set<string>): { manifest: ViewManifest } | { problem: string } {
    const got = readBasics(raw, files, ManifestFile.game);
    if ('problem' in got) {
        return got;
    }
    const picture = text(got.m.picture, 200);
    if (picture && (!files.has(picture) || !typeOfFile(picture)?.startsWith('image/'))) {
        return { problem: `its picture, ${picture}, isn't a picture in the package` };
    }
    return { manifest: { name: got.name, ...aboutOf(got.m), entry: got.entry, view: [], runtime: [], acts: [], ...(picture ? { picture } : {}), ...(true === got.m.turns ? { turns: true as const } : {}), ...(/^#[0-9a-f]{6}$/i.test(String(got.m.colour)) ? { colour: String(got.m.colour) } : {}) } };
}

//  A manifest read and checked against the package's |files|: the manifest,
//  or why it can't be taken
export function readViewManifest(raw: unknown, files: Set<string>): { manifest: ViewManifest } | { problem: string } {
    const got = readBasics(raw, files, ManifestFile.view);
    if ('problem' in got) {
        return got;
    }
    const { m, name, entry } = got;
    const view = Array.isArray(m.view) ? m.view.filter((v): v is string => 'string' === typeof v) : 'string' === typeof m.view ? [m.view] : [];
    if (!view.length) {
        return { problem: 'view.json says no version of the view protocol ("view": ["1.0"])' };
    }
    const runtime = Array.isArray(m.runtime) ? m.runtime.filter((r): r is string => (ViewRuntimes as readonly string[]).includes(r as string)) : [];
    if (!runtime.length) {
        return { problem: `view.json says no runtime it needs (one or more of ${ViewRuntimes.join(', ')})` };
    }
    const acts = Array.isArray(m.acts) ? m.acts : [];
    const unknown = acts.filter(a => !(ViewActs as readonly unknown[]).includes(a));
    if (unknown.length) {
        return { problem: `view.json declares acts this hub doesn't know: ${unknown.slice(0, 5).join(', ')} (it knows ${ViewActs.join(', ')})` };
    }
    const level = ['2d', '3d-low', '3d'].includes(m.level as string) ? (m.level as ViewManifest['level']) : undefined;
    return {
        manifest: {
            name,
            ...aboutOf(m),
            entry,
            view,
            runtime,
            acts: [...new Set(acts as ViewAct[])],
            ...(level ? { level } : {}),
            ...(undefined !== m.theme ? { theme: m.theme } : {}),
        },
    };
}

export interface ViewPackage {
    hash: string;
    kind: PackageKind;
    manifest: ViewManifest;
    files: Map<string, Buffer>;
    bytes: number;
    //  its page theme's CSS, or why it can't be used (decision 6)
    themeCss?: string;
    themeProblem?: string;
    //  the hub's own, or tried by someone (and until when it's kept)
    source: 'hub' | 'tried';
    triedBy?: string;
    until?: number;
}

//  A package's hash: of its files, by path and content, in order
export function packageHash(files: Map<string, Buffer>): string {
    const h = createHash('sha256');
    for (const path of [...files.keys()].sort()) {
        h.update(`${path}\u0000${createHash('sha256').update(files.get(path)!).digest('hex')}\n`);
    }
    return h.digest('hex');
}

//  Files' types, by their endings: what a view may be made of
const Types: Record<string, string> = {
    html: 'text/html; charset=utf-8',
    htm: 'text/html; charset=utf-8',
    js: 'text/javascript; charset=utf-8',
    mjs: 'text/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    json: 'application/json',
    wasm: 'application/wasm',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    glb: 'model/gltf-binary',
    gltf: 'model/gltf+json',
    bin: 'application/octet-stream',
    z3: 'application/octet-stream',
    ktx2: 'image/ktx2',
    ogg: 'audio/ogg',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    woff2: 'font/woff2',
    woff: 'font/woff',
    ttf: 'font/ttf',
    txt: 'text/plain; charset=utf-8',
    md: 'text/plain; charset=utf-8',
};
export const typeOfFile = (path: string): string | null => Types[path.split('.').pop()!.toLowerCase()] ?? null;

//  A package's files, checked: each of a type a view may be made of,
//  within the limits, with a manifest that can be taken
function checked(files: Map<string, Buffer>, limits: ViewLimits, kind: PackageKind = 'view'): { manifest: ViewManifest; bytes: number; theme: { themeCss?: string; themeProblem?: string } } | { problem: string } {
    if (files.size > limits.files) {
        return { problem: `more than ${limits.files} files` };
    }
    let bytes = 0;
    for (const [path, body] of files) {
        bytes += body.length;
        if (!typeOfFile(path)) {
            return { problem: `${path} isn't a kind of file a ${kind} may have` };
        }
    }
    if (bytes > limits.bytes) {
        return { problem: `more than ${Math.round(limits.bytes / 1024 / 1024)} MB` };
    }
    const manifest = files.get(ManifestFile[kind]);
    if (!manifest) {
        return { problem: `no ${ManifestFile[kind]} at its top` };
    }
    let raw: unknown;
    try {
        raw = JSON.parse(manifest.toString('utf8'));
    } catch {
        return { problem: `${ManifestFile[kind]} isn't JSON` };
    }
    const read = ('game' === kind ? readGameManifest : readViewManifest)(raw, new Set(files.keys()));
    if ('problem' in read) {
        return read;
    }
    //  a theme that can't be used is left off, the view still taken
    const theme = undefined === read.manifest.theme ? null : viewTheme(read.manifest.theme, read.manifest.name);
    return { manifest: read.manifest, bytes, theme: !theme ? {} : 'css' in theme ? { themeCss: theme.css } : { themeProblem: theme.problem } };
}

export interface ViewPackagesDeps {
    limits?: () => ViewLimits;
    now?: () => number;
    log?: (line: string) => void;
}

//  How long a tried package is kept, and how many at most
export const TriedMs = 6 * 60 * 60_000;
export const MostTried = 50;
//  and for one person, and in memory altogether (they're held unpacked)
export const MostTriedEach = 2;
export const MostTriedBytes = 256 * 1024 * 1024;

export class ViewPackages {
    private packages = new Map<string, ViewPackage>();
    //  the games, by their folders' names
    private named = new Map<string, ViewPackage>();
    private deps: ViewPackagesDeps;

    constructor(deps: ViewPackagesDeps = {}) {
        this.deps = deps;
    }

    private limits(): ViewLimits {
        return this.deps.limits?.() ?? DefaultViewLimits;
    }

    private now(): number {
        return this.deps.now?.() ?? Date.now();
    }

    //  The hub's own views: each folder in |dir| a package (its files below
    //  it); one that can't be taken is said and left out
    loadDir(dir: string): ViewPackage[] {
        return this.loadFolders(dir, 'view').map(([, p]) => p);
    }

    //  The games an arcade's terminals may run: each folder in |dir|, by
    //  its name, given |bridge| (the hub's own script, GameBridge)
    //  (one that's a story file is given |player|, the page that plays them)
    loadGames(dir: string, bridge: Buffer, player: Map<string, Buffer> = new Map()): ViewPackage[] {
        const got = this.loadFolders(dir, 'game', files => [[GameBridge, bridge], ...([...files.keys()].some(f => f.endsWith('.z3')) ? player : [])]);
        got.forEach(([name, p]) => this.named.set(name, p));
        return got.map(([, p]) => p);
    }

    games(): ReadonlyMap<string, ViewPackage> {
        return this.named;
    }

    private loadFolders(dir: string, kind: PackageKind, more: (files: Map<string, Buffer>) => Iterable<[string, Buffer]> = () => []): [string, ViewPackage][] {
        if (!existsSync(dir)) {
            return [];
        }
        const out: [string, ViewPackage][] = [];
        for (const name of readdirSync(dir).sort()) {
            const top = join(dir, name);
            if (!statSync(top).isDirectory()) {
                continue;
            }
            const files = new Map<string, Buffer>();
            const walk = (d: string) => {
                for (const f of readdirSync(d).sort()) {
                    const p = join(d, f);
                    if (statSync(p).isDirectory()) {
                        walk(p);
                    } else {
                        files.set(relative(top, p).split(sep).join('/'), readFileSync(p));
                    }
                }
            };
            walk(top);
            for (const [path, body] of more(files)) {
                files.set(path, body);
            }
            const got = checked(files, this.limits(), kind);
            if ('problem' in got) {
                this.deps.log?.(`${kind}s: ${name}: ${got.problem}`);
                continue;
            }
            const hash = packageHash(files);
            const p: ViewPackage = { hash, kind, manifest: got.manifest, files, bytes: got.bytes, ...got.theme, source: 'hub' };
            this.packages.set(hash, p);
            out.push([name, p]);
        }
        return out;
    }

    //  A package |did| is trying, from a ZIP of it: the package (kept a
    //  while), or why it can't be taken
    tryZip(did: string, body: Buffer): ViewPackage | { problem: string } {
        const limits = this.limits();
        let files: Map<string, Buffer>;
        try {
            files = unzip(body, limits.bytes, limits.files);
        } catch (e) {
            return { problem: (e as Error).message };
        }
        //  a ZIP of the folder, not of what's in it: its one top folder taken away
        const tops = new Set([...files.keys()].map(p => p.split('/')[0]));
        if (!files.has('view.json') && 1 === tops.size && [...files.keys()].every(p => p.includes('/'))) {
            const top = [...tops][0]!;
            files = new Map([...files].map(([p, b]) => [p.slice(top.length + 1), b]));
        }
        const got = checked(files, limits);
        if ('problem' in got) {
            return got;
        }
        const hash = packageHash(files);
        const had = this.packages.get(hash);
        if (had) {
            if ('tried' === had.source) {
                had.until = this.now() + TriedMs;
            }
            return had;
        }
        this.prune(did, got.bytes);
        const p: ViewPackage = { hash, kind: 'view', manifest: got.manifest, files, bytes: got.bytes, ...got.theme, source: 'tried', triedBy: did, until: this.now() + TriedMs };
        this.packages.set(hash, p);
        return p;
    }

    //  Room made for one of |did|'s, |bytes| big: tried packages past their
    //  time let go, then their own oldest past MostTriedEach, then the
    //  oldest of anyone's past MostTried or MostTriedBytes
    private prune(did: string, bytes: number): void {
        const now = this.now();
        let tried = [...this.packages.values()].filter(p => 'tried' === p.source).sort((a, b) => (a.until ?? 0) - (b.until ?? 0));
        const drop = (gone: ViewPackage[]) => {
            gone.forEach(p => this.packages.delete(p.hash));
            tried = tried.filter(p => !gone.includes(p));
        };
        drop(tried.filter(p => (p.until ?? 0) < now));
        const own = tried.filter(p => did === p.triedBy);
        drop(own.slice(0, Math.max(0, own.length - (MostTriedEach - 1))));
        while (tried.length && (tried.length > MostTried - 1 || tried.reduce((n, p) => n + p.bytes, bytes) > MostTriedBytes)) {
            drop([tried[0]!]);
        }
    }

    get(hash: string): ViewPackage | null {
        const p = this.packages.get(hash);
        if (p && 'tried' === p.source && (p.until ?? 0) < this.now()) {
            this.packages.delete(hash);
            return null;
        }
        return p ?? null;
    }

    //  The views |did| may choose: the hub's own, and those they're trying
    list(did: string | null): ViewPackage[] {
        return [...this.packages.values()].filter(p => 'view' === p.kind && ('hub' === p.source || (did && p.triedBy === did && (p.until ?? 0) >= this.now())));
    }

    //  A package's file at |path| (its entry for ""), with its type
    file(hash: string, path: string): { body: Buffer; type: string; document: boolean } | null {
        const p = this.get(hash);
        if (!p) {
            return null;
        }
        const at = '' === path ? p.manifest.entry : path;
        const body = p.files.get(at);
        const type = typeOfFile(at);
        return body && type ? { body, type, document: type.startsWith('text/html') } : null;
    }
}

//  A view's file's headers: its own policy (build_view_host.md §2.1), so
//  it runs sandboxed even if opened on its own, reaches nothing but its
//  package's own files, and is framed by this hub alone. Each file is
//  public by its hash and never changes, so it's sent to its frame (whose
//  origin is no one's) without cookies, cached for good
export function viewFileHeaders(publicUrl: string, hash: string, type: string, document: boolean): Record<string, string> {
    const site = publicUrl.replace(/\/$/, '');
    const own = `${site}${ViewPath}${hash}/`;
    const headers: Record<string, string> = {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Referrer-Policy': 'no-referrer',
    };
    //  a script's own policy counts where it runs as a worker: the same
    //  reach as the document's
    const script = type.startsWith('text/javascript');
    headers['Content-Security-Policy'] = document || script
        ? [
              `default-src 'none'`,
              `script-src ${own} 'wasm-unsafe-eval'`,
              `style-src ${own} 'unsafe-inline'`,
              `img-src ${own} blob: data:`,
              `media-src ${own} blob:`,
              `font-src ${own}`,
              `worker-src ${own} blob:`,
              `connect-src ${own}`,
              //  (calls between browsers aren't connect-src's; browsers that
              //  know this word refuse them, others pass it over)
              `webrtc 'block'`,
              `frame-src 'none'`,
              `form-action 'none'`,
              `base-uri 'none'`,
              ...(document ? [`frame-ancestors ${site}`, 'sandbox allow-scripts allow-pointer-lock'] : []),
          ].join('; ')
        : "default-src 'none'; sandbox";
    return headers;
}
