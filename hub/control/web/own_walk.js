//  One's own walk, drawn at once (hub plan H53). The hub is in charge of
//  where people are; this page doesn't wait for its answer to show one's own
//  steps. It works each step out as the hub will, and when the hub's word of
//  a step comes, goes by that instead, easing over any difference.
//
//  headingOf is the hub's own reckoning too (world.ts), so both sides work a
//  step out alike. A plain module the browser runs as it is.

import { ballHit, isSphere, lowOf, outlineOf } from './room_shape.js';
import { blockHit } from './partition.js';

//  ways round a heading is rounded to, and as many up and down (16 until
//  2026-12-24: running while turning, one's way bent 22 degrees at a time)
export const HeadSteps = 64;
//  a step the hub hasn't answered by now was refused or lost (ms)
const LostMs = 3000;
//  the most the hub's walk is taken to be behind one's own (ms)
const MostLead = 2000;
//  a difference is eased over by about two thirds each this long (ms); one
//  larger than Jump (metres) is being put somewhere else, not eased
const EaseMs = 120;
const Jump = 4;

//  Which way and how fast someone goes from |from| along |dir| (x east, y
//  up, z south, up to 1 long), and for how long (seconds) until something
//  stops them: { u, speed, t }, |u| that way with a length of 1; null where
//  they don't move. |room|: its size, physics' mode, whether one may fly,
//  height, partitions' blocks, walkSpeed and maxSpeed
//  (|t| is in metres along |u|, as |u| is 1 long)
export function headingOf(from, dir, run, room) {
    const y = room.fly ? dir.y : 0;
    const amount = Math.min(1, Math.hypot(dir.x, y, dir.z));
    if (!(amount >= 0.1)) {
        return null;
    }
    //  a quarter of walking speed at a time (a hair over one is that one)
    const share = Math.ceil(amount * 4 - 0.02) / 4;
    const step = (2 * Math.PI) / HeadSteps;
    const yaw = Math.round(Math.atan2(dir.z, dir.x) / step) * step;
    const across = Math.hypot(dir.x, dir.z);
    const pitch = Math.round(Math.atan2(y, across) / step) * step;
    const u = { x: Math.cos(pitch) * Math.cos(yaw), y: Math.sin(pitch), z: Math.cos(pitch) * Math.sin(yaw) };
    if (across < 1e-9) {
        u.x = 0;
        u.z = 0;
    }
    const speed = Math.min(room.maxSpeed, room.walkSpeed * share * (run ? 2 : 1));
    //  out to the bounds along u: the floor or the top, or a wall of the
    //  place's shape
    const until = (p, v, lo, hi) => (v > 1e-9 ? (hi - p) / v : v < -1e-9 ? (lo - p) / v : Infinity);
    const flat = Math.abs(u.x) > 1e-9 || Math.abs(u.z) > 1e-9;
    //  a sphere's wall is all round, up and down too
    const wall = isSphere(room.size.shape) ? ballHit(room.size.x / 2, from, u).t : flat ? outlineOf(room.size).hit(from, u).t : Infinity;
    //  and a partition in the way (its doorways let one through)
    const part = flat ? blockHit(room.blocks, from, { x: u.x, z: u.z }) : Infinity;
    const t = Math.max(0, Math.min(wall, part, until(from.y, u.y, lowOf(room.size, room.mode), room.height)));
    return Number.isFinite(t) && t >= 0.01 ? { u, speed, t } : null;
}

//  The way to go when |dir| from |from| goes into something: along it, the
//  nearest way to |dir| that's open, slower the further round it is. Past the
//  end of a thing one only brushes, or a post, sideways until one is clear of
//  it. Something solid is steered along just before one is at it, so one
//  doesn't stop there first; a place's own wall only once at it, as its
//  gates are walked into. |dir| itself where it's open, or nothing near is
//  (walking straight at a wall one stands still)
const SlideSteps = 13;
const SideSteps = 25;
const SlideLeast = 0.15;
//  no slower than this share of one's speed
const SlideSlowest = 0.5;
//  how far sideways one goes to get past an end, and how far on one must
//  then get (metres)
const PastReach = 0.8;
const PastClear = 0.6;
//  (nearly that way will do: along the side of what one passes)
const PastSteps = 8;
//  a way along something that ends within this is a dead end (metres)
const SoonEnds = 1;
//  how long ahead one looks (seconds: longer than between two looks)
const LookAhead = 0.18;
export function slideOf(from, dir, room, run = false) {
    return slide(from, dir, room, run, 0).dir;
}

//  The same, looked at again and again as one goes: it keeps to the side it
//  took, changing it once at most till one has got further on, so one is never
//  sent to and fro
const FurtherOn = 0.5;
const NearBy = 5;
export class Slider {
    constructor() {
        this.forget();
    }

