//  Building in text (hub plan H36, build_building.md step 3a): the hub
//  reads each building command as typed (`build` on the live connection,
//  from the chat page and later the door), checks it, does it, and says
//  what happened. One reader, so every text view says and understands the
//  same; the map and 3D will send structured edits instead.
//
//  3a publishes as one goes: every edit is in the world for everyone at
//  once, kept as a version of its place, and taken back with /undo. Only
//  a place's builders build (build_rights.ts), only in the hub's own
//  places (a board's rooms are its records; step 7).
//
//  Replies go through the hub's strings (strings.ts) and units, in the
//  builder's language and units.

import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import type { BuildRights } from './build_rights.ts';
import {
    facingFrom,
    featuresOf,
    findFeature,
    Kinds,
    placeByRule,
    plainName,
    whereWords,
    withArticle,
    type Feature,
    type Kind,
} from './placement.ts';
import { layoutOf, point, type Layout, type Point } from './space.ts';
import type { Strings, UnitSystem } from './strings.ts';
import { facingOf, FeatureNameRe, placesOf, type OwnExit, type Place, type World } from './world.ts';
import type { Instance, WorldStore } from './world_store.ts';
import { afterPublish, DraftSpace, mergeDraft, withSetting, type Clash, type DraftData, type Drafts, type Space } from './drafts.ts';
import { parseSet } from './groups.ts';
import type { LiveState } from './live.ts';

//  the building commands, as typed after the slash
export const Commands = [
    'build',
    'make',
    'move',
    'turn',
    'describe',
    'rename',
    'write',
    'remove',
    'feature',
    'features',
    'dig',
    'size',
    'exit',
    'builders',
    'undo',
    'history',
    'draft',
    'publish',
    'conflicts',
    'keep',
    'discard',
    'share',
    'team',
    'drafts',
] as const;

//  the commands about drafts themselves
const DraftCommands: readonly string[] = ['draft', 'publish', 'conflicts', 'keep', 'discard', 'share', 'team', 'drafts'];
//  how near a new thing may stand to another before it's placed again
const Clear = 0.5;

export const MaxTitle = 60;
export const MaxDescription = 1000;
export const MaxSignText = 280;
//  edits a builder can take back, newest last
const UndoDepth = 20;

//  A thing builders make, as the live model shows it
export interface BuiltEntity {
    id: string;
    type: 'built';
    zone: string;
    kind: Kind;
    title: string;
    description?: string;
    text?: string;
    at: Point;
    facing: number;
    rough?: boolean;
    //  in a draft, seen only by its builder and those they shared it with
    draft?: boolean;
    //  where it is, in words, for the text views
    said: string;
}

export interface BuildingDeps {
    config: HubConfig;
    store: WorldStore;
    rights: BuildRights;
    world: World;
    strings: Strings;
    now?: () => number;
    log?: (line: string) => void;
    //  a handle's DID, for /builders; none where the hub can't look them up
    resolveHandle?: (handle: string) => Promise<string>;
    //  something changed: the live model shows it
    changed?: () => void;
    //  builders' drafts (drafts.ts, step 3b); none: no drafting
    drafts?: Drafts;
}

interface Undo {
    place: string;
    //  the versions of the places it touched, just after it
    versions: Record<string, number>;
    //  what to put back: the hub's places as they were, or a thing
    places?: unknown[];
    thing?: { before: Instance | null; id: string };
}

export class Building {
    deps: BuildingDeps;
    now: () => number;
    private edits = new Map<string, number[]>();
    private last = new Map<string, string>();
    private undos = new Map<string, Undo[]>();
    //  what a command reads and writes: the real store, or the builder's
    //  draft over it, for as long as the command runs
    private sp: Space;

    constructor(deps: BuildingDeps) {
        this.deps = deps;
        this.now = deps.now ?? Date.now;
        this.sp = deps.store;
    }

    get store(): WorldStore {
        return this.deps.store;
    }

    //  The things builders made, as the live model shows them
    entities(lang = 'en'): BuiltEntity[] {
        const out: BuiltEntity[] = [];
        for (const i of this.store.instances()) {
            const place = this.deps.world.place(i.place);
            const e = place ? this.entityOf(i, place, lang) : null;
            if (e) {
                out.push(e);
            }
        }
        return out;
    }

    private entityOf(i: Instance, place: Place, lang: string, draft = false): BuiltEntity | null {
        const kind = i.data.kind as Kind;
        if (!i.type.startsWith('kind:') || !Kinds.includes(kind)) {
            return null;
        }
        const d = i.data as { title?: string; description?: string; text?: string; at?: Point; facing?: number; rough?: boolean };
        return {
            id: `built:${i.id}`,
            type: 'built',
            zone: `zone:${i.place}`,
            kind,
            title: d.title ?? kind,
            ...(d.description ? { description: d.description } : {}),
            ...(d.text ? { text: d.text } : {}),
            at: d.at ?? point(0, 0),
            facing: d.facing ?? 0,
            ...(d.rough ? { rough: true } : {}),
            ...(draft ? { draft: true } : {}),
            said: this.sentence(lang, i, place, true),
        };
    }

    //  The commands the hub reads (H36 step 3c), each with how it's typed
    //  and what it does, in |lang|: sent to every text view, so the door
    //  and the chat page forward exactly these and show their help, and
    //  the hub can add one without the views changing
    commands(lang = 'en'): { name: string; usage: string; about: string }[] {
        return Commands.map(name => ({
            name,
            usage: this.deps.strings.t(lang, `command.${name}.usage`),
            about: this.deps.strings.t(lang, `command.${name}.about`),
        }));
    }

    //  Where a built thing stands now, for approaching or facing it
    pointOf(id: string): Point | null {
        const i = this.store.byId(id.replace(/^built:/, ''));
        return i && i.type.startsWith('kind:') ? ((i.data.at as Point | undefined) ?? null) : null;
    }

