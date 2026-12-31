//  Drafts (build_building.md §8.5): keeping an edit in one, sharing and publishing it,
//  what others changed since, and what each person sees of it.

import { Building } from './building.ts';
import { type BuiltEntity, Clear, type EditOp, type EditReply, isBuilt } from './building_ops.ts';
import { rejoined } from './building_group.ts';
import { changes, freshId, replier, said, short, type T, title } from './building_text.ts';
import type { HubConfig } from './config.ts';
import { afterPublish, type Clash, type DraftData, DraftSpace, mergeDraft, withSetting } from './drafts.ts';
import { parseSet } from './groups.ts';
import type { LiveState } from './live.ts';
import { type Kind, placeByRule, plainName } from './placement.ts';
import { layoutOf, type Point } from './space.ts';
import { type OwnExit, type Place, placesOf } from './world.ts';
import type { Instance } from './world_store.ts';

export class BuildingDrafts {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    async draftCommand(did: string, op: EditOp, place: Place, lang: string, t: T): Promise<EditReply> {
        const r = replier(t);
        const name = op.op;
        const drafts = this.b.deps.drafts;
        if (!drafts) {
            return r('draft.none.hub');
        }
        if ('drafts' === name) {
            const mine = drafts.all().filter(d => d.owner === did || this.named(did, d.team));
            return mine.length
                ? r('draft.list', {
                      list: mine
                          .map(d => {
                              const title = this.b.deps.world.place(d.place)?.title ?? d.place;
                              return d.owner === did ? `${title} (${changes(d)})` : t('draft.list.team', { place: title, changes: changes(d), lead: d.owner });
                          })
                          .join(', '),
                  })
                : r('draft.list.none');
        }
        if (place.owner) {
            return r('build.boardRoom', { board: place.owner });
        }
        const found = this.draftFor(did, place.id);
        const draft = found?.data ?? null;
        const lead = found?.owner ?? did;
        if ('draft' === name) {
            if (draft && lead !== did) {
                return r('draft.status.team', { place: place.title, lead, changes: changes(draft) });
            }
            if (draft) {
                const status = r('draft.status', { place: place.title, changes: changes(draft), shared: draft.shared.join(', ') || t('build.none') });
                const clashes = mergeDraft(this.b.store, draft).clashes.length;
                return clashes ? { ...status, said: `${status.said} ${t('draft.status.clashes', { count: clashes })}` } : status;
            }
            const full = this.draftsFull(did, t);
            if (full) {
                return full;
            }
            drafts.start(did, place.id, this.b.store.versionOf(place.id));
            this.b.deps.changed?.();
            return r('draft.started', { place: place.title });
        }
        if (!draft) {
            return r('draft.notOpen', { place: place.title });
        }
        //  what only the draft's builder does: its team doesn't
        if (lead !== did && ['discard', 'share', 'team'].includes(name)) {
            return r('draft.leadOnly', { lead });
        }
        if ('discard' === name) {
            const had = Object.keys(draft.places ?? {}).length > 0;
            drafts.remove(did, place.id);
            this.b.kits.dropKits(did, place.id);
            this.b.undoing.dropDraft(draft);
            if (had) {
                this.b.reload();
            }
            this.b.deps.changed?.();
            return r('draft.discarded', { place: place.title });
        }
        if ('share' === name || 'team' === name) {
            //  as sent: groups, DIDs, or @handles looked up here
            const sets: string[] = [];
            for (const w of op.sets ?? []) {
                if (w.startsWith('@')) {
                    if (!this.b.deps.resolveHandle) {
                        return r('build.handles.no');
                    }
                    sets.push(await this.b.deps.resolveHandle(w.slice(1)));
                } else {
                    parseSet(w);
                    sets.push(w);
                }
            }
            if ('team' === name) {
                //  those taken off it stop building in it at once
                draft.team = sets;
                drafts.save(did, draft);
                this.putOut(draft);
                this.b.deps.changed?.();
                return r('draft.team', { place: place.title, sets: sets.join(', ') || t('build.none') });
            }
            draft.shared = sets;
            drafts.save(did, draft);
            this.putOut(draft);
            this.b.deps.changed?.();
            return r('draft.shared', { place: place.title, sets: sets.join(', ') || t('build.none') });
        }
        if ('conflicts' === name) {
            const m = mergeDraft(this.b.store, draft);
            if (!m.clashes.length) {
                return r('draft.conflicts.none', { place: place.title });
            }
            const clashes = m.clashes.map(c => ({
                name: this.clashName(c),
                thing: c.thing,
                mine: this.clashWords(c.thing, c.mine, place, lang, t),
                theirs: this.clashWords(c.thing, c.theirs, place, lang, t),
            }));
            return {
                ...said('draft.conflicts', [
                    t('draft.conflicts', { place: place.title, who: this.othersSince(draft, did).join(', ') || t('build.none') }),
                    ...clashes.map(c => t('draft.conflict.line', { name: c.name, mine: c.mine, theirs: c.theirs })),
                    t('draft.conflicts.how'),
                ].join('\n')),
                clashes,
            };
        }
        if ('keep' === name) {
            return this.keep(did, lead, op, draft, place, t);
        }
        //  publish: what merges goes in; clashes stay in the draft
        if (!this.b.deps.rights.mayBuild({ did }, place.id)) {
            return r('draft.publish.mayNot', { place: place.title });
        }
        if (!changes(draft)) {
            return r('draft.publish.nothing');
        }
        const store = this.b.store;
        const m = mergeDraft(store, draft);
        const clashList = m.clashes.map(c => this.clashName(c)).join(', ');
        if (!m.apply.length && !m.adds.length && !m.raw && !m.places.length) {
            if (m.clashes.length) {
                return r('draft.publish.allClash', { count: m.clashes.length, list: clashList });
            }
            drafts.remove(lead, place.id);
            this.b.kits.publishKits(lead, place.id);
            this.b.undoing.dropDraft(draft);
            this.b.deps.changed?.();
            return r('draft.publish.same', { place: place.title });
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
        const shapes = new Map(placesOf({ ...this.b.deps.config, space: { ...this.b.deps.config.space, places: raws } } as HubConfig).map(p => [p.id, p]));
        const moved: string[] = [];
        store.batch(did, note, () => {
            if (m.raw || m.places.length) {
                store.importPlaces(this.b.deps.config, raws, did, note);
            }
            const removed = m.apply.flatMap(a => (!a.mine && a.theirs ? [a.theirs] : []));
            for (const p of new Set(removed.map(i => i.place))) {
                this.b.removed.keep(did, p, removed.filter(i => i.place === p));
            }
            for (const a of m.apply) {
                if (!a.mine) {
                    store.removeId(a.id, did, note);
                } else if (!a.theirs) {
                    store.restore(a.mine, did, note);
                } else if (a.mine.type !== a.theirs.type) {
                    //  made a kit's in the draft (step 5c)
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
                        ...store.instances(id).filter(i => isBuilt(i) && i.data.at).map(i => i.data.at as Point),
                        ...Object.values(layoutOf(shape.size, shape.exits.map(e => e.name), this.b.deps.world.boardsIn(id), shape.spots, (shape.portals ?? []).map(x => x.name)).spots),
                    ];
                    takenIn.set(id, list);
                }
                return list;
            };
            //  (by the ids they had in the draft)
            const made = new Map<string, string>();
            const drafted = new Set(m.adds.map(a => a.id));
            for (const add of m.adds) {
                const where = rename(add.place);
                const shape = shapes.get(where) ?? place;
                const spots = takenAt(where, shape);
                let data = add.data;
                const at = data.at as Point | undefined;
                const under = (data.under as { id: string } | undefined)?.id;
                if (at && !(under && (drafted.has(under) || store.byId(under))) && spots.some(p => Math.hypot(p.x - at.x, p.z - at.z) < Clear)) {
                    const spot = placeByRule(data.kind as Kind, shape.size, at, spots, (at.y ?? 0) > 1);
                    data = { ...data, at: spot.at, facing: spot.facing, rough: true };
                    moved.push(title(add));
                }
                if (data.at) {
                    spots.push(data.at as Point);
                }
                made.set(add.id, store.add(add.type, where, data, did, note).id);
            }
            //  what's joined to one of those, by the id it has now; and all
            //  that's under something, where that stands now
            for (const id of [...made.values(), ...m.apply.filter(a => a.mine).map(a => a.id)]) {
                const i = store.byId(id)!;
                const data = rejoined(i.data, made);
                if (data !== i.data) {
                    store.update(id, i.place, data, did, note);
                }
            }
            for (const p of new Set([place.id, ...m.places.map(x => rename(String(x.id)))])) {
                this.b.under.mend(p, did, note);
            }
        });
        //  its kits are published with it (step 5c)
        this.b.kits.publishKits(lead, place.id);
        if (m.clashes.length) {
            afterPublish(store, draft, m);
            drafts.save(lead, draft);
        } else {
            drafts.remove(lead, place.id);
        }
        this.b.undoing.dropDraft(draft);
        //  (its own places go from the drafts and come back real: anyone in
        //  one stays; only one renamed, its id taken meanwhile by an
        //  admin's import, puts them back where it was dug from)
        this.b.reload();
        this.b.deps.changed?.();
        const done = m.clashes.length
            ? r('draft.published.some', { place: place.title, count: m.clashes.length, list: clashList })
            : r('draft.published', { place: place.title });
        return moved.length ? { ...done, said: `${done.said} ${t('draft.published.moved', { list: moved.join(', ') })}` } : done;
    }

