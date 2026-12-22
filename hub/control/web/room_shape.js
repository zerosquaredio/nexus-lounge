//  Room shapes (hub_development_plan.md, "Room shapes"): a place is a
//  rectangle (the default), an octagon or round (four walls or eight),
//  each fitting its size
//  across (x, west to east) and deep (z, north to south), its middle the
//  origin. Shared by the hub and the views, so all of them agree where a
//  wall is, and plain JavaScript without three.js.
//
//  Walls go by compass names. A rectangle has north, east, south and west;
//  an octagon those and northeast, southeast, southwest and northwest, its
//  corners cut at 45 degrees by the same amount, from the shorter side (a
//  square place gives a regular octagon); a round place's wall is a circle
//  (an ellipse when not square), drawn as many short pieces, in four
//  named arcs of 90 degrees each (round: north, east, south and west, as
//  a rectangle's, so a rectangle made round keeps its gates' walls), or
//  eight of 45 degrees (round8: an octagon's eight). A spot on a wall is its name and |at|,
//  metres from the wall's middle along it: towards the east, or the south
//  on a wall running north to south (the east and west walls), as gates
//  have always had it.
//
//  A sphere (sphere, sphere8) is a ball as wide as the place (its size the
//  same across and deep), its middle at the floor's height: on the floor's
//  level its outline is a round place's, four walls or eight (gates and
//  doors on them), and above and below that the ball closes in. Weightless,
//  it has no floor: one floats anywhere in it, down to its bottom; under
//  gravity a glass floor crosses its middle (the owner's, 2026-12-22).
//
//  An outline is a convex polygon, its corners clockwise as the map shows
//  it (north up): what keeps people in, stops a flight, and is drawn.

export const Shapes = ['rectangle', 'octagon', 'round', 'round8', 'sphere', 'sphere8'];
export const CompassWalls = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const SquareWalls = ['north', 'east', 'south', 'west'];
//  pieces round a round place's whole wall
const RoundPieces = 64;
const Eps = 1e-9;

//  The walls a shape has
export const wallsOf = shape => (['rectangle', 'round', 'sphere'].includes(shape || 'rectangle') ? SquareWalls : CompassWalls);
//  Whether a shape is a ball, and whether its wall (on the floor) is a curve
export const isSphere = shape => 'sphere' === shape || 'sphere8' === shape;
export const isRound = shape => 'round' === shape || 'round8' === shape || isSphere(shape);

//  How low one may go in a place of |size| under physics |mode|: the floor
//  (0), or a weightless sphere's bottom
export const lowOf = (size, mode) => (isSphere(size && size.shape) && 'weightless' === mode ? -size.x / 2 : 0);

//  A ball's: |p| kept |margin| inside it (and at or above |low|); and how
//  long along |v| from |p| until it meets the ball, with the ball's outward
//  normal there
export function inBall(r, p, margin = 0, low = -Infinity) {
    const y = Math.max(low, p.y);
    const room = Math.max(0, r - margin);
    const d = Math.hypot(p.x, y, p.z);
    if (d <= room) {
        return { x: p.x, y, z: p.z };
    }
    //  along the floor's level when at it (a glass floor), else straight in
    if (low > -Infinity && y <= low + 1e-9) {
        const rr = Math.sqrt(Math.max(0, room * room - y * y));
        const h = Math.hypot(p.x, p.z) || 1;
        const k = Math.min(1, rr / h);
        return { x: p.x * k, y, z: p.z * k };
    }
    const k = room / d;
    return { x: p.x * k, y: y * k, z: p.z * k };
}
export function ballHit(r, p, v, margin = 0) {
    const R = r - margin;
    const a = v.x * v.x + v.y * v.y + v.z * v.z;
    if (a < 1e-18) {
        return { t: Infinity, n: null };
    }
    const b = 2 * (p.x * v.x + p.y * v.y + p.z * v.z);
    const c = p.x * p.x + p.y * p.y + p.z * p.z - R * R;
    const disc = b * b - 4 * a * c;
    if (disc < 0) {
        return { t: Infinity, n: null };
    }
    const t = Math.max(0, (-b + Math.sqrt(disc)) / (2 * a));
    const q = { x: p.x + v.x * t, y: p.y + v.y * t, z: p.z + v.z * t };
    const m = Math.hypot(q.x, q.y, q.z) || 1;
    return { t, n: { x: q.x / m, y: q.y / m, z: q.z / m } };
}

