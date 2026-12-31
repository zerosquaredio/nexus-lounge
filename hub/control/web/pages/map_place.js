//  What moves on the map: people, mobs and things carried, where each is now,
//  and the lists of them; clicks on it.
//  Part of the map's script (map.js says how they go together).

//  how a globe draws its satellites' heights now: as switched in play,
//  else as its builders set
function satHeightsOf(o) { return (o.play && o.play.heights) || o.heights || 'true'; }
function touchy(e) { return !!e && ('touch' === e.pointerType || 'pen' === e.pointerType); }
function pressable(node, go, use) {
    var at = 0, used = false;
    node.addEventListener('pointerdown', function () { at = Date.now(); used = false; });
    node.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        e.stopPropagation();
        //  a held finger: used when it lifts (the click)
        if (touchy(e)) { return; }
        used = true;
        use(e);
    });
    node.addEventListener('click', function (e) {
        e.stopPropagation();
        if (used) { used = false; return; }
        if (at && Date.now() - at >= HoldMs) { use(e); } else { go(e); }
    });
    node.addEventListener('keydown', function (e) {
        if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); e.stopPropagation(); use(e); }
    });
}
//  no browser menu on a held finger or a right-click anywhere on the map
svg.addEventListener('contextmenu', function (e) { e.preventDefault(); });
//  someone: go walks up to them; use (they've nothing to open) faces them
function pressPerson(node, id) {
    node.setAttribute('data-person', id);
    pressable(node, function () { send('approach', { near: id }); }, function () { send('face', { toward: id }); });
}
//  A small point at the edge of a marker (|r| from its middle), the way
//  it faces (facing.md): degrees clockwise from north, north up
function pointer(q, r, facing, cls) {
    var a = facing * Math.PI / 180, sx = Math.sin(a), sy = -Math.cos(a);
    var tip = { x: q.x + sx * (r + 6), y: q.y + sy * (r + 6) };
    var bx = q.x + sx * (r + 1), by = q.y + sy * (r + 1);
    var pts = [tip.x, tip.y, bx - sy * 4, by + sx * 4, bx + sy * 4, by - sx * 4].map(function (n) { return Math.round(n * 10) / 10; });
    return el('polygon', { class: 'facing' + (cls || ''), points: pts.slice(0, 2).join(',') + ' ' + pts.slice(2, 4).join(',') + ' ' + pts.slice(4).join(',') });
}
//  metres to the map's units: the room fills the map, or in build mode
//  three quarters of it, so its corner can be dragged out to grow it
function scaleOf(zone) {
    var l = zone.layout;
    return Math.min(W / l.size.x, H / l.size.z) * (building.on ? 0.75 : 1);
}
function project(zone, p) {
    var l = zone.layout, s = scaleOf(zone);
    return { x: W / 2 + p.x * s, y: H / 2 + p.z * s };
}
//  Walks, headings and flights by time (build_places_physics.md,
//  decision 5): where each thing is now, worked out from where it set
//  off, when (the hub's clock) and how, as the hub does, so every view
//  draws the same; arriving from elsewhere, it is simply there
var nearLayer = null, frame = 0, clockOffset = 0;
function hubNow() { return Date.now() + clockOffset; }
function physicsOf(zone) { return zone.physics || { mode: 'gravity', g: 9.8, damping: 0.8, height: 10, fly: false }; }
//  One's own steps drawn at once, before the hub's answer (H53,
//  web/own_walk.js), and the hub's clock kept steady
var ownWalk = null, hubClock = null, stepName = Math.random().toString(36).slice(2, 8), stepCount = 0;
import('/web/own_walk.js').then(function (m) {
    hubClock = new m.HubClock();
    ownWalk = new m.OwnWalk(function (s, when) { return hubPosAt(s, state.entities.get(s.place) || {}, when); });
    if (state) { ownWalk.heard(standing(), hubNow()); }
}).catch(function () { /* the hub's word alone, as it comes */ });
var slider = null;
import('/web/own_walk.js').then(function (m) { slider = new m.Slider(); }).catch(function () { /* one stops at a wall */ });
var partitions = null;
import('/web/partition.js').then(function (m) { partitions = m; }).catch(function () { /* the hub stops one at them */ });
//  a step sent: |dir|, or null for a stop; its name, for the hub to
//  give back with its answer
//  What walking in |zone| goes by, as the hub's (own_walk.js headingOf): its
//  bounds, and what's solid in it; null while that isn't known
//  (|but|: a thing not in the way, being where one's going)
function walkRoom(zone, but) {
    var ph = zone.physics;
    if (!partitions || !ph || !ph.walkSpeed || !zone.layout) { return null; }
    var blocks = partitions.solidBlocks(zone.solids);
    state.entities.forEach(function (e) {
        if ('built' === e.type && ('partition' === e.kind || e.solid) && e.zone === zone.id && e.id !== but) {
            blocks = blocks.concat(partitions.thingBlocks(e, KindSizes[e.kind] || KindSizes.decoration));
        }
    });
    return { size: zone.layout.size, mode: ph.mode, fly: mayFly(), height: ph.height || 10, blocks: blocks, walkSpeed: ph.walkSpeed, maxSpeed: ph.maxSpeed };
}
//  The way to go for |dir|: along a wall one stands against, not into it
function alongWall(dir, run) {
    var mine = standing(), zone = mine && state.entities.get(mine.place), room = slider && ownWalk && zone && walkRoom(zone);
    var at = room && ownWalk.at(hubNow());
    return at ? slider.way(at, dir, room, run, hubNow()) : dir;
}
//  A walk to a spot, round what's solid (web/way_round.js): the hub walks one
//  straight, so it's asked for a leg at a time, the next as one comes to the
//  corner. Anything else asked for meanwhile ends it
var wayRound = null, legs = null, legTimer = null;
import('/web/way_round.js').then(function (m) { wayRound = m; }).catch(function () { /* straight, up to what's in the way */ });
function legsOff() { clearTimeout(legTimer); legs = null; }
function walkTo(to, but) {
    legsOff();
    var mine = standing(), zone = mine && state.entities.get(mine.place), room = wayRound && zone && walkRoom(zone, but), at = mine && zone && posAt(mine, zone);
    var ways = room && !room.fly && !mine.seat && at ? wayRound.wayRound(at, to, room.blocks, room.size) : [to];
    if (ways.length > 1) { legs = { place: mine.place, ways: ways, blocks: room.blocks }; }
    leg(ways[0]);
}
//  Up to someone or something, or out by a door or a gate: round what's in
//  the way, the last leg the hub's own (where one stands by it is its
//  choice). False where that's straight, or it isn't known where it is
function goTo(kind, fields) {
    var near = 'go' === kind ? fields.exit : fields.near, mine = standing(), zone = mine && state.entities.get(mine.place);
    if (!near || !zone || !zone.layout || !wayRound || mine.seat) { return false; }
    var spots = zone.layout.spots || {}, p = null;
    if ('go' === kind) {
        var g = (zone.gates || []).filter(function (x) { return x.name === near; })[0], w = g && wallSpot(zone, g.wall, g.at);
        //  (a step in front of it: its frame may be solid)
        p = spots['exit:' + near] || (w && { x: w.x - w.n.x, z: w.z - w.n.z });
        //  (a thing that takes one somewhere)
        var by = !p && /^built:/.test(near) && state.entities.get(near);
        if (by && by.at && by.zone === zone.id) { p = posAt(by, zone); }
    } else {
        var e = state.entities.get(near);
        state.presence.forEach(function (x) { if (x.person === near && x.place === zone.id && 'world' === x.source) { p = posAt(x, zone); } });
        p = p || spots[near] || (e && e.at && e.zone === zone.id ? posAt(e, zone) : null);
    }
    var room = p && walkRoom(zone, near), at = posAt(mine, zone);
    var ways = room && !room.fly ? wayRound.wayRound(at, p, room.blocks, room.size) : [];
    if (ways.length < 2) { return false; }
    legsOff();
    ways[ways.length - 1] = { x: p.x, z: p.z, kind: kind, fields: fields };
    legs = { place: mine.place, ways: ways, blocks: room.blocks };
    leg(ways[0]);
    return true;
}
function leg(p) {
    if (p.kind) { legsOff(); sendNow(p.kind, p.fields); return; }
    var x = Math.round(p.x * 100) / 100, z = Math.round(p.z * 100) / 100;
    sendNow('walk', { x: x, z: z });
    if (legs) {
        legs.ways.shift();
        legs.at = { x: x, z: z };
        legs.sent = Date.now();
        legTimer = legs.ways.length ? setTimeout(legOn, 50) : null;
        if (!legs.ways.length) { legs = null; }
    }
}
function legOn() {
    var mine = standing(), zone = mine && state.entities.get(mine.place);
    if (!legs || !zone || mine.place !== legs.place || mine.seat) { legsOff(); return; }
    //  gone somewhere else, by another page's asking or the hub's: no more
    if (Date.now() - legs.sent > 1500 && Math.hypot(mine.at.x - legs.at.x, mine.at.z - legs.at.z) > 0.3) { legsOff(); return; }
    var p = posAt(mine, zone), d = Math.hypot(p.x - legs.at.x, p.z - legs.at.z);
    if (d < 0.03 || (d < 0.5 && wayRound.clearWay(legs.blocks, p, legs.ways[0]))) { leg(legs.ways[0]); return; }
    legTimer = setTimeout(legOn, 50);
}
function stepped(dir, run) {
    var id = stepName + ':' + (++stepCount), mine = standing(), zone = mine && state.entities.get(mine.place);
    var room = zone && ownWalk && walkRoom(zone);
    if (!room) { return id; }
    ownWalk.sent(id, hubNow(), dir, !!run, room);
    walkOn();
    return id;
}
//  Where those here carry what they hold out (space.holding, 1.64), by the
//  thing: said several times a second, forgotten after CarriedMs without
var CarriedMs = 3000, carriedNow = new Map();
function carriedTo(m) {
    if (m.at) { carriedNow.set(m.thing, { by: m.person, at: 'number' === typeof m.facing ? { x: m.at.x, y: m.at.y, z: m.at.z, facing: m.facing } : m.at, seen: Date.now() }); } else { carriedNow.delete(m.thing); }
    if (!threeD && state) { drawSoon(); }
}
function heldOut(id) {
    var c = carriedNow.get(id), t = c && state.entities.get(id);
    if (!c) { return null; }
    if (!t || !t.grabbed || t.heldBy !== c.by || Date.now() - c.seen > CarriedMs) { carriedNow.delete(id); return null; }
    return c.at;
}
//  the way a thing faces, turned by who carries it or not
function facesNow(t) {
    var top = t.rides && state.entities.get(t.rides.on);
    if (top) { return facesNow(top) + (t.rides.facing || 0); }
    var c = t.grabbed ? heldOut(t.id) : null;
    return (c && 'number' === typeof c.facing ? c.facing : t.facing) || 0;
}
function posAt(item, zone, when) {
    if (undefined === when && ownWalk && you === item.person && 'world' === item.source) {
        var p = ownWalk.at(hubNow());
        if (p) { return p; }
    }
    return hubPosAt(item, zone, when);
}
//  (|when|: at that time, ms since the epoch, else now)
function hubPosAt(item, zone, when) {
    var ms = (undefined === when ? hubNow() : when) - (Date.parse(item.since || '') || 0), at = item.at, y0 = at.y || 0;
    if (item.flight && item.flight.length) {
        //  a thing's own physics over the place's (10b: its drag)
        var ph = item.physics ? Object.assign({}, physicsOf(zone), item.physics) : physicsOf(zone), p = item.flight[0];
        item.flight.forEach(function (x) { if (x.t <= ms) { p = x; } });
        var s = Math.max(0, (ms - p.t) / 1000), last = item.flight[item.flight.length - 1];
        var moving = ms < last.t;
        if (p.turn) {
            //  one that tumbles (1.61): its foot as it would stand, below the
            //  floor when it lies lower than that; how far it's turned from
            //  this piece's turn to the next's
            var next = item.flight[item.flight.indexOf(p) + 1] || p, fall = 'arc' === p.kind ? ph.g * s * s / 2 : 0;
            return {
                x: p.at.x + p.v.x * s, y: p.at.y + p.v.y * s - fall, z: p.at.z + p.v.z * s, moving: moving,
                turning: { from: p.turn, to: next.turn || p.turn, part: next === p ? 0 : Math.min(1, (ms - p.t) / Math.max(1, next.t - p.t)) }
            };
        }
        if ('arc' === p.kind) {
            return { x: p.at.x + p.v.x * s, y: Math.max(0, p.at.y + p.v.y * s - ph.g * s * s / 2), z: p.at.z + p.v.z * s, moving: moving };
        }
        if ('glide' === p.kind) {
            var e = (1 - Math.exp(-ph.damping * s)) / ph.damping;
            return { x: p.at.x + p.v.x * e, y: p.at.y + p.v.y * e, z: p.at.z + p.v.z * e, moving: moving };
        }
        return { x: p.at.x, y: p.at.y, z: p.at.z, moving: moving };
    }
    var f = item.from;
    if (f && item.speed > 0) {
        var d = Math.sqrt(Math.pow(at.x - f.x, 2) + Math.pow(y0 - (f.y || 0), 2) + Math.pow(at.z - f.z, 2));
        var t = d > 0 ? Math.max(0, Math.min(1, ms / (1000 * d / item.speed))) : 1;
        return { x: f.x + (at.x - f.x) * t, y: (f.y || 0) + (y0 - (f.y || 0)) * t, z: f.z + (at.z - f.z) * t, moving: t < 1 };
    }
    return { x: at.x, y: y0, z: at.z, moving: false };
}
//  Above the floor: a shadow under it, and drawn larger the higher
function lift(g, q, y, zone) {
    if (!(y > 0.05)) { return 1; }
    g.appendChild(el('ellipse', { class: 'shadow', cx: q.x + 3, cy: q.y + 4, rx: 6, ry: 3 }));
    return 1 + Math.min(1.5, y / Math.max(2, physicsOf(zone).height || 10));
}
function heightText(y) { return y > 0.2 ? ' +' + (Math.round(y * 10) / 10) + ' m' : ''; }
function thingsAt(placeId) {
    var out = [];
    state.entities.forEach(function (e) { if ('thing' === e.type && e.zone === placeId) { out.push(e); } });
    return out;
}
//  The altimeter (decision 12): the place's height up the map's right
//  edge, the floor at the bottom; one's own height a pointer with its
//  metres, everyone else a dot at theirs. Shown where one may fly, or
//  while anyone is off the floor
function drawAltimeter(g, zone, heights, mine) {
    var ph = physicsOf(zone), top = 24, bottom = H - 24, x = W - 10;
    var up = heights.some(function (h) { return Math.abs(h.y) > 0.05; });
    if (!('weightless' === ph.mode || ph.fly || up)) { return; }
    var tall = Math.max(2, ph.height || 10);
    //  a weightless sphere has no floor: down to its bottom, as far
    //  below its middle as its top is above
    var size = zone.layout && zone.layout.size;
    var low = size && /^sphere/.test(size.shape || '') && 'weightless' === ph.mode ? -size.x / 2 : 0;
    var yOf = function (m) { return bottom - (bottom - top) * Math.max(0, Math.min(1, (m - low) / (tall - low))); };
    var a = el('g', { class: 'altimeter', role: 'img', 'aria-label': 'Heights in this place, up to ' + tall + ' m' });
    a.appendChild(el('line', { x1: x, y1: top, x2: x, y2: bottom }));
    a.appendChild(el('text', { x: x - 4, y: top - 6, 'text-anchor': 'end' }, tall + ' m'));
    a.appendChild(el('text', { x: x - 4, y: bottom + 14, 'text-anchor': 'end' }, low ? low + ' m' : 'floor'));
    //  each gate's opening, from the floor to its top: the map, seen
    //  from above, can't show how high one has to be to go through
    (zone.gates || []).forEach(function (gt, i) {
        var gx = x + 5 + i * 5, top2 = yOf(gt.height), says = gt.title + ': its opening is from the floor to ' + gt.height + ' m';
        var band = el('rect', { class: 'opening', x: gx - 1.5, y: top2, width: 3, height: bottom - top2 });
        band.appendChild(el('title', {}, says));
        a.appendChild(band);
        a.appendChild(el('text', { x: x - 4, y: top2 + 4, 'text-anchor': 'end' }, clip(gt.name, 10) + ' ' + gt.height + ' m'));
    });
    heights.forEach(function (h) {
        var y = yOf(h.y);
        if (h.mine) {
            a.appendChild(el('path', { class: 'pointer', d: 'M' + (x - 2) + ' ' + y + ' l-9 -5 v10 z' }));
            a.appendChild(el('text', { class: 'you', x: x - 14, y: y + 4, 'text-anchor': 'end' }, (Math.round(h.y * 10) / 10) + ' m'));
        } else {
            var dot = el('circle', { class: 'other', cx: x, cy: y, r: 3 });
            dot.appendChild(el('title', {}, h.label + ', ' + (Math.round(h.y * 10) / 10) + ' m'));
            a.appendChild(dot);
        }
    });
    g.appendChild(a);
}
function presenceOf(personId, placeId) {
    var found = null;
    state.presence.forEach(function (x) {
        if (x.person === personId && 'world' === x.source && x.place === placeId) { found = x; }
    });
    return found;
}
//  Everyone in a place the hub lays out, where they stand: mobs, then
//  people, each a mark and a name; marks still in place are moved apart
//  only to be drawn, never over one another
function drawPlaced(zone) {
    var g = el('g', { class: 'near' }), spots = [], moving = false, mine = standing();
    var here = !!(mine && mine.place === zone.id);
    var inside = function (x, y) {
        return { x: Math.max(12, Math.min(W - 130, x)), y: Math.max(16, Math.min(H - 16, y)) };
    };
    var free = function (x, y) {
        var taken = function (q) {
            return spots.some(function (t) { return Math.abs(t.x - q.x) < 120 && Math.abs(t.y - q.y) < 16; });
        };
        for (var col = 0; col < 4; col++) {
            for (var k = 0; k < 21; k++) {
                var q = inside(x - col * 130, y + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 18);
                if (!taken(q)) { spots.push(q); return q; }
            }
        }
        return inside(x, y);
    };
    var heights = [], placed = {};
    var where = function (item, label, mineToo) {
        var m = posAt(item, zone), q = project(zone, m);
        moving = moving || m.moving;
        heights.push({ y: m.y, label: label, mine: !!mineToo });
        var p = m.moving || m.y > 0.05 ? inside(q.x, q.y) : free(q.x, q.y);
        p.y3 = m.y;
        return p;
    };
    var byWhat = function (near) {
        if (!near) { return ''; }
        var target = state.entities.get(near);
        return ', by ' + (/^exit:/.test(near) ? 'the way ' + near.slice(5) : target ? (target.label || target.title || nameOf(target)) : 'something');
    };
    mobsAt(zone.id).forEach(function (o) {
        if (!o.at) { return; }
        var q = where(o, o.title), m = el('g', { class: 'mob' });
        placed[o.id] = { q: q, m: posAt(o, zone) };
        var big = lift(m, q, q.y3, zone);
        m.appendChild(el('title', {}, o.note ? describe(o) : o.title + ': ' + o.mob.short));
        var mobIcon = iconOf(o);
        m.appendChild(mobIcon ? iconImage(mobIcon, q.x, q.y, 22 * big) : el('rect', { x: q.x - 6 * big, y: q.y - 6 * big, width: 12 * big, height: 12 * big, rx: 3 }));
        if ('number' === typeof o.facing) { m.appendChild(pointer(q, 7 * big, o.facing, '')); }
        m.appendChild(el('text', { x: q.x + 10, y: q.y + 4 }, clip(o.title, 18) + still(o) + heightText(q.y3)));
        //  one not run here has nothing to do, but its panel says why
        var opens = (o.actions || []).length || o.note;
        if (opens || here) {
            m.setAttribute('tabindex', '0');
            m.setAttribute('role', 'button');
            m.setAttribute('aria-label', o.title);
            //  go: walk up to it (or, out of the world, open it); use:
            //  its panel, or face it when it has none
            pressable(m, function () {
                if (here) { send('approach', { near: o.id }); } else if (opens) { openObject(o.id); }
            }, function () {
                if (opens) { openObject(o.id); } else if (here) { send('face', { toward: o.id }); }
            });
        }
        g.appendChild(m);
    });
    peopleAt(zone.id).forEach(function (person) {
        var item = presenceOf(person.id, zone.id);
        if (!item || !item.at) { return; }
        var you_ = person.id === you ? ' you' : '';
        var q = where(item, person.label, !!you_);
        placed[person.id] = { q: q, m: posAt(item, zone) };
        var big = lift(g, q, q.y3, zone);
        var boards = boardsOf(person.id, zone);
        boards.forEach(function (b) {
            g.appendChild(el('line', { class: 'link', x1: q.x, y1: q.y, x2: b.at.x, y2: b.at.y }));
        });
        var says = person.label + byWhat(item.near) + heightText(q.y3) +
            (boards.length ? ', also on ' + boards.map(function (b) { return b.name; }).join(', ') : '');
        if (person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url)) {
            var face = el('image', { class: 'face', href: person.picture.url, x: q.x - 9 * big, y: q.y - 9 * big, width: 18 * big, height: 18 * big, preserveAspectRatio: 'xMidYMid slice' });
            face.appendChild(el('title', {}, says));
            g.appendChild(face);
            g.appendChild(el('circle', { class: 'ring' + you_, cx: q.x, cy: q.y, r: 9 * big }));
        } else if (iconOf(person)) {
            //  no picture of their own: their look's, for the map
            var worn = iconImage(iconOf(person), q.x, q.y, 22 * big);
            worn.appendChild(el('title', {}, says));
            g.appendChild(worn);
            if (you_) { g.appendChild(el('circle', { class: 'ring' + you_, cx: q.x, cy: q.y, r: 12 * big })); }
        } else {
            var dot = el('circle', { class: 'dot' + you_, cx: q.x, cy: q.y, r: 5 * big });
            dot.appendChild(el('title', {}, says));
            g.appendChild(dot);
        }
        //  speaking (voice): a ring round them while they do
        if (voiceSpeaking && voiceSpeaking[person.id]) { g.appendChild(el('circle', { class: 'speaking', cx: q.x, cy: q.y, r: 15 * big })); }
        if ('number' === typeof item.facing) {
            var hasFace = person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url);
            g.appendChild(pointer(q, (hasFace ? 9 : 5) * big, item.facing, you_));
        }
        if (here && !you_) {
            var hit = el('circle', { class: 'step', cx: q.x, cy: q.y, r: 10, fill: 'transparent' });
            hit.appendChild(el('title', {}, 'Click to walk up to ' + person.label + '; hold or right-click to face them'));
            pressPerson(hit, person.id);
            g.appendChild(hit);
        }
        g.appendChild(el('text', { class: 'lbl-person' + (you_ ? ' you' : ''), x: q.x + 12, y: q.y + 4 }, clip(person.label, 18) + (person.drafting || person.building ? ' (building)' : '') + heightText(q.y3) + bubbleOf(person.id)));
    });
    //  things builders made (building.ts): a small square, the way it
    //  faces, its title; walked up to or faced as anything else
    var along = draggedNow(), round = turningNow();
    state.entities.forEach(function (t) {
        if ('built' !== t.type || t.zone !== zone.id || (t.empty && !building.on)) { return; }
        t = turnedAlong(t, round);
        //  (one going along with another: where that is)
        var top = t.rides ? state.entities.get(t.rides.on) : null, on = top || t;
        //  in someone's hands (10a): drawn with them, as they walk
        var by = null;
        if (on.heldBy) {
            state.presence.forEach(function (x) { if (x.person === on.heldBy && 'world' === x.source && x.place === zone.id && x.at) { by = x; } });
        }
        //  thrown (10b): along its flight, as the hub's thrown things are
        var flown = on.flight ? posAt(on, zone) : null;
        if (flown) { moving = moving || flown.moving; }
        //  held out by a grabber (10d): in front of its holder
        var byAt = by ? posAt(by, zone) : null;
        if (byAt && on.grabbed) {
            var gf = (by.facing || 0) * Math.PI / 180;
            byAt = heldOut(on.id) || { x: byAt.x + Math.sin(gf) * GrabAhead, z: byAt.z - Math.cos(gf) * GrabAhead };
        }
        if (top) {
            if (byAt) { byAt = rideAt(t, byAt, facesNow(top)); }
            if (flown) { flown = rideAt(t, flown, facesNow(top)); }
        }
        var q = byAt ? project(zone, byAt) : project(zone, flown || t.at), b = el('g', { class: 'built' + (t.rough ? ' rough' : '') + (t.draft ? ' draft' : '') + (isPicked(t.id) ? ' sel' : ''), 'data-built': t.id });
        if (along.indexOf(t.id) >= 0) { b.setAttribute('transform', 'translate(' + dragging.dx + ' ' + dragging.dy + ')'); }
        //  its footprint, where its size is set (5b), turned as it faces
        if (by && !on.grabbed) { q = { x: q.x + 7, y: q.y - 7 }; }
        placed[t.id] = { q: q, m: byAt || flown || t.at };
        //  a game it holds (a chessboard on a table) is where it is
        if (t.game && !placed[t.game]) { placed[t.game] = placed[t.id]; }
        //  its colour, and its size as play changed it (10d)
        var tint = (t.play && t.play.colour) || t.colour, scale = (t.play && t.play.scale) || 1;
        //  lit or dark (10e): a light lit unless play put it out
        var lit = t.play && 'boolean' === typeof t.play.glow ? t.play.glow : 'light' === t.kind;
        if (lit) { b.classList.add('glow'); } else if ('light' === t.kind) { b.classList.add('dark'); }
        if (flown) { lift(b, q, flown.y, zone); }
        if ('partition' === t.kind && !by) {
            //  a partition (a wall within the place, web/partition.js): a
            //  bar along its length, gaps at its doorways, its windows
            //  drawn lighter (the wall is there below the sill)
            var ps = t.size || KindSizes.partition, psc = scaleOf(zone), pf = (t.facing || 0) * Math.PI / 180;
            var prx = Math.cos(pf), pry = Math.sin(pf), pax = Math.sin(pf), pay = -Math.cos(pf), pd = Math.max(2, ps.z / 2 * psc);
            var bar = function (a, c, cls) {
                var pt = function (s, n) { return (q.x + s * psc * prx + n * pd * pax) + ',' + (q.y + s * psc * pry + n * pd * pay); };
                b.appendChild(el('polygon', { class: cls, points: [pt(a, -1), pt(c, -1), pt(c, 1), pt(a, 1)].join(' ') }));
            };
            var cuts = (t.openings || []).map(function (o) {
                var sill = o.sill || 0;
                return [o.at - o.width / 2, o.at + o.width / 2, sill > 0.3 || sill + o.height < 1.8];
            }).sort(function (u, v) { return u[0] - v[0]; });
            var ps0 = -ps.x / 2;
            cuts.forEach(function (c) {
                if (c[0] > ps0) { bar(ps0, c[0], 'partition'); }
                if (c[2]) { bar(c[0], c[1], 'partition window'); }
                ps0 = Math.max(ps0, c[1]);
            });
            if (ps0 < ps.x / 2) { bar(ps0, ps.x / 2, 'partition'); }
        } else if (t.size && !by) {
            var sc = scaleOf(zone) * scale, fa = facesNow(t) * Math.PI / 180, w2 = t.size.x / 2 * sc, d2 = t.size.z / 2 * sc;
            var rx = Math.cos(fa), ry = Math.sin(fa), ax = Math.sin(fa), ay = -Math.cos(fa);
            var corner = function (i, j) { return (q.x + i * w2 * rx + j * d2 * ax) + ',' + (q.y + i * w2 * ry + j * d2 * ay); };
            b.appendChild(el('polygon', { class: 'footprint', points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].join(' ') }));
        }
        //  its look's picture for the map, else a small square in its colour
        var builtIcon = iconOf(t);
        var box = builtIcon ? iconImage(builtIcon, q.x, q.y, 20) : el('rect', { x: q.x - 5, y: q.y - 5, width: 10, height: 10 });
        if (tint && !builtIcon) { box.setAttribute('style', 'fill:' + tint); }
        box.appendChild(el('title', {}, t.said));
        b.appendChild(box);
        if ('light' !== t.kind) { b.appendChild(pointer(q, 5, turning && turning.id === t.id ? turning.facing : facesNow(t), '')); }
        //  leaning (5b) is set in 3D, its panel or by typing; said here
        b.appendChild(el('text', { x: q.x + 9, y: q.y + 4 }, clip(t.title, 18) + heightText((t.at && t.at.y) || 0) + (t.tilt ? ' (tilted)' : '') + (t.draft ? ' (draft)' : '')));
        if (here && building.on) {
            //  on a touch screen, a target a finger can find (4c)
            if (coarse) { b.appendChild(el('circle', { class: 'grip', cx: q.x, cy: q.y, r: 16 })); }
            buildThing(b, t, zone);
        } else if (here && aimed()) {
            //  a tool aimed (10d): this thing
            b.setAttribute('tabindex', '0');
            b.setAttribute('role', 'button');
            b.setAttribute('aria-label', t.title);
            pressable(b, function () { useOn(t.id); }, function () { useOn(t.id); });
        } else if (here && t.arcade) {
            //  a game at an arcade's terminal: a click opens it
            b.setAttribute('tabindex', '0');
            b.setAttribute('role', 'button');
            b.setAttribute('aria-label', t.title + ' (a game: ' + t.arcade.title + ')');
            pressable(b, function () { openArcade(t.id); }, function () { openArcade(t.id); });
        } else if (here && t.terminal) {
            //  a node terminal (resource_node.md §1.2): a click its drives;
            //  held or right-clicked, its status and settings
            b.setAttribute('tabindex', '0');
            b.setAttribute('role', 'button');
            b.setAttribute('aria-label', t.title + ' (a node terminal)');
            pressable(b, function () { openTerminal(t.id, 'files'); }, function () { openTerminal(t.id, 'storage'); });
        } else if (here && (t.carry || t.pickedWith || t.away || 'light' === t.kind || t.globe || (t.reacts || []).some(function (x) { return 'used' === x.on; }))) {
            //  one that may be carried (10a): its panel, with Pick up;
            //  a globe (H50): its panel, with the Earth laid flat
            b.setAttribute('tabindex', '0');
            b.setAttribute('role', 'button');
            b.setAttribute('aria-label', t.title);
            pressable(b, function () { openObject(t.id); }, function () { openObject(t.id); });
        } else if (here && (t.seats || []).length) {
            //  a seat that stays where it is (H43 step c): a click its
            //  panel; held, right-clicked or Enter, sat on
            b.setAttribute('tabindex', '0');
            b.setAttribute('role', 'button');
            b.setAttribute('aria-label', t.title + ' (hold to sit)');
            pressable(b, function () { openObject(t.id); }, function () { sitOn(t.id); });
        } else if (here) { pressPerson(box, t.id); }
        g.appendChild(b);
        //  the thing selected: a handle on the way it faces, dragged round
        //  to turn it (decision 4: 15° steps, Alt for single degrees)
        if (here && building.on && selected === t.id && 'light' !== t.kind && picked().length < 2) {
            var f = turning && turning.id === t.id ? turning.facing : (t.facing || 0);
            var a = f * Math.PI / 180, reach = coarse ? 34 : 22, hx = q.x + Math.sin(a) * reach, hy = q.y - Math.cos(a) * reach;
            var turner = el('g', { class: 'turner' });
            turner.appendChild(el('line', { x1: q.x, y1: q.y, x2: hx, y2: hy }));
            var knob = el('circle', { cx: hx, cy: hy, r: coarse ? 13 : 7 });
            knob.appendChild(el('title', {}, 'Drag round to turn it (Alt: by the degree)'));
            turner.appendChild(knob);
            knob.addEventListener('pointerdown', function (e) {
                if (0 !== e.button) { return; }
                e.preventDefault();
                e.stopPropagation();
                turning = { id: t.id, cx: q.x, cy: q.y, facing: t.facing || 0, from: t.facing || 0 };
            });
            knob.addEventListener('click', function (e) { e.stopPropagation(); });
            g.appendChild(turner);
        }
    });
    //  the place's named spots (features), in build mode: dragged to move
    //  one, clicked to select it
    if (here && building.on) {
        Object.keys(zone.features || {}).forEach(function (name) {
            var fp = zone.features[name], q = project(zone, fp);
            var f = el('g', { class: 'feature' + (selected === 'feature:' + name ? ' sel' : '') });
            var dia = el('path', { d: 'M' + q.x + ' ' + (q.y - 6) + ' l6 6 l-6 6 l-6 -6 z' });
            dia.appendChild(el('title', {}, 'The spot "' + name + '": drag to move it, click to select it'));
            f.appendChild(dia);
            f.appendChild(el('text', { x: q.x + 9, y: q.y + 4 }, clip(name, 20)));
            buildDrag(f, 'feature', name, zone);
            g.appendChild(f);
        });
    }
    //  things the hub threw (a ball): flying, then lying where they land
    thingsAt(zone.id).forEach(function (t) {
        var m = posAt(t, zone), q = project(zone, m), b = el('g', { class: 'thing' });
        moving = moving || m.moving;
        var big = lift(b, q, m.y, zone);
        var ball = el('circle', { cx: q.x, cy: q.y, r: 4 * big });
        ball.appendChild(el('title', {}, 'A ' + t.look + heightText(m.y)));
        b.appendChild(ball);
        g.appendChild(b);
    });
    drawWires(g, zone, placed);
    drawAltimeter(g, zone, heights, mine);
    if (nearLayer && nearLayer.parentNode) { nearLayer.parentNode.removeChild(nearLayer); }
    svg.appendChild(g);
    //  what's being dragged stays under the pointer through a redraw
    if (dragging && dragging.moved && 'size' !== dragging.kind) {
        var dragged = svg.querySelector(dragging.sel);
        if (dragged) { dragged.setAttribute('transform', 'translate(' + dragging.dx + ' ' + dragging.dy + ')'); }
    }
    placeNodeMark();
    nearLayer = g;
    //  while something walks, drawn again each frame
    if (moving) { walkOn(); }
}
//  (not while the map is hidden, and beside a view only so often: all
//  of its marks are made again each time)
function walkOn() {
    if (frame || !mapSeen()) { return; }
    var next = function () {
        frame = 0;
        var z = state && shownZone();
        if (z && z.layout && nearLayer && nearLayer.parentNode && mapSeen()) { drawPlaced(z); }
    };
    frame = threeD || viewing ? setTimeout(next, BesideMs) : requestAnimationFrame(next);
}
//  whether the flat map is on show: always, but beside a view only in
//  the text panel, where one wants it (placeMap)
function mapSeen() { return !(threeD || viewing) || (layout.map && layout.text); }
//  People who stand near something: by it, a name beside each
function drawNear(zone, at, here) {
    if (zone.layout) { return drawPlaced(zone); }
    var g = el('g', { class: 'near' }), count = {}, placed = {};
    var anchor = function (near, depth) {
        if (at[near]) { return at[near]; }
        if (placed[near]) { return placed[near]; }
        //  near an object: by its board (a mob is placed by itself, not
        //  by its board); near a person: by what they stand near
        var e = state.entities.get(near);
        if (e && 'object' === e.type && !e.mob && at[e.owner]) { return at[e.owner]; }
        if (depth < 3 && nearOf(near)) { return anchor(nearOf(near), depth + 1); }
        return null;
    };
    //  inside the map, leaving room for a name to the right
    var inside = function (x, y) {
        return { x: Math.max(12, Math.min(W - 130, x)), y: Math.max(16, Math.min(H - 16, y)) };
    };
    //  a free spot near (x, y): never over a person or mob already drawn
    //  (a mark and its name, about 120 by 16); a line down or up at a
    //  time, then a column to the left
    var spots = [];
    var free = function (x, y) {
        var taken = function (q) {
            return spots.some(function (t) { return Math.abs(t.x - q.x) < 120 && Math.abs(t.y - q.y) < 16; });
        };
        var p = inside(x, y);
        for (var col = 0; col < 4; col++) {
            for (var k = 0; k < 21; k++) {
                var step = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 18;
                var q = inside(x - col * 130, y + step);
                if (!taken(q)) { spots.push(q); return q; }
            }
        }
        spots.push(p);
        return p;
    };
    //  mobs (build_mobs.md §4): a small box with its name, by what it
    //  stands near, or along the bottom
    //  by a person who is drawn: just beside them, drawn after the
    //  people; by anything else, or a person at the entrance (or one
    //  standing by it in turn), before them, so people can stand by it
    var mobs = mobsAt(zone.id);
    var byDrawn = function (o) {
        var near = o.near && /^person:/.test(o.near) ? nearOf(o.near) : null;
        return !!near && near !== o.id;
    };
    var drawMob = function (o, i) {
        var px, py, a;
        if (byDrawn(o) && placed[o.near]) {
            //  just under the person, its name under theirs
            px = placed[o.near].x;
            py = placed[o.near].y + 18;
            a = null;
        } else {
            a = o.near && !/^person:/.test(o.near) ? anchor(o.near, 0) : null;
        }
        //  as people are: from what it stands by, a step towards the
        //  middle (doors sit at the map's edges); kept within the map
        if (undefined !== px) {
            //  placed by its person, above
        } else if (a) {
            var dx = W / 2 - a.x, dy = H / 2 - a.y, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
            px = a.x + (dx / d) * (44 + 14 * i) + 14;
            py = a.y + (dy / d) * (44 + 14 * i);
        } else {
            px = W / 2 - 160 + i * 110;
            py = H / 2 + 150;
        }
        var kept = free(px, py);
        px = kept.x;
        py = kept.y;
        placed[o.id] = { x: px, y: py };
        var m = el('g', { class: 'mob' });
        m.appendChild(el('title', {}, o.note ? describe(o) : o.title + ': ' + o.mob.short));
        var nearIcon = iconOf(o);
        m.appendChild(nearIcon ? iconImage(nearIcon, px, py, 22) : el('rect', { x: px - 6, y: py - 6, width: 12, height: 12, rx: 3 }));
        m.appendChild(el('text', { x: px + 10, y: py + 4 }, clip(o.title, 18) + still(o)));
        //  one not run here has nothing to do, but its panel says why
        var opens = (o.actions || []).length || o.note;
        if (opens || here) {
            m.setAttribute('tabindex', '0');
            m.setAttribute('role', 'button');
            m.setAttribute('aria-label', o.title);
            //  go: walk up to it (or, out of the world, open it); use:
            //  its panel, or face it when it has none
            pressable(m, function () {
                if (here) { send('approach', { near: o.id }); } else if (opens) { openObject(o.id); }
            }, function () {
                if (opens) { openObject(o.id); } else if (here) { send('face', { toward: o.id }); }
            });
        }
        g.appendChild(m);
    };
    mobs.filter(function (o) { return !byDrawn(o); }).forEach(drawMob);
    //  someone by something not yet placed (a mob drawn after the
    //  people) is tried again once it is; anyone still without a place
    //  gets a spot of their own, never dropped
    var later = [], spare = 0;
    var placePerson = function (person, last) {
        var near = nearOf(person.id);
        //  at the entrance: named under the place's circle instead
        if (!near) { return; }
        var a = anchor(near, 0);
        if (!a && !last) { later.push(person); return; }
        if (!a) {
            a = { x: W / 2 + 70 + (spare % 3) * 90, y: H / 2 + 100 + Math.floor(spare / 3) * 18 };
            spare++;
        }
        var n = count[near] = (count[near] || 0) + 1, px, py;
        var thing = state.entities.get(near) || {};
        var box = /^leaf:/.test(near) || ('object' === thing.type && !thing.mob);
        if (box) {
            //  under a board's box, one to a line
            px = a.x - 60;
            py = a.y + 34 + (n - 1) * 16;
        } else {
            //  towards the middle from what they stand near, spread out
            var dx = 400 - a.x, dy = 250 - a.y, d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
            px = a.x + (dx / d) * (34 + 16 * n) + (n % 2 ? 10 : -10);
            py = a.y + (dy / d) * (34 + 16 * n);
        }
        var kept = free(px, py);
        px = kept.x;
        py = kept.y;
        placed[person.id] = { x: px, y: py };
        var mine = person.id === you ? ' you' : '';
        var nearWorn = iconOf(person);
        var dot = nearWorn ? iconImage(nearWorn, px, py, 20) : el('circle', { class: 'dot' + mine + (here && !mine ? ' step' : ''), cx: px, cy: py, r: 5 });
        if (nearWorn && here && !mine) { dot.classList.add('step'); }
        var target = state.entities.get(near);
        dot.appendChild(el('title', {}, person.label + ', by ' + (/^exit:/.test(near) ? 'the way ' + near.slice(5) : target ? (target.label || target.title || nameOf(target)) : 'something')));
        if (here && !mine) { pressPerson(dot, person.id); }
        g.appendChild(dot);
        g.appendChild(el('text', { class: 'lbl-person' + (mine ? ' you' : ''), x: px + 8, y: py + 4 }, clip(person.label, 18) + bubbleOf(person.id)));
    };
    peopleAt(zone.id).forEach(function (person) { placePerson(person, false); });
    mobs.filter(byDrawn).forEach(drawMob);
    later.forEach(function (person) { placePerson(person, true); });
    svg.appendChild(g);
}

