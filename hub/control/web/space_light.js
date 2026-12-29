//  Rooms made of real materials (build_client.md §3): a surface has its own
//  colour, shine and bumps, and what falls on it comes three ways:
//
//  - soft light, worked out beforehand and kept in a picture of its own on
//    the model's second set of places (glTF's occlusion picture; the
//    material's extras say hubSoftLight, how strong). The square root is
//    kept, so dim places have steps enough;
//  - the room's lamps, lit as it's drawn, with shadows: marks in the model
//    (extras hubLamp: red, green, blue, candela, and how near a thing
//    may be and still shade it, metres: past its own stand, say);
//  - what it mirrors. The room is looked at from a point in each of its
//    zones (marks with extras hubZone, hubZoneFrom, hubZoneTo: a box), and
//    a surface reflects its own zone's, as if off that box's walls; a
//    polished floor (hubMirror) shows the room itself, drawn upside down.
//    A window (hubPane) only reflects, over what's past it.
//
//  And apart from all that, in any room: a wet road (hubWet, on a plain
//  picture's material with how dry it is in its colours' fourth part), which
//  at Ultra reflects what stands on it, clear in its puddles and drawn out
//  over the rest. What the model has under it to be seen through the puddles
//  otherwise (hubWetBelow) is then left out.
//
//  All are extras on ordinary glTF, so any other viewer shows the model
//  too, only flatter.

import {
    AdditiveBlending, Box3, Frustum, HalfFloatType, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Plane,
    PMREMGenerator, PointLight, ShaderChunk, SRGBColorSpace, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from '../vendor/three/build/three.module.js';

//  A room's soft light, sun and sky for those in it, once it has zones: what
//  it reflects is most of it
export const ZoneSky = 0.05;
//  lamps a model may mark, and those of them that cast shadows at most
const MostLamps = 8;
//  A thing's own lamps (hubLamp marks in its model, the Lucky Cat's over its
//  grill): lit at every detail, the nearest these many, at Low and above it; no
//  stronger than this, however strong they say, and no farther (metres)
const ThingLampsLow = 2;
const ThingLamps = 4;
const ThingCandela = 30;
const ThingReach = 5;
//  how often the nearest are looked for, how long one takes to fade in or
//  out, and how much nearer one lit already counts
const PickMs = 250;
const FadeMs = 400;
const LitNearer = 0.85;
const lampMark = x => Array.isArray(x.hubLamp) && (4 === x.hubLamp.length || 5 === x.hubLamp.length) && x.hubLamp.every(v => v >= 0 && v < 1000);
//  after the last thing came, how long till the zones are looked at (again)
const SettleMs = 700;

//  |text| with |from| changed to |to|; said once if three.js no longer has it
function swap(text, from, to) {
    if (!text.includes(from)) {
        console.warn(`3D view: a shader of three.js has changed (${from.slice(0, 60)})`);
    }
    return text.replace(from, () => to);
}

//  each material's own: what its shader reads (|u|), and which kind it is
const Told = new WeakMap();

const At = 'vec3 hubAt = ( ( vec4( - vViewPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;';
const Pars = `
uniform vec3 hubFrom;
uniform vec3 hubTo;
uniform vec3 hubEye;
uniform sampler2D hubMirror;
uniform mat4 hubMirrorAt;
uniform float hubMirrorTop;
vec3 hubBoxed( vec3 way ) {
    ${At}
    vec3 to = max( ( hubFrom - hubAt ) / way, ( hubTo - hubAt ) / way );
    float far = max( 0.05, min( min( to.x, to.y ), to.z ) );
    return hubAt + way * far - hubEye;
}
`;

//  |m|'s shader, as what it was told says
function dress(m, told) {
    m.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, told.u);
        let f = shader.fragmentShader;
        let begin = ShaderChunk.lights_fragment_begin;
        let maps = ShaderChunk.lights_fragment_maps;
        if (told.soft) {
            maps = swap(maps, 'lightMapTexel.rgb * lightMapIntensity', 'lightMapTexel.rgb * lightMapTexel.rgb * lightMapIntensity');
        }
        if (told.zone) {
            f = swap(f, '#include <common>', `#include <common>\n${Pars}`);
            f = swap(f, '#include <envmap_physical_pars_fragment>', swap(ShaderChunk.envmap_physical_pars_fragment, 'textureLod( envMap, envMapRotation * reflectVec,', 'textureLod( envMap, envMapRotation * hubBoxed( reflectVec ),'));
            if (told.soft) {
                //  all but its lamps' light is in the picture already
                begin = swap(begin, '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');
                begin = swap(begin, '#if ( NUM_HEMI_LIGHTS > 0 )', '#if 0');
                maps = swap(maps, 'iblIrradiance += getIBLIrradiance( geometryNormal );', '');
                //  and where little light comes, little is reflected
                maps += `
#if defined( USE_LIGHTMAP ) && defined( RE_IndirectSpecular )
    radiance *= mix( 0.12, 1.0, smoothstep( 0.0, 0.22, dot( lightMapIrradiance, vec3( 0.3333 ) ) ) );
#endif`;
            }
            if (told.mirror) {
                maps += `
#if defined( RE_IndirectSpecular )
{
    ${At}
    vec4 at4 = hubMirrorAt * vec4( hubAt, 1.0 );
    vec3 up = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
    vec2 at = at4.xy / at4.w + up.xz * vec2( 0.10, 0.16 );
    float lod = clamp( material.roughness * 11.0 - 0.6, 0.0, hubMirrorTop );
    vec2 step1 = exp2( lod ) * 0.6 / vec2( textureSize( hubMirror, 0 ) );
    vec3 seen = textureLod( hubMirror, at, lod ).rgb * 2.0;
    seen += textureLod( hubMirror, at + step1 * vec2( 1.0, 0.4 ), lod ).rgb;
    seen += textureLod( hubMirror, at + step1 * vec2( -0.4, 1.0 ), lod ).rgb;
    seen += textureLod( hubMirror, at - step1 * vec2( 1.0, 0.4 ), lod ).rgb;
    seen += textureLod( hubMirror, at - step1 * vec2( -0.4, 1.0 ), lod ).rgb;
    radiance = min( seen / 6.0, vec3( 12.0 ) );
}
#endif`;
                //  (the lamps are seen in it: not shone again)
                f = swap(f, '#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular = vec3( 0.0 );');
            }
        }
        f = swap(f, '#include <lights_fragment_begin>', begin);
        shader.fragmentShader = swap(f, '#include <lights_fragment_maps>', maps);
    };
    m.customProgramCacheKey = () => `hub ${told.soft} ${told.zone} ${told.mirror}`;
    m.needsUpdate = true;
}

