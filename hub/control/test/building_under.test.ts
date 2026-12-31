//  Things under things (build_tree.md, step 2), and what was removed lately

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import { evenly, MaxDepth, type Under } from '../src/building_under.ts';
import { stoodAs } from '../src/building_apply.ts';
import { makeConfig } from '../src/config.ts';
import { Drafts } from '../src/drafts.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { Registry } from '../src/registry.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';
import { type Stand, standsAt, standsFrom } from '../web/stands.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const Day = 24 * 60 * 60_000;
type Vec = { x: number; y: number; z: number };

const inAny = (p: GroupPerson, sets: readonly GroupSet[]): boolean => sets.some(s => 'person' === s.kind && s.did === p.did);

async function made() {
    const config = makeConfig({ space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [20, 20], owners: [Ana, Ben] }] } });
    const registry = new Registry(':memory:', config.registration);
    let now = Date.UTC(2026, 11, 30);
    const store = new WorldStore(registry.db, () => now);
    const world = new World(store.configFor(config));
    const rights = new BuildRights({ store, config, inAny, isAdmin: () => false });
    const drafts = new Drafts(registry.db, () => now);
    const start = () => new Building({ drafts, config, store, rights, world, strings: Strings.fromDir(LocalesDir), nameOf: did => (did === Ana ? '@ana' : '@ben') });
    const building = start();
    world.enter(Ana);
    world.enter(Ben);
    const make = async (title: string, at: { x: number; y?: number; z: number }, size: Vec, b = building) => {
        const r = await b.edit(Ana, { op: 'make', kind: 'decoration', title, at });
        assert.ok(r.ok, r.said);
        await b.edit(Ana, { op: 'facts', thing: r.ids![0], size });
        //  (what it stands on it goes under by itself: building_rests.test.ts)
        if (store.byId(r.ids![0]!)?.data.under) {
            await b.edit(Ana, { op: 'under', thing: r.ids![0], out: true });
        }
        return r.ids![0]!;
    };
    const at = (id: string) => store.byId(id)?.data.at as Vec;
    const size = (id: string) => store.byId(id)?.data.size as Vec;
    const facing = (id: string) => store.byId(id)?.data.facing;
    //  a desk with a lamp on it, and a bulb on that
    const desk = await make('desk', { x: 0, z: 0 }, { x: 2, y: 0.8, z: 1 });
    const lamp = await make('lamp', { x: 0.8, y: 0.8, z: 0 }, { x: 0.2, y: 0.5, z: 0.2 });
    const bulb = await make('bulb', { x: 0.8, y: 1.3, z: 0.1 }, { x: 0.05, y: 0.05, z: 0.05 });
    const whole = async () => {
        assert.match(await building.say(Ana, '/put bulb on lamp'), /The bulb is under the lamp now/);
        assert.match(await building.say(Ana, '/put lamp under desk'), /The lamp is under the desk now/);
    };
    return { building, store, world, start, make, at, size, facing, desk, lamp, bulb, whole, later: (ms: number) => (now += ms), registry };
}
const close = (a: Vec, b: Vec, by = 0.0002) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= by, `${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const under = (store: WorldStore, id: string) => (store.byId(id)?.data.under as Under | undefined)?.id;
const all = (store: WorldStore) => JSON.stringify(store.instances('garden'));

describe('standing from another thing', () => {
    it('there and back is the same, however either leans, and as the views turn things', () => {
        const angles = [0, 30, 90, 175, -120];
        const leans = [undefined, { forward: 20, side: 0 }, { forward: -35, side: 60 }, { forward: 90, side: 10 }, { forward: 10, side: 170 }];
        for (const f of angles) {
            for (const tilt of leans) {
                for (const g of leans) {
                    const top: Stand = { at: { x: 1, y: 0.5, z: -2 }, facing: f, ...(tilt ? { tilt } : {}) };
                    const thing: Stand = { at: { x: 2.2, y: 1.1, z: -1.4 }, facing: 40, ...(g ? { tilt: g } : {}) };
                    const again = standsAt(top, standsFrom(top, thing));
                    close(again.at, thing.at, 1e-9);
                    //  (the same turn, though it may be said another way)
                    for (const v of [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }]) {
                        close(stoodAs({ facing: again.facing, tilt: again.tilt }, v), stoodAs({ facing: thing.facing, tilt: thing.tilt }, v), 1e-6);
                    }
                    //  and where a point of the top one goes, so does what stands there
                    const p = standsAt(top, { at: { x: 0.4, y: 0.3, z: 0.2 }, facing: 0 }).at;
                    const v = stoodAs({ facing: f, tilt }, { x: -0.4, y: 0.3, z: 0.2 });
                    close(p, { x: 1 + v.x, y: 0.5 + v.y, z: -2 + v.z }, 1e-9);
                }
            }
        }
    });

    it('tells larger from stretched', () => {
        assert.equal(evenly({ x: 1, y: 2, z: 3 }, { x: 2, y: 4, z: 6 }), 2);
        assert.ok(Math.abs(evenly({ x: 0.33, y: 0.47, z: 1 }, { x: 0.41, y: 0.59, z: 1.25 })! - 1.25) < 0.001, 'said to the centimetre');
        assert.equal(evenly({ x: 1, y: 0.3, z: 0.3 }, { x: 1.01, y: 0.3, z: 0.3 }), null, 'one side alone, however little');
        assert.equal(evenly({ x: 1, y: 1, z: 1 }, { x: 2, y: 1, z: 1 }), null);
        assert.equal(evenly({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }), 1);
    });
});

describe('things under things', () => {
    it('stay where they stand when put, then move, turn and lean with the top one; one undo each', async () => {
        const { building, store, at, facing, desk, lamp, bulb, whole } = await made();
        const before = [at(desk), at(lamp), at(bulb)];
        await whole();
        assert.deepEqual([at(desk), at(lamp), at(bulb)], before);
        assert.equal(building.entities().find(e => e.id === `built:${lamp}`)!.under, `built:${desk}`);
        const still = all(store);
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 3, z: 2 } });
        close(at(lamp), { x: 3.8, y: 0.8, z: 2 });
        close(at(bulb), { x: 3.8, y: 1.3, z: 2.1 });
        //  a quarter round, clockwise: what was east of it is south
        await building.edit(Ana, { op: 'move', thing: desk, facing: 90 });
        close(at(lamp), { x: 3, y: 0.8, z: 2.8 });
        assert.equal(facing(bulb), 90);
        await building.edit(Ana, { op: 'move', thing: desk, tilt: { forward: 0, side: 30 } });
        assert.ok(Math.abs(at(lamp).y - 0.8) > 0.2, 'up or down with its end of the desk');
        assert.ok(store.byId(lamp)!.data.tilt);
        const undone = [];
        for (let i = 0; i < 3; i++) {
            undone.push(await building.say(Ana, '/undo'));
        }
        assert.match(undone[2]!, /moving desk/, undone.join(' '));
        assert.equal(all(store), still, 'three changes, three undos, all as it was');
        await building.say(Ana, '/redo');
        close(at(bulb), { x: 3.8, y: 1.3, z: 2.1 });
    });

    it('turned round and round and leaned, nothing drifts', async () => {
        const { building, at, desk, lamp, bulb, whole } = await made();
        await whole();
        const [l, b] = [at(lamp), at(bulb)];
        for (let i = 1; i <= 24; i++) {
            await building.edit(Ana, { op: 'move', thing: desk, facing: i * 15, tilt: { forward: i % 24 ? i * 3 : 0, side: i % 24 ? -i * 2 : 0 }, at: { x: 0, y: i % 24 ? 3 : 0, z: 0 } });
        }
        close(at(lamp), l);
        close(at(bulb), b);
    });

    it('one moved itself stays under it, from where it now stands', async () => {
        const { building, store, at, desk, lamp, bulb, whole } = await made();
        await whole();
        await building.edit(Ana, { op: 'move', thing: lamp, at: { x: -0.5, y: 0.8, z: 0.2 } });
        close(at(bulb), { x: -0.5, y: 1.3, z: 0.3 });
        close(at(desk), { x: 0, y: 0, z: 0 });
        assert.equal(under(store, lamp), desk);
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 1, z: 1 } });
        close(at(lamp), { x: 0.5, y: 0.8, z: 1.2 });
    });

    it('grow and shrink together, in proportion and back again exactly', async () => {
        const { building, at, size, desk, lamp, bulb, whole } = await made();
        await whole();
        const was = [lamp, bulb].map(id => [at(id), size(id)]);
        await building.edit(Ana, { op: 'facts', thing: desk, scale: 0.5 });
        close(at(lamp), { x: 0.4, y: 0.4, z: 0 });
        close(size(lamp), { x: 0.1, y: 0.25, z: 0.1 });
        close(at(bulb), { x: 0.4, y: 0.65, z: 0.05 });
        close(size(bulb), { x: 0.025, y: 0.025, z: 0.025 }, 1e-6);
        for (let i = 0; i < 6; i++) {
            await building.edit(Ana, { op: 'facts', thing: desk, scale: 1.37 });
            await building.edit(Ana, { op: 'facts', thing: desk, scale: 1 / 1.37 });
        }
        //  as the panel sends it, a size to the centimetre
        await building.edit(Ana, { op: 'facts', thing: desk, size: { x: 2, y: 0.8, z: 1 } });
        [lamp, bulb].forEach((id, n) => {
            close(at(id), was[n]![0]!);
            close(size(id), was[n]![1]!, 1e-4);
        });
        //  stretched, it alone changes
        await building.edit(Ana, { op: 'facts', thing: desk, size: { x: 3, y: 0.8, z: 1 } });
        close(at(lamp), was[0]![0]!);
        close(size(lamp), was[0]![1]!, 1e-4);
    });

    it('stop growing or shrinking all together, when one of them can no more', async () => {
        const { building, at, size, desk, bulb, whole } = await made();
        await whole();
        await building.edit(Ana, { op: 'facts', thing: desk, scale: 0.1 });
        //  the bulb, 5 cm, can't be under 2: so all of it is 0.4 of what it was
        close(size(bulb), { x: 0.02, y: 0.02, z: 0.02 }, 1e-6);
        close(size(desk), { x: 0.8, y: 0.32, z: 0.4 }, 1e-6);
        close(at(bulb), { x: 0.32, y: 0.52, z: 0.04 });
        assert.match((await building.edit(Ana, { op: 'facts', thing: desk, scale: 0.5 })).said, /can't be made any smaller/);
        const big = await building.edit(Ana, { op: 'facts', thing: desk, scale: 500 });
        assert.ok(big.ok, big.said);
        assert.ok(Math.abs(size(desk).x / size(bulb).x - 40) < 0.001, 'in proportion still');
    });

    it('copied: the copies under each other, the first ones as they were', async () => {
        const { building, store, at, desk, lamp, whole } = await made();
        await whole();
        const was = all(store);
        const r = await building.edit(Ana, { op: 'clone', thing: desk, at: { x: 0, z: 5 } });
        assert.ok(r.ok, r.said);
        const names = new Map(store.instances('garden').map(i => [String(i.data.title), i.id]));
        assert.equal(names.size, 6, [...names.keys()].join());
        const [d2, l2, b2] = [names.get('desk 2')!, names.get('lamp 2')!, names.get('bulb 2')!];
        assert.equal(under(store, l2), d2);
        assert.equal(under(store, b2), l2);
        close(at(l2), { x: 0.8, y: 0.8, z: 5 });
        await building.edit(Ana, { op: 'move', thing: d2, at: { x: 2, z: 5 } });
        close(at(b2), { x: 2.8, y: 1.3, z: 5.1 });
        await building.say(Ana, '/undo');
        await building.say(Ana, '/undo');
        assert.equal(all(store), was);
        //  the lamp alone: another on the same desk
        const l3 = (await building.edit(Ana, { op: 'group', act: 'copy', things: [lamp], by: { x: -1, z: 0 } })).ids![0]!;
        assert.equal(under(store, l3), desk);
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 0, z: 1 } });
        close(at(l3), { x: -0.2, y: 0.8, z: 1 });
    });

    it('several at once: what is under them once, not twice', async () => {
        const { building, at, desk, lamp, bulb, whole } = await made();
        await whole();
        await building.edit(Ana, { op: 'group', act: 'move', things: [desk, lamp], by: { x: 1, z: 1 } });
        close(at(desk), { x: 1, y: 0, z: 1 });
        close(at(lamp), { x: 1.8, y: 0.8, z: 1 });
        close(at(bulb), { x: 1.8, y: 1.3, z: 1.1 });
    });

    it('kept inside the place, all of it, as it stands', async () => {
        const { building, at, desk, lamp, whole } = await made();
        await whole();
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 9.8, z: 0 } });
        assert.ok(at(lamp).x < 10);
        assert.ok(Math.abs(at(lamp).x - at(desk).x - 0.8) < 0.001);
    });

    it('taken out, on its own; not under itself, nor round in a ring, nor too deep', async () => {
        const { building, store, at, make, desk, lamp, bulb, whole } = await made();
        await whole();
        assert.match(await building.say(Ana, '/put desk under bulb'), /which is under it/);
        assert.match(await building.say(Ana, '/put desk under desk'), /under itself/);
        assert.match(await building.say(Ana, '/put lamp under desk'), /already/);
        assert.match(await building.say(Ana, '/put lamp under moon'), /moon/);
        assert.match(await building.say(Ana, '/put'), /\/put THING under THING/);
        assert.match(await building.say(Ana, '/take lamp out'), /The lamp is on its own now/);
        assert.equal(under(store, lamp), undefined);
        assert.equal(under(store, bulb), lamp);
        const was = at(lamp);
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 4, z: 4 } });
        assert.deepEqual(at(lamp), was);
        assert.match(await building.say(Ana, '/put lamp out'), /isn't under anything/);
        let last = desk;
        for (let n = 1; n < MaxDepth; n++) {
            const id = await make(`box ${n}`, { x: -4, z: n }, { x: 0.1, y: 0.1, z: 0.1 });
            assert.ok((await building.edit(Ana, { op: 'under', thing: id, to: last })).ok);
            last = id;
        }
        assert.equal((await building.edit(Ana, { op: 'under', thing: lamp, to: last })).code, 'build.under.deep');
    });

    it('picked up in play, it goes by itself; its home stays under what it is under', async () => {
        const { building, store, world, at, desk, lamp, whole } = await made();
        await whole();
        await building.edit(Ana, { op: 'facts', thing: lamp, carry: { by: 'any', leaves: 'hub' } });
        Object.assign(world.where.get(Ben)!, { at: { x: 0.8, y: 0, z: 0.8 } });
        const took = await building.say(Ben, '/take lamp');
        assert.ok(building.loose.get(lamp), took);
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 3, z: 3 } });
        assert.ok(building.loose.get(lamp), 'still held');
        close(at(lamp), { x: 3.8, y: 0.8, z: 3 });
        await building.say(Ben, '/drop');
        const home = await building.say(Ana, '/home lamp');
        assert.equal(building.loose.get(lamp), null, home);
        assert.equal(under(store, lamp), desk);
        close(building.entities().find(e => e.id === `built:${lamp}`)!.at as Vec, { x: 3.8, y: 0.8, z: 3 });
    });

    it('drafted and published: under each other by the ids they have then', async () => {
        const { building, store, make, desk } = await made();
        assert.match(await building.say(Ana, '/draft'), /draft/i);
        const r = await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'tray', at: { x: -3, z: -3 } });
        const s = await building.edit(Ana, { op: 'make', kind: 'decoration', title: 'cup', at: { x: -3, y: 0.1, z: -3 } });
        assert.ok((await building.edit(Ana, { op: 'under', thing: s.ids![0], to: r.ids![0] })).ok);
        assert.ok((await building.edit(Ana, { op: 'under', thing: r.ids![0], to: desk })).ok);
        assert.match(await building.say(Ana, '/publish'), /published|now/i);
        const by = new Map(store.instances('garden').map(i => [String(i.data.title), i]));
        assert.equal(under(store, by.get('cup')!.id), by.get('tray')!.id);
        assert.equal(under(store, by.get('tray')!.id), desk);
        close(by.get('cup')!.data.at as Vec, { x: -3, y: 0.1, z: -3 });
        void make;
    });
});

describe('taking away, and bringing back', () => {
    it('all that is under it goes, and one undo brings all of it back', async () => {
        const { building, store, desk, whole } = await made();
        await whole();
        const was = all(store);
        const r = await building.edit(Ana, { op: 'remove', thing: desk });
        assert.match(r.said, /The desk is gone, and 2 things under it\. Undo brings all of it back/);
        assert.equal(store.instances('garden').length, 0);
        assert.match(await building.say(Ana, '/undo'), /removing desk/);
        assert.equal(all(store), was);
        await building.say(Ana, '/redo');
        assert.equal(store.instances('garden').length, 0);
        await building.say(Ana, '/undo');
        assert.equal(all(store), was);
    });

    it('or what is on it is kept, standing where it was', async () => {
        const { building, store, at, desk, lamp, bulb, whole } = await made();
        await whole();
        const [was, spot] = [all(store), at(lamp)];
        assert.match(await building.say(Ana, "/remove desk but keep what's on it"), /What was under it \(1 thing\)|What was under it \(2 things\)/);
        assert.equal(store.byId(desk), null);
        assert.deepEqual(at(lamp), spot);
        assert.equal(under(store, lamp), undefined);
        assert.equal(under(store, bulb), lamp);
        await building.say(Ana, '/undo');
        assert.equal(all(store), was);
    });

    it("brought back after a restart, and after someone else's change, when undo can't", async () => {
        const { building, store, start, at, desk, lamp, bulb, whole } = await made();
        await whole();
        const was = store.byId(lamp);
        await building.edit(Ana, { op: 'remove', thing: desk });
        await building.edit(Ben, { op: 'make', kind: 'decoration', title: 'plant', at: { x: 5, z: 5 } });
        assert.match(await building.say(Ana, '/undo'), /Someone changed/);
        const again = start();
        assert.match(await again.say(Ana, '/undo'), /nothing to undo/);
        const list = await again.edit(Ben, { op: 'removed' });
        assert.match(list.said, /1\. desk and 2 things under it, 2026-12-30 00:00, by @ana/);
        assert.deepEqual(list.removed!.map(x => [x.title, x.count]), [['desk', 3]]);
        assert.match(await again.say(Ben, '/restore moon'), /Nothing called moon/);
        const back = await again.say(Ben, '/restore desk');
        assert.match(back, /desk is back, and 2 things with it/);
        assert.deepEqual(store.byId(lamp), was);
        assert.ok(store.byId(bulb) && at(desk));
        assert.match(await again.say(Ben, '/removed'), /Nothing was taken away/);
        //  and that can be undone
        await again.say(Ben, '/undo');
        assert.equal(store.byId(desk), null);
        assert.match(await again.say(Ana, '/restore'), /desk is back/);
    });

    it('back where what it was under is by now; on its own if that is gone', async () => {
        const { building, store, at, desk, lamp, bulb, whole } = await made();
        await whole();
        await building.edit(Ana, { op: 'remove', thing: lamp });
        await building.edit(Ana, { op: 'move', thing: desk, at: { x: 3, z: 3 } });
        await building.say(Ana, '/restore lamp');
        close(at(lamp), { x: 3.8, y: 0.8, z: 3 });
        close(at(bulb), { x: 3.8, y: 1.3, z: 3.1 });
        await building.edit(Ana, { op: 'remove', thing: lamp });
        await building.edit(Ana, { op: 'remove', thing: desk });
        await building.say(Ana, '/restore lamp');
        assert.equal(under(store, lamp), undefined);
        assert.equal(under(store, bulb), lamp);
        close(at(lamp), { x: 3.8, y: 0.8, z: 3 });
    });

    it('kept for 30 days, the last 20 of a place', async () => {
        const { building, make, start, desk, later, registry } = await made();
        await building.edit(Ana, { op: 'remove', thing: desk });
        later(29 * Day);
        assert.match(await building.say(Ana, '/removed'), /desk/);
        later(2 * Day);
        assert.match(await building.say(Ana, '/removed'), /Nothing was taken away/);
        for (let n = 0; n < 22; n++) {
            later(61_000);
            //  (a hub started again each time: 60 edits a minute by the real clock)
            const b = start();
            await b.edit(Ana, { op: 'remove', thing: await make(`crate ${n}`, { x: 1, z: 1 }, { x: 1, y: 1, z: 1 }, b) });
        }
        assert.equal((await start().edit(Ana, { op: 'removed' })).removed!.length, 20);
        assert.equal((registry.db.prepare('SELECT COUNT(*) AS n FROM world_removed').get() as { n: number }).n, 20);
    });
});

describe('things put together under an empty one', () => {
    it('stand where they stood, go, turn and are taken back as one, and only builders see what holds them', async () => {
        const { building, store, desk, lamp, bulb, make, at } = await made();
        const chair = await make('chair', { x: 2, z: 2 }, { x: 0.5, y: 1, z: 0.5 });
        await building.edit(Ana, { op: 'under', thing: bulb, to: lamp });
        const before = all(store);
        const r = await building.edit(Ana, { op: 'group', act: 'join', things: [desk, chair, lamp, bulb], title: 'reading corner' });
        assert.equal(r.said, '3 things are together now as "reading corner", and go where it goes.');
        const top = r.ids![0]!;
        assert.deepEqual([desk, chair, lamp, bulb].map(id => under(store, id)), [top, top, top, lamp]);
        close(at(top), { x: 0.93, y: 0, z: 0.67 }, 0.001);
        close(at(chair), { x: 2, y: 0, z: 2 });
        const e = building.entities().find(x => x.id === `built:${top}`)!;
        assert.deepEqual([e.empty, e.kind, e.title], [true, 'decoration', 'reading corner']);
        //  no spot to be near, and nothing for a thrown thing to meet
        const place = building.deps.world.place('garden')!;
        assert.ok(!building.featuresIn(place).some(f => f.id === top) && building.featuresIn(place).some(f => f.id === desk));
        assert.ok((await building.edit(Ana, { op: 'move', thing: top, at: { x: 1.93, z: 0.67 } })).ok);
        close(at(chair), { x: 3, y: 0, z: 2 });
        close(at(bulb), { x: 1.8, y: 1.3, z: 0.1 });
        //  given a look of its own, it's a thing like any other
        assert.ok((await building.edit(Ana, { op: 'facts', thing: top, shape: 'box' })).ok);
        assert.equal(building.entities().find(x => x.id === `built:${top}`)!.empty, undefined);
        await building.edit(Ana, { op: 'undo' });
        const back = await building.edit(Ana, { op: 'undo' });
        assert.ok(back.ok, back.said);
        assert.match((await building.edit(Ana, { op: 'undo' })).said, /putting 3 things together/);
        assert.equal(all(store), before);
        const again = await building.edit(Ana, { op: 'redo' });
        assert.ok(again.ok, again.said);
        assert.deepEqual([desk, chair, lamp].map(id => under(store, id)), [top, top, top]);
        //  only it taken away: they're as they were, on their own
        assert.ok((await building.edit(Ana, { op: 'remove', thing: top, keep: true })).ok);
        assert.deepEqual([desk, chair, lamp, bulb].map(id => under(store, id)), [undefined, undefined, undefined, lamp]);
    });

    it('go under what they were all under, and no deeper or more than may be', async () => {
        const { building, store, desk, lamp, bulb, make } = await made();
        await building.edit(Ana, { op: 'under', things: [lamp, bulb], to: desk });
        assert.match(await building.say(Ana, '/group as lights: lamp, bulb'), /2 things are together now as "lights"/);
        const top = under(store, lamp)!;
        assert.deepEqual([under(store, top), under(store, bulb)], [desk, top]);
        //  named, where nobody says, and the next after it
        const a = await make('a', { x: 5, z: 5 }, { x: 1, y: 1, z: 1 });
        const g1 = await building.edit(Ana, { op: 'group', act: 'join', things: [a] });
        const g2 = await building.edit(Ana, { op: 'group', act: 'join', things: [g1.ids![0]!] });
        assert.deepEqual([g1, g2].map(g => store.byId(g.ids![0]!)?.data.title), ['group', 'group 2']);
        let last = g2;
        for (let n = 3; n < MaxDepth; n++) {
            last = await building.edit(Ana, { op: 'group', act: 'join', things: [last.ids![0]!] });
            assert.ok(last.ok, last.said);
        }
        assert.equal((await building.edit(Ana, { op: 'group', act: 'join', things: [last.ids![0]!] })).code, 'build.under.deep');
        assert.equal((await building.edit(Ana, { op: 'group', act: 'join', things: ['i999'] })).code, 'build.group.unknown');
    });
});
