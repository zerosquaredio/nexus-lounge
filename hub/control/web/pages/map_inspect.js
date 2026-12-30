//  Inspect in a headset (H56): what's on the panel the view stands by a thing
//  there (web/space_slate.js), and what its buttons do. The page's own panel
//  (thingPanel) has everything; this has what's changed most, by pressing
//  alone; its words are typed on the keyboard there (map_typing.js). One panel:
//  another thing selected, it's that one's, where it stands.
//  Part of the map's script (map.js says how they go together).
var slate = null, slateStep = 1;
var SlateSteps = [[0.01, 1, '1 cm, 1°'], [0.1, 5, '10 cm, 5°'], [0.5, 15, '50 cm, 15°']];
//  presses are sent as one change once they pause this long, or have gone on
//  that long (ms): the hub takes sixty a minute
var SlateRest = 300, SlateMost = 1200;

function openSlate(id) {
    var t = state && state.entities.get(id);
    if (!t) { return; }
    sendSlate();
    slate = newSlate(t);
    select(id, true);
    showSlate(true);
}
//  |was|: where it stood as the panel opened, to put it back there
function newSlate(t) { return { id: t.id, was: t.at && { x: t.at.x, y: t.at.y || 0, z: t.at.z }, next: null, dirty: null, key: '' }; }
function closeSlate() {
    if (!slate) { return; }
    sendSlate();
    slate = null;
    closeTyping();
    if (headset) { headset.slate(null); }
}
//  Another thing selected: its panel instead
function slateFor(id) {
    var t = slate && id && id !== slate.id && 0 === id.indexOf('built:') && state && state.entities.get(id);
    if (!t) { return; }
    sendSlate();
    slate = newSlate(t);
    showSlate(false);
}
//  What it shows having changed: shown again; its thing gone, or building
//  over, closed
function freshSlate() {
    if (!slate) { return; }
    var t = state && state.entities.get(slate.id), zone = state && shownZone();
    if (!headset || !t || !building.on || !zone || t.zone !== zone.id) { closeSlate(); return; }
    if (slateKey(t) !== slate.key) { showSlate(false); }
}
function slateKey(t) { return JSON.stringify([t, building.undoing, slate.next, slateStep]); }
function showSlate(anew) {
    var t = state.entities.get(slate.id);
    slate.key = slateKey(t);
    var rows = slateRows(t);
    headset.slate({
        id: t.id,
        title: t.title || t.kind,
        said: [kindWord(t.kind) + (t.kit ? ', from the kit "' + t.kit + '"' : ''), t.description].filter(Boolean).join('. '),
        rows: rows,
    }, {
        press: function (r, c) { rows[r].cells[c].does(); },
        closed: function () { sendSlate(); slate = null; closeTyping(); },
    }, anew);
}

//  ── Numbers, pressed up and down ─────────────────────────────────────
//  Its place, turn and lean, and size: as they are, or as pressed and not yet
//  heard back from the hub
function slateNow(t) {
    var size = t.size || KindSizes[t.kind] || KindSizes.decoration, lean = t.tilt || {}, next = slate.next || {};
    return {
        at: next.at || { x: t.at.x, y: t.at.y || 0, z: t.at.z },
        turn: next.turn || { facing: t.facing || 0, forward: lean.forward || 0, side: lean.side || 0 },
        size: next.size || { x: size.x, y: size.y, z: size.z },
    };
}
//  |what| of it to be |value|
function slateSet(what, value) {
    var s = slate, now = Date.now();
    s.next = Object.assign({}, s.next);
    s.next[what] = value;
    if (!s.dirty) { s.dirty = {}; s.since = now; }
    s.dirty[what] = true;
    clearTimeout(s.timer);
    s.timer = setTimeout(sendSlate, Math.max(0, Math.min(SlateRest, s.since + SlateMost - now)));
    showSlate(false);
}
function slateAdd(what, k, by) {
    var t = state.entities.get(slate.id), value = t && Object.assign({}, slateNow(t)[what]);
    if (!t) { return; }
    var to = value[k] + by;
    value[k] = 'facing' === k ? (to + 360) % 360 : 'turn' === what ? Math.max(-90, Math.min(90, to)) : Math.round(('size' === what ? Math.max(0.02, to) : to) * 100) / 100;
    slateSet(what, value);
}
function sendSlate() {
    var s = slate;
    if (!s || !s.dirty) { return; }
    clearTimeout(s.timer);
    var id = s.id.replace(/^built:/, ''), sent = s.next, move = { op: 'move', thing: id }, d = s.dirty;
    s.dirty = null;
    //  (what the hub made of it is on its way: shown till then)
    var heard = function () { setTimeout(function () { if (slate === s && s.next === sent) { s.next = null; freshSlate(); } }, 250); };
    if (d.at) { move.at = sent.at; }
    if (d.turn) { move.facing = sent.turn.facing; move.tilt = { forward: sent.turn.forward, side: sent.turn.side }; }
    if (d.at || d.turn) { edit(move, heard); }
    if (d.size) { edit({ op: 'facts', thing: id, size: sent.size }, heard); }
}

