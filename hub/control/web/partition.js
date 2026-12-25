//  A partition (hub plan, room to room: walls within a place): a built thing
//  of kind `partition`, standing on the floor at its spot, its length its
//  size's x, its height y, its thickness z, its length across its facing
//  (east when it faces north). Openings are cut in it, each
//  { at, width, height, sill }: |at| in metres along it from its middle
//  towards its right (east when it faces north), |sill| how high its bottom
//  is (0, a doorway; above, a window). One walks through an opening on the
//  floor that's tall enough; the rest of it stops one.
//
//  Shared by the hub (world.ts: where walking stops), the 3D view (its
//  pieces drawn) and the map (its bars): a plain module the browser runs
//  as it is.

//  How tall an opening on the floor must be to walk through; how high a
//  sill may be and still be stepped over
export const PassHeight = 1.8;
export const StepOver = 0.3;
//  How near one comes to a partition's face before stopping (as the room's
//  walls' margin, space.ts)
export const Margin = 0.3;
export const MaxOpenings = 8;

const num = (v, d) => (Number.isFinite(v) ? v : d);

//  Its size, length by height by thickness
export function sizeOf(t) {
    const s = t.size || {};
    return { x: Math.max(0.1, num(s.x, 3)), y: Math.max(0.1, num(s.y, 2.6)), z: Math.max(0.02, num(s.z, 0.15)) };
}

//  Its openings, each within its length and height, in order along it
//  (those overlapping left as they are: the cut is their union)
export function openingsOf(t) {
    const { x: len, y: high } = sizeOf(t);
    return (Array.isArray(t.openings) ? t.openings : [])
        .slice(0, MaxOpenings)
        .map(o => {
            const width = Math.min(len, Math.max(0.2, num(o.width, 1)));
            const at = Math.max(-len / 2 + width / 2, Math.min(len / 2 - width / 2, num(o.at, 0)));
            const sill = Math.max(0, Math.min(high - 0.1, num(o.sill, 0)));
            const height = Math.max(0.1, Math.min(high - sill, num(o.height, 2.1)));
            return { at, width, height, sill };
        })
        .sort((a, b) => a.at - b.at);
}

//  Whether one walks through it
export const passable = o => o.sill <= StepOver && o.sill + o.height >= PassHeight;

//  The spans along it, [from, to] in metres from its middle, left after
//  taking out |cuts| (each [from, to])
function spansWithout(len, cuts) {
    const out = [];
    let s = -len / 2;
    for (const [a, b] of cuts.slice().sort((p, q) => p[0] - q[0])) {
        if (a > s) out.push([s, a]);
        s = Math.max(s, b);
    }
    if (s < len / 2) out.push([s, len / 2]);
    return out.filter(([a, b]) => b - a > 1e-3);
}

//  The pieces to draw, in its own frame: each { from, to, low, high }, from
//  and to along it (metres from its middle, + to its right), low and high
//  up from the floor. Whole height where there's no opening; under and over
//  each opening, its sill and its lintel
export function piecesOf(t) {
    const { x: len, y: high } = sizeOf(t);
    const open = openingsOf(t);
    const pieces = spansWithout(len, open.map(o => [o.at - o.width / 2, o.at + o.width / 2])).map(([a, b]) => ({ from: a, to: b, low: 0, high }));
    for (const o of open) {
        const a = o.at - o.width / 2;
        const b = o.at + o.width / 2;
        if (o.sill > 1e-3) pieces.push({ from: a, to: b, low: 0, high: o.sill });
        if (o.sill + o.height < high - 1e-3) pieces.push({ from: a, to: b, low: o.sill + o.height, high });
    }
    return pieces;
}

//  Its right (along it) and its front, as floor directions, from its
//  facing (degrees clockwise from north; x east, z south)
export function axesOf(t) {
    const f = (num(t.facing, 0) * Math.PI) / 180;
    return { along: { x: Math.cos(f), z: Math.sin(f) }, front: { x: Math.sin(f), z: -Math.cos(f) } };
}

//  What stops walking, on the floor: a rectangle for each stretch of it
//  one can't walk through, widened by |margin| all round (so a doorway
//  lets one through where it's wider than twice the margin): { c, along,
//  front, half, thick } (its middle, its axes, half its length and half its
//  thickness, widened)
export function blocksOf(t, margin = Margin) {
    const { x: len, z: thick } = sizeOf(t);
    const { along, front } = axesOf(t);
    const at = t.at || { x: 0, z: 0 };
    const cuts = openingsOf(t)
        .filter(passable)
        .map(o => [o.at - o.width / 2, o.at + o.width / 2]);
    return spansWithout(len, cuts).map(([a, b]) => {
        const m = (a + b) / 2;
        return {
            c: { x: at.x + along.x * m, z: at.z + along.z * m },
            along,
            front,
            half: (b - a) / 2 + margin,
            thick: thick / 2 + margin,
        };
    });
}

