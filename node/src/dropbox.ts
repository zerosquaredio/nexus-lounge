//  Dropbox, the node's first account (build_resource_nodes_2.md, 2b). The
//  owner connects it on the settings page, choosing the app that reads only
//  its own folder or the one that reads all of their Dropbox (then picking
//  folders); the sign-in is the code flow with PKCE, so the node holds no
//  secret but the refresh token, which the token store seals. Its files are
//  listed as another folder, "@dropbox/...": those of the kinds the hub
//  opens, within each kind's limit, downloaded to a cache of the node's own
//  and named by their SHA-256, as the hub names files.

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { typeOf, type Listed } from './files.ts';
import type { TokenStore } from './secrets.ts';

export type DropboxKind = 'folder' | 'full';
type Fetch = typeof fetch;

export const AuthorizeUrl = 'https://www.dropbox.com/oauth2/authorize';
export const TokenUrl = 'https://api.dropboxapi.com/oauth2/token';
export const ApiUrl = 'https://api.dropboxapi.com/2';
export const ContentUrl = 'https://content.dropboxapi.com/2';

//  The forms the hub opens, by media type, and the most of each: the hub's
//  defaults until it says its own (its admin sets them, and it tells the
//  node with each reading of its list); files of other kinds, or larger,
//  aren't listed
export type LimitForm = 'image' | 'text' | 'ansi' | 'model' | 'voice';
export const FormOf: Readonly<Record<string, LimitForm>> = {
    'image/png': 'image',
    'image/jpeg': 'image',
    'image/webp': 'image',
    'text/plain': 'text',
    'text/x-ansi': 'ansi',
    'model/gltf-binary': 'model',
    'application/x-kokoro-voice': 'voice',
};
export const DefaultLimits: Readonly<Record<LimitForm, number>> = {
    image: 2 * 1024 * 1024,
    text: 256 * 1024,
    ansi: 64 * 1024,
    model: 8 * 1024 * 1024,
    //  a Kokoro voice is always 522,240 bytes; the hub doesn't set this one
    voice: 1024 * 1024,
};
//  whatever the hub says, the node fetches nothing larger than this
const MostLimit = 64 * 1024 * 1024;

//  The limits in the hub's words, "image:2097152,text:262144,...": each
//  form it names, within reason; null if it names none
export function parseLimits(q: string | null): Partial<Record<LimitForm, number>> | null {
    if (!q || q.length > 200) {
        return null;
    }
    const out: Partial<Record<LimitForm, number>> = {};
    for (const part of q.split(',')) {
        const [form, n] = part.split(':');
        const bytes = Number(n);
        if (form && form in DefaultLimits && /^[0-9]{1,9}$/.test(n ?? '') && bytes >= 1024 && bytes <= MostLimit) {
            out[form as LimitForm] = bytes;
        }
    }
    return Object.keys(out).length ? out : null;
}
export const MaxEntries = 10_000;
export const SyncEveryMs = 5 * 60_000;
const PendingMs = 15 * 60_000;
const TokenName = 'dropbox';
const Sha256Re = /^[0-9a-f]{64}$/;

export class DropboxError extends Error {}

interface Entry {
    //  its path within what's shown, with "/", no leading "/"
    path: string;
    id: string;
    size: number;
    contentHash: string;
    type: string;
    sha256: string;
}

interface Pending {
    verifier: string;
    kind: DropboxKind;
    redirect: string | null;
    at: number;
}

export interface DropboxOptions {
    fetch?: Fetch;
    log?: (line: string) => void;
    now?: () => number;
    cacheBytes?: number;
}

const b64url = (b: Buffer) => b.toString('base64url');

//  Dropbox's word on what went wrong, short and plain
function said(body: unknown, status: number): string {
    const b = (body ?? {}) as Record<string, unknown>;
    const summary = 'string' === typeof b.error_summary ? b.error_summary : 'string' === typeof b.error ? b.error : '';
    return `Dropbox answered ${status}${summary ? `: ${summary.replace(/[^\x20-\x7e]/g, '').slice(0, 120)}` : ''}`;
}

export class Dropbox {
    kind: DropboxKind | null = null;
    //  with full access, the folders the owner chose ("/Photos")
    folders: string[] = [];
    syncedAt: string | null = null;
    problem: string | null = null;
    //  when Dropbox stopped answering, and when it withdrew the node's
    //  sign-in, if it has
    failingSince: string | null = null;
    withdrawnAt: string | null = null;
    private limits: Record<LimitForm, number> = { ...DefaultLimits };
    private keys: { folder: string | null; full: string | null };
    private store: TokenStore;
    private dir: string;
    private fetch: Fetch;
    private log: (line: string) => void;
    private now: () => number;
    private cacheBytes: number;
    private entries: Entry[] = [];
    private byHash = new Map<string, Entry>();
    private access: { token: string; until: number } | null = null;
    private pending = new Map<string, Pending>();
    private syncing: Promise<void> | null = null;
    private saving: Promise<void> = Promise.resolve();

