//  Taking hold of a thing with the right button and letting it go, outside
//  build mode (the owner's, 2026-12-28, as Resonite's): what its builder lets
//  be picked up follows the pointer through the air, the mouse wheel taking it
//  farther or nearer, and falls from where it's let go. Play, not building:
//  the hub holds it out for one meanwhile (take and drop with |out|). A press
//  that doesn't move is a right-click still.

//  pixels a press moves before it's a drag
const Slip = 6;
//  how often what's behind a thing held is looked for (ms)
const LookMs = 100;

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
                done(!!(r && r.ok));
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
            drag.near = undefined === drag.near ? want : drag.near + (want - drag.near) * 0.35;
            this.v.builder.carryTo(this.last);
        }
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
        const at = drag.preview || drag.from;
        //  drawn there until the hub has it on its way
        const settle = { id: drag.id, preview: at, until: performance.now() + 5000, letGo: true };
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
            const cm = n => Math.round(n * 100) / 100;
            this.v.map.edit({ op: 'drop', out: true, at: { x: cm(at.x), y: cm(at.y), z: cm(at.z) } }, r => {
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
