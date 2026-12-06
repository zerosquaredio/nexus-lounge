//  Portraits BBSes offer for their members (assets spec §5, hub plan H22,
//  build_members_assets.md): a BBS names, beside each member in its presence
//  report, a file the member may be drawn with on the map, and when
//  (`available`). The hub fetches each file through the BBS's tunnel from
//  /assets/<sha256>, as it does a splash screen, checks it (ANSI art baked
//  as board art is, menu codes blanked; a PNG checked as Bluesky pictures
//  are), and serves its own copy at /pictures/<sha256>.
//
//  A claim holds until a report leaves it out, or the BBS leaves the hub,
//  is suspended, or may no longer offer art here; a BBS that is only down
//  ends nothing. What no claim names any more is deleted at the next
//  refresh (within a minute or two).
//
//  Who is drawn with it (decisions 6 and 7): someone shown on the BBS's
//  word ("ana via coolbbs", "alice@coolbbs") is drawn with what that BBS
//  claims for them; someone shown as their own account only once they
//  choose that BBS's portrait on /me.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Granted } from './access.ts';
import { MaxAnsiBytes } from './ansi.ts';
import { readPsf, type Font } from './ansi_image.ts';
import { bakeOne } from './bake.ts';
import { fetchThroughTunnel, fontPath } from './board_art.ts';
import type { HubConfig } from './config.ts';
import { pictureSize } from './pictures.ts';
import { memberKey } from './presence.ts';
import type { Bbs } from './registry.ts';
import { isDid } from './rules.ts';

//  the slots the hub takes; others are passed over (decision 1)
export const PortraitSlot = 'portrait';
export const Availabilities = ['always', 'on-leaf', 'in-space'] as const;
export type Available = (typeof Availabilities)[number];
export const MaxPortraitPngBytes = 256 * 1024;
export const MaxPortraitSide = 512;
const MaxDescription = 200;
const MaxCredit = 80;
//  a file that failed waits this long before another try
const RetryMs = 60 * 60 * 1000;
const Sha256Re = /^[0-9a-f]{64}$/;
const PrintableRe = /^[^\p{C}]*$/u;

export interface Claim {
    //  as presence.ts keys members: "did:<did>" or "user:<name>"
    member: string;
    did: string | null;
    slot: string;
    available: Available;
    sha256: string;
    form: 'ansi' | 'image';
    size: number;
    mediaType: string;
    description: string;
    author: string | null;
    group: string | null;
}

export interface ClaimRefusal {
    //  the member as the report named them (their DID or user name), or
    //  "*" for every claim in the report
    member: string;
    why: string;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && 'object' === typeof v && !Array.isArray(v) ? (v as Json) : null);
const text = (v: unknown, max: number): string | null =>
    'string' === typeof v && v.trim() && PrintableRe.test(v) ? v.trim().slice(0, max) : null;

