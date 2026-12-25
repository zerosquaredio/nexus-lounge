//  A space room (H50): a globe of the Earth turning as it does now, lit by
//  the real sun, and the real stars round it. The room's frame is the
//  Earth's inertial one (ECI): its axis up (+y), the vernal equinox +x, so
//  the stars stay put while the Earth turns beneath them by sidereal time,
//  and (step 2) satellites' positions, worked out in that frame, need no
//  turning. Everything comes from one time, the hub's clock, so every view
//  shows the same sky, as walks and flights do.
//
//  ECI (x to the equinox, y 90° east of it, z north) to the room: (x, z, -y),
//  right-handed both. A sphere's picture (three.js's SphereGeometry, an
//  equirectangular map, 180° W at its left edge) has longitude 0 at +x and
//  90° E at -z: the Earth-fixed frame under the same map, so the globe
//  turned by sidereal time about +y is the Earth as it is.

import {
    AdditiveBlending,
    BufferGeometry,
    Color,
    DataTexture,
    FileLoader,
    Float32BufferAttribute,
    Group,
    LineBasicMaterial,
    LineLoop,
    LineSegments,
    Mesh,
    Object3D,
    Points,
    PointsMaterial,
    ShaderMaterial,
    SphereGeometry,
    SRGBColorSpace,
    TextureLoader,
    Vector3,
} from '../vendor/three/build/three.module.js';
import { json2satrec } from '../vendor/satellite/io.js';
import { propagate } from '../vendor/satellite/propagation.js';
import { GroupWords, orbitWords, satFacts, whereWords } from './sat_facts.js';

import { rad, siderealAngle, subsolar, sunDirection } from './sky_math.js';
export { siderealAngle, subsolar, sunDirection };

//  ECI to the room's frame
export const eciToRoom = (x, y, z) => new Vector3(x, z, -y);

//  ---- the globe ----

const Pictures = {
    earth: { day: n => `/web/globe/earth-day-${n}.jpg`, night: n => `/web/globe/earth-night-${n}.jpg` },
};
export const GlobeNames = Object.keys(Pictures);

//  each picture once, whatever number of globes show it (|users|); off the
//  graphics card with the last of them, and put back by the next
const loader = new TextureLoader();
const loaded = new Map();
function picture(url) {
    let t = loaded.get(url);
    if (!t) {
        t = loader.load(url);
        t.colorSpace = SRGBColorSpace;
        t.anisotropy = 4;
        loaded.set(url, t);
        t.userData.users = 0;
    }
    t.userData.users++;
    return t;
}
function pictureDone(t) {
    if (--t.userData.users === 0) {
        t.dispose();
    }
}

const GlobeVertex = `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vToEye;
varying vec3 vLocal;
void main() {
    vUv = uv;
    vLocal = normalize(position);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vToEye = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`;

