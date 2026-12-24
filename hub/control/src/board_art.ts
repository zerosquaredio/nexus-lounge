//  BBSes' own splash screens and emblems (assets spec §4.3, development plan
//  F21). A BBS whose sysop lets the hub show them names each in its listing,
//  by the SHA-256 and size of the file as it is, and serves that file at
//  /assets/<sha256>. The hub fetches it through the BBS's tunnel, checks its
//  hash, and bakes it as it would any art: ENiGMA½'s menu codes blanked, so
//  none of the board's live details show, cleaned to characters and
//  colours, drawn, and credited from its SAUCE. What it bakes is kept in
//  its data directory, so a restart fetches nothing again.
//
//  Until the hub's terms cover assets (hub plan §5.2), only the BBSes in
//  assets.boardArt are taken.

import { wholeWithin } from './net.ts';
import { request } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MaxAnsiBytes } from './ansi.ts';
import { readPsf, type Font } from './ansi_image.ts';
import { AssetLibrary, type PublicItem } from './assets.ts';
import { bakeOne, Prefix, type Library, type LibraryItem } from './bake.ts';
import type { AtClient } from './atproto.ts';
import { fileOrBlob, NotKeptYet, type BoardFiles } from './board_files.ts';
import type { HubConfig } from './config.ts';
import type { Bbs } from './registry.ts';
import type { Granted } from './access.ts';
import { recordNames } from './nsids.ts';
import { BoardFollower } from './follower.ts';
import { LeafFilePath } from './rules.ts';
import { answer, Protocols, ProtocolHeader, versionOf } from './protocols.ts';
import { clean, obj } from './input.ts';
import { creditOf, licenceOf, namedFile } from './asset_record.ts';
import { ratingOf } from './listing.ts';

//  the font the web terminal draws with, in its release
export const FontInRelease = 'fonts/pc/cp437-8x16.psf';
const FetchMs = 10_000;
//  and for a whole file, however slowly it comes (net.ts wholeWithin)
const WholeMs = 5 * 60_000;

//  what a BBS may offer: its splash screen, and its emblem for the map
export type ArtKind = 'splash' | 'emblem';
export const ArtKinds: ArtKind[] = ['splash', 'emblem'];
const KindName: Record<ArtKind, string> = { splash: 'splash screen', emblem: 'emblem' };

export interface BoardArtDeps {
    //  boards' files kept by the hub (board_files.ts): taken from there
    //  before any blob, once a board serves them itself
    files?: BoardFiles | null;
    //  the time, for tests
    now?: () => number;
    config: HubConfig;
    //  the BBSes registered here
    list: () => Bbs[];
    //  the file of this kind a BBS's (linked) listing names, if any
    artOf: (bbs: Bbs, kind: ArtKind) => { sha256: string; size: number } | null;
    log?: (line: string) => void;
    //  for tests: fetch a BBS's file through its tunnel
    fetch?: (bbs: Bbs, sha256: string) => Promise<Buffer>;
    //  for the art BBSes publish from their accounts: the AT network, and
    //  whether a BBS's account is linked to it here (its listing names it)
    at?: AtClient | null;
    linked?: (bbs: Bbs) => boolean;
    //  whether a file is blocked on this hub (asset_blocks.ts): not taken,
    //  and what was taken of it is neither shown nor served
    blocked?: (sha256: string) => boolean;
    //  whether the hub refuses all art from an account (hubctl asset refuse)
    refused?: (did: string) => boolean;
    //  boards granted art on request (access.ts), beside assets.boardArt
    access?: Granted;
}

//  A piece a BBS publishes (its asset.item record), as the hub reads it
export interface Piece {
    sha256: string;
    size: number;
    //  its blob, when the record has one
    cid: string | null;
    name: string;
    rating: string;
    licence: { id: string; url?: string; text?: string };
    credit: { author?: string; group?: string; note?: string };
}

type Json = Record<string, unknown>;
//  text from outside, cleaned as the other kinds' is
const str = (v: unknown, max: number): string | undefined => clean(v, max);

//  A record, if it is a piece the hub can take: ANSI art, by a file named
//  by its hash and keyed by it, small enough, with a blob to fetch
export function pieceOf(rkey: string, value: unknown): Piece | null {
    const v = obj(value);
    const version = obj(Array.isArray(v.versions) ? v.versions[0] : null);
    const file = 'ansi' === version.form ? namedFile(version, MaxAnsiBytes) : null;
    if (!file || file.sha256 !== rkey) {
        return null;
    }
    return {
        ...file,
        name: str(v.name, 80) ?? '',
        rating: ratingOf(v),
        licence: licenceOf(v),
        credit: creditOf(v),
    };
}

