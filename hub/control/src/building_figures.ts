//  Avatars standing as things (build_inspect.md §4): a copy of one of one's
//  looks, put in a place one builds in. It hangs limp till it's given a pose.
//  It stays its owner's, whoever moves it: who else may copy it is theirs to
//  say, and it goes when the look does. How it's drawn (its look's options,
//  its height, its parts' colours, the deck it carries) is its own from then
//  on: what one wears is left alone, till one puts it on (wear).

import type { Building } from './building.ts';
import { colourName, colourOf, type EditOp, type EditReply, type Fit, isBuilt } from './building_ops.ts';
import { cap, replier, type T, title } from './building_text.ts';
import type { LookRef, PersonDeck } from './looks.ts';
import { withArticle } from './placement.ts';
import { MaxLookHeight, MinLookHeight, type Wearing } from './profiles.ts';
import { choicesFor, type LookOption } from '../web/look_options.js';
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
    //  its parts' colours (its file's materials, by name: #rrggbb), and its
    //  deck: one of the library's by name, 'auto' the room's; left out, none
    colours?: Record<string, string>;
    deck?: string;
}
//  As the views are told it
export interface FigureInfo {
    of: string;
    pose: Pose;
    copies?: 'any';
    colours?: Record<string, string>;
    //  'room': the room's own, as someone who chose none carries
    deck?: 'room' | (PersonDeck & { name: string });
}

//  A look as |did| may have it, and what of it may be changed
export interface FigureLook {
    look: LookRef;
    //  how tall it is drawn as made (metres)
    tall: number;
    options: LookOption[];
    //  its parts one may colour, by name
    parts: string[];
}

//  What may be changed of one (space.edited's fitting)
export interface Fitting {
    thing: string;
    tall: number;
    heights: [number, number];
    options: { name: string; choices: string[]; now: number }[];
    parts: string[];
    decks: { name: string; title: string }[];
}

//  The looks people have, as the site knows them
export interface FigureLooks {
    //  what |did| wears now, to stand a copy of; null: a plain figure, nothing to copy
    worn: (did: string) => { from: string; title: string; height?: number; options?: number[]; colours?: Record<string, string>; deck?: string } | null;
    //  |from| as |did| may still have it; null: gone
    look: (did: string, from: string) => FigureLook | null;
    //  what a copy of |from| is called
    title: (from: string) => string;
    //  the decks there are, and what one of a name is drawn as; undefined:
    //  none of that name
    decks: () => { name: string; title: string }[];
    deck: (name: string) => PersonDeck | null | undefined;
    //  what |did|'s profile has on them, and all of it changed
    wearing: (did: string) => Wearing | null;
    wear: (did: string, w: Wearing) => void;
}

