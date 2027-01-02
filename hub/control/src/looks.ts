//  Looks (build_board_manifest.md, decisions 12 and 13): every look in the
//  world comes from a slot, from the one list below. The 3D view's built-in
//  shapes fill every slot underneath; the hub's own defaults (HubLooks,
//  here) go over them, swapped one by one by its admin with hubctl; a
//  board's manifest over those in its own rooms and for its door; a
//  person's own over all for them; and a record's own model over that.
//
//  The hub's defaults are its own files, outside any board's quota, kept in
//  a directory of their own beside the database: looks.json, written whole
//  by hubctl and read again by the hub when it changes, and files/<sha256>,
//  each checked for its slot when it was set (a model by the model checker,
//  whose cleaned copy is what's kept).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { keepWhole } from './kept_files.ts';
import { HubError } from './errors.ts';
import { budgetForLevel, type CheckedModel, checkGlb, type ModelFigures } from './gltf.ts';
import { boxOfModel, modelSize } from './model_bounds.ts';
import { type ModelParts, readParts } from './model_parts.ts';
import { LevelNames, classOfSlot, defaultLevel, isLevel, levelsFor, Mades, modelBytes, type Level, type LevelBudgets, type Made } from './levels.ts';
import type { HubCuts } from './hub_cuts.ts';
import type { KeptTexture, TextureCuts } from './texture_cuts.ts';
import type { NoTexture, Patch, TextureOrder } from './texture_cut.ts';
import { pictureSize, PictureTypes } from './pictures.ts';
import type { FileKind } from './config.ts';
import type { BoardFiles } from './board_files.ts';
import type { RoomOwn } from './board_places.ts';
import { mayPass } from './model_trips.ts';
import { termsForbid, type VrmTerms } from './vrm.ts';

export type SlotKind = 'model' | 'picture' | 'sound';

export interface SlotInfo {
    kind: SlotKind;
    about: string;
    //  a model is fitted into this box, in metres (width, height, depth),
    //  standing on the floor: it keeps its proportions and is no larger
    //  than the built-in shape it stands for
    box?: { w: number; h: number; d: number };
}

export const Slots = {
    room: {
        kind: 'model',
        about: "a room's shell, drawn at its middle at its own size in place of the built-in floor and walls",
    },
    floor: { kind: 'picture', about: 'a picture tiled over the floor, a metre a tile' },
    wall: { kind: 'picture', about: 'a picture tiled over the walls, a metre a tile' },
    door: { kind: 'model', about: 'a door on a wall', box: { w: 1.4, h: 2.3, d: 0.4 } },
    gate: {
        kind: 'model',
        about: 'a walk-through opening, fitted to its width and height',
        box: { w: 2, h: 2.5, d: 0.4 },
    },
    portal: { kind: 'model', about: "a way into a board's terminal", box: { w: 1.2, h: 3, d: 1.2 } },
    board: {
        kind: 'model',
        about: 'where a board stands in a hub place, its emblem on the front',
        box: { w: 2.4, h: 1.6, d: 0.4 },
    },
    person: { kind: 'model', about: 'someone in the world', box: { w: 0.8, h: 1.8, d: 0.8 } },
    mob: { kind: 'model', about: "a MUD's creature or character", box: { w: 1, h: 1.8, d: 1 } },
    object: {
        kind: 'model',
        about: "a board's live object, its screen above",
        box: { w: 0.6, h: 1.2, d: 0.6 },
    },
    sound: { kind: 'sound', about: 'a loop played in a room, quietly, when the viewer has sound on' },
    //  built things (build_looks_content.md decision 3): the hub's look for
    //  each kind, "thing:seat", "thing:tool:paint", over the built-in
    //  shapes; fitted to each thing's own size box
    thing: {
        kind: 'model',
        about: 'a thing builders made, of a kind (thing:seat, thing:light, thing:tool:paint…), fitted to its size',
        box: { w: 0.6, h: 0.8, d: 0.6 },
    },
} as const satisfies Record<string, SlotInfo>;

export type BaseSlot = keyof typeof Slots;
export const SlotNames = Object.keys(Slots) as BaseSlot[];

//  A slot's name: one of the list, or "object:<type>" for objects of one
//  type, which falls back to "object"
export const SlotRe = new RegExp(`^(?:${SlotNames.join('|')}|object:[a-z0-9][a-z0-9-]{0,31}|thing:[a-z]{1,16}(?::[a-z]{1,16})?)$`);

export function slotInfo(slot: string): SlotInfo | null {
    if (!SlotRe.test(slot)) {
        return null;
    }
    return Slots[(slot.startsWith('object:') ? 'object' : slot.startsWith('thing:') ? 'thing' : slot) as BaseSlot];
}

//  The slot a manifest file fills, from its "for" ("slot:door"); null if
//  it fills none
export function slotOfFor(forText: unknown): string | null {
    if ('string' !== typeof forText || !forText.startsWith('slot:')) {
        return null;
    }
    const slot = forText.slice(5);
    return slotInfo(slot) ? slot : null;
}

//  The file kinds of a manifest each slot kind takes
export const SlotFileKinds: Readonly<Record<SlotKind, FileKind>> = {
    model: 'model',
    picture: 'picture',
    sound: 'sound',
};

export const MaxPictureSide = 2048;
//  the hub's offered looks for people (decision 13): a few, not a shop
//  (12 at first; 24 from 2026-12-12, room for avatars beside the figures)
export const MaxOffered = 24;

export interface CheckedLook {
    body: Buffer;
    sha256: string;
    mediaType: string;
    //  a model's figures (triangles, textures), for its level's budget
    measured?: ModelFigures;
    //  a picture's size
    width?: number;
    height?: number;
}

const sha = (body: Buffer): string => createHash('sha256').update(body).digest('hex');

//  the longest a room's sound may play before it loops (decision 11)
export const MaxSoundSeconds = 600;

//  How long an Ogg Vorbis or Opus stream plays, in seconds, from its last
//  page's granule position and the rate its first page gives; null if it
//  can't be told
export function oggSeconds(body: Buffer): number | null {
    if (!isOggAudio(body)) {
        return null;
    }
    const at = 27 + body[26]!;
    const opus = 'OpusHead' === body.toString('latin1', at, at + 8);
    const rate = opus ? 48_000 : body.length >= at + 16 ? body.readUInt32LE(at + 12) : 0;
    const skip = opus && body.length >= at + 12 ? body.readUInt16LE(at + 10) : 0;
    const last = body.lastIndexOf('OggS', body.length - 27, 'latin1');
    if (rate < 1 || last < 0) {
        return null;
    }
    const granule = body.readBigInt64LE(last + 6);
    if (granule < 0n) {
        return null;
    }
    return Math.max(0, Number(granule) - skip) / rate;
}

//  An Ogg stream holding Vorbis or Opus, judged by its first page
export function isOggAudio(body: Buffer): boolean {
    if (body.length < 47 || 'OggS' !== body.toString('latin1', 0, 4)) {
        return false;
    }
    const segments = body[26]!;
    const at = 27 + segments;
    return (
        'OpusHead' === body.toString('latin1', at, at + 8) ||
        '\x01vorbis' === body.toString('latin1', at, at + 7)
    );
}

//  A file checked for a kind of slot, as the hub keeps and serves it: a
//  model cleaned by the model checker (so named by the cleaned file's hash),
//  a picture or sound as it is. Throws a HubError saying why not.
//  |model|: what the model checker made of it already (model_check.ts)
export function checkLook(kind: SlotKind, body: Buffer, maxBytes: number, level?: string | null, model?: CheckedModel): CheckedLook {
    if (body.length > maxBytes) {
        throw new HubError(
            'too_large',
            `It's ${body.length} bytes, more than the ${maxBytes} a ${kind} may be here.`
        );
    }
    if ('model' === kind) {
        //  at its level's ceilings (build_asset_levels.md): a `3d` model
        //  may be larger than a `3d-low` one
        const checked = model ?? checkGlb(body, budgetForLevel(level, maxBytes));
        return { body: checked.cleaned, sha256: checked.sha256, mediaType: 'model/gltf-binary', measured: checked.measured };
    }
    if ('picture' === kind) {
        const size = pictureSize(body);
        if (!size) {
            throw new HubError('bad_picture', 'A picture here is a PNG or a JPEG.');
        }
        //  a `3d` texture may be twice the side of the rest
        const most = '3d' === level ? 2 * MaxPictureSide : MaxPictureSide;
        if (size.width < 1 || size.height < 1 || size.width > most || size.height > most) {
            throw new HubError('bad_picture', `A picture here is at most ${most} pixels a side.`);
        }
        return { body, sha256: sha(body), mediaType: PictureTypes[size.type], width: size.width, height: size.height };
    }
    if (!isOggAudio(body)) {
        throw new HubError('bad_sound', 'A sound here is Ogg Vorbis or Ogg Opus.');
    }
    const seconds = oggSeconds(body);
    if (null === seconds) {
        throw new HubError('bad_sound', "A sound here says how long it plays, and this one doesn't.");
    }
    if (seconds > MaxSoundSeconds) {
        throw new HubError(
            'bad_sound',
            `It plays ${Math.round(seconds)} seconds, more than the ${MaxSoundSeconds} a sound may here.`
        );
    }
    return { body, sha256: sha(body), mediaType: 'audio/ogg' };
}

