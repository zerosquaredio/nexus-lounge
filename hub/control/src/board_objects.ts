//  Live objects BBSes publish from their own accounts (build spec of the
//  live object slice, §3, stage 3). An object is a record of its own
//  (<nsidPrefix>.object): a title, the program it runs (by the hash of the
//  program's module, and the record that publishes it), that program's
//  input, and how often it updates. A program is an asset.item record of
//  form "program": its module, then its source, one version for each file
//  (build spec of the source check, decision 1), and its manifest beside
//  them.
//
//  The hub reads objects from every active BBS linked to its account here,
//  showing those of BBSes compute.owners doesn't name (nor a grant) static
//  (build_board_manifest.md, decision 9); for the rest, fetches each
//  program they name from its own
//  account, wherever that is, checking it by hash; and keeps the module
//  and its source on disk. Only programs on the admin's vetted list
//  (compute.programs) are run, so a program found elsewhere is only ever
//  one the admin chose. A blocked program (by its hash, as any asset is
//  blocked) or a refused account takes its objects with it. Records that
//  are gone are withdrawn. Each BBS has a count of objects
//  (compute.perOwner.objects), and the hub a count in all (maxObjects).
//
//  A program's values may be of a type its board defines (build_board_types.md):
//  the hub then takes that type too, from the account that publishes it,
//  checked by hash, and keeps a copy, so its objects keep working if its
//  author deletes it. Which boards' objects may use board types, and
//  which types, is the admin's (compute.boardTypes, compute.types).
//
//  Running them is the scheduler's (stage 4); this only says what there is.

import { mobRecordOf, type MobRecord } from './mobs.ts';
import { recordSets } from './groups.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AtClient } from './atproto.ts';
import { fileOrBlob, NotKeptYet, type BoardFiles } from './board_files.ts';
import type { HubConfig } from './config.ts';
import type { Bbs } from './registry.ts';
import type { Build } from './source_check.ts';
import {
    boardTypeOf,
    compareTypes,
    MaxTypeBytes,
    plain,
    tagsOf,
    typeFileOf,
    type Comparison,
    type KeptType,
    type TypeFile,
} from './board_types.ts';
import { ratingOf } from './listing.ts';
import { configGrants, type Grants } from './compute_grants.ts';
import { actionsOf, type ActionSpec } from './object_actions.ts';
import { MaxMoreTypes, TypeNames } from './object_types.ts';
import { checkProgram, type CheckedProgram } from './wasm_meter.ts';
import { isFinal, recordNames } from './nsids.ts';
import { objectFromFinal, typeFromFinal } from './final_shapes.ts';
import { BoardFollower } from './follower.ts';
import { clean, obj } from './input.ts';
import { creditOf as fileCreditOf, fileRefOf } from './board_places.ts';
import { MaxModelHeight, MinModelHeight, type FileCredit } from './looks.ts';
import { creditOf, licenceOf, namedFile, type NamedFile } from './asset_record.ts';

