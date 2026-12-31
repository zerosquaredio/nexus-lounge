//  The live connection, and the ways of seeing it: the map, the 3D view, and views
//  others made; what they are given of the page (window.hubMap).
//  Part of the map's script (map.js says how they go together).

function heard(message) {
    if (/\.edited$/.test(message.$type)) {
        var then = editRefs[message.ref];
        delete editRefs[message.ref];
        var quiet = quietRefs[message.ref] && message.ok;
        delete quietRefs[message.ref];
        //  status is asked quietly; every other answer is said
        if (!quiet && 'build.status.owner' !== message.code && 'build.status.builder' !== message.code && 'build.status.not' !== message.code) {
            //  (while building, the bar says it: once)
            if (!building.on) { setStatus(clip(String(message.said || ''), 200)); }
            //  and in the bar, where a builder is looking (on a phone the
            //  status line is off the screen): a refusal never silent
            if (building.on) { lastSaid = { text: clip(String(message.said || ''), 300), ok: !!message.ok, at: Date.now() }; showBuild(); }
            //  (nor can the bar be seen in a headset: a refusal is said there)
            if (building.on && headset && !message.ok) { headset.say(clip(String(message.said || ''), 200)); }
        }
        //  what may be taken back now, after a change
        if (message.undoing) { building.undoing = message.undoing; showUndoing(); }
        if (then) { then(message); }
        if (!message.ok && state) { draw(); }
        return true;
    }
    if (/\.building$/.test(message.$type)) {
        var was = !!building.on;
        building = message;
        if (building.on) { buildAvail = building.mode ? { mode: building.mode, why: building.why } : null; }
        //  the status line short while the bar says the rest
        if (was !== !!building.on) { setStatus(building.on ? 'Building' : 'Live'); }
        if (!building.on) { statusZone = null; }
        showBuild();
        showUndoing();
        if (selected || !building.on) { fillPanel(); }
        if (state) { draw(); }
        return true;
    }
    if (/\.editing$/.test(message.$type)) {
        kinds = (message.kinds || []).filter(function (k) { return 'string' === typeof k; });
        return true;
    }
    return false;
}
//  Controllers: looked at each frame while one is connected
var padLoop = 0;
function padFrame() {
    padLoop = 0;
    var list = pads();
    //  none, or the window lost focus: a stop, if the stick was moving
    //  one, and the loop waits for focus or a controller again
    if (!list.length) { padWas = {}; steer(); return; }
    list.forEach(function (pad) {
        ['jump', 'use', 'configure'].forEach(function (a) {
            var on = buttonOf(pad, padBinding(pad, a)), k = pad.index + ':' + a;
            if (on && !padWas[k]) { act(a); }
            padWas[k] = on;
        });
    });
    steer();
    if (turnNow()) { turnStart(); }
    padLoop = requestAnimationFrame(padFrame);
}
function padStart() { if (!padLoop) { padLoop = requestAnimationFrame(padFrame); } }
window.addEventListener('gamepadconnected', padStart);
//  back to this window: its controllers count again
window.addEventListener('focus', function () {
    var list = navigator.getGamepads ? navigator.getGamepads() : [];
    for (var i = 0; i < list.length; i++) { if (list[i] && list[i].connected) { padStart(); return; } }
});

