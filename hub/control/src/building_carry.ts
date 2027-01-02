//  Carrying, throwing, sitting on and using what is built (build_building.md §10):
//  play, not building, so it is in no draft and asks no right to build.

import { outlineOf } from '../web/room_shape.js';
import { Limiter } from './limiter.ts';
import { type Furniture, furnitureOfSeat, furnitureSeatAt } from './board_places.ts';
import { Building } from './building.ts';
import {
    type Anchor, type BuiltEntity, type Carry, type CarryBy, colourName, colourOf, Colours, DefaultPlayers,
    type EditOp, type EditReply, GrabAhead, GrabBoost, InflateStep, isBuilt, KindSizes, MaxScale, MinScale,
    type Reaction, ReactionsPerMinute, type ThingEvent, throwSpeed, ThrowsPerMinute, type Tool, ToolReach,
    Tools, TouchReach, Weight,
} from './building_ops.ts';
import { type Coat, MaxTextures, type Paint, type PaintTexture, textureKey } from './building_materials.ts';
import type { Riding } from './building_wholes.ts';
import { cap, type Input, norm, replier, said, type T, title, unquote } from './building_text.ts';
import { legAt, type Loose, type PlayLeg, ReachM } from './carrying.ts';
import { DefaultHeight, drifting, flight, type Physics } from './physics.ts';
import { facingFrom, findFeature, plainName, whereWords, withArticle } from './placement.ts';
import { type Point, point } from './space.ts';
import { stepStation } from './stations.ts';
import { type Thrown, upOf } from './throwing.ts';
import {
    BoardItems, DefaultItems, facingOf, HandHeight, type Move, type Place, type ThingLeg, ThrowMaxSpeed, type Turning,
} from './world.ts';
import type { Instance } from './world_store.ts';

//  how high above their feet one can put a thing (metres)
const ReachUp = 2.2;
//  what a texture is known as where its library says no colour
const PlainTexture = '#a09a90';
//  a thing let go of moving at least so fast is thrown (m/s)
const SwingLeast = 1.8;

export class BuildingCarry {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  each player's power and station, by its instance (resource_node.md
    //  §1.2): play, not building, so kept only while the hub runs
    tunes = new Map<string, { on: boolean; tuned?: string; since?: number }>();
    //  what happens to built things, for whatever listens (§10.10)
    private thingListeners: ((e: ThingEvent) => void)[] = [];
    //  each person's throws in the last minute
    private throws = new Limiter(ThrowsPerMinute, 60_000, () => this.b.now());
    onThing(listener: (e: ThingEvent) => void): void {
        this.thingListeners.push(listener);
    }

    event(e: ThingEvent): void {
        for (const l of this.thingListeners) {
            try {
                l(e);
            } catch (err) {
                this.b.deps.log?.(`building: ${e.event} of ${e.thing}: ${(err as Error).message}`);
            }
        }
        try {
            this.react(e);
        } catch (err) {
            this.b.deps.log?.(`building: reacting to ${e.event} of ${e.thing}: ${(err as Error).message}`);
        }
    }

    //  each thing's reactions in the last minute
    private reacted = new Limiter(ReactionsPerMinute, 60_000, () => this.b.now());