    //  One line as typed (without its leading slash), by |did|: what it
    //  did, or why not, in their words
    async say(did: string, text: string, lang = 'en', units?: UnitSystem): Promise<string> {
        const t = (key: string, args?: Record<string, string | number>) => this.deps.strings.t(lang, key, args, units);
        try {
            return await this.run(did, text.trim().replace(/^\//, ''), lang, units, t);
        } catch (e) {
            if (e instanceof HubError && 'draft-own-place' === e.message) {
                return t('draft.ownPlace');
            }
            if (e instanceof HubError) {
                //  a place's settings refused, as hub.json's would be: said without the setting's name
                return t('build.refused', { why: e.message.replace(/^space\.places: /, '') });
            }
            this.deps.log?.(`building: ${did}: ${(e as Error).message}`);
            return t('build.refused', { why: (e as Error).message });
        }
    }

    private async run(
        did: string,
        line: string,
        lang: string,
        units: UnitSystem | undefined,
        t: (key: string, args?: Record<string, string | number>) => string
    ): Promise<string> {
        const space = line.search(/\s/);
        const name = (space < 0 ? line : line.slice(0, space)).toLowerCase();
        const rest = space < 0 ? '' : line.slice(space + 1).trim();
        const world = this.deps.world;
        const standing = world.where.get(did);
        if (!standing) {
            return t('build.notInWorld');
        }
        const real = world.place(standing.place);
        if (!real) {
            return t('build.notInWorld');
        }
        //  in a place dug in a draft: only its builder and their team build,
        //  in that draft
        const root = real.draftOf ? world.place(real.draftOf.place) : real;
        if (real.draftOf && (!root || this.draftFor(did, root.id)?.owner !== real.draftOf.owner)) {
            return 'history' === name || 'features' === name ? this.edit(did, name, rest, real, lang, units, t, true) : t('draft.notYours', { place: real.title });
        }
        if (DraftCommands.includes(name)) {
            return this.draftCommand(did, name, rest, root!, lang, t);
        }
        //  with a draft of this place open (theirs, or one they're on the
        //  team of), every edit goes into it
        const found = real.owner ? null : this.draftFor(did, root!.id);
        const draft = found?.data ?? null;
        if (found && draft) {
            const prev = this.sp;
            const placesBefore = stableKey(draft.places);
            this.sp = new DraftSpace(this.store, draft);
            try {
                return await this.edit(did, name, rest, this.draftPlace(real), lang, units, t, true);
            } finally {
                this.sp = prev;
                if (!(draft.editors ?? []).includes(did)) {
                    draft.editors = [...(draft.editors ?? []), did];
                }
                this.deps.drafts!.save(found.owner, draft);
                //  places dug, changed or undone in it: the world has them
                if (stableKey(draft.places) !== placesBefore) {
                    this.reload();
                }
                this.deps.changed?.();
            }
        }
        return this.edit(did, name, rest, real, lang, units, t, false);
    }

    private async edit(
        did: string,
        name: string,
        rest: string,
        place: Place,
        lang: string,
        units: UnitSystem | undefined,
        t: (key: string, args?: Record<string, string | number>) => string,
        drafting: boolean
    ): Promise<string> {
        const world = this.deps.world;
        const standing = world.where.get(did)!;
        const me = { did };
        const system = units;
        const placeName = place.title;
        const features = this.featuresIn(place);
        if ('features' === name) {
            return t('build.features', { list: features.map(f => f.name).join(', ') });
        }
        if ('history' === name) {
            const versions = this.store.history(place.id).slice(0, 5);
            return versions.length
                ? versions.map(v => t('build.history.line', { version: v.version, at: v.at.slice(0, 16).replace('T', ' '), by: v.by, note: v.note })).join('\n')
                : t('build.history.none', { place: placeName });
        }
        if (place.owner) {
            return t('build.boardRoom', { board: place.owner });
        }
        const owns = this.deps.rights.owns(me, place.id);
        const builds = this.deps.rights.mayBuild(me, place.id);
        const limits = this.deps.config.space.building.limits;
        const thingsHere = this.thingsIn(place.id).length;
        if ('build' === name) {
            const who = owns ? t('build.status.owner', { place: placeName }) : builds ? t('build.status.builder', { place: placeName }) : t('build.status.not', { place: placeName });
            const said = `${who} ${t('build.status.limits', { things: thingsHere, max: limits.thingsPerPlace, edits: Math.max(0, limits.editsPerMinute - this.recent(did)) })}`;
            return drafting ? `${said} ${t('draft.status.on', { place: placeName })}` : said;
        }
        if ('builders' === name && !owns) {
            return t('build.builders.owners', { place: placeName });
        }
        //  anyone may edit their own draft; only builders build for everyone
        if (!builds && !drafting) {
            return t('build.mayNot', { place: placeName });
        }
        if ('undo' === name) {
            return this.undo(did, place, t);
        }
        //  every edit counts against the minute's limit
        if (this.recent(did) >= limits.editsPerMinute) {
            return t('build.limit.edits', { max: limits.editsPerMinute });
        }
        this.edits.set(did, [...(this.edits.get(did) ?? []), this.now()]);
        const here = world.whereNow(standing);
        switch (name) {
            case 'make': {
                const m = /^(\S+)\s*(.*)$/.exec(rest);
                const kind = (m?.[1] ?? '').toLowerCase() as Kind;
                if (!m || !kind) {
                    return t('build.usage.make', { kinds: Kinds.join(', ') });
                }
                if (!Kinds.includes(kind)) {
                    return t('build.kind.unknown', { kind, kinds: Kinds.join(', ') });
                }
                if (thingsHere >= limits.thingsPerPlace) {
                    return t('build.limit.things', { place: placeName, max: limits.thingsPerPlace });
                }
                if (this.thingsBy(did) >= limits.thingsPerBuilder) {
                    return t('build.limit.mine', { max: limits.thingsPerBuilder });
                }
                const { head, tail, up } = splitAt(m[2] ?? '');
                const title = unquote(head) || kind;
                if (title.length > MaxTitle) {
                    return t('build.name.long', { max: MaxTitle });
                }
                let target: Feature | Point = here;
                if (tail) {
                    const f = findFeature(features, tail);
                    if (!f) {
                        return t('build.feature.unknown', { name: unquote(tail) });
                    }
                    target = f;
                }
                const spot = placeByRule(kind, place.size, target, this.taken(place, null), up);
                const before = this.sp.versionOf(place.id);
                const made = this.sp.add(
                    `kind:${kind}`,
                    place.id,
                    { kind, title, at: spot.at, facing: spot.facing, rough: true, by: did },
                    did,
                    `made ${title} (${kind})`
                );
                void before;
                this.remember(did, { place: place.id, versions: { [place.id]: this.sp.versionOf(place.id) }, thing: { before: null, id: made.id } });
                this.last.set(did, made.id);
                this.deps.changed?.();
                return t('build.made', { thing: cap(withArticle(title, 'a')), id: made.id, where: this.whereIn(lang, made, place, t) });
            }
            case 'move': {
                const { head, tail, up } = splitAt(rest);
                const thing = this.findThing(did, place.id, head);
                if (!thing) {
                    return head ? t('build.thing.unknown', { name: unquote(head) }) : t('build.usage.move');
                }
                if (!tail) {
                    return t('build.usage.move');
                }
                const f = findFeature(features.filter(x => x.id !== thing.id), tail);
                if (!f) {
                    return t('build.feature.unknown', { name: unquote(tail) });
                }
                const kind = thing.data.kind as Kind;
                const spot = placeByRule(kind, place.size, f, this.taken(place, thing.id), up);
                const moved = this.change(did, place.id, thing, { ...thing.data, at: spot.at, facing: spot.facing, rough: true }, `moved ${title(thing)}`);
                return t('build.moved', { thing: cap(withArticle(title(moved), 'the')), where: this.whereIn(lang, moved, place, t) });
            }
            case 'turn': {
                const to = /^(.*?)\s+(?:to|toward|towards|to face)\s+(.+)$/i.exec(rest);
                let thingText: string;
                let facing: number | null = null;
                if (to) {
                    thingText = to[1]!;
                    const f = findFeature(features, to[2]!);
                    const thing = this.findThing(did, place.id, thingText);
                    if (!thing) {
                        return t('build.thing.unknown', { name: unquote(thingText) });
                    }
                    if (!f) {
                        return t('build.feature.unknown', { name: unquote(to[2]!) });
                    }
                    const at = thing.data.at as Point;
                    facing = facingOf(f.at.x - at.x, f.at.z - at.z);
                    const turned = this.change(did, place.id, thing, { ...thing.data, facing: snap15(facing) }, `turned ${title(thing)}`);
                    return t('build.turned', { thing: cap(withArticle(title(turned), 'the')), faces: this.facesIn(turned, place, t) });
                }
                const words = rest.split(/\s+/);
                for (const n of [2, 1]) {
                    if (words.length > n) {
                        const f = facingFrom(words.slice(-n).join(' '));
                        if (null !== f) {
                            facing = f;
                            thingText = words.slice(0, -n).join(' ');
                            const thing = this.findThing(did, place.id, thingText);
                            if (!thing) {
                                return t('build.thing.unknown', { name: unquote(thingText) });
                            }
                            const turned = this.change(did, place.id, thing, { ...thing.data, facing: snap15(facing) }, `turned ${title(thing)}`);
                            return t('build.turned', { thing: cap(withArticle(title(turned), 'the')), faces: this.facesIn(turned, place, t) });
                        }
                    }
                }
                return t('build.usage.turn');
            }
            case 'describe': {
                const m = /^(\S+)\s+([\s\S]+)$/.exec(rest);
                if (m && 'here' === m[1]!.toLowerCase()) {
                    const text = m[2]!.trim();
                    if (text.length > MaxDescription) {
                        return t('build.text.long', { max: MaxDescription });
                    }
                    await this.changePlaces(did, place, raw => ({ ...raw, description: text }), 'described');
                    return t('build.described');
                }
                const found = this.thingAndRest(did, place.id, rest);
                if (!found) {
                    return t('build.usage.describe');
                }
                if (found.rest.length > MaxDescription) {
                    return t('build.text.long', { max: MaxDescription });
                }
                this.change(did, place.id, found.thing, { ...found.thing.data, description: found.rest }, `described ${title(found.thing)}`);
                return t('build.described');
            }
            case 'rename': {
                const found = this.thingAndRest(did, place.id, rest);
                if (!found) {
                    return t('build.usage.rename');
                }
                const name = unquote(found.rest);
                if (!name || name.length > MaxTitle) {
                    return t('build.name.long', { max: MaxTitle });
                }
                const old = title(found.thing);
                this.change(did, place.id, found.thing, { ...found.thing.data, title: name }, `renamed ${old}`);
                return t('build.renamed', { old: cap(withArticle(old, 'the')), name });
            }
            case 'write': {
                const found = this.thingAndRest(did, place.id, rest, 'sign');
                if (!found) {
                    return t('build.usage.write');
                }
                if (found.rest.length > MaxSignText) {
                    return t('build.text.long', { max: MaxSignText });
                }
                this.change(did, place.id, found.thing, { ...found.thing.data, text: found.rest }, `wrote on ${title(found.thing)}`);
                return t('build.written', { text: found.rest });
            }
            case 'remove': {
                const thing = this.findThing(did, place.id, rest);
                if (!thing) {
                    return rest ? t('build.thing.unknown', { name: unquote(rest) }) : t('build.usage.remove');
                }
                this.sp.removeId(thing.id, did, `removed ${title(thing)}`);
                this.remember(did, { place: place.id, versions: { [place.id]: this.sp.versionOf(place.id) }, thing: { before: thing, id: thing.id } });
                this.deps.changed?.();
                return t('build.removed', { thing: cap(withArticle(title(thing), 'the')) });
            }
            case 'feature': {
                const m = /^(.*?)(?:\s+(remove))?$/i.exec(rest);
                const fname = plainName(unquote(m?.[1] ?? ''));
                if (!fname || !FeatureNameRe.test(fname)) {
                    return t('build.usage.feature');
                }
                if (m?.[2]) {
                    if (!place.features?.[fname]) {
                        return t('build.feature.unknown', { name: fname });
                    }
                    await this.changePlaces(did, place, raw => {
                        const { [fname]: _, ...others } = (raw.features ?? {}) as Record<string, unknown>;
                        const { features: __, ...without } = raw;
                        return Object.keys(others).length ? { ...raw, features: others } : without;
                    }, `feature ${fname} removed`);
                    return t('build.feature.gone', { name: fname });
                }
                await this.changePlaces(did, place, raw => ({
                    ...raw,
                    features: { ...((raw.features ?? {}) as Record<string, unknown>), [fname]: [round(here.x), round(here.z)] },
                }), `feature ${fname}`);
                return t('build.feature.named', { name: fname });
            }
            case 'size': {
                const m = /^here\s+(.+?)\s+(?:by|x)\s+(.+?)(?:\s+(?:high|tall)\s+(.+))?$/i.exec(rest);
                const x = m ? lengthOf(m[1]!, system) : null;
                const z = m ? lengthOf(m[2]!, system) : null;
                const h = m?.[3] ? lengthOf(m[3], system) : undefined;
                if (!m || null === x || null === z || null === h) {
                    return t('build.usage.size');
                }
                await this.changePlaces(did, place, raw => ({ ...raw, size: [round(x), round(z)], ...(undefined !== h ? { height: round(h) } : {}) }), 'resized');
                return t('build.sized', { place: placeName, x, z });
            }
            case 'dig': {
                const m = /^(\S+)\s+(.+?)(?:\s+(\S+(?:\s*(?:m|ft|feet|foot|metres?|meters?))?)\s+(?:by|x)\s+(\S+(?:\s*(?:m|ft|feet|foot|metres?|meters?))?))?$/i.exec(rest);
                if (!m) {
                    return t('build.usage.dig');
                }
                const way = m[1]!.toLowerCase();
                const titleText = unquote(m[2]!);
                const sx = m[3] ? lengthOf(m[3], system) : 12;
                const sz = m[4] ? lengthOf(m[4], system) : 8;
                if (!titleText || titleText.length > MaxTitle || null === sx || null === sz) {
                    return t('build.usage.dig');
                }
                const drafted = (this.deps.drafts?.of(did) ?? []).reduce((n, d) => n + Object.keys(d.places ?? {}).length, 0);
                if (this.store.placesMadeBy(did) + drafted >= limits.placesPerBuilder) {
                    return t('build.limit.places', { max: limits.placesPerBuilder });
                }
                if (place.exits.some(e => e.name === way)) {
                    return t('build.exit.taken', { name: way });
                }
                const raws = this.sp.rawPlaces() as Record<string, unknown>[];
                const id = freshId(titleText, new Set([...raws.map(r => String(r.id)), ...this.draftPlaceIds()]));
                const back = Opposite[way] ?? 'back';
                const here = raws.find(r => r.id === place.id)!;
                const dug: Record<string, unknown> = {
                    id,
                    title: titleText,
                    size: [round(sx), round(sz)],
                    ...(Array.isArray(here.owners) ? { owners: here.owners } : {}),
                    ...(Array.isArray(here.build) ? { build: here.build } : {}),
                };
                await this.setPlaces(
                    did,
                    place.id,
                    [
                        ...raws.map(r =>
                            r.id === place.id ? { ...r, exits: [...((r.exits ?? []) as unknown[]), { name: way, to: id, back }] } : r
                        ),
                        dug,
                    ],
                    `dug ${way} to ${id}`,
                    [place.id, id]
                );
                return t('build.dug', { way, title: titleText, x: sx, z: sz });
            }
            case 'exit': {
                const add = /^add\s+(.+?)\s+to\s+(.+?)(?:\s+back\s+(.+))?$/i.exec(rest);
                const remove = /^remove\s+(.+)$/i.exec(rest);
                const raws = this.sp.rawPlaces() as Record<string, unknown>[];
                if (add) {
                    const exitName = unquote(add[1]!).toLowerCase();
                    const to = this.placeNamed(unquote(add[2]!));
                    if (!to) {
                        return t('build.place.unknown', { name: unquote(add[2]!) });
                    }
                    if (!this.deps.rights.mayBuild(me, to.id)) {
                        return t('build.mayNot', { place: to.title });
                    }
                    const back = add[3] ? unquote(add[3]).toLowerCase() : undefined;
                    await this.setPlaces(
                        did,
                        place.id,
                        raws.map(r =>
                            r.id === place.id
                                ? { ...r, exits: [...((r.exits ?? []) as unknown[]), { name: exitName, to: to.id, ...(back ? { back } : {}) }] }
                                : r
                        ),
                        `exit ${exitName} to ${to.id}`,
                        [place.id, to.id]
                    );
                    return t('build.exit.added', { name: exitName, to: to.title });
                }
                if (remove) {
                    const exitName = unquote(remove[1]!).toLowerCase();
                    const mine = raws.find(r => r.id === place.id)!;
                    const exits = ((mine.exits ?? []) as { name?: string }[]).filter(e => e.name !== exitName);
                    //  a way back another place gave: taken from that place
                    const fromBack = raws.find(r => ((r.exits ?? []) as { to?: string; back?: string }[]).some(e => e.to === place.id && e.back === exitName));
                    if (exits.length === ((mine.exits ?? []) as unknown[]).length && !fromBack) {
                        return t('build.exit.unknown', { name: exitName });
                    }
                    await this.setPlaces(
                        did,
                        place.id,
                        raws.map(r => {
                            if (r.id === place.id) {
                                return { ...r, exits };
                            }
                            if (r === fromBack) {
                                return {
                                    ...r,
                                    exits: ((r.exits ?? []) as Record<string, unknown>[]).map(e => {
                                        if (e.to === place.id && e.back === exitName) {
                                            const { back: _, ...rest } = e;
                                            return rest;
                                        }
                                        return e;
                                    }),
                                };
                            }
                            return r;
                        }),
                        `exit ${exitName} removed`,
                        [place.id]
                    );
                    return t('build.exit.removed', { name: exitName });
                }
                return t('build.usage.exit');
            }
            case 'builders': {
                if (!owns) {
                    return t('build.builders.owners', { place: placeName });
                }
                if (!rest) {
                    const now = this.deps.rights.hubPlace(place.id)?.build ?? [];
                    return t('build.builders', { place: placeName, sets: now.join(', ') || t('build.none') });
                }
                const words = rest.split(/[\s,]+/).filter(Boolean);
                const sets: string[] = [];
                if (!(1 === words.length && 'none' === words[0]!.toLowerCase())) {
                    for (const w of words) {
                        if (w.startsWith('@')) {
                            if (!this.deps.resolveHandle) {
                                return t('build.handles.no');
                            }
                            sets.push(await this.deps.resolveHandle(w.slice(1)));
                        } else {
                            sets.push(w);
                        }
                    }
                }
                this.deps.rights.setBuilders(place.id, sets, did);
                return t('build.builders', { place: placeName, sets: sets.join(', ') || t('build.none') });
            }
        }
        return t('build.unknown', { name });
    }

    //  ---- drafts (step 3b)

    private async draftCommand(
        did: string,
        name: string,
        rest: string,
        place: Place,
        lang: string,
        t: (key: string, args?: Record<string, string | number>) => string
    ): Promise<string> {
        const drafts = this.deps.drafts;
        if (!drafts) {
            return t('draft.none.hub');
        }
        if ('drafts' === name) {
            const mine = drafts.all().filter(d => d.owner === did || this.named(did, d.team));
            return mine.length
                ? t('draft.list', {
                      list: mine
                          .map(d => {
                              const title = this.deps.world.place(d.place)?.title ?? d.place;
                              return d.owner === did ? `${title} (${changes(d)})` : t('draft.list.team', { place: title, changes: changes(d), lead: d.owner });
                          })
                          .join(', '),
                  })
                : t('draft.list.none');
        }
        if (place.owner) {
            return t('build.boardRoom', { board: place.owner });
        }
        const found = this.draftFor(did, place.id);
        const draft = found?.data ?? null;
        const lead = found?.owner ?? did;
        if ('draft' === name) {
            if (draft && lead !== did) {
                return t('draft.status.team', { place: place.title, lead, changes: changes(draft) });
            }
            if (draft) {
                const said = t('draft.status', { place: place.title, changes: changes(draft), shared: draft.shared.join(', ') || t('build.none') });
                const clashes = mergeDraft(this.store, draft).clashes.length;
                return clashes ? `${said} ${t('draft.status.clashes', { count: clashes })}` : said;
            }
            const limit = this.deps.config.space.building.limits.drafts;
            if (drafts.of(did).length >= limit) {
                return t('draft.limit', { max: limit });
            }
            drafts.start(did, place.id, this.store.versionOf(place.id));
            this.deps.changed?.();
            return t('draft.started', { place: place.title });
        }
        if (!draft) {
            return t('draft.notOpen', { place: place.title });
        }
        //  what only the draft's builder does: its team doesn't
        if (lead !== did && ['discard', 'share', 'team'].includes(name)) {
            return t('draft.leadOnly', { lead });
        }
        if ('discard' === name) {
            const had = Object.keys(draft.places ?? {}).length > 0;
            drafts.remove(did, place.id);
            this.undos.delete(`${did} draft`);
            if (had) {
                this.reload();
            }
            this.deps.changed?.();
            return t('draft.discarded', { place: place.title });
        }
        if ('share' === name || 'team' === name) {
            const words = rest.split(/[\s,]+/).filter(Boolean);
            const sets: string[] = [];
            if (!(1 === words.length && 'none' === words[0]!.toLowerCase())) {
                for (const w of words) {
                    if (w.startsWith('@')) {
                        if (!this.deps.resolveHandle) {
                            return t('build.handles.no');
                        }
                        sets.push(await this.deps.resolveHandle(w.slice(1)));
                    } else {
                        parseSet(w);
                        sets.push(w);
                    }
                }
            }
            if ('team' === name) {
                //  those taken off it stop building in it at once
                draft.team = sets;
                drafts.save(did, draft);
                this.putOut(draft);
                this.deps.changed?.();
                return t('draft.team', { place: place.title, sets: sets.join(', ') || t('build.none') });
            }
            draft.shared = sets;
            drafts.save(did, draft);
            this.putOut(draft);
            this.deps.changed?.();
            return t('draft.shared', { place: place.title, sets: sets.join(', ') || t('build.none') });
        }
        if ('conflicts' === name) {
            const m = mergeDraft(this.store, draft);
            if (!m.clashes.length) {
                return t('draft.conflicts.none', { place: place.title });
            }
            return [
                t('draft.conflicts', { place: place.title, who: this.othersSince(draft, did).join(', ') || t('build.none') }),
                ...m.clashes.map(c => t('draft.conflict.line', { name: this.clashName(c), mine: this.clashWords(c.thing, c.mine, place, lang, t), theirs: this.clashWords(c.thing, c.theirs, place, lang, t) })),
                t('draft.conflicts.how'),
            ].join('\n');
        }
        if ('keep' === name) {
            return this.keep(did, lead, rest, draft, place, t);
        }
        //  publish: what merges goes in; clashes stay in the draft
        if (!this.deps.rights.mayBuild({ did }, place.id)) {
            return t('draft.publish.mayNot', { place: place.title });
        }
        if (!changes(draft)) {
            return t('draft.publish.nothing');
        }
        const store = this.store;
        const m = mergeDraft(store, draft);
        const clashList = m.clashes.map(c => this.clashName(c)).join(', ');
        if (!m.apply.length && !m.adds.length && !m.raw && !m.places.length) {
            if (m.clashes.length) {
                return t('draft.publish.allClash', { count: m.clashes.length, list: clashList });
            }
            drafts.remove(lead, place.id);
            this.undos.delete(`${did} draft`);
            this.deps.changed?.();
            return t('draft.publish.same', { place: place.title });
        }
        const over = [...new Set(draft.over ?? [])];
        //  the version credits everyone who built in it
        const others = [...new Set([lead, ...(draft.editors ?? [])])].filter(x => x !== did);
        const note = `published a draft${others.length ? ` with ${others.join(', ')}` : ''}${over.length ? `, over changes by ${over.join(', ')}` : ''}`;
        //  places dug in the draft become real, under the ids they had (kept
        //  free of every draft's and real place's when dug), or new ones if
        //  taken since
        const real = store.rawPlaces() as Record<string, unknown>[];
        const renamed = new Map<string, string>();
        const taken = new Set([...real.map(r => String(r.id)), ...this.draftPlaceIds()]);
        for (const r of m.places) {
            if (real.some(x => x.id === r.id)) {
                const id = freshId(String(r.title ?? r.id), taken);
                taken.add(id);
                renamed.set(String(r.id), id);
            }
        }
        const rename = (id: string) => renamed.get(id) ?? id;
        const renameIn = (r: Record<string, unknown>): Record<string, unknown> =>
            renamed.size
                ? { ...r, id: rename(String(r.id)), ...(Array.isArray(r.exits) ? { exits: (r.exits as { to: string }[]).map(e => ({ ...e, to: rename(e.to) })) } : {}) }
                : r;
        const raws = [...real.map(r => (r.id === place.id && m.raw ? m.raw : r)), ...m.places].map(r => renameIn(r as Record<string, unknown>));
        const shapes = new Map(placesOf({ ...this.deps.config, space: { ...this.deps.config.space, places: raws } } as HubConfig).map(p => [p.id, p]));
        const moved: string[] = [];
        store.batch(did, note, () => {
            if (m.raw || m.places.length) {
                store.importPlaces(this.deps.config, raws, did, note);
            }
            for (const a of m.apply) {
                if (!a.mine) {
                    store.removeId(a.id, did, note);
                } else if (!a.theirs) {
                    store.restore(a.mine, did, note);
                } else {
                    store.update(a.id, a.mine.place, a.mine.data, did, note);
                }
            }
            //  things made in the draft: placed again, roughly, if something
            //  now stands where they were
            const takenIn = new Map<string, Point[]>();
            const takenAt = (id: string, shape: Place): Point[] => {
                let list = takenIn.get(id);
                if (!list) {
                    list = [
                        ...store.instances(id).filter(i => i.type.startsWith('kind:') && i.data.at).map(i => i.data.at as Point),
                        ...Object.values(layoutOf(shape.size, shape.exits.map(e => e.name), this.deps.world.boardsIn(id), shape.spots, (shape.portals ?? []).map(x => x.name)).spots),
                    ];
                    takenIn.set(id, list);
                }
                return list;
            };
            for (const add of m.adds) {
                const where = rename(add.place);
                const shape = shapes.get(where) ?? place;
                const spots = takenAt(where, shape);
                let data = add.data;
                const at = data.at as Point | undefined;
                if (at && spots.some(p => Math.hypot(p.x - at.x, p.z - at.z) < Clear)) {
                    const spot = placeByRule(data.kind as Kind, shape.size, at, spots, (at.y ?? 0) > 1);
                    data = { ...data, at: spot.at, facing: spot.facing, rough: true };
                    moved.push(title(add));
                }
                if (data.at) {
                    spots.push(data.at as Point);
                }
                store.add(add.type, where, data, did, note);
            }
        });
        if (m.clashes.length) {
            afterPublish(store, draft, m);
            drafts.save(lead, draft);
        } else {
            drafts.remove(lead, place.id);
        }
        this.undos.delete(`${did} draft`);
        //  (its own places go from the drafts and come back real: anyone in
        //  one stays; only one renamed, its id taken meanwhile by an
        //  admin's import, puts them back where it was dug from)
        this.reload();
        this.deps.changed?.();
        const said = m.clashes.length
            ? t('draft.published.some', { place: place.title, count: m.clashes.length, list: clashList })
            : t('draft.published', { place: place.title });
        return moved.length ? `${said} ${t('draft.published.moved', { list: moved.join(', ') })}` : said;
    }

    //  /keep mine|theirs|both THING: one clash settled, in the draft
    private keep(did: string, lead: string, rest: string, draft: DraftData, place: Place, t: (key: string, args?: Record<string, string | number>) => string): string {
        const k = /^(mine|theirs|both)\s+(.+)$/i.exec(rest.trim());
        if (!k) {
            return t('draft.keep.usage');
        }
        const which = k[1]!.toLowerCase();
        const want = plainName(unquote(k[2]!));
        const clashes = mergeDraft(this.store, draft).clashes;
        const c =
            clashes.find(x => x.key === want || plainName(this.clashName(x)) === want) ?? clashes.find(x => plainName(this.clashName(x)).startsWith(want));
        if (!c) {
            return t('draft.keep.unknown', { name: unquote(k[2]!) });
        }
        const name = this.clashName(c);
        draft.bases ??= {};
        if (c.thing) {
            const mine = c.mine as Instance | null;
            if ('theirs' === which) {
                delete draft.things[c.key];
                delete draft.bases[c.key];
            } else if ('mine' === which) {
                draft.bases[c.key] = c.theirs as Instance | null;
            } else {
                if (!mine) {
                    return t('draft.keep.bothGone', { name });
                }
                const id = `d${draft.next++}`;
                draft.things[id] = { ...mine, id, key: null, data: { ...mine.data, rough: true } };
                delete draft.things[c.key];
                delete draft.bases[c.key];
            }
        } else {
            if ('both' === which) {
                return t('draft.keep.bothThings', { name });
            }
            const base = draft.rawBase ?? { id: place.id };
            if ('theirs' === which) {
                draft.raw = withSetting(draft.raw ?? { id: place.id }, c.key, c.theirs);
            }
            draft.rawBase = withSetting(base, c.key, c.theirs);
        }
        if ('mine' === which) {
            draft.over = [...(draft.over ?? []), ...this.othersSince(draft, did)];
        }
        draft.edits++;
        this.deps.drafts!.save(lead, draft);
        this.deps.changed?.();
        return t(`draft.keep.${which}`, { name });
    }

    //  Who else changed |draft|'s place since it began
    private othersSince(draft: DraftData, did: string): string[] {
        return [...new Set(this.store.history(draft.place).filter(v => v.version > (draft.from ?? draft.base) && v.by !== did).map(v => v.by))];
    }

    //  A clash as its builder names it: the thing, or the setting
    private clashName(c: Clash): string {
        if (c.thing) {
            const i = (c.mine ?? c.theirs) as Instance | null;
            return i ? title(i) : c.key;
        }
        if ('title' === c.key) {
            return 'name';
        }
        return c.key.startsWith('features.') ? `feature ${c.key.slice('features.'.length)}` : c.key;
    }

    //  One side of a clash, in words
    private clashWords(thing: boolean, v: unknown, place: Place, lang: string, t: (key: string, args?: Record<string, string | number>) => string): string {
        if (thing) {
            const i = v as Instance | null;
            if (!i) {
                return t('draft.clash.gone');
            }
            const said = this.sentence(lang, i, place, true);
            return i.data.description ? `${said} "${short(String(i.data.description))}"` : said;
        }
        if (undefined === v || null === v) {
            return t('draft.clash.none');
        }
        return 'string' === typeof v ? `"${short(v)}"` : short(JSON.stringify(v));
    }

    //  Whether |did| is drafting the place they stand in: shown to others
    //  as a mark on them, so pointing at nothing is explained
    drafting(did: string): boolean {
        const s = this.deps.world.where.get(did);
        return !!s && !!this.draftFor(did, s.place);
    }

    //  |state| as |viewer| sees it: their drafts, and those shared with
    //  them, over the real places (each viewer's own; step 3b)
    overlay(viewer: string | null, state: LiveState): LiveState {
        const drafts = this.deps.drafts;
        if (!viewer || !drafts) {
            return state;
        }
        const seen = drafts.all().filter(d => this.sees(viewer, d));
        if (!seen.length) {
            return state;
        }
        let entities = state.entities;
        for (const d of seen) {
            const real = this.deps.world.place(d.place);
            if (!real) {
                continue;
            }
            const prev = this.sp;
            this.sp = new DraftSpace(this.store, d);
            try {
                const place = this.draftPlace(real);
                const shapes = new Map<string, Place | null>();
                const shapeOf = (id: string): Place | null => {
                    if (!shapes.has(id)) {
                        const p = this.deps.world.place(id);
                        shapes.set(id, p ? this.draftPlace(p) : null);
                    }
                    return shapes.get(id)!;
                };
                const hidden = new Set(Object.keys(d.things).map(id => `built:${id}`));
                const added = this.sp
                    .instances()
                    .filter(i => i.id in d.things)
                    .map(i => {
                        const where = shapeOf(i.place);
                        return where ? this.entityOf(i, where, 'en', true) : null;
                    })
                    .filter((e): e is BuiltEntity => !!e);
                const zoneId = `zone:${d.place}`;
                entities = [
                    ...entities
                        .filter(e => !hidden.has(e.id))
                        .map(e => {
                            if (e.id !== zoneId || !d.raw) {
                                return e;
                            }
                            const was = (e as { exits?: { name: string; to: string }[] }).exits ?? [];
                            return {
                                ...e,
                                title: place.title,
                                description: place.description,
                                layout: this.layoutFor(place),
                                exits: place.exits.map(x => was.find(w => w.name === x.name) ?? { name: x.name, to: `zone:${x.to}` }),
                            } as typeof e;
                        }),
                    ...added,
                ];
            } finally {
                this.sp = prev;
            }
        }
        return { ...state, entities };
    }

    //  ---- things

    private thingsIn(placeId: string): Instance[] {
        return this.sp.instances(placeId).filter(i => i.type.startsWith('kind:'));
    }

    private thingsBy(did: string): number {
        return this.sp.instances().filter(i => i.type.startsWith('kind:') && i.data.by === did).length;
    }

    //  |text| as one of the things here: `it`, an id, or a title
    private findThing(did: string, placeId: string, text: string, kind?: Kind): Instance | null {
        const want = plainName(unquote(text));
        if (!want) {
            return null;
        }
        const here = this.thingsIn(placeId).filter(i => !kind || i.data.kind === kind);
        if ('it' === want) {
            const last = this.last.get(did);
            return here.find(i => i.id === last) ?? null;
        }
        if (/^i\d+$/.test(want)) {
            return here.find(i => i.id === want) ?? null;
        }
        const named = (i: Instance) => plainName(String(i.data.title ?? ''));
        return here.find(i => named(i) === want) ?? here.find(i => named(i).startsWith(want)) ?? null;
    }

    //  A thing at the start of |text|, and the rest: the thing quoted, or
    //  the longest start of the words that names one
    private thingAndRest(did: string, placeId: string, text: string, kind?: Kind): { thing: Instance; rest: string } | null {
        const q = /^"([^"]+)"\s+([\s\S]+)$/.exec(text.trim());
        if (q) {
            const thing = this.findThing(did, placeId, q[1]!, kind);
            return thing ? { thing, rest: q[2]!.trim() } : null;
        }
        const words = text.trim().split(/\s+/);
        for (let n = words.length - 1; n >= 1; n--) {
            const thing = this.findThing(did, placeId, words.slice(0, n).join(' '), kind);
            if (thing) {
                return { thing, rest: words.slice(n).join(' ') };
            }
        }
        return null;
    }

