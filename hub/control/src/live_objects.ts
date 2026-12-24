//  Running live objects (build spec of the live object slice, stage 4): each
//  object the hub takes (board_objects.ts) is updated at its interval, one
//  object at a time. An update is a few steps of its program: a step says
//  what it wants fetched, the hub fetches it through its guarded fetcher
//  (public https only, no redirects, within the per-step size), and runs
//  the next step with the replies, until a step asks for nothing more. The
//  values it sets are checked against its type (object_types.ts) before the
//  live model carries them. An object that misses three updates is stale.
//
//  A program may also ask to be run again, in so many seconds, with no
//  action (build_object_actions.md §6.6): a chessboard's clock running out.
//  The last run that completed says when; the hub keeps it to at least
//  compute.minWake seconds away, at most a week, and the objects of one
//  board to compute.perOwner.wakes such runs a minute, those over it
//  waiting. The scheduler wakes for the next one due, not only every 15
//  seconds.
//
//  An object runs on its timer only while someone is in its room (or has
//  its page open lately), unless its record says keepRunning; a mob always
//  runs (2026-12-20, build_looks_content.md §13). Paused, it isn't stale;
//  someone arriving, it runs at once (due since its time passed). The runs
//  its program asked for still come, an empty room or not: a chess clock
//  runs out with no one watching.
//
//  What each object has (its values, its working state, when it next runs)
//  is kept beside the hub's database, so a restart neither loses the last
//  reading nor looks a place up again.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { keepWhole, readKept } from './kept_files.ts';
import type { BoardObjects, KeptObject, Look, OwnModel } from './board_objects.ts';
import type { FileCredit } from './looks.ts';
import type { HubConfig } from './config.ts';
import type { FetchReply } from './net.ts';
import type { ActionArgs, ActionSpec } from './object_actions.ts';
import { categoryShown, shownAs, specsOf, type KeptType } from './board_types.ts';
import { checkObjectValues, GridTypes, ValueTypes, type Values } from './object_types.ts';
import { allowedHosts, runStep, type Reply, type StepLimits, type StepResult } from './program.ts';
import { mobAskOf, type Mobs, type MobStanding } from './mobs.ts';
import { MobActionNames, MobActions } from './object_actions.ts';
import type { Point } from './space.ts';
import { recordNames } from './nsids.ts';

//  how often the scheduler looks for objects due, at most and at least
const TickMs = 15_000;
const MinTickMs = 1000;
//  the furthest off a program may ask to be run again
const MaxWakeSeconds = 7 * 24 * 3600;
//  the most steps one update may take (ask, reply, ask again, reply)
const MaxSteps = 4;
//  how long an object's page being opened counts as someone watching it
export const ViewedMs = 5 * 60_000;
//  missed updates before an object is stale
const StaleAfter = 3;
//  log lines kept for each object's owner
const LogLines = 20;
//  actions: at most one a second for each object, and a few waiting
const ActionGapMs = 1000;
const MaxWaiting = 4;
//  when an object that runs only on actions is next due: never
const Never = Number.MAX_SAFE_INTEGER;

//  Someone acting on an object, as its program is told
export interface Actor {
    id: string; //  their id in the live model
    label: string;
    //  for a mob's program: the place they are in, so it can come to
    //  them (build_mobs.md §3); they chose to act on it
    place?: string;
}

//  A board's own type, as the live model says how to show it: its fields'
//  labels and units, and the shared type it also shows as, if it does
export interface BoardTypeShown {
    name: string;
    version: number;
    category: string;
    fields: { name: string; label: string; unit?: string }[];
    showsAs?: string;
    withdrawn: boolean;
}
const shown = (t: KeptType): BoardTypeShown => ({
    name: t.name,
    version: t.version,
    category: categoryShown(t.category),
    fields: t.fields.map(f => ({
        name: f.name,
        label: f.label,
        ...('number' === f.spec.kind && f.spec.unit ? { unit: f.spec.unit } : {}),
    })),
    ...(t.showsAs ? { showsAs: t.showsAs.type } : {}),
    withdrawn: !!t.withdrawn,
});

