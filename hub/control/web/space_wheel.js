//  The wheel in a headset (H56): the page's own (map_voice.js showWheel), its
//  choices in a ring as there, drawn in the place just ahead of the hand whose
//  menu button was pressed. One points at a choice by tilting that hand (or
//  with the other), or pushes its stick that way, and pulls the trigger; it
//  closes at the button again, its middle, or the hand taken away from it, as
//  Resonite's does.

import { CanvasTexture, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Ray, SRGBColorSpace, Vector3 } from '../vendor/three/build/three.module.js';

//  Its picture, in the wheel's own measure (ems, as the page's): how wide and
//  high, how many dots an em, and how large one is in the place (metres)
const Wide = 25;
const High = 18.5;
const Dots = 46;
const Em = 0.017;
//  how far ahead of the hand, and from one's eyes at the least; how far the
//  hand may go from where it opened it (metres)
const Ahead = 0.2;
const EyesLeast = 0.42;
const GoneAt = 0.4;
//  as far from one's eyes as its measure is for: farther, it's made larger, to
//  look as large
const MadeFor = 0.5;
//  how far out one may point past the last ring and still mean it (ems); a
//  stick pushed this far points
const Past = 4;
const Stick = 0.5;
const Edges = { makes: '#5fd38a', moves: '#f0b840', danger: '#ff6b6b' };
export const Font = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const Up = new Vector3(0, 1, 0);

//  Which of |n| choices round a ring lies the way of |x| right, |y| up: the
//  first at the top, the rest with the clock
export function choiceAt(n, x, y) {
    const a = (Math.atan2(x, y) + 2 * Math.PI) % (2 * Math.PI);
    return Math.round((a / (2 * Math.PI)) * n) % n;
}

//  What of |rings| ({ from, to, items }) is at |x|, |y| of the wheel (ems, up):
//  { ring, i }, 'middle', or null off it
export function wheelSpot(rings, x, y) {
    const r = Math.hypot(x, y);
    if (r < rings[0].from) {
        return 'middle';
    }
    if (r > rings[rings.length - 1].to + Past) {
        return null;
    }
    const ring = Math.max(0, rings.findLastIndex(g => r >= g.from));
    return { ring, i: choiceAt(rings[ring].items.length, x, y) };
}

const same = (a, b) => a === b || (!!a && !!b && a.ring === b.ring && a.i === b.i && a.ring !== undefined);

export class HandWheel {
    constructor(v) {
        this.v = v;
        //  the hand it's opened by
        this.by = null;
        this.open = false;
        this.on = null;
        this.spots = new Map();
    }

    //  Whether it's open by |h|
    of(h) {
        return this.open && this.by === h;
    }

    //  |rings| of choices under |name|; |told|: { choose(ring, i), closed() }. A
    //  wheel come of a choice on this one stays where this is
    //  |fill|, a colour in its middle
    show(name, rings, told, eyes, fill = null) {
        this.name = name;
        this.fill = fill;
        this.rings = rings;
        this.told = told;
        if (!this.frame) {
            this.make();
        }
        if (!this.open) {
            this.open = true;
            this.place(eyes);
        }
        this.on = null;
        this.frame.visible = true;
        this.draw();
    }

