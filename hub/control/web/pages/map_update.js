//  An update to the hub's pages, said to a page open across it: its models and
//  things change as it watches, but its scripts are those it was given, until
//  it's read again (the owner's, 2026-12-27).
//  Part of the map's script (map.js says how they go together).

var PageVersion = hubGiven.pageVersion;
//  the version put off with Later, not said again
var putOff = null;
//  Asked each time the page connects again: the hub restarts for an update
function askVersion() {
    fetch('/space/page-version', { credentials: 'same-origin', cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (got) {
            var now = got && got.version;
            if ('string' === typeof now) { sayUpdate(now !== PageVersion && now !== putOff ? now : null); }
        })
        .catch(function () { /* asked again on the next connection */ });
}
function sayUpdate(now) {
    var box = byId('page-new');
    box.textContent = '';
    box.hidden = !now;
    if (!now) { return; }
    var again = html('button', 'Refresh'), later = html('button', 'Later');
    again.type = later.type = 'button';
    again.className = 'primary';
    again.addEventListener('click', function () { location.reload(); });
    later.addEventListener('click', function () { putOff = now; sayUpdate(null); });
    box.appendChild(html('span', 'The world has been updated.'));
    box.appendChild(again);
    box.appendChild(later);
}
