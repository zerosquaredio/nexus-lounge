//  A thing's model drawn with its parts changed (building_parts.ts): each
//  hidden, taken off, moved, turned or sized where it is. A part is known by
//  its place in its file's list of nodes. The model's own nodes, shapes and
//  pictures are left as they are: what's moved is held in a frame of its own,
//  so an animation of it plays on inside that.

import { Box3, Euler, Group, LineBasicMaterial, LineSegments, BoxGeometry, EdgesGeometry, Matrix4, Quaternion, Vector3 } from '../vendor/three/build/three.module.js';

const rad = d => (d * Math.PI) / 180;

//  Each node and material of a model just read (GLTFLoader's |gltf|) told its
//  place in its file, which their copies keep
export function markNodes(gltf) {
    const known = gltf.parser && gltf.parser.associations;
    if (!known || !gltf.scene) {
        return;
    }
    gltf.scene.traverse(o => {
        const at = known.get(o);
        if (at && Number.isInteger(at.nodes)) {
            o.userData.hubNode = at.nodes;
        }
        for (const m of o.material ? [o.material].flat() : []) {
            const its = known.get(m);
            if (its && Number.isInteger(its.materials)) {
                m.userData.hubMaterial = its.materials;
            }
        }
    });
}

//  |model|'s node |n|
export function nodeOf(model, n) {
    let found = null;
    model.traverse(o => {
        if (!found && n === o.userData.hubNode) {
            found = o;
        }
    });
    return found;
}

//  What |node| and all on it fill, in |model|'s own frame
export function boxOf(model, node) {
    model.updateWorldMatrix(true, true);
    const back = model.matrixWorld.clone().invert();
    const box = new Box3();
    node.traverse(o => {
        if (o.isMesh && o.geometry) {
            if (!o.geometry.boundingBox) {
                o.geometry.computeBoundingBox();
            }
            box.union(o.geometry.boundingBox.clone().applyMatrix4(back.clone().multiply(o.matrixWorld)));
        }
    });
    return box;
}

const turnOf = ([forward, round, side] = [0, 0, 0]) => new Quaternion().setFromEuler(new Euler(rad(forward), rad(-round), rad(side), 'YXZ'));

//  |change| as a move of the model's own space, about |middle|: |at| to its
//  right (-x: a model faces +z), up and forward; |turn|, degrees leaning
//  forward, turning right and leaning right
export function moveOf(change, middle) {
    const [right, up, ahead] = change.at || [0, 0, 0];
    const size = change.size || 1;
    return new Matrix4()
        .compose(new Vector3(-right, up, ahead).add(middle), turnOf(change.turn), new Vector3(size, size, size))
        .multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z));
}

//  Turned as |turn| is, then |deg| more about |axis| of the model's own space
export function turnedBy(turn, axis, deg) {
    const now = new Quaternion().setFromAxisAngle(axis, rad(deg)).multiply(turnOf(turn));
    const e = new Euler().setFromQuaternion(now, 'YXZ');
    return [e.x, -e.y, e.z].map(v => Math.round((v * 1800) / Math.PI) / 10 || 0);
}

//  Where each part was as made (|on|, |middle|: partPlace), by its node, and
//  what the frame it's held in was made for, by that
const places = new WeakMap();
const frames = new WeakMap();

//  |visit| told |node| and all on it with where each is in |model|'s space as
//  made: its own places, without the frames
function asMade(model, node, visit) {
    const on = new Matrix4();
    for (let o = node.parent; o && o !== model; o = o.parent) {
        if (!o.userData.partFrame) {
            on.premultiply(o.matrix);
        }
    }
    const walk = (o, over) => {
        const at = o.userData.partFrame ? over : over.clone().multiply(o.matrix);
        visit(o, at);
        o.children.forEach(c => walk(c, at));
    };
    walk(node, on);
    return on;
}

//  Where |node| is held: |change|, as it's drawn now; |on|, what it's on, and
//  |middle|, its own, in |model|'s space as made; |world|, from that space to
//  the world as what it's on is drawn
export function partPlace(model, node) {
    const frame = node.parent.userData.partFrame ? node.parent : null;
    let its = places.get(node);
    if (!its) {
        model.updateWorldMatrix(true, true);
        const box = new Box3();
        const on = asMade(model, node, (o, at) => {
            if (o.isMesh && o.geometry) {
                if (!o.geometry.boundingBox) {
                    o.geometry.computeBoundingBox();
                }
                box.union(o.geometry.boundingBox.clone().applyMatrix4(at));
            }
        });
        its = { on, middle: box.isEmpty() ? new Vector3() : box.getCenter(new Vector3()) };
        places.set(node, its);
    }
    const under = (frame || node).parent;
    under.updateWorldMatrix(true, false);
    return { ...its, change: frames.get(frame) || {}, frame, world: under.matrixWorld.clone().multiply(its.on.clone().invert()) };
}

//  |node| of |model| drawn moved, turned and sized as |change| says, in place
//  of how it was
export function movePart(model, node, change) {
    if (!node.parent || node === model) {
        return;
    }
    const { on, middle, frame: held } = partPlace(model, node);
    if (!held && !(change.at || change.turn || change.size)) {
        return;
    }
    let frame = held;
    if (!frame) {
        frame = new Group();
        frame.matrixAutoUpdate = false;
        frame.userData = { shared: true, partFrame: true };
        node.parent.add(frame);
        frame.add(node);
    }
    frame.matrix.copy(on).invert().multiply(moveOf(change, middle)).multiply(on);
    frames.set(frame, change);
    //  (its matrix is set by hand, so three.js is told)
    frame.matrixWorldNeedsUpdate = true;
    frame.updateWorldMatrix(false, true);
}

//  |model|, a copy as made, given |changes|: by each part's place in its file
export function applyParts(model, changes) {
    const nodes = new Map();
    model.traverse(o => {
        if (Number.isInteger(o.userData.hubNode) && Object.hasOwn(changes, o.userData.hubNode)) {
            nodes.set(o, changes[o.userData.hubNode]);
        }
    });
    for (const [node, change] of nodes) {
        if (change.hide || change.gone) {
            node.visible = false;
        }
        //  (each as it was made, so one on another moved goes with it)
        movePart(model, node, change);
    }
}

//  A box of lines round |node|, to go in |model|; never in a click's way
export function outlineOfPart(model, node, colour) {
    const box = boxOf(model, node);
    if (box.isEmpty()) {
        return null;
    }
    const size = box.getSize(new Vector3()).addScalar(box.getSize(new Vector3()).length() * 0.02);
    const shape = new BoxGeometry(size.x, size.y, size.z);
    const lines = new LineSegments(new EdgesGeometry(shape), new LineBasicMaterial({ color: colour, depthTest: false, transparent: true }));
    shape.dispose();
    box.getCenter(lines.position);
    lines.renderOrder = 10;
    lines.raycast = () => {};
    return lines;
}
