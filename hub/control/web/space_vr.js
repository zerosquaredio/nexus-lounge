//  The place seen in a headset, by WebXR (H56, a trial): one stands in it at
//  its own size, looks round with one's head, and points with either hand.
//  The trigger goes to where one points, or uses what's there; the grip takes
//  hold of a thing and lets it go (space_grab.js), thrown by the hand's own
//  swing; the stick turns one, or what one holds.
//
//  Or one moves smoothly, for those who'd rather: the left stick glides one
//  along with one's figure, the right one turns one, and the edges of one's
//  sight are darkened meanwhile unless one says not (Moves).
//
//  One's figure walks, as the hub has it; one's eyes don't ride along with it
//  (that makes people ill): they're put down where one pointed at once, and
//  the figure comes after. Where it ends up somewhere else (something in the
//  way, a seat, another place), one is put there with it, through a blink.

import {
    BackSide, BoxGeometry, BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial,
    PlaneGeometry, Quaternion, Ray, RingGeometry, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3,
} from '../vendor/three/build/three.module.js';
import { DetailNames } from './space_common.js';
import { InHeadset } from './space_labels.js';
import { outlineOf } from './room_shape.js';

//  how far one may point to be there at once, and to use a thing (metres)
const FarMost = 12;
//  one's figure at rest this near where one looks from is where one is; and
//  how far one steps in one's own room before it steps too
const Near = 0.6;
const Step = 0.4;
//  its rest, and how long the hub may take to set it walking (ms)
const RestMs = 400;
const AnswerMs = 1500;
//  what's pointed at looked for this often, a hand (ms)
const LookMs = 120;
//  a touch of the stick, at least; and how far it turns one, or a held thing a
//  second (degrees), and takes that nearer or farther a second (times)
const StickLeast = 0.6;
const TurnDeg = 30;
const HeldTurnDeg = 120;
const HeldFar = 2.5;
//  how one moves, as the page keeps it, and says it on its button
const Moves = { jumps: 'VR moves: jumps', smooth: 'VR moves: smooth', 'smooth-open': 'VR moves: smooth, edges clear' };
//  moving smoothly: a stick counts from here; how fast it turns one at most
//  (degrees a second); how far one's eyes may be from one's figure as they go
//  along together, and a move this large at once is a blink (metres)
const SmoothLeast = 0.2;
const SmoothTurnDeg = 90;
const Apart = 0.3;
const PutElsewhere = 0.6;
//  the edges of one's sight darkened: from this far off the middle at their
//  darkest, over so many degrees, and how quickly they come and go (a second)
const EdgeDeg = 34;
const EdgeSoftDeg = 14;
const EdgeRate = 8;
//  a hand this near a thing takes hold of it whichever way it points
const Touching = 0.1;
//  a blink, dark at once and light again (ms); words before one, and how long
const BlinkMs = 260;
const SaidMs = 7000;
//  the metres of words' height a pixel is drawn at
const SaidDot = 0.0011;

//  The picture handed to the headset the older way (XRWebGLLayer). three.js
//  takes the newer one, projection layers, wherever a browser has it; Chrome
//  159 on Windows with a Quest 2 by Link then never asks for a frame.
const olderPicture = () => {
    if (typeof XRWebGLBinding !== 'undefined') {
        delete XRWebGLBinding.prototype.createProjectionLayer;
    }
};

const Up = new Vector3(0, 1, 0);
//  how far |q| is turned about the upright (radians, against the clock)
const turnAbout = q => 2 * Math.atan2(q.y, q.w);
const shortest = a => Math.atan2(Math.sin(a), Math.cos(a));
//  (nothing of this file's is pointed at)
const unpicked = o => {
    o.raycast = () => {};
    return o;
};

//  How far a stick is pushed, 0 where it hardly is, to 1
const pushed = n => (Math.abs(n) < SmoothLeast ? 0 : (Math.sign(n) * (Math.min(1, Math.abs(n)) - SmoothLeast)) / (1 - SmoothLeast));

