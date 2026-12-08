//  Mobs (src/mobs.ts, build_mobs.md): a record's mob, the three yeses of a
//  move, the limits, what a program is told, and the robot dog
//  (programs/pet) run by the hub's own runner and by the live objects.

import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BoardObjects, KeptObject } from '../src/board_objects.ts';
import { objectRecordOf } from '../src/board_objects.ts';
import { specsOf, typeFileOf, type TypeFile } from '../src/board_types.ts';
import { makeConfig, type HubConfig } from '../src/config.ts';
import { LiveObjects } from '../src/live_objects.ts';
import { mobAskOf, mobId, mobRecordOf, Mobs, type MobMove } from '../src/mobs.ts';
import { checkValues } from '../src/object_types.ts';
import { runStep, type StepResult } from '../src/program.ts';
import { buildSource } from '../src/source_check.ts';
import { checkProgram } from '../src/wasm_meter.ts';
import { facingOf, World } from '../src/world.ts';

const Board = 'did:plc:coolcoolcoolcoolcoolcool';
const Ana = 'did:plc:anaanaanaanaanaanaanaana';
const Bo = 'did:plc:bobobobobobobobobobobobo';
const Sysop = 'did:plc:sysopsysopsysopsysopsyso';
const Prefix = 'nexus.cyberspace.dev';
const Sha = 'a'.repeat(64);