//  A checked look the hub may pass on to others (offer, serve as a slot's,
//  put in the library): not an avatar whose maker's terms forbid it (H43
//  decision 3). Throws a HubError saying why not
export function passable(checked: CheckedLook): CheckedLook {
    const why = termsForbid(checked.measured?.vrm);
    if (why) {
        throw new HubError('terms', `The hub won't pass this on to others: ${why}.`);
    }
    return checked;
}

export interface LookFile {
    sha256: string;
    size: number;
    kind: SlotKind;
    mediaType: string;
    //  what the admin called it (the file's name, or --name), for the list
    name: string;
    setAt: string;
    //  its picture for the 2D map (build_asset_levels step 5)
    icon?: LookIcon;
    //  whose it is and under what licence, shown with it (a slot's since
    //  2026-12-15, an offered look's since 2026-12-12)
    credit?: LibraryCredit;
}

//  a look's picture for the map, kept in the hub's store beside it
export interface LookIcon {
    sha256: string;
    mediaType: string;
}

export interface OfferedLook extends LookFile {
    //  shown to people choosing on /me
    title: string;
}

interface State {
    slots: Record<string, LookFile>;
    offered: OfferedLook[];
    library: Record<string, LibraryName>;
}

//  ---- the library (build_looks_content.md decisions 4 and 11): named
//  looks, each with a short numbered list of variants, reviewed by the
//  hub's curators, complete at every level before they're offered; a
//  place or thing keeps the name and number, not the file

export const LibraryNameRe = /^[a-z0-9][a-z0-9 -]{0,39}$/;
//  what a name suits: built things' kinds, and a room's surfaces and shell
export const LibrarySuits = ['decoration', 'seat', 'sign', 'light', 'tool', 'floor', 'wall', 'room'] as const;
export type LibrarySuit = (typeof LibrarySuits)[number];
export const MaxVariants = 20;
export const MaxLibraryNames = 500;
//  The longest credit: a whole place's model may be made from many people's
//  work, each to be named
export const MaxCreditText = 3000;

//  What lets an uploader use it, in their word: nobody checks it
export const UploadRights = ['own', 'licence', 'leave'] as const;
export type UploadRight = (typeof UploadRights)[number];

export interface LibraryCredit {
    text: string;
    url?: string;
    licence: string;
    licenceUrl?: string;
}

export interface LibraryVariant {
    n: number;
    sha256: string;
    size: number;
    kind: SlotKind;
    mediaType: string;
    //  the variant in words, for the text views: "smooth white plaster"
    words: string;
    //  on the map: its colour
    colour?: string;
    //  a picture's: how many metres of floor or wall one copy of it
    //  covers, as it repeats (1 where it doesn't say)
    metres?: number;
    //  a model's: how tall it's drawn, in centimetres, whatever its file
    //  says (H46: a figure, a mob, an object), where it says
    heightCm?: number;
    //  the level it was made for, and how (build_asset_levels.md decision
    //  6): its kind's level and by hand where it doesn't say
    level?: Level;
    made?: Made;
    //  its picture for the 2D map (build_asset_levels step 5)
    icon?: LookIcon;
    //  its lighter version made by hand (`3d-low`), drawn at Low instead of
    //  the hub's own copy
    low?: LookIcon;
    credit: LibraryCredit;
    //  reviewed: offered to everyone; proposed: its proposer's alone, until
    //  a curator reviews it; withdrawn: kept for what uses it, not offered
    status: 'reviewed' | 'proposed' | 'withdrawn';
    //  what lets its uploader use it, in their word: they made it, its
    //  licence, or its maker's leave (since 2026-12-26)
    right?: UploadRight;
    by: string;
    addedAt: string;
}

export interface LibraryName {
    name: string;
    //  the name in words: "plaster, on a wall"
    about: string;
    suits: LibrarySuit[];
    tags: string[];
    default: number;
    variants: LibraryVariant[];
}

//  What the hub's defaults say of themselves, in its public manifest: the
//  same shape as a board's leaf.manifest, every file for a slot, and the
//  looks it offers people
export interface DefaultsManifest {
    slots: Record<string, { kind: SlotKind; about: string }>;
    files: { sha256: string; size: number; kind: FileKind; mediaType: string; for: string; url: string }[];
    offered: { sha256: string; size: number; title: string; url: string; credit?: LibraryCredit }[];
    library?: {
        name: string;
        about: string;
        suits: LibrarySuit[];
        default: number;
        variants: { n: number; words: string; kind: SlotKind; sha256: string; size: number; url: string; level: Level; made: Made; credit: LibraryCredit }[];
    }[];
}

export const assetUrl = (sha256: string): string => `/assets/${sha256}`;

const ReadEveryMs = 2000;

//  The hub's own looks: its default for each slot and the looks it offers
//  people. One instance in the hub, which reads looks.json again when it
//  changes; another in hubctl, which writes it.
export class HubLooks {
    private state: State = { slots: {}, offered: [], library: {} };
    private mtime = -1;
    private checkedAt = -Infinity;

    readonly dir: string;
    private readonly maxBytes: () => LookLimits;
    private readonly now: () => number;

    constructor(dir: string, maxBytes: () => LookLimits, now: () => number = Date.now) {
        this.dir = dir;
        this.maxBytes = maxBytes;
        this.now = now;
        this.load();
    }

    private get indexPath(): string {
        return join(this.dir, 'looks.json');
    }

    path(sha256: string): string {
        return join(this.dir, 'files', sha256);
    }

    //  looks.json again if hubctl changed it; at most every two seconds
    private load(force = false): void {
        const t = this.now();
        if (!force && t - this.checkedAt < ReadEveryMs) {
            return;
        }
        this.checkedAt = t;
        let mtime: number;
        try {
            mtime = statSync(this.indexPath).mtimeMs;
        } catch {
            this.state = { slots: {}, offered: [], library: {} };
            this.mtime = -1;
            return;
        }
        if (!force && mtime === this.mtime) {
            return;
        }
        try {
            const value = JSON.parse(readFileSync(this.indexPath, 'utf8')) as Partial<State>;
            const slots: Record<string, LookFile> = {};
            for (const [slot, f] of Object.entries(value.slots ?? {})) {
                if (slotInfo(slot) && f && /^[0-9a-f]{64}$/.test(f.sha256)) {
                    slots[slot] = f;
                }
            }
            const offered = (Array.isArray(value.offered) ? value.offered : []).filter(
                f => f && /^[0-9a-f]{64}$/.test(f.sha256)
            );
            const library: Record<string, LibraryName> = {};
            for (const [name, l] of Object.entries(value.library ?? {})) {
                if (LibraryNameRe.test(name) && l && Array.isArray(l.variants)) {
                    library[name] = { ...l, variants: l.variants.filter(v => v && /^[0-9a-f]{64}$/.test(v.sha256)) };
                }
            }
            this.state = { slots, offered, library };
            this.mtime = mtime;
        } catch {
            //  half-written, or spoiled: keep what was read last
        }
    }

    private save(): void {
        keepWhole(this.indexPath, `${JSON.stringify(this.state, null, 2)}\n`);
        this.load(true);
        this.prune();
    }

    private keep(checked: CheckedLook): void {
        mkdirSync(join(this.dir, 'files'), { recursive: true });
        const p = this.path(checked.sha256);
        try {
            if (statSync(p).size === checked.body.length) {
                return;
            }
        } catch {
            //  not there yet
        }
        keepWhole(p, checked.body);
    }

    //  files no slot or offer names any more
    private prune(): void {
        const named = new Set([
            ...[...Object.values(this.state.slots), ...this.state.offered].flatMap(f => [f.sha256, ...(f.icon ? [f.icon.sha256] : [])]),
            ...Object.values(this.state.library).flatMap(l => l.variants.flatMap(v => [v.sha256, ...(v.icon ? [v.icon.sha256] : []), ...(v.low ? [v.low.sha256] : [])])),
        ]);
        let files: string[] = [];
        try {
            files = readdirSync(join(this.dir, 'files'));
        } catch {
            return;
        }
        for (const f of files) {
            if (!named.has(f)) {
                rmSync(join(this.dir, 'files', f), { force: true });
            }
        }
    }