    make() {
        const c = document.createElement('canvas');
        c.width = Wide * Dots;
        c.height = High * Dots;
        const map = new CanvasTexture(c);
        map.colorSpace = SRGBColorSpace;
        this.canvas = c;
        this.face = new Mesh(new PlaneGeometry(Wide * Em, High * Em), new MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
        this.face.renderOrder = 950;
        this.face.raycast = () => {};
        //  it goes where one's own floor does: along as one glides or turns
        this.frame = new Group();
        this.frame.add(this.face);
        this.v.scene.add(this.frame);
    }

    //  Ahead of its hand, turned to |eyes|
    place(eyes) {
        const { floor } = this.v.vr;
        const at = this.by.ray.origin.clone().addScaledVector(this.by.ray.direction, Ahead);
        const from = at.clone().sub(eyes);
        if (from.length() < EyesLeast) {
            at.copy(eyes).addScaledVector(from.lengthSq() > 1e-6 ? from.normalize() : this.by.ray.direction, EyesLeast);
        }
        this.along(floor, []);
        this.frame.updateWorldMatrix(true, false);
        this.face.position.copy(this.frame.worldToLocal(at.clone()));
        this.face.lookAt(eyes);
        this.face.scale.setScalar(Math.max(1, at.distanceTo(eyes) / MadeFor));
        this.face.updateWorldMatrix(true, false);
        this.opened = this.frame.worldToLocal(this.by.ray.origin.clone());
    }

    //  Each frame: with one's |floor|, and what the |hands| point at on it
    along(floor, hands) {
        if (!this.open) {
            return;
        }
        this.frame.position.copy(floor.at);
        this.frame.quaternion.setFromAxisAngle(Up, floor.turn);
        if (!hands.length) {
            return;
        }
        this.frame.updateWorldMatrix(true, true);
        if (!this.by.source || this.frame.worldToLocal(this.by.ray.origin.clone()).distanceTo(this.opened) > GoneAt) {
            this.close();
            return;
        }
        this.spots.clear();
        const back = new Matrix4().copy(this.face.matrixWorld).invert();
        for (const h of hands) {
            const ray = new Ray().copy(h.ray).applyMatrix4(back);
            const far = -ray.origin.z / ray.direction.z;
            const x = (ray.origin.x + ray.direction.x * far) / Em;
            const y = (ray.origin.y + ray.direction.y * far) / Em;
            const spot = h.source && far > 0 ? wheelSpot(this.rings, x, y) : null;
            if (spot) {
                this.spots.set(h, { spot, far: far * this.face.scale.x });
            }
        }
        //  its own hand's stick, while it's pushed, over where it points
        const s = this.by.stick();
        if (Math.hypot(s.x, s.y) >= Stick) {
            this.spots.set(this.by, { spot: { ring: 0, i: choiceAt(this.rings[0].items.length, s.x, s.y) }, far: this.spots.get(this.by)?.far ?? Ahead });
        }
        const choices = [this.by, ...hands].map(h => ({ h, spot: this.spots.get(h)?.spot })).filter(x => x.spot && 'middle' !== x.spot);
        const on = choices[0]?.spot ?? null;
        if (!same(on, this.on)) {
            this.on = on;
            if (on) {
                choices[0].h.tick();
            }
            this.draw();
        }
    }

    //  How far |h|'s beam goes to it, where it's on it; else null
    far(h) {
        return this.open ? (this.spots.get(h)?.far ?? null) : null;
    }

    //  |h|'s trigger pulled: whether that was the wheel's
    press(h) {
        if (!this.open) {
            return false;
        }
        const spot = this.spots.get(h)?.spot;
        if (!spot) {
            //  off it: its own hand's puts it away, the other's isn't its
            if (h !== this.by) {
                return false;
            }
            this.close();
        } else if ('middle' === spot) {
            this.close();
        } else if (!this.rings[spot.ring].items[spot.i].off) {
            this.told.choose(spot.ring, spot.i);
        }
        return true;
    }

    //  Put away by the page; or here, the page told
    hide() {
        this.open = false;
        this.spots.clear();
        if (this.frame) {
            this.frame.visible = false;
        }
    }

    close() {
        if (this.open) {
            this.hide();
            this.told.closed();
        }
    }

    stop() {
        this.hide();
        if (this.frame) {
            this.frame.removeFromParent();
            this.face.geometry.dispose();
            this.face.material.map.dispose();
            this.face.material.dispose();
            this.frame = null;
        }
        this.by = null;
    }

    //  ── Its picture ───────────────────────────────────────────────────

    draw() {
        const g = this.canvas.getContext('2d');
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, this.canvas.width, this.canvas.height);
        g.setTransform(Dots, 0, 0, Dots, this.canvas.width / 2, this.canvas.height / 2);
        g.lineJoin = 'round';
        this.rings.forEach((ring, r) => ring.items.forEach((x, i) => this.drawChoice(g, ring, x, i, same(this.on, { ring: r, i }))));
        //  the middle: what's pointed at, or whose wheel it is
        const x = this.on && this.rings[this.on.ring].items[this.on.i];
        const wide = 2 * this.rings[0].from - 0.4;
        g.beginPath();
        g.arc(0, 0, wide / 2, 0, 2 * Math.PI);
        g.fillStyle = 'rgba(11, 14, 20, .9)';
        g.fill();
        const fill = x ? x.fill : this.fill;
        if (fill) {
            g.beginPath();
            g.arc(0, -wide * 0.2, wide * 0.16, 0, 2 * Math.PI);
            g.fillStyle = fill;
            g.fill();
            g.lineWidth = 0.1;
            g.strokeStyle = '#e8edf5';
            g.stroke();
        } else if (x) {
            this.icon(g, x.icon, 0, -wide * 0.22, 1.5);
        }
        this.write(g, x ? x.off || x.label : this.name, 0, x || fill ? wide * 0.16 : 0, { size: x ? 0.62 : 0.8, wide: wide * 0.84, rows: x ? 4 : 3, colour: '#e8edf5' });
        this.face.material.map.needsUpdate = true;
    }

