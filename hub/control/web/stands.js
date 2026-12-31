//  How a thing under another stands from it, and where that is in the place
//  (build_tree.md, step 2): a lamp under its desk goes where the desk goes,
//  turns and leans with it.
//
//  Shared by the hub (building_under.ts: what's kept) and the 3D view (what's
//  drawn while the desk is dragged): a plain module the browser runs as it is.
//
//  A stand: { at: { x, y, z }, facing, tilt? }, facing in degrees clockwise
//  from north, tilt { forward, side } in degrees.

const rad = d => (d * Math.PI) / 180;
const deg = r => (r * 180) / Math.PI;

export const leans = t => !!t && !!(t.forward || t.side);

//  A turn is nine numbers, row by row. Turned as views turn it
//  (space_people.js): about up, then leaned forward, then to the side
function turnOf(yaw, tilt) {
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const [cx, sx] = [Math.cos(rad(tilt?.forward ?? 0)), Math.sin(rad(tilt?.forward ?? 0))];
    const [cz, sz] = [Math.cos(rad(tilt?.side ?? 0)), Math.sin(rad(tilt?.side ?? 0))];
    return [cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx];
}
const back = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const times = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
const turned = (m, v) => ({
    x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
    y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
    z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
});

//  The way round and the lean |m| is
function readTurn(m) {
    const s = Math.max(-1, Math.min(1, -m[5]));
    if (Math.abs(s) > 0.999999) {
        //  straight down or up: the lean to the side is part of the way round
        return { yaw: Math.atan2(-m[6], m[0]), tilt: { forward: deg(Math.asin(s)), side: 0 } };
    }
    return { yaw: Math.atan2(m[2], m[8]), tilt: { forward: deg(Math.asin(s)), side: deg(Math.atan2(m[3], m[4])) } };
}
const yawOf = facing => Math.PI - rad(facing);

//  |tilt| to be spread into a stand: nothing where it's none
export const tilted = tilt => (tilt && (Math.abs(tilt.forward) > 1e-9 || Math.abs(tilt.side) > 1e-9) ? { tilt } : {});

//  Where |thing| stands from |top|: |at| metres in that one's own frame (x to
//  its right, y up, z ahead), |facing| clockwise from the way it faces, |tilt|
//  its lean from there; never rounded
export function standsFrom(top, thing) {
    const m = back(turnOf(yawOf(top.facing), top.tilt));
    const v = turned(m, { x: thing.at.x - top.at.x, y: thing.at.y - top.at.y, z: thing.at.z - top.at.z });
    //  (a model faces +z, so its right is -x)
    const at = { x: -v.x, y: v.y, z: v.z };
    if (!leans(top.tilt)) {
        return { at, facing: thing.facing - top.facing, ...tilted(thing.tilt) };
    }
    const q = readTurn(times(m, turnOf(yawOf(thing.facing), thing.tilt)));
    return { at, facing: -deg(q.yaw), ...tilted(q.tilt) };
}

//  Where what stands |u| from |top| is in the place
export function standsAt(top, u) {
    const m = turnOf(yawOf(top.facing), top.tilt);
    const v = turned(m, { x: -u.at.x, y: u.at.y, z: u.at.z });
    const at = { x: top.at.x + v.x, y: top.at.y + v.y, z: top.at.z + v.z };
    if (!leans(top.tilt)) {
        return { at, facing: top.facing + u.facing, ...tilted(u.tilt) };
    }
    const q = readTurn(times(m, turnOf(-rad(u.facing), u.tilt)));
    return { at, facing: 180 - deg(q.yaw), ...tilted(q.tilt) };
}
