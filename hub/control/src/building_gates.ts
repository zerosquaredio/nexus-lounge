//  Ways between places: gates and their frames, the pairs joined with another place,
//  and those waiting for that place's yes (gates.ts).

import { outlineOf } from '../web/room_shape.js';
import { Building } from './building.ts';
import { type AskInfo, colourOf, Colours, type EditOp, type EditReply, MaxTitle } from './building_ops.ts';
import { cap, gateName, nameFree, replier, round, said, type T } from './building_text.ts';
import type { HubConfig } from './config.ts';
import { farSide, fitGate, type GateAsk, GateAsks, GateSize, MaxAsks } from './gates.ts';
import { DefaultHeight } from './physics.ts';
import { withArticle } from './placement.ts';
import type { Point } from './space.ts';
import {
    FillEffects, FillMoves, findGate, type Gate, type GateFill, MaxInset, passable, type Place, placesOf,
} from './world.ts';

export class BuildingGates {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    private get asks(): GateAsks {
        return new GateAsks(this.b.store.db, this.b.now);
    }

    //  |gate|'s look as |op| changes it: its frame, how far back it's set,
    //  what fills it; or why not
    private dressed<G extends Pick<Gate, 'frame' | 'inset' | 'round' | 'fill'>>(did: string, gate: G, op: EditOp, t: T): G | EditReply {
        const r = replier(t);
        const next: G = { ...gate };
        if (undefined !== op.look) {
            const name = op.look.trim().toLowerCase();
            delete next.frame;
            if (name && 'none' !== name) {
                const picked = this.b.deps.library?.(name, op.variant, 'model', did) ?? null;
                if (!picked) {
                    return r('build.look.unknown', { name, n: op.variant ?? 0 });
                }
                next.frame = { name: picked.name, n: picked.n };
            }
            //  how far back it's set and its shape went with the one before
            if (next.frame?.name !== gate.frame?.name) {
                delete next.inset;
                delete next.round;
            }
        }
        if (undefined !== op.inset) {
            if (op.inset < 0 || op.inset > MaxInset) {
                return r('build.gate.inset', { max: MaxInset });
            }
            next.inset = round(op.inset);
        }
        if (undefined !== op.round) {
            next.round = op.round;
        }
        const fill: GateFill = { ...(gate.fill ?? {}) };
        if (undefined !== op.fill) {
            const word = op.fill.trim().toLowerCase();
            delete fill.picture;
            delete fill.effect;
            delete fill.moves;
            if ('usual' === word || !word) {
                delete fill.colour;
                delete fill.opacity;
            } else if ('none' === word) {
                delete fill.colour;
                fill.opacity = 0;
            } else {
                //  (one filled again after none: seen again)
                if (0 === fill.opacity) {
                    delete fill.opacity;
                }
                if ((FillEffects as readonly string[]).includes(word)) {
                    fill.effect = word as GateFill['effect'];
                } else if ('plain' !== word) {
                    const picked = this.b.deps.library?.(word, undefined === op.look ? op.variant : undefined, 'picture', did) ?? null;
                    if (!picked) {
                        return r('build.gate.fill.unknown', { name: word, effects: FillEffects.join(', ') });
                    }
                    fill.picture = { name: picked.name, n: picked.n };
                }
            }
        }
        if (undefined !== op.colour) {
            const said = op.colour.trim().toLowerCase();
            const hex = said && 'none' !== said ? colourOf(said) : null;
            if (said && 'none' !== said && !hex) {
                return r('tool.colour.unknown', { colour: op.colour, colours: Object.keys(Colours).join(', ') });
            }
            delete fill.colour;
            if (hex) {
                fill.colour = hex;
            }
        }
        if (undefined !== op.opacity) {
            if (op.opacity < 0 || op.opacity > 100) {
                return r('build.gate.opacity');
            }
            fill.opacity = round(op.opacity / 100);
        }
        if (undefined !== op.moves) {
            const how = op.moves.trim().toLowerCase();
            delete fill.moves;
            if ((FillMoves as readonly string[]).includes(how)) {
                fill.moves = how as GateFill['moves'];
            } else if (how && 'still' !== how) {
                return r('build.gate.moves', { ways: ['still', ...FillMoves].join(', ') });
            }
        }
        delete next.fill;
        if (Object.keys(fill).length) {
            next.fill = fill;
        }
        return next;
    }