    drawChoice(g, ring, x, i, on) {
        const n = ring.items.length;
        const a = (i / n) * 2 * Math.PI - Math.PI / 2;
        const half = Math.PI / Math.max(n, 3);
        const out = ring.to + (on ? 0.35 : 0);
        //  (a gap as wide all along it, as the page's wedge has)
        const turn = r => half - 0.12 / r;
        g.beginPath();
        g.arc(0, 0, out, a - turn(out), a + turn(out));
        g.arc(0, 0, ring.from, a + turn(ring.from), a - turn(ring.from), true);
        g.closePath();
        g.fillStyle = x.fill || (on && !x.off ? 'rgba(44, 54, 72, .96)' : 'rgba(11, 14, 20, .86)');
        g.fill();
        g.lineWidth = on && !x.off ? 0.16 : 0.08;
        g.strokeStyle = x.off ? '#4a5262' : (Edges[x.kind] ?? (on ? '#e8edf5' : '#8a93a5'));
        g.stroke();
        const mid = (ring.from + ring.to) / 2;
        const [cos, sin] = [Math.cos(a), Math.sin(a)];
        g.globalAlpha = x.off ? 0.4 : 1;
        this.icon(g, x.icon, mid * cos, mid * sin, 1.6);
        if (x.words) {
            const side = Math.abs(cos) < 0.2 ? 'center' : cos > 0 ? 'left' : 'right';
            this.write(g, x.words, (ring.to + 0.6) * cos, (ring.to + 0.6) * sin, { size: 0.86, wide: 5.6, rows: 2, colour: '#e8edf5', side, more: x.state, lean: sin, back: true });
        }
        g.globalAlpha = 1;
    }

    icon(g, icon, x, y, size) {
        //  (fonts under a dot or so are drawn badly: sized in dots)
        g.save();
        g.translate(x, y);
        g.scale(1 / Dots, 1 / Dots);
        g.font = `${size * Dots}px ${Font}`;
        g.fillStyle = '#e8edf5';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(icon, 0, 0);
        g.restore();
    }

    //  |text| about |x|, |y|, in rows no wider than |wide| (ems); |more| small
    //  under it, on a dark |back| where there may be anything behind it
    write(g, text, x, y, { size, wide, rows: most, colour, side = 'center', more = '', lean = 0, back = false }) {
        g.save();
        g.translate(x, y);
        g.scale(1 / Dots, 1 / Dots);
        const px = size * Dots;
        const big = `${px}px ${Font}`;
        const small = `${px * 0.8}px ${Font}`;
        const rows = [
            ...wrap(g, big, String(text), wide * Dots, most).map(t => ({ t, font: big, colour, high: px * 1.18 })),
            ...(more ? wrap(g, small, String(more), wide * Dots, 1).map(t => ({ t, font: small, colour: '#aab3c2', high: px })) : []),
        ];
        const high = rows.reduce((n, r) => n + r.high, 0);
        //  (over it at the top, under it at the bottom)
        let top = -high / 2 + (lean * high) / 2;
        g.textAlign = side;
        g.textBaseline = 'middle';
        if (back) {
            const w = Math.max(...rows.map(r => ((g.font = r.font), g.measureText(r.t).width))) + px * 0.6;
            const left = 'center' === side ? -w / 2 : 'left' === side ? -px * 0.3 : px * 0.3 - w;
            g.fillStyle = 'rgba(11, 14, 20, .8)';
            g.beginPath();
            g.roundRect(left, top - px * 0.12, w, high + px * 0.24, px * 0.3);
            g.fill();
        }
        for (const r of rows) {
            g.font = r.font;
            g.fillStyle = r.colour;
            g.fillText(r.t, 0, top + r.high / 2);
            top += r.high;
        }
        g.restore();
    }
}

//  |text| in at most |most| rows, no wider than |wide| dots, the last cut
//  short where there's more
export function wrap(g, font, text, wide, most) {
    g.font = font;
    const rows = [''];
    for (const word of text.split(/\s+/)) {
        const last = rows[rows.length - 1];
        const longer = (last + ' ' + word).trim();
        if (last && g.measureText(longer).width > wide) {
            rows.push(word);
        } else {
            rows[rows.length - 1] = longer;
        }
    }
    const cut = rows.slice(0, most);
    if (rows.length > most) {
        cut[most - 1] += '…';
    }
    return cut.map(r => {
        let t = r;
        while (t.length > 2 && g.measureText(t).width > wide) {
            t = t.slice(0, -2) + '…';
        }
        return t;
    });
}
