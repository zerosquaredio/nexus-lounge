//  What the node's owner says of their files, over what the node worked out
//  (about.ts; hub plan H55): a title, maker, licence or description of their own, tags
//  added and taken off, and tags hidden everywhere. Said on the hub's page,
//  from any device (node 1.9), and kept here in a file of its own, which
//  nothing the node works out ever writes over. The files themselves aren't
//  changed.
//
//  Kept by a file's place and its contents' hash, so a file moved or renamed
//  keeps what was said of it, and so does a newer version put in its place.

import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { licenceLink, webLink } from './credits.ts';

//  (licenceUrl and works aren't asked for: they go with the licence and the source)
export const OwnFields = ['title', 'by', 'licence', 'description', 'source', 'works', 'licenceUrl', 'changes'] as const;
export type OwnWords = Partial<Record<(typeof OwnFields)[number], string>>;

export interface Correction extends OwnWords {
    path: string;
    sha256: string;
    add: string[];
    hide: string[];
}

//  A change to one file: only what's named in it changes. An empty title,
//  maker, licence, description, source or changes goes back to what the node worked out
export interface Change extends OwnWords {
    add?: string[];
    remove?: string[];
    //  everything said of it forgotten
    reset?: boolean;
}

const MostWords: Record<(typeof OwnFields)[number], number> = { title: 120, by: 120, licence: 40, description: 500, source: 500, works: 8000, licenceUrl: 500, changes: 1000 };
export const MaxOwnTags = 20;
export const MaxHidden = 200;
export const MaxCorrections = 20_000;

//  |v| on one line, without what isn't seen, at most |max| characters
export const oneLine = (v: unknown, max: number): string =>
    'string' === typeof v ? Array.from(v.replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()).slice(0, max).join('').trim() : '';

//  A tag as it's kept: lowercase, with hyphens
export const cleanTag = (v: unknown): string =>
    Array.from(
        oneLine(v, 200)
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, '-')
    )
        .slice(0, 40)
        .join('')
        .replace(/^-+|-+$/g, '');

const tagList = (v: unknown, most: number): string[] => (Array.isArray(v) ? [...new Set(v.map(cleanTag).filter(Boolean))].slice(0, most) : []);

export class CorrectionError extends Error {}

export class Corrections {
    private file: string;
    private log: (line: string) => void;
    private all: Correction[] = [];
    private hiddenTags = new Set<string>();
    private byHash = new Map<string, Correction[]>();
    private byPath = new Map<string, Correction>();
    //  why nothing may be written: the file is there but couldn't be read
    private stuck = '';
    //  one change at a time
    private turn: Promise<unknown> = Promise.resolve();

    constructor(file: string, log: (line: string) => void = () => {}) {
        this.file = file;
        this.log = log;
    }

    async load(): Promise<void> {
        let written: string;
        try {
            written = await readFile(this.file, 'utf8');
        } catch (e) {
            if ('ENOENT' !== (e as NodeJS.ErrnoException).code) {
                this.stuck = `${this.file} can't be read: ${(e as Error).message}`;
                this.log(this.stuck);
            }
            return;
        }
        try {
            const raw = JSON.parse(written) as { hidden?: unknown; files?: unknown };
            if (!raw || 'object' !== typeof raw || (undefined !== raw.files && !Array.isArray(raw.files))) {
                throw new Error('not a list of files');
            }
            this.hiddenTags = new Set(tagList(raw.hidden, MaxHidden));
            this.all = ((raw.files ?? []) as Record<string, unknown>[])
                .filter(c => c && 'string' === typeof c.path && 'string' === typeof c.sha256)
                .map(c => ({ path: c.path as string, sha256: c.sha256 as string, ...this.words(c), add: tagList(c.add, MaxOwnTags), hide: tagList(c.hide, 100) }));
            this.index();
        } catch (e) {
            //  its owner's words: left as they are, for them to mend
            this.stuck = `${this.file} is damaged (${(e as Error).message}): mend it, or move it away to begin again; ${this.file}.last is the one before`;
            this.log(this.stuck);
        }
    }

    private words(c: Record<string, unknown>): OwnWords {
        return Object.fromEntries(OwnFields.map(k => [k, oneLine(c[k], MostWords[k])]).filter(([, v]) => v)) as OwnWords;
    }

    private index(): void {
        this.byHash.clear();
        this.byPath.clear();
        for (const c of this.all) {
            this.byPath.set(c.path, c);
            //  (one that says nothing is for its own place alone)
            if (c.add.length || c.hide.length || OwnFields.some(k => c[k])) {
                this.byHash.set(c.sha256, [...(this.byHash.get(c.sha256) ?? []), c]);
            }
        }
    }

    //  Tags its owner wants shown on nothing
    get hidden(): string[] {
        return [...this.hiddenTags].sort();
    }

    //  What was said of the file |sha256| at |path|: of that very file; or of
    //  those contents wherever they were; or of what was at that place, where
    //  that is nowhere now (|listed|: whether a hash is among the files)
    of(path: string, sha256: string, listed: (sha256: string) => boolean): Correction | null {
        const there = this.byPath.get(path);
        if (there?.sha256 === sha256) {
            return there;
        }
        return this.byHash.get(sha256)?.at(-1) ?? (there && !listed(there.sha256) ? there : null);
    }

    //  |change| what's said of the file |sha256| at |path|, whose tags as the
    //  node suggests them are |suggested|; throws, saying why not
    //  (|still|: whether what's at a path now has those contents)
    async change(path: string, sha256: string, suggested: readonly string[], change: Change, listed: (sha256: string) => boolean, still: (path: string, sha256: string) => boolean): Promise<void> {
        const [failed] = await this.changeAll([{ path, sha256, suggested }], change, listed, still);
        if (failed) {
            throw new CorrectionError(failed.why);
        }
    }