    //  A thing's reactions to what happened to it (§10.10, 10e): its own
    //  play changed (colour, glow, size), or a line said in its place.
    //  What reactions do doesn't set off more, and a thing reacts at most
    //  so often
    private react(e: ThingEvent): void {
        if ('react' === e.by) {
            return;
        }
        const on = 'changed' === e.event ? ('colour' === e.what ? 'painted' : null) : e.event;
        const raw = on ? this.b.store.byId(e.thing) : null;
        if (!on || !raw) {
            return;
        }
        const i = this.b.kits.resolve(raw);
        const list = ((i.data.reacts as Reaction[] | undefined) ?? []).filter(x => x.on === on && (x.choice ?? '') === (e.choice ?? ''));
        //  a light switches on and off when used, with no reactions said
        if ('used' === on && !e.choice && !list.length && 'light' === i.data.kind) {
            list.push({ on: 'used', do: 'glow', value: 'toggle' });
        }
        if (!list.length) {
            return;
        }
        if (!this.reacted.allow(i.id)) {
            return;
        }
        const place = this.b.deps.world.place(this.b.wholes.nowOf(i.id)?.place ?? raw.place);
        for (const x of list) {
            const now = this.b.loose.get(i.id)?.play?.attrs ?? {};
            if ('colour' === x.do) {
                const names = Object.keys(Colours);
                const was = String(now.colour ?? i.data.colour ?? '');
                const at = names.findIndex(n => Colours[n] === was);
                const c =
                    'random' === x.value
                        ? Colours[names.filter(n => Colours[n] !== was)[Math.floor(Math.random() * (names.length - 1))]!]!
                        : 'next' === x.value
                          ? Colours[names[(at + 1) % names.length]!]!
                          : colourOf(x.value ?? '');
                if (c) {
                    this.imposeOn('react', i, { colour: c });
                }
            } else if ('glow' === x.do) {
                const lit = 'boolean' === typeof now.glow ? now.glow : 'light' === i.data.kind;
                const glow = 'on' === x.value ? true : 'off' === x.value ? false : !lit;
                this.imposeOn('react', i, { glow });
            } else if ('grow' === x.do || 'shrink' === x.do) {
                const scale = place ? this.scaleStep(i, place, 'grow' === x.do) : null;
                if (null !== scale) {
                    this.imposeOn('react', i, { scale: 1 === scale ? undefined : scale });
                }
            } else if ('say' === x.do && place) {
                const theT = cap(withArticle(title(i), 'the'));
                this.b.tellRoom('', place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'react.said', { thing: theT, text: x.value ?? '' }));
            }
        }
    }

    //  Thing |i| a step bigger or smaller in play, within the hub's limits
    //  and the room; null if it can go no further
    private scaleStep(i: Instance, place: Place, grow: boolean): number | null {
        const was = Number(this.b.loose.get(i.id)?.play?.attrs?.scale ?? 1);
        const box = (i.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
        const top = place.height ?? DefaultHeight;
        const most = Math.min(MaxScale, Math.max(place.size.x, place.size.z) / Math.max(box.x, box.z), top / box.y);
        const scale = Math.round(Math.min(most, Math.max(MinScale, was * (grow ? InflateStep : 1 / InflateStep))) * 100) / 100;
        return Math.abs(scale - was) < 0.005 ? null : scale;
    }

    //  Whether |did| may pick up a thing whose home is |home|
    private mayCarry(did: string, carry: Carry | undefined, home: string): boolean {
        const by = carry?.by ?? 'none';
        return 'any' === by || ('own' === by && this.b.deps.rights.mayBuild({ did }, home));
    }

    //  Why thing |i| (at home in |home|) may not go from |from| into |to|,
    //  as a string key, and which; null if it may. Three yeses (§10.3): the
    //  thing, the place it leaves and the place it enters; and all that goes
    //  along with it, or none of it does. Home always takes it back
    private mayGo(i: Instance, home: string, from: string, to: string): { why: string; thing: Instance } | null {
        if (to === home) {
            return null;
        }
        const there = this.b.deps.world.place(to);
        const here = this.b.deps.world.place(from);
        const no = (key: string, thing = i) => ({ why: `carry.stays.${key}`, thing });
        if (!there || there.draftOf) {
            return no('thing');
        }
        const goes = (x: Instance) => {
            const leaves = ((x.data.carry as Carry | undefined)?.leaves ?? 'home') as Carry['leaves'];
            return 'any' === leaves || ('hub' === leaves && !there.owner) || (Array.isArray(leaves) && leaves.includes(to));
        };
        const riders = this.b.wholes.withIt(i.id).map(r => this.b.kits.resolve(r.raw));
        //  (one that may be picked up by itself says for itself how far it goes)
        const stays = goes(i) ? riders.find(x => 'none' !== ((x.data.carry as Carry | undefined)?.by ?? 'none') && !goes(x)) : i;
        if (stays) {
            return no('thing', stays);
        }
        if (here && !(here.items ?? DefaultItems).out) {
            return no('out');
        }
        //  a board's rooms take nothing from outside unless its records say
        //  so (§10.3; step 10c: their items)
        if (!(there.items ?? (there.owner ? BoardItems : DefaultItems)).in) {
            return no('in');
        }
        const homes = new Map(this.b.store.instances().map(x => [x.id, x.place]));
        const riding = [...this.b.wholes.riding().values()].filter(r => r.top.place === to && r.top.id !== i.id && r.raw.place !== to).length;
        const visiting = riding + this.b.loose.in(to).filter(l => l.id !== i.id && homes.get(l.id) !== to).length;
        return visiting + 1 + riders.length > (there.items ?? DefaultItems).max ? no('full') : null;
    }

    //  Where a thing may go, in words
    leavesWords(leaves: Carry['leaves'], t: T): string {
        if (Array.isArray(leaves)) {
            return leaves.map(id => this.b.deps.world.place(id)?.title ?? id).join(', ');
        }
        return t(`carry.leaves.${leaves}`);
    }

    //  Picking up, putting down and sending home (anyone in the world;
    //  sending home, its keepers)
    async carryEdit(did: string, name: string, rest: string, input: Input, place: Place, t: T): Promise<EditReply> {
        const r = replier(t);
        const world = this.b.deps.world;
        const here = this.b.thingsNowIn(place.id);
        const pick = (text: string | undefined, list: Instance[]): Instance | null => {
            const want = plainName(unquote(text ?? ''));
            if (!want) {
                return null;
            }
            if ('it' === want) {
                return list.find(i => i.id === this.b.last.get(did)) ?? null;
            }
            const named = (i: Instance) => plainName(String(i.data.title ?? ''));
            return list.find(i => i.id === want) ?? list.find(i => named(i) === want) ?? list.find(i => named(i).startsWith(want)) ?? null;
        };
        const text = 'line' in input ? rest.replace(/^up\s+/i, '') : input.op.thing;
        const the = (i: Instance) => withArticle(title(i), 'the');
        if ('use' === name) {
            //  a node terminal used by hand, with no tool held (resource_node.md
            //  §1.2, step 1): its drives, in words
            const heldRaw = this.b.loose.heldBy(did);
            const holdsTool = !!(heldRaw && this.b.store.byId(heldRaw.id) && this.b.kits.resolve(this.b.store.byId(heldRaw.id)!).data.tool);
            const target = !holdsTool && this.b.deps.terminalFiles ? pick('line' in input ? rest : (input.op.thing ?? ''), here) : null;
            if (target && target.data.terminal) {
                return said('terminal.shown', this.b.deps.terminalFiles!(did, `built:${target.id}`));
            }
            return this.useTool(did, input, rest, place, here, pick, t);
        }
        if ('touch' === name) {
            //  using a thing by hand (10e): its reactions to being used, a
            //  light switched; near it
            //  one of its wheel's choices: by |name|, or typed after it in quotes
            const typed = 'line' in input ? /^(.+?)\s+"([^"]+)"$/.exec(text ?? '') : null;
            const wanted = ('line' in input ? typed?.[2] : input.op.name)?.trim().toLowerCase();
            const thing = pick(typed ? typed[1]! : text, here);
            if (!thing) {
                return text ? r('build.thing.unknown', { name: unquote(text) }) : r('react.usage.touch');
            }
            const used = ((thing.data.reacts as Reaction[] | undefined) ?? []).filter(x => 'used' === x.on);
            const choice = wanted ? used.find(x => x.choice?.toLowerCase() === wanted)?.choice : undefined;
            if (wanted && !choice) {
                return r('react.choice.unknown', { thing: cap(the(thing)), choice: wanted });
            }
            const s = this.b.deps.world.where.get(did)!;
            const me = this.b.deps.world.whereNow(s);
            const at = thing.data.at as Point;
            //  a globe (H50): its satellites' heights switched, true or
            //  raised, for everyone there (the owner's, 2026-12-22); its
            //  builders' choice is where it starts. Within reach of its
            //  surface, however big it is
            if (!choice && 'string' === typeof thing.data.globe) {
                const box = thing.data.size as { x: number; y: number; z: number } | undefined;
                const radius = box ? Math.min(box.x, box.y, box.z) / 2 : 0;
                if (Math.hypot(me.x - at.x, me.z - at.z) > TouchReach + radius) {
                    return r('react.far', { thing: the(thing) });
                }
                const set = 'raised' === thing.data.heights ? 'raised' : 'true';
                const was = String(this.b.loose.get(thing.id)?.play?.attrs?.heights ?? set);
                const next = 'raised' === was ? 'true' : 'raised';
                this.imposeOn(did, thing, { heights: next === set ? undefined : next });
                return r(`react.heights.${next}`, { thing: cap(the(thing)) });
            }
            if (!choice && !used.some(x => !x.choice) && 'light' !== thing.data.kind) {
                return r('react.nothing', { thing: cap(the(thing)) });
            }
            if (Math.hypot(me.x - at.x, me.z - at.z) > TouchReach) {
                return r('react.far', { thing: the(thing) });
            }
            this.event({ thing: thing.id, event: 'used', ...(choice ? { choice } : {}), by: did, place: place.id, at });
            return choice ? r('react.chosen', { thing: the(thing), choice }) : r('react.used', { thing: the(thing) });
        }
        if ('drop' === name) {
            //  somewhere they point at, or by something typed: /drop on desk
            const on = 'line' in input ? /^(?:(?:it|the \S+|\S+)\s+)?(?:on|onto|at|by|in)\s+(.+)$/i.exec(rest.trim()) : null;
            const f = on && findFeature(this.b.featuresIn(place), on[1]!);
            if (on && !f) {
                return r('build.feature.unknown', { name: unquote(on[1]!) });
            }
            const spot = f ? { x: f.at.x, z: f.at.z } : 'line' in input ? undefined : input.op.at;
            if (spot) {
                if ('line' in input || !input.op.out) {
                    return this.dropAt(did, spot, place, t);
                }
                //  swung: thrown from there (so many a minute: else it falls)
                const w = input.op.swing;
                const swung = !!w && Math.hypot(w.x, w.y ?? 0, w.z) >= SwingLeast && !!this.b.loose.grabbedBy(did) && !this.throws.full(did);
                return swung ? this.throwHeld(did, input, rest, place, t) : this.letGo(did, spot, input.op.facing, place, t);
            }
            //  what a grabber holds out goes first (10d), where it is
            const grabbed = this.b.loose.grabbedBy(did);
            if (grabbed) {
                const g = this.b.store.byId(grabbed.id);
                const at = this.grabAt(did) ?? grabbed.at;
                const { grabbed: _, ...attrs } = grabbed.play?.attrs ?? {};
                this.b.loose.set({ ...grabbed, at: point(at.x, at.z, this.b.throwing.floorOf(grabbed.id)), held: null, since: this.b.now(), play: { attrs } });
                this.event({ thing: grabbed.id, event: 'dropped', by: did, place: grabbed.place, at });
                this.b.deps.changed?.();
                return r('carry.dropped', { thing: g ? the(this.b.kits.resolve(g)) : t('carry.something') });
            }
            const held = this.b.loose.heldBy(did);
            const thing = held ? this.b.store.byId(held.id) : null;
            if (!held || !thing) {
                return r('carry.nothing');
            }
            this.putDown(did, held);
            const it = this.b.kits.resolve(thing);
            this.b.tellRoom(did, held.place, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.room.dropped', { who: this.b.nameOf(did), thing: the(it) }));
            return r('carry.dropped', { thing: the(it) });
        }
        if ('home' === name) {
            //  away from home: lying here, or whose home is here
            const homed = this.b.store
                .instances(place.id)
                .filter(isBuilt)
                .map(i => this.b.kits.resolve(i));
            const asked = pick(text, [...here, ...homed.filter(h => !here.some(x => x.id === h.id))]);
            if (!asked) {
                return text ? r('build.thing.unknown', { name: unquote(text) }) : r('carry.usage.home');
            }
            //  (one that went along with another: all of it)
            const along = this.b.wholes.riding().get(asked.id);
            const thing = along ? this.b.kits.resolve(along.on) : asked;
            const raw = this.b.store.byId(thing.id)!;
            const l = this.b.loose.get(thing.id);
            if (!l) {
                return r('carry.atHome', { thing: cap(the(thing)) });
            }
            //  its keepers: the place's owners, who made it, the admins; and
            //  whoever holds it, or may pick it up while no one else has it
            const free = !l.held && this.mayCarry(did, thing.data.carry as Carry | undefined, raw.place);
            if (!(this.b.deps.rights.owns({ did }, raw.place) || raw.data.by === did || l.held === did || free)) {
                return r('carry.home.mayNot', { thing: the(thing) });
            }
            this.b.loose.forget(thing.id);
            //  (on what it's under, if that's elsewhere now)
            const back = this.b.wholes.nowOf(thing.id)!;
            this.event({ thing: thing.id, event: 'home', by: did, place: back.place, at: back.i.data.at as Point });
            if (l.held && l.held !== did) {
                this.b.deps.tell?.(l.held, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.sentHome', { thing: the(thing) }));
            }
            this.b.deps.changed?.();
            return r('carry.home', { thing: cap(the(thing)), place: this.b.deps.world.place(back.place)?.title ?? back.place });
        }
        if ('throw' === name) {
            return this.throwHeld(did, input, rest, place, t);
        }
        if ('copy' === name) {
            //  /copy FILE: a file shared with them, into their own node's inbox
            const file = ('line' in input ? rest : input.op.file ?? '').trim();
            if (!file) {
                return r('copy.usage');
            }
            const done = await this.b.deps.copyFile?.(did, file);
            return done ? said(done.ok ? 'copy.sent' : 'copy.refused', done.said) : r('copy.none');
        }
        if ('files' === name) {
            //  what the nodes of those here (and the hub's own) share with them
            const text = this.b.deps.sharedFiles?.(did, place.id) ?? '';
            return text ? said('files.shown', text) : r('files.none');
        }
        if ('interface' === name) {
            //  the room's node interface (resource_node.md §1.2), in words
            const text = this.b.deps.nodeInterface?.(place.id) ?? '';
            return text ? said('interface.shown', text) : r('interface.none');
        }
        if ('stand' === name) {
            return world.stand(did) ? r('sit.stood') : r('sit.notSitting');
        }
        if ('sit' === name) {
            return this.sitEdit(did, input, text, place, here, pick, t);
        }
        if ('tune' === name) {
            return this.tuneEdit(input, text, place, here, pick, t);
        }
        //  take
        const asked = pick(text, here);
        if (!asked) {
            return text ? r('build.thing.unknown', { name: unquote(text) }) : r('carry.usage.take');
        }
        //  part of a whole: what it's under comes, with all of it
        const whole = this.b.wholes.picked(asked.id);
        const thing = here.find(i => i.id === whole) ?? asked;
        if (!('line' in input) && input.op.out) {
            return this.holdOut(did, thing, place, t);
        }
        const raw = this.b.store.byId(thing.id)!;
        if (!this.mayCarry(did, thing.data.carry as Carry | undefined, raw.place)) {
            return r('carry.cannot', { thing: cap(the(thing)) });
        }
        const l = this.b.wholes.rowOf(thing.id);
        if (l && legAt(l, this.b.now())) {
            return r('carry.inAir', { thing: cap(the(thing)) });
        }
        if (l?.held === did && l.id === thing.id) {
            return r('carry.already', { thing: the(thing) });
        }
        if (l?.held && l.held !== did) {
            return r('carry.held', { thing: cap(the(thing)), who: this.b.nameOf(l.held) });
        }
        const sitter = this.sittersOnAll(thing.id).find(x => x.did !== did);
        if (sitter) {
            return r('carry.sat', { thing: cap(the(thing)), who: this.b.nameOf(sitter.did) });
        }
        const mine = this.b.loose.heldBy(did);
        if (mine) {
            const other = this.b.store.byId(mine.id);
            return r('carry.full', { thing: other ? the(this.b.kits.resolve(other)) : t('carry.something') });
        }
        this.b.last.set(did, thing.id);
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        const at = thing.data.at as Point;
        if (Math.hypot(me.x - at.x, me.z - at.z) > ReachM) {
            //  too far: walk to it, and take it on arriving
            const why = world.approach(did, `built:${thing.id}`, new Set([`built:${thing.id}`]));
            if (why) {
                return said('carry.cannot.reach', why);
            }
            const walking = world.where.get(did)!;
            const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(Math.max(0, world.arrivesAt(walking) - this.b.now()), () => {
                const now = world.where.get(did);
                //  only if they're where the walk took them (as sitting is)
                if (now && now.place === place.id && now.since === walking.since && !this.takeNow(did, thing.id, place.id)) {
                    this.b.deps.tell?.(did, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.missed', { thing: the(thing) }));
                }
            });
            return r('carry.going', { thing: the(thing) });
        }
        this.takeNow(did, thing.id, place.id);
        return r('carry.taken', { thing: the(thing) });
    }

    //  Those sitting on |id|, or on what goes along with it
    private sittersOnAll(id: string): { did: string; index: number }[] {
        return [id, ...this.b.wholes.withIt(id).map(r => r.raw.id)].flatMap(x => this.b.deps.world.sittersOn(x));
    }

    //  |did| picks up |id| in |placeId|, if it's still free and they hold
    //  nothing; the room told
    private takeNow(did: string, id: string, placeId: string): boolean {
        const l = this.b.wholes.rowOf(id);
        const s = this.b.deps.world.where.get(did);
        const raw = this.b.store.byId(id);
        const now = this.b.wholes.nowOf(id);
        if (!s || !raw || !now || (l && l.held) || (l && legAt(l, this.b.now())) || this.b.loose.heldBy(did) || this.sittersOnAll(id).some(x => x.did !== did)) {
            return false;
        }
        //  one sitting on what they pick up gets up first
        this.b.deps.world.stand(did);
        const at = now.i.data.at as Point;
        if (now.place !== placeId) {
            return false;
        }
        const attrs = this.b.loose.get(id)?.play?.attrs;
        this.b.loose.set({ id, place: placeId, at, facing: Number(now.i.data.facing ?? 0), held: did, since: this.b.now(), ...(attrs ? { play: { attrs } } : {}) });
        this.b.throwing.prepare(placeId);
        this.event({ thing: id, event: 'taken', by: did, place: placeId, at });
        const thing = this.b.kits.resolve(raw);
        this.b.tellRoom(did, placeId, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.room.taken', { who: this.b.nameOf(did), thing: withArticle(title(thing), 'the') }));
        this.b.deps.changed?.();
        return true;
    }

    //  sit (H43 step c): on a thing's seat, |input|'s or the one typed
    //  after its name (from 1), or else the nearest free one; walking over
    //  first when it's out of reach
    //  A player's power and station, as play set them
    playerOf(id: string): Pick<BuiltEntity, 'player' | 'on' | 'tuned' | 'playingSince'> {
        const t = this.tunes.get(id);
        return {
            player: 'radio',
            on: !!t?.on,
            ...(t?.tuned ? { tuned: t.tuned } : {}),
            ...(t?.on && t.since ? { playingSince: new Date(t.since).toISOString() } : {}),
        };
    }

    //  A player's power and station (resource_node.md §1.2): /tune radio
    //  on, off, next or previous (back); anyone in the room. Stepping turns
    //  it on; the whole room hears the one station
    private tuneEdit(input: Input, text: string | undefined, place: Place, here: Instance[], pick: (text: string | undefined, list: Instance[]) => Instance | null, t: T): EditReply {
        const r = replier(t);
        let named = text;
        let on: boolean | undefined = 'line' in input ? undefined : input.op.on;
        let step: number | undefined = 'line' in input ? undefined : input.op.step;
        if ('line' in input && text) {
            const m = /^(.*\S)\s+(on|off|next|previous|back)$/i.exec(text.trim());
            if (m) {
                named = m[1];
                const w = m[2]!.toLowerCase();
                if ('on' === w || 'off' === w) {
                    on = 'on' === w;
                } else {
                    step = 'next' === w ? 1 : -1;
                }
            }
        }
        const thing = pick(named, here);
        if (!thing) {
            return named ? r('build.thing.unknown', { name: unquote(named) }) : r('tune.usage');
        }
        const the = withArticle(title(thing), 'the');
        if ('radio' !== thing.data.player) {
            return r('tune.notPlayer', { thing: cap(the) });
        }
        const stations = this.b.deps.stations?.(place.id) ?? [];
        const was = this.tunes.get(thing.id) ?? { on: false };
        const now = { ...was };
        if (undefined === on && undefined === step) {
            on = !now.on;
        }
        if (undefined !== step) {
            now.tuned = stepStation(stations.map(s => s.id), now.tuned, step < 0 ? -1 : 1);
            now.on = true;
        }
        if (undefined !== on) {
            now.on = on;
        }
        if (now.on && !stations.some(s => s.id === now.tuned)) {
            now.tuned = stations[0]?.id;
        }
        //  no more playing in a room than its owners allow (two unless it says)
        if (now.on && !was.on) {
            const max = place.players ?? DefaultPlayers;
            const playing = this.b.thingsNowIn(place.id).filter(i => i.id !== thing.id && 'radio' === i.data.player && this.tunes.get(i.id)?.on).length;
            if (playing >= max) {
                return r('tune.full', { max });
            }
        }
        //  a station begun again when it's switched on or changed
        if (now.on && (!was.on || now.tuned !== was.tuned)) {
            now.since = this.b.now();
        }
        this.tunes.set(thing.id, now);
        this.b.deps.changed?.();
        if (!now.on) {
            return r('tune.off', { thing: cap(the) });
        }
        const station = stations.find(s => s.id === now.tuned);
        return station ? r('tune.on', { thing: cap(the), station: station.name, node: station.id.split('/')[0]! }) : r('tune.none', { thing: cap(the) });
    }

    private sitEdit(did: string, input: Input, text: string | undefined, place: Place, here: Instance[], pick: (text: string | undefined, list: Instance[]) => Instance | null, t: T): EditReply {
        const r = replier(t);
        const world = this.b.deps.world;
        const the = (i: Instance) => withArticle(title(i), 'the');
        //  typed: "sofa 2", the second seat
        let wanted: number | undefined = 'line' in input ? undefined : input.op.seat;
        let named = text;
        if ('line' in input && text) {
            const m = /^(.*\S)\s+(\d{1,2})$/.exec(text.trim());
            if (m) {
                named = m[1];
                wanted = Number(m[2]) - 1;
            }
        }
        const thing = pick(named, here);
        if (!thing) {
            //  a piece of the room's furniture (a board's room's), by name
            const piece = this.furnitureNamed(named, place);
            if (piece) {
                return this.sitOnFurniture(did, piece, wanted, place, t);
            }
            return named ? r('build.thing.unknown', { name: unquote(named) }) : r('sit.usage');
        }
        const seats = (thing.data.seats as Anchor[] | undefined) ?? [];
        if (!seats.length) {
            return r('sit.noSeat', { thing: cap(the(thing)) });
        }
        const l = this.b.wholes.rowOf(thing.id);
        if (l?.held || (l && legAt(l, this.b.now()))) {
            return r('sit.moving', { thing: cap(the(thing)) });
        }
        const taken = new Map(world.sittersOn(thing.id).filter(x => x.did !== did).map(x => [x.index, x.did] as [number, string]));
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        let index: number;
        if (undefined !== wanted) {
            if (!Number.isInteger(wanted) || wanted < 0 || wanted >= seats.length) {
                return r('sit.noSuchSeat', { thing: the(thing), count: seats.length });
            }
            if (taken.has(wanted)) {
                return r('sit.taken', { who: this.b.nameOf(taken.get(wanted)!) });
            }
            index = wanted;
        } else {
            //  the nearest free one
            let best = -1;
            let far = Infinity;
            seats.forEach((_, i) => {
                const at = this.seatAt(thing, i)!.at;
                const d = Math.hypot(at.x - me.x, at.z - me.z);
                if (!taken.has(i) && d < far) {
                    far = d;
                    best = i;
                }
            });
            if (best < 0) {
                return r('sit.full', { thing: cap(the(thing)) });
            }
            index = best;
        }
        this.b.last.set(did, thing.id);
        const seat = this.seatAt(thing, index)!;
        if (Math.hypot(me.x - seat.at.x, me.z - seat.at.z) > ReachM) {
            //  too far: walk to it, and sit on arriving
            const why = world.approach(did, `built:${thing.id}`, new Set([`built:${thing.id}`]));
            if (why) {
                return said('carry.cannot.reach', why);
            }
            const walking = world.where.get(did)!;
            const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(Math.max(0, world.arrivesAt(walking) - this.b.now()), () => {
                const now = world.where.get(did);
                //  only if they're where the walk took them: another move meant they changed their mind
                if (now && now.place === place.id && now.since === walking.since && !this.sitNow(did, thing.id, index, place.id)) {
                    this.b.deps.tell?.(did, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'sit.missed', { thing: the(thing) }));
                }
            });
            return r('sit.going', { thing: the(thing) });
        }
        return this.sitNow(did, thing.id, index, place.id) ? r('sit.sat', { thing: the(thing) }) : r('sit.missed', { thing: the(thing) });
    }

    //  The piece of |place|'s furniture |text| names ("furniture:sofa" as a
    //  view sends it, or its name, or the start of it); null if none
    private furnitureNamed(text: string | undefined, place: Place): Furniture | null {
        const pieces = place.furniture ?? [];
        const raw = String(text ?? '').trim();
        const want = plainName(unquote(furnitureOfSeat(raw) ?? raw));
        if (!want || !pieces.length) {
            return null;
        }
        return pieces.find(f => f.name === want) ?? pieces.find(f => f.name.startsWith(want)) ?? null;
    }

    //  |did| sits on |piece|'s seat |wanted| (the nearest free one, left
    //  out): walking over first when it's out of reach; the room told
    private sitOnFurniture(did: string, piece: Furniture, wanted: number | undefined, place: Place, t: T): EditReply {
        const r = replier(t);
        const world = this.b.deps.world;
        const name = withArticle(piece.name, 'the');
        const seats = piece.seats ?? [];
        if (!seats.length) {
            return r('sit.noSeat', { thing: cap(name) });
        }
        const id = `furniture:${piece.name}`;
        const taken = new Map(world.sittersOn(id).filter(x => x.did !== did).map(x => [x.index, x.did] as [number, string]));
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        let index: number;
        if (undefined !== wanted) {
            if (!Number.isInteger(wanted) || wanted < 0 || wanted >= seats.length) {
                return r('sit.noSuchSeat', { thing: name, count: seats.length });
            }
            if (taken.has(wanted)) {
                return r('sit.taken', { who: this.b.nameOf(taken.get(wanted)!) });
            }
            index = wanted;
        } else {
            let best = -1;
            let far = Infinity;
            seats.forEach((_, i) => {
                const at = furnitureSeatAt(piece, i)!.at;
                const d = Math.hypot(at.x - me.x, at.z - me.z);
                if (!taken.has(i) && d < far) {
                    far = d;
                    best = i;
                }
            });
            if (best < 0) {
                return r('sit.full', { thing: cap(name) });
            }
            index = best;
        }
        const seat = furnitureSeatAt(piece, index)!;
        const sitNow = (): boolean => {
            if (world.sittersOn(id).some(x => x.index === index && x.did !== did) || world.sit(did, { thing: id, index, ...(seat.turning ? { turning: seat.turning } : {}) }, seat.at, seat.facing)) {
                return false;
            }
            this.b.tellRoom(did, place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'sit.room.sat', { who: this.b.nameOf(did), thing: name }));
            this.b.deps.changed?.();
            return true;
        };
        if (Math.hypot(me.x - seat.at.x, me.z - seat.at.z) > ReachM) {
            //  too far: to a step in front of it, and sitting on arriving
            const f = (seat.facing * Math.PI) / 180;
            const why = world.walk(did, seat.at.x + Math.sin(f) * 0.45, seat.at.z - Math.cos(f) * 0.45);
            if (why) {
                return r('carry.cannot.reach', { why });
            }
            const walking = world.where.get(did)!;
            const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
            later(Math.max(0, world.arrivesAt(walking) - this.b.now()), () => {
                const now = world.where.get(did);
                if (now && now.place === place.id && now.since === walking.since && !sitNow()) {
                    this.b.deps.tell?.(did, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'sit.missed', { thing: name }));
                }
            });
            return r('sit.going', { thing: name });
        }
        return sitNow() ? r('sit.sat', { thing: name }) : r('sit.missed', { thing: name });
    }

    //  |did| sits on |id|'s seat |index| in |placeId|, if it's still free
    //  and still there; the room told
    private sitNow(did: string, id: string, index: number, placeId: string): boolean {
        const world = this.b.deps.world;
        const now = this.b.wholes.nowOf(id);
        const l = this.b.wholes.rowOf(id);
        if (!now || now.place !== placeId || l?.held || (l && legAt(l, this.b.now()))) {
            return false;
        }
        if (world.sittersOn(id).some(x => x.index === index && x.did !== did)) {
            return false;
        }
        const thing = this.b.kits.resolve(now.i);
        const seat = this.seatAt(thing, index);
        if (!seat || world.sit(did, { thing: id, index, ...(seat.turning ? { turning: seat.turning } : {}) }, seat.at, seat.facing)) {
            return false;
        }
        this.b.tellRoom(did, placeId, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'sit.room.sat', { who: this.b.nameOf(did), thing: withArticle(title(thing), 'the') }));
        this.b.deps.changed?.();
        return true;
    }

    //  Where the seat |index| of |thing|, as it stands now, is in the place (its anchor, x to
    //  the thing's right, z ahead, turned as the thing faces), and the way
    //  one sitting there faces
    private seatAt(thing: Instance, index: number): { at: Point; facing: number; turning?: Turning } | null {
        const a = ((thing.data.seats as Anchor[] | undefined) ?? [])[index];
        if (!a) {
            return null;
        }
        const base = thing.data.at as Point;
        const facing = Number(thing.data.facing ?? 0);
        //  as the 3D view turns a thing (space_3d.js turnOf): its right is
        //  -x and ahead +z, unturned
        const th = Math.PI - (facing * Math.PI) / 180;
        const vx = -a.at.x;
        const vz = a.at.z;
        return {
            at: point(base.x + vx * Math.cos(th) + vz * Math.sin(th), base.z - vx * Math.sin(th) + vz * Math.cos(th), (base.y ?? 0) + a.at.y),
            facing: (((facing + (a.facing ?? 0)) % 360) + 360) % 360,
            ...(a.turning ? { turning: a.turning } : {}),
        };
    }

    //  Those sitting on a seat that has moved, gone, been picked up or
    //  thrown, or lost the seat, stood up (after each edit; and the sweep)
    checkSeats(): void {
        const world = this.b.deps.world;
        let riding: Map<string, Riding> | null = null;
        for (const [did, s] of [...world.where]) {
            if (!s.seat) {
                continue;
            }
            //  a piece of furniture's seat: still there, where it was
            const pieceName = furnitureOfSeat(s.seat.thing);
            if (null !== pieceName) {
                const piece = this.b.deps.world.place(s.place)?.furniture?.find(f => f.name === pieceName);
                const at = piece && furnitureSeatAt(piece, s.seat.index);
                if (!at || Math.hypot(at.at.x - s.at.x, at.at.z - s.at.z, at.at.y - s.at.y) > 0.05) {
                    world.stand(did);
                }
                continue;
            }
            riding ??= this.b.wholes.riding();
            const now = this.b.wholes.nowOf(s.seat.thing, riding);
            const l = riding.get(s.seat.thing)?.top ?? this.b.loose.get(s.seat.thing);
            const seat = now && !l?.held && !(l && legAt(l, this.b.now())) && now.place === s.place ? this.seatAt(this.b.kits.resolve(now.i), s.seat.index) : null;
            if (!seat || Math.hypot(seat.at.x - s.at.x, seat.at.z - s.at.z, seat.at.y - s.at.y) > 0.05) {
                world.stand(did);
            }
        }
    }

    //  What one holds, put down at |spot|: on the table there, if there is
    //  one; walking over first when it's out of reach (farther with a grabber)
    private async dropAt(did: string, spot: { x: number; y?: number; z: number }, place: Place, t: T): Promise<EditReply> {
        const r = replier(t);
        const { world } = this.b.deps;
        const held = this.b.loose.grabbedBy(did) ?? this.b.loose.heldBy(did);
        const raw = held && this.b.store.byId(held.id);
        if (!held || !raw) {
            return r('carry.nothing');
        }
        const thing = this.b.kits.resolve(raw);
        const the = withArticle(title(thing), 'the');
        const put = async (): Promise<boolean> => {
            const s = world.where.get(did);
            const now = () => this.b.loose.get(held.id);
            const mine = () => now()?.held === did && now()!.place === place.id && world.where.get(did)?.place === place.id;
            if (!s || !mine()) {
                return false;
            }
            const done = await this.b.throwing.stand({ ...now()!, facing: s.facing ?? held.facing }, spot, (world.whereNow(s).y ?? 0) + ReachUp, mine);
            if (done) {
                this.event({ thing: held.id, event: 'dropped', by: did, place: place.id, at: now()?.at ?? held.at });
                this.b.tellRoom(did, place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.room.dropped', { who: this.b.nameOf(did), thing: the }));
                this.b.deps.changed?.();
            }
            return done;
        };
        const me = world.whereNow(world.where.get(did)!);
        const far = Math.hypot(me.x - spot.x, me.z - spot.z);
        if (far <= (held.play?.attrs?.grabbed ? ToolReach : TouchReach)) {
            return (await put()) ? r('carry.dropped', { thing: the }) : r('carry.noRoom', { thing: the });
        }
        const why = world.walk(did, spot.x + (me.x - spot.x) / far, spot.z + (me.z - spot.z) / far);
        if (why) {
            return said('carry.cannot.reach', why);
        }
        const walking = world.where.get(did)!;
        const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
        later(Math.max(0, world.arrivesAt(walking) - this.b.now()), () => {
            const now = world.where.get(did);
            //  only if they're where the walk took them, and near enough
            if (!now || now.place !== place.id || now.since !== walking.since) {
                return;
            }
            const missed = () => this.b.deps.tell?.(did, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.noRoom', { thing: the }));
            if (Math.hypot(now.at.x - spot.x, now.at.z - spot.z) > TouchReach) {
                missed();
                return;
            }
            void put().then(done => done || missed(), e => this.b.deps.log?.(`building: putting down ${held.id}: ${(e as Error).message}`));
        });
        return r('carry.dropping', { thing: the });
    }

    //  |spot|, no farther from |did| than one reaches, nor out of their place
    private withinReach(did: string, spot: { x: number; y?: number; z: number }): Point & { y: number } {
        const { world } = this.b.deps;
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        const { box } = world.physicsIn(s.place);
        const k = Math.min(1, ToolReach / (Math.hypot(spot.x - me.x, spot.z - me.z) || 1));
        const p = outlineOf({ x: box.hx * 2, z: box.hz * 2, ...(box.shape ? { shape: box.shape } : {}) }).inside({ x: me.x + (spot.x - me.x) * k, z: me.z + (spot.z - me.z) * k });
        const cm = (n: number) => Math.round(n * 100) / 100 + 0;
        return { x: cm(p.x), y: cm(Math.min(box.height, Math.max(0, spot.y ?? 0))), z: cm(p.z) };
    }

    //  Where |did| carries |thing| (its id in the live model), if they hold
    //  it out, to be passed on to those there (live.ts, space.hold); true
    //  where it's in front of them again (no |at|), turned as they left it
    //  (|facing|); null if they don't hold it
    carriedAt(did: string, thing: string, at: { x: number; y?: number; z: number } | null, facing?: number): Point | true | null {
        const held = this.b.loose.grabbedBy(did);
        if (!held || `built:${held.id}` !== thing || this.b.deps.world.where.get(did)?.place !== held.place) {
            return null;
        }
        if (at) {
            return this.withinReach(did, at);
        }
        if (undefined !== facing && norm(facing) !== held.facing) {
            this.b.loose.set({ ...held, facing: norm(facing) });
            this.b.deps.changed?.();
        }
        return true;
    }

    //  What one holds out, let go at |spot| in the air: it falls from there,
    //  or stands on what it's on. As far off as one reaches at most; back
    //  where it was taken from when there's no room for it
    private async letGo(did: string, spot: { x: number; y?: number; z: number }, facing: number | undefined, place: Place, t: T): Promise<EditReply> {
        const r = replier(t);
        const { world } = this.b.deps;
        const held = this.b.loose.grabbedBy(did);
        const raw = held && this.b.store.byId(held.id);
        if (!held || !raw || held.place !== place.id) {
            return r('carry.nothing');
        }
        const the = withArticle(title(this.b.kits.resolve(raw)), 'the');
        const me = world.whereNow(world.where.get(did)!);
        const at = this.withinReach(did, spot);
        const mine = () => {
            const now = this.b.loose.get(held.id);
            return now?.held === did && !!now.play?.attrs?.grabbed && now.place === place.id;
        };
        const done = await this.b.throwing.stand({ ...held, facing: norm(facing ?? held.facing) }, at, world.physicsIn(place.id).box.height, mine, me);
        if (!done) {
            if (!mine()) {
                return r('carry.nothing');
            }
            const { grabbed: _, ...attrs } = held.play?.attrs ?? {};
            this.b.loose.set({ ...held, held: null, since: this.b.now(), play: { attrs } });
        }
        this.event({ thing: held.id, event: 'dropped', by: did, place: place.id, at: this.b.loose.get(held.id)?.at ?? held.at });
        this.b.tellRoom(did, place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.room.dropped', { who: this.b.nameOf(did), thing: the }));
        this.b.deps.changed?.();
        return r(done ? 'carry.let' : 'carry.let.noRoom', { thing: the });
    }

    //  What |held| is, put down at its holder's feet (or where it was, if
    //  they've gone): on the floor, facing as they do
    private putDown(did: string, held: Loose): void {
        const s = this.b.deps.world.where.get(did);
        const p = s && s.place === held.place ? this.b.deps.world.whereNow(s) : held.at;
        this.b.loose.set({ ...held, at: point(p.x, p.z, this.b.throwing.floorOf(held.id)), facing: s?.facing ?? held.facing, held: null, since: this.b.now() });
        this.event({ thing: held.id, event: 'dropped', by: did, place: held.place, at: point(p.x, p.z, 0) });
        this.b.deps.changed?.();
    }

    //  Where a grabber holds a thing out (10d): in front of its holder, the
    //  way they face
    private grabAt(did: string): Point | null {
        const s = this.b.deps.world.where.get(did);
        if (!s) {
            return null;
        }
        const p = this.b.deps.world.whereNow(s);
        const f = ((s.facing ?? 0) * Math.PI) / 180;
        const box = this.b.deps.world.physicsIn(s.place).box;
        const q = outlineOf({ x: box.hx * 2, z: box.hz * 2, ...(box.shape ? { shape: box.shape } : {}) }).inside({ x: p.x + Math.sin(f) * GrabAhead, z: p.z - Math.cos(f) * GrabAhead });
        return point(q.x, q.z, p.y ?? 0);
    }

    //  Whether |did| may change |what| (colour, size) of thing |i| in play
    //  (10d): as it says, none by default; its place's builders for own
    private mayChange(did: string, i: Instance, what: 'colour' | 'size'): boolean {
        const by = ((i.data.changes ?? {}) as Record<string, CarryBy>)[what] ?? 'none';
        const home = this.b.store.byId(i.id)?.place ?? i.place;
        return 'any' === by || ('own' === by && this.b.deps.rights.mayBuild({ did }, home));
    }

    //  Why not: to one of its builders, how it might be
    private mayNotPaint(did: string, i: Instance, t: T): EditReply {
        const builds = this.b.deps.rights.mayBuild({ did }, this.b.store.byId(i.id)?.place ?? i.place);
        return replier(t)(builds ? 'tool.mayNot.colour.builder' : 'tool.mayNot.colour', { thing: cap(withArticle(title(i), 'the')) });
    }

    //  Whether one more texture may be painted on in |placeId|: one that's on
    //  something there already may always
    private mayLay(placeId: string, laid: PaintTexture): boolean {
        const on = new Set<string>([textureKey(laid)]);
        for (const i of this.b.thingsNowIn(placeId)) {
            const paint = this.b.loose.get(i.id)?.play?.attrs?.paint as Paint | undefined;
            for (const { texture } of Object.values(paint?.on ?? {})) {
                if (texture) {
                    on.add(textureKey(texture));
                }
            }
        }
        return on.size <= MaxTextures;
    }

    //  Play changed |what| of |i| (its row made where there's none: it's at
    //  home, changed); events and the room told
    //  (|told|: what's said to have changed, where that isn't |change|)
    private imposeOn(did: string, i: Instance, change: Record<string, unknown>, told = change): void {
        const l = this.b.loose.get(i.id);
        const raw = this.b.store.byId(i.id)!;
        const base: Loose = l ?? { id: i.id, place: raw.place, at: raw.data.at as Point, facing: Number(raw.data.facing ?? 0), held: null, since: this.b.now() };
        const attrs = { ...(base.play?.attrs ?? {}), ...change };
        for (const k of Object.keys(attrs)) {
            if (undefined === attrs[k]) {
                delete attrs[k];
            }
        }
        this.b.loose.set({ ...base, play: { ...(base.play ?? {}), attrs } });
        const now = this.b.wholes.nowOf(i.id)!;
        for (const [what, to] of Object.entries(told)) {
            this.event({ thing: i.id, event: 'changed', by: did, place: now.place, at: now.i.data.at as Point, what, to });
        }
        this.b.deps.changed?.();
    }

    //  Using the tool one holds on a thing (10d, §10.9): a paint gun
    //  paints it, an inflator grows or shrinks it, a grabber takes hold of
    //  it from afar. Within reach, as the thing allows, within the hub's
    //  limits; the room told
    private useTool(
        did: string,
        input: Input,
        rest: string,
        place: Place,
        here: Instance[],
        pick: (text: string | undefined, list: Instance[]) => Instance | null,
        t: T
    ): EditReply {
        const r = replier(t);
        const held = this.b.loose.heldBy(did);
        const toolRaw = held ? this.b.store.byId(held.id) : null;
        const tool = toolRaw ? (this.b.kits.resolve(toolRaw).data.tool as Tool | undefined) : undefined;
        if (!tool || !Tools.includes(tool)) {
            return r('tool.none');
        }
        //  the tracer shows connections in the views, not in the world
        if ('trace' === tool) {
            return r('tool.trace');
        }
        //  as sent, or as typed: /paint THING COLOUR, /inflate THING,
        //  /deflate THING, /grab THING (read before this into |rest|)
        let op: EditOp;
        if ('line' in input) {
            op = { op: 'use' };
            let words = rest.trim();
            if ('paint' === tool) {
                const m = /^(.*?)\s+(\S+)$/.exec(words);
                //  "with wood 2": a texture, where there's one of the name
                const w = /^(.+?)\s+with\s+(.+?)(?:\s+(\d{1,4}))?$/i.exec(words);
                const laid = w && this.b.kits.pictures(did).find(l => l.name === w[2]!.toLowerCase());
                if (w && laid) {
                    op.texture = { name: laid.name, ...(w[3] ? { n: Number(w[3]) } : {}) };
                    words = w[1]!;
                } else if (m && 'off' === m[2]!.toLowerCase()) {
                    op.remove = true;
                    words = m[1]!;
                } else if (m && colourOf(m[2]!)) {
                    op.colour = m[2]!;
                    words = m[1]!;
                }
            }
            if (/^deflate\b/i.test(words)) {
                op.grow = false;
                words = words.replace(/^deflate\s*/i, '');
            }
            op.thing = words;
            //  a colour alone (and no thing of that name): put in the gun
            if ('paint' === tool && !op.colour && colourOf(words) && !pick(words, here.filter(i => i.id !== held!.id))) {
                op = { op: 'use', colour: words };
            }
        } else {
            op = input.op;
        }
        //  the colour in the gun, which all there see, till it's sent home
        const load = (c: string) => {
            const now = this.b.loose.get(toolRaw!.id)?.play?.attrs?.colour ?? this.b.kits.resolve(toolRaw!).data.colour;
            if (c !== now) {
                this.imposeOn(did, toolRaw!, { colour: c });
            }
        };
        if ('paint' === tool && !op.thing && op.colour) {
            const c = colourOf(op.colour);
            if (!c) {
                return r('tool.colour.unknown', { colour: op.colour, colours: Object.keys(Colours).join(', ') });
            }
            load(c);
            //  (one with no name by its code, not the nearest's)
            const name = colourName(c);
            return r('tool.loaded', { tool: cap(withArticle(title(this.b.kits.resolve(toolRaw!)), 'the')), colour: Colours[name] === c ? name : c });
        }
        if (op.how && !['paint', 'plain'].includes(op.how)) {
            return r('tool.usage.paint');
        }
        const target = pick(op.thing, here.filter(i => i.id !== held!.id));
        if (!target) {
            return op.thing ? r('build.thing.unknown', { name: unquote(op.thing) }) : r(`tool.usage.${tool}`);
        }
        const s = this.b.deps.world.where.get(did)!;
        const me = this.b.deps.world.whereNow(s);
        const at = target.data.at as Point;
        if (Math.hypot(me.x - at.x, me.z - at.z) > ToolReach) {
            return r('tool.far', { thing: withArticle(title(target), 'the'), reach: ToolReach });
        }
        const l = this.b.loose.get(target.id);
        const row = this.b.wholes.rowOf(target.id);
        if (row && legAt(row, this.b.now())) {
            return r('carry.inAir', { thing: cap(withArticle(title(target), 'the')) });
        }
        const theT = withArticle(title(target), 'the');
        const tell = (key: string, args: Record<string, string | number>) =>
            this.b.tellRoom(did, place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), key, { who: this.b.nameOf(did), thing: theT, ...args }));
        if ('paint' === tool && op.remove) {
            if (!this.mayChange(did, target, 'colour')) {
                return this.mayNotPaint(did, target, t);
            }
            const on = l?.play?.attrs;
            if (undefined === on?.colour && undefined === on?.paint) {
                return r('tool.unpainted', { thing: cap(theT) });
            }
            this.imposeOn(did, target, { colour: undefined, paint: undefined }, { paint: null });
            tell('tool.room.cleaned', {});
            return r('tool.cleaned', { thing: cap(theT) });
        }
        if ('paint' === tool) {
            const asked = op.texture;
            const taken = asked?.of ? (this.b.deps.takenTexture?.(asked.of, asked.m!, asked.patch, did) ?? null) : null;
            const laid = taken ? { colour: taken.colour, words: t('tool.texture.of', { name: taken.from }) } : asked?.name ? (this.b.deps.library?.(asked.name, asked.n, 'picture', did) ?? null) : null;
            if (asked?.of && !laid) {
                return r('tool.texture.gone');
            }
            if (op.texture && !laid) {
                const list = this.b.kits.pictures(did).map(l => l.name).join(', ');
                return list ? r('tool.texture.unknown', { name: `${op.texture.name}${op.texture.n ? ` ${op.texture.n}` : ''}`, list }) : r('tool.texture.none');
            }
            //  a texture in its own colours: known elsewhere by all of them together
            const c = laid && !op.colour ? (laid.colour ?? PlainTexture) : colourOf(op.colour ?? String(this.b.loose.get(toolRaw!.id)?.play?.attrs?.colour ?? this.b.kits.resolve(toolRaw!).data.colour ?? ''));
            if (!c) {
                return r('tool.colour.unknown', { colour: op.colour ?? '', colours: Object.keys(Colours).join(', ') });
            }
            if (!this.mayChange(did, target, 'colour')) {
                return this.mayNotPaint(did, target, t);
            }
            const which: PaintTexture | null = taken ? { of: asked!.of!, m: asked!.m!, ...(asked!.patch ? { patch: asked!.patch } : {}), ...(asked!.size ? { size: asked!.size } : {}) } : laid && 'name' in laid ? { name: laid.name, n: laid.n } : null;
            if (which && !this.mayLay(place.id, which)) {
                return r('tool.texture.many', { max: MaxTextures });
            }
            //  what's drawn as a model: the material clicked, or all of it
            const model = this.b.parts.modelOf(target);
            const texture = which && { ...which, ...(asked!.scale ? { scale: asked!.scale } : {}) };
            const coat: Coat = { colour: c, how: texture || 'plain' === op.how ? 'plain' : 'paint', ...op.finish, ...(texture ? { texture, ...(op.colour ? { tint: true as const } : {}) } : {}) };
            const part = model && model.materials.length > 1 ? model.materials.find(m => m.m === op.material) : undefined;
            if (part) {
                const was = l?.play?.attrs?.paint as Paint | undefined;
                this.imposeOn(did, target, { paint: { of: model!.sha256, on: { ...(was?.of === model!.sha256 ? was.on : {}), [part.m]: coat } } }, { colour: c });
            } else {
                this.imposeOn(did, target, { colour: c, paint: model || op.finish || texture ? { of: model?.sha256 ?? '', on: { all: coat } } : undefined }, { colour: c });
            }
            if (!laid || op.colour) {
                load(c);
            }
            if (laid) {
                tell(part ? 'tool.room.covered.part' : 'tool.room.covered', { texture: laid.words });
                return r(part ? 'tool.covered.part' : 'tool.covered', { thing: part ? theT : cap(theT), texture: laid.words });
            }
            tell(part ? 'tool.room.painted.part' : 'tool.room.painted', { colour: colourName(c) });
            return r(part ? 'tool.painted.part' : 'tool.painted', { thing: part ? theT : cap(theT), colour: colourName(c) });
        }
        if ('inflate' === tool) {
            if (!this.mayChange(did, target, 'size')) {
                return r('tool.mayNot.size', { thing: cap(theT) });
            }
            const grow = false !== op.grow;
            const was = Number(l?.play?.attrs?.scale ?? 1);
            const box = (target.data.size as { x: number; y: number; z: number } | undefined) ?? KindSizes[String(target.data.kind)] ?? KindSizes.decoration!;
            const top = place.height ?? DefaultHeight;
            //  never past the hub's limits, nor bigger than the room
            const most = Math.min(MaxScale, Math.max(place.size.x, place.size.z) / Math.max(box.x, box.z), top / box.y);
            const scale = Math.round(Math.min(most, Math.max(MinScale, was * (grow ? InflateStep : 1 / InflateStep))) * 100) / 100;
            if (Math.abs(scale - was) < 0.005) {
                return r(grow ? 'tool.biggest' : 'tool.smallest', { thing: cap(theT) });
            }
            this.imposeOn(did, target, { scale: 1 === scale ? undefined : scale });
            tell(grow ? 'tool.room.grown' : 'tool.room.shrunk', {});
            return r(grow ? 'tool.grown' : 'tool.shrunk', { thing: cap(theT), scale: Math.round(scale * 100) });
        }
        const whole = this.b.wholes.picked(target.id);
        return this.holdOut(did, here.find(i => i.id === whole) ?? target, place, t, true);
    }

    //  |target| held out in front of one, with a grabber (|tool|) or by the
    //  hand alone, the pointer carrying it (the owner's, 2026-12-28): what
    //  may be carried, within reach, free, one at a time
    private holdOut(did: string, target: Instance, place: Place, t: T, tool = false): EditReply {
        const r = replier(t);
        const { world } = this.b.deps;
        const theT = withArticle(title(target), 'the');
        const raw = this.b.store.byId(target.id)!;
        const l = this.b.wholes.rowOf(target.id);
        const at = target.data.at as Point;
        if (!this.mayCarry(did, target.data.carry as Carry | undefined, raw.place)) {
            return r('carry.cannot', { thing: cap(theT) });
        }
        const out = this.b.loose.grabbedBy(did);
        if (out && !tool && out.id === target.id) {
            return r('carry.out', { thing: theT });
        }
        if (out) {
            return r(tool ? 'tool.grabbing' : 'carry.outAlready');
        }
        //  (what's in one's own hand may be taken out of it)
        if (l?.held && (tool || l.held !== did)) {
            return r('carry.held', { thing: cap(theT), who: this.b.nameOf(l.held) });
        }
        if (l && legAt(l, this.b.now())) {
            return r('carry.inAir', { thing: cap(theT) });
        }
        const me = world.whereNow(world.where.get(did)!);
        if (Math.hypot(me.x - at.x, me.z - at.z) > ToolReach) {
            return r('carry.far', { thing: cap(theT), reach: ToolReach });
        }
        const sitters = this.sittersOnAll(target.id);
        const sitter = sitters.find(x => x.did !== did);
        if (sitter) {
            return r('carry.sat', { thing: cap(theT), who: this.b.nameOf(sitter.did) });
        }
        if (sitters.length) {
            world.stand(did);
        }
        const attrs = { ...(this.b.loose.get(target.id)?.play?.attrs ?? {}), grabbed: true };
        this.b.loose.set({ id: target.id, place: place.id, at, facing: Number(target.data.facing ?? 0), held: did, since: this.b.now(), play: { attrs } });
        this.b.throwing.prepare(place.id);
        this.event({ thing: target.id, event: 'taken', by: did, place: place.id, at });
        this.b.last.set(did, target.id);
        this.b.tellRoom(did, place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), tool ? 'tool.room.grabbed' : 'carry.room.taken', { who: this.b.nameOf(did), thing: theT }));
        this.b.deps.changed?.();
        return r(tool ? 'tool.grabbed' : 'carry.out', { thing: theT });
    }

    //  Throwing what one holds (10b, §10.2): toward a spot (the map: it
    //  lands there, or as near as it can), or a way, up so far and so hard
    //  (3D, text). The view says what it means; the hub works out the
    //  flight, from the thing's physics and the place's, through the gates
    //  it may pass and off the others as off a wall, capped and limited
    private throwHeld(did: string, input: Input, rest: string, place: Place, t: T): EditReply {
        const r = replier(t);
        const world = this.b.deps.world;
        //  a grabber launches what it holds out (10d), harder, from in front
        const grabbed = this.b.loose.grabbedBy(did);
        const held = grabbed ?? this.b.loose.heldBy(did);
        const raw = held ? this.b.store.byId(held.id) : null;
        if (!held || !raw) {
            return r('carry.nothing.throw');
        }
        const thing = this.b.kits.resolve(raw);
        const the = withArticle(title(thing), 'the');
        //  what's asked: as sent, or read from what's typed
        let op: EditOp;
        if ('line' in input) {
            const words = rest.toLowerCase().replace(/^(it|the \S+|\S+)\s+(?=(north|south|east|west|up|at|to|toward|towards|far|hard|gently|softly|short|$))/, '');
            const toward = /\b(?:at|to|toward|towards)\s+(.+?)(?:\s+(far|hard|gently|softly|short))?$/.exec(words);
            const strength = /\b(far|hard)\b/.test(words) ? 1 : /\b(gently|softly|short)\b/.test(words) ? 0.35 : 0.6;
            op = { op: 'throw', strength };
            if (toward) {
                const f = findFeature(this.b.featuresIn(place), toward[1]!);
                if (!f) {
                    return r('build.feature.unknown', { name: unquote(toward[1]!) });
                }
                op.at = { x: f.at.x, z: f.at.z };
            } else {
                const way = /\b(north|northeast|east|southeast|south|southwest|west|northwest)\b/.exec(words);
                if (way) {
                    op.facing = facingFrom(way[1]!) ?? 0;
                }
                if (/\bup\b/.test(words)) {
                    op.pitch = 70;
                }
            }
        } else {
            op = input.op;
        }
        //  so many a minute
        if (!this.throws.allow(did)) {
            return r('carry.throw.limit');
        }
        const s = world.where.get(did)!;
        const me = world.whereNow(s);
        const { physics: roomPhysics, box } = world.physicsIn(place.id);
        //  its own physics over the place's
        const own: Partial<Physics> = {
            ...('number' === typeof thing.data.bounce ? { bounce: 1 - (thing.data.bounce as number) } : {}),
            ...('number' === typeof thing.data.drag ? { damping: thing.data.drag as number } : {}),
        };
        const physics = { ...roomPhysics, ...own };
        //  (held out by the hand alone, no harder)
        const hand = this.b.loose.heldBy(did);
        const inHand = hand && this.b.store.byId(hand.id);
        const boost = grabbed && inHand && 'grab' === this.b.kits.resolve(inHand).data.tool ? GrabBoost : 1;
        const top = Math.min(ThrowMaxSpeed, throwSpeed('number' === typeof thing.data.weight ? (thing.data.weight as number) : Weight) * boost);
        const ahead = grabbed ? this.grabAt(did) : null;
        //  let go of in a swing: from where it was, as it was moving
        const swing = op.out && op.at ? op.swing : undefined;
        const from = swing ? this.withinReach(did, op.at!) : ahead ? point(ahead.x, ahead.z, (me.y ?? 0) + HandHeight) : point(me.x, me.z, (me.y ?? 0) + HandHeight);
        let v: { x: number; y: number; z: number };
        let facing = s.facing ?? held.facing;
        const lift = Number(thing.data.lift ?? 0);
        const drift = Number(thing.data.drift ?? 0);
        const shaped = (lift || drift) && 'gravity' === physics.mode;
        const passes = (a: string, b: string) => !this.mayGo(thing, raw.place, a, b);
        //  among what's there, tumbling (throwing.ts), where it can be
        const scale = Number(held.play?.attrs?.scale ?? 1);
        const engine = shaped ? undefined : this.b.deps.throws?.engine;
        const body = engine && this.b.throwing.whole(thing, scale);
        const leaving = (facing: number) => ({
            place: place.id,
            //  held by its foot, a tall thing's middle a little above the hand
            from: { x: from.x, y: from.y! + (swing ? upOf(body!) : Math.min(0.3, upOf(body!))), z: from.z },
            facing,
            body: body!,
            //  its own bounce; else half what the place would give a ball
            keeps: 'number' === typeof thing.data.bounce ? (thing.data.bounce as number) : (1 - physics.bounce) / 2,
            passes,
            solids: (p: string) => this.b.throwing.solids(p),
        });
        //  over its top, the harder the faster
        const over = (v: { x: number; z: number }, most: number) => {
            const k = Math.min(0.5, most / (Math.hypot(v.x, v.z) || 1));
            return { x: v.z * k, y: 0, z: -v.x * k };
        };
        let thrown: Thrown | null = null;
        if (swing) {
            const u = Math.hypot(swing.x, swing.y ?? 0, swing.z);
            const k = Math.min(1, top / u);
            v = { x: swing.x * k, y: (swing.y ?? 0) * k, z: swing.z * k };
            facing = norm(op.facing ?? held.facing);
            thrown = engine?.throw({ ...leaving(facing), v, spin: over(v, 4) }) ?? null;
        } else if (op.at) {
            //  toward a spot: launched at 45° (level where there's no
            //  gravity), its speed found so it rests there, or as near
            const dx = op.at.x - from.x;
            const dz = op.at.z - from.z;
            const d = Math.hypot(dx, dz);
            const ux = d > 0 ? dx / d : 0;
            const uz = d > 0 ? dz / d : -1;
            facing = norm(facingOf(ux, uz));
            const velocity = (u: number) =>
                'weightless' === physics.mode ? { x: ux * u, y: 0, z: uz * u } : { x: ux * u * Math.SQRT1_2, y: u * Math.SQRT1_2, z: uz * u * Math.SQRT1_2 };
            let lo = 0;
            let hi = top;
            for (let i = 0; i < 30; i++) {
                const mid = (lo + hi) / 2;
                const rest = flight(physics, box, from, velocity(mid)).rest;
                if (Math.hypot(rest.x - from.x, rest.z - from.z) < d) {
                    lo = mid;
                } else {
                    hi = mid;
                }
            }
            v = velocity(hi);
            thrown = engine?.throwAt({ ...leaving(facing), spin: over(v, 1.5) }, op.at, velocity, hi, top) ?? null;
        } else {
            //  a way, up so far, so hard
            const f = ((undefined !== op.facing ? op.facing : facing) * Math.PI) / 180;
            const p = (Math.min(85, Math.max(-60, op.pitch ?? 30)) * Math.PI) / 180;
            const u = Math.min(1, Math.max(0.05, op.strength ?? 0.6)) * top;
            v = { x: Math.sin(f) * Math.cos(p) * u, y: Math.sin(p) * u, z: -Math.cos(f) * Math.cos(p) * u };
            facing = norm(undefined !== op.facing ? op.facing : facing);
            thrown = engine?.throw({ ...leaving(facing), v, spin: over(v, 6) }) ?? null;
        }
        //  through the gates it may pass (§10.3), off the others; or a shaped
        //  flight, lifted and drifting (10e), kept to this place, its gates
        //  as walls
        const legs: Pick<ThingLeg, 'place' | 'at' | 'pieces' | 'startMs' | 'endMs'>[] = thrown
            ? thrown.legs
            : shaped
            ? (() => {
                  const f = drifting(physics, box, from, v, lift, drift, (parseInt(held.id.slice(1), 10) * 7919 + this.b.now()) % 2147483647);
                  return [{ place: place.id, from, at: point(f.rest.x, f.rest.z, f.rest.y), pieces: f.pieces, startMs: 0, endMs: f.restMs, gate: null }];
              })()
            : world.legsOf(place.id, from, v, own, passes);
        const start = this.b.now();
        const played: PlayLeg[] = legs.map(leg => ({ place: leg.place, start: start + leg.startMs, end: start + leg.endMs, at: leg.at, pieces: leg.pieces }));
        const last = played[played.length - 1]!;
        const { grabbed: _, ...attrs } = held.play?.attrs ?? {};
        this.b.loose.set({
            id: held.id,
            place: last.place,
            at: point(last.at.x, last.at.z, thrown ? last.at.y : 0),
            facing: thrown?.facing ?? facing,
            held: null,
            since: last.end,
            play: { legs: played, ...(thrown ? { half: upOf(body!) } : {}), ...(thrown?.lies ? { lies: { ...thrown.lies, scale } } : {}), ...(Object.keys(attrs).length ? { attrs } : {}) },
        });
        this.event({ thing: held.id, event: 'thrown', by: did, place: place.id, at: from });
        //  the model again as each leg begins, and when it lands
        const later = this.b.deps.later ?? ((ms: number, fn: () => void) => void setTimeout(fn, ms).unref?.());
        for (const leg of played.slice(1)) {
            later(Math.max(0, leg.start - this.b.now()), () => this.b.deps.changed?.());
        }
        //  (a little after, as timers may run a hair early)
        later(Math.max(0, last.end - this.b.now()) + 20, () => {
            const now = this.b.loose.get(held.id);
            if (now && !now.held && now.play?.legs?.length && now.play.legs[now.play.legs.length - 1]!.end === last.end) {
                this.event({ thing: held.id, event: 'landed', by: did, place: last.place, at: now.at });
            }
            this.b.deps.changed?.();
        });
        this.b.deps.changed?.();
        //  where it lands, in words: here by a feature, or in another place
        const there = world.place(last.place);
        const landing =
            last.place === place.id
                ? (() => {
                      const w = whereWords(point(last.at.x, last.at.z, 0), facing, this.b.featuresIn(place), held.id);
                      return t('carry.lands', { rel: w.by.relation, feature: w.by.feature });
                  })()
                : t('carry.landsIn', { place: there?.title ?? last.place });
        this.b.tellRoom(did, place.id, null, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), 'carry.room.thrown', { who: this.b.nameOf(did), thing: the }));
        return r('carry.thrown', { thing: the, landing });
    }

    //  Someone moved: what they hold goes with them where it may, and is
    //  left by the door where it may not (§10.3); left where they were if
    //  they leave the world
    carried(m: Move): void {
        for (const held of this.b.loose.allHeldBy(m.did)) {
            this.carriedOne(m, held);
        }
    }

    private carriedOne(m: Move, held: Loose): void {
        if (!m.to || !m.from) {
            const p = m.from ? this.b.deps.world.whereNow(m.from) : held.at;
            this.b.loose.set({ ...held, at: point(p.x, p.z, this.b.throwing.floorOf(held.id)), held: null, since: this.b.now() });
            this.b.deps.changed?.();
            return;
        }
        if (m.to.place === held.place) {
            return;
        }
        const raw = this.b.store.byId(held.id);
        if (!raw) {
            this.b.loose.forget(held.id);
            return;
        }
        const thing = this.b.kits.resolve(raw);
        const no = this.mayGo(thing, raw.place, held.place, m.to.place);
        if (no) {
            const { why } = no;
            const p = this.b.deps.world.whereNow(m.from);
            this.b.loose.set({ ...held, place: m.from.place, at: point(p.x, p.z, this.b.throwing.floorOf(held.id)), held: null, since: this.b.now() });
            const from = this.b.deps.world.place(m.from.place)?.title ?? m.from.place;
            const to = this.b.deps.world.place(m.to.place)?.title ?? m.to.place;
            this.b.deps.tell?.(m.did, accept => this.b.deps.strings.t(this.b.deps.strings.choose([], accept), why, { thing: 'carry.stays.thing' === why ? cap(withArticle(title(no.thing), 'the')) : withArticle(title(thing), 'the'), from, to }));
        } else {
            this.b.loose.set({ ...held, place: m.to.place, at: this.b.deps.world.whereNow(m.to) });
        }
        this.b.deps.changed?.();
    }
}