export interface ObjectEntity {
    id: string;
    type: 'object';
    //  the leaf whose object it is
    owner: string;
    title: string;
    //  its first shared value type, whose values are |values|
    kind: string;
    //  all its types, first first, and the others' values, by type
    //  (build_value_types.md §2.2)
    kinds: string[];
    more: Record<string, Values>;
    //  its zone (H23: the entryway, where its board is; a mob's own place),
    //  or null where the hub has no places
    zone: string | null;
    //  a mob's (build_mobs.md §4): what it stands near, and its words
    near?: string | null;
    mob?: { short: string; long: string; home: string };
    //  a mob's: where exactly, where it walked from since |since|, and how
    //  fast (space.ts), as for people
    at?: Point;
    from?: Point | null;
    speed?: number;
    since?: string;
    //  the way it faces, degrees clockwise from north (facing.md)
    facing?: number;
    //  how to draw it: a badge, or a grid (a board drawn from its values),
    //  when its record asks for one and its first type has one
    look: { kind: Look; credit: { text: string; url: string }[] };
    //  the model it's drawn as in 3D (looks.ts): its board's look for a mob
    //  or its type, else the hub's; none, the view's built-in post
    model?: { url: string; sha256: string; credit?: FileCredit; asMade?: true };
    //  its record's own model (a mob's look), for the live model to turn
    //  into |model|; not sent
    ownModel?: OwnModel;
    //  what people may do with it (build_object_actions.md §2)
    actions: ActionSpec[];
    //  when its first type is its board's own (build_board_types.md §4),
    //  what a viewer needs to show it plainly: |kind| is then the type's
    //  address; and its other types that are its board's, by address (§8)
    boardType?: BoardTypeShown;
    boardTypes?: Record<string, BoardTypeShown>;
    values: Values;
    updatedAt: string | null;
    stale: boolean;
    //  where it runs (build_board_manifest.md decisions 9 and 10): on this
    //  hub; or not here, shown frozen, static or waiting for its board's
    //  own compute, with |note| saying why
    runs: 'hub' | 'static' | 'waiting';
    note?: string;
    //  its page on the hub ('' for one not run here), and its record
    page: string;
    record: string;
}

interface ObjectState {
    values: Values;
    more?: Record<string, Values>;
    updatedAt: number | null;
    keep: unknown;
    nextAt: number;
    //  when its program asked to be run again, if it did
    wakeAt?: number | null;
    //  the record's version the state is for
    cid: string;
    lastError: string | null;
    log: string[];
    fuel: number;
}

export interface LiveObjectsDeps {
    config: HubConfig;
    objects: BoardObjects;
    fetch: (url: string, maxBytes: number) => Promise<FetchReply>;
    //  something shown changed
    changed?: () => void;
    log?: (line: string) => void;
    now?: () => number;
}

export const keyOf = (o: { bbs: string; rkey: string }) => `${o.bbs}/${o.rkey}`;
export const pageOf = (o: { bbs: string; rkey: string }) => `/objects/${o.bbs}/${encodeURIComponent(o.rkey)}`;

//  Where a mob stands and how it goes there, as its entity says
export function mobStands(at: MobStanding) {
    return at.at ? { at: at.at, from: at.from ?? null, speed: at.speed, since: at.since, ...(undefined !== at.facing ? { facing: at.facing } : {}) } : {};
}