    slots(): Record<string, LookFile> {
        this.load();
        return { ...this.state.slots };
    }

    offered(): OfferedLook[] {
        this.load();
        return [...this.state.offered];
    }

    //  The hub's default for |slot|, checked for it; replaces the one before
    set(slot: string, body: Buffer, name: string, credit?: LibraryCredit): LookFile {
        const info = slotInfo(slot);
        if (!info) {
            throw new HubError(
                'usage',
                `"${slot}" isn't a slot. The slots: ${SlotNames.join(', ')}, and object:<type>.`
            );
        }
        const checked = passable(checkLook(info.kind, body, limitFor(this.maxBytes(), info.kind, '3d'), '3d'));
        this.keep(checked);
        this.load(true);
        const file: LookFile = {
            sha256: checked.sha256,
            size: checked.body.length,
            kind: info.kind,
            mediaType: checked.mediaType,
            name: name.slice(0, 100),
            setAt: new Date(this.now()).toISOString(),
            ...(credit ? { credit: creditOf(credit) } : 'model' === info.kind ? termsCredit(checked.measured?.vrm) : {}),
        };
        this.state.slots[slot] = file;
        this.save();
        return file;
    }

    //  Back to what's underneath: the built-in shape (or, for object:<type>,
    //  the hub's "object")
    clear(slot: string): boolean {
        this.load(true);
        if (!this.state.slots[slot]) {
            return false;
        }
        delete this.state.slots[slot];
        this.save();
        return true;
    }

    //  A look for people to choose on /me (decision 13): a model
    offer(body: Buffer, title: string, name: string, credit?: LibraryCredit): OfferedLook {
        const text = title.trim().replace(/\s+/g, ' ');
        if (!text || text.length > 40 || /[\p{Cc}\p{Cf}]/u.test(text)) {
            throw new HubError('usage', 'A look offered needs a --title of 1 to 40 characters.');
        }
        this.load(true);
        const checked = passable(checkLook('model', body, limitFor(this.maxBytes(), 'model', '3d'), '3d'));
        if (this.state.offered.some(f => f.sha256 === checked.sha256)) {
            throw new HubError('usage', 'That look is offered already.');
        }
        if (this.state.offered.length >= MaxOffered) {
            throw new HubError('usage', `The hub offers at most ${MaxOffered} looks; withdraw one first.`);
        }
        this.keep(checked);
        const look: OfferedLook = {
            sha256: checked.sha256,
            size: checked.body.length,
            kind: 'model',
            mediaType: checked.mediaType,
            name: name.slice(0, 100),
            setAt: new Date(this.now()).toISOString(),
            title: text,
            ...(credit ? { credit: creditOf(credit) } : termsCredit(checked.measured?.vrm)),
        };
        this.state.offered.push(look);
        this.save();
        return look;
    }

    //  An offered look taken back, by its hash or its first 12 or more digits
    withdraw(hash: string): OfferedLook | null {
        this.load(true);
        const h = hash.toLowerCase();
        const found = h.length >= 12 ? this.state.offered.filter(f => f.sha256.startsWith(h)) : [];
        if (1 !== found.length) {
            return null;
        }
        this.state.offered = this.state.offered.filter(f => f !== found[0]);
        this.save();
        return found[0]!;
    }

    //  A file of the hub's looks, to serve; null if it isn't one
    file(sha256: string): { path: string; type: string } | null {
        this.load();
        const variants = Object.values(this.state.library).flatMap(l => l.variants);
        const all = [...Object.values(this.state.slots), ...this.state.offered, ...variants];
        const f = all.find(x => x.sha256 === sha256) ?? [...all.map(x => x.icon), ...variants.map(v => v.low)].find(x => x?.sha256 === sha256);
        return f ? { path: this.path(sha256), type: f.mediaType } : null;
    }

    //  Whose an offered look is (by its hash or its first 12 or more
    //  digits), and under what licence
    setCredit(offered: string, credit: LibraryCredit): OfferedLook {
        this.load(true);
        const o = this.state.offered.find(f => f.sha256 === offered || (offered.length >= 12 && f.sha256.startsWith(offered)));
        if (!o) {
            throw new HubError('usage', 'No look offered has that hash.');
        }
        o.credit = creditOf(credit);
        this.save();
        return o;
    }

    //  A picture for the map (build_asset_levels step 5), checked as a
    //  `map` picture and kept, for setIcon
    private iconOf(body: Buffer): LookIcon {
        const checked = checkLook('picture', body, limitFor(this.maxBytes(), 'picture', 'map'), 'map');
        this.keep(checked);
        return { sha256: checked.sha256, mediaType: checked.mediaType };
    }

    //  The picture for the map of a slot's look, a look offered (by its
    //  hash) or a library variant; null takes it away
    setIcon(where: { slot: string } | { offered: string } | { name: string; n: number }, body: Buffer | null): LookIcon | null {
        this.load(true);
        const target =
            'slot' in where
                ? this.state.slots[where.slot]
                : 'offered' in where
                  ? this.state.offered.find(f => f.sha256 === where.offered || (where.offered.length >= 12 && f.sha256.startsWith(where.offered)))
                  : this.state.library[where.name]?.variants.find(v => v.n === where.n);
        if (!target) {
            throw new HubError('usage', 'slot' in where ? `The hub has no look for ${where.slot}.` : 'offered' in where ? 'No look offered has that hash.' : `The library has no "${where.name}" ${where.n}.`);
        }
        const icon = body ? this.iconOf(body) : null;
        if (icon) {
            target.icon = icon;
        } else {
            delete target.icon;
        }
        this.save();
        return icon;
    }

    //  A library model's lighter version made by hand, checked as `3d-low`;
    //  null takes it away (the hub's own copy again)
    setLow(name: string, n: number, body: Buffer | null): LookIcon | null {
        this.load(true);
        const v = this.state.library[name.trim().toLowerCase()]?.variants.find(x => x.n === n);
        if (!v) {
            throw new HubError('usage', `The library has no "${name}" ${n}.`);
        }
        if (!body) {
            delete v.low;
            this.save();
            return null;
        }
        if ('model' !== v.kind || '3d-low' === v.level) {
            throw new HubError('usage', `"${name}" ${n} isn't a model made for ${LevelNames['3d']}: only those have a lighter version.`);
        }
        const checked = passable(checkLook('model', body, limitFor(this.maxBytes(), 'model', '3d-low'), '3d-low'));
        this.keep(checked);
        v.low = { sha256: checked.sha256, mediaType: checked.mediaType };
        this.save();
        return v.low;
    }

    //  A library variant's file put right (its maker's fix, hubctl library
    //  import of a changed file): checked as the variant's kind and level,
    //  its number, words, credit (setVariantCredit) and icon kept, so what uses it follows; its
    //  lighter version, made of the file before, goes
    replaceVariant(name: string, n: number, body: Buffer): LibraryVariant {
        this.load(true);
        const v = this.state.library[name]?.variants.find(x => x.n === n);
        if (!v) {
            throw new HubError('usage', `The library has no "${name}" ${n}.`);
        }
        const checked = passable(checkLook(v.kind, body, limitFor(this.maxBytes(), v.kind, v.level), v.level));
        if (checked.sha256 !== v.sha256) {
            this.keep(checked);
            Object.assign(v, { sha256: checked.sha256, size: checked.body.length, mediaType: checked.mediaType });
            delete v.low;
            this.save();
        }
        return v;
    }

    //  A library variant's credit put right. Returns whether it changed
    setVariantCredit(name: string, n: number, credit: LibraryCredit): boolean {
        this.load(true);
        const v = this.state.library[name.trim().toLowerCase()]?.variants.find(x => x.n === n);
        if (!v) {
            throw new HubError('usage', `The library has no "${name}" ${n}.`);
        }
        const next = variantCredit(credit);
        if (isDeepStrictEqual(next, v.credit)) {
            return false;
        }
        v.credit = next;
        this.save();
        return true;
    }

    //  How tall a library model is drawn (H46), in centimetres; null for as
    //  made. Returns whether it changed
    setHeight(name: string, n: number, heightCm: number | null): boolean {
        checkHeight(heightCm ?? undefined);
        this.load(true);
        const v = this.state.library[name.trim().toLowerCase()]?.variants.find(x => x.n === n);
        if (!v) {
            throw new HubError('usage', `The library has no "${name}" ${n}.`);
        }
        if ('model' !== v.kind) {
            throw new HubError('usage', `"${name}" ${n} is a picture: only models have a height.`);
        }
        const next = null === heightCm ? undefined : Math.round(heightCm);
        if (next === v.heightCm) {
            return false;
        }
        if (undefined === next) {
            delete v.heightCm;
        } else {
            v.heightCm = next;
        }
        this.save();
        return true;
    }

