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

const DayMs = 86400000;
const J2000 = 2451545.0;
const rad = d => (d * Math.PI) / 180;
//  days since J2000.0, from milliseconds since the epoch
const days = ms => ms / DayMs + 2440587.5 - J2000;

//  ECI to the room's frame
export const eciToRoom = (x, y, z) => new Vector3(x, z, -y);

//  Greenwich mean sidereal time, radians: how far the Earth has turned
//  from the equinox (the T² term, a tenth of a second a century, left out)
export function siderealAngle(ms) {
    const deg = 280.46061837 + 360.98564736629 * days(ms);
    return rad(((deg % 360) + 360) % 360);
}

//  Where the sun is, a unit vector in ECI (the Astronomical Almanac's low
//  precision sums, good to a hundredth of a degree for centuries)
export function sunDirection(ms) {
    const n = days(ms);
    const g = rad(357.528 + 0.9856003 * n);
    const lambda = rad(280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
    const e = rad(23.439 - 0.0000004 * n);
    return { x: Math.cos(lambda), y: Math.cos(e) * Math.sin(lambda), z: Math.sin(e) * Math.sin(lambda) };
}

//  Where on the Earth the sun is overhead: latitude and longitude, degrees
export function subsolar(ms) {
    const s = sunDirection(ms);
    const lon = Math.atan2(s.y, s.x) - siderealAngle(ms);
    return { lat: (Math.asin(s.z) * 180) / Math.PI, lon: ((((lon * 180) / Math.PI + 540) % 360) + 360) % 360 - 180 };
}

//  ---- the globe ----

const Pictures = {
    earth: { day: n => `/web/globe/earth-day-${n}.jpg`, night: n => `/web/globe/earth-night-${n}.jpg` },
};
export const GlobeNames = Object.keys(Pictures);

//  each picture once, whatever number of globes show it
const loader = new TextureLoader();
const loaded = new Map();
function picture(url) {
    let t = loaded.get(url);
    if (!t) {
        t = loader.load(url);
        t.colorSpace = SRGBColorSpace;
        t.anisotropy = 4;
        loaded.set(url, t);
    }
    return t;
}

const GlobeVertex = `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vToEye;
void main() {
    vUv = uv;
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
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vToEye;
void main() {
    vec3 n = normalize(vNormal);
    float lit = dot(n, sun);
    float daylight = smoothstep(-0.1, 0.15, lit);
    vec3 dayColour = texture2D(day, vUv).rgb * (0.06 + 1.1 * max(lit, 0.0));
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
    constructor(name, size, detail, orbits = null, raised = false, groups = null) {
        const p = Pictures[name] || Pictures.earth;
        const n = 'low' === detail || 'debug' === detail ? '2k' : '4k';
        this.sun = new Vector3(1, 0, 0);
        this.material = new ShaderMaterial({
            uniforms: { day: { value: picture(p.day(n)) }, night: { value: picture(p.night(n)) }, sun: { value: this.sun } },
            vertexShader: GlobeVertex,
            fragmentShader: GlobeFragment,
        });
        this.mesh = new Mesh(new SphereGeometry(size / 2, 96, 64), this.material);
        this.group = new Group();
        this.group.add(this.mesh);
        this.parentTurn = new Vector3();
        this.satellites = orbits && (!groups || groups.length) ? new Satellites(size / 2, orbits, raised, groups) : null;
        if (this.satellites) {
            this.group.add(this.satellites.group);
        }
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
        this.mesh.geometry.dispose();
        this.material.dispose();
        this.satellites?.dispose();
    }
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
    //  |camera|), within |within| pixels: { set, i, d } or null
    near(camera, x, y, w, h, within = PickPixels) {
        const v = new Vector3();
        let best = null;
        for (const set of this.sets) {
            const pos = set.points.geometry.attributes.position;
            const m = set.points.matrixWorld;
            for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).applyMatrix4(m).project(camera);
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
        return `${f.name}, ${kind}: ${whereWords(f)}${more ? `; ${more}` : ''}.`;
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
