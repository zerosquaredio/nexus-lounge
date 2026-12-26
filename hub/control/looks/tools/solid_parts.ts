//  A model's solid parts, for a thing's `solid` (web/partition.js): what of
//  it stands at body height, as rectangles in its own frame, printed as JSON.
//
//    node solid_parts.ts MODEL.glb [--low 0.4] [--high 1.6] [--cell 0.1] [--most 12] [--least 0.02] [--fill] [--show] [--without WORDS]
//
//  --low, --high  the band of heights looked at, in metres (over a slab one
//                 stands on, both raised by its height)
//  --cell         the grid's squares
//  --most         the most parts: more are joined into the nearest
//  --least        parts smaller than this, in square metres, are left out
//  --show         a floor map instead: # solid, . not, its front at the bottom
//  --without      materials whose name has WORDS in it are looked through (a
//                 regular expression)
//  --fill         what the parts go all round is solid too (a counter's inside)
//
//  The parts are for a thing whose size box is the model's own, its front
//  not turned: x to its right (the model faces +z, so its -x), z ahead.

import { NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const args = process.argv.slice(2);
const file = args[0];
const num = (name: string, or: number): number => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? or : Number(args[i + 1]);
};
if (!file) {
    console.error('node solid_parts.ts MODEL.glb [--low M] [--high M] [--cell M] [--most N] [--least M2] [--fill]');
    process.exit(2);
}
const [low, high, cell, most, least] = [num('low', 0.4), num('high', 1.6), num('cell', 0.1), num('most', 12), num('least', 0.02)];

const without = args.includes('--without') ? new RegExp(args[args.indexOf('--without') + 1]!, 'i') : null;

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file);
const triangles: number[][] = [];
let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
const visit = (n: Node): void => {
    const m = n.getWorldMatrix();
    for (const p of n.getMesh()?.listPrimitives() ?? []) {
        const at = p.getAttribute('POSITION');
        if (!at || 4 !== p.getMode()) {
            continue;
        }
        const pts = Array.from({ length: at.getCount() }, (_, i) => {
            const [x, y, z] = at.getElement(i, []) as [number, number, number];
            const w = [0, 1, 2].map(k => m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]!);
            x0 = Math.min(x0, w[0]!);
            x1 = Math.max(x1, w[0]!);
            z0 = Math.min(z0, w[2]!);
            z1 = Math.max(z1, w[2]!);
            return w;
        });
        if (without?.test(p.getMaterial()?.getName() ?? '')) {
            continue;
        }
        const ix = p.getIndices();
        const count = ix ? ix.getCount() : at.getCount();
        for (let i = 0; i + 2 < count; i += 3) {
            triangles.push([0, 1, 2].flatMap(k => pts[ix ? ix.getScalar(i + k) : i + k]!));
        }
    }
    n.listChildren().forEach(visit);
};
doc.getRoot().getDefaultScene()?.listChildren().forEach(visit);

//  each triangle looked at in points no further apart than half a square
const w = Math.ceil((x1 - x0) / cell);
const d = Math.ceil((z1 - z0) / cell);
const full = new Uint8Array(w * d);
for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of triangles as [number, number, number, number, number, number, number, number, number][]) {
    if (Math.max(ay, by, cy) < low || Math.min(ay, by, cy) > high) {
        continue;
    }
    const long = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz));
    const n = Math.min(2000, Math.max(1, Math.ceil(long / (cell / 2))));
    for (let i = 0; i <= n; i++) {
        for (let k = 0; k + i <= n; k++) {
            const [u, v] = [i / n, k / n];
            const y = ay + (by - ay) * u + (cy - ay) * v;
            if (y >= low && y <= high) {
                const gx = Math.min(w - 1, Math.floor((ax + (bx - ax) * u + (cx - ax) * v - x0) / cell));
                const gz = Math.min(d - 1, Math.floor((az + (bz - az) * u + (cz - az) * v - z0) / cell));
                full[gz * w + gx] = 1;
            }
        }
    }
}
//  what's enclosed: not reached from outside
const outside = new Uint8Array(w * d);
const queue: [number, number][] = [];
const reach = (i: number, k: number): void => {
    if (i >= 0 && k >= 0 && i < w && k < d && !full[k * w + i] && !outside[k * w + i]) {
        outside[k * w + i] = 1;
        queue.push([i, k]);
    }
};
for (let i = 0; i < w; i++) {
    reach(i, 0);
    reach(i, d - 1);
}
for (let k = 0; k < d; k++) {
    reach(0, k);
    reach(w - 1, k);
}
for (let q = 0; q < queue.length; q++) {
    const [i, k] = queue[q]!;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => reach(i + a!, k + b!));
}
if (args.includes('--fill')) {
    full.forEach((f, i) => (full[i] = f || !outside[i] ? 1 : 0));
}

