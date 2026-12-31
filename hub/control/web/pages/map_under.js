//  Things under things (build_tree.md, step 2), on the page and in a headset:
//  one put under another, taken out, or several put together under an empty one;
//  how many go being said before they're taken away; and what was taken away
//  lately, brought back. What follows from it all is the hub's to work out
//  (src/building_under.ts). Part of the map's script (map.js says how they go
//  together).

//  ── What's under what ────────────────────────────────────────────────
//  |all| of a place's things: those under nothing here (tops), and those
//  straight under each (kids), in the order they come
function underTree(all) {
    var here = {}, out = { tops: [], kids: {} };
    all.forEach(function (t) { here[t.id] = true; });
    all.forEach(function (t) {
        if (t.under && here[t.under]) { (out.kids[t.under] = out.kids[t.under] || []).push(t); } else { out.tops.push(t); }
    });
    return out;
}
//  The things |id| is under, the topmost first
function overIt(id) {
    var way = [], t = state.entities.get(id), zone = t && t.zone;
    for (t = t && state.entities.get(t.under); t && t.zone === zone && way.indexOf(t) < 0; t = state.entities.get(t.under)) { way.unshift(t); }
    return way;
}
//  All those of |ids|, and what's under them
function withUnder(ids) {
    var first = state.entities.get(ids[0]), zone = first && state.entities.get(first.zone), kids = zone ? underTree(builtIn(zone)).kids : {}, out = [];
    var add = function (id) {
        if (out.indexOf(id) >= 0) { return; }
        out.push(id);
        (kids[id] || []).forEach(function (t) { add(t.id); });
    };
    ids.forEach(add);
    return out;
}
//  Whose hands |o| is in, by itself or with what it goes along with
function holderOf(o) { var top = o.rides && state.entities.get(o.rides.on); return o.heldBy || (top && top.heldBy) || null; }
//  Whether |o| may be picked up now, outside build mode: by itself (off what
//  one holds, too), or with what it's under
function mayPickUp(o) {
    var by = holderOf(o);
    return !!(o.carry || o.pickedWith) && !o.heldBy && (!by || (by === you && !!o.carry));
}
//  Where |t|, going along with something, is on the flat map, |on| saying where
//  that is; and which way it faces
function rideAt(t, on, faces) {
    var a = faces * Math.PI / 180, r = t.rides.at;
    return { x: on.x + r.x * Math.cos(a) + r.z * Math.sin(a), y: (on.y || 0) + r.y, z: on.z + r.x * Math.sin(a) - r.z * Math.cos(a) };
}
//  What goes along with what's being dragged or turned on the flat map, as it
//  goes: those dragged and all under them; and how |t| stands while what it's
//  under is turned (|going|: turningNow)
function draggedNow() { return dragging && 'thing' === dragging.kind && dragging.moved ? withUnder(isPicked(dragging.id) ? picked() : [dragging.id]) : []; }
function turningNow() {
    var top = turning && state.entities.get(turning.id);
    return top && top.at && turning.facing !== turning.from ? { at: top.at, by: turning.facing - turning.from, ids: withUnder([top.id]).slice(1) } : null;
}
function turnedAlong(t, going) {
    if (!going || !t.at || going.ids.indexOf(t.id) < 0) { return t; }
    var a = going.by * Math.PI / 180, x = t.at.x - going.at.x, z = t.at.z - going.at.z;
    return Object.assign({}, t, {
        at: { x: going.at.x + x * Math.cos(a) - z * Math.sin(a), y: t.at.y || 0, z: going.at.z + x * Math.sin(a) + z * Math.cos(a) },
        facing: (t.facing || 0) + ('light' === t.kind ? 0 : going.by)
    });
}
function plainIds(ids) { return ids.map(function (id) { return id.replace(/^built:/, ''); }); }
function namesOf(ids) { return 1 === ids.length ? '“' + titleOf(state.entities.get(ids[0]) || { kind: 'it' }) + '”' : ids.length + ' things'; }

