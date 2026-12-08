//  Boards' manifests (build_board_manifest.md, step 4): each board's
//  nexus.cyberspace.leaf.manifest record, read from its account, names the
//  files of what the board needs the hub to set up. What fits the hub's
//  limits is taken into its store (board_files.ts), and fetched from the
//  board itself through its tunnel (leaf.getFile) while it's connected;
//  the readers of its models, art and programs then take their files from
//  the store before any blob (fileOrBlob()).
//
//  Read as the stream says a manifest changed and hourly, as the other
//  readers; what's wanted is fetched again each minute while the board is
//  connected, a file that failed left an hour. A board connected is seen,
//  so its files are kept keepDays from then (decision 6).

import type { AtClient } from './atproto.ts';
import { fetchThroughTunnel } from './board_art.ts';
import type { BoardFiles, FileKind, NamedFile } from './board_files.ts';
import type { HubConfig } from './config.ts';
import { BoardFollower } from './follower.ts';
import { obj } from './input.ts';
import { recordNames } from './nsids.ts';
import type { Bbs } from './registry.ts';
import { slotInfo, slotOfFor, SlotFileKinds, type SlotKind } from './looks.ts';

export interface BoardManifestsDeps {
    config: HubConfig;
    list: () => Bbs[];
    at?: AtClient | null;
    //  whether the board is linked to its account here
    linked: (bbs: Bbs) => boolean;
    //  an account whose files this hub refuses (blocked, or not active)
    refused?: (did: string) => boolean;
    //  a board's file by its hash, through its tunnel (tests replace it)
    fetch?: (bbs: Bbs, sha256: string, maxBytes: number) => Promise<Buffer>;
    //  files of |bbs| newly kept: its records read again
    onKept?: (bbs: Bbs) => void;
    log?: (line: string) => void;
    now?: () => number;
}

//  The files a manifest record names, as the store takes them; what isn't
//  a file at all is left out (the store refuses what it doesn't keep)
export function manifestFiles(value: unknown): NamedFile[] {
    const files = obj(value)?.files;
    if (!Array.isArray(files)) {
        return [];
    }
    const out: NamedFile[] = [];
    for (const f of files.slice(0, 10_000)) {
        const e = obj(f);
        if (!e || 'string' !== typeof e.sha256) {
            continue;
        }
        out.push({
            sha256: e.sha256.toLowerCase(),
            kind: String(e.kind) as FileKind,
            size: Number.isInteger(e.size) ? (e.size as number) : 0,
        });
    }
    return out;
}

//  The slots a manifest's files fill (build_board_manifest.md decision 12):
//  each slot once, by the first file for it of the kind the slot takes
export function manifestSlots(value: unknown): Record<string, { sha256: string; kind: SlotKind }> {
    const files = obj(value)?.files;
    const out: Record<string, { sha256: string; kind: SlotKind }> = {};
    if (!Array.isArray(files)) {
        return out;
    }
    for (const f of files.slice(0, 10_000)) {
        const e = obj(f);
        const slot = slotOfFor(e?.for);
        if (!e || !slot || out[slot] || 'string' !== typeof e.sha256 || !/^[0-9a-fA-F]{64}$/.test(e.sha256)) {
            continue;
        }
        const kind = slotInfo(slot)!.kind;
        if (SlotFileKinds[kind] === e.kind) {
            out[slot] = { sha256: e.sha256.toLowerCase(), kind };
        }
    }
    return out;
}

export class BoardManifests {
    deps: BoardManifestsDeps;
    files: BoardFiles;
    follow: BoardFollower;
    log: (line: string) => void;
    now: () => number;
    //  each board's slots, from its manifest as last read, of the files it
    //  took
    private slots = new Map<string, Record<string, { sha256: string; kind: SlotKind }>>();

    constructor(deps: BoardManifestsDeps, files: BoardFiles) {
        this.deps = deps;
        this.files = files;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        this.follow = new BoardFollower({ name: 'board files', list: () => deps.list(), now: () => this.now(), log: l => this.log(l) });
    }

