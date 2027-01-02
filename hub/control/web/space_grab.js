//  Taking hold of a thing with the right button and letting it go, outside
//  build mode (the owner's, 2026-12-28, as Resonite's): what its builder lets
//  be picked up follows the pointer through the air, the mouse wheel taking it
//  farther or nearer (or turning it, with Shift), and falls from where it's let go, or flies on if it was
//  swung. Play, not building:
//  the hub holds it out for one meanwhile (take and drop with |out|). A press
//  that doesn't move is a right-click still. A finger does it too: held on the
//  thing till it lifts a little, then dragged; a second one turns it by a twist
//  and takes it nearer or farther by a pinch. One held and lifted without
//  moving uses the thing, as ever. And a hand in a headset (space_vr.js), by
//  its grip: what it points at or touches.

//  pixels a press moves before it's a drag
const Slip = 6;
//  and a finger resting on a thing, before it's a look round instead
const FingerSlip = 10;
//  how far a thing lifts under a finger, ready to be dragged (metres)
const Raise = 0.08;
//  two fingers: how far they twist (degrees) or spread (times as far apart)
//  before that's meant; and, having twisted, before a spread is
const TwistLeast = 8;
const SpreadLeast = 1.15;
const SpreadThen = 1.4;
const Hints = {
    mouse: 'The mouse wheel takes it nearer or farther; with Shift, it turns it.',
    touch: 'A second finger turns it (twist), or takes it nearer or farther (pinch).',
    build: 'It stays where you let go. With the trigger held too, the stick turns it, or moves it nearer or farther. The other hand’s trigger and stick lean it.',
    hand: 'Turn your hand to turn it. Hold the trigger too, and the stick turns it, or moves it nearer or farther. Swing as you let go to throw it.',
};
//  how often what's behind a thing held is looked for (ms)
const LookMs = 100;
//  how often the others there are told where it's carried, and while it stays
const TellMs = 100;
const StillMs = 1000;
//  a swing: the way it went in the last so many ms; the share of that speed it
//  is thrown at, and of its speed up that takes it away from one too (a
//  pointer can't be pushed forward); slower than |SwingLeast| m/s it falls
const SwingMs = 100;
const SwingShare = 0.4;
const SwingAway = 0.9;
const SwingLeast = 1.8;
const SwingMost = 15;
//  a hand's own swing is the throw: what's held farther off than this goes no
//  faster for it (metres)
const HandSwings = 0.8;
//  degrees a notch of the wheel turns it with Shift; and with Alt too
const TurnStep = 15;
const TurnFine = 1;
//  the wheel's own measure of a notch, at least; a touchpad's many small ones
//  are added up to |Notch|
const NotchLeast = 40;
const Notch = 100;
const cm = n => Math.round(n * 100) / 100;

