//  Build mode on the page: its bar, panels and the edits it sends (building.ts
//  reads them), on the map or in the 3D view.
//  Part of the map's script (map.js says how they go together).

//  a builder's own look, uploaded (looks step d): a form made once, kept
//  while the bar is redrawn
function makeUploadBox() {
    var box = html('section', undefined, 'upload build-room');
    box.setAttribute('aria-label', 'Upload a look');
    box.hidden = true;
    var row = function (label, input) {
        var l = html('label', label + ' ');
        l.appendChild(input);
        box.appendChild(l);
        return input;
    };
    var file = document.createElement('input');
    file.type = 'file';
    file.accept = '.glb,.png,.jpg,.jpeg';
    row('File', file);
    var forSel = document.createElement('select');
    [['decoration', 'a thing (any kind)'], ['seat', 'a seat'], ['sign', 'a sign'], ['light', 'a light'], ['tool', 'a tool'], ['floor', 'a floor (a picture)'], ['wall', 'walls (a picture)']].forEach(function (x) {
        var op = html('option', x[1]);
        op.value = x[0];
        forSel.appendChild(op);
    });
    row('For', forSel);
    var text = function (label, tip, max) {
        var i = document.createElement('input');
        i.type = 'text';
        i.maxLength = max;
        i.placeholder = tip;
        return row(label, i);
    };
    var name = text('Name', 'armchair, oak: an old name or a new one', 40);
    var words = text('In words', 'a deep red armchair', 120);
    //  what lets them use it: asked once, taken at their word
    var right = document.createElement('select');
    [['', 'choose one'], ['own', 'I made it'], ['licence', 'its licence does'], ['leave', 'its maker said I may, here'], ['unsure', 'I’m not sure']].forEach(function (x) {
        var op = html('option', x[1]);
        op.value = x[0];
        right.appendChild(op);
    });
    row('What lets you use it?', right);
    var credit = text('Whose', 'who made it: you, or its maker', 200);
    var link = text('From', 'https://… where it comes from, if not yours', 300);
    var licence = document.createElement('select');
    [['CC0-1.0', 'CC0: no rights kept'], ['CC-BY-4.0', 'CC BY 4.0: credit kept'], ['CC-BY-SA-4.0', 'CC BY-SA 4.0: credit, shared alike'], ['hub-only', 'all rights kept; shown on this hub only']].forEach(function (x) {
        var op = html('option', x[1]);
        op.value = x[0];
        licence.appendChild(op);
    });
    row('Licence', licence);
    var hint = html('p', '', 'dim');
    var showRight = function () {
        licence.parentNode.style.display = 'leave' === right.value || 'unsure' === right.value ? 'none' : '';
        licence.options[3].hidden = licence.options[3].disabled = 'licence' === right.value;
        if ('licence' === right.value && 'hub-only' === licence.value) { licence.value = 'CC-BY-4.0'; }
        hint.textContent = {
            own: 'The licence says what others may do with it.',
            licence: 'Give the link it came from, so its licence can be seen.',
            leave: 'Their yes should cover others here using it too.',
            unsure: 'Then please don’t upload it. Being able to download something isn’t permission: look for its licence, or ask its maker.'
        }[right.value] || '';
        send.disabled = 'unsure' === right.value;
    };
    right.addEventListener('change', showRight);
    box.appendChild(hint);
    var room = html('p', '', 'dim');
    box.appendChild(room);
    var send = html('button', 'Upload');
    send.type = 'button';
    send.addEventListener('click', function () {
        var f = file.files && file.files[0];
        if (!f || !name.value.trim() || !words.value.trim() || !credit.value.trim() || !right.value) {
            lastSaid = { text: 'Choose a file, and give it a name, its words, whose it is and what lets you use it.', ok: false, at: Date.now() };
            showBuild();
            return;
        }
        var q = new URLSearchParams({ name: name.value.trim(), words: words.value.trim(), for: forSel.value, credit: credit.value.trim(), right: right.value, licence: licence.value });
        if (link.value.trim()) { q.set('url', link.value.trim()); }
        send.disabled = true;
        fetch('/space/library/upload?' + q.toString(), { method: 'POST', body: f, credentials: 'same-origin', headers: { 'Content-Type': f.type || 'application/octet-stream' } })
            .then(function (r) { return r.json(); })
            .then(function (r) {
                lastSaid = { text: r.ok ? r.said : (r.error || 'That upload failed.'), ok: !!r.ok, at: Date.now() };
                if (r.ok) { file.value = ''; uploadOpen = false; }
                showBuild();
            })
            .catch(function () { lastSaid = { text: 'That upload failed: the hub didn’t answer.', ok: false, at: Date.now() }; showBuild(); })
            .then(function () { send.disabled = false; });
    });
    box.appendChild(send);
    showRight();
    box.room = room;
    return box;
}
var editRefs = {}, quietRefs = {}, editSeq = 0, dragging = null, turning = null, lastSaid = null;
//  a touch screen: larger handles (4c)
var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
var Grid = 0.25;
//  (|quiet|: its answer is for |then| alone, not said)
function edit(fields, then, quiet) {
    var ref = 'm' + (++editSeq);
    if (then) { editRefs[ref] = then; }
    if (quiet) { quietRefs[ref] = true; }
    var m = { version: 1, ref: ref };
    for (var k in fields) { m[k] = fields[k]; }
    send('edit', m);
}
//  where edits would go here: asked on entering each place, for the button
function askStatus(zone) {
    if (!zone || statusZone === zone.id) { return; }
    statusZone = zone.id;
    edit({ op: 'status' }, function (r) { buildAvail = r.build || null; showBuild(); });
}
//  what opens from the bar (Floor & walls, Upload a look) goes under
//  the view, by the thing's panel, not in the bar itself
var surfBox = null;
function underView(box) {
    if (box.nextSibling !== buildPanel && buildPanel.parentNode) { buildPanel.parentNode.insertBefore(box, buildPanel); }
    return box;
}
function showBuild() { keepingFocus(showBuildNow); }
function showBuildNow() {
    var z = state && shownZone(), mine = state && standing();
    var here = !!(z && z.layout && mine && mine.place === z.id);
    buildBtn.hidden = !here || building.on || !buildAvail;
    buildBtn.disabled = !!(buildAvail && 'full' === buildAvail.mode);
    buildBtn.title = buildAvail && 'full' === buildAvail.mode ? buildAvail.why || 'No room to build now' : 'Build here: place, move and change things';
    stage.classList.toggle('building', !!building.on);
    buildBar.hidden = !building.on;
    //  focus follows the mode (H44 step 4): into the bar on coming in,
    //  back to Build on leaving, unless it is somewhere else on purpose
    if (!!building.on !== buildShownOn) {
        buildShownOn = !!building.on;
        var f = document.activeElement, lost = !f || f === document.body;
        if (building.on && (lost || f === buildBtn)) {
            //  the bar's tools are drawn after this: the first of Add,
            //  once they are
            setTimeout(function () {
                var g = document.activeElement;
                if (g && g !== document.body && g !== buildBtn) { return; }
                var first = buildBar.querySelector('#build-kinds button:not([disabled])') || buildBar.querySelector('button:not([hidden]):not([disabled])');
                if (first) { first.focus({ preventScroll: true }); }
            }, 0);
        } else if (!building.on && (lost || buildBar.contains(f) || buildPanel.contains(f))) {
            if (!buildBtn.hidden) { buildBtn.focus({ preventScroll: true }); } else { focusView(); }
        }
    }
    if (view3d && view3d.showBuild) { view3d.showBuild(); }
    if (!building.on) {
        armed = null; selected = null; also = []; picking = false; buildPanel.hidden = true; surfacesOpen = false; uploadOpen = false;
        if (surfBox) { surfBox.hidden = true; }
        if (uploadBox) { uploadBox.hidden = true; }
        gatesOpen = false;
        if (gatesBox) { gatesBox.hidden = true; }
        removedOpen = false;
        showRemoved();
        if (asking) { endAsk(); }
        freshStood();
        return;
    }
    //  with a tool picked, what to do next, where it will be seen
    //  (the last answer, for a while; a refusal until the next step)
    var recent = lastSaid && !armed && (!lastSaid.ok || Date.now() - lastSaid.at < 8000) ? lastSaid : null;
    var saidEl = byId('build-said');
    saidEl.textContent = 'paint' === armed ? 'Now tap (or click) each thing to paint it ' + brush + '.'
        : 'under' === armed ? 'Now tap (or click) what ' + namesOf(putting) + ' should go under, in the view or in the tree; or the floor, to leave it.'
        : 'resize' === armed ? 'Now tap (or click) a thing to make it bigger; Shift-click, smaller.'
        : 'feature' === armed ? 'Now tap (or click) the spot on the floor to name it, or press Enter on the map to name where you stand.'
        : 'dig' === armed ? 'Now tap (or click) the floor by the wall where the new door goes.'
        : armed ? 'Now tap (or click) the floor where the ' + armedName() + ' goes, or press Enter on the map to put it where you stand.'
        : recent ? recent.text
        : building.said || '';
    saidEl.className = 'said' + (recent && !recent.ok ? ' refused' : '');
    var open = 'draft' === building.mode && building.drafting;
    byId('build-publish').hidden = !(open && building.mayPublish);
    byId('build-discard').hidden = !(open && !building.lead);
    var share = byId('build-share');
    share.hidden = !(open && !building.lead);
    share.title = 'Who sees your draft' + ((building.shared || []).length ? ' (now ' + building.shared.join(', ') + ')' : ' (now only you)');
    var team = byId('build-team');
    team.hidden = !(open && !building.lead);
    team.title = 'Who builds in your draft with you' + (building.mayPublish ? '' : ': add one of the place’s builders, who can publish it');
    var clash = byId('build-conflicts');
    clash.hidden = !(open && building.clashes);
    clash.textContent = 'Conflicts (' + (building.clashes || 0) + ')';
    var tools = byId('build-tools');
    while (tools.firstChild) { tools.removeChild(tools.firstChild); }
    if ('full' !== building.mode && building.mode) {
        [['feature', 'Name a spot', 'Name a spot on the floor (the fireplace, the stage), for things and people to be by'],
         ['dig', 'New exit', 'Dig a new place beyond a wall: click the wall where its door goes'],
         ['paint', 'Paint', 'Paint things their own colour: pick a colour, then click each thing'],
         ['resize', 'Resize', 'Click a thing to make it a quarter bigger (Shift: smaller)']].forEach(function (x) {
            var b = html('button', x[1]);
            b.type = 'button';
            b.title = x[2];
            b.setAttribute('aria-pressed', armed === x[0] ? 'true' : 'false');
            b.addEventListener('click', function () {
                armed = armed === x[0] ? null : x[0];
                lastSaid = null;
                showBuild();
                if (armed) { setStatus('feature' === armed ? 'Click the spot to name.' : 'dig' === armed ? 'Click the wall where the new door goes.' : 'Click a thing.'); }
                focusView();
            });
            tools.appendChild(b);
        });
        //  what was taken away here lately, to bring back (map_under.js)
        var gone = html('button', 'Removed');
        gone.type = 'button';
        gone.title = 'What was taken away here lately, to bring back';
        gone.setAttribute('aria-pressed', removedOpen ? 'true' : 'false');
        gone.addEventListener('click', function () { removedOpen = !removedOpen; showBuild(); if (removedOpen) { removedBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });
        tools.appendChild(gone);
        showRemoved();
        //  a builder's own look (looks step d), where the hub takes them
        if (building.uploads) {
            var ub = html('button', 'Upload a look');
            ub.type = 'button';
            ub.title = 'Upload a model for things, or a picture for floors and walls: yours to use at once' + (building.uploads.review ? ', everyone’s once a curator reviews it' : '');
            ub.setAttribute('aria-pressed', uploadOpen ? 'true' : 'false');
            ub.addEventListener('click', function () { uploadOpen = !uploadOpen; showBuild(); });
            tools.appendChild(ub);
        }
        if (!uploadBox) { uploadBox = makeUploadBox(); }
        underView(uploadBox);
        uploadBox.hidden = !(uploadOpen && building.uploads);
        if (building.uploads) {
            var u = building.uploads;
            uploadBox.room.textContent = (u.used / 1048576).toFixed(1) + ' of ' + Math.round(u.quota / 1048576) + ' MB used. ' + (u.review ? 'Yours to use at once; everyone’s once a curator reviews it. ' : 'In the library for everyone at once. ');
            var yours = html('a', 'Your uploads');
            yours.href = '/space/library';
            uploadBox.room.appendChild(yours);
        }
        //  the place's floor and walls from the library (looks step c)
        var pictures = (building.library || []).filter(function (l) { return 'picture' === l.kind; });
        var scenes = (building.library || []).filter(function (l) { return 'model' === l.kind; });
        if (pictures.length) {
            var sb = html('button', 'Floor & walls');
            sb.type = 'button';
            sb.title = 'Choose this place’s floor and walls from the hub’s library';
            sb.setAttribute('aria-pressed', surfacesOpen ? 'true' : 'false');
            sb.addEventListener('click', function () { surfacesOpen = !surfacesOpen; showBuild(); });
            tools.appendChild(sb);
        }
        if (!surfBox) {
            surfBox = html('section', undefined, 'build-room');
            surfBox.setAttribute('aria-label', 'Floor, walls and sky');
        }
        underView(surfBox);
        while (surfBox.firstChild) { surfBox.removeChild(surfBox.firstChild); }
        surfBox.hidden = !(surfacesOpen && pictures.length);
        if (surfacesOpen && pictures.length) {
            var zone = shownZone();
            surfBox.appendChild(html('h3', 'This place’s floor, walls and sky'));
            [['floor', 'floor', 'Floor'], ['walls', 'wall', 'Walls'], ['scene', 'room', 'Scene']].forEach(function (x) {
                //  (a scene: a model in place of both, so nothing to
                //  choose where the library has none)
                var lib = ('scene' === x[0] ? scenes : pictures).filter(function (l) { return (l.suits || []).indexOf(x[1]) >= 0; });
                var cur = zone && zone[x[0]];
                if ('scene' === x[0] && !lib.length && !cur) { return; }
                var wrap = html('label', x[2] + ' ', 'surface');
                var nameSel = document.createElement('select');
                nameSel.title = 'scene' === x[0] ? 'A model of the whole place, in place of its floor and walls' : 'The ' + x[0] + ' by name';
                [['', 'scene' === x[0] ? 'none' : 'the hub’s']].concat(lib.map(function (l) { return [l.name, l.name]; })).forEach(function (o) {
                    var op = html('option', o[1]);
                    op.value = o[0];
                    if (o[0] === (cur ? cur.name : '')) { op.selected = true; }
                    nameSel.appendChild(op);
                });
                var nSel = document.createElement('select');
                nSel.title = 'Which ' + x[0];
                var fill = function () {
                    while (nSel.firstChild) { nSel.removeChild(nSel.firstChild); }
                    var l = lib.filter(function (e) { return e.name === nameSel.value; })[0];
                    nSel.hidden = !l;
                    (l ? l.variants : []).forEach(function (v) {
                        var op = html('option', v.n + ': ' + v.words + (v.mine ? ' (yours, waiting for review)' : ''));
                        op.value = String(v.n);
                        if (cur && cur.name === l.name ? cur.n === v.n : l.default === v.n) { op.selected = true; }
                        nSel.appendChild(op);
                    });
                };
                fill();
                var send = function () {
                    edit(nameSel.value ? { op: 'surface', surface: x[0], look: nameSel.value, variant: Number(nSel.value) } : { op: 'surface', surface: x[0], look: 'none' });
                };
                nameSel.addEventListener('change', function () { fill(); send(); });
                nSel.addEventListener('change', send);
                wrap.appendChild(nameSel);
                wrap.appendChild(nSel);
                surfBox.appendChild(wrap);
            });
            //  the colour behind the place in 3D, above its walls
            var skyWrap = html('label', 'Sky ', 'surface');
            var skyPick = document.createElement('input');
            skyPick.type = 'color';
            skyPick.title = 'The colour behind this place in 3D, seen above its walls';
            skyPick.value = zone && zone.sky && '#' === zone.sky.charAt(0) ? zone.sky : '#000000';
            skyPick.addEventListener('change', function () { edit({ op: 'surface', surface: 'sky', colour: skyPick.value }); });
            skyWrap.appendChild(skyPick);
            //  the real stars (H50)
            if (!zone || 'stars' !== zone.sky) {
                var skyStars = html('button', 'stars');
                skyStars.type = 'button';
                skyStars.title = 'The night sky’s real stars, as they stand round the Earth';
                skyStars.addEventListener('click', function () { edit({ op: 'surface', surface: 'sky', colour: 'stars' }); });
                skyWrap.appendChild(skyStars);
            }
            if (zone && zone.sky) {
                var skyNone = html('button', 'none');
                skyNone.type = 'button';
                skyNone.title = 'No sky of its own: each viewer’s background';
                skyNone.addEventListener('click', function () { edit({ op: 'surface', surface: 'sky', colour: 'none' }); });
                skyWrap.appendChild(skyNone);
            }
            surfBox.appendChild(skyWrap);
            //  the place's grid in 3D: the floor's lines, the walls'
            //  edges, a sphere's lines (/grid on|off)
            var gridWrap = html('label', '', 'surface');
            var gridBox = document.createElement('input');
            gridBox.type = 'checkbox';
            gridBox.checked = !zone || false !== zone.grid;
            gridBox.title = 'The lines drawn in this place in 3D: the floor’s grid, the walls’ edges, a sphere’s lines';
            gridBox.addEventListener('change', function () { edit({ op: 'surface', surface: 'grid', colour: gridBox.checked ? 'on' : 'off' }); });
            gridWrap.appendChild(gridBox);
            gridWrap.appendChild(document.createTextNode(' Grid'));
            surfBox.appendChild(gridWrap);
            //  the walls' faint see-through colour (/tint on|off)
            var tintWrap = html('label', '', 'surface');
            var tintBox = document.createElement('input');
            tintBox.type = 'checkbox';
            tintBox.checked = !zone || false !== zone.tint;
            tintBox.title = 'The faint see-through colour of this place’s walls in 3D (a sphere’s, all round one)';
            tintBox.addEventListener('change', function () { edit({ op: 'surface', surface: 'tint', colour: tintBox.checked ? 'on' : 'off' }); });
            tintWrap.appendChild(tintBox);
            tintWrap.appendChild(document.createTextNode(' Wall tint'));
            surfBox.appendChild(tintWrap);
            //  the place's shape: four walls, an octagon's eight, or round
            //  with four or eight
            var shapeWrap = html('label', 'Shape ', 'surface');
            var shapeSel = document.createElement('select');
            shapeSel.title = 'The shape of the place’s walls: an octagon’s corners cut at 45°, eight walls, north, northeast, east and so on round; a round place a circle (an oval if not square), its wall in four arcs as a rectangle’s or eight as an octagon’s';
            var nowShape = (zone && zone.layout && zone.layout.size.shape) || 'rectangle';
            [['rectangle', 'a rectangle'], ['octagon', 'an octagon'], ['round', 'round, four walls'], ['round8', 'round, eight walls'], ['sphere', 'a sphere, four walls'], ['sphere8', 'a sphere, eight walls']].forEach(function (s) {
                var op = html('option', s[1]);
                op.value = s[0];
                if (s[0] === nowShape) { op.selected = true; }
                shapeSel.appendChild(op);
            });
            shapeSel.addEventListener('change', function () { edit({ op: 'size', shape: shapeSel.value }); });
            shapeWrap.appendChild(shapeSel);
            surfBox.appendChild(shapeWrap);
            //  where people come in, and the way they face (/start here)
            var startWrap = html('span', '', 'surface');
            var startHere = html('button', 'People arrive here');
            startHere.type = 'button';
            startHere.title = 'People who come into this place by no door or gate appear where you stand, facing the way you face';
            startHere.addEventListener('click', function () { edit({ op: 'start' }); });
            startWrap.appendChild(startHere);
            if (zone && zone.start) {
                var startNone = html('button', 'near the middle');
                startNone.type = 'button';
                startNone.title = 'No arrival spot of its own: people appear near the middle';
                startNone.addEventListener('click', function () { edit({ op: 'start', remove: true }); });
                startWrap.appendChild(startNone);
            }
            surfBox.appendChild(startWrap);
            //  boards with no spot of their own stand here (/dynamic on|off)
            var dynWrap = html('label', '', 'surface');
            var dynBox = document.createElement('input');
            dynBox.type = 'checkbox';
            dynBox.checked = !!(zone && zone.dynamic);
            dynBox.title = 'Dynamic: boards with no spot of their own stand here, scattered, till an admin fixes each somewhere (admins only)';
            dynBox.addEventListener('change', function () { edit({ op: 'dynamic', on: dynBox.checked }); });
            dynWrap.appendChild(dynBox);
            dynWrap.appendChild(document.createTextNode(' New boards appear here'));
            surfBox.appendChild(dynWrap);
            var sclose = html('button', 'Close', 'small');
            sclose.type = 'button';
            sclose.addEventListener('click', function () { surfacesOpen = false; showBuild(); focusView(); });
            surfBox.appendChild(sclose);
        }
        showGatesBox(tools);
        //  the brush's colour (10d)
        if ('paint' === armed) {
            var pick = document.createElement('select');
            pick.title = 'The colour to paint with';
            Object.keys(Colours).forEach(function (n) {
                var op = html('option', n);
                op.value = n;
                if (n === brush) { op.selected = true; }
                pick.appendChild(op);
            });
            pick.addEventListener('change', function () { brush = pick.value; });
            tools.appendChild(pick);
        }
    }
    var box = byId('build-kinds'), gear = byId('build-gear');
    while (box.firstChild) { box.removeChild(box.firstChild); }
    while (gear.firstChild) { gear.removeChild(gear.firstChild); }
    byId('build-gear-group').hidden = true;
    if ('full' !== building.mode && building.mode) {
        //  the kinds, then the kits (5c), each named size its own
        var palette = [];
        kinds.forEach(function (k) {
            //  tools (10d): each its own button
            if ('tool' === k) {
                [['paint', 'paint gun'], ['inflate', 'inflator'], ['grab', 'grabber']].forEach(function (x) {
                    palette.push(['tool:' + x[0], x[1], 'Place a ' + x[1] + ' (a tool anyone may pick up): then click where it goes', '']);
                });
                return;
            }
            palette.push([k, 'figure' === k ? 'my avatar' : k, 'Place ' + ('figure' === k ? 'a copy of the avatar you wear' : 'a ' + k) + ': then click where it goes', '']);
        });
        (building.kits || []).forEach(function (k) {
            var tip = ' (a kit, a ' + k.kind + (k.draft ? ', in your draft' : '') + '): then click where it goes';
            palette.push(['kit:' + k.id, k.name, 'Place a ' + k.name + tip, 'kit']);
            (k.sizes || []).forEach(function (s) {
                palette.push(['kit:' + k.id + ':' + s, k.name + ' (' + s + ')', 'Place a ' + s + ' ' + k.name + tip, 'kit']);
            });
        });
        palette.forEach(function (x) {
            var b = html('button', x[1].charAt(0).toUpperCase() + x[1].slice(1), x[3] || undefined);
            b.type = 'button';
            b.setAttribute('aria-pressed', armed === x[0] ? 'true' : 'false');
            b.title = x[2];
            b.addEventListener('click', function () {
                armed = armed === x[0] ? null : x[0];
                lastSaid = null;
                showBuild();
                if (armed) { setStatus('Click the floor where the ' + armedName() + ' goes.'); }
                focusView();
            });
            //  tools anyone may pick up, apart from the things to add
            if (0 === x[0].indexOf('tool:')) { gear.appendChild(b); byId('build-gear-group').hidden = false; } else { box.appendChild(b); }
        });
    }
}
//  Gates (gates.ts): whether one may make and change them here (they
//  join two places for everyone, so never in a draft alone)
function mayGate() { return 'live' === building.mode || !!building.mayPublish; }
//  the bar's Gates: those here, one to another place, and those waiting
//  for a yes
function showGatesBox(tools) {
    var zone = shownZone(), asks = building.asks || [], waiting = asks.filter(function (a) { return !a.mine; }).length;
    if (!gatesBox) {
        gatesBox = html('section', undefined, 'build-room');
        gatesBox.setAttribute('aria-label', 'Gates');
    }
    underView(gatesBox);
    while (gatesBox.firstChild) { gatesBox.removeChild(gatesBox.firstChild); }
    gatesBox.hidden = true;
    if (!zone || (!mayGate() && !asks.length)) { return; }
    var gb = html('button', 'Gates' + (waiting ? ' (' + waiting + ' waiting)' : ''));
    gb.type = 'button';
    gb.title = 'Openings to other places: make one, choose one to change, and say yes or no to those asked for';
    gb.setAttribute('aria-pressed', gatesOpen ? 'true' : 'false');
    gb.addEventListener('click', function () { gatesOpen = !gatesOpen; showBuild(); });
    tools.appendChild(gb);
    gatesBox.hidden = !gatesOpen;
    if (!gatesOpen) { return; }
    var press = function (words, title, fn, into) {
        var b = html('button', words, 'small');
        b.type = 'button';
        b.title = title;
        b.addEventListener('click', fn);
        into.appendChild(b);
    };
    gatesBox.appendChild(html('h3', 'Gates'));
    asks.forEach(function (a) {
        var line = html('p', (a.mine ? 'You asked for ' : a.who + ' asks for ') + a.title + ' from ' + a.from + ' to ' + a.to + (a.mine ? ': waiting for its owners. ' : '. '));
        if (a.mine) {
            press('Take it back', 'Stop asking for it', function () { edit({ op: 'gates', which: 'refuse', thing: a.id }); }, line);
        } else {
            press('Accept', 'Make it: its side in ' + a.to + ' is then yours to move and change', function () { edit({ op: 'gates', which: 'accept', thing: a.id }); }, line);
            line.appendChild(document.createTextNode(' '));
            press('Refuse', 'Say no: nothing is made', function () { edit({ op: 'gates', which: 'refuse', thing: a.id }); }, line);
        }
        gatesBox.appendChild(line);
    });
    if (mayGate()) {
        var here = html('p', (zone.gates || []).length ? 'Here: ' : 'None here yet.');
        (zone.gates || []).forEach(function (g) {
            var to = state.entities.get(g.to);
            press(g.title + ' to ' + (to ? nameOf(to) : g.name), 'Choose it, to move, size or change', function () { select('gate:' + g.name); }, here);
            here.appendChild(document.createTextNode(' '));
        });
        gatesBox.appendChild(here);
        var wrap = html('label', 'A new one to ', 'surface'), sel = document.createElement('select'), places = [];
        state.entities.forEach(function (e) { if ('zone' === e.type && !e.owner && e.id !== zone.id) { places.push(e); } });
        places.sort(function (a, b) { return nameOf(a).localeCompare(nameOf(b)); }).forEach(function (e) {
            var op = html('option', nameOf(e));
            op.value = e.id;
            if (e.id === gateTo) { op.selected = true; }
            sel.appendChild(op);
        });
        sel.addEventListener('change', function () { gateTo = sel.value; });
        wrap.appendChild(sel);
        press('Make', 'On the wall nearest you, with its other side there. Where you don’t build in that place, its owners are asked first', function () {
            if (!sel.value) { return; }
            gateTo = sel.value;
            var had = (zone.gates || []).map(function (g) { return g.name; });
            edit({ op: 'gate', to: sel.value.replace(/^zone:/, '') }, function (r) {
                //  the one just made, chosen
                if (!r.ok || 'build.gate.asked' === r.code) { return; }
                setTimeout(function () {
                    var z = state && shownZone(), made = ((z && z.gates) || []).filter(function (g) { return had.indexOf(g.name) < 0; })[0];
                    if (made) { select('gate:' + made.name); }
                }, 300);
            });
        }, wrap);
        if (places.length) { gatesBox.appendChild(wrap); }
    }
    press('Close', 'Close this', function () { gatesOpen = false; showBuild(); focusView(); }, gatesBox);
}
//  The panel of a gate chosen: this side of it, each change made at once
function gatePanel(name) {
    var zone = state && shownZone(), g = ((zone && zone.gates) || []).filter(function (x) { return x.name === name; })[0];
    if (!g || !mayGate()) { buildPanel.hidden = true; return; }
    buildPanel.hidden = false;
    var to = state.entities.get(g.to), fill = g.fill || {}, there = to ? nameOf(to) : 'elsewhere';
    var change = function (fields) {
        var m = { op: 'gate', name: name };
        for (var k in fields) { m[k] = fields[k]; }
        edit(m);
    };
    var put = function (words, node, title) {
        var l = html('label', words + ' ', 'surface gate');
        node.title = title;
        l.appendChild(node);
        buildPanel.appendChild(l);
        return node;
    };
    var pick = function (options, now) {
        var s = document.createElement('select');
        options.forEach(function (o) {
            var op = html('option', o[1]);
            op.value = o[0];
            if (o[0] === now) { op.selected = true; }
            s.appendChild(op);
        });
        return s;
    };
    var number = function (value, step, min, max) {
        var i = document.createElement('input');
        i.type = 'number';
        i.step = String(step);
        i.min = String(min);
        i.max = String(max);
        i.value = String(value);
        return i;
    };
    //  a library name, then its variant
    var fromLibrary = function (words, first, kind, now, title, send) {
        var lib = (building.library || []).filter(function (l) { return kind === l.kind; });
        var names = pick(first.concat(lib.map(function (l) { return [l.name, l.name]; })), now ? now.name || now : first[0][0]);
        var ns = document.createElement('select');
        ns.title = 'Which one';
        var refill = function () {
            while (ns.firstChild) { ns.removeChild(ns.firstChild); }
            var l = lib.filter(function (e) { return e.name === names.value; })[0];
            ns.hidden = !l || l.variants.length < 2;
            (l ? l.variants : []).forEach(function (v) {
                var op = html('option', v.n + ': ' + v.words);
                op.value = String(v.n);
                if (now && now.name === l.name ? now.n === v.n : l.default === v.n) { op.selected = true; }
                ns.appendChild(op);
            });
        };
        refill();
        names.addEventListener('change', function () { refill(); send(names.value, ns.value); });
        ns.addEventListener('change', function () { send(names.value, ns.value); });
        put(words, names, title).parentNode.appendChild(ns);
    };
    buildPanel.appendChild(html('h3', g.title + ' to ' + there));
    buildPanel.appendChild(html('p', 'This side of it: its other side, in ' + there + ', has a look and a place of its own. Drag it along the walls to move it.'));
    var title = document.createElement('input');
    title.maxLength = 60;
    title.value = g.title;
    put('In words', title, 'What people read it is: a neon arch').addEventListener('change', function () { if (title.value.trim()) { change({ title: title.value.trim() }); } });
    var wide = put('Wide, in metres', number(g.width, 0.1, 0.5, 10), 'How wide its opening is');
    var high = put('High, in metres', number(g.height, 0.1, 1, 200), 'How high its opening is');
    [wide, high].forEach(function (i) { i.addEventListener('change', function () { if (Number(wide.value) > 0 && Number(high.value) > 0) { change({ width: Number(wide.value), height: Number(high.value) }); } }); });
    fromLibrary('Frame', [['none', 'none: a plain ring']], 'model', g.frame, 'A model round the opening: a door, an arch, a portal', function (n, v) {
        change('none' === n ? { look: 'none' } : { look: n, variant: Number(v) });
    });
    if (g.frame) {
        var inset = put('Set back into the wall, in metres', number(undefined === g.inset ? '' : g.inset, 0.1, 0, 20), 'How far the frame goes back into its wall: what is behind the wall is seen through the opening, as through a hole. Empty: as the frame was made');
        inset.placeholder = 'its own';
        inset.addEventListener('change', function () { if ('' !== inset.value) { change({ inset: Math.max(0, Number(inset.value) || 0) }); } });
    }
    var round = put('Shape', pick((undefined === g.round ? [['', g.frame ? 'as its frame is' : 'as usual']] : []).concat([['on', 'round'], ['off', 'square']]), undefined === g.round ? '' : g.round ? 'on' : 'off'), 'The opening’s shape');
    round.addEventListener('change', function () { if (round.value) { change({ round: 'on' === round.value }); } });
    var filled = fill.picture || fill.effect || (0 === fill.opacity && !fill.colour ? 'none' : Object.keys(fill).length ? 'plain' : 'usual');
    fromLibrary('In the opening', [['usual', 'as usual'], ['none', 'nothing'], ['plain', 'a plain colour'], ['swirl', 'a swirl'], ['ripple', 'ripples'], ['mist', 'mist'], ['stars', 'stars rushing by']], 'picture', filled, 'What fills the opening, over the wall or the place seen through it', function (n, v) {
        change(v ? { fill: n, variant: Number(v) } : { fill: n });
    });
    var colour = document.createElement('input');
    colour.type = 'color';
    colour.value = fill.colour || '#40c0ff';
    put('Its colour', colour, 'The colour of what fills it; a picture is tinted').addEventListener('change', function () { change({ colour: colour.value }); });
    var solid = document.createElement('input');
    solid.type = 'range';
    solid.min = '0';
    solid.max = '100';
    solid.step = '5';
    solid.value = String('number' === typeof fill.opacity ? Math.round(fill.opacity * 100) : fill.picture || fill.effect ? (g.see ? 50 : 90) : fill.colour ? (g.see ? 25 : 50) : g.see ? 0 : 20);
    put('Clear to solid', solid, 'How solid what fills it is').addEventListener('change', function () { change({ opacity: Number(solid.value) }); });
    if (fill.picture) {
        var moves = put('The picture', pick([['still', 'stays still'], ['drift', 'drifts by'], ['spin', 'turns round']], fill.moves || 'still'), 'How the picture moves');
        moves.addEventListener('change', function () { change({ moves: moves.value }); });
    }
    var seen = put('Beyond it', pick([['shut', 'not seen until one goes through'], ['see', 'seen through it'], ['window', 'seen, but not gone through (a window)']], false === g.pass ? 'window' : g.see ? 'see' : 'shut'), 'The same from both sides, so it’s for someone who builds in both places');
    seen.addEventListener('change', function () { change({ see: 'shut' !== seen.value, pass: 'window' !== seen.value }); });
    var row = html('div', undefined, 'row');
    [['Remove', 'Take away both sides of it (Undo brings them back)', function () { change({ remove: true }); select(null); }], ['Close', 'Close this panel', function () { select(null); }]].forEach(function (x) {
        var b = html('button', x[0]);
        b.type = 'button';
        b.title = x[1];
        b.addEventListener('click', x[2]);
        row.appendChild(b);
    });
    buildPanel.appendChild(row);
}
//  what's picked to place, as people say it: a kind, or a kit (at a size)
//  a kind as people say it
function kindWord(k) { return 'figure' === k ? 'avatar' : k; }
//  How an avatar standing as a thing is posed (building_figures.ts Poses)
var PoseList = [['floppy', '🧸', 'Floppy'], ['stand', '🧍', 'Standing'], ['walk', '🚶', 'Walking'], ['run', '🏃', 'Running'], ['sit', '🪑', 'Sitting'], ['wave', '👋', 'Waving'], ['talk', '💬', 'Talking'], ['dance', '💃', 'Dancing'], ['jump', '⬆', 'Jumping']];
function poseAs(id, pose) { edit({ op: 'facts', thing: id.replace(/^built:/, ''), pose: pose }); }
//  What may be changed of how one is drawn, as the hub says it: kept by its
//  look, whose files say it
var fittings = {};
function fitFigure(id, fit) { edit({ op: 'facts', thing: id.replace(/^built:/, ''), fit: fit }); }
//  One's own avatar standing here, put on; |swap|: the one worn left in its place
function wearFigure(id, swap, then) { edit({ op: 'wear', thing: id.replace(/^built:/, ''), swap: !!swap }, then); }
function wearItems(t, then) {
    return [
        { icon: '👕', label: 'Put it on, just as it looks; it stays here too', words: 'Wear this', does: function () { wearFigure(t.id, false, then); } },
        { icon: '🔁', label: 'Put it on, and leave the one you wear in its place', words: 'Leave mine here', does: function () { wearFigure(t.id, true, then); } },
    ];
}
function openWearWheel(from, at) {
    var t = selected && state && state.entities.get(selected);
    if (!t || !t.figure) { openBuildWheel(from, at); return; }
    showItems('Wear', wearItems(t), from, at);
}
//  How the avatar |t| is drawn, put in |box|: each changed at once
function fitRows(t, box) {
    var key = t.model && t.model.url, has = key && fittings[key];
    if (!key) { return; }
    if (!has) {
        edit({ op: 'fitting', thing: t.id.replace(/^built:/, '') }, function (r) {
            if (r.ok && r.fitting) { fittings[key] = r.fitting; fitRows(t, box); }
        }, true);
        return;
    }
    var row = function (words, el) {
        var l = html('label', words + ' ');
        l.appendChild(el);
        box.appendChild(l);
        return l;
    };
    var pick = function (words, now, list, does) {
        var s = document.createElement('select');
        list.forEach(function (x) { var o = html('option', x[1]); o.value = x[0]; s.appendChild(o); });
        s.value = now;
        s.addEventListener('change', function () { s.blur(); does(s.value); });
        row(words, s);
    };
    var small = function (words, tip, does) {
        var b = html('button', words, 'small');
        b.type = 'button';
        b.title = tip;
        b.setAttribute('aria-label', tip);
        b.addEventListener('click', function () { b.blur(); does(); });
        return b;
    };
    var cm = t.model.heightCm, tall = document.createElement('input');
    tall.type = 'number';
    tall.min = String(has.heights[0]);
    tall.max = String(has.heights[1]);
    tall.step = '0.05';
    tall.value = String(cm ? cm / 100 : has.tall);
    tall.addEventListener('change', function () { tall.blur(); if (tall.value) { fitFigure(t.id, { height: Number(tall.value) }); } });
    var line = row('Height, m', tall);
    if (cm) { line.insertBefore(small('As made', 'As tall as its look is made: ' + has.tall + ' m', function () { fitFigure(t.id, { height: null }); }), tall); }
    has.options.forEach(function (o, i) {
        var n = (t.model.options || [])[i] || 0;
        pick(o.name, o.choices[n] ? o.choices[n] : o.choices[0], o.choices.map(function (c) { return [c, c]; }), function (v) { var options = {}; options[o.name] = v; fitFigure(t.id, { options: options }); });
    });
    var deck = t.figure.deck;
    if (has.decks.length) {
        pick('Deck', !deck ? 'none' : 'room' === deck ? 'auto' : deck.name, [['none', 'none'], ['auto', 'the room’s usual one']].concat(has.decks.map(function (d) { return [d.name, d.title]; })), function (v) { fitFigure(t.id, { deck: v }); });
    }
    if (has.parts.length) {
        var parts = html('div', undefined, 'tints');
        parts.setAttribute('role', 'group');
        parts.setAttribute('aria-label', 'Colours');
        parts.appendChild(html('span', 'Colours:'));
        has.parts.forEach(function (p) {
            var now = t.figure.colours && Object.prototype.hasOwnProperty.call(t.figure.colours, p) ? t.figure.colours[p] : null, l = html('label', p.replace(/_/g, ' ') + ' '), i = document.createElement('input');
            var set = function (c) { var colours = {}; colours[p] = c; fitFigure(t.id, { colours: colours }); };
            i.type = 'color';
            i.value = now || '#808080';
            if (!now) { i.className = 'unset'; i.title = p + ': as made'; }
            i.addEventListener('change', function () { i.blur(); set(i.value); });
            l.appendChild(i);
            var one = html('span', undefined, 'tint');
            one.appendChild(l);
            if (now) { one.appendChild(small('×', p + ': as made', function () { set(null); })); }
            parts.appendChild(one);
        });
        box.appendChild(parts);
    }
}
//  A thing's model part by part (building_parts.ts): what parts it has, as the
//  hub says, kept by its model and size; the part chosen; how far down each
//  list was
var partings = {}, partOn = null, partsDown = {}, PartsName = 'Parts';
function partingKey(t) { return t.model ? JSON.stringify([t.model.url, t.size || 0]) : ''; }
function changePart(id, n, change) {
    var parts = {};
    parts[n] = change;
    edit({ op: 'facts', thing: id.replace(/^built:/, ''), parts: parts });
}
function choosePart(id, n) {
    partOn = partOn && partOn.thing === id && partOn.n === n ? null : { thing: id, n: n };
    freshPanel();
    freshStood();
}
//  The part chosen, for the view: while its thing's Parts are open and it's not
//  taken off. |per|: metres one of its file's units is drawn as; |held|: by bones
function partShown() {
    var t = partOn && state && state.entities.get(partOn.thing), has = t && partings[partingKey(t)];
    var p = has && has.parts.find(function (x) { return x.n === partOn.n; });
    if (!p || ((t.parts || {})[p.n] || {}).gone) { return null; }
    var open = slatePart(t.id) === p.n || stood.some(function (x) { return x.id === t.id && x.opens[PartsName]; }) || (selected === t.id && buildOpen[PartsName]);
    return open ? { thing: t.id, n: p.n, per: has.per, held: !!p.held } : null;
}
//  The part of |id| clicked in the view: |nodes|, those of its file under the
//  pointer, the smallest first. Whether it was taken: only while a panel of its
//  shows its parts
function pickPart(id, nodes) {
    var t = state && state.entities.get(id), has = t && partings[partingKey(t)];
    var shown = null !== slatePart(id) || stood.some(function (p) { return p.id === id && p.opens[PartsName]; }) || (selected === id && !buildPanel.hidden && buildOpen[PartsName]);
    if (!has || !shown) { return false; }
    var listed = nodes.filter(function (n) { return has.parts.some(function (p) { return p.n === n; }); });
    if (!listed.length) { return false; }
    //  again: what that's on, and round to the smallest
    var now = partOn && partOn.thing === id ? listed.indexOf(partOn.n) : -1;
    partOn = { thing: id, n: listed[(now + 1) % listed.length] };
    if (null !== slatePart(id)) { slate.n = partOn.n; }
    delete partsDown[id];
    freshPanel();
    freshStood();
    return true;
}
//  |box|'s fields change the thing at once, so they're nothing typed and not
//  saved: what's changed is shown again (map_stood.js)
function atOnce(box) {
    box.addEventListener('input', function (e) { e.stopPropagation(); });
    return box;
}
//  What the part |p| of |t| is made of, put in |box|: changed on it alone, or
//  everywhere the model has it. One's whole changes are sent each time, so
//  what's seen here is what's kept
var partScope = 'part', materialHeld = null, MaterialKeys = ['colour', 'how', 'metal', 'rough', 'clear', 'glow', 'bright'];
function materialRows(t, has, p, box) {
    (p.of || []).forEach(function (m) {
        var base = has.materials.filter(function (x) { return x.m === m; })[0];
        if (!base) { return; }
        var users = has.parts.filter(function (x) { return x.of && x.of.indexOf(m) >= 0; }), own = ((t.parts || {})[p.n] || {}).materials || {};
        //  (as it is when it's changed, should this be old by then)
        var nowOf = function () { var x = state.entities.get(t.id) || t; return (((x.parts || {})[p.n] || {}).materials || {})[m] || (x.materials || {})[m] || {}; };
        var now = nowOf(), everywhere = 'all' === partScope && users.length > 1;
        var put = function (change) {
            var f = { op: 'facts', thing: t.id.replace(/^built:/, '') };
            var one = function (v) { var x = {}; x[m] = v; return x; };
            if (everywhere) {
                f.materials = one(change);
                users.forEach(function (x) {
                    if ((((t.parts || {})[x.n] || {}).materials || {})[m]) { f.parts = f.parts || {}; f.parts[x.n] = { materials: one(null) }; }
                });
            } else { f.parts = {}; f.parts[p.n] = { materials: one(change) }; }
            edit(f);
        };
        var set = function (fields) {
            var all = {}, any = false, now = nowOf();
            MaterialKeys.forEach(function (k) {
                all[k] = k in fields ? fields[k] : undefined === now[k] ? null : now[k];
                any = any || null !== all[k];
            });
            put(any ? all : null);
        };
        var part = html('div', undefined, 'material');
        part.setAttribute('role', 'group');
        part.setAttribute('aria-label', 'Material: ' + base.name);
        part.appendChild(html('strong', 'Material: ' + base.name));
        var row = function (words, el, into) {
            var l = html('label', words + ' ');
            l.appendChild(el);
            (into || part).appendChild(l);
            return l;
        };
        var pick = function (words, list, value, does) {
            var s = document.createElement('select');
            list.forEach(function (x) { var o = html('option', x[1]); o.value = x[0]; s.appendChild(o); });
            s.value = value;
            s.addEventListener('change', function () { s.blur(); does(s.value); });
            return row(words, s);
        };
        var press = function (words, tip, does, into) {
            var b = html('button', words, 'small');
            b.type = 'button';
            b.title = tip;
            b.addEventListener('click', does);
            into.appendChild(b);
        };
        if (users.length > 1) {
            pick('Change it on', [['part', 'this part only'], ['all', 'all ' + users.length + ' parts made of it']], partScope, function (v) { partScope = v; freshPanel(); freshStood(); });
        }
        pick('Put on', [['', 'a ready one…']].concat(has.ready.map(function (r) { return [r, r]; })), '', function (v) { if (v) { put({ ready: v }); } });
        var colour = function (words, value, made, does) {
            var i = document.createElement('input');
            i.type = 'color';
            i.value = value || made || '#ffffff';
            if (!value) { i.className = 'unset'; i.title = 'As made'; }
            i.addEventListener('change', function () { i.blur(); does(i.value); });
            return row(words, i);
        };
        colour('Colour', now.colour, base.colour, function (v) { set({ colour: v }); });
        if (base.pictured) {
            pick('Its picture', [['tint', 'seen through the colour'], ['paint', 'only as light and dark'], ['plain', 'left off']], now.how || 'tint', function (v) { set({ how: 'tint' === v ? null : v }); });
        }
        var slide = function (words, k, most, made) {
            var i = document.createElement('input'), v = undefined === now[k] ? made : now[k], says = html('output', String(v));
            i.type = 'range';
            i.min = '0';
            i.max = String(most);
            i.step = '0.05';
            i.value = String(v);
            i.addEventListener('input', function () { says.textContent = i.value; });
            i.addEventListener('change', function () { var x = {}; x[k] = Number(i.value); i.blur(); set(x); });
            row(words, i).appendChild(says);
        };
        slide('Metal', 'metal', 1, base.metal);
        slide('Rough', 'rough', 1, base.rough);
        slide('Clear', 'clear', 1, base.clear);
        colour('Glow', now.glow, base.glow || '#000000', function (v) { set({ glow: v, bright: now.bright || base.bright || 1 }); });
        slide('Brightness', 'bright', 5, base.glow ? Math.min(5, base.bright) : now.glow ? 1 : 0);
        var does = html('div', undefined, 'row');
        press('Copy material', 'Hold this material, to put on another part', function () {
            materialHeld = { name: base.name, is: { colour: now.colour || base.colour, how: now.how || null, metal: undefined === now.metal ? base.metal : now.metal, rough: undefined === now.rough ? base.rough : now.rough, clear: undefined === now.clear ? base.clear : now.clear, glow: now.glow || base.glow || null, bright: undefined === now.bright ? (base.glow ? Math.min(5, base.bright) : now.glow ? 1 : 0) : now.bright } };
            freshPanel();
            freshStood();
            setStatus('Holding the material ' + base.name + ': choose a part and press Paste.');
        }, does);
        if (materialHeld) { press('Paste ' + materialHeld.name, 'Put the material held on ' + (everywhere ? 'every part made of this' : p.name) + ' (its picture stays behind)', function () { put(materialHeld.is); }, does); }
        if (own[m] || (everywhere && (t.materials || {})[m])) { press('Material as made', own[m] && !everywhere && (t.materials || {})[m] ? 'As the rest made of it' : 'As the model has it', function () { put(null); }, does); }
        part.appendChild(does);
        box.appendChild(part);
    });
}
//  The parts of |t|, put in |box|: each shown or hidden at once, and the one
//  chosen moved, turned and sized
function partRows(t, box) {
    if (box.getAttribute('data-asked') && !partings[partingKey(t)]) { return; }
    var has = partingOf(t, function () {
        while (box.firstChild) { box.removeChild(box.firstChild); }
        if (partings[partingKey(t)]) { partRows(t, box); } else { box.appendChild(html('p', partingWhy[partingKey(t)], 'dim')); }
    }, true);
    if (!has) {
        box.setAttribute('data-asked', 'yes');
        box.appendChild(html('p', 'Reading its parts…', 'dim'));
        return;
    }
    var changed = t.parts || {}, of = function (n) { return changed[n] || {}; };
    var press = function (words, tip, does, into) {
        var b = html('button', words, 'small');
        b.type = 'button';
        b.title = tip;
        b.addEventListener('click', does);
        into.appendChild(b);
        return b;
    };
    var byN = {}, off = {}, tree = partsTree(t, has);
    tree.forEach(function (x) { byN[x.p.n] = x.p; off[x.p.n] = x.off; });
    var list = html('ul', undefined, 'parts');
    list.setAttribute('aria-label', 'Its parts');
    var chosen = partOn && partOn.thing === t.id && byN[partOn.n] ? partOn.n : null, chosenRow = null;
    tree.forEach(function (x) {
        if (x.off) { return; }
        var li = html('li'), p = x.p, c = x.change;
        li.style.paddingLeft = Math.min(x.depth, 8) * 0.9 + 'rem';
        var name = press(p.name, p.held ? p.name + ': held by its bones, so it can only be hidden or taken off' : p.name, function () { choosePart(t.id, p.n); }, li);
        name.className = 'small part' + (c.at || c.turn || c.size || c.materials ? ' changed' : '');
        name.setAttribute('aria-pressed', String(p.n === chosen));
        var eye = press(c.hide ? 'Show' : 'Hide', (c.hide ? 'Show ' : 'Hide ') + p.name, function () { changePart(t.id, p.n, { hide: !c.hide }); }, li);
        eye.setAttribute('aria-label', eye.title);
        if (c.hide) { li.className = 'hidden-part'; }
        if (p.n === chosen) { chosenRow = li; }
        list.appendChild(li);
    });
    list.addEventListener('scroll', function () { partsDown[t.id] = list.scrollTop; });
    box.appendChild(list);
    setTimeout(function () {
        if (undefined !== partsDown[t.id]) { list.scrollTop = partsDown[t.id]; } else if (chosenRow) { list.scrollTop = chosenRow.offsetTop - list.offsetTop - list.clientHeight / 2; }
    });
    if (has.more) { box.appendChild(html('p', 'And ' + has.more + ' more, too many to list.', 'dim')); }
    if (null !== chosen && !off[chosen]) {
        var p = byN[chosen], c = of(chosen), one = html('div', undefined, 'part-one');
        one.setAttribute('role', 'group');
        one.setAttribute('aria-label', p.name);
        one.appendChild(html('strong', p.name));
        var trio = function (words, names, now, step, does) {
            var line = html('div', undefined, 'trio'), fields = [];
            line.appendChild(html('span', words));
            names.forEach(function (n, i) {
                var l = html('label', n + ' '), f = document.createElement('input');
                f.type = 'number';
                f.step = String(step);
                f.value = String(now[i]);
                f.setAttribute('aria-label', p.name + ': ' + words.toLowerCase() + ' ' + n);
                f.addEventListener('change', function () {
                    f.blur();
                    var v = fields.map(function (x) { return Number(x.value); });
                    if (fields.every(function (x) { return '' !== x.value; }) && v.every(isFinite)) { does(v); }
                });
                fields.push(f);
                l.appendChild(f);
                line.appendChild(l);
            });
            one.appendChild(line);
        };
        var none = function (v) { return v.some(Boolean) ? v : null; };
        if (!p.held) {
            if (threeD) { one.appendChild(html('p', 'In 3D: drag an arrow to move it, a ring to turn it, the knob to size it (Alt: finer).', 'dim')); }
            trio('Moved, m', ['right', 'up', 'forward'], (c.at || [0, 0, 0]).map(function (v) { return Math.round(v * has.per * 1000) / 1000; }), 0.05, function (v) { changePart(t.id, chosen, { at: none(v) }); });
            trio('Turned, °', ['round', 'forward', 'right'], c.turn ? [c.turn[1], c.turn[0], c.turn[2]] : [0, 0, 0], 5, function (v) { changePart(t.id, chosen, { turn: none([v[1], v[0], v[2]]) }); });
            trio('Size', ['times'], [c.size || 1], 0.1, function (v) { changePart(t.id, chosen, { size: v[0] }); });
        } else { one.appendChild(html('p', 'It’s held by the model’s bones, so it can only be hidden or taken off.', 'dim')); }
        materialRows(t, has, p, one);
        var does = html('div', undefined, 'row');
        press('Take off', 'Take ' + p.name + ' off it, with all that’s on it (it can be put back)', function () { changePart(t.id, chosen, { gone: true }); }, does);
        if (changed[chosen]) { press('As made', p.name + ' as its model has it', function () { changePart(t.id, chosen, null); }, does); }
        one.appendChild(does);
        box.appendChild(one);
    }
    var gone = has.parts.filter(function (x) { return of(x.n).gone; });
    if (gone.length) {
        var back = html('div', undefined, 'row');
        back.appendChild(html('span', 'Taken off:', 'dim'));
        gone.forEach(function (x) { press('Put back ' + x.name, 'Put ' + x.name + ' back on it', function () { changePart(t.id, x.n, { gone: false }); }, back); });
        box.appendChild(back);
    }
    if (Object.keys(changed).length || t.materials) {
        var all = html('div', undefined, 'row');
        press('Every part as made', 'Put back all that’s changed of its parts and materials', function () { edit({ op: 'facts', thing: t.id.replace(/^built:/, ''), parts: { all: null }, materials: { all: null } }); }, all);
        box.appendChild(all);
    }
    box.appendChild(html('p', 'Changed on this one alone: its model’s file, and others made of it, stay as they are.', 'dim'));
}
function openPoseWheel(from, at) {
    var t = selected && state && state.entities.get(selected);
    if (!t || !t.figure) { openBuildWheel(from, at); return; }
    showItems('Pose', PoseList.map(function (p) {
        return { icon: p[1], label: 'floppy' === p[0] ? 'Limp: it hangs, and swings when it’s moved' : 'Still, ' + p[2].toLowerCase(), words: p[2], state: p[0] === t.figure.pose ? 'on' : '', stays: true, does: function () { poseAs(t.id, p[0]); } };
    }), from, at);
    wheelAgain = openPoseWheel;
}
function armedName() {
    if (armed && 0 === armed.indexOf('tool:')) { return { paint: 'paint gun', inflate: 'inflator', grab: 'grabber' }[armed.slice(5)] || 'tool'; }
    if (!armed || 0 !== armed.indexOf('kit:')) { return armed && kindWord(armed); }
    var p = armed.split(':'), k = (building.kits || []).filter(function (x) { return x.id === p[1]; })[0];
    return (p[2] ? p[2] + ' ' : '') + (k ? k.name : 'kit');
}
buildBtn.addEventListener('click', function () { edit({ op: 'mode', on: true }); });
byId('build-done').addEventListener('click', function () { edit({ op: 'mode', on: false }); });
byId('build-undo').addEventListener('click', undoLast);
byId('build-redo').addEventListener('click', redoLast);
byId('build-publish').addEventListener('click', function () { edit({ op: 'publish' }); });
//  A question in the bar: the names asked for, in fields a phone's
//  keyboard doesn't correct (a pop-up's would), inside the map's frame
//  so it shows in full screen too; |done| with what was given, unless
//  cancelled
var asking = null;
function ask(label, fields, done) {
    var form = byId('build-ask'), box = byId('build-ask-fields');
    byId('build-ask-label').textContent = label;
    while (box.firstChild) { box.removeChild(box.firstChild); }
    var inputs = fields.map(function (f) {
        var i = document.createElement('input');
        i.type = 'text';
        i.value = f.value || '';
        i.placeholder = f.placeholder || '';
        i.maxLength = f.max || 60;
        i.setAttribute('aria-label', f.placeholder || label);
        i.setAttribute('autocomplete', 'off');
        i.setAttribute('autocorrect', 'off');
        i.setAttribute('autocapitalize', 'off');
        i.spellcheck = false;
        box.appendChild(i);
        return i;
    });
    asking = { done: done, inputs: inputs };
    buildBar.classList.add('asking');
    form.hidden = false;
    //  once the tap that asked is over (its own focus on the map lands
    //  after this), so what's typed goes into the field, not the keys
    inputs[0].focus();
    setTimeout(function () { if (asking && document.activeElement !== inputs[0] && inputs.indexOf(document.activeElement) < 0) { inputs[0].focus(); } }, 60);
}
function endAsk() {
    asking = null;
    buildBar.classList.remove('asking');
    byId('build-ask').hidden = true;
}
byId('build-ask').addEventListener('submit', function (e) {
    e.preventDefault();
    var a = asking;
    endAsk();
    focusView();
    if (a) { a.done(a.inputs.map(function (i) { return i.value.trim(); })); }
});
byId('build-ask-cancel').addEventListener('click', function () { endAsk(); focusView(); });
byId('build-ask').addEventListener('keydown', function (e) { if ('Escape' === e.key) { e.preventDefault(); endAsk(); focusView(); } });
//  keys and taps back to the view one is building in
function focusView() { if (threeD && view3d && view3d.focus) { view3d.focus(); } else { svg.focus(); } }
function setsFrom(text) {
    var words = text.split(/[\s,]+/).filter(Boolean);
    return 1 === words.length && 'none' === words[0].toLowerCase() ? [] : words;
}
byId('build-share').addEventListener('click', function () {
    ask('Share your draft with:', [{ value: (building.shared || []).join(' '), placeholder: '@handles or groups, or none', max: 500 }], function (v) {
        edit({ op: 'share', sets: setsFrom(v[0]) });
    });
});
byId('build-team').addEventListener('click', function () {
    ask('Build this draft with (a builder here can publish it):', [{ placeholder: '@handles or groups, or none', max: 500 }], function (v) {
        edit({ op: 'team', sets: setsFrom(v[0]) });
    });
});
byId('build-conflicts').addEventListener('click', showConflicts);
//  The draft's clashes with changes made since it began, each with its
//  ways to settle it, in the panel
function showConflicts() {
    edit({ op: 'conflicts' }, function (r) {
        selected = null;
        while (buildPanel.firstChild) { buildPanel.removeChild(buildPanel.firstChild); }
        var list = r.clashes || [];
        if (!list.length) { buildPanel.hidden = true; return; }
        buildPanel.hidden = false;
        buildPanel.appendChild(html('p', 'Your draft and changes made since disagree on these. Settle each, then Publish:', 'dim'));
        list.forEach(function (c) {
            var item = html('div');
            item.appendChild(html('p', c.name));
            item.appendChild(html('p', 'Yours: ' + c.mine, 'dim'));
            item.appendChild(html('p', 'Now: ' + c.theirs, 'dim'));
            var row = html('div', undefined, 'row');
            var keep = function (which, label, tip) {
                var b = html('button', label);
                b.type = 'button';
                b.title = tip;
                b.addEventListener('click', function () { edit({ op: 'keep', which: which, name: c.name }, function () { showConflicts(); }); });
                row.appendChild(b);
            };
            keep('mine', 'Keep mine', 'Yours goes in when published (the other is kept in the history)');
            keep('theirs', 'Keep theirs', 'Drop your change to it');
            if (c.thing) { keep('both', 'Keep both', 'Yours goes in as a copy beside theirs'); }
            item.appendChild(row);
            buildPanel.appendChild(item);
        });
    });
}
byId('build-discard').addEventListener('click', function () {
    if (window.confirm('Discard your draft of this place? What you changed in it goes.')) { edit({ op: 'discard' }); }
});
//  a point on the map, in metres from the place's middle; on the grid
//  unless Alt is held
function floorAt(e, zone, fine) {
    var m = svg.getScreenCTM();
    if (!m) { return null; }
    var q = svg.createSVGPoint();
    q.x = e.clientX;
    q.y = e.clientY;
    q = q.matrixTransform(m.inverse());
    var l = zone.layout, s = scaleOf(zone);
    var snap = function (v) { return fine ? Math.round(v * 100) / 100 : Math.round(v / Grid) * Grid; };
    return { x: snap((q.x - W / 2) / s), z: snap((q.y - H / 2) / s), sx: q.x, sy: q.y };
}
//  a click on the floor in build mode: the kind picked goes there
function buildFloor(e, zone) {
    //  (a miss while adding to those selected: they stay)
    if (!armed) { if (!e.shiftKey && !picking) { select(null); } return; }
    var at = floorAt(e, zone, e.altKey);
    if (at) { buildAt(at); }
}
//  ... at a point on the floor (metres from the middle), from the map
//  or the 3D view
function buildAt(at) {
    if ('under' === armed) { armed = null; showBuild(); setStatus('Left as it was.'); return; }
    if (!armed || 'paint' === armed || 'resize' === armed) { select(null); return; }
    var kind = armed;
    armed = null;
    showBuild();
    if ('feature' === kind) {
        ask('Name this spot:', [{ placeholder: 'as people will say it: the fireplace' }], function (v) {
            if (v[0]) { edit({ op: 'feature', name: v[0], at: { x: at.x, z: at.z } }); }
        });
        return;
    }
    if ('dig' === kind) {
        ask('New exit:', [{ placeholder: 'the way out: east, upstairs', max: 24 }, { placeholder: 'the place beyond: The Reading Room' }], function (v) {
            if (v[0] && v[1]) { edit({ op: 'dig', exit: v[0], title: v[1], at: { x: at.x, z: at.z } }); }
        });
        return;
    }
    var made = function (r) {
        if (r.ok && r.ids && r.ids[0]) { select('built:' + r.ids[0]); }
    };
    if (0 === kind.indexOf('tool:')) {
        edit({ op: 'make', kind: 'tool', tool: kind.slice(5), at: { x: at.x, z: at.z }, facing: 0 }, made);
        return;
    }
    if (0 === kind.indexOf('kit:')) {
        var p = kind.split(':'), m = { op: 'make', kit: p[1], at: { x: at.x, z: at.z }, facing: 0 };
        if (p[2]) { m.sized = p[2]; }
        edit(m, made);
        return;
    }
    edit({ op: 'make', kind: kind, at: { x: at.x, z: at.z }, facing: 0 }, made);
}
//  The build wheel (the owner's, 2026-12-28, after Resonite's): what's to
//  do with the thing selected, by R, or by a right-click on it (|at|); with
//  none, what there is to add
function copyThing(id) {
    edit({ op: 'clone', thing: id.replace(/^built:/, '') }, function (r) {
        if (r.ok && r.ids && r.ids[0]) { select('built:' + r.ids[0]); }
    });
}
function turnThing(id, by) {
    var t = state && state.entities.get(id);
    if (t) { edit({ op: 'move', thing: id.replace(/^built:/, ''), facing: ((t.facing || 0) + by + 360) % 360 }); }
}
function undoLast() { edit({ op: 'undo' }); }
function redoLast() { edit({ op: 'redo' }); }
//  What Undo and Redo would do now, as the hub says: on their buttons, and on
//  the wheel, greyed where there's nothing
function undoItems() {
    var u = building.undoing || {};
    return [
        { icon: '↶', label: 'Take back your last change', words: 'Undo', state: u.undo, off: u.undo ? '' : 'Nothing to undo', stays: true, does: undoLast },
        { icon: '↷', label: 'Do again what you took back', words: 'Redo', state: u.redo, off: u.redo ? '' : 'Nothing to redo', stays: true, does: redoLast },
    ];
}
function showUndoing() {
    var u = building.undoing || {};
    [['build-undo', u.undo, 'Undo'], ['build-redo', u.redo, 'Redo']].forEach(function (x) {
        var b = byId(x[0]);
        //  (still pressed to: the hub says there's nothing, and keeps the focus)
        b.setAttribute('aria-disabled', x[1] ? 'false' : 'true');
        b.title = x[1] ? x[2] + ' ' + x[1] : 'Nothing to ' + x[2].toLowerCase();
    });
    refreshWheel();
    freshSlate();
}
//  its panel, open at everything there is to say of it: in 3D, stood beside it
function inspect(id) {
    //  (in a headset, in the place: map_inspect.js)
    if (headset) { openSlate(id); return; }
    if (standPanel(id)) {
        select(id, true);
        return;
    }
    buildOpen[InspectName] = true;
    select(id);
    fillPanel();
    var all = buildPanel.querySelector('[data-section="' + InspectName + '"]');
    if (all) { all.scrollIntoView({ block: 'nearest' }); }
    buildPanel.setAttribute('tabindex', '-1');
    buildPanel.focus({ preventScroll: true });
}
//  Several selected at once (build_inspect.md, step 4): |also|, those besides
//  the one selected; Shift-click, or a tap while |picking|, adds one or
//  takes it off. All of them that are here now, the one selected last
var also = [], picking = false;
function picked() {
    if (!state || !selected || 0 !== selected.indexOf('built:')) { return []; }
    var zone = shownZone(), here = function (id) { var t = state.entities.get(id); return t && 'built' === t.type && zone && t.zone === zone.id; };
    return also.filter(function (id) { return id !== selected && here(id); }).concat(here(selected) ? [selected] : []);
}
function isPicked(id) { return id === selected || (also.length > 0 && picked().indexOf(id) >= 0); }
function selectMore(id) {
    var all = picked(), at = all.indexOf(id);
    if (at >= 0) { all.splice(at, 1); } else { all.push(id); }
    selectAll(all);
}
function selectAll(ids) {
    var last = ids[ids.length - 1] || null, more = picking;
    select(last, true);
    also = ids.slice(0, -1);
    picking = more && !!last;
    fillPanel();
    if (state) { draw(); }
    if (ids.length > 1) { setStatus(ids.length + ' things selected.'); }
}
function pickMore(on) {
    picking = on;
    fillPanel();
    if (on) { setStatus('Click (or tap) each thing to add it, or again to take it off.'); focusView(); } else { setStatus(''); }
}
//  Every one of them moved |by| metres, turned |deg| round their middle, or
//  copied, the copies then the ones selected
function groupEdit(fields, then) {
    var m = { op: 'group', things: picked().map(function (id) { return id.replace(/^built:/, ''); }) };
    Object.keys(fields).forEach(function (k) { m[k] = fields[k]; });
    edit(m, then);
}
function turnAll(deg) { groupEdit({ act: 'move', turn: deg }); }
function copyAll() {
    groupEdit({ act: 'copy' }, function (r) { if (r.ok && r.ids) { selectAll(r.ids.map(function (i) { return 'built:' + i; })); } });
}
//  their panel: which they are, each to take off, and what's done with them all
function groupPanel(ids) {
    buildPanel.hidden = false;
    buildPanel.appendChild(html('h3', ids.length + (1 === ids.length ? ' thing selected' : ' things selected')));
    var list = html('ul', undefined, 'picked');
    ids.forEach(function (id) {
        var t = state.entities.get(id), li = html('li', (t.title || t.kind) + ' '), off = html('button', '×', 'quiet');
        off.type = 'button';
        off.title = 'Leave it out';
        off.setAttribute('aria-label', 'Leave out ' + (t.title || t.kind));
        off.addEventListener('click', function () { off.blur(); selectMore(id); });
        li.appendChild(off);
        list.appendChild(li);
    });
    buildPanel.appendChild(list);
    var row = html('p', undefined, 'row');
    [
        [picking ? 'Done selecting' : 'Select more', 'Click things to add them, or take them off (or Shift-click, at any time)', function () { pickMore(!picking); }],
        ['Copy', 'Others like them, beside them, joined to each other as these are (Ctrl+D)', copyAll],
        ['⟲ Turn', 'Turn them all 15° to the left, round their middle', function () { turnAll(-15); }],
        ['⟳ Turn', 'Turn them all 15° to the right, round their middle', function () { turnAll(15); }],
    ].concat(ids.length > 1 ? underItems(ids).map(function (x) { return [x.words, x.label, x.does]; }) : [], [
        ['Remove', 'Take them all away (Undo brings them back)', function (e) { removeAsked(ids, e.currentTarget); }, 'danger'],
        ['Close', 'Select nothing', function () { select(null); focusView(); }],
    ]).forEach(function (x) {
        var b = html('button', x[0], x[3] || 'quiet');
        b.type = 'button';
        b.title = x[1];
        b.addEventListener('click', x[2]);
        row.appendChild(b);
        row.appendChild(document.createTextNode(' '));
    });
    buildPanel.appendChild(row);
}
function openBuildWheel(from, at) {
    var ids = picked(), t = selected && state && state.entities.get(selected);
    var more = { icon: '⊕', label: picking ? 'Stop adding things' : 'Then ' + pointing('click each thing to add it (or Shift-click)', 'point at each thing and press the trigger'), words: 'Select more', state: picking ? 'on' : 'off', does: function () { pickMore(!picking); } };
    var add = { icon: '＋', label: 'Something new here', words: 'Add…', kind: 'makes', stays: true, does: function () { openAddWheel(from, at); } };
    var name, items;
    if (ids.length > 1) {
        name = ids.length + ' things';
        items = [
            { icon: '⧉', label: 'Others like them, beside them', words: 'Copy', kind: 'makes', does: copyAll },
            { icon: '⟳', label: '15° to the right, round their middle', words: 'Turn right', kind: 'moves', byHand: true, stays: true, does: function () { turnAll(15); } },
            add, more,
        ].concat(underItems(ids), [removeItem(ids, from, at)], undoItems(), [{ icon: '⟲', label: '15° to the left, round their middle', words: 'Turn left', kind: 'moves', byHand: true, stays: true, does: function () { turnAll(-15); } }]);
    } else if (t && 'built' === t.type) {
        var turns = 'light' !== t.kind, floor = !!(t.at && t.at.y);
        name = t.title || t.kind;
        var own = t.figure && t.figure.of === you;
        items = (t.figure && !own && !t.figure.copies ? [] : [{ icon: '⧉', label: 'Another like it, beside it', words: 'Copy', kind: 'makes', does: function () { copyThing(t.id); } }])
            .concat(own ? [{ icon: '🤸', label: 'How it’s posed, or floppy', words: 'Pose…', stays: true, does: function () { openPoseWheel(from, at); } }, { icon: '👕', label: 'Put it on, or swap it for the one you wear', words: 'Wear…', stays: true, does: function () { openWearWheel(from, at); } }] : [])
            .concat(turns ? [{ icon: '⟳', label: '15° to the right', words: 'Turn right', kind: 'moves', byHand: true, stays: true, does: function () { turnThing(t.id, 15); } }] : [], [
                { icon: 'ℹ', label: 'All there is to see and change of it', words: 'Inspect', does: function () { inspect(t.id); } },
                add, more,
            ], underItems([t.id]), [removeItem([t.id], from, at)], undoItems(), [{ icon: '⤓', label: 'Stand it on the floor', words: 'To floor', kind: 'moves', byHand: true, off: floor ? '' : 'It’s on the floor', does: function () { edit({ op: 'move', thing: t.id.replace(/^built:/, ''), at: { x: t.at.x, y: 0, z: t.at.z } }); } }],
            turns ? [{ icon: '⟲', label: '15° to the left', words: 'Turn left', kind: 'moves', byHand: true, stays: true, does: function () { turnThing(t.id, -15); } }] : []);
    } else {
        openAddWheel(from, at);
        return;
    }
    //  (in a headset what's done as well by the hand that holds it comes last, so
    //  that putting the tool away needn't)
    var last = headset ? items.filter(function (x) { return x.byHand; }) : [];
    showItems(name, items.filter(function (x) { return last.indexOf(x) < 0; }).concat(headItems(), last), from, at);
    wheelAgain = openBuildWheel;
}
//  What there is to add here
function openAddWheel(from, at) {
    if ('full' === building.mode || !building.mode) { setStatus(building.said || 'You can’t build here.'); return; }
    var Icons = { seat: '🪑', sign: '🪧', light: '💡', partition: '🧱', decoration: '📦', figure: '🧍' };
    showItems('Add', kinds.filter(function (k) { return 'tool' !== k; }).map(function (k) {
        return { icon: Icons[k] || '＋', label: ('figure' === k ? 'A copy of the avatar you wear' : 'A ' + k) + ': then click where it goes', words: 'figure' === k ? 'My avatar' : k.charAt(0).toUpperCase() + k.slice(1), kind: 'makes', does: function () {
            armed = k;
            showBuild();
            setStatus(pointing('Click', 'Point at') + ' the floor where the ' + armedName() + ' goes' + pointing('.', ', and press the trigger.'));
            focusView();
        } };
    }).concat([{ icon: '♻', label: 'What was taken away here lately', words: 'Bring back…', kind: 'makes', stays: true, does: function () { openRemovedWheel(from, at); } }], undoItems(), headItems()), from, at);
    wheelAgain = openAddWheel;
}
//  Resonite's number keys, on the view, where one may build: 2 takes out the dev
//  tool (build mode) or puts it away, 1 puts away what's in hand: what was
//  picked to put here, else the tool. With Shift they're the faces they are
//  elsewhere; a key one has given something else stays that
function toolKey(e) {
    var n = { Digit1: 1, Digit2: 2 }[e.code], may = building.on || (buildAvail && 'full' !== buildAvail.mode && window.hubMap.here());
    if (!n || !may || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) { return false; }
    if (Actions.some(function (a) { return bound(a, e.code) && !FaceList.some(function (f) { return f[0] === a; }); })) { return false; }
    e.preventDefault();
    if (e.repeat) { return true; }
    if (1 === n && building.on && armed) { armed = null; showBuild(); setStatus(''); }
    else if (building.on || 2 === n) { edit({ op: 'mode', on: !building.on }, function (r) { setStatus(String(r.said || '')); }); }
    return true;
}
//  Copying and undoing by the keys everything else has, on the view
function buildKeys(e) {
    if (!building.on || !(e.ctrlKey || e.metaKey) || e.altKey || (e.shiftKey && 'KeyZ' !== e.code)) { return; }
    var t = e.target;
    if (!t || !(t === svg || 'CANVAS' === t.tagName || wheel.contains(t))) { return; }
    if ('KeyD' === e.code && selected && 0 === selected.indexOf('built:')) { e.preventDefault(); if (!e.repeat) { if (picked().length > 1) { copyAll(); } else { copyThing(selected); } } }
    else if ('KeyY' === e.code || ('KeyZ' === e.code && e.shiftKey)) { e.preventDefault(); redoLast(); }
    else if ('KeyZ' === e.code) { e.preventDefault(); undoLast(); }
}
document.addEventListener('keydown', buildKeys);
//  a built thing in build mode: dragged to move it, clicked to select it
function buildThing(node, t, zone) {
    node.addEventListener('pointerdown', function (e) {
        if (0 !== e.button) { return; }
        e.preventDefault();
        e.stopPropagation();
        dragging = { kind: 'thing', id: t.id, sel: '[data-built="' + t.id + '"]', zone: zone, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, fine: e.altKey, more: e.shiftKey, t0: Date.now(), touch: touchy(e) };
        svg.focus({ preventScroll: true });
    });
    node.addEventListener('click', function (e) { e.stopPropagation(); });
    node.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        e.stopPropagation();
        //  (a finger's, on Android: opened as it's let go, as on an iPhone)
        if (touchy(e)) { return; }
        wheelOn(t.id, svg, { x: e.clientX, y: e.clientY });
    });
    //  from the keyboard (H44 step 4): Enter or Space selects it, its
    //  panel then changing it as a click would
    node.setAttribute('tabindex', '0');
    node.setAttribute('role', 'button');
    node.setAttribute('aria-label', t.title + (isPicked(t.id) ? ' (selected)' : ''));
    node.addEventListener('keydown', function (e) {
        if ('Enter' !== e.key && ' ' !== e.key) { return; }
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey || picking) { selectMore(t.id); return; }
        select(t.id);
        //  then into its panel, which says what it is
        setTimeout(function () { if (!buildPanel.hidden) { buildPanel.setAttribute('tabindex', '-1'); buildPanel.focus({ preventScroll: false }); } }, 0);
    });
}
//  a door, a named spot or the room's corner, dragged in build mode
function buildDrag(node, kind, name, zone) {
    node.setAttribute('data-' + kind, name);
    node.addEventListener('pointerdown', function (e) {
        if (0 !== e.button) { return; }
        e.preventDefault();
        e.stopPropagation();
        dragging = { kind: kind, name: name, sel: '[data-' + kind + '="' + name + '"]', zone: zone, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, fine: e.altKey, t0: Date.now() };
        svg.focus({ preventScroll: true });
    });
    node.addEventListener('click', function (e) { e.stopPropagation(); });
    //  a door held (or right-clicked) is gone through, as outside build mode
    if ('door' === kind || 'gate' === kind) {
        node.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (touchy(e)) { return; }
            dragging = null;
            send('go', { exit: name });
        });
    }
}
function dragTo(e) {
    if (turning) {
        var m0 = svg.getScreenCTM();
        if (!m0) { return; }
        var pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        pt = pt.matrixTransform(m0.inverse());
        var deg = Math.atan2(pt.x - turning.cx, -(pt.y - turning.cy)) * 180 / Math.PI;
        deg = ((e.altKey ? Math.round(deg) : Math.round(deg / 15) * 15) % 360 + 360) % 360;
        if (deg !== turning.facing) { turning.facing = deg; draw(); }
        return;
    }
    if (!dragging) { return; }
    var m = svg.getScreenCTM();
    var k = m ? 1 / m.a : 1;
    dragging.dx = (e.clientX - dragging.x0) * k;
    dragging.dy = (e.clientY - dragging.y0) * k;
    dragging.fine = e.altKey;
    if (Math.abs(e.clientX - dragging.x0) + Math.abs(e.clientY - dragging.y0) > 4) { dragging.moved = true; }
    if ('size' === dragging.kind) {
        //  the room's new outline, about its middle
        var c = floorAt(e, dragging.zone, true), pv = svg.querySelector('.size-preview');
        if (c && pv) {
            var hw = Math.abs(c.sx - W / 2), hh = Math.abs(c.sy - H / 2);
            pv.setAttribute('x', W / 2 - hw); pv.setAttribute('y', H / 2 - hh);
            pv.setAttribute('width', 2 * hw); pv.setAttribute('height', 2 * hh);
        }
        return;
    }
    if (!dragging.moved) { return; }
    //  (one of several selected: all of them; and what's under them)
    var with_ = 'thing' === dragging.kind ? draggedNow().map(function (id) { return '[data-built="' + id + '"]'; }) : [dragging.sel];
    with_.forEach(function (sel) {
        var g = svg.querySelector(sel);
        if (g) { g.setAttribute('transform', 'translate(' + dragging.dx + ' ' + dragging.dy + ')'); }
    });
}
function dragEnd(e) {
    if (turning) {
        var tn = turning;
        turning = null;
        if (tn.facing !== tn.from) { edit({ op: 'move', thing: tn.id.replace(/^built:/, ''), facing: tn.facing }); } else { draw(); }
        return;
    }
    if (!dragging) { return; }
    var d = dragging;
    dragging = null;
    var where = d.moved ? floorAt(e, d.zone, d.fine) : null;
    if ('door' === d.kind) {
        if (where) { edit({ op: 'door', name: d.name, at: { x: where.x, z: where.z } }); return; }
        //  held without moving: through it
        if (Date.now() - d.t0 >= HoldMs) { send('go', { exit: d.name }); return; }
        draw();
        return;
    }
    if ('gate' === d.kind) {
        if (where) { select('gate:' + d.name); edit({ op: 'gate', name: d.name, at: { x: where.x, z: where.z } }, function (r) { if (!r.ok) { draw(); } }); return; }
        if (Date.now() - d.t0 >= HoldMs) { send('go', { exit: d.name }); return; }
        select('gate:' + d.name);
        return;
    }
    if ('feature' === d.kind) {
        if (where) { edit({ op: 'feature', name: d.name, at: { x: where.x, z: where.z } }); } else { select('feature:' + d.name); }
        return;
    }
    if ('size' === d.kind) {
        //  to the half metre (Alt: the cm), about the middle
        var half = function (v) { return d.fine ? Math.round(v * 200) / 100 : Math.max(1, Math.round(v * 4) / 2); };
        if (where) { edit({ op: 'size', x: half(Math.abs(where.x)), z: half(Math.abs(where.z)) }); } else { draw(); }
        return;
    }
    //  a finger held on it: its wheel, as a right-click (once the tap's own
    //  click has gone by, which would close it)
    if (!d.moved && d.touch && Date.now() - d.t0 >= HoldMs) {
        var held = { x: e.clientX, y: e.clientY };
        setTimeout(function () { wheelOn(d.id, svg, held); }, 50);
        return;
    }
    if (!d.moved) { if (!armed && (d.more || picking)) { selectMore(d.id); } else { select(d.id); } return; }
    var at = where, was = state && state.entities.get(d.id);
    if (!at) { draw(); return; }
    if (was && was.at && picked().length > 1 && isPicked(d.id)) {
        groupEdit({ act: 'move', by: { x: at.x - was.at.x, z: at.z - was.at.z } }, function (r) { if (!r.ok) { draw(); } });
        return;
    }
    select(d.id);
    //  the hub's answer moves it (or, refused, it's drawn back), at the
    //  height it was
    var y = was && was.at && was.at.y;
    edit({ op: 'move', thing: d.id.replace(/^built:/, ''), at: y ? { x: at.x, y: y, z: at.z } : { x: at.x, z: at.z } });
}
//  A tap on the floor in build mode, taken on the map itself (which a
//  redraw never replaces, as it does the floor between a finger going
//  down and coming up): a tap builds, a hold (or right-click) walks there
var floorDown = null;
//  the floor, or the map around the room (a tap by a wall from outside
//  it: the hub keeps what's placed inside the walls)
function onFloor(t) { return t === svg || !!(t && t.classList && t.classList.contains('floor')); }
svg.addEventListener('pointerdown', function (e) {
    floorDown = building.on && onFloor(e.target) && 0 === e.button ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
});
//  a piece let go of anywhere but on its board
document.addEventListener('pointerup', function () { if (shown) { shown.from = null; } });
svg.addEventListener('pointerup', function (e) {
    var d = floorDown;
    floorDown = null;
    var zone = state && shownZone();
    if (!d || !building.on || !zone || !zone.layout || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 12) { return; }
    if (!touchy(e)) { svg.focus({ preventScroll: true }); }
    if (Date.now() - d.t >= HoldMs) { walkHere(e, zone); } else { buildFloor(e, zone); }
});
svg.addEventListener('contextmenu', function (e) {
    var zone = state && shownZone();
    if (!building.on || !zone || !zone.layout || !onFloor(e.target)) { return; }
    //  (a finger held long on Android: walked here, and not a tap too)
    floorDown = null;
    walkHere(e, zone);
});
function walkHere(e, zone) {
    var at = floorAt(e, zone, true);
    if (at) { send('walk', { x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10 }); }
}
window.addEventListener('pointermove', dragTo);
window.addEventListener('pointerup', dragEnd);
window.addEventListener('pointercancel', function () { if (dragging || turning) { dragging = null; turning = null; draw(); } });
//  The thing selected: marked on the map, and its panel
//  the bar's paint brush and resizer (10d): a thing clicked is painted or
//  resized, its own colour and size, not chosen
var brush = 'red', shiftHeld = false;
window.addEventListener('keydown', function (e) { shiftHeld = e.shiftKey; });
window.addEventListener('keyup', function (e) { shiftHeld = e.shiftKey; });
window.addEventListener('pointerdown', function (e) { shiftHeld = e.shiftKey; }, true);
//  The bar's brush on |id|: on |material| of its model, where one was clicked
function brushOn(id, material) {
    var t = state && state.entities.get(id), m = { op: 'facts', thing: id.replace(/^built:/, '') };
    if (t && t.model && !t.figure && 'number' === typeof material) {
        m.materials = {};
        m.materials[material] = { colour: brush, how: 'paint' };
    } else { m.colour = brush; }
    edit(m);
}
//  (|still|: the page left where it is, not brought to the panel)
function select(id, still) {
    if (building.on && putUnderThis(id)) { return; }
    if (id && 0 === id.indexOf('built:') && ('paint' === armed || 'resize' === armed) && building.on) {
        var thing = state && state.entities.get(id), tid = id.replace(/^built:/, '');
        if ('paint' === armed) {
            brushOn(id);
        } else if (thing) {
            edit({ op: 'facts', thing: tid, scale: shiftHeld ? 0.8 : 1.25 });
        }
        return;
    }
    var was = selected;
    selected = id;
    also = [];
    picking = false;
    if (id) { dropLoose(id); }
    slateFor(id);
    forgetPlaces();
    fillPanel();
    if (state) { draw(); }
    //  a thing newly picked: its panel brought into sight where it opened
    //  below the screen's edge (under the 2D map), only as far as needed; not
    //  in 3D, where the next press may drag it: the view stays under the pointer
    if (id && id !== was && !still && !threeD) {
        requestAnimationFrame(function () {
            if (buildPanel.hidden) { return; }
            var r = buildPanel.getBoundingClientRect(), vh = window.innerHeight;
            if (r.top > vh - 80 || r.bottom > vh + 40) {
                buildPanel.scrollIntoView({ block: r.height > vh * 0.8 ? 'start' : 'nearest', behavior: 'smooth' });
            }
        });
    }
}
//  Everything the hub says of a thing, as it says it, and what its model
//  comes to where the 3D view has drawn it: to look at, the sections above
//  it being where it's changed
var InspectName = 'Everything about it';
function everythingOf(t) {
    var table = html('table', undefined, 'all'), look = t.look && (building.library || []).filter(function (l) { return l.name === t.look.name; })[0];
    //  a list or a record as one writes it down
    var plain = function (v) {
        if (Array.isArray(v)) { return v.map(plain).join(', '); }
        return v && 'object' === typeof v ? '{ ' + Object.keys(v).map(function (k) { return k + ': ' + plain(v[k]); }).join(', ') + ' }' : String(v);
    };
    var line = function (name, v) {
        if (undefined === v || null === v || '' === v) { return; }
        var r = table.insertRow(), h = html('th', name);
        h.scope = 'row';
        r.appendChild(h);
        r.insertCell().textContent = plain(v);
    };
    line('id', t.id.replace(/^built:/, ''));
    var of = look && look.variants.filter(function (v) { return v.n === t.look.n; })[0];
    if (of) { line('its look', of.words); }
    var drawn = view3d && view3d.modelOf && view3d.modelOf(t.id);
    if (drawn) { line('drawn as', drawn.triangles.toLocaleString() + ' triangles in ' + drawn.draws + (1 === drawn.draws ? ' piece' : ' pieces') + (drawn.picture ? ', pictures up to ' + drawn.picture + ' pixels' : '')); }
    var links = [];
    if (state.links) { state.links.forEach(function (l) { if (l.from === t.id || l.to === t.id) { var o = state.entities.get(l.from === t.id ? l.to : l.from); links.push(l.kind + (l.from === t.id ? ' to ' : ' from ') + (o ? o.title || nameOf(o) : l.from === t.id ? l.to || 'its node' : l.from)); } }); }
    line('wires', links.join('; '));
    Object.keys(t).sort().forEach(function (k) { if ('id' !== k && 'said' !== k && 'type' !== k) { line(k, t[k]); } });
    return table;
}
function fillPanel() {
    var t = selected && state && state.entities.get(selected);
    while (buildPanel.firstChild) { buildPanel.removeChild(buildPanel.firstChild); }
    if (selected && 0 === selected.indexOf('feature:') && building.on) {
        var fname = selected.slice(8);
        buildPanel.hidden = false;
        buildPanel.appendChild(html('p', 'The spot "' + fname + '": things and people can be by it. Drag it to move it.'));
        var frow = html('div', undefined, 'row');
        var rn = html('button', 'Rename');
        rn.type = 'button';
        rn.addEventListener('click', function () {
            var z = state && shownZone(), was = z && z.features && z.features[fname];
            ask('Rename the spot "' + fname + '" to:', [{ value: fname }], function (v) {
                if (!v[0] || v[0] === fname || !was) { return; }
                //  the new name where the old one was, then the old one gone
                edit({ op: 'feature', name: v[0], at: { x: was.x, z: was.z } }, function (r) {
                    if (r.ok) {
                        edit({ op: 'feature', name: fname, remove: true });
                        select(null);
                    }
                });
            });
        });
        frow.appendChild(rn);
        var rm = html('button', 'Remove');
        rm.type = 'button';
        rm.addEventListener('click', function () { edit({ op: 'feature', name: fname, remove: true }); select(null); });
        var cl = html('button', 'Close');
        cl.type = 'button';
        cl.addEventListener('click', function () { select(null); });
        frow.appendChild(rm);
        frow.appendChild(cl);
        buildPanel.appendChild(frow);
        return;
    }
    if (selected && 0 === selected.indexOf('gate:') && building.on) { gatePanel(selected.slice(5)); return; }
    if (!t || !building.on) { buildPanel.hidden = true; return; }
    var several = picked();
    if (several.length > 1 || picking) { groupPanel(several); return; }
    //  standing in the 3D view already, it isn't here too
    if (stoodOf(t.id)) { buildPanel.hidden = true; return; }
    buildPanel.hidden = false;
    panelKey = t.id + stoodKey(t);
    panelTyped = false;
    thingPanel(buildPanel, t, buildOpen, function () { select(null); });
}
//  Where each thing whose panel is open stood when it was opened, to put it
//  back there
var stoodAt = {};
function forgetPlaces() { Object.keys(stoodAt).forEach(function (id) { if (id !== selected && !stoodOf(id)) { delete stoodAt[id]; } }); }
function putAt(id, at) { edit({ op: 'move', thing: id.replace(/^built:/, ''), at: { x: at.x, y: at.y || 0, z: at.z } }); }
//  how far from its middle one stands by the thing |t|
function besideIt(t) {
    var size = t.size || KindSizes[t.kind] || KindSizes.decoration;
    return Math.hypot(size.x, size.z) / 2 + 0.6;
}
//  To it: one walks up to it and, in 3D, the view goes round it
function jumpTo(id) {
    var t = state && state.entities.get(id);
    var me = state && standing(), at = t && t.at && me && me.place === t.zone && posAt(me, shownZone());
    if (!at) { return; }
    var dx = at.x - t.at.x, dz = at.z - t.at.z, off = Math.hypot(dx, dz), far = besideIt(t);
    if (off > far) { send('walk', { x: Math.round((t.at.x + dx / off * far) * 10) / 10, z: Math.round((t.at.z + dz / off * far) * 10) / 10 }); }
    if (threeD && view3d && view3d.lookAt) {
        view3d.lookAt(id);
        //  its panel, if it stands, comes along: once the view is there
        requestAnimationFrame(function () { requestAnimationFrame(function () {
            var p = stoodOf(id);
            if (p && view3d) { view3d.stand(p.el, id, true); }
        }); });
    }
}
//  It to one: on the floor one stands on, in front, or where there's room
//  between one and the walls (the hub keeps it inside them)
function bringHere(id) {
    var t = state && state.entities.get(id), me = state && standing(), zone = state && shownZone();
    if (!t || !zone || !zone.layout || !me || me.place !== zone.id) { return; }
    var at = posAt(me, zone), size = t.size || KindSizes[t.kind] || KindSizes.decoration, room = zone.layout.size;
    if (!at) { return; }
    var reach = Math.hypot(size.x, size.z) / 2, far = besideIt(t), plain = 'rectangle' === (room.shape || 'rectangle');
    var spots = [0, 90, -90, 180].map(function (turn) {
        var f = ((me.facing || 0) + turn) * Math.PI / 180, x = at.x + Math.sin(f) * far, z = at.z - Math.cos(f) * far;
        var hx = Math.max(0.1, room.x / 2 - reach), hz = Math.max(0.1, room.z / 2 - reach);
        return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, y: at.y || 0, fits: plain ? Math.abs(x) <= hx && Math.abs(z) <= hz : x * x / (hx * hx) + z * z / (hz * hz) <= 1 };
    });
    putAt(id, spots.filter(function (s) { return s.fits; })[0] || spots[0]);
}
//  All there is to set of the thing |t|, put in |panel|: |opens|, which of its
//  sections are open, by name; |close|, what its Close does
function thingPanel(panel, t, opens, close) {
    var id = t.id.replace(/^built:/, '');
    var field = function (label, value, max, long) {
        var l = html('label', label + ' ');
        var f = document.createElement(long ? 'textarea' : 'input');
        f.value = value || '';
        f.maxLength = max;
        if (long) { f.rows = 2; }
        l.appendChild(f);
        panel.appendChild(l);
        return f;
    };
    panel.appendChild(html('h3', t.title || t.kind));
    panel.appendChild(html('p', (t.empty ? groupWords(t) : kindWord(t.kind)) + (t.kit ? ', from the kit "' + t.kit + '"' + (t.sized ? ' (' + t.sized + ')' : '') : '') + (t.rough ? ' (placed roughly: drag it to place it exactly)' : '') + (t.draft ? ' in the draft' : ''), 'dim'));
    panel.appendChild(pathRow(t, panel));
    //  to it, or it to one
    var goRow = html('div', undefined, 'row');
    panel.appendChild(goRow);
    if (t.at && !stoodAt[t.id]) { stoodAt[t.id] = { x: t.at.x, y: t.at.y || 0, z: t.at.z }; }
    var title = field('Name', t.title, 60, false);
    var about = field('Description', t.description, 1000, true);
    var text = 'sign' === t.kind ? field('What it reads', t.text, 280, true) : null;
    //  its height above the floor (4b), set here or in 3D
    var hl = html('label', 'Height above the floor, in metres ');
    var height = document.createElement('input');
    height.type = 'number';
    height.min = '0';
    height.step = '0.25';
    height.value = String((t.at && t.at.y) || 0);
    hl.appendChild(height);
    panel.appendChild(hl);
    //  its facts and lean (5b): set here, by the handles in 3D, or typed
    var numbers = function (title, fields) {
        var line = html('div', undefined, 'trio'), named = title.replace(/[:,]?\s*$/, '');
        line.setAttribute('role', 'group');
        line.setAttribute('aria-label', named);
        line.appendChild(html('span', title));
        var out = fields.map(function (f) {
            var l = html('label', f[0]);
            var i = document.createElement('input');
            //  a field with no words of its own is named by its line
            if (!f[0]) { i.setAttribute('aria-label', named); }
            i.type = 'number';
            i.step = String(f[2]);
            i.value = String(f[1]);
            l.appendChild(i);
            line.appendChild(l);
            return i;
        });
        panel.appendChild(line);
        return out;
    };
    var box0 = t.size || KindSizes[t.kind] || KindSizes.decoration;
    var sizes = numbers('Size, metres:', [['wide', box0.x, 0.05], ['high', box0.y, 0.05], ['deep', box0.z, 0.05]]);
    var tilt0 = t.tilt || { forward: 0, side: 0 };
    var leans = numbers('Leans, degrees:', [['forward', tilt0.forward, 15], ['to its right', tilt0.side, 15]]);
    var fronts = numbers('Its look’s front, degrees round:', [['', t.front || 0, 15]]);
    //  its own physics (10b): blank, the place's
    var phys0 = [t.weight, t.bounce, t.drag];
    var phys = numbers('Physics:', [['weight, kg', undefined === t.weight ? '' : t.weight, 0.1], ['bounce (0–0.9)', undefined === t.bounce ? '' : t.bounce, 0.1], ['drag', undefined === t.drag ? '' : t.drag, 0.1]]);
    //  how it flies (10e): a paper plane lifts and drifts
    var fly = numbers('Flight:', [['lift (0–0.95)', t.lift || 0, 0.05], ['drift (0–3)', t.drift || 0, 0.1]]);
    //  how far one sitting on its seats may turn (all its seats; 45 each
    //  way when none is set; 180 both ways is all the way round)
    var turning0 = ((t.seats || [])[0] || {}).turning || [-45, 45];
    var seatTurns = (t.seats || []).length ? numbers('Sitters may turn, degrees:', [['to the left (0–180)', -turning0[0], 15], ['to the right (0–180)', turning0[1], 15]]) : null;
    //  its reactions (10e): when this, that
    var reacts = (t.reacts || []).slice();
    var rbox = html('div', undefined, 'reacts');
    rbox.appendChild(html('span', 'Reactions:'));
    var WhenSaid = { thrown: 'thrown', landed: 'landed', taken: 'picked up', dropped: 'put down', used: 'used', painted: 'painted', chosen: 'chosen on its wheel' };
    var DoSaid = { colour: 'turns', glow: 'light', grow: 'grows', shrink: 'shrinks', say: 'says' };
    reacts.forEach(function (x, n) {
        var line = html('div', 'when ' + (x.choice ? '"' + x.choice + '" is chosen' : WhenSaid[x.on]) + ', ' + DoSaid[x.do] + (x.value ? ' ' + x.value : ''));
        var rm = html('button', '×');
        rm.type = 'button';
        rm.title = 'Take this reaction away';
        rm.setAttribute('aria-label', 'Take away: when ' + (x.choice ? '"' + x.choice + '" is chosen' : WhenSaid[x.on]) + ', ' + DoSaid[x.do] + (x.value ? ' ' + x.value : ''));
        //  (focus let go, so the panel shows the change when it comes)
        rm.addEventListener('click', function () { rm.blur(); edit({ op: 'facts', thing: id, reacts: reacts.filter(function (_, k) { return k !== n; }) }); });
        line.appendChild(rm);
        rbox.appendChild(line);
    });
    if (reacts.length < 8) {
        var add = html('div');
        var sel = function (pairs, named) {
            var s = document.createElement('select');
            s.setAttribute('aria-label', named);
            pairs.forEach(function (p) { var op = html('option', p[1]); op.value = p[0]; s.appendChild(op); });
            add.appendChild(s);
            return s;
        };
        add.appendChild(html('span', 'when '));
        var onSel = sel(Object.keys(WhenSaid).map(function (k) { return [k, WhenSaid[k]]; }), 'A new reaction: when');
        //  a choice of its own on its wheel: by what name
        var named = document.createElement('input');
        named.setAttribute('aria-label', 'What the choice is called on its wheel');
        named.placeholder = 'its name there: 🎉 Party mode';
        named.maxLength = 24;
        named.hidden = true;
        add.appendChild(named);
        onSel.addEventListener('change', function () { named.hidden = 'chosen' !== onSel.value; if (!named.hidden) { named.focus(); } });
        var doSel = sel([['colour', 'turn a colour'], ['glow', 'light'], ['grow', 'grow'], ['shrink', 'shrink'], ['say', 'say']], 'it does');
        var val = document.createElement('input');
        val.setAttribute('aria-label', 'with (a colour, on or off, or a line to say)');
        val.placeholder = 'red, random, next · on, off, toggle · a line';
        val.maxLength = 140;
        add.appendChild(val);
        var ab = html('button', 'Add');
        ab.type = 'button';
        ab.setAttribute('aria-label', 'Add this reaction');
        ab.addEventListener('click', function () {
            var v = val.value.trim() || ('glow' === doSel.value ? 'toggle' : 'colour' === doSel.value ? 'next' : '');
            var one = { on: onSel.value, do: doSel.value };
            if ('chosen' === one.on) {
                if (!named.value.trim()) { named.focus(); return; }
                one.on = 'used';
                one.choice = named.value.trim();
            }
            if (v && 'grow' !== doSel.value && 'shrink' !== doSel.value) { one.value = v; }
            ab.blur();
            edit({ op: 'facts', thing: id, reacts: reacts.concat([one]) });
        });
        add.appendChild(ab);
        rbox.appendChild(add);
    }
    panel.appendChild(rbox);
    //  who may pick it up and where it may be taken (10a)
    var choice = function (label, now, options) {
        var l = html('label', label + ' ');
        var s = document.createElement('select');
        options.forEach(function (o) {
            var op = html('option', o[1]);
            op.value = o[0];
            if (o[0] === now) { op.selected = true; }
            s.appendChild(op);
        });
        l.appendChild(s);
        panel.appendChild(l);
        return s;
    };
    //  its look from the library, or a built-in shape (looks step c)
    var lib = (building.library || []).filter(function (l) { return 'picture' !== l.kind && ((l.suits || []).indexOf(t.kind) >= 0 || 'decoration' === t.kind); });
    var look0 = t.look ? t.look.name : '';
    var lookSel = choice('Look', look0, [['', 'its kind’s']].concat(lib.map(function (l) { return [l.name, l.name]; })).concat(look0 && !lib.some(function (l) { return l.name === look0; }) ? [[look0, look0]] : []));
    var variantSel = document.createElement('select');
    variantSel.title = 'Which of its kind';
    variantSel.setAttribute('aria-label', 'Which of its kind');
    var fillVariants = function () {
        while (variantSel.firstChild) { variantSel.removeChild(variantSel.firstChild); }
        var l = lib.filter(function (x) { return x.name === lookSel.value; })[0];
        variantSel.hidden = !l;
        (l ? l.variants : []).forEach(function (v) {
            var op = html('option', v.n + ': ' + v.words + (v.mine ? ' (yours, waiting for review)' : ''));
            op.value = String(v.n);
            if (t.look && t.look.name === l.name ? t.look.n === v.n : l.default === v.n) { op.selected = true; }
            variantSel.appendChild(op);
        });
    };
    lookSel.parentNode.appendChild(variantSel);
    lookSel.addEventListener('change', fillVariants);
    fillVariants();
    //  when it wakes, where its model does (wake, awake and sleep clips)
    var wakesSel = choice('Wakes, if its model does', t.wakes || 'near', [['near', 'as someone comes near'], ['room', 'while anyone is in the room']]);
    //  the cable to it from whoever uses it: on for a terminal, unless
    //  its builder says
    var cable0 = 'on' === t.cable || !t.cable ? t.cable || 'off' : Object.keys(Colours).filter(function (n) { return Colours[n] === t.cable; })[0] || t.cable;
    var cableSel = choice('Cable while used', cable0, [['off', 'none'], ['on', 'a soft glow']].concat(Object.keys(Colours).map(function (n) { return [n, n]; })).concat(t.cable && cable0 === t.cable && 'on' !== cable0 ? [[cable0, cable0]] : []));
    cableSel.title = 'A cable drawn to it from whoever uses it, for everyone there to see';
    //  the place it takes whoever uses it to (the hub's own places; the hub
    //  says no where one doesn't build there too), and how that looks
    var takes0 = t.takes ? t.takes.place.replace(/^zone:/, '') : '', by0 = (t.takes && t.takes.by) || 'swirl', leads = [['', 'nowhere']];
    state.entities.forEach(function (z) { if ('zone' === z.type && z.id !== t.zone && z.id.indexOf('.') < 0) { leads.push([z.id.replace(/^zone:/, ''), nameOf(z)]); } });
    if (takes0 && !leads.some(function (p) { return p[0] === takes0; })) { leads.push([takes0, t.takes.title]); }
    var takesSel = choice('Takes people to', takes0, leads);
    takesSel.title = 'Whoever uses it goes there: a crystal ball, a hatch. They come out by whatever there leads back here';
    var takenSel = choice('Seen by them as', by0, [['swirl', 'a swirl'], ['fade', 'a fade to dark']]);
    //  whether it stops walking: its whole box, or parts of it as given
    //  (kept as they are while this stays on)
    var solidSel = choice('Solid', t.solid ? 'on' : 'off', [['off', 'people walk through it'], ['on', 'people can\'t walk through it']]);
    //  a game on its top (H49): a board's chessboard, drawn at the
    //  thing's size (on a table, real; on a floor pad, giant) and played
    //  by those standing by it
    var games = objectsOf(null).filter(isGrid).map(function (o) {
        var board = state.entities.get(o.owner);
        return [o.id, o.title + (board ? ' (' + nameOf(board) + ')' : '')];
    });
    if (t.game && !games.some(function (g) { return g[0] === t.game; })) { games.push([t.game, 'a game not shown here now']); }
    var gameSel = games.length || t.game ? choice('Holds a game', t.game || '', [['', 'none']].concat(games)) : null;
    //  a globe (H50): drawn as the Earth, turning with the real time
    //  and lit by the real sun, in the thing's size
    var globeSel = choice('A globe', t.globe || '', [['', 'none'], ['earth', 'the Earth, as it is now']]);
    //  how its satellites' heights are drawn when nobody has switched
    //  them (anyone may, by using it, for everyone there)
    var heightsSel = choice('Satellite heights', t.heights || 'true', [['true', 'true to scale'], ['raised', 'raised, so low orbits show']]);
    //  which of the hub's satellite groups it shows (H50 step 3): all
    //  when none are ticked off
    var satGroups = [['stations', 'stations'], ['gps-ops', 'GPS'], ['weather', 'weather'], ['geo', 'geostationary'], ['starlink', 'Starlink']];
    var satShown = Array.isArray(t.satellites) ? t.satellites : null;
    var satBox = html('div', undefined, 'row');
    satBox.appendChild(document.createTextNode('Satellites '));
    var satTicks = satGroups.map(function (g) {
        var l = html('label', '');
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.value = g[0];
        box.checked = !satShown || satShown.indexOf(g[0]) >= 0;
        l.appendChild(box);
        l.appendChild(document.createTextNode(' ' + g[1] + ' '));
        satBox.appendChild(l);
        return box;
    });
    satBox.title = 'Which satellites this globe shows, of those the hub follows';
    var inputSel = choice('Data input', t.node || '', [['', 'not connected'], ['hub', 'the hub (its orbit feed)']]);
    inputSel.title = 'Where its satellites come from: connect it to a source that offers them (for now the hub)';
    //  The arcade's parts (build_arcade_parts.md, step 2). A terminal: its
    //  game, the server that comes from, the wall it shows on, and how it's
    //  saved. A server: which. A screen: what's cast to it
    var near = [];
    state.entities.forEach(function (o) { if ('built' === o.type && o.zone === t.zone && o.id !== t.id) { near.push(o); } });
    var things = function (has) { return near.filter(has).map(function (o) { return [o.id.replace(/^built:/, ''), o.title]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; }); };
    var gone = function (list, now) { return now && !list.some(function (x) { return x[0] === now; }) ? list.concat([[now, 'one not here now']]) : list; };
    var bare = function (x) { return String(x || '').replace(/^built:/, ''); };
    var ar = t.arcade || {}, hasGames = !!(building.games || []).length;
    var arGame = null, arServer = null, arCasts = null, arSaves = null, arSlot = null, arServes = null, arFrom = null;
    var server0 = bare(ar.server), casts0 = bare(ar.casts), serves0 = (t.serves && t.serves.server) || '';
    if (t.arcade || t.serves || (hasGames && 'decoration' === t.kind)) {
        arGame = choice('Game played at it', ar.game || '', gone([['', 'none: not a terminal']].concat((building.games || []).map(function (g) { return [g.name, g.title]; })), ar.game));
        arServer = choice('Its server', server0, gone([['', 'the hub’s own']].concat(things(function (o) { return !!o.serves; })), server0));
        arServer.title = 'Where its games and saves come from';
        arCasts = choice('Shown on', casts0, gone([['', 'no screen']].concat(things(function (o) { return 'cast' === o.screen && !o.arcade; })), casts0));
        arSaves = choice('Saved games are', ar.saves || '', [['', 'as usual: the room’s where it has a screen, else each player’s'], ['room', 'the room’s: whoever plays goes on from the last'], ['own', 'each player’s own']]);
        arSlot = field('Saved under (a name; terminals here with the same one share a story)', ar.slot, 40, false);
        arServes = choice('A game server', serves0, gone([['', 'no']].concat((building.servers || []).map(function (s) { return [s, 'hub' === s ? 'yes, of the hub’s games' : 'yes, of ' + s]; })), serves0));
    }
    var feeds0 = near.filter(function (o) { return o.arcade && bare(o.arcade.casts) === id; }).map(function (o) { return bare(o.id); });
    //  (a terminal's own screen shows its own game)
    if ('cast' === t.screen && !t.arcade) {
        arFrom = choice('Shows what comes from', feeds0[0] || '', [['', 'nothing yet']].concat(things(function (o) { return !!o.arcade; })));
        arFrom.title = feeds0.length > 1 ? feeds0.length + ' terminals show here: whichever is being played' : 'The terminal whose game it shows';
    }
    //  a seat as a player's place at a game, and its side (2026-12-21):
    //  sitting in it before the game starts takes that side's seat
    var plays0 = t.plays || null;
    var playsGames = games.slice();
    if (plays0 && !playsGames.some(function (g) { return g[0] === plays0.game; })) { playsGames.push([plays0.game, 'a game not shown here now']); }
    var playsSel = (t.seats || []).length && (playsGames.length || plays0) ? choice('A player\u2019s seat at', plays0 ? plays0.game : '', [['', 'no game']].concat(playsGames)) : null;
    var playsSide = playsSel ? choice('As', plays0 ? plays0.side : 'white', [['white', 'white'], ['black', 'black']]) : null;
    var shapeSel = choice('Shape', t.shape || '', [['', 'its kind’s'], ['ball', 'ball'], ['box', 'box'], ['cylinder', 'cylinder'], ['rod', 'rod (lying)'], ['cone', 'cone'], ['dart', 'dart']]);
    //  its own colour, and what play may change of it (10d)
    var colour0 = '';
    Object.keys(Colours).forEach(function (n) { if (Colours[n] === t.colour) { colour0 = n; } });
    var ownColour = choice('Colour', colour0 || (t.colour ? 'custom' : ''), [['', 'its own (none set)']].concat(Object.keys(Colours).map(function (n) { return [n, n]; })).concat(t.colour && !colour0 ? [['custom', t.colour]] : []));
    var ch0 = t.changes || {};
    var paintBy = choice('Painted in play by', ch0.colour || 'none', [['none', 'no one'], ['own', 'this place’s builders'], ['any', 'anyone']]);
    var sizeBy = choice('Resized in play by', ch0.size || 'none', [['none', 'no one'], ['own', 'this place’s builders'], ['any', 'anyone']]);
    var carry0 = t.carry || { by: 'none', leaves: 'home' };
    var leaves0 = Array.isArray(carry0.leaves) ? 'list' : carry0.leaves;
    var carryBy = choice('Picked up by', carry0.by, [['none', 'no one'], ['own', 'this place’s builders'], ['any', 'anyone']]);
    var carryTo = choice('Taken', leaves0, [['home', 'only about its own place'], ['hub', 'anywhere in the hub’s places'], ['any', 'anywhere that takes it']].concat('list' === leaves0 ? [['list', 'to the places typed (/carry)']] : []));
    var seats = t.seats || [], holds = t.holds || [];
    var counts = html('p', (seats.length ? seats.length + (1 === seats.length ? ' seat' : ' seats') : 'No seats') + ', ' + (holds.length ? holds.length + (1 === holds.length ? ' hand hold' : ' hand holds') : 'no hand holds') + (seats.length + holds.length ? ' (drag them in 3D)' : '') + '.', 'dim');
    //  In sections, each opening and closing (as left, while it's
    //  redrawn), and a footer kept in sight: Save, Close, and Remove
    //  apart from them
    var section = function (name, parts) {
        var d = html('details', undefined, 'bsec');
        d.setAttribute('data-section', name);
        d.appendChild(html('summary', name));
        d.open = name in opens ? !!opens[name] : 'Avatar' === name;
        d.addEventListener('toggle', function () { opens[name] = d.open; });
        parts.forEach(function (x) { if (x) { d.appendChild(x); } });
        panel.appendChild(d);
        return d;
    };
    var labelOf = function (f) { return f && f.parentNode; };
    var lineOf = function (fs) { return fs && fs[0] && fs[0].parentNode.parentNode; };
    var row = html('div', undefined, 'foot');
    var button = function (label, tip, fn, into, kind) {
        var b = html('button', label, kind || 'small');
        b.type = 'button';
        b.title = tip;
        b.addEventListener('click', fn);
        (into || row).appendChild(b);
        return b;
    };
    if (t.at) {
        button('Jump to it', 'Walk to it' + (threeD ? ', and look at it from near' : ''), function () { jumpTo(t.id); }, goRow);
        button('Bring it to me', 'Put it on the floor in front of you (Undo puts it back)', function () { bringHere(t.id); }, goRow);
    }
    //  back as they were: its place when this was opened; upright, facing
    //  north; its own size
    var was = stoodAt[t.id], resetRow = html('div', undefined, 'row');
    var reset = function (label, tip, off, fn) {
        var b = button(label, off || tip, function () { if (!off) { fn(); } }, resetRow);
        if (off) { b.setAttribute('aria-disabled', 'true'); }
    };
    resetRow.appendChild(html('span', 'Reset: ', 'dim'));
    if (t.at && was) {
        reset('Place', 'Back where it was when you opened this panel', Math.abs(was.x - t.at.x) + Math.abs(was.y - (t.at.y || 0)) + Math.abs(was.z - t.at.z) < 0.005 ? 'It’s where it was when you opened this panel' : '', function () { putAt(t.id, was); });
    }
    if ('light' !== t.kind) { reset('Turn', 'Upright, facing north', !t.facing && !tilt0.forward && !tilt0.side ? 'It’s upright, facing north' : '', function () { edit({ op: 'move', thing: id, facing: 0, tilt: { forward: 0, side: 0 } }); }); }
    if (!t.figure) { reset('Size', 'Its own size: its model’s as made, its kit’s or its kind’s', '', function () { edit({ op: 'facts', thing: id, ownSize: true }); }); }
    treeSection(section(TreeName, []), t);
    var placeRow = html('div', undefined, 'row'), seatRow = html('div', undefined, 'row'), kitRow = html('div', undefined, 'row');
    section('Name and words', [labelOf(title), labelOf(about), labelOf(text)]);
    if (t.figure) {
        //  drawn as its look has it: only its owner says how it's posed, and
        //  who may copy it
        [lookSel, shapeSel, ownColour, gameSel, globeSel, heightsSel, wakesSel, paintBy, sizeBy].map(labelOf).concat([satBox, lineOf(sizes)]).forEach(function (x) { if (x && x.parentNode === panel) { panel.removeChild(x); } });
        var owner = state.entities.get(t.figure.of), mine = t.figure.of === you, parts = [];
        if (mine) {
            var poseSel = choice('Pose', t.figure.pose, PoseList.map(function (p) { return [p[0], 'floppy' === p[0] ? 'floppy (it hangs limp)' : p[2].toLowerCase()]; }));
            var copySel = choice('Copied by', t.figure.copies || 'own', [['own', 'only you'], ['any', 'anyone who builds here']]);
            //  (at once, so it's seen as it's chosen; focus let go so the panel shows it)
            atOnce(poseSel);
            atOnce(copySel);
            poseSel.addEventListener('change', function () { poseSel.blur(); poseAs(t.id, poseSel.value); });
            copySel.addEventListener('change', function () { copySel.blur(); edit({ op: 'facts', thing: id, copies: copySel.value }); });
            var fits = atOnce(html('div', undefined, 'fits'));
            fitRows(t, fits);
            var wears = html('div', undefined, 'row');
            wearItems(t).forEach(function (x) {
                var b = html('button', x.words);
                b.type = 'button';
                b.title = x.label;
                b.addEventListener('click', function () { b.blur(); x.does(); });
                wears.appendChild(b);
            });
            parts = [wears, labelOf(poseSel), fits, labelOf(copySel)];
        }
        parts.push(html('p', mine ? 'Your avatar as you wore it when you put it here: changing what you wear leaves it alone, and it changes what you wear only by Wear this. It goes if you lose that look.' : 'It’s ' + (owner && owner.label ? owner.label + '’s' : 'someone else’s') + ' avatar: only they say how it’s posed and drawn' + (t.figure.copies ? '. They let anyone who builds here copy it.' : ', and who may copy it.'), 'dim'));
        var stance = section('Avatar', []);
        parts.forEach(function (x) { stance.appendChild(x); });
        section('Solid, and what it does', [labelOf(solidSel), labelOf(cableSel), labelOf(takesSel), labelOf(takenSel)]);
    } else { section('Look', [labelOf(lookSel), labelOf(shapeSel), labelOf(ownColour), 'partition' === t.kind ? null : labelOf(solidSel), labelOf(wakesSel), labelOf(cableSel), labelOf(takesSel), labelOf(takenSel), labelOf(gameSel), labelOf(globeSel), labelOf(heightsSel), satBox]); }
    //  its model's parts, asked for once they're looked at
    if (hasParts(t)) {
        var partsBox = atOnce(html('div', undefined, 'partbox')), partsPart = section(PartsName, [partsBox]);
        var fillParts = function () { if (partsPart.open && !partsBox.firstChild) { partRows(t, partsBox); } };
        partsPart.addEventListener('toggle', function () {
            fillParts();
            if (!partsPart.open && partOn && partOn.thing === t.id) { partOn = null; }
        });
        fillParts();
        //  its file, taken away and brought back (map_model.js)
        var fileBox = atOnce(html('div', undefined, 'filebox')), filePart = section(ModelName, [fileBox]);
        var fillFile = function () { if (filePart.open && !fileBox.firstChild) { modelRows(t, fileBox); } };
        filePart.addEventListener('toggle', fillFile);
        fillFile();
    }
    //  a globe's data input (H50): where its satellites come from, not
    //  connected till someone connects it (the hub alone offers them
    //  for now)
    if (t.globe) { section('Wiring', [labelOf(inputSel)]); } else { panel.removeChild(labelOf(inputSel)); }
    if (arGame) { section('Games', [labelOf(arGame), labelOf(arServer), labelOf(arCasts), labelOf(arSaves), labelOf(arSlot), labelOf(arServes)]); }
    if (arFrom) { section('Screen', [labelOf(arFrom)]); }
    section('Size and place', [hl, t.figure ? null : lineOf(sizes), lineOf(leans), lineOf(fronts), placeRow, resetRow]);
    //  a partition's doorways and windows (web/partition.js): each its
    //  place along it (metres from its middle, + to its right), width,
    //  height and sill; added and taken away at once, changed on Save
    var openRows = [];
    if ('partition' === t.kind) {
        var opens0 = t.openings || [], obox = html('div', undefined, 'reacts'), oadd = html('div', undefined, 'row');
        obox.appendChild(html('p', opens0.length ? 'Along it from its middle, + towards its right (east when it faces north). A doorway is on the floor and 1.8 m tall or more; anything else is a window.' : 'No doorways or windows yet.', 'dim'));
        var opensWith = function (list) { edit({ op: 'facts', thing: id, openings: list }); };
        opens0.forEach(function (o, n) {
            var door = (o.sill || 0) <= 0.3 && (o.sill || 0) + o.height >= 1.8;
            var fs = numbers((door ? 'Doorway ' : 'Window ') + (n + 1) + ':', [['at', o.at, 0.1], ['wide', o.width, 0.1], ['high', o.height, 0.1], ['sill', o.sill || 0, 0.1]]);
            openRows.push(fs);
            var line = lineOf(fs);
            button('Take away', 'Take this one away', function () { opensWith(opens0.filter(function (_, k) { return k !== n; })); }, line);
            obox.appendChild(line);
        });
        button('Add a doorway', 'A doorway in its middle, 1 m wide and 2.1 m high: then set where and how big', function () { opensWith(opens0.concat([{ at: 0, width: 1, height: 2.1, sill: 0 }])); }, oadd);
        button('Add a window', 'A window in its middle, 1.2 m square, its sill 0.9 m up', function () { opensWith(opens0.concat([{ at: 0, width: 1.2, height: 1.2, sill: 0.9 }])); }, oadd);
        section('Openings', [obox, oadd]);
    }
    section('Physics and flight', [lineOf(phys), lineOf(fly)]);
    section('Seats and hand holds', [lineOf(seatTurns), counts, seatRow, labelOf(playsSel), labelOf(playsSide)]);
    section('Reactions', [rbox]);
    section('Who may change it', [t.figure ? null : labelOf(paintBy), t.figure ? null : labelOf(sizeBy), labelOf(carryBy), labelOf(carryTo)]);
    if (!t.figure) { section('Kit', [kitRow]); }
    section(InspectName, [everythingOf(t)]);
    button('Save', 'Save what you changed in every section', function () {
        var f = { op: 'set', thing: id };
        if (title.value.trim() && title.value !== t.title) { f.title = title.value.trim(); }
        if (about.value !== (t.description || '')) { f.description = about.value; }
        if (text && text.value !== (t.text || '')) { f.text = text.value; }
        if (f.title || undefined !== f.description || undefined !== f.text) { edit(f); }
        var y = parseFloat(height.value);
        if (isFinite(y) && Math.abs(y - ((t.at && t.at.y) || 0)) > 0.001) {
            edit({ op: 'move', thing: id, at: { x: t.at.x, y: Math.max(0, y), z: t.at.z } });
        }
        var sz = sizes.map(function (i) { return parseFloat(i.value); });
        if (sz.every(function (v) { return isFinite(v) && v > 0; }) && (sz[0] !== box0.x || sz[1] !== box0.y || sz[2] !== box0.z)) {
            edit({ op: 'facts', thing: id, size: { x: sz[0], y: sz[1], z: sz[2] } });
        }
        var fr = parseFloat(fronts[0].value);
        if (isFinite(fr) && fr !== (t.front || 0)) { edit({ op: 'facts', thing: id, front: fr }); }
        var tl = leans.map(function (i) { return parseFloat(i.value) || 0; });
        if (tl[0] !== tilt0.forward || tl[1] !== tilt0.side) { edit({ op: 'move', thing: id, tilt: { forward: tl[0], side: tl[1] } }); }
        var pf = { op: 'facts', thing: id }, pk = ['weight', 'bounce', 'drag'], pchanged = false;
        phys.forEach(function (input, i) {
            var v = parseFloat(input.value);
            if (isFinite(v) && v !== phys0[i]) { pf[pk[i]] = v; pchanged = true; }
        });
        if (pchanged) { edit(pf); }
        var fl = fly.map(function (i) { return parseFloat(i.value) || 0; });
        if (fl[0] !== (t.lift || 0) || fl[1] !== (t.drift || 0)) { edit({ op: 'facts', thing: id, lift: fl[0], drift: fl[1] }); }
        if (seatTurns) {
            var tn = seatTurns.map(function (i) { return Math.max(0, Math.min(180, Math.round(parseFloat(i.value) || 0))); });
            var allSame = (t.seats || []).every(function (a) { var w = a.turning || [-45, 45]; return w[0] === -tn[0] && w[1] === tn[1]; });
            if (!allSame) { edit({ op: 'facts', thing: id, seats: (t.seats || []).map(function (a) { var b = {}; Object.keys(a).forEach(function (k) { b[k] = a[k]; }); b.turning = [tn[0] ? -tn[0] : 0, tn[1]]; return b; }) }); }
        }
        if ('partition' !== t.kind && solidSel.value !== (t.solid ? 'on' : 'off')) { edit({ op: 'facts', thing: id, solid: 'on' === solidSel.value }); }
        if (cableSel.value !== cable0) { edit({ op: 'facts', thing: id, cable: cableSel.value }); }
        if (takesSel.value !== takes0 || takenSel.value !== by0) { edit({ op: 'facts', thing: id, takes: takesSel.value || 'none', taken: takenSel.value }); }
        if (wakesSel.value !== (t.wakes || 'near')) { edit({ op: 'facts', thing: id, wakes: wakesSel.value }); }
        //  a partition's openings as their rows now say
        if (openRows.length) {
            var opensNow = openRows.map(function (fs) { return { at: +fs[0].value || 0, width: +fs[1].value || 1, height: +fs[2].value || 2.1, sill: +fs[3].value || 0 }; });
            if (JSON.stringify(opensNow) !== JSON.stringify((t.openings || []).map(function (o) { return { at: o.at, width: o.width, height: o.height, sill: o.sill || 0 }; }))) { edit({ op: 'facts', thing: id, openings: opensNow }); }
        }
        if (gameSel && gameSel.value !== (t.game || '')) { edit({ op: 'facts', thing: id, game: gameSel.value || 'none' }); }
        if (globeSel.value !== (t.globe || '')) { edit({ op: 'facts', thing: id, globe: globeSel.value || 'none' }); }
        if (heightsSel.value !== (t.heights || 'true')) { edit({ op: 'facts', thing: id, heights: heightsSel.value }); }
        if (t.globe && inputSel.value !== (t.node || '')) { edit({ op: 'facts', thing: id, node: inputSel.value || 'none' }); }
        var satNow = satTicks.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
        var satWas = satGroups.map(function (g) { return g[0]; }).filter(function (g) { return !satShown || satShown.indexOf(g) >= 0; });
        if (satNow.join(' ') !== satWas.join(' ')) {
            var satWords = { 'gps-ops': 'gps' };
            edit({ op: 'facts', thing: id, satellites: satNow.length === satGroups.length ? 'all' : satNow.length ? satNow.map(function (g) { return satWords[g] || g; }).join(' ') : 'none' });
        }
        if (arGame) {
            var af = { op: 'facts', thing: id }, achanged = false;
            [['arcade', arGame.value, ar.game || ''], ['server', arServer.value, server0], ['casts', arCasts.value, casts0], ['saves', arSaves.value, ar.saves || ''], ['slot', arSlot.value.trim(), ar.slot || ''], ['serves', arServes.value, serves0]].forEach(function (x) {
                if (x[1] !== x[2]) { af[x[0]] = x[1] || 'none'; achanged = true; }
            });
            if (achanged) { edit(af); }
        }
        if (arFrom && arFrom.value !== (feeds0[0] || '')) {
            if (feeds0[0]) { edit({ op: 'facts', thing: feeds0[0], casts: 'none' }); }
            if (arFrom.value) { edit({ op: 'facts', thing: arFrom.value, casts: id }); }
        }
        if (playsSel && (playsSel.value !== (plays0 ? plays0.game : '') || (playsSel.value && playsSide.value !== (plays0 ? plays0.side : '')))) {
            edit(playsSel.value ? { op: 'facts', thing: id, plays: playsSel.value, playsAs: playsSide.value } : { op: 'facts', thing: id, plays: 'none' });
        }
        if ('custom' !== ownColour.value && ownColour.value !== colour0) { edit({ op: 'facts', thing: id, colour: ownColour.value }); }
        //  its look or shape (looks step c)
        var vn = parseInt(variantSel.value, 10);
        if (lookSel.value !== look0 || (lookSel.value && t.look && vn !== t.look.n)) {
            edit(lookSel.value ? { op: 'facts', thing: id, look: lookSel.value, variant: vn } : { op: 'facts', thing: id, look: 'none' });
        } else if (shapeSel.value !== (t.shape || '')) {
            edit({ op: 'facts', thing: id, shape: shapeSel.value || 'none' });
        }
        if (paintBy.value !== (ch0.colour || 'none') || sizeBy.value !== (ch0.size || 'none')) {
            edit({ op: 'facts', thing: id, changes: { colour: paintBy.value, size: sizeBy.value } });
        }
        if (carryBy.value !== carry0.by || carryTo.value !== leaves0) {
            edit({ op: 'facts', thing: id, carry: { by: carryBy.value, leaves: 'list' === carryTo.value ? carry0.leaves : carryTo.value } });
        }
    }, row, 'primary small');
    //  seats and hand holds (5b): added in the middle of its box, then
    //  dragged into place in 3D
    if ('seat' === t.kind && seats.length < MaxAnchors) {
        button('Add a seat', 'A place to sit on it, then drag it in 3D', function () {
            edit({ op: 'facts', thing: id, seats: seats.concat([{ at: { x: 0, y: Math.min(0.45, box0.y), z: 0 }, facing: 0 }]) });
        }, seatRow);
    }
    if (holds.length < MaxAnchors) {
        button('Add a hand hold', 'Where a hand holds it, then drag it in 3D', function () {
            edit({ op: 'facts', thing: id, holds: holds.concat([{ at: { x: 0, y: Math.round(box0.y * 60) / 100, z: Math.round(box0.z * 50) / 100 } }]) });
        }, seatRow);
    }
    if (seats.length) { button('No seats', 'Take its seats away', function () { edit({ op: 'facts', thing: id, seats: [] }); }, seatRow); }
    if (holds.length) { button('No hand holds', 'Take its hand holds away', function () { edit({ op: 'facts', thing: id, holds: [] }); }, seatRow); }
    if ('light' !== t.kind) {
        button('⟲ Turn', 'Turn it 15° to the left', function () { turnThing(t.id, -15); }, placeRow);
        button('Turn ⟳', 'Turn it 15° to the right', function () { turnThing(t.id, 15); }, placeRow);
    }
    //  kits (5c): this one saved to make more like it, or its kit made
    //  like it
    if (t.kit) {
        button('Update the kit', 'Make the kit "' + t.kit + '" like this one: everything made from it follows, but for what each changed itself', function () {
            edit({ op: 'kit', name: t.kit, thing: id });
        }, kitRow);
    } else {
        button('Make a kit of this', 'Save it as a kit, to make more like it (from the bar, or /make NAME)', function () {
            ask('Name the kit:', [{ value: String(t.title || '').toLowerCase(), placeholder: 'as people will make it: armchair', max: 40 }], function (v) {
                if (v[0]) { edit({ op: 'kit', name: v[0], thing: id }); }
            });
        }, kitRow);
    }
    if (!t.figure || t.figure.of === you || t.figure.copies) { button('Copy', 'Another like it, beside it (Ctrl and D)', function () { copyThing(t.id); }); }
    button('Close', 'Deselect it', close);
    button(goAlong([t.id]) ? 'Remove…' : 'Remove', 'Take it away (Undo brings it back)' + (goAlong([t.id]) ? ': others are under it, so it asks first' : ''), function (e) { removeAsked([t.id], e.currentTarget); }, row, 'danger small');
    panel.appendChild(row);
}
