//  A gate's look in 3D (the owner's, 2026-12-23): its frame, a model
//  fitted round its opening, and what fills the opening, a colour, a
//  picture or an effect, over the wall or the far place.
//
//  A gate's group stands on its wall, facing into the room (+z): the wall
//  at z 0, the opening from the floor up, |width| by |height|. What's drawn
//  in it, from the back: the pane (the far place, or what of the frame is
//  behind the wall, as space_3d.js draws them), the fill, then the frame.
//
//  A model may say in its extras where its opening is, in its own metres
//  (fit_model.ts --opening): `opening: { width, height, x, up, z, round }`,
//  |x| its middle, |up| its bottom, above the model's floor at 0 (a ring
//  on a plinth: the model stands on the floor, and only the ring is filled),
//  |z| the depth that belongs at the wall: all behind that is seen through
//  the opening, as through a hole; `whole`: the frame stands out of doors
//  (a rocket whose hatch is the opening) and is drawn whole, behind too.

import { Box3, CircleGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Vector3 } from '../vendor/three/build/three.module.js';

//  how far off the wall each is, so none flickers in another
export const PaneAt = 0.01;
//  (a place's own model may have its wall 2 cm in: the fill well clear of it)
const FillAt = 0.026;
const FrameAt = 0.03;
//  where a model doesn't say its opening, how much bigger than the opening
//  it's drawn, across and up; and how far out of its wall one not set back
//  may stand
const Across = 1.25;
const Up = 1.12;
const MostOut = 1;

const plain = v => ('number' === typeof v && Number.isFinite(v) ? v : null);

//  A model's opening, as its extras say it, or null
export function openingOf(extras) {
    const o = extras && extras.opening;
    if (!o || 'object' !== typeof o || !(o.width > 0) || !(o.height > 0)) {
        return null;
    }
    return { width: o.width, height: o.height, x: plain(o.x), up: Math.max(0, plain(o.up) || 0), z: plain(o.z), round: true === o.round, whole: true === o.whole };
}

//  How |box| ({ min, max }, a model as made) is fitted round gate |g|:
//  its scale, where it's moved to, how far behind the wall it reaches, and
//  what of the gate its opening leaves (|hole|: its size, |y| its middle)
export function frameFit(box, g, opening) {
    const size = { x: box.max.x - box.min.x || 1, y: box.max.y - box.min.y || 1, z: box.max.z - box.min.z || 1 };
    const kx = opening ? g.width / opening.width : (g.width * Across) / size.x;
    const ky = opening ? g.height / (opening.up + opening.height) : (g.height * Up) / size.y;
    const low = opening ? opening.up * ky : 0;
    const set = plain(g.inset);
    const back = null !== set ? set > 0 : !!opening && null !== opening.z;
    //  its depth goes with its size; one that isn't set back stands no
    //  further out than MostOut
    let kz = Math.sqrt(kx * ky);
    if (!back) {
        kz = Math.min(kz, MostOut / size.z);
    }
    const deep = size.z * kz;
    //  the model's back, from the wall: just in front of it, or behind;
    //  never so far that its front is lost in the wall
    let rear = FrameAt;
    if (null !== set) {
        rear = FrameAt - set;
    } else if (back) {
        rear = (box.min.z - opening.z) * kz;
    }
    rear = Math.max(rear, FrameAt - deep);
    const middle = opening && null !== opening.x ? opening.x : (box.min.x + box.max.x) / 2;
    return {
        scale: { x: kx, y: ky, z: kz },
        at: { x: -middle * kx, y: opening ? 0 : -box.min.y * ky, z: rear - box.min.z * kz },
        behind: Math.max(0, -rear),
        top: opening ? box.max.y * ky : size.y * ky,
        hole: { width: g.width, height: g.height - low, y: (g.height + low) / 2 },
    };
}

//  |model| fitted as a frame round |g|: how, as frameFit says
export function fitFrame(model, g, extras) {
    const f = frameFit(new Box3().setFromObject(model), g, openingOf(extras));
    model.scale.multiply(new Vector3(f.scale.x, f.scale.y, f.scale.z));
    model.position.x = model.position.x * f.scale.x + f.at.x;
    model.position.y = model.position.y * f.scale.y + f.at.y;
    model.position.z = model.position.z * f.scale.z + f.at.z;
    return f;
}

//  The shape of |g|'s opening, a rectangle or an oval, its middle at 0
export function openingShape(g, round) {
    if (!round) {
        return new PlaneGeometry(g.width, g.height);
    }
    const c = new CircleGeometry(0.5, 48);
    c.scale(g.width, g.height, 1);
    return c;
}

//  How solid |g|'s fill is: as its builders said; else a faint glow in a
//  gate that shows nothing, a picture or an effect mostly solid (half,
//  over a far place), and nothing over a far place or a hole in the wall
export function fillOpacity(g, hole = false) {
    const f = g.fill || {};
    if ('number' === typeof f.opacity) {
        return f.opacity;
    }
    const clear = g.see || hole;
    if (f.effect || f.picture) {
        return clear ? 0.5 : 0.9;
    }
    if (f.colour) {
        return clear ? 0.25 : 0.5;
    }
    return clear ? 0 : 0.22;
}

