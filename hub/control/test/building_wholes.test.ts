//  A thing carried, thrown or lying away from home, with all that's under it
//  (building_wholes.ts; build_tree.md, step 2, piece 4)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import { makeConfig } from '../src/config.ts';
import { Drafts } from '../src/drafts.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { Registry } from '../src/registry.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { Throwing, times, type Turn, turned, turnFacing } from '../src/throwing.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
import { turnOfStand } from '../src/building_wholes.ts';
import { standsAt } from '../web/stands.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
type Vec = { x: number; y: number; z: number };
const inAny = (p: GroupPerson, sets: readonly GroupSet[]): boolean => sets.some(s => 'person' === s.kind && s.did === p.did);

//  A tray, which anyone may pick up, with a cup on it that anyone may too and a
//  plate that no one may, a pea on that; a table to its north; another place
async function made(yard: object = {}, leaves = 'to the hub', garden: object = {}) {
    const config = makeConfig({
        space: {
            enabled: true,
            places: [
                { id: 'garden', title: 'The Garden', size: [20, 20], owners: [Ana], exits: [{ name: 'gate', to: 'yard', back: 'back' }], ...garden },
                { id: 'yard', title: 'The Yard', size: [20, 20], owners: [Ana], ...yard },
            ],
        },
    });
    const registry = new Registry(':memory:', config.registration);
    let now = Date.UTC(2026, 11, 30);
    const store = new WorldStore(registry.db, () => now);
    const world = new World(store.configFor(config));
    world.now = () => now;
    const rights = new BuildRights({ store, config, inAny, isAdmin: () => false });
    const engine = new Throwing(world, line => assert.fail(line));
    await engine.ready();
    const waiting: { at: number; fn: () => void }[] = [];
    world.later = (ms, fn) => void waiting.push({ at: now + ms, fn });
    const building = new Building({
        drafts: new Drafts(registry.db, () => now), config, store, rights, world, strings: Strings.fromDir(LocalesDir), nameOf: did => (did === Ana ? '@ana' : '@ben'),
        throws: { engine, shapes: { get: () => null, want: async () => {} }, model: () => null },
        later: (ms, fn) => void waiting.push({ at: now + ms, fn }),
    });
    building.now = () => now;
    world.enter(Ana);
    world.enter(Ben);
    const make = async (title: string, at: Vec, size: Vec) => {
        const r = await building.edit(Ana, { op: 'make', kind: 'decoration', title, at });
        assert.ok(r.ok, r.said);
        assert.ok((await building.edit(Ana, { op: 'facts', thing: r.ids![0], size, shape: 'box' })).ok);
        return r.ids![0]!;
    };
    await make('table', { x: 0, y: 0, z: -4 }, { x: 2.4, y: 0.8, z: 1.5 });
    const tray = await make('tray', { x: 0, y: 0, z: 0 }, { x: 0.6, y: 0.04, z: 0.4 });
    const cup = await make('cup', { x: 0.2, y: 0.04, z: 0 }, { x: 0.1, y: 0.12, z: 0.1 });
    const plate = await make('plate', { x: -0.15, y: 0.04, z: 0.05 }, { x: 0.2, y: 0.02, z: 0.2 });
    const pea = await make('pea', { x: -0.15, y: 0.06, z: 0.1 }, { x: 0.02, y: 0.02, z: 0.02 });
    for (const [a, b] of [[pea, plate], [plate, tray], [cup, tray]] as const) {
        assert.ok((await building.edit(Ana, { op: 'under', things: [a], to: b })).ok);
    }
    for (const x of ['tray', 'cup']) {
        await building.say(Ana, `/carry ${x} any ${leaves}`);
    }
    const e = (id: string) => building.entities('en').find(x => `built:${id}` === x.id)!;
    const later = (ms: number) => {
        now += ms;
        for (const w of waiting.splice(0)) {
            w.at <= now ? w.fn() : waiting.push(w);
        }
    };
    const walk = (who: string, x: number, z: number) => {
        world.walk(who, x, z);
        later(20_000);
    };
    const landed = () => later(Math.max(0, building.loose.get(tray)!.since - now) + 50);
    walk(Ana, 0, 0.8);
    walk(Ben, 1, 0.8);
    const take = (thing: string, who = Ben) => building.edit(who, { op: 'take', thing, out: true });
    const drop = (at: Vec, more = {}, who = Ben) => building.edit(who, { op: 'drop', out: true, at, ...more });
    return { building, store, world, e, tray, cup, plate, pea, all: [cup, plate, pea], later, walk, landed, take, drop };
}
const close = (a: Partial<Vec>, b: Vec, by = 0.01) => assert.ok(Math.hypot(a.x! - b.x, (a.y ?? 0) - b.y, a.z! - b.z) <= by, `${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const home = { cup: { x: 0.2, y: 0.04, z: 0 }, plate: { x: -0.15, y: 0.04, z: 0.05 }, pea: { x: -0.15, y: 0.06, z: 0.1 } };

describe('what is under a thing, in play', () => {
    it('goes along when it is picked up and put down, only the top one being kept away; and home with it', async () => {
        const { building, e, tray, cup, plate, pea, all, take, drop, landed } = await made();
        assert.equal(e(cup).rides, undefined);
        assert.deepEqual([e(cup).pickedWith, e(plate).pickedWith, e(pea).pickedWith], [undefined, `built:${tray}`, `built:${tray}`]);
        assert.equal((await take(tray)).code, 'carry.out');
        for (const id of all) {
            assert.equal(e(id).rides!.on, `built:${tray}`);
            assert.ok(e(id).away && !e(id).heldBy);
        }
        close(e(cup).rides!.at, { x: 0.2, y: 0.04, z: 0 });
        assert.match(e(cup).said, /The cup goes along with the tray/);
        assert.equal((await take(cup, Ana)).code, 'carry.held', 'not out of their hands');
        //  let go over the table, turned a quarter: it lands there, and all on it
        assert.equal((await drop({ x: 0, y: 1, z: -4 }, { facing: 90 })).code, 'carry.let');
        landed();
        assert.deepEqual(building.loose.all().map(l => l.id), [tray]);
        assert.ok(Math.abs(e(tray).at.y! - 0.8) < 0.02 && !e(tray).turned?.turn, JSON.stringify(e(tray)));
        const at = e(tray).at as Vec;
        close(e(cup).at, { x: at.x, y: at.y + 0.04, z: at.z + 0.2 });
        assert.equal(e(cup).facing, 90);
        //  home, asked for by what's on it that can't go by itself
        assert.equal((await building.edit(Ben, { op: 'home', thing: pea })).code, 'carry.home');
        assert.equal(building.loose.all().length, 0);
        close(e(cup).at, home.cup);
        assert.ok(!e(cup).rides && !e(cup).away);
    });

    it('is taken along by what may not be picked up itself; what may comes off by itself, and home to where the rest is', async () => {
        const { building, e, tray, cup, plate, take, drop, landed, later } = await made();
        //  typed, the plate: the tray, with everything
        assert.match(await building.say(Ben, '/take plate'), /tray/);
        assert.equal(e(tray).heldBy, `person:${Ben}`);
        await building.say(Ben, '/drop');
        assert.equal((await take(plate)).code, 'carry.out');
        assert.equal(e(tray).heldBy, `person:${Ben}`);
        await drop({ x: 2, y: 0, z: -1 });
        landed();
        //  the cup, off the tray where that is now; set down elsewhere
        const on = e(cup).at;
        assert.equal((await take(cup)).code, 'carry.out');
        close(building.loose.get(cup)!.at, on as Vec);
        assert.ok(!e(cup).rides && e(plate).rides);
        await drop({ x: -2, y: 0, z: 2 });
        later(20_000);
        //  the tray goes without it
        await take(tray);
        await drop({ x: 1, y: 0, z: -2 });
        landed();
        close(e(cup).at, { x: -2, y: 0, z: 2 }, 0.05);
        //  home: on the tray, wherever that is
        await building.edit(Ben, { op: 'home', thing: cup });
        const at = e(tray).at as Vec;
        close(e(cup).at, standsAt({ at, facing: e(tray).facing }, { at: { ...home.cup, z: 0 }, facing: 0 }).at);
        assert.equal(e(cup).rides!.on, `built:${tray}`);
        //  and a reset of the place brings it all back
        building.resetPlace('garden', Ana);
        close(e(cup).at, home.cup);
        close(e(tray).at, { x: 0, y: 0, z: 0 });
    });

    it('is thrown as one, by all of it, and lies as the top one does', async () => {
        const { building, e, tray, cup, plate, pea, take, drop, landed } = await made();
        const alone = building.throwing.body(building.resolve(building.store.byId(tray)!), 1);
        const whole = building.throwing.whole(building.resolve(building.store.byId(tray)!), 1);
        assert.ok(Math.abs(whole.size.y - 0.16) < 1e-6 && alone.size.y < 0.05, `as high as the cup's rim: ${whole.size.y}`);
        let fell = 0;
        for (const swing of [{ x: 1, y: 3, z: -3 }, { x: 0, y: 4, z: 5 }, { x: -4, y: 2, z: 1 }, { x: 3, y: 5, z: 3 }]) {
            await take(tray);
            assert.equal((await drop({ x: 1, y: 1.2, z: 0 }, { swing })).code, 'carry.thrown');
            assert.ok(e(tray).flight?.length && !e(cup).flight, 'only the top one says its way');
            assert.equal(e(cup).rides!.on, `built:${tray}`);
            landed();
            const t = e(tray);
            const lies = t.turned?.turn ? t.turned : null;
            fell += lies ? 1 : 0;
            //  each where the top one's turn has it, and none of it in the floor
            const q: Turn = lies?.turn ?? turnFacing(t.facing);
            const half = lies ? turned(q, { x: 0, y: lies.half, z: 0 }) : { x: 0, y: 0, z: 0 };
            const foot = { x: t.at.x - half.x, y: (t.at.y ?? 0) + (lies?.mid ?? 0) - half.y, z: t.at.z - half.z };
            for (const id of [cup, plate, pea]) {
                const r = e(id).rides!;
                const v = turned(q, { x: -r.at.x, y: r.at.y, z: r.at.z });
                const at = { x: foot.x + v.x, y: foot.y + v.y, z: foot.z + v.z };
                close(e(id).at, at);
                const box = e(id).size!;
                const own = times(q, turnOfStand(r));
                for (const [a, b, c] of [[-1, 0, -1], [1, 0, 1], [-1, 1, 1], [1, 1, -1], [1, 1, 1], [-1, 1, -1]] as const) {
                    const p = turned(own, { x: (a * box.x) / 2, y: b * box.y, z: (c * box.z) / 2 });
                    assert.ok(at.y + p.y > -0.02, `${id} is ${at.y + p.y} up`);
                }
            }
            await building.edit(Ben, { op: 'home', thing: tray });
        }
        assert.ok(fell > 0, 'one of them came down on its side at least');
    });

    it('goes over to another place all together, or stays, whichever of them may not', async () => {
        const goes = async (yard: object, leaves?: string) => {
            const m = await made(yard, leaves);
            await m.building.say(Ben, '/take tray');
            assert.equal(m.world.go(Ben, 'gate'), null);
            m.later(20_000);
            assert.equal(m.world.where.get(Ben)!.place, 'yard');
            return { ...m, places: [m.tray, ...m.all].map(id => m.e(id).zone) };
        };
        const over = await goes({});
        assert.deepEqual(over.places, Array(4).fill('zone:yard'));
        //  another may be handed nothing they'd take apart: it's all home at once
        over.building.resetPlace('garden', Ana);
        assert.equal(over.e(over.tray).heldBy, `person:${Ben}`, 'not out of their hands');
        assert.deepEqual((await goes({ items: { in: true, out: true, max: 4 } })).places, Array(4).fill('zone:yard'));
        assert.deepEqual((await goes({ items: { in: true, out: true, max: 3 } })).places, Array(4).fill('zone:garden'), 'four are more than three');
        assert.deepEqual((await goes({}, '')).places, Array(4).fill('zone:garden'));
        //  the cup alone may not leave: nor does the tray with it on
        const m = await made();
        await m.building.say(Ana, '/carry cup any');
        await m.building.say(Ben, '/take tray');
        m.world.go(Ben, 'gate');
        m.later(20_000);
        assert.deepEqual([m.tray, ...m.all].map(id => m.e(id).zone), Array(4).fill('zone:garden'));
    });

    it('flies through a gate as one, or comes down on this side of it', async () => {
        const arch = (place: string) => ({ gates: [{ name: 'arch', title: 'an arch', wall: 'north', at: 5, width: 3, to: { place, gate: 'arch' } }] });
        const thrown = async (cup: string) => {
            const m = await made(arch('garden'), 'to the hub', arch('yard'));
            await m.building.say(Ana, `/carry cup any ${cup}`);
            await m.take(m.tray);
            m.walk(Ben, 5, -7);
            const r = await m.drop({ x: 5, y: 1.2, z: -7.6 }, { swing: { x: 0, y: 2, z: -7 } });
            assert.equal(r.code, 'carry.thrown', r.said);
            m.landed();
            const top = m.e(m.tray);
            for (const id of m.all) {
                const { at, zone } = m.e(id);
                assert.equal(zone, top.zone);
                assert.ok(Math.hypot(at.x - top.at.x, at.z - top.at.z) < 0.5, `${JSON.stringify(at)} by ${JSON.stringify(top.at)}`);
            }
            return top.zone;
        };
        assert.equal(await thrown('to the hub'), 'zone:yard');
        assert.equal(await thrown(''), 'zone:garden', 'the cup may not leave');
    });

    it('painted, or built on, while it is away', async () => {
        const { building, e, tray, cup, plate, take, drop, landed } = await made();
        await take(tray);
        await drop({ x: 2, y: 0, z: -1 });
        landed();
        //  painted there: it still goes along
        building.carrying['imposeOn'](Ben, building.resolve(building.store.byId(cup)!), { colour: '#ff0000' });
        assert.equal(e(cup).play!.colour, '#ff0000');
        assert.equal(e(cup).rides!.on, `built:${tray}`);
        //  taken out from under it: it stays where it is
        const was = e(plate).at as Vec;
        assert.ok((await building.edit(Ana, { op: 'under', things: [plate], out: true })).ok);
        close(e(plate).at, was);
        assert.ok(!e(plate).rides);
        //  and put under it again there, that's its place on the tray
        assert.ok((await building.edit(Ana, { op: 'under', things: [plate], to: tray })).ok);
        close(e(plate).at, was);
        building.resetPlace('garden', Ana);
        close(e(plate).at, home.plate);
        //  moved by its builders: the tray is where it belongs, and it's where they said
        await take(tray);
        await drop({ x: 2, y: 0, z: -1 });
        landed();
        await building.edit(Ana, { op: 'move', thing: cup, at: { x: 0.1, y: 0.04, z: 0.1 } });
        close(e(cup).at, { x: 0.1, y: 0.04, z: 0.1 });
        close(e(tray).at, { x: 0, y: 0, z: 0 });
        //  the tray taken away: all of it, wherever it was
        await take(tray);
        assert.ok((await building.edit(Ana, { op: 'remove', thing: tray })).ok);
        assert.deepEqual(building.entities('en').map(x => x.title), ['table']);
        assert.equal(building.loose.all().length, 0);
        assert.equal(await building.edit(Ana, { op: 'undo' }).then(r => r.ok), true);
        close(e(cup).at, { x: 0.1, y: 0.04, z: 0.1 });
    });

    it('stands on the floor by its lowest, what is under it reaching below its foot', async () => {
        const { building, e, tray, plate, take, drop, landed } = await made();
        await building.edit(Ana, { op: 'move', thing: tray, at: { x: 0, y: 1, z: 0 } });
        await building.edit(Ana, { op: 'under', things: [plate], out: true });
        await building.edit(Ana, { op: 'move', thing: plate, at: { x: 0, y: 0.5, z: 0 } });
        await building.edit(Ana, { op: 'facts', thing: plate, size: { x: 0.6, y: 0.5, z: 0.6 } });
        await building.edit(Ana, { op: 'under', things: [plate], to: tray });
        await take(tray);
        await drop({ x: 2, y: 0.6, z: 2 });
        landed();
        assert.ok(Math.abs(e(tray).at.y! - 0.5) < 0.02, `${e(tray).at.y}`);
        close(e(plate).at, { x: e(tray).at.x, y: 0, z: e(tray).at.z }, 0.03);
        //  and typed, at one's feet
        await building.say(Ben, '/take tray');
        await building.say(Ben, '/drop');
        close(e(plate).at, { x: e(tray).at.x, y: 0, z: e(tray).at.z }, 0.01);
        assert.ok(standsAt({ at: e(tray).at as Vec, facing: e(tray).facing }, e(plate).rides!).at.y > -0.01);
    });
});