//  A wet road's shader: |m| a plain picture's material
const WetPars = `
uniform sampler2D hubMirror;
uniform mat4 hubMirrorAt;
uniform float hubMirrorTop;
varying vec3 vHubAt;
float hubSpeck( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float hubDrift( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( hubSpeck( i ), hubSpeck( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hubSpeck( i + vec2( 0.0, 1.0 ) ), hubSpeck( i + 1.0 ), f.x ), f.y );
}`;
const WetLook = `
{
    vec3 to = vHubAt - cameraPosition;
    float far = length( to );
    float low = 1.0 - abs( to.y ) / max( far, 0.001 );
    //  the stones stand out of the water, the cracks hold it
    float stone = dot( diffuseColor.rgb, vec3( 0.3333 ) ) / max( dot( vColor.rgb, vec3( 0.3333 ) ), 0.02 );
    float edge = hubDrift( vHubAt.xz * 2.3 ) * 0.6 + hubDrift( vHubAt.xz * 6.1 ) * 0.4;
    float pool = smoothstep( 0.42, 0.62, ( 0.95 - diffuseColor.a ) * 2.5 + ( edge - 0.5 ) * 0.5 - stone * 0.35 );
    vec4 at4 = hubMirrorAt * vec4( vHubAt, 1.0 );
    vec2 at = at4.xy / at4.w;
    //  a little uneven, less so the farther off
    vec2 bent = vec2( hubDrift( vHubAt.xz * 3.7 ), hubDrift( vHubAt.zx * 3.7 + 9.0 ) ) - 0.5;
    at += bent * mix( 0.022, 0.004, pool ) / ( 1.0 + far * 0.15 );
    //  drawn out towards the eye, as rough and wet ground does
    float lod = clamp( mix( 3.4, 0.0, pool ), 0.0, hubMirrorTop );
    float drawn = mix( 0.055, 0.002, pool );
    vec3 seen = vec3( 0.0 );
    float all = 0.0;
    for ( int i = - 3; i <= 3; i ++ ) {
        float w = 1.0 - abs( float( i ) ) * 0.24;
        seen += min( textureLod( hubMirror, at + vec2( 0.0, float( i ) * drawn / 3.0 ), lod ).rgb, vec3( 4.0 ) ) * w;
        all += w;
    }
    seen /= all;
    float slant = low * low * low * low;
    float shown = mix( mix( 0.10, 0.45, slant ) * ( 1.0 - stone * 0.25 ), mix( 0.38, 0.92, slant ), pool );
    outgoingLight = diffuseColor.rgb * mix( 1.0, 0.45, pool ) * ( 1.0 - shown * 0.5 ) + seen * shown;
    diffuseColor.a = 1.0;
}
#include <opaque_fragment>`;

