//  Inspect in a headset (H56, the dev tool's step 3): the page's panel for a
//  thing (web/pages/map_inspect.js says what's on it), standing in the place
//  beside it: rows of large buttons, the choice in force filled in, as
//  Resonite's own small panels are. Either hand points at it and pulls the
//  trigger; the grip takes hold of it to put it elsewhere. Seen by the viewer
//  alone, and over what's in front of it, as the page's standing panels are.

import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Line, LineBasicMaterial, Matrix4, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, Ray, SRGBColorSpace, Vector3 } from '../vendor/three/build/three.module.js';
import { Font, wrap } from './space_wheel.js';

//  In the panel's own measure (ems): how wide it is, its edge, its rows and
//  their names' column; how many dots an em is drawn with, and how large one
//  is in the place (metres)
const Wide = 32;
const Edge = 0.7;
const Top = 2.6;
const RowHigh = 2.4;
const Gap = 0.24;
const Names = 5.2;
const Dots = 36;
const Em = 0.019;
const Lines = 1.2;
//  where it's put: this far from one's eyes, a little lower than they are, and
//  so far round from its thing, at least and at most (metres, radians)
const Away = 0.9;
const Lower = 0.15;
const RoundLeast = 0.42;
const RoundMost = 0.52;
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
//  the title: { high, cells: [{ r, c, x, y, w, h }] }, from its top left (ems,
//  down); the cross that closes it is row -1
export function slateLayout(rows, said) {
    const cells = [{ r: -1, c: 0, x: Wide - Edge - 2.2, y: Edge, w: 2.2, h: 2.2 }];
    let y = Edge + Top + said * Lines + (said ? 0.5 : 0);
    rows.forEach((row, r) => {
        const all = row.cells.reduce((n, x) => n + (x.wide || 1), 0);
        const room = Wide - 2 * Edge - Names - Gap * (row.cells.length - 1);
        let x = Edge + Names;
        row.cells.forEach((cell, c) => {
            const w = (room * (cell.wide || 1)) / all;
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

export class HandSlate {
    constructor(v) {
        this.v = v;
        this.open = false;
        this.spots = new Map();
        this.held = null;
        this.down = null;
        this.on = null;
    }

    //  |what|: { id, title, said, rows: [{ name, cells: [{ words, small, icon,
    //  fill, wide, on, off, does, again }] }] }; |told|: { press(r, c, again), closed() }.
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
        this.face = plain(new Mesh(new PlaneGeometry(1, 1), flat({})), 940);
        //  what's pointed at, lit: so its picture is only drawn as it changes
        this.lit = plain(new Mesh(new PlaneGeometry(1, 1), flat({ color: '#ffffff', opacity: 0.16 })), 941);
        this.lit.visible = false;
        this.face.add(this.lit);
        const line = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(6, 3));
        this.line = plain(new Line(line, new LineBasicMaterial({ color: this.v.colours.build, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false })), 939);
        this.v.scene.add(this.face, this.line);
    }

    //  The middle of its thing, or null
    thingAt() {
        const m = this.v.movers.get(this.what.id);
        return m ? this.v.boxOf(m.group).getCenter(new Vector3()) : null;
    }

    //  Beside its thing as one sees it, near enough to read, on the side away
    //  from the hand with the tool
    place() {
        const { vr } = this.v;
        const eyes = vr.head.at;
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

    //  Where |ray| meets it: how far along it, and where on it (metres from its
    //  middle, up); null where it doesn't, or from behind
    meets(ray) {
        const back = new Matrix4().compose(this.face.position, this.face.quaternion, new Vector3(1, 1, 1)).invert();
        const r = new Ray().copy(ray).applyMatrix4(back);
        const far = -r.origin.z / r.direction.z;
        const x = r.origin.x + r.direction.x * far;
        const y = r.origin.y + r.direction.y * far;
        return r.origin.z > 0 && far > 0 && Math.abs(x) <= (Wide * Em) / 2 && Math.abs(y) <= (this.high * Em) / 2 ? { far, x, y } : null;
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
            if (!h.source || this.v.grab.heldBy(h) || null !== this.v.vr.wheel.far(h)) {
                continue;
            }
            const met = this.meets(h.ray);
            if (met) {
                this.spots.set(h, { far: met.far, cell: slateCell(this.cells, met.x / Em + Wide / 2, this.high / 2 - met.y / Em) });
            }
        }
        this.lights(hands);
        this.goesOn(dt);
        this.leads();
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
        const found = hands.map(h => ({ h, on: this.held ? null : this.button(this.spots.get(h)) })).find(f => f.on);
        const key = found ? found.on.b.r + ',' + found.on.b.c : null;
        if (key !== this.on && key) {
            found.h.tick();
        }
        this.on = key;
        this.lit.visible = !!found;
        if (found) {
            const { x, y, w, h } = found.on.b;
            //  (its face is one across, whatever its size)
            this.lit.position.set((x + w / 2) / Wide - 0.5, 0.5 - (y + h / 2) / this.high, 0);
            this.lit.scale.set(w / Wide, h / this.high, 1);
        }
    }

    //  A button held down: pressed again and again, where it may be
    goesOn(dt) {
        const d = this.down;
        if (!d) {
            return;
        }
        const now = this.button(this.spots.get(d.h));
        if (!d.h.trigger() || !now || !now.x.again || now.b.r !== d.r || now.b.c !== d.c) {
            this.down = null;
            return;
        }
        d.left -= dt;
        if (d.left <= 0) {
            d.left = AgainS;
            this.told.press(d.r, d.c);
        }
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
        const spot = this.open && this.spots.get(h);
        if (!spot) {
            return false;
        }
        const on = this.button(spot);
        if (on && on.b.r < 0) {
            this.close();
        } else if (on) {
            this.down = { h, r: on.b.r, c: on.b.c, left: HoldS };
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
        this.down = null;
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
        this.held = this.down = this.on = null;
        this.spots.clear();
        if (this.face) {
            this.face.visible = this.line.visible = this.lit.visible = false;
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
            for (const o of [this.lit, this.face, this.line]) {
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
        const said = what.said ? wrap(g, `${0.85 * Dots}px ${Font}`, what.said, (Wide - 2 * Edge) * Dots, 3) : [];
        const { high, cells } = slateLayout(what.rows, said.length);
        this.cells = cells;
        const [w, h] = [Wide * Dots, Math.ceil(high * Dots)];
        if (canvas.width !== w || canvas.height !== h) {
            //  (another size is another picture to the graphics card); its top
            //  stays where it was
            canvas.width = w;
            canvas.height = h;
            this.face.material.map?.dispose();
            this.face.material.map = new CanvasTexture(canvas);
            this.face.material.map.colorSpace = SRGBColorSpace;
            this.face.material.needsUpdate = true;
            const more = this.open ? ((this.high - high) * Em) / 2 : 0;
            this.face.position.add(new Vector3(0, more, 0).applyQuaternion(this.face.quaternion));
            this.face.scale.set(Wide * Em, high * Em, 1);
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
        box(0.05, 0.05, Wide - 0.1, high - 0.1, 0.8, 'rgba(11, 14, 20, .95)', '#3a4354', 0.1);
        write(what.title, Edge + 0.2, Edge + 1.1, 1.35, Wide - 2 * Edge - 3, { side: 'left', bold: true });
        said.forEach((t, i) => write(t, Edge + 0.2, Edge + Top + Lines * (i + 0.5), 0.85, Wide, { side: 'left', colour: '#aab3c2' }));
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
                write(row.name, Edge + 0.2, cy, 0.85, Names - 0.4, { side: 'left', colour: '#aab3c2' });
            }
            g.globalAlpha = x.off ? 0.4 : 1;
            if (x.does) {
                box(b.x, b.y, b.w, b.h, 0.35, x.fill || (x.on ? '#5b3a8c' : '#232a37'), x.on ? '#e8edf5' : '#3a4354', x.on ? 0.16 : 0.06);
            }
            if (x.small) {
                write(x.small, cx, cy - 0.62, 0.68, b.w - 0.1, { colour: '#aab3c2' });
                write(x.words, cx, cy + 0.38, 0.98, b.w - 0.1);
            } else if (x.words) {
                write(x.words, cx, cy, x.does && x.words.length < 2 ? 1.5 : 0.9, b.w - 0.2);
            }
            g.globalAlpha = 1;
        }
        this.face.material.map.needsUpdate = true;
    }
}