interface Kept {
    //  the file as the BBS offered it, and the baked item made from it
    raw: string;
    id: string;
}

//  where what was taken is kept: "<kind>:<name>" (a bare name, from before
//  emblems, is a splash)
const keyOf = (kind: ArtKind, name: string) => `${kind}:${name}`;

export class BoardArt {
    deps: BoardArtDeps;
    dir: string;
    log: (line: string) => void;
    //  by keyOf()
    kept = new Map<string, Kept>();
    //  by BBS name: the baked items of the pieces it publishes now
    pieces = new Map<string, string[]>();
    library: AssetLibrary | null = null;
    busy = false;
    font: Font | null = null;
    now: () => number;
    //  what every reader of boards' records shares (follower.ts)
    follow: BoardFollower;
    get settleMs(): number {
        return this.follow.settleMs;
    }
    set settleMs(ms: number) {
        this.follow.settleMs = ms;
    }
    get failed(): Map<string, number> {
        return this.follow.failed;
    }

    constructor(deps: BoardArtDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        this.follow = new BoardFollower({ name: 'board art', list: () => this.deps.list(), now: () => this.now(), log: line => this.log(line) });
        mkdirSync(join(dir, 'files'), { recursive: true });
        const index = join(dir, 'boards.json');
        if (existsSync(index)) {
            for (const [key, kept] of Object.entries(JSON.parse(readFileSync(index, 'utf8')) as Record<string, Kept>)) {
                this.kept.set(key.includes(':') ? key : keyOf('splash', key), kept);
            }
        }
        const published = join(dir, 'pieces.json');
        if (existsSync(published)) {
            for (const [name, ids] of Object.entries(JSON.parse(readFileSync(published, 'utf8')) as Record<string, string[]>)) {
                this.pieces.set(name, ids);
            }
        }
        this.load();
    }

    //  The pieces a BBS publishes, as the hub took them
    piecesFor(bbs: Bbs): PublicItem[] {
        if (!this.allowed(bbs) || !this.library) {
            return [];
        }
        const library = this.library;
        return (this.pieces.get(bbs.name) ?? [])
            .map(id => library.items.find(item => item.id === id))
            .filter((item): item is PublicItem => !!item);
    }

    //  Read what each BBS publishes from its account (or only those named),
    //  and take what is new. Pieces with a rating this hub's directory
    //  doesn't show are left out. One reading at a time.
    refreshPieces(only?: string[]): Promise<void> {
        return this.follow.run(() => this.readPieces(only));
    }

    private async readPieces(only?: string[]): Promise<void> {
        const at = this.deps.at;
        if (!at) {
            return;
        }
        this.follow.forgetOldFailures();
        const collection = recordNames(this.deps.config.directory.nsidPrefix).asset;
        const ratings = this.deps.config.directory.ratings;
        const cap = this.deps.config.assets.boardPieces;
        const listMax = cap + this.deps.config.assets.models.perBoard + 100;
        for (const bbs of this.deps.list().filter(b => !only || only.includes(b.name))) {
            if (!this.allowed(bbs)) {
                //  no longer taken from: what was taken goes (see prune())
                this.pieces.delete(bbs.name);
                this.dropKept(key => key.startsWith(`piece:${bbs.name}:`));
                continue;
            }
            if (!bbs.bbsDid || !(this.deps.linked?.(bbs) ?? false)) {
                this.pieces.delete(bbs.name);
                continue;
            }
            this.follow.reading(bbs);
            let records: { rkey: string; cid: string; value: unknown }[];
            try {
                //  the collection holds its models too: read far enough for
                //  all it may publish of both
                records = await at.listRecords(bbs.bbsDid, collection, listMax);
            } catch (e) {
                this.log(`board art: can't read ${bbs.name}'s art: ${(e as Error).message}`);
                continue;
            }
            const ids: string[] = [];
            const published = new Set<string>();
            for (const record of records) {
                const piece = pieceOf(record.rkey, record.value);
                if (!piece || !ratings.includes(piece.rating) || this.isBlocked(piece.sha256)) {
                    continue;
                }
                if (ids.length >= cap) {
                    this.log(`board art: ${bbs.name} publishes more than ${cap} pieces; the rest are left out`);
                    break;
                }
                const key = `piece:${bbs.name}:${piece.sha256}`;
                published.add(key);
                if (!this.kept.has(key)) {
                    if (this.follow.failedLately(key)) {
                        continue;
                    }
                    try {
                        await this.takePiece(bbs, piece, key);
                    } catch (e) {
                        if (e instanceof NotKeptYet) {
                            //  read again once the board's file is kept
                            continue;
                        }
                        this.follow.fail(key);
                        this.log(`board art: ${bbs.name}'s ${piece.name || 'piece'} not taken: ${(e as Error).message}`);
                        continue;
                    }
                }
                const id = this.kept.get(key)?.id;
                if (id && !ids.includes(id)) {
                    ids.push(id);
                }
            }
            this.pieces.set(bbs.name, ids);
            //  a piece whose record is gone is withdrawn (assets spec §6.5);
            //  not when the listing was cut short, where it may be further on
            if (records.length < listMax) {
                this.dropKept(key => key.startsWith(`piece:${bbs.name}:`) && !published.has(key));
            }
        }
        this.save(join(this.dir, 'pieces.json'), Object.fromEntries(this.pieces));
        this.prune();
    }

