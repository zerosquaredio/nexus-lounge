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
//  |n|: the part of its model it's about, or null, all of it; |tree|: the tree
//  shown instead, what's in { id (null: the place), n }, and which |page| of it
function newSlate(t) { return { id: t.id, n: null, tree: null, page: 0, was: t.at && { x: t.at.x, y: t.at.y || 0, z: t.at.z }, next: null, dirty: null, from: null, key: '' }; }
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
//  The part of |id| it's about, while it shows it
function slatePart(id) { return slate && slate.id === id && !slate.tree ? slate.n : null; }
function slateKey(t) { return JSON.stringify([t, building.undoing, slate.next, slateStep, slate.n, slate.tree, slate.page, slate.tree ? thingsHere(shownZone()).map(function (x) { return [x.id, titleOf(x), x.under]; }) : 0]); }
function showSlate(anew) {
    var t = state.entities.get(slate.id);
    slate.key = slateKey(t);
    //  (its part taken off, or its model another: all of it again)
    if (null !== slate.n && !slatePartOf(t)) { slate.n = null; }
    var part = null !== slate.n && slatePartOf(t), tree = slate.tree;
    var rows = tree ? treeRows(t) : part ? slatePartRows(t, part) : slateRows(t);
    headset.slate({
        id: t.id,
        title: tree ? treeTitle() : part ? part.p.name : titleOf(t),
        said: tree ? '' : part ? 'A part of ' + titleOf(t) + (part.p.held ? '. It’s held by the model’s bones, so it can only be hidden or taken off.' : '') : [(t.empty ? groupWords(t) : kindWord(t.kind)) + (t.kit ? ', from the kit "' + t.kit + '"' : ''), t.description].filter(Boolean).join('. '),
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
    if (null !== slate.n) {
        //  a part's: how far it's moved (metres) and turned, and times as large
        var c = (t.parts || {})[slate.n] || {}, at = c.at || [0, 0, 0], turn = c.turn || [0, 0, 0], per = partings[partingKey(t)].per;
        return {
            at: next.at || { x: at[0] * per, y: at[1] * per, z: at[2] * per },
            turn: next.turn || { forward: turn[0], facing: turn[1], side: turn[2] },
            size: next.size || { x: c.size || 1 },
        };
    }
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
    //  (all of it larger just before: that first, as it's asked for otherwise)
    if ('size' === what && slate.from) { sendSlate(); slate.from = null; }
    var to = value[k] + by;
    value[k] = 'facing' === k ? (to + 360) % 360 : 'turn' === what ? (null === slate.n ? Math.max(-90, Math.min(90, to)) : (to + 540) % 360 - 180) : Math.round(('size' === what ? Math.max(null === slate.n ? 0.02 : 0.05, to) : to) * 100) / 100;
    slateSet(what, value);
}
function sendSlate() {
    var s = slate;
    if (!s || !s.dirty) { return; }
    clearTimeout(s.timer);
    var id = s.id.replace(/^built:/, ''), sent = s.next, move = { op: 'move', thing: id }, d = s.dirty;
    s.dirty = null;
    //  (what the hub made of it is on its way: shown till then)
    var heard = function () { setTimeout(function () { if (slate === s && s.next === sent) { s.next = null; s.from = null; freshSlate(); } }, 250); };
    if (null !== s.n) {
        var none = function (v) { return v.some(Boolean) ? v : null; }, part = {}, ask = { op: 'facts', thing: id, parts: {} };
        if (d.at) { part.at = none([sent.at.x, sent.at.y, sent.at.z]); }
        if (d.turn) { part.turn = none([sent.turn.forward, sent.turn.facing, sent.turn.side]); }
        if (d.size) { part.size = sent.size.x; }
        ask.parts[s.n] = part;
        edit(ask, heard);
        return;
    }
    if (d.at) { move.at = sent.at; }
    if (d.turn) { move.facing = sent.turn.facing; move.tilt = { forward: sent.turn.forward, side: sent.turn.side }; }
    if (d.at || d.turn) { edit(move, heard); }
    //  (all of it so many times larger, what's under it too, rather than to a size)
    if (d.size && s.from) {
        var times = sent.size.x / s.from.x;
        s.from = sent.size;
        edit({ op: 'facts', thing: id, scale: times }, heard);
    } else if (d.size) { edit({ op: 'facts', thing: id, size: sent.size }, heard); }
}
//  All of it |k| times as large as it's shown; |s.from|, how large the hub has it
function slateWhole(t, k) {
    var s = slate, now = slateNow(t).size, to = { x: now.x * k, y: now.y * k, z: now.z * k };
    if (Math.max(to.x, to.y, to.z) < 0.02) { return; }
    //  (one side pressed just before: that first)
    if (!s.from) { sendSlate(); s.from = now; }
    slateSet('size', to);
}

//  ── The tree there ───────────────────────────────────────────────────
//  A level of it at a time, as many lines as there's room for: a name goes to
//  that one, its arrow to what's in it, Up to what this is in
var TreeLines = 9;
function slatePartOf(t) {
    var has = partings[partingKey(t)];
    return (has && partsTree(t, has).filter(function (x) { return x.p.n === slate.n && !x.off; })[0]) || null;
}
//  |of|: what's in { id, n }, shown, at the page |one| of them is on
function showTree(of, one) {
    sendSlate();
    slate.next = null;
    slate.tree = of;
    slate.page = 0;
    slate.find = one || null;
    showSlate(false);
}
//  The thing |id|, or its part |n|, chosen: its panel
function slateChoose(id, n) {
    if (putUnderThis(id)) { return; }
    sendSlate();
    slate.next = null;
    slate.tree = null;
    if (id !== slate.id) { select(id, true); }
    if (!slate || slate.id !== id) { return; }
    slate.n = n;
    partOn = null === n ? null : { thing: id, n: n };
    showSlate(false);
}
function treeTitle() {
    var of = slate.tree, t = of.id && state.entities.get(of.id), has = t && partings[partingKey(t)];
    return 'In ' + (!t ? nameOf(shownZone()) : null === of.n || !has ? titleOf(t) : has.parts.filter(function (p) { return p.n === of.n; })[0].name);
}
function treeRows(t) {
    var of = slate.tree, s = slate, it = of.id && state.entities.get(of.id), all = [], waits = '';
    //  (what it was in is gone)
    if (of.id && !it) { of = s.tree = { id: null, n: null }; }
    var tree = underTree(thingsHere(shownZone())), one = function (x) { return { id: x.id, n: null, words: (x.empty ? '⛶ ' : '') + titleOf(x), more: holds(x, tree.kids), on: x.id === s.id && null === s.n }; };
    if (!of.id) {
        all = tree.tops.map(one);
    } else {
        //  what's under it first, then what it's made of
        var kids = null === of.n ? (tree.kids[it.id] || []).map(one) : [], has = partingOf(it, function () { if (slate === s && s.tree && state.entities.get(s.id)) { showSlate(false); } });
        if (!has) { all = kids; waits = !hasParts(it) ? '' : partingWhy[partingKey(it)] || 'Reading its parts…'; }
        else {
            all = kids.concat(partsTree(it, has).filter(function (x) { return !x.off && (null === of.n ? undefined : of.n) === x.p.under; }).map(function (x) {
                return { id: it.id, n: x.p.n, words: x.p.name + (x.change.hide ? ' (hidden)' : ''), more: x.on > 0, on: it.id === s.id && x.p.n === s.n };
            }));
            if (!all.length) { waits = 'It’s all one piece.'; }
        }
    }
    var pages = Math.max(1, Math.ceil(all.length / TreeLines));
    if (s.find) {
        all.forEach(function (x, i) { if (x.id === s.find.id && x.n === s.find.n) { s.page = Math.floor(i / TreeLines); } });
        if (all.length) { s.find = null; }
    }
    s.page = Math.min(s.page, pages - 1);
    var turnTo = function (by) { return function () { slate.page += by; showSlate(false); }; };
    var rows = [{ cells: [
        { words: '↑ Up', off: !of.id, does: function () { treeUp(of); } },
        { words: '◀', off: !s.page, again: true, does: turnTo(-1) },
        { words: 'page ' + (s.page + 1) + ' of ' + pages },
        { words: '▶', off: s.page >= pages - 1, again: true, does: turnTo(1) },
        { words: 'Back', does: function () { slate.tree = null; showSlate(false); } },
    ] }];
    if (waits) { rows.push({ cells: [{ words: waits }] }); }
    all.slice(s.page * TreeLines, (s.page + 1) * TreeLines).forEach(function (x) {
        rows.push({ cells: [
            { words: x.words, wide: 7, on: x.on, does: function () { slateChoose(x.id, x.n); } },
            x.more ? { words: '▸', does: function () { showTree({ id: x.id, n: x.n }); } } : { words: '' },
        ] });
    });
    return rows.map(function (r) { return Object.assign({ name: '' }, r); });
}
//  From what's in |of| to what that's in itself
function treeUp(of) {
    var t = state.entities.get(of.id), has = t && partings[partingKey(t)], way = has && null !== of.n ? partWay(has, of.n) : [];
    var over = t && overIt(t.id);
    showTree(null === of.n ? { id: over && over.length ? over[over.length - 1].id : null, n: null } : { id: of.id, n: way.length > 1 ? way[way.length - 2].n : null }, of);
}
//  The panel's first row: up to what this is in, there among the rest; what's
//  in it, by |more|
function treeRow(t, n, more) {
    return { name: 'Tree', cells: [
        { words: '↑ Up', does: function () { treeUp({ id: t.id, n: n }); } },
        { words: 'What’s in it', off: !more, does: function () { showTree({ id: t.id, n: n }); } },
    ].concat(null !== n ? [] : underItems([t.id]).map(function (x) { return { words: x.words, does: function () { sendSlate(); x.does(); } }; })) };
}
//  Whether there's anything in |t| to show: others under it (|kids|: underTree), or parts
function holds(t, kids) {
    var has = partings[partingKey(t)];
    return (hasParts(t) && !(has && !has.parts.length)) || !!kids[t.id];
}

//  ── Its rows ─────────────────────────────────────────────────────────
//  a number of its |now|, with a button either side, into |rows|: |fields|:
//  [name, key, how it's written]
function slateNumbers(rows, now, name, what, fields, by) {
    rows.push({ name: name, cells: [].concat.apply([], fields.map(function (f) {
        var n = now[what][f[1]], add = function (sign) { return function () { slateAdd(what, f[1], sign * by); }; };
        return [{ words: '−', again: true, does: add(-1) }, { words: 'turn' === what ? Math.round(n) + '°' : n.toFixed(2), small: f[0], wide: 1.7 }, { words: '+', again: true, does: add(1) }];
    })) });
}
function slateStepRow() {
    return { name: 'Steps of', cells: SlateSteps.map(function (s, i) { return { words: s[2], on: i === slateStep, does: function () { slateStep = i; showSlate(false); } }; }) };
}
function slateUndoRow() {
    return { name: '', cells: undoItems().map(function (x) { return { words: x.words + (x.state ? ': ' + x.state : ''), off: !!x.off && !slate.dirty, does: function () { sendSlate(); x.does(); } }; }) };
}
//  A part's: what the page's Parts has of it, but its materials
function slatePartRows(t, x) {
    var now = slateNow(t), step = SlateSteps[slateStep], rows = [treeRow(t, x.p.n, x.on > 0)], n = x.p.n;
    var change = function (c) { return function () { sendSlate(); slate.next = null; changePart(t.id, n, c); }; };
    if (!x.p.held) {
        rows.push(slateStepRow());
        slateNumbers(rows, now, 'Moved', 'at', [['right', 'x'], ['up', 'y'], ['forward', 'z']], step[0]);
        slateNumbers(rows, now, 'Turned', 'turn', [['round', 'facing'], ['forward', 'forward'], ['right', 'side']], step[1]);
        slateNumbers(rows, now, 'Size', 'size', [['times', 'x']], 0.1);
    }
    rows.push({ name: 'Shown', cells: [{ words: 'Shown', on: !x.change.hide, does: change({ hide: false }) }, { words: 'Hidden', on: !!x.change.hide, does: change({ hide: true }) }] });
    rows.push({ name: '', cells: [{ words: 'Take it off', fill: '#5a2430', does: change({ gone: true }) }, { words: 'As made', off: !Object.keys(x.change).length, does: change(null) }] });
    rows.push(slateUndoRow());
    return rows;
}
function slateRows(t) {
    var id = t.id.replace(/^built:/, ''), now = slateNow(t), step = SlateSteps[slateStep], rows = [treeRow(t, null, holds(t, underTree(thingsHere(shownZone())).kids))];
    var facts = function (more) { return function () { sendSlate(); edit(Object.assign({ op: 'facts', thing: id }, more)); }; };
    var numbers = function (name, what, fields, by) { slateNumbers(rows, now, name, what, fields, by); };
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
    rows.push(slateStepRow());
    numbers('Position', 'at', [['east', 'x'], ['up', 'y'], ['south', 'z']], step[0]);
    if ('light' !== t.kind) { numbers('Angle', 'turn', [['faces', 'facing'], ['forward', 'forward'], ['sideways', 'side']], step[1]); }
    if (!t.figure) {
        numbers('Size', 'size', [['wide', 'x'], ['high', 'y'], ['deep', 'z']], step[0]);
        var whole = function (k) { return function () { slateWhole(state.entities.get(t.id), k); }; };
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
    rows.push(slateUndoRow());
    return rows;
}
//  A thing drawn as a model is coloured by its materials, all of them at once
//  here, whatever else was changed of each kept: { now, set(c) }, |now| the
//  colour they all have; { waits } till the hub has read it; null if it can't
function modelColour(t) {
    var s = slate, id = t.id.replace(/^built:/, '');
    var has = partingOf(t, function () { if (slate === s && state.entities.get(s.id)) { showSlate(false); } });
    if (!has) { return partingWhy[partingKey(t)] ? null : { waits: true }; }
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
