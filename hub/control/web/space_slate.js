//  The page's panels in a headset (H56), standing in the place: rows of large
//  buttons, the choice in force filled in, as Resonite's own small panels are.
//  One is Inspect's (web/pages/map_inspect.js says what's on it), beside its
//  thing; the other the keyboard (web/pages/map_typing.js), before one, what's
//  typed above its keys. Either hand points at it and pulls the
//  trigger; the grip takes hold of it to put it elsewhere. Seen by the viewer
//  alone, and over what's in front of it, as the page's standing panels are.

import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Line, LineBasicMaterial, Matrix4, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, Ray, SRGBColorSpace, Vector3 } from '../vendor/three/build/three.module.js';
import { Font, wrap } from './space_wheel.js';

//  In the panel's own measure (ems): how wide it is, unless it says, its edge,
//  its rows and their names' column; how many dots an em is drawn with, and how
//  large one is in the place (metres)
const Wide = 32;
const Edge = 0.7;
const Top = 2.6;
const RowHigh = 2.4;
const Gap = 0.24;
const Names = 5.2;
const Dots = 36;
const Em = 0.019;
const Lines = 1.2;
//  what's typed: its letters, and its lines
const Typed = 1.05;
const TypedHigh = 1.4;
//  where it's put: this far from one's eyes, a little lower than they are, and
//  so far round from its thing, at least and at most (metres, radians)
const Away = 0.9;
const Lower = 0.15;
const RoundLeast = 0.42;
const RoundMost = 0.52;
//  the keyboard: this far off, and this far below one's eyes
const KeysAway = 0.55;
const KeysLower = 0.42;
//  carried, no nearer and no farther than this
const Nearest = 0.3;
const Farthest = 4;
//  seen from farther round than this it turns to face one, to within that
const TurnsAt = (25 * Math.PI) / 180;
const Turned = (3 * Math.PI) / 180;
//  a button held goes on after this, this often (seconds)
const HoldS = 0.5;
const AgainS = 0.15;

const Up = new Vector3(0, 1, 0);

//  Where all of |rows| ({ cells: [{ wide }] }) goes, |said| lines being under
//  the title, or |typed| ones: { high, cells: [{ r, c, x, y, w, h }] }, from its
//  top left (ems, down); the cross that closes it is row -1
export function slateLayout(rows, said, { wide = Wide, names = Names, typed = 0 } = {}) {
    const cells = [{ r: -1, c: 0, x: wide - Edge - 2.2, y: Edge, w: 2.2, h: 2.2 }];
    let y = Edge + Top + said * Lines + (said ? 0.5 : 0) + (typed ? typed * TypedHigh + 0.8 : 0);
    rows.forEach((row, r) => {
        const all = row.cells.reduce((n, x) => n + (x.wide || 1), 0);
        //  (each with its gap: so what's as wide in all lines up, however many)
        const one = (wide - 2 * Edge - names + Gap) / all;
        let x = Edge + names;
        row.cells.forEach((cell, c) => {
            const w = one * (cell.wide || 1) - Gap;
            cells.push({ r, c, x, y, w, h: RowHigh });
            x += w + Gap;
        });
        y += RowHigh + Gap;
    });
    return { high: y - Gap + Edge, cells };
}

//  Which of |cells| is at |x|, |y|; the gaps belong to the nearer
export function slateCell(cells, x, y) {
    const g = Gap / 2;
    return cells.find(b => x >= b.x - g && x < b.x + b.w + g && y >= b.y - g && y < b.y + b.h + g) || null;
}

//  |text| in lines no wider than |wide|, as |measure| says: [from, to] of each,
//  broken after a space where there's one, at a new line always
export function typedLines(measure, text, wide) {
    const lines = [];
    let from = 0;
    let space = 0;
    for (let i = 0; i < text.length; i++) {
        if ('\n' === text[i]) {
            lines.push([from, i]);
            from = space = i + 1;
            continue;
        }
        if (' ' !== text[i] && i > from && measure(text.slice(from, i + 1)) > wide) {
            const at = space > from ? space : i;
            lines.push([from, at]);
            from = at;
        }
        if (' ' === text[i]) {
            space = i + 1;
        }
    }
    lines.push([from, text.length]);
    return lines;
}