    //  Where people and things stand in |place|, but |except|: kept clear of
    private taken(place: Place, except: string | null): Point[] {
        const out: Point[] = [];
        for (const [, s] of this.deps.world.where) {
            if (s.place === place.id) {
                out.push(this.deps.world.whereNow(s));
            }
        }
        for (const i of this.thingsIn(place.id)) {
            if (i.id !== except && i.data.at) {
                out.push(i.data.at as Point);
            }
        }
        for (const p of Object.values(this.layoutFor(place).spots)) {
            out.push(p);
        }
        return out;
    }

    private change(did: string, placeId: string, thing: Instance, data: Record<string, unknown>, note: string): Instance {
        const after = this.sp.update(thing.id, placeId, data, did, note);
        this.remember(did, { place: placeId, versions: { [placeId]: this.sp.versionOf(placeId) }, thing: { before: thing, id: thing.id } });
        this.last.set(did, thing.id);
        this.deps.changed?.();
        return after;
    }

    //  ---- places

    featuresIn(place: Place): Feature[] {
        const layout = this.layoutFor(place);
        const things = this.thingsIn(place.id).map(i => ({ id: i.id, title: String(i.data.title ?? ''), at: i.data.at as Point }));
        return featuresOf(place.size, layout?.spots ?? {}, place.features ?? {}, things);
    }