    //  /keep mine|theirs|both THING: one clash settled, in the draft
    private keep(did: string, lead: string, op: EditOp, draft: DraftData, place: Place, t: T): EditReply {
        const r = replier(t);
        const which = (op.which ?? '').toLowerCase();
        if (!['mine', 'theirs', 'both'].includes(which) || !op.name) {
            return r('draft.keep.usage');
        }
        const want = plainName(op.name);
        const clashes = mergeDraft(this.b.store, draft).clashes;
        const c =
            clashes.find(x => x.key === want || plainName(this.clashName(x)) === want) ?? clashes.find(x => plainName(this.clashName(x)).startsWith(want));
        if (!c) {
            return r('draft.keep.unknown', { name: op.name });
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
                    return r('draft.keep.bothGone', { name });
                }
                const id = `d${draft.next++}`;
                draft.things[id] = { ...mine, id, key: null, data: { ...mine.data, rough: true } };
                delete draft.things[c.key];
                delete draft.bases[c.key];
            }
        } else {
            if ('both' === which) {
                return r('draft.keep.bothThings', { name });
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
        this.b.undoing.touched(did, new DraftSpace(this.b.store, draft));
        this.b.deps.drafts!.save(lead, draft);
        this.b.deps.changed?.();
        return r(`draft.keep.${which}`, { name });
    }

    //  Why |did| can't start a draft now: their own limit, or the hub's for
    //  everyone's (decision 2); null if they can
    draftsFull(did: string, t: T): EditReply | null {
        const limits = this.b.deps.config.space.building.limits;
        const drafts = this.b.deps.drafts!;
        if (drafts.of(did).length >= limits.drafts) {
            return replier(t)('draft.limit', { max: limits.drafts });
        }
        if (drafts.all().length >= limits.draftsOnHub) {
            return replier(t)('draft.hubFull');
        }
        return null;
    }

    //  Who else changed |draft|'s place since it began
    private othersSince(draft: DraftData, did: string): string[] {
        return [...new Set(this.b.store.history(draft.place).filter(v => v.version > (draft.from ?? draft.base) && v.by !== did).map(v => v.by))];
    }

    //  A clash as its builder names it: the thing, or the setting
    private clashName(c: Clash): string {
        if (c.thing) {
            const i = (c.mine ?? c.theirs) as Instance | null;
            return i ? title(this.b.kits.resolve(i)) : c.key;
        }
        if ('title' === c.key) {
            return 'name';
        }
        if (c.key.startsWith('spots.exit:')) {
            return `door ${c.key.slice('spots.exit:'.length)}`;
        }
        return c.key.startsWith('features.') ? `feature ${c.key.slice('features.'.length)}` : c.key;
    }

    //  One side of a clash, in words
    private clashWords(thing: boolean, v: unknown, place: Place, lang: string, t: (key: string, args?: Record<string, string | number>) => string): string {
        if (thing) {
            const i = v ? this.b.kits.resolve(v as Instance) : null;
            if (!i) {
                return t('draft.clash.gone');
            }
            const said = this.b.sentence(lang, i, place, true);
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
        const s = this.b.deps.world.where.get(did);
        return !!s && !!this.draftFor(did, s.place);
    }

    //  |state| as |viewer| sees it: their drafts, and those shared with
    //  them, over the real places (each viewer's own; step 3b)
    overlay(viewer: string | null, state: LiveState): LiveState {
        const drafts = this.b.deps.drafts;
        if (!viewer || !drafts) {
            return state;
        }
        const seen = drafts.all().filter(d => this.sees(viewer, d));
        if (!seen.length) {
            return state;
        }
        let entities = state.entities;
        for (const d of seen) {
            const real = this.b.deps.world.place(d.place);
            if (!real) {
                continue;
            }
            this.b.featuresOnce = new Map(); //  as entities()
            this.b.within.run(new DraftSpace(this.b.store, d), () => {
                const place = this.draftPlace(real);
                const shapes = new Map<string, Place | null>();
                const shapeOf = (id: string): Place | null => {
                    if (!shapes.has(id)) {
                        const p = this.b.deps.world.place(id);
                        shapes.set(id, p ? this.draftPlace(p) : null);
                    }
                    return shapes.get(id)!;
                };
                const hidden = new Set(Object.keys(d.things).map(id => `built:${id}`));
                const added = this.b.sp
                    .instances()
                    .filter(i => i.id in d.things)
                    .map(i => {
                        const where = shapeOf(i.place);
                        return where ? this.b.entityOf(i, where, 'en', true) : null;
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
                                layout: this.b.layoutFor(place),
                                ...(place.features && Object.keys(place.features).length ? { features: place.features } : { features: undefined }),
                                exits: place.exits.map(x => was.find(w => w.name === x.name) ?? { name: x.name, to: `zone:${x.to}` }),
                            } as typeof e;
                        }),
                    ...added,
                ];
            });
            this.b.featuresOnce = null;
        }
        return { ...state, entities };
    }

    //  The real place, with its own settings as the draft has them
    draftPlace(real: Place): Place {
        const config = { ...this.b.deps.config, space: { ...this.b.deps.config.space, places: this.b.sp.rawPlaces() } } as HubConfig;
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

    //  The draft |did| builds in at |placeId|: their own, or else one
    //  they're on the team of (one at a time: their own comes first)
    draftFor(did: string, placeId: string): { owner: string; data: DraftData } | null {
        const drafts = this.b.deps.drafts;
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
        const world = this.b.deps.world;
        for (const [who, s] of [...world.where]) {
            if (d.places?.[s.place] && !this.maySee(who, s.place)) {
                world.move(who, d.place, null, 'the hub');
            }
        }
    }

    //  Whether |did| is in any of |sets|
    named(did: string, sets: string[] | undefined): boolean {
        return !!sets?.length && this.b.deps.rights.deps.inAny({ did }, sets.map(parseSet));
    }

    //  Whether |did| sees |d|: its builder, its team, those it's shared with
    private sees(did: string, d: DraftData & { owner: string }): boolean {
        return d.owner === did || this.named(did, d.shared) || this.named(did, d.team);
    }

    //  Every place dug in a draft, anyone's: kept free when digging
    draftPlaceIds(): string[] {
        return (this.b.deps.drafts?.all() ?? []).flatMap(d => Object.keys(d.places ?? {}));
    }

    //  Whether |did| may see and go into |placeId|: anyone, unless it was
    //  dug in a draft; then its builder and those they share the draft with
    maySee(did: string | null, placeId: string): boolean {
        const p = this.b.deps.world.place(placeId);
        if (!p?.draftOf) {
            return true;
        }
        if (!did) {
            return false;
        }
        if (p.draftOf.owner === did) {
            return true;
        }
        const d = this.b.deps.drafts?.get(p.draftOf.owner, p.draftOf.place);
        return !!d && this.sees(did, { ...d, owner: p.draftOf.owner });
    }

    //  The ways out of |placeId| only |did| has: into places dug in their
    //  draft of it (or one shared with them), where their draft puts them
    ownExits(did: string, placeId: string): OwnExit[] {
        const real = this.b.deps.world.place(placeId);
        if (!real || real.owner || !this.b.deps.drafts) {
            return [];
        }
        const out: OwnExit[] = [];
        for (const d of this.b.deps.drafts.all()) {
            if (d.place !== placeId || !Object.keys(d.places ?? {}).length) {
                continue;
            }
            if (!this.sees(did, d)) {
                continue;
            }
            this.b.within.run(new DraftSpace(this.b.store, d), () => {
                const drafted = this.draftPlace(real);
                const spots = this.b.layoutFor(drafted).spots;
                for (const e of drafted.exits) {
                    if (d.places?.[e.to] && !out.some(x => x.name === e.name)) {
                        out.push({ ...e, ...(spots[`exit:${e.name}`] ? { at: spots[`exit:${e.name}`] } : {}) });
                    }
                }
            });
        }
        return out;
    }
}