export class LiveObjects {
    deps: LiveObjectsDeps;
    dir: string;
    log: (line: string) => void;
    now: () => number;
    states = new Map<string, ObjectState>();
    //  something shown changed (the site sets this to its live model's poke)
    onChange: (() => void) | null = null;
    private timer: NodeJS.Timeout | null = null;
    private started = false;
    private running = false;
    //  the runs each board's objects asked for, in the last minute
    private woken = new Map<string, number[]>();
    //  each object's runs, one at a time, and how many wait
    private chains = new Map<string, { last: Promise<unknown>; waiting: number }>();
    private lastAction = new Map<string, number>();
    //  where mobs are (mobs.ts), where the hub has places; set by the site
    mobs: Mobs | null = null;
    //  whether anyone is in an object's room, where the hub has places; set
    //  by the site (none: every object runs)
    watched: ((o: KeptObject) => boolean) | null = null;
    //  when each object's page was last opened
    private viewedAt = new Map<string, number>();

    constructor(deps: LiveObjectsDeps, dir: string) {
        this.deps = deps;
        this.dir = dir;
        this.log = deps.log ?? (() => {});
        this.now = deps.now ?? Date.now;
        mkdirSync(dir, { recursive: true });
        const path = join(dir, 'state.json');
        for (const [key, s] of readKept(path, v => Object.entries(v as Record<string, ObjectState>).map(([k, x]) => [k, { ...x, log: x.log ?? [] }] as const), () => [], this.log)) {
            this.states.set(key, s);
        }
    }

    get settings() {
        return this.deps.config.compute;
    }

    get limits(): StepLimits {
        const s = this.settings.perStep;
        return {
            fuel: s.fuel,
            ms: s.ms,
            fetches: s.fetches,
            urlBytes: 2048,
            valuesBytes: 4096,
            keepBytes: 4096,
            logBytes: 200,
            logLines: LogLines,
        };
    }

    start(): void {
        this.started = true;
        this.schedule();
    }

    stop(): void {
        this.started = false;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }

    //  When an object is next due: on its timer, or as its program asked;
    //  paused, only as its program asked
    dueAt(s: ObjectState, paused = false): number {
        return Math.min(paused ? Never : s.nextAt, s.wakeAt ?? Never);
    }

    //  Whether |o| is paused: no one in its room, nor on its page lately,
    //  for an object (not a mob) whose record doesn't say keepRunning
    paused(o: KeptObject): boolean {
        if (!this.watched || o.mob || o.keepRunning) {
            return false;
        }
        const viewed = this.viewedAt.get(keyOf(o));
        if (undefined !== viewed && this.now() - viewed < ViewedMs) {
            return false;
        }
        return !this.watched(o);
    }

    //  Its page opened: watched for a while, run now if it was paused
    viewed(o: KeptObject): void {
        const was = this.paused(o);
        this.viewedAt.set(keyOf(o), this.now());
        for (const [k, at] of this.viewedAt) {
            if (this.now() - at >= ViewedMs) {
                this.viewedAt.delete(k);
            }
        }
        if (was) {
            this.schedule();
        }
    }

    //  Someone came or went: what they came to see runs at once
    roomsChanged(): void {
        this.schedule();
    }

    //  The next tick: when the next object is due, within 1 to 15 seconds
    private schedule(): void {
        if (!this.started) {
            return;
        }
        if (this.timer) {
            clearTimeout(this.timer);
        }
        let next = this.now() + TickMs;
        for (const o of this.deps.objects.objects()) {
            const s = this.states.get(keyOf(o));
            next = Math.min(next, s ? this.dueAt(s, this.paused(o)) : this.now());
        }
        const ms = Math.max(MinTickMs, Math.min(TickMs, next - this.now()));
        this.timer = setTimeout(() => void this.tick(), ms);
        this.timer.unref();
    }

