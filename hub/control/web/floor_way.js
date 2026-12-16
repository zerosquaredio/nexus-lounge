//  A wire's way across the floor (space_wires.js), around what stands on
//  it: straight where nothing's in the way, else the shortest way past the
//  corners of what is. Plain numbers in metres, on the floor's plane (x and
//  z), so it needs nothing else and is tested on its own.

//  Whether the segment a→b passes through the inside of |r| ({x0, z0, x1,
//  z1}); touching its edge or a corner is not through
function crosses(a, b, r) {
    const e = 1e-6;
    let t0 = 0;
    let t1 = 1;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    //  clipped against each side in turn (Liang-Barsky), slightly inside
    for (const [p, q] of [
        [-dx, a.x - (r.x0 + e)],
        [dx, r.x1 - e - a.x],
        [-dz, a.z - (r.z0 + e)],
        [dz, r.z1 - e - a.z],
    ]) {
        if (Math.abs(p) < 1e-12) {
            if (q < 0) {
                return false;
            }
        } else {
            const t = q / p;
            if (p < 0) {
                t0 = Math.max(t0, t);
            } else {
                t1 = Math.min(t1, t);
            }
            if (t0 > t1) {
                return false;
            }
        }
    }
    return t1 - t0 > 1e-9;
}

const inside = (p, r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1;

//  The way from |from| to |to| ({x, z}) past |blocks| (each {x0, z0, x1,
//  z1}, grown by |gap| all round): the points to turn at between them,
//  none where the way is clear. A block either end is in (its own thing,
//  what it's plugged in beside) is no block. Only blocks near the way are
//  gone round, at most |most| of them, so a busy room stays quick
export function floorWay(from, to, blocks, gap = 0.06, most = 24) {
    const grown = blocks
        .map(b => ({ x0: b.x0 - gap, z0: b.z0 - gap, x1: b.x1 + gap, z1: b.z1 + gap }))
        .filter(r => !inside(from, r) && !inside(to, r));
    const clear = (a, b) => !grown.some(r => crosses(a, b, r));
    if (clear(from, to)) {
        return [];
    }
    //  the blocks near enough to matter: within the way's own box, grown
    //  by its length (a way round can't go further than that and be short)
    const reach = Math.hypot(to.x - from.x, to.z - from.z);
    const near = grown
        .filter(r => r.x1 > Math.min(from.x, to.x) - reach && r.x0 < Math.max(from.x, to.x) + reach && r.z1 > Math.min(from.z, to.z) - reach && r.z0 < Math.max(from.z, to.z) + reach)
        .slice(0, most);
    //  the corners to turn at: just outside each block's, and not inside
    //  another block
    const out = 1e-3;
    const points = [from, to];
    for (const r of near) {
        for (const p of [
            { x: r.x0 - out, z: r.z0 - out },
            { x: r.x1 + out, z: r.z0 - out },
            { x: r.x0 - out, z: r.z1 + out },
            { x: r.x1 + out, z: r.z1 + out },
        ]) {
            if (!grown.some(g => inside(p, g))) {
                points.push(p);
            }
        }
    }
    //  the shortest way through them (Dijkstra; a few dozen points)
    const n = points.length;
    const dist = new Array(n).fill(Infinity);
    const prev = new Array(n).fill(-1);
    const done = new Array(n).fill(false);
    dist[0] = 0;
    for (;;) {
        let u = -1;
        for (let i = 0; i < n; i++) {
            if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) {
                u = i;
            }
        }
        if (u < 0 || 1 === u) {
            break;
        }
        done[u] = true;
        for (let v = 0; v < n; v++) {
            if (done[v] || v === u) {
                continue;
            }
            const d = dist[u] + Math.hypot(points[v].x - points[u].x, points[v].z - points[u].z);
            if (d < dist[v] && clear(points[u], points[v])) {
                dist[v] = d;
                prev[v] = u;
            }
        }
    }
    //  no way round (hemmed in), or only one far out of its way (more than
    //  twice as long, and a metre): straight, as before
    if (dist[1] === Infinity || dist[1] > reach * 2 + 1) {
        return [];
    }
    const way = [];
    for (let v = prev[1]; v > 0; v = prev[v]) {
        way.unshift(points[v]);
    }
    return way;
}
