//  What the map knows of the world: what the hub last told, where one stands,
//  and what stands where; the radio with it.
//  Part of the map's script (map.js says how they go together).

//  an object's page, only one on this hub
function pageOf(o) { return /^\/objects\/[a-z0-9-]+\/[A-Za-z0-9._:~%-]+$/.test(o.page) ? o.page : null; }

//  What this page has open, told to the hub
function tell() {
    if (!ws || 1 !== ws.readyState || !base) { return; }
    var last = opened.length ? opened[opened.length - 1] : null;
    ws.send(JSON.stringify({ $type: base + '.at', place: last ? 'leaf:' + last.name : null }));
}
//  Through a portal into a text world: its board's terminal. Someone in
//  the world walks up to it first, to stand by it while away: a new
//  window must open on the click itself, so it opens empty now, and goes
//  to the terminal once they're there (or after a few seconds at most)
function enterPortal(x, here) {
    if (!x.terminal) { setStatus(x.title + ' is closed: ' + x.board + ' is offline.'); return; }
    var open = opened.some(function (o) { return o.name === x.board && !o.win.closed; });
    if (!here || open) {
        openBoard({ name: x.board, terminal: x.terminal });
        if (here) { send('approach', { near: 'portal:' + x.name }); }
        return;
    }
    var win = window.open('', 'bbs-' + x.board);
    if (!win) { setStatus('Your browser stopped the board opening in a new window.'); return; }
    //  a window still empty (not one by that name already elsewhere)
    try {
        if ('about:blank' === win.location.href) { win.document.title = x.title; win.document.body.textContent = 'Walking up to ' + x.title + '...'; }
    } catch (e) { /* another site's page: leave it be */ }
    opened = opened.filter(function (o) { return o.name !== x.board; });
    opened.push({ name: x.board, win: win });
    tell();
    send('approach', { near: 'portal:' + x.name });
    var near = 'portal:' + x.name, started = Date.now();
    var wait = function () {
        var mine = standing(), zone = mine && state.entities.get(mine.place);
        var there = mine && mine.near === near && (!zone || !mine.at || !posAt(mine, zone).moving);
        if (there || Date.now() - started > 6000 || win.closed) {
            if (!win.closed) { win.location.href = x.terminal; }
            return;
        }
        setTimeout(wait, 150);
    };
    setTimeout(wait, 150);
}
function openBoard(leaf) {
    for (var i = 0; i < opened.length; i++) {
        if (opened[i].name === leaf.name && !opened[i].win.closed) { opened[i].win.focus(); return; }
    }
    var win = window.open(leaf.terminal, 'bbs-' + leaf.name);
    if (!win) { setStatus('Your browser stopped the board opening in a new window.'); return; }
    opened = opened.filter(function (o) { return o.name !== leaf.name; });
    opened.push({ name: leaf.name, win: win });
    tell();
}
//  The built thing one is using, told to the hub as it changes: others in
//  the place see a cable to it (space_cables.js), where it has one
var usingTold = null;
function tellUsing(again) {
    if (!ws || 1 !== ws.readyState || !base) { return; }
    var id = usingNow(), o = id && state && state.entities.get(id), now = o && 'built' === o.type && o.cable ? id : null;
    if (again ? !now : now === usingTold) { return; }
    usingTold = now;
    ws.send(JSON.stringify({ $type: base + '.using', thing: now }));
}
setInterval(tellUsing, 250);
setInterval(function () {
    var before = opened.length;
    opened = opened.filter(function (o) { return !o.win.closed; });
    if (opened.length !== before) { tell(); }
}, 2000);