    //  Run every object that is due, one at a time; one run at a time
    async tick(): Promise<void> {
        if (this.running) {
            return;
        }
        this.running = true;
        try {
            const objects = this.deps.objects.objects();
            const present = new Set(objects.map(keyOf));
            for (const key of [...this.states.keys()]) {
                if (!present.has(key)) {
                    this.states.delete(key);
                }
            }
            const due = objects
                .map(o => ({ o, s: this.stateOf(o), paused: this.paused(o) }))
                .filter(({ s, paused }) => this.dueAt(s, paused) <= this.now())
                .sort((a, b) => this.dueAt(a.s, a.paused) - this.dueAt(b.s, b.paused));
            for (const { o, s } of due) {
                //  a run its program asked for, within its board's limit
                if (s.nextAt > this.now()) {
                    const runs = this.lastMinute(this.woken, o.bbs);
                    if (runs.length >= this.settings.perOwner.wakes) {
                        continue;
                    }
                    runs.push(this.now());
                }
                await this.update(o);
            }
        } finally {
            this.running = false;
            this.schedule();
        }
    }

    //  The times in |m| under |key| within the last minute, kept
    private lastMinute(m: Map<string, number[]>, key: string): number[] {
        const since = this.now() - 60_000;
        for (const [k, times] of m) {
            if (!times.length || times[times.length - 1]! <= since) {
                m.delete(k);
            }
        }
        const recent = (m.get(key) ?? []).filter(t => t > since);
        m.set(key, recent);
        return recent;
    }

    private stateOf(o: KeptObject): ObjectState {
        const key = keyOf(o);
        let s = this.states.get(key);
        if (!s) {
            s = {
                values: {},
                updatedAt: null,
                keep: null,
                nextAt: this.now(),
                cid: o.cid,
                lastError: null,
                log: [],
                fuel: 0,
            };
            this.states.set(key, s);
        } else if (s.cid !== o.cid) {
            //  its record changed (a new place, say): update it now
            s.cid = o.cid;
            s.nextAt = this.now();
        }
        return s;
    }

    //  Whether |o| runs on its timer: unless its record gives no interval
    //  and its program has actions, when it runs only on them (and once
    //  when taken, for its first values)
    timed(o: KeptObject): boolean {
        return false !== o.timed || !this.deps.objects.programs.get(o.program)?.actions.length;
    }

    //  |run| after the object's other runs, one at a time
    private serial<T>(key: string, run: () => Promise<T>): Promise<T> {
        const chain = this.chains.get(key) ?? { last: Promise.resolve(), waiting: 0 };
        this.chains.set(key, chain);
        chain.waiting++;
        const next = chain.last.then(run, run).finally(() => {
            chain.waiting--;
            if (!chain.waiting && this.chains.get(key) === chain) {
                this.chains.delete(key);
            }
        });
        chain.last = next.catch(() => {});
        return next;
    }

    //  One update of one object, on its timer
    async update(o: KeptObject): Promise<void> {
        await this.serial(keyOf(o), () => this.run(o, null));
    }

    //  Someone acts on |o|, as the live model has checked already (its
    //  action, its arguments, who may): its program decides. Returns why
    //  not, for them alone, or null when it was done
    async use(o: KeptObject, action: string, args: ActionArgs, by: Actor): Promise<string | null> {
        const key = keyOf(o);
        const last = this.lastAction.get(key) ?? -Infinity;
        if (this.now() - last < ActionGapMs || (this.chains.get(key)?.waiting ?? 0) >= MaxWaiting) {
            return `${o.title} is busy. Try again in a moment.`;
        }
        this.lastAction.set(key, this.now());
        return this.serial(key, () => this.run(o, { name: action, args, by }));
    }

    //  An object, by its id in the live model
    byId(id: string): KeptObject | null {
        return this.deps.objects.objects().find(o => `object:${o.did}/${o.rkey}` === id) ?? null;
    }