//  An empty one, in words: how many it holds together
function groupWords(t) { var n = goAlong([t.id]); return 'a group of ' + n + (1 === n ? ' thing' : ' things') + ', seen only while building'; }

//  ── Put under, taken out, put together ───────────────────────────────
//  what waits to be put under the next thing pointed at, while |armed| is 'under'
var putting = [];
function putUnder(ids) {
    putting = ids;
    armed = 'under';
    lastSaid = null;
    showBuild();
    setStatus(pointing('Click', 'Point at') + ' what ' + namesOf(ids) + ' should go under' + pointing(', in the view or in the tree.', ', and press the trigger.'));
    focusView();
}
//  |id| pointed at while something waits: whether that settled it
function putUnderThis(id) {
    if ('under' !== armed || !id || 0 !== id.indexOf('built:')) { return false; }
    armed = null;
    showBuild();
    underNow(putting, id);
    return true;
}
//  |ids| under |top|, or, null, on their own
function underNow(ids, top) { edit(Object.assign({ op: 'under', things: plainIds(ids) }, top ? { to: plainIds([top])[0] } : { out: true }), saidOf); }
//  What the hub answered, in place of what was asked of one before it: on the
//  page the bar says it; in a headset, before one's eyes
function saidOf(r) { setStatus(headset ? String(r.said || '') : ''); }
function areUnder(ids) { return ids.filter(function (id) { var t = state.entities.get(id); return t && t.under; }); }
//  All those selected, under an empty one made for them, then the one selected
function togetherNow() {
    groupEdit({ act: 'join' }, function (r) { saidOf(r); if (r.ok && r.ids) { select('built:' + r.ids[0], true); } });
}
//  Their choices on the build wheel
function underItems(ids) {
    var out = areUnder(ids);
    return [{ icon: '⤵', label: 'Then ' + pointing('click', 'point at') + ' the thing ' + (ids.length > 1 ? 'they go' : 'it goes') + ' under, to move, turn and grow with it', words: 'Put under…', kind: 'moves', does: function () { putUnder(ids); } }]
        .concat(out.length ? [{ icon: '⤴', label: 'On ' + (out.length > 1 ? 'their' : 'its') + ' own again, where ' + (out.length > 1 ? 'they stand' : 'it stands'), words: 'Take out', kind: 'moves', does: function () { underNow(out, null); } }] : [])
        .concat(ids.length > 1 ? [{ icon: '⛶', label: 'Put them together: they then move, turn and grow as one', words: 'Group', kind: 'makes', does: togetherNow }] : []);
}

//  ── Taken away ───────────────────────────────────────────────────────
//  how many go with |ids| that weren't asked for
function goAlong(ids) { return withUnder(ids).length - ids.length; }
function removeNow(ids, keep) {
    var done = function (r) { saidOf(r); if (r.ok) { freshRemoved(); } };
    if (ids.length > 1) { groupEdit({ act: 'remove' }, function (r) { if (r.ok) { select(null); } done(r); }); return; }
    edit(Object.assign({ op: 'remove', thing: plainIds(ids)[0] }, keep ? { keep: true } : {}), done);
    select(null);
}
//  |ids| taken away: at once, or, with others under them, once it's said how
//  many go
function removeThese(ids, from, at) {
    var along = goAlong(ids), n = ids.length + along, t = state.entities.get(ids[0]);
    if (!along) { removeNow(ids); return; }
    var others = 1 === along ? 'the thing under ' : 'the ' + along + ' things under ';
    showItems('Remove ' + n + ' things?', [
        { icon: '✕', label: (1 === ids.length ? titleOf(t) : 'These') + ' and ' + others + (1 === ids.length ? 'it' : 'them') + ' (Undo or Removed brings them back)', words: 'Remove all ' + n, kind: 'danger', does: function () { removeNow(ids); } },
        { icon: '↩', label: 'Take nothing away', words: 'Cancel', does: focusView },
    ].concat(1 === ids.length ? [{ icon: '⤴', label: 'Take only ' + titleOf(t) + ' away: what’s under it stays where it stands', words: t.empty ? 'Ungroup' : 'Remove only it', does: function () { removeNow(ids, true); } }] : []), from, at);
}
//  ... by |button|, on a panel (once its click is over, which would close the wheel)
function removeAsked(ids, button) { setTimeout(function () { removeThese(ids, button); }, 0); }
function removeItem(ids, from, at) {
    var along = goAlong(ids);
    return { icon: '✕', label: (ids.length > 1 ? 'Take them all away' : 'Take it away') + (along ? ', or not all of them: it asks first' : ' (Undo brings ' + (ids.length > 1 ? 'them' : 'it') + ' back)'), words: along ? 'Remove…' : 'Remove', kind: 'danger', stays: !!along, does: function () { removeThese(ids, from, at); } };
}