    constructor(keys: { folder: string | null; full: string | null }, store: TokenStore, dir: string, opts: DropboxOptions = {}) {
        this.keys = keys;
        this.store = store;
        this.dir = dir;
        this.fetch = opts.fetch ?? fetch;
        this.log = opts.log ?? (() => {});
        this.now = opts.now ?? Date.now;
        this.cacheBytes = opts.cacheBytes ?? 1024 * 1024 * 1024;
    }

    private get cache(): string {
        return join(this.dir, 'dropbox-cache');
    }

    //  The kinds the owner may choose: those whose app key is in node.json
    available(): DropboxKind[] {
        return (['folder', 'full'] as const).filter(k => this.keys[k]);
    }

    //  What it kept from before
    async load(): Promise<void> {
        let saved: Record<string, unknown>;
        try {
            saved = JSON.parse(await readFile(join(this.dir, 'dropbox.json'), 'utf8')) as Record<string, unknown>;
        } catch {
            return;
        }
        const limits = (saved.limits ?? {}) as Record<string, unknown>;
        for (const form of Object.keys(DefaultLimits) as LimitForm[]) {
            const v = limits[form];
            if (Number.isSafeInteger(v) && (v as number) >= 1024 && (v as number) <= MostLimit) {
                this.limits[form] = v as number;
            }
        }
        this.withdrawnAt = 'string' === typeof saved.withdrawnAt ? saved.withdrawnAt : null;
        this.problem = this.withdrawnAt && 'string' === typeof saved.problem ? saved.problem : null;
        const kind = 'folder' === saved.kind || 'full' === saved.kind ? saved.kind : null;
        if (!kind || !this.keys[kind] || !(await this.store.get(TokenName).catch(() => null))) {
            return;
        }
        this.failingSince = 'string' === typeof saved.failingSince ? saved.failingSince : null;
        this.kind = kind;
        this.folders = Array.isArray(saved.folders) ? saved.folders.filter((f): f is string => 'string' === typeof f).slice(0, 100) : [];
        this.syncedAt = 'string' === typeof saved.syncedAt ? saved.syncedAt : null;
        const entries = Array.isArray(saved.entries) ? (saved.entries as Entry[]) : [];
        this.setEntries(
            entries.filter(
                e =>
                    e &&
                    'string' === typeof e.path &&
                    'string' === typeof e.id &&
                    'string' === typeof e.contentHash &&
                    'string' === typeof e.type &&
                    Number.isSafeInteger(e.size) &&
                    Sha256Re.test(String(e.sha256))
            )
        );
    }

    //  Saves, one after another, each writing what's true when its turn comes
    private save(): Promise<void> {
        const next = this.saving.catch(() => {}).then(() => this.saveNow());
        this.saving = next;
        return next;
    }

    private async saveNow(): Promise<void> {
        await mkdir(this.dir, { recursive: true, mode: 0o700 });
        const file = join(this.dir, 'dropbox.json');
        const body = JSON.stringify({
            kind: this.kind,
            folders: this.folders,
            syncedAt: this.syncedAt,
            failingSince: this.failingSince,
            withdrawnAt: this.withdrawnAt,
            problem: this.problem,
            limits: this.limits,
            entries: this.entries,
        });
        await writeFile(`${file}.new`, body, { mode: 0o600 });
        await rename(`${file}.new`, file);
    }

    private setEntries(entries: Entry[]): void {
        this.entries = entries;
        this.byHash = new Map(entries.map(e => [e.sha256, e]));
    }

    //  Starts a sign-in: the address to send the owner's browser to. With no
    //  |redirect|, Dropbox shows the owner a code to paste back
    begin(kind: DropboxKind, redirect: string | null): { url: string; state: string } {
        const key = this.keys[kind];
        if (!key) {
            throw new DropboxError(`there's no key for that Dropbox app in node.json`);
        }
        const now = this.now();
        for (const [s, p] of this.pending) {
            if (now - p.at > PendingMs) {
                this.pending.delete(s);
            }
        }
        while (this.pending.size >= 10) {
            this.pending.delete(this.pending.keys().next().value!);
        }
        const verifier = b64url(randomBytes(48));
        const state = randomBytes(16).toString('hex');
        this.pending.set(state, { verifier, kind, redirect, at: now });
        const q = new URLSearchParams({
            client_id: key,
            response_type: 'code',
            code_challenge: b64url(createHash('sha256').update(verifier).digest()),
            code_challenge_method: 'S256',
            token_access_type: 'offline',
            state,
        });
        if (redirect) {
            q.set('redirect_uri', redirect);
        }
        return { url: `${AuthorizeUrl}?${q}`, state };
    }

