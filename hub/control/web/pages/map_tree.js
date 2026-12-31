//  What's in a place as one tree (H56): the place, the things in it, and under
//  each the things that go with it (map_under.js) and the parts its model is made of, as Resonite's inspector has it. Shown
//  in a thing's panel (treeSection, pathRow), and in a headset by Inspect's
//  panel there (map_inspect.js). Whatever is chosen in it is chosen in the
//  place. Nothing of it is kept: it's read from what the hub already says.
//  Part of the map's script (map.js says how they go together).

//  ── Its parts ────────────────────────────────────────────────────────
//  why a model's parts couldn't be read, and who waits to hear, by partingKey
var partingWhy = {}, partingHeard = {};
//  whether |t| is drawn as a model whose parts may be chosen
function hasParts(t) { return !t.figure && !!t.model && !t.globe && 'partition' !== t.kind; }
//  What parts |t| has, or null: then |then| is called once the hub has said, or
//  couldn't (partingWhy). Asked again only if |again|
function partingOf(t, then, again) {
    var key = partingKey(t);
    if (partings[key] || !hasParts(t)) { return partings[key] || null; }
    if (partingHeard[key]) { partingHeard[key].push(then); return null; }
    if (partingWhy[key] && !again) { return null; }
    partingHeard[key] = [then];
    edit({ op: 'parting', thing: t.id.replace(/^built:/, '') }, function (r) {
        var all = partingHeard[key];
        delete partingHeard[key];
        delete partingWhy[key];
        if (r.ok && r.parting) { partings[key] = r.parting; } else { partingWhy[key] = r.said || 'Its parts couldn’t be read.'; }
        all.forEach(function (f) { f(); });
    }, true);
    return null;
}
//  |t|'s parts in order, each { p, depth, off, change, on }: |off|, taken off or on
//  one that is; |on|, how many there are straight on it
function partsTree(t, has) {
    var by = {}, changed = t.parts || {};
    return has.parts.map(function (p) {
        var up = undefined === p.under ? null : by[p.under], change = changed[p.n] || {};
        var x = by[p.n] = { p: p, depth: up ? up.depth + 1 : 0, off: !!change.gone || !!(up && up.off), change: change, on: 0 };
        if (up && !x.off) { up.on++; }
        return x;
    });
}
//  From the model down to the part |n|: each part it's on, itself last
function partWay(has, n) {
    var by = {}, way = [];
    has.parts.forEach(function (p) { by[p.n] = p; });
    for (var p = by[n]; p; p = by[p.under]) { way.unshift(p); }
    return way;
}

//  ── What's in the place ──────────────────────────────────────────────
function builtIn(zone) {
    var all = [];
    state.entities.forEach(function (t) { if ('built' === t.type && t.zone === zone.id) { all.push(t); } });
    return all;
}
//  (by their names)
function thingsHere(zone) {
    return builtIn(zone).sort(function (a, b) { return titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true, sensitivity: 'base' }); });
}
function titleOf(t) { return t.title || t.kind; }