//  Where |way| (up, down, home, end) leads from |at| in |text|, broken into
//  |lines|: { at, x }, |x| being how far along its line one was going up or down
export function lineMove(measure, text, lines, at, way, x = null) {
    const on = lines.findLastIndex(([from]) => from <= at);
    //  (a line broken at a space ends before it: after it is the next one)
    const end = i => (i < lines.length - 1 && lines[i + 1][0] === lines[i][1] ? lines[i][1] - (' ' === text[lines[i][1] - 1] ? 1 : 0) : lines[i][1]);
    if ('home' === way || 'end' === way) {
        return { at: 'home' === way ? lines[on][0] : Math.max(at, end(on)), x: null };
    }
    const to = on + ('up' === way ? -1 : 1);
    const along = x ?? measure(text.slice(lines[on][0], at));
    if (to < 0 || to >= lines.length) {
        return { at: to < 0 ? 0 : text.length, x: along };
    }
    let best = lines[to][0];
    let next = best;
    for (const letter of text.slice(lines[to][0], end(to))) {
        next += letter.length;
        if (Math.abs(measure(text.slice(lines[to][0], next)) - along) < Math.abs(measure(text.slice(lines[to][0], best)) - along)) {
            best = next;
        }
    }
    return { at: best, x: along };
}

export class HandSlate {
    //  |keys|: the keyboard, not Inspect's; |over|, the panels in front of it
    constructor(v, { keys = false, over = [] } = {}) {
        this.v = v;
        this.keys = keys;
        this.over = over;
        this.open = false;
        this.spots = new Map();
        this.held = null;
        //  by hand: the button it holds down, and the one it's on
        this.down = new Map();
        this.on = new Map();
    }

    //  |what|: { id, title, said, rows: [{ name, cells: [{ words, small, icon,
    //  fill, wide, on, off, does, again, up }] }] }, and for the keyboard
    //  { wide, names, em, typed: { value, at, lines } }; |told|: { press(r, c), release(r, c)
    //  (one with |up| let go, wherever the hand points by then), closed() }.
    //  Put beside its thing if it's not open yet, or |anew|
    show(what, told, anew) {
        this.what = what;
        this.told = told;
        if (!this.face) {
            this.make();
        }
        this.draw();
        if (!this.open || anew) {
            this.open = true;
            this.held = null;
            this.place();
        }
        this.face.visible = true;
    }