function wetten(m, told) {
    m.onBeforeCompile = shader => {
        if (!told.mirror) {
            return;
        }
        Object.assign(shader.uniforms, told.u);
        shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vHubAt;'), '#include <project_vertex>', '#include <project_vertex>\nvHubAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
        shader.fragmentShader = swap(swap(shader.fragmentShader, '#include <common>', `#include <common>\n${WetPars}`), '#include <opaque_fragment>', WetLook);
    };
    m.customProgramCacheKey = () => `hub wet ${told.mirror}`;
    m.needsUpdate = true;
}

const marks = o => (o.userData && typeof o.userData === 'object' ? o.userData : {});
const threeOf = v => Array.isArray(v) && 3 === v.length && v.every(Number.isFinite);

//  A model just read: each material that keeps its soft light in a picture
//  made to be lit by it. For every page that draws models
export function softLit(root) {
    root.traverse(o => {
        for (const m of o.material ? [o.material].flat() : []) {
            const strong = Number(marks(m).hubSoftLight);
            if (!m.isMeshStandardMaterial || Told.has(m) || !(strong > 0 && strong < 1000) || !m.aoMap) {
                continue;
            }
            m.lightMap = m.aoMap;
            m.aoMap = null;
            m.lightMap.colorSpace = SRGBColorSpace;
            m.lightMap.needsUpdate = true;
            m.lightMapIntensity = strong;
            const told = { soft: true, zone: false, mirror: false, u: {} };
            Told.set(m, told);
            dress(m, told);
        }
    });
}

//  What the 3D view does for the room one is in (space_3d.js calls it):
//  its lamps, its zones' reflections and its floor's
export class RoomLight {
    constructor(v) {
        this.v = v;
        this.zones = [];
        this.lamps = [];
        //  the lamps things mark (lampsOn), those nearest, and the lights
        //  that go to them (shine)
        this.marked = [];
        this.near = [];
        this.thingLamps = [];
        this.pickAt = 0;
        this.shoneAt = 0;
        this.spot = new Vector3();
        this.floors = [];
        //  how high the wet road is, where the floors are one
        this.level = null;
        this.panes = [];
        this.bodies = [];
        //  materials that say they're in a zone, by which
        this.stuff = new Map();
        this.turn = 0;
    }

    //  whether the room one is in lights itself so
    get on() {
        return this.zones.length > 0;
    }

    //  what those in the room, with no zone of their own, reflect: the
    //  largest zone's; null till it's been looked at
    around() {
        return this.zones[0]?.target?.texture || null;
    }

    //  The room gone: all of its let go
    drop() {
        for (const z of this.zones) {
            z.target?.dispose();
        }
        this.mirror?.dispose();
        this.mirror = null;
        this.zones = [];
        this.lamps = [];
        this.floors = [];
        this.level = null;
        this.panes = [];
        this.bodies = [];
        this.stuff.clear();
        this.dirty = 0;
        if (this.v.sun) {
            this.v.sun.visible = this.v.shadows();
        }
    }

    stop() {
        this.drop();
        this.pmrem?.dispose();
        this.pmrem = null;
    }

    //  |model|, a thing's, put on: the lamps it marks known, for shine() to
    //  light where they are, so they move and go as it does
    lampsOn(model) {
        model.traverse(o => lampMark(marks(o)) && this.marked.push(o));
        this.pickAt = 0;
    }