    //  A place's layout from the place itself (a draft's size, say)
    private layoutFor(place: Place): Layout {
        return layoutOf(place.size, place.exits.map(e => e.name), this.deps.world.boardsIn(place.id), place.spots, (place.portals ?? []).map(x => x.name));
    }

    //  The real place, with its own settings as the draft has them
    private draftPlace(real: Place): Place {
        const config = { ...this.deps.config, space: { ...this.deps.config.space, places: this.sp.rawPlaces() } } as HubConfig;
        const p = placesOf(config).find(x => x.id === real.id);
        if (!p) {
            return real;
        }
        const { features: _, ...without } = real;
        return {
            ...without,
            //  the real place's ways out (boards' doors among them), and the
            //  draft's own
            exits: [...real.exits.filter(e => e.board || p.exits.some(x => x.name === e.name)), ...p.exits.filter(e => !real.exits.some(x => x.name === e.name))],
            title: p.title,
            description: p.description,
            size: p.size,
            spots: p.spots,
            ...(p.height ? { height: p.height } : {}),
            ...(p.features ? { features: p.features } : {}),
        };
    }

    private placeNamed(text: string): Place | null {
        const want = plainName(text);
        const hub = this.deps.world.places.filter(p => !p.owner && !p.draftOf);
        return hub.find(p => p.id === want) ?? hub.find(p => plainName(p.title) === want) ?? null;
    }

