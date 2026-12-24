import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import { makeConfig } from '../src/config.ts';
import { Drafts } from '../src/drafts.ts';
import { farSide, fitGate } from '../src/gates.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { Registry } from '../src/registry.ts';
import { point } from '../src/space.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { throughGate, World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
// @ts-expect-error: a viewer script, plain JavaScript
import { frameFit, openingOf } from '../web/space_gates.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const Admin = 'did:plc:cccccccccccccccccccccccc';

const inAny = (p: GroupPerson, sets: readonly GroupSet[]) => sets.some(s => 'person' === s.kind && s.did === p.did);

const Library: Record<string, 'model' | 'picture'> = { torii: 'model', 'sci-fi door': 'model', nebula: 'picture' };

//  Ana's hall and attic, Ben's garden, and a closet too small for a twin
function made() {
    const config = makeConfig({
        space: {
            enabled: true,
            places: [
                {
                    id: 'entry',
                    title: 'The Entryway',
                    exits: [
                        { name: 'north', to: 'hall', back: 'south' },
                        { name: 'east', to: 'garden', back: 'west' },
                        { name: 'west', to: 'attic', back: 'east' },
                        { name: 'closet', to: 'closet', back: 'out' },
                    ],
                },
                { id: 'hall', title: 'The Hall', size: [10, 8], owners: [Ana] },
                { id: 'garden', title: 'The Garden', size: [12, 12], owners: [Ben] },
                { id: 'attic', title: 'The Attic', size: [10, 10], owners: [Ana] },
                { id: 'closet', title: 'The Closet', size: [4, 4], height: 2.2, owners: [Ana] },
            ],
        },
    });
    const registry = new Registry(':memory:', config.registration);
    const now = () => Date.UTC(2026, 11, 23);
    const store = new WorldStore(registry.db, now);
    const world = new World(store.configFor(config));
    world.later = (_ms, fn) => fn();
    const told: [string, string][] = [];
    const building = new Building({
        drafts: new Drafts(registry.db, now),
        config,
        store,
        rights: new BuildRights({ store, config, inAny, isAdmin: did => did === Admin }),
        world,
        now,
        strings: Strings.fromDir(LocalesDir),
        library: (name, n = 1, kind = 'model') => (Library[name] === kind && n < 3 ? { name, n, words: name, suits: [] } : null),
        changed: () => {},
        tell: (did, line) => told.push([did, line('en')]),
        nameOf: did => ({ [Ana]: '@ana', [Ben]: '@ben' })[did] ?? did,
        later: (_ms, fn) => fn(),
        building: () => {},
    });
    const stand = (did: string, place: string) => {
        world.enter(did);
        world.move(did, place, null, did);
    };
    const gate = (place: string, name: string) => world.place(place)!.gates?.find(g => g.name === name);
    return { building, world, store, told, stand, gate };
}

describe('gates: where one fits (gates.ts)', () => {
    const size = { width: 2, height: 2.5 };
    it('goes where it is asked, else beside what is there, else nowhere', () => {
        const place = { size: { x: 10, z: 8 } };
        assert.deepEqual(fitGate(place, {}, size, ['north'], 1.5), { wall: 'north', at: 1.5 });
        assert.deepEqual(fitGate(place, {}, size, ['north'], 9), { wall: 'north', at: 4 }, 'wholly on its wall');
        //  a door in the middle of the wall: beside it
        const by = fitGate(place, { 'exit:north': point(0, -4) }, size, ['north'], 0)!;
        assert.ok(Math.abs(by.at) >= 0.7 + 0.3 + 1, String(by.at));
        assert.equal(fitGate({ size: { x: 3, z: 3 } }, { 'exit:north': point(0, -1.5) }, size, ['north']), null);
        assert.equal(fitGate({ ...place, height: 2.2 }, {}, size, ['north']), null, 'too tall');
    });
    it("gives the far side a twin across from it, or a small plain one, or none", () => {
        const near = { wall: 'north' as const, width: 2, height: 2.5, frame: { name: 'torii', n: 1 } };
        assert.deepEqual(farSide({ size: { x: 10, z: 8 } }, {}, near), { wall: 'south', at: 0, width: 2, height: 2.5, frame: { name: 'torii', n: 1 } });
        assert.deepEqual(farSide({ size: { x: 4, z: 4 }, height: 2.2 }, {}, near), { wall: 'south', at: 0, width: 1.2, height: 2.1 });
        assert.equal(farSide({ size: { x: 1, z: 1 } }, {}, near), null);
    });
    it('brings a throw through a wide gate in by a narrow one', () => {
        const size = { x: 10, z: 10 };
        const out = throughGate(size, { wall: 'north', at: 0 }, size, { wall: 'south', at: 0, width: 1.2, height: 2.1 }, point(2, -5, 2.4), { x: 0, y: 0, z: -1 });
        assert.deepEqual([Math.abs(out.p.x), out.p.y], [0.5, 2]);
    });
});

