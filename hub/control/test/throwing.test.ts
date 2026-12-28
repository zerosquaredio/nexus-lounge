//  Throws that meet what's in a place (throwing.ts, shapes.ts): resting on
//  the furniture, off the walls, through the gates, the path in few pieces

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DefaultPhysics, positionAt, type Physics } from '../src/physics.ts';
import { ModelShapes, readShape, shapeInWorker, type ModelShape } from '../src/shapes.ts';
import { piecesFrom, Throwing, turned, turnFacing, type Body, type Solid, type Throw, type Turn } from '../src/throwing.ts';
import type { Place, World } from '../src/world.ts';
import { box, buildGlb, sphere } from './glb.ts';

const placeOf = (id: string, more: object = {}) => ({ id, title: id, size: { x: 12, z: 12 }, ...more }) as unknown as Place;
const worldOf = (places: Place[], physics: Partial<Physics> = {}) =>
    ({
        place: (id: string) => places.find(p => id === p.id),
        physicsIn: (id: string) => ({ physics: { ...DefaultPhysics, ...physics }, box: { hx: 6, hz: 6, height: 4, ...(places.find(p => id === p.id)!.size.shape ? { shape: places.find(p => id === p.id)!.size.shape } : {}) } }),
    }) as unknown as Pick<World, 'place' | 'physicsIn'>;
const boxBody = (x: number, y: number, z: number): Body => ({
    size: { x, y, z },
    corners: new Float32Array([-1, 1].flatMap(a => [-1, 1].flatMap(b => [-1, 1].flatMap(c => [(a * x) / 2, (b * y) / 2, (c * z) / 2])))),
});
const ball = (d: number): Body => ({ size: { x: d, y: d, z: d }, round: true, corners: new Float32Array() });
const Up: Turn = [0, 0, 0, 1];
//  a table: 2 m by 1.2 m, 0.8 m high, its near edge 2 m north of the middle
const table: Solid = { at: { x: 0, y: 0.4, z: -2.6 }, half: { x: 1, y: 0.4, z: 0.6 }, turn: Up };
const throwOf = (more: Partial<Throw> = {}): Throw => ({
    place: 'room',
    from: { x: 0, y: 1.3, z: 0 },
    facing: 0,
    v: { x: 0, y: 3, z: -3 },
    spin: { x: -2, y: 0, z: 0 },
    body: boxBody(0.3, 0.2, 0.2),
    keeps: 0.2,
    passes: () => true,
    solids: () => [],
    ...more,
});
async function made(places = [placeOf('room')], physics: Partial<Physics> = {}) {
    const t = new Throwing(worldOf(places, physics), line => assert.fail(line));
    assert.equal(t.throw(throwOf()), null, 'nothing before the engine is there');
    await t.ready();
    return t;
}