    //  ---- the library

    //  its names, in no order
    names(): string[] {
        this.load();
        return Object.values(this.state.library).map(l => l.name);
    }

    library(): LibraryName[] {
        this.load();
        return Object.values(this.state.library).sort((a, b) => byName.compare(a.name, b.name));
    }

    //  A name's variant |n|, or its default; withdrawn ones still found by
    //  number (kept for what uses them); null if none
    variant(name: string, n?: number): { name: LibraryName; variant: LibraryVariant } | null {
        this.load();
        const l = this.state.library[name.trim().toLowerCase()];
        if (!l) {
            return null;
        }
        const v = l.variants.find(x => x.n === (n ?? l.default));
        return v ? { name: l, variant: v } : null;
    }

    //  The variants whose own file is |sha256|
    withFile(sha256: string): { name: LibraryName; variant: LibraryVariant }[] {
        this.load();
        return Object.values(this.state.library).flatMap(name => name.variants.filter(v => v.sha256 === sha256).map(variant => ({ name, variant })));
    }

    //  A variant added to |name| (the name made, the first time): its file
    //  checked as a slot's of its kind; reviewed when a curator adds it,
    //  proposed otherwise
    addVariant(
        name: string,
        body: Buffer,
        given: { words: string; kind?: SlotKind; about?: string; suits?: string[]; tags?: string[]; colour?: string; metres?: number; heightCm?: number; level?: string; made?: string; credit: LibraryCredit; right?: UploadRight; by: string; reviewed: boolean; checked?: CheckedModel }
    ): LibraryVariant {
        const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
        if (!LibraryNameRe.test(key)) {
            throw new HubError('usage', `A name in the library is 1 to 40 lower-case letters, digits, spaces or dashes, not "${name}".`);
        }
        const words = given.words.trim().replace(/\s+/g, ' ');
        if (!words || words.length > 120 || /[\p{Cc}\p{Cf}]/u.test(words)) {
            throw new HubError('usage', 'A variant needs its words (--words), 1 to 120 characters: "smooth white plaster".');
        }
        const credit = variantCredit(given.credit);
        if (given.colour && !/^#[0-9a-f]{6}$/.test(given.colour)) {
            throw new HubError('usage', 'A colour is #rrggbb.');
        }
        if (undefined !== given.metres && !(Number.isFinite(given.metres) && given.metres >= 0.1 && given.metres <= 20)) {
            throw new HubError('usage', 'A picture covers 0.1 to 20 metres (--metres) as it repeats.');
        }
        checkHeight(given.heightCm);
        this.load(true);
        let l = this.state.library[key];
        const suits = (given.suits ?? []).map(s => s.trim().toLowerCase()).filter(Boolean);
        const odd = suits.find(s => !(LibrarySuits as readonly string[]).includes(s));
        if (odd) {
            throw new HubError('usage', `"${odd}" isn't something a look suits: ${LibrarySuits.join(', ')}.`);
        }
        if (!l) {
            if (Object.keys(this.state.library).length >= MaxLibraryNames) {
                throw new HubError('usage', `The library has ${MaxLibraryNames} names already.`);
            }
            if (!suits.length) {
                throw new HubError('usage', `A new name says what it suits (--suits): ${LibrarySuits.join(', ')}.`);
            }
            l = { name: key, about: (given.about ?? key).trim().slice(0, 120), suits: suits as LibrarySuit[], tags: (given.tags ?? []).slice(0, 10), default: 1, variants: [] };
        }
        if (l.variants.length >= MaxVariants) {
            throw new HubError('usage', `"${key}" has ${MaxVariants} variants already.`);
        }
        const kind: SlotKind = given.kind ?? (l.suits.every(s => 'floor' === s || 'wall' === s) ? 'picture' : 'model');
        //  its level (decision 6): one its kind may be, else its kind's
        const level = given.level ?? defaultLevel(kind, 'picture' === kind ? 'floor' : null);
        if (!isLevel(level) || !levelsFor(SlotFileKinds[kind]).includes(level)) {
            throw new HubError('usage', `A ${kind} is made for one of ${levelsFor(SlotFileKinds[kind]).join(', ')} (--level).`);
        }
        if (undefined !== given.made && !(Mades as readonly string[]).includes(given.made)) {
            throw new HubError('usage', 'How it was made (--made) is hand or checked.');
        }
        const checked = passable(checkLook(kind, body, limitFor(this.maxBytes(), kind, level), level, given.checked));
        //  (one withdrawn may be put up again)
        if (l.variants.some(v => v.sha256 === checked.sha256 && 'withdrawn' !== v.status)) {
            throw new HubError('usage', `That file is "${key}" already.`);
        }
        this.keep(checked);
        const variant: LibraryVariant = {
            n: l.variants.reduce((m, v) => Math.max(m, v.n), 0) + 1,
            sha256: checked.sha256,
            size: checked.body.length,
            kind,
            mediaType: checked.mediaType,
            words,
            ...(given.colour ? { colour: given.colour } : {}),
            ...('picture' === kind && given.metres ? { metres: Math.round(given.metres * 100) / 100 } : {}),
            ...('model' === kind && given.heightCm ? { heightCm: Math.round(given.heightCm) } : {}),
            level,
            made: 'checked' === given.made ? 'checked' : 'hand',
            credit,
            status: given.reviewed ? 'reviewed' : 'proposed',
            ...(given.right ? { right: given.right } : {}),
            by: given.by,
            addedAt: new Date(this.now()).toISOString(),
        };
        l.variants.push(variant);
        //  the first reviewed variant is the default until one is chosen
        if (given.reviewed && !l.variants.some(v => v.n === l!.default && 'reviewed' === v.status)) {
            l.default = variant.n;
        }
        this.state.library[key] = l;
        this.save();
        return variant;
    }

    //  A curator's say on variant |n| of |name|: reviewed (offered), the
    //  default, withdrawn (kept for what uses it, not offered), or back
    reviewVariant(name: string, n: number, what: 'review' | 'default' | 'withdraw' | 'restore'): LibraryName {
        this.load(true);
        const l = this.state.library[name.trim().toLowerCase()];
        const v = l?.variants.find(x => x.n === n);
        if (!l || !v) {
            throw new HubError('usage', `The library has no "${name}" ${n}.`);
        }
        if ('review' === what || 'restore' === what) {
            v.status = 'reviewed';
            //  a name's first reviewed variant (an upload that made the
            //  name) is its default
            if (!l.variants.some(x => x.n === l.default && 'reviewed' === x.status && x.n !== n)) {
                l.default = n;
            }
        } else if ('withdraw' === what) {
            if (l.default === n && l.variants.filter(x => 'reviewed' === x.status && x.n !== n).length) {
                l.default = l.variants.find(x => 'reviewed' === x.status && x.n !== n)!.n;
            }
            v.status = 'withdrawn';
        } else {
            if ('reviewed' !== v.status) {
                throw new HubError('usage', `"${l.name}" ${n} isn't reviewed: review it first.`);
            }
            l.default = n;
        }
        this.save();
        return l;
    }

    //  |did|'s withdrawn uploads under |name| and the names made after it
    //  ("NAME 2") let go for good, but for the newest |keep| and those |used|
    letGo(did: string, name: string, keep: number, used: (name: string, n: number) => boolean): number {
        this.load(true);
        const old = this.uploads({ status: 'withdrawn', by: did })
            .filter(x => x.name.name === name || (x.name.name.startsWith(`${name} `) && /^\d+$/.test(x.name.name.slice(name.length + 1))))
            .slice(keep)
            .filter(x => !used(x.name.name, x.variant.n));
        for (const { name: l, variant } of old) {
            l.variants = l.variants.filter(v => v !== variant);
            if (!l.variants.length) {
                delete this.state.library[l.name];
            } else if (!l.variants.some(v => v.n === l.default)) {
                l.default = l.variants.at(-1)!.n;
            }
        }
        if (old.length) {
            this.save();
        }
        return old.length;
    }

    //  Builders' uploads (decision 5): the bytes |did| has up (or all
    //  builders, without), each file once, what's withdrawn not counted
    uploadedBytes(did?: string): number {
        this.load();
        const seen = new Map<string, number>();
        for (const l of Object.values(this.state.library)) {
            for (const v of l.variants) {
                if ('hubctl' !== v.by && 'withdrawn' !== v.status && (!did || v.by === did)) {
                    seen.set(v.sha256, v.size);
                }
            }
        }
        return [...seen.values()].reduce((a, b) => a + b, 0);
    }

