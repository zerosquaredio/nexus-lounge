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

//  |change| as a move of the model's own space, about |middle|: |at| to its
//  right (-x: a model faces +z), up and forward; |turn|, degrees leaning
//  forward, turning right and leaning right
export function moveOf(change, middle) {
    const [right, up, ahead] = change.at || [0, 0, 0];
    const [forward, round, side] = change.turn || [0, 0, 0];
    const size = change.size || 1;
    const turned = new Quaternion().setFromEuler(new Euler(rad(forward), rad(-round), rad(side), 'YXZ'));
    return new Matrix4()
        .compose(new Vector3(-right, up, ahead).add(middle), turned, new Vector3(size, size, size))
        .multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z));
}

//  |model|, a copy as made, given |changes|: by each part's place in its file
export function applyParts(model, changes) {
    const nodes = new Map();
    model.traverse(o => {
        if (Number.isInteger(o.userData.hubNode) && Object.hasOwn(changes, o.userData.hubNode)) {
            nodes.set(o, changes[o.userData.hubNode]);
        }
    });
    model.updateWorldMatrix(true, true);
    const back = model.matrixWorld.clone().invert();
    //  all worked out as made first, so one on another moved goes with it
    const moves = [];
    for (const [node, change] of nodes) {
        if (change.hide || change.gone) {
            node.visible = false;
        }
        if ((change.at || change.turn || change.size) && node.parent && node !== model) {
            const on = back.clone().multiply(node.parent.matrixWorld);
            const box = boxOf(model, node);
            const middle = box.isEmpty() ? new Vector3() : box.getCenter(new Vector3());
            moves.push([node, on.clone().invert().multiply(moveOf(change, middle)).multiply(on)]);
        }
    }
    for (const [node, matrix] of moves) {
        const frame = new Group();
        frame.matrixAutoUpdate = false;
        frame.matrix.copy(matrix);
        frame.userData.shared = true;
        node.parent.add(frame);
        frame.add(node);
    }
    model.updateWorldMatrix(true, true);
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
