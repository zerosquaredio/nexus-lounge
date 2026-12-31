//  Moving: keys, pads and touch, the way one faces, and how the page is laid out.
//  Part of the map's script (map.js says how they go together).

//  ── Controls (build_places_physics.md, decisions 11 and 13): one set
//  of actions, bound from keys and any controller or joystick, several
//  at once. Keys move one while the map has focus; a change of way or
//  speed is one message, holding sends nothing more
var Actions = ['forward', 'back', 'left', 'right', 'up', 'down', 'run', 'jump', 'use', 'configure', 'turnLeft', 'turnRight', 'sit', 'talk', 'labels', 'mic', 'chat',
    'fullscreen', 'firstPerson', 'fly', 'throw', 'wheel', 'neutral', 'happy', 'sad', 'angry', 'surprised', 'relaxed'];
var KeyDefaults = { forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    up: ['Space'], down: ['KeyC'], run: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], use: ['KeyE'], configure: ['KeyF'], turnLeft: ['Comma'], turnRight: ['Period'], sit: ['KeyX'], talk: ['KeyZ'], labels: ['KeyL'],
    mic: ['KeyM'], chat: ['KeyY', 'Enter'], fullscreen: ['KeyV'], firstPerson: ['KeyP'], fly: ['KeyG'], throw: ['KeyT'], wheel: ['KeyR'], neutral: ['Digit0'], happy: ['Digit1'], sad: ['Digit2'], angry: ['Digit3'],
    surprised: ['Digit4'], relaxed: ['Digit5'] };