    //  The same |change| to each of |files|, kept once; those it couldn't be
    //  made to, and why
    async changeAll(
        files: readonly { path: string; sha256: string; suggested: readonly string[] }[],
        change: Change,
        listed: (sha256: string) => boolean,
        still: (path: string, sha256: string) => boolean
    ): Promise<{ path: string; why: string }[]> {
        const failed: { path: string; why: string }[] = [];
        await this.inTurn(() => {
            const all = new Map(this.all.map(c => [c.path, c]));
            for (const { path, sha256, suggested } of files) {
                const was = this.of(path, sha256, listed);
                let c: Correction;
                try {
                    c = this.changed(was, path, sha256, suggested, change);
                } catch (e) {
                    failed.push({ path, why: (e as Error).message });
                    continue;
                }
                const says = !change.reset && (c.add.length || c.hide.length || OwnFields.some(k => c[k]));
                if (says && !all.has(path) && all.size >= MaxCorrections) {
                    failed.push({ path, why: 'this node keeps no more corrections' });
                    continue;
                }
                //  one record a file: this one's old one goes, unless it's
                //  still the word on another copy
                all.delete(path);
                if (was && !still(was.path, was.sha256)) {
                    all.delete(was.path);
                }
                //  a copy put back to what was worked out says so, or the word
                //  on the other copy would be this one's too
                if (says || [...all.values()].some(x => x.sha256 === sha256)) {
                    all.set(path, says ? c : { path, sha256, add: [], hide: [] });
                }
            }
            return failed.length === files.length ? null : { files: [...all.values()] };
        });
        return failed;
    }

    private changed(was: Correction | null, path: string, sha256: string, suggested: readonly string[], change: Change): Correction {
        const c: Correction = { ...(was ?? { add: [], hide: [] }), path, sha256 };
        if (change.source?.trim() && !webLink(change.source)) {
            throw new CorrectionError('where it’s from must be a web address beginning https://');
        }
        if (undefined !== change.licence) {
            change = { ...change, licenceUrl: licenceLink(change.licence) };
        }
        if (undefined !== change.source) {
            change = { ...change, works: '' };
        }
        for (const k of OwnFields) {
            const v = change[k];
            if (undefined !== v) {
                c[k] = oneLine(v, MostWords[k]);
                if (!c[k]) {
                    delete c[k];
                }
            }
        }
        const add = tagList(change.add, 100);
        const hidden = add.find(t => this.hiddenTags.has(t));
        if (hidden) {
            throw new CorrectionError(`you've hidden the tag "${hidden}" everywhere: show it again first`);
        }
        const gone = new Set(tagList(change.remove, 100).filter(t => !add.includes(t)));
        c.add = [...new Set([...c.add, ...add.filter(t => !suggested.includes(t))])].filter(t => !gone.has(t));
        c.hide = [...new Set([...c.hide, ...[...gone].filter(t => suggested.includes(t))])].filter(t => !add.includes(t));
        if (c.add.length > MaxOwnTags) {
            throw new CorrectionError(`a file has at most ${MaxOwnTags} tags of your own`);
        }
        return c;
    }

    //  What was |from| is now |to|, a file or a folder: what's said goes with
    //  it. |credit| is the file |sha256|'s, where it was written beside it
    //  and so would be left behind; its owner's own words still come first
    moved(from: string, to: string, credit: OwnWords, sha256: string): Promise<void> {
        const goes = (p: string) => p === from || p.startsWith(`${from}/`);
        const has = OwnFields.some(k => credit[k]);
        if (!has && !this.all.some(c => goes(c.path))) {
            return Promise.resolve();
        }
        return this.inTurn(() => {
            const files = this.all.filter(c => c.path !== to).map(c => (goes(c.path) ? { ...c, path: to + c.path.slice(from.length) } : c));
            if (has) {
                const at = files.findIndex(c => c.path === to);
                const c = files[at] ?? { ...(this.of(from, sha256, () => true) ?? { add: [], hide: [] }), path: to, sha256 };
                files.splice(at < 0 ? files.length : at, at < 0 ? 0 : 1, { ...credit, ...(c.licence ? { licenceUrl: undefined } : {}), ...(c.source ? { works: undefined } : {}), ...c });
            }
            return { files };
        });
    }

    //  |tag| hidden everywhere, or shown again
    hideTag(tag: string, hide: boolean): Promise<void> {
        return this.inTurn(() => {
            const t = cleanTag(tag);
            if (!t) {
                throw new CorrectionError('that is no tag');
            }
            const hidden = new Set(this.hiddenTags);
            if (hide) {
                hidden.add(t);
            } else {
                hidden.delete(t);
            }
            if (hidden.size > MaxHidden) {
                throw new CorrectionError(`at most ${MaxHidden} tags are hidden`);
            }
            return { hidden };
        });
    }

    //  Kept first, then so (null: nothing changed)
    private inTurn(work: () => { files?: Correction[]; hidden?: Set<string> } | null): Promise<void> {
        const next = this.turn.then(async () => {
            if (this.stuck) {
                throw new CorrectionError("the node can't read the corrections it has, so it changes none: its log says why");
            }
            const made = work();
            if (!made) {
                return;
            }
            const { files = this.all, hidden = this.hiddenTags } = made;
            await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
            await writeFile(`${this.file}.new`, JSON.stringify({ hidden: [...hidden].sort(), files }, null, 1), { mode: 0o600 });
            await copyFile(this.file, `${this.file}.last`).catch(() => {});
            await rename(`${this.file}.new`, this.file);
            this.all = files;
            this.hiddenTags = hidden;
            this.index();
        });
        this.turn = next.catch(() => {});
        return next;
    }
}