export class Outline {
    //  |shape|: one of Shapes; |x|, |z|: its size in metres
    constructor(shape, x, z) {
        this.shape = Shapes.includes(shape) ? shape : 'rectangle';
        this.x = x;
        this.z = z;
        this.hx = x / 2;
        this.hz = z / 2;
        this.walls = wallsOf(this.shape);
        //  each wall's corners, clockwise, ending where the next begins
        const runs = this.runs();
        this.points = [];
        this.edges = [];
        this.parts = new Map();
        for (const [name, pts] of runs) {
            const from = this.edges.length;
            for (let i = 0; i + 1 < pts.length; i++) {
                this.points.push(pts[i]);
                const a = pts[i];
                const b = pts[i + 1];
                const len = Math.hypot(b.x - a.x, b.z - a.z);
                //  clockwise on the map, the outside is to the left of the way
                //  along: n = (dz, -dx)
                const n = { x: (b.z - a.z) / len, z: -(b.x - a.x) / len };
                this.edges.push({ wall: name, a, b, len, n, d: n.x * a.x + n.z * a.z });
            }
            const edges = this.edges.slice(from);
            const length = edges.reduce((s, e) => s + e.len, 0);
            //  the way |at| grows: east, else south, at the wall's middle
            const mid = this.alongRun(edges, length / 2);
            const e = edges[mid.i];
            const t = { x: (e.b.x - e.a.x) / e.len, z: (e.b.z - e.a.z) / e.len };
            const sign = t.x > Eps || (Math.abs(t.x) <= Eps && t.z > 0) ? 1 : -1;
            this.parts.set(name, { edges, length, sign });
        }
        this.shrunk = new Map();
    }

    //  [name, corners] for each wall, clockwise from the north wall's west end
    runs() {
        const { hx, hz } = this;
        const p = (x, z) => ({ x, z });
        if ('octagon' === this.shape) {
            //  a regular octagon's corner, from the shorter side
            const c = Math.min(this.x, this.z) / (2 + Math.SQRT2);
            const v = [p(-hx + c, -hz), p(hx - c, -hz), p(hx, -hz + c), p(hx, hz - c), p(hx - c, hz), p(-hx + c, hz), p(-hx, hz - c), p(-hx, -hz + c)];
            return CompassWalls.map((name, i) => [name, [v[i], v[(i + 1) % 8]]]);
        }
        if (isRound(this.shape)) {
            //  by bearing, clockwise from north: x = hx sin, z = -hz cos; each
            //  arc's middle on its bearing
            const at = deg => {
                const r = (deg * Math.PI) / 180;
                return p(hx * Math.sin(r), -hz * Math.cos(r));
            };
            const span = 360 / this.walls.length;
            const pieces = RoundPieces / this.walls.length;
            return this.walls.map((name, i) => {
                const pts = [];
                for (let k = 0; k <= pieces; k++) {
                    pts.push(at(i * span - span / 2 + (span * k) / pieces));
                }
                return [name, pts];
            });
        }
        const v = [p(-hx, -hz), p(hx, -hz), p(hx, hz), p(-hx, hz)];
        return SquareWalls.map((name, i) => [name, [v[i], v[(i + 1) % 4]]]);
    }