//  The claims in a report, checked one by one: a claim that's wrong is
//  refused alone, and the members are taken as before (decision 4)
export function claimsOf(body: unknown): { claims: Claim[]; refused: ClaimRefusal[] } {
    const claims: Claim[] = [];
    const refused: ClaimRefusal[] = [];
    const members = obj(body)?.members;
    if (!Array.isArray(members)) {
        return { claims, refused };
    }
    for (const m of members) {
        const v = obj(m);
        if (!v || undefined === v.assets) {
            continue;
        }
        const did = 'string' === typeof v.did && isDid(v.did) ? v.did : null;
        const user = 'string' === typeof v.user && v.user.trim() ? v.user.trim() : null;
        if (!did && !user) {
            continue;
        }
        const who = did ?? (user as string);
        const refuse = (why: string) => refused.push({ member: who, why });
        if (!Array.isArray(v.assets)) {
            refuse('"assets" is a list.');
            continue;
        }
        const slots = new Set<string>();
        for (const a of v.assets) {
            const asset = obj(a);
            if (!asset || 'string' !== typeof asset.slot) {
                refuse('Each asset has a "slot".');
                continue;
            }
            if (PortraitSlot !== asset.slot) {
                //  a slot this hub doesn't take yet (an avatar): passed over
                continue;
            }
            if (slots.has(asset.slot)) {
                refuse(`Only one ${asset.slot} for each member.`);
                continue;
            }
            slots.add(asset.slot);
            const available = asset.available ?? 'always';
            if (!Availabilities.includes(available as Available)) {
                refuse(`"available" is one of ${Availabilities.join(', ')}.`);
                continue;
            }
            const version = obj(Array.isArray(asset.versions) ? asset.versions[0] : null);
            const sha256 = version?.sha256;
            const size = version?.size;
            if (!version || 'string' !== typeof sha256 || !Sha256Re.test(sha256) || !Number.isInteger(size) || (size as number) < 1) {
                refuse('A portrait has a version with its "sha256" and "size".');
                continue;
            }
            let form: Claim['form'];
            let mediaType: string;
            if ('ansi' === version.form) {
                form = 'ansi';
                mediaType = 'text/x-ansi';
                if ((size as number) > MaxAnsiBytes) {
                    refuse(`ANSI art is at most ${MaxAnsiBytes / 1024} KB.`);
                    continue;
                }
            } else if (('image' === version.form || 'icon' === version.form) && 'image/png' === version.mediaType) {
                form = 'image';
                mediaType = 'image/png';
                if ((size as number) > MaxPortraitPngBytes) {
                    refuse(`A PNG portrait is at most ${MaxPortraitPngBytes / 1024} KB.`);
                    continue;
                }
            } else {
                refuse('A portrait is ANSI art, or a PNG.');
                continue;
            }
            const credit = obj(asset.credit);
            claims.push({
                member: memberKey(did ?? undefined, did ? undefined : (user as string)),
                did,
                slot: asset.slot,
                available: available as Available,
                sha256,
                form,
                size: size as number,
                mediaType,
                description: text(obj(asset.description)?.short, MaxDescription) ?? '',
                author: text(credit?.author, MaxCredit),
                group: text(credit?.group, MaxCredit),
            });
        }
    }
    return { claims, refused };
}

//  A portrait as the map draws it
export interface PortraitInfo {
    url: string;
    width: number;
    height: number;
    //  "portrait from coolbbs, by ana of acid"
    credit: string;
    description: string;
}

//  A claim, with whether the hub has its file
export interface ClaimShown extends Claim {
    bbs: string;
    claimedAt: string;
    portrait: PortraitInfo | null;
}

interface Kept {
    //  the file the hub serves: the baked picture, or the PNG itself
    served: string;
    width: number;
    height: number;
    //  credit from the art's own SAUCE, if it names anyone
    author: string | null;
    group: string | null;
    takenAt: number;
}

interface ClaimRow {
    bbs: string;
    member: string;
    did: string | null;
    slot: string;
    available: string;
    sha256: string;
    form: string;
    size: number;
    media_type: string;
    description: string;
    author: string | null;
    grp: string | null;
    claimed_at: string;
}

function claimOf(row: ClaimRow): ClaimShown & { bbs: string } {
    return {
        bbs: row.bbs,
        member: row.member,
        did: row.did,
        slot: row.slot,
        available: row.available as Available,
        sha256: row.sha256,
        form: row.form as Claim['form'],
        size: row.size,
        mediaType: row.media_type,
        description: row.description,
        author: row.author,
        group: row.grp,
        claimedAt: row.claimed_at,
        portrait: null,
    };
}

export interface MemberAssetsDeps {
    config: HubConfig;
    db: DatabaseSync;
    //  the BBSes registered here
    list: () => Bbs[];
    log?: (line: string) => void;
    //  for tests: fetch a BBS's file through its tunnel
    fetch?: (bbs: Bbs, sha256: string, maxBytes: number) => Promise<Buffer>;
    //  a file blocked on this hub (asset_blocks.ts); an account the hub
    //  refuses art from (hubctl asset refuse)
    blocked?: (sha256: string) => boolean;
    refused?: (did: string) => boolean;
    //  boards granted art on request (access.ts), beside assets.boardArt
    access?: Granted;
    now?: () => number;
}

export class MemberAssets {
    deps: MemberAssetsDeps;
    dir: string;
    log: (line: string) => void;
    now: () => number;
    //  by the file a claim names
    kept = new Map<string, Kept>();
    failed = new Map<string, { at: number; why: string }>();
    //  told when a portrait arrives or goes, so the live model can say so
    onChange: () => void = () => {};
    private busy = false;
    private font: Font | null = null;
    //  BBSes already told, in the log, that their claims are ignored
    private toldOff = new Set<string>();

