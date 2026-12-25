//  The way on foot from one spot to another past what's solid
//  (web/partition.js), for a click: straight where nothing's in the way,
//  else the shortest way round the corners of what is. The hub walks one
//  straight and stops one at things; the page sends it a leg at a time.
//  Plain numbers in metres, on the floor (x east, z south).

import { blockHit, within } from './partition.js';

//  how far off a corner one goes round it, beyond the block's own margin
const Off = 0.08;

//  Whether one gets from |a| to |b| in a straight line
export function clearWay(blocks, a, b) {
    return blockHit(blocks, a, { x: b.x - a.x, z: b.z - a.z }) >= 1;
}

//  a spot in a block's frame, as one on the floor
const spot = (b, s, n) => ({ x: b.c.x + b.along.x * s + b.front.x * n, z: b.c.z + b.along.z * s + b.front.z * n });

//  |to|, or where it's inside something solid, the nearest spot beside that
function beside(to, blocks, free) {
    const inIt = blocks.filter(b => within(b, to));
    if (!inIt.length) {
        return to;
    }
    let best = null;
    let least = Infinity;
    for (const b of inIt) {
        const rx = to.x - b.c.x;
        const rz = to.z - b.c.z;
        const s = rx * b.along.x + rz * b.along.z;
        const n = rx * b.front.x + rz * b.front.z;
        for (const p of [spot(b, b.half + 0.01, n), spot(b, -b.half - 0.01, n), spot(b, s, b.thick + 0.01), spot(b, s, -b.thick - 0.01)]) {
            const d = Math.hypot(p.x - to.x, p.z - to.z);
            if (d < least && free(p)) {
                least = d;
                best = p;
            }
        }
    }
    return best;
}

//  The spots to walk to, one after another, from |from| to |to| past
//  |blocks| in a place |size| across; just |to| where that's straight, or
//  no way round is found (one walks towards it and stops)
export function wayRound(from, to, blocks, size) {
    if (clearWay(blocks, from, to)) {
        return [to];
    }
    const free = p => Math.abs(p.x) <= size.x / 2 && Math.abs(p.z) <= size.z / 2 && !blocks.some(b => within(b, p));
    const end = beside(to, blocks, free);
    if (!end) {
        return [to];
    }
    const nodes = [end];
    for (const b of blocks) {
        for (const [s, n] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
            const p = spot(b, s * (b.half + Off), n * (b.thick + Off));
            if (free(p)) {
                nodes.push(p);
            }
        }
    }
    const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    //  the nearest first, by the way so far and the straight rest (A*); what
    //  is seen from a spot is looked for only once one is there
    const open = [{ p: from, g: 0, f: far(from, end), was: null }];
    const best = new Map();
    const done = new Set();
    while (open.length) {
        let k = 0;
        for (let i = 1; i < open.length; i++) {
            if (open[i].f < open[k].f) k = i;
        }
        const at = open.splice(k, 1)[0];
        if (at.p === end) {
            const way = [];
            for (let n = at; n.was; n = n.was) way.unshift(n.p);
            return way;
        }
        if (done.has(at.p)) continue;
        done.add(at.p);
        for (const p of nodes) {
            const g = at.g + far(at.p, p);
            if (!done.has(p) && g < (best.get(p) ?? Infinity) && clearWay(blocks, at.p, p)) {
                best.set(p, g);
                open.push({ p, g, f: g + far(p, end), was: at });
            }
        }
    }
    return [to];
}