    //  Uploads waiting for a curator, and |did|'s own (theirs to withdraw)
    uploads(only?: { status?: LibraryVariant['status']; by?: string }): { name: LibraryName; variant: LibraryVariant }[] {
        this.load();
        return Object.values(this.state.library)
            .flatMap(l => l.variants.map(variant => ({ name: l, variant })))
            .filter(x => 'hubctl' !== x.variant.by && (!only?.status || x.variant.status === only.status) && (!only?.by || x.variant.by === only.by))
            .sort((a, b) => b.variant.addedAt.localeCompare(a.variant.addedAt));
    }

    manifest(): DefaultsManifest {
        this.load();
        return {
            slots: Object.fromEntries(
                SlotNames.map(s => [s, { kind: Slots[s].kind, about: Slots[s].about }])
            ),
            files: Object.entries(this.state.slots)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([slot, f]) => ({
                    sha256: f.sha256,
                    size: f.size,
                    kind: SlotFileKinds[f.kind],
                    mediaType: f.mediaType,
                    for: `slot:${slot}`,
                    url: assetUrl(f.sha256),
                })),
            offered: this.state.offered.map(f => ({
                sha256: f.sha256,
                size: f.size,
                title: f.title,
                url: assetUrl(f.sha256),
                ...(f.credit ? { credit: f.credit } : {}),
            })),
            //  the library's reviewed variants, for tools and other hubs
            library: this.library().map(l => ({
                name: l.name,
                about: l.about,
                suits: l.suits,
                default: l.default,
                variants: l.variants
                    .filter(v => 'reviewed' === v.status)
                    .map(v => ({
                        n: v.n,
                        words: v.words,
                        kind: v.kind,
                        sha256: v.sha256,
                        size: v.size,
                        url: assetUrl(v.sha256),
                        //  its level and how it was made (asset levels, step 1)
                        level: v.level ?? defaultLevel(v.kind, 'picture' === v.kind ? 'floor' : null)!,
                        made: v.made ?? 'hand',
                        credit: v.credit,
                    })),
            })),
        };
    }
}

//  The library as building uses it (looks step c): a reviewed model
//  variant by name and number (its default without one), and the whole of
//  it for the build panel. One withdrawn is still worn where it was chosen
//  (|order|: library names in the order lists show them, those first, the
//  rest after as the library has them: the galleries', gallery_pages.ts)
export function libraryOf(
    hub: HubLooks,
    blocked?: (sha256: string) => boolean,
    order?: () => string[]
): {
    library: (name: string, n?: number, kind?: 'model' | 'picture', did?: string) => { name: string; n: number; words: string; suits: string[]; size?: { x: number; y: number; z: number }; foot?: { x: number; y: number; z: number }; colour?: string } | null;
    libraryList: (did?: string) => { name: string; about: string; suits: string[]; kind: 'model' | 'picture'; default: number; variants: { n: number; words: string; mine?: boolean; url?: string; colour?: string; metres?: number }[] }[];
} {
    //  a name's models, or its pictures (a floor's, a wall's): a name is one
    //  or the other, by what it suits
    const kindOf = (l: LibraryName): 'model' | 'picture' => (l.suits.every(s => 'floor' === s || 'wall' === s) ? 'picture' : 'model');
    //  what |did| may choose: what's reviewed, and their own uploads still
    //  waiting (decision 11: usable in their places at once); nothing
    //  blocked
    const sizes = new Map<string, { size: { x: number; y: number; z: number }; foot: { x: number; y: number; z: number } } | null>();
    const offered = (v: LibraryVariant, did?: string) => ('reviewed' === v.status || (!!did && 'proposed' === v.status && v.by === did)) && !blocked?.(v.sha256);
    return {
        library: (name, n, kind = 'model', did) => {
            const l = hub.variant(name)?.name;
            if (!l) {
                return null;
            }
            //  without a number: its default, else (a name only their upload
            //  has) their first
            const v = undefined !== n ? l.variants.find(x => x.n === n) : (l.variants.find(x => x.n === l.default && offered(x, did)) ?? l.variants.find(x => offered(x, did)));
            if (!v || !offered(v, did) || kind !== v.kind) {
                return null;
            }
            //  a model's own size, for its thing's proportions (model_bounds.ts)
            let size = sizes.get(v.sha256);
            if (undefined === size && 'model' === v.kind) {
                const f = hub.file(v.sha256);
                try {
                    const body = f ? readFileSync(f.path) : null;
                    const own = body && modelSize(body);
                    const box = own && boxOfModel(body);
                    size = box ? { size: own, foot: { x: (box.lo[0]! + box.hi[0]!) / 2, y: box.lo[1]!, z: (box.lo[2]! + box.hi[2]!) / 2 } } : null;
                } catch {
                    size = null;
                }
                sizes.set(v.sha256, size);
            }
            return { name: l.name, n: v.n, words: v.words, suits: l.suits, ...size, ...('picture' === v.kind && v.colour ? { colour: v.colour } : {}) };
        },
        libraryList: did => {
            const first = order ? order() : [];
            const at = (name: string) => {
                const i = first.indexOf(name);
                return i < 0 ? first.length : i;
            };
            return [...hub.library()]
                .sort((a, b) => at(a.name) - at(b.name))
                .map(l => ({
                    name: l.name,
                    about: l.about,
                    suits: l.suits,
                    kind: kindOf(l),
                    default: l.default,
                    variants: l.variants.filter(v => offered(v, did) && kindOf(l) === v.kind).map(v => ({ n: v.n, words: v.words, ...('reviewed' !== v.status ? { mine: true } : {}), ...('picture' === v.kind ? { url: assetUrl(v.sha256), ...(v.colour ? { colour: v.colour } : {}), ...(v.metres ? { metres: v.metres } : {}) } : {}) })),
                }))
                .filter(l => l.variants.length);
        },
    };
}

//  The hub's limits for looks: the board files' sizes, which the admin sets
//  in hub.json, and with |budgets|, each 3D level's for a model
//  (build_asset_levels.md decision 8)
export type LookLimits = Record<SlotKind, number> & { budgets?: LevelBudgets };
export function lookLimits(maxBytes: Record<FileKind, number>, budgets?: LevelBudgets): LookLimits {
    return { model: maxBytes.model, picture: maxBytes.picture, sound: maxBytes.sound, ...(budgets ? { budgets } : {}) };
}

//  The most bytes a file of |kind| made for |level| may be: a model's the
//  lesser of the hub's limit and its level's
export function limitFor(limits: LookLimits, kind: SlotKind, level?: string | null): number {
    return 'model' === kind && limits.budgets ? Math.min(limits.model, modelBytes(limits.budgets, level)) : limits[kind];
}

//  ---- the layers, as the world draws them ----

//  How tall a model may be set to be drawn (H46), in centimetres: a small
//  pet to a giant
export const MinModelHeight = 10;
export const MaxModelHeight = 1000;
function checkHeight(cm: number | undefined): void {
    if (undefined !== cm && !(Number.isFinite(cm) && cm >= MinModelHeight && cm <= MaxModelHeight)) {
        throw new HubError('usage', `A model's height is ${MinModelHeight / 100} to ${MaxModelHeight / 100} metres (--height).`);
    }
}

//  A look as the world is told it: where the hub serves its file
export interface LookRef {
    url: string;
    sha256: string;
    //  who made it, for a room's own model or sound that says (its
    //  record's modelCredit or soundCredit)
    credit?: FileCredit;
    //  a library picture's: the metres one copy covers as it repeats
    metres?: number;
    //  how tall it's drawn, in centimetres, whatever its file says: a
    //  person's look as its wearer set it (space 1.24); a library model's,
    //  or a board's record's model's, as they say (H46, space 1.27)
    heightCm?: number;
    //  a person's look: what they chose of the options its file gives
    //  (H43 look options, space 1.28), a choice for each in order
    options?: number[];
    //  and its parts' colours (space 1.58): its materials by name, #rrggbb
    colours?: Record<string, string>;
    //  a model's lighter version (`3d-low`, build_asset_levels decision 3):
    //  made by hand, where its board gave one, or else the hub's own copy
    //  (decision 10, `hub` then true), once made: drawn at the viewer's
    //  Low, and in place of this one when a room is over its Detail's total
    //  (its credit, where its maker's isn't the model's: a record's
    //  modelLowCredit)
    low?: { url: string; sha256: string; hub?: true; credit?: FileCredit; bytes?: number };
    //  the hub's own copy for Medium: the model as made, its pictures
    //  compressed (space 1.44)
    mid?: { url: string; sha256: string; hub: true; bytes?: number };
    //  what fetching this one takes, where it has a lighter copy, so a
    //  viewer can tell which to fetch (space 1.44)
    bytes?: number;
    //  its picture for the 2D map (a `map`-level picture: build_asset_levels
    //  step 5), drawn there in place of a shape, where its maker gave one
    icon?: { url: string; sha256: string };
}