//  Where a point is in a block's own frame
function local(b, p) {
    const rx = p.x - b.c.x;
    const rz = p.z - b.c.z;
    return { s: rx * b.along.x + rz * b.along.z, n: rx * b.front.x + rz * b.front.z };
}

//  Whether |p| is within a block
export function within(b, p) {
    const q = local(b, p);
    return Math.abs(q.s) <= b.half && Math.abs(q.n) <= b.thick;
}

//  What stops walking of a thing said to be solid: a block for each of its
//  solid parts ({ at: { x, z }, size: { x, z } } in its own frame: x to its
//  right, z ahead), or one for its whole size box (|t.solid| true); a
//  partition's as it stands; none of what isn't solid, or is held
export function thingBlocks(t, size, margin = Margin) {
    if (t.heldBy) return [];
    if ('partition' === t.kind) return blocksOf({ ...t, size: t.size || size }, margin);
    if (!t.solid) return [];
    const { along, front } = axesOf(t);
    const at = t.at || { x: 0, z: 0 };
    const box = t.size || size || { x: 1, z: 1 };
    return (Array.isArray(t.solid) ? t.solid : [{ at: { x: 0, z: 0 }, size: { x: box.x, z: box.z } }]).map(p => ({
        c: { x: at.x + along.x * p.at.x + front.x * p.at.z, z: at.z + along.z * p.at.x + front.z * p.at.z },
        along,
        front,
        half: p.size.x / 2 + margin,
        thick: p.size.z / 2 + margin,
    }));
}

//  The same of a place's own solid parts (its buildings), each a rectangle
//  on its floor from one corner to the other: { from: [x, z], to: [x, z] }
export function solidBlocks(solids, margin = Margin) {
    return (solids || []).map(({ from: [x0, z0], to: [x1, z1] }) => ({
        c: { x: (x0 + x1) / 2, z: (z0 + z1) / 2 },
        along: { x: 1, z: 0 },
        front: { x: 0, z: -1 },
        half: Math.abs(x1 - x0) / 2 + margin,
        thick: Math.abs(z1 - z0) / 2 + margin,
    }));
}

//  Standing no further into a block than this (metres) is standing against
//  it: where one stopped, rounded to the centimetre
const Against = 0.03;

//  How far along |v| from |p| (p + v t, t >= 0) one first meets one of
//  |blocks|: Infinity if never. A block one is already within doesn't stop
//  one (so one can walk out of it); one against its face can't walk into it
export function blockHit(blocks, p, v) {
    let best = Infinity;
    for (const b of blocks) {
        const q = local(b, p);
        const vs = v.x * b.along.x + v.z * b.along.z;
        const vn = v.x * b.front.x + v.z * b.front.z;
        if (within(b, p)) {
            const ds = b.half - Math.abs(q.s);
            const dn = b.thick - Math.abs(q.n);
            const into = ds < dn ? vs * q.s : vn * q.n;
            if (Math.min(ds, dn) <= Against && into < -1e-9) best = 0;
            continue;
        }
        let lo = 0;
        let hi = Infinity;
        for (const [pos, vel, half] of [
            [q.s, vs, b.half],
            [q.n, vn, b.thick],
        ]) {
            if (Math.abs(vel) < 1e-12) {
                if (Math.abs(pos) > half) {
                    lo = Infinity;
                }
                continue;
            }
            const t1 = (-half - pos) / vel;
            const t2 = (half - pos) / vel;
            lo = Math.max(lo, Math.min(t1, t2));
            hi = Math.min(hi, Math.max(t1, t2));
        }
        if (lo <= hi && lo < best) {
            best = lo;
        }
    }
    return best;
}

//  Its openings in words: "a doorway", "two doorways and a window" (or
//  nothing)
export function openingWords(t) {
    const open = openingsOf(t);
    if (!open.length) return '';
    const doors = open.filter(passable).length;
    const windows = open.length - doors;
    const n = (k, one) => (1 === k ? `a ${one}` : `${['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][k] || k} ${one}s`);
    const parts = [];
    if (doors) parts.push(n(doors, 'doorway'));
    if (windows) parts.push(n(windows, 'window'));
    return parts.join(' and ');
}
