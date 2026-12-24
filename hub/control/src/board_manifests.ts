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
import { TunnelAnswer } from './tunnel_fetch.ts';
import { fetchThroughTunnel } from './board_art.ts';
import type { BoardFiles, FileKind, NamedFile } from './board_files.ts';
import type { HubConfig } from './config.ts';
import { BoardFollower, RetrySoonMs } from './follower.ts';
import { obj, plain } from './input.ts';
import { recordNames } from './nsids.ts';
import type { Bbs } from './registry.ts';
import { slotInfo, slotOfFor, SlotFileKinds, type SlotKind } from './looks.ts';
import { budgetForLevel, checkGlb } from './gltf.ts';
import { classOfSlot, defaultLevel, levelOfFile, LevelNames, levelsFor, modelBytes, overBudget, ruledOut, rulesFor, type Level, type Made } from './levels.ts';
import { pictureSize } from './pictures.ts';
import { creditOf } from './board_places.ts';
import type { FileCredit } from './looks.ts';
import { checkVoiceFile, VoiceFileBytes, voiceFileTitle, type VoiceFileOffer } from './voice_files.ts';

//  A look file a manifest names (build_asset_levels.md step 1): a slot's or
//  a record's, at the level it says (or its kind's), and how it was made.
//  level null: one this hub doesn't know, kept but not drawn
export interface LookFile {
    sha256: string;
    kind: string;
    for: string;
    slot: string | null;
    level: Level | null;
    made: Made;
    //  whether the manifest said its level
    said: boolean;
    //  who made it, and its licence, as the manifest says (a slot's look)
    credit?: FileCredit;
}

//  A slot's file, the one drawn now (its kind's level, else the first),
//  and every level's (step 1: kept, not drawn differently yet)
export interface SlotFile {
    sha256: string;
    kind: SlotKind;
    level: Level;
    made: Made;
    levels: Partial<Record<Level, { sha256: string; made: Made }>>;
    //  its picture for the map (a `map`-level picture beside a model:
    //  build_asset_levels step 5), drawn there in place of a shape
    icon?: { sha256: string; made: Made };
    //  who made it, and its licence (a credit not one left out)
    credit?: FileCredit;
}

//  How a look file measures against its level's budget (step 2)
export interface Measure {
    board: string;
    file: LookFile;
    //  in words: "4,200 triangles, textures up to 1,024 pixels"
    measured: string;
    //  what's over the budget, in words; none: within it
    over: string[];
    //  why this hub's rules refuse the look this file is drawn for (decision
    //  7, step 4); none: it's taken
    refused?: string;
}

//  The look files a manifest names: what has a level (models, pictures,
//  ANSI), for a slot or a record
export function manifestLooks(value: unknown): LookFile[] {
    const files = obj(value)?.files;
    if (!Array.isArray(files)) {
        return [];
    }
    const out: LookFile[] = [];
    for (const f of files.slice(0, 10_000)) {
        const e = obj(f);
        if (!e || 'string' !== typeof e.sha256 || !/^[0-9a-fA-F]{64}$/.test(e.sha256) || 'string' !== typeof e.kind || !levelsFor(e.kind).length) {
            continue;
        }
        const slot = slotOfFor(e.for);
        const { level, made, said } = levelOfFile(e, e.kind, slot);
        const credit = creditOf(e.credit) ?? undefined;
        out.push({ sha256: e.sha256.toLowerCase(), kind: e.kind, for: 'string' === typeof e.for ? e.for : '', slot, level, made, said, ...(credit ? { credit } : {}) });
    }
    return out;
}

//  A board's gallery as its manifest names it (H47, leaf 1.2): its
//  gallery files and its models, each by its path from the gallery's own
//  folder (the first gallery file named its top); null without one
export interface ManifestGallery {
    top: string;
    files: { path: string; sha256: string }[];
    //  a model's path to its hash as the board published it (its record's key)
    models: Map<string, string>;
}

//  a path from a gallery's folder, as a board names one: forward slashes,
//  never above that folder, no more than 300 characters
const GalleryPath = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\\\u0000-\u001f]{1,300}$/;

