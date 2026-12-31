//  Kits, what is built kept to be placed again, and the library a builder places
//  from: who may see, change and place each.

import type { Opening } from '../web/partition.js';
import { Building } from './building.ts';
import {
    type Anchor, type Carry, type EditOp, type EditReply, Globes, type KitInfo, type LibraryEntry, MaxKits,
    MaxKitsEach, MaxKitSizes, MinThing, type Reaction, SizeNameRe, type Tilt, type UploadRoom,
} from './building_ops.ts';
import { cap, cm, replier, said, short, stableKey, type T, title, unquote } from './building_text.ts';
import { partsOf } from './building_parts.ts';
import type { Space } from './drafts.ts';
import { globeParts } from './model_files.ts';
import { plainName, withArticle } from './placement.ts';
import { FeatureNameRe, type Place } from './world.ts';
import type { Instance, Kit, KitData } from './world_store.ts';

export class BuildingKits {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  A draft's key, for the kits made in it
    private draftKey(owner: string, place: string): string {
        return `${owner} ${place}`;
    }

    //  The kits |did| may make where they stand: the hub's, and those made
    //  in the draft they build in there
    kitsFor(did: string | null): Kit[] {
        const s = did ? this.b.deps.world.where.get(did) : null;
        const real = s ? this.b.deps.world.place(s.place) : null;
        const root = real ? (real.draftOf?.place ?? real.id) : null;
        const found = did && root ? this.b.drafts.draftFor(did, root) : null;
        const key = found && root ? this.draftKey(found.owner, root) : null;
        return this.b.store.kits().filter(k => !k.draft || k.draft === key);
    }

    private kitInfo(did: string): KitInfo[] {
        return this.kitsFor(did).map(k => ({
            id: k.id,
            name: k.name,
            title: k.data.title,
            kind: k.data.kind,
            ...(k.data.sizes && Object.keys(k.data.sizes).length ? { sizes: Object.keys(k.data.sizes) } : {}),
            ...(k.draft ? { draft: true } : {}),
        }));
    }

    //  The library in words (decision 11): the names suiting |suits| (a
    //  floor, a wall, a kind; all where it's empty), or |name|'s variants
    librarySaid(did: string, suits: string, name: string, t: T): EditReply {
        const list = (this.b.deps.libraryList?.(did) ?? []).filter(l => !suits || l.suits.includes(suits));
        if (name) {
            const l = list.find(x => x.name === name);
            if (!l) {
                return said('build.library.unknown', t('build.library.unknown', { name }));
            }
            const lines = l.variants.map(v => t(v.n === l.default ? 'build.library.default' : 'build.library.variant', { n: v.n, words: v.words }));
            return said('build.library.variants', t('build.library.variants', { name: l.name, list: lines.join('; ') }));
        }
        return list.length
            ? said('build.library.names', t('build.library.names', { what: suits || 'everything', list: list.map(l => l.name).join(', ') }))
            : said('build.library.none', t('build.library.none'));
    }

    //  The library's pictures one paints with: those that repeat, as they say
    //  how many metres a copy covers (a view through a gate doesn't)
    pictures(did: string): LibraryEntry[] {
        return (this.b.deps.libraryList?.(did) ?? []).filter(l => 'picture' === l.kind).flatMap(l => {
            const variants = l.variants.filter(v => v.metres);
            return variants.length ? [{ ...l, variants }] : [];
        });
    }

    //  For space.building: the library, where the hub has one (with
    //  |did|'s own uploads still waiting), and what they may upload
    libraryField(did: string): { library?: LibraryEntry[]; uploads?: UploadRoom } {
        const list = this.b.deps.libraryList?.(did) ?? [];
        const room = this.b.deps.uploads?.(did) ?? null;
        return { ...(list.length ? { library: list } : {}), ...(room ? { uploads: room } : {}) };
    }

    //  For space.building: the kits, where there are any
    kitsField(did: string): { kits?: KitInfo[] } {
        const kits = this.kitInfo(did);
        return kits.length ? { kits } : {};
    }

    //  A kit |did| may make, by id (k3) or name (or the start of one)
    kitNamed(did: string, text: string): Kit | null {
        const want = plainName(unquote(text));
        const kits = this.kitsFor(did);
        return kits.find(k => k.id === want) ?? kits.find(k => k.name === want) ?? kits.find(k => k.name.startsWith(want)) ?? null;
    }

    kitOfType(type: string): Kit | null {
        return type.startsWith('kit:') ? this.b.store.kit(type.slice(4)) : null;
    }