    //  The marked lamps nearest the eye lit, by the same few lights, each let
    //  fade where it was and brighten where it goes next: how many lights
    //  there are is in every material's shader, so that changes only as
    //  things come and go
    shine(now) {
        if (!this.marked.length && !this.thingLamps.length) {
            return;
        }
        const eye = this.v.camera.position;
        if (now >= this.pickAt) {
            this.pickAt = now + PickMs;
            this.marked = this.marked.filter(o => {
                let top = o;
                while (top.parent) {
                    top = top.parent;
                }
                return top === this.v.scene;
            });
            const many = Math.min(this.marked.length, this.v.shadows() ? ThingLamps : ThingLampsLow);
            while (this.thingLamps.length > many) {
                this.thingLamps.pop().light.removeFromParent();
            }
            while (this.thingLamps.length < many) {
                const light = new PointLight(0xffffff, 0, ThingReach, 2);
                this.v.scene.add(light);
                this.thingLamps.push({ light, at: null, on: 0 });
            }
            //  (one lit already counts as nearer, so two alike don't take turns)
            const far = o => o.getWorldPosition(this.spot).distanceTo(eye) * (this.thingLamps.some(l => l.at === o) ? LitNearer : 1);
            this.near = this.marked.map(o => ({ o, far: far(o) })).sort((a, b) => a.far - b.far).slice(0, many).map(x => x.o);
        }
        const step = Math.min(1, Math.max(0, now - this.shoneAt) / FadeMs);
        this.shoneAt = now;
        for (const l of this.thingLamps) {
            const stays = l.at && this.near.includes(l.at);
            l.on = Math.min(1, Math.max(0, l.on + (stays ? step : -step)));
            if (!stays && 0 === l.on) {
                l.at = this.near.find(o => !this.thingLamps.some(k => k.at === o)) || null;
            }
            if (l.at) {
                const [r, g, b, candela] = marks(l.at).hubLamp;
                l.light.color.setRGB(r, g, b);
                l.at.getWorldPosition(l.light.position);
                l.light.intensity = l.on * Math.min(candela, ThingCandela);
            } else {
                l.light.intensity = 0;
            }
        }
    }

    //  |model|, the room's own, come into |room|: its marks read
    room(model, room) {
        this.wet(model);
        if (!this.v.shadows()) {
            return;
        }
        room.updateWorldMatrix(true, true);
        model.updateWorldMatrix(true, true);
        const zones = [];
        const lamps = [];
        model.traverse(o => {
            const x = marks(o);
            if (typeof x.hubZone === 'string' && threeOf(x.hubZoneFrom) && threeOf(x.hubZoneTo)) {
                zones.push({ name: x.hubZone, from: new Vector3(...x.hubZoneFrom), to: new Vector3(...x.hubZoneTo), eye: o.getWorldPosition(new Vector3()), target: null });
            } else if (lampMark(x)) {
                lamps.push({ colour: x.hubLamp, at: room.worldToLocal(o.getWorldPosition(new Vector3())) });
            }
        });
        if (!zones.length) {
            return;
        }
        this.drop();
        this.wet(model);
        const size = z => (z.to.x - z.from.x) * (z.to.z - z.from.z);
        this.zones = zones.sort((a, b) => size(b) - size(a)).slice(0, 8);
        const draws = this.v.draws();
        //  its own lamps are all it has: not guessed at from what glows
        for (const l of this.v.lampLights || []) {
            l.parent?.remove(l);
            l.dispose();
        }
        this.v.lampsWanted = [];
        this.v.lampLights = lamps.slice(0, MostLamps).map(({ colour: [r, g, b, candela, near = 0.06], at }, i) => {
            const light = new PointLight(0xffffff, candela, 0, 2);
            light.color.setRGB(r, g, b);
            light.position.copy(at);
            if (i < draws.roomShadows) {
                light.castShadow = true;
                light.shadow.mapSize.set(1024, 1024);
                light.shadow.camera.near = Math.min(1, Math.max(0.02, near));
                light.shadow.camera.far = 14;
                light.shadow.normalBias = 0.02;
                light.shadow.radius = 3;
                //  one lamp's drawn again each frame, in turn
                light.shadow.autoUpdate = false;
                light.shadow.needsUpdate = true;
                this.lamps.push(light);
            }
            room.add(light);
            return light;
        });
        if (this.v.sun) {
            this.v.sun.visible = false;
        }
        this.v.hemi.intensity = ZoneSky;
        //  shadows on the floor come with its own light
        if (room.userData.catcher) {
            room.userData.catcher.visible = false;
        }
        model.traverse(o => {
            if (!o.isMesh) {
                return;
            }
            const m = [o.material].flat()[0];
            const x = marks(m);
            //  what is made of something shades; what only glows, or is a
            //  picture past the window, doesn't
            o.castShadow = !!x.hubSoftLight && !x.hubMirror;
            o.receiveShadow = true;
            if (true === x.hubPane) {
                //  (its own colour, all but clear, is for a view that
                //  doesn't light the room so: Low, or a page of its own)
                m.blending = AdditiveBlending;
                m.color.set(0);
                m.opacity = 1;
                m.depthWrite = false;
                this.panes.push(o);
            }
            if (true === x.hubMirror) {
                this.floors.push(o);
            }
            if (/^lamp[ _]bodies/.test(o.name) || /^lamp[ _]bodies/.test(o.parent?.name || '')) {
                this.bodies.push(o);
            }
        });
        this.v.scene.traverse(o => o.isMesh && this.wearing(o));
        this.came();
    }