export function manifestGallery(value: unknown): ManifestGallery | null {
    const files = obj(value)?.files;
    if (!Array.isArray(files)) {
        return null;
    }
    const galleries: { path: string; sha256: string }[] = [];
    const models = new Map<string, string>();
    for (const f of files.slice(0, 10_000)) {
        const e = obj(f);
        if (!e || 'string' !== typeof e.sha256 || !/^[0-9a-fA-F]{64}$/.test(e.sha256) || 'string' !== typeof e.path || !GalleryPath.test(e.path)) {
            continue;
        }
        if ('gallery' === e.kind && galleries.length < 64) {
            galleries.push({ path: e.path, sha256: e.sha256.toLowerCase() });
        } else if ('model' === e.kind) {
            models.set(e.path, e.sha256.toLowerCase());
        }
    }
    return galleries.length ? { top: galleries[0]!.path, files: galleries, models } : null;
}

//  The voices a manifest offers its members (leaf 1.3, build_voice.md §2e
//  decision 4.4): each a Kokoro voice file, kind voice, with its name (the
//  file's own where it gives none) and credit; at most 50
export function manifestVoices(value: unknown): { sha256: string; title: string; credit?: FileCredit }[] {
    const files = obj(value)?.files;
    if (!Array.isArray(files)) {
        return [];
    }
    const out: { sha256: string; title: string; credit?: FileCredit }[] = [];
    for (const f of files.slice(0, 10_000)) {
        const e = obj(f);
        if (!e || 'voice' !== e.kind || 'string' !== typeof e.sha256 || !/^[0-9a-fA-F]{64}$/.test(e.sha256) || e.size !== VoiceFileBytes || out.length >= 50) {
            continue;
        }
        const named = 'string' === typeof e.title ? plain(e.title, { spaces: true }).slice(0, 40) : '';
        const title = named || voiceFileTitle('string' === typeof e.path ? e.path : 'A voice');
        const credit = creditOf(e.credit) ?? undefined;
        out.push({ sha256: e.sha256.toLowerCase(), title, ...(credit ? { credit } : {}) });
    }
    return out;
}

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
//  each slot's files of the kind it takes, one a level (the first for
//  each); the one drawn is at its kind's level, else the first given
//  (build_asset_levels.md step 1: nothing is drawn differently yet)
export function manifestSlots(value: unknown): Record<string, SlotFile> {
    const out: Record<string, SlotFile> = {};
    const icons: LookFile[] = [];
    for (const f of manifestLooks(value)) {
        if (!f.slot || !f.level) {
            continue;
        }
        const kind = slotInfo(f.slot)!.kind;
        if (SlotFileKinds[kind] !== f.kind) {
            //  a model's slot may have a picture for the map beside it
            if ('model' === kind && 'picture' === f.kind && 'map' === f.level) {
                icons.push(f);
            }
            continue;
        }
        const had = out[f.slot];
        if (!had) {
            out[f.slot] = { sha256: f.sha256, kind, level: f.level, made: f.made, levels: { [f.level]: { sha256: f.sha256, made: f.made } }, ...(f.credit ? { credit: f.credit } : {}) };
            continue;
        }
        had.credit ??= f.credit;
        if (!had.credit) {
            delete had.credit;
        }
        had.levels[f.level] ??= { sha256: f.sha256, made: f.made };
        //  the kind's own level drawn, where a later file is at it
        const usual = defaultLevel(f.kind, f.slot);
        if (had.level !== usual && f.level === usual) {
            Object.assign(had, { sha256: f.sha256, level: f.level, made: f.made });
        }
    }
    //  the first picture for the map each slot gives, where it has a model
    //  (an icon alone, with no model, waits for the map to draw slots of
    //  its own: not yet)
    for (const f of icons) {
        const had = out[f.slot!];
        if (had && !had.icon) {
            had.icon = { sha256: f.sha256, made: f.made };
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
    //  took; and its look files, each at its level
    private slots = new Map<string, Record<string, SlotFile>>();
    private looks = new Map<string, LookFile[]>();
    private galleries = new Map<string, ManifestGallery>();
    private voiceOffers = new Map<string, { sha256: string; title: string; credit?: FileCredit }[]>();
    //  measures by file and level, as the file's bytes don't change
    private measured = new Map<string, { measured: string; over: string[] }>();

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
    slotFiles(board: string): Record<string, SlotFile> {
        return this.slots.get(board) ?? {};
    }

    //  |board|'s look files, each at its level (step 1)
    //  A board's gallery (H47): its top file's path, its gallery files as
    //  the hub keeps them (those not fetched yet left out), and its models'
    //  paths to their published hashes; null where it names none
    gallery(board: string): { top: string; files: Map<string, Buffer>; models: Map<string, string> } | null {
        const g = this.galleries.get(board);
        if (!g) {
            return null;
        }
        const files = new Map<string, Buffer>();
        for (const f of g.files) {
            const body = this.files.read(f.sha256);
            if (body) {
                files.set(f.path, body);
            }
        }
        return files.has(g.top) ? { top: g.top, files, models: g.models } : null;
    }

    //  The voices |board| offers its members, those kept and checked
    voices(board: string): VoiceFileOffer[] {
        return (this.voiceOffers.get(board) ?? []).flatMap(v => {
            const body = this.files.read(v.sha256);
            return body && !checkVoiceFile(body) ? [{ ...v, source: 'board' as const, origin: board }] : [];
        });
    }

    //  A board voice's bytes, kept, wherever it's offered
    voiceBytes(sha256: string): Buffer | null {
        const body = this.files.read(sha256);
        return body && !checkVoiceFile(body) ? body : null;
    }

    lookFiles(board: string): LookFile[] {
        return this.looks.get(board) ?? [];
    }

    //  How each of |board|'s look files kept so far measures against its
    //  level's budget (step 2): reported, not refused
    measures(board: string): Measure[] {
        const out: Measure[] = [];
        const budgets = this.deps.config.assets.levels.budgets;
        const maxBytes = this.deps.config.assets.boardFiles.maxBytes;
        for (const file of this.lookFiles(board)) {
            if (!file.level || ('model' !== file.kind && 'picture' !== file.kind)) {
                continue;
            }
            const key = `${file.sha256}/${file.level}/${file.slot ?? ''}`;
            let m = this.measured.get(key);
            if (!m) {
                const body = this.files.read(file.sha256);
                if (!body) {
                    continue;
                }
                const n = (v: number) => v.toLocaleString('en-US');
                if ('model' === file.kind) {
                    try {
                        const f = checkGlb(body, budgetForLevel(file.level, Math.min(maxBytes.model, modelBytes(budgets, file.level)))).measured;
                        m = {
                            measured: `${n(f.triangles)} triangles${f.maxTextureSide ? `, textures up to ${n(f.maxTextureSide)} pixels` : ''}`,
                            over: overBudget(budgets, file.level, classOfSlot(file.slot), { triangles: f.triangles, textureSide: f.maxTextureSide }),
                        };
                    } catch (e) {
                        m = { measured: 'not a model this hub can draw', over: [`it isn't drawn at ${LevelNames[file.level]}: ${(e as Error).message}`] };
                    }
                } else {
                    const size = pictureSize(body);
                    m = size
                        ? { measured: `${n(size.width)} by ${n(size.height)} pixels`, over: overBudget(budgets, file.level, classOfSlot(file.slot), size) }
                        : { measured: 'not a PNG or JPEG', over: ['it is not a picture this hub draws'] };
                }
                this.measured.set(key, m);
            }
            //  the file a slot draws: judged by this hub's rules as well
            const slot = file.slot ? this.slots.get(board)?.[file.slot] : undefined;
            const refused = slot && slot.sha256 === file.sha256 && slot.level === file.level ? ruledOut(rulesFor(this.deps.config.assets.levels.rules, file.slot), slot.kind, slot, m.over) : null;
            out.push({ board, file, ...m, ...(refused ? { refused } : {}) });
        }
        return out;
    }

    //  Why this hub's rules refuse |board|'s look for |slot|; null where
    //  they take it (or it has none)
    ruledOut(board: string, slot: string): string | null {
        const f = this.slots.get(board)?.[slot];
        if (!f) {
            return null;
        }
        const m = this.measures(board).find(x => x.file.slot === slot && x.file.sha256 === f.sha256 && x.file.level === f.level);
        return m ? (m.refused ?? null) : ruledOut(rulesFor(this.deps.config.assets.levels.rules, slot), f.kind, f, []);
    }

    //  Measures over budget the admin hasn't been told of (admin_notices.ts)
    unnoticedMeasures(): Measure[] {
        return [...this.looks.keys()].flatMap(board => this.measures(board).filter(m => (m.over.length || m.refused) && !this.files.measureTold(this.toldKey(m))));
    }

    markMeasuresNoticed(items: Measure[]): void {
        this.files.markMeasuresTold(items.map(m => this.toldKey(m)));
    }

    private toldKey(m: Measure): string {
        return `${m.board}/${m.file.sha256}/${m.file.level}/${m.over.join('; ')}${m.refused ? `/refused: ${m.refused}` : ''}`;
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
                this.looks.delete(g);
                this.voiceOffers.delete(g);
                this.galleries.delete(g);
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
                this.looks.delete(bbs.name);
                this.voiceOffers.delete(bbs.name);
                this.galleries.delete(bbs.name);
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
            //  each slot's files taken, by level; drawn: the usual one if it
            //  was taken, else the first taken
            const slots: [string, SlotFile][] = [];
            for (const [slot, v] of Object.entries(record ? manifestSlots(record.value) : {})) {
                const levels = Object.fromEntries(Object.entries(v.levels).filter(([, f]) => took.has(f!.sha256))) as SlotFile['levels'];
                const drawn = took.has(v.sha256) ? { sha256: v.sha256, level: v.level, made: v.made } : (Object.entries(levels).map(([level, f]) => ({ sha256: f!.sha256, level: level as Level, made: f!.made }))[0] ?? null);
                if (drawn) {
                    slots.push([slot, { ...v, ...drawn, levels }]);
                }
            }
            if (slots.length) {
                this.slots.set(bbs.name, Object.fromEntries(slots));
            } else {
                this.slots.delete(bbs.name);
            }
            //  its gallery (H47), where it names one: those of its files taken
            const gallery = record ? manifestGallery(record.value) : null;
            const keptGallery = gallery ? { ...gallery, files: gallery.files.filter(f => took.has(f.sha256)) } : null;
            if (keptGallery && keptGallery.files.some(f => f.path === keptGallery.top)) {
                this.galleries.set(bbs.name, keptGallery);
            } else {
                this.galleries.delete(bbs.name);
            }
            //  its voices (leaf 1.3), those taken
            const voices = (record ? manifestVoices(record.value) : []).filter(v => took.has(v.sha256));
            if (voices.length) {
                this.voiceOffers.set(bbs.name, voices);
            } else {
                this.voiceOffers.delete(bbs.name);
            }
            const looks = (record ? manifestLooks(record.value) : []).filter(f => took.has(f.sha256));
            if (looks.length) {
                this.looks.set(bbs.name, looks);
            } else {
                this.looks.delete(bbs.name);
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
        let notThere = false;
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
                //  a 404: not there yet (a board just started answers before
                //  it's listed its files again), so tried again soon
                const soon = e instanceof TunnelAnswer && 404 === e.status;
                notThere ||= soon;
                this.follow.fail(key, soon);
                this.log(`board files: ${bbs.name}'s ${f.kind} ${f.sha256.slice(0, 12)} not kept: ${(e as Error).message}${soon ? ' (tried again in a few minutes)' : ''}`);
            }
        }
        if (notThere) {
            const timer = setTimeout(() => {
                void this.refresh([bbs.name]).catch(e => this.log(`board files: ${(e as Error).message}`));
            }, RetrySoonMs + 5_000);
            timer.unref?.();
        }
        if (kept) {
            this.log(`board files: kept ${kept} of ${bbs.name}'s file(s)`);
            this.deps.onKept?.(bbs);
        }
    }
}