    async takePiece(bbs: Bbs, piece: Piece, key: string): Promise<void> {
        //  an hour's fetching from one board: twice all it may publish
        this.follow.spend(bbs, piece.size, 2 * Math.max(1, this.deps.config.assets.boardPieces) * MaxAnsiBytes);
        const body = await fileOrBlob(this.deps.files, this.deps.at!, bbs.bbsDid!, piece, MaxAnsiBytes);
        if (createHash('sha256').update(body).digest('hex') !== piece.sha256 || body.length !== piece.size) {
            throw new Error("the file isn't the one its record names");
        }
        this.font ??= readPsf(fontPath(this.deps.config));
        const { files, item } = bakeOne(`${piece.name || bbs.name}.ans`, body, {
            font: '',
            mci: true,
            licence: piece.licence,
            rating: piece.rating,
            themes: [],
            author: piece.credit.author ?? '',
            group: piece.credit.group ?? '',
            note: piece.credit.note ?? `from ${bbs.name}`,
        }, this.font);
        //  the name the BBS gives it, over its SAUCE title
        if (piece.name) {
            item.record.name = piece.name;
        }
        this.keep(files, item, key, piece.sha256);
        this.log(`board art: took ${bbs.name}'s ${item.record.name} (${item.id.slice(0, 12)})`);
    }

    //  The art of this kind to show for a BBS, if it still offers the one
    //  baked
    artFor(bbs: Bbs, kind: ArtKind): PublicItem | null {
        const kept = this.kept.get(keyOf(kind, bbs.name));
        const named = this.allowed(bbs) ? this.deps.artOf(bbs, kind) : null;
        if (!kept || !named || named.sha256 !== kept.raw || !this.library || this.isBlocked(kept.raw)) {
            return null;
        }
        return this.library.items.find(item => item.id === kept.id) ?? null;
    }

    splashFor(bbs: Bbs): PublicItem | null {
        return this.artFor(bbs, 'splash');
    }

    emblemFor(bbs: Bbs): PublicItem | null {
        return this.artFor(bbs, 'emblem');
    }

    file(sha256: string) {
        return this.library?.file(sha256) ?? null;
    }

    isBlocked(sha256: string): boolean {
        return this.deps.blocked?.(sha256) ?? false;
    }

    allowed(bbs: Bbs): boolean {
        return (
            'active' === bbs.state &&
            (this.deps.config.assets.boardArt.includes(bbs.name) || !!this.deps.access?.has(bbs.name, 'art')) &&
            !(bbs.bbsDid && (this.deps.refused?.(bbs.bbsDid) ?? false))
        );
    }

    //  The art one account publishes changed (the network's stream says
    //  so): read that BBS's again, soon, once however many changes come
    piecesChanged(did: string): void {
        this.follow.later(did, names => this.refreshPieces(names));
    }