describe('gates: a frame fitted round its opening (web/space_gates.js)', () => {
    const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is ${b}`);
    const box = { min: { x: -2, y: 0, z: -3 }, max: { x: 2, y: 4, z: 1 } };
    const gate = { width: 2, height: 2.5 };
    it('stands a ring on a plinth on the floor, its opening alone filled, its back behind the wall', () => {
        const opening = openingOf({ opening: { width: 3, height: 3, x: 0, up: 1, z: 0, round: true } });
        const f = frameFit(box, gate, opening);
        near(f.scale.x * 3, 2);
        near(f.scale.y * 4, 2.5);
        near(f.at.y, 0);
        near(f.hole.y + f.hole.height / 2, 2.5);
        near(f.hole.y - f.hole.height / 2, f.scale.y);
        near(f.behind, 3 * f.scale.z);
    });
    it("fits one that doesn't say by its size, out of the wall by a metre at most, or as far back as it's set", () => {
        const f = frameFit(box, gate, null);
        assert.deepEqual([f.behind, f.hole], [0, { width: 2, height: 2.5, y: 1.25 }]);
        assert.ok(f.scale.z * 4 <= 1 + 1e-6);
        near(frameFit(box, { ...gate, inset: 1 }, null).behind, 1 - 0.03);
        assert.equal(openingOf({ opening: { width: 0, height: 2 } }), null);
        assert.equal(openingOf({ opening: { width: 1, height: 2, whole: true } })!.whole, true, 'a frame that stands out of doors');
        assert.equal(openingOf({}), null);
    });
});

describe('gates: made from one place to another', () => {
    it("is made at once by one who builds in both, each side with a look of its own", async () => {
        const { building, world, stand, gate } = made();
        stand(Ana, 'hall');
        const r = await building.edit(Ana, { op: 'gate', to: 'attic', at: { x: 5, z: 1 }, look: 'torii', fill: 'swirl', colour: 'red', opacity: 40 });
        assert.equal(r.code, 'build.gate.made', r.said);
        const near = gate('hall', 'attic')!;
        const far = gate('attic', 'hall')!;
        assert.deepEqual([near.wall, near.at, near.frame, near.title], ['east', 1, { name: 'torii', n: 1 }, 'a torii']);
        assert.equal(near.fill?.effect, 'swirl');
        assert.equal(near.fill?.opacity, 0.4);
        assert.equal(far.wall, 'west', 'in by the wall across');
        assert.deepEqual([far.frame, far.fill, far.to], [near.frame, near.fill, { place: 'hall', gate: 'attic' }], 'its twin');

        //  the far side alone changed
        stand(Ana, 'attic');
        assert.match(await building.say(Ana, '/gate hall frame sci-fi door 2'), /changed, on this side/);
        assert.match(await building.say(Ana, '/gate hall fill nebula'), /changed/);
        assert.match(await building.say(Ana, '/gate hall moves drift'), /changed/);
        assert.match(await building.say(Ana, '/gate hall inset 1.5'), /changed/);
        assert.match(await building.say(Ana, '/gate hall wall north at -2'), /north wall now/);
        const now = gate('attic', 'hall')!;
        assert.deepEqual([now.frame, now.inset, now.wall], [{ name: 'sci-fi door', n: 2 }, 1.5, 'north']);
        assert.ok(Math.abs(now.at) === 2);
        assert.deepEqual(now.fill?.picture, { name: 'nebula', n: 1 });
        assert.equal(now.fill?.moves, 'drift');
        assert.equal(now.fill?.effect, undefined, 'a picture in place of the effect');
        assert.deepEqual(gate('hall', 'attic')!.frame, { name: 'torii', n: 1 }, "the other side's its own");

        //  another frame: the depth went with the one before
        await building.say(Ana, '/gate hall frame torii');
        assert.equal(gate('attic', 'hall')!.inset, undefined);

        //  as before, and nothing in it
        await building.say(Ana, '/gate hall fill none');
        assert.deepEqual(gate('attic', 'hall')!.fill, { opacity: 0 });
        await building.say(Ana, '/gate hall fill usual');
        assert.equal(gate('attic', 'hall')!.fill, undefined);

        //  seen through, from both sides at once
        await building.say(Ana, '/gate hall window on');
        assert.deepEqual([gate('hall', 'attic')!.pass, gate('hall', 'attic')!.see], [false, true]);
        await building.say(Ana, '/gate hall window off');
        assert.equal(gate('hall', 'attic')!.pass, undefined);

        //  walked through, then taken away from the far side
        world.go(Ana, 'hall');
        assert.equal(world.where.get(Ana)!.place, 'hall');
        assert.match(await building.say(Ana, '/gate attic remove'), /gone/);
        assert.equal(world.place('attic')!.gates, undefined);
        assert.match(await building.say(Ana, '/undo'), /undone|as it was|back/i);
        assert.ok(gate('attic', 'hall'));
    });

    it('has a small plain far side where its twin has no room', async () => {
        const { building, stand, gate } = made();
        stand(Ana, 'hall');
        const r = await building.edit(Ana, { op: 'gate', name: 'hatch', to: 'closet', look: 'torii', fill: 'mist', inset: 2 });
        assert.equal(r.code, 'build.gate.made.small', r.said);
        const far = gate('closet', 'hall')!;
        assert.deepEqual([far.width, far.height, far.frame, far.fill, far.inset], [1.2, 2.1, undefined, undefined, undefined]);
    });

    it("waits for the far place's owners where one doesn't build there", async () => {
        const { building, stand, gate, told } = made();
        stand(Ana, 'hall');
        stand(Ben, 'entry');
        const asked = await building.edit(Ana, { op: 'gate', to: 'garden', look: 'torii' });
        assert.equal(asked.code, 'build.gate.asked', asked.said);
        assert.equal(gate('hall', 'garden'), undefined, 'nothing stands yet');
        assert.match(told.find(([who]) => who === Ben)![1], /@ana asks for a torii from The Hall to The Garden/);
        //  told once, though they come in again
        building.arrived(Ben);
        assert.equal(told.filter(([who]) => who === Ben).length, 1);

        //  its asker sees it, and may not accept it
        const mine = await building.edit(Ana, { op: 'gates' });
        assert.deepEqual([mine.ok, mine.asks?.length, mine.asks?.[0]?.mine], [true, 1, true]);
        assert.equal((await building.edit(Ana, { op: 'gates', which: 'accept', thing: 'g1' })).code, 'build.mayNot');

        const yes = await building.edit(Ben, { op: 'gates', which: 'accept', thing: 'g1' });
        assert.equal(yes.code, 'build.gates.accepted', yes.said);
        assert.deepEqual(gate('garden', 'hall')!.frame, { name: 'torii', n: 1 });
        assert.match(told.filter(([who]) => who === Ana).at(-1)![1], /was accepted/);
        assert.deepEqual((await building.edit(Ben, { op: 'gates' })).asks, []);

        //  Ben dresses his side; Ana may not, nor open it to be seen through
        stand(Ben, 'garden');
        assert.match(await building.say(Ben, '/gate hall frame none'), /changed/);
        assert.equal(gate('hall', 'garden')!.frame?.name, 'torii');
        assert.equal((await building.edit(Ana, { op: 'gate', name: 'garden', see: true })).code, 'build.gate.both');
        //  either closes it
        assert.equal((await building.edit(Ana, { op: 'gate', name: 'garden', remove: true })).code, 'build.gate.removed');
        assert.equal(gate('garden', 'hall'), undefined);
    });

    it('is refused, taken back, or accepted by an admin; and never made where one may not build', async () => {
        const { building, stand, gate, told } = made();
        stand(Ana, 'hall');
        stand(Admin, 'entry');
        await building.edit(Ana, { op: 'gate', to: 'garden' });
        assert.equal((await building.edit(Admin, { op: 'gates', which: 'refuse', thing: '1' })).code, 'build.gates.refused');
        assert.match(told.filter(([who]) => who === Ana).at(-1)![1], /was refused/);
        await building.edit(Ana, { op: 'gate', to: 'garden' });
        //  asked again: in place of the one before
        await building.edit(Ana, { op: 'gate', to: 'garden', width: 1.5 });
        const [ask, ...more] = building.asksFor(Ana);
        assert.equal(more.length, 0);
        assert.equal((await building.edit(Ana, { op: 'gates', which: 'refuse', thing: ask!.id })).code, 'build.gates.withdrawn');
        await building.edit(Ana, { op: 'gate', to: 'garden' });
        await building.edit(Admin, { op: 'gates', which: 'accept', thing: building.asksFor(Ana)[0]!.id });
        assert.ok(gate('garden', 'hall'));
        //  Ben has no say in the hall: nor in a draft of it
        stand(Ben, 'hall');
        assert.equal((await building.edit(Ben, { op: 'gate', to: 'garden' })).code, 'build.mayNot');
        await building.edit(Ben, { op: 'mode', on: true });
        assert.equal((await building.edit(Ben, { op: 'gate', to: 'garden' })).code, 'build.mayNot');
    });

    it('says what is wrong with what it is given', async () => {
        const { building, stand } = made();
        stand(Ana, 'hall');
        const code = async (op: object) => (await building.edit(Ana, { op: 'gate', to: 'attic', ...op })).code;
        assert.equal(await code({ to: 'nowhere' }), 'build.place.unknown');
        assert.equal(await code({ look: 'nebula' }), 'build.look.unknown');
        assert.equal(await code({ fill: 'torii' }), 'build.gate.fill.unknown');
        assert.equal(await code({ colour: 'blurple' }), 'tool.colour.unknown');
        assert.equal(await code({ opacity: 140 }), 'build.gate.opacity');
        assert.equal(await code({ moves: 'sideways' }), 'build.gate.moves');
        assert.equal(await code({ inset: 50 }), 'build.gate.inset');
        assert.equal(await code({ width: 12 }), 'build.gate.noRoom');
        assert.equal(await code({ see: 'yes' }), 'edit.bad');
        assert.equal((await building.edit(Ana, { op: 'gate', name: 'nope', width: 1 })).code, 'build.gate.unknown');
        assert.match(await building.say(Ana, '/gate'), /\/gate \[NAME\] to PLACE/);
    });
});
