//  The dev tool (H56, after Resonite's; the owner's, 2026-12-30): build mode as
//  something one holds. In a headset it's in one hand, whose trigger and wheel
//  build while the other hand's go on as before (space_vr.js); in the place
//  it's in the figure's right hand, so all there see who builds.

import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, TorusGeometry, Vector3 } from '../vendor/three/build/three.module.js';

//  how tall a figure is it for, as it's made (metres); and how it's held out,
//  a little down from straight ahead (radians)
const MadeFor = 1.7;
const Dips = 0.35;

export class DevTools {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.held = new Map();
        this.parts = null;
    }

    //  One, ahead being -z, held by its grip: the same parts for all
    make() {
        this.parts ??= {
            dark: new MeshBasicMaterial({ color: 0x1b1f28 }),
            grey: new MeshBasicMaterial({ color: 0x4a5262 }),
            lit: new MeshBasicMaterial({ color: this.v.colours.build }),
            grip: new CylinderGeometry(0.014, 0.017, 0.11, 10).rotateX(Math.PI / 2),
            body: new BoxGeometry(0.036, 0.032, 0.07),
            stem: new CylinderGeometry(0.006, 0.006, 0.07, 8).rotateX(Math.PI / 2),
            ring: new TorusGeometry(0.03, 0.0045, 8, 24),
            tip: new CylinderGeometry(0, 0.008, 0.03, 8).rotateX(-Math.PI / 2),
        };
        const p = this.parts;
        const tool = new Group();
        for (const [shape, look, z] of [[p.grip, p.dark, 0.04], [p.body, p.grey, -0.045], [p.stem, p.dark, -0.11], [p.ring, p.lit, -0.1], [p.tip, p.lit, -0.155]]) {
            const m = new Mesh(shape, look);
            m.position.z = z;
            m.raycast = () => {};
            tool.add(m);
        }
        return tool;
    }

    //  Each frame: in the hand of everyone here who builds; one's own not from
    //  one's own eyes (in a headset it's in one's hand)
    tick(seconds) {
        const { v } = this;
        const people = v.map.state()?.entities;
        for (const [id, h] of this.held) {
            if (!v.movers.has(id) || !people?.get(id)?.building) {
                h.tool.removeFromParent();
                this.held.delete(id);
            }
        }
        for (const [id, m] of v.movers) {
            if (!id.startsWith('person:') || !people?.get(id)?.building) {
                continue;
            }
            let h = this.held.get(id);
            if (!h) {
                h = { tool: this.make(), at: {} };
                this.held.set(id, h);
                v.scene.add(h.tool);
            }
            const g = m.group;
            h.tool.visible = g.visible && 'debug' !== v.detail && !(v.firstPerson && id === v.map.you());
            if (!h.tool.visible) {
                continue;
            }
            g.updateWorldMatrix(true, true);
            const yaw = g.rotation.y;
            const ahead = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
            const spot = v.cables.spotOn(h.at, m, 'hand', ahead, new Vector3(-ahead.z, 0, ahead.x), seconds);
            if (h.for !== spot.key) {
                h.for = spot.key;
                const box = v.cables.bodyBox(g);
                h.tool.scale.setScalar(Math.min(1.5, Math.max(0.8, (box.isEmpty() ? MadeFor : box.max.y - g.position.y) / MadeFor)));
            }
            h.tool.position.copy(spot.node.localToWorld(spot.local.clone()));
            h.tool.rotation.set(-Dips, yaw + Math.PI, 0, 'YXZ');
        }
    }

    stop() {
        for (const h of this.held.values()) {
            h.tool.removeFromParent();
        }
        this.held.clear();
        for (const p of Object.values(this.parts || {})) {
            p.dispose();
        }
        this.parts = null;
    }
}