//  The edges of one's sight darkened by |strength| (0 to 1), drawn before
//  each eye alike, whichever way it looks
const edges = () =>
    new ShaderMaterial({
        uniforms: { strength: { value: 0 } },
        vertexShader: 'varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float strength; varying vec3 way;
void main() {
    float off = degrees(acos(clamp(-normalize(way).z, -1.0, 1.0)));
    float from = mix(75.0, ${EdgeDeg.toFixed(1)}, strength);
    gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(from, from + ${EdgeSoftDeg.toFixed(1)}, off));
}`,
        side: BackSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
    });

//  A hand's controller: a pointer as the mouse is one, by its |ray|
class Hand {
    constructor(vr, i) {
        const { renderer, colours } = vr.v;
        this.vr = vr;
        this.ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
        this.turn = 0;
        this.source = null;
        this.on = null;
        this.lookedAt = 0;
        this.aim = renderer.xr.getController(i);
        this.grip = renderer.xr.getControllerGrip(i);
        const colour = colours.accent;
        const line = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
        this.beam = unpicked(new Line(line, new LineBasicMaterial({ color: colour, transparent: true, opacity: 0.6 })));
        this.beam.frustumCulled = false;
        this.aim.add(this.beam);
        this.body = new Group();
        const part = (w, h, d, y, z, color) => {
            const m = unpicked(new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color })));
            m.position.set(0, y, z);
            this.body.add(m);
        };
        part(0.035, 0.03, 0.12, 0, 0.02, 0x20242c);
        part(0.045, 0.012, 0.045, 0.015, -0.05, colour);
        this.grip.add(this.body);
        this.dot = unpicked(new Mesh(new SphereGeometry(0.012, 12, 8), new MeshBasicMaterial({ color: colour })));
        this.heard = {
            connected: e => {
                this.source = e.data;
            },
            disconnected: () => {
                //  (what it held falls from there)
                vr.v.grab.release(this, 'pointercancel');
                this.source = null;
            },
            selectstart: () => vr.use(this),
            squeezestart: () => vr.v.grab.hand(this),
            squeezeend: () => vr.v.grab.release(this, 'pointerup'),
        };
        for (const [type, fn] of Object.entries(this.heard)) {
            this.aim.addEventListener(type, fn);
        }
    }

    //  Where it points now, and how far it's turned about the upright
    look() {
        const m = this.aim.matrixWorld;
        this.ray.origin.setFromMatrixPosition(m);
        this.ray.direction.set(0, 0, -1).transformDirection(m);
        this.turn = turnAbout(new Quaternion().setFromRotationMatrix(m));
    }

    //  The stick, right and forward, each of -1 to 1; none while it's let be
    stick() {
        const axes = this.source?.gamepad?.axes || [];
        return { x: axes[2] || 0, y: -(axes[3] || 0) };
    }

    //  whether the stick is pressed in
    pressed() {
        return !!this.source?.gamepad?.buttons?.[3]?.pressed;
    }

    stop() {
        for (const [type, fn] of Object.entries(this.heard)) {
            this.aim.removeEventListener(type, fn);
        }
        this.aim.remove(this.beam);
        this.grip.remove(this.body);
        for (const o of [this.beam, this.dot, ...this.body.children]) {
            o.removeFromParent();
            o.geometry.dispose();
            o.material.dispose();
        }
        this.aim.removeFromParent();
        this.grip.removeFromParent();
    }
}

export class Headset {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.on = false;
        this.hands = [];
        //  the headset's own floor in the place: where its middle is, and turned
        //  how far about the upright
        this.floor = { at: new Vector3(), turn: 0 };
        this.head = { at: new Vector3(), turn: 0, own: new Vector3(), ownTurn: 0 };
    }

    //  How one moves: 'jumps', 'smooth' or 'smooth-open' (Moves)
    moves() {
        const how = this.v.map.vrMoves ? this.v.map.vrMoves() : 'jumps';
        return how in Moves ? how : 'jumps';
    }

    nextMoves() {
        const all = Object.keys(Moves);
        this.v.map.setVrMoves(all[(all.indexOf(this.moves()) + 1) % all.length]);
        this.showMoves();
        this.help();
    }

    showMoves() {
        this.v.vrMovesButton.textContent = Moves[this.moves()];
    }

    //  What the hands do, said before one's eyes
    help() {
        const stick = 'jumps' === this.moves() ? 'Stick: turn.' : 'Left stick: move (press it in to run). Right stick: turn.';
        this.say('Trigger: go there, or use it. Grip: take hold of it. ' + stick);
    }

    //  |buttons| shown where the browser has a headset to draw to
    offer(buttons) {
        const { xr } = navigator;
        const look = () =>
            xr.isSessionSupported('immersive-vr').then(
                has => buttons.forEach(b => (b.hidden = !has)),
                () => buttons.forEach(b => (b.hidden = true)),
            );
        if (xr && xr.isSessionSupported) {
            look();
            this.v.on(xr, 'devicechange', look);
        }
    }

    toggle() {
        if (this.session) {
            void this.session.end();
            return;
        }
        if (this.asking) {
            return;
        }
        this.asking = true;
        navigator.xr
            .requestSession('immersive-vr', { requiredFeatures: ['local-floor'] })
            .then(session =>
                this.start(session).catch(e => {
                    //  (left open, the headset would wait for a picture)
                    if (!this.on) {
                        this.v.renderer.setAnimationLoop(null);
                    }
                    void session.end().catch(() => {});
                    throw e;
                }),
            )
            .catch(e => {
                console.warn(`3D view: no headset: ${e.message}`);
                this.v.say('The headset could not be used: is it on, and connected?');
            })
            .finally(() => {
                this.asking = false;
            });
    }

    async start(session) {
        const { v } = this;
        if (v.stopped) {
            void session.end();
            return;
        }
        const { xr } = v.renderer;
        this.session = session;
        session.addEventListener(
            'end',
            () => {
                this.session = null;
            },
            { once: true },
        );
        //  (its own menu open: the sticks aren't heard from meanwhile)
        session.addEventListener('visibilitychange', () => 'visible' === session.visibilityState || this.letGo());
        //  finest in the middle of the eye alone, where the headset can
        xr.setFoveation(1);
        xr.enabled = true;
        olderPicture();
        //  (set before the session starts: three.js lets the page's own frames
        //  go as one does, but starts them again if it's set later, and each
        //  frame would be drawn twice)
        v.renderer.setAnimationLoop(t => this.on && v.tick(t));
        await xr.setSession(session);
        if (this.session !== session || v.stopped) {
            xr.enabled = false;
            v.renderer.setAnimationLoop(null);
            void session.end().catch(() => {});
            return;
        }
        this.on = true;
        //  (three.js's own word of it: once it has let the headset go)
        this.over = () => this.ended();
        xr.addEventListener('sessionend', this.over);
        this.space = xr.getReferenceSpace();
        this.placed = null;
        this.was = { detail: v.detail, first: v.firstPerson, fov: v.camera.fov };
        v.firstPerson = true;
        v.people.syncMovers();
        InHeadset.value = 1;
        //  a headset that draws by itself is a phone inside: Medium at most.
        //  By a computer, High where one chose it (or Ultra); its effects and
        //  the mirrors are drawn for one eye, so not here
        const alone = /OculusBrowser|Quest|Pico/i.test(navigator.userAgent);
        if (!['debug', 'low'].includes(v.detail)) {
            const high = !alone && v.detailChosen && 'medium' !== v.detail;
            this.detail(high ? 'high' : alone && !v.detailChosen ? 'low' : 'medium');
        }
        v.effects(false);
        this.hands = [0, 1].map(i => new Hand(this, i));
        for (const h of this.hands) {
            v.scene.add(h.aim, h.grip, h.dot);
        }
        const flat = more => new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, ...more });
        this.dark = unpicked(new Mesh(new SphereGeometry(0.4, 16, 12), flat({ color: 0, side: BackSide, opacity: 0 })));
        this.dark.renderOrder = 1000;
        this.dark.frustumCulled = false;
        this.edge = unpicked(new Mesh(new SphereGeometry(1, 32, 24), edges()));
        this.edge.renderOrder = 890;
        this.edge.frustumCulled = false;
        this.edge.visible = false;
        this.ring = unpicked(new Mesh(new RingGeometry(0.2, 0.26, 40).rotateX(-Math.PI / 2), flat({ color: v.colours.accent, side: DoubleSide, opacity: 0.8, depthTest: true })));
        this.ring.visible = false;
        this.words = unpicked(new Mesh(new PlaneGeometry(1, 1), flat({})));
        this.words.renderOrder = 900;
        this.words.visible = false;
        v.scene.add(this.dark, this.edge, this.ring, this.words);
        cancelAnimationFrame(v.frame);
        v.vrButton.textContent = 'Leave VR';
        this.help();
    }

    //  Out of the headset: the page's view as it was
    ended() {
        const { v } = this;
        this.session = null;
        v.renderer.xr.removeEventListener('sessionend', this.over);
        v.renderer.xr.enabled = false;
        this.letGo();
        this.riding = false;
        this.hands.forEach(h => {
            v.grab.release(h, 'pointercancel');
            h.stop();
        });
        this.on = false;
        InHeadset.value = 0;
        this.hands = [];
        for (const o of [this.dark, this.edge, this.ring, this.words].filter(Boolean)) {
            o.removeFromParent();
            o.geometry.dispose();
            o.material.map?.dispose();
            o.material.dispose();
        }
        v.renderer.setAnimationLoop(null);
        v.vrButton.textContent = 'Enter VR';
        if (v.stopped) {
            return;
        }
        v.firstPerson = this.was.first;
        v.camera.fov = this.was.fov;
        v.camera.zoom = 1;
        //  (sized again, as the page may have changed meanwhile)
        v.w = 0;
        v.size();
        this.detail(this.was.detail);
        v.effects(v.draws().effects);
        v.people.syncMovers();
        v.last = performance.now();
        v.frame = requestAnimationFrame(t => v.tick(t));
    }

    //  Drawn at |detail| meanwhile; not kept as the person's choice
    detail(detail) {
        const { v } = this;
        if (detail === v.detail) {
            return;
        }
        v.detail = detail;
        v.detailButton.textContent = 'Detail: ' + DetailNames[detail];
        v.applyDetail();
    }

    //  |draw| something that isn't what the eyes see (a room's reflections)
    aside(draw) {
        const { xr } = this.v.renderer;
        const was = xr.enabled;
        xr.enabled = false;
        try {
            draw();
        } finally {
            xr.enabled = was;
        }
    }

    //  ── Each frame ────────────────────────────────────────────────────

    //  Before anything's moved: where the head and the hands are
    look(now, dt) {
        const pose = this.v.renderer.xr.getFrame()?.getViewerPose(this.space);
        if (pose) {
            const { position: p, orientation: o } = pose.transform;
            this.head.own.set(p.x, p.y, p.z);
            this.head.ownTurn = turnAbout(o);
        }
        this.headAt();
        this.push = null;
        this.turning = 0;
        for (const h of this.hands) {
            h.look();
            this.steer(h, dt);
        }
        //  one's figure faces as one looks (the hub's word lags behind)
        this.v.yawTarget = null;
        this.v.turnedAt = now;
        //  (not while it walks: it faces its way, and a word of facing would end
        //  its walk through a door)
        const walks = this.gliding || now - (this.movedAt ?? -Infinity) < RestMs || now - (this.askedAt ?? -Infinity) < AnswerMs;
        this.v.setYaw(-this.head.turn, walks);
        this.glide(now);
    }

    //  Along by the left stick: one's figure walks as by any stick, forward
    //  being where one looks, and one's eyes go with it (follow)
    glide(now) {
        const p = this.push;
        //  (not till one's figure has come to where one jumped)
        const near = this.seen && Math.hypot(this.seen.x - this.head.at.x, this.seen.z - this.head.at.z) < Near;
        if (!p || !(this.gliding || near) || !this.v.map.here()) {
            this.letGo();
            return;
        }
        this.gliding = this.riding = true;
        this.glidedAt = now;
        this.wanted = null;
        //  which way that is, in the place
        const [sin, cos] = [Math.sin(this.head.turn), Math.cos(this.head.turn)];
        this.along = { x: p.x * cos - p.y * sin, z: -p.x * sin - p.y * cos };
        this.v.map.steerBy({ x: p.x, z: -p.y, run: p.run });
    }

    letGo() {
        if (this.gliding) {
            this.gliding = false;
            this.v.map.steerBy(null);
        }
    }

    //  One's eyes along with one's figure, come |x|, |z| on: as far from it as
    //  they were, but not far; until it rests. Drawn back a little, as the
    //  hub's word of where it stopped comes, one's eyes stay (seen to slip
    //  backwards, one feels ill)
    ride(me, x, z, now) {
        if (Math.hypot(x, z) > PutElsewhere) {
            this.blinked = now;
        } else if (x * this.along.x + z * this.along.z < 0) {
            x = z = 0;
        }
        const at = { x: this.head.at.x + x, z: this.head.at.z + z };
        const off = Math.hypot(at.x - me.x, at.z - me.z);
        const k = off > Apart ? Apart / off : 1;
        this.stand(me.x + (at.x - me.x) * k, me.z + (at.z - me.z) * k, this.floor.at.y);
        this.went = false;
        this.riding = this.gliding || now - this.glidedAt < RestMs || now - this.movedAt < RestMs;
    }

    headAt() {
        this.head.at.copy(this.head.own).applyAxisAngle(Up, this.floor.turn).add(this.floor.at);
        this.head.turn = this.floor.turn + this.head.ownTurn;
    }

    //  A hand's stick: what it holds nearer, farther or turned; else oneself
    //  turned, a step at a time; or, moving smoothly, the left one moves one
    //  and the right one turns one as long as it's pushed
    steer(h, dt) {
        const s = h.stick();
        const held = this.v.grab.heldBy(h);
        if (held) {
            if (Math.abs(s.y) >= StickLeast) {
                held.far = Math.max(0.05, Math.min(FarMost, Math.max(held.far, s.y > 0 ? 0.3 : 0) * HeldFar ** (s.y * dt)));
            }
            if (Math.abs(s.x) >= StickLeast) {
                held.by = (held.by || 0) + s.x * HeldTurnDeg * dt;
            }
            h.turned = true;
            return;
        }
        if ('jumps' !== this.moves()) {
            const left = 'left' === h.source?.handedness;
            const x = pushed(s.x);
            const y = left ? pushed(s.y) : 0;
            if (!x && !y) {
                h.turned = false;
                h.runs = false;
            } else if (!h.turned && left) {
                //  (pressed once, one runs till it's let go)
                h.runs = h.runs || h.pressed();
                this.push = { x, y, run: h.runs };
            } else if (!h.turned) {
                this.turning = Math.abs(x);
                this.turnTo(this.head.turn - (x * SmoothTurnDeg * dt * Math.PI) / 180);
            }
            return;
        }
        if (Math.abs(s.x) < StickLeast) {
            h.turned = false;
        } else if (!h.turned) {
            h.turned = true;
            this.turnTo(this.head.turn - (Math.sign(s.x) * TurnDeg * Math.PI) / 180);
        }
    }

    //  The head turned to look |turn| in the place, where it is
    turnTo(turn) {
        const at = this.head.at.clone();
        this.floor.turn = shortest(turn - this.head.ownTurn);
        this.stand(at.x, at.z, this.floor.at.y);
    }

    //  The head over |x|, |z|, the floor at |y|
    stand(x, z, y) {
        const own = this.head.own.clone().applyAxisAngle(Up, this.floor.turn);
        this.floor.at.set(x - own.x, y, z - own.z);
        this.headAt();
    }

    //  One's figure at |me| in |zone|: whether one is where it is, or it's to
    //  come, or one goes to it; then all that's drawn for one's eyes and hands
    follow(zone, me, dt) {
        const now = performance.now();
        const { v } = this;
        if (me && zone && zone.layout) {
            const mine = v.map.standing();
            const fly = 'weightless' === v.map.physicsOf(zone).mode;
            //  (sat, the floor is the seat's: one's own body is as high as it is)
            const on = mine && mine.seat && v.map.state()?.entities?.get('built:' + mine.seat.thing);
            const y = on ? on.at?.y || 0 : (me.y || 0) + (fly ? 0 : v.grounds.heightAt(me.x, me.z));
            const seat = mine && mine.seat ? mine.seat.thing + '#' + mine.seat.index : null;
            const stays = this.placed === zone.id && seat === this.seat;
            if (!stays) {
                //  come into another place, sat down or got up: there, facing
                //  as one's figure does
                const came = this.placed !== zone.id;
                this.placed = zone.id;
                this.seat = seat;
                if (came || seat) {
                    const f = seat ? mine.seat.facing : mine && mine.facing;
                    if ('number' === typeof f) {
                        this.floor.turn = shortest((-f * Math.PI) / 180 - this.head.ownTurn);
                    }
                    this.land(me, y);
                }
            }
            if (!this.seen || Math.hypot(me.x - this.seen.x, me.z - this.seen.z) > 0.005) {
                this.movedAt = now;
                this.went = true;
            }
            if (this.riding && stays && this.seen) {
                this.ride(me, me.x - this.seen.x, me.z - this.seen.z, now);
            }
            this.seen = { x: me.x, z: me.z };
            const off = Math.hypot(me.x - this.head.at.x, me.z - this.head.at.z);
            if (off < Near) {
                this.floor.at.y += (y - this.floor.at.y) * (1 - Math.exp(-dt * 10));
            }
            if (!this.riding && now - this.movedAt > RestMs && now - (this.askedAt || 0) > (this.went ? RestMs : AnswerMs)) {
                const to = this.wanted;
                const there = to && Math.hypot(me.x - to.x, me.z - to.z) < Near;
                if ((this.went || (to && !to.own)) && !there && off > Near && !seat) {
                    //  elsewhere than one meant: with it
                    this.land(me, y);
                } else if (off > Step && !seat && v.map.here() && !(to && to.own && Math.hypot(this.head.at.x - to.x, this.head.at.z - to.z) < Step)) {
                    //  one stepped in one's own room: it steps too
                    this.walk(this.head.at, true);
                }
                if (there) {
                    this.wanted = null;
                }
                this.went = false;
            }
        }
        this.setSpace();
        for (const h of this.hands) {
            this.point(h, now, zone);
        }
        this.ringAt();
        this.dark.position.copy(this.head.at);
        this.dark.material.opacity = Math.max(0, 1 - (now - (this.blinked ?? -Infinity)) / BlinkMs);
        this.dark.visible = this.dark.material.opacity > 0;
        this.showEdges(dt);
        this.showWords(now, dt);
    }

    //  The edges of one's sight, dark while one is moved smoothly
    showEdges(dt) {
        const { strength } = this.edge.material.uniforms;
        const p = this.gliding && this.push ? Math.min(1, Math.hypot(this.push.x, this.push.y)) : 0;
        const most = 'smooth' === this.moves() ? Math.max(p, this.turning || 0) : 0;
        strength.value += (most - strength.value) * (1 - Math.exp(-dt * EdgeRate));
        this.edge.visible = strength.value > 0.02;
    }

    //  With one's figure, through a blink
    land(me, y) {
        this.wanted = null;
        this.stand(me.x, me.z, y);
        this.blinked = performance.now();
    }

    //  One's figure asked to |to|; |own|: as one walked there oneself
    walk(to, own = false) {
        this.wanted = { x: to.x, z: to.z, own };
        this.askedAt = performance.now();
        this.went = false;
        this.v.map.send('walk', { x: Math.round(to.x * 100) / 100, z: Math.round(to.z * 100) / 100 });
    }

    //  The headset's poses in the place's own measure, so that what's drawn,
    //  the hands and the labels need no frame of their own
    setSpace() {
        const { at, turn } = this.floor;
        const key = [at.x, at.y, at.z, turn].map(n => n.toFixed(4)).join();
        if (key === this.spaceKey && this.spaceOf === this.space) {
            return;
        }
        this.spaceKey = key;
        this.spaceOf = this.space;
        //  (the place's middle, as the headset's floor has it)
        const p = at.clone().negate().applyAxisAngle(Up, -turn);
        const q = new Quaternion().setFromAxisAngle(Up, -turn);
        this.v.renderer.xr.setReferenceSpace(this.space.getOffsetReferenceSpace(new XRRigidTransform({ x: p.x, y: p.y, z: p.z }, { x: q.x, y: q.y, z: q.z, w: q.w })));
    }

    //  ── The hands ─────────────────────────────────────────────────────

    //  What |h| points at, past a way through one stands in
    under(h) {
        return this.v.under(h, (d, o) => ['door', 'gate', 'portal'].includes(d.kind) && this.v.past(h, o));
    }

    //  Whether |ray| points out of the place through the way |o|, not back in
    outward(ray, o) {
        const out = this.v.boxOf(o).getCenter(new Vector3());
        return ray.direction.x * out.x + ray.direction.z * out.z > 0;
    }

    //  Whether |on| is floor one may stand on, and where: the place's own, or
    //  a thing's (a slab, a step)
    standAt(on, zone) {
        const { v } = this;
        if (!on || !zone || !zone.layout || on.far > FarMost || !v.map.here()) {
            return null;
        }
        if ('floor' !== on.d.kind && !(['built', 'gate'].includes(on.d.kind) && v.grounds.clicked(on.hit))) {
            return null;
        }
        const p = outlineOf(zone.layout.size).inside({ x: on.point.x, z: on.point.z }, 0.3);
        return { x: p.x, y: on.point.y, z: p.z };
    }

    //  |h|'s beam as far as what it's on, and what may be done there
    point(h, now, zone) {
        const held = this.v.grab.heldBy(h);
        if (now - h.lookedAt >= LookMs) {
            h.lookedAt = now;
            h.on = h.source && !held ? this.under(h) : null;
            h.stand = this.standAt(h.on, zone);
            const named = this.hands.map(x => x.on).find(on => on && 'built' === on.d.kind);
            this.v.hovered = named ? named.d.id : null;
        }
        const far = h.on ? Math.min(h.on.far, FarMost) : held ? 0 : FarMost;
        h.beam.visible = !!h.source && !held;
        h.beam.scale.z = far || 1;
        h.dot.visible = h.beam.visible && !!h.on && h.on.far <= FarMost && !h.stand;
        if (h.dot.visible) {
            h.dot.position.copy(h.on.point);
        }
    }

    ringAt() {
        const spot = this.hands.map(h => h.stand).find(Boolean);
        this.ring.visible = !!spot;
        if (spot) {
            this.ring.position.set(spot.x, spot.y + 0.02, spot.z);
        }
    }

    //  The trigger: there, or what's there used
    use(h) {
        const { v } = this;
        h.look();
        const on = this.under(h);
        const spot = this.standAt(on, v.map.zone());
        //  (not while one goes by the stick: its last word would end the walk)
        if (spot && this.riding) {
            return;
        }
        if (spot) {
            this.stand(spot.x, spot.z, spot.y);
            this.blinked = performance.now();
            this.walk(spot);
            return;
        }
        if (!on) {
            return;
        }
        const t = v.map.state()?.entities?.get(on.d.id);
        const uses = 'built' === on.d.kind && t && (t.takes || ((t.seats || []).length && !t.carry && !t.heldBy));
        if ('board' === on.d.kind || 'portal' === on.d.kind) {
            this.say("Boards open on the page, not in the headset yet: you'd walk up to it.");
        } else if (('built' === on.d.kind || 'object' === on.d.kind) && !uses) {
            //  (its panel is the page's: what it says, here)
            this.say(t ? v.map.describe(t) : '');
            return;
        }
        //  (where it takes one, if it does, is where one means to be)
        this.wanted = null;
        this.askedAt = performance.now();
        v.click(h, uses ? 'use' : 'go');
    }

    //  What |h| touches that may be picked up, as if it pointed at it
    touched(h) {
        const at = new Vector3().setFromMatrixPosition(h.grip.matrixWorld);
        let best = null;
        for (const [id, m] of this.v.movers) {
            if ('built' !== m.group.userData.kind || !m.item.carry || m.group.position.distanceTo(at) > 3) {
                continue;
            }
            const far = this.v.boxOf(m.group).distanceToPoint(at);
            if (far <= Touching && (!best || far < best.near)) {
                best = { d: m.group.userData.id ? m.group.userData : { kind: 'built', id }, point: h.ray.origin.clone(), far: 0.001, near: far };
            }
        }
        return best;
    }

    //  ── Words ─────────────────────────────────────────────────────────

    //  |text| before one's eyes for a while (the page's own can't be seen)
    say(text) {
        if (!this.on) {
            return;
        }
        this.saidAt = text ? performance.now() : -Infinity;
        if (!text) {
            return;
        }
        const c = document.createElement('canvas');
        const g = c.getContext('2d');
        const font = '36px system-ui, -apple-system, "Segoe UI", sans-serif';
        g.font = font;
        const rows = [''];
        for (const word of String(text).split(/\s+/).slice(0, 80)) {
            const longer = (rows[rows.length - 1] + ' ' + word).trim();
            if (g.measureText(longer).width > 820 && rows[rows.length - 1]) {
                rows.push(word);
            } else {
                rows[rows.length - 1] = longer;
            }
        }
        c.width = Math.min(1000, Math.ceil(Math.max(...rows.map(r => g.measureText(r).width))) + 48);
        c.height = rows.length * 46 + 36;
        g.font = font;
        g.fillStyle = 'rgba(11, 14, 20, .88)';
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#e8edf5';
        g.textBaseline = 'middle';
        rows.forEach((r, i) => g.fillText(r, 24, 18 + 46 * (i + 0.5)));
        const { material } = this.words;
        material.map?.dispose();
        material.map = new CanvasTexture(c);
        material.map.colorSpace = SRGBColorSpace;
        material.needsUpdate = true;
        this.words.scale.set(c.width * SaidDot, c.height * SaidDot, 1);
        this.wordsTurn = this.head.turn;
    }

    //  Ahead and a little low, coming round after the head
    showWords(now, dt) {
        this.words.visible = now - (this.saidAt ?? -Infinity) < SaidMs;
        if (this.words.visible) {
            this.wordsTurn += shortest(this.head.turn - this.wordsTurn) * (1 - Math.exp(-dt * 4));
            const t = this.wordsTurn;
            this.words.position.copy(this.head.at).add(new Vector3(-Math.sin(t) * 1.5, -0.35, -Math.cos(t) * 1.5));
            this.words.rotation.set(0, t, 0);
        }
    }

    stop() {
        if (this.session) {
            void this.session.end();
        }
    }
}