    //  Ends a sign-in: |code| for the refresh token, kept sealed
    async finish(state: string, code: string): Promise<void> {
        const p = this.pending.get(state);
        this.pending.delete(state);
        if (!p || this.now() - p.at > PendingMs) {
            throw new DropboxError('that sign-in was started too long ago, or not here; start it again');
        }
        if (!/^[A-Za-z0-9_-]{10,200}$/.test(code)) {
            throw new DropboxError("that isn't a code Dropbox gives");
        }
        const form = new URLSearchParams({
            code,
            grant_type: 'authorization_code',
            client_id: this.keys[p.kind]!,
            code_verifier: p.verifier,
        });
        if (p.redirect) {
            form.set('redirect_uri', p.redirect);
        }
        const r = await this.post(TokenUrl, form);
        const refresh = (r as { refresh_token?: unknown }).refresh_token;
        const access = (r as { access_token?: unknown }).access_token;
        if ('string' !== typeof refresh || 'string' !== typeof access) {
            throw new DropboxError("Dropbox didn't give the node a lasting sign-in");
        }
        if (this.kind) {
            await this.disconnect();
        }
        await this.store.set(TokenName, refresh);
        this.kind = p.kind;
        this.folders = [];
        this.problem = null;
        this.syncedAt = null;
        this.failingSince = null;
        this.withdrawnAt = null;
        this.access = { token: access, until: this.now() + this.expiry(r) };
        this.setEntries([]);
        await this.save();
        this.log(`dropbox: connected (${'folder' === p.kind ? 'its app folder' : 'all of it, read-only'})`);
    }

    private expiry(r: unknown): number {
        const s = (r as { expires_in?: unknown }).expires_in;
        return 1000 * (Number.isSafeInteger(s) && (s as number) > 60 ? (s as number) - 60 : 600);
    }