    //  One run of an object's program: a few steps, fetching between them.
    //  For an action, returns why not, if it refused or failed
    private async run(
        o: KeptObject,
        action: { name: string; args: ActionArgs; by: Actor } | null
    ): Promise<string | null> {
        const s = this.stateOf(o);
        const program = this.deps.objects.checkedProgram(o.program);
        const kept = this.deps.objects.programs.get(o.program);
        if (!action) {
            s.nextAt = this.timed(o) ? this.now() + o.interval * 1000 : Never;
            s.wakeAt = null;
        }
        if (!program || !kept) {
            return action ? `${o.title} isn't running.` : null;
        }
        const hosts = allowedHosts(kept.fetch, this.settings.fetch);
        let replies: Reply[] = [];
        let values: Record<string, unknown> | null = null;
        let failed: string | null = null;
        let fuel = 0;
        let refused: string | null = null;
        const lines: string[] = [];
        //  what it keeps, held until the run ends: a refusal keeps none of it
        let keep = s.keep;
        //  when it asks to be run again, the last it said
        let wake: number | undefined;
        //  a mob's: where it asks to go, and what it does
        let move: unknown;
        let emote: string | undefined;
        const world = o.mob && this.mobs ? this.mobs.view(o) : null;
        for (let step = 0; step < MaxSteps; step++) {
            const r: StepResult = await runStep(
                program,
                {
                    input: o.input,
                    state: keep,
                    replies,
                    time: new Date(this.now()).toISOString(),
                    ...(action ? { action } : {}),
                    ...(world ? { world } : {}),
                },
                { allowedHosts: hosts, limits: this.limits }
            );
            fuel += r.fuelUsed;
            lines.push(...r.log);
            if (!r.ok) {
                failed = `${r.reason}: ${r.message}`;
                break;
            }
            if (action && r.refused) {
                refused = r.refused;
                values = null;
                break;
            }
            if (undefined !== r.keep) {
                keep = r.keep;
            }
            if (undefined !== r.wake) {
                wake = r.wake;
            }
            if (undefined !== r.move) {
                move = r.move;
            }
            if (undefined !== r.emote) {
                emote = r.emote;
            }
            if (r.values) {
                values = r.values;
            }
            if (!r.fetches.length) {
                break;
            }
            replies = await this.fetchAll(r.fetches, hosts);
        }
        s.fuel = fuel;
        //  what its program said in this run alone
        s.log = lines.slice(-LogLines);
        s.lastError = failed;
        if (failed) {
            this.log(`live objects: ${o.bbs}'s ${o.title}${action ? ` (${action.name})` : ''}: ${failed}`);
            //  nothing of a failed action holds
            if (action) {
                this.save();
                return `${o.title} couldn't do that.`;
            }
        }
        if (!refused && !failed) {
            s.wakeAt = this.wakeFor(wake);
            //  a mob's move and emote, as the hub allows them
            if (o.mob && this.mobs && world) {
                const ask = undefined === move ? null : mobAskOf(move);
                const why =
                    undefined === move
                        ? null
                        : ask
                          ? this.mobs.ask(o, ask, action?.by.id ?? null)
                          : 'not a move the hub knows';
                const said = emote ? this.mobs.emote(o, emote) : null;
                for (const [what, no] of [['move', why], ['emote', said]] as const) {
                    if (no) {
                        lines.push(`(the hub: ${what} not done: ${no})`);
                        s.log = lines.slice(-LogLines);
                    }
                }
            }
        }
        if (!refused) {
            s.keep = keep;
        }
        if (values) {
            const objects = this.deps.objects;
            const types = [kept.values, ...kept.moreValues];
            const checked = checkObjectValues(types, values, this.now(), name => {
                const t = objects.typeAt(name);
                return t ? specsOf(t) : ValueTypes[name];
            });
            //  a board type's shared type, worked out of its values, unless
            //  the program sets that type itself (build_board_types.md §8)
            for (const name of types) {
                const t = objects.typeAt(name);
                if (!t?.showsAs || types.includes(t.showsAs.type) || checked.more[t.showsAs.type]) {
                    continue;
                }
                const as = shownAs(t, name === kept.values ? checked.values : (checked.more[name] ?? {}), this.now());
                if (as && Object.keys(as).length) {
                    checked.more[t.showsAs.type] = as;
                }
            }
            s.values = checked.values;
            s.more = checked.more;
            s.updatedAt = this.now();
            this.deps.changed?.();
            this.onChange?.();
        }
        this.save();
        this.schedule();
        return refused;
    }