var Presets = {
    //  a standard controller (Xbox, PlayStation): the browser's own layout
    controller: { moveX: { axis: 0 }, moveY: { axis: 1 }, turn: { axis: 2 }, up: { button: 7 }, down: { button: 6 }, jump: { button: 0 }, use: { button: 2 }, configure: { button: 3 }, run: { button: 10 } },
    //  a flight stick: roll and pitch move, the throttle sets the speed
    flight: { moveX: { axis: 0 }, moveY: { axis: 1 }, throttle: { axis: 2, invert: true }, up: { button: 4 }, down: { button: 5 }, jump: { button: 1 }, use: { button: 2 } }
};
var controls = { keys: KeyDefaults, pads: {}, preset: 'controller', dead: 0.15 };
try {
    fetch('/me/controls.json', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
        if (c && c.keys) { controls = c; }
    }).catch(function () {});
} catch (err) { /* no controls saved: the defaults */ }
var pressed = {}, padWas = {}, sentKey = 'stop';
//  an action saved controls don't name yet (turning, added later) has
//  its default keys
function bound(action, code) { return (controls.keys[action] || KeyDefaults[action] || []).indexOf(code) >= 0; }
function keyAction(code) {
    for (var i = 0; i < Actions.length; i++) { if (bound(Actions[i], code)) { return true; } }
    return false;
}
function inWorld() { return !!(state && standing()); }
function mayFly() {
    var z = shownZone(), ph = z && physicsOf(z);
    return !!(ph && ('weightless' === ph.mode || ph.fly));
}
//  a controller's binding for |action|: its layout, a saved one for its
//  name, or the preset
function padBinding(pad, action) {
    var mine = controls.pads && controls.pads[pad.id];
    var set = Presets[('standard' === pad.mapping ? 'controller' : controls.preset) || 'controller'] || Presets.controller;
    return (mine && mine[action]) || set[action];
}
function axisOf(pad, b) {
    if (!b || 'number' !== typeof b.axis) { return 0; }
    var v = pad.axes[b.axis] || 0;
    if (b.invert) { v = -v; }
    var dead = 'number' === typeof b.dead ? b.dead : controls.dead;
    if (Math.abs(v) < dead) { return 0; }
    return Math.max(-1, Math.min(1, v * ('number' === typeof b.sens ? b.sens : 1)));
}
function buttonOf(pad, b) {
    if (!b) { return false; }
    if ('number' === typeof b.button) { var x = pad.buttons[b.button]; return !!(x && (x.pressed || x.value > 0.5)); }
    if ('number' === typeof b.axis) { return axisOf(pad, b) > 0.5; }
    return false;
}
//  Controllers count only while this page's window has focus: browsers
//  show a controller to every visible page, so two windows side by
//  side (two accounts) would both move at a push of the stick
function pads() {
    if (!document.hasFocus()) { return []; }
    var list = navigator.getGamepads ? navigator.getGamepads() : [];
    var out = [];
    for (var i = 0; i < list.length; i++) { if (list[i] && list[i].connected) { out.push(list[i]); } }
    return out;
}
//  The way all the inputs together say, and whether running
function wanted() {
    var k = function (a) { return Object.keys(pressed).some(function (c) { return pressed[c] && bound(a, c); }) ? 1 : 0; };
    var fly = flown || mayFly();
    var v = { x: k('right') - k('left'), y: fly ? k('up') - k('down') : 0, z: k('back') - k('forward'), run: !!k('run') };
    pads().forEach(function (pad) {
        var x = axisOf(pad, padBinding(pad, 'moveX')), z = axisOf(pad, padBinding(pad, 'moveY'));
        var t = padBinding(pad, 'throttle');
        var share = t ? (axisOf(pad, t) + 1) / 2 : 1;
        v.x += x * share;
        v.z += z * share;
        if (fly) { v.y += (buttonOf(pad, padBinding(pad, 'up')) ? 1 : 0) - (buttonOf(pad, padBinding(pad, 'down')) ? 1 : 0); }
        v.run = v.run || buttonOf(pad, padBinding(pad, 'run'));
    });
    if (viewStick) { v.x += viewStick.x; v.z += viewStick.z; v.run = v.run || viewStick.run; }
    var len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    if (len > 1) { v.x /= len; v.y /= len; v.z /= len; }
    return v;
}
//  Sent only when the way or speed, rounded as the hub rounds them,
//  changes, and at most one in SteerMs (the latest kept), well under
//  what the hub takes in a second (live.ts, MaxMovesPerSecond)
var AgainMs = 60, againTimer = null;
var SteerMs = 100, HeadSteps = 64, steerAt = 0, steerTimer = null;
function steer() {
    if (!inWorld()) { return; }
    var wait = steerAt + SteerMs - Date.now();
    if (wait > 0) {
        if (!steerTimer) { steerTimer = setTimeout(function () { steerTimer = null; steer(); }, wait); }
        return;
    }
    var v = flown ? { x: 0, y: 0, z: 0, run: false } : turned(wanted());
    //  held on, looked at again: a wall come to, or its end
    clearTimeout(againTimer);
    if (Math.abs(v.x) + Math.abs(v.z) >= 0.1) {
        againTimer = setTimeout(steer, AgainMs);
        var along = alongWall({ x: v.x, y: v.y, z: v.z }, v.run);
        v = { x: along.x, y: along.y, z: along.z, run: v.run };
    }
    //  the way in HeadSteps, the speed in quarters (own_walk.js)
    var across = Math.sqrt(v.x * v.x + v.z * v.z), size = Math.min(1, Math.sqrt(across * across + v.y * v.y));
    var part = 2 * Math.PI / HeadSteps, share = Math.ceil(size * 4 - 0.02) / 4;
    var way = Math.round(Math.atan2(v.z, v.x) / part) * part, rise = Math.round(Math.atan2(v.y, across) / part) * part;
    var q = function (n) { return Math.round(n * share * 1000) / 1000; };
    //  the 3D view has a forward of its own: one faces it while moving
    //  any way (strafing, backing) (facing.md); not while the
    //  view flies by itself, or builds in a headset (one faces the way one walks)
    var facing = null === viewYaw || flown || (building && building.on && headset) ? null : roundFace(viewYaw * 180 / Math.PI);
    var moving = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z) >= 0.1;
    var to = { x: q(Math.cos(rise) * Math.cos(way)), y: q(Math.sin(rise)), z: q(Math.cos(rise) * Math.sin(way)) };
    var key = moving ? [to.x, to.y, to.z, v.run, facing].join(',') : 'stop';
    if (key === sentKey) {
        if (!moving && null !== facing) { sendFace(facing); }
        return;
    }
    //  not connected just now: nothing is sent, so nothing is marked sent
    if (!ws || 1 !== ws.readyState) { return; }
    sentKey = key;
    steerAt = Date.now();
    if (!moving) {
        send('stop', { step: stepped(null) });
        if (null !== facing) { sendFace(facing); }
        return;
    }
    var head = { x: to.x, y: to.y, z: to.z, run: v.run };
    if (null !== facing) { head.facing = facing; faceSent = facing; }
    head.step = stepped({ x: head.x, y: head.y, z: head.z }, head.run);
    send('head', head);
}