    //  What an instance of |kit| has unless it says otherwise: at a named
    //  size, that size
    kitFields(kit: Kit, sized?: unknown): Record<string, unknown> {
        const d = kit.data;
        const out: Record<string, unknown> = { kind: d.kind, title: d.title };
        for (const k of ['description', 'text', 'front', 'tilt', 'seats', 'holds', 'openings', 'solid', 'carry', 'weight', 'bounce', 'drag', 'colour', 'changes', 'tool', 'reacts', 'lift', 'drift', 'look', 'shape', 'parts', 'globe', 'heights', 'satellites'] as const) {
            if (undefined !== d[k]) {
                out[k] = d[k];
            }
        }
        const size = ('string' === typeof sized ? d.sizes?.[sized] : undefined) ?? d.size;
        if (size) {
            out.size = size;
        }
        return out;
    }

    //  |i| as it is: its kit's under what's its own. A kit gone leaves it
    //  what it has, down to its kind (decision 4)
    resolve(i: Instance): Instance {
        const kit = this.kitOfType(i.type);
        return kit ? { ...i, data: { ...this.kitFields(kit, i.data.sized), ...i.data } } : i;
    }

    //  |data| as an instance of |type| keeps it: what's the same as its
    //  kit's left out, so it follows the kit there
    ownOf(type: string, data: Record<string, unknown>): Record<string, unknown> {
        const kit = this.kitOfType(type);
        if (!kit) {
            return data;
        }
        const out = { ...data };
        for (const [k, v] of Object.entries(this.kitFields(kit, data.sized))) {
            if ('kind' !== k && k in out && stableKey(out[k]) === stableKey(v)) {
                delete out[k];
            }
        }
        return out;
    }

    //  A thing's reactions, in words
    reactsWords(list: Reaction[], t: T): string {
        return list.length ? list.map(x => t('react.line', { on: x.choice ? t('react.choice', { choice: x.choice }) : x.on, do: x.do, value: x.value ?? '' })).join('; ') : t('react.none');
    }

    //  Who may change or remove |kit|: its maker, and the hub's admins (the
    //  places' owner, for the hub's kits)
    private mayChangeKit(did: string, kit: Kit): boolean {
        return kit.data.by === did || this.b.deps.rights.deps.isAdmin(did);
    }

    //  /kits, or one kit's: what there is to make
    kitsSaid(did: string, name: string, t: T): EditReply {
        const r = replier(t);
        const kits = this.kitsFor(did);
        const info = this.kitInfo(did);
        if (name) {
            const kit = this.kitNamed(did, name);
            if (!kit) {
                return r('build.kit.unknown', { name });
            }
            const count = this.b.store.instances().filter(i => i.type === `kit:${kit.id}`).length;
            const sizes = Object.entries(kit.data.sizes ?? {}).map(([n, s]) => `${n} (${s.x} × ${s.y} × ${s.z} m)`);
            const about = r('build.kit.about', {
                kit: kit.name,
                kind: kit.data.kind,
                who: this.b.nameOf(kit.data.by),
                count,
                sizes: sizes.join(', ') || t('build.none'),
            });
            //  the files it's made of (a globe's), each with its credit
            const files = kit.data.files ?? [];
            const listed = files.length
                ? ` ${t('build.kit.files', { count: files.length, list: files.map(f => `${f.path.split('/').pop()} (${Math.round(f.bytes / 1024).toLocaleString('en')} KB, ${f.credit})`).join('; ') })}`
                : '';
            return { ...about, said: about.said + listed, kits: info.filter(k => k.id === kit.id) };
        }
        if (!kits.length) {
            return r('build.kits.none');
        }
        const list = kits.map(k => `${k.name} (${k.data.kind}${k.data.sizes && Object.keys(k.data.sizes).length ? `: ${Object.keys(k.data.sizes).join(', ')}` : ''}${k.draft ? `, ${t('build.kit.inYourDraft')}` : ''})`);
        return { ...r('build.kits', { list: list.join(', ') }), kits: info };
    }

