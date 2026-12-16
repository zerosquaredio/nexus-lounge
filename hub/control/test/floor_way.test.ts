import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a browser script, plain JavaScript without types
import { floorWay } from '../web/floor_way.js';

type P = { x: number; z: number };
type B = { x0: number; z0: number; x1: number; z1: number };
const way = floorWay as (from: P, to: P, blocks: B[], gap?: number, most?: number) => P[];

//  whether a way (from, its turns, to) passes through a block's inside
const through = (points: P[], b: B) =>
    points.slice(1).some((p, i) => {
        const a = points[i]!;
        for (let k = 1; k < 20; k++) {
            const x = a.x + ((p.x - a.x) * k) / 20;
            const z = a.z + ((p.z - a.z) * k) / 20;
            if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) {
                return true;
            }
        }
        return false;
    });
const length = (points: P[]) => points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i]!.x, p.z - points[i]!.z), 0);

test('a wire across the floor goes straight where nothing is in the way', () => {
    assert.deepEqual(way({ x: 0, z: 0 }, { x: 4, z: 0 }, []), []);
    assert.deepEqual(way({ x: 0, z: 0 }, { x: 4, z: 0 }, [{ x0: 1, z0: 1, x1: 2, z1: 2 }]), []);
});

test('a wire goes round a bookcase in its way, the short way, and never through it', () => {
    const bookcase = { x0: 1.5, z0: -0.3, x1: 2.5, z1: 1.2 };
    const from = { x: 0, z: 0 };
    const to = { x: 4, z: 0 };
    const turns = way(from, to, [bookcase], 0.06);
    assert.equal(turns.length, 2);
    const all = [from, ...turns, to];
    assert.equal(through(all, bookcase), false);
    //  round the near side (z below -0.3), not the far one
    assert.ok(turns.every(p => p.z < -0.3));
    assert.ok(length(all) < 4.5);
});

test('a wire finds its way past several things, and ignores the one it starts in', () => {
    const own = { x0: -0.2, z0: -0.2, x1: 0.2, z1: 0.2 };
    const sofa = { x0: 1, z0: -1, x1: 1.6, z1: 1 };
    const table = { x0: 2.5, z0: -2, x1: 3, z1: 0.5 };
    const from = { x: 0, z: 0 };
    const to = { x: 5, z: 0 };
    const all = [from, ...way(from, to, [own, sofa, table]), to];
    assert.ok(all.length > 2);
    assert.equal(through(all, sofa), false);
    assert.equal(through(all, table), false);
});

test('a wire hemmed in, or with only a way far round, lies straight, as before', () => {
    const from = { x: 0, z: 0 };
    const to = { x: 4, z: 0 };
    const wall = { x0: 1.5, z0: -50, x1: 2, z1: 50 };
    assert.deepEqual(way(from, to, [wall]), []);
});