    //  Whether the hub takes files from |bbs|
    private allowed(bbs: Bbs): boolean {
        return (
            'bbs' === bbs.kind &&
            'active' === bbs.state &&
            !!bbs.bbsDid &&
            !(this.deps.refused?.(bbs.bbsDid) ?? false)
        );
    }

    //  Read each board's manifest (or only those named), then fetch
    //  The slots |board|'s manifest fills with files the hub took
    slotFiles(board: string): Record<string, { sha256: string; kind: SlotKind }> {
        return this.slots.get(board) ?? {};
    }

    refresh(only?: string[]): Promise<void> {
        return this.follow.run(() => this.read(only));
    }

    //  A board's manifest changed (the stream says so): read it again soon
    changed(did: string): void {
        this.follow.later(did, names => this.refresh(names));
    }

    //  What's wanted, fetched from boards connected now; boards connected
    //  are seen, and boards gone forgotten
    take(): Promise<void> {
        return this.follow.run(async () => {
            const bbses = this.deps.list();
            const gone = this.files.sweep(bbses.filter(b => this.allowed(b)).map(b => b.name));
            for (const g of gone) {
                this.slots.delete(g);
            }
            if (gone.length) {
                this.log(`board files: let go of ${gone.join(', ')}'s files`);
            }
            this.follow.forgetOldFailures();
            for (const bbs of bbses.filter(b => this.allowed(b) && b.connected)) {
                this.files.seen(bbs.name);
                await this.fetchWanted(bbs);
            }
        });
    }

    private async read(only?: string[]): Promise<void> {
        const at = this.deps.at;
        const name = recordNames(this.deps.config.directory.nsidPrefix).manifest;
        for (const bbs of this.deps.list().filter(b => !only || only.includes(b.name))) {
            if (!this.allowed(bbs)) {
                this.slots.delete(bbs.name);
                continue;
            }
            //  not linked to its account just now: what it named stays,
            //  so a short gap costs nothing to fetch again
            if (!at || !this.deps.linked(bbs)) {
                continue;
            }
            this.follow.reading(bbs);
            let record: { cid: string; value: unknown } | null;
            try {
                record = await at.getRecord(bbs.bbsDid!, name, 'self');
            } catch (e) {
                this.log(`board files: couldn't read ${bbs.name}'s manifest: ${(e as Error).message}`);
                continue;
            }
            const { taken, refused } = this.files.name(bbs.name, record ? manifestFiles(record.value) : []);
            const took = new Set(taken.map(t => t.sha256));
            const slots = Object.entries(record ? manifestSlots(record.value) : {}).filter(([, v]) => took.has(v.sha256));
            if (slots.length) {
                this.slots.set(bbs.name, Object.fromEntries(slots));
            } else {
                this.slots.delete(bbs.name);
            }
            if (record) {
                this.log(
                    `board files: ${bbs.name}'s manifest names ${taken.length + refused.length} file(s), ${taken.length} taken${
                        refused.length ? `, ${refused.length} refused` : ''
                    }`
                );
            }
            if (bbs.connected) {
                await this.fetchWanted(bbs);
            }
        }
    }

    //  The files |bbs| named, taken and not kept yet, from the board
    private async fetchWanted(bbs: Bbs): Promise<void> {
        const fetch = this.deps.fetch ?? ((b: Bbs, sha256: string, max: number) => fetchThroughTunnel(this.deps.config, max)(b, sha256));
        const allowance = 2 * this.deps.config.assets.boardFiles.totalBytes;
        let kept = 0;
        for (const f of this.files.wanted(bbs.name)) {
            const key = `${bbs.name}/${f.sha256}`;
            if (this.follow.failedLately(key)) {
                continue;
            }
            try {
                this.follow.spend(bbs, f.size, allowance);
                const body = await fetch(bbs, f.sha256, f.size);
                this.files.put(f.sha256, body);
                kept += 1;
            } catch (e) {
                this.follow.fail(key);
                this.log(`board files: ${bbs.name}'s ${f.kind} ${f.sha256.slice(0, 12)} not kept: ${(e as Error).message}`);
            }
        }
        if (kept) {
            this.log(`board files: kept ${kept} of ${bbs.name}'s file(s)`);
            this.deps.onKept?.(bbs);
        }
    }
}
