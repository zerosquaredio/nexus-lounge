//  What a pointer is on, for figures and other models moved by bones. three.js
//  works out where every corner of such a model is, one at a time, each time
//  it's asked: a fish tank of 248,000 triangles held the page up for 160 ms,
//  several times a second, whenever a hand in a headset pointed at it
//  (2026-12-29). A large one is felt by a box round what each bone moves
//  instead, going with the bone: near enough to say which thing it is.
//
//  And where it is, to know whether it's in view: three.js works that out
//  once, as it's first drawn, so a fish that had swum away since was left out
//  of a close look at where it was now. By the same boxes it's kept up.
//
//  A plain module the browser runs as it is (no build step). Importing it is
//  all it takes: it goes for every SkinnedMesh from then on.

import { Box3, Matrix4, Ray, SkinnedMesh, Sphere, Vector3, Vector4 } from '../vendor/three/build/three.module.js';

//  up to so many triangles, each is looked at, as three.js does (2 ms or so)
export const ExactMost = 3000;
//  no more corners than this are looked at to make the boxes
const CornersMost = 30_000;
//  a bone's box holds the corners it has at least this share of
const ShareLeast = 0.3;
//  and is this much larger all round (of its own size), for those not looked at
const Looser = 0.02;
//  where a model is, is looked at again after this long (ms), and is taken to
//  be this much larger, for how it moves meanwhile
const WhereMs = 200;
const WhereLooser = 1.1;

const exact = SkinnedMesh.prototype.raycast;
//  the boxes by shape: they're the same for everyone who wears it
const kept = new WeakMap();

const trianglesOf = g => (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;

//  The boxes round what each bone of |mesh| moves, in the bone's own measure,
//  by its place in the skeleton
export function boneBoxes(mesh) {
    const { geometry, skeleton } = mesh;
    let boxes = kept.get(geometry);
    if (boxes) {
        return boxes;
    }
    boxes = new Map();
    const { position, skinIndex, skinWeight } = geometry.attributes;
    const into = skeleton.boneInverses.map(m => new Matrix4().multiplyMatrices(m, mesh.bindMatrix));
    const p = new Vector3();
    const bones = new Vector4();
    const shares = new Vector4();
    const step = Math.max(1, Math.ceil(position.count / CornersMost));
    for (let i = 0; i < position.count; i += step) {
        bones.fromBufferAttribute(skinIndex, i);
        shares.fromBufferAttribute(skinWeight, i);
        for (let k = 0; k < 4; k++) {
            const bone = bones.getComponent(k);
            if (shares.getComponent(k) < ShareLeast || !into[bone]) {
                continue;
            }
            if (!boxes.has(bone)) {
                boxes.set(bone, new Box3());
            }
            boxes.get(bone).expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(into[bone]));
        }
    }
    for (const box of boxes.values()) {
        box.expandByScalar(box.getSize(p).length() * Looser);
    }
    kept.set(geometry, boxes);
    return boxes;
}

const toWorld = new Matrix4();
const back = new Matrix4();
const ray = new Ray();

//  The nearest of |mesh|'s boxes |raycaster| goes into, as three.js says a hit;
//  null for none
export function boxHit(mesh, raycaster) {
    let best = null;
    for (const [i, box] of boneBoxes(mesh)) {
        const bone = mesh.skeleton.bones[i];
        if (!bone) {
            continue;
        }
        toWorld.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).multiply(bone.matrixWorld);
        //  (a bone shrunk to nothing, as some hide a part, moves nothing seen)
        if (Math.abs(toWorld.determinant()) < 1e-15) {
            continue;
        }
        ray.copy(raycaster.ray).applyMatrix4(back.copy(toWorld).invert());
        const point = ray.intersectBox(box, new Vector3());
        if (!point) {
            continue;
        }
        point.applyMatrix4(toWorld);
        const distance = raycaster.ray.origin.distanceTo(point);
        if (distance >= raycaster.near && distance <= raycaster.far && (!best || distance < best.distance)) {
            best = { distance, point, object: mesh };
        }
    }
    return best;
}

//  Where |this| is now, in its own measure, as three.js asks for it
const inverse = new Matrix4();
const one = new Box3();
SkinnedMesh.prototype.computeBoundingSphere = function () {
    const all = new Box3();
    if (this.skeleton) {
        for (const [i, box] of boneBoxes(this)) {
            const bone = this.skeleton.bones[i];
            if (bone) {
                all.union(one.copy(box).applyMatrix4(inverse.multiplyMatrices(this.bindMatrixInverse, bone.matrixWorld)));
            }
        }
    }
    this.boundingSphere = all.getBoundingSphere(this.boundingSphere ?? new Sphere());
    this.boundingSphere.radius *= WhereLooser;
    this.boundingSphereAt = performance.now();
};

const placed = SkinnedMesh.prototype.updateMatrixWorld;
SkinnedMesh.prototype.updateMatrixWorld = function (force) {
    placed.call(this, force);
    //  (looked at again when it's next asked for)
    if (this.boundingSphere && performance.now() - (this.boundingSphereAt ?? 0) > WhereMs) {
        this.boundingSphere = null;
    }
};

SkinnedMesh.prototype.raycast = function (raycaster, hits) {
    if (!this.skeleton || trianglesOf(this.geometry) <= ExactMost) {
        exact.call(this, raycaster, hits);
        return;
    }
    const hit = undefined === this.material ? null : boxHit(this, raycaster);
    if (hit) {
        hits.push(hit);
    }
};
