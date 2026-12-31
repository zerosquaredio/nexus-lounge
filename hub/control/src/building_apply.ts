//  An edit done: each op's own checks, the change to the place or the thing, and what
//  its builder is told.

import { type Opening, openingsOf, openingWords } from '../web/partition.js';
import { isSphere, outlineOf, type Shape as RoomShape, Shapes as RoomShapes } from '../web/room_shape.js';
import { Savers, SlotNames } from './arcade.ts';
import { Building, HubActor } from './building.ts';
import type { FigureData } from './building_figures.ts';
import {
    type Anchor, cableOf, type CarryBy, colourName, colourOf, Colours, type EditReply, GameIds, Globes, isBuilt,
    KindSizes, type LibraryPick, MaxDescription, MaxSignText, MaxTitle, MinThing, NodeIds, playsOf,
    proportioned, type Reaction, Screens, Shapes, Sides, type Tilt, type Tool, Tools, ToolTitles, Wakes,
    wakesOf, Weight,
} from './building_ops.ts';
import { evenly } from './building_under.ts';
import {
    cap, cm, freshId, type Input, isReply, lean, nextTitle, norm, onWall, Opposite, replier, round, said, SatelliteWords,
    short, snap15, type T, title, unquote,
} from './building_text.ts';
import { houseRulesOf } from './house_rules.ts';
import { OrbitGroups } from './orbits.ts';
import { DefaultHeight } from './physics.ts';
import {
    type Feature, findFeature, type Kind, Kinds, placeByRule, plainName, wayOf, withArticle,
} from './placement.ts';
import { point, type Point } from './space.ts';
import type { UnitSystem } from './strings.ts';
import { DefaultItems, facingOf, FeatureNameRe, type Place, type TextRule, TextRules } from './world.ts';
import type { Instance, Kit } from './world_store.ts';

//  |v|, metres in a thing's model as it's fitted, in its place: turned to its
//  look's front, leaned and turned as the thing is (web/space_people.js)
export function stoodAs(data: Record<string, unknown>, v: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const rad = (d: unknown): number => (Number(d ?? 0) * Math.PI) / 180;
    const about = (p: { x: number; y: number; z: number }, a: number) => ({ x: p.x * Math.cos(a) + p.z * Math.sin(a), y: p.y, z: p.z * Math.cos(a) - p.x * Math.sin(a) });
    const tilt = data.tilt as Tilt | undefined;
    const [f, s] = [rad(tilt?.forward), rad(tilt?.side)];
    const a = about(v, -rad(data.front));
    const b = { x: a.x * Math.cos(s) - a.y * Math.sin(s), y: a.x * Math.sin(s) + a.y * Math.cos(s), z: a.z };
    const c = { x: b.x, y: b.y * Math.cos(f) - b.z * Math.sin(f), z: b.y * Math.sin(f) + b.z * Math.cos(f) };
    return about(c, Math.PI - rad(data.facing));
}

export class BuildingApply {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  The size of |thing|'s own: its kit's; else its model's, as made (no
    //  larger than its place); else its kind's
    private ownSize(did: string, thing: Instance, widest: number, top: number): { x: number; y: number; z: number } {
        const kit = this.b.kits.kitOfType((this.b.sp.byId(thing.id) ?? thing).type);
        const kits = kit && (this.b.kits.kitFields(kit, thing.data.sized).size as { x: number; y: number; z: number } | undefined);
        if (kits) {
            return kits;
        }
        const look = thing.data.look as { name: string; n: number } | undefined;
        const model = look && this.b.deps.library?.(look.name, look.n, 'model', did)?.size;
        return model ? proportioned(model, model.y, widest, top) : KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
    }

