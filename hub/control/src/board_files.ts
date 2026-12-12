//  The files boards serve for the hub to keep (build_board_manifest.md,
//  step 1): models, sounds, pictures, ANSI, programs and their sources and
//  types, each by its SHA-256, kept on the hub's own disk under limits its
//  admin sets (assets.boardFiles, decisions 5 and 6).
//
//  A board **names** the files it wants kept (from its manifest, and the
//  records it adds later), each with its kind and size. The store takes
//  what fits its limits, in the order named, and refuses the rest with a
//  reason the board's page can show; nothing refused is fetched. A file is
//  **kept** once its bytes are put and match the hash and size named. A
//  file two boards name is kept once and counted against each. A file no
//  board names any more is deleted.
//
//  A board is forgotten, and its files with it, when it's no longer
//  registered, or when it hasn't been seen for keepDays (decision 6).
//
//  Where the bytes come from (the board, its node, a blob) and when it's
//  read are the readers' (step 4); this keeps them and keeps count.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FileKinds, type FileKind, type HubConfig } from './config.ts';
import { isSha256 } from './input.ts';
import type { AtClient } from './atproto.ts';

export { FileKinds, type FileKind };

export const DayMs = 24 * 60 * 60 * 1000;

//  A file a board names: what it is and how big, so limits are checked
//  before anything is fetched
export interface NamedFile {
    sha256: string;
    kind: FileKind;
    size: number;
}

export interface RefusedFile extends NamedFile {
    reason: string;
    //  the admin told of it (admin_notices.ts); a file refused again for
    //  the same reason isn't told again
    told?: boolean;
}

//  A refused file, with its board, for the admin's notices
export interface RefusedNotice {
    board: string;
    file: RefusedFile;
}

//  What a board has named: what was taken and what refused, and when the
//  board was last seen
interface BoardEntry {
    taken: NamedFile[];
    refused: RefusedFile[];
    seenAt: number;
}

interface KeptFile {
    kind: FileKind;
    size: number;
    keptAt: number;
}

interface Index {
    boards: Record<string, BoardEntry>;
    kept: Record<string, KeptFile>;
    //  measures over a level's budget the admin was told of (asset
    //  levels, step 2), as "board/sha256/level/reason", so each is told once
    toldMeasures?: string[];
}

export type BoardFilesSettings = HubConfig['assets']['boardFiles'];

