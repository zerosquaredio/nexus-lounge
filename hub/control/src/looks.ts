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
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HubError } from './errors.ts';
import { checkGlb, LightBudget } from './gltf.ts';
import { pictureSize, PictureTypes } from './pictures.ts';
import type { FileKind } from './config.ts';
import type { BoardFiles } from './board_files.ts';
import type { RoomOwn } from './board_places.ts';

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
} as const satisfies Record<string, SlotInfo>;

export type BaseSlot = keyof typeof Slots;
export const SlotNames = Object.keys(Slots) as BaseSlot[];

//  A slot's name: one of the list, or "object:<type>" for objects of one
//  type, which falls back to "object"
export const SlotRe = new RegExp(`^(?:${SlotNames.join('|')}|object:[a-z0-9][a-z0-9-]{0,31})$`);

export function slotInfo(slot: string): SlotInfo | null {
    if (!SlotRe.test(slot)) {
        return null;
    }
    return Slots[(slot.startsWith('object:') ? 'object' : slot) as BaseSlot];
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
export const MaxOffered = 12;

export interface CheckedLook {
    body: Buffer;
    sha256: string;
    mediaType: string;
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
export function checkLook(kind: SlotKind, body: Buffer, maxBytes: number): CheckedLook {
    if (body.length > maxBytes) {
        throw new HubError(
            'too_large',
            `It's ${body.length} bytes, more than the ${maxBytes} a ${kind} may be here.`
        );
    }
    if ('model' === kind) {
        const checked = checkGlb(body, { ...LightBudget, fileBytes: maxBytes });
        return { body: checked.cleaned, sha256: checked.sha256, mediaType: 'model/gltf-binary' };
    }
    if ('picture' === kind) {
        const size = pictureSize(body);
        if (!size) {
            throw new HubError('bad_picture', 'A picture here is a PNG or a JPEG.');
        }
        if (
            size.width < 1 ||
            size.height < 1 ||
            size.width > MaxPictureSide ||
            size.height > MaxPictureSide
        ) {
            throw new HubError('bad_picture', `A picture here is at most ${MaxPictureSide} pixels a side.`);
        }
        return { body, sha256: sha(body), mediaType: PictureTypes[size.type] };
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

export interface LookFile {
    sha256: string;
    size: number;
    kind: SlotKind;
    mediaType: string;
    //  what the admin called it (the file's name, or --name), for the list
    name: string;
    setAt: string;
}

export interface OfferedLook extends LookFile {
    //  shown to people choosing on /me
    title: string;
}

interface State {
    slots: Record<string, LookFile>;
    offered: OfferedLook[];
}

//  What the hub's defaults say of themselves, in its public manifest: the
//  same shape as a board's leaf.manifest, every file for a slot, and the
//  looks it offers people
export interface DefaultsManifest {
    slots: Record<string, { kind: SlotKind; about: string }>;
    files: { sha256: string; size: number; kind: FileKind; mediaType: string; for: string; url: string }[];
    offered: { sha256: string; size: number; title: string; url: string }[];
}

export const assetUrl = (sha256: string): string => `/assets/${sha256}`;

const ReadEveryMs = 2000;

//  The hub's own looks: its default for each slot and the looks it offers
//  people. One instance in the hub, which reads looks.json again when it
//  changes; another in hubctl, which writes it.
export class HubLooks {
    private state: State = { slots: {}, offered: [] };
    private mtime = -1;
    private checkedAt = -Infinity;

    readonly dir: string;
    private readonly maxBytes: () => Record<SlotKind, number>;
    private readonly now: () => number;

    constructor(dir: string, maxBytes: () => Record<SlotKind, number>, now: () => number = Date.now) {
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
            this.state = { slots: {}, offered: [] };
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
            this.state = { slots, offered };
            this.mtime = mtime;
        } catch {
            //  half-written, or spoiled: keep what was read last
        }
    }

    private save(): void {
        mkdirSync(this.dir, { recursive: true });
        const tmp = `${this.indexPath}.tmp`;
        writeFileSync(tmp, `${JSON.stringify(this.state, null, 2)}\n`);
        renameSync(tmp, this.indexPath);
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
        writeFileSync(`${p}.tmp`, checked.body);
        renameSync(`${p}.tmp`, p);
    }

    //  files no slot or offer names any more
    private prune(): void {
        const named = new Set([...Object.values(this.state.slots), ...this.state.offered].map(f => f.sha256));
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
    set(slot: string, body: Buffer, name: string): LookFile {
        const info = slotInfo(slot);
        if (!info) {
            throw new HubError(
                'usage',
                `"${slot}" isn't a slot. The slots: ${SlotNames.join(', ')}, and object:<type>.`
            );
        }
        const checked = checkLook(info.kind, body, this.maxBytes()[info.kind]);
        this.keep(checked);
        this.load(true);
        const file: LookFile = {
            sha256: checked.sha256,
            size: checked.body.length,
            kind: info.kind,
            mediaType: checked.mediaType,
            name: name.slice(0, 100),
            setAt: new Date(this.now()).toISOString(),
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
    offer(body: Buffer, title: string, name: string): OfferedLook {
        const text = title.trim().replace(/\s+/g, ' ');
        if (!text || text.length > 40 || /[\p{Cc}\p{Cf}]/u.test(text)) {
            throw new HubError('usage', 'A look offered needs a --title of 1 to 40 characters.');
        }
        this.load(true);
        const checked = checkLook('model', body, this.maxBytes().model);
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
        const f =
            Object.values(this.state.slots).find(x => x.sha256 === sha256) ??
            this.state.offered.find(x => x.sha256 === sha256);
        return f ? { path: this.path(sha256), type: f.mediaType } : null;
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
            })),
        };
    }
}

//  The hub's limits for its own looks: the board files' sizes, which the
//  admin sets in hub.json
export function lookLimits(maxBytes: Record<FileKind, number>): Record<SlotKind, number> {
    return { model: maxBytes.model, picture: maxBytes.picture, sound: maxBytes.sound };
}

//  ---- the layers, as the world draws them ----

//  A look as the world is told it: where the hub serves its file
export interface LookRef {
    url: string;
    sha256: string;
    //  who made it, for a room's own model or sound that says (its
    //  record's modelCredit or soundCredit)
    credit?: FileCredit;
}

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
    slotsOf: (board: string) => Record<string, { sha256: string; kind: SlotKind }>;
    //  a file the admin blocked (asset_blocks.ts), by the hash it was
    //  offered by or the one it's served by
    blocked?: (sha256: string) => boolean;
    maxBytes: () => Record<SlotKind, number>;
    log?: (line: string) => void;
}

type Checked = { sha256: string; mediaType: string; path: string } | { failed: string };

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

    constructor(deps: WorldLooksDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
    }

    private hubLook(slot: string): LookRef | null {
        const f = this.deps.hub?.slots()[slot];
        return f && !this.deps.blocked?.(f.sha256) ? { url: assetUrl(f.sha256), sha256: f.sha256 } : null;
    }

    //  |board|'s own look for |slot|, if its file is kept and passed
    boardLook(board: string, slot: string): LookRef | null {
        const f = this.deps.slotsOf(board)[slot];
        return f ? this.checkedLook(board, slot, f) : null;
    }

    //  A board's file |f| as a look for |slot|: checked for its kind the
    //  first time it's wanted, once kept (the check's outcome kept, and a
    //  model's cleaned copy); null until it's kept, or if it failed
    private checkedLook(board: string, slot: string, f: { kind: SlotKind; sha256: string }): LookRef | null {
        const files = this.deps.files;
        if (!files || this.deps.blocked?.(f.sha256)) {
            return null;
        }
        const key = `${f.kind}:${f.sha256}`;
        let c = this.checked.get(key);
        if (!c) {
            const body = files.read(f.sha256);
            if (!body) {
                return null; //  not kept yet: asked again next time
            }
            try {
                const look = checkLook(f.kind, body, this.deps.maxBytes()[f.kind]);
                let path = files.path(f.sha256) ?? '';
                if ('model' === f.kind) {
                    //  the cleaned model, which is what's served
                    mkdirSync(this.dir, { recursive: true });
                    path = join(this.dir, look.sha256);
                    if (!existsSync(path)) {
                        writeFileSync(`${path}.tmp`, look.body);
                        renameSync(`${path}.tmp`, path);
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
        return f && !this.deps.blocked?.(f.sha256) ? { url: assetUrl(f.sha256), sha256: f.sha256 } : null;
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
    place(owner: string | null, own?: RoomOwn): Record<string, LookRef> {
        const out: Record<string, LookRef> = {};
        for (const slot of PlaceSlots) {
            const mine = owner && own && ('room' === slot || 'sound' === slot) ? own[slot] : undefined;
            const theirs = mine ? this.checkedLook(owner!, slot, { kind: slotInfo(slot)!.kind, sha256: mine }) : null;
            const credit = 'room' === slot || 'sound' === slot ? own?.credits?.[slot] : undefined;
            const r = (theirs && credit ? { ...theirs, credit } : theirs) ?? this.pick(owner, [slot]);
            if (r) {
                out[slot] = r;
            }
        }
        return out;
    }

    //  A checked board look's file, to serve; null if it isn't one
    file(sha256: string): { path: string; type: string } | null {
        for (const c of this.checked.values()) {
            if (!('failed' in c) && c.sha256 === sha256 && c.path && !this.deps.blocked?.(sha256)) {
                return { path: c.path, type: c.mediaType };
            }
        }
        return null;
    }

    //  Cleaned models whose board files are gone, let go
    prune(): void {
        const files = this.deps.files;
        const live = new Set<string>();
        for (const [key, c] of this.checked) {
            const raw = key.slice(key.indexOf(':') + 1);
            if (!files?.has(raw)) {
                this.checked.delete(key);
            } else if (!('failed' in c)) {
                live.add(c.sha256);
            }
        }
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