    //  One place's raw settings changed by |edit|, checked, kept, and in
    //  the world at once
    private async changePlaces(did: string, place: Place, edit: (raw: Record<string, unknown>) => Record<string, unknown>, note: string): Promise<void> {
        const raws = this.sp.rawPlaces() as Record<string, unknown>[];
        await this.setPlaces(did, place.id, raws.map(r => (r.id === place.id ? edit(r) : r)), note, [place.id]);
    }

    private async setPlaces(did: string, placeId: string, next: unknown[], note: string, touched: string[]): Promise<void> {
        const before = this.sp.rawPlaces();
        //  checked as hub.json's were: it throws saying why not
        this.sp.importPlaces(this.deps.config, next, did, note);
        if (this.sp === this.store) {
            this.reload();
        }
        const versions: Record<string, number> = {};
        for (const p of touched) {
            versions[p] = this.sp.versionOf(p);
        }
        this.remember(did, { place: placeId, versions, places: before });
    }

    //  The world made again from the store's places
    //  The world made again from the store's places, and the places dug in
    //  drafts, marked as theirs. Anyone in a place that went (a draft's,
    //  discarded or undone) is put back where it was dug from
    reload(): void {
        const config = { ...this.deps.config, space: { ...this.deps.config.space, places: this.store.rawPlaces() } } as HubConfig;
        const places = placesOf(config);
        for (const d of this.deps.drafts?.all() ?? []) {
            const own = Object.keys(d.places ?? {});
            if (!own.length) {
                continue;
            }
            try {
                const raws = new DraftSpace(this.store, d).rawPlaces();
                const drafted = placesOf({ ...this.deps.config, space: { ...this.deps.config.space, places: raws } } as HubConfig);
                for (const p of drafted.filter(x => own.includes(x.id))) {
                    places.push({ ...p, entry: false, draftOf: { owner: d.owner, place: d.place } });
                }
            } catch (e) {
                this.deps.log?.(`building: ${d.owner}'s draft of ${d.place}: ${(e as Error).message}`);
            }
        }
        this.deps.world.setHubPlaces(places);
        this.deps.changed?.();
    }

