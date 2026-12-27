//  Debug's look for a model (the owner's, 2026-12-27): the lines it is made
//  of, those behind it hidden, in place of the plain shape for its kind.

import { BufferGeometry, Color, DoubleSide, MeshBasicMaterial } from '../vendor/three/build/three.module.js';

//  How strong the lines of a model of |triangles| are: a room's own faint,
//  behind the rest; others' fainter the more there are past what its kind
//  can show apart (a person's few: they're small), else they run together
const Apart = { person: 1500 };
export function strengthOf(kind, triangles) {
    if ('room' === kind) {
        return 0.22;
    }
    const s = 0.5 * Math.sqrt((Apart[kind] || 10_000) / Math.max(1, triangles));
    return Math.round(20 * Math.min(0.5, Math.max(0.1, s))) / 20;
}

const trianglesOf = model => {
    let n = 0;
    model.traverse(o => {
        const g = o.isMesh && o.geometry;
        n += g ? (g.index || g.attributes.position)?.count / 3 || 0 : 0;
    });
    return n;
};

//  A shape drawn twice over, filled and then as lines: |geometry|'s own
//  points, in groups of its own (one for all who share the shape)
const twice = new WeakMap();
export function twiceOver(geometry) {
    let g = twice.get(geometry);
    if (!g) {
        g = new BufferGeometry();
        g.index = geometry.index;
        g.attributes = geometry.attributes;
        g.morphAttributes = geometry.morphAttributes;
        g.morphTargetsRelative = geometry.morphTargetsRelative;
        g.boundingBox = geometry.boundingBox;
        g.boundingSphere = geometry.boundingSphere;
        g.addGroup(0, Infinity, 0);
        g.addGroup(0, Infinity, 1);
        twice.set(geometry, g);
        //  gone with the shape it is of
        geometry.addEventListener('dispose', () => g.dispose());
    }
    return g;
}

//  |colour|, or if it's too near |ground| to be made out, the fainter or
//  darker of the two plain ones
export function seenOn(ground, colour) {
    const light = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const on = light(new Color(ground));
    const of = light(new Color(colour));
    const contrast = (Math.max(on, of) + 0.05) / (Math.min(on, of) + 0.05);
    return contrast >= 4 ? colour : on < 0.18 ? '#c8d4e0' : '#303840';
}

export class Lines {
    constructor() {
        this.made = new Map();
    }

    //  the two materials for lines so strong on |ground|: kept, as few as there are
    //  colours, and used by every model
    stuff(ground, colour, strength) {
        const name = `${ground} ${colour} ${strength}`;
        let two = this.made.get(name);
        if (!two) {
            two = [
                new MeshBasicMaterial({ color: ground, side: DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
                new MeshBasicMaterial({ color: seenOn(ground, colour), wireframe: true, transparent: true, opacity: strength, depthWrite: false, toneMapped: false }),
            ];
            this.made.set(name, two);
        }
        return two;
    }

    //  |model|, a copy of its own, drawn so. What is seen through (glass,
    //  leaves cut out of a card) hides nothing
    draw(model, ground, colour, kind) {
        const [fill, wire] = this.stuff(ground, colour, strengthOf(kind, trianglesOf(model)));
        model.traverse(o => {
            const were = o.isMesh ? [o.material].flat().filter(m => m && m.visible) : [];
            if (!were.length) {
                return;
            }
            if (were.some(m => m.transparent || m.alphaTest > 0)) {
                o.material = Array.isArray(o.material) ? o.material.map(() => wire) : wire;
            } else {
                o.geometry = twiceOver(o.geometry);
                o.material = [fill, wire];
            }
            //  an avatar's are its copy's own, as a deck's lights are: done with
            if (model.userData.vrm || o.userData.ownMaterial) {
                were.forEach(m => m.dispose());
                delete o.userData.ownMaterial;
            }
        });
    }

    dispose() {
        for (const m of [...this.made.values()].flat()) {
            m.dispose();
        }
        this.made.clear();
    }
}