    //  The kit edit: a kit made from a thing, or changed to be like it; a
    //  named size set or taken away; or the kit taken away
    kitEdit(did: string, op: EditOp, place: Place, thingOf: (id: string | undefined) => Instance | null, t: T, drafting: boolean): EditReply {
        const r = replier(t);
        const name = plainName(unquote(op.name ?? ''));
        if (!name) {
            return r('build.usage.kit');
        }
        if (!FeatureNameRe.test(name)) {
            return r('build.kit.badName', { name: short(op.name ?? '', 40) });
        }
        const root = place.draftOf?.place ?? place.id;
        const found = drafting ? this.b.drafts.draftFor(did, root) : null;
        const key = found ? this.draftKey(found.owner, root) : null;
        const kit = this.kitsFor(did).find(k => k.name === name) ?? null;
        if (kit && !this.mayChangeKit(did, kit)) {
            return r('build.kit.notYours', { kit: name, who: this.b.nameOf(kit.data.by) });
        }
        //  a published kit isn't changed from inside a draft
        if (kit && !kit.draft && drafting) {
            return r('build.kit.inDraft', { kit: name });
        }
        if (op.remove && !op.sized) {
            return kit ? this.unkit(did, kit, t) : r('build.kit.unknown', { name });
        }
        if (op.sized) {
            if (!kit) {
                return r('build.kit.unknown', { name });
            }
            const size = op.sized.toLowerCase();
            if (!SizeNameRe.test(size)) {
                return r('build.usage.kit');
            }
            const sizes = { ...(kit.data.sizes ?? {}) };
            if (op.remove) {
                if (!sizes[size]) {
                    return r('build.kit.sizeUnknown', { kit: name, size, sizes: Object.keys(sizes).join(', ') || t('build.none') });
                }
                delete sizes[size];
            } else {
                if (!op.size) {
                    return r('build.usage.kit');
                }
                if (!sizes[size] && Object.keys(sizes).length >= MaxKitSizes) {
                    return r('build.kit.sizes.limit', { max: MaxKitSizes });
                }
                sizes[size] = { x: cm(Math.max(MinThing, op.size.x)), y: cm(Math.max(MinThing, op.size.y)), z: cm(Math.max(MinThing, op.size.z)) };
            }
            const { sizes: _, ...rest } = kit.data;
            this.b.store.updateKit(kit.id, { data: Object.keys(sizes).length ? { ...rest, sizes } : rest });
            this.b.undoing.remember(did, { place: place.id, kit: { before: kit, id: kit.id } });
            this.b.deps.changed?.();
            const s = sizes[size];
            return op.remove ? r('build.kit.unsized', { kit: name, size }) : r('build.kit.sized', { kit: name, size, x: s!.x, y: s!.y, z: s!.z });
        }
        const thing = thingOf(op.thing);
        if (!thing) {
            return op.thing ? r('build.thing.unknown', { name: op.thing }) : r('build.usage.kit');
        }
        const kind = String(thing.data.kind);
        //  (someone's avatar is copied, where its owner lets it be: a kit would
        //  hand it to anyone)
        if ('figure' === kind) {
            return r('build.figure.kit');
        }
        if (kit && kit.data.kind !== kind) {
            return r('build.kit.kind', { kit: name, kind: kit.data.kind, thing: cap(withArticle(title(thing), 'the')) });
        }
        if (!kit) {
            const all = this.b.store.kits();
            if (all.filter(k => k.data.by === did).length >= MaxKitsEach) {
                return r('build.kit.limit', { max: MaxKitsEach });
            }
            if (all.length >= MaxKits) {
                return r('build.kit.hubFull');
            }
        }
        const d = thing.data as Record<string, unknown> & { sized?: string };
        const raw = this.b.sp.byId(thing.id) ?? thing;
        //  one made at a named size leaves the kit's own size as it was
        const atSize = kit && raw.type === `kit:${kit.id}` && 'string' === typeof d.sized;
        const tilt = d.tilt as Tilt | undefined;
        const data: KitData = {
            kind,
            title: String(d.title ?? kind),
            ...(d.description ? { description: String(d.description) } : {}),
            ...(d.text ? { text: String(d.text) } : {}),
            ...(atSize ? (kit!.data.size ? { size: kit!.data.size } : {}) : d.size ? { size: d.size as KitData['size'] } : {}),
            ...(d.front ? { front: Number(d.front) } : {}),
            ...(tilt && (tilt.forward || tilt.side) ? { tilt } : {}),
            ...((d.seats as Anchor[] | undefined)?.length ? { seats: d.seats as Anchor[] } : {}),
            ...((d.holds as Anchor[] | undefined)?.length ? { holds: d.holds as Anchor[] } : {}),
            ...((d.openings as Opening[] | undefined)?.length ? { openings: d.openings as Opening[] } : {}),
            ...(d.solid ? { solid: d.solid as KitData['solid'] } : {}),
            ...(partsOf(d) ? { parts: partsOf(d)! } : {}),
            ...((d.carry as Carry | undefined) && 'none' !== (d.carry as Carry).by ? { carry: d.carry as Carry } : {}),
            ...('number' === typeof d.weight ? { weight: d.weight } : {}),
            ...('number' === typeof d.bounce ? { bounce: d.bounce } : {}),
            ...('number' === typeof d.drag ? { drag: d.drag } : {}),
            ...('string' === typeof d.colour ? { colour: d.colour } : {}),
            ...(d.changes && Object.keys(d.changes as object).length ? { changes: d.changes as KitData['changes'] } : {}),
            ...('string' === typeof d.tool ? { tool: d.tool } : {}),
            ...((d.reacts as Reaction[] | undefined)?.length ? { reacts: d.reacts as Reaction[] } : {}),
            ...('number' === typeof d.lift ? { lift: d.lift } : {}),
            ...('number' === typeof d.drift ? { drift: d.drift } : {}),
            ...(d.look ? { look: d.look as KitData['look'] } : {}),
            ...('string' === typeof d.shape ? { shape: d.shape } : {}),
            //  a globe (H50), with the files it's made of
            ...('string' === typeof d.globe && (Globes as readonly string[]).includes(d.globe) ? { globe: d.globe, files: globeParts(d.globe) } : {}),
            ...('raised' === d.heights ? { heights: 'raised' } : {}),
            ...(Array.isArray(d.satellites) ? { satellites: d.satellites as string[] } : {}),
            ...(kit?.data.sizes ? { sizes: kit.data.sizes } : {}),
            by: kit ? kit.data.by : did,
            from: { thing: thing.id, place: root, version: this.b.store.versionOf(root) },
        };
        const made = kit ? this.b.store.updateKit(kit.id, { data }) : this.b.store.addKit(name, data, key);
        //  the thing now follows it, keeping only its place (and its size's name)
        const type = `kit:${made.id}`;
        const own = this.ownOf(type, { ...d, ...(atSize ? {} : { sized: undefined }) });
        delete own.sized;
        if (atSize) {
            own.sized = d.sized;
        }
        this.b.sp.restore({ ...raw, type, data: own }, did, `${kit ? 'kit changed' : 'kit made'}: ${name}`);
        this.b.undoing.remember(did, { place: place.id, things: [{ before: raw, id: raw.id }], kit: { before: kit, id: made.id } });
        this.b.last.set(did, thing.id);
        this.b.deps.changed?.();
        if (kit) {
            const count = this.b.store.instances().filter(i => i.type === type).length;
            return r('build.kit.updated', { kit: name, count });
        }
        return r('build.kit.made', { kit: name, thing: cap(withArticle(title(thing), 'the')) });
    }