    //  /gate, the gate edit: one made from here to another place (asked of
    //  its owners where |did| doesn't build there), or one here changed
    async gateEdit(did: string, op: EditOp, place: Place, here: Point, t: T): Promise<EditReply> {
        const r = replier(t);
        const name = (op.name ?? '').trim().toLowerCase();
        const outline = outlineOf(place.size);
        const spots = this.b.layoutFor(place).spots;
        if (op.to) {
            const far = this.b.placeNamed(op.to);
            if (!far) {
                return r('build.place.unknown', { name: op.to });
            }
            const size = { width: round(op.width ?? GateSize.width), height: round(op.height ?? Math.min(GateSize.height, place.height ?? DefaultHeight)) };
            const want = outline.nearest(op.at ?? here);
            const spot = fitGate(place, spots, size, [want.wall], want.at);
            if (!spot) {
                return r('build.gate.noRoom', { place: place.title });
            }
            const dressed = this.dressed(did, {} as Pick<Gate, 'frame' | 'inset' | 'round' | 'fill'>, op, t);
            if ('said' in dressed) {
                return dressed;
            }
            const see = !!op.see || false === op.pass;
            const near: GateAsk['gate'] = {
                name: name || gateName(place, far.id),
                title: (op.title ?? '').trim() || (dressed.frame ? withArticle(dressed.frame.name, 'a') : t('build.gate.title')),
                ...spot,
                ...size,
                ...(see ? { see: true } : {}),
                ...(false === op.pass ? { pass: false } : {}),
                ...dressed,
            };
            if (this.b.deps.rights.mayBuild({ did }, far.id)) {
                return this.joinGate(did, place, far, near, null, t);
            }
            //  asked: checked as it would be made now, then kept waiting
            const trial = this.gatePair(place, far, near);
            if (!trial) {
                return r('build.gate.noRoom', { place: far.title });
            }
            const config = { ...this.b.deps.config, space: { ...this.b.deps.config.space, places: trial.raws } } as HubConfig;
            placesOf(config);
            const asks = this.asks;
            if (asks.list().filter(a => a.by === did && !(a.from === place.id && a.to === far.id)).length >= MaxAsks) {
                return r('build.gate.asks', { max: MaxAsks });
            }
            const ask = asks.add(did, place.id, far.id, near);
            for (const who of this.b.deps.world.where.keys()) {
                if (who !== did && this.b.deps.rights.owns({ did: who }, far.id)) {
                    this.tellAsk(who, ask);
                }
            }
            return r('build.gate.asked', { place: far.title });
        }
        const gate = name ? findGate(place, name) : null;
        if (!gate) {
            return name ? r('build.gate.unknown', { name }) : r('build.usage.gate');
        }
        const far = this.b.deps.world.place(gate.to.place);
        const isFar = (g: Record<string, unknown>, id: unknown) => id === gate.to.place && g.name === gate.to.gate;
        const isThis = (g: Record<string, unknown>, id: unknown) => id === place.id && g.name === gate.name;
        const farTitle = far?.title ?? gate.to.place;
        const touched = [...new Set([place.id, gate.to.place])];
        const raws = this.b.sp.rawPlaces() as Record<string, unknown>[];
        if (op.remove) {
            //  both sides of it: either place's builders may close it
            await this.b.setPlaces(
                did,
                place.id,
                raws.map(x => {
                    const was = (x.gates ?? []) as Record<string, unknown>[];
                    const kept = was.filter(g => !isThis(g, x.id) && !isFar(g, x.id));
                    if (kept.length === was.length) {
                        return x;
                    }
                    const { gates: _, ...without } = x;
                    return kept.length ? { ...x, gates: kept } : without;
                }),
                `gate ${gate.name} to ${gate.to.place} removed`,
                touched
            );
            return r('build.gate.removed', { title: cap(withArticle(gate.title, 'the')), place: farTitle });
        }
        const { to: _, ...own } = gate;
        const dressed = this.dressed(did, own, op, t);
        if ('said' in dressed) {
            return dressed;
        }
        const next = dressed;
        if (undefined !== op.title) {
            const said = op.title.trim();
            if (!said || said.length > MaxTitle) {
                return r('build.name.long', { max: MaxTitle });
            }
            next.title = said;
        }
        //  seen or gone through is the same from both sides, so it's for
        //  whoever builds on both
        const through = undefined !== op.see || undefined !== op.pass;
        if (through) {
            if (!this.b.deps.rights.mayBuild({ did }, gate.to.place)) {
                return r('build.gate.both', { place: farTitle });
            }
            const pass = op.pass ?? passable(gate);
            const see = !pass || (op.see ?? !!gate.see);
            delete next.see;
            delete next.pass;
            Object.assign(next, see ? { see: true } : {}, pass ? {} : { pass: false });
        }
        const sized = undefined !== op.width || undefined !== op.height;
        if (op.at || sized) {
            next.width = round(op.width ?? gate.width);
            next.height = round(op.height ?? gate.height);
            const want = op.at ? outline.nearest(op.at) : { wall: gate.wall, at: gate.at };
            const spot = fitGate(place, spots, next, [want.wall], want.at, gate.name);
            if (!spot) {
                return r('build.gate.noRoom', { place: place.title });
            }
            Object.assign(next, spot);
        }
        if (JSON.stringify(next) === JSON.stringify(own)) {
            return r('build.usage.gate');
        }
        await this.b.setPlaces(
            did,
            place.id,
            raws.map(x => {
                if (!Array.isArray(x.gates) || !touched.includes(String(x.id))) {
                    return x;
                }
                return {
                    ...x,
                    gates: (x.gates as Record<string, unknown>[]).map(g => {
                        if (isThis(g, x.id)) {
                            return { ...next, to: gate.to };
                        }
                        if (through && isFar(g, x.id)) {
                            const { see: _s, pass: _p, ...rest } = g;
                            return { ...rest, ...(next.see ? { see: true } : {}), ...(false === next.pass ? { pass: false } : {}) };
                        }
                        return g;
                    }),
                };
            }),
            `gate ${gate.name} ${op.at ? 'moved' : 'changed'}`,
            through ? touched : [place.id]
        );
        const the = cap(withArticle(next.title, 'the'));
        return op.at ? r('build.gate.moved', { title: the, wall: next.wall }) : r('build.gate.changed', { title: the });
    }