    //  The draft |did| builds in at |placeId|: their own, or else one
    //  they're on the team of (one at a time: their own comes first)
    draftFor(did: string, placeId: string): { owner: string; data: DraftData } | null {
        const drafts = this.deps.drafts;
        const own = drafts?.get(did, placeId);
        if (own) {
            return { owner: did, data: own };
        }
        const team = drafts?.all().find(d => d.place === placeId && this.named(did, d.team));
        return team ? { owner: team.owner, data: team } : null;
    }

    //  Anyone in |d|'s places who may no longer see it goes back where
    //  they were dug from
    private putOut(d: DraftData): void {
        const world = this.deps.world;
        for (const [who, s] of [...world.where]) {
            if (d.places?.[s.place] && !this.maySee(who, s.place)) {
                world.move(who, d.place, null, 'the hub');
            }
        }
    }

    //  Whether |did| is in any of |sets|
    private named(did: string, sets: string[] | undefined): boolean {
        return !!sets?.length && this.deps.rights.deps.inAny({ did }, sets.map(parseSet));
    }

    //  Whether |did| sees |d|: its builder, its team, those it's shared with
    private sees(did: string, d: DraftData & { owner: string }): boolean {
        return d.owner === did || this.named(did, d.shared) || this.named(did, d.team);
    }

