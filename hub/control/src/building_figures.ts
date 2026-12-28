//  Avatars standing as things (build_inspect.md §4): a copy of one of one's
//  looks, put in a place one builds in. It hangs limp till it's given a pose.
//  It stays its owner's, whoever moves it: who else may copy it is theirs to
//  say, and it goes when the look does.

import type { Building } from './building.ts';
import { type EditOp, type EditReply, isBuilt } from './building_ops.ts';
import { cap, replier, type T, title } from './building_text.ts';
import type { LookRef } from './looks.ts';
import { withArticle } from './placement.ts';
import type { Place } from './world.ts';
import type { Instance } from './world_store.ts';

//  How one may stand: limp, or still in one moment of a shared motion (the
//  views': web/figure_pose.js)
export const Poses = ['floppy', 'stand', 'walk', 'run', 'sit', 'wave', 'talk', 'dance', 'jump'] as const;
export type Pose = (typeof Poses)[number];
//  how many stand in one place: each costs a view what a person does
export const MaxFigures = 8;
//  how long one whose look is gone is kept, unseen, before it's taken away: a
//  look may be back (a hub's list being put right, a board's answer changed)
const GoneMs = 24 * 60 * 60_000;

//  As a thing keeps it: whose look, which of theirs (Profile.lookFrom, never
//  "choose for me"), and how they had it
export interface FigureData {
    of: string;
    from: string;
    height?: number;
    options?: number[];
    pose?: Pose;
    copies?: 'any';
}
//  As the views are told it
export interface FigureInfo {
    of: string;
    pose: Pose;
    copies?: 'any';
}

//  The looks people have, as the site knows them
export interface FigureLooks {
    //  what |did| wears now, to stand a copy of; null: a plain figure, nothing to copy
    worn: (did: string) => { from: string; title: string; height?: number; options?: number[] } | null;
    //  |from| as |did| may still have it, and how tall it is (metres); null: gone
    look: (did: string, from: string) => { look: LookRef; tall: number } | null;
}

export const figureOf = (i: Instance): FigureData | null => ('figure' === i.data.kind && i.data.figure ? (i.data.figure as FigureData) : null);

export class BuildingFigures {
    private readonly b: Building;
    //  since when each one's look has been gone
    private readonly gone = new Map<string, number>();

    constructor(b: Building) {
        this.b = b;
    }

    //  What a new one of |did|'s is made of, or why there's none
    make(did: string, t: T): { title: string; data: Record<string, unknown> } | EditReply {
        const worn = this.b.deps.figures?.worn(did);
        const now = worn && this.b.deps.figures!.look(did, worn.from);
        if (!worn || !now) {
            return replier(t)('build.figure.none');
        }
        const { title: name, ...rest } = worn;
        const tall = Math.round((rest.height ? rest.height / 100 : now.tall) * 100) / 100;
        return { title: name, data: { figure: { of: did, ...rest } satisfies FigureData, size: { x: 0.6, y: tall, z: 0.5 } } };
    }

    //  Why |more| may not stand here, if they may not
    full(place: Place, more: number, t: T): EditReply | null {
        const here = this.b.thingsIn(place.id).filter(i => 'figure' === i.data.kind).length;
        return more && here + more > MaxFigures ? replier(t)('build.limit.figures', { place: place.title, max: MaxFigures }) : null;
    }

    //  Why |did| may not have another like |thing|: another's, who hasn't said
    //  others may
    mayNotCopy(did: string, thing: Instance, t: T): EditReply | null {
        const f = figureOf(thing);
        return f && f.of !== did && 'any' !== f.copies ? replier(t)('build.figure.copy', { who: this.b.nameOf(f.of) }) : null;
    }

    //  Its facts |op| would change: its pose and who may copy it, its owner's
    //  to say, put into |data|; and what a figure has none of
    change(did: string, thing: Instance, op: EditOp, data: Record<string, unknown>, t: T): EditReply | null {
        const r = replier(t);
        const the = () => cap(withArticle(title(thing), 'the'));
        const f = figureOf(thing);
        const asked = undefined !== op.pose || undefined !== op.copies;
        if (!f) {
            return asked ? r('build.figure.not', { thing: the() }) : null;
        }
        if (op.size || op.ownSize || undefined !== op.look || undefined !== op.shape || undefined !== op.globe || undefined !== op.colour || undefined !== op.game || op.changes) {
            return r('build.figure.asLook', { thing: the() });
        }
        if (!asked) {
            return null;
        }
        if (f.of !== did) {
            return r('build.figure.theirs', { who: this.b.nameOf(f.of) });
        }
        const next: FigureData = { ...f };
        if (undefined !== op.pose) {
            const pose = op.pose.trim().toLowerCase() as Pose;
            if (!Poses.includes(pose)) {
                return r('build.figure.pose.unknown', { pose: op.pose, poses: Poses.join(', ') });
            }
            if ('floppy' === pose) {
                delete next.pose;
            } else {
                next.pose = pose;
            }
        }
        if (undefined !== op.copies) {
            const who = op.copies.trim().toLowerCase();
            if ('any' !== who && 'own' !== who) {
                return r('build.usage.copies');
            }
            if ('any' === who) {
                next.copies = 'any';
            } else {
                delete next.copies;
            }
        }
        data.figure = next;
        return null;
    }

    //  What the views are told of |i|: its look as its owner had it; null
    //  while its look is gone, when it isn't shown
    shown(i: Instance): { figure: FigureInfo; model: LookRef } | null {
        const f = figureOf(i);
        const now = f && this.b.deps.figures?.look(f.of, f.from);
        return now
            ? {
                  figure: { of: `person:${f.of}`, pose: f.pose ?? 'floppy', ...(f.copies ? { copies: f.copies } : {}) },
                  model: { ...now.look, ...(f.height ? { heightCm: f.height } : {}), ...(f.options ? { options: f.options } : {}) },
              }
            : null;
    }

    private all(): Instance[] {
        return this.b.store.instances().filter(i => isBuilt(i) && 'figure' === i.data.kind);
    }

    private takeAway(i: Instance, by: string, note: string): void {
        this.b.store.removeId(i.id, by, note);
        this.b.loose.forget(i.id);
        this.gone.delete(i.id);
    }

    //  Now and then: those whose look has been gone a day. True if any went
    sweep(by: string): boolean {
        const now = this.b.now();
        let went = false;
        const all = this.all();
        for (const i of all) {
            if (this.shown(i)) {
                this.gone.delete(i.id);
                continue;
            }
            const since = this.gone.get(i.id) ?? now;
            this.gone.set(i.id, since);
            if (now - since >= GoneMs) {
                this.takeAway(i, by, `${title(i)}'s look is gone`);
                went = true;
            }
        }
        for (const id of [...this.gone.keys()].filter(k => !all.some(i => i.id === k))) {
            this.gone.delete(id);
        }
        return went;
    }

    //  |did| forgotten by the hub: every one of theirs, at once
    forget(did: string, by: string): void {
        const theirs = this.all().filter(i => figureOf(i)?.of === did);
        for (const i of theirs) {
            this.takeAway(i, by, 'its owner removed their profile');
        }
        if (theirs.length) {
            this.b.deps.changed?.();
        }
    }
}
