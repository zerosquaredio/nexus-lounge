//  What a pointer is on, for models moved by bones (web/bone_pick.js): a
//  large one by a box round what each bone moves, wherever the bone is now
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error (plain JS, no types)
import * as Three from '../vendor/three/build/three.module.js';
// @ts-expect-error (plain JS, no types)
import { ExactMost } from '../web/bone_pick.js';

const { Bone, BoxGeometry, Float32BufferAttribute, Frustum, Matrix4, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } = Three;

//  a post 2 m high, its lower half moved by one bone and its upper by another
function post(rows: number, scale = 1) {
    const g = new BoxGeometry(0.2, 2, 0.2, 1, rows, 1).translate(0, 1, 0);
    const n = g.attributes.position.count;
    const which: number[] = [];
    const share: number[] = [];
    for (let i = 0; i < n; i++) {
        which.push(g.attributes.position.getY(i) > 1 ? 1 : 0, 0, 0, 0);
        share.push(1, 0, 0, 0);
    }
    g.setAttribute('skinIndex', new Uint16BufferAttribute(which, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(share, 4));
    const mesh = new SkinnedMesh(g, new MeshBasicMaterial());
    const low = new Bone();
    const high = new Bone();
    high.position.y = 1;
    low.add(high);
    mesh.add(low);
    mesh.updateMatrixWorld(true);
    mesh.bind(new Skeleton([low, high]));
    const scene = new Scene();
    scene.add(mesh);
    mesh.position.set(3, 0, 0);
    mesh.scale.setScalar(scale);
    scene.updateMatrixWorld(true);
    return { scene, mesh, high, triangles: g.index.count / 3 };
}

const at = (scene: any, x: number, y: number) => new Raycaster(new Vector3(x, y, 5), new Vector3(0, 0, -1)).intersectObjects(scene.children, true)[0];

describe('what a pointer is on, of a model moved by bones', () => {
    for (const [name, rows] of [['a small one, by its triangles', 4], ['a large one, by its bones\' boxes', 1000]] as const) {
        it(name, () => {
            const { scene, mesh, high, triangles } = post(rows);
            assert.equal(triangles > ExactMost, rows > 100);
            const hit = at(scene, 3, 1.5);
            assert.equal(hit.object, mesh);
            assert.ok(Math.abs(hit.distance - 4.9) < 0.05, String(hit.distance));
            assert.ok(Math.abs(hit.point.y - 1.5) < 1e-6);
            assert.equal(at(scene, 3.5, 1.5), undefined);
            //  its upper half moved aside: there, and no more where it was
            high.position.x = 0.8;
            scene.updateMatrixWorld(true);
            assert.equal(at(scene, 3.8, 1.5)?.object, mesh);
            assert.equal(at(scene, 3, 1.7), undefined);
            assert.equal(at(scene, 3, 0.5)?.object, mesh);
        });
    }

    it('is in view where its bones have taken it, and not where they were', () => {
        const { scene, mesh, high } = post(4);
        const from = new PerspectiveCamera(10, 1, 0.1, 100);
        const seen = (x: number) => {
            from.position.set(x, 1.5, 5);
            from.updateMatrixWorld(true);
            return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(from.projectionMatrix, from.matrixWorldInverse)).intersectsObject(mesh);
        };
        assert.equal(seen(3), true);
        assert.equal(seen(9), false);
        high.position.x = 6;
        const now = performance.now;
        performance.now = () => now.call(performance) + 1000;
        try {
            scene.updateMatrixWorld(true);
            assert.equal(seen(9), true);
        } finally {
            performance.now = now;
        }
    });

    it('at another size too, and not past how far one looks', () => {
        const { scene, mesh } = post(1000, 0.5);
        assert.equal(at(scene, 3, 0.75)?.object, mesh);
        assert.equal(at(scene, 3, 1.5), undefined);
        const near = new Raycaster(new Vector3(3, 0.75, 5), new Vector3(0, 0, -1), 0, 2);
        assert.equal(near.intersectObjects(scene.children, true).length, 0);
    });
});
