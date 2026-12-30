//  The panels standing in the 3D view in build mode (build_inspect.md, step
//  5.3): Inspect opens a thing's panel beside it, where it stays while one looks
//  round. One at a time, but for those pinned. Where each stands, and its being
//  carried, is the view's (web/space_panel.js); the fields are the panel's own
//  (thingPanel). On the flat map, on a phone and in a narrow view the panel
//  is where it always was.
var stood = [], MostStood = 6;
function stoodOf(id) { return stood.filter(function (p) { return p.id === id; })[0] || null; }
//  what a panel shows, to know when it's old: its thing, and the terminals
//  that show on it
function stoodKey(t) {
    var feeds = [];
    state.entities.forEach(function (o) { if ('built' === o.type && o.arcade && o.arcade.casts && o.arcade.casts.replace(/^built:/, '') === t.id.replace(/^built:/, '')) { feeds.push(o.id); } });
    return JSON.stringify([t, feeds, partOn && partOn.thing === t.id ? partOn.n : -1]);
}
//  |id|'s panel stood beside it; false where it can't be, for the panel below
function standPanel(id) {
    var t = state && state.entities.get(id);
    if (!t || 'built' !== t.type || !building.on || !threeD || !view3d || !view3d.stand || coarse) { return false; }
    var p = stoodOf(id);
    if (!p) {
        if (stood.filter(function (x) { return x.pinned; }).length >= MostStood) {
            setStatus(MostStood + ' panels are pinned here: close one to stand another.');
            return false;
        }
        p = newStood(t);
        if (!view3d.stand(p.el, id)) { return false; }
        stood.slice().forEach(function (x) { if (!x.pinned) { dropStood(x); } });
        stood.push(p);
        //  (placed again, where the one it takes over from was in its way)
        fillStood(p, t);
    } else if (!view3d.stand(p.el, id)) {
        return false;
    }
    p.el.focus({ preventScroll: true });
    return true;
}
function newStood(t) {
    var el = html('section', undefined, 'stands'), top = html('div', undefined, 'top');
    var p = { id: t.id, el: el, name: html('h3'), body: html('div', undefined, 'build-panel'), pinned: false, typed: false, opens: {}, key: '' };
    p.opens[InspectName] = true;
    el.tabIndex = -1;
    top.title = 'Hold and drag to carry it; the right button does anywhere on it, and the mouse wheel while held brings it nearer or farther';
    var pin = html('button', '📌', 'pin'), cross = html('button', '×', 'cross');
    pin.type = cross.type = 'button';
    pin.setAttribute('aria-pressed', 'false');
    pin.title = 'Keep it open while others are opened';
    pin.setAttribute('aria-label', 'Pin: keep it open while others are opened');
    pin.addEventListener('click', function () {
        p.pinned = !p.pinned;
        pin.setAttribute('aria-pressed', p.pinned ? 'true' : 'false');
        //  let go of while another thing is the one selected: closed
        if (!p.pinned && selected && selected !== p.id) { closeStood(p); }
    });
    cross.title = 'Close';
    cross.setAttribute('aria-label', 'Close');
    cross.addEventListener('click', function () { closeStood(p); });
    top.appendChild(p.name);
    top.appendChild(pin);
    top.appendChild(cross);
    el.appendChild(top);
    el.appendChild(p.body);
    //  what's typed is kept till it's saved, whatever changes meanwhile
    p.body.addEventListener('input', function () { p.typed = true; });
    p.body.addEventListener('click', function (e) { if (e.target.closest('button')) { p.typed = false; } }, true);
    el.addEventListener('focusout', function () { setTimeout(freshStood, 0); });
    el.addEventListener('keydown', function (e) {
        if ('Escape' === e.key && !p.pinned) { e.preventDefault(); e.stopPropagation(); closeStood(p); }
    });
    fillStood(p, t);
    return p;
}
function fillStood(p, t) {
    p.key = stoodKey(t);
    p.typed = false;
    p.name.textContent = t.title || t.kind;
    p.el.setAttribute('aria-label', 'All there is to see and change of ' + (t.title || t.kind));
    refill(p.body, p.el, function () {
        while (p.body.firstChild) { p.body.removeChild(p.body.firstChild); }
        thingPanel(p.body, t, p.opens, function () { closeStood(p); });
    });
}
//  |body| filled again by |fill|, as far down as it was, and the button
//  pressed, made anew, still the one the keyboard is on (else |el|)
function refill(body, el, fill) {
    var f = document.activeElement, at = body.scrollTop;
    var label = f && body.contains(f) && 'BUTTON' === f.tagName ? f.textContent : null;
    fill();
    body.scrollTop = at;
    if (null !== label) {
        var again = [].filter.call(body.querySelectorAll('button'), function (b) { return b.textContent === label; })[0];
        (again || el).focus({ preventScroll: true });
    }
}
//  whether one is in the middle of something in |body|: a field, not a button
function busyIn(body) {
    var f = document.activeElement;
    return !!f && f !== body && body.contains(f) && 'BUTTON' !== f.tagName && 'SUMMARY' !== f.tagName;
}
//  The panel below the view, for what's selected: a thing's only once the
//  thing has changed, and never over what's typed and not saved
var panelKey = '', panelTyped = false;
buildPanel.addEventListener('input', function () { panelTyped = true; });
buildPanel.addEventListener('click', function (e) { if (e.target.closest('button')) { panelTyped = false; } }, true);
function freshPanel() {
    if (!selected || busyIn(buildPanel)) { return; }
    var t = 0 === selected.indexOf('built:') && state.entities.get(selected);
    if (t && !buildPanel.hidden && picked().length < 2 && !picking && (panelTyped || t.id + stoodKey(t) === panelKey)) { return; }
    refill(buildPanel, buildPanel, fillPanel);
}
//  Those that are old filled again, unless one is typing there; those whose
//  thing or place is gone, closed
function freshStood() {
    freshSlate();
    freshTrees();
    if (!stood.length) { return; }
    var zone = state && shownZone();
    stood.slice().forEach(function (p) {
        var t = state && state.entities.get(p.id);
        if (!t || !building.on || !zone || t.zone !== zone.id) { dropStood(p); return; }
        if (p.typed || busyIn(p.body)) { return; }
        if (stoodKey(t) !== p.key) { fillStood(p, t); }
    });
}
function dropStood(p) {
    var i = stood.indexOf(p);
    if (i < 0) { return; }
    stood.splice(i, 1);
    forgetPlaces();
    if (view3d && view3d.unstand) { view3d.unstand(p.el); } else { p.el.remove(); }
}
//  another thing selected: the ones not pinned go
function dropLoose(id) { stood.slice().forEach(function (p) { if (!p.pinned && p.id !== id) { dropStood(p); } }); }
function closeStood(p) {
    dropStood(p);
    if (selected === p.id) { select(null); }
    focusView();
}