    //  Every place dug in a draft, anyone's: kept free when digging
    private draftPlaceIds(): string[] {
        return (this.deps.drafts?.all() ?? []).flatMap(d => Object.keys(d.places ?? {}));
    }

    //  Whether |did| may see and go into |placeId|: anyone, unless it was
    //  dug in a draft; then its builder and those they share the draft with
    maySee(did: string | null, placeId: string): boolean {
        const p = this.deps.world.place(placeId);
        if (!p?.draftOf) {
            return true;
        }
        if (!did) {
            return false;
        }
        if (p.draftOf.owner === did) {
            return true;
        }
        const d = this.deps.drafts?.get(p.draftOf.owner, p.draftOf.place);
        return !!d && this.sees(did, { ...d, owner: p.draftOf.owner });
    }

    //  The ways out of |placeId| only |did| has: into places dug in their
    //  draft of it (or one shared with them), where their draft puts them
    ownExits(did: string, placeId: string): OwnExit[] {
        const real = this.deps.world.place(placeId);
        if (!real || real.owner || !this.deps.drafts) {
            return [];
        }
        const out: OwnExit[] = [];
        for (const d of this.deps.drafts.all()) {
            if (d.place !== placeId || !Object.keys(d.places ?? {}).length) {
                continue;
            }
            if (!this.sees(did, d)) {
                continue;
            }
            const prev = this.sp;
            this.sp = new DraftSpace(this.store, d);
            try {
                const drafted = this.draftPlace(real);
                const spots = this.layoutFor(drafted).spots;
                for (const e of drafted.exits) {
                    if (d.places?.[e.to] && !out.some(x => x.name === e.name)) {
                        out.push({ ...e, ...(spots[`exit:${e.name}`] ? { at: spots[`exit:${e.name}`] } : {}) });
                    }
                }
            } finally {
                this.sp = prev;
            }
        }
        return out;
    }