//  "4.0 MB": sizes in the reasons a board's page shows
export function sizeText(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} bytes`;
    }
    if (bytes < 1024 * 1024) {
        return `${Math.round(bytes / 1024)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class BoardFiles {
    dir: string;
    settings: () => BoardFilesSettings;
    now: () => number;
    private index: Index = { boards: {}, kept: {} };

    constructor(dir: string, settings: () => BoardFilesSettings, now: () => number = Date.now) {
        this.dir = dir;
        this.settings = settings;
        this.now = now;
        mkdirSync(join(dir, 'files'), { recursive: true });
        const path = this.indexPath();
        if (existsSync(path)) {
            const read = JSON.parse(readFileSync(path, 'utf8')) as Partial<Index>;
            this.index = { boards: read.boards ?? {}, kept: read.kept ?? {}, ...(read.toldMeasures ? { toldMeasures: read.toldMeasures } : {}) };
        }
        //  a file on the index whose bytes went missing is fetched again
        for (const sha256 of Object.keys(this.index.kept)) {
            if (!existsSync(this.filePath(sha256))) {
                delete this.index.kept[sha256];
            }
        }
    }

    private indexPath(): string {
        return join(this.dir, 'board-files.json');
    }

    private filePath(sha256: string): string {
        return join(this.dir, 'files', sha256);
    }

    private save(): void {
        const path = this.indexPath();
        writeFileSync(`${path}.tmp`, JSON.stringify(this.index));
        renameSync(`${path}.tmp`, path);
    }

    //  Set what |board| names, replacing what it named before; what fits
    //  the limits is taken, in order, and the rest refused. Returns both.
    name(board: string, files: NamedFile[]): { taken: NamedFile[]; refused: RefusedFile[] } {
        const limits = this.settings();
        const taken: NamedFile[] = [];
        const refused: RefusedFile[] = [];
        const seen = new Set<string>();
        //  what the admin was told of before
        const before = new Set(
            (this.index.boards[board]?.refused ?? []).filter(f => f.told).map(f => `${f.sha256} ${f.reason}`)
        );
        let bytes = 0;
        for (const file of files) {
            const sha256 = String(file.sha256 ?? '').toLowerCase();
            if (seen.has(sha256)) {
                continue;
            }
            seen.add(sha256);
            const named = { sha256, kind: file.kind, size: file.size };
            const max = limits.maxBytes[file.kind];
            let reason: string | null = null;
            if (!isSha256(sha256)) {
                reason = "isn't named by a SHA-256";
            } else if (!(FileKinds as readonly string[]).includes(file.kind)) {
                reason = `is of a kind this hub doesn't keep (${String(file.kind)})`;
            } else if (!Number.isInteger(file.size) || file.size < 1) {
                reason = "doesn't say its size";
            } else if (file.size > max) {
                reason = `is ${sizeText(file.size)}, more than this hub keeps for a ${file.kind} (${sizeText(max)})`;
            } else if (taken.length >= limits.maxFiles) {
                reason = `is past the ${limits.maxFiles} files this hub keeps for a board`;
            } else if (bytes + file.size > limits.totalBytes) {
                reason = `would take the board past the ${sizeText(limits.totalBytes)} this hub keeps for it`;
            }
            if (reason) {
                const told = before.has(`${sha256} ${reason}`);
                refused.push({ ...named, reason, ...(told ? { told } : {}) });
                continue;
            }
            taken.push(named);
            bytes += file.size;
        }
        this.index.boards[board] = { taken, refused, seenAt: this.now() };
        this.dropUnnamed();
        this.save();
        return { taken, refused };
    }

    //  The board is up: its files are kept for keepDays from now
    seen(board: string): void {
        const entry = this.index.boards[board];
        if (entry) {
            entry.seenAt = this.now();
            this.save();
        }
    }

    //  The files |board| named that are taken but not yet kept: what to fetch
    wanted(board: string): NamedFile[] {
        return (this.index.boards[board]?.taken ?? []).filter(f => !this.index.kept[f.sha256]);
    }

    //  The files refused for |board|, with why, for its page
    refused(board: string): RefusedFile[] {
        return this.index.boards[board]?.refused ?? [];
    }

    //  The boards that have named files here
    boards(): string[] {
        return Object.keys(this.index.boards).sort();
    }

    //  Refused files the admin hasn't been told of (admin_notices.ts)
    unnoticed(): RefusedNotice[] {
        return Object.entries(this.index.boards).flatMap(([board, entry]) =>
            entry.refused.filter(f => !f.told).map(file => ({ board, file }))
        );
    }

    //  Whether the admin was told of measure |key|, and telling them
    measureTold(key: string): boolean {
        return (this.index.toldMeasures ?? []).includes(key);
    }
    markMeasuresTold(keys: string[]): void {
        if (!keys.length) {
            return;
        }
        //  the latest thousand, enough to tell each once
        this.index.toldMeasures = [...new Set([...(this.index.toldMeasures ?? []), ...keys])].slice(-1000);
        this.save();
    }

    //  The admin told of |items|
    markNoticed(items: RefusedNotice[]): void {
        let changed = false;
        for (const { board, file } of items) {
            const f = this.index.boards[board]?.refused.find(r => r.sha256 === file.sha256 && r.reason === file.reason);
            if (f && !f.told) {
                f.told = true;
                changed = true;
            }
        }
        if (changed) {
            this.save();
        }
    }

    //  What |board|'s taken files come to, kept or not
    usage(board: string): { files: number; bytes: number; kept: number } {
        const taken = this.index.boards[board]?.taken ?? [];
        return {
            files: taken.length,
            bytes: taken.reduce((sum, f) => sum + f.size, 0),
            kept: taken.filter(f => this.index.kept[f.sha256]).length,
        };
    }

    //  Keep |body| as the file |sha256|, which some board must have named
    //  and had taken, its bytes matching the hash and the size named
    put(sha256: string, body: Buffer): void {
        sha256 = sha256.toLowerCase();
        const named = this.takenAnywhere(sha256);
        if (!named) {
            throw new Error(`${sha256.slice(0, 12)}: no board here names it`);
        }
        if (body.length !== named.size) {
            throw new Error(`${sha256.slice(0, 12)}: ${body.length} bytes, not the ${named.size} its board named`);
        }
        const actual = createHash('sha256').update(body).digest('hex');
        if (actual !== sha256) {
            throw new Error(`${sha256.slice(0, 12)}: its bytes have another hash (${actual.slice(0, 12)})`);
        }
        const path = this.filePath(sha256);
        writeFileSync(`${path}.tmp`, body);
        renameSync(`${path}.tmp`, path);
        this.index.kept[sha256] = { kind: named.kind, size: named.size, keptAt: this.now() };
        this.save();
    }

    //  Whether the file is kept
    has(sha256: string): boolean {
        return !!this.index.kept[sha256.toLowerCase()];
    }

    //  The bytes of a file kept, or null
    read(sha256: string): Buffer | null {
        const path = this.path(sha256);
        if (!path) {
            return null;
        }
        try {
            return readFileSync(path);
        } catch {
            return null;
        }
    }

    //  The path of a file kept, or null
    path(sha256: string): string | null {
        return this.has(sha256) ? this.filePath(sha256.toLowerCase()) : null;
    }

    //  The bytes of every file kept, each once
    totalKept(): number {
        return Object.values(this.index.kept).reduce((sum, f) => sum + f.size, 0);
    }

    //  Forget boards no longer registered, and those not seen for keepDays;
    //  their files go unless another board names them. Returns who went.
    sweep(registered: Iterable<string>): string[] {
        const still = new Set(registered);
        const cutoff = this.now() - this.settings().keepDays * DayMs;
        const gone = Object.entries(this.index.boards)
            .filter(([name, entry]) => !still.has(name) || entry.seenAt < cutoff)
            .map(([name]) => name);
        for (const name of gone) {
            delete this.index.boards[name];
        }
        if (gone.length) {
            this.dropUnnamed();
            this.save();
        }
        return gone;
    }

    private takenAnywhere(sha256: string): NamedFile | null {
        for (const entry of Object.values(this.index.boards)) {
            const found = entry.taken.find(f => f.sha256 === sha256);
            if (found) {
                return found;
            }
        }
        return null;
    }

    //  Delete each file kept that no board has taken
    private dropUnnamed(): void {
        const named = new Set(Object.values(this.index.boards).flatMap(e => e.taken.map(f => f.sha256)));
        for (const sha256 of Object.keys(this.index.kept)) {
            if (!named.has(sha256)) {
                delete this.index.kept[sha256];
                rmSync(this.filePath(sha256), { force: true });
            }
        }
    }
}

//  A file a record names that the hub hasn't fetched from its board yet,
//  and the record gives no blob for: not a failure, since the board's
//  manifest has it fetched soon, and the board's records are read again
//  once it's kept (board_manifests.ts, onKept)
export class NotKeptYet extends Error {}

//  A file a record names, only from the hub's store, where it's kept once
//  its board serves it (board_manifests.ts): for the readers of models,
//  whose files never come from an account's blobs (an account holds small
//  records only, the owner's, 2026-12-07). Not kept yet: NotKeptYet, and
//  the record is read again once it is
export function keptFile(files: BoardFiles | null | undefined, file: { sha256: string }, maxBytes: number): Buffer {
    const kept = files?.read(file.sha256);
    if (!kept) {
        throw new NotKeptYet(`its file ${file.sha256.slice(0, 12)} isn't here yet: the hub takes it once its board serves it`);
    }
    if (kept.length > maxBytes) {
        throw new Error(`its file is ${kept.length} bytes, more than the ${maxBytes} this hub takes`);
    }
    return kept;
}

//  A file a record names, from the hub's store when it's kept there, else
//  its blob from the board's account: for the readers of models, art and
//  programs, so a board's files come from the board once it serves them
export async function fileOrBlob(
    files: BoardFiles | null | undefined,
    at: AtClient,
    did: string,
    file: { sha256: string; cid?: string | null },
    maxBytes: number
): Promise<Buffer> {
    const kept = files?.read(file.sha256);
    if (kept && kept.length <= maxBytes) {
        return kept;
    }
    if (!file.cid) {
        throw new NotKeptYet(`its file ${file.sha256.slice(0, 12)} isn't here yet, and has no blob`);
    }
    return at.getBlob(did, file.cid, maxBytes);
}