//  ── Facing (facing.md): the way one faces, turned on the spot with
//  the turn keys or a controller's turn axis (on the map), or by the 3D
//  view's own turning; sent as one of FaceSteps ways, only when that
//  changes, at most one in SteerMs (the latest kept)
var FaceSteps = 32, TurnDegPerSecond = 126;
var faceSent = null, faceAt = 0, faceTimer = null, faceWant = null, turnLoop = 0, turnLast = 0, mapFacing = null;
function roundFace(d) { var s = 360 / FaceSteps; return Math.round(Math.round((((d % 360) + 360) % 360) / s) * s) % 360; }
function sendFace(deg) {
    if (!inWorld()) { return; }
    var f = roundFace(deg), mine = standing();
    faceWant = f;
    if (mine && mine.facing === f) { faceSent = f; return; }
    if (f === faceSent && Date.now() - faceAt < 1000) { return; }
    var wait = faceAt + SteerMs - Date.now();
    if (wait > 0) {
        if (!faceTimer) { faceTimer = setTimeout(function () { faceTimer = null; if (null !== faceWant) { sendFace(faceWant); } }, wait); }
        return;
    }
    if (!ws || 1 !== ws.readyState) { return; }
    faceSent = f;
    faceAt = Date.now();
    send('face', { facing: f });
}
//  how hard one turns now, right positive: the turn keys, and (on the
//  map; the 3D view reads its own stick) a controller's turn axis
function keyTurn() {
    var k = function (a) { return Object.keys(pressed).some(function (c) { return pressed[c] && bound(a, c); }) ? 1 : 0; };
    return k('turnRight') - k('turnLeft');
}
function turnNow() {
    var t = keyTurn();
    if (null === viewYaw) {
        pads().forEach(function (pad) { t += axisOf(pad, padBinding(pad, 'turn')); });
    }
    return Math.max(-1, Math.min(1, t));
}
//  on the map: turning while a turn key or the axis is held, each frame
function turnFrame(now) {
    turnLoop = 0;
    var t = null === viewYaw ? turnNow() : 0;
    if (!t || !inWorld()) { mapFacing = null; return; }
    var mine = standing();
    if (null === mapFacing) { mapFacing = mine && 'number' === typeof mine.facing ? mine.facing : 0; turnLast = now; }
    mapFacing = (mapFacing + t * TurnDegPerSecond * Math.min(0.1, (now - turnLast) / 1000) + 360) % 360;
    turnLast = now;
    sendFace(mapFacing);
    turnLoop = requestAnimationFrame(turnFrame);
}
function turnStart() { if (!turnLoop && null === viewYaw) { turnLoop = requestAnimationFrame(turnFrame); } }
function act(action) {
    if (!inWorld()) { return; }
    if ('jump' === action) {
        var v = turned(wanted()), moving = Math.abs(v.x) + Math.abs(v.z) > 0.1;
        send('jump', moving ? { x: v.x, y: 0, z: v.z } : {});
    } else if ('use' === action && viewAim && viewAim('use')) {
        //  what the pointer is on, within reach (the 3D view's)
    } else if ('configure' === action && viewAim && viewAim('configure')) {
        //  its status and settings, likewise
    } else if ('use' === action) {
        //  through the door, gate or portal one stands by (a gate is gone
        //  through by its name, as a click on it does)
        var mine = standing(), near = mine && mine.near;
        if (near && /^exit:/.test(near)) { send('go', { exit: near.slice(5) }); }
        else if (near && /^gate:/.test(near)) { send('go', { exit: near.slice(5) }); }
        else if (near && /^portal:/.test(near)) {
            var z = shownZone(), x = z && (z.portals || []).filter(function (p) { return 'portal:' + p.name === near; })[0];
            if (x) { enterPortal(x, true); }
        } else if (near && viewUse && viewUse(near)) {
            //  the view's own use of it (the 3D view: a chessboard looked
            //  at, H49)
        } else if (near) {
            //  what one stands by (facing.md): a board opens, a mob or
            //  object its panel, as a held click would
            var by = state.entities.get(near);
            if (by && 'leaf' === by.type && canOpen(by)) { openBoard(by); }
            else if (by && 'object' === by.type) { openObject(by.id); }
            //  a node terminal: its drives
            else if (by && 'built' === by.type && (by.terminal || by.arcade)) { openObject(by.id); }
            //  a thing that takes one somewhere: gone by
            else if (by && 'built' === by.type && by.takes) { send('go', { exit: by.id }); }
            //  a seat (H43 step c): one that stays put is sat on; one
            //  that may be carried, its panel (held E sits: keyDown)
            else if (by && 'built' === by.type && (by.seats || []).length && !by.heldBy) {
                if (by.carry) { openObject(by.id); } else { sitOn(by.id); }
            }
            else { useNear(); }
        } else { useNear(); }
    } else if ('configure' === action) {
        //  the secondary use (the owner's, 2026-12-21): the status and
        //  settings of what one stands by, in its panel
        var mine2 = standing(), near2 = mine2 && mine2.near, it = near2 && state.entities.get(near2);
        //  (a thing holding a game: the game's, H49)
        if (it && 'built' === it.type && it.game && state.entities.get(it.game)) { openObject(it.game); }
        else if (it && ('object' === it.type || 'built' === it.type)) { openObject(it.id, 'configure'); }
        else if (it && 'leaf' === it.type && canOpen(it)) { openBoard(it); }
        else if (!useTerminalNear('storage')) { setStatus('Walk up to something first to see its status and settings.'); }
    } else if ('sit' === action) {
        //  sitting down, or up again (H43 step c)
        if (mySeat()) { standUp(); return; }
        var seat = seatNear();
        if (seat) { sitOn(seat.id); } else { setStatus('There’s nothing to sit on near you.'); }
    }
}
//  E held by a seat that may be carried: sat on once held HoldMs; let
//  go sooner, its panel
var useHeld = null;
svg.setAttribute('tabindex', '0');
svg.setAttribute('aria-label', 'The map. While it has focus, move with the keys you chose in Controls (W A S D or the arrows by default), < and > to turn where you stand, Space to jump, E to go through a door or gate, L to show labels: all, nearby, people only or none, M for your mic, Y or Enter to the chat, Escape for the Menu.');
function keyDown(e) {
    //  Shift and F1 to F6: no face, then the five, as VRChat's gesture keys
    var fkey = /^F([1-6])$/.exec(e.code);
    if (fkey && e.shiftKey && inWorld() && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) { express({ face: FaceList[Number(fkey[1]) - 1][0] }); }
        return;
    }
    if (inWorld() && toolKey(e)) { return; }
    if (!inWorld() || e.ctrlKey || e.metaKey || e.altKey || !keyAction(e.code)) { return; }
    e.preventDefault();
    if (!e.repeat) {
        //  Space: up where one may fly, else a jump
        if (bound('jump', e.code) && !((flown || mayFly()) && bound('up', e.code))) { act('jump'); }
        if (bound('sit', e.code)) { act('sit'); }
        if (bound('configure', e.code)) { act('configure'); }
        if (bound('labels', e.code)) { nextLabels(); }
        if (bound('talk', e.code)) { talkHeld(true); }
        if (bound('mic', e.code) && voice && !micBtn.hidden) { micBtn.click(); }
        if (bound('wheel', e.code)) { openWheel(e.target); return; }
        for (var fi = 0; fi < FaceList.length; fi++) {
            if (bound(FaceList[fi][0], e.code)) { express({ face: FaceList[fi][0] }); }
        }
        //  to the chat's box (not Enter while building: that places
        //  what's picked)
        if (bound('chat', e.code) && !('Enter' === e.code && building.on)) {
            var box = byId('chat-text');
            if (box && !box.disabled) { box.focus(); return; }
        }
        var movable = bound('use', e.code) && !mySeat() && seatNear();
        var mine0 = standing();
        if (movable && movable.carry && mine0 && mine0.near === movable.id) {
            if (useHeld) { clearTimeout(useHeld.timer); }
            useHeld = { code: e.code, id: movable.id, timer: setTimeout(function () { useHeld = null; sitOn(movable.id); }, HoldMs) };
        } else if (bound('use', e.code)) { act('use'); }
    }
    pressed[e.code] = true;
    steer();
    if (keyTurn()) { turnStart(); }
}
//  the keys on |el| while it has focus, but those |skip| says (the 3D
//  view turns with the arrows)
function keysOn(el, skip) {
    el.addEventListener('keydown', function (e) { if (e.target === el && !(skip && skip(e.code))) { keyDown(e); } });
    el.addEventListener('keyup', function (e) {
        if (useHeld && useHeld.code === e.code) { clearTimeout(useHeld.timer); var id = useHeld.id; useHeld = null; openObject(id); }
        if (bound('talk', e.code)) { talkHeld(false); }
        if (pressed[e.code]) { delete pressed[e.code]; steer(); }
    });
    el.addEventListener('blur', function () { pressed = {}; steer(); talkHeld(false); });
}
keysOn(svg, null);
//  The world's frame (mapPane): full screen is the whole of it, the
//  bar, the view and the text panel together; the browser's own where
//  it has it for a part of the page, else the frame over the whole
//  window. The text panel beside the view or over it (the HUD), and the
//  map beside the 3D view, as one chose (kept on this device)
var stage = byId('map-stage'), world = byId('world'), fullBtn = byId('world-full');
var layout = { text: true, map: true, hud: false };
try {
    var keptLayout = JSON.parse(localStorage.getItem('hub-world-layout') || '{}');
    ['text', 'map', 'hud'].forEach(function (k) { if ('boolean' === typeof keptLayout[k]) { layout[k] = keptLayout[k]; } });
} catch (err) { /* as it starts */ }
function showLayout() {
    world.classList.toggle('no-text', !layout.text);
    showModes();
    byId('show-text').checked = layout.text;
    byId('show-map').checked = layout.map;
    byId('show-hud').checked = layout.hud;
    byId('show-labels').value = labelsMode;
    byId('label-size').value = labelSize;
    byId('show-hud').disabled = !layout.text;
    placeMap();
}
byId('show-labels').addEventListener('change', function () { setLabels(this.value, false); });
byId('label-size').addEventListener('change', function () {
    labelSize = this.value;
    try { localStorage.setItem('hub-label-size', labelSize); } catch (e) { /* this page only */ }
});
//  in 3D, the map in the text panel, where one wants it
function placeMap() {
    //  the map beside the 3D view, or a view someone made (H42), as it is
    var aside = threeD || viewing;
    var side = byId('side-map'), there = aside && (drawer.on() || (layout.map && layout.text));
    if (there && svg.parentNode !== side) { side.appendChild(svg); }
    if (!aside && svg.parentNode !== stage) { stage.insertBefore(svg, buildPanel); }
    side.hidden = !there;
    drawer.set(drawer.on(), !!aside);
    //  (the 2D stage, with nothing in it, out of the 3D view's way)
    stage.hidden = !!aside;
    if (state) { draw(); }
}
['text', 'map', 'hud'].forEach(function (k) {
    byId('show-' + k).addEventListener('change', function (e) {
        layout[k] = e.target.checked;
        try { localStorage.setItem('hub-world-layout', JSON.stringify(layout)); } catch (err) { /* this page only */ }
        showLayout();
    });
});
function isFull() { return document.fullscreenElement === world || world.classList.contains('full'); }
//  The HUD over the view where there's room for it: a wide screen, or
//  full screen on a phone (its view is too short otherwise). On a
//  narrow screen, the text panel under the view flows with the page,
//  unless it is in a box of its own (full screen, the HUD)
var narrow = window.matchMedia ? window.matchMedia('(max-width: 60rem)') : null;
var onPhone = false;
function showModes() {
    //  (on a phone, all view with a drawer, whatever one chose)
    var drawn = !!(phoneScreen && phoneScreen.matches);
    if (drawn !== onPhone) {
        onPhone = drawn;
        world.classList.toggle('full', drawn);
    }
    drawer.set(drawn, !!(threeD || viewing));
    var hud = !drawn && layout.text && layout.hud && (isFull() || !(narrow && narrow.matches));
    world.classList.toggle('hud', hud);
    world.classList.toggle('flow', !isFull() && !hud);
}
[narrow, phoneScreen].forEach(function (m) {
    if (m && m.addEventListener) { m.addEventListener('change', fullChanged); }
});
function fullChanged() {
    var full = isFull();
    showLayout();
    fullBtn.textContent = full ? 'Exit full screen' : 'Full screen';
    fullBtn.title = full ? 'Exit full screen (V or Esc)' : 'Full screen (V)';
    fullBtn.hidden = false;
    if (onPhone) {
        //  the world fills the page there already: what's left to hide is
        //  the browser's own (an iPhone's can't be)
        full = !!document.fullscreenElement;
        fullBtn.textContent = full ? 'Show the browser\u2019s bars' : 'Hide the browser\u2019s bars';
        fullBtn.title = '';
        fullBtn.hidden = !(world.requestFullscreen && document.fullscreenEnabled);
    }
    fullBtn.setAttribute('aria-pressed', full ? 'true' : 'false');
}
function toggleFull() {
    if (document.fullscreenElement === world) {
        if (document.exitFullscreen) { document.exitFullscreen(); }
    } else if (onPhone) {
        if (world.requestFullscreen) { world.requestFullscreen().catch(function () { /* as it was */ }); }
    } else if (world.classList.contains('full')) {
        world.classList.remove('full');
    } else if (world.requestFullscreen && document.fullscreenEnabled !== false) {
        world.requestFullscreen().catch(function () { world.classList.add('full'); fullChanged(); });
    } else {
        world.classList.add('full');
    }
    fullChanged();
    byId('world-menu').open = false;
    focusView();
}
fullBtn.addEventListener('click', toggleFull);
document.addEventListener('fullscreenchange', fullChanged);
//  a menu closes on a click or tap elsewhere, and on Escape
document.addEventListener('click', function (e) {
    world.querySelectorAll('details.drop[open]').forEach(function (d) {
        //  (the menu is one of the drawer's parts)
        if (!d.contains(e.target) && !(drawer.on() && 'world-menu' === d.id)) { d.open = false; }
    });
});
world.addEventListener('keydown', function (e) {
    if ('Escape' !== e.key) { return; }
    var open = world.querySelector('details.drop[open]');
    if (open) { e.preventDefault(); e.stopPropagation(); open.open = false; open.querySelector('summary').focus(); return; }
    //  in build mode, a step back each time (H44 step 4): the tool
    //  picked, then the thing selected, then build mode itself; not
    //  while typing, nor what a question's own Escape took
    var t = e.target;
    if (e.defaultPrevented || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) { return; }
    if (stopAiming()) { e.preventDefault(); e.stopPropagation(); return; }
    stepBack(e);
});
//  (on a phone the world is always full, which Escape on the view would
//  take as asking to leave)
world.addEventListener('keydown', function (e) {
    if (!onPhone || 'Escape' !== e.key || (e.target !== svg && 'CANVAS' !== e.target.tagName)) { return; }
    e.stopPropagation();
    if (stopAiming()) { e.preventDefault(); return; }
    if (!building.on) { e.preventDefault(); drawer.show('controls'); } else { stepBack(e); }
}, true);
function stepBack(e) {
    var t = e.target;
    //  nothing to back out of, on the view itself: the Menu, as VRChat's
    //  and Resonite's open theirs (the owner's, 2026-12-18)
    if (!building.on) {
        if (t && (t === svg || t.tagName === 'CANVAS') && !world.classList.contains('full') && !document.fullscreenElement) {
            var menu = byId('world-menu');
            e.preventDefault();
            menu.open = true;
            var first = menu.querySelector('.drop-body input, .drop-body select, .drop-body button');
            if (first) { first.focus(); }
        }
        return;
    }
    e.preventDefault();
    if (armed) { armed = null; showBuild(); setStatus('Tool put down.'); return; }
    if (picking) { pickMore(false); return; }
    if (selected) { select(null); return; }
    edit({ op: 'mode', on: false });
}
svg.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) { return; }
    //  in build mode with something to add picked, Enter on the map
    //  places it where one stands, for those not using a pointer (H44
    //  step 4)
    if ('Enter' === e.key && e.target === svg && building.on && armed && 'paint' !== armed && 'resize' !== armed) {
        var zoneNow = shownZone(), me = standing();
        if (zoneNow && me && me.at && me.place === zoneNow.id) {
            e.preventDefault();
            var p = posAt(me, zoneNow);
            buildAt({ x: p.x, z: p.z });
            return;
        }
    }
    //  the throw key held on the map (2D): let go, thrown the way one
    //  faces, a little up, the harder the longer held (as in 3D)
    if (bound('throw', e.code) && inWorld() && !building.on) { throwCharge = performance.now(); }
    if (bound('fullscreen', e.code) || ('Escape' === e.code && world.classList.contains('full'))) {
        e.preventDefault();
        toggleFull();
    }
});
//  Build mode (build_building.md §8.2): the hub says whether one is in
//  it and where edits go (space.building); the map shows it (an orange
//  border, a bar) and sends structured edits (space.edit)
var buildBtn = byId('build-btn'), buildBar = byId('build-bar'), buildPanel = byId('build-panel');
//  the thing panel's sections open, by name, kept as it is redrawn
var buildOpen = { 'Name and words': true, Look: true };
var buildShownOn = false, building = { on: false }, buildAvail = null, statusZone = null, kinds = [], armed = null, selected = null, surfacesOpen = false, uploadOpen = false, uploadBox = null, gatesOpen = false, gatesBox = null, gateTo = '';
