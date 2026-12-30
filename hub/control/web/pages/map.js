//  The script of the map of the common space (src/map_page.ts), and of the
//  world's frame around it: the live connection, the flat map, the lists
//  and panels, building, moving, voice, and what the 3D view and others'
//  views are given (window.hubMap). Served at /space/map.js, after what the
//  hub knows (|hubGiven|: page_script.ts) and web/pages/room_sound.js.
//  This file: its values and words. The rest, after it and in this order
//  (src/map_page.ts), share them, each about one thing: map_*.js.

var SpaceVersion = hubGiven.spaceVersion;
var SimplifiedNote = hubGiven.simplifiedNote;
//  each kind's size box when a thing has none of its own (5b)
var KindSizes = hubGiven.kindSizes, MaxAnchors = hubGiven.maxAnchors, Colours = hubGiven.colours, GrabAhead = hubGiven.grabAhead;
var NS = 'http://www.w3.org/2000/svg';
var W = 800, H = 520, MaxNames = 3;
var byId = function (id) { return document.getElementById(id); };
var svg = byId('map'), list = byId('space-list'), status = byId('map-status');
var state = null, you = null, base = null, ws = null, retries = 0, stopped = false, ended = false, retryTimer = null;
//  the place a watcher chose to look at (someone in the world sees theirs)
var chosen = null;
//  boards opened from this page: { name, win }, the latest last
var opened = [];
//  The map's words kept readable when it's drawn small (a phone): their
//  sizes are in the map's own units, so scaled up as the map is scaled
//  down, to about 95% of their size on screen, at most 2.6 times
function textScale() {
    var w = svg.getBoundingClientRect().width;
    if (w > 0) { svg.style.setProperty('--mt', String(Math.min(2.6, Math.max(1, 0.95 * W / w)).toFixed(2))); }
}
if (window.ResizeObserver) { new ResizeObserver(textScale).observe(svg); }

function setStatus(text) {
    status.textContent = text;
    //  (the page can't be seen in a headset: said there)
    if (headset && text) { headset.say(text); }
}
function el(name, attrs, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) { e.setAttribute(k, String(attrs[k])); }
    if (text !== undefined) { e.textContent = text; }
    return e;
}
//  a look's picture for the map (build_asset_levels step 5): from the
//  hub's own address only; null where its maker gave none
function iconOf(e) {
    var u = e && e.model && e.model.icon && e.model.icon.url;
    return 'string' === typeof u && /^\/assets\/[0-9a-f]{64}$/.test(u) ? u : null;
}
function iconImage(href, x, y, size) {
    return el('image', { class: 'icon', href: href, x: x - size / 2, y: y - size / 2, width: size, height: size, preserveAspectRatio: 'xMidYMid meet' });
}
function html(name, text, cls) {
    var e = document.createElement(name);
    if (text !== undefined) { e.textContent = text; }
    if (cls) { e.className = cls; }
    return e;
}
function clip(text, n) { return text.length > n ? text.slice(0, n - 1) + '…' : text; }