    //  Forgets the account: the token cancelled at Dropbox (if it can be),
    //  deleted here, and the cache emptied
    async disconnect(): Promise<void> {
        try {
            const token = await this.accessToken();
            await this.fetch(`${ApiUrl}/auth/token/revoke`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                signal: AbortSignal.timeout(15_000),
            });
        } catch {
            //  deleted here all the same
        }
        await this.forget(null);
        this.withdrawnAt = null;
        await this.save();
        this.log('dropbox: disconnected');
    }

    private async forget(problem: string | null): Promise<void> {
        await this.store.delete(TokenName).catch(() => {});
        this.kind = null;
        this.folders = [];
        this.access = null;
        this.syncedAt = null;
        this.failingSince = null;
        this.withdrawnAt = problem ? new Date(this.now()).toISOString() : null;
        this.problem = problem;
        this.setEntries([]);
        await rm(this.cache, { recursive: true, force: true });
        await this.save();
    }

    private async post(url: string, form: URLSearchParams): Promise<unknown> {
        let res: Response;
        try {
            res = await this.fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
        } catch (e) {
            throw new DropboxError(`couldn't reach Dropbox: ${(e as Error).message}`);
        }
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
            if ('invalid_grant' === (body as { error?: unknown } | null)?.error && url === TokenUrl && 'refresh_token' === form.get('grant_type')) {
                await this.forget('Dropbox no longer lets the node in (it was disconnected there); connect it again');
                throw new DropboxError(this.problem!);
            }
            throw new DropboxError(said(body, res.status));
        }
        return body;
    }

    private async accessToken(): Promise<string> {
        if (this.access && this.access.until > this.now()) {
            return this.access.token;
        }
        const refresh = await this.store.get(TokenName);
        if (!this.kind || !refresh) {
            throw new DropboxError('Dropbox is not connected');
        }
        const r = await this.post(
            TokenUrl,
            new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: this.keys[this.kind]! })
        );
        const token = (r as { access_token?: unknown }).access_token;
        if ('string' !== typeof token) {
            throw new DropboxError("Dropbox didn't renew the node's sign-in");
        }
        this.access = { token, until: this.now() + this.expiry(r) };
        return token;
    }

    //  A call to Dropbox's API, signed in again once if the token expired
    private async call(url: string, init: (token: string) => RequestInit): Promise<Response> {
        for (let tries = 0; ; tries++) {
            const token = await this.accessToken();
            let res: Response;
            try {
                res = await this.fetch(url, { ...init(token), signal: AbortSignal.timeout(60_000) });
            } catch (e) {
                throw new DropboxError(`couldn't reach Dropbox: ${(e as Error).message}`);
            }
            if (401 === res.status && 0 === tries) {
                this.access = null;
                continue;
            }
            if (!res.ok) {
                throw new DropboxError(said(await res.json().catch(() => null), res.status));
            }
            return res;
        }
    }

    private async api(path: string, body: unknown): Promise<Record<string, unknown>> {
        const res = await this.call(`${ApiUrl}${path}`, token => ({
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        }));
        return ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    }

    //  Everything under |root| ("" for the whole of what the app reaches),
    //  page by page, up to |max| entries
    private async listAll(root: string, recursive: boolean, max: number): Promise<{ entries: Record<string, unknown>[]; truncated: boolean }> {
        const entries: Record<string, unknown>[] = [];
        let r = await this.api('/files/list_folder', { path: root, recursive, include_deleted: false, limit: 2000 });
        for (;;) {
            for (const e of Array.isArray(r.entries) ? (r.entries as Record<string, unknown>[]) : []) {
                if (entries.length >= max) {
                    return { entries, truncated: true };
                }
                entries.push(e);
            }
            if (true !== r.has_more || 'string' !== typeof r.cursor) {
                return { entries, truncated: false };
            }
            r = await this.api('/files/list_folder/continue', { cursor: r.cursor });
        }
    }

    //  With full access, the folders at the top of the owner's Dropbox, to
    //  choose from
    async topFolders(): Promise<string[]> {
        if ('full' !== this.kind) {
            return [];
        }
        const { entries } = await this.listAll('', false, 1000);
        return entries
            .filter(e => 'folder' === e['.tag'] && 'string' === typeof e.path_display)
            .map(e => e.path_display as string)
            .sort((a, b) => a.localeCompare(b));
    }

    //  With full access, the folders shown: only those at the top of the
    //  owner's Dropbox, as topFolders() lists them
    async chooseFolders(chosen: string[]): Promise<void> {
        if ('full' !== this.kind) {
            throw new DropboxError('only with access to all of Dropbox are folders chosen');
        }
        const top = new Set(await this.topFolders());
        this.folders = [...new Set(chosen)].filter(f => top.has(f)).slice(0, 100);
        await this.save();
        this.log(`dropbox: showing ${this.folders.length ? this.folders.join(', ') : 'no folders'}`);
    }

    //  Looks at Dropbox again: the files listed, new and changed ones
    //  downloaded and hashed, ones no longer there let go
    sync(): Promise<void> {
        if (!this.syncing) {
            this.syncing = this.syncOnce().finally(() => (this.syncing = null));
        }
        return this.syncing;
    }

    private async syncOnce(): Promise<void> {
        if (!this.kind) {
            return;
        }
        const kind = this.kind;
        try {
            const roots = 'folder' === kind ? [''] : this.folders;
            const old = new Map(this.entries.map(e => [e.id, e]));
            const next: Entry[] = [];
            const notes: string[] = [];
            let used = 0;
            let skipped = 0;
            let truncated = false;
            await mkdir(this.cache, { recursive: true, mode: 0o700 });
            for (const root of roots) {
                const listing = await this.listAll(root, true, MaxEntries - next.length);
                truncated ||= listing.truncated;
                for (const e of listing.entries) {
                    if ('file' !== e['.tag'] || 'string' !== typeof e.path_display || 'string' !== typeof e.id) {
                        continue;
                    }
                    const size = e.size;
                    const type = typeOf(e.path_display);
                    const form = FormOf[type];
                    const limit = form ? this.limits[form] : 0;
                    if (!limit || !Number.isSafeInteger(size) || (size as number) < 1 || (size as number) > limit) {
                        continue;
                    }
                    const contentHash = 'string' === typeof e.content_hash ? e.content_hash : '';
                    const path = e.path_display.replace(/^\/+/, '');
                    const was = old.get(e.id);
                    let sha256 = was && was.contentHash === contentHash && contentHash ? was.sha256 : null;
                    if (sha256 && !(await stat(join(this.cache, sha256)).catch(() => null))) {
                        sha256 = null;
                    }
                    if (used + (size as number) > this.cacheBytes) {
                        skipped++;
                        continue;
                    }
                    if (!sha256) {
                        sha256 = await this.download(e.id, size as number);
                        if (!sha256) {
                            notes.push(`${path}: changed while it was fetched; next time`);
                            continue;
                        }
                    }
                    used += size as number;
                    next.push({ path, id: e.id, size: size as number, contentHash, type, sha256 });
                }
            }
            //  the cache keeps only what's listed
            const keep = new Set(next.map(e => e.sha256));
            for (const f of await readdir(this.cache)) {
                if (!keep.has(f)) {
                    await rm(join(this.cache, f), { force: true });
                }
            }
            if (this.kind !== kind) {
                return;
            }
            this.setEntries(next);
            this.syncedAt = new Date(this.now()).toISOString();
            if (skipped) {
                notes.push(`${skipped} file(s) not fetched: the cache is full (dropboxCacheMB in node.json)`);
            }
            if (truncated) {
                notes.push(`stopped at ${MaxEntries} entries`);
            }
            this.problem = notes.length ? notes.slice(0, 3).join('; ') : null;
            if (this.failingSince) {
                this.log('dropbox: answering again');
            }
            this.failingSince = null;
            await this.save();
        } catch (e) {
            if (!(e instanceof DropboxError)) {
                throw e;
            }
            this.problem = e.message;
            this.log(`dropbox: ${e.message}`);
            //  still connected: Dropbox isn't answering, or not as it
            //  should; what's cached is still served
            if (this.kind) {
                this.failingSince ??= new Date(this.now()).toISOString();
            }
            await this.save().catch(() => {});
        }
    }

    //  A file's bytes into the cache, named by their SHA-256; null if it
    //  wasn't the size listed
    private async download(id: string, size: number): Promise<string | null> {
        const res = await this.call(`${ContentUrl}/files/download`, token => ({
            method: 'POST',
            //  ids are plain ASCII, as the header must be
            headers: { Authorization: `Bearer ${token}`, 'Dropbox-API-Arg': JSON.stringify({ path: id }) },
        }));
        const body = Buffer.from(await res.arrayBuffer());
        if (body.length !== size) {
            return null;
        }
        const sha256 = createHash('sha256').update(body).digest('hex');
        const file = join(this.cache, sha256);
        await writeFile(`${file}.new`, body, { mode: 0o600 });
        await rename(`${file}.new`, file);
        return sha256;
    }

    //  The files, as the node lists its own
    list(): Listed[] {
        return this.entries.map(e => ({ path: `@dropbox/${e.path}`, sha256: e.sha256, size: e.size, type: e.type }));
    }

    //  The cached file named |sha256|
    async find(sha256: string): Promise<{ file: string; size: number; type: string } | null> {
        const e = Sha256Re.test(sha256) ? this.byHash.get(sha256) : undefined;
        if (!e) {
            return null;
        }
        const file = join(this.cache, sha256);
        const s = await stat(file).catch(() => null);
        return s && s.size === e.size ? { file, size: e.size, type: e.type } : null;
    }

    //  How many files it lists, for the settings page
    get count(): number {
        return this.entries.length;
    }

    //  The hub's limits, as it said them with its last reading; a change is
    //  kept, and taken at the next look at Dropbox
    //  When one goes up, it looks again at once for the files it left out,
    //  rather than at its next look; the promise is that look's
    setLimits(given: Partial<Record<LimitForm, number>>): Promise<void> {
        let changed = false;
        let raised = false;
        for (const [form, bytes] of Object.entries(given) as [LimitForm, number][]) {
            if (this.limits[form] !== bytes) {
                raised ||= bytes > this.limits[form];
                this.limits[form] = bytes;
                changed = true;
            }
        }
        if (!changed) {
            return Promise.resolve();
        }
        this.log(`dropbox: the hub's limits are now ${Object.entries(this.limits).map(([f, b]) => `${f} ${Math.floor(b / 1024)} KB`).join(', ')}`);
        void this.save().catch(() => {});
        return raised && this.kind ? this.sync().catch(() => {}) : Promise.resolve();
    }

    //  How the account is, for the hub to show its owner: nothing if it was
    //  never connected or the owner disconnected it
    accounts(): object[] {
        if (this.kind) {
            return [
                {
                    service: 'dropbox',
                    access: this.kind,
                    state: this.failingSince ? 'failing' : 'ok',
                    since: this.failingSince,
                    problem: this.problem,
                    syncedAt: this.syncedAt,
                    files: this.entries.length,
                },
            ];
        }
        if (this.withdrawnAt) {
            return [{ service: 'dropbox', access: null, state: 'withdrawn', since: this.withdrawnAt, problem: this.problem, syncedAt: null, files: 0 }];
        }
        return [];
    }
}