    //  An edit (or a line, read into one) in |place|: what anyone may ask,
    //  then the rights and limits, then the edit itself
    async apply(
        did: string,
        name: string,
        rest: string,
        input: Input,
        place: Place,
        lang: string,
        units: UnitSystem | undefined,
        t: T,
        drafting: boolean
    ): Promise<EditReply> {
        const r = replier(t);
        const world = this.b.deps.world;
        const standing = world.where.get(did)!;
        const me = { did };
        const placeName = place.title;
        const features = this.b.featuresIn(place);
        if ('features' === name) {
            return r('build.features', { list: features.map(f => f.name).join(', ') });
        }
        if ('history' === name) {
            const versions = this.b.store.history(place.id).slice(0, 5);
            return versions.length
                ? said('build.history', versions.map(v => t('build.history.line', { version: v.version, at: v.at.slice(0, 16).replace('T', ' '), by: v.by, note: v.note })).join('\n'))
                : r('build.history.none', { place: placeName });
        }
        if (place.owner) {
            return r('build.boardRoom', { board: place.owner });
        }
        if ('kits' === name) {
            return this.b.kits.kitsSaid(did, 'line' in input ? unquote(rest) : (input.op.name ?? ''), t);
        }
        if ('fitting' === name && !('line' in input)) {
            const id = input.op.thing;
            return this.b.figures.fitting(did, this.b.thingsIn(place.id).find(i => i.id === id) ?? null, t);
        }
        if ('parting' === name && !('line' in input)) {
            const id = input.op.thing;
            return this.b.parts.parting(this.b.thingsIn(place.id).find(i => i.id === id) ?? null, t);
        }
        //  one's own avatar standing here, put on: anyone's to do with theirs,
        //  but leaving what they wore in its place is building
        if ('wear' === name) {
            const whole = 'line' in input ? this.b.findThing(did, place.id, rest) : null;
            const found = whole || !('line' in input) ? null : this.b.thingAndRest(did, place.id, rest);
            const swap = 'line' in input ? /^(swap|and leave mine|leave mine)$/i.test(found?.rest ?? '') : !!input.op.swap;
            const id = 'line' in input ? undefined : input.op.thing;
            const thing = whole ?? (swap || !found ? found?.thing : null) ?? this.b.thingsIn(place.id).find(i => i.id === id) ?? null;
            if (swap) {
                const root = place.draftOf?.place ?? place.id;
                const watching = this.b.deps.spectator?.(did, root);
                if (watching) {
                    return said('build.spectator', watching);
                }
                if (!drafting && !this.b.deps.rights.mayBuild(me, place.id)) {
                    return r('build.mayNot', { place: placeName });
                }
            }
            const most = this.b.deps.config.space.building.limits.editsPerMinute;
            if (this.b.edits.full(did, most)) {
                return r('build.limit.edits', { max: most });
            }
            this.b.edits.add(did);
            return this.b.figures.wear(did, place, thing, swap, t);
        }
        const owns = this.b.deps.rights.owns(me, place.id);
        //  agreeing to a place's house rules at its door (H48 step 7)
        if ('agree' === name) {
            return said('build.agree', this.b.deps.agree ? this.b.deps.agree(did) : t('build.agree.none'));
        }
        //  its house rules, shown at its door before one goes in (step 7):
        //  set by its owners; a board's rooms', by the board
        if ('houserules' === name) {
            const root = place.draftOf?.place ?? place.id;
            const real = this.b.deps.world.place(root);
            const rootTitle = real?.title ?? placeName;
            const given = 'line' in input ? rest : (input.op.text ?? '');
            if (!given.trim()) {
                return real?.houseRules ? r('build.houserules', { place: rootTitle, rules: real.houseRules }) : r('build.houserules.none', { place: rootTitle });
            }
            if (real?.owner) {
                return r('build.houserules.board', { place: rootTitle, bbs: real.owner });
            }
            if (root === this.b.deps.world.entry.id) {
                return r('build.houserules.entry', { place: rootTitle });
            }
            if (!this.b.deps.rights.owns(me, root)) {
                return r('build.houserules.owners', { place: rootTitle });
            }
            const text = 'none' === given.trim().toLowerCase() ? null : houseRulesOf(unquote(given));
            this.b.store.setPlaceSetting(this.b.deps.config, root, 'houseRules', text ?? undefined, did, text ? 'house rules' : 'no house rules');
            this.b.reload();
            return text ? r('build.houserules.set', { place: rootTitle, rules: text }) : r('build.houserules.cleared', { place: rootTitle });
        }
        if ('rules' === name) {
            const rule = ('line' in input ? (rest.split(/\s+/)[0] ?? '') : (input.op.rule ?? '')).toLowerCase();
            const root = place.draftOf?.place ?? place.id;
            const rootTitle = this.b.deps.world.place(root)?.title ?? placeName;
            if (!rule) {
                return r('build.rules', { place: rootTitle, rule: t(`build.rules.${this.b.textRule(root)}`) });
            }
            if (!(TextRules as readonly string[]).includes(rule)) {
                return r('build.usage.rules');
            }
            if (!this.b.deps.rights.owns(me, root)) {
                return r('build.rules.owners', { place: rootTitle });
            }
            this.b.store.setPlaceRules(this.b.deps.config, root, rule as TextRule, did);
            this.b.reload();
            return r('build.rules.set', { place: rootTitle, rule: t(`build.rules.${rule}`) });
        }
        if ('items' === name) {
            //  what may be carried out of and into it (§10.3), its owners'
            const root = place.draftOf?.place ?? place.id;
            const real = this.b.deps.world.place(root);
            const rootTitle = real?.title ?? placeName;
            let given: { in?: boolean; out?: boolean; max?: number } | null = null;
            if ('line' in input) {
                if (rest) {
                    const words = rest.toLowerCase().split(/[\s,]+/).filter(Boolean);
                    given = {};
                    for (let i = 0; i < words.length; i += 2) {
                        const k = words[i]!;
                        const v = words[i + 1] ?? '';
                        const yes = /^(yes|on|true|allowed)$/.test(v);
                        const no = /^(no|off|false|none)$/.test(v);
                        if (('in' === k || 'out' === k) && (yes || no)) {
                            given[k] = yes;
                        } else if ('max' === k && /^\d{1,2}$/.test(v) && Number(v) <= 50) {
                            given.max = Number(v);
                        } else {
                            return r('build.usage.items');
                        }
                    }
                }
            } else if (input.op.items) {
                given = input.op.items;
            }
            const now = { ...DefaultItems, ...(real?.items ?? {}) };
            const words = (x: typeof now) => ({ place: rootTitle, out: t(x.out ? 'build.items.yes' : 'build.items.no'), in: t(x.in ? 'build.items.yes' : 'build.items.no'), max: x.max });
            if (!given) {
                return r('build.items', words(now));
            }
            if (!this.b.deps.rights.owns(me, root)) {
                return r('build.items.owners', { place: rootTitle });
            }
            const next = { ...now, ...given };
            const same = next.out === DefaultItems.out && next.in === DefaultItems.in && next.max === DefaultItems.max;
            this.b.store.setPlaceSetting(this.b.deps.config, root, 'items', same ? undefined : next, did, `items: out ${next.out}, in ${next.in}, max ${next.max}`);
            this.b.reload();
            return r('build.items.set', words(next));
        }
        //  what the library has (decision 11's "?"): anyone may ask
        const asking = 'line' in input ? ('floor' === name || 'walls' === name || 'scene' === name) && /\?\s*$/.test(rest) : 'library' === input.op.op;
        if (asking) {
            const ask = 'line' in input ? { suits: 'floor' === name ? 'floor' : 'scene' === name ? 'room' : 'wall', name: unquote(rest.replace(/\?\s*$/, '')).trim().toLowerCase() } : { suits: input.op.suits ?? '', name: (input.op.name ?? '').trim().toLowerCase() };
            //  what a paint gun may lay on: any picture there is
            if ('paint' === ask.suits) {
                const library = this.b.kits.pictures(did);
                return { ...(library.length ? said('build.library.names', t('build.library.names', { what: ask.suits, list: library.map(l => l.name).join(', ') })) : said('build.library.none', t('build.library.none'))), library };
            }
            return this.b.kits.librarySaid(did, ask.suits, ask.name, t);
        }
        const builds = this.b.deps.rights.mayBuild(me, place.id);
        const limits = this.b.deps.config.space.building.limits;
        const thingsHere = this.b.thingsIn(place.id).length;
        if ('build' === name) {
            const who = owns ? 'build.status.owner' : builds ? 'build.status.builder' : 'build.status.not';
            const text = `${t(who, { place: placeName })} ${t('build.status.limits', { things: thingsHere, max: limits.thingsPerPlace, edits: Math.max(0, limits.editsPerMinute - this.b.edits.count(did)) })}`;
            const reply = said(who, drafting ? `${text} ${t('draft.status.on', { place: placeName })}` : text);
            //  where edits would go: the draft open here, the place itself,
            //  or a new draft if there's room for one
            const full = drafting || builds || !this.b.deps.drafts ? null : this.b.drafts.draftsFull(did, t);
            this.b.throwing.read(place.id);
            const mode = drafting ? 'draft' : builds ? 'live' : !this.b.deps.drafts ? null : full ? 'full' : 'draft';
            return mode ? { ...reply, build: { mode, ...(full ? { why: full.said } : {}) } } : reply;
        }
        if (('builders' === name || 'moderators' === name) && !owns) {
            return r(`build.${name}.owners`, { place: placeName });
        }
        //  anyone may edit their own draft; only builders build for everyone
        if (!builds && !drafting) {
            return r('build.mayNot', { place: placeName });
        }
        if ('undo' === name) {
            return this.b.undoing.step('back', did, place, t);
        }
        if ('redo' === name) {
            return this.b.undoing.step('again', did, place, t);
        }
        //  every edit counts against the minute's limit
        if (HubActor !== did && this.b.edits.full(did, limits.editsPerMinute)) {
            return r('build.limit.edits', { max: limits.editsPerMinute });
        }
        this.b.edits.add(did);
        const here = world.whereNow(standing);
        const parsed = 'line' in input ? await this.b.parsing.parse(did, name, rest, place, units, t) : input.op;
        if (isReply(parsed)) {
            return parsed;
        }
        const op = parsed;
        //  what typing may do here (step 5c, decision 7 of §9.5)
        if ('line' in input) {
            const refused = this.b.byRule(did, place, op, t);
            if (refused) {
                return refused;
            }
        }
        //  a thing here by its id
        const thingOf = (id: string | undefined): Instance | null => (id ? (this.b.thingsIn(place.id).find(i => i.id === id) ?? null) : null);
        const the = (i: Instance) => cap(withArticle(title(i), 'the'));
        //  no more things here, or of this builder's
        const noRoom = (more = 1): EditReply | null =>
            thingsHere + more > limits.thingsPerPlace
                ? r('build.limit.things', { place: placeName, max: limits.thingsPerPlace })
                : HubActor !== did && this.b.thingsBy(did) + more > limits.thingsPerBuilder
                  ? r('build.limit.mine', { max: limits.thingsPerBuilder })
                  : null;
        switch (op.op) {
            case 'make': {
                //  of a kit (step 5c): by name or id, or a kind that's none
                let kit: Kit | null = null;
                if (op.kit) {
                    kit = this.b.kits.kitNamed(did, op.kit);
                    if (!kit) {
                        return r('build.kit.unknown', { name: unquote(op.kit) });
                    }
                } else if (op.kind && !Kinds.includes(op.kind.toLowerCase() as Kind)) {
                    kit = this.b.kits.kitNamed(did, op.kind);
                }
                const kind = (kit ? kit.data.kind : String(op.kind ?? '').toLowerCase()) as Kind;
                if (!kind) {
                    return r('build.usage.make', { kinds: Kinds.join(', ') });
                }
                if (!Kinds.includes(kind)) {
                    return r('build.kind.unknown', { kind, kinds: Kinds.join(', ') });
                }
                const sized = op.sized?.toLowerCase();
                if (sized && !kit?.data.sizes?.[sized]) {
                    return kit
                        ? r('build.kit.sizeUnknown', { kit: kit.name, size: sized, sizes: Object.keys(kit.data.sizes ?? {}).join(', ') || t('build.none') })
                        : r('build.usage.make', { kinds: Kinds.join(', ') });
                }
                const full = noRoom();
                if (full) {
                    return full;
                }
                //  a tool (10d): which, its name its own by default
                const tool = 'tool' === kind ? ((op.tool ?? 'paint').toLowerCase() as Tool) : null;
                if (tool && !Tools.includes(tool)) {
                    return r('tool.unknown', { tool: op.tool ?? '', tools: Tools.join(', ') });
                }
                //  a copy of the avatar one wears (building_figures.ts)
                const figure = 'figure' === kind ? (this.b.figures.full(place, 1, t) ?? this.b.figures.make(did, t)) : null;
                if (figure && 'ok' in figure) {
                    return figure;
                }
                const name = (op.title ?? '').trim() || kit?.data.title || (tool ? ToolTitles[tool] : (figure?.title.slice(0, MaxTitle) ?? kind));
                if (name.length > MaxTitle) {
                    return r('build.name.long', { max: MaxTitle });
                }
                //  exactly where it's put (the map, tools), or by the rules
                //  near a feature or where the builder stands, and rough
                let at: Point;
                let facing: number;
                let rough = false;
                if (op.at) {
                    at = this.b.exactly(place, op.at);
                    facing = norm(op.facing ?? 0);
                } else {
                    let target: Feature | Point = here;
                    if (op.near) {
                        const f = findFeature(features, op.near);
                        if (!f) {
                            return r('build.feature.unknown', { name: unquote(op.near) });
                        }
                        target = f;
                    }
                    const spot = placeByRule(kind, place.size, target, this.b.taken(place, null), !!op.up);
                    at = spot.at;
                    facing = undefined !== op.facing ? norm(op.facing) : spot.facing;
                    rough = true;
                }
                //  a kit's keeps only what's its own: its place, and a name given
                const made = kit
                    ? this.b.kits.resolve(
                          this.b.sp.add(
                              `kit:${kit.id}`,
                              place.id,
                              { kind, ...((op.title ?? '').trim() ? { title: name } : {}), ...(sized ? { sized } : {}), at, facing, ...(rough ? { rough } : {}), by: did },
                              did,
                              `made ${name} (kit ${kit.name})`
                          )
                      )
                    : this.b.sp.add(
                          `kind:${kind}`,
                          place.id,
                          //  a tool is carried by anyone, about the hub's places
                          { kind, title: name, ...(figure?.data ?? {}), ...(tool ? { tool, carry: { by: 'any', leaves: 'hub' } } : {}), at, facing, ...(rough ? { rough } : {}), by: did },
                          did,
                          `made ${name} (${kind})`
                      );
                this.b.undoing.remember(did, { place: place.id, things: [{ before: null, id: made.id }] }, [], true);
                this.b.last.set(did, made.id);
                this.b.deps.changed?.();
                return this.b.rests.said(r('build.made', { thing: cap(withArticle(name, 'a')), id: made.id, where: this.b.whereIn(lang, made, place, t) }, [made.id]), place.id, [made.id], new Map(), t);
            }
            case 'clone': {
                //  another like it (build_arcade_parts.md, step 2): all that was
                //  set on it, but where its game is saved, so it begins one of
                //  its own; of a kit where it is, and following it
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.clone');
                }
                //  with all that's under it
                const all = [thing, ...this.b.under.below(place.id, thing.id).map(i => this.b.resolve(i))];
                const full = noRoom(all.length);
                if (full) {
                    return full;
                }
                //  one that takes people somewhere: as facts' takes, by those
                //  who build there too
                const no = all.map(i => this.b.grouping.mayNotCopy(did, i, t)).find(Boolean) ?? this.b.figures.full(place, all.filter(i => 'figure' === i.data.kind).length, t);
                if (no) {
                    return no;
                }
                const was = (thing.data.at as Point | undefined) ?? here;
                const facing = norm(op.facing ?? (thing.data.facing as number | undefined) ?? 0);
                let at: Point;
                if (op.at) {
                    at = this.b.exactly(place, op.at);
                } else {
                    //  beside it, to its right, or to its left by a wall
                    const wide = ((thing.data.size as { x: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!).x + 0.25;
                    const turn = (facing * Math.PI) / 180;
                    const beside = (k: number) => this.b.exactly(place, { x: was.x + Math.cos(turn) * wide * k, y: was.y, z: was.z + Math.sin(turn) * wide * k });
                    const far = (p: Point) => Math.hypot(p.x - was.x, p.z - was.z);
                    at = beside(1);
                    if (far(at) < wide * 0.9 && far(beside(-1)) > far(at)) {
                        at = beside(-1);
                    }
                }
                const fits = this.b.under.fitted(place, thing, { ...thing.data, at, facing });
                if (!fits) {
                    return r('build.group.fit');
                }
                const ids = this.b.grouping.copies(did, place, all, i => (i === thing ? { at: fits.at as Point, facing } : { at: i.data.at as Point, facing: Number(i.data.facing ?? 0) }));
                const over = this.b.rests.unders(place.id, [ids[0]!]);
                this.b.undoing.remember(did, { place: place.id, things: [{ before: null, id: ids[0]! }] }, ids.slice(1).map(id => ({ before: null, id })), true);
                const made = this.b.kits.resolve(this.b.sp.byId(ids[0]!)!);
                const name = title(made);
                this.b.last.set(did, made.id);
                this.b.deps.changed?.();
                return this.b.rests.said(r('build.cloned', { thing: the(thing), copy: name, id: made.id, where: this.b.whereIn(lang, made, place, t) }, [made.id]), place.id, [made.id], over, t);
            }
            case 'under':
                return this.b.under.apply(did, op, place, t);
            case 'removed':
                return this.b.removed.list(place, t);
            case 'restore':
                return this.b.removed.restore(did, op.name ?? '', place, noRoom, t);
            case 'export':
                return this.b.parts.exporting(did, thingOf(op.thing), t);
            case 'group':
                return this.b.grouping.apply(did, op, place, noRoom, t);
            case 'move': {
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.move');
                }
                let data: Record<string, unknown> = thing.data;
                let moved = false;
                if (op.at) {
                    //  placed by hand: exact, no longer rough
                    const { rough: _, ...exact } = data;
                    data = { ...exact, at: this.b.exactly(place, op.at) };
                    moved = true;
                } else if (op.near) {
                    const f = findFeature(features.filter(x => x.id !== thing.id), op.near);
                    if (!f) {
                        return r('build.feature.unknown', { name: unquote(op.near) });
                    }
                    const spot = placeByRule(thing.data.kind as Kind, place.size, f, this.b.taken(place, thing.id), !!op.up);
                    data = { ...data, at: spot.at, facing: spot.facing, rough: true };
                    moved = true;
                }
                if (undefined !== op.toward) {
                    const f = findFeature(features, op.toward);
                    if (!f) {
                        return r('build.feature.unknown', { name: unquote(op.toward) });
                    }
                    const at = data.at as Point;
                    data = { ...data, facing: snap15(facingOf(f.at.x - at.x, f.at.z - at.z)) };
                } else if (undefined !== op.facing) {
                    data = { ...data, facing: norm(op.facing) };
                } else if (!moved && !op.tilt) {
                    return r('build.usage.move');
                }
                //  leaning (step 5b): kept as it is when moved or turned
                if (op.tilt) {
                    const forward = lean(op.tilt.forward);
                    const side = lean(op.tilt.side);
                    const { tilt: _, ...level } = data;
                    data = forward || side ? { ...level, tilt: { forward, side } } : level;
                }
                const turnedToo = undefined !== op.toward || undefined !== op.facing;
                //  what's under it goes along, and has to fit too
                const fits = this.b.under.fitted(place, thing, data);
                if (!fits) {
                    return r('build.group.fit');
                }
                data = fits;
                const note = moved ? 'moved' : turnedToo ? 'turned' : 'tilted';
                const over = this.b.rests.unders(place.id, [thing.id]);
                const after = this.b.change(did, place.id, thing, data, `${note} ${title(thing)}`);
                //  placed, turned or leaned by its builders: it's where they
                //  put it, even where it was already (§10.9)
                if (this.b.sp === this.b.store) {
                    this.b.loose.forget(thing.id);
                }
                if (!moved && !turnedToo) {
                    const tl = after.data.tilt as Tilt | undefined;
                    return tl ? r('build.tilted', { thing: the(after), forward: tl.forward, side: tl.side }) : r('build.level', { thing: the(after) });
                }
                return moved
                    ? this.b.rests.said(r('build.moved', { thing: the(after), where: this.b.whereIn(lang, after, place, t) }), place.id, [thing.id], over, t)
                    : r('build.turned', { thing: the(after), faces: this.b.facesIn(after, place, t) });
            }
            case 'facts': {
                //  a thing's facts (step 5b, H35 decision 4), each kept on
                //  the thing for now (decision 4 of §9.5)
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.facts');
                }
                const top = place.height ?? DefaultHeight;
                const widest = Math.max(place.size.x, place.size.z);
                const box0 = (thing.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
                const times = (k: number) => ({ x: box0.x * k, y: box0.y * k, z: box0.z * k });
                if (undefined !== op.scale && !(op.scale > 0 && op.scale <= 1000)) {
                    return r('build.usage.facts');
                }
                let size = op.ownSize ? this.ownSize(did, thing, widest, top) : undefined !== op.scale ? times(op.scale) : op.size;
                //  larger or smaller evenly, all that's under it with it: until
                //  one of them can't be any more
                const grown = size && this.b.under.below(place.id, thing.id).length ? (op.scale ?? evenly(box0, size)) : null;
                if (grown && 1 !== grown) {
                    const k = this.b.under.limit(place, thing, grown, widest, top);
                    if (Math.abs(k - 1) < 1e-6) {
                        return r(grown > 1 ? 'build.under.largest' : 'build.under.smallest', { thing: the(thing) });
                    }
                    size = times(k);
                }
                const physical = undefined !== op.weight || undefined !== op.bounce || undefined !== op.drag;
                const flies = undefined !== op.lift || undefined !== op.drift;
                const looks = undefined !== op.look || undefined !== op.shape || undefined !== op.globe || undefined !== op.heights || undefined !== op.satellites;
                const wired = undefined !== op.node || undefined !== op.terminal || undefined !== op.player || undefined !== op.screen || undefined !== op.arcade || undefined !== op.casts || undefined !== op.server || undefined !== op.slot || undefined !== op.saves || undefined !== op.serves || undefined !== op.game || undefined !== op.plays || undefined !== op.playsAs;
                const wakes = undefined !== op.wakes;
                const cable = undefined !== op.cable;
                const takes = undefined !== op.takes || undefined !== op.taken;
                const posed = undefined !== op.pose || undefined !== op.copies || !!op.fit;
                if (!size && undefined === op.front && !op.seats && !op.holds && !op.openings && undefined === op.solid && !op.carry && !physical && undefined === op.colour && !op.changes && !op.reacts && !flies && !looks && !wired && !wakes && !cable && !takes && !posed && !op.parts && !op.materials) {
                    return r('build.usage.facts');
                }
                const data: Record<string, unknown> = { ...thing.data };
                const not = this.b.figures.change(did, thing, op, data, t);
                if (not) {
                    return not;
                }
                if (op.parts || op.materials) {
                    const no = this.b.parts.change(thing, op.parts ?? {}, op.materials ?? {}, data, t);
                    if (no) {
                        return no;
                    }
                }
                if (size) {
                    const { x, y, z } = size;
                    if (x > widest || z > widest || y > top) {
                        return r('build.facts.big', { thing: the(thing) });
                    }
                    //  (with others under it, or itself under another, exactly:
                    //  rounding would open gaps between them)
                    const exact = (n: number) => Math.round(n * 1e6) / 1e6;
                    const whole = (grown && 1 !== grown) || (undefined !== op.scale && thing.data.under);
                    data.size = whole ? { x: exact(x), y: exact(y), z: exact(z) } : { x: cm(Math.max(MinThing, x)), y: cm(Math.max(MinThing, y)), z: cm(Math.max(MinThing, z)) };
                }
                if (undefined !== op.front) {
                    const f = norm(op.front);
                    if (f) {
                        data.front = f;
                    } else {
                        delete data.front;
                    }
                }
                //  seats and holds inside its box (a little outside, for a
                //  hand round its edge)
                const box = (data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
                const inBox = (a: Anchor): Anchor => ({
                    at: {
                        x: cm(Math.max(-box.x / 2 - 0.1, Math.min(box.x / 2 + 0.1, a.at.x))),
                        y: cm(Math.max(-box.y, Math.min(box.y + 0.1, a.at.y))),
                        z: cm(Math.max(-box.z / 2 - 0.1, Math.min(box.z / 2 + 0.1, a.at.z))),
                    },
                    ...(undefined !== a.facing ? { facing: norm(a.facing) } : {}),
                    ...(a.turning ? { turning: a.turning } : {}),
                });
                for (const k of ['seats', 'holds'] as const) {
                    const list = op[k];
                    if (!list) {
                        continue;
                    }
                    if (list.length) {
                        data[k] = list.map(inBox);
                    } else {
                        delete data[k];
                    }
                }
                //  a partition's doorways and windows, kept within it
                if (op.openings) {
                    if ('partition' !== thing.data.kind) {
                        return r('build.facts.openings.only', { thing: the(thing) });
                    }
                    const list = openingsOf({ size: (data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes.partition!, openings: op.openings }).map(o => ({
                        at: cm(o.at),
                        width: cm(o.width),
                        height: cm(o.height),
                        ...(o.sill ? { sill: cm(o.sill) } : {}),
                    }));
                    if (list.length) {
                        data.openings = list;
                    } else {
                        delete data.openings;
                    }
                }
                //  what of it stops walking, each part kept within its box
                if (undefined !== op.solid) {
                    if ('partition' === thing.data.kind) {
                        return r('build.facts.solid.partition', { thing: the(thing) });
                    }
                    const held = (at: number, size: number, whole: number): [number, number] => {
                        const [a, b] = [at - size / 2, at + size / 2].map(n => Math.max(-whole / 2, Math.min(whole / 2, n))) as [number, number];
                        return [cm((a + b) / 2), cm(b - a)];
                    };
                    const parts = Array.isArray(op.solid)
                        ? op.solid.flatMap(p => {
                              const [x, wide] = held(p.at.x, p.size.x, box.x);
                              const [z, deep] = held(p.at.z, p.size.z, box.z);
                              return wide > 0 && deep > 0 ? [{ at: { x, z }, size: { x: wide, z: deep } }] : [];
                          })
                        : op.solid;
                    if (true === parts || (Array.isArray(parts) && parts.length)) {
                        data.solid = parts;
                    } else {
                        delete data.solid;
                    }
                }
                //  who may carry it, and where it may go (step 10a)
                if (op.carry) {
                    if ('none' === op.carry.by && 'home' === op.carry.leaves) {
                        delete data.carry;
                    } else {
                        data.carry = op.carry;
                    }
                }
                //  its own physics (10b, §10.9), kept within the hub's limits
                if (undefined !== op.weight) {
                    data.weight = Math.round(Math.min(1000, Math.max(0.01, op.weight)) * 1000) / 1000;
                }
                if (undefined !== op.bounce) {
                    data.bounce = Math.round(Math.min(0.9, Math.max(0, op.bounce)) * 100) / 100;
                }
                if (undefined !== op.drag) {
                    data.drag = Math.round(Math.min(5, Math.max(0, op.drag)) * 100) / 100;
                }
                //  its colour, and what play may change of it (10d)
                if (undefined !== op.colour) {
                    const c = op.colour ? colourOf(op.colour) : '';
                    if (null === c) {
                        return r('tool.colour.unknown', { colour: op.colour, colours: Object.keys(Colours).join(', ') });
                    }
                    if (c) {
                        data.colour = c;
                    } else {
                        delete data.colour;
                    }
                }
                //  its look from the library, or a shape (looks step c): kept by
                //  name and number, so a variant improved improves it
                let picked: LibraryPick | null = null;
                if (undefined !== op.look) {
                    const name = op.look.trim().toLowerCase();
                    if (!name || 'none' === name) {
                        delete data.look;
                    } else {
                        picked = this.b.deps.library?.(name, op.variant, 'model', did) ?? null;
                        if (!picked) {
                            return r('build.look.unknown', { name, n: op.variant ?? 0 });
                        }
                        data.look = { name: picked.name, n: picked.n };
                        delete data.shape;
                        //  its box the model's own proportions, at its height,
                        //  so it's as tall as it's drawn and what's on it rests
                        //  on it (unless its size is given with it)
                        if (picked.size && !size) {
                            const now = (data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(thing.data.kind)] ?? KindSizes.decoration!;
                            data.size = proportioned(picked.size, op.asFile ? picked.size.y : now.y, widest, top);
                        }
                        //  brought back from where it was worked on: what was
                        //  changed of the other is in it, and what of it moved
                        //  from over the thing's foot is still there
                        if (op.asFile) {
                            delete data.parts;
                            const k = picked.size ? (data.size as { y: number }).y / picked.size.y : 1;
                            const off = picked.foot && stoodAs(data, { x: picked.foot.x * k, y: picked.foot.y * k, z: picked.foot.z * k });
                            if (off && Math.hypot(off.x, off.y, off.z) > 0.01) {
                                const at = data.at as Point;
                                data.at = this.b.exactly(place, { x: at.x + off.x, y: (at.y ?? 0) + off.y, z: at.z + off.z });
                            }
                        }
                    }
                }
                if (undefined !== op.shape) {
                    const shape = op.shape.trim().toLowerCase();
                    if (!shape || 'none' === shape) {
                        delete data.shape;
                    } else if (!(Shapes as readonly string[]).includes(shape)) {
                        return r('build.shape.unknown', { shape, shapes: Shapes.join(', ') });
                    } else {
                        data.shape = shape;
                        delete data.look;
                    }
                }
                //  its reactions and how it flies (10e)
                if (op.reacts) {
                    if (op.reacts.length) {
                        data.reacts = op.reacts;
                    } else {
                        delete data.reacts;
                    }
                }
                for (const [k, max] of [['lift', 0.95], ['drift', 3]] as const) {
                    const v = op[k];
                    if (undefined !== v) {
                        const n = Math.round(Math.min(max, Math.max(0, v)) * 100) / 100;
                        if (n) {
                            data[k] = n;
                        } else {
                            delete data[k];
                        }
                    }
                }
                //  the node driving it, and a node terminal's nodes
                //  (resource_node.md §1.2): the hub's alone for now, until
                //  nodes can grant a room's things to theirs
                if (undefined !== op.node) {
                    const n = op.node.trim().toLowerCase();
                    if (!n || 'none' === n) {
                        delete data.node;
                    } else if (!NodeIds.test(n)) {
                        return r('build.node.unknown', { node: op.node });
                    } else {
                        data.node = n;
                    }
                }
                if (undefined !== op.screen) {
                    const sc = op.screen.trim().toLowerCase();
                    if (!sc || 'none' === sc) {
                        delete data.screen;
                    } else if (!(Screens as readonly string[]).includes(sc)) {
                        return r('build.screen.unknown', { screen: op.screen, screens: Screens.join(', ') });
                    } else {
                        data.screen = sc;
                    }
                }
                //  a game played at it, and the screen it's cast to (arcade.ts)
                if (undefined !== op.arcade) {
                    const g = op.arcade.trim().toLowerCase();
                    if (!g || 'none' === g) {
                        delete data.arcade;
                    } else if (!this.b.deps.arcade?.names().includes(g)) {
                        return r('build.arcade.unknown', { game: op.arcade, games: this.b.deps.arcade?.names().join(', ') || 'none' });
                    } else {
                        data.arcade = g;
                    }
                }
                if (undefined !== op.casts) {
                    const to = op.casts.trim();
                    const screen = to && 'none' !== to.toLowerCase() ? thingOf(to) : null;
                    if (!to || 'none' === to.toLowerCase()) {
                        delete data.casts;
                    } else if (!screen || screen.id === thing.id) {
                        return r('build.thing.unknown', { name: to });
                    } else {
                        data.casts = screen.id;
                    }
                }
                //  the server it is; the one a terminal uses, and how
                if (undefined !== op.serves) {
                    const s = op.serves.trim().toLowerCase();
                    if (!s || 'none' === s) {
                        delete data.serves;
                    } else if (!this.b.deps.arcade?.servers.has(s)) {
                        return r('build.serves.unknown', { server: op.serves, servers: [...(this.b.deps.arcade?.servers.keys() ?? [])].join(', ') || 'none' });
                    } else {
                        data.serves = s;
                    }
                }
                if (undefined !== op.server) {
                    const to = op.server.trim();
                    const server = to && 'none' !== to.toLowerCase() ? thingOf(to) : null;
                    if (!to || 'none' === to.toLowerCase()) {
                        delete data.server;
                    } else if (!server) {
                        return r('build.thing.unknown', { name: to });
                    } else if ('string' !== typeof server.data.serves) {
                        return r('build.server.not', { thing: the(server) });
                    } else {
                        data.server = server.id;
                    }
                }
                if (undefined !== op.slot) {
                    const s = op.slot.trim().toLowerCase();
                    if (!s || 'none' === s) {
                        delete data.slot;
                    } else if (!SlotNames.test(s)) {
                        return r('build.slot.bad', { slot: op.slot });
                    } else {
                        data.slot = s;
                    }
                }
                if (undefined !== op.saves) {
                    const s = op.saves.trim().toLowerCase();
                    if (!s || 'none' === s) {
                        delete data.saves;
                    } else if (!(Savers as readonly string[]).includes(s)) {
                        return r('build.saves.unknown', { saves: op.saves });
                    } else {
                        data.saves = s;
                    }
                }
                if (undefined !== op.globe) {
                    const gl = op.globe.trim().toLowerCase();
                    if (!gl || 'none' === gl) {
                        delete data.globe;
                    } else if (!(Globes as readonly string[]).includes(gl)) {
                        return r('build.globe.unknown', { globe: op.globe, globes: Globes.join(', ') });
                    } else {
                        data.globe = gl;
                    }
                }
                if (undefined !== op.heights) {
                    const h = op.heights.trim().toLowerCase();
                    if (!h || 'none' === h || 'true' === h) {
                        delete data.heights;
                    } else if ('raised' === h) {
                        data.heights = 'raised';
                    } else {
                        return r('build.heights.unknown', { heights: op.heights });
                    }
                }
                if (undefined !== op.satellites) {
                    const said = op.satellites.trim().toLowerCase();
                    if (!said || 'all' === said) {
                        delete data.satellites;
                    } else if ('none' === said) {
                        data.satellites = [];
                    } else {
                        const picked: string[] = [];
                        for (const w of said.split(/[\s,]+/).filter(Boolean)) {
                            const g = SatelliteWords[w] ?? (w in OrbitGroups ? w : null);
                            if (!g) {
                                return r('build.satellites.unknown', { group: w, groups: Object.keys(SatelliteWords).join(', ') });
                            }
                            if (!picked.includes(g)) {
                                picked.push(g);
                            }
                        }
                        data.satellites = picked;
                    }
                }
                if (undefined !== op.game) {
                    const g = op.game.trim();
                    if (!g || 'none' === g.toLowerCase()) {
                        delete data.game;
                    } else if (!GameIds.test(g)) {
                        return r('build.game.unknown', { game: op.game });
                    } else {
                        data.game = g;
                    }
                }
                //  a player's seat at a game, and its side (none: not one)
                if (undefined !== op.plays || undefined !== op.playsAs) {
                    const g = (op.plays ?? playsOf(data)?.game ?? '').trim();
                    const side = (op.playsAs ?? playsOf(data)?.side ?? '').trim().toLowerCase();
                    if (!g || 'none' === g.toLowerCase()) {
                        delete data.plays;
                    } else if (!GameIds.test(g)) {
                        return r('build.game.unknown', { game: g });
                    } else if (!Sides.test(side)) {
                        return r('build.plays.side', { side: op.playsAs ?? '' });
                    } else {
                        data.plays = { game: g, side };
                    }
                }
                //  the cable from whoever uses it (cableOf)
                if (undefined !== op.cable) {
                    const c = op.cable.trim().toLowerCase();
                    const colour = 'on' === c || 'off' === c || 'auto' === c ? c : colourOf(c);
                    if (!colour) {
                        return r('build.cable.unknown', { cable: op.cable, colours: Object.keys(Colours).join(', ') });
                    }
                    if ('auto' === colour) {
                        delete data.cable;
                    } else {
                        data.cable = colour;
                    }
                }
                //  the place it takes people to: like a gate, for someone who
                //  builds there too
                if (undefined !== op.takes) {
                    const to = op.takes.trim();
                    if (!to || /^(none|nowhere)$/i.test(to)) {
                        delete data.takes;
                    } else {
                        const far = this.b.placeNamed(to);
                        if (!far) {
                            return r('build.place.unknown', { name: to });
                        }
                        if (far.id === place.id) {
                            return r('build.takes.here', { place: far.title });
                        }
                        if (far.id !== data.takes && !this.b.deps.rights.mayBuild(me, far.id)) {
                            return r('build.takes.both', { place: far.title });
                        }
                        data.takes = far.id;
                    }
                }
                if (undefined !== op.taken) {
                    const by = op.taken.trim().toLowerCase();
                    if ('swirl' !== by && 'fade' !== by) {
                        return r('build.usage.takes');
                    }
                    if ('fade' === by) {
                        data.taken = by;
                    } else {
                        delete data.taken;
                    }
                }
                //  when it wakes, if its model wakes: kept as said, as what
                //  it does may change (wakesOf)
                if (undefined !== op.wakes) {
                    const w = op.wakes.trim().toLowerCase();
                    if (!(Wakes as readonly string[]).includes(w)) {
                        return r('build.wakes.unknown', { wakes: op.wakes });
                    }
                    data.wakes = w;
                }
                if (undefined !== op.player) {
                    const p = op.player.trim().toLowerCase();
                    if (!p || 'none' === p) {
                        delete data.player;
                        this.b.carrying.tunes.delete(thing.id);
                    } else if ('radio' !== p) {
                        return r('build.player.unknown', { player: op.player });
                    } else {
                        data.player = 'radio';
                    }
                }
                if (undefined !== op.terminal) {
                    const list = 'all' === op.terminal ? 'all' : [...new Set(op.terminal.map(n => n.trim().toLowerCase()).filter(Boolean))];
                    if ('all' !== list && list.some(n => !NodeIds.test(n))) {
                        return r('build.node.unknown', { node: list.find(n => !NodeIds.test(n))! });
                    }
                    if ('all' === list || list.length) {
                        data.terminal = list;
                    } else {
                        delete data.terminal;
                    }
                }
                if (op.changes) {
                    const next = { ...((data.changes as object | undefined) ?? {}), ...op.changes } as Record<string, CarryBy>;
                    for (const k of Object.keys(next)) {
                        if ('none' === next[k]) {
                            delete next[k];
                        }
                    }
                    data.changes = next;
                }
                const given = [size && 'size', undefined !== op.front && 'front', op.seats && 'seats', op.holds && 'holds', op.openings && 'openings', undefined !== op.solid && 'solid', op.carry && 'carry', physical && 'physics', undefined !== op.colour && 'colour', op.changes && 'changes', op.reacts && 'reactions', flies && 'flight', undefined !== op.look && 'look', undefined !== op.shape && 'shape', undefined !== op.node && 'node', undefined !== op.terminal && 'terminal', undefined !== op.player && 'player', undefined !== op.screen && 'screen', undefined !== op.arcade && 'arcade', undefined !== op.casts && 'casts', undefined !== op.game && 'game', undefined !== op.globe && 'globe', undefined !== op.heights && 'heights', undefined !== op.satellites && 'satellites', (undefined !== op.plays || undefined !== op.playsAs) && 'plays', wakes && 'wakes', cable && 'cable', takes && 'where it takes people', undefined !== op.pose && 'pose', undefined !== op.copies && 'who may copy it', op.fit && 'how it is drawn', op.parts && 'parts', op.materials && 'materials'].filter(Boolean) as string[];
                const fits = this.b.under.fitted(place, thing, data);
                if (!fits) {
                    return r('build.group.fit');
                }
                const after = this.b.change(did, place.id, thing, fits, `set ${given.join(', ')} of ${title(thing)}`);
                const sized = after.data.size as { x: number; y: number; z: number } | undefined;
                const sz = sized && { x: cm(sized.x), y: cm(sized.y), z: cm(sized.z) };
                if ((op.parts || op.materials) && given.length === [op.parts, op.materials].filter(Boolean).length) {
                    return r('build.part.changed', { thing: the(after), what: this.b.parts.changed(op.parts ?? {}, op.materials ?? {}, after, t) });
                }
                if (1 === given.length && sz && size) {
                    return r('build.facts.size', { thing: the(after), x: sz.x, y: sz.y, z: sz.z });
                }
                if (1 === given.length && undefined !== op.front) {
                    return r('build.facts.front', { thing: the(after), front: Number(after.data.front ?? 0) });
                }
                if (1 === given.length && op.seats) {
                    return r('build.facts.seats', { thing: the(after), count: ((after.data.seats as unknown[]) ?? []).length });
                }
                if (1 === given.length && op.openings) {
                    const words = openingWords(after.data as { size?: { x: number; y: number; z: number }; openings?: Opening[] });
                    return words ? r('build.facts.openings', { thing: the(after), words }) : r('build.facts.openings.none', { thing: the(after) });
                }
                if (1 === given.length && op.holds) {
                    return r('build.facts.holds', { thing: the(after), count: ((after.data.holds as unknown[]) ?? []).length });
                }
                if (1 === given.length && undefined !== op.look) {
                    return picked ? r('build.facts.look', { thing: the(after), words: picked.words, name: picked.name, n: picked.n }) : r('build.facts.look.none', { thing: the(after) });
                }
                if (1 === given.length && undefined !== op.shape) {
                    return after.data.shape ? r('build.facts.shape', { thing: the(after), shape: String(after.data.shape) }) : r('build.facts.look.none', { thing: the(after) });
                }
                if (1 === given.length && op.reacts) {
                    return r('build.facts.reacts', { thing: the(after), list: this.b.kits.reactsWords((after.data.reacts as Reaction[] | undefined) ?? [], t) });
                }
                if (1 === given.length && flies) {
                    return r('build.facts.flight', { thing: the(after), lift: Number(after.data.lift ?? 0), drift: Number(after.data.drift ?? 0) });
                }
                if (1 === given.length && undefined !== op.colour) {
                    return r('build.facts.colour', { thing: the(after), colour: after.data.colour ? colourName(String(after.data.colour)) : t('tool.colour.none') });
                }
                if (1 === given.length && op.changes) {
                    const ch = (after.data.changes ?? {}) as Record<string, CarryBy>;
                    return r('build.facts.changes', { thing: the(after), colour: t(`carry.by.${ch.colour ?? 'none'}`), size: t(`carry.by.${ch.size ?? 'none'}`) });
                }
                if (1 === given.length && physical) {
                    return r('build.facts.physics', {
                        thing: the(after),
                        weight: Number(after.data.weight ?? Weight),
                        bounce: Number(after.data.bounce ?? 1 - (place.physics?.bounce ?? 0.3)),
                        drag: Number(after.data.drag ?? place.physics?.damping ?? 0.8),
                    });
                }
                if (1 === given.length && undefined !== op.solid) {
                    return r(after.data.solid ? 'build.facts.solid.on' : 'build.facts.solid.off', { thing: the(after) });
                }
                if (1 === given.length && wakes) {
                    return r(`build.facts.wakes.${wakesOf(after.data)}`, { thing: the(after) });
                }
                if (1 === given.length && cable) {
                    const c = cableOf(after.data);
                    return c ? r('build.facts.cable.on', { thing: the(after), colour: 'on' === c ? t('build.cable.glow') : colourName(c) }) : r('build.facts.cable.off', { thing: the(after) });
                }
                if (1 === given.length && posed) {
                    const f = after.data.figure as FigureData;
                    if (op.fit) {
                        return r('build.figure.fitted', { thing: the(after), what: this.b.figures.fitted(op.fit, after, t) });
                    }
                    return undefined !== op.pose ? r(f.pose ? 'build.figure.posed' : 'build.figure.floppy', { thing: the(after), pose: f.pose ?? '' }) : r(f.copies ? 'build.figure.copies.any' : 'build.figure.copies.own', { thing: the(after) });
                }
                if (1 === given.length && takes) {
                    const to = 'string' === typeof after.data.takes ? this.b.deps.world.place(after.data.takes) : null;
                    return to ? r('build.facts.takes', { thing: the(after), place: to.title, by: 'fade' === after.data.taken ? 'fade' : 'swirl' }) : r('build.facts.takes.none', { thing: the(after) });
                }
                if (1 === given.length && op.carry) {
                    return r('build.facts.carry', { thing: the(after), by: t(`carry.by.${op.carry.by}`), leaves: this.b.carrying.leavesWords(op.carry.leaves, t) });
                }
                return r('build.facts', { thing: the(after) });
            }
            case 'kit':
                return this.b.kits.kitEdit(did, op, place, thingOf, t, drafting);
            case 'kits':
                //  /kit NAME: what one kit is
                return this.b.kits.kitsSaid(did, op.name ?? '', t);
            case 'set': {
                if (op.here && undefined !== op.title) {
                    //  the place's own name, its builders'
                    const name = op.title.trim();
                    if (!name || name.length > MaxTitle) {
                        return r('build.name.long', { max: MaxTitle });
                    }
                    const was = placeName;
                    await this.b.changePlaces(did, place, raw => ({ ...raw, title: name }), 'renamed');
                    return r('build.renamed.place', { old: was, name });
                }
                if (op.here) {
                    if (undefined === op.description) {
                        return r('build.usage.describe');
                    }
                    const text = op.description.trim();
                    if (text.length > MaxDescription) {
                        return r('build.text.long', { max: MaxDescription });
                    }
                    await this.b.changePlaces(did, place, raw => ({ ...raw, description: text }), 'described');
                    return r('build.described');
                }
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.describe');
                }
                if (undefined === op.title && undefined === op.description && undefined === op.text) {
                    return r('build.usage.describe');
                }
                const data: Record<string, unknown> = { ...thing.data };
                const notes: string[] = [];
                if (undefined !== op.text) {
                    if ('sign' !== thing.data.kind) {
                        return r('build.write.notSign', { thing: the(thing) });
                    }
                    if (op.text.length > MaxSignText) {
                        return r('build.text.long', { max: MaxSignText });
                    }
                    data.text = op.text;
                    notes.push(`wrote on ${title(thing)}`);
                }
                if (undefined !== op.description) {
                    if (op.description.length > MaxDescription) {
                        return r('build.text.long', { max: MaxDescription });
                    }
                    data.description = op.description;
                    notes.push(`described ${title(thing)}`);
                }
                if (undefined !== op.title) {
                    const name = op.title.trim();
                    if (!name || name.length > MaxTitle) {
                        return r('build.name.long', { max: MaxTitle });
                    }
                    data.title = name;
                    notes.push(`renamed ${title(thing)}`);
                }
                this.b.change(did, place.id, thing, data, notes.join(', '));
                if (undefined !== op.title) {
                    return r('build.renamed', { old: the(thing), name: String(data.title) });
                }
                return undefined !== op.text ? r('build.written', { text: op.text }) : r('build.described');
            }
            case 'remove': {
                const thing = thingOf(op.thing);
                if (!thing) {
                    return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.remove');
                }
                //  (as it's kept: a kit's follows its kit again once undone)
                //  all that's under it goes too (as it's remembered), unless kept
                const raw = this.b.sp.byId(thing.id) ?? thing;
                const count = this.b.under.below(place.id, thing.id).length;
                const kept = op.keep ? this.b.under.letGo(place.id, thing.id, did) : [];
                this.b.sp.removeId(thing.id, did, `removed ${title(thing)}`);
                this.b.settle(thing.id);
                this.b.undoing.remember(did, { place: place.id, things: [{ before: raw, id: thing.id }] }, kept);
                this.b.deps.changed?.();
                return !count ? r('build.removed', { thing: the(thing) }) : r(op.keep ? 'build.removed.kept' : 'build.removed.whole', { thing: the(thing), count });
            }
            case 'feature': {
                const fname = plainName(op.name ?? '');
                if (!fname) {
                    return r('build.usage.feature');
                }
                //  said with the name as it came, so one sees what was wrong
                if (!FeatureNameRe.test(fname)) {
                    return r('build.feature.badName', { name: short(op.name ?? '', 40) });
                }
                if (op.remove) {
                    if (!place.features?.[fname]) {
                        return r('build.feature.unknown', { name: fname });
                    }
                    await this.b.changePlaces(did, place, raw => {
                        const { [fname]: _, ...others } = (raw.features ?? {}) as Record<string, unknown>;
                        const { features: __, ...without } = raw;
                        return Object.keys(others).length ? { ...raw, features: others } : without;
                    }, `feature ${fname} removed`);
                    return r('build.feature.gone', { name: fname });
                }
                const at = op.at ? this.b.exactly(place, op.at) : here;
                await this.b.changePlaces(did, place, raw => ({
                    ...raw,
                    features: { ...((raw.features ?? {}) as Record<string, unknown>), [fname]: [round(at.x), round(at.z)] },
                }), `feature ${fname}`);
                return r('build.feature.named', { name: fname });
            }
            case 'start': {
                //  where people come in who come by no door or gate, and
                //  the way they face: where one stands and faces, unless said
                if (op.remove) {
                    await this.b.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        delete next.start;
                        return next;
                    }, 'start as the hub\'s');
                    return r('build.start.none', { place: placeName });
                }
                const at = op.at ? this.b.exactly(place, op.at) : here;
                const facing = (((Math.round(op.facing ?? standing.facing ?? 0) % 360) + 360) % 360);
                await this.b.changePlaces(did, place, raw => {
                    //  (how far up one looks there stays the place's)
                    const up = (raw.start as { up?: number } | undefined)?.up;
                    return { ...raw, start: { at: [round(at.x), round(at.z)], facing, ...(undefined !== up ? { up } : {}) } };
                }, `start, facing ${wayOf(facing)}`);
                return r('build.start.set', { place: placeName, way: wayOf(facing) });
            }
            case 'dynamic': {
                //  where boards with no spot of their own stand: the hub's
                //  to say, as they are its boards
                if (HubActor !== did && !this.b.deps.rights.deps.isAdmin(did)) {
                    return r('build.board.admins');
                }
                if (undefined === op.on) {
                    return r('build.usage.dynamic');
                }
                await this.b.changePlaces(did, place, raw => {
                    const next = { ...raw };
                    delete next.dynamic;
                    return op.on ? { ...next, dynamic: true } : next;
                }, `dynamic ${op.on ? 'on' : 'off'}`);
                return r(`build.dynamic.${op.on ? 'on' : 'off'}`, { place: placeName });
            }
            case 'board': {
                //  a board fixed at a spot here, wherever it stood; or let
                //  go again (remove), to a dynamic place or the entryway
                if (HubActor !== did && !this.b.deps.rights.deps.isAdmin(did)) {
                    return r('build.board.admins');
                }
                const name = (op.name ?? '').trim().toLowerCase();
                if (!/^[a-z0-9-]{1,40}$/.test(name)) {
                    return r('build.usage.board');
                }
                if (HubActor !== did && !world.boards().includes(name)) {
                    return r('build.board.unknown', { name });
                }
                const key = `leaf:${name}`;
                const at = op.at ? this.b.exactly(place, op.at) : here;
                const raws = this.b.sp.rawPlaces() as Record<string, unknown>[];
                const had = raws.filter(p => key in ((p.spots ?? {}) as object)).map(p => String(p.id));
                await this.b.setPlaces(
                    did,
                    place.id,
                    raws.map(p => {
                        const { [key]: _, ...others } = (p.spots ?? {}) as Record<string, unknown>;
                        const { spots: __, ...without } = p;
                        const spots = !op.remove && p.id === place.id ? { ...others, [key]: [round(at.x), round(at.z)] } : others;
                        return Object.keys(spots).length ? { ...without, spots } : without;
                    }),
                    op.remove ? `board ${name} let go` : `board ${name} fixed`
                );
                return op.remove ? r('build.board.loose', { name }) : r('build.board.fixed', { name, place: placeName });
            }
            case 'door': {
                //  a door slid along its own wall (decision 6), kept in the
                //  place's spots; the room on its other side keeps its own
                const name = (op.name ?? '').trim().toLowerCase();
                if (!name || !op.at) {
                    return r('build.usage.door');
                }
                const exit = place.exits.find(e => e.name === name);
                if (!exit || exit.board) {
                    return r('build.exit.unknown', { name });
                }
                const now = this.b.layoutFor(place).spots[`exit:${name}`] ?? point(0, 0);
                const to = onWall(place.size, now, op.at, true);
                await this.b.changePlaces(did, place, raw => ({
                    ...raw,
                    spots: { ...((raw.spots ?? {}) as Record<string, unknown>), [`exit:${name}`]: [round(to.x), round(to.z)] },
                }), `door ${name} moved`);
                return r('build.door.moved', { name });
            }
            case 'surface': {
                //  the floor or the walls from the library (decision 6): kept
                //  by name and number, as a thing's look is
                const which = op.surface;
                if ('sky' === which) {
                    //  the colour behind the place in 3D, above its walls
                    const said = (op.colour ?? '').trim().toLowerCase();
                    if (!said || 'none' === said) {
                        await this.b.changePlaces(did, place, raw => {
                            const next = { ...raw };
                            delete next.sky;
                            return next;
                        }, 'sky as the viewer\'s');
                        return r('build.sky.none', { place: placeName });
                    }
                    //  the real stars (H50): the sky the Earth turns under
                    const hex = 'stars' === said ? 'stars' : colourOf(said);
                    if (!hex) {
                        return r('build.usage.sky', { colours: Object.keys(Colours).join(', ') });
                    }
                    await this.b.changePlaces(did, place, raw => ({ ...raw, sky: hex }), `sky: ${hex}`);
                    return r('build.sky.set', { place: placeName, colour: Colours[said] ? said : hex });
                }
                if ('grid' === which || 'tint' === which) {
                    //  the lines drawn in 3D, or the walls' tint: on (as
                    //  ever), or off
                    const said = (op.colour ?? '').trim().toLowerCase();
                    if ('on' !== said && 'off' !== said) {
                        return r(`build.usage.${which}`);
                    }
                    await this.b.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        if ('on' === said) {
                            delete next[which];
                        } else {
                            next[which] = false;
                        }
                        return next;
                    }, `${which} ${said}`);
                    return r(`build.${which}.${said}`, { place: placeName });
                }
                if ('floor' !== which && 'walls' !== which && 'scene' !== which) {
                    return r('build.usage.floor');
                }
                const name = (op.look ?? '').trim().toLowerCase();
                if (!name || 'none' === name) {
                    await this.b.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        delete next[which];
                        return next;
                    }, `${which} as the hub's`);
                    return r(`build.${which}.none`, { place: placeName });
                }
                const picked = this.b.deps.library?.(name, op.variant, 'scene' === which ? 'model' : 'picture', did) ?? null;
                if (!picked || !picked.suits.includes('floor' === which ? 'floor' : 'scene' === which ? 'room' : 'wall')) {
                    return r(`build.${which}.unknown`, { name, n: picked ? 0 : (op.variant ?? 0) });
                }
                await this.b.changePlaces(did, place, raw => ({ ...raw, [which]: { name: picked.name, n: picked.n } }), `${which}: ${picked.name} ${picked.n}`);
                return r(`build.${which}.set`, { place: placeName, words: picked.words, name: picked.name, n: picked.n });
            }
            case 'size': {
                const { x, z, height } = op;
                //  the place's shape (the owner's, 2026-12-22): its gates
                //  first moved off walls the new shape hasn't room for
                if (undefined !== op.shape) {
                    const shape = op.shape.trim().toLowerCase() as RoomShape;
                    if (!RoomShapes.includes(shape)) {
                        return r('build.usage.placeShape');
                    }
                    //  a sphere is as wide as it is deep
                    if (isSphere(shape) && place.size.x !== place.size.z) {
                        return r('build.shape.sphere', { x: place.size.x, z: place.size.z });
                    }
                    const o = outlineOf({ x: place.size.x, z: place.size.z, shape });
                    const off = (place.gates ?? []).filter(g => !o.has(g.wall) || Math.abs(g.at) + g.width / 2 > o.halfOf(g.wall) + 1e-6);
                    if (off.length) {
                        return r('build.shape.gates', { gates: off.map(g => g.title).join(', ') });
                    }
                    await this.b.changePlaces(did, place, raw => {
                        const next = { ...raw };
                        if ('rectangle' === shape) {
                            delete next.shape;
                        } else {
                            next.shape = shape;
                        }
                        return next;
                    }, `shape: ${shape}`);
                    return r(`build.shaped.${shape}`, { place: placeName });
                }
                if (undefined === x || undefined === z) {
                    return r('build.usage.size');
                }
                if (isSphere(place.size.shape) && round(x) !== round(z)) {
                    return r('build.size.sphere');
                }
                await this.b.changePlaces(did, place, raw => ({ ...raw, size: [round(x), round(z)], ...(undefined !== height ? { height: round(height) } : {}) }), 'resized');
                return r('build.sized', { place: placeName, x, z });
            }
            case 'dig': {
                const way = (op.exit ?? '').trim().toLowerCase();
                const titleText = (op.title ?? '').trim();
                const sx = op.x ?? 12;
                const sz = op.z ?? 8;
                if (!way || !titleText || titleText.length > MaxTitle) {
                    return r('build.usage.dig');
                }
                const drafted = (this.b.deps.drafts?.of(did) ?? []).reduce((n, d) => n + Object.keys(d.places ?? {}).length, 0);
                if (HubActor !== did && this.b.store.placesMadeBy(did) + drafted >= limits.placesPerBuilder) {
                    return r('build.limit.places', { max: limits.placesPerBuilder });
                }
                if (place.exits.some(e => e.name === way)) {
                    return r('build.exit.taken', { name: way });
                }
                const raws = this.b.sp.rawPlaces() as Record<string, unknown>[];
                const id = freshId(titleText, new Set([...raws.map(r => String(r.id)), ...this.b.drafts.draftPlaceIds()]));
                const back = Opposite[way] ?? 'back';
                const mine = raws.find(r => r.id === place.id)!;
                const dug: Record<string, unknown> = {
                    id,
                    title: titleText,
                    size: [round(sx), round(sz)],
                    ...(Array.isArray(mine.owners) ? { owners: mine.owners } : {}),
                    ...(Array.isArray(mine.build) ? { build: mine.build } : {}),
                };
                //  where on the walls it was dug, if said (the map): its door there
                const door = op.at ? onWall(place.size, op.at, op.at, false) : null;
                await this.b.setPlaces(
                    did,
                    place.id,
                    [
                        ...raws.map(r =>
                            r.id === place.id
                                ? {
                                      ...r,
                                      exits: [...((r.exits ?? []) as unknown[]), { name: way, to: id, back }],
                                      ...(door ? { spots: { ...((r.spots ?? {}) as Record<string, unknown>), [`exit:${way}`]: [round(door.x), round(door.z)] } } : {}),
                                  }
                                : r
                        ),
                        dug,
                    ],
                    `dug ${way} to ${id}`
                );
                return r('build.dug', { way, title: titleText, x: sx, z: sz }, [id]);
            }
            case 'undig': {
                //  the place a way out of here leads to, and the way, gone:
                //  only one of the hub's own, empty of people and things, with
                //  no other way in or out; kept as versions, so it can come back
                if (drafting) {
                    return r('build.undig.draft');
                }
                const way = (op.exit ?? '').trim().toLowerCase();
                const exit = place.exits.find(e => e.name === way);
                if (!way || !exit) {
                    return way ? r('build.exit.unknown', { name: way }) : r('build.usage.undig');
                }
                const there = this.b.deps.world.place(exit.to);
                if (!there || exit.board || there.owner || there.draftOf) {
                    return r('build.undig.notOne', { way });
                }
                const title = there.title;
                if (0 === this.b.store.rawPlaces().findIndex(x => (x as { id?: string }).id === there.id)) {
                    return r('build.undig.entry');
                }
                if (!this.b.deps.rights.mayBuild(me, there.id)) {
                    return r('build.mayNot', { place: title });
                }
                const raws = this.b.sp.rawPlaces() as Record<string, unknown>[];
                //  any other way in or out but the one back here
                const others = raws.filter(x => x.id !== place.id && x.id !== there.id && ((x.exits ?? []) as { to?: string }[]).some(e => e.to === there.id));
                const itsOwn = ((raws.find(x => x.id === there.id)?.exits ?? []) as { to?: string }[]).filter(e => e.to !== place.id);
                if (others.length || itsOwn.length || there.gates?.length) {
                    return r('build.undig.joined', { place: title });
                }
                if (this.b.store.instances(there.id).filter(isBuilt).length) {
                    return r('build.undig.things', { place: title });
                }
                if ([...this.b.deps.world.where.values()].some(s => s.place === there.id)) {
                    return r('build.undig.people', { place: title });
                }
                await this.b.setPlaces(
                    did,
                    place.id,
                    raws
                        .filter(x => x.id !== there.id)
                        .map(x => {
                            if (x.id !== place.id) {
                                return x;
                            }
                            const spots = { ...((x.spots ?? {}) as Record<string, unknown>) };
                            delete spots[`exit:${way}`];
                            const { spots: _, ...rest } = x;
                            return {
                                ...rest,
                                exits: ((x.exits ?? []) as { to?: string }[]).filter(e => e.to !== there.id),
                                ...(Object.keys(spots).length ? { spots } : {}),
                            };
                        }),
                    `undug ${way}: ${there.id}`
                );
                return r('build.undug', { way, place: title });
            }
            case 'exit': {
                const exitName = (op.name ?? '').trim().toLowerCase();
                if (!exitName || (!op.remove && !op.to && !op.rename)) {
                    return r('build.usage.exit');
                }
                const raws = this.b.sp.rawPlaces() as Record<string, unknown>[];
                if (op.rename) {
                    //  a way out renamed, its door where it stands: this place's
                    //  own exit, or the way back another place's exit gave it
                    const to = op.rename.trim().toLowerCase();
                    if (!/^[a-z0-9][a-z0-9 -]{0,23}$/.test(to)) {
                        return r('build.usage.exit');
                    }
                    if (place.exits.some(e => e.name === to)) {
                        return r('build.exit.taken', { name: to });
                    }
                    const mine = raws.find(x => x.id === place.id)!;
                    const own = ((mine.exits ?? []) as { name?: string }[]).some(e => e.name === exitName);
                    const fromBack = raws.find(x => ((x.exits ?? []) as { to?: string; back?: string }[]).some(e => e.to === place.id && e.back === exitName));
                    if (!own && !fromBack) {
                        return r('build.exit.unknown', { name: exitName });
                    }
                    const spots = { ...((mine.spots ?? {}) as Record<string, unknown>) };
                    if (spots[`exit:${exitName}`]) {
                        spots[`exit:${to}`] = spots[`exit:${exitName}`];
                        delete spots[`exit:${exitName}`];
                    }
                    await this.b.setPlaces(
                        did,
                        place.id,
                        raws.map(x => {
                            if (x.id === place.id) {
                                return {
                                    ...x,
                                    ...(own ? { exits: ((x.exits ?? []) as { name?: string }[]).map(e => (e.name === exitName ? { ...e, name: to } : e)) } : {}),
                                    ...(Object.keys(spots).length ? { spots } : {}),
                                };
                            }
                            if (!own && x === fromBack) {
                                return { ...x, exits: ((x.exits ?? []) as { to?: string; back?: string }[]).map(e => (e.to === place.id && e.back === exitName ? { ...e, back: to } : e)) };
                            }
                            return x;
                        }),
                        `exit ${exitName} renamed ${to}`
                    );
                    return r('build.exit.renamed', { name: exitName, to });
                }
                if (!op.remove) {
                    const to = this.b.placeNamed(op.to!);
                    if (!to) {
                        return r('build.place.unknown', { name: op.to! });
                    }
                    if (!this.b.deps.rights.mayBuild(me, to.id)) {
                        return r('build.mayNot', { place: to.title });
                    }
                    const back = op.back?.trim().toLowerCase() || undefined;
                    await this.b.setPlaces(
                        did,
                        place.id,
                        raws.map(r => (r.id === place.id ? { ...r, exits: [...((r.exits ?? []) as unknown[]), { name: exitName, to: to.id, ...(back ? { back } : {}) }] } : r)),
                        `exit ${exitName} to ${to.id}`
                    );
                    return r('build.exit.added', { name: exitName, to: to.title });
                }
                const mine = raws.find(r => r.id === place.id)!;
                const exits = ((mine.exits ?? []) as { name?: string }[]).filter(e => e.name !== exitName);
                //  a way back another place gave: taken from that place
                const fromBack = raws.find(r => ((r.exits ?? []) as { to?: string; back?: string }[]).some(e => e.to === place.id && e.back === exitName));
                if (exits.length === ((mine.exits ?? []) as unknown[]).length && !fromBack) {
                    return r('build.exit.unknown', { name: exitName });
                }
                await this.b.setPlaces(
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
                    `exit ${exitName} removed`
                );
                return r('build.exit.removed', { name: exitName });
            }
            case 'gate':
                return this.b.gates.gateEdit(did, op, place, here, t);
            case 'builders': {
                if (!op.sets) {
                    const now = this.b.deps.rights.hubPlace(place.id)?.build ?? [];
                    return r('build.builders', { place: placeName, sets: now.join(', ') || t('build.none') });
                }
                this.b.deps.rights.setBuilders(place.id, op.sets, did);
                return r('build.builders', { place: placeName, sets: op.sets.join(', ') || t('build.none') });
            }
            //  its moderators (H48 step 4): kick, silence and respawn there
            case 'moderators': {
                if (!op.sets) {
                    const now = this.b.deps.rights.hubPlace(place.id)?.mods ?? [];
                    return r('build.moderators', { place: placeName, sets: now.join(', ') || t('build.none') });
                }
                this.b.deps.rights.setModerators(place.id, op.sets, did);
                return r('build.moderators', { place: placeName, sets: op.sets.join(', ') || t('build.none') });
            }
        }
        return r('build.unknown', { name });
    }
}