describe('throws that meet what is in a place', () => {
    it('comes to rest on a table, and on the floor without one', async () => {
        const t = await made();
        const on = t.throw(throwOf({ solids: () => [table] }))!;
        const last = on.legs[0]!;
        assert.ok(Math.abs(last.at.y! - 0.8) < 0.02, `on it: ${JSON.stringify(last.at)}`);
        assert.ok(last.at.z < -2 && last.at.z > -3.2);
        const off = t.throw(throwOf())!;
        assert.ok(Math.abs(off.legs[0]!.at.y!) < 0.02, `on the floor: ${JSON.stringify(off.legs[0]!.at)}`);
        assert.ok(off.legs[0]!.endMs < 8000);
        //  flat on one of its sides: as high as half that side
        const mid = off.lies ? off.lies.mid : 0.1;
        assert.ok([0.1, 0.15].some(h => Math.abs(mid - h) < 0.01), `lies ${mid}`);
    });

    it('bounces back off what stands in its way, and off the walls', async () => {
        const t = await made();
        const cupboard: Solid = { at: { x: 0, y: 1.5, z: -2 }, half: { x: 1, y: 1.5, z: 0.3 }, turn: Up };
        const back = t.throw(throwOf({ v: { x: 0, y: 1, z: -8 }, keeps: 0.6, solids: () => [cupboard] }))!;
        assert.ok(back.legs[0]!.at.z > -1.7, 'this side of it');
        for (let k = 0; k < 12; k++) {
            const a = (k * Math.PI) / 6;
            const end = t.throw(throwOf({ body: ball(0.24), keeps: 0.7, v: { x: Math.sin(a) * 18, y: 6, z: -Math.cos(a) * 18 } }))!.legs[0]!;
            assert.ok(Math.abs(end.at.x) < 6 && Math.abs(end.at.z) < 6 && Math.abs(end.at.y!) < 0.02, JSON.stringify(end.at));
        }
    });

    it('goes the same way each time, in a few pieces near what the engine did', async () => {
        const [a, b] = [await made(), await made()];
        const go = (t: Throwing) => t.throw(throwOf({ solids: () => [table], keeps: 0.5 }));
        const one = go(a)!;
        assert.deepEqual(one, go(b));
        const { pieces } = one.legs[0]!;
        assert.ok(pieces.length > 3 && pieces.length < 80, `${pieces.length} pieces`);
        for (let i = 1; i < pieces.length; i++) {
            const p = pieces[i]!;
            const end = positionAt(DefaultPhysics, { pieces: [{ ...pieces[i - 1]!, t: 0 }] }, p.t - pieces[i - 1]!.t);
            assert.ok(Math.hypot(end.x - p.at.x, end.y - p.at.y, end.z - p.at.z) < 0.02, `no jump at ${p.t} ms`);
            assert.equal(p.turn!.length, 4);
        }
        //  a plain fall is one arc
        const way = [...Array(40)].map((_, n) => ({ t: n / 60, p: { x: n / 60, y: 3 - 4.9 * (n / 60) ** 2, z: 0 }, q: Up }));
        assert.deepEqual(piecesFrom(way, 9.8, 0.1).map(p => p.kind), ['arc', 'rest']);
    });

    it('goes out by a gate it may pass, turned as the doorway turns it, and off one it may not', async () => {
        const gate = (name: string, wall: string, place: string, to: string) => ({ name, wall, at: 0, width: 2, height: 2.5, to: { place, gate: to } });
        const t = await made([placeOf('room', { gates: [gate('a', 'north', 'far', 'b')] }), placeOf('far', { gates: [gate('b', 'north', 'room', 'a')] })]);
        const hard = { v: { x: 0, y: 2, z: -12 } };
        const through = t.throw(throwOf(hard))!;
        assert.deepEqual(through.legs.map(l => l.place), ['room', 'far']);
        assert.equal(through.legs[1]!.startMs, through.legs[0]!.endMs);
        assert.ok(through.legs[1]!.pieces[0]!.v.z > 5, 'in from the north wall there: southward');
        assert.deepEqual(t.throw(throwOf({ ...hard, passes: () => false }))!.legs.map(l => l.place), ['room']);
    });

    it('rests by the spot aimed at', async () => {
        const t = await made();
        for (const to of [{ x: 3, z: -2 }, { x: -4, z: 1 }]) {
            const d = Math.hypot(to.x, to.z);
            const way = (u: number) => ({ x: (to.x / d) * u * Math.SQRT1_2, y: u * Math.SQRT1_2, z: (to.z / d) * u * Math.SQRT1_2 });
            const { at } = t.throwAt(throwOf({ body: ball(0.24), keeps: 0.4 }), to, way, 5, 20)!.legs[0]!;
            assert.ok(Math.hypot(at.x - to.x, at.z - to.z) < 0.5, `${JSON.stringify(at)} for ${JSON.stringify(to)}`);
        }
    });

    it('leaves what it does not do to the formula: no gravity, round places, too much at once', async () => {
        assert.equal((await made([placeOf('room')], { mode: 'weightless' })).throw(throwOf()), null);
        assert.equal((await made([placeOf('room', { size: { x: 12, z: 12, shape: 'sphere' } })])).throw(throwOf()), null);
        const t = await made();
        let n = 0;
        while (n < 3000 && t.throw(throwOf())) {
            n++;
        }
        assert.ok(n > 5 && n < 3000, `${n} throws, then none for a while`);
    });

    it('falls from where it lay when what held it up is gone, and stays while it is there', async () => {
        const t = await made();
        const body = boxBody(0.3, 0.2, 0.2);
        const at = (y: number) => ({ place: 'room', from: { x: 0, y, z: -2.6 }, facing: 180, lay: Up, body, keeps: 0.2, passes: () => false });
        assert.equal(t.fall({ ...at(0.9), solids: () => [table] }), 'stays');
        const fell = t.fall({ ...at(0.9), solids: () => [] });
        assert.ok(fell && 'stays' !== fell && Math.abs(fell.legs[0]!.at.y!) < 0.02);
        //  by its edge, it tips off
        const edge = t.fall({ ...at(0.9), from: { x: 0, y: 0.9, z: -1.95 }, solids: () => [table] });
        assert.ok(edge && 'stays' !== edge && Math.abs(edge.legs[0]!.at.y!) < 0.05);
        assert.equal(t.fall({ ...at(0.1), solids: () => [] }), 'stays', 'on the floor');
    });

    it('is let out of what it begins in, and turns with its facing', async () => {
        const t = await made();
        const around: Solid = { at: { x: 0, y: 1, z: 0 }, half: { x: 0.4, y: 1, z: 0.4 }, turn: Up };
        assert.ok(t.throw(throwOf({ v: { x: 0, y: 2, z: -6 }, solids: () => [around] }))!.legs[0]!.at.z < -1.5);
        const front = turned(turnFacing(90), { x: 0, y: 0, z: 1 });
        assert.ok(Math.abs(front.x - 1) < 1e-9 && Math.abs(front.z) < 1e-9, 'facing east');
    });
});

