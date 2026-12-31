//  The flat map drawn: when it is due, its labels, and all that stands still.
//  Part of the map's script (map.js says how they go together).

function closeScreen() {
    if (!screenView) { return; }
    cancelAnimationFrame(screenView.frame);
    document.removeEventListener('keydown', screenView.key, true);
    screenView.rain.dispose();
    screenView.box.remove();
    screenView = null;
}
function viewScreen(id) {
    closeScreen();
    import('/web/space_screens.js').then(function (m) {
        var host = document.querySelector('.space-3d .view') || document.body;
        var box = html('div', undefined, 'screen-view');
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', 'Its screen, over the view');
        //  the screen's own shape (3:2, as the laptop's), letterboxed to fit
        var hw = host.clientWidth || window.innerWidth;
        var hh = (host === document.body ? window.innerHeight : host.clientHeight) || 400;
        var w = Math.max(300, Math.min(1920, Math.min(hw, hh * 1.5)));
        var h = Math.round(w / 1.5);
        var rain = new m.RainScreen(w, h, Math.max(14, Math.round(w / 40)));
        rain.canvas.className = 'screen-canvas';
        var x = html('button', 'Close');
        x.type = 'button';
        box.appendChild(rain.canvas);
        box.appendChild(x);
        host.appendChild(box);
        var key = function (e) { if ('Escape' === e.key) { e.preventDefault(); e.stopPropagation(); closeScreen(); } };
        screenView = { box: box, rain: rain, key: key, frame: 0 };
        box.addEventListener('click', closeScreen);
        document.addEventListener('keydown', key, true);
        var draw = function (now) {
            if (!screenView || screenView.rain !== rain) { return; }
            var o = state && state.entities.get(id);
            if (!o || !o.screen) { return closeScreen(); }
            var z = 'node' === o.screen ? state.entities.get(o.zone) : null;
            var sc = z && z.screens && z.screens[0];
            rain.setWords((sc && sc.words) || []);
            rain.setValues((sc && sc.values) || null);
            rain.step(now);
            screenView.frame = requestAnimationFrame(draw);
        };
        screenView.frame = requestAnimationFrame(draw);
        x.focus();
    });
}
function hostOf(url) { try { return new URL(url).host; } catch (e) { return url; } }
//  Focus through a redraw (H44 step 4): the map and the room list are
//  drawn afresh, so what had focus is gone; the item drawn again with the
//  same name (its id, label or words) takes it back, else the map
function focusKey(e) {
    return e.tagName + '|' + (e.id || e.getAttribute('aria-label') || (e.textContent || '').trim().slice(0, 80));
}
function heldFocus() {
    var e = document.activeElement;
    if (!e || e === document.body) { return null; }
    var box = [svg, list, byId('build-bar'), byId('build-panel'), byId('people-list')].filter(function (b) { return b && b.contains(e); })[0] || null;
    return box ? { box: box, key: e === box ? null : focusKey(e) } : null;
}
function giveFocusBack(held) {
    if (!held || (document.activeElement && document.activeElement !== document.body)) { return; }
    var back = null;
    if (held.key) {
        back = Array.prototype.filter.call(held.box.querySelectorAll('[tabindex], button, a[href], input, select, summary'), function (n) {
            return focusKey(n) === held.key;
        })[0] || null;
    }
    if (!back && held.box === svg && !svg.hasAttribute('hidden')) { back = svg; }
    if (back) { back.focus({ preventScroll: true }); }
}