//  the day side lit by the sun, a soft dusk, the night side's city lights,
//  and a thin blue air at the edge, brighter by day; its own light, not
//  the room's
const GlobeFragment = `
uniform sampler2D day;
uniform sampler2D night;
uniform vec3 sun;
uniform sampler2D epic0;
uniform sampler2D epic1;
uniform sampler2D epic2;
uniform sampler2D epic3;
uniform vec3 epicDir[4];
uniform float epicScale[4];
uniform float epicGain;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vToEye;
varying vec3 vLocal;
//  an EPIC picture (H50) on the side it was taken from: the point's place
//  on the disc, as seen from |d| (the globe's own frame), north up; faded
//  out towards the disc's edge, where the picture is stretched
vec4 epicAt(sampler2D map, vec3 d, float scale, vec3 p) {
    float c = dot(p, d);
    if (scale <= 0.0 || c <= 0.0) {
        return vec4(0.0);
    }
    vec3 up = normalize(vec3(0.0, 1.0, 0.0) - d * d.y);
    vec3 right = cross(up, d);
    vec2 at = 0.5 + 0.5 * scale * vec2(dot(p, right), dot(p, up));
    float w = smoothstep(0.2, 0.55, c);
    return vec4(texture2D(map, at).rgb * w, w);
}
void main() {
    vec3 n = normalize(vNormal);
    float lit = dot(n, sun);
    float daylight = smoothstep(-0.1, 0.15, lit);
    vec3 p = normalize(vLocal);
    vec4 seen = epicAt(epic0, epicDir[0], epicScale[0], p) + epicAt(epic1, epicDir[1], epicScale[1], p)
        + epicAt(epic2, epicDir[2], epicScale[2], p) + epicAt(epic3, epicDir[3], epicScale[3], p);
    vec3 ground = texture2D(day, vUv).rgb;
    if (seen.a > 0.0) {
        ground = mix(ground, min(seen.rgb / seen.a * epicGain, vec3(1.0)), clamp(seen.a, 0.0, 1.0));
    }
    vec3 dayColour = ground * (0.06 + 1.1 * max(lit, 0.0));
    vec3 nightColour = texture2D(night, vUv).rgb * 1.4;
    vec3 colour = mix(nightColour, dayColour, daylight);
    float edge = pow(1.0 - max(dot(n, normalize(vToEye)), 0.0), 3.0);
    colour += vec3(0.3, 0.55, 1.0) * edge * (0.08 + 0.6 * daylight);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;

//  A globe of |name|, |size| metres across; its pictures as |detail| asks
//  (Low and Debug the smaller). Placed by its holder; |turn(ms)| each
//  frame turns it to that moment, in the room's frame whatever its holder
//  faces
export class Globe {
    //  |orbits|: when the hub last fetched satellites' orbits (step 2), to
    //  draw them round it; null for none. |raised|: their heights raised.
    //  |groups|: those of the hub's groups it shows (null for all)
    //  |epic|: when the newest of EPIC's pictures the hub keeps was taken,
    //  to lay them on its day side; null for none
    constructor(name, size, detail, orbits = null, raised = false, groups = null, epic = null) {
        const p = Pictures[name] || Pictures.earth;
        const n = 'low' === detail || 'debug' === detail ? '2k' : '4k';
        this.sun = new Vector3(1, 0, 0);
        this.material = new ShaderMaterial({
            uniforms: {
                day: { value: picture(p.day(n)) },
                night: { value: picture(p.night(n)) },
                sun: { value: this.sun },
                epic0: { value: blank() },
                epic1: { value: blank() },
                epic2: { value: blank() },
                epic3: { value: blank() },
                epicDir: { value: [new Vector3(), new Vector3(), new Vector3(), new Vector3()] },
                epicScale: { value: [0, 0, 0, 0] },
                epicGain: { value: EpicGain },
            },
            vertexShader: GlobeVertex,
            fragmentShader: GlobeFragment,
        });
        this.epicTextures = [];
        if (epic) {
            this.layEpic(epic);
        }
        this.mesh = new Mesh(new SphereGeometry(size / 2, 96, 64), this.material);
        this.group = new Group();
        this.group.add(this.mesh);
        this.parentTurn = new Vector3();
        this.satellites = orbits && (!groups || groups.length) ? new Satellites(size / 2, orbits, raised, groups) : null;
        if (this.satellites) {
            this.group.add(this.satellites.group);
        }
    }

    //  EPIC's pictures (H50) as the hub keeps them, each on the side it was
    //  taken from: the point under the disc's middle, as NASA gives it, in
    //  the globe's own frame (so its clouds sit on the right ground), and
    //  how much of the picture the disc fills from as far as DSCOVR was
    layEpic(at) {
        epicPictures(at).then(list => {
            if (this.gone) {
                return;
            }
            const u = this.material.uniforms;
            list.slice(0, 4).forEach((e, i) => {
                const d = e.dscovr;
                const far = Math.hypot(d.x, d.y, d.z);
                //  (latitude and longitude to the globe's axes: longitude 0
                //  at +x, 90° east at -z, north up)
                const lat = rad(e.centre.lat);
                const lon = rad(e.centre.lon);
                u.epicDir.value[i].set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
                //  (its own, not shared: they change each day)
                const t = loader.load(e.url);
                t.colorSpace = SRGBColorSpace;
                this.epicTextures.push(t);
                u[`epic${i}`].value = t;
                u.epicScale.value[i] = Math.tan(Math.asin(EarthKm / far)) / Math.tan(rad(EpicHalfView));
            });
        });
    }

    //  turned and lit for |ms| (the hub's clock)
    turn(ms) {
        const s = sunDirection(ms);
        this.sun.copy(eciToRoom(s.x, s.y, s.z)).normalize();
        //  the sidereal angle about the room's up, less whatever its
        //  holder is turned by
        const parent = this.group.parent;
        let held = 0;
        if (parent) {
            const e = new Vector3(1, 0, 0).applyQuaternion(parent.getWorldQuaternion(this.mesh.quaternion.clone()));
            held = Math.atan2(-e.z, e.x);
        }
        this.mesh.rotation.set(0, siderealAngle(ms) - held, 0);
        //  the satellites in the stars' frame, which doesn't turn
        if (this.satellites) {
            this.satellites.group.rotation.set(0, -held, 0);
            this.satellites.update(ms);
        }
    }

    dispose() {
        if (this.gone) {
            return;
        }
        this.gone = true;
        pictureDone(this.material.uniforms.day.value);
        pictureDone(this.material.uniforms.night.value);
        this.mesh.geometry.dispose();
        this.material.dispose();
        for (const t of this.epicTextures) {
            t.dispose();
        }
        this.satellites?.dispose();
    }
}

//  ---- EPIC's pictures ----

//  EPIC's field of view, half of it, degrees: measured on its pictures
//  (the disc 0.85 of the width at 0.264 degrees across, half)
const EpicHalfView = 0.311;
//  its pictures are a little darker than the Blue Marble's
const EpicGain = 1.15;
//  the list the hub serves (epic.ts), read once for each newest picture
const EpicUrl = '/space/epic.json';
let epicRead = { at: null, list: null };
function epicPictures(at) {
    if (epicRead.at !== at) {
        epicRead = {
            at,
            list: new FileLoader()
                .setResponseType('json')
                .loadAsync(EpicUrl)
                .then(d => (Array.isArray(d?.pictures) ? d.pictures.filter(p => p && p.dscovr && p.centre && /^\/space\/epic\/epic_1b_\d{14}\.jpg$/.test(p.url)) : []))
                .catch(() => []),
        };
    }
    return epicRead.list;
}

//  a black pixel, for a picture not there
let blankPicture = null;
function blank() {
    if (!blankPicture) {
        blankPicture = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
        blankPicture.needsUpdate = true;
    }
    return blankPicture;
}

//  ---- satellites (step 2) ----

//  the hub's orbits (orbits.ts), read once for each time it fetched them
const OrbitsUrl = '/space/orbits.json';
let orbitsRead = { at: null, groups: null };
function orbitGroups(at) {
    if (orbitsRead.at !== at) {
        orbitsRead = {
            at,
            groups: new FileLoader()
                .setResponseType('json')
                .loadAsync(OrbitsUrl)
                .then(d => (Array.isArray(d?.groups) ? d.groups : []))
                .catch(() => []),
        };
    }
    return orbitsRead.groups;
}

//  what lies under each half degree (looks/globe/places.json, from
//  Natural Earth), read once, for a picked satellite's words; null till
//  then, or if it can't be
const PlacesUrl = '/web/globe/places.json';
let placesGrid = null;
let placesAsked = false;
function readPlaces() {
    if (!placesAsked) {
        placesAsked = true;
        new FileLoader()
            .setResponseType('json')
            .loadAsync(PlacesUrl)
            .then(d => {
                placesGrid = d && Array.isArray(d.rows) ? d : null;
            })
            .catch(() => {});
    }
}

//  each group's colour, from the owner's palette (wire_plan.js); the
//  stations brighter and bigger
const GroupColours = { stations: 0xffffff, 'gps-ops': 0x00b8ff, weather: 0x00ff9f, geo: 0xbd00ff, starlink: 0x5a6cff };
//  SGP4's Earth radius, km
const EarthKm = 6378.137;
//  how often the dots move on (at true scale, far less than a pixel)
const SatStepMs = 1000;
//  geostationary height, km: raised heights keep it where it is
const GeoKm = 35786;

//  A height above the Earth (km) as drawn raised (the owner's, 2026-12-22):
//  geostationary's height times the square root of its share of it, so
//  low orbits rise most (the ISS's 420 km as about 3,900), high ones
//  barely, and geostationary not at all
export const raisedKm = km => (km > 0 ? GeoKm * Math.sqrt(km / GeoKm) : km);

//  a trail behind each station (step 3): where it was over the last ten
//  minutes, fading
const TrailPoints = 40;
const TrailStepMs = 15000;
//  a picked satellite's whole orbit, in this many pieces
const RingPoints = 240;
//  the stations named over their dots, and the names shown
const ShownNames = { 'ISS (ZARYA)': 'ISS', 'CSS (TIANHE)': 'Tiangong' };
//  how near the pointer (pixels) a dot must be to be picked
export const PickPixels = 12;

//  The satellites round a globe of |radius| metres, at true scale: a dot
//  for each, where SGP4 puts it at the hub's now, in the frame the stars
//  are in (ECI: SGP4's TEME, close enough to it for a room). The space
//  stations are named and trail where they've been; one picked (a click
//  near it) is named, its whole orbit drawn
export class Satellites {
    constructor(radius, at, raised = false, shown = null) {
        this.scale = radius / EarthKm;
        this.raised = raised;
        this.group = new Group();
        this.last = -Infinity;
        this.sets = [];
        //  names to hang over dots (the 3D view hangs a label on each
        //  anchor's obj): the stations', and the picked one's
        this.anchors = [];
        this.picked = null;
        this.ms = 0;
        readPlaces();
        orbitGroups(at).then(groups => {
            if (this.gone) {
                return;
            }
            for (const big of [true, false]) {
                const recs = [];
                const sats = [];
                const kinds = [];
                const colours = [];
                for (const g of groups) {
                    if (('stations' === g.group) !== big || !Array.isArray(g.sats) || (shown && !shown.includes(g.group))) {
                        continue;
                    }
                    const c = new Color(GroupColours[g.group] ?? 0xcccccc);
                    for (const s of g.sats) {
                        try {
                            recs.push(json2satrec(s));
                            sats.push(s);
                            kinds.push(g.group);
                            colours.push(c.r, c.g, c.b);
                        } catch {
                            //  elements SGP4 can't read: left out
                        }
                    }
                }
                if (!recs.length) {
                    continue;
                }
                const geometry = new BufferGeometry();
                geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(recs.length * 3), 3));
                geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
                const points = new Points(geometry, new PointsMaterial({ size: big ? 7 : 4, sizeAttenuation: false, vertexColors: true }));
                points.raycast = () => {};
                points.frustumCulled = false;
                this.group.add(points);
                const set = { recs, sats, kinds, points, trails: null };
                if (big) {
                    set.trails = this.trailsFor(recs.length, colours);
                    //  the stations people know named (the craft docked at
                    //  them are in the group too, so not every one)
                    sats.forEach((s, i) => {
                        if (ShownNames[s.OBJECT_NAME]) {
                            this.anchors.push(this.anchor(ShownNames[s.OBJECT_NAME], GroupColours.stations, set, i));
                        }
                    });
                }
                this.sets.push(set);
            }
            this.last = -Infinity;
        });
    }

    //  a place to hang a name over dot |i| of |set|
    anchor(name, colour, set, i) {
        const obj = new Object3D();
        this.group.add(obj);
        return { obj, name: String(name || ''), colour, set, i };
    }

    //  the trails of |n| satellites, each TrailPoints long, fading from
    //  their |colours|
    trailsFor(n, colours) {
        const geometry = new BufferGeometry();
        const pos = new Float32Array(n * (TrailPoints - 1) * 2 * 3);
        const col = new Float32Array(pos.length);
        for (let i = 0; i < n; i++) {
            for (let k = 0; k < TrailPoints - 1; k++) {
                for (let e = 0; e < 2; e++) {
                    const f = 0.8 * (1 - (k + e) / (TrailPoints - 1));
                    const o = ((i * (TrailPoints - 1) + k) * 2 + e) * 3;
                    col[o] = colours[i * 3] * f;
                    col[o + 1] = colours[i * 3 + 1] * f;
                    col[o + 2] = colours[i * 3 + 2] * f;
                }
            }
        }
        geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
        geometry.setAttribute('color', new Float32BufferAttribute(col, 3));
        const lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }));
        lines.raycast = () => {};
        lines.frustumCulled = false;
        this.group.add(lines);
        return lines;
    }

    //  where |rec| is at |when| in the room (its group's frame), or null
    at(rec, when) {
        let p = null;
        try {
            p = propagate(rec, when);
        } catch {
            p = null;
        }
        const e = p && p.position && 'object' === typeof p.position ? p.position : null;
        if (!e) {
            return null;
        }
        //  raised: out along the same line, to its raised height
        let k = this.scale;
        if (this.raised) {
            const d = Math.hypot(e.x, e.y, e.z);
            k *= d > 0 ? (EarthKm + raisedKm(d - EarthKm)) / d : 1;
        }
        return eciToRoom(e.x * k, e.y * k, e.z * k);
    }

    //  where each is at |ms|, once a second
    update(ms) {
        this.ms = ms;
        if (ms - this.last < SatStepMs) {
            return;
        }
        this.last = ms;
        const when = new Date(ms);
        for (const { recs, points, trails } of this.sets) {
            const pos = points.geometry.attributes.position;
            recs.forEach((rec, i) => {
                //  one SGP4 can't place now hides inside the Earth
                const r = this.at(rec, when) || new Vector3();
                pos.setXYZ(i, r.x, r.y, r.z);
            });
            pos.needsUpdate = true;
            if (trails) {
                const tp = trails.geometry.attributes.position;
                recs.forEach((rec, i) => {
                    let prev = new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
                    for (let k = 1; k < TrailPoints; k++) {
                        const p = this.at(rec, new Date(ms - k * TrailStepMs)) || prev;
                        const o = (i * (TrailPoints - 1) + k - 1) * 2;
                        tp.setXYZ(o, prev.x, prev.y, prev.z);
                        tp.setXYZ(o + 1, p.x, p.y, p.z);
                        prev = p;
                    }
                });
                tp.needsUpdate = true;
            }
        }
        for (const a of this.anchors) {
            const p = a.set.points.geometry.attributes.position;
            a.obj.position.set(p.getX(a.i), p.getY(a.i), p.getZ(a.i));
        }
    }

    //  The dot nearest |x|, |y| (pixels in a view |w| by |h| seen by
    //  |camera|), within |within| pixels and no further from the camera
    //  than |before| metres (where the globe is in the way, those behind
    //  it can't be seen, so aren't picked): { set, i, d } or null
    near(camera, x, y, w, h, within = PickPixels, before = Infinity) {
        const v = new Vector3();
        const eye = camera.getWorldPosition(new Vector3());
        let best = null;
        for (const set of this.sets) {
            const pos = set.points.geometry.attributes.position;
            const m = set.points.matrixWorld;
            for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).applyMatrix4(m);
                if (v.distanceTo(eye) > before) {
                    continue;
                }
                v.project(camera);
                if (v.z < -1 || v.z > 1) {
                    continue;
                }
                const d = Math.hypot(((v.x + 1) / 2) * w - x, ((1 - v.y) / 2) * h - y);
                if (d <= within && (!best || d < best.d)) {
                    best = { set, i, d };
                }
            }
        }
        return best;
    }

    //  The colour of dot |i| of |set| (its group's)
    colourOf(set, i) {
        return GroupColours[set.kinds[i]] ?? 0xcccccc;
    }

    //  Whether |hit| is the one picked
    isPicked(hit) {
        return !!(hit && this.picked && hit.set === this.picked.set && hit.i === this.picked.i);
    }

    //  Pick |hit| (from near): its name over it, its whole orbit drawn;
    //  null lets go of the one picked
    pick(hit) {
        if (this.picked) {
            const was = this.picked;
            this.group.remove(was.ring);
            was.ring.geometry.dispose();
            was.ring.material.dispose();
            if (was.anchor) {
                //  (its name let go by whoever hung it)
                was.anchor.obj.userData.release?.();
                this.group.remove(was.anchor.obj);
                this.anchors = this.anchors.filter(a => a !== was.anchor);
            }
            this.picked = null;
        }
        if (!hit) {
            return;
        }
        const { set, i } = hit;
        const sat = set.sats[i];
        const colour = GroupColours[set.kinds[i]] ?? 0xcccccc;
        //  once round, from now
        const minutes = Number(sat.MEAN_MOTION) > 0 ? 1440 / Number(sat.MEAN_MOTION) : 90;
        const pts = [];
        for (let k = 0; k < RingPoints; k++) {
            const p = this.at(set.recs[i], new Date(this.ms + (k / RingPoints) * minutes * 60000));
            if (p) {
                pts.push(p.x, p.y, p.z);
            }
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(pts, 3));
        const ring = new LineLoop(geometry, new LineBasicMaterial({ color: colour, transparent: true, opacity: 0.6, depthWrite: false }));
        ring.raycast = () => {};
        ring.frustumCulled = false;
        this.group.add(ring);
        //  named over its dot (unless it is already)
        const named = this.anchors.some(a => a.set === set && a.i === i);
        const anchor = named ? null : this.anchor(sat.OBJECT_NAME, colour, set, i);
        if (anchor) {
            this.anchors.push(anchor);
        }
        this.picked = { set, i, ring, anchor };
        this.last = -Infinity;
    }

    //  What the picked one is, in words, now
    pickedWords() {
        if (!this.picked) {
            return '';
        }
        const { set, i } = this.picked;
        const f = satFacts(set.sats[i], this.ms, set.recs[i]);
        const kind = GroupWords[set.kinds[i]] || 'a satellite';
        if (!f) {
            return `${set.sats[i].OBJECT_NAME}, ${kind}: its orbit can't be worked out now.`;
        }
        const more = orbitWords(f);
        return `${f.name}, ${kind}: ${whereWords(f, placesGrid)}${more ? `; ${more}` : ''}.`;
    }

    dispose() {
        this.gone = true;
        this.pick(null);
        for (const a of this.anchors) {
            a.obj.userData.release?.();
        }
        this.anchors = [];
        for (const { points, trails } of this.sets) {
            points.geometry.dispose();
            points.material.dispose();
            if (trails) {
                trails.geometry.dispose();
                trails.material.dispose();
            }
        }
    }
}