//  ── What was taken away lately ───────────────────────────────────────
var removedBox = null, removedOpen = false, removedAsked = '';
function removedNow(then) { edit({ op: 'removed' }, function (r) { then(r.removed || [], r); }, true); }
function bringBack(x) {
    edit({ op: 'restore', name: x.id }, function (r) {
        saidOf(r);
        if (r.ok && r.ids && r.ids[0]) { select('built:' + r.ids[0], true); }
        freshRemoved();
    });
}
function agoOf(at) {
    var m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000)), h = Math.round(m / 60), d = Math.round(h / 24);
    return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : h < 24 ? h + (1 === h ? ' hour ago' : ' hours ago') : d + (1 === d ? ' day ago' : ' days ago');
}
function removedWords(x) { return x.title + (x.count > 1 ? ' and ' + (x.count - 1) + ' more' : ''); }
//  Its list under the view, while |removedOpen|; asked for as it opens, and in
//  another place
function showRemoved() {
    if (!removedBox) {
        removedBox = html('section', undefined, 'build-room');
        removedBox.setAttribute('aria-label', 'Recently removed');
    }
    underView(removedBox);
    removedBox.hidden = !(removedOpen && building.on);
    //  (before the hub has said what's there, too: the 3D view one had last
    //  opens as the page does)
    var zone = removedBox.hidden ? null : shownZone();
    if (removedBox.hidden) { removedAsked = ''; } else if (zone && removedAsked !== zone.id) { removedAsked = zone.id; freshRemoved(); }
}
function freshRemoved() {
    if (!removedOpen || !removedBox || removedBox.hidden) { return; }
    removedNow(function (list, r) {
        removedBox.textContent = '';
        removedBox.appendChild(html('h3', 'Recently removed'));
        removedBox.appendChild(html('p', list.length ? 'The last 20 taken away here, kept for 30 days.' : r.ok ? 'Nothing has been taken away here in the last 30 days, or it’s all back.' : r.said, 'dim'));
        var ul = html('ul', undefined, 'removed');
        list.forEach(function (x) {
            var li = html('li'), b = html('button', 'Bring back');
            b.type = 'button';
            b.setAttribute('aria-label', 'Bring back ' + removedWords(x));
            b.addEventListener('click', function () { b.disabled = true; bringBack(x); });
            li.appendChild(b);
            li.appendChild(html('span', removedWords(x)));
            li.appendChild(html('span', agoOf(x.at) + (x.by ? ', by ' + x.by : ''), 'dim'));
            ul.appendChild(li);
        });
        removedBox.appendChild(ul);
    });
}
//  The same on a wheel, where there's no list to open (a headset)
function openRemovedWheel(from, at) {
    removedNow(function (list) {
        if (!list.length) { closeWheel(); setStatus('Nothing has been taken away here lately.'); return; }
        showItems('Bring back', list.map(function (x) { return { icon: '♻', label: removedWords(x) + ', removed ' + agoOf(x.at), words: removedWords(x), kind: 'makes', does: function () { bringBack(x); } }; }), from, at);
    });
}