describe('the shapes of models', () => {
    const chair = () => buildGlb({ meshes: [{ primitives: [box()] }], nodes: [{ mesh: 0, scale: [1, 0.2, 1], translation: [3, 5, 0] }, { mesh: 0, scale: [1, 1, 0.1], translation: [3, 5.5, -0.5] }] });

    it('reads one stood on the floor in the middle, simplified, in a worker', async () => {
        const s = (await readShape(chair()))!;
        assert.equal(s.tris.length / 3, 24);
        const ys = [...s.verts].filter((_, i) => 1 === i % 3);
        assert.ok(Math.abs(Math.min(...ys)) < 1e-6 && Math.abs(Math.max(...ys) - s.size.y) < 1e-6);
        const many = (await shapeInWorker(buildGlb({ meshes: [{ primitives: [sphere(1, 80, 60)] }], nodes: [{ mesh: 0 }] })))!;
        assert.ok(many.tris.length / 3 <= 2000 && many.tris.length / 3 > 100, `${many.tris.length / 3}`);
        assert.ok(Math.abs(many.size.y - 2) < 0.05);
    });

    it('lands a thing on the seat, not on a box round the whole chair', async () => {
        const shape = (await readShape(chair()))!;
        const t = await made();
        const scale = 1;
        const solid: Solid = { at: { x: 0, y: 0, z: -2 }, turn: Up, shape, sha256: 'x', scale };
        const { at } = t.throw(throwOf({ from: { x: 0, y: 2.6, z: -1.8 }, v: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 }, solids: () => [solid] }))!.legs[0]!;
        assert.ok(at.y! > 0.05 && at.y! < shape.size.y - 0.2, `at ${at.y} of ${shape.size.y}`);
    });

    it('keeps each, and asks for none twice', async () => {
        const read: string[] = [];
        const said: string[] = [];
        const s = new ModelShapes(
            sha => (read.push(sha), Buffer.from(sha)),
            line => said.push(line),
            async glb => {
                if ('bad' === glb.toString()) {
                    throw new Error('no');
                }
                return { verts: new Float32Array(), tris: new Uint32Array(), size: { x: 1, y: 1, z: 1 } } as ModelShape;
            }
        );
        await Promise.all([s.want(['a', 'bad']), s.want(['a', 'c'])]);
        await s.want(['a', 'bad']);
        assert.deepEqual(read, ['a', 'bad', 'c']);
        assert.ok(s.get('a') && !s.get('bad') && s.get('c'));
        assert.equal(said.length, 1);
    });
});