    forget() {
        this.side = 0;
        this.changed = false;
        this.got = -Infinity;
        this.last = null;
    }

    way(from, dir, room, run, now) {
        //  turned well away, or stood off a while: started again
        if (this.last && (now - this.last.now > 1000 || this.last.x * dir.x + this.last.z * dir.z < 0.9 * Math.hypot(this.last.x, this.last.z) * Math.hypot(dir.x, dir.z))) {
            this.forget();
        }
        this.last = { x: dir.x, z: dir.z, now };
        //  how far on one is, the way one wants to go
        const on = (from.x * dir.x + from.z * dir.z) / (Math.hypot(dir.x, dir.z) || 1);
        if (on > this.got + FurtherOn) {
            this.got = on;
            this.side = 0;
            this.changed = false;
        }
        let s = slide(from, dir, room, run, this.side);
        if (s.open) {
            return s.dir;
        }
        if (this.side && !s.side && !this.changed) {
            s = slide(from, dir, room, run, -this.side);
            this.changed = !!s.side;
        }
        this.side = s.side || this.side;
        return s.dir;
    }
}

//  One look: { dir, side, open }, the way to go, which side that is (1, -1,
//  or 0 where one stands), and whether |dir| was open. |only|: that side
//  alone (0: either)
function slide(from, dir, room, run, only) {
    const across = Math.hypot(dir.x, dir.z);
    if (across < 0.1 || (room.fly && Math.abs(dir.y) > 0.1)) {
        return { dir, side: 0, open: true };
    }
    //  only what's near matters to a look (a street has dozens of blocks)
    const near = { ...room, blocks: room.blocks.filter(b => Math.hypot(b.c.x - from.x, b.c.z - from.z) < b.half + b.thick + NearBy) };
    const reach = (p, d) => {
        const h = headingOf(p, d, run, near);
        return h ? h.t : 0;
    };
    const step = (2 * Math.PI) / HeadSteps;
    const way = Math.round(Math.atan2(dir.z, dir.x) / step);
    const turned = k => {
        const size = across * Math.max(SlideSlowest, Math.cos(k * step));
        return { x: Math.cos((way + k) * step) * size, y: 0, z: Math.sin((way + k) * step) * size };
    };
    //  how far one goes along |d| from |p| before |dir| is open again (or a
    //  way within |near| steps of it)
    const past = (p, d, near) => {
        const most = Math.min(PastReach, reach(p, d));
        const size = Math.hypot(d.x, d.z);
        const back = -(d.x * dir.x + d.z * dir.z) / (size * across);
        for (let s = 0.1; s <= most + 1e-9; s += 0.1) {
            const q = { x: p.x + (d.x / size) * s, y: p.y, z: p.z + (d.z / size) * s };
            for (let i = 0; i <= near; i++) {
                //  further on than |p| by that way: not back, then up to
                //  the same thing again
                const least = Math.max(PastClear, (PastClear + back * s) / Math.cos(i * step));
                if (reach(q, turned(i)) >= least || reach(q, turned(-i)) >= least) {
                    return s;
                }
            }
        }
        return Infinity;
    };
    //  how many steps round, to one side or the other, from |p|, up against
    //  it. A way that soon ends (into the corner between a wall and a post
    //  by it) is taken only when there's none out on the other side
    const roundAt = p => {
        let end = 0;
        let open = false;
        for (let k = 1; k <= SideSteps; k++) {
            const corner = !open;
            if (k > SideSteps - 5 && !corner) {
                break;
            }
            const found = [k, -k].filter(w => w !== Math.sign(end) * k && w * only >= 0).map(w => ({ w, t: reach(p, turned(w)) })).filter(f => f.t >= SlideLeast);
            const ends = found.map(f => ({ ...f, s: past(p, turned(f.w), end || corner ? PastSteps : 0) }));
            const out = ends.filter(f => Number.isFinite(f.s)).sort((x, y) => x.s - y.s)[0];
            if (out) {
                return out.w;
            }
            const long = found.filter(f => f.t >= SoonEnds);
            if (long.length && k <= SlideSteps) {
                return 1 === long.length ? long[0].w : 0;
            }
            open = open || long.length > 0;
            if (!end && found.length && !long.length && k <= SlideSteps) {
                end = found[0].w;
            }
        }
        return end;
    };
    const first = headingOf(from, dir, run, room);
    const ahead = Math.max(SlideLeast, (first ? first.speed : room.walkSpeed) * LookAhead);
    if (first && (first.t >= ahead || (first.t >= SlideLeast && blockHit(room.blocks, from, { x: first.u.x, z: first.u.z }) > first.t + 1e-6))) {
        return { dir, side: 0, open: true };
    }
    const k = roundAt(first ? { x: from.x + first.u.x * first.t, y: from.y, z: from.z + first.u.z * first.t } : from);
    for (let i = 1; i < Math.abs(k); i++) {
        if (reach(from, turned(Math.sign(k) * i)) >= ahead) {
            return { dir: turned(Math.sign(k) * i), side: Math.sign(k), open: false };
        }
    }
    return { dir: k ? turned(k) : dir, side: Math.sign(k), open: false };
}