    make() {
        const flat = more => new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, ...more });
        const plain = (o, order) => {
            o.raycast = () => {};
            o.renderOrder = order;
            o.frustumCulled = false;
            return o;
        };
        this.canvas = document.createElement('canvas');
        const order = this.keys ? 943 : 940;
        this.face = plain(new Mesh(new PlaneGeometry(1, 1), flat({})), order);
        //  what each hand points at, lit: so its picture is only drawn as it
        //  changes
        this.lit = [0, 1].map(() => plain(new Mesh(new PlaneGeometry(1, 1), flat({ color: '#ffffff', opacity: 0.16 })), order + 1));
        this.face.add(...this.lit);
        const line = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(6, 3));
        this.line = plain(new Line(line, new LineBasicMaterial({ color: this.v.colours.build, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false })), 939);
        this.v.scene.add(this.face, this.line);
    }

    //  The middle of its thing, or null
    thingAt() {
        const m = this.what.id && this.v.movers.get(this.what.id);
        return m ? this.v.boxOf(m.group).getCenter(new Vector3()) : null;
    }

    //  Beside its thing as one sees it, near enough to read, on the side away
    //  from the hand with the tool
    place() {
        const { vr } = this.v;
        const eyes = vr.head.at;
        if (this.keys) {
            this.before(eyes, vr.head.turn);
            return;
        }
        const thing = this.thingAt();
        const way = thing ? thing.clone().sub(eyes).setY(0) : new Vector3();
        if (way.length() < 0.3) {
            way.set(-Math.sin(vr.head.turn), 0, -Math.cos(vr.head.turn));
        }
        const reach = thing ? this.v.boxOf(this.v.movers.get(this.what.id).group).getSize(new Vector3()).setY(0).length() / 2 : 0;
        const round = Math.min(RoundMost, RoundLeast + Math.atan2(reach, way.length()) / 2);
        const left = 'left' === vr.toolHand?.source?.handedness ? -1 : 1;
        way.normalize().applyAxisAngle(Up, left * round);
        const at = eyes.clone().addScaledVector(way, Away);
        const half = (this.high * Em) / 2;
        at.y = Math.max(vr.floor.at.y + half + 0.05, eyes.y - Lower);
        this.face.position.copy(at);
        this.face.lookAt(eyes);
        this.face.updateWorldMatrix(true, true);
    }

    //  Before one, where one looks, low enough to see past
    before(eyes, turn) {
        const at = new Vector3(-Math.sin(turn) * KeysAway, -KeysLower, -Math.cos(turn) * KeysAway).add(eyes);
        this.face.position.copy(at);
        this.face.lookAt(eyes);
        this.face.updateWorldMatrix(true, true);
    }

    //  Where |ray| meets it: how far along it, and where on it (metres from its
    //  middle, up); null where it doesn't, or from behind
    meets(ray) {
        const back = new Matrix4().compose(this.face.position, this.face.quaternion, new Vector3(1, 1, 1)).invert();
        const r = new Ray().copy(ray).applyMatrix4(back);
        const far = -r.origin.z / r.direction.z;
        const x = r.origin.x + r.direction.x * far;
        const y = r.origin.y + r.direction.y * far;
        return r.origin.z > 0 && far > 0 && Math.abs(x) <= (this.wide * this.em) / 2 && Math.abs(y) <= (this.high * this.em) / 2 ? { far, x, y } : null;
    }

    //  Each frame: carried, turned to one, and what the |hands| point at on it
    along(hands, dt) {
        if (!this.open) {
            return;
        }
        this.carried();
        this.turns(dt);
        this.spots.clear();
        for (const h of hands) {
            this.spot(h);
        }
        this.lights(hands);
        this.goesOn(dt);
        this.leads();
    }

    //  What |h| points at on it, kept in |spots|
    spot(h) {
        this.spots.delete(h);
        if (!h.source || this.v.grab.heldBy(h) || null !== this.v.vr.wheel.far(h) || this.over.some(p => null !== p.far(h))) {
            return null;
        }
        const met = this.meets(h.ray);
        if (!met) {
            return null;
        }
        const spot = { far: met.far, cell: slateCell(this.cells, met.x / this.em + this.wide / 2, this.high / 2 - met.y / this.em) };
        this.spots.set(h, spot);
        return spot;
    }

    carried() {
        const g = this.held;
        if (!g) {
            return;
        }
        if (!g.h.source) {
            this.held = null;
            return;
        }
        const { ray } = g.h;
        const at = ray.origin.clone().addScaledVector(ray.direction, g.far);
        //  facing one, with the spot it was taken by still under the beam
        this.face.position.copy(at);
        this.face.lookAt(this.v.vr.head.at);
        this.face.position.sub(new Vector3(g.x, g.y, 0).applyQuaternion(this.face.quaternion));
        this.face.updateWorldMatrix(true, true);
    }

    turns(dt) {
        if (this.held) {
            return;
        }
        const to = new Object3D();
        to.position.copy(this.face.position);
        to.lookAt(this.v.vr.head.at);
        const off = this.face.quaternion.angleTo(to.quaternion);
        if (off > TurnsAt) {
            this.turning = true;
        }
        if (this.turning) {
            this.face.quaternion.slerp(new Quaternion().copy(to.quaternion), 1 - Math.exp(-dt * 8));
            this.turning = off > Turned;
            this.face.updateWorldMatrix(true, true);
        }
    }

    //  What may be pressed at |spot|, or null
    button(spot) {
        const b = spot?.cell;
        const x = b && (b.r < 0 ? { does: true } : this.what.rows[b.r].cells[b.c]);
        return x && x.does && !x.off ? { b, x } : null;
    }

    lights(hands) {
        this.lit.forEach((lit, i) => {
            const hand = hands[i];
            const on = hand && !this.held ? this.button(this.spots.get(hand)) : null;
            lit.visible = !!on;
            const key = on && on.b.r + ',' + on.b.c;
            //  (on the keyboard only what's pressed is felt: one passes many)
            if (key && key !== this.on.get(hand) && !this.keys) {
                hand.tick();
            }
            this.on.set(hand, key);
            if (on) {
                const { x, y, w, h } = on.b;
                //  (its face is one across, whatever its size)
                lit.position.set((x + w / 2) / this.wide - 0.5, 0.5 - (y + h / 2) / this.high, 0);
                lit.scale.set(w / this.wide, h / this.high, 1);
            }
        });
    }

    //  A button held down: pressed again and again, where it may be
    goesOn(dt) {
        for (const [h, d] of this.down) {
            if (d.up) {
                if (!h.trigger()) {
                    this.lift(h);
                }
                continue;
            }
            const now = this.button(this.spots.get(h));
            if (!h.trigger() || !now || !now.x.again || now.b.r !== d.r || now.b.c !== d.c) {
                this.down.delete(h);
                continue;
            }
            d.left -= dt;
            if (d.left <= 0) {
                d.left = AgainS;
                this.told.press(d.r, d.c);
            }
        }
    }

    //  What |h| holds down, let go
    lift(h) {
        const d = this.down.get(h);
        this.down.delete(h);
        if (d?.up) {
            this.told.release(d.r, d.c);
        }
    }

    //  Where |way| leads in what's typed
    lineAt(way) {
        const { value, at } = this.what.typed;
        const { lines, measure } = this.broken;
        const was = this.went;
        const x = was && was.at === at && was.value === value ? was.x : null;
        this.went = { value, ...lineMove(measure, value, lines, at, way, x) };
        return this.went.at;
    }

    //  The line to its thing, so it's plain whose it is
    leads() {
        const at = this.thingAt();
        this.line.visible = !!at;
        if (!at) {
            return;
        }
        const side = this.face.worldToLocal(at.clone()).x < 0 ? -0.5 : 0.5;
        const from = new Vector3(side, 0.5 - (Edge + Top / 2) / this.high, 0).applyMatrix4(this.face.matrixWorld);
        const p = this.line.geometry.attributes.position;
        p.setXYZ(0, from.x, from.y, from.z);
        p.setXYZ(1, at.x, at.y, at.z);
        p.needsUpdate = true;
    }

    //  How far |h|'s beam goes to it, where it's on it; else null
    far(h) {
        return this.open ? (this.held?.h === h ? this.held.far : (this.spots.get(h)?.far ?? null)) : null;
    }

    heldBy(h) {
        return this.open && this.held?.h === h ? this.held : null;
    }

    //  |h|'s trigger pulled: whether that was for it
    press(h) {
        if (!this.open) {
            return false;
        }
        if (this.heldBy(h)) {
            return true;
        }
        //  (where it points as it's pulled, not a frame ago)
        const spot = this.spot(h);
        if (!spot) {
            return false;
        }
        this.lift(h);
        const on = this.button(spot);
        if (on && on.b.r < 0) {
            this.close();
        } else if (on) {
            this.down.set(h, { r: on.b.r, c: on.b.c, left: HoldS, up: !!on.x.up });
            if (this.keys) {
                h.tick();
            }
            this.told.press(on.b.r, on.b.c);
        }
        return true;
    }

    //  |h|'s grip: whether it took hold of it
    take(h) {
        const met = this.open && !this.held && !this.v.grab.heldBy(h) && this.meets(h.ray);
        if (!met) {
            return false;
        }
        this.held = { h, ...met };
        [...this.down.keys()].forEach(by => this.lift(by));
        h.tick();
        return true;
    }

    //  Farther or nearer, |k| times
    farther(k) {
        this.held.far = Math.max(Nearest, Math.min(Farthest, this.held.far * k));
    }

    letGo(h) {
        const was = this.heldBy(h);
        if (was) {
            this.held = null;
        }
        return !!was;
    }

    //  Put away by the page; or here, the page told
    hide() {
        this.open = false;
        this.held = null;
        this.down.clear();
        this.on.clear();
        this.spots.clear();
        if (this.face) {
            this.face.visible = this.line.visible = false;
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
        if (this.face) {
            for (const o of [...this.lit, this.face, this.line]) {
                o.removeFromParent();
                o.geometry.dispose();
                o.material.map?.dispose();
                o.material.dispose();
            }
            this.face = null;
        }
    }

    //  ── Its picture ───────────────────────────────────────────────────

    draw() {
        const { what, canvas } = this;
        const g = canvas.getContext('2d');
        const { wide: Broad = Wide, names = Names, typed } = what;
        const said = what.said ? wrap(g, `${0.85 * Dots}px ${Font}`, what.said, (Broad - 2 * Edge) * Dots, 3) : [];
        const { high, cells } = slateLayout(what.rows, said.length, { wide: Broad, names, typed: typed?.lines });
        this.cells = cells;
        this.wide = Broad;
        this.em = what.em || Em;
        const [w, h] = [Broad * Dots, Math.ceil(high * Dots)];
        if (canvas.width !== w || canvas.height !== h) {
            //  (another size is another picture to the graphics card); its top
            //  stays where it was
            canvas.width = w;
            canvas.height = h;
            this.face.material.map?.dispose();
            this.face.material.map = new CanvasTexture(canvas);
            this.face.material.map.colorSpace = SRGBColorSpace;
            this.face.material.needsUpdate = true;
            const more = this.open ? ((this.high - high) * this.em) / 2 : 0;
            this.face.position.add(new Vector3(0, more, 0).applyQuaternion(this.face.quaternion));
            this.face.scale.set(Broad * this.em, high * this.em, 1);
        }
        this.high = high;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, w, h);
        const box = (x, y, bw, bh, r, fill, edge, thick = 0.08) => {
            g.beginPath();
            g.roundRect(x * Dots, y * Dots, bw * Dots, bh * Dots, r * Dots);
            g.fillStyle = fill;
            g.fill();
            if (edge) {
                g.lineWidth = thick * Dots;
                g.strokeStyle = edge;
                g.stroke();
            }
        };
        const write = (text, x, y, size, wide, { colour = '#e8edf5', side = 'center', bold = false } = {}) => {
            const font = `${bold ? '600 ' : ''}${size * Dots}px ${Font}`;
            const [t] = wrap(g, font, String(text), wide * Dots, 1);
            g.font = font;
            g.fillStyle = colour;
            g.textAlign = side;
            g.textBaseline = 'middle';
            g.fillText(t, x * Dots, y * Dots);
        };
        box(0.05, 0.05, Broad - 0.1, high - 0.1, 0.8, 'rgba(11, 14, 20, .95)', '#3a4354', 0.1);
        write(what.title, Edge + 0.2, Edge + 1.1, 1.35, Broad - 2 * Edge - 3, { side: 'left', bold: true });
        said.forEach((t, i) => write(t, Edge + 0.2, Edge + Top + Lines * (i + 0.5), 0.85, Broad, { side: 'left', colour: '#aab3c2' }));
        if (typed) {
            this.drawTyped(g, typed, box);
        }
        for (const b of cells) {
            if (b.r < 0) {
                box(b.x, b.y, b.w, b.h, 0.4, '#5a2430', '#ff6b6b');
                write('✕', b.x + b.w / 2, b.y + b.h / 2, 1.1, b.w);
                continue;
            }
            const row = what.rows[b.r];
            const x = row.cells[b.c];
            const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2];
            if (!b.c && row.name) {
                write(row.name, Edge + 0.2, cy, 0.85, names - 0.4, { side: 'left', colour: '#aab3c2' });
            }
            g.globalAlpha = x.off ? 0.4 : 1;
            if (x.does || x.fill) {
                box(b.x, b.y, b.w, b.h, 0.35, x.fill || (x.on ? '#5b3a8c' : '#232a37'), x.on ? '#e8edf5' : '#3a4354', x.on ? 0.16 : 0.06);
            }
            if (1 === x.small?.length) {
                //  a key with two: Shift's above
                write(x.small, cx, cy - 0.62, 0.95, b.w, { colour: '#c6cedb' });
                write(x.words, cx, cy + 0.42, 1.3, b.w);
            } else if (x.small) {
                write(x.small, cx, cy - 0.62, 0.68, b.w - 0.1, { colour: '#aab3c2' });
                write(x.words, cx, cy + 0.38, 0.98, b.w - 0.1);
            } else if (x.words) {
                write(x.words, cx, cy, x.does && x.words.length < 2 ? 1.5 : this.keys ? 0.8 : 0.9, b.w - 0.1, { colour: x.ink });
            }
            g.globalAlpha = 1;
        }
        this.face.material.map.needsUpdate = true;
    }

    //  What's typed, and where the next letter goes: the lines about there,
    //  where it's longer than there's room for
    drawTyped(g, typed, box) {
        const [x, y, w] = [Edge, Edge + Top, this.wide - 2 * Edge];
        box(x, y, w, typed.lines * TypedHigh + 0.4, 0.3, '#05070b', '#8a93a5');
        const measure = t => {
            g.font = `${Typed * Dots}px ${Font}`;
            return g.measureText(t).width / Dots;
        };
        const lines = typedLines(measure, typed.value, w - 1);
        this.broken = { lines, measure };
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        const on = lines.findLastIndex(([from]) => from <= typed.at);
        const first = Math.max(0, Math.min(on - typed.lines + 1 + (on < lines.length - 1 && typed.lines > 1 ? 1 : 0), lines.length - typed.lines));
        lines.slice(first, first + typed.lines).forEach(([from, to], i) => {
            const mid = y + 0.2 + TypedHigh * (i + 0.5);
            g.fillStyle = '#e8edf5';
            g.fillText(typed.value.slice(from, to), (x + 0.4) * Dots, mid * Dots);
            if (first + i === on) {
                g.fillStyle = '#00ff9f';
                g.fillRect((x + 0.4 + measure(typed.value.slice(from, typed.at))) * Dots - 1, (mid - 0.6) * Dots, 3, 1.2 * Dots);
            }
        });
    }
}