//  ── On the page ──────────────────────────────────────────────────────
var TreeName = 'Tree', treeOpen = {}, treeDown, treeFind = '', treeBoxes = [], FindFrom = 12;
//  The thing |id| chosen, or its part |n|, from the panel |box| is in: the same
//  panel then shows that one, where it stands
function chooseInTree(id, n, box) {
    var t = state.entities.get(id), p = stood.filter(function (x) { return x.el.contains(box); })[0], other = stoodOf(id);
    if (!t || putUnderThis(id)) { return; }
    partOn = null === n ? null : { thing: id, n: n };
    delete partsDown[id];
    if (null !== n) { (p ? p.opens : buildOpen)[PartsName] = true; }
    if (p && p.id !== id) {
        if (other) { dropStood(other); }
        p.id = id;
        view3d.stand(p.el, id);
        fillStood(p, t);
    }
    if (selected !== id) { select(id, true); }
    freshPanel();
    freshStood();
}
//  Where |t| is, or the part chosen of it: each step of the way pressed to go
//  up to it; the place opens the tree
function pathRow(t, panel) {
    var row = html('div', undefined, 'path'), zone = state.entities.get(t.zone), has = partings[partingKey(t)];
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Where it is');
    var way = partOn && partOn.thing === t.id && has ? partWay(has, partOn.n) : [];
    var step = function (words, tip, does, last) {
        if (row.firstChild) { row.appendChild(html('span', '›', 'dim')); }
        var b = html('button', words, 'quiet');
        b.type = 'button';
        b.title = tip;
        if (last) { b.setAttribute('aria-current', 'true'); }
        b.addEventListener('click', does);
        row.appendChild(b);
    };
    step(zone ? nameOf(zone) : 'This place', 'Everything in this place', function () {
        var d = panel.querySelector('[data-section="' + TreeName + '"]');
        if (d) { d.open = true; d.scrollIntoView({ block: 'nearest' }); }
    }, false);
    overIt(t.id).forEach(function (x) { step(titleOf(x), 'What it’s under', function () { chooseInTree(x.id, null, row); }); });
    step(titleOf(t), way.length ? 'All of it' : 'This thing', function () { chooseInTree(t.id, null, row); }, !way.length);
    way.forEach(function (p, i) { step(p.name, i < way.length - 1 ? 'What that’s on' : 'This part', function () { chooseInTree(t.id, p.n, row); }, i === way.length - 1); });
    return row;
}
//  |d|, the panel's section for the tree, filled as it's opened
function treeSection(d, t) {
    var box = atOnce(html('div', undefined, 'treebox')), fill = function () { if (d.open && !box.firstChild) { fillTree(box, t.id); } };
    d.appendChild(box);
    var row = html('div', undefined, 'row');
    underItems([t.id]).forEach(function (x) {
        var b = html('button', x.words, 'small');
        b.type = 'button';
        b.title = x.label;
        b.addEventListener('click', x.does);
        row.appendChild(b);
    });
    d.appendChild(row);
    d.addEventListener('toggle', fill);
    treeBoxes = treeBoxes.filter(function (b) { return b.box.isConnected; }).concat([{ box: box, id: t.id, key: '' }]);
    fill();
}
//  Those whose place has changed since, drawn again
function freshTrees() {
    treeBoxes = treeBoxes.filter(function (b) { return b.box.isConnected; });
    treeBoxes.forEach(function (b) {
        if (treeDrag || !b.box.firstChild || document.activeElement === b.box.querySelector('input')) { return; }
        if (treeKey(b.id) !== b.key) { drawTree(b); }
    });
}
function treeKey(id) {
    var t = state.entities.get(id), zone = t && state.entities.get(t.zone);
    return zone ? JSON.stringify([partOn, thingsHere(zone).map(function (x) { return [x.id, titleOf(x), x.under, x.empty, treeOpen[x.id] ? [x.parts, partingKey(x), !!partings[partingKey(x)], partingWhy[partingKey(x)]] : 0]; })]) : '';
}
function fillTree(box, id) {
    var t = state.entities.get(id), zone = state.entities.get(t.zone), all = thingsHere(zone);
    var b = treeBoxes.filter(function (x) { return x.box === box; })[0];
    if (all.length >= FindFrom) {
        var find = document.createElement('input');
        find.type = 'search';
        find.placeholder = 'Find among ' + all.length + ' things';
        find.setAttribute('aria-label', find.placeholder);
        find.value = treeFind;
        find.addEventListener('input', function () { treeFind = find.value; drawTree(b); });
        box.appendChild(find);
    }
    drawTree(b);
}
//  Dragged: |ids|, one or all those selected, dropped on the thing they're to go
//  under, or on the strip over the tree, on their own
var treeDrag = null;
function treeDrop(el, does) {
    var over = function (e) { if (treeDrag) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('over'); } };
    el.addEventListener('dragenter', over);
    el.addEventListener('dragover', over);
    el.addEventListener('dragleave', function (e) { if (!el.contains(e.relatedTarget)) { el.classList.remove('over'); } });
    el.addEventListener('drop', function (e) {
        var ids = treeDrag;
        if (!ids) { return; }
        e.preventDefault();
        el.classList.remove('over');
        treeDragged(null);
        does(ids);
    });
}
function treeDragged(ids, box) {
    treeDrag = ids;
    if (ids) { box.classList.toggle('taking', areUnder(ids).length > 0); return; }
    treeBoxes.forEach(function (b) { b.box.classList.remove('taking'); });
    freshTrees();
}
function drawTree(b) {
    var box = b.box, was = box.querySelector('ul'), t = state.entities.get(b.id);
    if (!t) { return; }
    var f = document.activeElement, on = was && was.contains(f) ? f.getAttribute('data-row') : null;
    b.key = treeKey(b.id);
    var ul = html('ul', undefined, 'parts tree'), here = null, words = treeFind.trim().toLowerCase();
    ul.setAttribute('aria-label', 'What’s in this place');
    if (!was) {
        var alone = html('p', 'On its own: drop it here', 'alone');
        treeDrop(alone, function (ids) { underNow(areUnder(ids), null); });
        box.appendChild(alone);
    }
    //  one line of it: |open|, null where there's nothing under it
    var line = function (key, name, depth, open, chosen, toggle, choose) {
        var li = html('li');
        li.style.paddingLeft = Math.min(depth, 8) * 0.9 + 'rem';
        var more = html('button', null === open ? '' : open ? '▾' : '▸', 'quiet more');
        more.type = 'button';
        if (null === open) { more.disabled = true; more.setAttribute('aria-hidden', 'true'); } else {
            more.setAttribute('aria-expanded', String(open));
            more.setAttribute('aria-label', 'What’s under ' + name);
            more.setAttribute('data-row', key + ' more');
            more.addEventListener('click', function () { toggle(!open); drawTree(b); });
        }
        var it = html('button', name, 'small part');
        it.type = 'button';
        it.title = name;
        it.setAttribute('data-row', key);
        it.setAttribute('aria-pressed', String(chosen));
        it.addEventListener('click', choose);
        li.appendChild(more);
        li.appendChild(it);
        ul.appendChild(li);
        if (chosen) { here = li; }
        return li;
    };
    var partChosen = partOn && partOn.thing === t.id ? partOn.n : null;
    var all = thingsHere(state.entities.get(t.zone)), tree = underTree(all), over = overIt(t.id);
    //  a thing, then once it's opened (or the one chosen is under it) those
    //  under it, then its parts; while finding, those found, under nothing
    var thing = function (x, depth) {
        var kids = words ? [] : tree.kids[x.id] || [], mine = x === t, has = partings[partingKey(x)], made = hasParts(x) && !(has && !has.parts.length);
        var open = x.id in treeOpen ? treeOpen[x.id] : !words && over.indexOf(x) >= 0;
        var row = line(x.id, titleOf(x), depth, kids.length || made ? open : null, mine && null === partChosen, function (o) { treeOpen[x.id] = o; }, function () { chooseInTree(x.id, null, box); });
        if (x.empty) { row.classList.add('empty'); }
        row.draggable = true;
        row.addEventListener('dragstart', function (e) {
            var several = picked();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', titleOf(x));
            //  (once the drag has begun: moving what's dragged as it does ends it)
            setTimeout(function () { treeDragged(several.length > 1 && several.indexOf(x.id) >= 0 ? several : [x.id], box); }, 0);
        });
        row.addEventListener('dragend', function () { if (treeDrag) { treeDragged(null); } });
        treeDrop(row, function (ids) { if (ids.indexOf(x.id) < 0) { treeOpen[x.id] = true; underNow(ids, x.id); } });
        if (!open) { return; }
        kids.forEach(function (k) { thing(k, depth + 1); });
        if (made) { itsParts(x, depth, mine); }
    };
    var itsParts = function (x, depth, mine) {
        var has;
        has = partingOf(x, freshTrees);
        if (!has) {
            var said = html('li', partingWhy[partingKey(x)] || 'Reading its parts…', 'dim');
            said.style.paddingLeft = Math.min(depth, 8) * 0.9 + 1.8 + 'rem';
            ul.appendChild(said);
            return;
        }
        //  a part's own parts shown once it's opened, and those the one chosen is on
        var way = mine && null !== partChosen ? partWay(has, partChosen).slice(0, -1).map(function (p) { return p.n; }) : [], shown = {};
        partsTree(x, has).forEach(function (y) {
            var p = y.p, key = x.id + '#' + p.n, o = key in treeOpen ? treeOpen[key] : way.indexOf(p.n) >= 0;
            if (y.off || (undefined !== p.under && !shown[p.under])) { return; }
            shown[p.n] = o;
            var li = line(key, p.name, depth + y.depth + 1, y.on ? o : null, mine && p.n === partChosen, function (v) { treeOpen[key] = v; }, function () { chooseInTree(x.id, p.n, box); });
            li.className = 'of-model' + (y.change.hide ? ' hidden-part' : '');
        });
    };
    (words ? all.filter(function (x) { return x === t || titleOf(x).toLowerCase().indexOf(words) >= 0; }) : tree.tops).forEach(function (x) { thing(x, 0); });
    if (was) { box.replaceChild(ul, was); } else { box.appendChild(ul); }
    ul.addEventListener('scroll', function () { treeDown = ul.scrollTop; });
    ul.scrollTop = was ? was.scrollTop : treeDown || 0;
    //  the one chosen in sight
    if (here && (here.offsetTop - ul.offsetTop < ul.scrollTop || here.offsetTop + here.offsetHeight - ul.offsetTop > ul.scrollTop + ul.clientHeight)) {
        ul.scrollTop = here.offsetTop - ul.offsetTop - ul.clientHeight / 2;
    }
    if (on) { [].some.call(ul.querySelectorAll('[data-row]'), function (e) { if (e.getAttribute('data-row') !== on) { return false; } e.focus({ preventScroll: true }); return true; }); }
}