//  The library's names for decks (resource_node.md §1.2): those that
//  hover by their owner, and those worn at the hip
export const HoverDeck = 'cyberdeck - hovering';
export const HipDeck = 'cyberdeck - hip worn';

//  A deck people may carry: its library name, whether it's worn at the
//  hip, its words, its look
export interface Deck {
    name: string;
    hip: boolean;
    words: string;
    look: LookRef;
}

//  The deck someone carries, as the 3D view gets it: its look, and
//  whether it's worn at the hip (where their look has hips; else it
//  hovers)
export type PersonDeck = LookRef & { hip?: true };

//  Credit for a file a room uses (world.place#fileCredit): the words
//  shown, and https links to the work and its licence
export interface FileCredit {
    text: string;
    url?: string;
    licence?: string;
    licenceUrl?: string;
}

//  The slots a place is drawn with, its own look for each; the rest
//  (people, boards' stands, objects and mobs) go with what they are
export const PlaceSlots = ['room', 'floor', 'wall', 'door', 'gate', 'portal', 'sound'] as const;

export interface WorldLooksDeps {
    hub: HubLooks | null;
    files: BoardFiles | null;
    //  the slots a board's manifest fills with files the hub took
    slotsOf: (board: string) => Record<string, { sha256: string; kind: SlotKind; level?: string; levels?: Partial<Record<string, { sha256: string }>>; icon?: { sha256: string }; credit?: FileCredit }>;
    //  a file the admin blocked (asset_blocks.ts), by the hash it was
    //  offered by or the one it's served by
    blocked?: (sha256: string) => boolean;
    maxBytes: () => LookLimits;
    //  the hub's own lighter copies of models (hub_cuts.ts), if it makes them
    cuts?: HubCuts;
    //  the models' textures people paint with (texture_cuts.ts), if it takes them
    textures?: TextureCuts;
    //  why this hub's rules refuse a board's look for a slot (decision 7:
    //  board_manifests.ts ruledOut); null where they take it
    ruledOut?: (board: string, slot: string) => string | null;
    log?: (line: string) => void;
}

//  A model's texture as it's laid on: from which of the library's names, with
//  where its pictures are, by what they're of and their sides
export interface LaidTexture extends KeptTexture {
    from: string;
    credit: FileCredit;
}

type Checked = { sha256: string; mediaType: string; path: string } | { failed: string };

//  a library variant's credit as given, checked
function variantCredit(c: LibraryCredit): LibraryCredit {
    if (!c.text?.trim() || !c.licence?.trim()) {
        throw new HubError('usage', 'A variant needs its credit (--credit) and its licence (--licence), even where the licence asks for none.');
    }
    if (c.text.trim().length > MaxCreditText) {
        throw new HubError('usage', `A credit is at most ${MaxCreditText} characters: it isn't cut short, as the licence asks for each maker's name.`);
    }
    return {
        text: c.text.trim(),
        licence: c.licence.trim().slice(0, 40),
        ...(c.url ? { url: c.url } : {}),
        ...(c.licenceUrl ? { licenceUrl: c.licenceUrl } : {}),
    };
}

//  the credit of a look offered, as given (hubctl), checked
function creditOf(c: LibraryCredit): LibraryCredit {
    if (!c.text?.trim() || !c.licence?.trim()) {
        throw new HubError('usage', 'A look offered needs its credit (--credit) and its licence (--licence), even where the licence asks for none.');
    }
    for (const u of [c.url, c.licenceUrl]) {
        if (u && !/^https:\/\/\S{3,300}$/.test(u)) {
            throw new HubError('usage', 'A link (--url, --licence-url) is https://…');
        }
    }
    return {
        text: c.text.trim().slice(0, 200),
        licence: c.licence.trim().slice(0, 60),
        ...(c.url ? { url: c.url } : {}),
        ...(c.licenceUrl ? { licenceUrl: c.licenceUrl } : {}),
    };
}

//  an avatar's credit from its maker's terms (H43 decision 3), where the
//  admin gave none
function termsCredit(t: VrmTerms | undefined): { credit?: LibraryCredit } {
    const by = t?.authors.filter(a => a.trim()).join(', ');
    if (!t || !by) {
        return {};
    }
    return {
        credit: {
            text: (t.name.trim() ? `${t.name.trim()} by ${by}` : by).slice(0, 200),
            licence: t.licence.slice(0, 60),
            ...(t.licenceUrl ? { licenceUrl: t.licenceUrl } : {}),
        },
    };
}

//  as a look carries it
const fileCredit = (c: LibraryCredit): FileCredit => ({ text: c.text, ...(c.url ? { url: c.url } : {}), licence: c.licence, ...(c.licenceUrl ? { licenceUrl: c.licenceUrl } : {}) });

//  a hub look's icon, as a look carries it
const iconRef = (f: { icon?: LookIcon }): { icon?: { url: string; sha256: string } } => (f.icon ? { icon: { url: assetUrl(f.icon.sha256), sha256: f.icon.sha256 } } : {});

//  As localeCompare has them, made once: made anew for each comparison
//  they cost more than all the rest of a place's looks
const byName = new Intl.Collator();
const byNumber = new Intl.Collator('en', { numeric: true });

//  Which look each slot gets (decision 12): a board's own, in its rooms and
//  for what is its (its door and portals where they stand in a hub place,
//  its stand, its objects and mobs), over the hub's, over the built-in
//  shape (null here: the view draws its own). A board's file is checked for
//  its slot the first time it's wanted, once kept, as the hub's own were
//  when set; a model's cleaned copy is kept in |dir| and served from there.
export class WorldLooks {
    private readonly deps: WorldLooksDeps;
    private readonly dir: string;
    //  by the kind and the hash a board named it by
    private checked = new Map<string, Checked>();
    //  served models' sizes, by hash (bytesOf)
    private readonly sizes = new Map<string, number>();

    constructor(deps: WorldLooksDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
    }

    //  A variant from the hub's library (build_looks_content.md decision
    //  11), by name and number (its default without one), as a look; its
    //  credit with it. Withdrawn variants still found, for what uses them
    libraryLook(name: string, n?: number, kind: SlotKind = 'model', slot = 'object'): LookRef | null {
        const found = this.deps.hub?.variant(name, n);
        if (!found || kind !== found.variant.kind || this.deps.blocked?.(found.variant.sha256)) {
            return null;
        }
        const v = found.variant;
        return this.withLow(
            {
                url: assetUrl(v.sha256),
                sha256: v.sha256,
                ...iconRef(v),
                ...(v.low && !this.deps.blocked?.(v.low.sha256) ? { low: { url: assetUrl(v.low.sha256), sha256: v.low.sha256 } } : {}),
                credit: { text: v.credit.text, ...(v.credit.url ? { url: v.credit.url } : {}), licence: v.credit.licence, ...(v.credit.licenceUrl ? { licenceUrl: v.credit.licenceUrl } : {}) },
                ...(v.metres ? { metres: v.metres } : {}),
                ...(v.heightCm ? { heightCm: v.heightCm } : {}),
            },
            kind,
            slot
        );
    }

    //  The decks people may carry (resource_node.md §1.2): the library's
    //  "cyberdeck - hovering" and "cyberdeck - hip worn" names (and its
    //  "deck", hovering), as people read their numbers (1 before 10),
    //  hovering ones first; each its default variant, while reviewed
    decks(): Deck[] {
        const out: Deck[] = [];
        const names = (this.deps.hub?.library() ?? [])
            .map(l => l.name)
            .filter(name => 'deck' === name || name.startsWith(HoverDeck) || name.startsWith(HipDeck))
            .sort((a, b) => Number(a.startsWith(HipDeck)) - Number(b.startsWith(HipDeck)) || byNumber.compare(a, b));
        for (const name of names) {
            const found = this.deps.hub?.variant(name);
            const look = found && 'reviewed' === found.variant.status ? this.libraryLook(name) : null;
            if (look) {
                out.push({ name, hip: name.startsWith(HipDeck), words: found!.variant.words, look });
            }
        }
        return out;
    }

    //  The deck someone carries, by their choice (Profile.deckFrom): one
    //  of the decks, while the library has it; none, if they said so;
    //  undefined for the room's default (the first of its kind, as their
    //  look has hips or not: place)
    personDeck(choice: string | null): PersonDeck | null | undefined {
        if ('none' === choice) {
            return null;
        }
        const deck = choice ? this.decks().find(d => d.name === choice) : undefined;
        return deck ? { ...deck.look, ...(deck.hip ? { hip: true as const } : {}) } : undefined;
    }

