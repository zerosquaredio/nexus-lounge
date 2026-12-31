//  What a builder puts on something goes under it (src/building_rests.ts)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights } from '../src/build_rights.ts';
import { Building } from '../src/building.ts';
import type { Under } from '../src/building_under.ts';
import { makeConfig } from '../src/config.ts';
import { Drafts } from '../src/drafts.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { Registry } from '../src/registry.ts';
import type { ModelShape } from '../src/shapes.ts';
import { LocalesDir, Strings } from '../src/strings.ts';
import { World } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
type Vec = { x: number; y: number; z: number };
const inAny = (p: GroupPerson, sets: readonly GroupSet[]): boolean => sets.some(s => 'person' === s.kind && s.did === p.did);

//  A chair's shape: a seat halfway up, a back along its rear (-z, as a model
//  looks to +z)
const flat = (y: number, z0: number, z1: number) => ({ v: [-0.5, y, z0, 0.5, y, z0, 0.5, y, z1, -0.5, y, z1], t: [0, 1, 2, 0, 2, 3] });
const parts = [flat(0.5, -0.5, 0.5), flat(1, -0.5, -0.4)];
const chair = {
    verts: new Float32Array(parts.flatMap(p => p.v)),
    tris: new Uint32Array(parts.flatMap((p, n) => p.t.map(k => k + n * 4))),
    size: { x: 1, y: 1, z: 1 },
} as unknown as ModelShape;

async function made(shaped = false) {
    const config = makeConfig({ space: { enabled: true, places: [{ id: 'garden', title: 'The Garden', size: [20, 20], owners: [Ana] }] } });
    const registry = new Registry(':memory:', config.registration);
    let now = Date.UTC(2026, 11, 31);
    const store = new WorldStore(registry.db, () => now);
    const world = new World(store.configFor(config));
    const rights = new BuildRights({ store, config, inAny, isAdmin: () => false });
    const drafts = new Drafts(registry.db, () => now);
    const building = new Building({ drafts, config, store, rights, world, strings: Strings.fromDir(LocalesDir), nameOf: () => '@ana' });
    if (shaped) {
        (building.deps as { throws?: unknown }).throws = {
            engine: {},
            shapes: { get: () => chair, want: async () => {} },
            model: (d: Record<string, unknown>) => (String(d.title).startsWith('chair') ? 'c' : null),
        };
    }
    world.enter(Ana);
    const edit = async (op: Parameters<Building['edit']>[1]) => {
        //  (sixty a minute is not what's tested)
        now += 2000;
        const r = await building.edit(Ana, op);
        assert.ok(r.ok, r.said);
        return r;
    };
    const make = async (title: string, at: Vec, size: Vec) => {
        const id = (await edit({ op: 'make', kind: 'decoration', title, at: { x: 9, z: 9 } })).ids![0]!;
        await edit({ op: 'facts', thing: id, size });
        await edit({ op: 'move', thing: id, at });
        return id;
    };
    const move = (thing: string, x: number, y: number, z: number) => edit({ op: 'move', thing, at: { x, y, z } });
    const under = (id: string) => (store.byId(id)?.data.under as Under | undefined)?.id;
    const at = (id: string) => store.byId(id)?.data.at as Vec;
    const all = () => JSON.stringify(store.instances('garden'));
    const table = await make('table', { x: 0, y: 0, z: 0 }, { x: 1.2, y: 0.4, z: 0.8 });
    const mug = await make('mug', { x: 3, y: 0, z: 3 }, { x: 0.1, y: 0.1, z: 0.1 });
    return { building, store, edit, make, move, under, at, all, table, mug };
}