function keepingFocus(fn) {
    var held = heldFocus();
    try { fn(); } finally { giveFocusBack(held); }
}
//  where a click aims a throw or a putting down, as the place is drawn now
//  (taken before what's clicked hears of it: a table is aimed at too)
var aimHere = null;
svg.addEventListener('click', function (e) {
    if (!throwAim || !aimHere || building.on) { return; }
    e.preventDefault();
    e.stopPropagation();
    aimHere(e);
}, true);
function draw() {
    clearTimeout(drawLater);
    drawLater = 0;
    drawnAt = performance.now();
    keepingFocus(drawAll);
}
//  What the hub says is drawn a frame later, all that came by then at
//  once: with people walking about, it says something every few
//  milliseconds. The 3D view hears each frame; the flat map, the lists
//  and the panels, only so often (|DrawMs|, and less beside a view,
//  where nobody watches the map for how one walks). A page nobody
//  looks at has no frames, so a timer stands in (the lists and the
//  sounds go on)
var DrawMs = 50, BesideMs = 150, NoFrameMs = 250;
var soonFrame = 0, soonTimer = 0, drawLater = 0, drawnAt = 0, panelStale = false;
function drawSoon() {
    if (soonFrame) { return; }
    soonFrame = requestAnimationFrame(soonCome);
    soonTimer = setTimeout(soonCome, NoFrameMs);
}
function soonCome() {
    cancelAnimationFrame(soonFrame);
    clearTimeout(soonTimer);
    soonFrame = 0;
    if (!state) { return; }
    var wait = drawnAt + (threeD || viewing ? BesideMs : DrawMs) - performance.now();
    if (wait <= 0) { return drawHeard(); }
    tellViews();
    if (!drawLater) { drawLater = setTimeout(drawHeard, wait); }
}
function drawHeard() {
    drawLater = 0;
    if (!state) { return; }
    //  (its panel, unless one is typing in it)
    if (panelStale) { freshPanel(); freshStood(); }
    panelStale = false;
    draw();
}
//  the views on the page (3D, or one someone made) told of the change
function tellViews() {
    drawn.forEach(function (fn) { try { fn(); } catch (err) { /* the view's own */ } });
}
//  the map's labels as the mode says (all of them while building)
function syncMapLabels() {
    svg.setAttribute('data-labels', building && building.on ? 'all' : labelsMode);
}
function setLabels(mode, say) {
    labelsMode = mode;
    try { localStorage.setItem('hub-labels', mode); } catch (e) { /* this page only */ }
    var sel = byId('show-labels');
    if (sel) { sel.value = mode; }
    syncMapLabels();
    if (say) { setStatus('Labels: ' + LabelNames[mode] + '.'); }
}
function nextLabels() {
    setLabels(LabelModes[(LabelModes.indexOf(labelsMode) + 1) % LabelModes.length], true);
}
function drawAll() {
    syncMapLabels();
    syncRadio();
    //  the interface window closes when what it's for goes, or one leaves
    //  its room
    var win = ifaceWin && ifaceWin.current(), of = win && state && state.entities.get(win.id), me0 = win && standing();
    if (win && (!of || !me0 || (of.zone && me0.place !== of.zone))) { ifaceWin.close(); }
    //  (voice's and the people panel's trouble never stops the map
    //  being drawn: said in the console, the rest drawn)
    try { updateArcade(); } catch (err) { if (window.console) { console.error('arcade:', err); } }
    try { syncVoice(); } catch (err) { if (window.console) { console.error('voice bar:', err); } }
    try { drawPeople(); } catch (err) { if (window.console) { console.error('people panel:', err); } }
    var p = places(), all = p.rooms.concat(p.leaves), at = {};
    while (svg.firstChild) { svg.removeChild(svg.firstChild); }
    //  (an svg has no hidden property: the attribute itself)
    svg.toggleAttribute('hidden', !all.length || (threeD && !layout.map && !drawer.on()));
    //  the room in the middle, boards around it
    p.rooms.forEach(function (r, i) { at[r.id] = { x: W / 2 + i * 140, y: H / 2 }; });
    var ring = p.rooms.length ? 1 : 0;
    p.leaves.forEach(function (l, i) {
        //  an even number of boards starts beside the room, not above it
        var n = p.leaves.length, a = -Math.PI / 2 + (n % 2 ? 0 : Math.PI / n) + (2 * Math.PI * i) / Math.max(n, 1);
        var rx = ring || n > 1 ? 300 : 0, ry = ring || n > 1 ? 180 : 0;
        at[l.id] = { x: W / 2 + rx * Math.cos(a), y: H / 2 - 20 + ry * Math.sin(a) };
    });
    var zone = p.rooms.filter(function (r) { return 'zone' === r.type; })[0] || null, mine = standing();
    var here = !!(mine && zone && mine.place === zone.id);
    //  whether one may build here, asked on coming in
    if (here && zone.layout) { askStatus(zone); }
    showBuild();
    //  where the hub laid out the place's boards and doors (space.ts)
    var spotOf = function (id) {
        var s = zone && zone.layout && zone.layout.spots[id];
        return s ? project(zone, s) : null;
    };
    p.leaves.forEach(function (l) { at[l.id] = spotOf(l.id) || at[l.id]; });
    //  the place's doors, at the edges
    var doors = zone ? doorsOf(zone) : [];
    doors.forEach(function (d) {
        var s = spotOf('exit:' + d.exit.name);
        if (s) { d.x = s.x; d.y = s.y; }
    });
    //  the place's floor: where they are, a click walks them there
    if (zone && zone.layout && here) {
        var l = zone.layout, k = scaleOf(zone), outline = shaped(zone);
        //  an octagon's or a round place's floor by its outline
        var floor = outline ? el('polygon', {
            class: 'floor', points: outline.points.map(function (p) { var q = project(zone, p); return q.x + ',' + q.y; }).join(' ')
        }) : el('rect', {
            class: 'floor', x: W / 2 - l.size.x * k / 2, y: H / 2 - l.size.z * k / 2,
            width: l.size.x * k, height: l.size.z * k
        });
        floor.appendChild(el('title', {}, building.on ? 'Click to place what you picked, or to deselect; hold (or right-click) to walk here' : 'Click to walk here'));
        floor.addEventListener('click', function (e) {
            //  a click walks there (facing.md), and readies the map for
            //  keys and controllers (decision 11)
            //  in build mode, the map's own handlers take it (floor taps)
            if (building.on) { return; }
            if (!touchy(e)) { svg.focus({ preventScroll: true }); }
            walkTo(e);
        });
        //  what of the place can't be walked into: its own buildings
        var solidShapes = (zone.solids || []).map(function (b) {
            var p = project(zone, { x: Math.min(b.from[0], b.to[0]), z: Math.min(b.from[1], b.to[1]) });
            return el('rect', { class: 'solid', x: p.x, y: p.y, width: Math.abs(b.to[0] - b.from[0]) * k, height: Math.abs(b.to[1] - b.from[1]) * k });
        });
        //  aiming a throw (10b), or where to put a thing down: it goes where
        //  one clicks, whatever is there, or as near
        aimHere = throwTo;
        function throwTo(e) {
            var m = svg.getScreenCTM();
            if (!m) { return; }
            var q = svg.createSVGPoint();
            q.x = e.clientX;
            q.y = e.clientY;
            q = q.matrixTransform(m.inverse());
            throwAt({ x: Math.round((q.x - W / 2) / k * 10) / 10, z: Math.round((q.y - H / 2) / k * 10) / 10 });
        }
        function walkTo(e) {
            var m = svg.getScreenCTM();
            if (!m) { return; }
            var q = svg.createSVGPoint();
            q.x = e.clientX;
            q.y = e.clientY;
            q = q.matrixTransform(m.inverse());
            send('walk', { x: Math.round((q.x - W / 2) / k * 10) / 10, z: Math.round((q.y - H / 2) / k * 10) / 10 });
        }
        svg.appendChild(floor);
        solidShapes.forEach(function (x) { svg.appendChild(x); });
        if (building.on) {
            var fx = W / 2 + l.size.x * k / 2, fy = H / 2 + l.size.z * k / 2;
            svg.appendChild(el('rect', { class: 'size-preview', x: W / 2 - l.size.x * k / 2, y: H / 2 - l.size.z * k / 2, width: l.size.x * k, height: l.size.z * k }));
            var sizer = el('circle', { class: 'sizer', cx: Math.min(W - 10, fx), cy: Math.min(H - 10, fy), r: coarse ? 15 : 9 });
            sizer.appendChild(el('title', {}, 'Drag to resize the room (' + l.size.x + ' m by ' + l.size.z + ' m), about its middle'));
            buildDrag(sizer, 'size', 'room', zone);
            svg.appendChild(sizer);
        }
    }
    //  gates (build_places_physics.md): a bar on its wall, a line to its
    //  partner in the same place, or where it leads
    if (zone && zone.layout) {
        (zone.gates || []).forEach(function (gt) {
            var half = gt.width / 2, e0 = wallSpot(zone, gt.wall, gt.at - half), e1 = wallSpot(zone, gt.wall, gt.at + half);
            if (!e0 || !e1) { return; }
            var a = project(zone, e0), b = project(zone, e1);
            var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            at['gate:' + gt.name] = mid;
            var to = state.entities.get(gt.to), same = gt.to === zone.id;
            //  a window (the owner's, 2026-12-22): seen through, not gone through
            var window3 = false === gt.pass;
            var says = gt.title + (same ? '' : ', to ' + (to ? nameOf(to) : 'elsewhere')) + (window3 ? ', a window: seen through, not gone through' : gt.see ? ', seen through' : '') + ' (its opening from the floor to ' + gt.height + ' m up)';
            var g = el('g', { class: 'gate' + (window3 ? ' window' : '') + (building.on && selected === 'gate:' + gt.name ? ' selected' : ''), tabindex: 0, role: 'button' });
            g.setAttribute('aria-label', (here && !window3 ? 'Go through ' : 'Look at ') + says);
            g.appendChild(el('title', {}, says));
            g.appendChild(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }));
            var lx = Math.max(40, Math.min(W - 60, mid.x)), ly = Math.max(14, Math.min(H - 8, mid.y + ('north' === gt.wall ? 16 : -8)));
            g.appendChild(el('text', { x: lx, y: ly, 'text-anchor': 'middle' }, clip(same ? gt.title : 'to ' + (to ? nameOf(to) : '?'), 20)));
            if (same) {
                var partner = (zone.gates || []).filter(function (x) { return x.name === gt.toGate; })[0];
                if (partner && partner.name > gt.name) {
                    var c2 = wallSpot(zone, partner.wall, partner.at);
                    var q2 = c2 ? project(zone, c2) : mid;
                    g.appendChild(el('line', { class: 'pair', x1: mid.x, y1: mid.y, x2: q2.x, y2: q2.y }));
                }
            }
            var go = function () { if (here) { send('go', { exit: gt.name }); } };
            //  while building where one may: dragged along the walls, or
            //  chosen for its panel (held, gone through)
            if (here && building.on && mayGate()) {
                buildDrag(g, 'gate', gt.name, zone);
                g.addEventListener('keydown', function (e) {
                    if ('Enter' !== e.key && ' ' !== e.key) { return; }
                    e.preventDefault();
                    e.stopPropagation();
                    select('gate:' + gt.name);
                });
            } else { pressable(g, go, go); }
            svg.appendChild(g);
        });
    }
    doors.forEach(function (d) {
        at['exit:' + d.exit.name] = { x: d.x, y: d.y };
        var to = state.entities.get(d.exit.to), g = el('g', { class: 'door', tabindex: 0, role: 'button' });
        var label = clip(d.exit.name, 14), w = Math.max(60, label.length * 8 + 16);
        var says = d.exit.name + (to ? ' to ' + nameOf(to) : '');
        g.setAttribute('aria-label', (here ? 'Go ' : 'Look ') + says);
        g.appendChild(el('title', {}, says));
        g.appendChild(el('rect', { x: d.x - w / 2, y: d.y - 13, width: w, height: 26, rx: 3 }));
        g.appendChild(el('text', { x: d.x, y: d.y + 4, 'text-anchor': 'middle' }, label));
        var use = function () {
            //  (the hub walks them up to it first, then through)
            if (here) { send('go', { exit: d.exit.name }); } else if (to) { chosen = to.id; draw(); }
        };
        if (here && building.on && !d.exit.board) { buildDrag(g, 'door', d.exit.name, zone); } else { pressable(g, use, use); }
        svg.appendChild(g);
    });
    //  ways into text worlds (build_places.md §5, stage 3): through one,
    //  its board's terminal opens, and they stand by it
    ((zone && zone.portals) || []).forEach(function (x) {
        var s = spotOf('portal:' + x.name);
        if (!s) { return; }
        at['portal:' + x.name] = { x: s.x, y: s.y };
        var g = el('g', { class: 'portal' + (x.terminal ? '' : ' off'), tabindex: 0, role: 'button' });
        var says = x.title + (x.description ? ': ' + x.description : '') + (x.terminal ? '' : ' (' + x.board + ' is offline)');
        g.setAttribute('aria-label', (here ? 'Enter ' : '') + says);
        g.appendChild(el('title', {}, says));
        g.appendChild(el('circle', { cx: s.x, cy: s.y, r: 11 }));
        g.appendChild(el('text', { x: s.x, y: s.y + 26, 'text-anchor': 'middle' }, clip(x.title, 18)));
        pressable(g, function () {
            if (here) { send('approach', { near: 'portal:' + x.name }); } else { enterPortal(x, here); }
        }, function () { enterPortal(x, here); });
        svg.appendChild(g);
        //  the same MUD from a MUD client: the page for a key
        //  (build_mud_clients.md), from the hub's own address only
        if ('string' === typeof x.mud && 0 === x.mud.indexOf(location.origin + '/mud?')) {
            var a = el('a', { href: x.mud, target: '_blank', rel: 'noopener', class: 'mudlink' });
            a.appendChild(el('title', {}, x.title + ' from a MUD client'));
            //  below the portal's name, or above the portal by the map's
            //  bottom edge, where it would be cut off
            a.appendChild(el('text', { x: s.x, y: s.y + 44 > H ? s.y - 18 : s.y + 40, 'text-anchor': 'middle' }, 'MUD client'));
            svg.appendChild(a);
        }
    });
    //  someone in two places at once: a line between them
    var where = {};
    state.presence.forEach(function (x) { if ('world' !== x.source) { (where[x.person] = where[x.person] || []).push(x.place); } });
    var links = el('g');
    Object.keys(where).forEach(function (person) {
        var list = where[person].filter(function (id) { return at[id]; });
        for (var i = 1; i < list.length; i++) {
            links.appendChild(el('line', { class: 'link', x1: at[list[0]].x, y1: at[list[0]].y, x2: at[list[i]].x, y2: at[list[i]].y }));
        }
    });
    svg.appendChild(links);
    all.forEach(function (place) {
        var c = at[place.id], room = 'room' === place.type || 'zone' === place.type;
        //  in a place, those at its entrance stand round the middle
        //  (where the hub says where exactly, everyone is drawn there)
        //  someone also walking in the place on view is drawn once, where
        //  they walk, with a line here (drawPlaced), not again by the board
        var people = 'zone' !== place.type ? peopleAt(place.id).filter(function (x) { return 'leaf' !== place.type || !walkingHere(x.id); }) : place.layout ? [] :
            peopleAt(place.id).filter(function (x) { return !nearOf(x.id); });
        var counted = peopleAt(place.id).length;
        var g = el('g', { class: 'place' + ('zone' === place.type ? ' zone' : '') + ('leaf' === place.type && !place.online ? ' off' : '') + (canOpen(place) ? ' go' : '') });
        var emblem = emblemOf(place), half = emblem ? 90 : 70;
        var label = clip(nameOf(place), emblem ? 13 : 16);
        var title = nameOf(place) + ('leaf' === place.type ? (place.online ? ', online' : ', offline') : 'zone' === place.type ? '' : ', chat') +
            ', ' + counted + (1 === counted ? ' person' : ' people');
        g.appendChild(el('title', {}, title));
        if (room) {
            g.appendChild(el('circle', { class: 'hub', cx: c.x, cy: c.y, r: 46 }));
        } else {
            g.appendChild(el('rect', { x: c.x - half, y: c.y - 20, width: 2 * half, height: 40, rx: 6 }));
        }
        var textX = c.x;
        if (emblem) {
            //  the emblem at the left of the box, the name in the rest
            var left = c.x - half + 6, image = el('image', {
                class: 'emblem', href: emblem.url, x: left, y: c.y - emblem.height / 2,
                width: emblem.width, height: emblem.height, preserveAspectRatio: 'xMidYMid meet'
            });
            image.appendChild(el('title', {}, emblem.label));
            g.appendChild(image);
            textX = (left + emblem.width + 4 + c.x + half) / 2;
        }
        g.appendChild(el('text', { x: textX, y: c.y + 5, 'text-anchor': 'middle' }, label));
        //  a dot for each person: around a room; under a board's box, in
        //  rows, clear of its badges along the top and above its names
        var perRow = Math.max(1, Math.floor((2 * half) / 20)), rows = Math.ceil(people.length / perRow);
        people.forEach(function (person, i) {
            var px, py;
            if (room) {
                var a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(people.length, 6);
                px = c.x + 58 * Math.cos(a);
                py = c.y + 58 * Math.sin(a);
            } else {
                var row = Math.floor(i / perRow), col = i % perRow, inRow = Math.min(perRow, people.length - row * perRow);
                px = c.x + (col - (inRow - 1) / 2) * 20;
                py = c.y + 32 + row * 20;
            }
            var mine = person.id === you ? ' you' : '';
            //  their Bluesky picture (pictures.ts), round, else a dot
            if (person.picture && /^\/pictures\/[0-9a-f]{64}$/.test(person.picture.url)) {
                var face = el('image', { class: 'face', href: person.picture.url, x: px - 9, y: py - 9, width: 18, height: 18, preserveAspectRatio: 'xMidYMid slice' });
                face.appendChild(el('title', {}, person.label));
                g.appendChild(face);
                g.appendChild(el('circle', { class: 'ring' + mine, cx: px, cy: py, r: 9 }));
            } else {
                var dot = el('circle', { class: 'dot' + mine, cx: px, cy: py, r: 5 });
                dot.appendChild(el('title', {}, person.label));
                g.appendChild(dot);
            }
            if ('zone' === place.type && here && !mine) {
                var hit = el('circle', { class: 'step', cx: px, cy: py, r: 10, fill: 'transparent' });
                hit.appendChild(el('title', {}, 'Click to walk up to ' + person.label + '; hold or right-click to face them'));
                pressPerson(hit, person.id);
                g.appendChild(hit);
            }
        });
        var names = el('g', { class: 'names' }), namesY = c.y + (room ? 72 : 52 + Math.max(0, rows) * 20);
        people.slice(0, MaxNames).forEach(function (person, i) {
            names.appendChild(el('text', { class: 'lbl-person' + (person.id === you ? ' you' : ''), x: c.x, y: namesY + i * 15, 'text-anchor': 'middle' }, clip(person.label, 22) + bubbleOf(person.id)));
        });
        if (people.length > MaxNames) {
            names.appendChild(el('text', { x: c.x, y: namesY + MaxNames * 15, 'text-anchor': 'middle' }, '+' + (people.length - MaxNames) + ' more'));
        }
        g.appendChild(names);
        //  its live objects: a badge each, along the top of its box
        objectsOf(place.id).slice(0, 3).forEach(function (o, i) {
            var page = pageOf(o), bw = 88, bh = 40, bx = c.x + half - bw - i * (bw + 4), by = c.y - 24 - bh;
            var badge = el(page ? 'a' : 'g', { class: 'badge' + (o.stale || o.note ? ' stale' : '') });
            if (page) {
                badge.setAttribute('href', page);
                badge.setAttribute('aria-label', describe(o));
                badge.addEventListener('click', function (e) { e.stopPropagation(); });
                badge.addEventListener('keydown', function (e) { e.stopPropagation(); });
            }
            badge.appendChild(el('title', {}, describe(o)));
            //  one to use opens beside the map (§4), its page linked there
            if ((o.actions || []).length || isGrid(o)) {
                if (!page) {
                    badge.setAttribute('tabindex', '0');
                    badge.setAttribute('role', 'button');
                    badge.setAttribute('aria-label', describe(o));
                    badge.addEventListener('keydown', function (e) {
                        if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); e.stopPropagation(); openObject(o.id); }
                    });
                }
                badge.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); openObject(o.id); });
            }
            var grid = isGrid(o);
            badge.appendChild(el('rect', { x: bx, y: by, width: bw, height: bh, rx: grid ? 6 : bh / 2 }));
            var parts = badgeParts(o), label = el('text', { x: bx + bw / 2, y: by + bh / 2, 'text-anchor': 'middle' });
            if (grid) {
                //  a small board, and how it stands beside it
                drawSmallBoard(badge, o, bx + 4, by + 4, 4);
                label = el('text', { class: 'grid', x: bx + 36 + (bw - 36) / 2, y: by + bh / 2, 'text-anchor': 'middle' }, parts.text);
                parts = {};
            }
            if (parts.symbol) {
                label.appendChild(el('tspan', { class: (parts.small ? '' : 'symbol ') + (parts.cls || '') }, parts.symbol));
            }
            if (parts.text) { label.appendChild(el('tspan', { dx: parts.symbol ? 4 : 0 }, parts.text)); }
            if ('number' === typeof parts.bar) {
                label.setAttribute('y', by + bh / 2 - 5);
                badge.appendChild(el('rect', { class: 'track', x: bx + 12, y: by + bh - 11, width: bw - 24, height: 4, rx: 2 }));
                badge.appendChild(el('rect', { class: 'fill', x: bx + 12, y: by + bh - 11, width: Math.max(2, (bw - 24) * parts.bar), height: 4, rx: 2 }));
            }
            badge.appendChild(label);
            g.appendChild(badge);
        });
        if (canOpen(place)) {
            g.setAttribute('tabindex', '0');
            g.setAttribute('role', 'button');
            g.setAttribute('aria-label', 'Open ' + nameOf(place));
            //  a board is a text world too. Go: walk up to it (out of the
            //  world, open it); use: open it, and walk up to it to stand
            //  by it while away
            var walkable = function () { var me = standing(); return !!(me && zone && me.place === zone.id && place.zone === zone.id); };
            pressable(g, function () {
                if (walkable()) { send('approach', { near: place.id }); } else { openBoard(place); }
            }, function () {
                openBoard(place);
                if (walkable()) { send('approach', { near: place.id }); }
            });
        } else if ('zone' === place.type && here) {
            //  back to the middle (the entrance)
            g.setAttribute('class', g.getAttribute('class') + ' step');
            g.addEventListener('click', function () { send('approach', { near: null }); });
        }
        svg.appendChild(g);
    });
    //  in build mode, the doors and the room's corner over the boards, so
    //  a door dug where a board stands can still be dragged or gone through
    if (building.on) {
        Array.prototype.forEach.call(svg.querySelectorAll('.door, .sizer'), function (n) { svg.appendChild(n); });
    }
    if (zone) { drawNear(zone, at, here); }
    drawList(p);
    showBy();
    tellViews();
    showSwitch();
    updateObject();
    placeNodeMark();
}

//  A grid look's board, small, in its badge: |s| a square's side
function drawSmallBoard(g, o, x, y, s) {
    var squares = gridSquares(o), last = moveSquares((o.values || {}).lastMove);
    squares.forEach(function (c, i) {
        var f = i % 8, r = Math.floor(i / 8);
        var shade = (f + r) % 2 ? 'd' : 'l';
        g.appendChild(el('rect', { class: 'sq ' + shade + (last.indexOf(i) >= 0 ? ' last' : ''), x: x + f * s, y: y + r * s, width: s, height: s }));
        if (c) { g.appendChild(el('circle', { class: isWhite(c) ? 'pw' : 'pb', cx: x + f * s + s / 2, cy: y + r * s + s / 2, r: s * 0.36 })); }
    });
}

//  Your own resource node (build_resource_nodes.md, decision 9): a mark
//  beside you, for you alone (its list comes from /node/files.json,
//  which answers only for one's own nodes, so nobody else's map has
//  it), and its files in a panel of their own
var nodePanel = byId('space-node'), myNodes = [];