//  whether it has connected before, so that this is again
var connected = false;
function connect() {
    retryTimer = null;
    if (stopped) { return; }
    var started = false;
    //  the space protocol's version this map speaks (build_versioned_interfaces.md)
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/space/live?protocol=' + encodeURIComponent('space=' + SpaceVersion));
    ws.onmessage = function (e) {
        var message;
        try { message = JSON.parse(e.data); } catch (err) { return; }
        if (!message || 1 !== message.version) { return; }
        if (!started) {
            setStatus('Live');
            if (connected) { askVersion(); }
            connected = true;
        }
        started = true;
        retries = 0;
        apply(message);
    };
    ws.onclose = function (e) {
        ws = null;
        if (4403 === e.code) {
            stopped = true;
            ended = true;
            setStatus(/^blocked by /.test(e.reason || '')
                ? 'You were ' + e.reason + '. Reload the page to see why.'
                : 'You are no longer in the common space. Reload the page to try again.');
            return;
        }
        retries = started ? 1 : retries + 1;
        var wait = Math.min(30, Math.pow(2, retries));
        setStatus('Reconnecting in ' + wait + ' s…');
        retryTimer = setTimeout(connect, wait * 1000);
    };
}
//  for the page beside the chat, which can pop the map out into its own
//  window and back (space_page.ts)
function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    retryTimer = null;
    if (ws) {
        var old = ws;
        ws = null;
        old.onclose = null;
        old.close();
    }
    setStatus('Stopped');
}
function start() {
    if (!stopped || ended) { return; }
    stopped = false;
    retries = 0;
    setStatus('Connecting…');
    connect();
}
window.hubPanes = window.hubPanes || {};
window.hubPanes.map = { start: start, stop: stop };
//  ── The 3D view (build_3d_view.md) ──────────────────────────────
//  It draws from this page's state and moves by its messages: one
//  stream, the list and the "you're by" line kept under it. Forward is
//  where its camera looks (decision 3): steering is turned by its yaw,
//  radians clockwise from north, before it is sent
//  |viewStick|: the 3D view's own stick (a hand's, in a headset), as a
//  controller's
//  |flown|: the 3D view flies by itself (space_fly.js): what one moves with
//  moves that, and one stands still
var flown = false, viewStick = null, vrMoves = 'jumps', vrHeight = 0;
var viewYaw = null, threeD = false, view3d = null, drawn = [], viewUse = null, viewAim = null, moveHints = true;
try { moveHints = 'off' !== localStorage.getItem('hub-move-hints'); } catch (err) { /* on */ }
try { vrMoves = localStorage.getItem('hub-vr-moves') || 'jumps'; vrHeight = Number(localStorage.getItem('hub-vr-height')) || 0; } catch (err) { /* as it starts */ }
function turned(v) {
    if (null === viewYaw) { return v; }
    var c = Math.cos(viewYaw), s = Math.sin(viewYaw);
    return { x: c * v.x - s * v.z, y: v.y, z: s * v.x + c * v.z, run: v.run };
}
window.hubMap = {
    state: function () { return state; },
    you: function () { return you; },
    zone: function () { return state ? shownZone() : null; },
    standing: function () { return state ? standing() : null; },
    here: function () { var z = state && shownZone(), m = state && standing(); return !!(z && m && m.place === z.id); },
    peopleAt: peopleAt, mobsAt: mobsAt, thingsAt: thingsAt, objectsOf: objectsOf,
    emblemOf: emblemOf, describe: describe, nameOf: nameOf, posAt: posAt, heldOut: heldOut, physicsOf: physicsOf,
    //  a satellite picked in a view (H50 step 3): on the world map too
    showSatellite: showSatellite,
    presenceOf: presenceOf, walkingHere: walkingHere, canOpen: canOpen, gridOf: gridOf,
    send: send, playMove: playMove,
    openBoard: function (leaf) { if (canOpen(leaf)) { openBoard(leaf); } },
    openObject: openObject,
    openIface: openIface,
    openDeck: openDeck,
    enterPortal: function (name) {
        var z = shownZone(), x = z && (z.portals || []).filter(function (p) { return p.name === name; })[0];
        if (x) { enterPortal(x, window.hubMap.here()); }
    },
    onDraw: function (fn) {
        drawn.push(fn);
        return function () { drawn = drawn.filter(function (x) { return x !== fn; }); };
    },
    //  the view's own use of what one stands by (E): |fn|(id) says
    //  whether it took it
    onUse: function (fn) { viewUse = fn; },
    //  |fn(how)|: the view using what's under the pointer (or the middle
    //  of the view, in first person), if it's within reach, as a click
    //  ('use') or a right-click ('configure') would; whether it did. E
    //  and F ask it first, then go by what one stands by
    onAim: function (fn) { viewAim = fn; },
    //  whether a held chess piece shows where it may go (kept on this
    //  device)
    moveHints: function () { return moveHints; },
    setMoveHints: function (on) { moveHints = !!on; try { localStorage.setItem('hub-move-hints', moveHints ? 'on' : 'off'); } catch (err) { /* kept for now */ } },
    //  |quiet|: the view turning with what the hub said, not sent back
    setYaw: function (r, quiet) { viewYaw = r; if (!quiet) { steer(); } },
    //  one walks by the view's own stick: |way| is { x: right, z: back,
    //  run }, each of -1 to 1; null once it's let go
    steerBy: function (way) { viewStick = way; steer(); },
    //  the view flies by itself, or no longer; which way it's to go
    fliesBy: function (on) { flown = !!on; steer(); },
    moving: wanted,
    //  how one moves in a headset (space_vr.js): 'jumps' or
    //  'smooth' (kept on this device)
    vrMoves: function () { return vrMoves; },
    setVrMoves: function (how) { vrMoves = how; try { localStorage.setItem('hub-vr-moves', how); } catch (err) { /* this page only */ } },
    //  how much higher one's eyes are there than by themselves (metres; kept
    //  on this device)
    vrHeight: function () { return vrHeight; },
    setVrHeight: function (by) { vrHeight = by; try { localStorage.setItem('hub-vr-height', String(by)); } catch (err) { /* this page only */ } },
    keysOn: keysOn,
    //  whether |code| is one of |action|'s keys, as the person chose
    bound: bound,
    //  how long a press is held to use what it's on, not go to it
    holdMs: HoldMs,
    //  the turn keys, for the 3D view's own turning (facing.md)
    keyTurn: keyTurn,
    controls: function () { return controls; },
    inWorld: inWorld,
    //  building in 3D (build_building.md §9): the same build mode, bar
    //  and panel; the view sends its edits through here
    building: function () { return building; },
    armed: function () { return armed; },
    selected: function () { return selected; },
    picked: picked,
    withUnder: withUnder,
    picking: function () { return picking; },
    selectMore: selectMore,
    groupEdit: groupEdit,
    partOn: partShown,
    pickPart: pickPart,
    select: function (id) { select(id); },
    wheelOn: wheelOn,
    ownWheel: ownWheel,
    inHeadset: inHeadset,
    edit: edit,
    buildAt: function (at) { buildAt(at); },
    walkTo: function (at) { send('walk', { x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10 }); },
    detail: function () { return detail3d; },
    labels: function () { return labelsMode; },
    labelSize: function () { return labelSize; },
    wires: function () { return wires3d; },
    backdrop: function () { return backdrop3d; },
    //  what's cast to the screens where one stands, to watch (space_casts.js)
    joinScreens: function (on) {
        return Promise.all([import('/web/screens_room.js'), hubPass('/space/screens/pass', 'The screens can’t be reached right now.')]).then(function (got) { return got[0].joinScreens(got[1], on); });
    },
    //  who's speaking now (voice), by their person's id, for the 3D view
    speaking: function () { return voiceSpeaking || {}; },
    //  faces and emoji shown now, by person id: a Map of { face | emoji,
    //  at, until } (ms)
    expressions: function () { return expressions; },
    //  their mouths' shapes now (build_voice.md step 6), by DID: a Map
    mouths: function () { return voice && voice.mouths ? voice.mouths() : null; },
    setBackdrop: function (b) { backdrop3d = b; try { localStorage.setItem('hub-backdrop-3d', b); } catch (e) { /* this page only */ } },
    setWires: setWires,
    setDetail: setDetail,
    detailFound: detailFound,
    foundSlow: foundSlow,
    //  the hub's clock now, ms (decision 5): a globe turned to it (H50)
    hubNow: hubNow,
    throwAim: function () { return throwAim; },
    throwAt: throwAt,
    useAim: function () { return aimed(); },
    useOn: useOn,
    brushOn: brushOn,
    pickedColour: pickedColour,
    sitOn: sitOn,
    mySeat: mySeat,
    goingBy: function () { return goingBy; },
    coarse: coarse,
    //  each kind's size box, for things with none of their own (5b)
    kindSizes: KindSizes,
    //  full screen is the world's frame, not the view alone
    isFull: isFull,
    toggleFull: toggleFull,
};
var switchBox = byId('space-switch'), box3d = byId('space-3d');
//  shown where there are places to draw, and the browser draws WebGL
var webgl = (function () {
    try { var c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); }
    catch (err) { return false; }
})();
function showSwitch() {
    var z = state && shownZone();
    switchBox.hidden = !(webgl && z && z.layout);
}
function pressedOf(three) {
    byId('view-2d').setAttribute('aria-pressed', three ? 'false' : 'true');
    byId('view-3d').setAttribute('aria-pressed', three ? 'true' : 'false');
}
function to3d() {
    if (threeD) { return; }
    leaveView();
    threeD = true;
    pressedOf(true);
    if (!layout.map) { svg.setAttribute('hidden', ''); }
    placeMap();
    showBuild();
    box3d.hidden = false;
    byId('menu-2d').hidden = true;
    try { localStorage.setItem('hub-world-view', '3d'); } catch (err) { /* this page only */ }
    //  the 3D view given the view API alone (web/view_api.js, H42 step
    //  1), not the whole of window.hubMap
    Promise.all([import('/web/space_3d.js'), import('/web/view_api.js')]).then(function (ms) {
        var m = ms[0];
        if (!threeD) { return; }
        view3d = m.start(box3d, ms[1].viewApi(window.hubMap));
        //  build mode's bar and panel, in the 3D view's frame
        if (view3d.adopt) { view3d.adopt(buildBar, buildPanel); }
        //  the view's own buttons and help in the menu, off the view
        if (view3d.tools) { byId('menu-tools').appendChild(view3d.tools); byId('menu-3d').hidden = false; }
        if (view3d.help) { byId('menu-help-3d').appendChild(view3d.help); }
        showBuild();
    }).catch(function () {
        setStatus('The 3D view could not load; showing the map.');
        to2d();
    });
}
function to2d() {
    leaveView();
    if (view3d) {
        stood.slice().forEach(dropStood);
        if (selected) { fillPanel(); }
        //  build mode's parts back where they were
        stage.insertBefore(buildBar, stage.firstChild);
        stage.appendChild(buildPanel);
        if (surfBox) { underView(surfBox); }
        if (gatesBox) { underView(gatesBox); }
        if (uploadBox) { underView(uploadBox); }
        view3d.stop();
        view3d = null;
        //  what it does with E goes with it
        viewUse = null;
        viewAim = null;
    }
    byId('menu-tools').textContent = '';
    byId('menu-help-3d').textContent = '';
    byId('menu-3d').hidden = true;
    byId('menu-2d').hidden = false;
    threeD = false;
    placeMap();
    viewYaw = null;
    drawn = [];
    pressedOf(false);
    box3d.hidden = true;
    try { localStorage.setItem('hub-world-view', '2d'); } catch (err) { /* this page only */ }
    if (state) { draw(); }
    steer();
}
byId('view-3d').addEventListener('click', to3d);
byId('view-2d').addEventListener('click', to2d);

