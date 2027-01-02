import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { applyEdits, Building, type BuildingState, HubActor } from '../src/building.ts';
import { freshId, lengthOf, splitAt } from '../src/building_text.ts';
import { KindSizes, proportioned } from '../src/building_ops.ts';
import { readFileSync } from 'node:fs';
import { makeConfig } from '../src/config.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { facingFrom, featuresOf, findFeature, placeByRule, whereWords } from '../src/placement.ts';
import { Registry } from '../src/registry.ts';
import { point } from '../src/space.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { Throwing } from '../src/throwing.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
import { Drafts } from '../src/drafts.ts';
import type { LiveState } from '../src/live.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const Size = { x: 10, z: 8 };

describe('reading what builders type', () => {
    it('splits a thing from where it goes, and reads lengths, ways and ids', () => {
        assert.deepEqual(splitAt('"reading chair" by the fireplace'), { head: 'reading chair', tail: 'the fireplace', up: false });
        assert.deepEqual(splitAt('armchair near north wall'), { head: 'armchair', tail: 'north wall', up: false });
        assert.deepEqual(splitAt('lamp next to the stage up'), { head: 'lamp', tail: 'the stage', up: true });
        assert.deepEqual(splitAt('armchair'), { head: 'armchair', tail: '', up: false });
        assert.equal(lengthOf('12 m'), 12);
        assert.equal(Math.round(lengthOf('30 ft')! * 100) / 100, 9.14);
        assert.equal(Math.round(lengthOf('10', 'imperial')! * 100) / 100, 3.05);
        assert.equal(lengthOf('10', 'metric'), 10);
        assert.equal(lengthOf('far'), null);
        assert.equal(lengthOf('900 m'), null);
        assert.equal(facingFrom('north'), 0);
        assert.equal(facingFrom('sw'), 225);
        assert.equal(facingFrom('45 degrees'), 45);
        assert.equal(facingFrom('sideways'), null);
        assert.equal(freshId('The Reading Room', new Set()), 'reading-room');
        assert.equal(freshId('The Reading Room', new Set(['reading-room'])), 'reading-room-2');
    });
});

describe('placing by rule, and features', () => {
    const features = featuresOf(Size, { 'exit:north': point(0, -3.6), 'leaf:coolbbs': point(-2, 0) }, { fireplace: point(3, 2) });

    it('names walls, corners, the middle, exits, boards and named spots, as people write them', () => {
        assert.equal(findFeature(features, 'north')!.name, 'the north wall');
        assert.equal(findFeature(features, 'the north exit')!.kind, 'exit');
        assert.equal(findFeature(features, 'exit north')!.kind, 'exit');
        assert.equal(findFeature(features, 'NE')?.name ?? null, null);
        assert.equal(findFeature(features, 'northeast')!.name, 'the northeast corner');
        assert.equal(findFeature(features, 'centre')!.name, 'the middle');
        assert.equal(findFeature(features, 'the fire')!.name, 'the fireplace');
        assert.equal(findFeature(features, 'coolbbs')!.kind, 'board');
        assert.equal(findFeature(features, 'the moon'), null);
    });

    it('puts a seat against a wall facing the room, a sign on a wall, and keeps things apart', () => {
        const seat = placeByRule('seat', Size, findFeature(features, 'east wall')!, []);
        assert.deepEqual([seat.at.x, seat.at.z, seat.facing], [4.5, 0, 270]);
        const sign = placeByRule('sign', Size, findFeature(features, 'north wall')!, []);
        assert.deepEqual([sign.at.x, sign.at.z, sign.at.y, sign.facing], [0, -3.95, 1.6, 180]);
        //  a sign put by something hangs on the wall nearest it
        const signByFire = placeByRule('sign', Size, findFeature(features, 'fireplace')!, []);
        assert.equal(signByFire.facing, 0, 'on the south wall, nearest');
        //  a second seat by the same wall goes beside the first, not on it
        const second = placeByRule('seat', Size, findFeature(features, 'east wall')!, [seat.at]);
        assert.ok(Math.hypot(second.at.x - seat.at.x, second.at.z - seat.at.z) >= 0.8);
        //  by a named spot: a step towards the middle, facing it
        const byFire = placeByRule('seat', Size, findFeature(features, 'fireplace')!, []);
        assert.ok(Math.hypot(byFire.at.x, byFire.at.z) < Math.hypot(3, 2));
        assert.equal(byFire.facing % 15, 0);
    });

    it('says where a thing is by the features', () => {
        const w = whereWords(point(4.25, 0), 270, features);
        assert.deepEqual(w.by, { relation: 'against', feature: 'the east wall' });
        assert.equal(w.faces.way, 'west');
        const byFire = whereWords(point(2.5, 1.5), 225, features);
        assert.deepEqual(byFire.by, { relation: 'by', feature: 'the fireplace' });
    });
});

//  sets for these tests: people by DID, and the signed-in
function inAny(p: GroupPerson, sets: readonly GroupSet[]): boolean {
    return sets.some(s => ('person' === s.kind && s.did === p.did) || ('builtin' === s.kind && 'signed-in' === s.group && !!p.did));
}

function made() {
    const config = makeConfig({
        space: {
            enabled: true,
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                { id: 'garden', title: 'The Garden', size: [10, 8], owners: [Ana] },
            ],
        },
    });
    const registry = new Registry(':memory:', config.registration);
    const store = new WorldStore(registry.db, () => Date.UTC(2026, 11, 10));
    const world = new World(store.configFor(config));
    //  walking through a door at once
    world.later = (_ms, fn) => fn();
    const rights = new BuildRights({ store, config, inAny, isAdmin: () => false });
    let changes = 0;
    const drafts = new Drafts(registry.db, () => Date.UTC(2026, 11, 10));
    //  lines told to people, and runs waiting to be told
    const told: [string, string][] = [];
    //  build mode as each person's views were told it
    const modes: [string, BuildingState][] = [];
    let waiting: (() => void)[] = [];
    const building = new Building({
        drafts,
        config,
        store,
        rights,
        world,
        strings: Strings.fromDir(LocalesDir),
        changed: () => changes++,
        tell: (did, line) => told.push([did, line('en')]),
        nameOf: did => (did === Ana ? '@ana' : '@ben'),
        later: (_ms, fn) => waiting.push(fn),
        building: (did, state) => modes.push([did, state('en')]),
    });
    const quiet = () => {
        const now = waiting;
        waiting = [];
        now.forEach(fn => fn());
    };
    //  places dug in drafts, as the site wires them
    world.mayEnter = (did, placeId) => (world.place(placeId)?.draftOf && !building.maySee(did, placeId) ? "That place is in someone's draft." : null);
    world.ownExits = (did, placeId) => building.ownExits(did, placeId);
    world.waysBy = placeId => building.waysBy(placeId);
    return { building, world, store, registry, drafts, changes: () => changes, told, quiet, modes };
}

