//  A room's data connections as every view draws them (resource_node.md
//  §1.2), without three.js: each node's colour, each wire's, and where the
//  room's node interface is. The 3D view's wires (space_wires.js) and the
//  map's (map_page.ts) both use these, so a wire is the same colour and
//  ends at the same place in both.

import { outlineOf } from './room_shape.js';

//  Colours from the owner's cyberpunk palette (Color Hex's Cyberpunk, 2026-12-14):
//  the hub's own its neon mint; boards' and other hubs' nodes its cyan,
//  cobalt and violet; people's its magenta, and an orange beside it (the
//  palette has none). Reds are kept for trouble (a broken link, say), so
//  no node is one
const Boards = [0x00b8ff, 0x001eff, 0xbd00ff];
const People = [0xd600ff, 0xff9f00];
export const HubColour = 0x00ff9f;
export const White = 0xffffff;
//  a seat's link to its game (no node's): a soft gold
export const SeatColour = 0xe8c547;
//  a terminal's to its screen, when its cable has no colour of its own (the
//  cable's, space_cables.js)
export const CastColour = 0x35d6ff;

//  sRGB and linear (three.js's own sums, so these match its colours)
const toLinear = c => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
const toSrgb = c => (c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055);
const channels = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(c => toLinear(c / 255));
const hexOf = rgb => rgb.map(c => Math.max(0, Math.min(255, Math.round(toSrgb(Math.max(0, Math.min(1, c))) * 255)))).reduce((a, c) => (a << 8) | c, 0);
function hslOf([r, g, b]) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (min + max) / 2;
    if (min === max) {
        return { h: 0, s: 0, l };
    }
    const d = max - min;
    const s = l <= 0.5 ? d / (max + min) : d / (2 - max - min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h / 6, s, l };
}
function hue(p, q, t) {
    t = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * 6 * (2 / 3 - t) : p;
}
function fromHsl(h, s, l) {
    if (0 === s) {
        return [l, l, l];
    }
    const p = l <= 0.5 ? l * (1 + s) : l + s - l * s;
    const q = 2 * l - p;
    return [hue(q, p, h + 1 / 3), hue(q, p, h), hue(q, p, h - 1 / 3)];
}

//  A node's colour (0xrrggbb), from its id and whose it is (|of|: hub,
//  board or person): the same in every room and every view
export function nodeHex(id, of) {
    if (!id || 'hub' === id) {
        return HubColour;
    }
    let h = 7;
    for (let i = 0; i < id.length; i++) {
        h = (h * 31 + id.charCodeAt(i)) >>> 0;
    }
    //  one of its kind's, lighter or darker by the id, so nodes of a kind
    //  differ (cobalt lifted, to be seen against a dark room)
    const list = 'hub' === of ? [HubColour] : 'person' === of || id.startsWith('person:') ? People : Boards;
    const hsl = hslOf(channels(list[h % list.length]));
    const light = Math.max(0.4, hsl.l) + (((h >>> 8) % 5) - 2) * 0.05;
    return hexOf(fromHsl(hsl.h, hsl.s, Math.min(0.7, Math.max(0.38, light))));
}

//  A link's nodes: a node terminal's, or the one driving a thing
export const linkNodes = link => link.nodes || (link.node ? [link.node] : []);

//  A wire's colour (0xrrggbb): its node's; a node terminal's opening
//  several, white; a seat's, gold; a cast's, its terminal's cable's
export function wireHex(link) {
    if ('seat' === link.kind) {
        return SeatColour;
    }
    if ('cast' === link.kind) {
        return /^#[0-9a-f]{6}$/i.test(link.colour || '') ? parseInt(link.colour.slice(1), 16) : CastColour;
    }
    const nodes = linkNodes(link);
    return 1 === nodes.length ? nodeHex(nodes[0], link.of) : White;
}
export const cssColour = hex => '#' + hex.toString(16).padStart(6, '0');

//  What a wire is, in a few words (the Debug view's label)
export function wireWords(link) {
    if ('seat' === link.kind) {
        return 'seat' + (link.side ? ': ' + link.side : '');
    }
    if ('cast' === link.kind) {
        return 'cast' + (link.streaming ? ', streaming' : '');
    }
    if ('serve' === link.kind) {
        return 'games and saves' + (link.streaming ? ', in use' : '');
    }
    if ('terminal' === link.kind) {
        return 'terminal: ' + linkNodes(link).join(', ');
    }
    return 'data: ' + (link.node || '?') + (link.streaming ? ', streaming' : '') + (link.busy ? ', busy ' + link.busy : '');
}

//  A spot on a zone's wall (room_shape.js): where, and which way the wall
//  faces (the y rotation facing into the room)
const wallAt = (zone, wall, at) => {
    const s = outlineOf(zone.layout.size).spot(wall, at);
    return { x: s.x, z: s.z, turn: s.turn };
};

//  A gate's middle on its wall, and which way the wall faces
export function gateFrame(zone, g) {
    return wallAt(zone, g.wall, g.at);
}

//  A room's ways through, as points on its floor: its exits, portals and gates
export function waysOf(zone) {
    const spots = (zone.layout && zone.layout.spots) || {};
    return [
        ...(zone.exits || []).map(x => spots['exit:' + x.name]),
        ...(zone.portals || []).map(p => spots['portal:' + p.name]),
        ...(zone.gates || []).map(g => gateFrame(zone, g)),
    ].filter(Boolean);
}

//  Where a room's node interface is: the middle of a wall clear of its ways
//  through (|ways|, points on the floor), the one nearest the things wired
//  to it (|things|), else the wall farthest from the ways; at half the
//  walls' height, and which way that wall faces; moved along the wall to
//  the nearest place clear of what's on it (|others|: a sign, say)
export const ClearOfWays = 2;
const ClearOfThings = 1.2;
export function ifaceSpot(zone, ways, wallHeight, things = [], others = []) {
    const wall = pick(zone, ways, things);
    const half = outlineOf(zone.layout.size).halfOf(wall.wall) - 1;
    for (let d = 0; d <= half; d += 0.5) {
        for (const at of d ? [d, -d] : [0]) {
            const p = wallAt(zone, wall.wall, at);
            if (others.every(o => Math.hypot(o.x - p.x, o.z - p.z) >= ClearOfThings)) {
                return { ...p, y: wallHeight / 2 };
            }
        }
    }
    const { x, z, turn } = wall;
    return { x, z, turn, y: wallHeight / 2 };
}

//  The middle of each wall the room's shape has
function pick(zone, ways, things) {
    const mids = outlineOf(zone.layout.size).walls.map(w => ({ ...wallAt(zone, w, 0), wall: w }));
    const clear = mids.filter(m => ways.every(w => Math.hypot(w.x - m.x, w.z - m.z) >= ClearOfWays));
    if (clear.length && things.length) {
        const cx = things.reduce((a, t) => a + t.x, 0) / things.length;
        const cz = things.reduce((a, t) => a + t.z, 0) / things.length;
        const by = m => Math.hypot(cx - m.x, cz - m.z);
        return clear.reduce((a, m) => (by(m) < by(a) ? m : a));
    }
    let best = mids[0];
    let far = -1;
    for (const m of mids) {
        const near = ways.length ? Math.min(...ways.map(w => Math.hypot(w.x - m.x, w.z - m.z))) : Infinity;
        if (near > far + 0.01) {
            far = near;
            best = m;
        }
    }
    return best;
}