function apply(message) {
    var kinds = ['entities', 'presence', 'groups', 'links'];
    //  the hub's clock, against this one's (decision 5)
    var told = 'string' === typeof message.now ? Date.parse(message.now) : NaN;
    if (told) { clockOffset = hubClock ? hubClock.hear(told, Date.now()) : told - Date.now(); }
    if (heard(message)) { return; }
    //  a line typed here, to be spoken (build_voice.md §2e)
    if (/\.said$/.test(message.$type)) { voiceLine(message); return; }
    //  a face or emoji shown here (build_avatars.md, faces and the wheel)
    if (/\.expressed$/.test(message.$type)) { expressed(message); return; }
    //  where someone carries what they hold out
    if (/\.holding$/.test(message.$type)) { carriedTo(message); return; }
    var fresh = /\.snapshot$/.test(message.$type);
    if (fresh) {
        base = message.$type.replace(/\.snapshot$/, '');
        you = message.you;
        state = {};
        kinds.forEach(function (k) {
            state[k] = new Map();
            (message[k] || []).forEach(function (x) { state[k].set(x.id, x); });
        });
        tell();
        usingTold = null;
        tellUsing(true);
    } else if (state && /\.change$/.test(message.$type)) {
        kinds.forEach(function (k) {
            ((message.put || {})[k] || []).forEach(function (x) { state[k].set(x.id, x); });
            ((message.remove || {})[k] || []).forEach(function (id) { state[k].delete(id); });
        });
        //  the thing selected as it is now (made, turned, renamed)
        panelStale = true;
    } else if (/\.notice$/.test(message.$type) && 'string' === typeof message.text) {
        //  the hub's answer to this viewer alone ("There's no exit…")
        setStatus(clip(message.text, 200));
        if (shown) { shown.said.textContent = clip(message.text, 200); }
        return;
    } else if (/\.acted$/.test(message.$type) && 'string' === typeof message.text) {
        //  something done to an object here: said in its panel, if open
        if (shown && shown.id === message.object) { shown.said.textContent = clip(message.text, 200); }
        return;
    } else {
        return;
    }
    if (ownWalk) { ownWalk.heard(standing(), hubNow()); }
    if (fresh) { draw(); } else { drawSoon(); }
    //  after a dropped line: a key let go of meanwhile was never told,
    //  nor one pressed. (Standing still before and now: nothing to say)
    if (fresh) {
        if ('stop' !== sentKey) { sentKey = null; }
        steer();
    }
}

//  Moving (H23), for someone in the world
function send(kind, fields) {
    if ('walk' === kind && fields && isFinite(fields.x) && isFinite(fields.z)) { goingBy = null; walkTo({ x: Number(fields.x), z: Number(fields.z) }); return; }
    if ('go' === kind && fields && /^built:/.test(fields.exit)) { goingBy = String(fields.exit); } else if (MovesOne.indexOf(kind) >= 0) { goingBy = null; }
    if (('approach' === kind || 'go' === kind) && fields && goTo(kind, fields)) { return; }
    if (MovesOne.indexOf(kind) >= 0) { legsOff(); }
    sendNow(kind, fields);
}
//  the thing one asked to be taken somewhere by, till one moves otherwise
//  (the 3D view's swirl, space_taken.js)
var goingBy = null;
//  what ends a walk round something (map_place.js, walkTo)
var MovesOne = ['go', 'approach', 'jump', 'head', 'stop'];
function sendNow(kind, fields) {
    if (!ws || 1 !== ws.readyState || !base) { return; }
    var m = { $type: base + '.' + kind };
    //  (its kind is what was asked: a view's fields can't make it another)
    for (var k in fields) { if ('$type' !== k) { m[k] = fields[k]; } }
    ws.send(JSON.stringify(m));
}
//  where the viewer stands, if they are in the world
function standing() {
    var found = null;
    state.presence.forEach(function (p) { if (p.person === you && 'world' === p.source) { found = p; } });
    return found;
}
function zones() {
    var out = [];
    state.entities.forEach(function (e) { if ('zone' === e.type) { out.push(e); } });
    return out;
}
//  the place the map shows: the viewer's, or the one chosen, or the entryway
function shownZone() {
    var z = zones(), mine = standing();
    if (mine && state.entities.get(mine.place)) { return state.entities.get(mine.place); }
    if (chosen && state.entities.get(chosen)) { return state.entities.get(chosen); }
    return z.filter(function (x) { return x.entry; })[0] || z[0] || null;
}
//  Where a door goes on the edge, by its name
var Doors = {
    north: [400, 26], south: [400, 494], east: [740, 250], west: [60, 250], northeast: [720, 50],
    northwest: [80, 50], southeast: [720, 470], southwest: [80, 470], up: [560, 26], down: [240, 494]
};
var Spare = [[240, 26], [560, 494], [60, 130], [740, 370], [60, 370], [740, 130], [560, 26], [240, 494]];
function doorsOf(zone) {
    var used = {}, out = [];
    zone.exits.forEach(function (x) {
        var at = Doors[x.name.replace(/\s+/g, '')];
        if (at && !used[at.join()]) { used[at.join()] = 1; out.push({ exit: x, x: at[0], y: at[1] }); }
    });
    zone.exits.forEach(function (x) {
        if (out.some(function (d) { return d.exit === x; })) { return; }
        var at = Spare.filter(function (a) { return !used[a.join()]; })[0];
        if (at) { used[at.join()] = 1; out.push({ exit: x, x: at[0], y: at[1] }); }
    });
    return out;
}