export const MaxModuleBytes = 1024 * 1024;
//  a program's source, all its files together
export const MaxSourceBytes = 256 * 1024;
export const MaxSourceFiles = 7;
//  a source file's name: a plain file name, no directories
const SourceNameRe = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
export const MaxInputBytes = 1024;
//  the shared value types the hub knows (compute spec §1.1;
//  build_value_types.md §2)
export const ValueTypes = TypeNames;
//  a file that failed is not fetched again for this long
//  a kept program's record is read again at the hourly read once this
//  long has passed, to see whether its publisher changed it (more source
//  files, a new action), and soon after its publisher's records change
const RecheckMs = 50 * 60 * 1000;
//  a BBS's records are read no more often than this
const HostRe = /^(?=.{1,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

export interface BoardObjectsDeps {
    //  boards' files kept by the hub (board_files.ts): taken from there
    //  before any blob, once a board serves them itself
    files?: BoardFiles | null;
    config: HubConfig;
    list: () => Bbs[];
    at: AtClient | null;
    //  whether a BBS's account is linked to it here (its listing names it)
    linked: (bbs: Bbs) => boolean;
    blocked?: (sha256: string) => boolean;
    refused?: (did: string) => boolean;
    log?: (line: string) => void;
    now?: () => number;
    //  the admin's settings (compute_grants.ts); hub.json's alone if not given
    grants?: Grants;
    //  the hub's own DID, for its own objects (space.mobs): did:web of its
    //  domain unless given
    hubDid?: string;
}

//  The keeper the hub's own objects are kept under: a name no BBS can have
//  (rules.ts reserves it)
export const HubKeeper = 'hub';

type Named = NamedFile;

type Json = Record<string, unknown>;
//  text from outside: trimmed, cut short, and without control or direction
//  characters
const str = (v: unknown, max: number): string | undefined => clean(v, max);

//  An object's record, as the hub reads it
export interface ObjectRecord {
    title: string;
    program: { sha256: string; did: string; rkey: string };
    input: unknown;
    interval: number; //  seconds, within the hub's limits
    //  false when the record gives no interval: an object whose program
    //  has actions then runs only when someone acts (build_object_actions.md §2)
    timed: boolean;
    look: Look;
    //  a mob's (build_mobs.md §2): it moves
    mob?: MobRecord;
    //  who may use each of its actions, as sets of people, where its record
    //  says (build_groups.md stage 3), in place of its program's level
    who?: Record<string, string[]>;
    //  where it may run, in order (build_board_manifest.md decision 10):
    //  "own", its board's own compute (a node), and "hub", this hub; none
    //  given is ["hub"], and none this hub knows is [], nowhere here
    run?: RunPlace[];
    //  its own model, by hash, and who made it (world.object#model): a
    //  mob's look, drawn for it in place of its board's
    own?: OwnModel;
    //  run on its timer even while no one is in its room (world.object
    //  #keepRunning); else paused then, as a mob never is (live_objects.ts)
    keepRunning?: true;
}

//  (a board's: its file by hash, with the record's credit; the hub's own
//  mobs: a model in the hub's library, by name and variant, its credit
//  the library's)
//  (heightCm: how tall it's drawn, whatever its file says, H46)
export type OwnModel = { model: string; credit?: FileCredit; low?: { model: string; credit?: FileCredit }; heightCm?: number } | { library: string; variant?: number };

export type RunPlace = 'own' | 'hub';
const RunPlaces: readonly string[] = ['own', 'hub'];

//  How an object is drawn: a badge, or a grid (build_object_actions.md
//  §6.3), a board drawn from its values, for a type that has one (chess);
//  any other look, or none, is a badge
export type Look = 'badge' | 'grid';

//  A record, if it is an object the hub can take: a program named by its
//  hash and by an asset.item record keyed by that hash, an input of at
//  most MaxInputBytes as JSON, and an interval no shorter than
//  |minInterval| (a shorter one is raised to it) and no longer than a day
export function objectRecordOf(
    value: unknown,
    nsidPrefix: string,
    minInterval: number,
    did = ''
): ObjectRecord | null {
    const final = isFinal(nsidPrefix) ? objectFromFinal(value) : value;
    if (null === final) {
        return null;
    }
    const v = obj(final);
    //  a mob the hub can't take isn't taken at all
    const mob = mobRecordOf(v.mob, did);
    if (null === mob) {
        return null;
    }
    const program = obj(v.program);
    const sha256 = program.sha256;
    const uri = 'string' === typeof program.uri ? program.uri : '';
    const m = /^at:\/\/(did:[a-z]+:[a-zA-Z0-9._:%-]{1,200})\/([a-zA-Z0-9.-]{1,200})\/([0-9a-f]{64})$/.exec(
        uri
    );
    if (
        'string' !== typeof sha256 ||
        !/^[0-9a-f]{64}$/.test(sha256) ||
        !m ||
        m[2] !== recordNames(nsidPrefix).asset ||
        m[3] !== sha256
    ) {
        return null;
    }
    const input = v.input ?? {};
    if ('object' !== typeof input || null === input || Array.isArray(input)) {
        return null;
    }
    if (Buffer.byteLength(JSON.stringify(input)) > MaxInputBytes) {
        return null;
    }
    let who: Record<string, string[]> | undefined;
    if (undefined !== v.who) {
        const given = obj(v.who);
        if (v.who !== given || Object.keys(given).length > 20) {
            return null;
        }
        who = {};
        for (const [name, sets] of Object.entries(given)) {
            const checked = /^[a-z][a-z0-9-]{0,23}$/.test(name) ? recordSets(sets, did) : null;
            if (!checked) {
                return null;
            }
            who[name] = checked;
        }
    }
    let run: RunPlace[] | undefined;
    if (undefined !== v.run) {
        if (!Array.isArray(v.run) || v.run.length > 4) {
            return null;
        }
        run = [...new Set(v.run.filter((p): p is RunPlace => 'string' === typeof p && RunPlaces.includes(p)))];
    }
    //  its own model, where the record names one as it should (one that
    //  doesn't is left out, the object taken as without it)
    const model = fileRefOf(v.model, 'model/gltf-binary');
    const credit = fileCreditOf(v.modelCredit);
    //  and its maker's lighter version for 3D Low, only with it
    const lowModel = model ? fileRefOf(v.modelLow, 'model/gltf-binary') : undefined;
    const lowCredit = lowModel ? fileCreditOf(v.modelLowCredit) : undefined;
    const low = lowModel ? { model: lowModel, ...(lowCredit ? { credit: lowCredit } : {}) } : undefined;
    //  how tall it's drawn (H46), where the record says: else as its file is
    const heightCm = Number.isInteger(v.heightCm) && (v.heightCm as number) >= MinModelHeight && (v.heightCm as number) <= MaxModelHeight ? (v.heightCm as number) : undefined;
    const own: OwnModel | undefined = model ? { model, ...(credit ? { credit } : {}), ...(low ? { low } : {}), ...(heightCm ? { heightCm } : {}) } : undefined;
    const asked = Number.isInteger(v.interval) ? (v.interval as number) : minInterval;
    return {
        title: str(v.title, 60) ?? 'A live object',
        program: { sha256, did: m[1]!, rkey: m[3]! },
        input,
        interval: Math.min(86400, Math.max(minInterval, asked)),
        timed: undefined !== v.interval,
        look: 'grid' === obj(v.look).kind ? 'grid' : 'badge',
        ...(mob ? { mob } : {}),
        ...(who && Object.keys(who).length ? { who } : {}),
        ...(run ? { run } : {}),
        ...(own ? { own } : {}),
        ...(true === v.keepRunning ? { keepRunning: true as const } : {}),
    };
}

//  A source file, named
export type SourceFile = Named & { name: string };

//  A program's record, as the hub reads it
export interface ProgramRecord {
    module: Named;
    sources: SourceFile[];
    name: string;
    licence: { id: string; url?: string };
    credit: { author?: string };
    description: { short: string };
    //  from its manifest: the sites it reads, the values it sets, and the
    //  credit its data needs wherever it shows (each a text and a link)
    fetch: string[];
    values: string;
    //  the other types it sets, under their names (build_value_types.md §2.2)
    moreValues: string[];
    dataCredit: { text: string; url: string }[];
    //  what people may do with its objects (build_object_actions.md §2)
    actions: ActionSpec[];
    //  how it's built from its source, if its manifest says (shape only:
    //  source_check.ts decides whether the hub will build it)
    build?: Build;
}

//  A manifest's "build", if it has the shape of one
function buildOf(value: unknown, names: string[]): Build | undefined {
    const b = obj(value);
    const options = Array.isArray(b.options) ? b.options : [];
    if (
        'string' !== typeof b.compiler ||
        b.compiler.length > 64 ||
        'string' !== typeof b.entry ||
        !names.includes(b.entry) ||
        options.length > 32 ||
        options.some(o => 'string' !== typeof o || o.length > 200)
    ) {
        return undefined;
    }
    return { compiler: b.compiler, entry: b.entry, options: options as string[] };
}

//  A record, if it is a program the hub can take: keyed by its module's
//  hash, with its source (one to seven files, each named, 256 KB together),
//  and a manifest naming the sites it reads (host names, at most 8) and a
//  value type: one the hub knows, or a board type by its address. A source
//  of one file published before files were named is called "source".
export function programRecordOf(rkey: string, value: unknown): ProgramRecord | null {
    const v = obj(value);
    const versions = Array.isArray(v.versions) ? v.versions.slice(0, 8).map(obj) : [];
    const first = versions[0] ?? {};
    if ('program' !== first.form) {
        return null;
    }
    //  more versions than a record holds: not one to read in part
    if (Array.isArray(v.versions) && v.versions.length > 8) {
        return null;
    }
    const module = namedFile(first, MaxModuleBytes, 'application/wasm');
    const sourceVersions = versions.slice(1).filter(version => 'source' === version.form);
    if (!module || module.sha256 !== rkey || !sourceVersions.length) {
        return null;
    }
    const sources: SourceFile[] = [];
    for (const version of sourceVersions.slice(0, MaxSourceFiles)) {
        const file = namedFile(version, MaxSourceBytes, 'text/plain');
        const name = undefined === version.name && 1 === sourceVersions.length ? 'source' : version.name;
        if (
            !file ||
            'string' !== typeof name ||
            !SourceNameRe.test(name) ||
            sources.some(s => s.name === name)
        ) {
            return null;
        }
        sources.push({ ...file, name });
    }
    if (
        sourceVersions.length > MaxSourceFiles ||
        sources.reduce((n, s) => n + s.size, 0) > MaxSourceBytes
    ) {
        return null;
    }
    const manifest = obj(v.manifest);
    const fetch = Array.isArray(manifest.fetch) ? manifest.fetch : [];
    if (fetch.length > 8 || fetch.some(h => 'string' !== typeof h || !HostRe.test(h))) {
        return null;
    }
    if (
        'string' !== typeof manifest.values ||
        (!ValueTypes.includes(manifest.values) && !boardTypeOf(manifest.values))
    ) {
        return null;
    }
    const more = undefined === manifest.moreValues ? [] : manifest.moreValues;
    if (
        !Array.isArray(more) ||
        more.length > MaxMoreTypes ||
        more.some(
            t =>
                'string' !== typeof t ||
                (!ValueTypes.includes(t) && !boardTypeOf(t)) ||
                t === manifest.values
        ) ||
        new Set(more).size !== more.length
    ) {
        return null;
    }
    const actions = actionsOf(manifest.actions);
    if (!actions) {
        return null;
    }
    const credits = Array.isArray(manifest.credit) ? manifest.credit.slice(0, 3).map(obj) : [];
    const dataCredit: { text: string; url: string }[] = [];
    for (const c of credits) {
        const text = str(c.text, 80);
        const link = str(c.url, 512);
        if (!text || !link || !/^https:\/\/[^\s"'<>]+$/.test(link)) {
            return null;
        }
        dataCredit.push({ text, url: link });
    }
    const name = str(v.name, 80) ?? 'A program';
    return {
        module,
        sources,
        name,
        licence: licenceOf(v, false),
        credit: creditOf(v, false),
        description: { short: str(obj(v.description).short, 300) ?? name },
        fetch: [...new Set((fetch as string[]).map(h => h.toLowerCase()))],
        values: manifest.values as string,
        moreValues: more as string[],
        dataCredit,
        actions,
        ...(() => {
            const build = buildOf(manifest.build, sources.map(s => s.name));
            return build ? { build } : {};
        })(),
    };
}

//  A record, if it is a board type the hub can take (build_board_types.md):
//  an asset.item of kind "type" keyed by the hash of its one version, a
//  JSON file of at most MaxTypeBytes. The file itself is read apart.
export interface TypeRecord {
    file: Named;
    name: string;
    description: string;
    tags: string[];
    rating: KeptType['rating'];
    licence: KeptType['licence'];
    credit: KeptType['credit'];
    basedOn?: string;
}
export function typeRecordOf(rkey: string, value: unknown, nsidPrefix = ''): TypeRecord | null {
    const v = obj(isFinal(nsidPrefix) ? typeFromFinal(value) : value);
    const versions = Array.isArray(v.versions) ? v.versions.map(obj) : [];
    const first = versions[0] ?? {};
    if ('type' !== v.kind || 'type' !== first.form || versions.length > 8) {
        return null;
    }
    const file = namedFile(first, MaxTypeBytes, 'application/json');
    if (!file || file.sha256 !== rkey) {
        return null;
    }
    const source = str(obj(v.source).uri, 600);
    const name = plain(v.name, 60) ?? 'A type';
    return {
        file,
        name,
        description: plain(obj(v.description).short, 300) ?? name,
        tags: tagsOf(v.themes),
        rating: ratingOf(v),
        licence: licenceOf(v, false),
        credit: creditOf(v, false),
        ...(source && /^at:\/\/[A-Za-z0-9._:%/-]+$/.test(source) ? { basedOn: source } : {}),
    };
}

//  What a kept type has from its record, and from its file
function recordPart(r: TypeRecord): Omit<KeptType, 'sha256' | 'did' | 'cid' | 'version' | 'category' | 'fields'> {
    return {
        name: r.name,
        description: r.description,
        tags: r.tags,
        rating: r.rating,
        licence: r.licence,
        credit: r.credit,
        ...(r.basedOn ? { basedOn: r.basedOn } : {}),
    };
}
const typePart = (t: KeptType) => ({
    version: t.version,
    category: t.category,
    fields: t.fields,
    ...(t.showsAs ? { showsAs: t.showsAs } : {}),
    ...(t.follows ? { follows: t.follows } : {}),
    ...(t.newer ? { newer: t.newer } : {}),
});

//  A program the hub keeps: its module and source are files on disk, named
//  by their hashes
export interface KeptProgram {
    sha256: string; //  its module's, as published (the hub meters a copy)
    did: string; //     the account that publishes it
    cid: string; //     its record's version
    name: string;
    licence: ProgramRecord['licence'];
    credit: ProgramRecord['credit'];
    description: ProgramRecord['description'];
    fetch: string[];
    values: string;
    moreValues: string[];
    dataCredit: ProgramRecord['dataCredit'];
    actions: ActionSpec[];
    //  its source's files, by name and hash, in the order published
    sources: { name: string; sha256: string }[];
    bytes: number; //   of all its files
    build?: Build;
}

//  A program as kept before sources had several files, or objects several
//  types
type OlderKeptProgram = Omit<KeptProgram, 'sources' | 'moreValues' | 'actions'> & {
    source?: string;
    sources?: KeptProgram['sources'];
    moreValues?: string[];
    actions?: ActionSpec[];
};

//  An object the hub keeps
export interface KeptObject {
    bbs: string;
    did: string;
    rkey: string;
    cid: string;
    title: string;
    program: string; //  its program's module hash
    input: unknown;
    interval: number;
    //  false: it runs only when someone acts, if its program has actions
    //  (kept before actions: timed)
    timed?: boolean;
    look: Look;
    mob?: MobRecord;
    who?: Record<string, string[]>;
    //  as its record says (ObjectRecord.run); none: ["hub"]
    run?: RunPlace[];
    own?: OwnModel;
    //  as its record says (ObjectRecord.keepRunning)
    keepRunning?: true;
}

//  Where an object runs now, and why not when it doesn't (decisions 9
//  and 10): on this hub; static, its look frozen; or waiting for its
//  board's own compute
export type Running = { runs: 'hub' } | { runs: 'static' | 'waiting'; note: string };

export class BoardObjects {
    deps: BoardObjectsDeps;
    dir: string;
    log: (line: string) => void;
    now: () => number;
    //  by keyOf(bbs, rkey)
    kept = new Map<string, KeptObject>();
    //  by module hash
    programs = new Map<string, KeptProgram>();
    //  board types its programs' values are of, by their files' hashes
    types = new Map<string, KeptType>();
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
    private checked = new Map<string, CheckedProgram>();
    //  when each kept program's record was last read, by module hash
    private programRead = new Map<string, number>();

    constructor(deps: BoardObjectsDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        this.follow = new BoardFollower({ name: 'board objects', list: () => this.deps.list(), now: () => this.now(), log: line => this.log(line) });
        mkdirSync(join(dir, 'files'), { recursive: true });
        const read = <T>(name: string): T[] => {
            const path = join(dir, name);
            return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T[]) : [];
        };
        for (const { source, ...p } of read<OlderKeptProgram>('programs.json')) {
            this.programs.set(p.sha256, {
                ...p,
                moreValues: p.moreValues ?? [],
                actions: p.actions ?? [],
                sources: p.sources ?? (source ? [{ name: 'source', sha256: source }] : []),
            });
        }
        for (const o of read<KeptObject>('objects.json')) {
            this.kept.set(keyOf(o.bbs, o.rkey), o);
        }
        for (const t of read<KeptType>('types.json')) {
            this.types.set(t.sha256, t);
        }
    }

    get settings() {
        return this.deps.config.compute;
    }

    get grants(): Grants {
        return this.deps.grants ?? configGrants(this.settings);
    }

    //  The hub itself, as the keeper of its own objects
    hubBbs(): Bbs {
        return {
            name: HubKeeper,
            kind: 'bbs',
            sysopDid: '',
            bbsDid: this.deps.hubDid ?? `did:web:${this.deps.config.domain}`,
            state: 'active',
            stateReason: null,
            createdAt: '',
            webPort: 0,
            wsPort: 0,
            connected: true,
            lastConnectedAt: null,
            lastDisconnectedAt: null,
        };
    }

    //  whether the hub takes objects from this BBS at all, to show: every
    //  active board's, those of boards not let run any here shown static
    //  (decision 9)
    taken(bbs: Bbs): boolean {
        if (HubKeeper === bbs.name) {
            return this.settings.enabled;
        }
        return this.settings.enabled && 'active' === bbs.state && !(bbs.bbsDid && (this.deps.refused?.(bbs.bbsDid) ?? false));
    }

    //  whether the hub runs objects of this BBS (compute.owners, or a grant)
    allowed(bbs: Bbs): boolean {
        return this.taken(bbs) && (HubKeeper === bbs.name || this.grants.objectsFor(bbs.name));
    }

    isBlocked(sha256: string): boolean {
        return this.deps.blocked?.(sha256) ?? false;
    }

    //  whether a program kept may run: vetted by the admin, neither it nor
    //  any of its source blocked, and its publisher not refused
    runnable(sha256: string): boolean {
        const p = this.programs.get(sha256);
        return (
            !!p &&
            this.grants.programApproved(sha256) &&
            !this.isBlocked(sha256) &&
            !p.sources.some(s => this.isBlocked(s.sha256)) &&
            !(this.deps.refused?.(p.did) ?? false)
        );
    }

    //  The board type a program's values are of, if they are of one
    typeOf(sha256: string): KeptType | null {
        const p = this.programs.get(sha256);
        return p ? this.typeAt(p.values) : null;
    }

    //  A kept board type by its address, or null (a shared type's name, or
    //  one not kept)
    typeAt(address: string): KeptType | null {
        const ref = boardTypeOf(address);
        return ref ? (this.types.get(ref.sha256) ?? null) : null;
    }

    //  The board types a program's values are of, first and others, by
    //  address (build_board_types.md §8)
    boardAddresses(sha256: string): string[] {
        const p = this.programs.get(sha256);
        return p ? [p.values, ...p.moreValues].filter(v => boardTypeOf(v)) : [];
    }

    //  Whether |bbs|'s objects may use |t| here: the BBS named in
    //  compute.boardTypes (and the type approved, where it must be), the
    //  type neither blocked nor its publisher refused, and rated as the hub
    //  shows (value types §5.2)
    typeAllowed(bbs: Bbs, t: KeptType): boolean {
        //  the hub's own objects: any type the hub keeps (it came with a
        //  program the admin approved), as any, not blocked and rated
        const mode = HubKeeper === bbs.name ? 'free' : this.grants.typesFor(bbs.name);
        return (
            ('free' === mode || ('approve' === mode && this.grants.typeApproved(t.sha256))) &&
            !this.isBlocked(t.sha256) &&
            !(this.deps.refused?.(t.did) ?? false) &&
            this.deps.config.directory.ratings.includes(t.rating)
        );
    }

    //  The objects to run and show now: their BBS still taken from and
    //  linked here, their program runnable, and a board type theirs may
    //  use, at most perOwner.types of them a board; at most maxObjects, in
    //  the order taken
    objects(): KeptObject[] {
        const bbses = new Map(this.deps.list().map(bbs => [bbs.name, bbs]));
        bbses.set(HubKeeper, this.hubBbs());
        const typesOf = new Map<string, Set<string>>();
        return [...this.kept.values()]
            .filter(o => {
                const bbs = bbses.get(o.bbs);
                const linked = !!bbs && (HubKeeper === bbs.name || this.deps.linked(bbs));
                if (!bbs || !this.allowed(bbs) || !linked || !this.runnable(o.program) || !(o.run ?? ['hub']).includes('hub')) {
                    return false;
                }
                const addresses = this.boardAddresses(o.program);
                if (!addresses.length) {
                    return true;
                }
                const types = addresses.map(a => this.typeAt(a));
                if (types.some(t => !t || !this.typeAllowed(bbs, t))) {
                    return false;
                }
                const used = typesOf.get(bbs.name) ?? new Set<string>();
                const more = new Set(types.map(t => t!.sha256).filter(sha => !used.has(sha)));
                if (used.size + more.size > this.settings.perOwner.types) {
                    return false;
                }
                typesOf.set(bbs.name, new Set([...used, ...more]));
                return true;
            })
            .slice(0, this.settings.maxObjects);
    }

    //  Where |o| runs, from its record's "run" and the hub's say (decisions
    //  9 and 10): on the hub when it asks for the hub and the hub runs it
    //  (objects()); else, when it asks for its board's own compute, waiting
    //  for that, which boards can't offer yet (nodes' compute, H24); else
    //  static, saying why
    running(o: KeptObject, runs: ReadonlySet<KeptObject> = new Set(this.objects())): Running {
        if (runs.has(o)) {
            return { runs: 'hub' };
        }
        const run = o.run ?? ['hub'];
        if (run.includes('own')) {
            return { runs: 'waiting', note: "waiting for its board's compute" };
        }
        if (!run.includes('hub')) {
            return { runs: 'static', note: 'it runs nowhere this hub knows of' };
        }
        if (HubKeeper !== o.bbs && !this.grants.objectsFor(o.bbs)) {
            return { runs: 'static', note: "its board doesn't run objects on this hub" };
        }
        const p = this.programs.get(o.program);
        if (!this.grants.programApproved(o.program)) {
            return { runs: 'static', note: "its program isn't approved here" };
        }
        if (!p) {
            return { runs: 'static', note: "its program isn't here yet" };
        }
        if (!this.runnable(o.program)) {
            return { runs: 'static', note: 'its program is blocked here' };
        }
        return { runs: 'static', note: "this hub doesn't run it: its type isn't allowed, or the hub runs as many as it will" };
    }

    //  The objects shown but not run here (static, or waiting for their
    //  board's compute), with why: their board's objects taken here and
    //  linked, and their program not blocked
    resting(): { object: KeptObject; running: Running }[] {
        const bbses = new Map(this.deps.list().map(bbs => [bbs.name, bbs]));
        const runs = new Set(this.objects());
        return [...this.kept.values()].flatMap(o => {
            const bbs = bbses.get(o.bbs);
            if (runs.has(o) || !bbs || !this.taken(bbs) || !this.deps.linked(bbs) || this.isBlocked(o.program)) {
                return [];
            }
            return [{ object: o, running: this.running(o, runs) }];
        });
    }

    //  A program's module, checked and metered for running (kept checked
    //  in memory once done)
    checkedProgram(sha256: string): CheckedProgram | null {
        if (!this.runnable(sha256)) {
            return null;
        }
        let checked = this.checked.get(sha256);
        if (!checked) {
            checked = checkProgram(readFileSync(join(this.dir, 'files', sha256)), {
                moduleBytes: MaxModuleBytes,
                memoryPages: this.settings.perStep.memoryPages,
            });
            this.checked.set(sha256, checked);
        }
        return checked;
    }

    //  A program's source, its files as text, for its page
    sourcesOf(sha256: string): { name: string; text: string }[] | null {
        const p = this.programs.get(sha256);
        if (!p || !this.runnable(sha256)) {
            return null;
        }
        return p.sources.map(s => ({
            name: s.name,
            text: readFileSync(join(this.dir, 'files', s.sha256), 'utf8'),
        }));
    }

    //  Read every board's objects again, trying again at once what was
    //  refused or failed (the admin let more in)
    retry(): Promise<void> {
        this.failed.clear();
        return this.refresh();
    }

    refresh(only?: string[]): Promise<void> {
        return this.follow.run(() => this.read(only));
    }

    //  One account's records changed: read that BBS's again, soon
    changed(did: string): void {
        for (const p of this.programs.values()) {
            if (p.did === did) {
                this.programRead.delete(p.sha256);
            }
        }
        this.follow.later(did, names => this.refresh(names), () => this.settings.enabled);
    }

    private async read(only?: string[]): Promise<void> {
        const bbses = this.deps.list();
        const registered = new Set(bbses.map(b => b.name));
        this.drop(o => HubKeeper !== o.bbs && !registered.has(o.bbs));
        this.follow.forgetOldFailures();
        for (const bbs of bbses.filter(b => !only || only.includes(b.name))) {
            await this.readOne(bbs);
        }
        if (!only) {
            await this.readHub();
        }
        this.prune();
    }

    private async readOne(bbs: Bbs): Promise<void> {
        if (!this.taken(bbs)) {
            this.drop(o => o.bbs === bbs.name);
            return;
        }
        const at = this.deps.at;
        if (!at || !bbs.bbsDid || !this.deps.linked(bbs)) {
            return;
        }
        this.follow.reading(bbs);
        const perOwner = this.settings.perOwner.objects;
        const listMax = perOwner + 100;
        let records: { rkey: string; cid: string; value: unknown }[];
        try {
            records = await at.listRecords(
                bbs.bbsDid,
                recordNames(this.deps.config.directory.nsidPrefix).object,
                listMax
            );
        } catch (e) {
            this.log(`board objects: can't read ${bbs.name}'s records: ${(e as Error).message}`);
            return;
        }
        const published = new Map<string, { record: ObjectRecord; rkey: string; cid: string }>();
        let over = false;
        for (const entry of records) {
            if (!/^[A-Za-z0-9._:~-]{1,512}$/.test(entry.rkey)) {
                continue;
            }
            const record = objectRecordOf(
                entry.value,
                this.deps.config.directory.nsidPrefix,
                this.settings.minInterval,
                bbs.bbsDid ?? ''
            );
            if (!record || this.isBlocked(record.program.sha256)) {
                continue;
            }
            if (published.size >= perOwner) {
                over = true;
                break;
            }
            published.set(keyOf(bbs.name, entry.rkey), { record, rkey: entry.rkey, cid: entry.cid });
        }
        if (over) {
            this.log(
                `board objects: ${bbs.name} publishes more than ${perOwner} objects; the rest are left out`
            );
        }
        //  an object whose record is gone is withdrawn; not when the listing
        //  was cut short, where it may only be further on
        if (records.length < listMax) {
            this.drop(o => o.bbs === bbs.name && !published.has(keyOf(o.bbs, o.rkey)));
        }
        await this.takeAll(bbs, published);
    }

    //  The hub's own objects (space.mobs, build_mobs.md stage 2): read from
    //  hub.json as a board's from its records, kept under HubKeeper
    private async readHub(): Promise<void> {
        const hub = this.hubBbs();
        const prefix = this.deps.config.directory.nsidPrefix;
        const published = new Map<string, { record: ObjectRecord; rkey: string; cid: string }>();
        if (this.settings.enabled) {
            for (const m of this.deps.config.space.mobs) {
                const value = {
                    title: m.title,
                    program: { sha256: m.program.sha256, uri: `at://${m.program.did}/${recordNames(prefix).asset}/${m.program.sha256}` },
                    input: m.input ?? {},
                    ...(undefined === m.interval ? { interval: 300 } : { interval: m.interval }),
                    mob: m.mob,
                    ...(m.model ? { model: m.model } : {}),
                };
                const taken = objectRecordOf(value, prefix, this.settings.minInterval, hub.bbsDid!);
                //  its model from the hub's library, as hub.json names it
                const record = taken && m.model ? { ...taken, own: { library: m.model.library, ...(m.model.variant ? { variant: m.model.variant } : {}) } } : taken;
                if (!record) {
                    this.log(`board objects: the hub's own ${m.name} can't be taken as hub.json gives it`);
                    continue;
                }
                const cid = createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
                published.set(keyOf(HubKeeper, m.name), { record, rkey: m.name, cid });
            }
        }
        this.drop(o => HubKeeper === o.bbs && !published.has(keyOf(o.bbs, o.rkey)));
        await this.takeAll(hub, published);
    }

    //  Keep what |bbs| publishes, its programs fetched if vetted
    private async takeAll(
        bbs: Bbs,
        published: Map<string, { record: ObjectRecord; rkey: string; cid: string }>
    ): Promise<void> {
        for (const [key, { record, rkey, cid }] of published) {
            const sha = record.program.sha256;
            //  the object is kept whatever becomes of its program: one that
            //  doesn't run here is shown static, with why (decision 9)
            const kept = this.kept.get(key);
            if (kept?.cid !== cid) {
                this.kept.set(key, {
                    bbs: bbs.name,
                    did: bbs.bbsDid ?? '',
                    rkey,
                    cid,
                    title: record.title,
                    program: sha,
                    input: record.input,
                    interval: record.interval,
                    ...(record.timed ? {} : { timed: false }),
                    look: record.look,
                    ...(record.mob ? { mob: record.mob } : {}),
                    ...(record.who ? { who: record.who } : {}),
                    ...(record.run ? { run: record.run } : {}),
                    ...(record.own ? { own: record.own } : {}),
                    ...(record.keepRunning ? { keepRunning: true as const } : {}),
                });
                this.save();
                this.log(`board objects: ${kept ? 'read again' : 'took'} ${bbs.name}'s ${record.title}`);
            }
            //  its program only where it would run on this hub: asked for
            //  here, by a board let run objects here
            if ((record.run && !record.run.includes('hub')) || !this.allowed(bbs)) {
                continue;
            }
            try {
                if (!this.programs.has(sha)) {
                    if (this.follow.failedLately(sha)) {
                        continue;
                    }
                    if (!this.grants.programApproved(sha)) {
                        //  not vetted: not fetched, noted for the admin,
                        //  and said once an hour
                        this.follow.fail(sha);
                        this.grants.note({
                            kind: 'program',
                            sha256: sha,
                            bbs: bbs.name,
                            did: record.program.did,
                            name: record.title,
                        });
                        this.log(
                            `board objects: ${bbs.name}'s ${record.title} runs a program the hub hasn't vetted (${sha})`
                        );
                        continue;
                    }
                    await this.takeProgram(bbs, record.program.did, sha);
                } else if (this.now() - (this.programRead.get(sha) ?? -Infinity) >= RecheckMs) {
                    await this.recheckProgram(bbs, sha);
                }
            } catch (e) {
                if (e instanceof NotKeptYet) {
                    //  read again once the board's file is kept
                    continue;
                }
                this.follow.fail(sha);
                this.log(`board objects: ${bbs.name}'s ${record.title}: its program not taken: ${(e as Error).message}`);
            }
        }
    }

    //  Count |bytes| against what the BBS may have fetched this hour
    private spend(bbs: Bbs, bytes: number): void {
        this.follow.spend(bbs, bytes, 2 * Math.max(1, this.settings.perOwner.objects) * (MaxModuleBytes + MaxSourceBytes));
    }

    //  A program, from the account that publishes it: its record, then its
    //  module and source, each checked against the hash the record names
    //  A kept program's record read again: taken again, the module being
    //  the same, when its publisher changed it. Until then, and if taking
    //  it again fails, the program kept runs on
    private async recheckProgram(bbs: Bbs, sha256: string): Promise<void> {
        const kept = this.programs.get(sha256)!;
        this.programRead.set(sha256, this.now());
        const entry = await this.deps.at!.getRecord(
            kept.did,
            recordNames(this.deps.config.directory.nsidPrefix).asset,
            sha256
        );
        if (entry && entry.cid !== kept.cid) {
            await this.takeProgram(bbs, kept.did, sha256);
        }
        for (const address of this.boardAddresses(sha256)) {
            await this.recheckType(bbs, address);
        }
    }

    //  A kept board type, its record read again: withdrawn when it is gone
    //  (its objects keep working on the copy), its name, tags and rating
    //  taken again when its publisher changed them. The file, named by its
    //  hash, can't change. And a newer version looked for: a type of the
    //  same account that follows it.
    private async recheckType(bbs: Bbs, address: string): Promise<void> {
        const ref = boardTypeOf(address);
        const t = ref ? this.types.get(ref.sha256) : undefined;
        if (!ref || !t) {
            return;
        }
        try {
            await this.findNewer(bbs, t, ref.collection);
        } catch (e) {
            this.log(`board objects: looking for a newer version of the type ${t.name}: ${(e as Error).message}`);
        }
        const entry = await this.deps.at!.getRecord(t.did, ref.collection, t.sha256);
        if (!entry) {
            if (!t.withdrawn) {
                t.withdrawn = true;
                this.save();
                this.log(`board objects: the type ${t.name} (${t.sha256.slice(0, 12)}) was withdrawn by its author; kept`);
            }
            return;
        }
        const record = typeRecordOf(t.sha256, entry.value, this.deps.config.directory.nsidPrefix);
        const now = this.types.get(t.sha256)!;
        if (record && (entry.cid !== now.cid || now.withdrawn)) {
            this.types.set(t.sha256, {
                ...typePart(now),
                ...recordPart(record),
                sha256: now.sha256,
                did: now.did,
                cid: entry.cid,
            });
            this.save();
        }
    }

    //  A type of |t|'s account whose record follows |t| (its source names
    //  t's address), its file fetched and compared with t's: kept as t's
    //  newer version, for its objects' pages
    private async findNewer(bbs: Bbs, t: KeptType, collection: string): Promise<void> {
        const address = `at://${t.did}/${collection}/${t.sha256}`;
        const records = await this.deps.at!.listRecords(t.did, collection, 100);
        const next = records.find(
            r => r.rkey !== t.sha256 && 'type' === obj(r.value).kind && obj(obj(r.value).source).uri === address
        );
        if (!next || next.rkey === t.newer?.sha256 || !/^[0-9a-f]{64}$/.test(next.rkey)) {
            return;
        }
        const fetched = await this.fetchType(bbs, t.did, collection, next.rkey, next.value);
        if (fetched.file.version <= t.version) {
            return;
        }
        const newer: Comparison = {
            sha256: next.rkey,
            version: fetched.file.version,
            ...compareTypes(t, fetched.file),
        };
        this.types.set(t.sha256, { ...this.types.get(t.sha256)!, newer });
        this.save();
        this.log(
            `board objects: the type ${t.name} has a newer version, ${newer.version} (${newer.sha256.slice(0, 12)}, ${newer.compatible ? 'compatible' : 'breaking'})`
        );
    }

    //  A type's file, from its account, checked against its hash: from
    //  its record (|value|, or read here), within |bbs|'s hourly fetch
    //  allowance
    private async fetchType(
        bbs: Bbs,
        did: string,
        collection: string,
        sha256: string,
        value?: unknown
    ): Promise<{ record: TypeRecord; file: TypeFile; body: Buffer; cid: string }> {
        const at = this.deps.at!;
        const entry = undefined === value ? await at.getRecord(did, collection, sha256) : { cid: '', value };
        const record = entry ? typeRecordOf(sha256, entry.value, this.deps.config.directory.nsidPrefix) : null;
        if (!entry || !record) {
            throw new Error('its type has no record the hub can read');
        }
        this.spend(bbs, record.file.size);
        const body = await fileOrBlob(this.deps.files, at, did, record.file, MaxTypeBytes);
        if (body.length !== record.file.size || sha256Of(body) !== sha256) {
            throw new Error("its type isn't the file its record names");
        }
        const file = typeFileOf(body);
        if ('string' === typeof file) {
            throw new Error(`its type: ${file}`);
        }
        return { record, file, body, cid: entry.cid };
    }

    //  A board type, for |bbs|'s objects: from the account its address
    //  names, its record then its file, checked against the hash it is
    //  keyed by; refused unless the BBS may use it, and within the BBS's
    //  hourly fetch allowance
    private async takeType(bbs: Bbs, address: string): Promise<void> {
        const ref = boardTypeOf(address)!;
        const prefix = this.deps.config.directory.nsidPrefix;
        if (ref.collection !== recordNames(prefix).asset) {
            throw new Error(`its type is not an asset of this hub's kind (${recordNames(prefix).asset})`);
        }
        if (this.types.has(ref.sha256)) {
            return;
        }
        const mode = this.grants.typesFor(bbs.name);
        if ('none' === mode) {
            throw new Error(
                `its values are of a type of its own, and ${bbs.name} may not use those here (hubctl compute board ${bbs.name} --types)`
            );
        }
        if ('approve' === mode && !this.grants.typeApproved(ref.sha256)) {
            this.grants.note({ kind: 'type', sha256: ref.sha256, bbs: bbs.name, did: ref.did, name: '' });
            throw new Error(`its type (${ref.sha256}) waits for the admin's approval (hubctl compute waiting)`);
        }
        if (this.isBlocked(ref.sha256)) {
            throw new Error('its type is blocked on this hub');
        }
        if (this.deps.refused?.(ref.did)) {
            throw new Error('the account publishing its type is refused on this hub');
        }
        const entry = await this.deps.at!.getRecord(ref.did, ref.collection, ref.sha256);
        const read = entry ? typeRecordOf(ref.sha256, entry.value, this.deps.config.directory.nsidPrefix) : null;
        if (read && !this.deps.config.directory.ratings.includes(read.rating)) {
            throw new Error(`its type is rated ${read.rating}, which this hub doesn't show`);
        }
        const { record, file, body } = await this.fetchType(bbs, ref.did, ref.collection, ref.sha256, entry?.value ?? null);
        //  a new version of a type of the same account: its version must
        //  rise, and how it differs is worked out (value types §3.1)
        const before = record.basedOn ? boardTypeOf(record.basedOn) : null;
        let follows: Comparison | undefined;
        if (before && before.did === ref.did && before.collection === ref.collection) {
            const prev =
                this.types.get(before.sha256) ??
                (await this.fetchType(bbs, before.did, before.collection, before.sha256).then(
                    f => f.file,
                    () => null
                ));
            if (prev) {
                if (file.version <= prev.version) {
                    throw new Error(
                        `its type's version (${file.version}) doesn't rise above version ${prev.version}, which it follows`
                    );
                }
                follows = { sha256: before.sha256, version: prev.version, ...compareTypes(prev, file) };
            }
        }
        this.write(ref.sha256, body);
        this.types.set(ref.sha256, {
            ...file,
            ...recordPart(record),
            ...(follows ? { follows } : {}),
            sha256: ref.sha256,
            did: ref.did,
            cid: entry!.cid,
        });
        this.save();
        this.log(
            `board objects: took the type ${record.name} (${ref.sha256.slice(0, 12)}, version ${file.version}, ${file.fields.length} fields)`
        );
    }

    private async takeProgram(bbs: Bbs, did: string, sha256: string): Promise<void> {
        const at = this.deps.at!;
        if (this.deps.refused?.(did)) {
            throw new Error('the account publishing its program is refused on this hub');
        }
        const entry = await at.getRecord(did, recordNames(this.deps.config.directory.nsidPrefix).asset, sha256);
        const record = entry ? programRecordOf(sha256, entry.value) : null;
        if (!entry || !record) {
            throw new Error('its program has no record the hub can read');
        }
        if (record.sources.some(s => this.isBlocked(s.sha256))) {
            throw new Error("its program's source is blocked on this hub");
        }
        for (const address of [record.values, ...record.moreValues].filter(v => boardTypeOf(v))) {
            await this.takeType(bbs, address);
        }
        const sourceBytes = record.sources.reduce((n, s) => n + s.size, 0);
        this.spend(bbs, record.module.size + sourceBytes);
        const module = await fileOrBlob(this.deps.files, at, did, record.module, MaxModuleBytes);
        if (module.length !== record.module.size || sha256Of(module) !== sha256) {
            throw new Error("the program isn't the module its record names");
        }
        const checked = checkProgram(module, {
            moduleBytes: MaxModuleBytes,
            memoryPages: this.settings.perStep.memoryPages,
        });
        const sources: Buffer[] = [];
        for (const s of record.sources) {
            const body = await fileOrBlob(this.deps.files, at, did, s, MaxSourceBytes);
            if (body.length !== s.size || sha256Of(body) !== s.sha256) {
                throw new Error(`the program's source file ${s.name} isn't the file its record names`);
            }
            try {
                new TextDecoder('utf-8', { fatal: true }).decode(body);
            } catch {
                throw new Error(`the program's source file ${s.name} is not UTF-8 text`);
            }
            sources.push(body);
        }
        this.write(sha256, module);
        record.sources.forEach((s, i) => this.write(s.sha256, sources[i]!));
        this.checked.set(sha256, checked);
        this.programs.set(sha256, {
            sha256,
            did,
            cid: entry.cid,
            name: record.name,
            licence: record.licence,
            credit: record.credit,
            description: record.description,
            fetch: record.fetch,
            values: record.values,
            moreValues: record.moreValues,
            dataCredit: record.dataCredit,
            actions: record.actions,
            sources: record.sources.map(s => ({ name: s.name, sha256: s.sha256 })),
            bytes: module.length + sourceBytes,
            ...(record.build ? { build: record.build } : {}),
        });
        this.programRead.set(sha256, this.now());
        this.save();
        this.log(
            `board objects: took the program ${record.name} (${sha256.slice(0, 12)}, ${module.length} bytes)`
        );
    }

    //  Forget the objects |which| picks; prune() then lets go of programs
    //  no object uses, and their files
    drop(which: (o: KeptObject) => boolean): void {
        const gone = [...this.kept.entries()].filter(([, o]) => which(o));
        if (!gone.length) {
            return;
        }
        for (const [key] of gone) {
            this.kept.delete(key);
        }
        this.save();
        this.log(`board objects: let go of ${gone.map(([, o]) => `${o.bbs}'s ${o.title}`).join(', ')}`);
    }

    prune(): void {
        const used = new Set([...this.kept.values()].map(o => o.program));
        let changed = false;
        for (const sha of [...this.programs.keys()]) {
            if (!used.has(sha)) {
                this.programs.delete(sha);
                this.checked.delete(sha);
                changed = true;
            }
        }
        const typesUsed = new Set(
            [...this.programs.values()].flatMap(p =>
                [p.values, ...p.moreValues].map(v => boardTypeOf(v)?.sha256).filter(Boolean)
            )
        );
        for (const sha of [...this.types.keys()]) {
            if (!typesUsed.has(sha)) {
                this.types.delete(sha);
                changed = true;
            }
        }
        if (changed) {
            this.save();
        }
        const files = new Set([
            ...[...this.programs.values()].flatMap(p => [p.sha256, ...p.sources.map(s => s.sha256)]),
            ...this.types.keys(),
        ]);
        for (const name of readdirSync(join(this.dir, 'files'))) {
            if (!files.has(name)) {
                rmSync(join(this.dir, 'files', name), { force: true });
            }
        }
    }

    private write(sha256: string, body: Buffer): void {
        const path = join(this.dir, 'files', sha256);
        writeFileSync(`${path}.new`, body);
        renameSync(`${path}.new`, path);
    }

    private save(): void {
        const write = (name: string, value: unknown) => {
            const path = join(this.dir, name);
            writeFileSync(`${path}.new`, JSON.stringify(value, null, 2) + '\n');
            renameSync(`${path}.new`, path);
        };
        write('programs.json', [...this.programs.values()]);
        write('objects.json', [...this.kept.values()]);
        write('types.json', [...this.types.values()]);
    }
}

//
//  For checking a program's source before it is vetted (hubctl program
//  check): the program a BBS's object names, by the start of its hash, and
//  the account that publishes it; null when none of its objects names one
//  like it
//
export async function findProgram(
    at: AtClient,
    prefix: string,
    bbsDid: string,
    start: string
): Promise<{ did: string; sha256: string } | null> {
    for (const entry of await at.listRecords(bbsDid, recordNames(prefix).object, 50)) {
        const o = objectRecordOf(entry.value, prefix, 600, bbsDid);
        if (o && o.program.sha256.startsWith(start)) {
            return { did: o.program.did, sha256: o.program.sha256 };
        }
    }
    return null;
}

//  A program's record and its source's files, checked by hash but not
//  kept: for checking its source. Each file comes from the hub's store of
//  boards' files (|files|) when it's kept there, else its blob. The module
//  isn't fetched: a build is compared with the hash the record is keyed
//  by, which the hub checks the module against when it takes it.
export async function fetchProgramSource(
    at: AtClient,
    prefix: string,
    did: string,
    sha256: string,
    files?: BoardFiles | null
): Promise<{ record: ProgramRecord; files: { name: string; text: string }[] }> {
    const entry = await at.getRecord(did, recordNames(prefix).asset, sha256);
    const record = entry ? programRecordOf(sha256, entry.value) : null;
    if (!record) {
        throw new Error('the program has no record the hub can read');
    }
    const out: { name: string; text: string }[] = [];
    for (const s of record.sources) {
        const body = await fileOrBlob(files, at, did, s, MaxSourceBytes);
        if (body.length !== s.size || sha256Of(body) !== s.sha256) {
            throw new Error(`its source file ${s.name} isn't the file its record names`);
        }
        try {
            out.push({ name: s.name, text: new TextDecoder('utf-8', { fatal: true }).decode(body) });
        } catch {
            throw new Error(`its source file ${s.name} is not UTF-8 text`);
        }
    }
    return { record, files: out };
}

const keyOf = (bbs: string, rkey: string) => `${bbs}:${rkey}`;
const sha256Of = (body: Buffer) => createHash('sha256').update(body).digest('hex');