    //  The library's first look under a name starting |prefix| ("... 1"
    //  before "... 2" and "... 10"), for the decks people carry
    private firstLook(prefix: string): LookRef | null {
        const names = (this.deps.hub?.names() ?? [])
            .filter(name => name.startsWith(prefix))
            .sort(byNumber.compare);
        for (const name of names) {
            const look = this.libraryLook(name);
            if (look) {
                return look;
            }
        }
        return null;
    }

    private hubLook(slot: string): LookRef | null {
        const f = this.deps.hub?.slots()[slot];
        return f && !this.deps.blocked?.(f.sha256)
            ? this.withLow({ url: assetUrl(f.sha256), sha256: f.sha256, ...iconRef(f), ...(f.credit ? { credit: fileCredit(f.credit) } : {}) }, slotInfo(slot)?.kind, slot)
            : null;
    }

    //  |look| with the hub's own lighter copy as its low version, where it
    //  is a model with none of its maker's and the copy is made (asked for
    //  otherwise: hub_cuts.ts)
    private readonly partsRead = new Map<string, ModelParts | null>();
    private withLow(look: LookRef, kind: SlotKind | undefined, slot: string): LookRef {
        const cuts = this.deps.cuts;
        if (!cuts || 'model' !== kind) {
            return look;
        }
        const cls = classOfSlot(slot);
        const read = () => this.read(look.sha256);
        const light = look.low ? null : this.free(cuts.low(look.sha256, cls, read));
        const mid = this.free(cuts.mid(look.sha256, cls, read));
        //  no light copy to be had: Medium's is still lighter than the model
        const low = light ?? (!look.low && 'failed' === cuts.state(look.sha256, cls) ? mid : null);
        const bytes = low || mid || look.low ? this.bytesOf(look.sha256) : null;
        return { ...look, ...(low ? { low: { ...low, hub: true } } : {}), ...(mid ? { mid: { ...mid, hub: true } } : {}), ...(null !== bytes ? { bytes } : {}) };
    }

    private free<T extends { sha256: string }>(c: T | null): T | null {
        return c && !this.deps.blocked?.(c.sha256) ? c : null;
    }

    //  The library's model |of|, where |did| may copy its textures (everyone,
    //  where its licence lets it be passed on; another's upload, only them)
    private copied(of: string, did: string): LibraryName | null {
        const all = this.deps.blocked?.(of) ? [] : (this.deps.hub?.withFile(of) ?? []);
        return all.find(({ variant: v }) => 'model' === v.kind && (v.by === did || ('withdrawn' !== v.status && !v.by.startsWith('did:') && mayPass(v.credit.licence))))?.name ?? null;
    }

    //  What |order| points at in the served model |of|, for |did| to paint with
    //  (build_textures.md, step B): its texture; or why not
    async askTexture(did: string, of: string, order: TextureOrder): Promise<{ m: number; patch?: Patch; texture: LaidTexture } | { no: NoTexture['no'] | 'busy' | 'failed' | 'notYours' }> {
        if (!this.deps.textures || !this.copied(of, did)) {
            return { no: 'notYours' };
        }
        const got = await this.deps.textures.ask(of, order, () => this.read(of));
        const texture = 'm' in got ? this.texture(of, got.m, got.patch) : null;
        return 'm' in got ? (texture ? { ...got, texture } : { no: 'failed' }) : got;
    }

    //  A model's texture that's been taken, as it's laid on: null where the hub
    //  has it no more; a |patch| of it, where it doesn't repeat. |did|: only if they may copy it
    texture(of: string, m: number, patch?: Patch, did?: string): LaidTexture | null {
        const kept = this.deps.blocked?.(of) || (undefined !== did && !this.copied(of, did)) ? null : this.deps.textures?.get(of, m, patch);
        const from = kept && this.deps.hub?.withFile(of)[0];
        if (!kept || !from) {
            return null;
        }
        const { text, url, licence, licenceUrl } = from.variant.credit;
        const urls = Object.fromEntries(Object.entries(kept.pictures).map(([what, sides]) => [what, Object.fromEntries(Object.entries(sides).map(([side, sha]) => [side, assetUrl(sha)]))])) as LaidTexture['pictures'];
        return { from: from.name.name, metres: kept.metres, colour: kept.colour, finish: kept.finish, pictures: urls, credit: { text: `${text}; a texture of it, ${patch ? 'a part cut out and made to repeat' : 'resized'}`, ...(url ? { url } : {}), licence, ...(licenceUrl ? { licenceUrl } : {}) } };
    }

    //  the served file |sha256|, whole
    read(sha256: string): Buffer | null {
        const f = this.file(sha256) ?? this.deps.hub?.file(sha256) ?? null;
        try {
            return f ? readFileSync(f.path) : null;
        } catch {
            return null;
        }
    }

    //  |look| for a thing whose parts are changed: its lighter copies, whose
    //  parts are merged, or another's by hand, left out for one that keeps them
    forParts(look: LookRef): LookRef {
        const { low: _, mid: __, bytes: ___, ...whole } = look;
        const light = this.free(this.deps.cuts?.parts(look.sha256, 'object', () => this.read(look.sha256)) ?? null);
        const bytes = light ? this.bytesOf(look.sha256) : null;
        return { ...whole, ...(light ? { low: { ...light, hub: true } } : {}), ...(null !== bytes ? { bytes } : {}) };
    }

    //  The parts of the served model |sha256|, read once
    partsOf(sha256: string): ModelParts | null {
        let known = this.partsRead.get(sha256);
        if (undefined === known) {
            const body = this.read(sha256);
            known = body && readParts(body);
            this.partsRead.set(sha256, known);
        }
        return known;
    }

    //  the size of the served model |sha256|, asked of the disk once
    private bytesOf(sha256: string): number | null {
        const had = this.sizes.get(sha256);
        if (undefined !== had) {
            return had;
        }
        const f = this.file(sha256) ?? this.deps.hub?.file(sha256) ?? null;
        try {
            const size = f ? statSync(f.path).size : null;
            if (null !== size) {
                this.sizes.set(sha256, size);
            }
            return size;
        } catch {
            return null;
        }
    }

    //  |board|'s own look for |slot|, if its file is kept and passed, with
    //  its `3d-low` model as its low version where the board gave one and
    //  that passed too (viewers choosing, build_asset_levels step 5)
    //  (|anyway|: one this hub's rules refuse too, for its sysop's preview)
    boardLook(board: string, slot: string, anyway = false): LookRef | null {
        const f = this.deps.slotsOf(board)[slot];
        //  refused by this hub's rules: the hub's own look instead
        if (!f || (!anyway && this.deps.ruledOut?.(board, slot))) {
            return null;
        }
        const checked = this.checkedLook(board, slot, f);
        const low = 'model' === f.kind && '3d-low' !== f.level ? f.levels?.['3d-low'] : undefined;
        if (!checked) {
            return null;
        }
        //  its picture for the map, once kept and passed as a picture; and
        //  its credit, as its manifest gives it
        const icon = f.icon ? this.checkedLook(board, slot, { kind: 'picture', sha256: f.icon.sha256, level: 'map' }) : null;
        const pictured = icon ? { ...checked, icon: { url: icon.url, sha256: icon.sha256 } } : checked;
        const look = f.credit ? { ...pictured, credit: f.credit } : pictured;
        const lighter = low && low.sha256 !== f.sha256 ? this.checkedLook(board, slot, { kind: f.kind, sha256: low.sha256, level: '3d-low' }) : null;
        if (lighter) {
            return this.withLow({ ...look, low: { url: lighter.url, sha256: lighter.sha256 } }, f.kind, slot);
        }
        //  the hub's copy, where the board made none: only of a model it
        //  gave for `3d` (or said nothing of)
        return '3d-low' === f.level ? look : this.withLow(look, f.kind, slot);
    }

    //  A board's file |f| as a look for |slot|: checked for its kind the
    //  first time it's wanted, once kept (the check's outcome kept, and a
    //  model's cleaned copy); null until it's kept, or if it failed
    private checkedLook(board: string, slot: string, f: { kind: SlotKind; sha256: string; level?: string }): LookRef | null {
        const files = this.deps.files;
        if (!files || this.deps.blocked?.(f.sha256)) {
            return null;
        }
        //  by its level too, which sets the checker's ceilings
        const key = `${f.kind}:${f.level ?? ''}:${f.sha256}`;
        let c = this.checked.get(key);
        if (!c) {
            const body = files.read(f.sha256);
            if (!body) {
                return null; //  not kept yet: asked again next time
            }
            try {
                const look = passable(checkLook(f.kind, body, limitFor(this.deps.maxBytes(), f.kind, f.level), f.level));
                let path = files.path(f.sha256) ?? '';
                if ('model' === f.kind) {
                    //  the cleaned model, which is what's served
                    mkdirSync(this.dir, { recursive: true });
                    path = join(this.dir, look.sha256);
                    if (!existsSync(path)) {
                        keepWhole(path, look.body);
                    }
                }
                c = { sha256: look.sha256, mediaType: look.mediaType, path };
            } catch (e) {
                c = { failed: (e as Error).message };
                this.deps.log?.(`looks: ${board}'s ${slot} (${f.sha256.slice(0, 12)}) isn't used: ${c.failed}`);
            }
            this.checked.set(key, c);
        }
        if ('failed' in c || this.deps.blocked?.(c.sha256)) {
            return null;
        }
        return { url: assetUrl(c.sha256), sha256: c.sha256 };
    }

