//  What goes along with a thing that's carried off, thrown or lying where it
//  fell, being under it (build_tree.md, step 2, piece 4): drawn from that one's
//  own frame, each time it's drawn, however it's carried, tumbles or lies. The
//  hub says how each stands from it (a built thing's rides); from the moment
//  one takes hold of it till the hub's answer, the view works that out itself.

import { Quaternion, Vector3 } from '../vendor/three/build/three.module.js';
import { standsFrom } from './stands.js';

const Up = new Vector3(0, 1, 0);
const rad = d => (d * Math.PI) / 180;
const Still = { x: 0, y: 0, z: 0 };

export class Rides {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.now = [];
    }

    //  What goes along with |id| if it's picked up now, and how each stands
    //  from it: all under it, but one taken off, with what's under that
    along(id) {
        const { entities } = this.v.map.state();
        const top = entities.get(id);
        const out = new Map();
        for (const x of top && top.at ? this.v.map.withUnder([id]).slice(1) : []) {
            const t = entities.get(x);
            if (t.rides ? t.rides.on === id : !t.away) {
                const stand = i => ({ at: { x: i.at.x, y: i.at.y || 0, z: i.at.z }, facing: i.facing || 0 });
                out.set(x, t.rides || { on: id, ...standsFrom(stand(top), { ...stand(t), ...(t.tilt ? { tilt: t.tilt } : {}) }) });
            }
        }
        return out;
    }

    //  What |id| goes along with now, and how it stands from that; null: it
    //  stands by itself, or is being moved by itself
    of(id, m) {
        const { grab, settle, drag, builder } = this.v;
        const own = grab.riders()?.get(id) || (settle && settle.riders?.get(id));
        const ride = m.item.rides || (m.item.heldBy ? null : own);
        if (!ride || !this.v.movers.has(ride.on) || (drag && drag.id === id) || builder.heldAt(id, m.item.at)) {
            return null;
        }
        return ride;
    }

    //  Whether |id| does, to be drawn once those it may go along with are
    take(id, m) {
        const ride = this.of(id, m);
        if (ride) {
            this.now.push([id, m, ride]);
        }
        return !!ride;
    }

    draw() {
        for (const [id, m, ride] of this.now) {
            const top = this.v.movers.get(ride.on).group;
            const g = m.group;
            //  (a model faces +z, so its right is -x)
            g.position.set(-ride.at.x, ride.at.y, ride.at.z).applyQuaternion(top.quaternion).add(top.position);
            g.quaternion.setFromAxisAngle(Up, -rad(ride.facing)).premultiply(top.quaternion);
            this.v.builder.drawLean(id, ride.tilt);
            this.v.moveLook(m, Still);
            m.shadow.visible = g.position.y > 0.05 && (this.v.low || 0) >= 0;
            m.shadow.position.set(g.position.x, 0.02, g.position.z);
            //  (by itself again, it's put straight, and where it is at once)
            m.leaned = m.tumbled = true;
            m.was = m.lift = undefined;
        }
        this.now.length = 0;
    }
}
