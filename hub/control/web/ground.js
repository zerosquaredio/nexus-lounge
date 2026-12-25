//  A model's own ground (hub plan, the owner's, 2026-12-25): a water tower
//  standing on a slab, a house with a floor. The hub knows a place's one flat
//  floor; the 3D view finds, from a model's shape, where it can be stood on,
//  draws people on top of it, and takes a click there as one on the floor.
//  Where people are, as the hub says it, doesn't change.
//
//  Found on a grid: each upward surface low enough, joined to those beside it
//  within a step's height; kept where it's wide enough to be a ground and not
//  a table's or a counter's top. Plain numbers in metres, in the model's own
//  frame (y up), so it needs nothing else and is tested on its own.

export const Cell = 0.25;
//  the highest a ground is above the place's floor
export const MaxRise = 0.75;
//  a step from one cell to the next
const Step = 0.22;
//  a surface leaning more than about 45 degrees isn't stood on
const LeastUp = 0.7;
//  the least of it, in square metres, that is this far (cells) from its edge
const LeastCore = 1.5;
const CoreCells = 2;
//  surfaces this near each other in one cell are one
const Same = 0.06;
//  the most cells a side: past it (a model over 50 m), a coarser grid
const MostCells = 200;

//  The ground among |triangles|, a flat list of nine numbers each (three
//  corners' x, y, z), or null where there is none: { at(x, z) }, how high it
//  is there, or null off it
export function groundOf(triangles) {
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    const low = [];
    for (let i = 0; i + 8 < triangles.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = triangles.slice(i, i + 9);
        if (Math.min(ay, by, cy) > MaxRise || Math.max(ay, by, cy) < -Step) {
            continue;
        }
        //  which way it faces: its normal's share upwards
        const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
        const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (!(ny > LeastUp * Math.hypot(nx, ny, nz))) {
            continue;
        }
        low.push([ax, ay, az, bx, by, bz, cx, cy, cz]);
        x0 = Math.min(x0, ax, bx, cx);
        x1 = Math.max(x1, ax, bx, cx);
        z0 = Math.min(z0, az, bz, cz);
        z1 = Math.max(z1, az, bz, cz);
    }
    if (!low.length) {
        return null;
    }
    const cell = Math.max(Cell, (x1 - x0) / MostCells, (z1 - z0) / MostCells);
    const w = Math.max(1, Math.ceil((x1 - x0) / cell));
    const d = Math.max(1, Math.ceil((z1 - z0) / cell));
    //  each cell's surfaces, at its middle
    const cells = Array.from({ length: w * d }, () => []);
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of low) {
        const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
        const first = (a, b, c, from) => Math.max(0, Math.ceil((Math.min(a, b, c) - from) / cell - 0.5 - 1e-6));
        const last = (a, b, c, from, n) => Math.min(n - 1, Math.floor((Math.max(a, b, c) - from) / cell - 0.5 + 1e-6));
        for (let k = first(az, bz, cz, z0), kn = last(az, bz, cz, z0, d); k <= kn; k++) {
            const z = z0 + (k + 0.5) * cell;
            for (let i = first(ax, bx, cx, x0), n = last(ax, bx, cx, x0, w); i <= n; i++) {
                const x = x0 + (i + 0.5) * cell;
                const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
                const u = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
                if (v < -1e-6 || u < -1e-6 || u + v > 1 + 1e-6) {
                    continue;
                }
                const y = ay + v * (by - ay) + u * (cy - ay);
                const c = cells[k * w + i];
                const same = c.find(s => Math.abs(s.y - y) < Same);
                if (same) {
                    same.y = Math.max(same.y, y);
                } else if (y <= MaxRise && y > 0.01) {
                    c.push({ y, part: -1 });
                }
            }
        }
    }
    //  the surface beside |s| (of cell |i|, |k|) that it joins, or none
    const beside = (s, i, k) => (i < 0 || k < 0 || i >= w || k >= d ? undefined : cells[k * w + i].find(o => Math.abs(o.y - s.y) <= Step));
    const kept = new Set();
    let parts = 0;
    for (let at = 0; at < cells.length; at++) {
        for (const s0 of cells[at]) {
            if (s0.part >= 0) {
                continue;
            }
            const part = parts++;
            s0.part = part;
            const queue = [[s0, at % w, Math.floor(at / w)]];
            let core = 0;
            for (let q = 0; q < queue.length; q++) {
                const [s, i, k] = queue[q];
                let deep = true;
                for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const o = beside(s, i + di, k + dk);
                    if (o && o.part < 0) {
                        o.part = part;
                        queue.push([o, i + di, k + dk]);
                    }
                    deep = deep && !!beside(s, i + di * CoreCells, k + dk * CoreCells);
                }
                core += deep ? 1 : 0;
            }
            if (core * cell * cell >= LeastCore) {
                kept.add(part);
            }
        }
    }
    if (!kept.size) {
        return null;
    }
    let high = cells.map(c => c.reduce((m, s) => (kept.has(s.part) && (null === m || s.y > m) ? s.y : m), null));
    //  a small gap in it (a post's foot, a crack) is as high as what's round it
    for (let pass = 0; pass < 2; pass++) {
        high = high.map((h, at) => {
            if (null !== h) {
                return h;
            }
            const i = at % w;
            const k = Math.floor(at / w);
            let n = 0;
            let sum = 0;
            for (let dk = -1; dk <= 1; dk++) {
                for (let di = -1; di <= 1; di++) {
                    const o = i + di < 0 || k + dk < 0 || i + di >= w || k + dk >= d ? null : high[(k + dk) * w + i + di];
                    if (null !== o) {
                        n++;
                        sum += o;
                    }
                }
            }
            return n >= 5 ? sum / n : null;
        });
    }
    return {
        //  the furthest of it from the model's middle
        reach: Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(z0), Math.abs(z1))),
        area: high.filter(h => null !== h).length * cell * cell,
        at(x, z) {
            const i = Math.floor((x - x0) / cell);
            const k = Math.floor((z - z0) / cell);
            return i < 0 || k < 0 || i >= w || k >= d ? null : high[k * w + i];
        },
    };
}
