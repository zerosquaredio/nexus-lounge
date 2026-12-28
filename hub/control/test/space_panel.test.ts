//  The panels standing in the 3D view (web/space_panel.js): where each is
//  drawn as the camera sees it, and where it opens.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error: three.js, plain JavaScript
import { PerspectiveCamera, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: the page's own script, plain JavaScript
import { beside, facing, placed } from '../web/space_panel.js';

const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const seen = (at: any, look: any) => {
    const camera = new PerspectiveCamera(65, 1000 / 600, 0.1, 400);
    camera.position.copy(at);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const m = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
    //  a pixel of the panel, on the view by its matrix
    const by = (t: number[], x: number, y: number) => {
        const w = t[3]! * x + t[7]! * y + t[15]!;
        return [(t[0]! * x + t[4]! * y + t[12]!) / w, (t[1]! * x + t[5]! * y + t[13]!) / w] as const;
    };
    return { camera, m, by };
};

describe('a panel standing in the place', () => {
    it('is drawn where the camera sees each of its corners', () => {
        const { camera, m, by } = seen(new Vector3(3, 4, 6), new Vector3(0, 1, 0));
        const top = new Vector3(0.5, 2, 0.3);
        const face = new Vector3(0.3, 0, 1).normalize();
        const t = placed(m, 1000, 600, top, face, 0.004, 360, 500)!;
        const right = new Vector3().crossVectors(new Vector3(0, 1, 0), face).normalize();
        for (const [x, y] of [[0, 0], [360, 0], [0, 500], [360, 500], [180, 0]] as const) {
            const at = top.clone().addScaledVector(right, (x - 180) * 0.004).add(new Vector3(0, -y * 0.004, 0)).project(camera);
            const on = by(t, x, y);
            near(on[0], ((at.x + 1) / 2) * 1000);
            near(on[1], ((1 - at.y) / 2) * 600);
        }
    });

    it('faced from in front, is a plain upright box, not mirrored', () => {
        const { camera, m, by } = seen(new Vector3(0, 1, 5), new Vector3(0, 1, 0));
        const top = new Vector3(0, 1.5, 0);
        const t = placed(m, 1000, 600, top, facing(new Vector3(0, 0, 1)), 0.004, 360, 500)!;
        const [a, b, c] = [by(t, 0, 0), by(t, 360, 0), by(t, 0, 500)];
        assert.ok(a[0] < b[0] && a[1] < c[1]);
        near(a[1], b[1]);
        near(a[0], c[0]);
        void camera;
    });

    it('is not drawn where any of it is behind the camera', () => {
        const { m } = seen(new Vector3(0, 1, 5), new Vector3(0, 1, 0));
        assert.equal(placed(m, 1000, 600, new Vector3(0, 1, 6), new Vector3(0, 0, 1), 0.004, 360, 500), null);
    });

    it('is square to the view, leaning only so far to one right above', () => {
        near(facing(new Vector3(0, 0, 1)).z, 1);
        for (const back of [new Vector3(0, 1, 0), new Vector3(0.05, 0.99, 0).normalize()]) {
            const over = facing(back);
            near(over.length(), 1);
            assert.ok(over.y < 0.95 && over.y > 0.9);
        }
    });

    it('opens to its thing\'s right, else its left, clear of the others, on the view', () => {
        assert.deepEqual(beside({ x: 400, y: 300, half: 50 }, 300, 200, 1000, 600), { x: 470, y: 200 });
        assert.deepEqual(beside({ x: 800, y: 300, half: 50 }, 300, 200, 1000, 600), { x: 430, y: 200 });
        assert.deepEqual(beside({ x: 400, y: 300, half: 50 }, 300, 200, 1000, 600, [{ x: 470, y: 200, w: 300, h: 200 }]), { x: 30, y: 200 });
        const low = beside({ x: 500, y: 590, half: 400 }, 300, 500, 1000, 600);
        assert.ok(low.y + 500 <= 592 && low.x >= 8 && low.x + 300 <= 1000);
    });
});