    //  The hub's places with |near| made in |place| and its other side in
    //  |far|, a twin or small; null where that has no room for it
    private gatePair(place: Place, far: Place, near: GateAsk['gate']): { raws: unknown[]; small: boolean } | null {
        //  (one from a place to itself: the near side already on its wall)
        const same = far.id === place.id;
        const there = same ? { ...far, gates: [...(far.gates ?? []), { ...near, to: { place: far.id, gate: '' } }] } : far;
        const spot = farSide(there, this.b.layoutFor(far).spots, near);
        if (!spot) {
            return null;
        }
        const small = spot.width !== near.width || spot.height !== near.height;
        const farName = gateName(there, place.id);
        const other = {
            name: farName,
            title: near.title,
            ...spot,
            ...(near.see ? { see: true } : {}),
            ...(false === near.pass ? { pass: false } : {}),
            //  a twin looks as this one does; a small one is plain
            ...(small ? {} : { ...(undefined !== near.inset ? { inset: near.inset } : {}), ...(undefined !== near.round ? { round: near.round } : {}), ...(near.fill ? { fill: near.fill } : {}) }),
            to: { place: place.id, gate: near.name },
        };
        const mine = { ...near, to: { place: far.id, gate: farName } };
        const raws = (this.b.store.rawPlaces() as Record<string, unknown>[]).map(x => {
            const more = [...(x.id === place.id ? [mine] : []), ...(x.id === far.id ? [other] : [])];
            return more.length ? { ...x, gates: [...((x.gates ?? []) as unknown[]), ...more] } : x;
        });
        return { raws, small };
    }

    //  |near| made, both sides, by |did|: at once, or as |ask| was accepted
    private async joinGate(did: string, place: Place, far: Place, near: GateAsk['gate'], ask: GateAsk | null, t: T): Promise<EditReply> {
        const r = replier(t);
        const pair = this.gatePair(place, far, near);
        if (!pair) {
            return r('build.gate.noRoom', { place: far.title });
        }
        await this.b.setPlaces(did, ask ? far.id : place.id, pair.raws, `gate ${near.name} from ${place.id} to ${far.id}${ask ? `, asked by ${ask.by}` : ''}`, [...new Set([place.id, far.id])]);
        const code = ask ? 'build.gates.accepted' : 'build.gate.made';
        return r(pair.small ? `${code}.small` : code, { from: place.title, place: far.title, name: near.name });
    }