    //  Fetch and bake what BBSes offer that isn't baked yet. Each BBS's
    //  failures wait an hour before another try
    async refresh(): Promise<void> {
        if (this.busy) {
            return;
        }
        this.busy = true;
        try {
            this.forgetRemoved();
            for (const bbs of this.deps.list()) {
                for (const kind of ArtKinds) {
                    const offered = this.allowed(bbs) ? this.deps.artOf(bbs, kind) : null;
                    if (!offered) {
                        //  not offered any more (or not taken from): withdrawn
                        this.dropKept(key => key === keyOf(kind, bbs.name));
                        continue;
                    }
                    const named = bbs.connected && !this.isBlocked(offered.sha256) ? offered : null;
                    if (!named || this.kept.get(keyOf(kind, bbs.name))?.raw === named.sha256) {
                        continue;
                    }
                    const key = `${bbs.name}:${named.sha256}`;
                    if (this.follow.failedLately(key)) {
                        continue;
                    }
                    try {
                        await this.take(bbs, kind, named);
                    } catch (e) {
                        this.follow.fail(key);
                        this.log(`board art: ${bbs.name}'s ${KindName[kind]} not taken: ${(e as Error).message}`);
                    }
                }
            }
            this.prune();
        } finally {
            this.busy = false;
        }
    }

    async take(bbs: Bbs, kind: ArtKind, named: { sha256: string; size: number }): Promise<void> {
        if (named.size > MaxAnsiBytes) {
            throw new Error('larger than ANSI art may be');
        }
        const body = await (this.deps.fetch ?? fetchThroughTunnel(this.deps.config))(bbs, named.sha256);
        if (createHash('sha256').update(body).digest('hex') !== named.sha256 || body.length !== named.size) {
            throw new Error("the file isn't the one its listing names");
        }
        this.font ??= readPsf(fontPath(this.deps.config));
        const { files, item } = bakeOne(`${bbs.name}.ans`, body, {
            font: '',
            mci: true,
            licence: { id: 'custom', text: "Shown on this hub with the BBS's consent" },
            rating: 'general',
            themes: [],
            author: '',
            group: '',
            note: `${bbs.name}'s ${KindName[kind]}`,
        }, this.font);
        this.keep(files, item, keyOf(kind, bbs.name), named.sha256);
        this.log(`board art: took ${bbs.name}'s ${KindName[kind]}, ${item.record.name} (${item.id.slice(0, 12)})`);
    }

    //  Baked files and item into the library, kept under |key|; refused if
    //  the library's own checks refuse it
    keep(files: Map<string, Buffer>, item: LibraryItem, key: string, raw: string): void {
        for (const [hash, bytes] of files) {
            writeFileSync(join(this.dir, 'files', hash), bytes);
        }
        const library = this.readLibrary();
        const same = library.items.findIndex(i => i.id === item.id);
        if (same < 0) {
            library.items.push(item);
        } else if (key.startsWith('piece:')) {
            //  the same art as a splash or emblem: what its own record says
            //  (name, licence, credit) is better than what the hub assumed
            library.items[same] = item;
        }
        this.save(join(this.dir, 'library.json'), library);
        this.load();
        if (!this.library?.items.some(i => i.id === item.id)) {
            throw new Error("its art didn't pass the hub's checks");
        }
        this.kept.set(key, { raw, id: item.id });
        this.save(join(this.dir, 'boards.json'), Object.fromEntries(this.kept));
    }

    //  A BBS removed from the hub leaves nothing of its art behind: what was
    //  kept for it goes, with the baked items and files no other BBS's art
    //  still uses. Found by name, so a BBS removed by the admin's command
    //  line (another process) goes too, at the next refresh.
    forgetRemoved(): void {
        const registered = new Set(this.deps.list().map(b => b.name));
        //  "<kind>:<name>" or "piece:<name>:<sha256>"
        const nameOf = (key: string) => key.split(':')[1] ?? '';
        const gone = [...this.kept.keys()].filter(key => !registered.has(nameOf(key)));
        const goneNames = [...this.pieces.keys()].filter(name => !registered.has(name));
        if (!gone.length && !goneNames.length) {
            return;
        }
        for (const key of gone) {
            this.kept.delete(key);
        }
        for (const name of goneNames) {
            this.pieces.delete(name);
        }
        this.save(join(this.dir, 'boards.json'), Object.fromEntries(this.kept));
        this.save(join(this.dir, 'pieces.json'), Object.fromEntries(this.pieces));
        this.prune();
        this.log(`board art: forgot the art of ${[...new Set([...gone.map(nameOf), ...goneNames])].join(', ')}, removed`);
    }

    //  Forget what was kept under the keys |which| picks; prune() then lets
    //  go of what nothing names any more
    dropKept(which: (key: string) => boolean): void {
        const gone = [...this.kept.keys()].filter(which);
        if (!gone.length) {
            return;
        }
        for (const key of gone) {
            this.kept.delete(key);
        }
        this.save(join(this.dir, 'boards.json'), Object.fromEntries(this.kept));
    }