if (args.includes('--show')) {
    console.log(`${file}: x ${(x1 - x0).toFixed(2)}, z ${(z1 - z0).toFixed(2)}; each square ${cell} m; from its left (its own right is -x) and back`);
    for (let k = 0; k < d; k++) {
        console.log((z0 + k * cell).toFixed(1).padStart(6), Array.from(full.subarray(k * w, (k + 1) * w), f => (f ? '#' : '.')).join(''));
    }
    process.exit(0);
}

//  covered by rectangles, the largest first; then joined, those that add
//  the least ground first, till there are few enough
type Rect = [number, number, number, number];
const left = Uint8Array.from(full);
let rects: Rect[] = [];
for (;;) {
    let best: Rect | null = null;
    let area = 0;
    const tall = new Int32Array(w);
    for (let k = 0; k < d; k++) {
        for (let i = 0; i < w; i++) {
            tall[i] = left[k * w + i] ? tall[i]! + 1 : 0;
        }
        for (let i = 0; i < w; i++) {
            let h = tall[i]!;
            for (let j = i; j < w && h > 0; j++) {
                h = Math.min(h, tall[j]!);
                if (h * (j - i + 1) > area) {
                    area = h * (j - i + 1);
                    best = [i, k - h + 1, j + 1, k + 1];
                }
            }
        }
    }
    if (!best) {
        break;
    }
    for (let k = best[1]; k < best[3]; k++) {
        left.fill(0, k * w + best[0], k * w + best[2]);
    }
    rects.push(best);
}
const size = (r: Rect): number => (r[2] - r[0]) * (r[3] - r[1]);
const join = (a: Rect, b: Rect): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const filled = (r: Rect): number => {
    let n = 0;
    for (let k = r[1]; k < r[3]; k++) {
        for (let i = r[0]; i < r[2]; i++) {
            n += full[k * w + i]!;
        }
    }
    return n;
};
while (rects.length > 1) {
    let pick: [number, number] | null = null;
    let cost = Infinity;
    for (let i = 0; i < rects.length; i++) {
        for (let k = i + 1; k < rects.length; k++) {
            const j = join(rects[i]!, rects[k]!);
            const adds = size(j) - filled(j);
            if (adds < cost) {
                cost = adds;
                pick = [i, k];
            }
        }
    }
    //  joined for nothing (under a tenth of a square metre) in any case
    if (!pick || (rects.length <= most && cost * cell * cell > 0.1)) {
        break;
    }
    const j = join(rects[pick[0]]!, rects[pick[1]]!);
    rects = [...rects.filter((_, i) => i !== pick![0] && i !== pick![1]), j];
}
//  nothing kept that the others cover between them, the smallest first
for (const r of rects.slice().sort((a, b) => size(a) - size(b))) {
    const others = rects.filter(o => o !== r);
    let bare = false;
    for (let k = r[1]; k < r[3] && !bare; k++) {
        for (let i = r[0]; i < r[2] && !bare; i++) {
            bare = !others.some(o => i >= o[0] && i < o[2] && k >= o[1] && k < o[3]);
        }
    }
    if (!bare) {
        rects = others;
    }
}
const cm = (n: number): number => Math.round(n * 100) / 100;
const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
const parts = rects
    .filter(r => size(r) * cell * cell >= least)
    .map(([a, b, c, e]) => ({
        at: { x: cm(mx - (x0 + ((a + c) / 2) * cell)), z: cm(z0 + ((b + e) / 2) * cell - mz) },
        size: { x: cm((c - a) * cell), z: cm((e - b) * cell) },
    }));
console.log(JSON.stringify(parts));