function places() {
    var rooms = [], leaves = [], zone = shownZone();
    state.entities.forEach(function (e) {
        //  without places, the one room; with them, the place shown (the
        //  hub's channels are rooms too, but nowhere on the map)
        if ('room' === e.type && !zone) { rooms.push(e); }
        if ('leaf' === e.type && (!zone || !e.zone || e.zone === zone.id)) { leaves.push(e); }
    });
    if (zone) { rooms.push(zone); }
    byId('space-units').hidden = !objectsOf(null).length;
    leaves.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    return { rooms: rooms, leaves: leaves };
}
function peopleAt(placeId) {
    var out = [];
    state.presence.forEach(function (p) {
        var person = state.entities.get(p.person);
        if (p.place === placeId && person) { out.push(person); }
    });
    out.sort(function (a, b) { return (b.id === you) - (a.id === you) || (a.label < b.label ? -1 : 1); });
    return out;
}
//  the live objects of a place (all of them, for null); mobs, which
//  move about the places, are drawn where they are instead
function objectsOf(placeId) {
    var out = [];
    state.entities.forEach(function (e) {
        if ('object' === e.type && !e.mob && (null === placeId || e.owner === placeId)) { out.push(e); }
    });
    out.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    return out;
}
function nameOf(place) {
    if ('zone' === place.type && /^leaf:/.test(place.owner || '')) {
        //  a board's room (build_board_places.md): whose; shut, to an admin
        return (place.title || place.name) + ' (' + place.owner.slice(5) + "'s" + (false === place.open ? ', shut' : '') + ')';
    }
    return 'leaf' === place.type || 'zone' === place.type ? place.title || place.name : place.name;
}
//  a board's emblem (F21), as the hub drew it, unless the view shows art
//  as text; only a picture the hub serves itself
var EmblemMax = { width: 64, height: 32 };
function emblemOf(place) {
    var e = 'leaf' === place.type && place.emblem;
    if (!e || 'text' === document.documentElement.getAttribute('data-art') ||
        !/^\/assets\/[0-9a-f]{64}$/.test(e.url) || !(e.width > 0 && e.height > 0)) { return null; }
    var s = Math.min(1, EmblemMax.width / e.width, EmblemMax.height / e.height);
    return { url: e.url, width: Math.round(e.width * s), height: Math.round(e.height * s), label: e.label };
}
function canOpen(place) { return 'leaf' === place.type && place.online && place.terminal; }