describe('what stands on a thing', () => {
    it('goes where it goes once put there, and no longer once put elsewhere', async () => {
        const w = await made();
        assert.equal(w.under(w.mug), undefined);
        assert.match((await w.move(w.mug, 0.2, 0.4, 0.1)).said, /It goes where the table goes\.$/);
        assert.equal(w.under(w.mug), w.table);
        await w.move(w.table, 5, 0, 5);
        assert.deepEqual([w.at(w.mug).x, w.at(w.mug).y, w.at(w.mug).z], [5.2, 0.4, 5.1]);
        //  about on it still
        assert.doesNotMatch((await w.move(w.mug, 5, 0.4, 5)).said, /goes where/);
        assert.equal(w.under(w.mug), w.table);
        assert.match((await w.move(w.mug, 2, 0, 2)).said, /It no longer goes where the table goes\.$/);
        assert.equal(w.under(w.mug), undefined);
    });

    it('from one to another; and made there, copied there or moved there with others', async () => {
        const w = await made();
        const desk = await w.make('desk', { x: 5, y: 0, z: 0 }, { x: 1.5, y: 0.8, z: 0.8 });
        await w.move(w.mug, 0, 0.4, 0);
        assert.match((await w.move(w.mug, 5, 0.8, 0)).said, /where the desk goes/);
        assert.equal(w.under(w.mug), desk);
        const lamp = (await w.edit({ op: 'make', kind: 'light', title: 'lamp', at: { x: 0.3, y: 0.4, z: 0 } })).ids![0]!;
        assert.equal(w.under(lamp), w.table);
        const copy = (await w.edit({ op: 'clone', thing: w.mug, at: { x: 0, y: 0.4, z: 0.2 } })).ids![0]!;
        assert.equal(w.under(copy), w.table);
        const plate = await w.make('plate', { x: -3, y: 0, z: 0 }, { x: 0.2, y: 0.03, z: 0.2 });
        const cup = await w.make('cup', { x: -3, y: 0, z: 0.3 }, { x: 0.1, y: 0.1, z: 0.1 });
        const r = await w.edit({ op: 'group', act: 'move', things: [plate, cup], by: { x: 3, y: 0.4, z: -0.2 } });
        assert.match(r.said, /2 of them go where what's under them goes/);
        assert.deepEqual([w.under(plate), w.under(cup)], [w.table, w.table]);
    });

    it('is one step to take back, and do again', async () => {
        const w = await made();
        const before = w.all();
        await w.move(w.mug, 0, 0.4, 0);
        const after = w.store.byId(w.mug)!.data;
        await w.building.say(Ana, '/undo');
        assert.equal(w.all(), before);
        await w.building.say(Ana, '/redo');
        assert.deepEqual(w.store.byId(w.mug)!.data, after);
    });

    it('stays out from under it when taken out by hand, until it has stood elsewhere', async () => {
        const w = await made();
        await w.move(w.mug, 0, 0.4, 0);
        await w.edit({ op: 'under', thing: w.mug, out: true });
        await w.move(w.mug, 0.2, 0.4, 0);
        assert.equal(w.under(w.mug), undefined);
        await w.move(w.mug, 3, 0, 3);
        await w.move(w.mug, 0.2, 0.4, 0);
        assert.equal(w.under(w.mug), w.table);
        //  or been put back by hand
        await w.edit({ op: 'under', thing: w.mug, out: true });
        await w.edit({ op: 'under', thing: w.mug, to: w.table });
        assert.equal(w.store.byId(w.mug)!.data.apart, undefined);
        assert.equal(w.under(w.mug), w.table);
    });

    it('is not what is beside, below or above it, nor on a rug, a stage or a wall', async () => {
        const w = await made();
        for (const [x, y, z] of [[0, 0, 0], [0, 0.6, 0], [0.9, 0.4, 0], [0, 0.2, 0]] as const) {
            await w.move(w.mug, x, y, z);
            assert.equal(w.under(w.mug), undefined, `${x} ${y} ${z}`);
        }
        await w.make('rug', { x: -5, y: 0, z: 0 }, { x: 2, y: 0.05, z: 2 });
        await w.make('stage', { x: -5, y: 0, z: 6 }, { x: 4, y: 0.5, z: 4 });
        const crate = await w.make('crate', { x: 6, y: 0, z: 0 }, { x: 3, y: 1, z: 1 });
        for (const [x, y, z] of [[-5, 0.05, 0], [-5, 0.5, 6]] as const) {
            await w.move(w.mug, x, y, z);
            assert.equal(w.under(w.mug), undefined);
        }
        //  what's far longer than the table isn't held up by it
        await w.move(crate, 0, 0.4, 0);
        assert.equal(w.under(crate), undefined);
    });

    it('left as it was put by hand: under what it does not stand on, or in a group', async () => {
        const w = await made();
        const desk = await w.make('desk', { x: 5, y: 0, z: 0 }, { x: 1.5, y: 0.8, z: 0.8 });
        await w.edit({ op: 'under', thing: w.mug, to: desk });
        await w.move(w.mug, 0, 0.4, 0);
        assert.equal(w.under(w.mug), desk);
        await w.edit({ op: 'under', thing: w.mug, out: true });
        await w.move(w.mug, 3, 0, 3);
        const group = (await w.edit({ op: 'group', act: 'join', things: [w.mug], title: 'things' })).ids![0]!;
        await w.move(w.mug, 0, 0.4, 0);
        assert.equal(w.under(w.mug), group, 'the table is not in it');
        await w.edit({ op: 'under', thing: w.table, to: group });
        await w.move(w.mug, 0.1, 0.4, 0);
        assert.equal(w.under(w.mug), w.table);
    });

    it("by the shape of what's under it, turned as it is, where that is known", async () => {
        const w = await made(true);
        const seat = await w.make('chair', { x: 5, y: 0, z: 5 }, { x: 1, y: 1, z: 1 });
        await w.move(w.mug, 5, 0.5, 5);
        assert.equal(w.under(w.mug), seat, 'on the seat');
        await w.move(w.mug, 5, 1, 5);
        assert.equal(w.under(w.mug), undefined, 'over the seat, as high as the back');
        //  facing north (-z), its back is to the south
        await w.move(w.mug, 5, 1, 5.45);
        assert.equal(w.under(w.mug), seat, 'on the back');
        await w.move(w.mug, 5, 1, 4.55);
        assert.equal(w.under(w.mug), undefined);
        await w.edit({ op: 'move', thing: seat, facing: 90 });
        await w.move(w.mug, 4.55, 1, 5);
        assert.equal(w.under(w.mug), seat, 'on the back, facing east');
    });

    it('in a draft too, and nowhere else till it is published', async () => {
        const w = await made();
        await w.building.say(Ana, '/draft');
        await w.move(w.mug, 0, 0.4, 0);
        assert.equal(w.under(w.mug), undefined);
        await w.building.say(Ana, '/publish');
        assert.equal(w.under(w.mug), w.table);
    });
});