    //  A kit taken away: what was made from it keeps its look and facts as
    //  its own, as things of its kind (not undone)
    private unkit(did: string, kit: Kit, t: T): EditReply {
        const type = `kit:${kit.id}`;
        const space: Space = kit.draft ? this.b.sp : this.b.store;
        const made = space.instances().filter(i => i.type === type);
        const bake = (i: Instance): Instance => {
            const { sized: _, ...data } = this.resolve(i).data;
            return { ...i, type: `kind:${kit.data.kind}`, data };
        };
        if (space === this.b.store) {
            this.b.store.batch(did, `kit removed: ${kit.name}`, () => {
                for (const i of made) {
                    this.b.store.restore(bake(i), did, `kit removed: ${kit.name}`);
                }
            });
        } else {
            for (const i of made) {
                space.restore(bake(i), did, `kit removed: ${kit.name}`);
            }
        }
        this.b.store.removeKit(kit.id);
        //  undoing an edit that made or changed it can't bring it back
        this.b.undoing.dropKit(kit.id);
        this.b.deps.changed?.();
        return replier(t)('build.kit.removed', { kit: kit.name, count: made.length });
    }

    //  The kits made in a draft, published with it: under their names, or
    //  "NAME 2" where one has been taken meanwhile
    publishKits(owner: string, place: string): void {
        const key = this.draftKey(owner, place);
        const real = new Set(this.b.store.kits().filter(k => !k.draft).map(k => k.name));
        for (const k of this.b.store.kits().filter(x => x.draft === key)) {
            let name = k.name;
            for (let n = 2; real.has(name); n++) {
                name = `${k.name.slice(0, 36)} ${n}`;
            }
            real.add(name);
            this.b.store.updateKit(k.id, { name, draft: null });
        }
    }

    //  The kits made in a draft, gone with it
    dropKits(owner: string, place: string): void {
        const key = this.draftKey(owner, place);
        for (const k of this.b.store.kits().filter(x => x.draft === key)) {
            this.b.store.removeKit(k.id);
        }
    }
}