//  the mobs in a place
function mobsAt(zoneId) {
    var out = [];
    state.entities.forEach(function (e) { if ('object' === e.type && e.mob && e.zone === zoneId) { out.push(e); } });
    out.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return out;
}

//  The places to look at, with how many are in each
function drawPlaces() {
    var bar = byId('space-places'), z = zones(), shown = shownZone(), mine = standing();
    while (bar.firstChild) { bar.removeChild(bar.firstChild); }
    byId('places-drop').hidden = z.length < 2;
    byId('places-now').textContent = shown ? nameOf(shown) : 'Places';
    z.forEach(function (zone) {
        var n = peopleAt(zone.id).length, b = html('button', nameOf(zone) + (n ? ' (' + n + ')' : ''));
        b.type = 'button';
        b.setAttribute('aria-pressed', shown && shown.id === zone.id ? 'true' : 'false');
        if (mine) { b.title = mine.place === zone.id ? 'You are here' : 'Only to look: the doors take you'; }
        b.addEventListener('click', function () { chosen = zone.id; byId('places-drop').open = false; if (!mine) { draw(); } });
        bar.appendChild(b);
    });
}

//  A file's credit, as its licence asks: the work and its licence linked,
//  https only, and the hub's simplified copy said (a change to the work);
//  null without one
function creditLine(what, look) {
    var c = look && look.credit;
    if (!c || 'string' !== typeof c.text) { return null; }
    var line = html('p', '', 'dim');
    line.appendChild(document.createTextNode(what + ': '));
    var link = function (text, url) {
        if ('string' !== typeof url || !/^https:\/\//.test(url)) { return html('span', text); }
        var a = html('a', text);
        a.href = url;
        a.rel = 'noopener nofollow ugc';
        return a;
    };
    var credit = function (c) {
        line.appendChild(link(c.text, c.url));
        if ('string' === typeof c.licence) {
            line.appendChild(document.createTextNode(', '));
            line.appendChild(link(c.licence, c.licenceUrl));
        }
    };
    credit(c);
    if ((look.low && look.low.hub) || look.mid) { line.appendChild(document.createTextNode('; ' + SimplifiedNote)); }
    //  its maker's lighter version's own credit, where it has one
    var lc = look.low && !look.low.hub && look.low.credit;
    if (lc && 'string' === typeof lc.text) {
        line.appendChild(document.createTextNode('; at Low: '));
        credit(lc);
    }
    return line;
}

//  The same as text
function drawList(p) {
    drawPlaces();
    while (list.firstChild) { list.removeChild(list.firstChild); }
    var zone = p.rooms.filter(function (r) { return 'zone' === r.type; })[0];
    if (zone) {
        if (zone.description) { list.appendChild(html('p', zone.description)); }
        //  the room's own model's and sound's credits, as their licences
        //  ask: the work and its licence linked, https only
        [['room', 'Room model'], ['sound', 'Sound']].forEach(function (k) {
            var line = creditLine(k[1], zone.looks && zone.looks[k[0]]);
            if (line) { list.appendChild(line); }
        });
        if (zone.exits.length) {
            list.appendChild(html('p', 'Ways out: ' + zone.exits.map(function (x) {
                var to = state.entities.get(x.to);
                return x.name + (to ? ' (' + nameOf(to) + ')' : '');
            }).join(', '), 'dim'));
            //  each door's model's credit (a board's door): in the Debug
            //  view only; /look NAME gives it otherwise
            if ('debug' === detail3d) {
                zone.exits.forEach(function (x) {
                    var line = creditLine('The door ' + x.name, x.model);
                    if (line) { list.appendChild(line); }
                });
                (zone.furniture || []).forEach(function (f) {
                    var line = creditLine('The ' + f.name, f.model);
                    if (line) { list.appendChild(line); }
                });
            }
        }
    }
    var all = p.rooms.concat(p.leaves.filter(function (l) { return l.online; }), p.leaves.filter(function (l) { return !l.online; }));
    if (!all.length) { list.appendChild(html('p', 'No systems on this hub yet.', 'dim')); }
    all.forEach(function (place) {
        var people = peopleAt(place.id);
        var h = html('h3', nameOf(place) + ' ');
        h.appendChild(html('span', 'zone' === place.type ? (standing() && standing().place === place.id ? 'you are here' : '') : 'room' === place.type ? 'chat' : place.online ? 'online' : 'offline', 'dim'));
        if (canOpen(place)) {
            var b = html('button', 'Open');
            b.type = 'button';
            b.addEventListener('click', function () { openBoard(place); });
            h.appendChild(b);
        } else if (('room' === place.type || 'zone' === place.type) && !standing()) {
            var a = html('a', 'zone' === place.type ? 'Step in (join the chat)' : 'Join');
            a.href = '/space/chat';
            //  beside the chat, joining is done there
            a.addEventListener('click', function (e) {
                if (window.hubSpace && window.hubSpace.joinChat()) { e.preventDefault(); }
            });
            h.appendChild(document.createTextNode(' · '));
            h.appendChild(a);
        }
        list.appendChild(h);
        var line = html('p', people.length ? '' : 'Nobody here.', people.length ? '' : 'dim');
        people.forEach(function (x, i) {
            if (i) { line.appendChild(document.createTextNode(', ')); }
            var near = 'zone' === place.type && nearOf(x.id), by = near && state.entities.get(near);
            var where = near ? ' (by ' + nearName(place, near) + ')' : '';
            if (x.id === you || !window.hubWho) { line.appendChild(document.createTextNode(x.label + where)); return; }
            var b = html('button', x.label, 'who');
            b.type = 'button';
            b.title = 'Mute or report';
            b.addEventListener('click', function () { window.hubWho.show(x.id, x.label); });
            line.appendChild(b);
            if (where) { line.appendChild(document.createTextNode(where)); }
        });
        list.appendChild(line);
        if ('zone' === place.type) {
            mobsAt(place.id).forEach(function (o) {
                var by = o.near && state.entities.get(o.near);
                var mob = html('p', o.mob.short + (o.near ? ' (by ' + nearName(place, o.near) + ')' : ''), 'objects');
                if ((o.actions || []).length && standing()) {
                    var use = html('button', o.title);
                    use.type = 'button';
                    use.addEventListener('click', function () { openObject(o.id); });
                    mob.appendChild(document.createTextNode(' '));
                    mob.appendChild(use);
                }
                list.appendChild(mob);
                //  its own model's credit (a board's mob's look): in
                //  the Debug view only; /look NAME gives it otherwise
                var made = 'debug' === detail3d && creditLine(o.title + ', its model', o.model);
                if (made) { list.appendChild(made); }
            });
        }
        var objects = objectsOf(place.id);
        if (objects.length) {
            var ol = html('p', '', 'objects');
            objects.forEach(function (o, i) {
                if (i) { ol.appendChild(document.createTextNode(' · ')); }
                var page = pageOf(o);
                var a = html(page ? 'a' : 'span', describe(o), o.stale || o.note ? 'dim' : '');
                if (page) { a.href = page; }
                ol.appendChild(a);
            });
            list.appendChild(ol);
        }
    });
    //  the global channels, heard from any place
    var channels = [];
    state.entities.forEach(function (e) { if ('room' === e.type && zone) { channels.push(e.title ? e.title + ' (' + e.name + ')' : e.name); } });
    if (channels.length) { list.appendChild(html('p', 'Channels, heard from anywhere: ' + channels.join(', '), 'dim')); }
}
byId('units').value = units;
byId('units').addEventListener('change', function (e) {
    units = 'f' === e.target.value ? 'f' : 'c';
    try { localStorage.setItem('hub-units', units); } catch (err) { /* kept for this page only */ }
    if (state) { draw(); }
});