    //  ---- undo

    //  a builder's undoing, apart for their drafts
    private undoKey(did: string): string {
        return this.sp === this.store ? did : `${did} draft`;
    }

    private remember(did: string, u: Undo): void {
        const key = this.undoKey(did);
        const list = [...(this.undos.get(key) ?? []), u].slice(-UndoDepth);
        this.undos.set(key, list);
    }

    private undo(did: string, place: Place, t: (key: string, args?: Record<string, string | number>) => string): string {
        const key = this.undoKey(did);
        const list = this.undos.get(key) ?? [];
        const at = list.map(u => u.place).lastIndexOf(place.id);
        if (at < 0) {
            return t('build.undo.none');
        }
        const u = list[at]!;
        for (const [p, v] of Object.entries(u.versions)) {
            if (this.sp.versionOf(p) !== v) {
                return t('build.undo.since', { place: place.title });
            }
        }
        if (u.places) {
            this.sp.importPlaces(this.deps.config, u.places, did, 'undone');
            if (this.sp === this.store) {
                this.reload();
            }
        } else if (u.thing) {
            if (u.thing.before) {
                this.sp.restore(u.thing.before, did, 'undone');
            } else {
                this.sp.removeId(u.thing.id, did, 'undone');
            }
            this.deps.changed?.();
        }
        this.undos.set(key, list.filter((_, i) => i !== at));
        return t('build.undone', { place: place.title });
    }

    private recent(did: string): number {
        const since = this.now() - 60_000;
        const list = (this.edits.get(did) ?? []).filter(x => x > since);
        this.edits.set(did, list);
        return list.length;
    }

    //  ---- words

    //  "stands by the fireplace, facing the window"
    private whereIn(lang: string, i: Instance, place: Place, t: (key: string, args?: Record<string, string | number>) => string): string {
        const at = i.data.at as Point;
        const w = whereWords(at, Number(i.data.facing ?? 0), this.featuresIn(place), i.id);
        const where = t('place.where', { rel: w.by.relation, feature: w.by.feature });
        void lang;
        return 'sign' === i.data.kind || 'light' === i.data.kind ? where : `${where}, ${this.facesIn(i, place, t, true)}`;
    }

    private facesIn(i: Instance, place: Place, t: (key: string, args?: Record<string, string | number>) => string, with_ = false): string {
        const w = whereWords(i.data.at as Point, Number(i.data.facing ?? 0), this.featuresIn(place), i.id);
        const faces = w.faces.feature ?? t(`way.${w.faces.way}`);
        return with_ ? t('place.facing', { faces }) : faces;
    }

    //  The line `look` shows for a thing
    sentence(lang: string, i: Instance, place: Place, withText = false): string {
        const t = (key: string, args?: Record<string, string | number>) => this.deps.strings.t(lang, key, args);
        const thing = cap(withArticle(String(i.data.title ?? i.data.kind), 'a'));
        const line = `${thing} ${this.whereIn(lang, i, place, t)}.`;
        const text = withText && i.data.text ? ` ${t('place.reads', { text: String(i.data.text) })}` : '';
        return line + text;
    }
}

//  ---- reading what's typed

const Prepositions = ['by', 'near', 'beside', 'against', 'in', 'on', 'at', 'to', 'under', 'next to'];
const Opposite: Record<string, string> = {
    north: 'south',
    south: 'north',
    east: 'west',
    west: 'east',
    northeast: 'southwest',
    southwest: 'northeast',
    northwest: 'southeast',
    southeast: 'northwest',
    up: 'down',
    down: 'up',
    in: 'out',
    out: 'in',
};

//  How many things a draft changed, its settings counting as one
//  the same places, whatever order their keys came in
const stableKey = (v: unknown) => JSON.stringify(v ?? {}, (_k, x) => (x && 'object' === typeof x && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

const short = (s: string, max = 80) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function changes(d: DraftData): number {
    return Object.keys(d.things).length + (d.raw ? 1 : 0);
}

//  "the armchair by the fireplace": what comes before the first
//  preposition, and after it; a trailing "up" (a light put up high)
export function splitAt(text: string): { head: string; tail: string; up: boolean } {
    let s = text.trim();
    let up = false;
    if (/\s+up$/i.test(s) || /^up$/i.test(s)) {
        up = true;
        s = s.replace(/\s*up$/i, '').trim();
    }
    const quoted = /^"([^"]*)"\s*(.*)$/.exec(s);
    const after = (rest: string) => rest.replace(new RegExp(`^(?:${Prepositions.join('|')})\\s+`, 'i'), '').trim();
    if (quoted) {
        return { head: quoted[1]!, tail: after(quoted[2] ?? ''), up };
    }
    const words = s.split(/\s+/).filter(Boolean);
    for (let i = 1; i < words.length; i++) {
        const two = `${words[i]} ${words[i + 1] ?? ''}`.toLowerCase();
        if ('next to' === two) {
            return { head: words.slice(0, i).join(' '), tail: words.slice(i + 2).join(' '), up };
        }
        if (Prepositions.includes(words[i]!.toLowerCase())) {
            return { head: words.slice(0, i).join(' '), tail: words.slice(i + 1).join(' '), up };
        }
    }
    return { head: s, tail: '', up };
}

export const unquote = (s: string) => s.trim().replace(/^["“”']+|["“”']+$/g, '').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const round = (n: number) => Math.round(n * 100) / 100;
const snap15 = (deg: number) => (((Math.round(deg / 15) * 15) % 360) + 360) % 360;
const title = (i: Instance) => String(i.data.title ?? i.data.kind);

//  A length as typed, in metres: "12 m", "30 ft", "30 feet", "4.5"; a bare
//  number in the person's own units (decision 12f). null if not one
export function lengthOf(text: string, system: UnitSystem = 'metric'): number | null {
    const m = /^(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|foot|')?$/i.exec(text.trim());
    if (!m) {
        return null;
    }
    const n = Number(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    const feet = unit ? /^(ft|feet|foot|')$/.test(unit) : 'imperial' === system;
    const metres = feet ? n * 0.3048 : n;
    return metres > 0 && metres <= 500 ? metres : null;
}

//  A place id from a title, not one of |taken|
export function freshId(title: string, taken: Set<string>): string {
    const base =
        title
            .toLowerCase()
            .replace(/^(the|a|an)\s+/, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 20)
            .replace(/-+$/, '') || 'place';
    let id = base;
    for (let n = 2; taken.has(id); n++) {
        id = `${base.slice(0, 20)}-${n}`;
    }
    return id;
}