    //  The piece of a run |s| metres from its start, and how far into it
    alongRun(edges, s) {
        let left = s;
        for (let i = 0; i < edges.length; i++) {
            if (left <= edges[i].len + Eps || i === edges.length - 1) {
                return { i, u: Math.max(0, Math.min(edges[i].len, left)) };
            }
            left -= edges[i].len;
        }
        return { i: 0, u: 0 };
    }

    has(wall) {
        return this.parts.has(wall);
    }

    //  A wall's length, and half of it (how far |at| may go either way)
    lengthOf(wall) {
        return this.parts.get(wall)?.length ?? 0;
    }
    halfOf(wall) {
        return this.lengthOf(wall) / 2;
    }

    //  The spot |at| metres along |wall| from its middle: where it is, the
    //  wall's outward normal |n| there, |t| (|n| turned clockwise, as gates
    //  have used), |turn| (the y rotation that faces a thing's front into
    //  the room from it) and the wall's straight piece there
    spot(wall, at = 0) {
        const part = this.parts.get(wall) ?? this.parts.get(this.walls[0]);
        const { i, u } = this.alongRun(part.edges, part.length / 2 + part.sign * at);
        const e = part.edges[i];
        const k = e.len ? u / e.len : 0;
        const x = e.a.x + (e.b.x - e.a.x) * k;
        const z = e.a.z + (e.b.z - e.a.z) * k;
        //  a round wall faces out from the curve itself, not its piece
        let n = e.n;
        if (isRound(this.shape)) {
            const gx = x / (this.hx * this.hx);
            const gz = z / (this.hz * this.hz);
            const g = Math.hypot(gx, gz) || 1;
            n = { x: gx / g, z: gz / g };
        }
        return {
            x,
            z,
            n,
            t: { x: -n.z, z: n.x },
            turn: turnOf(n),
            edge: e,
        };
    }

    //  Where a straight line through |a| and |b| crosses the outline, |margin|
    //  inside it: the piece of it within, or null
    chord(a, b, margin = 0) {
        const d = { x: b.x - a.x, z: b.z - a.z };
        let lo = -Infinity;
        let hi = Infinity;
        for (const e of this.edges) {
            const nd = e.n.x * d.x + e.n.z * d.z;
            const room = e.d - margin - (e.n.x * a.x + e.n.z * a.z);
            if (Math.abs(nd) < Eps) {
                if (room < 0) {
                    return null;
                }
                continue;
            }
            const s = room / nd;
            if (nd > 0) {
                hi = Math.min(hi, s);
            } else {
                lo = Math.max(lo, s);
            }
        }
        if (!(hi > lo)) {
            return null;
        }
        return [
            { x: a.x + d.x * lo, z: a.z + d.z * lo },
            { x: a.x + d.x * hi, z: a.z + d.z * hi },
        ];
    }

    //  The corners where one named wall meets the next (an octagon's eight;
    //  a round place's eight, between its arcs)
    joins() {
        return [...this.parts.values()].map(p => p.edges[0].a);
    }

    //  The wall nearest |p| (of |only|, if given): its name, |at| on it, and
    //  how far |p| is from it
    nearest(p, only = null) {
        let best = null;
        for (const [name, part] of this.parts) {
            if (only && name !== only) {
                continue;
            }
            let s = 0;
            for (const e of part.edges) {
                const dx = e.b.x - e.a.x;
                const dz = e.b.z - e.a.z;
                const k = e.len ? Math.max(0, Math.min(1, ((p.x - e.a.x) * dx + (p.z - e.a.z) * dz) / (e.len * e.len))) : 0;
                const d = Math.hypot(e.a.x + dx * k - p.x, e.a.z + dz * k - p.z);
                if (!best || d < best.d - Eps) {
                    best = { wall: name, at: part.sign * (s + k * e.len - part.length / 2), d };
                }
                s += e.len;
            }
        }
        return best;
    }

    //  Whether |p| is within the walls, |margin| inside them
    contains(p, margin = 0) {
        return this.edges.every(e => e.n.x * p.x + e.n.z * p.z <= e.d - margin + 1e-6);
    }

