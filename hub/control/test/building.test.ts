import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building, freshId, lengthOf, splitAt } from '../src/building.ts';
import { makeConfig } from '../src/config.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { facingFrom, featuresOf, findFeature, placeByRule, whereWords } from '../src/placement.ts';
import { Registry } from '../src/registry.ts';
import { point } from '../src/space.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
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
    const building = new Building({
        drafts,
        config,
        store,
        rights,
        world,
        strings: Strings.fromDir(LocalesDir),
        changed: () => changes++,
    });
    return { building, world, store, registry, drafts, changes: () => changes };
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
        assert.match(await building.say(Ben, '/make seat stool'), /A stool \(i1\) now/);
        //  the features anyone may list
        assert.match(await building.say(Ben, '/features'), /the north wall, .*the middle/);
    });
});

describe("the hub's command list (step 3c)", () => {
    it("names every command, with how it is typed and what it does, in the reader's language", () => {
        const { building } = made();
        const list = building.commands('en');
        assert.deepEqual(list.map(c => c.name), ['build', 'make', 'move', 'turn', 'describe', 'rename', 'write', 'remove', 'feature', 'features', 'dig', 'size', 'exit', 'builders', 'undo', 'history', 'draft', 'publish', 'discard', 'share', 'drafts']);
        assert.deepEqual(list[1], { name: 'make', usage: '/make KIND "NAME" [by FEATURE]', about: 'make a seat, sign, light or decoration' });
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
        assert.match(await building.say(Ben, '/publish'), /can't publish in The Garden: \/share/);
        assert.match(await building.say(Ben, `/share ${Ana}`), new RegExp(`seen by: ${Ana}`));
        assert.deepEqual(builtIn(building.overlay(Ana, empty())), [['built:d1', true]]);
        //  kept across a restart
        assert.equal(new Drafts(drafts.db).get(Ben, 'garden')!.next, 2);
        assert.match(await building.say(Ben, '/discard'), /Your draft of The Garden is gone/);
        assert.equal(building.drafting(Ben), false);
        assert.deepEqual(builtIn(building.overlay(Ana, empty())), []);
    });

    it("publishes a builder's draft as one version, and refuses one the place changed under", async () => {
        const { building, world, store } = made();
        world.enter(Ana);
        world.go(Ana, 'north');
        await building.say(Ana, '/make seat bench by the north wall');
        const before = store.history('garden').length;
        await building.say(Ana, '/draft');
        await building.say(Ana, '/make light lamp by the bench');
        await building.say(Ana, '/remove bench');
        await building.say(Ana, '/size here 12 by 9', 'en-gb', 'metric');
        assert.match(await building.say(Ana, '/dig east "The Shed"'), /A draft changes only its own place/);
        assert.deepEqual(world.place('garden')!.size, { x: 10, z: 8 }, 'the real place as it was');
        //  someone changes the real place meanwhile
        store.add('kind:decoration', 'garden', { kind: 'decoration', title: 'urn', at: { x: 0, y: 0, z: 0 }, facing: 0 }, Ben, 'made urn');
        assert.match(await building.say(Ana, '/publish'), /changed since you began your draft/);
        assert.match(await building.say(Ana, '/publish anyway'), /now The Garden for everyone, kept as one version/);
        assert.deepEqual(store.instances('garden').map(i => i.data.title).sort(), ['lamp', 'urn']);
        assert.deepEqual(world.place('garden')!.size, { x: 12, z: 9 });
        //  the draft's changes, one version (beside the urn's)
        assert.equal(store.history('garden').length, before + 2);
        assert.equal(store.history('garden')[0]!.note, 'published a draft');
        assert.equal(building.drafting(Ana), false);
    });
});