//  Live objects' values, as words and a symbol: the weather type's WMO
//  codes, by the lowest code of each kind
var Skies = [
    [0, 'clear', '☀', '☾'], [1, 'mainly clear', '\u{1F324}', '☾'], [2, 'partly cloudy', '⛅', '☁'],
    [3, 'overcast', '☁', '☁'], [45, 'fog', '\u{1F32B}', '\u{1F32B}'], [51, 'drizzle', '\u{1F326}', '\u{1F327}'],
    [61, 'rain', '\u{1F327}', '\u{1F327}'], [71, 'snow', '❄', '❄'], [80, 'showers', '\u{1F326}', '\u{1F327}'],
    [85, 'snow showers', '\u{1F328}', '\u{1F328}'], [95, 'thunderstorm', '⛈', '⛈']
];
function sky(v) {
    if ('number' !== typeof v.code) { return null; }
    var found = null;
    Skies.forEach(function (s) { if (v.code >= s[0]) { found = s; } });
    return found && { words: found[1], symbol: false === v.isDay ? found[3] : found[2] };
}
var units = 'c';
try { units = 'f' === localStorage.getItem('hub-units') ? 'f' : 'c'; } catch (e) { /* none kept */ }
//  the 3D view's detail (debug, low, medium, high), kept here for it
var detail3d = null;
try { detail3d = localStorage.getItem('hub-detail-3d'); } catch (e) { /* none kept */ }
//  and its Wires switch (resource_node.md §1.2)
var wires3d = false;
try { wires3d = '1' === localStorage.getItem('hub-wires-3d'); } catch (e) { /* none kept */ }
//  kept for both views: the map beside the 3D view draws them too
function setWires(on) {
    wires3d = !!on;
    try { localStorage.setItem('hub-wires-3d', on ? '1' : '0'); } catch (e) { /* this page only */ }
    mapTools();
    if (state) { draw(); }
}
//  when the 3D view's frames were slow enough here that it stepped down
//  to Low, kept on this device a month: after two, it starts there. A
//  Detail the person picks clears it
var SlowKept = 30 * 24 * 3600 * 1000;
function slowTimes() {
    try {
        var had = JSON.parse(localStorage.getItem('hub-detail-slow') || '[]'), now = Date.now();
        return Array.isArray(had) ? had.filter(function (t) { return 'number' === typeof t && t <= now && now - t < SlowKept; }) : [];
    } catch (e) { return []; }
}
function detailFound() { return slowTimes().length >= 2 ? 'low' : null; }
function foundSlow() {
    try { localStorage.setItem('hub-detail-slow', JSON.stringify(slowTimes().concat(Date.now()).slice(-2))); } catch (e) { /* none kept */ }
}
function setDetail(d) {
    var was = detail3d;
    if ('debug' === d && 'debug' !== was) { detailBefore = was; }
    detail3d = d;
    try { localStorage.removeItem('hub-detail-slow'); } catch (e) { /* none kept */ }
    try { if (d) { localStorage.setItem('hub-detail-3d', d); } else { localStorage.removeItem('hub-detail-3d'); } } catch (e) { /* this page only */ }
    mapTools();
    if (state && ('debug' === was) !== ('debug' === d)) { draw(); }
}
//  the map's own Wires, and Debug beside the views (the 3D view's Detail:
//  Debug), for both; Debug
//  off puts back the detail chosen before it, else none (the 3D view's
//  own choice)
var detailBefore = null;
function mapTools() {
    var w = byId('map-wires'), d = byId('map-debug');
    if (w) { w.setAttribute('aria-pressed', wires3d ? 'true' : 'false'); }
    if (d) { d.setAttribute('aria-pressed', 'debug' === detail3d ? 'true' : 'false'); }
}
//  the wires' colours and where the room's node interface is, as the
//  3D view has them (web/wire_plan.js): fetched when first drawn
var wirePlan = null, wirePlanAsked = false;
//  a place's shape (web/room_shape.js), fetched when a place not a
//  rectangle is first drawn; a rectangle's walls are worked out here
var roomShape = null, roomShapeAsked = false;
function shaped(zone) {
    var size = zone && zone.layout && zone.layout.size;
    if (!size || !size.shape || 'rectangle' === size.shape) { return null; }
    if (!roomShape) {
        if (!roomShapeAsked) {
            roomShapeAsked = true;
            import('/web/room_shape.js').then(function (m) { roomShape = m; draw(); }).catch(function () { roomShapeAsked = false; });
        }
        return null;
    }
    return roomShape.outlineOf(size);
}
//  A spot |at| along a place's |wall| from its middle, and the wall's
//  outward normal |n| and its way along |t|; null until its shape is here
function wallSpot(zone, wall, at) {
    var size = zone.layout.size, o = shaped(zone);
    if (o) { return o.has(wall) ? o.spot(wall, at) : null; }
    if (size.shape && 'rectangle' !== size.shape) { return null; }
    var hx = size.x / 2, hz = size.z / 2;
    var p = 'north' === wall ? { x: at, z: -hz, n: { x: 0, z: -1 } } : 'south' === wall ? { x: at, z: hz, n: { x: 0, z: 1 } }
        : 'east' === wall ? { x: hx, z: at, n: { x: 1, z: 0 } } : 'west' === wall ? { x: -hx, z: at, n: { x: -1, z: 0 } } : null;
    if (p) { p.t = { x: -p.n.z, z: p.n.x }; }
    return p;
}
function wiresShown() { return wires3d || 'debug' === detail3d; }
//  A room's wires on the map (resource_node.md §1.2), under what's in
//  it: from each wired thing (|placed|: where each was drawn, by id) to
//  the room's node interface, a mark on its wall, or to what it's wired
//  to (a person's deck, a game's table); named at Debug
function drawWires(g, zone, placed) {
    if (!wiresShown() || !state.links) { return; }
    if (!wirePlan) {
        if (!wirePlanAsked) {
            wirePlanAsked = true;
            import('/web/wire_plan.js').then(function (m) { wirePlan = m; draw(); }).catch(function () { wirePlanAsked = false; });
        }
        return;
    }
    var P = wirePlan, debug = 'debug' === detail3d, here = [];
    state.links.forEach(function (l) { if (l.zone === zone.id) { here.push(l); } });
    if (!here.length) { return; }
    //  the interface's place, worked out as the 3D view does: by all
    //  that's wired to it, clear of the ways through and what's built
    var others = [];
    state.entities.forEach(function (t) { if ('built' === t.type && t.zone === zone.id && t.at) { others.push(t.at); } });
    var things = here.map(function (l) { return placed[l.from]; }).filter(Boolean).map(function (p) { return p.m; });
    //  (kept inside the map: a wall may be its very edge)
    var iq = project(zone, P.ifaceSpot(zone, P.waysOf(zone), 0, things, others));
    iq = { x: Math.max(8, Math.min(W - 8, iq.x)), y: Math.max(8, Math.min(H - 8, iq.y)) };
    var layer = el('g', { class: 'wires' }), toIface = false;
    here.forEach(function (l) {
        var a = placed[l.from], iface = /^iface:/.test(l.to), b = iface ? { q: iq } : placed[l.to];
        if (!a || !b) { return; }
        toIface = toIface || iface;
        var colour = P.cssColour(P.wireHex(l)), words = P.wireWords(l);
        var line = el('line', { class: l.kind || 'data', x1: a.q.x, y1: a.q.y, x2: b.q.x, y2: b.q.y, style: 'stroke:' + colour });
        line.appendChild(el('title', {}, nearName(zone, l.from) + ' to ' + (iface ? 'the room’s node interface' : nearName(zone, l.to)) + ': ' + words));
        layer.appendChild(line);
        if (debug) {
            //  left of the wire, clear of the names to the right of things
            layer.appendChild(el('text', { x: (a.q.x + b.q.x) / 2 - 8, y: (a.q.y + b.q.y) / 2 + 4, 'text-anchor': 'end', style: 'fill:' + colour }, words));
        }
    });
    if (toIface) {
        var mark = el('circle', { class: 'iface', cx: iq.x, cy: iq.y, r: 6 });
        mark.appendChild(el('title', {}, 'The room’s node interface: every node with something here meets the room here'));
        layer.appendChild(mark);
    }
    g.insertBefore(layer, g.firstChild);
}
//  the 3D view's background: 'light' or 'dark', or '' for the page's own
var backdrop3d = '';
try { backdrop3d = localStorage.getItem('hub-backdrop-3d') || ''; } catch (e) { /* none kept */ }
//  the labels in both views (H44 follow-up, 2026-12-18): All, Nearby
//  (in 3D, those within 10 m; on the map, all), People only, or Off,
//  in turn with the labels key (L); and their size in 3D. Kept on this
//  device, as the view's other settings
var LabelModes = ['all', 'near', 'people', 'off'];
var LabelNames = { all: 'All', near: 'Nearby', people: 'People only', off: 'Off' };
var labelsMode = 'all', labelSize = 'm';
try {
    var keptLabels = localStorage.getItem('hub-labels'), keptSize = localStorage.getItem('hub-label-size');
    if (LabelModes.indexOf(keptLabels) >= 0) { labelsMode = keptLabels; }
    if (['s', 'm', 'l'].indexOf(keptSize) >= 0) { labelSize = keptSize; }
} catch (e) { /* none kept */ }
function temperature(v, rounded) {
    if ('number' !== typeof v.temperature) { return ''; }
    var t = 'f' === units ? v.temperature * 9 / 5 + 32 : v.temperature;
    return (rounded ? Math.round(t) : Math.round(t * 10) / 10) + ('f' === units ? '°F' : '°C');
}
//  Numbers as the viewer's language writes them; |short|, as 1.2K
function num(n, short) {
    try {
        return new Intl.NumberFormat(undefined, short ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 }).format(n);
    } catch (e) { return String(n); }
}
//  where a gauge's value is in its range, 0 to 1
function share(v) {
    var min = 'number' === typeof v.min ? v.min : 0, max = 'number' === typeof v.max ? v.max : 100;
    return 'number' === typeof v.value && max > min ? Math.min(1, Math.max(0, (v.value - min) / (max - min))) : null;
}
//  One type's values in words (build_value_types.md §2.1)
function words(kind, v) {
    var parts = [], w;
    if ('weather' === kind) {
        var s = sky(v);
        if (s) { parts.push(s.words); }
        if (temperature(v)) { parts.push(temperature(v)); }
    } else if ('counter' === kind) {
        if ('number' === typeof v.value) {
            parts.push((v.label ? v.label + ' ' : '') + num(v.value) + (v.unit ? ' ' + v.unit : ''));
        }
    } else if ('status' === kind) {
        w = [v.text, v.state && 'neutral' !== v.state ? '(' + v.state + ')' : ''].filter(Boolean).join(' ');
        if (w) { parts.push(w); }
    } else if ('gauge' === kind) {
        if (null !== share(v)) {
            parts.push((v.label ? v.label + ' ' : '') + num(v.value) + (v.unit ? ' ' + v.unit : '') +
                ' of ' + num('number' === typeof v.min ? v.min : 0) + ' to ' + num('number' === typeof v.max ? v.max : 100));
        }
    } else if ('price' === kind) {
        if ('number' === typeof v.amount) {
            w = (v.label ? v.label + ' ' : '') + num(v.amount) + (v.currency ? ' ' + v.currency : '');
            if ('number' === typeof v.change) {
                w += ', ' + (v.change < 0 ? 'down ' : 'up ') + num(Math.abs(v.change)) + '%' + (v.period ? ' over ' + v.period : '');
            }
            parts.push(w);
        }
    } else if ('chess' === kind) {
        if (v.white || v.black) {
            parts.push((v.white || 'no one') + ' (white) against ' + (v.black || 'no one') + ' (black)');
        }
        if ('number' === typeof v.moves && v.moves > 0) { parts.push(num(v.moves) + (1 === v.moves ? ' move made' : ' moves made')); }
    }
    return parts;
}
//  A board's own type's values in words (build_board_types.md §4): each
//  field set, its label, value and unit, in the type's order
//  |short|, for a badge: numbers as 1.2K, a time as its hour and minute
function fieldText(f, x, short) {
    if ('boolean' === typeof x) { return x ? 'yes' : 'no'; }
    if ('number' === typeof x) { return num(x, short) + (f.unit ? ' ' + f.unit : ''); }
    if (/^\d{4}-\d\d-\d\dT/.test(x)) {
        return short ? new Date(x).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date(x).toLocaleString();
    }
    return String(x);
}
function boardWords(t, v) {
    return (t.fields || []).filter(function (f) { return undefined !== v[f.name]; }).map(function (f) {
        return f.label + ' ' + fieldText(f, v[f.name]);
    });
}
//  An object's values as a sentence, for its badge's title and the list:
//  each of its types, the first first
function describe(o) {
    //  a built thing: as the hub says it
    if ('built' === o.type) { return [o.said || o.title, o.description || ''].join(' ').trim(); }
    //  one not run here (static, or waiting for its board's compute):
    //  why, in place of its values
    if (o.note) { return o.title + ': ' + o.note; }
    var parts = o.boardType ? boardWords(o.boardType, o.values || {}) : words(o.kind, o.values || {});
    var others = o.boardTypes || {};
    //  a shared type a board type shows as is said in the board type's
    //  own words already (build_board_types.md §8)
    var said = [o.boardType].concat(Object.keys(others).map(function (k) { return others[k]; }))
        .map(function (t) { return t && t.showsAs; }).filter(Boolean);
    (o.kinds || []).slice(1).forEach(function (k) {
        if (others[k]) { parts = parts.concat(boardWords(others[k], (o.more || {})[k] || {})); }
        else if (said.indexOf(k) < 0) { parts = parts.concat(words(k, (o.more || {})[k] || {})); }
    });
    var text = o.title + (parts.length ? ': ' + parts.join(', ') : ': no reading yet');
    if (o.stale && o.updatedAt) { text += ' (not updated since ' + new Date(o.updatedAt).toLocaleString() + ')'; }
    var credit = (o.look && o.look.credit || []).map(function (c) { return c.text; }).join('; ');
    return credit ? text + '. ' + credit : text;
}
//  An object's badge, for its first type: a symbol, twice the size of
//  its text (its class giving a status's colour), the text, and a
//  gauge's bar
//  a mob not run here, said so after its name
function still(o) { return o.note ? ('waiting' === o.runs ? ' (waiting)' : ' (static)') : ''; }
function badgeParts(o) {
    if (o.note) { return { symbol: '', text: 'waiting' === o.runs ? 'Waiting' : 'Static' }; }
    var v = o.values || {};
    //  a board type that shows as a shared type has that type's badge
    var as = o.boardType && o.boardType.showsAs;
    if (as && o.more && o.more[as]) {
        return badgeParts({ title: o.title, kind: as, values: o.more[as] });
    }
    if ('weather' === o.kind) {
        var s = sky(v);
        return { symbol: s ? s.symbol : '', text: temperature(v, true) || (s ? '' : '…') };
    }
    if ('counter' === o.kind && 'number' === typeof v.value) {
        return { symbol: '', text: clip(num(v.value, true) + (v.unit ? ' ' + v.unit : ''), 9) };
    }
    if ('status' === o.kind && (v.text || v.state)) {
        return { symbol: '●', cls: v.state || 'neutral', text: clip(v.text || v.state, 6) };
    }
    if ('gauge' === o.kind && null !== share(v)) {
        return { symbol: '', text: clip(num(v.value, true) + (v.unit ? ' ' + v.unit : ''), 9), bar: share(v) };
    }
    if ('price' === o.kind && 'number' === typeof v.amount) {
        var move = 'number' === typeof v.change && v.change ? v.change : 0;
        return { symbol: move > 0 ? '▲' : move < 0 ? '▼' : '', cls: move > 0 ? 'good' : move < 0 ? 'bad' : '', small: true, text: clip(num(v.amount, true), 7) };
    }
    if ('chess' === o.kind && v.state) {
        var side = 'black' === v.turn ? 'Black' : 'White';
        var said = { waiting: 'Open', playing: side, check: side + '+', checkmate: 'Mate', stalemate: 'Draw', draw: 'Draw',
            resigned: '0-1' === v.result ? '0–1' : '1–0', timeout: '0-1' === v.result ? '0–1' : '1–0' }[v.state];
        return { symbol: '♞', cls: 'check' === v.state ? 'warning' : '', text: said || '…' };
    }
    if (o.boardType) {
        var first = (o.boardType.fields || []).filter(function (f) { return undefined !== v[f.name]; })[0];
        if (first) { return { symbol: '', text: clip(fieldText(first, v[first.name], true), 9) }; }
    }
    return { symbol: '', text: o.kind && Object.keys(v).length ? clip(o.title, 8) : '…' };
}
//  The grid look (build_object_actions.md §6.3): a board drawn from an
//  object's values. A chess position's squares from its FEN, rank 8
//  first and a to h, '' where empty; null if it isn't one
var FenRe = /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8} [wb] /;
function gridSquares(o) {
    var v = o.values || {};
    if ('chess' !== o.kind || 'string' !== typeof v.board || !FenRe.test(v.board)) { return null; }
    var out = [], ranks = v.board.split(' ')[0].split('/');
    for (var i = 0; i < 8; i++) {
        var row = [];
        ranks[i].split('').forEach(function (c) {
            if (/\d/.test(c)) { for (var n = 0; n < +c; n++) { row.push(''); } } else { row.push(c); }
        });
        if (8 !== row.length) { return null; }
        out = out.concat(row);
    }
    return out;
}
function isGrid(o) { return !!(o.look && 'grid' === o.look.kind && gridSquares(o)); }
function squareName(i) { return 'abcdefgh'.charAt(i % 8) + (8 - Math.floor(i / 8)); }
//  the squares of a move said as e2e4, by index
function moveSquares(text) {
    var m = /^([a-h])([1-8])([a-h])([1-8])/.exec(text || '');
    if (!m) { return []; }
    return [(8 - m[2]) * 8 + 'abcdefgh'.indexOf(m[1]), (8 - m[4]) * 8 + 'abcdefgh'.indexOf(m[3])];
}
var PieceGlyphs = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
var PieceNames = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
function isWhite(c) { return !!c && c !== c.toLowerCase(); }
function squareSaid(squares, i) {
    var c = squares[i];
    return squareName(i) + (c ? ', ' + (isWhite(c) ? 'white ' : 'black ') + PieceNames[c.toLowerCase()] : '');
}
//  a drag from one square to another as the chessboard takes it,
//  e2e4: a pawn reaching the last rank becomes |promote| (q, r, b, n)
function moveText(squares, from, to, promote) {
    var c = squares[from];
    if (!c || from === to) { return null; }
    var last = 'P' === c ? to < 8 : 'p' === c ? to >= 56 : false;
    return squareName(from) + squareName(to) + (last ? promote || 'q' : '');
}
//  a game's moves, numbered from where its record starts: "1. e4 e5 2. Nf3"
function movesText(v) {
    var moves = 'string' === typeof v.history ? v.history.split(' ').filter(Boolean) : [];
    var from = 'string' === typeof v.from ? v.from.split(' ') : null;
    var n = from ? Math.max(1, +from[5] || 1) : 1, blackFirst = !!from && 'b' === from[1], out = [];
    for (var i = 0; i < moves.length;) {
        if (blackFirst) {
            out.push(n + '... ' + moves[i]);
            i++;
            blackFirst = false;
        } else {
            out.push(n + '. ' + moves[i] + (moves[i + 1] ? ' ' + moves[i + 1] : ''));
            i += 2;
        }
        n++;
    }
    return out.join(' ');
}
//  a time left as a clock shows it, 4:05 or 1:02:03, a part second
//  counting as one
function clockText(ms) {
    var s = Math.ceil(Math.max(0, ms) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
}
//  a chessboard's clocks at |now|: "White 4:05 (running) · Black 5:00",
//  or '' without one
function clocksText(v, now) {
    if ('number' !== typeof v.whiteClock || 'number' !== typeof v.blackClock) { return ''; }
    var since = 'string' === typeof v.clockSince ? Date.parse(v.clockSince) : NaN;
    var running = isFinite(since) ? ('black' === v.turn ? 'black' : 'white') : null;
    var gone = running ? Math.max(0, now - since) : 0;
    var side = function (name, left) {
        return (name === 'white' ? 'White ' : 'Black ') + clockText(left - (running === name ? gone : 0)) + (running === name ? ' (running)' : '');
    };
    return side('white', v.whiteClock) + ' · ' + side('black', v.blackClock);
}