    //  |model|'s wet road, if it has one: reflecting at this Detail, or as the
    //  model has it
    wet(model) {
        const mirror = this.v.shadows() && this.v.draws().mirror > 0;
        const roads = [];
        const below = [];
        model.traverse(o => {
            const m = o.isMesh && [o.material].flat()[0];
            if (m && m.isMeshBasicMaterial && m.vertexColors && true === marks(m).hubWet) {
                roads.push(o);
            }
            if (true === marks(o).hubWetBelow) {
                below.push(o);
            }
        });
        if (!roads.length) {
            return;
        }
        //  (in place of a lighter copy's, where one came first)
        this.floors = [];
        model.updateWorldMatrix(true, true);
        below.forEach(o => (o.visible = !mirror));
        for (const o of roads) {
            const m = [o.material].flat()[0];
            let told = Told.get(m);
            if (!told) {
                Told.set(m, (told = { mirror: false, u: { hubMirror: { value: null }, hubMirrorAt: { value: new Matrix4() }, hubMirrorTop: { value: 0 } } }));
            }
            if (told.mirror !== mirror) {
                told.mirror = mirror;
                wetten(m, told);
            }
            if (mirror) {
                this.stuff.set(m, { zone: null, told });
                this.floors.push(o);
            }
        }
        this.level = mirror ? new Box3().setFromObject(roads[0]).max.y : null;
    }

    //  |model| come into the room, whatever it is: what of it says which
    //  zone it's in put there, and the zones looked at again soon
    took(model) {
        if (!this.on) {
            return;
        }
        model.traverse(o => o.isMesh && this.wearing(o));
        this.came();
    }

    came() {
        this.dirty = performance.now() + SettleMs;
        this.next = 0;
        this.passes = 2;
    }

    wearing(o) {
        for (const m of [o.material].flat()) {
            const zone = m && this.zones.find(z => z.name === marks(m).hubZone);
            if (!zone || !m.isMeshStandardMaterial) {
                continue;
            }
            let told = Told.get(m);
            if (!told) {
                Told.set(m, (told = { soft: false, zone: false, mirror: false, u: {} }));
            }
            this.stuff.set(m, { zone, told });
            const mirror = true === marks(m).hubMirror && this.v.draws().mirror > 0;
            //  (the shader keeps the holders it was first given: only what's
            //  in them may change)
            const hold = (name, value) => ((told.u[name] ||= { value: null }).value = value);
            hold('hubFrom', zone.from);
            hold('hubTo', zone.to);
            hold('hubEye', zone.eye);
            hold('hubMirror', this.mirror?.texture || null);
            hold('hubMirrorAt', told.u.hubMirrorAt?.value || new Matrix4());
            hold('hubMirrorTop', told.u.hubMirrorTop?.value || 0);
            m.envMap = zone.target?.texture || null;
            if (!told.zone || told.mirror !== mirror) {
                told.zone = true;
                told.mirror = mirror;
                dress(m, told);
            }
        }
    }

    //  Each frame, before it's drawn
    tick(now) {
        if (!this.v.renderer) {
            return;
        }
        this.shine(now);
        if (!this.on) {
            return this.reflect();
        }
        if (this.lamps.length) {
            this.lamps[this.turn++ % this.lamps.length].shadow.needsUpdate = true;
        }
        if (this.dirty && now > this.dirty) {
            this.look(this.zones[this.next++]);
            if (this.next >= this.zones.length) {
                this.next = 0;
                //  twice: metal is black in the first
                if (!--this.passes) {
                    this.dirty = 0;
                }
            }
        }
        this.reflect();
    }