export class Grab {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
        this.press = null;
        this.last = null;
        this.hinted = {};
    }

    //  The right button down at |e|
    down(e) {
        this.dragged = false;
        this.press = this.v.overBoard ? null : { x: e.clientX, y: e.clientY, id: e.pointerId, on: this.v.under(e), menu: false };
    }

    //  What the press |on| something takes hold of: the thing, or what it's
    //  picked up with (a lamp's desk); null if that's nothing built
    taking(on) {
        const { entities } = this.v.map.state();
        const t = on && 'built' === on.d.kind ? entities.get(on.d.id) : null;
        return (t && !t.carry && t.pickedWith && entities.get(t.pickedWith)) || t || null;
    }

    //  What goes along with what's taken hold of, as it was then (space_rides.js)
    riders() {
        const p = this.press;
        return p && (p.ready || p.drag) ? p.riders : null;
    }

    //  A finger down at |e|: on what may be carried, it takes hold of it if
    //  it stays there a while and then moves
    finger(e) {
        this.rest();
        const v = this.v;
        const aiming = v.map.throwAim() || v.map.useAim();
        const on = v.overBoard || aiming || !v.map.here() ? null : v.under(e);
        const t = this.taking(on);
        if (!t || !t.carry || (t.heldBy && t.heldBy !== v.map.you())) {
            return;
        }
        const p = { x: e.clientX, y: e.clientY, id: e.pointerId, on, thing: t.id, touch: true, ready: false, riders: v.rides.along(t.id) };
        p.timer = setTimeout(() => {
            p.ready = true;
        }, v.map.holdMs || 450);
        this.press = p;
        this.dragged = false;
    }

    //  The grip of |h|, a hand in a headset: what it touches, or points at,
    //  taken hold of
    hand(h) {
        if (this.press) {
            return;
        }
        h.look();
        if (this.v.vr.tools(h)) {
            this.build(h);
            return;
        }
        const on = this.v.vr.touched(h) || this.v.under(h);
        if (!on || !this.v.map.here()) {
            return;
        }
        const p = { hand: h, on };
        this.press = p;
        this.last = h;
        this.begin(p);
        if (p.drag) {
            p.drag.hand = true;
            p.drag.far = on.far;
            p.drag.turned = h.turn;
            p.drag.by = p.drag.shown;
        } else if (this.press === p) {
            this.stop();
        }
    }

    //  The grip of the hand with the dev tool: any thing built, or all those
    //  selected, moved to where it lets go
    build(h) {
        const { v } = this;
        const near = v.map.armed() ? null : v.vr.touched(h, true);
        const drag = near ? v.builder.take(near.d.id, near.point) : v.builder.carry(h);
        if (!drag) {
            return;
        }
        drag.built = drag.hand = true;
        drag.far = h.ray.origin.distanceTo(drag.from.clone().add(drag.grab));
        this.press = { hand: h, drag };
        this.last = h;
        v.drag = drag;
        h.tick();
        if (!this.hinted.build) {
            this.hinted.build = true;
            v.say(Hints.build);
        }
    }

    //  What the dev tool's hand holds, or null
    built() {
        const d = this.press && this.press.drag;
        return d && d.built ? d : null;
    }

    //  What |h| holds, if it does
    heldBy(h) {
        const p = this.press;
        return p && p.hand === h ? p.drag : null;
    }

    //  |h|'s grip let go (or, by |type|, the hand gone)
    release(h, type) {
        if (this.press && this.press.hand === h) {
            this.up({ type });
        }
    }

    //  What a hand holds turned as the hand is, and by its stick (|by|)
    handTurns(drag, h) {
        const more = h.turn - drag.turned;
        drag.turned = h.turn;
        drag.by -= (Math.atan2(Math.sin(more), Math.cos(more)) * 180) / Math.PI;
        drag.turn = drag.shown = drag.by;
    }

    //  A finger that only rested, gone or looking round
    rest() {
        if (this.press) {
            clearTimeout(this.press.timer);
            if (!this.press.drag) {
                this.press = null;
            }
        }
    }

    //  How much |id| is lifted, a finger resting on it: it may be dragged now
    raise(id) {
        const p = this.press;
        return p && p.ready && !p.drag && p.thing === id ? Raise : 0;
    }

    //  A second finger down at |e|: whether it's for what the first one holds
    second(e) {
        const p = this.press;
        if (!p || !p.touch) {
            return false;
        }
        if (!p.drag || this.v.drag !== p.drag) {
            this.rest();
            return false;
        }
        if (!p.two && this.last) {
            const drag = p.drag;
            p.two = { id: e.pointerId, ...this.apart(e), turn: drag.turn ?? this.facingOf(drag), far: Math.min(drag.far, drag.stop ?? Infinity), twisted: 0, spread: 0 };
        }
        return true;
    }

    //  |e| from the first finger: how far, and which way (degrees)
    apart(e) {
        const dx = e.clientX - this.last.clientX;
        const dy = e.clientY - this.last.clientY;
        return { d: Math.hypot(dx, dy) || 1, a: (Math.atan2(dy, dx) * 180) / Math.PI };
    }

    //  The two fingers as they are now: twisted, or spread
    twoMoved() {
        const { two, drag } = this.press;
        if (!two.at) {
            return;
        }
        const now = this.apart(two.at);
        const by = ((((now.a - two.a) % 360) + 540) % 360) - 180;
        if (!two.twisted && Math.abs(by) >= TwistLeast) {
            two.twisted = Math.sign(by) * TwistLeast;
        }
        if (two.twisted) {
            drag.turn = Math.round((two.turn + by - two.twisted) / TurnStep) * TurnStep;
            //  the short way from where it's drawn
            drag.turn += 360 * Math.round((drag.shown - drag.turn) / 360);
        }
        const k = now.d / two.d;
        const least = two.twisted ? SpreadThen : SpreadLeast;
        if (!two.spread && (k >= least || k <= 1 / least)) {
            two.spread = k > 1 ? least : 1 / least;
        }
        if (two.spread) {
            //  spread, it's larger: nearer
            drag.far = Math.max(1, Math.min(60, (two.far * two.spread) / k));
        }
    }

    //  The way what's held faces: in a hand, as it's drawn there (inHand)
    facingOf(drag) {
        const m = this.v.movers.get(drag.id);
        return (this.inHand(m) ? 180 - (m.group.rotation.y * 180) / Math.PI : m?.item.facing) || 0;
    }

    //  Whether mover |m| is in someone's hand, not held out
    inHand(m) {
        return !!(m && m.item.heldBy && !m.item.grabbed);
    }

    //  A finger of a touch moved; whether that was for this
    fingerMove(e, p) {
        if (p.two && e.pointerId === p.two.id) {
            p.two.at = { clientX: e.clientX, clientY: e.clientY };
            this.twoMoved();
            return true;
        }
        if (e.pointerId !== p.id) {
            return !!p.drag;
        }
        const far = Math.hypot(e.clientX - p.x, e.clientY - p.y);
        if (!p.drag) {
            if (!p.ready && far > FingerSlip) {
                this.rest();
                return false;
            }
            if (!p.ready || far <= Slip) {
                return true;
            }
            this.last = { clientX: e.clientX, clientY: e.clientY };
            this.begin(p);
            return true;
        }
        this.last = { clientX: e.clientX, clientY: e.clientY };
        if (p.two) {
            this.twoMoved();
        }
        return true;
    }

    //  The pointer moved; whether it was this one's
    move(e) {
        const p = this.press;
        if (!p) {
            return false;
        }
        if (p.touch) {
            return this.fingerMove(e, p);
        }
        //  let go where the view couldn't hear of it
        if (!(e.buttons & 2)) {
            this.up(e);
            this.dragged = false;
            return false;
        }
        this.last = { clientX: e.clientX, clientY: e.clientY };
        if (!p.drag && !this.dragged && Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > Slip) {
            this.begin(p);
        }
        return true;
    }

    //  The thing pressed on taken hold of, if it may be
    begin(p) {
        const on = p.on;
        const t = this.taking(on);
        if (!t) {
            return;
        }
        p.thing = t.id;
        //  (a menu asked for after it is no right-click: menu)
        this.dragged = !p.touch && !p.hand;
        const take = said => this.v.map.edit({ op: 'take', thing: t.id.replace(/^built:/, ''), out: true }, said);
        if (!t.carry) {
            //  (the hub says why not)
            take(r => this.v.say(String((r && r.said) || '')));
            return;
        }
        p.drag = this.v.builder.hold(t.id, on.point);
        if (!p.drag) {
            return;
        }
        p.drag.play = true;
        p.riders = this.v.rides.along(t.id);
        //  (drawn anew as it's taken: facing as it did)
        p.drag.shown = this.facingOf(p.drag);
        if (this.inHand(this.v.movers.get(t.id))) {
            //  (out of a hand: the hub has the way it faced before it was)
            p.drag.turn = p.drag.shown;
        }
        this.v.drag = p.drag;
        if (!p.hand) {
            this.v.capture(p.id);
            this.v.canvas.style.cursor = 'grabbing';
        }
        const drag = p.drag;
        p.taken = new Promise(done => {
            take(r => {
                if (!r || !r.ok) {
                    //  refused: back where it is, and why
                    if (this.v.drag === drag) {
                        this.v.drag = null;
                    }
                    if (this.press === p) {
                        this.stop();
                    }
                    this.v.say(String((r && r.said) || ''));
                }
                drag.taken = !!(r && r.ok);
                const how = p.hand ? 'hand' : p.touch ? 'touch' : 'mouse';
                if (drag.taken && !this.hinted[how]) {
                    //  the first time: what else one can do with it
                    this.hinted[how] = true;
                    this.v.say(Hints[how]);
                }
                done(drag.taken);
            });
        });
    }

    //  Each frame: under the pointer still, as one walks and turns; brought
    //  in front of what's nearer there (a wall, a desk's top), not into it
    along() {
        const drag = this.press && this.press.drag;
        if (drag && this.v.drag === drag && this.last) {
            if (drag.built) {
                this.v.builder.carryTo(this.last);
                return;
            }
            const now = performance.now();
            if (now - (drag.looked || 0) >= LookMs) {
                drag.looked = now;
                const { riders } = this.press;
                const behind = this.v.under(this.last, d => d.id === drag.id || riders.has(d.id));
                drag.stop = behind && ['built', 'object', 'gate', 'door'].includes(behind.d.kind) ? behind.far : Infinity;
            }
            const want = Math.min(drag.far, drag.stop);
            if (this.press.hand) {
                this.handTurns(drag, this.press.hand);
            } else if (undefined !== drag.turn) {
                drag.shown += (drag.turn - drag.shown) * 0.35;
            }
            drag.near = undefined === drag.near ? want : drag.near + (want - drag.near) * 0.35;
            this.v.builder.carryTo(this.last);
            const ray = this.v.builder.rayAt(this.last);
            drag.way = (drag.way || []).filter(w => now - w.t <= SwingMs);
            drag.way.push({ t: now, from: ray.origin.clone(), to: ray.direction.clone() });
            this.tell(drag, now);
        }
    }

    //  The mouse wheel with Shift: what's held turned, up clockwise, to the
    //  next 15 degrees that way; whether it was
    turnBy(e) {
        const drag = this.press && this.press.drag;
        if (!e.shiftKey || !drag || this.v.drag !== drag) {
            return false;
        }
        //  (with Shift, some browsers say it's sideways)
        const by = (e.deltaY || e.deltaX) * (1 === e.deltaMode ? 33 : 1);
        drag.rolled = Math.abs(by) >= NotchLeast ? Math.sign(by) * Notch : (drag.rolled || 0) + by;
        if (Math.abs(drag.rolled) < Notch) {
            return true;
        }
        const step = e.altKey ? TurnFine : TurnStep;
        const way = -Math.sign(drag.rolled);
        drag.rolled = 0;
        drag.turn ??= this.facingOf(drag);
        drag.turn = way > 0 ? (Math.floor(drag.turn / step + 1e-6) + 1) * step : (Math.ceil(drag.turn / step - 1e-6) - 1) * step;
        return true;
    }

    //  the way it was turned, as the hub is told: nothing if it wasn't
    facing(drag) {
        return undefined === drag.turn ? {} : { facing: ((Math.round(drag.turn) % 360) + 360) % 360 };
    }

    //  Where it's carried, for the others there
    tell(drag, now) {
        const p = drag.preview;
        if (!drag.taken || !p) {
            return;
        }
        const was = drag.told;
        const since = was ? now - was.t : Infinity;
        if (since >= StillMs || (since >= TellMs && (drag.turn !== was.turn || Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z) >= 0.01))) {
            drag.told = { ...p, turn: drag.turn, t: now };
            this.v.map.send('hold', { thing: drag.id, at: { x: cm(p.x), y: cm(p.y), z: cm(p.z) }, ...this.facing(drag) });
        }
    }

    //  How it's moving as it's let go (m/s), by the pointer's way as far off
    //  as it is; null when it's hardly moving
    swing(drag) {
        const now = performance.now();
        const way = (drag.way || []).filter(w => now - w.t <= SwingMs + 50);
        const [a, b] = [way[0], way[way.length - 1]];
        if (way.length < 2 || b.t - a.t < 25) {
            return null;
        }
        const far = drag.hand ? Math.min(HandSwings, drag.near ?? drag.far) : (drag.near ?? drag.far);
        const at = w => w.to.clone().multiplyScalar(far).add(w.from);
        const v = at(b).sub(at(a)).multiplyScalar((1000 * (drag.hand ? 1 : SwingShare)) / (b.t - a.t));
        if (v.y > 0 && !drag.hand) {
            const k = (v.y * SwingAway) / (Math.hypot(b.to.x, b.to.z) || 1);
            v.x += b.to.x * k;
            v.z += b.to.z * k;
        }
        const u = v.length();
        return u < SwingLeast ? null : v.multiplyScalar(Math.min(1, SwingMost / u));
    }

    //  The button let go: what's held, there
    up(e) {
        const p = this.press;
        if (!p) {
            return false;
        }
        const drag = p.drag;
        if (p.touch && e.pointerId !== p.id) {
            //  the second finger lifted: the first holds it still
            if (p.two && e.pointerId === p.two.id) {
                p.two = null;
            }
            return !!drag;
        }
        const raised = p.touch && this.raise(p.thing) ? [p.thing, ...p.riders.keys()].map(id => this.v.movers.get(id)).filter(Boolean) : [];
        this.stop();
        if (p.touch && !drag) {
            //  down again, so what the finger's on is still under it
            for (const m of raised) {
                m.group.position.y -= Raise;
                m.group.updateMatrixWorld(true);
            }
            return false;
        }
        if (!drag) {
            //  (where the menu's asked for as the button goes down)
            if (p.menu && !this.dragged && 'pointerup' === e.type) {
                this.v.click(e, 'configure');
            }
            return true;
        }
        if (this.v.drag !== drag) {
            return true;
        }
        this.v.drag = null;
        if (drag.built) {
            this.v.builder.letGo(drag, 'pointerup' !== e.type);
            return true;
        }
        const at = { ...(drag.preview || drag.from), ...this.facing(drag) };
        //  drawn there until the hub has it on its way
        const v = drag.preview && 'pointerup' === e.type ? this.swing(drag) : null;
        const settle = { id: drag.id, preview: at, until: performance.now() + 5000, letGo: true, swing: v, began: performance.now(), riders: p.riders };
        this.v.settle = settle;
        void p.taken.then(ok => {
            const over = () => {
                if (this.v.settle === settle) {
                    this.v.settle = null;
                }
            };
            if (!ok) {
                over();
                return;
            }
            this.v.map.edit({ op: 'drop', out: true, at: { x: cm(at.x), y: cm(at.y), z: cm(at.z) }, ...this.facing(drag), ...(v ? { swing: { x: cm(v.x), y: cm(v.y), z: cm(v.z) } } : {}) }, r => {
                settle.answered = true;
                if (!r || !r.ok) {
                    over();
                    this.v.say(String((r && r.said) || ''));
                }
            });
        });
        return true;
    }

    //  Its wheel opened instead: held out still, in front of one, to be
    //  thrown, put down or taken hold of again
    keep() {
        const drag = this.press && this.press.drag;
        this.stop();
        if (drag && this.v.drag === drag) {
            this.v.drag = null;
            this.v.map.send('hold', { thing: drag.id, ...this.facing(drag) });
        }
    }

    stop() {
        clearTimeout(this.press?.timer);
        this.press = null;
        this.last = null;
        this.v.canvas.style.cursor = '';
    }

    //  A menu asked for: whether it's no right-click, or not yet (some
    //  systems ask as the button goes down, others as it's let go)
    menu() {
        if (this.press) {
            this.press.menu = true;
            return true;
        }
        const was = this.dragged;
        this.dragged = false;
        return was;
    }
}