const Places = [
    { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
    {
        id: 'garden',
        title: 'The Garden',
        exits: [{ name: 'down', to: 'cellar', back: 'up' }],
        mobs: { visitors: 'own', max: 1 },
    },
    { id: 'cellar', title: 'The Cellar', mobs: { visitors: 'none', max: 5 } },
];

function configWith(over: Record<string, unknown> = {}): HubConfig {
    return makeConfig({
        database: ':memory:',
        space: { enabled: true, places: Places, ownMobsFrom: ['coolbbs'], ...over },
    });
}

function dog(over: Partial<KeptObject> = {}, mob: Partial<NonNullable<KeptObject['mob']>> = {}): KeptObject {
    return {
        bbs: 'coolbbs',
        did: Board,
        rkey: 'dog',
        cid: 'c1',
        title: 'The robot dog',
        program: Sha,
        input: {},
        interval: 60,
        look: 'badge',
        mob: {
            home: 'garden',
            roams: ['garden', 'entry', 'cellar'],
            short: 'A small robot dog is sniffing around here.',
            long: 'A knee-high robot dog with felt ears.',
            handlers: [],
            ...mob,
        },
        ...over,
    };
}

describe("a record's mob", () => {
    const mob = { home: 'garden', short: 'A small robot dog is here.' };

    it('reads home, roams, its words and handlers', () => {
        assert.deepEqual(mobRecordOf(mob, Board), {
            home: 'garden',
            roams: ['garden'],
            short: 'A small robot dog is here.',
            long: 'A small robot dog is here.',
            handlers: [],
            speed: { walk: 1.4, run: 4 },
        });
        const full = mobRecordOf(
            { ...mob, roams: ['entry', 'garden'], long: 'Felt ears.', handlers: ['board:coolbbs', Ana] },
            Board
        );
        assert.deepEqual(full?.roams, ['garden', 'entry']);
        assert.deepEqual(full?.handlers, ['board:coolbbs', Ana]);
        assert.equal(mobRecordOf({ ...mob, roams: 'any' }, Board)?.roams, 'any');
        assert.equal(mobRecordOf(undefined, Board), undefined);
    });

    it("turns down a mob it can't take, and so the object", () => {
        for (const bad of [
            null,
            'dog',
            { short: 'x' },
            { ...mob, home: 'The Garden' },
            { ...mob, short: '' },
            { ...mob, short: 'x'.repeat(101) },
            { ...mob, long: 'x'.repeat(1001) },
            { ...mob, roams: ['garden', 'Nowhere'] },
            { ...mob, roams: 'everywhere' },
            { ...mob, handlers: Array(11).fill(Ana) },
            { ...mob, handlers: ['@ana.example.com'] },
            { ...mob, handlers: [`list:at://${Ana}/app.bsky.graph.list/3k`] },
            { ...mob, handlers: ['nobody'] },
        ]) {
            assert.equal(mobRecordOf(bad, Board), null, JSON.stringify(bad));
        }
        //  a list of the record's own account is fine
        assert.ok(mobRecordOf({ ...mob, handlers: [`list:at://${Board}/app.bsky.graph.list/3k`] }, Board));
        const record = {
            title: 'The robot dog',
            program: { sha256: Sha, uri: `at://${Board}/${Prefix}.asset.item/${Sha}` },
            input: {},
        };
        assert.ok(objectRecordOf({ ...record, mob }, Prefix, 60, Board)?.mob);
        assert.equal(objectRecordOf({ ...record, mob: { short: 'x' } }, Prefix, 60, Board), null);
        assert.equal(objectRecordOf(record, Prefix, 60, Board)?.mob, undefined);
    });

    it("reads what a program asks, and nothing else", () => {
        assert.deepEqual(mobAskOf({ go: 'north' }), { go: 'north' });
        assert.deepEqual(mobAskOf({ approach: null }), { approach: null, pace: 'walk' });
        assert.deepEqual(mobAskOf({ approach: 'exit:north', pace: 'run' }), { approach: 'exit:north', pace: 'run' });
        assert.deepEqual(mobAskOf({ home: true }), { home: true });
        assert.deepEqual(mobAskOf({ follow: false }), { follow: false });
        assert.deepEqual(mobAskOf({ face: 90 }), { face: 90 });
        assert.deepEqual(mobAskOf({ face: 'person:did:plc:a' }), { face: 'person:did:plc:a' });
        for (const bad of [null, {}, { go: 3 }, { home: 'yes' }, { teleport: 'cellar' }, { go: 'x'.repeat(41) }, { face: true }, { face: 'x'.repeat(301) }]) {
            assert.equal(mobAskOf(bad), null);
        }
    });
});

describe('mobs in the places', () => {
    let clock: number;
    let world: World;
    let objects: KeptObject[];
    let mobs: Mobs;
    let moves: MobMove[];
    let emotes: string[];
    let shown: Set<string>;
    let file: string;

    function make(config = configWith()): Mobs {
        world = new World(config, () => clock);
        world.later = (_ms, fn) => fn();
        const m = new Mobs({
            config,
            world,
            objects: () => objects,
            labelOf: did => (shown.has(did) ? (did === Ana ? '@ana' : '@bo') : null),
            things: place => ('entry' === place ? [{ id: 'leaf:coolbbs', kind: 'leaf', name: 'coolbbs' }] : []),
            keeperOf: bbs => ('coolbbs' === bbs ? Sysop : null),
            file,
            now: () => clock,
        });
        m.onMove(x => moves.push(x));
        m.onEmote((_, place, text) => emotes.push(`${place}: ${text}`));
        return m;
    }

    beforeEach(() => {
        clock = Date.UTC(2026, 11, 1, 12);
        objects = [dog()];
        moves = [];
        emotes = [];
        shown = new Set([Ana, Bo, Sysop]);
        file = join(mkdtempSync(join(tmpdir(), 'mobs-')), 'mobs.json');
        mobs = make();
    });

    it('starts at home, said as arriving', () => {
        //  just south of the middle, the way in; at a dog's walk
        assert.deepEqual(mobs.standing(objects[0]!), {
            place: 'garden',
            near: null,
            since: new Date(clock).toISOString(),
            at: { x: 0, y: 0, z: 2.2 },
            from: null,
            speed: 1.4,
        });
        assert.equal(moves.length, 1);
        assert.equal(moves[0]!.from, null);
        assert.equal(moves[0]!.to?.place, 'garden');
    });

    it("a home that won't take it leaves it out of the world", () => {
        objects = [dog({ bbs: 'otherbbs' })];
        assert.equal(mobs.standing(objects[0]!), null);
        //  any board's, where a place takes any
        mobs = make(configWith({ places: [Places[0], { ...Places[1], mobs: { visitors: 'any', max: 1 } }, Places[2]] }));
        assert.equal(mobs.standing(objects[0]!)?.place, 'garden');
        //  the hub's own may live where visitors are none
        objects = [dog({}, { home: 'cellar' })];
        file = join(mkdtempSync(join(tmpdir(), 'mobs-')), 'mobs.json');
        mobs = make();
        assert.equal(mobs.standing(objects[0]!)?.place, 'cellar');
    });

    it('goes by an exit: in its roams, where the room takes it, once a minute', () => {
        const d = objects[0]!;
        assert.equal(mobs.ask(d, { go: 'south' }, null), null);
        //  a step in from the north door (the place is 20 m deep)
        assert.deepEqual(mobs.standing(d), {
            place: 'entry',
            near: 'exit:north',
            since: new Date(clock).toISOString(),
            at: { x: 0, y: 0, z: -7.8 },
            from: null,
            speed: 1.4,
            //  facing into the room
            facing: 180,
        });
        assert.equal(moves.at(-1)?.exit, 'south');
        //  too soon
        assert.match(mobs.ask(d, { go: 'north' }, null) ?? '', /too soon/);
        clock += 60_000;
        assert.equal(mobs.ask(d, { go: 'north' }, null), null);
        assert.match(mobs.ask(d, { go: 'sideways' }, null) ?? '', /no exit called sideways/);
        //  the cellar takes no visitors
        clock += 60_000;
        assert.match(mobs.ask(d, { go: 'down' }, null) ?? '', /The Cellar doesn't take The robot dog/);
        assert.equal(mobs.standing(d)?.place, 'garden');
    });

    it('only where its record lets it roam', () => {
        objects = [dog({}, { roams: ['garden'] })];
        assert.match(mobs.ask(objects[0]!, { go: 'south' }, null) ?? '', /doesn't roam to The Entryway/);
    });

    it('a place takes so many visitors at once; at home it is no visitor', () => {
        const cat = dog({ rkey: 'cat', title: 'The cat' }, { home: 'entry' });
        const fox = dog({ rkey: 'fox', title: 'The fox' }, { home: 'entry' });
        objects = [dog(), cat, fox];
        assert.equal(mobs.ask(cat, { go: 'north' }, null), null);
        assert.match(mobs.ask(fox, { go: 'north' }, null) ?? '', /as many visitors as it takes/);
        assert.equal(mobs.standing(objects[0]!)?.place, 'garden');
    });

    it('steps up to what is there, and nothing else', () => {
        const d = objects[0]!;
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        assert.equal(mobs.ask(d, { approach: `person:${Ana}` }, null), null);
        assert.equal(mobs.standing(d)?.near, `person:${Ana}`);
        assert.match(mobs.ask(d, { approach: `person:${Bo}` }, null) ?? '', /isn't here/);
        assert.equal(mobs.ask(d, { approach: 'exit:down' }, null), null);
        assert.equal(mobs.ask(d, { approach: null }, null), null);
        assert.equal(mobs.standing(d)?.near, null);
    });

    it("someone standing by a mob that leaves is left at the entrance", () => {
        const d = objects[0]!;
        mobs.standing(d);
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        world.approach(Ana, mobId(d), new Set([mobId(d)]));
        assert.equal(world.where.get(Ana)?.near, mobId(d));
        mobs.ask(d, { go: 'south' }, null);
        assert.equal(world.where.get(Ana)?.near, null);
    });

    it('someone standing by a mob stays put when it moves off, by it while it is within reach', () => {
        const d = objects[0]!;
        const id = mobId(d);
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        assert.equal(mobs.ask(d, { to: [5, 0] }, null), null);
        world.approach(Ana, id, new Set([id]));
        const at = world.where.get(Ana)!.at;
        //  a step or two away: she is still by it
        const by = mobs.positionOf(id, 'garden')!;
        assert.equal(mobs.ask(d, { to: [by.x + (by.x - at.x) * 1.2, by.z + (by.z - at.z) * 1.2] }, null), null);
        assert.equal(world.where.get(Ana)?.near, id);
        //  it bounds off after a ball: she stays where she is, by nothing
        assert.equal(mobs.ask(d, { to: [-12, 8], pace: 'run' }, null), null);
        assert.deepEqual(world.where.get(Ana)?.at, at);
        assert.equal(world.where.get(Ana)?.near, null);
        assert.equal(mobs.standing(d)?.speed, 4);
        //  it trots up to her, and she walks off a long way: it stays put
        //  too, by nothing
        mobs.ask(d, { approach: `person:${Ana}` }, null);
        const its = mobs.standing(d)!.at;
        assert.equal(world.walk(Ana, -10, -6), null);
        assert.deepEqual(mobs.standing(d)?.at, its);
        assert.equal(mobs.standing(d)?.near, null);
    });

    it('walks up to a door before going through it, a minute between rooms', () => {
        const d = objects[0]!;
        const queued: (() => void)[] = [];
        world.later = (_ms, fn) => void queued.push(fn);
        mobs.standing(d);
        assert.equal(mobs.ask(d, { to: [-10, -6] }, null), null);
        assert.equal(mobs.ask(d, { go: 'south' }, null), null);
        //  on its way to the door, still in the garden
        assert.deepEqual([mobs.standing(d)?.place, mobs.standing(d)?.near], ['garden', 'exit:south']);
        assert.equal(queued.length, 1);
        queued.shift()!();
        assert.equal(mobs.standing(d)?.place, 'entry');
        //  turned back before it got there: it doesn't go through
        clock += 120_000;
        assert.equal(mobs.ask(d, { to: [5, 5] }, null), null);
        //  (there by now)
        clock += 10_000;
        assert.equal(mobs.ask(d, { go: 'north' }, null), null);
        assert.equal(mobs.ask(d, { to: [0, 0] }, null), null);
        queued.shift()!();
        assert.equal(mobs.standing(d)?.place, 'entry');
    });

    it('faces the way it walks and what it walks up to, or as its program turns it, and sees which way others face (facing.md)', () => {
        const d = objects[0]!;
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        const at = () => mobs.standing(d)!;
        //  walked to a spot: facing the way it went
        const from = at().at;
        assert.equal(mobs.ask(d, { to: [from.x + 3, from.z] }, null), null);
        assert.equal(at().facing, 90, 'east');
        //  up to her (from away from her): facing her
        assert.equal(mobs.ask(d, { approach: 'exit:down' }, null), null);
        assert.equal(mobs.ask(d, { approach: `person:${Ana}` }, null), null);
        assert.equal(at().near, `person:${Ana}`);
        const her = world.anchor('garden', `person:${Ana}`)!;
        assert.equal(at().facing, facingOf(her.x - at().at.x, her.z - at().at.z));
        //  its program turns it: by degrees (to one of 32 ways), or toward
        //  something here; where it stands, told as a move
        const told = moves.length;
        assert.equal(mobs.ask(d, { face: 200 }, null), null);
        assert.equal(at().facing, 203);
        assert.equal(moves.length, told + 1);
        assert.deepEqual(at().at, mobs.standing(d)!.at);
        assert.equal(mobs.ask(d, { face: 'exit:down' }, null), null);
        //  from where it is now, along its walk
        const door = world.anchor('garden', 'exit:down')!;
        const now = world.whereNow(at());
        assert.equal(at().facing, facingOf(door.x - now.x, door.z - now.z));
        assert.match(mobs.ask(d, { face: `person:${Bo}` }, null) ?? '', /isn't here/);
        //  what its program is told: its own facing, and hers once she has one
        world.face(Ana, 45);
        const view = mobs.view(d)!;
        assert.equal(view.facing, at().facing);
        assert.equal(view.here.find(h => h.id === `person:${Ana}`)?.facing, 45);
    });

    it('is told what anyone there sees; its keeper only while following, set only by its keeper', () => {
        const d = objects[0]!;
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        world.enter(Sysop);
        //  someone whose own setting is off isn't seen
        shown.delete(Bo);
        world.enter(Bo);
        world.move(Bo, 'garden', null, 'test');
        const view = mobs.view(d)!;
        assert.deepEqual(view.place, {
            id: 'garden',
            title: 'The Garden',
            exits: [{ name: 'down', to: 'cellar' }, { name: 'south', to: 'entry' }],
            size: [30, 20],
        });
        const ana = world.where.get(Ana)!.at;
        assert.deepEqual(view.here, [{ id: `person:${Ana}`, kind: 'person', name: '@ana', at: [ana.x, ana.z] }]);
        const its = mobs.standing(d)!.at;
        assert.deepEqual(view.at, [its.x, its.z]);
        assert.deepEqual(view.lately, ['@ana arrived.']);
        assert.equal(view.keeper, undefined);
        assert.match(mobs.ask(d, { follow: true }, `person:${Ana}`) ?? '', /only its keeper/);
        assert.equal(mobs.ask(d, { follow: true }, `person:${Sysop}`), null);
        assert.deepEqual(mobs.view(d)!.keeper, { place: 'entry' });
        assert.equal(mobs.ask(d, { follow: false }, null), null);
        assert.equal(mobs.view(d)!.keeper, undefined);
    });

    it('emotes: one a minute a mob, six a minute in a room', () => {
        const all = Array.from({ length: 8 }, (_, i) => dog({ rkey: `d${i}`, title: `Dog ${i}` }));
        objects = all;
        assert.equal(mobs.emote(all[0]!, 'wags its tail.'), null);
        assert.match(mobs.emote(all[0]!, 'wags again.') ?? '', /too soon/);
        for (const d of all.slice(1, 6)) {
            assert.equal(mobs.emote(d, 'barks.'), null);
        }
        assert.match(mobs.emote(all[6]!, 'barks.') ?? '', /enough emotes/);
        assert.equal(emotes[0], 'garden: Dog 0 wags its tail.');
        assert.equal(emotes.length, 6);
        assert.ok(mobs.view(all[7]!)!.lately.includes('Dog 5 barks.'));
        clock += 60_000;
        assert.equal(mobs.emote(all[6]!, 'barks.'), null);
    });

    it('is sent home or to a place by a handler, not held to its minute', () => {
        const d = objects[0]!;
        assert.equal(mobs.goTo(d, 'entry', null, '@ana'), null);
        assert.equal(mobs.goTo(d, 'garden', null, '@ana'), null);
        assert.equal(moves.at(-1)?.by, '@ana');
        //  the three yeses still hold
        assert.match(mobs.goTo(d, 'cellar', null, '@ana') ?? '', /doesn't take/);
        assert.match(mobs.goTo(d, 'attic', null, '@ana') ?? '', /no place called attic/);
    });

    it('keeps where it is across a restart, and lets go of mobs gone', () => {
        const d = objects[0]!;
        mobs.ask(d, { go: 'south' }, null);
        mobs = make();
        assert.equal(mobs.standing(d)?.place, 'entry');
        objects = [];
        moves = [];
        mobs.prune();
        assert.equal(moves[0]?.to, null);
        assert.equal(mobs.kept.size, 0);
    });
});

describe('the robot dog (programs/pet)', () => {
    const Dir = new URL('../../../programs/pet/', import.meta.url);
    const wasm = readFileSync(new URL('pet.wasm', Dir));
    const program = checkProgram(wasm);
    const type = typeFileOf(readFileSync(new URL('pet.type.json', Dir))) as TypeFile;
    const Noon = '2026-12-01T12:00:00.000Z';
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    const garden = (here: { id: string; kind: string; name: string; at?: number[] }[] = [], extra: object = {}) => ({
        place: { id: 'garden', title: 'The Garden', exits: [{ name: 'south', to: 'entry' }] },
        near: null,
        here,
        lately: [],
        ...extra,
    });
    const ana = { id: `person:${Ana}`, kind: 'person', name: '@ana' };
    type Ok = Extract<StepResult, { ok: true }>;
    async function step(world: unknown, state: unknown = null, action: unknown = null, time = Noon): Promise<Ok> {
        const r = await runStep(
            program,
            { input: {}, state, replies: [], time, ...(action ? { action } : {}), ...(world ? { world } : {}) } as never,
            { allowedHosts: [] }
        );
        assert.equal(r.ok, true, JSON.stringify(r));
        return r as Ok;
    }
    const by = (name: string) => ({ name, args: {}, by: { id: `person:${Ana}`, label: '@ana' } });

    it('is the module its source builds, and its type is one the hub takes', async () => {
        assert.equal(sha(wasm), '1eca6c91f47552d92c638726438592ec2aacbf91998afb014ddd3f43790c6110');
        assert.equal(typeof type, 'object', String(type));
        assert.deepEqual(type.fields.map(f => f.name), ['doing', 'mood', 'since']);
        const answer = await buildSource(
            {
                compiler: 'assemblyscript@0.28.20',
                entry: 'pet.ts',
                options: ['-O3', '--runtime', 'stub', '--use', 'abort=', '--maximumMemory', '16', '--exportStart', '_initialize'],
            },
            ['pet.ts', 'json.ts'].map(name => ({ name, text: readFileSync(new URL(name, Dir), 'utf8') }))
        );
        assert.ok('module' in answer, 'error' in answer ? answer.error : '');
        assert.equal(sha(answer.module), sha(wasm));
    });

    it('greets someone it is not by, naps alone, and its values fit its type', async () => {
        const r = await step(garden([ana]));
        assert.deepEqual(r.move, { approach: `person:${Ana}` });
        assert.equal(r.emote, 'wags its tail at @ana.');
        assert.ok(r.wake! >= 15 && r.wake! < 60);
        const checked = checkValues('pet', r.values ?? {}, Date.parse(Noon), specsOf(type));
        assert.deepEqual(Object.keys(checked).sort(), ['doing', 'mood', 'since']);
        const alone = await step(garden(), null, null, '2026-12-01T12:00:01.000Z');
        assert.ok(['sleeping', 'wandering'].includes(alone.values!.doing as string));
        assert.ok(alone.wake! >= 180);
        //  out of the world: it waits
        assert.equal((await step(null)).values!.doing, 'sleeping');
    });

    it('sits where it is when petted (whoever pets it came to it), comes when called', async () => {
        const pet = await step(garden([ana]), null, by('pet'));
        assert.equal(pet.move, undefined);
        assert.equal(pet.values!.doing, 'sitting');
        assert.match(pet.emote!, /@ana/);
        const call = await step(garden([ana]), null, by('call'));
        assert.deepEqual(call.move, { approach: `person:${Ana}` });
    });

    it('called from the next room, trots over and goes up to them there; gives up in time', async () => {
        const from = (place: string) => ({ name: 'call', args: {}, by: { id: `person:${Ana}`, label: '@ana', place } });
        const called = await step(garden(), null, from('entry'));
        assert.deepEqual(called.move, { go: 'south' });
        assert.equal(called.emote, 'pricks up its ears and trots off to the south.');
        assert.equal(called.wake, 5);
        //  arrived: up to them
        const entry = {
            place: { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden' }] },
            near: 'exit:north',
            here: [ana],
            lately: [],
        };
        const there = await step(entry, called.keep);
        assert.deepEqual(there.move, { approach: `person:${Ana}` });
        assert.match(there.emote!, /trots up to @ana/);
        //  not arrived yet (the hub held it back a minute): tries again
        const held = await step(garden(), called.keep);
        assert.deepEqual(held.move, { go: 'south' });
        assert.equal(held.wake, 30);
        //  gone by the time it got there: it stops looking
        const gone = await step({ ...entry, here: [] }, called.keep);
        assert.equal(gone.move, undefined);
        assert.equal((gone.keep as { caller: string }).caller, '');
        //  from further than the next room: it can't tell where
        const far = await step(garden(), null, from('cellar'));
        assert.equal(far.move, undefined);
        assert.match(far.emote!, /can't tell where the call came from/);
    });

    it('fetches: runs to the far side of the room from the thrower, then runs it back', async () => {
        const room = {
            ...garden([{ ...ana, at: [6, 4] }]),
            place: { id: 'garden', title: 'The Garden', exits: [{ name: 'south', to: 'entry' }], size: [30, 20] },
            at: [5, 3],
        };
        const thrown = await step(room, null, by('throw'));
        //  thrown by the hub, from her hand, and fetched (build_places_physics.md)
        const ball = thrown.move as { throw: { from: string; to: [number, number] }; fetch: boolean };
        assert.equal(ball.fetch, true);
        assert.equal(ball.throw.from, `person:${Ana}`);
        const [x, z] = ball.throw.to;
        assert.ok(x < -8 && x >= -12 && z < -4 && z >= -8, `across the middle from her: ${x}, ${z}`);
        assert.ok(Math.hypot(x - 6, z - 4) > 15);
        assert.equal(thrown.values!.doing, 'fetching');
        assert.equal(thrown.wake, 8);
        const back = await step(room, thrown.keep);
        assert.deepEqual(back.move, { approach: `person:${Ana}`, pace: 'run' });
        assert.match(back.emote!, /races back to @ana/);
        assert.equal(back.values!.doing, 'sitting');
        //  from the middle of a room of no size it was told: any way, inside
        const anyway = await step(garden([ana]), null, by('throw'));
        const [ax, az] = (anyway.move as { throw: { to: [number, number] } }).throw.to;
        assert.ok(Math.abs(ax) <= 12 && Math.abs(az) <= 8 && Math.hypot(ax, az) > 7, `${ax}, ${az}`);
    });

    it("follows its keeper's place, room by room", async () => {
        const follow = await step(garden([ana]), null, by('follow'));
        assert.deepEqual(follow.move, { follow: true });
        const after = await step(garden([], { keeper: { place: 'entry' } }), follow.keep);
        assert.deepEqual(after.move, { go: 'south' });
        const stay = await step(garden([ana]), after.keep, by('stay'));
        assert.deepEqual(stay.move, { follow: false });
    });
});

describe('a mob run by the live objects', () => {
    it('one not run here stands at home, still, saying why, with nothing to do', () => {
        const clock = Date.UTC(2026, 11, 1, 12);
        const config = configWith();
        const d = dog({ program: 'f'.repeat(64) });
        const objects = {
            objects: () => [],
            resting: () => [{ object: d, running: { runs: 'static', note: "its program isn't approved here" } }],
            programs: new Map(),
            typeAt: () => null,
            typeOf: () => null,
        } as unknown as BoardObjects;
        const live = new LiveObjects({ config, objects, fetch: async () => { throw new Error('no'); }, now: () => clock }, mkdtempSync(join(tmpdir(), 'live-')));
        const world = new World(config, () => clock);
        live.mobs = new Mobs({ config, world, objects: () => [d], labelOf: () => null, things: () => [], keeperOf: () => Sysop, now: () => clock });
        const [entity, ...more] = live.entities();
        assert.equal(more.length, 0);
        assert.equal(entity?.zone, 'zone:garden', 'at its home');
        assert.ok(entity?.at, 'on a spot of its own');
        assert.equal(entity?.speed, 0);
        assert.equal(entity?.from, null);
        assert.equal(entity?.mob?.short, 'A small robot dog is sniffing around here.');
        assert.equal(entity?.runs, 'static');
        assert.equal(entity?.note, "its program isn't approved here");
        assert.deepEqual(entity?.actions, [], "not even the hub's own for its handlers");
    });

    it("isn't let go while shown still, and letting one go ends though the live model stands it again", () => {
        const clock = Date.UTC(2026, 11, 1, 12);
        const config = configWith();
        const d = dog({ program: 'f'.repeat(64) });
        let still: typeof d[] = [d];
        const world = new World(config, () => clock);
        const mobs = new Mobs({ config, world, objects: () => [], still: () => still, labelOf: () => null, things: () => [], keeperOf: () => Sysop, now: () => clock });
        const moves: string[] = [];
        //  as the live model does: told of a move, it builds the state
        //  again, which stands every mob it shows (here, still the dog)
        mobs.onMove(m => {
            moves.push(m.to ? 'to' : 'gone');
            mobs.standing(d);
        });
        assert.equal(mobs.standing(d)?.place, 'garden');
        moves.length = 0;
        mobs.prune();
        assert.deepEqual(moves, [], 'shown still: kept where it stands');
        //  no longer shown: let go once, and done, though the listener
        //  stands it again (it looped for good when this walked the map
        //  being added to)
        still = [];
        mobs.prune();
        assert.deepEqual(moves, ['gone', 'to']);
    });

    it("its program's moves and emotes go through the hub's checks", async () => {
        const Dir = new URL('../../../programs/pet/', import.meta.url);
        const wasm = readFileSync(new URL('pet.wasm', Dir));
        const sha = createHash('sha256').update(wasm).digest('hex');
        let clock = Date.UTC(2026, 11, 1, 12);
        const config = configWith();
        const d = dog({ program: sha });
        const checked = checkProgram(wasm);
        const actions = [{ name: 'pet', label: 'Pet', args: {}, who: 'here' as const }];
        const objects = {
            objects: () => [d],
            programs: new Map([[sha, { values: 'pet', moreValues: [], actions, fetch: [], dataCredit: [] }]]),
            checkedProgram: () => checked,
            typeAt: () => null,
            typeOf: () => null,
        } as unknown as BoardObjects;
        const live = new LiveObjects({ config, objects, fetch: async () => { throw new Error('no'); }, now: () => clock }, mkdtempSync(join(tmpdir(), 'live-')));
        const world = new World(config, () => clock);
        world.later = (_ms, fn) => fn();
        const emotes: string[] = [];
        const mobs = new Mobs({
            config,
            world,
            objects: () => [d],
            labelOf: did => (did === Ana ? '@ana' : null),
            things: () => [],
            keeperOf: () => Sysop,
            now: () => clock,
        });
        mobs.onEmote((_, __, text) => emotes.push(text));
        live.mobs = mobs;
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        await live.update(d);
        assert.equal(mobs.standing(d)?.near, `person:${Ana}`);
        assert.deepEqual(emotes, ['The robot dog wags its tail at @ana.']);
        //  in the live model: in its place, with its words and the hub's actions for handlers
        const [entity] = live.entities();
        assert.equal(entity?.zone, 'zone:garden');
        assert.equal(entity?.near, `person:${Ana}`);
        assert.equal(entity?.mob?.short, 'A small robot dog is sniffing around here.');
        assert.deepEqual(entity?.actions.map(a => `${a.name}:${a.who}`), ['pet:here', 'home:handlers', 'go:handlers', 'reset:handlers']);
        //  petted within the minute: it comes, but its emote waits
        assert.equal(await live.use(d, 'pet', {}, { id: `person:${Ana}`, label: '@ana' }), null);
        assert.equal(emotes.length, 1);
        assert.ok(live.status(d)!.log.some(l => /emote not done: too soon/.test(l)));
        //  reset: its state as it started
        live.reset(d);
        assert.equal(live.states.get('coolbbs/dog')?.keep, null);
        clock += 1;
    });

    it('throws a real ball for it, which it runs to and picks up (build_places_physics.md)', async () => {
        const Dir = new URL('../../../programs/pet/', import.meta.url);
        const wasm = readFileSync(new URL('pet.wasm', Dir));
        const sha = createHash('sha256').update(wasm).digest('hex');
        let clock = Date.UTC(2026, 11, 6, 12);
        const config = configWith();
        const d = dog({ program: sha });
        const actions = [{ name: 'throw', label: 'Throw a ball', args: {}, who: 'here' as const }];
        const objects = {
            objects: () => [d],
            programs: new Map([[sha, { values: 'pet', moreValues: [], actions, fetch: [], dataCredit: [] }]]),
            checkedProgram: () => checkProgram(wasm),
            typeAt: () => null,
            typeOf: () => null,
        } as unknown as BoardObjects;
        const live = new LiveObjects({ config, objects, fetch: async () => { throw new Error('no'); }, now: () => clock }, mkdtempSync(join(tmpdir(), 'live-')));
        const world = new World(config, () => clock);
        const timers: { at: number; fn: () => void }[] = [];
        world.later = (ms, fn) => timers.push({ at: clock + ms, fn });
        const runTo = (t: number) => {
            clock = t;
            for (const x of timers.splice(0)) {
                if (x.at <= clock) {
                    x.fn();
                } else {
                    timers.push(x);
                }
            }
        };
        const mobs = new Mobs({ config, world, objects: () => [d], labelOf: did => (did === Ana ? '@ana' : null), things: () => [], keeperOf: () => Sysop, now: () => clock });
        live.mobs = mobs;
        world.enter(Ana);
        world.move(Ana, 'garden', null, 'test');
        await live.update(d);
        assert.equal(await live.use(d, 'throw', {}, { id: `person:${Ana}`, label: '@ana' }), null);
        const [ball] = world.thingsIn('garden');
        assert.ok(ball, 'a ball, in the garden');
        assert.equal(ball.by, `person:${Ana}`);
        const dogAt = mobs.standing(d)!;
        assert.ok(Math.hypot(dogAt.at.x - ball.at.x, dogAt.at.z - ball.at.z) < 1.5, 'the dog runs to where it lands');
        //  once both the dog and the ball are there, it's picked up
        runTo(Math.max(world.arrivesAt(dogAt), ball.landsAt) + 1);
        assert.equal(world.things.size, 0);
    });
});