//  Names as people type them
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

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
        return { title: name, data: { figure: { of: did, ...rest } satisfies FigureData, size: this.sizeOf(rest.height, now.tall) } };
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
        const asked = undefined !== op.pose || undefined !== op.copies || !!op.fit;
        if (!f) {
            return asked ? r('build.figure.not', { thing: the() }) : null;
        }
        if (op.size || op.ownSize || undefined !== op.scale || undefined !== op.look || undefined !== op.shape || undefined !== op.globe || undefined !== op.colour || undefined !== op.game || op.changes) {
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
        if (op.fit) {
            const no = this.fit(next, op.fit, data, t);
            if (no) {
                return no;
            }
        }
        data.figure = next;
        return null;
    }

    //  |fit| put on |f|, each named as its look's file names it (its size in
    //  |data| with it); why not, if it can't be
    private fit(f: FigureData, fit: Fit, data: Record<string, unknown>, t: T): EditReply | null {
        const r = replier(t);
        const now = this.b.deps.figures!.look(f.of, f.from);
        if (!now) {
            return r('build.figure.gone');
        }
        if (undefined !== fit.height) {
            const height = null === fit.height ? null : Math.round(fit.height * 100);
            if (null !== height && !(height >= MinLookHeight && height <= MaxLookHeight)) {
                return r('build.figure.height', { least: MinLookHeight / 100, most: MaxLookHeight / 100 });
            }
            if (null === height) {
                delete f.height;
            } else {
                f.height = height;
            }
            data.size = this.sizeOf(height, now.tall);
        }
        if (fit.options) {
            const picks = choicesFor(now.options, f.options);
            for (const [name, label] of Object.entries(fit.options)) {
                const i = now.options.findIndex(o => same(o.name, name));
                const n = now.options[i]?.choices.findIndex(c => same(c.label, label)) ?? -1;
                if (i < 0) {
                    return r('build.figure.option.unknown', { option: name, options: now.options.map(o => o.name).join(', ') || t('build.none') });
                }
                if (n < 0) {
                    return r('build.figure.choice.unknown', { option: now.options[i]!.name, choice: label, choices: now.options[i]!.choices.map(c => c.label).join(', ') });
                }
                picks[i] = n;
            }
            if (picks.some(Boolean)) {
                f.options = picks;
            } else {
                delete f.options;
            }
        }
        if (fit.colours) {
            const colours = { ...f.colours };
            for (const [name, said] of Object.entries(fit.colours)) {
                const part = now.parts.find(p => same(p, name));
                if (!part) {
                    return r('build.figure.part.unknown', { part: name, parts: now.parts.join(', ') || t('build.none') });
                }
                const hex = null === said ? null : colourOf(said);
                if (null !== said && !hex) {
                    return r('build.figure.colour.unknown', { colour: said });
                }
                if (hex) {
                    colours[part] = hex;
                } else {
                    delete colours[part];
                }
            }
            if (Object.keys(colours).length) {
                f.colours = colours;
            } else {
                delete f.colours;
            }
        }
        if (undefined !== fit.deck) {
            const said = fit.deck.trim();
            const known = this.b.deps.figures!.decks();
            const deck = known.find(d => same(d.name, said) || same(d.title, said))?.name;
            if ('none' === said) {
                delete f.deck;
            } else if ('auto' === said || deck) {
                f.deck = deck ?? 'auto';
            } else {
                return r('build.figure.deck.unknown', { deck: said, decks: known.map(d => d.title).join(', ') || t('build.none') });
            }
        }
        return null;
    }

    //  What |fit| changed, in words
    fitted(fit: Fit, after: Instance, t: T): string {
        const f = figureOf(after)!;
        const options = this.b.deps.figures?.look(f.of, f.from)?.options ?? [];
        const deck = f.deck && 'auto' !== f.deck ? (this.b.deps.figures?.decks().find(d => d.name === f.deck)?.title ?? f.deck) : null;
        return [
            undefined !== fit.height && t('build.figure.is.height', { metres: (after.data.size as { y: number }).y }),
            ...Object.keys(fit.options ?? {}).map(name => {
                const i = options.findIndex(o => same(o.name, name));
                return i >= 0 && `${options[i]!.name}: ${options[i]!.choices[f.options?.[i] ?? 0]?.label}`;
            }),
            ...Object.entries(fit.colours ?? {}).map(([name, c]) => `${name}: ${c ? colourName(colourOf(c)!) : t('build.figure.is.made')}`),
            undefined !== fit.deck && (deck ? t('build.figure.is.deck', { deck }) : t(f.deck ? 'build.figure.is.deck.auto' : 'build.figure.is.deck.none')),
        ]
            .filter(Boolean)
            .join(', ');
    }

    //  |thing| put on by |did|, whose it is, exactly as it looks; with |swap|,
    //  what they wore left standing in its place, posed as it was. Undo takes
    //  either back, what they wore with it
    wear(did: string, place: Place, thing: Instance | null, swap: boolean, t: T): EditReply {
        const r = replier(t);
        const f = thing && figureOf(thing);
        if (!f) {
            return thing ? r('build.figure.not', { thing: cap(withArticle(title(thing), 'the')) }) : r('build.usage.wear');
        }
        if (f.of !== did) {
            return r('build.figure.wear.theirs', { who: this.b.nameOf(f.of) });
        }
        const looks = this.b.deps.figures!;
        const before = looks.wearing(did);
        if (!before || !looks.look(did, f.from)) {
            return r('build.figure.gone');
        }
        const name = title(thing);
        const words = { thing: cap(withArticle(name, 'the')) };
        if (swap) {
            const mine = looks.worn(did);
            const now = mine && looks.look(did, mine.from);
            if (!mine || !now) {
                return r('build.figure.wear.plain');
            }
            const { title: worn, ...rest } = mine;
            //  named for its look, unless it was given a name of its own
            const plain = name.replace(/ \d+$/, '') === looks.title(f.from);
            const { figure: _, ...data } = thing.data;
            this.b.change(
                did,
                place.id,
                thing,
                {
                    ...data,
                    ...(plain ? { title: worn } : {}),
                    figure: { of: did, ...rest, ...(f.pose ? { pose: f.pose } : {}), ...(f.copies ? { copies: f.copies } : {}) } satisfies FigureData,
                    size: this.sizeOf(rest.height, now.tall),
                },
                `${name} changed for the one worn`,
                before
            );
        } else {
            this.b.undoing.remember(did, { place: place.id, wore: before });
        }
        looks.wear(did, {
            lookFrom: f.from,
            lookHeight: f.height ?? null,
            lookOptions: f.options ?? null,
            lookColours: f.colours ?? null,
            deckFrom: !f.deck ? 'none' : 'auto' === f.deck ? null : f.deck,
        });
        this.b.deps.changed?.();
        return r(swap ? 'build.figure.swapped' : 'build.figure.worn', words);
    }

    //  the room one takes up, |height| (cm) tall, else |tall| as made (metres)
    private sizeOf(height: number | null | undefined, tall: number): { x: number; y: number; z: number } {
        return { x: 0.6, y: Math.round((height ? height / 100 : tall) * 100) / 100, z: 0.5 };
    }

    //  What |did| may change of |thing|, for its panel and in words
    fitting(did: string, thing: Instance | null, t: T): EditReply {
        const r = replier(t);
        const f = thing && figureOf(thing);
        if (!f) {
            return thing ? r('build.figure.not', { thing: cap(withArticle(title(thing), 'the')) }) : r('build.usage.fit');
        }
        if (f.of !== did) {
            return r('build.figure.theirs', { who: this.b.nameOf(f.of) });
        }
        const now = this.b.deps.figures?.look(f.of, f.from);
        if (!now) {
            return r('build.figure.gone');
        }
        const picks = choicesFor(now.options, f.options);
        const fitting: Fitting = {
            thing: thing.id,
            tall: Math.round(now.tall * 100) / 100,
            heights: [MinLookHeight / 100, MaxLookHeight / 100],
            options: now.options.map((o, i) => ({ name: o.name, choices: o.choices.map(c => c.label), now: picks[i]! })),
            parts: now.parts,
            decks: this.b.deps.figures!.decks(),
        };
        return {
            ...r('build.figure.fitting', {
                thing: cap(withArticle(title(thing), 'the')),
                options: fitting.options.map(o => `${o.name} (${o.choices.join(', ')})`).join('; ') || t('build.none'),
                parts: fitting.parts.join(', ') || t('build.none'),
            }),
            fitting,
        };
    }

    //  "/fit THING WORDS" as typed: a height, a deck, a part's colour, or one
    //  of its look's options and a choice of it
    typed(thing: Instance, words: string, t: T): Fit | EditReply {
        const usage = replier(t)('build.usage.fit');
        const [, first = '', rest = ''] = /^(\S+)\s*([\s\S]*)$/.exec(words.trim()) ?? [];
        const own = /^(own|made|as made)$/i;
        switch (first.toLowerCase()) {
            case 'height': {
                const metres = Number(rest.replace(/\s*m(etres)?$/i, ''));
                return own.test(rest) ? { height: null } : rest && Number.isFinite(metres) ? { height: metres } : usage;
            }
            case 'deck':
                return rest ? { deck: rest } : usage;
            case 'colour':
            case 'color': {
                const m = /^(.+?)\s+(as made|\S+)$/i.exec(rest);
                return m ? { colours: { [m[1]!]: own.test(m[2]!) ? null : m[2]! } } : usage;
            }
            default: {
                const f = figureOf(thing);
                const options = (f && this.b.deps.figures?.look(f.of, f.from)?.options) ?? [];
                const said = words.trim().toLowerCase();
                const o = options.filter(x => said.startsWith(`${x.name.toLowerCase()} `)).sort((a, b) => b.name.length - a.name.length)[0];
                return o ? { options: { [o.name]: words.trim().slice(o.name.length).trim() } } : replier(t)('build.figure.option.unknown', { option: words.trim(), options: options.map(x => x.name).join(', ') || t('build.none') });
            }
        }
    }

    //  What the views are told of |i|: its look as its owner had it; null
    //  while its look is gone, when it isn't shown
    shown(i: Instance): { figure: FigureInfo; model: LookRef } | null {
        const f = figureOf(i);
        const now = f && this.b.deps.figures?.look(f.of, f.from);
        return now
            ? {
                  figure: { of: `person:${f.of}`, pose: f.pose ?? 'floppy', ...(f.copies ? { copies: f.copies } : {}), ...(f.colours ? { colours: f.colours } : {}), ...this.deckOf(f) },
                  model: { ...now.look, ...(f.height ? { heightCm: f.height } : {}), ...(f.options ? { options: f.options } : {}) },
              }
            : null;
    }

    //  the deck it carries, as the views draw it: the room's, where the one
    //  chosen has gone
    private deckOf(f: FigureData): Pick<FigureInfo, 'deck'> {
        if (!f.deck) {
            return {};
        }
        const deck = 'auto' === f.deck ? null : this.b.deps.figures?.deck(f.deck);
        return { deck: deck ? { ...deck, name: f.deck } : 'room' };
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