    //  |p| kept |margin| inside the walls: as it is when it is, else the
    //  nearest point that is
    inside(p, margin = 0) {
        if (this.contains(p, margin)) {
            return { x: p.x, z: p.z };
        }
        const poly = this.inset(margin);
        let best = null;
        for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            const b = poly[(i + 1) % poly.length];
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const ll = dx * dx + dz * dz;
            const k = ll ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / ll)) : 0;
            const q = { x: a.x + dx * k, z: a.z + dz * k };
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (!best || d < best.d) {
                best = { q, d };
            }
        }
        //  a rectangle's corner exactly, as clamping gives it
        if ('rectangle' === this.shape) {
            const hx = this.hx - margin;
            const hz = this.hz - margin;
            return { x: Math.max(-hx, Math.min(hx, p.x)), z: Math.max(-hz, Math.min(hz, p.z)) };
        }
        return best.q;
    }

    //  The corners of the outline moved |margin| in
    inset(margin) {
        if (!margin) {
            return this.points;
        }
        const kept = this.shrunk.get(margin);
        if (kept) {
            return kept;
        }
        const out = this.edges.map((e, i) => {
            const f = this.edges[(i + this.edges.length - 1) % this.edges.length];
            //  where f's and e's lines, each |margin| in, cross
            const d1 = f.d - margin;
            const d2 = e.d - margin;
            const det = f.n.x * e.n.z - f.n.z * e.n.x;
            if (Math.abs(det) < Eps) {
                return { x: e.a.x - e.n.x * margin, z: e.a.z - e.n.z * margin };
            }
            return { x: (d1 * e.n.z - d2 * f.n.z) / det, z: (f.n.x * d2 - e.n.x * d1) / det };
        });
        this.shrunk.set(margin, out);
        return out;
    }

    //  Moving from |p| along |v| (per second, or any unit), when it meets a
    //  wall |margin| inside it: |t| (Infinity if never) and that piece's
    //  outward normal |n|, and every piece met then (a corner meets two)
    hit(p, v, margin = 0) {
        let t = Infinity;
        let met = [];
        for (const e of this.edges) {
            const nv = e.n.x * v.x + e.n.z * v.z;
            if (nv <= Eps) {
                continue;
            }
            const s = Math.max(0, (e.d - margin - (e.n.x * p.x + e.n.z * p.z)) / nv);
            if (s < t - 1e-9) {
                t = s;
                met = [e];
            } else if (s <= t + 1e-9) {
                met.push(e);
            }
        }
        return { t, n: met[0]?.n ?? null, met };
    }

    //  The corners, named: a rectangle's four; an octagon's and a round
    //  place's, where its corner would be, kept inside (the spot "in the
    //  northeast corner" is the nearest inside there)
    corners() {
        const { hx, hz } = this;
        const named = [
            ['northeast', hx, -hz],
            ['northwest', -hx, -hz],
            ['southeast', hx, hz],
            ['southwest', -hx, hz],
        ];
        return named.map(([name, x, z]) => ({ name, ...this.inside({ x, z }) }));
    }
}

//  The y rotation that faces a thing's front (+z) into a room from a wall
//  whose outward normal is |n|: 0 on the north wall, pi on the south
export function turnOf(n) {
    const turn = Math.atan2(-n.x, -n.z);
    return (turn <= -Math.PI + 1e-9 ? Math.PI : turn) + 0;
}

//  The outline of a place of |size| ({x, z, shape}), kept for its next use
const kept = new Map();
export function outlineOf(size) {
    const shape = Shapes.includes(size.shape) ? size.shape : 'rectangle';
    const key = `${shape}:${size.x}:${size.z}`;
    let o = kept.get(key);
    if (!o) {
        if (kept.size >= 256) {
            kept.clear();
        }
        o = new Outline(shape, size.x, size.z);
        kept.set(key, o);
    }
    return o;
}