//  ---- the stars ----

const StarsUrl = '/web/globe/stars.json';
let starList = null;
function stars() {
    if (!starList) {
        //  read as the sky's picture is, by three.js's loader, from the
        //  hub's own address
        starList = new FileLoader()
            .setResponseType('json')
            .loadAsync(StarsUrl)
            .then(d => (Array.isArray(d?.stars) ? d.stars : []))
            .catch(() => []);
    }
    return starList;
}

//  a star's colour from its B-V index: blue-white to orange-red
function starColour(bv) {
    const t = Math.max(-0.4, Math.min(2, bv));
    const c = new Color();
    return t < 0.4 ? c.setRGB(0.75 + 0.6 * t, 0.85 + 0.35 * t, 1) : c.setRGB(1, 1 - 0.28 * (t - 0.4), 1 - 0.55 * (t - 0.4));
}

const StarVertex = `
attribute float size;
varying vec3 vColour;
void main() {
    vColour = color;
    gl_PointSize = size;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const StarFragment = `
varying vec3 vColour;
void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColour * a, a);
}`;

//  The night sky: each star at its right ascension and declination, as
//  bright and as coloured as it is, on a sphere |radius| round the camera
//  (moved with it, so the stars never shift as one walks)
export class StarSky {
    constructor(radius) {
        this.group = new Group();
        this.group.renderOrder = -1;
        stars().then(list => {
            if (this.gone) {
                return;
            }
            const positions = [];
            const colours = [];
            const sizes = [];
            for (let i = 0; i + 3 < list.length; i += 4) {
                const [ra, dec, mag, bv] = [rad(list[i]), rad(list[i + 1]), list[i + 2], list[i + 3]];
                const p = eciToRoom(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)).multiplyScalar(radius);
                positions.push(p.x, p.y, p.z);
                //  brighter, bigger and fuller: magnitude -1.5 to 6
                const k = Math.max(0, Math.min(1, (6.2 - mag) / 7.7));
                const c = starColour(bv).multiplyScalar(0.35 + 0.65 * k);
                colours.push(c.r, c.g, c.b);
                sizes.push(1.6 + 5.4 * k * k);
            }
            const geometry = new BufferGeometry();
            geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
            geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
            geometry.setAttribute('size', new Float32BufferAttribute(sizes, 1));
            this.points = new Points(
                geometry,
                new ShaderMaterial({ vertexShader: StarVertex, fragmentShader: StarFragment, vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending })
            );
            this.points.frustumCulled = false;
            this.group.add(this.points);
        });
    }

    //  kept round the camera
    follow(camera) {
        camera.getWorldPosition(this.group.position);
    }

    dispose() {
        this.gone = true;
        if (this.points) {
            this.points.geometry.dispose();
            this.points.material.dispose();
        }
    }
}