//  The radio one listens to (resource_node.md §1.2): its station played
//  here, from the station itself, while one chose to listen, it's on,
//  and one stands in its room; nothing plays otherwise
//  Listening (resource_node.md §1.2): once one chose to, the nearest
//  radio playing in the room one stands in, quieter further off, and
//  nothing once one leaves; a stream from its station, or a node's own
//  tracks from the hub, in step with everyone (which track, how far in,
//  from when its station began)
//  (on unless one muted radios on this device; an outside station's site,
//  which sees the listener, only once one said yes to it here)
var radio = { on: false, audio: null, key: '', timer: null, sites: {} };
var LicenceNames = { 'CC0-1.0': 'CC0', 'CC-BY-3.0': 'CC BY 3.0', 'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-SA-3.0': 'CC BY-SA 3.0', 'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'own': 'the node owner’s own' };
function stationOf(o) {
    var z = o && state && state.entities.get(o.zone), list = (z && z.stations) || [], found = null;
    list.forEach(function (s) { if (s.id === o.tuned) { found = s; } });
    return { here: list, station: found };
}
//  a station of a node's own tracks: which plays now, and how far in
function trackNow(o, st) {
    var ts = (st && st.tracks) || [], total = 0;
    ts.forEach(function (t) { total += t.seconds; });
    var began = Date.parse(o.playingSince || '');
    if (!total || !began) { return null; }
    var at = ((hubNow() - began) / 1000) % total;
    if (at < 0) { at += total; }
    for (var i = 0; i < ts.length; i++) {
        if (at < ts[i].seconds) { return { n: i, track: ts[i], offset: at, left: ts[i].seconds - at }; }
        at -= ts[i].seconds;
    }
    return { n: 0, track: ts[0], offset: 0, left: ts[0].seconds };
}
function trackUrl(st, t) { return '/node/tracks/' + st.node.replace(/^leaf:/, '') + '/' + t.sha256; }
function nearestRadio() {
    var me = state && standing(), best = null, far = Infinity;
    if (!me || !me.at) { return null; }
    state.entities.forEach(function (e) {
        if ('built' !== e.type || 'radio' !== e.player || !e.on || e.zone !== me.place || !e.at) { return; }
        var d = Math.hypot(e.at.x - me.at.x, e.at.z - me.at.z);
        if (d < far) { far = d; best = e; }
    });
    return best && { o: best, far: far };
}
function stopRadio() {
    radio.key = '';
    if (radio.audio) { radio.audio.pause(); radio.audio.removeAttribute('src'); radio.audio.load(); }
}
function syncRadio() {
    var near = radio.on ? nearestRadio() : null;
    var st = near && stationOf(near.o).station;
    if (!near || !st || false === st.live || (st.url && !radio.sites[hostOf(st.url)])) { return stopRadio(); }
    var now = st.url ? null : trackNow(near.o, st);
    var url = st.url || (now ? trackUrl(st, now.track) : '');
    if (!url) { return stopRadio(); }
    if (!radio.audio) {
        radio.audio = new Audio();
        radio.audio.preload = 'auto';
        //  a track over: the next, as the room hears it
        radio.audio.addEventListener('ended', function () { radio.key = ''; syncRadio(); });
    }
    //  full within 3 metres, fading to a murmur by 15
    radio.audio.volume = Math.max(0.08, Math.min(1, 1 - (near.far - 3) / 12));
    var key = near.o.id + '|' + url + '|' + (near.o.playingSince || '');
    if (key !== radio.key) {
        radio.key = key;
        radio.audio.src = url;
        if (now) {
            var seek = function () { radio.audio.currentTime = trackNow(near.o, st) ? trackNow(near.o, st).offset : 0; };
            radio.audio.addEventListener('loadedmetadata', seek, { once: true });
        }
        radio.audio.play().catch(function () { radio.key = ''; });
    } else if (now && !radio.audio.paused && Math.abs(radio.audio.currentTime - now.offset) > 3) {
        //  drifted: back in step with the room
        radio.audio.currentTime = now.offset;
    }
}
function listen(on) {
    radio.on = on;
    try { localStorage.setItem('hub-radio-muted', on ? '0' : '1'); } catch (e) { /* this page only */ }
    clearInterval(radio.timer);
    radio.timer = on ? setInterval(function () { syncRadio(); if (shown && !shown.iface) { updateObject(); } }, 2000) : null;
    syncRadio();
}
//  outside stations' sites here one hasn't said yes to
function sitesToAsk(stations) {
    return stations.filter(function (s) { return s.url && !radio.sites[hostOf(s.url)]; })
        .map(function (s) { return hostOf(s.url); })
        .filter(function (h, i, a) { return a.indexOf(h) === i; });
}
//  the outside stations' sites one said yes to, kept on this device
function keepSites() {
    try { localStorage.setItem('hub-radio-sites', JSON.stringify(Object.keys(radio.sites))); } catch (e) { /* this page only */ }
}
(function () {
    var muted = false;
    try {
        muted = '1' === localStorage.getItem('hub-radio-muted');
        var kept = JSON.parse(localStorage.getItem('hub-radio-sites') || '[]');
        if (Array.isArray(kept)) { kept.forEach(function (h) { if ('string' === typeof h && h.length < 254) { radio.sites[h] = true; } }); }
    } catch (e) { /* none kept */ }
    if (!muted) { listen(true); }
})();
//  A thing's screen over the view (the 3D view's, in full screen too; else
//  the page), drawn live at its size: rain, with the words of the node
//  whose screen it shows; closed by Close, Esc or a click on it
var screenView = null;