    //  When a run that asked to be run again in |seconds| is, within limits
    private wakeFor(seconds: number | undefined): number | null {
        if (undefined === seconds || seconds <= 0) {
            return null;
        }
        return this.now() + Math.min(MaxWakeSeconds, Math.max(this.settings.minWake, seconds)) * 1000;
    }

    //  What a step asked for, fetched in order: each on a site still allowed
    //  (checked again here, as well as in the step), within the size limit
    private async fetchAll(urls: string[], hosts: string[]): Promise<Reply[]> {
        const out: Reply[] = [];
        for (const url of urls.slice(0, this.settings.perStep.fetches)) {
            let host = '';
            try {
                host = new URL(url).hostname;
            } catch {
                //  refused below
            }
            if (!hosts.includes(host)) {
                out.push({ status: 0, body: '' });
                continue;
            }
            try {
                const reply = await this.deps.fetch(url, this.settings.perStep.fetchBytes);
                out.push({ status: reply.status, body: reply.body.toString('utf8'), ...(reply.cut ? { cut: true as const } : {}) });
            } catch (e) {
                this.log(`live objects: fetching ${host}: ${(e as Error).message}`);
                out.push({ status: 0, body: '' });
            }
        }
        return out;
    }

    //  A mob reset by a handler (build_mobs.md §9): its program's state as
    //  it started, run again at once
    reset(o: KeptObject): void {
        const s = this.stateOf(o);
        s.keep = null;
        s.values = {};
        s.more = {};
        s.updatedAt = null;
        s.wakeAt = null;
        s.nextAt = this.now();
        this.save();
        this.onChange?.();
        this.schedule();
    }

    stale(o: KeptObject): boolean {
        const s = this.states.get(keyOf(o));
        if (!this.timed(o) || this.paused(o)) {
            return false;
        }
        return !s?.updatedAt || this.now() - s.updatedAt > StaleAfter * o.interval * 1000;
    }

    //  What an object's page shows of how it is running, for its owner and
    //  anyone looking: its last error and the lines its program logged
    status(o: KeptObject): { lastError: string | null; log: string[]; fuel: number } | null {
        const s = this.states.get(keyOf(o));
        return s ? { lastError: s.lastError, log: s.log, fuel: s.fuel } : null;
    }

