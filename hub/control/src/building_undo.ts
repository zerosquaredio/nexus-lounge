//  Taking a change back, and doing it again (/undo and /redo): each builder's own
//  last changes, in the world and in each draft apart. Both ways are one
//  thing: what a change put away is put back, and what was there instead is
//  kept for the other way.

import type { Building } from './building.ts';
import type { EditReply } from './building_ops.ts';
import { replier, stableKey, type T, title } from './building_text.ts';
import { DraftSpace, type Space } from './drafts.ts';
import type { Wearing } from './profiles.ts';
import type { Place } from './world.ts';
import type { Instance, Kit } from './world_store.ts';

//  how many of one's last changes may be taken back
const UndoDepth = 20;

//  What putting it back restores: a thing's record, a place's settings, a
//  kit; null: there was none, so what's there now goes
export type Was<X> = { before: X | null; id: string };
export interface Change {
    place: string;
    things?: Was<Instance>[];
    places?: Was<Record<string, unknown>>[];
    kit?: Was<Kit>;
    //  what they wore, where it put one of their avatars on them
    wore?: Wearing;
}
//  what it did, for the words ("moving the lamp")
type Act = 'made' | 'removed' | 'moved' | 'turned' | 'changed' | 'joined';
type What = { act: Act; thing: string } | { act: Act; count: number } | { act: 'place' | 'kit' | 'wore' };
interface Kept extends Change {
    //  the world's ('') or a draft's
    scope: string;
    //  the versions of the places it touched, just after it
    versions: Record<string, number>;
    what: What;
}
type Way = 'back' | 'again';

//  What one may take back or do again here, in words; neither, left out
export interface Undoing {
    undo?: string;
    redo?: string;
}

export class BuildingUndo {
    private readonly b: Building;
    private readonly kept: Record<Way, Map<string, Kept[]>> = { back: new Map(), again: new Map() };
    //  in each draft, who changed it last at which of its versions: a draft
    //  doesn't keep who made each, as a place's history does
    private readonly hands = new Map<string, Map<string, number>>();

    constructor(b: Building) {
        this.b = b;
    }

    private scopeOf(space: Space): string {
        return space instanceof DraftSpace ? `${space.data.place} ${space.data.started}` : '';
    }

    //  A change just made by |did|, to be taken back; what they had taken back
    //  here before it can't be done again. What's under the things changed goes
    //  along (building_under.ts), one change with them; |along|: others changed
    //  with it already; |placed|: they were put where they are now, so go
    //  under what they stand on there (building_rests.ts), as part of it
    remember(did: string, change: Change, along: Was<Instance>[] = [], placed = false): void {
        const scope = this.scopeOf(this.b.sp);
        //  (said of what was asked for, not of all that went along with it)
        const what = this.whatOf(change);
        const put = placed ? (change.things ?? []) : [];
        if (change.things) {
            change = { ...change, things: [...change.things, ...along] };
            change = { ...change, things: [...change.things!, ...this.b.under.follow(did, change)] };
        }
        this.b.rests.follow(did, change.place, put);
        if (this.b.sp === this.b.store) {
            this.b.removed.keep(did, change.place, (change.things ?? []).flatMap(x => (x.before && !this.b.sp.byId(x.id) ? [x.before] : [])));
        }
        this.put('back', did, this.keep(did, scope, change, what));
        this.drop('again', did, k => k.scope === scope && k.place === change.place);
    }

    private keep(did: string, scope: string, change: Change, what: What): Kept {
        //  (a kit's own change is no place's)
        const touched = new Set([...(change.things || change.places ? [change.place] : []), ...(change.places ?? []).map(p => p.id)]);
        const versions = Object.fromEntries([...touched].map(p => [p, this.b.sp.versionOf(p)]));
        this.touched(did);
        return { ...change, scope, versions, what };
    }

    //  |did| changed the draft at hand, or |space|
    touched(did: string, space: Space = this.b.sp): void {
        if (space instanceof DraftSpace) {
            const scope = this.scopeOf(space);
            const hands = this.hands.get(scope) ?? new Map<string, number>();
            this.hands.set(scope, hands.set(did, space.versionOf()));
        }
    }

    private put(way: Way, did: string, k: Kept): void {
        const list = [...(this.kept[way].get(did) ?? []), k];
        const mine = list.filter(x => x.scope === k.scope);
        this.kept[way].set(did, mine.length > UndoDepth ? list.filter(x => x !== mine[0]) : list);
    }

    private drop(way: Way, did: string, gone: (k: Kept) => boolean): void {
        this.kept[way].set(did, (this.kept[way].get(did) ?? []).filter(k => !gone(k)));
    }

    private last(way: Way, did: string, scope: string, place: string): Kept | null {
        return (this.kept[way].get(did) ?? []).filter(k => k.scope === scope && k.place === place).at(-1) ?? null;
    }

    //  A draft published or thrown away: nothing of it to take back
    dropDraft(draft: { place: string; started: string }): void {
        const scope = `${draft.place} ${draft.started}`;
        this.dropAll(k => k.scope === scope);
        this.hands.delete(scope);
    }

    //  A kit gone for good: what made or changed it can't bring it back
    dropKit(id: string): void {
        this.dropAll(k => k.kit?.id === id);
    }