    //  The look for the first of |slots| filled, the board's layer before
    //  the hub's: so a board's "object" is worn before the hub's
    //  "object:<type>" by that board's objects
    //  A record's own model (an object's, world.object#model: a mob's
    //  look), kept and passed, as |slot|'s, with its credit; null until kept
    ownLook(board: string, own: { model: string; credit?: FileCredit; low?: { model: string; credit?: FileCredit } }, slot: string): LookRef | null {
        //  (at `3d`'s ceilings: the hub makes its own lighter copy for Low,
        //  where its maker gave none)
        const checked = this.checkedLook(board, slot, { kind: 'model', sha256: own.model, level: '3d' });
        const r = checked ? this.lowGiven(board, slot, checked, own.low) : null;
        return r && own.credit ? { ...r, credit: own.credit } : r;
    }

    //  |look| with its maker's lighter version |low| for 3D Low, checked at
    //  Low's ceilings, as it is, with its own credit where it has one; the
    //  hub's own copy where none was given, or until it's kept, or if it
    //  failed
    private lowGiven(board: string, slot: string, look: LookRef, low?: { model: string; credit?: FileCredit }): LookRef {
        const lighter = low && low.model !== look.sha256 ? this.checkedLook(board, slot, { kind: 'model', sha256: low.model, level: '3d-low' }) : null;
        return lighter
            ? { ...look, low: { url: lighter.url, sha256: lighter.sha256, ...(low!.credit ? { credit: low!.credit } : {}) } }
            : this.withLow(look, 'model', slot);
    }

    pick(board: string | null, slots: string[]): LookRef | null {
        if (board) {
            for (const slot of slots) {
                const r = this.boardLook(board, slot);
                if (r) {
                    return r;
                }
            }
        }
        for (const slot of slots) {
            const r = this.hubLook(slot);
            if (r) {
                return r;
            }
        }
        return null;
    }

    //  A look the hub offers people, by its hash
    offeredLook(sha256: string): LookRef | null {
        const f = this.deps.hub?.offered().find(o => o.sha256 === sha256);
        return f && !this.deps.blocked?.(f.sha256)
            ? this.withLow({ url: assetUrl(f.sha256), sha256: f.sha256, ...iconRef(f), ...(f.credit ? { credit: fileCredit(f.credit) } : {}) }, 'model', 'person')
            : null;
    }

    //  What someone wears (decision 13), by their choice (Profile.lookFrom)
    //  and the boards they confirmed: a board's person look, while they
    //  still confirm it and it offers one; one the hub offers, while it
    //  does; with no choice, their first confirmed board's that has one.
    //  Otherwise, or if what they chose has gone, the hub's default (null:
    //  the view's built-in figure). Their own node's look comes later.
    person(choice: string | null, boards: readonly string[]): LookRef | null {
        if (choice?.startsWith('offer:')) {
            return this.offeredLook(choice.slice(6)) ?? this.pick(null, ['person']);
        }
        if (choice?.startsWith('board:')) {
            const board = choice.slice(6);
            return (boards.includes(board) ? this.boardLook(board, 'person') : null) ?? this.pick(null, ['person']);
        }
        if (null === choice) {
            for (const board of boards) {
                const r = this.boardLook(board, 'person');
                if (r) {
                    return r;
                }
            }
        }
        return this.pick(null, ['person']);
    }

    //  A place's own looks: a board's room's own model and sound (|own|, by
    //  hash, from its record: decision 11), over its owner board's, over
    //  the hub's
    place(owner: string | null, own?: RoomOwn, chosen?: { floor?: { name: string; n: number }; walls?: { name: string; n: number }; scene?: { name: string; n: number } }): Record<string, LookRef> {
        const out: Record<string, LookRef> = {};
        for (const slot of PlaceSlots) {
            //  its builders' floor, walls and scene from the library (looks
            //  step c), over everything
            const pick = 'floor' === slot ? chosen?.floor : 'wall' === slot ? chosen?.walls : 'room' === slot ? chosen?.scene : undefined;
            const picked = pick ? ('room' === slot ? this.libraryLook(pick.name, pick.n, 'model', 'room') : this.libraryLook(pick.name, pick.n, 'picture')) : null;
            if (picked) {
                out[slot] = picked;
                continue;
            }
            const mine = owner && own && ('room' === slot || 'sound' === slot) ? own[slot] : undefined;
            //  (a model at `3d`'s ceilings: the hub makes its own lighter copy)
            const checked = mine ? this.checkedLook(owner!, slot, { kind: slotInfo(slot)!.kind, sha256: mine, ...('room' === slot ? { level: '3d' } : {}) }) : null;
            const theirs = !checked
                ? null
                : 'room' === slot
                  ? this.lowGiven(owner!, slot, checked, own?.roomLow ? { model: own.roomLow, ...(own.credits?.roomLow ? { credit: own.credits.roomLow } : {}) } : undefined)
                  : this.withLow(checked, slotInfo(slot)!.kind, slot);
            const credit = 'room' === slot || 'sound' === slot ? own?.credits?.[slot] : undefined;
            const r = (theirs && credit ? { ...theirs, credit } : theirs) ?? this.pick(owner, [slot]);
            if (r) {
                out[slot] = r;
            }
        }
        //  people's decks there (resource_node.md §1.2): the library's "deck",
        //  credited there, where it has one
        //  the first of its "cyberdeck - hovering" names (or its "deck"),
        //  and for those with hips, the first "cyberdeck - hip worn"
        const deck = this.firstLook(HoverDeck) ?? this.libraryLook('deck');
        if (deck) {
            out.deck = deck;
        }
        const hipDeck = this.firstLook(HipDeck);
        if (hipDeck) {
            out.hipDeck = hipDeck;
        }
        return out;
    }

    //  How the hub's copy of the served model |sha256| stands, for a look in
    //  |slot| (hub_cuts.ts state); null where the hub makes none
    cutState(sha256: string, slot: string): 'made' | 'fits' | 'failed' | 'waiting' | null {
        return this.deps.cuts?.state(sha256, classOfSlot(slot)) ?? null;
    }

    //  a served model's file packed, to send in its place (hub_cuts.ts)
    packedModel(sha256: string, path: string): string | null {
        return this.deps.cuts?.packedModel(sha256, path) ?? null;
    }

    //  A checked board look's file, to serve; null if it isn't one
    file(sha256: string): { path: string; type: string; packed?: string } | null {
        for (const c of this.checked.values()) {
            if (!('failed' in c) && c.sha256 === sha256 && c.path && !this.deps.blocked?.(sha256)) {
                return { path: c.path, type: c.mediaType };
            }
        }
        //  or the hub's own lighter copy of one
        if (this.deps.blocked?.(sha256)) {
            return null;
        }
        const cut = this.deps.cuts?.file(sha256);
        //  or one of a model's pictures, to paint with
        const taken = cut ? null : this.deps.textures?.file(sha256);
        return cut ?? (taken && !this.deps.blocked?.(taken.of) ? { path: taken.path, type: taken.type } : null);
    }

    //  Cleaned models whose board files are gone, let go
    prune(): void {
        const files = this.deps.files;
        const live = new Set<string>();
        for (const [key, c] of this.checked) {
            //  the key is kind:level:hash
            const raw = key.slice(key.lastIndexOf(':') + 1);
            if (!files?.has(raw)) {
                this.checked.delete(key);
            } else if (!('failed' in c)) {
                live.add(c.sha256);
            }
        }
        //  the hub's copies of models neither checked here nor the hub's
        //  own (hub_cuts.ts lets them go once a while unwanted too)
        this.deps.cuts?.prune(sha256 => live.has(sha256) || !!this.deps.hub?.file(sha256));
        this.deps.textures?.prune(sha256 => !!this.deps.hub?.withFile(sha256).length);
        let kept: string[] = [];
        try {
            kept = readdirSync(this.dir);
        } catch {
            return;
        }
        for (const f of kept) {
            if (/^[0-9a-f]{64}$/.test(f) && !live.has(f)) {
                rmSync(join(this.dir, f), { force: true });
            }
        }
    }
}