    //  The objects, as the live model carries them: those run here, then
    //  those shown frozen, with why (BoardObjects.resting)
    entities(): ObjectEntity[] {
        const prefix = this.deps.config.directory.nsidPrefix;
        const recordOf = (o: KeptObject) =>
            //  the hub's own have no record: hub.json gives them
            'hub' === o.bbs ? `hub.json: space.mobs ${o.rkey}` : `at://${o.did}/${recordNames(prefix).object}/${o.rkey}`;
        const resting = (this.deps.objects.resting?.() ?? []).flatMap(({ object: o, running }): ObjectEntity[] => {
            //  a mob stands where it would (at home, or where it was),
            //  still: its model frozen (decision 9); out of the world, not
            //  shown, as one that runs
            const at = o.mob && this.mobs ? this.mobs.standing(o) : null;
            if (o.mob && this.mobs && !at) {
                return [];
            }
            return [
                {
                    id: `object:${o.did}/${o.rkey}`,
                    type: 'object',
                    owner: 'hub' === o.bbs ? 'hub' : `leaf:${o.bbs}`,
                    title: o.title,
                    ...(o.own ? { ownModel: o.own } : {}),
                    kind: this.deps.objects.programs.get(o.program)?.values ?? '',
                    kinds: [],
                    more: {},
                    zone: at ? `zone:${at.place}` : null,
                    ...(at && o.mob
                        ? {
                              near: at.near,
                              mob: { short: o.mob.short, long: o.mob.long, home: o.mob.home },
                              ...(at.at ? { at: at.at, from: null, speed: 0, since: at.since, ...(undefined !== at.facing ? { facing: at.facing } : {}) } : {}),
                          }
                        : {}),
                    look: { kind: 'badge', credit: [] },
                    actions: [],
                    values: {},
                    updatedAt: null,
                    stale: false,
                    runs: running.runs,
                    ...('hub' === running.runs ? {} : { note: running.note }),
                    page: '',
                    record: recordOf(o),
                },
            ];
        });
        return this.deps.objects.objects().flatMap(o => {
            //  a mob out of the world (its home won't take it) isn't shown
            const at = o.mob && this.mobs ? this.mobs.standing(o) : null;
            if (o.mob && this.mobs && !at) {
                return [];
            }
            const s = this.states.get(keyOf(o));
            const program = this.deps.objects.programs.get(o.program);
            const objects = this.deps.objects;
            const type = objects.typeOf(o.program);
            const declared = program ? [program.values, ...program.moreValues] : [];
            //  with the shared types its board types show as, after its own
            const kinds = [...declared];
            for (const name of declared) {
                const as = objects.typeAt(name)?.showsAs?.type;
                if (as && !kinds.includes(as)) {
                    kinds.push(as);
                }
            }
            //  a shared type a board type shows as, worked out of the values
            //  kept when no run has yet (its type changed since the last)
            const more: Record<string, Values> = { ...(s?.more ?? {}) };
            for (const name of declared) {
                const t = objects.typeAt(name);
                const as = t?.showsAs?.type;
                if (!t || !as || declared.includes(as) || more[as]) {
                    continue;
                }
                const worked = shownAs(t, name === declared[0] ? (s?.values ?? {}) : (more[name] ?? {}), this.now());
                if (worked && Object.keys(worked).length) {
                    more[as] = worked;
                }
            }
            const others = Object.fromEntries(
                (program?.moreValues ?? []).flatMap(name => {
                    const t = objects.typeAt(name);
                    return t ? [[name, shown(t)]] : [];
                })
            );
            //  a mob has the hub's own actions for its handlers, over any
            //  of its program's called the same
            const own = program?.actions ?? [];
            const named =
                at && o.mob ? [...own.filter(a => !MobActionNames.has(a.name)), ...MobActions] : own;
            //  those its record names sets of people for: theirs alone
            const actions = named.map(a => (o.who?.[a.name] ? { ...a, who: 'listed' as const } : a));
            const entity: ObjectEntity = {
                id: `object:${o.did}/${o.rkey}`,
                type: 'object',
                //  the hub's own: "hub", its admins answering for it
                owner: 'hub' === o.bbs ? 'hub' : `leaf:${o.bbs}`,
                title: o.title,
                ...(o.own ? { ownModel: o.own } : {}),
                kind: program?.values ?? '',
                kinds,
                more,
                zone: at ? `zone:${at.place}` : null,
                ...(at && o.mob
                    ? {
                          near: at.near,
                          mob: { short: o.mob.short, long: o.mob.long, home: o.mob.home },
                          ...mobStands(at),
                      }
                    : {}),
                look: {
                    kind: 'grid' === o.look && program && GridTypes[program.values] ? 'grid' : 'badge',
                    credit: program?.dataCredit ?? [],
                },
                actions,
                ...(type ? { boardType: shown(type) } : {}),
                ...(Object.keys(others).length ? { boardTypes: others } : {}),
                values: s?.values ?? {},
                updatedAt: s?.updatedAt ? new Date(s.updatedAt).toISOString() : null,
                stale: this.stale(o),
                runs: 'hub',
                page: pageOf(o),
                record: recordOf(o),
            };
            return [entity];
        }).concat(resting);
    }

    private save(): void {
        const path = join(this.dir, 'state.json');
        keepWhole(path, JSON.stringify(Object.fromEntries(this.states), null, 2) + '\n');
    }
}