    private dropAll(gone: (k: Kept) => boolean): void {
        for (const way of ['back', 'again'] as const) {
            for (const did of this.kept[way].keys()) {
                this.drop(way, did, gone);
            }
        }
    }

    //  Someone else having changed what it touched since (one's own later
    //  changes are taken back first)
    private since(did: string, k: Kept): boolean {
        if (k.scope) {
            const v = k.versions[k.place] ?? 0;
            return [...(this.hands.get(k.scope) ?? [])].some(([who, at]) => who !== did && at > v);
        }
        return Object.entries(k.versions).some(([p, v]) => this.b.store.history(p).some(x => x.version > v && x.by !== did));
    }

    //  |did|'s last change in |place| taken back, or the last taken back done
    //  again
    step(way: Way, did: string, place: Place, t: T): EditReply {
        const r = replier(t);
        const back = 'back' === way;
        const scope = this.scopeOf(this.b.sp);
        const k = this.last(way, did, scope, place.id);
        if (!k) {
            return r(back ? 'build.undo.none' : 'build.redo.none');
        }
        if (this.since(did, k)) {
            return r(back ? 'build.undo.since' : 'build.redo.since', { place: place.title });
        }
        const other = this.putBack(did, k, back ? 'undone' : 'done again');
        this.drop(way, did, x => x === k);
        this.put(back ? 'again' : 'back', did, this.keep(did, scope, other, k.what));
        this.b.deps.changed?.();
        return r(back ? 'build.undone' : 'build.redone', { what: this.words(k.what, t) });
    }

    //  |c| put back; returns what was there instead, to put back in turn
    private putBack(did: string, c: Change, note: string): Change {
        const { sp, store } = this.b;
        const other: Change = { place: c.place };
        const worn = c.wore && this.b.deps.figures?.wearing(did);
        if (c.wore && worn) {
            other.wore = worn;
            this.b.deps.figures!.wear(did, c.wore);
        }
        if (c.places) {
            const now = sp.rawPlaces() as Record<string, unknown>[];
            other.places = c.places.map(p => ({ id: p.id, before: now.find(x => x.id === p.id) ?? null }));
            const to = new Map(c.places.map(p => [p.id, p.before]));
            const next = now.filter(x => null !== to.get(String(x.id))).map(x => to.get(String(x.id)) ?? x);
            for (const p of c.places) {
                if (p.before && !now.some(x => x.id === p.id)) {
                    next.push(p.before);
                }
            }
            sp.importPlaces(this.b.deps.config, next, did, note);
            if (sp === store) {
                this.b.reload();
            }
        }
        //  (a kit there before the thing that follows it, and gone after)
        if (c.kit) {
            other.kit = { id: c.kit.id, before: store.kit(c.kit.id) };
            if (c.kit.before) {
                store.restoreKit(c.kit.before);
            }
        }
        if (c.things) {
            other.things = c.things.map(x => ({ id: x.id, before: sp.byId(x.id) }));
            for (const x of c.things) {
                if (x.before) {
                    sp.restore(x.before, did, note);
                } else {
                    sp.removeId(x.id, did, note);
                }
            }
        }
        if (c.kit && !c.kit.before) {
            store.removeKit(c.kit.id);
        }
        return other;
    }

    private whatOf(c: Change): What {
        const things = c.things ?? [];
        if (c.wore) {
            return { act: 'wore' };
        }
        if (c.kit || !things.length) {
            return { act: c.kit ? 'kit' : 'place' };
        }
        const now = things.map(x => this.b.sp.byId(x.id));
        const still = (i: Instance) => stableKey({ ...this.b.kits.resolve(i).data, at: 0, facing: 0, rough: 0 });
        const acts = things.map((x, n) => (!x.before ? 'made' : !now[n] ? 'removed' : still(x.before) !== still(now[n]!) ? 'changed' : stableKey(x.before.data.at) === stableKey(now[n]!.data.at) ? 'turned' : 'moved'));
        //  (several put together under a new one)
        if ('made' === acts[0] && acts.length > 1 && acts.slice(1).every(a => 'changed' === a)) {
            return { act: 'joined', count: acts.length - 1 };
        }
        const act = acts.every(a => a === acts[0]) ? acts[0]! : 'changed';
        const one = now[0] ?? things[0]!.before;
        return { act, ...(1 === things.length && one ? { thing: title(this.b.kits.resolve(one)) } : { count: things.length }) };
    }

    private words(w: What, t: T): string {
        return 'thing' in w ? t(`build.what.${w.act}`, { thing: w.thing }) : 'count' in w ? t(`build.what.${w.act}.many`, { count: w.count }) : t(`build.what.${w.act}`);
    }

    //  What |did| may take back or do again in |place|, in |draft| or the
    //  world, for their views' wheel and buttons
    undoing(did: string, place: string, draft: { place: string; started: string } | null, t: T): Undoing {
        const scope = draft ? `${draft.place} ${draft.started}` : '';
        const [undo, redo] = (['back', 'again'] as const).map(way => this.last(way, did, scope, place));
        return { ...(undo ? { undo: this.words(undo.what, t) } : {}), ...(redo ? { redo: this.words(redo.what, t) } : {}) };
    }
}