    constructor(deps: MemberAssetsDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        mkdirSync(join(dir, 'files'), { recursive: true });
        try {
            const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as Record<string, Kept>;
            for (const [raw, k] of Object.entries(index)) {
                if (existsSync(join(dir, 'files', k.served))) {
                    this.kept.set(raw, k);
                }
            }
        } catch {
            //  none yet
        }
    }

    get enabled(): boolean {
        return this.deps.config.assets.members.enabled;
    }

    //  Whether the hub takes members' art from a BBS: the same BBSes as its
    //  own art (decision 9)
    allowed(bbs: Bbs): boolean {
        return (
            this.enabled &&
            'active' === bbs.state &&
            (this.deps.config.assets.boardArt.includes(bbs.name) || !!this.deps.access?.has(bbs.name, 'art')) &&
            !(bbs.bbsDid && (this.deps.refused?.(bbs.bbsDid) ?? false))
        );
    }

    //  A BBS's report: its claims replace what it claimed before. What's
    //  refused is said in the answer
    record(bbs: Bbs, claims: Claim[], refused: ClaimRefusal[] = []): ClaimRefusal[] {
        const out = [...refused];
        if (!this.allowed(bbs)) {
            this.drop(bbs.name);
            if (claims.length) {
                if (!this.toldOff.has(bbs.name)) {
                    this.toldOff.add(bbs.name);
                    this.log(`member assets: ${bbs.name} offers portraits, but this hub doesn't take members' art from it`);
                }
                return [{ member: '*', why: "This hub doesn't take members' portraits from this system." }];
            }
            return out;
        }
        this.toldOff.delete(bbs.name);
        const limits = this.deps.config.assets.members;
        const files = new Map<string, number>();
        const taken: Claim[] = [];
        for (const c of claims) {
            const who = c.did ?? c.member.slice(5);
            if (this.deps.blocked?.(c.sha256)) {
                out.push({ member: who, why: 'That file is blocked on this hub.' });
                continue;
            }
            if (c.did && this.deps.refused?.(c.did)) {
                out.push({ member: who, why: "This hub doesn't take art for that account." });
                continue;
            }
            if (!files.has(c.sha256)) {
                const bytes = [...files.values()].reduce((a, b) => a + b, 0);
                if (files.size + 1 > limits.maxFiles || bytes + c.size > limits.maxBytes) {
                    out.push({ member: who, why: "Over this system's limit for members' files on this hub." });
                    continue;
                }
                files.set(c.sha256, c.size);
            }
            taken.push(c);
        }
        const at = new Date(this.now()).toISOString();
        const before = new Map(
            (this.deps.db.prepare('SELECT member, slot, sha256, available, claimed_at FROM member_claim WHERE bbs = ?').all(
                bbs.name
            ) as unknown as { member: string; slot: string; sha256: string; available: string; claimed_at: string }[]).map(r => [
                `${r.member}\n${r.slot}`,
                r,
            ])
        );
        const insert = this.deps.db.prepare(
            `INSERT INTO member_claim (bbs, member, did, slot, available, sha256, form, size, media_type, description, author, grp, claimed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        let changed = before.size !== taken.length;
        this.deps.db.exec('BEGIN');
        try {
            this.deps.db.prepare('DELETE FROM member_claim WHERE bbs = ?').run(bbs.name);
            for (const c of taken) {
                const was = before.get(`${c.member}\n${c.slot}`);
                const same = was && was.sha256 === c.sha256;
                changed ||= !same || was.available !== c.available;
                insert.run(
                    bbs.name,
                    c.member,
                    c.did,
                    c.slot,
                    c.available,
                    c.sha256,
                    c.form,
                    c.size,
                    c.mediaType,
                    c.description,
                    c.author,
                    c.group,
                    same ? was.claimed_at : at
                );
            }
            this.deps.db.exec('COMMIT');
        } catch (e) {
            this.deps.db.exec('ROLLBACK');
            throw e;
        }
        if (changed) {
            this.onChange();
        }
        return out;
    }

    //  Every claim of a BBS's ended
    drop(bbs: string): void {
        const gone = this.deps.db.prepare('DELETE FROM member_claim WHERE bbs = ?').run(bbs);
        if (gone.changes) {
            this.onChange();
        }
    }

    private claims(where = '', ...args: string[]): (ClaimShown & { bbs: string })[] {
        return (
            this.deps.db.prepare(`SELECT * FROM member_claim ${where} ORDER BY bbs, member`).all(...args) as unknown as ClaimRow[]
        ).map(claimOf);
    }

    //  Fetch what's claimed and not yet kept; end the claims of BBSes no
    //  longer taken from; delete what nothing claims
    async refresh(): Promise<void> {
        if (this.busy) {
            return;
        }
        this.busy = true;
        try {
            const boards = new Map(this.deps.list().map(b => [b.name, b]));
            for (const name of new Set(this.claims().map(c => c.bbs))) {
                const bbs = boards.get(name);
                if (!bbs || !this.allowed(bbs)) {
                    this.drop(name);
                }
            }
            for (const c of this.claims()) {
                const bbs = boards.get(c.bbs);
                if (!bbs?.connected || this.kept.has(c.sha256) || this.deps.blocked?.(c.sha256)) {
                    continue;
                }
                const failed = this.failed.get(c.sha256);
                if (failed && this.now() - failed.at < RetryMs) {
                    continue;
                }
                try {
                    await this.take(bbs, c);
                    this.onChange();
                } catch (e) {
                    const why = (e as Error).message;
                    this.failed.set(c.sha256, { at: this.now(), why });
                    this.log(`member assets: ${c.bbs}'s portrait ${c.sha256.slice(0, 12)} not taken: ${why}`);
                }
            }
            this.prune();
        } finally {
            this.busy = false;
        }
    }

    async take(bbs: Bbs, c: Claim): Promise<void> {
        const max = 'ansi' === c.form ? MaxAnsiBytes : MaxPortraitPngBytes;
        const body = await (this.deps.fetch ?? fetchThroughTunnel(this.deps.config, max))(bbs, c.sha256, max);
        if (createHash('sha256').update(body).digest('hex') !== c.sha256 || body.length !== c.size) {
            throw new Error("the file isn't the one its claim names");
        }
        let kept: Kept;
        if ('ansi' === c.form) {
            this.font ??= readPsf(fontPath(this.deps.config));
            const { files, item } = bakeOne(`${c.description || 'portrait'}.ans`, body, {
                font: '',
                mci: true,
                licence: { id: 'custom', text: 'Shown on this hub for the member it was offered for' },
                rating: 'general',
                themes: [],
                author: '',
                group: '',
                note: '',
            }, this.font);
            //  the half-size picture, as emblems are drawn
            const thumb = item.record.versions.filter(v => 'image' === v.form)[1];
            const bytes = thumb ? files.get(thumb.file.sha256) : null;
            if (!thumb || !bytes) {
                throw new Error("its art couldn't be drawn");
            }
            writeFileSync(join(this.dir, 'files', thumb.file.sha256), bytes);
            kept = {
                served: thumb.file.sha256,
                width: thumb.size?.width ?? 0,
                height: thumb.size?.height ?? 0,
                author: item.record.credit.author ?? null,
                group: item.record.credit.group ?? null,
                takenAt: this.now(),
            };
        } else {
            const size = pictureSize(body);
            if (!size || 'png' !== size.type) {
                throw new Error('not a PNG');
            }
            if (!size.width || !size.height || size.width > MaxPortraitSide || size.height > MaxPortraitSide) {
                throw new Error(`${size.width} by ${size.height}, larger than ${MaxPortraitSide} by ${MaxPortraitSide}`);
            }
            writeFileSync(join(this.dir, 'files', c.sha256), body);
            kept = { served: c.sha256, width: size.width, height: size.height, author: null, group: null, takenAt: this.now() };
        }
        this.kept.set(c.sha256, kept);
        this.failed.delete(c.sha256);
        this.save();
        this.log(`member assets: took ${bbs.name}'s portrait ${c.sha256.slice(0, 12)}`);
    }

    //  What no claim names any more, deleted
    prune(): void {
        const named = new Set(this.claims().map(c => c.sha256));
        let changed = false;
        for (const [raw, k] of this.kept) {
            if (!named.has(raw)) {
                this.kept.delete(raw);
                if (![...this.kept.values()].some(o => o.served === k.served)) {
                    rmSync(join(this.dir, 'files', k.served), { force: true });
                }
                changed = true;
            }
        }
        for (const raw of this.failed.keys()) {
            if (!named.has(raw)) {
                this.failed.delete(raw);
            }
        }
        if (changed) {
            this.save();
        }
    }

    //  The portrait a claim names, if the hub has it and may show it
    private portraitOf(c: Claim & { bbs: string }): PortraitInfo | null {
        const k = this.kept.get(c.sha256);
        if (!k || this.deps.blocked?.(c.sha256) || this.deps.blocked?.(k.served) || (c.did && this.deps.refused?.(c.did))) {
            return null;
        }
        const author = k.author ?? c.author;
        const group = k.group ?? c.group;
        const by = [author, group && `of ${group}`].filter(Boolean).join(' ');
        return {
            url: `/pictures/${k.served}`,
            width: k.width,
            height: k.height,
            credit: `portrait from ${c.bbs}${by ? `, by ${by}` : ''}`,
            description: c.description,
        };
    }

    //  What a BBS claims for one of its members (by presence.ts's key), as
    //  the map draws it; online: whether the BBS says they're on now, for
    //  "on-leaf"
    portrait(bbs: string, member: string, online: boolean): PortraitInfo | null {
        const c = this.claims('WHERE bbs = ? AND member = ? AND slot = ?', bbs, member, PortraitSlot)[0];
        if (!c || !this.allowedName(bbs) || ('on-leaf' === c.available && !online)) {
            return null;
        }
        return this.portraitOf(c);
    }

    //  The portraits BBSes claim for someone's account, for /me
    forDid(did: string): ClaimShown[] {
        return this.claims('WHERE did = ? AND slot = ?', did, PortraitSlot)
            .filter(c => this.allowedName(c.bbs))
            .map(c => ({ ...c, portrait: this.portraitOf(c) }));
    }

    private allowedName(name: string): boolean {
        const bbs = this.deps.list().find(b => b.name === name);
        return !!bbs && this.allowed(bbs);
    }

    //  A file the hub serves, by its name there
    file(sha256: string): { body: Buffer; type: string } | null {
        if (!Sha256Re.test(sha256) || this.deps.blocked?.(sha256)) {
            return null;
        }
        const kept = [...this.kept].find(([, k]) => k.served === sha256);
        if (!kept || this.deps.blocked?.(kept[0])) {
            return null;
        }
        try {
            return { body: readFileSync(join(this.dir, 'files', sha256)), type: 'image/png' };
        } catch {
            return null;
        }
    }

    private save(): void {
        const path = join(this.dir, 'index.json');
        writeFileSync(`${path}.new`, JSON.stringify(Object.fromEntries(this.kept)) + '\n');
        renameSync(`${path}.new`, path);
    }
}

//  For the admin's list (hubctl assets): each BBS's claims, how many of
//  their files the hub has, and those it couldn't take. Reads the database
//  and the index, so it works from the command line
export function memberAssetsSummary(
    db: DatabaseSync,
    dir: string
): { bbs: string; claims: number; files: number; kept: number; bytes: number }[] {
    let kept: Record<string, Kept> = {};
    try {
        kept = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as Record<string, Kept>;
    } catch {
        //  none
    }
    const rows = db.prepare('SELECT bbs, sha256, size FROM member_claim ORDER BY bbs').all() as unknown as {
        bbs: string;
        sha256: string;
        size: number;
    }[];
    const by = new Map<string, { claims: number; files: Map<string, number> }>();
    for (const r of rows) {
        const b = by.get(r.bbs) ?? { claims: 0, files: new Map<string, number>() };
        b.claims += 1;
        b.files.set(r.sha256, r.size);
        by.set(r.bbs, b);
    }
    return [...by].map(([bbs, b]) => ({
        bbs,
        claims: b.claims,
        files: b.files.size,
        kept: [...b.files.keys()].filter(sha => sha in kept).length,
        bytes: [...b.files.values()].reduce((x, y) => x + y, 0),
    }));
}