describe('building in text (step 3a)', () => {
    it("lets a place's builders make, move, turn, write, rename and remove things, saying where each went", async () => {
        const { building, world, store, changes } = made();
        world.enter(Ana);
        assert.match(await building.say(Ana, '/make seat "armchair"'), /can't build in The Entryway/);
        world.go(Ana, 'north');
        const made1 = await building.say(Ana, '/make seat "armchair" by the east wall', 'en-gb', 'metric');
        assert.equal(made1, 'An armchair (i1) now stands against the east wall, facing the middle.');
        assert.equal(changes(), 1);
        assert.equal(store.byId('i1')!.data.rough, true);
        assert.match(await building.say(Ana, '/feature "fireplace"'), /This spot is now "fireplace"/);
        assert.match(await building.say(Ana, '/turn armchair to the fireplace'), /The armchair now faces the fireplace\./);
        assert.match(await building.say(Ana, '/make sign welcome on the north wall'), /A welcome \(i2\) now hangs on the north wall\./);
        assert.equal(await building.say(Ana, '/write welcome Mind the cat.'), 'The sign now reads: Mind the cat.');
        assert.match(await building.say(Ana, '/rename it "the notice"'), /The welcome is now called "the notice"/);
        //  the live model's things, with their words for the text views
        const seen = building.entities();
        assert.deepEqual(seen.map(e => [e.id, e.kind, e.title, e.zone]), [
            ['built:i1', 'seat', 'armchair', 'zone:garden'],
            ['built:i2', 'sign', 'the notice', 'zone:garden'],
        ]);
        assert.match(seen[1]!.said, /hangs on the north wall\. It reads: Mind the cat\./);
        assert.match(await building.say(Ana, '/remove armchair'), /The armchair is gone/);
        assert.match(await building.say(Ana, '/undo'), /Undone/);
        assert.ok(store.byId('i1'), 'back, under its own id');
        assert.match(await building.say(Ana, '/make table x'), /no kind "table"/);
        assert.match(await building.say(Ana, '/move armchair to the moon'), /nothing here called "the moon"/);
    });

    it('a thing that takes people somewhere: set by who builds in both places, gone by, and out beside what leads back', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration "crystal ball"');
        const ball = () => building.entities().find(e => 'crystal ball' === e.title)!;
        assert.match(await building.say(Ana, '/takes crystal ball'), /\/takes THING to PLACE/);
        assert.match(await building.say(Ana, '/takes crystal ball to atlantis'), /atlantis/);
        assert.match(await building.say(Ana, '/takes crystal ball to garden'), /takes people to another place/);
        //  the entryway isn't one she builds in
        assert.match(await building.say(Ana, '/takes crystal ball to entry'), /can't build in The Entryway/);
        assert.equal(ball().takes, undefined);
        assert.deepEqual(world.waysBy('garden'), []);
        //  (as an owner of both would)
        const i = store.byId('i1')!;
        store.update('i1', 'garden', { ...i.data, takes: 'entry' }, Ana, 'test');
        assert.deepEqual(ball().takes, { place: 'zone:entry', title: 'The Entryway' });
        assert.match(ball().said, /It takes you to The Entryway: \/go crystal ball\./);
        assert.match(await building.say(Ana, '/takes crystal ball with a fade'), /goes to The Entryway, with a fade/);
        assert.equal(ball().takes!.by, 'fade');
        assert.match(world.go(Ana, 'atlantis')!, /crystal ball/, 'among the ways out');
        //  by its id, as the map asks; not where one may not go
        const may = world.mayEnter;
        world.mayEnter = () => 'Not you.';
        assert.equal(world.go(Ana, 'built:i1'), 'Not you.');
        world.mayEnter = may;
        assert.equal(world.go(Ana, 'built:i1'), null);
        assert.equal(world.where.get(Ana)!.place, 'entry');
        //  moving off before one is taken calls it off
        world.go(Ana, 'north');
        const later: (() => void)[] = [];
        world.later = (_ms, fn) => later.push(fn);
        assert.equal(world.go(Ana, 'crystal'), null);
        world.walk(Ana, 3, 3);
        later.forEach(fn => fn());
        assert.equal(world.where.get(Ana)!.place, 'garden');
        world.later = (_ms, fn) => fn();
        assert.match(await building.say(Ana, '/takes crystal ball nowhere'), /takes nobody anywhere/);
        assert.equal(ball().takes, undefined);
    });

    it('reads the world as few times for many things as for one: it is worked out at every step anyone takes', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const reads = () => {
            const was = store.instances.bind(store);
            let n = 0;
            store.instances = (place?: string) => (n++, was(place));
            const seen = building.entities();
            store.instances = was;
            return { n, seen };
        };
        await building.say(Ana, '/make seat "armchair" by the east wall');
        const one = reads();
        for (let i = 0; i < 12; i++) {
            await building.say(Ana, `/make seat "stool ${i}"`);
        }
        const many = reads();
        assert.equal(many.seen.length, 13);
        assert.equal(many.n, one.n);
        //  and what changed since is there the next time
        await building.say(Ana, '/rename armchair "throne"');
        assert.ok(reads().seen.some(e => 'throne' === e.title));
    });

    it('digs a place with the way back, resizes, and the world has it at once', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const dug = await building.say(Ana, '/dig east "The Shed" 5 by 4', 'en-gb', 'metric');
        assert.equal(dug, 'You dig east: The Shed (5 m by 4 m) lies beyond the new east exit.');
        assert.ok(world.place('shed'));
        assert.deepEqual(world.place('shed')!.exits.map(e => [e.name, e.to]), [['west', 'garden']]);
        assert.deepEqual(world.place('shed')!.owners, [Ana], "the place it was dug from's owners");
        assert.equal(store.history('shed')[0]!.by, Ana);
        assert.match(await building.say(Ana, '/size here 12 by 9', 'en-gb', 'metric'), /The Garden is now 12 m by 9 m\./);
        assert.deepEqual(world.place('garden')!.size, { x: 12, z: 9 });
        //  in feet for someone who uses them
        assert.match(await building.say(Ana, '/size here 30 by 30', 'en', 'imperial'), /30 ft by 30 ft/);
        //  undone: the Garden as it was before that
        assert.match(await building.say(Ana, '/undo'), /Undone/);
        assert.deepEqual(world.place('garden')!.size, { x: 12, z: 9 });
    });

    it("lets a place's owners set its house rules, and anyone /agree (H48 step 7)", async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/houserules'), /The Garden has no house rules/);
        assert.match(await building.say(Ben, '/houserules Be kind.'), /Only The Garden's owners set its house rules/);
        assert.match(await building.say(Ana, '/houserules "Be kind. No spam."'), /The Garden's house rules are now: Be kind\. No spam\./);
        assert.equal(world.place('garden')!.houseRules, 'Be kind. No spam.');
        assert.match(await building.say(Ben, '/houserules'), /The Garden's house rules: Be kind\. No spam\./);
        assert.match(await building.say(Ana, '/houserules none'), /The Garden has no house rules now/);
        assert.equal(world.place('garden')!.houseRules, undefined);
        assert.match(await building.say(Ben, '/agree'), /no house rules waiting/);
        world.go(Ana, 'south');
        assert.match(await building.say(Ana, '/houserules Be kind.'), /where everyone arrives/);
        building.deps.agree = () => "You agreed to The Garden's house rules.";
        assert.equal(await building.say(Ben, '/agree'), "You agreed to The Garden's house rules.");
    });

    it('lets a spectator look and play, but not build or draft (H48 step 6)', async () => {
        const { building, world } = made();
        building.deps.spectator = did => (did === Ana ? 'You can look and play on this hub, but not build.' : null);
        world.enter(Ana);
        world.go(Ana, 'north');
        assert.equal(await building.say(Ana, '/make seat stool'), 'You can look and play on this hub, but not build.');
        assert.equal(await building.say(Ana, '/draft'), 'You can look and play on this hub, but not build.');
        assert.match(await building.say(Ana, '/features'), /the north wall/, 'looking stays');
        building.deps.spectator = () => null;
        assert.match(await building.say(Ana, '/make seat stool'), /A stool \(i1\) now/);
    });

    it('keeps out those who may not build, says why, and lets owners name builders', async () => {
        const { building, world } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/make seat stool'), /can't build in The Garden/);
        assert.match(await building.say(Ben, '/build'), /can't build in The Garden/);
        assert.match(await building.say(Ben, '/builders'), /Only The Garden's owners/);
        world.enter(Ana);
        world.go(Ana, 'north');
        assert.match(await building.say(Ana, `/builders ${Ben}`), new RegExp(`The Garden's builders: ${Ben}`));
        //  its moderators (H48 step 4), named by its owners alone
        assert.match(await building.say(Ben, '/moderators'), /Only The Garden's owners say who moderates here/);
        assert.match(await building.say(Ana, `/moderators ${Ben}`), new RegExp(`The Garden's moderators: ${Ben}\\. They may kick`));
        assert.match(await building.say(Ana, '/moderators none'), /The Garden's moderators: none/);
        assert.match(await building.say(Ben, '/make seat stool'), /A stool \(i1\) now/);
        //  the features anyone may list
        assert.match(await building.say(Ben, '/features'), /the north wall, .*the middle/);
    });
});

describe('the edit API (space.edit v1, step 4a)', () => {
    it('makes, moves, turns, sets and removes by structured edits: exact where told, rough near a feature', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const r1 = await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 1.234, z: -2 }, facing: 370 });
        assert.deepEqual({ ok: r1.ok, code: r1.code, ids: r1.ids }, { ok: true, code: 'build.made', ids: ['i1'] });
        assert.match(r1.said, /A stool \(i1\) now/);
        const i1 = store.byId('i1')!.data;
        assert.deepEqual([i1.at, i1.facing, i1.rough], [{ x: 1.23, y: 0, z: -2 }, 10, undefined], 'exact, not rough');
        //  kept inside the walls (the Garden is 10 by 8)
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 40, z: 0 } });
        assert.ok((store.byId('i1')!.data.at as { x: number }).x < 5);
        //  near a feature: by the rules, and rough
        const r2 = await building.edit(Ana, { op: 'move', thing: 'i1', near: 'the east wall' });
        assert.equal(r2.code, 'build.moved');
        assert.equal(store.byId('i1')!.data.rough, true);
        //  placed by hand again: exact once more
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 0, z: 0 } });
        assert.equal(store.byId('i1')!.data.rough, undefined);
        const r3 = await building.edit(Ana, { op: 'move', thing: 'i1', facing: 90 });
        assert.deepEqual([r3.ok, r3.code, store.byId('i1')!.data.facing], [true, 'build.turned', 90]);
        const r4 = await building.edit(Ana, { op: 'set', thing: 'i1', title: 'bench', description: 'Worn smooth.' });
        assert.deepEqual([r4.code, store.byId('i1')!.data.title, store.byId('i1')!.data.description], ['build.renamed', 'bench', 'Worn smooth.']);
        //  only signs are written on
        const r5 = await building.edit(Ana, { op: 'set', thing: 'i1', text: 'Hello' });
        assert.deepEqual([r5.ok, r5.code], [false, 'build.write.notSign']);
        //  another like it: beside it, facing as it does, under the next number
        await building.edit(Ana, { op: 'facts', thing: 'i1', colour: 'red', seats: [{ at: { x: 0, y: 0.4, z: 0 } }] });
        const c = await building.edit(Ana, { op: 'clone', thing: 'i1' });
        assert.deepEqual([c.ok, c.code, c.ids], [true, 'build.cloned', ['i2']]);
        const [was, copy] = [store.byId('i1')!.data, store.byId('i2')!.data];
        assert.deepEqual([copy.title, copy.facing, copy.description, copy.colour, copy.seats], ['bench 2', 90, 'Worn smooth.', was.colour, was.seats]);
        const [p, q] = [was.at, copy.at] as { x: number; z: number }[];
        assert.ok(Math.abs(q!.x - p!.x) < 0.01 && q!.z - p!.z > 0.4, 'to its right: south, facing east');
        assert.equal((await building.edit(Ana, { op: 'clone', thing: 'i2', at: { x: 1, z: 1 }, facing: 0 })).ok, true);
        assert.deepEqual([store.byId('i3')!.data.title, store.byId('i3')!.data.at, store.byId('i3')!.data.facing], ['bench 3', { x: 1, y: 0, z: 1 }, 0]);
        assert.equal((await building.edit(Ana, { op: 'undo' })).ok, true);
        assert.equal(store.byId('i3'), null, 'undone, it is gone');
        assert.match(await building.say(Ana, '/clone bench 2'), /A copy of the bench 2, "bench 3" \(i\d+\)/i);
        assert.equal((await building.edit(Ana, { op: 'clone', thing: 'i99' })).code, 'build.thing.unknown');
        assert.equal((await building.edit(Ben, { op: 'clone', thing: 'i1' })).ok, false, 'a builder of the place only');
        const r6 = await building.edit(Ana, { op: 'remove', thing: 'i1' });
        assert.deepEqual([r6.ok, r6.code], [true, 'build.removed']);
        const r7 = await building.edit(Ana, { op: 'undo' });
        assert.deepEqual([r7.ok, r7.code], [true, 'build.undone']);
    });

    it('refuses with a code: edits it cannot read, ops it does not know, and what the builder may not do', async () => {
        const { building, world } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.deepEqual(pick(await building.edit(Ben, { op: 'make', kind: 'seat' })), [false, 'build.mayNot']);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'fly' })), [false, 'edit.op.unknown']);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'make', at: { x: 'a', z: 0 } })), [false, 'edit.bad']);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'make', version: 2 })), [false, 'edit.version']);
        assert.deepEqual(pick(await building.edit(Ben, 'make')), [false, 'edit.bad']);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'status' })), [true, 'build.status.not']);
        world.enter(Ana);
        world.go(Ana, 'north');
        assert.deepEqual(pick(await building.edit(Ana, { op: 'move', thing: 'i99', facing: 0 })), [false, 'build.thing.unknown']);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'make', kind: 'table' })), [false, 'build.kind.unknown']);
    });

    it('drafts and digs through edits too, with the ids of what was made', async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        assert.deepEqual(pick(await building.edit(Ana, { op: 'draft' })), [true, 'draft.started']);
        const made1 = await building.edit(Ana, { op: 'make', kind: 'light', at: { x: 0, y: 2.5, z: 0 } });
        assert.equal(made1.code, 'build.made');
        const dug = await building.edit(Ana, { op: 'dig', exit: 'east', title: 'The Shed', x: 5, z: 4 });
        assert.deepEqual([dug.ok, dug.ids], [true, ['shed']]);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'share', sets: [Ben] })), [true, 'draft.shared']);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'keep', which: 'mine', name: 'x' })), [false, 'draft.keep.unknown']);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'publish' })), [true, 'draft.published']);
        assert.ok(world.place('shed'));
    });

    it("keeps a draft's edits in it when two come at once, whoever's place it is", async () => {
        const { building, world, store } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.deepEqual(pick(await building.edit(Ben, { op: 'draft' })), [true, 'draft.started']);
        //  the first ends while the second waits to read its line
        const both = [building.edit(Ben, { op: 'make', kind: 'light', at: { x: 0, y: 2.5, z: 0 } }), building.say(Ben, '/make seat')];
        await Promise.all(both);
        assert.equal(store.instances().filter(i => 'garden' === i.place).length, 0, "nothing in Ana's garden itself");
        //  and Ana's own edit after goes to the garden, not to a draft left behind
        world.enter(Ana);
        world.go(Ana, 'north');
        assert.equal(pick(await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 0, z: 0 } }))[0], true);
        assert.equal(store.instances().filter(i => 'garden' === i.place).length, 1);
    });

    it('undoes one edit at a time though a run is kept as one version, until someone else edits', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 1, z: 0 } });
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 2, z: 0 } });
        assert.match(store.history('garden')[0]!.note, /^made stool \(seat\) \(and 2 more\)$/);
        assert.equal(pick(await building.edit(Ana, { op: 'undo' }))[1], 'build.undone');
        assert.equal((store.byId('i1')!.data.at as { x: number }).x, 1);
        assert.equal(pick(await building.edit(Ana, { op: 'undo' }))[1], 'build.undone');
        assert.equal((store.byId('i1')!.data.at as { x: number }).x, 0);
        //  Ben builds here too now; after his edit, hers can't be undone
        await building.say(Ana, `/builders ${Ben}`);
        world.enter(Ben);
        world.go(Ben, 'north');
        await building.edit(Ben, { op: 'move', thing: 'i1', facing: 90 });
        assert.equal(pick(await building.edit(Ana, { op: 'undo' }))[1], 'build.undo.since');
        assert.ok(store.byId('i1'));
    });

    it('does again what was taken back, one at a time, till something new is changed, and says what each would do', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'mode', on: true });
        const go = (op: Record<string, unknown>) => building.edit(Ana, op);
        const x = () => (store.byId('i1')?.data.at as { x: number } | undefined)?.x;
        assert.deepEqual(building.buildingOf(Ana).undoing, {});
        assert.deepEqual((await go({ op: 'make', kind: 'seat', title: 'stool', at: { x: 0, z: 0 } })).undoing, { undo: 'making stool' });
        assert.deepEqual((await go({ op: 'move', thing: 'i1', at: { x: 1, z: 0 } })).undoing, { undo: 'moving stool' });
        const back = await go({ op: 'undo' });
        assert.deepEqual([back.said, back.undoing, x()], ['Undone: moving stool.', { undo: 'making stool', redo: 'moving stool' }, 0]);
        assert.deepEqual((await go({ op: 'undo' })).undoing, { redo: 'making stool' });
        assert.equal(x(), undefined);
        assert.equal((await go({ op: 'undo' })).code, 'build.undo.none');
        assert.deepEqual([(await go({ op: 'redo' })).code, x()], ['build.redone', 0]);
        assert.match(await building.say(Ana, '/redo'), /Done again: moving stool/);
        assert.equal(x(), 1);
        assert.equal((await go({ op: 'redo' })).code, 'build.redo.none');
        assert.deepEqual((await go({ op: 'move', thing: 'i1', facing: 90 })).undoing, { undo: 'turning stool' });
        await go({ op: 'undo' });
        //  something new: what was taken back can't be done again
        await go({ op: 'undo' });
        assert.deepEqual((await go({ op: 'set', thing: 'i1', title: 'bench' })).undoing, { undo: 'changing bench' });
        assert.equal((await go({ op: 'redo' })).code, 'build.redo.none');
        //  several, and removing
        await go({ op: 'make', kind: 'seat', title: 'chair', at: { x: 2, z: 0 } });
        assert.deepEqual((await go({ op: 'group', act: 'remove', things: ['i1', 'i2'] })).undoing, { undo: 'removing 2 things' });
        await go({ op: 'undo' });
        assert.equal(store.instances('garden').length, 2);
        await go({ op: 'redo' });
        assert.equal(store.instances('garden').length, 0);
        await go({ op: 'undo' });
        //  not over what someone else has changed since
        store.update('i1', 'garden', { ...store.byId('i1')!.data, description: 'Oak.' }, Ben, 'described');
        assert.equal((await go({ op: 'redo' })).code, 'build.redo.since');
        assert.equal(store.byId('i1')!.data.description, 'Oak.');
    });

    it("takes back a place's own change, and does it again, leaving other places as they are now", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/size here 12 by 9', 'en-gb', 'metric');
        const config = building.deps.config;
        const raws = store.rawPlaces() as Record<string, unknown>[];
        const other = raws.find(r => 'garden' !== r.id)!;
        store.importPlaces(config, raws.map(r => (r === other ? { ...r, description: 'Changed since.' } : r)), Ben, 'described');
        const now = () => (store.rawPlaces() as Record<string, unknown>[]).find(r => r.id === other.id)!.description;
        assert.match(await building.say(Ana, '/undo'), /Undone: changing the place/);
        assert.notDeepEqual(world.place('garden')!.size, { x: 12, z: 9 });
        assert.equal(now(), 'Changed since.');
        await building.say(Ana, '/redo');
        assert.deepEqual(world.place('garden')!.size, { x: 12, z: 9 });
        assert.equal(now(), 'Changed since.');
        //  a place dug: gone, and back, with its door
        await building.say(Ana, '/dig east "The Shed" 5 by 4');
        await building.say(Ana, '/undo');
        assert.ok(!world.place('shed') && !world.place('garden')!.exits.some(e => 'shed' === e.to));
        await building.say(Ana, '/redo');
        assert.ok(world.place('shed') && world.place('garden')!.exits.some(e => 'shed' === e.to));
    });

    it('takes back and does again several changes in a draft, but not over another builder of it', async () => {
        const { building, world } = made();
        for (const who of [Ana, Ben]) {
            world.enter(who);
            world.go(who, 'north');
        }
        const code = async (who: string, line: string) => (await building.edit(who, { op: line })).code;
        const at = (who: string) => building.overlay(who, { entities: [], presence: [], groups: [], links: [] }).entities.filter(e => 'built' === e.type).map(e => (e as unknown as { at: { x: number } }).at.x);
        await building.say(Ana, '/draft');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'move', thing: 'd1', at: { x: 1, z: 0 } });
        await building.edit(Ana, { op: 'move', thing: 'd1', at: { x: 2, z: 0 } });
        assert.deepEqual([await code(Ana, 'undo'), await code(Ana, 'undo'), at(Ana)], ['build.undone', 'build.undone', [0]]);
        assert.deepEqual([await code(Ana, 'undo'), at(Ana)], ['build.undone', []]);
        assert.deepEqual([await code(Ana, 'redo'), await code(Ana, 'redo'), at(Ana)], ['build.redone', 'build.redone', [1]]);
        await building.say(Ana, `/team ${Ben}`);
        assert.equal((await building.edit(Ben, { op: 'move', thing: 'd1', at: { x: -2, z: 0 } })).ok, true);
        assert.deepEqual([await code(Ana, 'undo'), await code(Ana, 'redo'), at(Ana)], ['build.undo.since', 'build.redo.since', [-2]]);
        //  Ben may take back his own
        assert.deepEqual([await code(Ben, 'undo'), at(Ana)], ['build.undone', [1]]);
        //  the draft thrown away: nothing of it is left to take back
        await building.say(Ana, '/discard');
        assert.equal(await code(Ana, 'undo'), 'build.undo.none');
    });

    it("tells the room one line when a run of edits ends, a draft's only to its team, and a publish at once", async () => {
        const { building, world, told, quiet } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', at: { x: 0, z: 0 } });
        await building.say(Ana, '/turn it east');
        await building.edit(Ana, { op: 'status' });
        assert.deepEqual(told, [], 'nothing while the run goes on');
        quiet();
        assert.deepEqual(told, [[Ben, '@ana changed The Garden: 2 edits (/history lists them).']]);
        //  in a draft: Ben isn't on its team, so he isn't told
        told.length = 0;
        await building.say(Ana, '/draft');
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 1, z: 1 } });
        quiet();
        assert.deepEqual(told, []);
        await building.say(Ana, `/team ${Ben}`);
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 2, z: 1 } });
        quiet();
        assert.deepEqual(told, [[Ben, '@ana changed the draft of The Garden: 1 edit.']]);
        told.length = 0;
        await building.say(Ana, '/publish');
        assert.deepEqual(told, [[Ben, '@ana published a draft of The Garden (/history).']]);
    });

    it("says where a builder's edits would go here, for the Build button: live, a draft, or nowhere for now and why", async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.deepEqual((await building.edit(Ana, { op: 'status' })).build, { mode: 'live' }, "an owner's place");
        assert.deepEqual((await building.edit(Ben, { op: 'status' })).build, { mode: 'draft' }, 'anyone signed in may draft');
        await building.say(Ana, '/draft');
        assert.deepEqual((await building.edit(Ana, { op: 'status' })).build, { mode: 'draft' }, 'her draft open here');
        //  the hub holds as many drafts as it will
        building.deps.config.space.building.limits.draftsOnHub = 1;
        const full = await building.edit(Ben, { op: 'status' });
        assert.equal(full.build?.mode, 'full');
        assert.match(full.build?.why ?? '', /No room for drafts on this hub/);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'draft' })), [false, 'draft.hubFull']);
    });

    it("keeps build mode, tells all of one's views where edits go, follows them from place to place, and ends it", async () => {
        const { building, world, drafts, store, modes } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.equal(building.building(Ben), false);
        const on = await building.edit(Ben, { op: 'mode', on: true });
        assert.equal(building.building(Ben), true, 'others see the tool he holds');
        assert.deepEqual(pick(on), [true, 'build.mode']);
        assert.match(on.said, /first change here starts a draft of The Garden/);
        assert.deepEqual(modes.at(-1), [Ben, { on: true, mode: 'draft', place: 'zone:garden', drafting: false, said: on.said }]);
        //  his first edit begins a draft, as he may not build here for everyone
        const made1 = await building.edit(Ben, { op: 'make', kind: 'seat', at: { x: 0, z: 0 } });
        assert.equal(made1.ok, true);
        assert.equal(drafts.of(Ben).length, 1);
        assert.equal(store.instances('garden').length, 0, 'not in the world');
        assert.deepEqual([modes.at(-1)![1].mode, modes.at(-1)![1].drafting], ['draft', true], 'told it is open now');
        const told = modes.length;
        await building.edit(Ben, { op: 'move', thing: made1.ids![0], at: { x: 1, z: 0 } });
        assert.equal(modes.length, told, 'told only when it changes');
        //  an owner builds live; going where she may not, a draft would begin
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'mode', on: true });
        assert.equal(modes.at(-1)![1].mode, 'live');
        world.go(Ana, 'south');
        assert.deepEqual([modes.at(-1)![0], modes.at(-1)![1].mode, modes.at(-1)![1].place], [Ana, 'draft', 'zone:entry']);
        //  leaving the world, or the last stream closing, ends it
        world.leave(Ana);
        assert.deepEqual(modes.at(-1), [Ana, { on: false }]);
        building.streamsGone(Ben);
        assert.deepEqual(modes.at(-1), [Ben, { on: false }]);
        assert.deepEqual(building.buildingOf(Ben), { on: false });
        assert.deepEqual(pick(await building.edit(Ben, { op: 'mode', on: false })), [true, 'build.mode.off']);
    });

    it("lists a draft's clashes as data, each settled by a keep edit, and build mode counts them", async () => {
        const { building, world, store, modes } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'mode', on: true });
        await building.edit(Ana, { op: 'draft' });
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 2, z: 0 } });
        //  someone moves it meanwhile, in the world
        store.update('i1', 'garden', { ...store.byId('i1')!.data, at: { x: -2, y: 0, z: 0 } }, Ben, 'moved stool');
        await building.edit(Ana, { op: 'status' });
        assert.equal(modes.at(-1)![1].clashes, 1);
        assert.equal(modes.at(-1)![1].mayPublish, true);
        const c = await building.edit(Ana, { op: 'conflicts' });
        assert.deepEqual(c.clashes!.map(x => [x.name, x.thing]), [['stool', true]]);
        assert.match(c.clashes![0]!.mine, /stool/);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'keep', which: 'mine', name: 'stool' })), [true, 'draft.keep.mine']);
        assert.equal(modes.at(-1)![1].clashes, undefined, 'none left');
    });

    it('changes the room (4b): a door slides along its own wall, a dig opens where told, things go up', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        //  the Garden is 10 by 8; its way south is on the south wall
        const door = await building.edit(Ana, { op: 'door', name: 'south', at: { x: 3, z: -1 } });
        assert.deepEqual(pick(door), [true, 'build.door.moved']);
        const south = world.layout('garden')!.spots['exit:south']!;
        assert.equal(south.x, 3);
        assert.ok(south.z > 3, 'still on the south wall, not dragged off it');
        assert.deepEqual(pick(await building.edit(Ana, { op: 'door', name: 'nowhere', at: { x: 0, z: 0 } })), [false, 'build.exit.unknown']);
        //  dug from a point near the west wall: its door there
        const dug = await building.edit(Ana, { op: 'dig', exit: 'shed', title: 'The Shed', at: { x: -4.6, z: 1 } });
        assert.equal(dug.ok, true);
        const shed = world.layout('garden')!.spots['exit:shed']!;
        assert.ok(shed.x < -4 && Math.abs(shed.z - 1) < 0.01, 'on the west wall where it was clicked');
        //  height, typed or sent
        await building.edit(Ana, { op: 'make', kind: 'light', title: 'lamp', at: { x: 0, z: 0 } });
        const id = store.instances('garden').find(i => 'lamp' === i.data.title)!.id;
        assert.match(await building.say(Ana, '/move lamp up 2.5m', 'en', 'metric'), /The lamp now/);
        assert.equal((store.byId(id)!.data.at as { y: number }).y, 2.5);
        await building.edit(Ana, { op: 'move', thing: id, at: { x: 0, y: 99, z: 0 } });
        assert.equal((store.byId(id)!.data.at as { y: number }).y, 10, "no higher than the room's height");
    });

    it("merges a draft's doors one by one, so two people moving different doors don't clash", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'dig', exit: 'east', title: 'The Shed' });
        await building.edit(Ana, { op: 'draft' });
        await building.edit(Ana, { op: 'door', name: 'south', at: { x: 2, z: 0 } });
        //  meanwhile, in the world, the other door moves
        const raw = (store.rawPlaces() as Record<string, unknown>[]).map(r => (r.id === 'garden' ? { ...r, spots: { ...((r.spots ?? {}) as object), 'exit:east': [5, 2] } } : r));
        store.importPlaces(building.deps.config, raw, Ben, 'door east moved');
        building.reload();
        const out = await building.edit(Ana, { op: 'publish' });
        assert.deepEqual(pick(out), [true, 'draft.published']);
        const spots = world.layout('garden')!.spots;
        assert.equal(spots['exit:south']!.x, 2, 'hers');
        assert.equal(spots['exit:east']!.z, 2, 'his kept');
    });

    it("lets a visitor in build mode dig and name spots in the draft that begins, and shows them in their view", async () => {
        const { building, world } = made();
        world.enter(Ben);
        await building.edit(Ben, { op: 'mode', on: true });
        const dug = await building.edit(Ben, { op: 'dig', exit: 'shed', title: 'The Shed', at: { x: -14, z: 0 } });
        assert.deepEqual(pick(dug), [true, 'build.dug']);
        const spot = await building.edit(Ben, { op: 'feature', name: 'fireplace', at: { x: 3, z: -2 } });
        assert.deepEqual(pick(spot), [true, 'build.feature.named']);
        const empty = (): LiveState => ({ entities: [], presence: [], groups: [], links: [] });
        const real = { ...empty(), entities: [{ id: 'zone:entry', type: 'zone', exits: [{ name: 'north', to: 'zone:garden' }] }] } as unknown as LiveState;
        const seen = building.overlay(Ben, real).entities.find(e => 'zone:entry' === e.id) as unknown as { exits: { name: string }[]; features?: Record<string, unknown> };
        assert.deepEqual(seen.exits.map(e => e.name).sort(), ['north', 'shed']);
        assert.ok(seen.features?.fireplace, 'the spot in his view');
        assert.ok(building.ownExits(Ben, 'entry').some(e => 'shed' === e.name), 'and he can go through');
        //  inside the place he dug: a spot named there is in it too
        world.go(Ben, 'shed');
        assert.equal(world.where.get(Ben)?.place, 'shed');
        const inside = await building.edit(Ben, { op: 'feature', name: 'workbench', at: { x: 1, z: 1 } });
        assert.deepEqual(pick(inside), [true, 'build.feature.named']);
        assert.ok(world.place('shed')?.features?.workbench, "in the world's copy of his place, which his view is made from");
    });

    it("reads a spot's name as a phone types it, and says what it got when it can't", async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        for (const typed of ['The Shed.', 'the well', '“The Oak”', 'Ana’s corner']) {
            assert.deepEqual(pick(await building.edit(Ana, { op: 'feature', name: typed, at: { x: 1, z: 1 } })), [true, 'build.feature.named'], typed);
        }
        assert.deepEqual(Object.keys(world.place('garden')!.features ?? {}).sort(), ["ana's corner", 'oak', 'shed', 'well']);
        const bad = await building.edit(Ana, { op: 'feature', name: '\u{1F3E0} shed', at: { x: 1, z: 1 } });
        assert.deepEqual(pick(bad), [false, 'build.feature.badName']);
        assert.match(bad.said, /"\u{1F3E0} shed" can't be a spot's name/u);
    });

    it("sets a thing's facts (5b): its size, front, seats and holds, sent or typed, kept in its box", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'armchair', at: { x: 0, z: 0 } });
        const sized = await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 0.8, y: 1.004, z: 0.8 } }, 'en', 'metric');
        assert.deepEqual(pick(sized), [true, 'build.facts.size']);
        assert.match(sized.said, /The armchair is now 0.8 m wide, 1 m high and 0.8 m deep/);
        assert.deepEqual(store.byId('i1')!.data.size, { x: 0.8, y: 1, z: 0.8 });
        //  typed: width by height by depth, in cm, feet or inches
        assert.match(await building.say(Ana, '/size armchair 90 cm by 1.1 m by 85cm', 'en', 'metric'), /0\.9 m wide, 1\.1 m high and 0\.9 m deep/);
        assert.deepEqual(store.byId('i1')!.data.size, { x: 0.9, y: 1.1, z: 0.85 });
        assert.deepEqual(pick(await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 30, y: 1, z: 1 } })), [false, 'build.facts.big']);
        //  its front, a quarter turn round; 0 takes it away
        assert.deepEqual(pick(await building.edit(Ana, { op: 'facts', thing: 'i1', front: 450 })), [true, 'build.facts.front']);
        assert.equal(store.byId('i1')!.data.front, 90);
        await building.edit(Ana, { op: 'facts', thing: 'i1', front: 0 });
        assert.equal(store.byId('i1')!.data.front, undefined);
        //  seats inside its box; an empty list takes them away
        const seat = await building.edit(Ana, { op: 'facts', thing: 'i1', seats: [{ at: { x: 3, y: 0.45, z: 0 }, facing: 370 }] });
        assert.deepEqual(pick(seat), [true, 'build.facts.seats']);
        assert.deepEqual(store.byId('i1')!.data.seats, [{ at: { x: 0.55, y: 0.45, z: 0 }, facing: 10 }], 'kept to its box (a hand beyond the edge)');
        await building.edit(Ana, { op: 'facts', thing: 'i1', holds: [{ at: { x: 0, y: 1, z: -0.4 } }] });
        await building.edit(Ana, { op: 'facts', thing: 'i1', seats: [] });
        assert.equal(store.byId('i1')!.data.seats, undefined);
        assert.equal((store.byId('i1')!.data.holds as unknown[]).length, 1);
        //  in the live model, for the views
        const e = building.entities('en').find(x => 'built:i1' === x.id)!;
        assert.deepEqual([e.size, e.holds?.length], [{ x: 0.9, y: 1.1, z: 0.85 }, 1]);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'facts', thing: 'i1' })), [false, 'build.usage.facts']);
        assert.equal((await building.edit(Ana, { op: 'facts', thing: 'i1', seats: [{ at: { x: 'a' } }] } as never)).code, 'edit.bad');
    });

    it('leans a thing (5b), sent or typed, kept when it moves, and stands it level again', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'sign', title: 'notice', at: { x: 0, z: 0 } });
        const leant = await building.edit(Ana, { op: 'move', thing: 'i1', tilt: { forward: 15, side: 370 } });
        assert.deepEqual(pick(leant), [true, 'build.tilted']);
        assert.deepEqual(store.byId('i1')!.data.tilt, { forward: 15, side: 10 });
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 1, z: 1 } });
        assert.deepEqual(store.byId('i1')!.data.tilt, { forward: 15, side: 10 }, 'kept when moved');
        assert.match(await building.say(Ana, '/tilt notice back 30', 'en', 'metric'), /leans -30° forward and 10° to its right/);
        assert.match(await building.say(Ana, '/tilt notice left', 'en', 'metric'), /leans -30° forward and -15° to its right/);
        assert.match(await building.say(Ana, '/tilt notice level', 'en', 'metric'), /The notice now stands level/);
        assert.equal(store.byId('i1')!.data.tilt, undefined);
        assert.equal((await building.edit(Ana, { op: 'move', thing: 'i1', tilt: { forward: 'x' } } as never)).code, 'edit.bad');
    });

    it('copies a thing of a kit as one that follows the kit too', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'armchair', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 0.9, y: 1, z: 0.8 } });
        await building.edit(Ana, { op: 'kit', name: 'Armchair', thing: 'i1' });
        await building.edit(Ana, { op: 'facts', thing: 'i1', colour: 'red' });
        assert.equal((await building.edit(Ana, { op: 'clone', thing: 'i1' })).ok, true);
        const copy = store.byId('i2')!;
        assert.deepEqual([copy.type, copy.data.title, copy.data.size, copy.data.colour], ['kit:k1', 'armchair 2', undefined, store.byId('i1')!.data.colour]);
    });

    it('makes a kit of a thing (5c): more made from it follow it, at its named sizes, unless they changed that part', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'armchair', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 0.9, y: 1, z: 0.8 }, holds: [{ at: { x: 0, y: 1, z: -0.3 } }] });
        const kit = await building.edit(Ana, { op: 'kit', name: 'Armchair', thing: 'i1' });
        assert.deepEqual(pick(kit), [true, 'build.kit.made']);
        //  the thing now follows the kit, keeping only its place
        const i1 = store.byId('i1')!;
        assert.equal(i1.type, 'kit:k1');
        assert.deepEqual([i1.data.title, i1.data.size, i1.data.holds], [undefined, undefined, undefined]);
        assert.deepEqual(store.kit('k1')!.data.from, { thing: 'i1', place: 'garden', version: store.versionOf('garden') - 1 }, 'where it was made from, witnessed');
        //  typed by its name; told to views in build mode, for the palette
        assert.match(await building.say(Ana, '/make armchair by the east wall', 'en', 'metric'), /An armchair \(i2\) now stands/);
        assert.equal(store.byId('i2')!.type, 'kit:k1');
        const e2 = () => building.entities('en').find(x => 'built:i2' === x.id)!;
        assert.deepEqual([e2().kit, e2().size, e2().holds?.length, e2().kind], ['armchair', { x: 0.9, y: 1, z: 0.8 }, 1, 'seat']);
        //  a named size, and one made at it
        assert.match(await building.say(Ana, '/kit armchair size small 50 cm by 80 cm by 50 cm', 'en', 'metric'), /now comes small: 0\.5 m wide, 0\.8 m high/);
        const small = await building.edit(Ana, { op: 'make', kit: 'armchair', sized: 'small', at: { x: 2, z: 2 } });
        assert.deepEqual(pick(small), [true, 'build.made']);
        const e3 = () => building.entities('en').find(x => 'built:i3' === x.id)!;
        assert.deepEqual([e3().sized, e3().size], ['small', { x: 0.5, y: 0.8, z: 0.5 }]);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'make', kit: 'armchair', sized: 'huge', at: { x: 1, z: 1 } })), [false, 'build.kit.sizeUnknown']);
        //  one changed itself keeps its own; the rest follow a change to the kit
        await building.edit(Ana, { op: 'facts', thing: 'i2', size: { x: 1.5, y: 1, z: 0.8 } });
        assert.deepEqual(store.byId('i2')!.data.size, { x: 1.5, y: 1, z: 0.8 });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 1, y: 1.2, z: 0.9 } });
        const updated = await building.edit(Ana, { op: 'kit', name: 'armchair', thing: 'i1' });
        assert.deepEqual(pick(updated), [true, 'build.kit.updated']);
        assert.match(updated.said, /3 things follow it/);
        assert.equal(store.byId('i1')!.data.size, undefined, 'follows it again');
        assert.deepEqual([e2().size, e3().size], [{ x: 1.5, y: 1, z: 0.8 }, { x: 0.5, y: 0.8, z: 0.5 }]);
        //  taking away what the kit has keeps it away
        await building.edit(Ana, { op: 'facts', thing: 'i3', holds: [] });
        assert.equal(e3().holds, undefined);
        assert.equal(building.entities('en').find(x => 'built:i1' === x.id)!.holds?.length, 1);
        //  listed; undone; refused to others; and of its own kind only
        assert.match(await building.say(Ana, '/kits'), /Kits: armchair \(seat: small\)/);
        assert.match(await building.say(Ana, '/kit armchair'), /a seat, made by @ana; 3 things made from it\. Sizes: small \(0\.5 × 0\.8 × 0\.5 m\)/);
        await building.edit(Ana, { op: 'make', kind: 'sign', title: 'notice', at: { x: -2, z: 0 } });
        assert.deepEqual(pick(await building.edit(Ana, { op: 'kit', name: 'armchair', thing: 'i4' })), [false, 'build.kit.kind']);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'kit', name: 'Bad/Name', thing: 'i4' })), [false, 'build.kit.badName']);
        //  taken away: what was made from it keeps its shape, as plain seats
        const gone = await building.edit(Ana, { op: 'kit', name: 'armchair', remove: true });
        assert.deepEqual(pick(gone), [true, 'build.kit.removed']);
        assert.equal(store.kit('k1'), null);
        const baked = store.byId('i3')!;
        assert.deepEqual([baked.type, baked.data.title, baked.data.size, baked.data.sized, baked.data.holds], ['kind:seat', 'armchair', { x: 0.5, y: 0.8, z: 0.5 }, undefined, []]);
        assert.match(await building.say(Ana, '/kits'), /no kits yet/);
    });

    it('undoes making a kit: the thing back as it was, the kit gone', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'light', title: 'lamp', at: { x: 0, z: 0 } });
        await building.say(Ana, '/kit lamp from lamp');
        assert.equal(store.byId('i1')!.type, 'kit:k1');
        assert.match(await building.say(Ana, '/undo'), /Undone/);
        assert.deepEqual([store.byId('i1')!.type, store.byId('i1')!.data.title, store.kit('k1')], ['kind:light', 'lamp', null]);
    });

    it("keeps a kit made in a draft there: its builder's to make from, published or discarded with it", async () => {
        const { building, world, store } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ben, '/draft');
        await building.say(Ben, '/make seat stool by the east wall');
        assert.match(await building.say(Ben, '/kit stool from stool'), /The stool is now the kit "stool"/);
        assert.equal(store.kit('k1')!.draft, `${Ben} garden`);
        assert.match(await building.say(Ben, '/kits'), /stool \(seat, in your draft\)/);
        assert.match(await building.say(Ana, '/kits'), /no kits yet/, 'unseen outside it');
        assert.match(await building.say(Ana, '/make stool'), /no kind "stool"/);
        assert.match(await building.say(Ben, '/make stool by the west wall'), /A stool \(d2\) now stands/);
        await building.say(Ben, '/discard');
        assert.equal(store.kit('k1'), null, 'gone with the draft');
        //  again, published by an owner on its team
        await building.say(Ben, '/draft');
        await building.say(Ben, '/make seat stool by the east wall');
        await building.say(Ben, '/kit stool from stool');
        await building.say(Ben, '/make stool by the west wall');
        await building.say(Ben, `/team ${Ana}`);
        assert.match(await building.say(Ana, '/publish'), /now The Garden for everyone/);
        const kit = store.kits()[0]!;
        assert.deepEqual([kit.name, kit.draft], ['stool', null]);
        assert.deepEqual(store.instances('garden').map(i => i.type), [`kit:${kit.id}`, `kit:${kit.id}`]);
        assert.match(await building.say(Ana, '/kits'), /Kits: stool \(seat\)/);
        //  Ben's: Ana, not an admin, may make from it but not change it
        assert.match(await building.say(Ana, '/make stool by the north wall'), /A stool \(i\d+\) now stands/);
        assert.match(await building.say(Ana, '/kit stool remove'), /is @ben's: only they and the hub's admins change it/);
    });

    it("lets a place's owners say what typing may do there (5c): all, kits only, or nothing that places or shapes things", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ana, '/build rules'), /In The Garden, typing may do all it can/);
        await building.say(Ana, '/make seat armchair by the east wall');
        await building.say(Ana, '/kit armchair from armchair');
        assert.match(await building.say(Ben, '/build rules exact'), /Only The Garden's owners say what typing may do/);
        assert.match(await building.say(Ana, '/build rules sideways'), /\/build rules says what typing may do here/);
        const set = await building.edit(Ana, { op: 'rules', rule: 'kits' });
        assert.deepEqual(pick(set), [true, 'build.rules.set']);
        assert.deepEqual((store.rawPlaces() as { id: string; rules?: unknown }[]).find(p => 'garden' === p.id)!.rules, { text: 'kits' });
        assert.match(await building.say(Ana, '/make seat stool'), /In The Garden, typing makes only kits \(armchair\)/);
        assert.match(await building.say(Ana, '/size armchair 1 m by 1 m by 1 m'), /typing makes only kits/);
        assert.match(await building.say(Ana, '/make armchair by the west wall'), /An armchair \(i2\) now stands/);
        assert.match(await building.say(Ana, '/move armchair by the north wall'), /now stands/);
        //  the map and tools, exact, may still
        assert.deepEqual(pick(await building.edit(Ana, { op: 'make', kind: 'seat', title: 'stool', at: { x: 1, z: 1 } })), [true, 'build.made']);
        await building.say(Ana, '/build rules exact');
        assert.match(await building.say(Ana, '/make armchair'), /placed, moved and shaped on the map or in 3D, not by typing/);
        assert.match(await building.say(Ana, '/turn stool east'), /not by typing/);
        assert.match(await building.say(Ana, '/rename stool footstool'), /footstool/, 'words are still typed');
        assert.deepEqual(pick(await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 2, z: 2 } })), [true, 'build.moved']);
        await building.say(Ana, '/build rules all');
        assert.equal((store.rawPlaces() as { id: string; rules?: unknown }[]).find(p => 'garden' === p.id)!.rules, undefined);
        assert.throws(() => store.setPlaceRules(makeConfig({ space: { enabled: true } }), 'nowhere', 'kits', 'test'), /isn't one of the hub's places/);
    });

    it('lets people pick up what may be carried (10a), one thing at a time, put it down, and carry it where it may go', async () => {
        const { building, world, store, quiet, told } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'bone', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'bench', at: { x: 3, z: 0 } });
        assert.match(await building.say(Ben, '/take bone'), /The bone can't be picked up/);
        assert.match(await building.say(Ana, '/carry bone any to the hub'), /The bone: picked up by anyone; taken anywhere in the hub's places/);
        assert.deepEqual(store.byId('i1')!.data.carry, { by: 'any', leaves: 'hub' });
        //  too far: one walks over, and takes it on arriving
        const going = await building.edit(Ben, { op: 'take', thing: 'i1' });
        assert.deepEqual(pick(going), [true, 'carry.going']);
        //  gone another way instead: they've changed their mind
        const walked = world.where.get(Ben)!.since;
        await new Promise(r => setTimeout(r, 5));
        assert.equal(world.walk(Ben, -4, 3), null);
        assert.notEqual(world.where.get(Ben)!.since, walked);
        quiet();
        assert.equal(building.loose.heldBy(Ben), null);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'take', thing: 'i1' })), [true, 'carry.going']);
        quiet();
        assert.equal(building.loose.heldBy(Ben)?.id, 'i1');
        assert.ok(told.some(([who, line]) => Ana === who && /@ben picks up the bone/.test(line)));
        const held = () => building.entities('en').find(e => 'built:i1' === e.id)!;
        assert.deepEqual([held().heldBy, held().away, held().home, held().said], [`person:${Ben}`, true, 'zone:garden', '@ben is holding a bone.']);
        assert.match(await building.say(Ana, '/take bone'), /The bone is in @ben's hands/);
        await building.edit(Ana, { op: 'facts', thing: 'i2', carry: { by: 'any', leaves: 'home' } });
        assert.match(await building.say(Ben, '/take bench'), /You're holding the bone: \/drop it first/);
        //  where it may go, it goes with them; put down at their feet
        world.go(Ben, 'south');
        assert.equal(held().zone, 'zone:entry');
        assert.match(await building.say(Ben, '/drop'), /You put the bone down/);
        assert.deepEqual([held().zone, held().heldBy, held().at.y], ['zone:entry', undefined, 0]);
        assert.match(await building.say(Ben, '/drop'), /not holding anything/);
        //  kept to its home place: left by the way out
        await building.say(Ben, '/take bone');
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/drop'), /put the bone down/);
        await building.edit(Ana, { op: 'facts', thing: 'i1', carry: { by: 'any', leaves: 'home' } });
        assert.ok(building.loose.get('i1'), 'a change to who may carry it leaves it where it lies');
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 0, z: 0 } });
        assert.equal(building.loose.get('i1'), null, "moved by its builders: it's where they put it");
        await building.say(Ben, '/take bone');
        quiet();
        world.go(Ben, 'south');
        assert.ok(told.some(([who, line]) => Ben === who && /The bone stays in The Garden: you leave it by the way out/.test(line)));
        assert.deepEqual([held().zone, held().heldBy], ['zone:garden', undefined]);
        //  sent home: by its keepers, not others who may not pick it up
        assert.match(await building.say(Ben, '/home bone'), /isn't|Nothing|no thing|There's no/i);
        world.go(Ben, 'north');
        await building.edit(Ana, { op: 'facts', thing: 'i1', carry: { by: 'own', leaves: 'home' } });
        assert.match(await building.say(Ben, '/home bone'), /Only those who may pick the bone up/);
        assert.match(await building.say(Ana, '/home bone'), /The bone is back where it belongs, in The Garden/);
        assert.match(await building.say(Ana, '/home bone'), /where it belongs already/);
        //  a place that keeps its things
        assert.match(await building.say(Ben, '/build items out no'), /Only The Garden's owners/);
        assert.match(await building.say(Ana, '/build items out no'), /things may be carried out \(no\) and in \(yes\)/);
        await building.edit(Ana, { op: 'facts', thing: 'i1', carry: { by: 'any', leaves: 'any' } });
        await building.say(Ben, '/take bone');
        quiet();
        world.go(Ben, 'south');
        assert.ok(told.some(([who, line]) => Ben === who && /The Garden keeps its things/.test(line)));
        assert.deepEqual(pick(await building.edit(Ana, { op: 'items', items: { out: true } })), [true, 'build.items.set']);
        assert.equal((store.rawPlaces() as { id: string; items?: unknown }[]).find(p => 'garden' === p.id)!.items, undefined, 'the defaults again: none kept');
    });

    it("lets people sit on a board's room's furniture by its seats: walking over, the seat named, full, by a view's name, and up when it goes", async () => {
        const { building, world, quiet, told } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        //  a sofa (as a board's room has it), turned 90: its front toward +x
        const garden = world.place('garden')!;
        garden.furniture = [
            {
                name: 'sofa',
                model: 'a'.repeat(64),
                at: { x: -3, z: 0 },
                up: 0.05,
                turn: 90,
                seats: [
                    //  its end: turning only to the left, up to 60
                    { at: { x: -0.5, y: 0.4, z: 0.1 }, facing: 0, turning: [-60, 0] },
                    { at: { x: 0.5, y: 0.4, z: 0.1 }, facing: 0 },
                ],
            },
            { name: 'plant', model: 'b'.repeat(64), at: { x: 3, z: 2 }, up: 0, turn: 0 },
        ];
        assert.match(await building.say(Ben, '/sit plant'), /The plant has nowhere to sit/);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'sit', thing: 'sofa', seat: 1 })), [true, 'sit.going']);
        quiet();
        const ben = world.where.get(Ben)!;
        assert.deepEqual(ben.seat, { thing: 'furniture:sofa', index: 1, facing: 90 });
        //  seat 1, 0.5 m to the model's +x and 0.1 ahead, turned 90: at
        //  (-3 + 0.1, 0 - 0.5), 0.45 up; facing 180 - 90
        assert.deepEqual([ben.at.x, ben.at.z, ben.at.y], [-2.9, -0.5, 0.45]);
        assert.equal(ben.facing, 90);
        assert.equal(ben.near, null);
        //  turning while sitting: at most 45 either way from the seat's facing
        world.face(Ben, 250);
        quiet();
        assert.equal(world.where.get(Ben)!.facing, 135);
        world.head(Ben, { x: 0, y: 0, z: 0 }, false, 0);
        quiet();
        assert.equal(world.where.get(Ben)!.facing, 45);
        world.face(Ben, 67.5);
        quiet();
        assert.equal(world.where.get(Ben)!.facing, 68);
        assert.deepEqual(world.where.get(Ben)!.seat, { thing: 'furniture:sofa', index: 1, facing: 90 });
        assert.ok(told.some(([who, line]) => Ana === who && /@ben sits on the sofa/.test(line)));
        assert.match(await building.say(Ana, '/sit sofa 2'), /@ben is sitting there/);
        //  as the map page sends it, by its name
        await building.edit(Ana, { op: 'sit', thing: 'furniture:sofa' });
        quiet();
        assert.deepEqual(world.where.get(Ana)!.seat, { thing: 'furniture:sofa', index: 0, facing: 90, turning: [-60, 0] });
        //  its own turning: none to the right, 60 to the left
        world.face(Ana, 180);
        quiet();
        assert.equal(world.where.get(Ana)!.facing, 90);
        world.face(Ana, 0);
        quiet();
        assert.equal(world.where.get(Ana)!.facing, 34, 'the nearest of the 32 ways within 60 to the left');
        world.stand(Ana);
        world.go(Ana, 'south');
        world.go(Ana, 'north');
        //  the sofa gone from the room: those on it stand
        garden.furniture = [];
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'bone', at: { x: 3, z: 0 } });
        assert.equal(world.where.get(Ben)!.seat, undefined);
    });

    it('lets people sit on a seat (H43 step c): the nearest free one or the one named, walking over first; up again by moving, by /stand, or when the seat moves', async () => {
        const { building, world, quiet, told } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        await building.edit(Ana, { op: 'make', kind: 'seat', title: 'bench', at: { x: 3, z: 0 } });
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'bone', at: { x: -3, z: 0 } });
        assert.match(await building.say(Ben, '/sit bone'), /The bone has nowhere to sit/);
        assert.match(await building.say(Ben, '/sit'), /Sit where\?/);
        await building.edit(Ana, { op: 'facts', thing: 'i1', seats: [{ at: { x: -0.4, y: 0.45, z: 0 }, turning: 180 }, { at: { x: 0.4, y: 0.45, z: 0 } }] });
        const bench = world.whereNow(world.where.get(Ana)!) && (building.entities('en').find(e => 'built:i1' === e.id) as unknown as { at: { x: number; z: number }; facing?: number });
        //  too far: one walks over, and sits on arriving
        assert.deepEqual(pick(await building.edit(Ben, { op: 'sit', thing: 'i1', seat: 1 })), [true, 'sit.going']);
        quiet();
        const ben = world.where.get(Ben)!;
        assert.deepEqual(ben.seat, { thing: 'i1', index: 1, facing: 0 });
        assert.equal(ben.at.y, 0.45, 'at the seat, at its height');
        assert.ok(Math.abs(Math.hypot(ben.at.x - bench.at.x, ben.at.z - bench.at.z) - 0.35) < 1e-9, 'its anchor (0.4 m out, kept inside its box: 0.35) from the middle');
        assert.equal(ben.facing ?? 0, ((bench.facing ?? 0) + 360) % 360, 'facing the way the seat does');
        assert.ok(told.some(([who, line]) => Ana === who && /@ben sits on the bench/.test(line)));
        //  that seat is taken; the other is free, and the nearest free one is it
        assert.match(await building.say(Ana, '/sit bench 2'), /@ben is sitting there/);
        assert.match(await building.say(Ana, '/sit bench 3'), /no such seat on the bench: it has 2/);
        await building.say(Ana, '/sit bench');
        quiet();
        assert.deepEqual(world.where.get(Ana)!.seat, { thing: 'i1', index: 0, facing: 0, turning: [-180, 180] });
        //  that seat turns all the way round (a stool's)
        world.face(Ana, 180);
        quiet();
        assert.equal(world.where.get(Ana)!.facing, 180);
        assert.match(await building.say(Ana, '/sit bench'), /The bench has no free seat|You sit on the bench/);
        //  not picked up while someone sits on it
        await building.say(Ana, '/carry bench any');
        assert.match(await building.say(Ana, '/stand'), /You stand up/);
        assert.equal(world.where.get(Ana)!.seat, undefined);
        assert.equal(world.where.get(Ana)!.at.y, 0, 'on the floor again');
        assert.match(await building.say(Ana, '/stand'), /You're not sitting/);
        assert.match(await building.say(Ana, '/take bench'), /The bench has @ben sitting on it/);
        //  a stop (keys let go) leaves one seated; moving stands one up
        world.stop(Ben);
        quiet();
        assert.deepEqual(world.where.get(Ben)!.seat, { thing: 'i1', index: 1, facing: 0 });
        await building.say(Ana, '/sit bench');
        quiet();
        world.walk(Ana, 0, 2);
        assert.equal(world.where.get(Ana)!.seat, undefined, 'walking off stands one up');
        //  its builder moves it: who sat on it stands
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 5, z: 1 } });
        assert.equal(world.where.get(Ben)!.seat, undefined);
        //  leaving the world: not seated on coming back
        await building.say(Ben, '/sit bench');
        quiet();
        assert.ok(world.where.get(Ben)!.seat);
        world.leave(Ben);
        world.enter(Ben);
        assert.equal(world.where.get(Ben)!.seat, undefined);
    });

    it('puts down what someone held when they leave, and sends things home after a day away', async () => {
        const { building, world, quiet } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'ball', at: { x: 0, z: 0 } });
        await building.say(Ana, '/carry ball any');
        await building.say(Ana, '/take ball');
        quiet();
        assert.equal(building.loose.heldBy(Ana)?.id, 'i1');
        world.leave(Ana);
        const l = building.loose.get('i1')!;
        assert.deepEqual([l.held, l.place, l.at.y], [null, 'garden', 0]);
        const start = Date.now();
        building.now = () => start + 25 * 60 * 60_000;
        building.sweep();
        assert.equal(building.loose.get('i1'), null);
        //  a holder gone in a restart: put down
        world.enter(Ana);
        world.go(Ana, 'north');
        building.now = () => start;
        await building.say(Ana, '/take ball');
        quiet();
        world.where.delete(Ana);
        building.sweep();
        assert.equal(building.loose.get('i1')!.held, null);
        //  removed by its builders: forgotten
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/remove ball');
        assert.equal(building.loose.get('i1'), null);
    });

    it('throws what one holds (10b): at a spot or a way, by its own physics, flying for every view, then lying where it lands', async () => {
        const { building, world, store, quiet } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const events: string[] = [];
        building.onThing(e => events.push(`${e.event} ${e.thing}`));
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'ball', at: { x: 0, z: 2 } });
        await building.say(Ana, '/carry ball any to the hub');
        assert.match(await building.say(Ana, '/physics ball weight 200 g, bounce 0.6'), /The ball now weighs 0\.2 kg, keeps 0\.6 of its speed at a bounce/);
        assert.deepEqual([store.byId('i1')!.data.weight, store.byId('i1')!.data.bounce], [0.2, 0.6]);
        assert.deepEqual(pick(await building.edit(Ana, { op: 'throw', at: { x: 3, z: 2 } })), [false, 'carry.nothing.throw']);
        await building.say(Ana, '/take ball');
        quiet();
        const start = Date.now();
        building.now = () => start;
        const thrown = await building.edit(Ana, { op: 'throw', at: { x: 3, z: -2 } });
        assert.deepEqual(pick(thrown), [true, 'carry.thrown']);
        assert.match(thrown.said, /You throw the ball\. It lands (by|against|in|on) /);
        const e = () => building.entities('en').find(x => 'built:i1' === x.id)!;
        assert.ok(e().flight?.length && e().since, 'in the air: its flight, for every view');
        assert.equal(e().heldBy, undefined);
        assert.match(await building.say(Ana, '/take ball'), /The ball is in the air/);
        //  landed: lying where it came to rest, near the spot
        const l = building.loose.get('i1')!;
        building.now = () => l.since + 1;
        assert.equal(e().flight, undefined);
        assert.ok(Math.hypot(e().at.x - 3, e().at.z + 2) < 0.6, `near the spot: ${JSON.stringify(e().at)}`);
        quiet();
        assert.deepEqual(events, ['taken i1', 'thrown i1', 'landed i1']);
        //  a way, as hard as one can: farther east than where one stood
        await building.say(Ana, '/take ball');
        quiet();
        const before = world.whereNow(world.where.get(Ana)!).x;
        building.now = () => start + 120_000;
        const east = await building.edit(Ana, { op: 'throw', facing: 90, pitch: 30, strength: 1 });
        assert.deepEqual(pick(east), [true, 'carry.thrown']);
        assert.ok(building.loose.get('i1')!.at.x > before + 1);
        //  typed
        building.now = () => start + 240_000;
        await building.say(Ana, '/take ball');
        quiet();
        assert.match(await building.say(Ana, '/throw north gently'), /You throw the ball/);
        assert.equal((await building.edit(Ana, { op: 'throw', pitch: 'up' } as never)).code, 'edit.bad');
    });

    it('throws among what stands there (throwing.ts): onto a table, lying as it fell, for every view', async () => {
        const { building, world, quiet } = made();
        const engine = new Throwing(world);
        building.deps.throws = { engine, shapes: { get: () => null, want: async () => {} }, model: () => null };
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'table', at: { x: 0, z: -2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2.4, y: 0.8, z: 2 } });
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'book', at: { x: 0, z: 2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i2', size: { x: 0.2, y: 0.3, z: 0.06 } });
        await building.say(Ana, '/carry book any to the hub');
        world.walk(Ana, 0, 2);
        await building.say(Ana, '/take book');
        quiet();
        await engine.ready();
        const start = Date.now();
        building.now = () => start;
        const e = () => building.entities('en').find(x => 'built:i2' === x.id)!;
        assert.deepEqual(pick(await building.edit(Ana, { op: 'throw', at: { x: 0, z: -2 } })), [true, 'carry.thrown']);
        assert.ok(e().flight!.every(p => 4 === p.turn?.length), 'each piece says how it is turned');
        assert.deepEqual(e().turned, { mid: 0.15, half: 0.15 });
        const l = building.loose.get('i2')!;
        building.now = () => l.since + 1;
        assert.ok(Math.abs(e().at.y! - 0.8) < 0.02 && Math.hypot(e().at.x, e().at.z + 2) < 1.2, `on the table: ${JSON.stringify(e().at)}`);
        const lies = e().turned!;
        assert.ok(lies.turn && lies.mid < 0.16, `it fell over: ${JSON.stringify(lies)}`);
        //  as it's seen as it lands
        const end = l.play!.legs!.at(-1)!.pieces.at(-1)!;
        assert.deepEqual(end.turn, lies.turn);
        assert.ok(Math.abs(end.at.y + 0.15 - (e().at.y! + lies.mid)) < 0.006);
        //  a little nudge of something elsewhere: it stays
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'lamp', at: { x: 4, z: 3 } });
        await building.throwing.settled();
        assert.equal(e().flight, undefined);
        //  the table moved from under it: it falls to the floor, and lies there
        const over = e().at.y!;
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 3.5, z: 2 } });
        await building.throwing.settled();
        assert.ok(e().flight?.length, 'it falls');
        assert.ok(e().flight![0]!.at.y > over - 0.2);
        const fallen = building.loose.get('i2')!;
        building.now = () => fallen.since + 1;
        assert.ok(Math.abs(e().at.y!) < 0.02, `on the floor: ${JSON.stringify(e().at)}`);
        building.deps.changed!();
        await building.throwing.settled();
        assert.equal(e().flight, undefined, 'and stays there');
        //  picked up, it's upright in one's hand
        world.walk(Ana, e().at.x, e().at.z);
        await building.say(Ana, '/take book');
        quiet();
        assert.ok(e().heldBy && !e().turned);
        //  a paper plane still glides by formula
        await building.edit(Ana, { op: 'facts', thing: 'i2', lift: 0.6, drift: 1 } as never);
        building.now = () => start + 120_000;
        assert.ok((await building.edit(Ana, { op: 'throw', facing: 0 })).ok);
        assert.ok(e().flight && !e().turned);
    });

    it('lets fall what lay on something removed, or picked up', async () => {
        const { building, world, quiet } = made();
        const engine = new Throwing(world);
        building.deps.throws = { engine, shapes: { get: () => null, want: async () => {} }, model: () => null };
        await engine.ready();
        //  (one clock for the walks too: where one throws from is where it lands)
        let now = Date.now();
        world.now = building.now = () => now;
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'book', at: { x: 0, z: 2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 0.2, y: 0.1, z: 0.2 } });
        await building.say(Ana, '/carry book any');
        const e = () => building.entities('en').find(x => 'built:i1' === x.id)!;
        for (const [n, away] of ['/remove crate', '/take crate'].entries()) {
            await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'crate', at: { x: 0, z: -2 } });
            await building.edit(Ana, { op: 'facts', thing: `i${n + 2}`, size: { x: 2, y: 0.6, z: 2 } });
            await building.say(Ana, '/carry crate any');
            //  (put down on the book, it pushes it out)
            await building.throwing.settled();
            now += 60_000;
            world.walk(Ana, e().at.x, e().at.z);
            now += 20_000;
            await building.say(Ana, '/take book');
            //  (from beside it: aiming from afar has only so long, less on a busy machine)
            world.walk(Ana, 0, -0.6);
            now += 20_000;
            quiet();
            assert.ok((await building.edit(Ana, { op: 'throw', at: { x: 0, z: -2 } })).ok);
            now = building.loose.get('i1')!.since + 1;
            quiet();
            await building.throwing.settled();
            assert.ok(Math.abs(e().at.y! - 0.6) < 0.02 && !e().flight, `on the crate: ${JSON.stringify(e().at)}`);
            world.walk(Ana, 0, -0.8);
            now += 20_000;
            await building.say(Ana, away);
            quiet();
            await building.throwing.settled();
            assert.ok(e().flight?.length, `${away}: it falls`);
            now = building.loose.get('i1')!.since + 1;
            assert.ok(Math.abs(e().at.y!) < 0.02);
        }
    });

    it('holds a thing out by the hand alone, and lets it go in the air', async () => {
        const { building, world, quiet } = made();
        const engine = new Throwing(world);
        building.deps.throws = { engine, shapes: { get: () => null, want: async () => {} }, model: () => null };
        let clock = Date.now();
        world.now = building.now = () => clock;
        for (const who of [Ana, Ben]) {
            world.enter(who);
            world.go(who, 'north');
        }
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'table', at: { x: 0, z: -2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2, y: 0.8, z: 1 } });
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'crate', at: { x: 2, z: 1 } });
        await building.edit(Ana, { op: 'facts', thing: 'i2', size: { x: 0.4, y: 0.4, z: 0.4 } });
        world.walk(Ben, -2, 1);
        clock += 20_000;
        const take = (who: string) => building.edit(who, { op: 'take', thing: 'i2', out: true });
        const letGo = (who: string, x: number, y: number, z: number) => building.edit(who, { op: 'drop', out: true, at: { x, y, z } });
        const e = () => building.entities('en').find(x => 'built:i2' === x.id)!;
        //  the thing itself says whether it may be, and by whom
        assert.deepEqual(pick(await take(Ben)), [false, 'carry.cannot']);
        await building.say(Ana, '/carry crate any');
        const stood = world.whereNow(world.where.get(Ben)!);
        assert.deepEqual(pick(await take(Ben)), [true, 'carry.out']);
        quiet();
        assert.deepEqual([e().heldBy, e().grabbed], [`person:${Ben}`, true]);
        assert.deepEqual(world.whereNow(world.where.get(Ben)!), stood, 'nobody walks');
        assert.deepEqual(pick(await take(Ana)), [false, 'carry.held']);
        //  let go over the table: it falls, onto it
        assert.deepEqual(pick(await letGo(Ben, 0, 1.6, -2)), [true, 'carry.let']);
        assert.ok(e().flight?.length && !e().heldBy && !e().grabbed);
        clock += 20_000;
        assert.ok(Math.abs(e().at.y! - 0.8) < 0.03, JSON.stringify(e().at));
        //  set right on the floor: it stands there, no fall
        await take(Ben);
        await letGo(Ben, 1, 0, 1.5);
        assert.ok(!e().flight && Math.hypot(e().at.x - 1, e().at.y ?? 0, e().at.z - 1.5) < 0.03, JSON.stringify(e().at));
        //  inside something tall: out of it, toward them, not up onto it
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2, y: 3, z: 1 } });
        await take(Ben);
        await letGo(Ben, -0.8, 0, -1.7);
        assert.ok((e().at.y ?? 0) < 0.05 && e().at.z > -1.35, JSON.stringify(e().at));
        await take(Ben);
        await letGo(Ben, 1, 0, 1.5);
        //  no way out of it: back where it was
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 8, y: 3, z: 6 }, solid: true });
        await take(Ben);
        assert.deepEqual(pick(await letGo(Ben, 0, 1, -2)), [false, 'carry.let.noRoom']);
        assert.ok(!e().heldBy && Math.hypot(e().at.x - 1, e().at.z - 1.5) < 0.03, JSON.stringify(e().at));
        assert.deepEqual(pick(await letGo(Ben, 0, 1, 0)), [false, 'carry.nothing']);
        //  carried where the pointer has it, no farther than one reaches; and
        //  let go in a swing, thrown from there, no harder than one throws
        await building.edit(Ana, { op: 'move', thing: 'i1', at: { x: 0, z: -2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 1, y: 0.5, z: 0.5 } });
        clock += 20_000;
        assert.equal(building.carrying.carriedAt(Ben, 'built:i2', { x: 0, y: 1, z: 0 }), null, 'not held');
        await take(Ben);
        assert.deepEqual(building.carrying.carriedAt(Ben, 'built:i2', { x: 0, y: 1.234, z: 0 }), { x: 0, y: 1.23, z: 0 });
        assert.equal(building.carrying.carriedAt(Ana, 'built:i2', { x: 0, y: 1, z: 0 }), null);
        const far = building.carrying.carriedAt(Ben, 'built:i2', { x: 900, y: 90, z: 0 }) as { x: number; y: number };
        assert.ok(far.x < 12 && far.y <= 10, JSON.stringify(far));
        //  turned meanwhile, and kept so when it's only in front again
        assert.equal(building.carrying.carriedAt(Ben, 'built:i2', null, 90), true);
        assert.equal(e().facing, 90);
        //  from just above the floor it settles upright, facing so
        await building.edit(Ben, { op: 'drop', out: true, at: { x: 1, y: 0.3, z: 1.5 }, facing: 135 });
        assert.deepEqual([e().facing, e().flight!.length], [135, 2]);
        clock += 20_000;
        assert.deepEqual([e().facing, e().turned, e().at], [135, undefined, { x: 1, y: 0, z: 1.5 }]);
        await take(Ben);
        const swing = { x: 4, y: 3, z: 0 };
        assert.deepEqual(pick(await building.edit(Ben, { op: 'drop', out: true, at: { x: -1, y: 1, z: 1 }, swing })), [true, 'carry.thrown']);
        const p = e().flight![0]!;
        assert.ok(Math.hypot(p.at.x + 1, p.at.y! - 1, p.at.z - 1) < 0.02 && Math.abs(p.v.x - 4) < 0.1 && Math.abs(p.v.y! - 3) < 0.2, JSON.stringify(p));
        clock += 20_000;
        assert.ok(e().at.x > 0.5, JSON.stringify(e().at));
        await take(Ben);
        await building.edit(Ben, { op: 'drop', out: true, at: { x: -1, y: 1, z: 1 }, swing: { x: 0, y: 900, z: 900 } });
        assert.ok(Math.hypot(e().flight![0]!.v.y!, e().flight![0]!.v.z) < 16);
        clock += 60_000;
        //  hardly moving: it falls
        await take(Ben);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'drop', out: true, at: { x: 1, y: 0, z: 1.5 }, swing: { x: 1, y: 0, z: 0 } })), [true, 'carry.let']);
        //  who may pick it up may send it home; not out of another's hands
        await take(Ana);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'home', thing: 'i2' })), [false, 'carry.home.mayNot']);
        await letGo(Ana, 1, 0, 1.5);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'home', thing: 'i2' })), [true, 'carry.home']);
        assert.deepEqual([e().at.x, e().at.z], [2, 1]);
    });

    it('puts down what one holds where one points: on a table, near its edge, or walking over first', async () => {
        const { building, world, quiet } = made();
        const engine = new Throwing(world);
        building.deps.throws = { engine, shapes: { get: () => null, want: async () => {} }, model: () => null };
        //  (each walk done by the next thing said)
        let clock = Date.now();
        world.now = building.now = () => clock;
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'table', at: { x: 0, z: -2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2, y: 0.8, z: 1 } });
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'cup', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'facts', thing: 'i2', size: { x: 0.1, y: 0.12, z: 0.1 } });
        await building.say(Ana, '/carry cup any');
        const e = () => building.entities('en').find(x => 'built:i2' === x.id)!;
        const take = async () => {
            world.walk(Ana, e().at.x, e().at.z + 0.5);
            clock += 20_000;
            await building.say(Ana, '/take cup');
            quiet();
            assert.ok(e().heldBy);
            world.walk(Ana, 0, 0);
            clock += 20_000;
        };
        const near = (x: number, y: number, z: number, by = 0.02) => assert.ok(Math.hypot(e().at.x - x, (e().at.y ?? 0) - y, e().at.z - z) < by && !e().turned && !e().flight && !e().heldBy, JSON.stringify([e().at, e().turned]));
        await take();
        assert.deepEqual(pick(await building.edit(Ana, { op: 'drop', at: { x: 0.4, y: 0.8, z: -1.9 } })), [true, 'carry.dropped']);
        near(0.4, 0.8, -1.9);
        //  its front clicked: on its top, by that edge
        await take();
        await building.edit(Ana, { op: 'drop', at: { x: 0, y: 0.4, z: -1.5 } });
        near(0, 0.8, -1.6, 0.15);
        //  on the map, no height; by name; and at one's feet
        await take();
        await building.edit(Ana, { op: 'drop', at: { x: -0.5, z: -2 } });
        near(-0.5, 0.8, -2);
        await take();
        await building.say(Ana, '/drop on table');
        near(0, 0.8, -2);
        await take();
        await building.say(Ana, '/drop');
        assert.equal(e().at.y, 0);
        //  out of reach: over there first
        await take();
        world.walk(Ana, 0, 3.5);
        clock += 20_000;
        assert.deepEqual(pick(await building.edit(Ana, { op: 'drop', at: { x: 0, y: 0.8, z: -2 } })), [true, 'carry.dropping']);
        quiet();
        await new Promise(ok => setTimeout(ok, 30));
        near(0, 0.8, -2);
        //  too high to reach: kept
        await take();
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2, y: 2.9, z: 1 } });
        assert.deepEqual(pick(await building.edit(Ana, { op: 'drop', at: { x: 0, y: 2, z: -2 } })), [false, 'carry.noRoom']);
        assert.ok(e().heldBy);
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2, y: 0.8, z: 1 } });
        await building.edit(Ana, { op: 'drop', at: { x: 0, y: 0.8, z: -2 } });
        near(0, 0.8, -2);
        //  and it falls when the table goes
        await building.edit(Ana, { op: 'remove', thing: 'i1' });
        await building.throwing.settled();
        assert.ok(e().flight?.length);
    });

    it('resets a place (10c): now by its owners, every so many hours, or once it has been empty a while; what is held stays held', async () => {
        const { building, world, store, quiet } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'ball', at: { x: 0, z: 0 } });
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'bone', at: { x: 2, z: 0 } });
        await building.say(Ana, '/carry ball any to the hub');
        await building.say(Ana, '/carry bone any');
        await building.say(Ana, '/take ball');
        await building.say(Ben, '/take bone');
        quiet();
        world.go(Ana, 'south');
        await building.say(Ana, '/drop');
        world.go(Ana, 'north');
        assert.match(await building.say(Ana, '/build reset'), /In The Garden, what play changes stays until its keepers send things home/);
        assert.match(await building.say(Ben, '/build reset now'), /Only The Garden's owners reset it/);
        const done = await building.edit(Ana, { op: 'reset', now: true });
        assert.deepEqual(pick(done), [true, 'build.reset.done']);
        assert.match(done.said, /1 thing went home\. What anyone holds stays/);
        assert.equal(building.loose.get('i1'), null, 'the ball, lying in the entry, is home');
        assert.equal(building.loose.get('i2')!.held, Ben, 'the bone stays in Ben’s hands');
        //  a schedule
        assert.match(await building.say(Ana, '/build reset every 6 hours and when empty after 15 minutes'), /put back every 6 hours, and once it has been empty 15 minutes/);
        assert.deepEqual((store.rawPlaces() as { id: string; reset?: unknown }[]).find(p => 'garden' === p.id)!.reset, { every: 6, empty: 15 });
        await building.say(Ben, '/drop');
        world.go(Ana, 'south');
        world.go(Ben, 'south');
        const start = Date.now();
        building.now = () => start;
        building.sweep();
        assert.ok(building.loose.get('i2'), 'empty, not long enough yet');
        building.now = () => start + 16 * 60_000;
        building.sweep();
        assert.equal(building.loose.get('i2'), null, 'empty 15 minutes: put back');
        //  every 6 hours, people there or not
        world.go(Ben, 'north');
        await building.say(Ben, '/take bone');
        quiet();
        await building.say(Ben, '/drop');
        building.now = () => start + 7 * 60 * 60_000;
        building.sweep();
        assert.equal(building.loose.get('i2'), null, 'six hours on: put back');
        assert.equal(building.resets.get('garden'), start + 7 * 60 * 60_000);
        world.go(Ana, 'north');
        assert.match(await building.say(Ana, '/build reset never'), /stays until its keepers send things home/);
        assert.equal((store.rawPlaces() as { id: string; reset?: unknown }[]).find(p => 'garden' === p.id)!.reset, undefined);
        assert.match(await building.say(Ana, '/build reset sometimes'), /\/build reset says when/);
    });

    it('paints, resizes and grabs with tools (10d): in play as a thing allows, or its own colour and size by its builders', async () => {
        const { building, world, store, quiet } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        const e = (id: string) => building.entities('en').find(x => `built:${id}` === x.id)!;
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'ball', at: { x: 0, z: 0 } });
        assert.match(await building.say(Ana, '/changes ball colour any, size own'), /The ball: its colour changed in play by anyone, its size by this place's builders/);
        //  without a gun: a builder's paint, its own colour
        assert.match(await building.say(Ana, '/paint ball blue'), /The ball is blue now/);
        assert.equal(store.byId('i1')!.data.colour, '#3b7dd8');
        assert.match(e('i1').said, /^A blue ball stands/);
        //  a paint gun: made carryable by anyone
        assert.match(await building.say(Ana, '/make tool paint "red gun" by the east wall'), /A red gun \(i2\)/);
        assert.deepEqual([store.byId('i2')!.data.tool, (store.byId('i2')!.data.carry as { by: string }).by], ['paint', 'any']);
        assert.match(await building.say(Ben, '/paint ball red'), /can't build in The Garden/, 'no gun: building, which Ben may not');
        await building.say(Ben, '/take red gun');
        quiet();
        assert.match(await building.say(Ben, '/paint ball red'), /The ball is red now/);
        assert.deepEqual([e('i1').colour, e('i1').play, e('i1').away], ['#3b7dd8', { colour: '#d33b3b' }, undefined]);
        assert.match(e('i1').said, /^A red ball stands/);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'use', thing: 'i1', colour: 'pink' })), [true, 'tool.painted']);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'use', thing: 'i1', colour: 'plaid' })), [false, 'tool.colour.unknown']);
        //  the colour last painted with is the gun's own, as all see; one put
        //  in it paints nothing by itself, and is what it paints with next
        const gun = () => e('i2').play?.colour;
        assert.equal(gun(), '#e06aa8');
        assert.deepEqual(pick(await building.edit(Ben, { op: 'use', colour: '#123456' })), [true, 'tool.loaded']);
        assert.deepEqual([gun(), e('i1').play], ['#123456', { colour: '#e06aa8' }]);
        assert.deepEqual(pick(await building.edit(Ben, { op: 'use', colour: 'plaid' })), [false, 'tool.colour.unknown']);
        await building.say(Ben, '/paint ball');
        assert.deepEqual(e('i1').play, { colour: '#123456' });
        assert.match(await building.say(Ben, '/paint pink'), /The red gun has pink in it now/);
        assert.match(await building.say(Ben, '/paint ball'), /The ball is pink now/);
        //  an inflator: the ball's size is its builders' to change in play
        await building.say(Ana, '/make tool inflate by the west wall');
        await building.say(Ben, '/drop');
        await building.say(Ben, '/take inflator');
        quiet();
        assert.match(await building.say(Ben, '/inflate ball'), /The ball can't be made bigger or smaller/);
        await building.say(Ana, '/changes ball size any');
        assert.match(await building.say(Ben, '/inflate ball'), /The ball grows: 125% of its size/);
        assert.deepEqual(e('i1').play, { colour: '#e06aa8', scale: 1.25 });
        assert.match(await building.say(Ben, '/deflate ball'), /The ball shrinks: 100% of its size/);
        assert.deepEqual(e('i1').play, { colour: '#e06aa8' });
        //  its builders' colour clears play's
        await building.say(Ana, '/paint ball green');
        assert.deepEqual([e('i1').colour, e('i1').play], ['#4caf50', undefined]);
        //  a grabber: holds the ball out, and launches it
        await building.say(Ana, '/make tool grab by the north wall');
        await building.say(Ana, '/carry ball any');
        await building.say(Ben, '/drop');
        await building.say(Ben, '/take grabber');
        quiet();
        assert.match(await building.say(Ben, '/grab ball'), /Your grabber holds the ball out in front of you/);
        assert.deepEqual([e('i1').heldBy, e('i1').grabbed, building.loose.heldBy(Ben)?.id], [`person:${Ben}`, true, store.instances('garden').find(i => 'grab' === i.data.tool)!.id]);
        assert.match(await building.say(Ben, '/grab ball'), /holding something already/);
        assert.match(await building.say(Ben, '/throw east far'), /You throw the ball/);
        assert.equal(building.loose.grabbedBy(Ben), null);
        assert.equal(building.loose.get('i1')!.held, null);
        assert.ok(building.loose.heldBy(Ben), 'still holding the grabber');
        //  a reset clears what play changed
        await building.say(Ana, '/build reset now');
        assert.equal(building.loose.get('i1'), null);
    });

    it('says where things are as they are now, though it keeps what it worked out', async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const said = (id: string) => building.entities('en').find(x => `built:${id}` === x.id)!.said;
        const do_ = async (op: object) => assert.ok((await building.edit(Ana, op)).ok, JSON.stringify(op));
        await do_({ op: 'make', kind: 'decoration', title: 'lamp', at: { x: 1, z: 1 }, facing: 0 });
        await do_({ op: 'make', kind: 'decoration', title: 'vase', at: { x: 1, z: 2 }, facing: 0 });
        assert.match(said('i1'), /by the vase/);
        assert.equal(said('i1'), said('i1'), 'the same, asked again');
        //  what it stands by renamed, then gone; itself turned
        await do_({ op: 'set', thing: 'i2', title: 'urn' });
        assert.match(said('i1'), /by the urn/);
        const before = said('i1');
        await do_({ op: 'move', thing: 'i1', at: { x: 1, z: 1 }, facing: 180 });
        assert.notEqual(said('i1'), before);
        await do_({ op: 'remove', thing: 'i2' });
        assert.doesNotMatch(said('i1'), /urn/);
    });

    it('moves, turns, copies and removes several at once, as they stand to each other, with one undo', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const go = (op: object) => building.edit(Ana, op);
        const spots = () => Object.fromEntries(store.instances().map(i => [i.id, i.data.at as { x: number; y: number; z: number }]));
        for (const [title, x, z] of [['lamp', 0, 0], ['chair', 1, 0], ['vase', 0.5, 1.5]] as const) {
            await go({ op: 'make', kind: 'lamp' === title ? 'light' : 'decoration', title, at: { x, z }, facing: 0 });
        }
        const three = ['i1', 'i2', 'i3'];
        const began = spots();
        const moved = await go({ op: 'group', act: 'move', things: three, by: { x: -1, z: 0.5, y: 0.25 } });
        assert.deepEqual([moved.ok, moved.code], [true, 'build.group.moved']);
        assert.deepEqual(spots().i3, { x: -0.5, y: 0.25, z: 2 });
        assert.equal((await go({ op: 'undo' })).ok, true);
        assert.deepEqual(spots(), began, 'one undo for them all');
        //  a quarter turn, clockwise from above: what was east is south
        await go({ op: 'group', act: 'move', things: ['i1', 'i2'], turn: 90 });
        assert.deepEqual([spots().i1, spots().i2, store.byId('i2')!.data.facing], [{ x: 0.5, y: 0, z: -0.5 }, { x: 0.5, y: 0, z: 0.5 }, 90]);
        //  round and round: where it began
        for (let n = 0; n < 21; n++) {
            await go({ op: 'group', act: 'move', things: ['i1', 'i2'], turn: n < 18 ? 15 : 0, by: { x: 0, z: 0 } });
        }
        assert.ok(Math.abs(spots().i1!.x) < 0.06 && Math.abs(spots().i1!.z) < 0.06, 'it does not wander');
        //  past the wall: as far as they go together
        const gap = () => [spots().i2!.x - spots().i1!.x, spots().i2!.z - spots().i1!.z].map(n => Math.round(n * 100) / 100);
        const before = gap();
        assert.equal((await go({ op: 'group', act: 'move', things: ['i1', 'i2'], by: { x: 500, z: 0 } })).ok, true);
        assert.deepEqual(gap(), before);
        //  copied: new ones, numbered on, selected by their ids, one undo
        const copied = await go({ op: 'group', act: 'copy', things: three });
        assert.deepEqual([copied.code, copied.ids!.length, store.instances().length], ['build.group.copied', 3, 6]);
        assert.deepEqual(copied.ids!.map(i => store.byId(i)!.data.title), ['lamp 2', 'chair 2', 'vase 2']);
        await go({ op: 'undo' });
        assert.equal(store.instances().length, 3);
        //  all or none
        const was = JSON.stringify(store.instances());
        for (const [bad, code] of [
            [{ act: 'remove', things: ['i1', 'i77'] }, 'build.group.unknown'],
            [{ act: 'move', things: three }, 'build.usage.group'],
            [{ act: 'burn', things: three }, 'build.usage.group'],
            [{ act: 'remove', things: [] }, 'build.usage.group'],
            [{ act: 'remove', things: Array.from({ length: 41 }, (_, n) => `i${n}`) }, 'build.group.many'],
            [{ act: 'remove', things: 'i1' }, 'edit.bad'],
            [{ act: 'move', things: three, by: { x: 'far', z: 0 } }, 'edit.bad'],
        ] as const) {
            const no = await go({ op: 'group', ...bad });
            assert.deepEqual([no.ok, no.code], [false, code]);
        }
        assert.equal((await building.edit(Ben, { op: 'group', act: 'remove', things: three })).ok, false, 'a builder of the place only');
        assert.equal(JSON.stringify(store.instances()), was);
        //  taken away, and all back; and by typing
        await go({ op: 'group', act: 'remove', things: three });
        assert.equal(store.instances().length, 0);
        await go({ op: 'undo' });
        assert.equal(JSON.stringify(store.instances()), was);
        assert.match(await building.say(Ana, '/group copy: lamp, chair'), /Copies of 2 things/);
        assert.match(await building.say(Ana, '/group move 1 m west: lamp, chair, vase'), /3 things moved/);
        assert.match(await building.say(Ana, '/group turn 45: lamp, chair'), /2 things turned/);
        assert.match(await building.say(Ana, '/group remove: lamp 2, sofa'), /no sofa here: nothing was changed/);
        assert.match(await building.say(Ana, '/group lamp'), /Do what with which/);
    });

    it('has choices of its own, for its wheel: each does what was given its name, and no more', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        const me = world.whereNow(world.where.get(Ana)!);
        await building.edit(Ana, { op: 'make', kind: 'light', title: 'lamp', at: { x: me.x, z: me.z } });
        assert.match(await building.say(Ana, '/react lamp when "Party mode" colour red; when "Party mode" grow; when "Calm" colour blue'), /chosen as "Party mode"/);
        assert.deepEqual((store.byId('i1')!.data.reacts as object[])[0], { on: 'used', do: 'colour', value: 'red', choice: 'Party mode' });
        const lamp = () => building.entities('en').find(x => 'built:i1' === x.id)! as unknown as { play?: Record<string, unknown> };
        assert.equal((await building.edit(Ana, { op: 'touch', thing: 'i1', name: 'party MODE' })).code, 'react.chosen');
        const party = { ...lamp().play };
        assert.ok(party.colour && Number(party.scale) > 1 && undefined === party.glow, 'both of its name, and the light left on');
        assert.match(await building.say(Ana, '/touch lamp "calm"'), /You choose "Calm" on the lamp/);
        assert.notEqual(lamp().play!.colour, party.colour);
        assert.equal(lamp().play!.scale, party.scale);
        //  used plainly, it is a light still
        assert.equal((await building.edit(Ana, { op: 'touch', thing: 'i1' })).code, 'react.used');
        assert.equal(lamp().play!.glow, false);
        assert.equal((await building.edit(Ana, { op: 'touch', thing: 'i1', name: 'Explode' })).code, 'react.choice.unknown');
        for (const bad of [{ on: 'thrown', choice: 'x' }, { on: 'used', choice: ' ' }, { on: 'used', choice: 'x'.repeat(25) }, { on: 'used', choice: 'a"b' }, { on: 'used', choice: 5 }]) {
            assert.equal((await building.edit(Ana, { op: 'facts', thing: 'i1', reacts: [{ do: 'grow', ...bad }] })).code, 'edit.bad');
        }
    });

    it('reacts without code (10e): when thrown, landed or used, a colour, a light, a size or a line; not to its own reactions', async () => {
        const { building, world, store, quiet, told } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        const e = (id: string) => building.entities('en').find(x => `built:${id}` === x.id)!;
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'ball', at: { x: 0, z: 0 } });
        await building.say(Ana, '/carry ball any');
        const set = await building.say(Ana, '/react ball when thrown colour next; when landed say Boing!; when painted say Ow');
        assert.match(set, /The ball: when thrown, turns next; when landed, says "Boing!"; when painted, says "Ow"/);
        assert.equal((store.byId('i1')!.data.reacts as unknown[]).length, 3);
        await building.say(Ben, '/take ball');
        quiet();
        building.now = () => Date.now();
        await building.say(Ben, '/throw east');
        assert.deepEqual(e('i1').play, { colour: '#d33b3b' }, 'thrown: the next colour, red');
        quiet();
        assert.ok(told.some(([who, line]) => Ben === who && 'The ball: Boing!' === line), 'landed: said to all there');
        assert.ok(told.some(([who, line]) => Ana === who && 'The ball: Boing!' === line));
        assert.ok(!told.some(([, line]) => /The ball: Ow/.test(line)), 'not set off by its own reaction');
        //  a light switches when used, by hand and near
        const me = world.whereNow(world.where.get(Ana)!);
        await building.edit(Ana, { op: 'make', kind: 'light', title: 'lamp', at: { x: me.x, z: me.z } });
        const lamp = store.instances('garden').find(i => 'lamp' === i.data.title)!.id;
        assert.deepEqual(pick(await building.edit(Ana, { op: 'touch', thing: lamp })), [true, 'react.used']);
        assert.equal(e(lamp).play?.glow, false, 'a lit lamp goes dark');
        await building.say(Ana, '/touch lamp');
        assert.equal(e(lamp).play?.glow, true);
        assert.match(await building.say(Ana, '/touch ball'), /The ball does nothing when used/);
        assert.match(await building.say(Ana, '/react ball none'), /The ball: no reactions/);
        assert.match(await building.say(Ana, '/react ball when kicked glow'), /\/react THING when EVENT/);
        assert.equal((await building.edit(Ana, { op: 'facts', thing: 'i1', reacts: [{ on: 'thrown', do: 'colour', value: 'plaid' }] })).code, 'edit.bad');
    });

    it("switches a globe's satellites' heights for everyone there when anyone uses it; its builders set where they start (H50)", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        const me = world.whereNow(world.where.get(Ana)!);
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'globe', at: { x: me.x + 4, z: me.z } });
        const id = store.instances('garden').find(i => 'globe' === i.data.title)!.id;
        await building.edit(Ana, { op: 'facts', thing: id, size: { x: 6, y: 6, z: 6 }, globe: 'earth' });
        const e = () => building.entities('en').find(x => `built:${id}` === x.id)!;
        assert.equal(e().heights, undefined, 'true heights unless set');
        //  anyone near its surface switches them, for everyone
        const raised = await building.edit(Ben, { op: 'touch', thing: id });
        assert.deepEqual(pick(raised), [true, 'react.heights.raised']);
        assert.match(raised.said, /The globe's satellites are raised now, for everyone here/);
        assert.equal(e().play?.heights, 'raised');
        assert.equal(store.byId(id)!.data.heights, undefined, 'its builders\' choice untouched');
        assert.match(await building.say(Ana, '/touch globe'), /true heights now, for everyone here/);
        assert.equal(e().play?.heights, undefined, 'back where it starts: nothing kept in play');
        //  its builders set where they start; others can't
        assert.match(await building.say(Ben, '/heights globe raised'), /can't build/);
        const setIt = await building.say(Ana, '/heights globe raised');
        assert.equal(store.byId(id)!.data.heights, 'raised', setIt);
        assert.equal(e().heights, 'raised');
        await building.say(Ben, '/touch globe');
        assert.equal(e().play?.heights, 'true', 'switched from raised to true');
        assert.match(await building.say(Ana, '/heights globe sideways'), /isn't how a globe draws its satellites' heights/);
        //  its data input (the owner's, 2026-12-22): not connected when
        //  made; connected to the hub, the one source of orbits for now
        assert.equal(store.byId(id)!.data.node, undefined);
        assert.match(await building.say(Ben, '/connect globe to hub'), /can't build/);
        await building.say(Ana, '/connect globe to the hub');
        assert.equal(store.byId(id)!.data.node, 'hub');
        assert.match(await building.say(Ana, '/connect globe to my laptop'), /only the hub, for now/);
        await building.say(Ana, '/disconnect globe');
        assert.equal(store.byId(id)!.data.node, undefined);
        assert.match(await building.say(Ana, '/connect globe'), /\/connect THING to hub/);
        await building.say(Ana, '/connect globe to hub');
        //  which satellites it shows (H50 step 3): all unless chosen
        assert.equal(e().satellites, undefined);
        assert.match(await building.say(Ben, '/satellites globe stations'), /can't build/);
        await building.say(Ana, '/satellites globe stations, gps stations');
        assert.deepEqual(e().satellites, ['stations', 'gps-ops']);
        await building.say(Ana, '/satellites globe none');
        assert.deepEqual(e().satellites, []);
        assert.match(await building.say(Ana, '/satellites globe moons'), /"moons" isn't a group of satellites/);
        assert.deepEqual(e().satellites, [], 'unchanged by a group it can\'t show');
        await building.say(Ana, '/satellites globe all');
        assert.equal(e().satellites, undefined);
        assert.match(await building.say(Ana, '/satellites globe'), /\/satellites THING GROUPS/);
        //  its files, as its own parts (the owner's, 2026-12-22): the
        //  pictures and the place names, with their hashes and credits
        const names = (e().files ?? []).map(f => f.path);
        assert.ok(names.includes('/web/globe/places.json') && names.includes('/web/globe/earth-day-2k.jpg'), names.join(' '));
        assert.ok((e().files ?? []).every(f => /^[0-9a-f]{64}$/.test(f.sha256) && f.bytes > 0 && /public domain/.test(f.credit)));
        //  a kit made of it is a globe too, its settings and files with it
        await building.say(Ana, '/satellites globe stations');
        assert.match(await building.say(Ana, '/kit earth from globe'), /now the kit "earth"/);
        const kit = store.kits().find(k => 'earth' === k.name)!;
        assert.equal(kit.data.globe, 'earth');
        assert.equal(kit.data.heights, 'raised');
        assert.deepEqual(kit.data.satellites, ['stations']);
        assert.deepEqual(kit.data.files!.map(f => f.path), names);
        assert.match(await building.say(Ana, '/kit earth'), /Its files \(5\), which go with it: earth-day-2k\.jpg \(\d[\d,]* KB, NASA's Blue Marble/);
        await building.say(Ana, '/make earth');
        const copy = building.entities('en').filter(x => 'built' === x.type && x.globe && x.id !== `built:${id}`);
        assert.equal(copy.length, 1, 'made from the kit, a globe');
        assert.deepEqual(copy[0]!.satellites, ['stations']);
        assert.deepEqual(copy[0]!.files!.map(f => f.path), names);
        //  its wire is its own, not the kit's: the copy starts unconnected
        assert.equal(copy[0]!.node, undefined);
        //  out of reach of its surface
        await building.edit(Ana, { op: 'facts', thing: id, size: { x: 1, y: 1, z: 1 } });
        await building.edit(Ana, { op: 'move', thing: id, at: { x: me.x + 9, z: me.z } });
        assert.match(await building.say(Ana, '/touch globe'), /too far|reach|closer/i);
    });

    it('flies a lifted, drifting thing (10e) as a paper plane: slower down, wandering, the same path from the same seed', async () => {
        const { building, world, store, quiet } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'plane', at: { x: 0, z: 0 } });
        await building.say(Ana, '/carry plane any');
        assert.match(await building.say(Ana, '/flight plane lift 0.8, drift 1.5'), /The plane now flies with lift 0\.8 and drift 1\.5/);
        assert.deepEqual([store.byId('i1')!.data.lift, store.byId('i1')!.data.drift], [0.8, 1.5]);
        await building.say(Ana, '/take plane');
        quiet();
        const start = Date.now();
        building.now = () => start;
        await building.edit(Ana, { op: 'throw', facing: 0, pitch: 10, strength: 0.5 });
        const p = building.entities('en').find(x => 'built:i1' === x.id)!;
        assert.ok(p.flight!.length > 4, 'many short arcs');
        assert.ok(Math.abs(p.physics!.g! - 9.8 * 0.2) < 0.01, 'drawn with the lighter gravity');
        const xs = new Set(p.flight!.map(x => Math.round(x.v.x * 100)));
        assert.ok(xs.size > 2, 'it wanders');
    });

    it('applies a file of edits as the hub (10f): the Workshop, dug off the Garden and furnished, its things by their titles', async () => {
        const config = makeConfig({
            space: {
                enabled: true,
                places: [
                    { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                    { id: 'garden', title: 'The Garden', size: [12, 8] },
                ],
            },
        });
        const registry = new Registry(':memory:', config.registration);
        const store = new WorldStore(registry.db);
        const world = new World(store.configFor(config));
        world.later = (_ms, fn) => fn();
        const rights = new BuildRights({ store, config, inAny, isAdmin: d => d === HubActor });
        const building = new Building({ config, store, rights, world, strings: Strings.fromDir(LocalesDir), later: (_ms, fn) => fn() });
        const file = JSON.parse(readFileSync(new URL('../examples/workshop.json', import.meta.url), 'utf8')) as { edits: Record<string, unknown>[] };
        const done = await applyEdits(building, file.edits);
        assert.equal(done.refused, null, done.said.join('\n'));
        assert.equal(done.done, file.edits.length);
        assert.ok(done.places, 'a place dug: the hub restarts to take it up');
        const workshop = world.place('workshop')!;
        assert.deepEqual([workshop.title, workshop.size, workshop.height, workshop.reset], ['The Workshop', { x: 20, z: 14 }, 6, { every: 6, empty: 15 }]);
        const things = store.instances('workshop');
        const named = (t: string) => things.find(i => i.data.title === t)!;
        assert.equal(things.length, 19);
        assert.deepEqual([named('white plane').data.lift, (named('white plane').data.at as { y: number }).y], [0.85, 0.75]);
        assert.deepEqual(named('statue').data.changes, { colour: 'any', size: 'any' });
        assert.deepEqual([named('paint gun').data.tool, (named('paint gun').data.carry as { leaves: string }).leaves], ['paint', 'home']);
        assert.ok(String(named('tool sign').data.text).startsWith('Tools: pick one up'));
        assert.equal(world.where.has(HubActor), false, 'the hub out of the world again');
    });

    it('renames a place and a way out, takes away an empty place dug off this one, and asks for a name when /dig gets a size', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ana, '/dig north 5 by 4', 'en', 'metric'), /Name the new place: \/dig north "The Shed" 5 by 4/);
        assert.match(await building.say(Ana, '/dig north "The Shed" 5 by 4', 'en', 'metric'), /The Shed/);
        const shed = world.place('garden')!.exits.find(e => 'north' === e.name)!.to;
        world.go(Ana, 'north');
        assert.match(await building.say(Ana, '/rename here "The Potting Shed"'), /The Shed is now called The Potting Shed/);
        assert.equal(world.place(shed)!.title, 'The Potting Shed');
        //  a way back another place's exit gave: renamed there
        assert.match(await building.say(Ana, '/exit rename south out'), /The south way is now called out/);
        assert.ok(world.place(shed)!.exits.some(e => 'out' === e.name && 'garden' === e.to));
        //  the garden has other ways in: not taken away from here
        assert.match(await building.say(Ana, '/undig out'), /The Garden has other ways in or out/);
        world.go(Ana, 'out');
        assert.match(await building.say(Ana, '/exit rename north shed'), /The north way is now called shed/);
        assert.match(await building.say(Ana, '/undig south'), /The entryway can't be taken away/);
        //  only empty: of things, then of people
        world.go(Ana, 'shed');
        await building.say(Ana, '/make seat stool');
        world.go(Ana, 'out');
        assert.match(await building.say(Ana, '/undig shed'), /has things built in it/);
        world.go(Ana, 'shed');
        await building.say(Ana, '/remove stool');
        world.go(Ana, 'out');
        world.go(Ben, 'shed');
        assert.match(await building.say(Ana, '/undig shed'), /Someone's in The Potting Shed/);
        world.go(Ben, 'out');
        assert.match(await building.say(Ben, '/undig shed'), /can't build in The Garden/);
        assert.match(await building.say(Ana, '/undig shed'), /The shed way is gone, and The Potting Shed with it/);
        assert.equal(world.place(shed), null);
        assert.ok(!world.place('garden')!.exits.some(e => 'shed' === e.name));
        assert.ok(!(store.rawPlaces() as { id: string }[]).some(p => p.id === shed));
        assert.ok(store.history(shed).length, 'kept in its history');
    });

    it("gives a thing its own look from the hub's library, by name and number, or a plain shape (looks step c)", async () => {
        const { building, world, store } = made();
        const library = [{ name: 'table', about: 'a table', suits: ['decoration'], kind: 'model' as const, default: 1, variants: [{ n: 1, words: 'wooden' }, { n: 2, words: 'glass' }] }];
        building.deps.library = (name, n) => {
            const l = library.find(x => x.name === name);
            const v = l?.variants.find(x => x.n === (n ?? l.default));
            return l && v ? { name, n: v.n, words: v.words, suits: l.suits } : null;
        };
        building.deps.libraryList = () => library;
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration "long table"');
        assert.match(await building.say(Ana, '/model long table table 2'), /long table now looks like glass \(table 2\)/);
        assert.deepEqual(store.byId('i1')!.data.look, { name: 'table', n: 2 });
        //  its default, without a number
        await building.say(Ana, '/model long table table');
        assert.deepEqual(store.byId('i1')!.data.look, { name: 'table', n: 1 });
        assert.match(await building.say(Ana, '/model long table chair'), /no "chair" to choose/);
        assert.match(await building.say(Ana, '/model long table table 7'), /no "table" 7 to choose/);
        //  a shape takes the look's place, and the other way round
        assert.match(await building.say(Ana, '/shape long table ball'), /long table is now a ball/);
        assert.equal(store.byId('i1')!.data.look, undefined);
        assert.equal(store.byId('i1')!.data.shape, 'ball');
        assert.match(await building.say(Ana, '/shape long table blob'), /isn't a shape/);
        await building.say(Ana, '/model long table table');
        assert.equal(store.byId('i1')!.data.shape, undefined);
        assert.match(await building.say(Ana, '/model long table none'), /long table looks as its kind does again/);
        assert.equal(store.byId('i1')!.data.look, undefined);
        //  the build panel's list, and the edit API's fields
        await building.edit(Ana, { op: 'mode', on: true });
        assert.deepEqual((building.buildingOf(Ana) as { library?: unknown }).library, library);
        const r = await building.edit(Ana, { op: 'facts', thing: 'i1', shape: 'dart' });
        assert.ok(r.ok, r.code);
        assert.equal(store.byId('i1')!.data.shape, 'dart');
    });

    it('makes a thing solid, all of it or in parts, and not again', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration stall');
        assert.match(await building.say(Ana, '/solid stall on'), /stall is solid now/);
        assert.equal(store.byId('i1')!.data.solid, true);
        assert.match(await building.say(Ana, '/solid stall off'), /can be walked through/);
        assert.equal(store.byId('i1')!.data.solid, undefined);
        assert.match(await building.say(Ana, '/solid stall maybe'), /\/solid THING on\|off/);
        const part = (x: number, wide: number) => ({ at: { x, z: 0 }, size: { x: wide, z: 0.2 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 2, y: 2, z: 1 } });
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', solid: [part(0.9, 0.4), part(5, 1)] })).ok);
        assert.deepEqual(store.byId('i1')!.data.solid, [part(0.85, 0.3)], 'kept within its box');
        assert.equal((await building.edit(Ana, { op: 'facts', thing: 'i1', solid: [] })).ok, true);
        assert.equal(store.byId('i1')!.data.solid, undefined);
    });

    it("says when a thing whose model wakes wakes: as someone comes near, or while anyone is in the room (build_looks_content.md §13)", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make light lamp');
        const lamp = () => building.entities('en').find(e => 'built:i1' === e.id)!;
        assert.equal(lamp().wakes, undefined, 'near by default');
        assert.match(await building.say(Ana, '/wakes lamp room'), /lamp is awake while anyone is in the room/);
        assert.equal(store.byId('i1')!.data.wakes, 'room');
        assert.equal(lamp().wakes, 'room');
        assert.match(await building.say(Ana, '/wakes lamp soon'), /isn't when a thing wakes: near or room/);
        assert.equal(store.byId('i1')!.data.wakes, 'room');
        assert.match(await building.say(Ana, '/wakes lamp near'), /lamp wakes as someone comes near/);
        assert.equal(store.byId('i1')!.data.wakes, 'near');
        assert.match(await building.say(Ana, '/wakes'), /\/wakes THING near\|room/);
        //  the cable from whoever uses it
        assert.match(await building.say(Ana, '/cable lamp on'), /A cable runs to the lamp from whoever uses it: a soft glow/i);
        assert.match(await building.say(Ana, '/cable lamp auto'), /No cable runs to/);
        assert.match(await building.say(Ana, '/cable lamp'), /\/cable THING on\|off/);
        //  the edit API's field
        await building.edit(Ana, { op: 'mode', on: true });
        const r = await building.edit(Ana, { op: 'facts', thing: 'i1', wakes: 'room' });
        assert.ok(r.ok, `${r.code} ${r.said}`);
        assert.equal(lamp().wakes, 'room');
        //  one that streams or runs code wakes for the room unless its
        //  builder says otherwise
        await building.say(Ana, '/make decoration radio');
        const radio = () => building.entities('en').find(e => 'built:i2' === e.id)!;
        assert.equal(radio().wakes, undefined);
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', player: 'radio' })).ok);
        assert.equal(radio().wakes, 'room');
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', wakes: 'near' })).ok);
        assert.equal(radio().wakes, undefined);
        assert.equal(store.byId('i2')!.data.wakes, 'near');
    });

    it("plays the room's stations on a radio: on and off, stepping round, anyone in the room (resource_node.md §1.2)", async () => {
        const { building, world } = made();
        let stations = [{ id: 'hubnode/one', name: 'one' }, { id: 'anadeck/two', name: 'two' }];
        building.deps.stations = place => ('garden' === place ? stations : []);
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration radio');
        await building.say(Ana, '/make decoration lamp');
        await building.edit(Ana, { op: 'mode', on: true });
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', player: 'radio' })).ok);
        assert.ok(!(await building.edit(Ana, { op: 'facts', thing: 'i1', player: 'jukebox' })).ok);
        const radio = () => building.entities('en').find(e => 'built:i1' === e.id)!;
        assert.deepEqual([radio().player, radio().on, radio().tuned], ['radio', false, undefined]);
        //  anyone in the room, typed or by the edit API
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/tune radio on'), /radio plays one, from hubnode's node/);
        assert.deepEqual([radio().on, radio().tuned], [true, 'hubnode/one']);
        assert.match(await building.say(Ben, '/tune radio next'), /plays two/);
        assert.match(await building.say(Ben, '/tune radio next'), /plays one/);
        assert.match(await building.say(Ben, '/tune radio previous'), /plays two/);
        const off = await building.edit(Ben, { op: 'tune', thing: 'i1', on: false });
        assert.ok(off.ok, JSON.stringify(off));
        assert.equal(radio().on, false);
        assert.equal(radio().tuned, 'anadeck/two', 'its station kept while off');
        //  its station gone: the first there is
        stations = [{ id: 'hubnode/one', name: 'one' }];
        await building.say(Ben, '/tune radio');
        assert.deepEqual([radio().on, radio().tuned], [true, 'hubnode/one']);
        //  its station begun when switched on or changed
        assert.ok(radio().playingSince);
        //  no more playing in a room than it allows: two where it doesn't say
        stations = [{ id: 'hubnode/one', name: 'one' }];
        await building.say(Ana, '/make decoration radio two');
        await building.say(Ana, '/make decoration radio three');
        await building.edit(Ana, { op: 'facts', thing: 'i3', player: 'radio' });
        await building.edit(Ana, { op: 'facts', thing: 'i4', player: 'radio' });
        assert.match(await building.say(Ben, '/tune radio two on'), /plays one/);
        assert.match(await building.say(Ben, '/tune radio three on'), /2 radios are playing here already/);
        await building.say(Ben, '/tune radio off');
        assert.equal(radio().playingSince, undefined, 'none while off');
        assert.match(await building.say(Ben, '/tune radio three on'), /plays one/);
        await building.say(Ben, '/tune radio three off');
        stations = [];
        assert.match(await building.say(Ben, '/tune radio on'), /no node offers a station here/);
        assert.match(await building.say(Ben, '/tune lamp on'), /doesn't play anything/);
    });

    it("says the room's node interface in words, for anyone there (resource_node.md §1.2)", async () => {
        const { building, world } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/interface'), /Nothing here is wired to a node/);
        building.deps.nodeInterface = place => ('garden' === place ? 'The node interface here joins 1 node.' : '');
        assert.equal(await building.say(Ben, '/interface'), 'The node interface here joins 1 node.');
        const r = await building.edit(Ben, { op: 'interface' });
        assert.ok(r.ok);
    });

    it("copies a file shared with one into one's own node, by typing or the edit API (resource_node.md §5.5)", async () => {
        const { building, world } = made();
        world.enter(Ben);
        assert.match(await building.say(Ben, '/copy'), /\/copy/);
        assert.match(await building.say(Ben, '/copy song.ogg'), /isn't on here|can't copy|not on/i);
        const asked: [string, string][] = [];
        building.deps.copyFile = async (did, file) => {
            asked.push([did, file]);
            return 'song.ogg' === file ? { ok: true, said: 'Your node bensnode is fetching song.ogg into its inbox.' } : { ok: false, said: 'Nothing called that is shared with you.' };
        };
        assert.equal(await building.say(Ben, '/copy song.ogg'), 'Your node bensnode is fetching song.ogg into its inbox.');
        const r = await building.edit(Ben, { op: 'copy', file: 'nope.txt' });
        assert.equal(r.said, 'Nothing called that is shared with you.');
        assert.deepEqual(asked, [[Ben, 'song.ogg'], [Ben, 'nope.txt']]);
    });

    it("shows a node terminal's drives when it's used by hand, a tool held working on it as before (resource_node.md §1.2)", async () => {
        const { building, world } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration terminal');
        await building.say(Ana, '/make decoration lamp');
        await building.edit(Ana, { op: 'mode', on: true });
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', terminal: 'all' })).ok);
        await building.edit(Ana, { op: 'mode', on: false });
        const asked: [string, string][] = [];
        building.deps.terminalFiles = (did, thing) => {
            asked.push([did, thing]);
            return 'Terminal opens 1 drive.';
        };
        assert.equal(await building.say(Ana, '/use terminal'), 'Terminal opens 1 drive.');
        const r = await building.edit(Ana, { op: 'use', thing: 'i1' });
        assert.ok(r.ok);
        assert.equal(r.said, 'Terminal opens 1 drive.');
        assert.deepEqual(asked, [[Ana, 'built:i1'], [Ana, 'built:i1']]);
        //  not a terminal: as before (no tool held)
        assert.doesNotMatch(await building.say(Ana, '/use lamp'), /drive/);
    });

    it("makes a seat a player's place at a game, and its side, or not (2026-12-21)", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make seat red chair');
        await building.edit(Ana, { op: 'mode', on: true });
        const game = 'object:did:plc:cool/chess';
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', plays: game, playsAs: 'White' })).ok);
        assert.deepEqual(store.byId('i1')!.data.plays, { game, side: 'white' });
        assert.deepEqual(building.entities('en').find(e => 'built:i1' === e.id)!.plays, { game, side: 'white' });
        //  the side alone, changed
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', playsAs: 'black' })).ok);
        assert.deepEqual(store.byId('i1')!.data.plays, { game, side: 'black' });
        //  not a game, not a side
        assert.ok(!(await building.edit(Ana, { op: 'facts', thing: 'i1', plays: 'chess' })).ok);
        assert.ok(!(await building.edit(Ana, { op: 'facts', thing: 'i1', playsAs: 'red team!' })).ok);
        assert.deepEqual(store.byId('i1')!.data.plays, { game, side: 'black' });
        //  none
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', plays: 'none' })).ok);
        assert.equal(store.byId('i1')!.data.plays, undefined);
        assert.equal(building.entities('en').find(e => 'built:i1' === e.id)!.plays, undefined);
    });

    it('makes a thing a globe of the Earth, or not (H50)', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration earth');
        await building.edit(Ana, { op: 'mode', on: true });
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', globe: 'Earth' })).ok);
        assert.equal(store.byId('i1')!.data.globe, 'earth');
        assert.equal(building.entities('en').find(e => 'built:i1' === e.id)!.globe, 'earth');
        const mars = await building.edit(Ana, { op: 'facts', thing: 'i1', globe: 'mars' });
        assert.ok(!mars.ok);
        assert.match(mars.said, /isn't a globe the views draw: earth, or none/);
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', globe: 'none' })).ok);
        assert.equal(store.byId('i1')!.data.globe, undefined);
        assert.equal(building.entities('en').find(e => 'built:i1' === e.id)!.globe, undefined);
    });

    it("wires a thing to a node, and makes one a node terminal (resource_node.md §1.2)", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration radio');
        await building.say(Ana, '/make decoration terminal');
        await building.edit(Ana, { op: 'mode', on: true });
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', node: 'Hub' })).ok);
        assert.equal(store.byId('i1')!.data.node, 'hub');
        const entity = () => building.entities('en').find(e => 'built:i1' === e.id)!;
        assert.equal(entity().node, 'hub');
        //  only the hub's, for now
        const r = await building.edit(Ana, { op: 'facts', thing: 'i1', node: 'leaf:other' });
        assert.ok(!r.ok);
        assert.equal(store.byId('i1')!.data.node, 'hub');
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', node: 'none' })).ok);
        assert.equal(store.byId('i1')!.data.node, undefined);
        //  a terminal: all, a list, or none
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', terminal: 'all' })).ok);
        assert.equal(store.byId('i2')!.data.terminal, 'all');
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', terminal: ['hub', 'HUB'] })).ok);
        assert.deepEqual(store.byId('i2')!.data.terminal, ['hub']);
        assert.deepEqual(building.entities('en').find(e => 'built:i2' === e.id)!.terminal, ['hub']);
        assert.ok(!(await building.edit(Ana, { op: 'facts', thing: 'i2', terminal: 'some' as never })).ok);
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', terminal: [] })).ok);
        assert.equal(store.byId('i2')!.data.terminal, undefined);
        //  a screen showing rain, or nothing (1.19)
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', screen: 'Rain' })).ok);
        assert.equal(building.entities('en').find(e => 'built:i2' === e.id)!.screen, 'rain');
        assert.ok(!(await building.edit(Ana, { op: 'facts', thing: 'i2', screen: 'cartoons' })).ok);
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', screen: 'none' })).ok);
        assert.equal(building.entities('en').find(e => 'built:i2' === e.id)!.screen, undefined);
        //  a game it holds (H49): a board's chessboard by its object id, or none
        const game = 'object:did:plc:cool/chess';
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', game })).ok);
        assert.equal(building.entities('en').find(e => 'built:i2' === e.id)!.game, game);
        assert.ok(!(await building.edit(Ana, { op: 'facts', thing: 'i2', game: 'the chessboard' })).ok);
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i2', game: 'none' })).ok);
        assert.equal(building.entities('en').find(e => 'built:i2' === e.id)!.game, undefined);
    });

    it("gives a thing its look's own proportions at its height, so it's as tall as it's drawn", async () => {
        const { building, world, store } = made();
        building.deps.library = (name, n) => ('desk' === name ? { name, n: n ?? 1, words: 'a desk', suits: ['decoration'], size: { x: 0.73, y: 0.38, z: 0.39 } } : null);
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make decoration desk');
        await building.edit(Ana, { op: 'mode', on: true });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 1.4, y: 0.75, z: 0.7 } });
        assert.ok((await building.edit(Ana, { op: 'facts', thing: 'i1', look: 'desk' })).ok);
        assert.deepEqual(store.byId('i1')!.data.size, { x: 1.44, y: 0.75, z: 0.77 });
        //  a size given with it stands
        await building.edit(Ana, { op: 'facts', thing: 'i1', look: 'desk', size: { x: 2, y: 0.5, z: 1 } });
        assert.deepEqual(store.byId('i1')!.data.size, { x: 2, y: 0.5, z: 1 });
        //  its own again: the model's, as made; sent or typed, one step to undo
        const own = await building.edit(Ana, { op: 'facts', thing: 'i1', ownSize: true });
        assert.deepEqual([own.ok, own.code, store.byId('i1')!.data.size], [true, 'build.facts.size', { x: 0.73, y: 0.38, z: 0.39 }]);
        await building.edit(Ana, { op: 'undo' });
        assert.deepEqual(store.byId('i1')!.data.size, { x: 2, y: 0.5, z: 1 });
        await building.say(Ana, '/size desk own');
        assert.deepEqual(store.byId('i1')!.data.size, { x: 0.73, y: 0.38, z: 0.39 });
        //  without a model of its own, its kind's; from a kit, the kit's
        await building.edit(Ana, { op: 'facts', thing: 'i1', look: 'none', size: { x: 2, y: 0.5, z: 1 } });
        await building.edit(Ana, { op: 'kit', name: 'bench', thing: 'i1' });
        await building.edit(Ana, { op: 'facts', thing: 'i1', size: { x: 3, y: 3, z: 3 } });
        await building.edit(Ana, { op: 'facts', thing: 'i1', ownSize: true });
        assert.deepEqual(building.entities('en').find(x => 'built:i1' === x.id)!.size, { x: 2, y: 0.5, z: 1 });
        await building.say(Ana, '/make decoration crate');
        const crate = store.byId('i2')!;
        await building.edit(Ana, { op: 'facts', thing: crate.id, size: { x: 3, y: 3, z: 3 } });
        await building.edit(Ana, { op: 'facts', thing: crate.id, ownSize: true });
        assert.deepEqual(store.byId(crate.id)!.data.size, KindSizes.decoration);
        assert.equal((await building.edit(Ana, { op: 'facts', thing: 'i1', ownSize: 'yes' } as never)).code, 'edit.bad');
        //  never wider than its place (the garden is 10 m across)
        assert.deepEqual(proportioned({ x: 4, y: 1, z: 1 }, 5, 10, 6), { x: 10, y: 2.5, z: 2.5 });
    });

    it("chooses a place's floor and walls from the library by name and number, and says what it has (looks step c)", async () => {
        const { building, world, store } = made();
        const library = [
            { name: 'table', about: 'a table', suits: ['decoration'], kind: 'model' as const, default: 1, variants: [{ n: 1, words: 'wooden' }] },
            { name: 'wood', about: 'boards', suits: ['floor'], kind: 'picture' as const, default: 1, variants: [{ n: 1, words: 'warm oak strips' }, { n: 2, words: 'pale pine boards' }] },
            { name: 'street', about: 'a street', suits: ['room'], kind: 'model' as const, default: 1, variants: [{ n: 1, words: 'an old street' }] },
            { name: 'plaster', about: 'plaster', suits: ['wall'], kind: 'picture' as const, default: 1, variants: [{ n: 1, words: 'smooth white plaster' }] },
        ];
        building.deps.library = (name, n, kind = 'model') => {
            const l = library.find(x => x.name === name && x.kind === kind);
            const v = l?.variants.find(x => x.n === (n ?? l.default));
            return l && v ? { name, n: v.n, words: v.words, suits: l.suits } : null;
        };
        building.deps.libraryList = () => library;
        const raw = () => (store.rawPlaces() as { id: string; floor?: unknown; walls?: unknown; sky?: unknown; grid?: unknown; tint?: unknown; shape?: unknown; start?: unknown }[]).find(p => 'garden' === p.id)!;
        world.enter(Ana);
        world.go(Ana, 'north');
        //  what there is, in words: anyone may ask
        assert.match(await building.say(Ana, '/floor ?'), /for floor: wood\. Add a \?/);
        assert.match(await building.say(Ana, '/floor wood ?'), /wood: 1: warm oak strips \(the default\); 2: pale pine boards/);
        assert.match(await building.say(Ana, '/walls ?'), /for wall: plaster/);
        assert.match(await building.say(Ana, '/walls stone ?'), /no "stone"/);
        //  chosen, kept by name and number with the place
        assert.match(await building.say(Ana, '/floor wood 2'), /The Garden's floor is now pale pine boards \(wood 2\)/);
        assert.deepEqual(raw().floor, { name: 'wood', n: 2 });
        assert.deepEqual(world.place('garden')!.floor, { name: 'wood', n: 2 }, 'the world has it at once');
        assert.match(await building.say(Ana, '/walls plaster'), /walls are now smooth white plaster \(plaster 1\)/);
        assert.deepEqual(raw().walls, { name: 'plaster', n: 1 });
        //  a model of the whole place, in place of both (space 1.43)
        assert.match(await building.say(Ana, '/scene ?'), /for room: street/);
        assert.match(await building.say(Ana, '/scene table'), /no scene "table"/, 'a model that suits no place');
        assert.match(await building.say(Ana, '/scene street'), /The Garden is now an old street \(street 1\)/);
        assert.deepEqual(world.place('garden')!.scene, { name: 'street', n: 1 });
        assert.match(await building.say(Ana, '/scene none'), /its own floor and walls again/);
        assert.equal(world.place('garden')!.scene, undefined);
        //  a wall's on a floor, a model, a number it lacks: refused
        assert.match(await building.say(Ana, '/floor plaster'), /no floor "plaster"/);
        assert.match(await building.say(Ana, '/floor table'), /no floor "table"/);
        assert.match(await building.say(Ana, '/floor wood 9'), /no floor "wood" 9/);
        //  only builders choose; back to the hub's
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/floor wood 1'), /can't build/);
        assert.match(await building.say(Ana, '/floor none'), /The Garden's floor is the hub's again/);
        assert.equal(raw().floor, undefined);
        //  the edit API's fields
        const r = await building.edit(Ana, { op: 'surface', surface: 'floor', look: 'wood', variant: 1 });
        assert.ok(r.ok, r.code);
        assert.deepEqual(raw().floor, { name: 'wood', n: 1 });
        const asked = await building.edit(Ben, { op: 'library', suits: 'wall' });
        assert.match(asked.said, /plaster/);
        //  the sky: a colour by name or #rrggbb, none for the viewer's own
        assert.match(await building.say(Ana, '/sky white'), /The Garden's sky is now white/);
        assert.equal(raw().sky, '#f2f2f2');
        assert.match(await building.say(Ana, '/sky mauve'), /\/sky COLOUR/);
        assert.match(await building.say(Ben, '/sky red'), /can't build/);
        const sky = await building.edit(Ana, { op: 'surface', surface: 'sky', colour: '#ffffff' });
        assert.ok(sky.ok, sky.code);
        assert.equal(raw().sky, '#ffffff');
        //  the real stars (H50)
        assert.match(await building.say(Ana, '/sky stars'), /The Garden's sky is now stars/);
        assert.equal(raw().sky, 'stars');
        assert.match(await building.say(Ana, '/sky none'), /The Garden's sky is each viewer's own again/);
        assert.equal(raw().sky, undefined);
        //  the grid in 3D: off, and on again (left out)
        assert.match(await building.say(Ana, '/grid off'), /The Garden's grid is off/);
        assert.equal(raw().grid, false);
        assert.match(await building.say(Ana, '/grid maybe'), /\/grid off/);
        assert.match(await building.say(Ben, '/grid on'), /can't build/);
        assert.match(await building.say(Ana, '/grid on'), /The Garden's grid is drawn again/);
        assert.equal(raw().grid, undefined);
        //  the walls' tint: off, and on again
        assert.match(await building.say(Ana, '/tint off'), /The Garden's walls aren't tinted now/);
        assert.equal(raw().tint, false);
        assert.match(await building.say(Ana, '/tint on'), /The Garden's walls are tinted again/);
        assert.equal(raw().tint, undefined);
        //  where people come in: here, facing a way; near the middle again
        assert.match(await building.say(Ana, '/start here facing west'), /People come into The Garden here now, facing west/);
        assert.equal((raw().start as { facing: number }).facing, 270);
        assert.match(await building.say(Ana, '/start there'), /\/start here/);
        assert.match(await building.say(Ben, '/start none'), /can't build/);
        assert.match(await building.say(Ana, '/start none'), /near its middle again/);
        assert.equal(raw().start, undefined);
        //  the place's shape (the owner's, 2026-12-22): an octagon, round,
        //  a rectangle again
        assert.match(await building.say(Ana, '/shape here octagon'), /The Garden is now an octagon/);
        assert.equal(raw().shape, 'octagon');
        const round = await building.edit(Ana, { op: 'size', shape: 'round' });
        assert.ok(round.ok, round.code);
        assert.equal(raw().shape, 'round');
        assert.match(await building.say(Ana, '/shape here round 8'), /The Garden is now round .*eight arcs/);
        assert.equal(raw().shape, 'round8');
        assert.match(await building.say(Ana, '/shape here round 4'), /The Garden is now round .*four arcs/);
        assert.equal(raw().shape, 'round');
        assert.match(await building.say(Ana, '/shape here round 6'), /\/shape here rectangle, octagon, round, round 8, sphere or sphere 8/);
        assert.match(await building.say(Ana, '/shape here star'), /\/shape here rectangle, octagon, round, round 8, sphere or sphere 8/);
        assert.match(await building.say(Ben, '/shape here octagon'), /can't build/);
        //  a sphere wants a square place
        assert.match(await building.say(Ana, '/shape here sphere'), /make it square first/);
        assert.match(await building.say(Ana, '/size here 12 by 12'), /The Garden is now 39.4 ft by 39.4 ft/);
        assert.match(await building.say(Ana, '/shape here sphere 8'), /The Garden is now a sphere/);
        assert.equal(raw().shape, 'sphere8');
        assert.match(await building.say(Ana, '/size here 12 by 10'), /same size both ways/);
        assert.match(await building.say(Ana, '/shape here rectangle'), /The Garden is a rectangle again/);
        assert.equal(raw().shape, undefined);
    });

    it('names its version, its ops and the kinds, for tools and help', () => {
        const { building } = made();
        const caps = building.capabilities();
        assert.equal(caps.space, '1.74', "the space protocol's version, which the edit API is part of");
        assert.ok(caps.ops.includes('make') && caps.ops.includes('publish') && caps.ops.includes('facts') && caps.ops.includes('kit') && caps.ops.includes('rules'));
        assert.deepEqual(caps.kinds, ['decoration', 'sign', 'seat', 'light', 'tool', 'partition', 'figure']);
    });
});

const pick = (r: { ok: boolean; code: string }) => [r.ok, r.code];

describe("the hub's command list (step 3c)", () => {
    it("names every command, with how it is typed and what it does, in the reader's language", () => {
        const { building } = made();
        const list = building.commands('en');
        assert.deepEqual(list.map(c => c.name), ['build', 'make', 'move', 'turn', 'describe', 'rename', 'write', 'remove', 'clone', 'group', 'put', 'removed', 'restore', 'feature', 'start', 'dynamic', 'board', 'features', 'dig', 'size', 'tilt', 'undig', 'carry', 'kit', 'kits', 'physics', 'paint', 'inflate', 'deflate', 'changes', 'react', 'flight', 'model', 'shape', 'solid', 'part', 'material', 'export', 'pose', 'copies', 'fit', 'wear', 'wakes', 'cable', 'takes', 'heights', 'satellites', 'doorway', 'window', 'openings', 'connect', 'disconnect', 'floor', 'walls', 'scene', 'sky', 'grid', 'tint', 'take', 'drop', 'sit', 'stand', 'tune', 'interface', 'files', 'copy', 'throw', 'grab', 'touch', 'home', 'exit', 'gate', 'gates', 'builders', 'moderators', 'houserules', 'agree', 'undo', 'redo', 'history', 'draft', 'publish', 'conflicts', 'keep', 'discard', 'share', 'team', 'drafts']);
        assert.deepEqual(list[1], { name: 'make', usage: '/make KIND "NAME" [by FEATURE]', about: 'make a seat, sign, light, partition or decoration', map: 'Build, a kind in the bar, then click the floor' });
        assert.ok(list.every(c => c.usage.startsWith(`/${c.name}`) && c.about && !c.about.startsWith('command.')));
    });
});

describe('drafts (step 3b)', () => {
    const empty = (): LiveState => ({ entities: [], presence: [], groups: [], links: [] });
    const builtIn = (state: LiveState) => state.entities.filter(e => 'built' === e.type).map(e => [e.id, (e as { draft?: boolean }).draft ?? false]);

    it('lets anyone draft, unseen by others; publishing needs the rights, so a visitor shares it with an owner', async () => {
        const { building, world, store, drafts } = made();
        world.enter(Ben);
        world.go(Ben, 'north');
        assert.match(await building.say(Ben, '/draft'), /You're drafting The Garden/);
        assert.equal(building.drafting(Ben), true);
        assert.match(await building.say(Ben, '/make seat stool by the east wall'), /A stool \(d1\) now stands/);
        assert.equal(store.instances('garden').length, 0, 'nothing real yet');
        //  only Ben sees it, faded
        assert.deepEqual(builtIn(building.overlay(Ben, empty())), [['built:d1', true]]);
        assert.deepEqual(builtIn(building.overlay(Ana, empty())), []);
        assert.match(await building.say(Ben, '/publish'), /can't publish in The Garden: add one of its builders to your draft's \/team/);
        assert.match(await building.say(Ben, `/share ${Ana}`), new RegExp(`seen by: ${Ana}`));
        assert.deepEqual(builtIn(building.overlay(Ana, empty())), [['built:d1', true]]);
        //  kept across a restart
        assert.equal(new Drafts(drafts.db).get(Ben, 'garden')!.next, 2);
        assert.match(await building.say(Ben, '/discard'), /Your draft of The Garden is gone/);
        assert.equal(building.drafting(Ben), false);
        assert.deepEqual(builtIn(building.overlay(Ana, empty())), []);
    });

    it("publishes a builder's draft as one version, merged with changes made meanwhile", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make seat bench by the north wall');
        await building.say(Ana, '/make sign welcome on the south wall');
        const before = store.history('garden').length;
        await building.say(Ana, '/draft');
        await building.say(Ana, '/make light lamp by the bench');
        await building.say(Ana, '/rename welcome "notice"');
        await building.say(Ana, '/describe here A quiet garden.');
        await building.say(Ana, '/size here 12 by 9', 'en-gb', 'metric');
        assert.deepEqual(world.place('garden')!.size, { x: 10, z: 8 }, 'the real place as it was');
        //  Ben changes the real place meanwhile: something new, a thing Ana
        //  didn't touch, and two things she did
        const config = building.deps.config;
        store.add('kind:decoration', 'garden', { kind: 'decoration', title: 'urn', at: { x: -3, y: 0, z: 2 }, facing: 0 }, Ben, 'made urn');
        const bench = store.instances('garden').find(i => 'bench' === i.data.title)!;
        store.update(bench.id, 'garden', { ...bench.data, description: 'Old oak.' }, Ben, 'described bench');
        const sign = store.instances('garden').find(i => 'welcome' === i.data.title)!;
        store.update(sign.id, 'garden', { ...sign.data, title: 'board' }, Ben, 'renamed welcome');
        const raws = (store.rawPlaces() as Record<string, unknown>[]).map(r => ('garden' === r.id ? { ...r, description: 'A noisy garden.' } : r));
        store.importPlaces(config, raws, Ben, 'described');
        assert.match(await building.say(Ana, '/draft'), /2 changes clash with changes made since you began/);
        //  what merges goes in; the clashes stay in the draft
        const published = await building.say(Ana, '/publish');
        assert.match(published, /Published what merged into The Garden.*2 changes clash .* stay in your draft: notice, description\./);
        assert.deepEqual(store.instances('garden').map(i => i.data.title).sort(), ['bench', 'board', 'lamp', 'urn']);
        assert.equal(store.byId(bench.id)!.data.description, 'Old oak.', "Ben's change to what Ana didn't touch stays");
        assert.deepEqual(world.place('garden')!.size, { x: 12, z: 9 });
        assert.equal(world.place('garden')!.description, 'A noisy garden.');
        assert.equal(building.drafting(Ana), true, 'the clashes are still in her draft');
        const listed = await building.say(Ana, '/conflicts');
        assert.match(listed, new RegExp(`clash with changes made since you began \\(by ${Ben}\\)`));
        assert.match(listed, /description: yours: "A quiet garden\." Now: "A noisy garden\."/);
        assert.match(listed, /notice: yours: A notice stands against the south wall. Now: A board stands against the south wall./);
        //  settled one at a time, then published
        assert.match(await building.say(Ana, '/keep theirs description'), /Your change to description is dropped/);
        assert.match(await building.say(Ana, '/keep both notice'), /Yours becomes a new notice beside theirs/);
        assert.match(await building.say(Ana, '/conflicts'), /Nothing in your draft of The Garden clashes/);
        const again = await building.say(Ana, '/publish');
        assert.match(again, /now The Garden for everyone/);
        assert.match(again, /placed nearby, roughly/, 'the new notice stood where the board is');
        assert.deepEqual(store.instances('garden').map(i => i.data.title).sort(), ['bench', 'board', 'lamp', 'notice', 'urn']);
        assert.equal(world.place('garden')!.description, 'A noisy garden.');
        assert.equal(building.drafting(Ana), false);
        assert.equal(store.history('garden')[0]!.note, 'published a draft');
        assert.ok(store.history('garden').length > before);
    });

    it("keeps one's own over another's change only when told, and notes whose it replaced", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make seat bench by the north wall');
        await building.say(Ana, '/draft');
        await building.say(Ana, '/rename bench "pew"');
        const bench = store.instances('garden')[0]!;
        store.update(bench.id, 'garden', { ...bench.data, title: 'settle' }, Ben, 'renamed bench');
        assert.match(await building.say(Ana, '/publish'), /Nothing published: your one change clashes .*\(pew\)/);
        assert.equal(store.byId(bench.id)!.data.title, 'settle');
        assert.match(await building.say(Ana, '/keep both sky'), /Nothing called "sky" clashes/);
        assert.match(await building.say(Ana, '/keep mine pew'), /Yours for pew, over the change made since/);
        assert.match(await building.say(Ana, '/publish'), /now The Garden for everyone/);
        assert.equal(store.byId(bench.id)!.data.title, 'pew');
        assert.equal(store.history('garden')[0]!.note, `published a draft, over changes by ${Ben}`);
        //  and, like any version, Ben's can be had back
        assert.equal(store.history('garden')[1]!.by, Ben);
    });

    it('drops a change one undid, and things another removed meanwhile clash with ones changed', async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make seat bench by the north wall');
        await building.say(Ana, '/make seat stool by the east wall');
        await building.say(Ana, '/draft');
        await building.say(Ana, '/rename bench "pew"');
        await building.say(Ana, '/undo');
        await building.say(Ana, '/describe stool Three legs.');
        const stool = store.instances('garden').find(i => 'stool' === i.data.title)!;
        const bench = store.instances('garden').find(i => 'bench' === i.data.title)!;
        store.update(bench.id, 'garden', { ...bench.data, title: 'settle' }, Ben, 'renamed bench');
        store.removeId(stool.id, Ben, 'removed stool');
        const listed = await building.say(Ana, '/conflicts');
        assert.match(listed, /stool: yours: A stool stands .*"Three legs\." Now: taken away\./);
        assert.doesNotMatch(listed, /bench|settle|pew/, 'the undone rename is no change at all');
        assert.match(await building.say(Ana, '/keep mine stool'), /Yours for stool/);
        await building.say(Ana, '/publish');
        assert.equal(store.byId(stool.id)!.data.description, 'Three legs.', 'back, under its own id');
        assert.equal(store.byId(bench.id)!.data.title, 'settle');
    });

    it('digs a place in a draft: a private copy only its builder and those they share it with see and go into, made real by publishing', async () => {
        const { building, world, store, registry } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        world.enter(Ben);
        world.go(Ben, 'north');
        await building.say(Ana, '/draft');
        assert.match(await building.say(Ana, '/dig east "The Shed" 5 by 4', 'en-gb', 'metric'), /You dig east: The Shed/);
        assert.equal(store.rawPlaces().length, 2, 'nothing real yet');
        assert.deepEqual(world.place('shed')!.draftOf, { owner: Ana, place: 'garden' });
        //  others have no such way, and can't go in
        assert.match(world.go(Ben, 'east')!, /no exit called east/);
        assert.ok(world.mayEnter(Ben, 'shed'));
        //  its builder has, and goes in; what they make there is in the draft
        assert.equal(world.go(Ana, 'east'), null);
        assert.equal(world.where.get(Ana)!.place, 'shed');
        assert.match(await building.say(Ana, '/make seat stool'), /A stool \(d1\) now stands/);
        assert.equal(store.instances('shed').length, 0);
        const empty = (): LiveState => ({ entities: [], presence: [], groups: [], links: [] });
        const garden = { id: 'zone:garden', type: 'zone', exits: [{ name: 'south', to: 'zone:entry' }] } as unknown as LiveState['entities'][number];
        const seen = building.overlay(Ana, { ...empty(), entities: [garden] }).entities;
        assert.deepEqual(seen.filter(e => 'built' === e.type).map(e => (e as { zone: string }).zone), ['zone:shed']);
        assert.deepEqual((seen.find(e => e.id === 'zone:garden') as unknown as { exits: { name: string }[] }).exits.map(x => x.name), ['south', 'east']);
        assert.equal(building.overlay(Ben, { ...empty(), entities: [garden] }).entities.length, 1, 'Ben sees nothing of it');
        //  shared: Ben sees it and may go in, but only Ana builds there
        await building.say(Ana, `/share ${Ben}`);
        assert.equal(building.maySee(Ben, 'shed'), true);
        assert.equal(world.go(Ben, 'east'), null);
        assert.equal(world.where.get(Ben)!.place, 'shed');
        assert.match(await building.say(Ben, '/make seat crate'), /The Shed is in someone else's draft/);
        //  meanwhile the garden gets another exit: no clash with the new one
        const raws = (store.rawPlaces() as Record<string, unknown>[]).map(r => ('garden' === r.id ? { ...r, exits: [{ name: 'west', to: 'entry' }] } : r));
        store.importPlaces(building.deps.config, raws, Ben, 'exit west');
        building.reload();
        assert.match(await building.say(Ana, '/publish'), /now The Garden for everyone/);
        assert.equal(world.place('shed')!.draftOf, undefined, 'real now');
        assert.deepEqual(world.place('garden')!.exits.map(e => e.name).sort(), ['east', 'south', 'west']);
        assert.deepEqual(store.instances('shed').map(i => i.data.title), ['stool']);
        assert.equal(world.where.get(Ana)!.place, 'shed', 'still in it');
        assert.equal(world.where.get(Ben)!.place, 'shed');
        void registry;
    });

    it("puts its builder back where a draft's place was dug from when it goes, and keeps the place across a restart", async () => {
        const { building, world, store, drafts } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/draft');
        await building.say(Ana, '/dig up "The Loft"');
        world.go(Ana, 'up');
        assert.equal(world.where.get(Ana)!.place, 'loft');
        //  kept: a new world from the same store and drafts has it
        const again = new Building({ ...building.deps, drafts: new Drafts(drafts.db) });
        again.reload();
        assert.equal(world.place('loft')!.draftOf!.owner, Ana);
        assert.match(await building.say(Ana, '/discard'), /Your draft of The Garden is gone/);
        assert.equal(world.place('loft'), null);
        assert.equal(world.where.get(Ana)!.place, 'garden', 'back where it was dug from');
        assert.equal(store.rawPlaces().length, 2);
    });

    it("lets a draft's team build in it with its builder, inside its private places too, and credits them all", async () => {
        const { building, world, store, drafts } = made();
        for (const who of [Ana, Ben]) {
            world.enter(who);
            world.go(who, 'north');
        }
        await building.say(Ana, '/draft');
        await building.say(Ana, '/dig east "The Shed" 5 by 4', 'en-gb', 'metric');
        assert.match(await building.say(Ana, `/team ${Ben}`), new RegExp(`Building in your draft of The Garden with you: ${Ben}`));
        //  Ben's edits go into Ana's draft
        assert.match(await building.say(Ben, '/draft'), new RegExp(`building in ${Ana}'s draft of The Garden, on its team`));
        assert.equal(building.drafting(Ben), true);
        assert.match(await building.say(Ben, '/make seat crate by the west wall'), /A crate \(d1\) now stands/);
        assert.equal(store.instances('garden').length, 0);
        assert.equal(drafts.get(Ana, 'garden')!.things.d1!.data.title, 'crate');
        //  and into its private place, which he may go into
        assert.equal(world.go(Ben, 'east'), null);
        assert.match(await building.say(Ben, '/make seat stool'), /A stool \(d2\) now stands/);
        assert.match(await building.say(Ben, '/drafts'), new RegExp(`The Garden \\(3, ${Ana}'s, on its team\\)`));
        //  what only the builder does
        assert.match(await building.say(Ben, '/share group:signed-in'), new RegExp(`Only the draft's builder, ${Ana}`));
        assert.match(await building.say(Ben, '/discard'), /Only the draft's builder/);
        //  Ben may not build in the garden, so he can't publish it
        assert.match(await building.say(Ben, '/publish'), /can't publish in The Garden/);
        assert.match(await building.say(Ana, '/publish'), /now The Garden for everyone/);
        assert.equal(store.history('garden')[0]!.note, `published a draft with ${Ben}`);
        assert.deepEqual(store.instances().filter(i => i.type.startsWith('kind:')).map(i => [i.place, i.data.title]).sort(), [['garden', 'crate'], ['shed', 'stool']]);
    });

    it('stops those taken off a team building in the draft, and puts them out of its places', async () => {
        const { building, world, drafts } = made();
        for (const who of [Ana, Ben]) {
            world.enter(who);
            world.go(who, 'north');
        }
        await building.say(Ana, '/draft');
        await building.say(Ana, '/dig up "The Loft"');
        await building.say(Ana, `/team ${Ben}`);
        world.go(Ben, 'up');
        assert.equal(world.where.get(Ben)!.place, 'loft');
        await building.say(Ana, '/team none');
        assert.equal(world.where.get(Ben)!.place, 'garden', 'out of the loft');
        assert.equal(building.drafting(Ben), false);
        assert.match(await building.say(Ben, '/make seat stool'), /can't build in The Garden/);
        assert.deepEqual(Object.keys(drafts.get(Ana, 'garden')!.things), []);
    });
});

describe('where boards stand (build_hub_areas.md §7)', () => {
    it("an admin makes a place dynamic, fixes a board where they stand, and lets it go; a place's owner may not", async () => {
        const { building, world, store } = made();
        world.boards = () => ['coolbbs'];
        world.enter(Ana);
        world.go(Ana, 'north');
        assert.match(await building.say(Ana, '/dynamic on'), /Only the hub's admins/);
        assert.match(await building.say(Ana, '/board coolbbs here'), /Only the hub's admins/);
        building.deps.rights.deps.isAdmin = did => did === Ana;
        const raw = (id: string) => (store.rawPlaces() as { id: string; dynamic?: true; spots?: Record<string, unknown> }[]).find(p => id === p.id)!;
        assert.equal(world.standsIn('coolbbs'), 'entry');
        assert.match(await building.say(Ana, '/dynamic on'), /The Garden is dynamic now/);
        assert.equal(world.standsIn('coolbbs'), 'garden');
        assert.match(await building.say(Ana, '/dynamic off'), /isn't dynamic now/);
        assert.equal(raw('garden').dynamic, undefined);
        assert.match(await building.say(Ana, '/board coolbbs here'), /coolbbs stands here in The Garden now/);
        assert.equal(world.standsIn('coolbbs'), 'garden');
        assert.match(await building.say(Ana, '/board nosuch here'), /no board called nosuch/);
        //  to another place: out of the one it was in
        world.go(Ana, 'south');
        assert.ok((await building.edit(Ana, { op: 'board', name: 'coolbbs', at: { x: -3, z: 1 } })).ok);
        assert.deepEqual([raw('entry').spots, raw('garden').spots], [{ 'leaf:coolbbs': [-3, 1] }, undefined]);
        assert.match(await building.say(Ana, '/board coolbbs loose'), /no spot of its own now/);
        assert.equal(raw('entry').spots, undefined);
    });
});