const Vertex = `
varying vec2 at;
void main() {
    at = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
//  the effects: each a brightness (0 to 1) over the opening, |at| from -1
//  to 1 across and up, |t| seconds
const Effects = {
    swirl: `
float effect(vec2 p) {
    float r = length(p);
    float a = atan(p.y, p.x);
    float arms = 0.5 + 0.5 * sin(3.0 * a + 9.0 * r - 1.6 * t);
    float fine = 0.5 + 0.5 * sin(7.0 * a - 14.0 * r + 2.3 * t);
    return mix(arms, fine, 0.3) * (1.0 - 0.35 * r) + 0.5 * exp(-8.0 * r * r);
}`,
    ripple: `
float effect(vec2 p) {
    float r = length(p);
    float w = 0.5 + 0.5 * sin(16.0 * r - 3.0 * t);
    float side = 0.5 + 0.5 * sin(9.0 * p.x + 5.0 * p.y + 1.1 * t);
    return 0.25 + 0.6 * w * w * (1.0 - 0.4 * r) + 0.2 * side;
}`,
    mist: `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float effect(vec2 p) {
    vec2 q = p * 2.0 + vec2(0.15 * t, -0.1 * t);
    float n = 0.5 * noise(q) + 0.3 * noise(q * 2.1 - 0.2 * t) + 0.2 * noise(q * 4.3 + 0.1 * t);
    return smoothstep(0.2, 0.85, n);
}`,
    stars: `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float effect(vec2 p) {
    float sum = 0.05;
    for (int i = 0; i < 3; i++) {
        float depth = fract(float(i) / 3.0 + 0.12 * t);
        vec2 q = p * mix(9.0, 1.5, depth) + float(i) * 17.0;
        vec2 cell = floor(q);
        vec2 spot = vec2(hash(cell), hash(cell + 7.3)) * 0.6 + 0.2;
        float d = length(fract(q) - spot);
        sum += smoothstep(0.12, 0.0, d) * step(0.45, hash(cell + 3.1)) * depth * (1.0 - depth) * 4.0;
    }
    return clamp(sum, 0.0, 1.0);
}`,
};
export const FillEffects = Object.keys(Effects);

const fragment = effect => `
uniform vec3 colour;
uniform float opacity;
uniform float t;
varying vec2 at;
${Effects[effect]}
void main() {
    float b = clamp(effect(at), 0.0, 1.0);
    vec3 c = mix(colour * 0.12, colour, min(1.0, b * 1.4)) + vec3(max(0.0, b - 0.75) * 1.6);
    gl_FragColor = vec4(c, opacity);
    #include <colorspace_fragment>
}`;

//  What fills an opening: its mesh, and what moves of it each frame
export class GateFill {
    //  |usual|: the colour of one that says none; |url|: its picture's
    //  file; |load|: a TextureLoader; |hole|: the frame shows through it
    constructor(g, { usual, url, load, round = false, hole = false }) {
        const f = g.fill || {};
        this.moves = f.moves || null;
        this.map = null;
        const opacity = fillOpacity(g, hole);
        const colour = new Color(f.colour || (url ? '#ffffff' : usual));
        if (f.effect && Effects[f.effect]) {
            this.material = new ShaderMaterial({
                uniforms: { colour: { value: colour }, opacity: { value: opacity }, t: { value: 0 } },
                vertexShader: Vertex,
                fragmentShader: fragment(f.effect),
                transparent: true,
                side: DoubleSide,
                depthWrite: false,
            });
        } else {
            this.material = new MeshBasicMaterial({ color: colour, transparent: true, opacity, side: DoubleSide, depthWrite: false, toneMapped: false });
        }
        this.gate = g;
        this.mesh = new Mesh(openingShape(g, round), this.material);
        this.mesh.position.set(0, g.height / 2, FillAt);
        this.mesh.visible = opacity > 0;
        if (url && load && !f.effect) {
            load(url, t => {
                if (this.mesh.userData.gone) {
                    t.dispose();
                    return;
                }
                //  one copy over the opening, its middle kept as it's cut to fit
                const pic = t.image.width / t.image.height;
                const own = g.width / g.height;
                t.repeat.set(own < pic ? own / pic : 1, own < pic ? 1 : pic / own);
                t.center.set(0.5, 0.5);
                this.map = t;
                this.material.map = t;
                this.material.needsUpdate = true;
            });
        }
    }

    //  There's a hole behind it after all, its frame having come
    overHole() {
        const opacity = fillOpacity(this.gate, true);
        this.mesh.visible = opacity > 0;
        if (this.material.uniforms) {
            this.material.uniforms.opacity.value = opacity;
        } else {
            this.material.opacity = opacity;
        }
    }

    tick(seconds) {
        if (this.material.uniforms) {
            this.material.uniforms.t.value = seconds % 3600;
        } else if (this.map && 'drift' === this.moves) {
            this.map.offset.set((seconds * 0.04) % 1, (seconds * 0.015) % 1);
        } else if (this.map && 'spin' === this.moves) {
            this.map.rotation = (seconds * 0.35) % (Math.PI * 2);
        }
    }
}