//  ── Views others made (H42 step 2, build_view_host.md): the hub's own
//  and those one is trying, each run in a sandboxed frame by
//  web/view_frame.js, given the view API as messages and nothing else
var boxView = byId('space-view'), viewsMenu = byId('views-menu'), viewFrame = null, viewing = false;
var ActWords = { move: 'move you', use: 'use things', carry: 'carry and throw things', build: 'build' };
function viewSaid(text) { byId('views-said').textContent = text; }
//  a view's page theme (decision 6): the page's controls in its colours
//  while it's in use, unless one keeps one's own; checked by the hub as
//  people's themes are (view_packages.ts viewTheme)
var themeStyle = null;
function keepOwnTheme() { try { return '1' === localStorage.getItem('hub-view-own-theme'); } catch (err) { return false; } }
byId('view-own-theme').checked = keepOwnTheme();
byId('view-own-theme').addEventListener('change', function (e) {
    try { localStorage.setItem('hub-view-own-theme', e.target.checked ? '1' : '0'); } catch (err) { /* this page only */ }
    if (e.target.checked) { viewTheme(null); } else if (viewFrame) { viewTheme(viewFrame.listing); }
});
function viewTheme(listing) {
    if (themeStyle) { themeStyle.remove(); themeStyle = null; }
    if (listing && listing.themeCss && !keepOwnTheme()) {
        themeStyle = document.createElement('style');
        themeStyle.id = 'view-theme';
        themeStyle.textContent = listing.themeCss;
        document.head.appendChild(themeStyle);
    }
}
function leaveView() {
    if (!viewing) { return; }
    viewTheme(null);
    if (viewFrame) { viewFrame.stop(); }
    viewFrame = null;
    viewing = false;
    boxView.hidden = true;
    byId('view-other').setAttribute('aria-pressed', 'false');
}
function toView(listing) {
    if (threeD) { to2d(); }
    leaveView();
    viewing = true;
    if (!layout.map) { svg.setAttribute('hidden', ''); }
    placeMap();
    boxView.hidden = false;
    byId('view-2d').setAttribute('aria-pressed', 'false');
    byId('view-3d').setAttribute('aria-pressed', 'false');
    byId('view-other').setAttribute('aria-pressed', 'true');
    closeViews();
    import('/web/view_frame.js').then(function (m) {
        if (!viewing) { return; }
        viewFrame = m.startFrame(boxView, window.hubMap, listing, { told: setStatus });
        viewTheme(listing);
    }).catch(function () {
        setStatus('That view could not load; showing the map.');
        to2d();
    });
}
function listingLine(v) {
    var li = html('li'), b = html('button', v.name), acts = (v.acts || []).map(function (a) { return ActWords[a] || a; });
    b.type = 'button';
    b.addEventListener('click', function () { toView(v); });
    li.appendChild(b);
    li.appendChild(html('div', (v.words || '') + ('tried' === v.source ? ' (you\u2019re trying it)' : ''), 'dim'));
    li.appendChild(html('div', acts.length ? 'It can ' + acts.join(', ') + '.' : 'It only shows; it can\u2019t do anything as you.', 'dim view-acts'));
    if (v.themeCss) { li.appendChild(html('div', 'It brings a page theme of its own.', 'dim view-acts')); }
    return li;
}
function openViews() {
    viewsMenu.hidden = false;
    byId('view-other').setAttribute('aria-expanded', 'true');
    var list = byId('views-list');
    list.textContent = '';
    viewSaid('');
    fetch('/views.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (got) {
        (got.views || []).forEach(function (v) { list.appendChild(listingLine(v)); });
        if (!(got.views || []).length) { viewSaid('No views here yet.'); }
    }).catch(function () { viewSaid('The list of views could not load.'); });
}
function closeViews() {
    viewsMenu.hidden = true;
    byId('view-other').setAttribute('aria-expanded', 'false');
}
byId('view-other').addEventListener('click', function () { if (viewsMenu.hidden) { openViews(); } else { closeViews(); } });
byId('view-file').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    if (!file) { return; }
    viewSaid('Reading ' + file.name + '\u2026');
    fetch('/view/try', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/zip' }, body: file })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (r) {
            e.target.value = '';
            if (!r.ok) { viewSaid(r.j.error || 'That view could not be taken.'); return; }
            var acts = (r.j.acts || []).map(function (a) { return ActWords[a] || a; });
            //  what it may do, said before it runs (decision 3)
            if (window.confirm('Try "' + r.j.name + '"? ' + (acts.length ? 'It says it will ' + acts.join(', ') + '.' : 'It only shows; it can\u2019t do anything as you.') + ' It sees what you see here, and nothing else.')) {
                toView(r.j);
            } else {
                viewSaid('Not tried. It\u2019s in the list for a few hours if you change your mind.');
            }
        })
        .catch(function () { viewSaid('That view could not be sent.'); });
});
fullChanged();
