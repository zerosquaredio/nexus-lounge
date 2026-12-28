//  Taking hold of a thing with the right button and letting it go, outside
//  build mode (the owner's, 2026-12-28, as Resonite's): what its builder lets
//  be picked up follows the pointer through the air, the mouse wheel taking it
//  farther or nearer (or turning it, with Shift), and falls from where it's let go, or flies on if it was
//  swung. Play, not building:
//  the hub holds it out for one meanwhile (take and drop with |out|). A press
//  that doesn't move is a right-click still.

//  pixels a press moves before it's a drag
const Slip = 6;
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
    }

    //  The right button down at |e|
    down(e) {
        this.dragged = false;
        this.press = this.v.overBoard ? null : { x: e.clientX, y: e.clientY, id: e.pointerId, on: this.v.under(e), menu: false };
    }

    //  The pointer moved; whether it was this one's
    move(e) {
        const p = this.press;
        if (!p) {
            return false;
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
        const t = on && 'built' === on.d.kind ? this.v.map.state().entities.get(on.d.id) : null;
        if (!t) {
            return;
        }
        this.dragged = true;
        const take = said => this.v.map.edit({ op: 'take', thing: on.d.id.replace(/^built:/, ''), out: true }, said);
        if (!t.carry) {
            //  (the hub says why not)
            take(r => this.v.say(String((r && r.said) || '')));
            return;
        }
        p.drag = this.v.builder.hold(on.d.id, on.point);
        if (!p.drag) {
            return;
        }
        p.drag.play = true;
        this.v.drag = p.drag;
        this.v.capture(p.id);
        this.v.canvas.style.cursor = 'grabbing';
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
                done(drag.taken);
            });
        });
    }

    //  Each frame: under the pointer still, as one walks and turns; brought
    //  in front of what's nearer there (a wall, a desk's top), not into it
    along() {
        const drag = this.press && this.press.drag;
        if (drag && this.v.drag === drag && this.last) {
            const now = performance.now();
            if (now - (drag.looked || 0) >= LookMs) {
                drag.looked = now;
                const behind = this.v.under(this.last, drag.id);
                drag.stop = behind && ['built', 'object', 'gate', 'door'].includes(behind.d.kind) ? behind.far : Infinity;
            }
            const want = Math.min(drag.far, drag.stop);
            if (undefined !== drag.turn) {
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
        drag.turn ??= this.v.movers.get(drag.id)?.item.facing || 0;
        drag.shown ??= drag.turn;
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
        const far = drag.near ?? drag.far;
        const at = w => w.to.clone().multiplyScalar(far).add(w.from);
        const v = at(b).sub(at(a)).multiplyScalar((1000 * SwingShare) / (b.t - a.t));
        if (v.y > 0) {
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
        this.stop();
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
        const at = { ...(drag.preview || drag.from), ...this.facing(drag) };
        //  drawn there until the hub has it on its way
        const v = drag.preview && 'pointerup' === e.type ? this.swing(drag) : null;
        const settle = { id: drag.id, preview: at, until: performance.now() + 5000, letGo: true, swing: v, began: performance.now() };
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