    //  /gates: those waiting for |did|'s yes, and their own; /gates accept
    //  3, refuse 3 (or their own taken back)
    async gatesEdit(did: string, rest: string, t: T): Promise<EditReply> {
        const r = replier(t);
        const m = /^(accept|refuse)\s+(\S+)$/i.exec(rest.trim());
        if (rest.trim() && !m) {
            return r('build.usage.gates');
        }
        if (!m) {
            const asks = this.asksFor(did);
            if (!asks.length) {
                return { ...r('build.gates.none'), asks };
            }
            const lines = asks.map(a => t(a.mine ? 'build.gates.line.mine' : 'build.gates.line', { id: a.id.slice(1), who: a.who, title: a.title, from: a.from, to: a.to }));
            return { ...said('build.gates', [...lines, t('build.usage.gates')].join('\n')), asks };
        }
        const ask = this.asks.get(m[2]!);
        const owns = !!ask && this.b.deps.rights.owns({ did }, ask.to);
        if (!ask || (!owns && ask.by !== did)) {
            return r('build.gates.unknown', { id: m[2]! });
        }
        const from = this.b.deps.world.place(ask.from);
        const to = this.b.deps.world.place(ask.to);
        const names = { title: ask.gate.title, from: from?.title ?? ask.from, place: to?.title ?? ask.to };
        const tellAsker = (key: string) => this.b.deps.tell?.(ask.by, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), key, names));
        if ('refuse' === m[1]!.toLowerCase()) {
            this.asks.remove(ask.id);
            if (ask.by === did) {
                return r('build.gates.withdrawn', names);
            }
            tellAsker('build.gates.told.refused');
            return r('build.gates.refused', names);
        }
        if (!owns) {
            return r('build.mayNot', { place: names.place });
        }
        //  still theirs to make, on their side, with its places still there
        if (!from || !to || !this.b.deps.rights.mayBuild({ did: ask.by }, from.id)) {
            this.asks.remove(ask.id);
            return r('build.gates.gone', names);
        }
        //  where it was asked for, or as near as there's room now; its name
        //  another's if that was taken meanwhile
        const spot = fitGate(from, this.b.layoutFor(from).spots, ask.gate, [ask.gate.wall], ask.gate.at);
        if (!spot) {
            return r('build.gate.noRoom', { place: from.title });
        }
        const near = { ...ask.gate, ...spot, name: nameFree(from, ask.gate.name) ? ask.gate.name : gateName(from, to.id) };
        const done = await this.joinGate(did, from, to, near, ask, t);
        if (done.ok) {
            this.asks.remove(ask.id);
            tellAsker('build.gates.told.accepted');
        }
        return done;
    }

    //  The gates waiting for |did|: as an owner of where they'd lead, or
    //  their own
    asksFor(did: string): AskInfo[] {
        const title = (id: string) => this.b.deps.world.place(id)?.title ?? id;
        return this.asks
            .list()
            .filter(a => a.by === did || this.b.deps.rights.owns({ did }, a.to))
            .map(a => ({ id: a.id, who: this.b.nameOf(a.by), from: title(a.from), to: title(a.to), title: a.gate.title, ...(a.by === did ? { mine: true as const } : {}) }));
    }

    asksField(did: string): { asks?: AskInfo[] } {
        const asks = this.asksFor(did);
        return asks.length ? { asks } : {};
    }

    //  An owner told of |ask|, once
    private askTold = new Set<string>();
    private tellAsk(who: string, ask: GateAsk): void {
        const key = `${who} ${ask.id}`;
        if (!this.b.deps.tell || this.askTold.has(key)) {
            return;
        }
        this.askTold.add(key);
        const title = (id: string) => this.b.deps.world.place(id)?.title ?? id;
        this.b.deps.tell(who, accept =>
            this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'build.gates.told', { id: ask.id.slice(1), who: this.b.nameOf(ask.by), title: ask.gate.title, from: title(ask.from), to: title(ask.to) })
        );
    }

    //  |did| came into the world: told of any gate waiting for their yes
    //  (once their stream is up)
    arrived(did: string): void {
        const waiting = this.asks.list().filter(a => a.by !== did && this.b.deps.rights.owns({ did }, a.to));
        if (waiting.length) {
            const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(3000, () => waiting.forEach(a => this.tellAsk(did, a)));
        }
    }
}