export class OwnWalk {
    //  |posAt|(standing, when): where the hub's word of someone puts them at
    //  a time (ms, the hub's clock): { x, y, z, moving }
    constructor(posAt) {
        this.posAt = posAt;
        this.steps = [];
        this.hub = null;
        this.lead = 0;
        this.answered = null;
        this.off = null;
        this.room = null;
    }

    //  Step |id| sent at |now|: along |dir| (null: a stop), in |room| (as
    //  headingOf takes it). Not where the hub won't take it: in the air, or
    //  a seat, which one must be stood up from first
    sent(id, now, dir, run, room) {
        const s = this.hub;
        if (!s || s.seat || this.inAir(now)) {
            return;
        }
        this.room = room;
        this.steps.push({ id, t: now, dir, run });
    }

    inAir(now) {
        const f = this.hub && this.hub.flight;
        return !!(f && f.length) && now < Date.parse(this.hub.since) + f[f.length - 1].t;
    }

    //  The hub's word |s| of where one is, whenever it may have changed
    heard(s, now) {
        if (s === this.hub) {
            return;
        }
        const was = this.at(now);
        const here = !!s && !!this.hub && s.place === this.hub.place;
        this.hub = s;
        this.off = null;
        if (!here) {
            this.steps = [];
            this.lead = 0;
            this.answered = null;
            return;
        }
        const i = this.steps.findIndex(x => x.id === s.step);
        if (i >= 0) {
            //  how long after it was sent the hub set off: one's own walk
            //  stays that much ahead of the hub's
            this.lead = Math.min(MostLead, Math.max(0, Date.parse(s.since) - this.steps[i].t));
            this.steps.splice(0, i + 1);
            this.answered = s.step;
        } else if (!s.step || s.step !== this.answered) {
            //  moved some other way: by a jump, a click, someone else
            this.lead = 0;
            this.answered = null;
        }
        if (s.seat || (s.flight && s.flight.length)) {
            this.steps = [];
        }
        this.ease(was, now);
    }

    //  from where one was drawn (|was|) to where one is now reckoned to be
    ease(was, now) {
        const is = this.reckon(now);
        const off = was && is ? { x: was.x - is.x, y: was.y - is.y, z: was.z - is.z, t: now } : null;
        this.off = off && Math.hypot(off.x, off.y, off.z) <= Jump ? off : null;
    }

    //  Where one is drawn at |now|; null while the hub hasn't said
    at(now) {
        if (this.steps.length && now - this.steps[0].t > LostMs) {
            const was = this.drawn(now);
            this.steps = this.steps.filter(x => now - x.t <= LostMs);
            this.ease(was, now);
        }
        return this.drawn(now);
    }

    drawn(now) {
        const p = this.reckon(now);
        if (p && this.off) {
            const k = Math.exp(-Math.max(0, now - this.off.t) / EaseMs);
            if (k < 0.01) {
                this.off = null;
            } else {
                return { x: p.x + this.off.x * k, y: p.y + this.off.y * k, z: p.z + this.off.z * k, moving: p.moving || k > 0.1 };
            }
        }
        return p;
    }

    //  the hub's word, and each step since not answered yet
    reckon(now) {
        if (!this.hub) {
            return null;
        }
        const first = this.steps[0];
        let p = this.posAt(this.hub, (first ? first.t : now) + this.lead);
        this.steps.forEach((s, i) => {
            const next = this.steps[i + 1];
            const h = s.dir && headingOf(p, s.dir, s.run, this.room);
            const far = h ? h.speed * (Math.max(0, (next ? next.t : now) - s.t) / 1000) : 0;
            const go = h ? Math.min(h.t, far) : 0;
            p = h ? { x: p.x + h.u.x * go, y: p.y + h.u.y * go, z: p.z + h.u.z * go, moving: far < h.t } : { x: p.x, y: p.y, z: p.z, moving: false };
        });
        return p;
    }
}

//  The hub's clock against this one, from the times its messages say: each
//  comes a little late, by however long it was on its way, so the least late
//  of the last minute's is the nearest. (Going by each one as it came made
//  everyone walking jump a little with every message)
export class HubClock {
    constructor() {
        this.heard = [];
        this.offset = 0;
    }

    //  a message saying |told|, come at |now| (this device's clock), both ms
    hear(told, now) {
        const by = told - now;
        this.heard = this.heard.filter(h => now - h.at < 60_000 && now >= h.at && h.by > by);
        this.heard.push({ at: now, by });
        this.offset = this.heard[0].by;
        return this.offset;
    }
}