    //  What's drawn without: everyone in the room, and the panes and lamps'
    //  bodies too where |all|
    without(all, draw) {
        const hidden = [];
        const hide = o => {
            if (o && o.visible) {
                o.visible = false;
                hidden.push(o);
            }
        };
        if (all) {
            for (const [, m] of this.v.movers) {
                if (m.item.person || m.item.mob) {
                    hide(m.group);
                }
            }
            this.bodies.forEach(hide);
        }
        this.panes.forEach(hide);
        const { shadowMap } = this.v.renderer;
        const was = shadowMap.autoUpdate;
        shadowMap.autoUpdate = false;
        try {
            draw();
        } finally {
            shadowMap.autoUpdate = was;
            hidden.forEach(o => (o.visible = true));
        }
    }

    //  |zone| as seen from its middle, all round
    look(zone) {
        this.pmrem ||= new PMREMGenerator(this.v.renderer);
        let target;
        this.without(true, () => {
            target = this.pmrem.fromScene(this.v.scene, 0, 0.05, 1500, { size: this.v.draws().zones, position: zone.eye });
        });
        zone.target?.dispose();
        zone.target = target;
        for (const [m, { zone: z }] of this.stuff) {
            if (z === zone) {
                const first = !m.envMap;
                m.envMap = target.texture;
                if (first) {
                    m.needsUpdate = true;
                }
            }
        }
        if (zone === this.zones[0]) {
            this.v.scene.environment = target.texture;
            this.v.scene.environmentIntensity = 1;
        }
    }

    //  The room as its polished floor shows it: drawn from as far below the
    //  floor as the eye is above, only what's over it
    reflect() {
        //  (a picture for one eye)
        const share = this.v.vr.on ? 0 : this.v.draws().mirror;
        const eye = this.v.camera;
        if (!share || !this.floors.length) {
            return;
        }
        eye.updateMatrixWorld();
        const seen = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
        const at = new Vector3().setFromMatrixPosition(eye.matrixWorld);
        const top = this.level ?? this.floors[0].getWorldPosition(new Vector3()).y;
        if (at.y <= top || !this.floors.some(f => seen.intersectsObject(f))) {
            return;
        }
        const size = this.v.renderer.getDrawingBufferSize(new Vector2()).multiplyScalar(share).floor().max(new Vector2(1, 1));
        if (!this.mirror) {
            this.mirror = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: this.v.draws().smooth, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
        } else if (this.mirror.width !== size.x || this.mirror.height !== size.y) {
            this.mirror.setSize(size.x, size.y);
        }
        const c = (this.camera ||= new PerspectiveCamera());
        const ahead = new Vector3(0, 0, -1).transformDirection(eye.matrixWorld);
        const up = new Vector3(0, 1, 0).transformDirection(eye.matrixWorld);
        c.position.set(at.x, 2 * top - at.y, at.z);
        c.up.set(up.x, -up.y, up.z);
        c.lookAt(at.x + ahead.x, 2 * top - at.y - ahead.y, at.z + ahead.z);
        c.updateMatrixWorld();
        c.projectionMatrix.copy(eye.projectionMatrix);
        const placed = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
        //  cut off at the floor (Lengyel's slanted near plane)
        const plane = new Plane(new Vector3(0, 1, 0), -top).applyMatrix4(c.matrixWorldInverse);
        const cut = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
        const p = c.projectionMatrix.elements;
        const q = new Vector4((Math.sign(cut.x) + p[8]) / p[0], (Math.sign(cut.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
        cut.multiplyScalar(2 / cut.dot(q));
        p[2] = cut.x;
        p[6] = cut.y;
        p[10] = cut.z + 1;
        p[14] = cut.w;
        c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        const { renderer } = this.v;
        const was = renderer.getRenderTarget();
        this.floors.forEach(f => (f.visible = false));
        try {
            this.without(false, () => {
                renderer.setRenderTarget(this.mirror);
                renderer.clear();
                renderer.render(this.v.scene, c);
            });
        } finally {
            renderer.setRenderTarget(was);
            this.floors.forEach(f => (f.visible = true));
        }
        for (const [, { told }] of this.stuff) {
            if (told.mirror) {
                told.u.hubMirror.value = this.mirror.texture;
                told.u.hubMirrorAt.value.copy(placed);
                told.u.hubMirrorTop.value = Math.max(0, Math.log2(Math.max(size.x, size.y)) - 3);
            }
        }
    }
}
