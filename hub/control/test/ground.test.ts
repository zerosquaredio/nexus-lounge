//  A model's own ground, found from its shape (web/ground.js)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groundOf } from '../web/ground.js';

//  a level rectangle at |y|, facing up (or down)
function flat(x0: number, z0: number, x1: number, z1: number, y: number, up = true): number[] {
    const a = [x0, y, z0];
    const b = [x0, y, z1];
    const c = [x1, y, z1];
    const d = [x1, y, z0];
    return up ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c];
}

describe("a model's own ground (web/ground.js)", () => {
    it('a slab is stood on, and off it is the floor', () => {
        const g = groundOf([...flat(-6, -6, 6, 6, 0.62), ...flat(-6, -6, 6, 6, 0, false)])!;
        assert.ok(Math.abs(g.at(0, 0)! - 0.62) < 1e-9);
        assert.ok(Math.abs(g.at(5.9, -5.9)! - 0.62) < 1e-9);
        assert.equal(g.at(6.5, 0), null);
        assert.ok(Math.abs(g.area - 144) < 1);
    });

    it("not a roof, a table's top, a counter, nor what faces down", () => {
        assert.equal(groundOf(flat(-5, -5, 5, 5, 3)), null);
        assert.equal(groundOf(flat(-0.8, -0.5, 0.8, 0.5, 0.7)), null);
        assert.equal(groundOf(flat(-4, -0.3, 4, 0.3, 0.7)), null, 'long, but too narrow');
        assert.equal(groundOf(flat(-5, -5, 5, 5, 0.5, false)), null);
        assert.equal(groundOf([]), null);
    });

    it('a table on a slab: the slab, under it too', () => {
        const g = groundOf([...flat(-5, -5, 5, 5, 0.1), ...flat(-0.5, -0.5, 0.5, 0.5, 0.7)])!;
        assert.ok(Math.abs(g.at(0, 0)! - 0.1) < 1e-9);
    });

    it('steps join it, a drop does not, and a small gap is filled', () => {
        //  a floor at 0.6 with steps at 0.2 and 0.4 up to it
        const g = groundOf([...flat(-3, 0, 3, 6, 0.6), ...flat(-3, -0.5, 3, 0, 0.4), ...flat(-3, -1, 3, -0.5, 0.2)])!;
        assert.ok(Math.abs(g.at(0, -0.8)! - 0.2) < 1e-9);
        assert.ok(Math.abs(g.at(0, -0.3)! - 0.4) < 1e-9);
        assert.ok(Math.abs(g.at(0, 3)! - 0.6) < 1e-9);
        //  a hole one cell wide in a slab
        const h = groundOf([...flat(0, 0, 6, 3, 0.3), ...flat(0, 3.25, 6, 6, 0.3), ...flat(0, 3, 3, 3.25, 0.3), ...flat(3.25, 3, 6, 3.25, 0.3)])!;
        assert.ok(Math.abs(h.at(3.1, 3.1)! - 0.3) < 1e-9);
    });

    it('a large one is worked out on a coarser grid', () => {
        const g = groundOf(flat(-100, -100, 100, 100, 0.4))!;
        assert.ok(Math.abs(g.at(99, -99)! - 0.4) < 1e-9);
    });
});
