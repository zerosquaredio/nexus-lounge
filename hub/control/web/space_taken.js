//  Being taken somewhere by a thing (the owner's, 2026-12-26; world.ts goBy),
//  as its taker sees it in the 3D view: at the crystal ball, a swirl grows
//  from it over the whole view, and opens again on the place one comes out
//  in; by a hatch or a ladder (its builder's say: fade), the view darkens and
//  clears. For those who want less motion it's always the fade.
//
//  Drawn over the finished picture, as a picture of its own: nothing of the
//  room is touched, so it costs nothing but while it shows.

import { Color, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3 } from '../vendor/three/build/three.module.js';

//  seconds: covering the view (within the hub's TakesMs), staying covered at
//  least, opening again, and waiting for the move before giving it up
export const Covers = 0.6;
const Stays = 0.25;
const Opens = 0.7;
const Waits = 4;
const Usual = '#7d6bff';

const Fragment = `
uniform vec3 colour;
uniform vec2 middle;
uniform float aspect;
uniform float share;
uniform float hole;
uniform float plain;
uniform float t;
varying vec2 at;
void main() {
    if (plain > 0.5) {
        gl_FragColor = vec4(0.004, 0.004, 0.008, share * (1.0 - hole));
        return;
    }
    vec2 p = (at - middle) * vec2(aspect, 1.0);
    float r = length(p);
    float reach = 1.1 + length(middle * vec2(aspect, 1.0)) + length(vec2(aspect, 1.0));
    float out_ = share * share * reach;
    float in_ = hole * hole * reach;
    float cover = smoothstep(out_ + 0.02, out_ - 0.02, r) * smoothstep(in_ - 0.02, in_ + 0.02, r + step(hole, 0.0));
    if (cover <= 0.0) { discard; }
    float a = atan(p.y, p.x);
    float d = r / max(out_, 0.001);
    float w = log(r + 0.06);
    float arms = 0.5 + 0.5 * sin(3.0 * a + 6.0 * w - 3.4 * t + 0.7 * sin(2.0 * a - 3.0 * w + t));
    float fine = 0.5 + 0.5 * sin(8.0 * a + 17.0 * w - 5.5 * t + 1.3 * sin(3.0 * a + 2.0 * w - t));
    float b = arms * (0.55 + 0.45 * fine) + 0.12 * fine;
    float rim = smoothstep(0.86, 1.0, d) + smoothstep(in_ + 0.16, in_, r) * step(0.001, hole);
    vec3 c = colour * (0.05 + 0.6 * b * b) + mix(colour, vec3(1.0), 0.5) * 0.6 * rim + vec3(0.7, 0.75, 1.0) * 0.35 * exp(-5.0 * r);
    gl_FragColor = vec4(c, cover);
    #include <colorspace_fragment>
}`;

//  How far the view is covered |s| seconds on, and how far open again |gone|
//  seconds after coming into the other place (null: not yet): each 0 to 1;
//  null once it's all over
export function takenAt(s, gone) {
    if (null === gone) {
        return s > Covers + Waits + Opens ? null : { share: Math.min(1, s / Covers), hole: Math.max(0, Math.min(1, (s - Covers - Waits) / Opens)) };
    }
    const hole = (gone - Stays) / Opens;
    return hole >= 1 ? null : { share: 1, hole: Math.max(0, hole) };
}

export class Taken {
    constructor(v) {
        this.v = v;
        this.now = null;
        this.asked = null;
    }

    //  Each frame, |t| seconds: whether one stands at the thing one asked to
    //  be taken by, has come into another place, or it's done
    tick(t) {
        const mine = this.v.map.standing();
        const n = this.now;
        if (n) {
            if (null === n.came && mine && mine.place !== n.from) {
                //  already there before the view was covered: cut to covered
                n.came = t;
            }
            const how = mine && takenAt(t - n.began, null === n.came ? null : t - n.came);
            if (!how) {
                this.end();
                return;
            }
            n.how = how;
            return;
        }
        const id = this.v.map.goingBy ? this.v.map.goingBy() : null;
        if (!id) {
            this.asked = null;
            return;
        }
        const zone = this.v.map.zone();
        const thing = this.v.map.state().entities.get(id);
        if (this.asked === id || !mine || mine.near !== id || !zone || zone.id !== mine.place || !thing || !thing.takes) {
            return;
        }
        const p = this.v.map.posAt(mine, zone);
        if (Math.hypot(p.x - mine.at.x, p.z - mine.at.z) > 0.05) {
            return;
        }
        this.asked = id;
        this.begin(thing, mine.place, t);
    }

    begin(thing, from, t) {
        const size = thing.size || { y: 1 };
        const seen = new Vector3(thing.at.x, (thing.at.y || 0) + size.y * 0.75, thing.at.z).project(this.v.camera);
        const ahead = seen.z < 1 && Math.abs(seen.x) < 1.2 && Math.abs(seen.y) < 1.2;
        this.now = { began: t, from, came: null, how: { share: 0, hole: 0 } };
        if (!this.mesh) {
            this.scene = new Scene();
            this.flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
            this.mesh = new Mesh(
                new PlaneGeometry(2, 2),
                new ShaderMaterial({
                    uniforms: { colour: { value: new Color() }, middle: { value: new Vector2() }, aspect: { value: 1 }, share: { value: 0 }, hole: { value: 0 }, plain: { value: 0 }, t: { value: 0 } },
                    vertexShader: 'varying vec2 at;\nvoid main() { at = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
                    fragmentShader: Fragment,
                    transparent: true,
                    depthTest: false,
                    depthWrite: false,
                }),
            );
            this.mesh.frustumCulled = false;
            this.scene.add(this.mesh);
        }
        const u = this.mesh.material.uniforms;
        u.colour.value.set(thing.colour || Usual);
        u.middle.value.set(ahead ? seen.x : 0, ahead ? seen.y : 0);
        u.plain.value = this.v.still || 'fade' === thing.takes.by ? 1 : 0;
    }

    //  Over the picture just drawn
    draw(renderer, t) {
        if (!this.now) {
            return;
        }
        const u = this.mesh.material.uniforms;
        u.share.value = this.now.how.share;
        u.hole.value = this.now.how.hole;
        u.t.value = t % 3600;
        u.aspect.value = this.v.camera.aspect;
        if (null !== this.now.came) {
            //  out of the middle of the view, in the other place
            u.middle.value.set(0, 0);
        }
        const was = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(this.scene, this.flat);
        renderer.autoClear = was;
    }

    end() {
        this.now = null;
    }

    dispose() {
        this.end();
        if (this.mesh) {
            this.mesh.geometry.dispose();
            this.mesh.material.dispose();
            this.mesh = null;
        }
    }
}