    //  The baked items nothing kept names (a splash replaced, a piece
    //  withdrawn, a BBS gone), and the files only they used, deleted
    prune(): void {
        const named = new Set([...this.kept.values()].map(k => k.id));
        const library = this.readLibrary();
        const keep = library.items.filter(item => named.has(item.id));
        if (keep.length === library.items.length) {
            return;
        }
        const filesOf = (items: LibraryItem[]) =>
            new Set(items.flatMap(item => item.record.versions.map(v => v.file.sha256)));
        const used = filesOf(keep);
        for (const hash of filesOf(library.items)) {
            if (!used.has(hash)) {
                rmSync(join(this.dir, 'files', hash), { force: true });
            }
        }
        const dropped = library.items.filter(item => !named.has(item.id)).map(item => item.record.name);
        library.items = keep;
        this.save(join(this.dir, 'library.json'), library);
        this.load();
        this.log(`board art: let go of ${dropped.join(', ')}`);
    }

    readLibrary(): Library {
        const path = join(this.dir, 'library.json');
        return existsSync(path)
            ? (JSON.parse(readFileSync(path, 'utf8')) as Library)
            : {
                  $type: `${Prefix}.asset.catalogue`,
                  name: "BBSes' splash screens and emblems",
                  description: 'Splash screens and emblems BBSes on this hub offer, with their consent.',
                  createdAt: new Date().toISOString(),
                  items: [] as LibraryItem[],
              };
    }

    //  written whole, then put in place
    save(path: string, value: unknown): void {
        writeFileSync(`${path}.new`, JSON.stringify(value, null, 2) + '\n');
        renameSync(`${path}.new`, path);
    }

    load(): void {
        if (!existsSync(join(this.dir, 'library.json'))) {
            return;
        }
        try {
            this.library = AssetLibrary.load(this.dir, this.log, this.deps.blocked);
        } catch (e) {
            this.log(`board art: can't load ${this.dir}: ${(e as Error).message}`);
        }
    }
}

//  The font art is drawn with: assets.font, or the web terminal's own
export function fontPath(config: HubConfig): string {
    if (config.assets.font) {
        return config.assets.font;
    }
    if (config.webTerminal.root) {
        return join(config.webTerminal.root, FontInRelease);
    }
    throw new Error('no font to draw art with: set assets.font or webTerminal.root');
}

//  A BBS's file, through its tunnel: frps routes by the BBS's host name, as
//  it does for visitors, and only to the paths the BBS's agent serves
export function fetchThroughTunnel(config: HubConfig, maxBytes = MaxAnsiBytes) {
    //  by its name in the leaf protocol (build_versioned_interfaces.md; the
    //  hub asks /assets/ no more since its step 5)
    const get = fetchAt(config, maxBytes);
    return (bbs: Bbs, sha256: string): Promise<Buffer> => get(bbs, `${LeafFilePath}?sha256=${sha256}`);
}

function fetchAt(config: HubConfig, maxBytes: number) {
    return (bbs: Bbs, path: string): Promise<Buffer> =>
        new Promise((resolve, reject) => {
            const req = request(
                {
                    host: '127.0.0.1',
                    port: config.tunnel.vhostHttpPort,
                    path,
                    headers: {
                        Host: `${bbs.name}.${config.domain}`,
                        'X-Forwarded-Proto': 'https',
                        [ProtocolHeader]: answer('leaf', versionOf(Protocols.leaf.version)!),
                    },
                    timeout: FetchMs,
                },
                res => {
                    if (200 !== res.statusCode) {
                        res.resume();
                        return reject(new Error(`the BBS answered ${res.statusCode}`));
                    }
                    const chunks: Buffer[] = [];
                    let size = 0;
                    res.on('data', (chunk: Buffer) => {
                        size += chunk.length;
                        if (size > maxBytes) {
                            req.destroy(new Error('larger than it may be'));
                            return;
                        }
                        chunks.push(chunk);
                    });
                    res.on('end', () => resolve(Buffer.concat(chunks)));
                    res.on('error', reject);
                }
            );
            wholeWithin(req, WholeMs, () => new Error('took too long'));
            req.on('timeout', () => req.destroy(new Error('no answer in time')));
            req.on('error', reject);
            req.end();
        });
}