//  ── Its rows ─────────────────────────────────────────────────────────
function slateRows(t) {
    var id = t.id.replace(/^built:/, ''), now = slateNow(t), step = SlateSteps[slateStep], rows = [];
    var facts = function (more) { return function () { sendSlate(); edit(Object.assign({ op: 'facts', thing: id }, more)); }; };
    //  |fields|: [name, key, what it says after the number]
    var numbers = function (name, what, fields, by) {
        rows.push({ name: name, cells: [].concat.apply([], fields.map(function (f) {
            var n = now[what][f[1]], add = function (sign) { return function () { slateAdd(what, f[1], sign * by); }; };
            return [{ words: '−', again: true, does: add(-1) }, { words: 'turn' === what ? Math.round(n) + '°' : n.toFixed(2), small: f[0], wide: 1.7 }, { words: '+', again: true, does: add(1) }];
        })) });
    };
    //  one of |options| ([value, words, more]), |current| filled in
    var choice = function (name, options, current, does) {
        rows.push({ name: name, cells: options.map(function (o) { return Object.assign({ words: o[1], on: o[0] === current, does: does(o[0]) }, o[2]); }) });
    };
    //  its words, typed on the keyboard there (map_typing.js)
    var words = function (label, field, max, lines) {
        return { words: label + '…', does: function () {
            typeIn({ title: label + ' of ' + (t.title || t.kind), value: t[field] || '', max: max, lines: lines, done: function (v) {
                if ('title' === field && !v.trim()) { return 'It needs a name.'; }
                var f = { op: 'set', thing: id };
                f[field] = 'title' === field ? v.trim() : v;
                if (v !== (t[field] || '')) { edit(f); }
                return '';
            } });
        } };
    };
    rows.push({ name: 'Words', cells: [words('Name', 'title', 60, 1), words('Description', 'description', 1000, 3)].concat('sign' === t.kind ? [words('What it reads', 'text', 280, 3)] : []) });
    choice('Steps of', SlateSteps.map(function (s, i) { return [i, s[2]]; }), slateStep, function (i) { return function () { slateStep = i; showSlate(false); }; });
    numbers('Position', 'at', [['east', 'x'], ['up', 'y'], ['south', 'z']], step[0]);
    if ('light' !== t.kind) { numbers('Angle', 'turn', [['faces', 'facing'], ['forward', 'forward'], ['sideways', 'side']], step[1]); }
    if (!t.figure) {
        numbers('Size', 'size', [['wide', 'x'], ['high', 'y'], ['deep', 'z']], step[0]);
        var whole = function (k) {
            return function () {
                var s = slateNow(state.entities.get(t.id)).size, r = function (n) { return Math.max(0.02, Math.round(n * k * 100) / 100); };
                slateSet('size', { x: r(s.x), y: r(s.y), z: r(s.z) });
            };
        };
        rows.push({ name: 'All of it', cells: [{ words: 'Smaller', again: true, does: whole(1 / 1.1) }, { words: 'Larger', again: true, does: whole(1.1) }] });
    }
    //  back as they were, as the page's own panel has it
    var was = slate.was, back = [];
    if (was) { back.push({ words: 'Its place', off: Math.abs(was.x - now.at.x) + Math.abs(was.y - now.at.y) + Math.abs(was.z - now.at.z) < 0.005, does: function () { slateSet('at', was); } }); }
    if ('light' !== t.kind) { back.push({ words: 'Upright', off: !now.turn.facing && !now.turn.forward && !now.turn.side, does: function () { slateSet('turn', { facing: 0, forward: 0, side: 0 }); } }); }
    if (!t.figure) { back.push({ words: 'Its own size', does: facts({ ownSize: true }) }); }
    rows.push({ name: 'Reset', cells: back });
    var colours = t.figure || t.globe ? null : t.model ? modelColour(t) : { now: t.colour || '', set: function (c) { return facts({ colour: c }); } };
    if (colours && colours.waits) { rows.push({ name: 'Colour', cells: [{ words: 'Reading its model…' }] }); } else if (colours) {
        choice('Colour', [['', 'none', { wide: 2 }]].concat(Object.keys(Colours).map(function (n) { return [Colours[n], '', { fill: Colours[n] }]; })), colours.now, colours.set);
    }
    if ('partition' !== t.kind) { choice('Solid', [[false, 'Walk through it'], [true, 'Stops people']], !!t.solid, function (on) { return facts({ solid: on }); }); }
    var carry = t.carry || { by: 'none', leaves: 'home' };
    choice('Picked up by', [['none', 'No one'], ['own', 'Builders here'], ['any', 'Anyone']], carry.by, function (by) { return facts({ carry: { by: by, leaves: carry.leaves } }); });
    rows.push({ name: '', cells: undoItems().map(function (x) { return { words: x.words + (x.state ? ': ' + x.state : ''), off: !!x.off && !slate.dirty, does: function () { sendSlate(); x.does(); } }; }) });
    return rows;
}
//  A thing drawn as a model is coloured by its materials, all of them at once
//  here, whatever else was changed of each kept: { now, set(c) }, |now| the
//  colour they all have; { waits } till the hub has read it; null if it can't
function modelColour(t) {
    var key = partingKey(t), has = partings[key], id = t.id.replace(/^built:/, '');
    if (!has) {
        if (slate.asked !== key) {
            slate.asked = key;
            slate.unread = false;
            var s = slate;
            edit({ op: 'parting', thing: id }, function (r) {
                if (r.ok && r.parting) { partings[key] = r.parting; } else { s.unread = true; }
                if (slate === s && state.entities.get(s.id)) { showSlate(false); }
            }, true);
        }
        return slate.unread ? null : { waits: true };
    }
    if (!has.materials.length) { return null; }
    var of = function (m) { return (t.materials || {})[m] || {}; }, first = of(has.materials[0].m).colour || '';
    return {
        now: has.materials.every(function (x) { return (of(x.m).colour || '') === first; }) ? first : null,
        set: function (c) {
            return function () {
                var all = {};
                has.materials.forEach(function (x) {
                    var now = of(x.m), to = {}, any = false;
                    MaterialKeys.forEach(function (k) {
                        to[k] = 'colour' === k ? c || null : undefined === now[k] ? null : now[k];
                        any = any || null !== to[k];
                    });
                    all[x.m] = any ? to : null;
                });
                sendSlate();
                edit({ op: 'facts', thing: id, materials: all });
            };
        },
    };
}
