//  The panels beside the map: a node's files and sites, an object, the interface,
//  the deck and its terminals, and a chessboard.
//  Part of the map's script (map.js says how they go together).

function loadNodes() {
    if (!nodePanel || !window.fetch) { return; }
    fetch('/node/files.json', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : { nodes: [] }; })
        .then(function (j) {
            myNodes = (j && Array.isArray(j.nodes)) ? j.nodes : [];
            placeNodeMark();
            if (!nodePanel.hidden) { fillNodePanel(); }
        })
        .catch(function () { /* tried again in a minute */ });
}
function sizeText(n) {
    return n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
}
function placeNodeMark() {
    if (!svg) { return; }
    var old = svg.querySelector('.nodemark');
    if (old) { old.parentNode.removeChild(old); }
    var me = svg.querySelector('.ring.you, .dot.you');
    if (!myNodes.length || !me) { return; }
    var n = myNodes[0], count = n.files.length;
    var x = Number(me.getAttribute('cx')) + 15, y = Number(me.getAttribute('cy')) - 15;
    var unwell = accountsUnwell(n);
    var says = 'Your node ' + n.name + ': ' + count + ' file' + (1 === count ? '' : 's') +
        ('active' !== n.state ? ', suspended by the hub’s admin' : n.connected ? '' : ', not connected') +
        (unwell.length ? '; ' + unwell.join('; ') : '');
    var g = el('g', { class: 'nodemark' + (n.connected && 'active' === n.state ? '' : ' off') + (unwell.length ? ' alert' : ''), tabindex: 0, role: 'button' });
    g.setAttribute('aria-label', says);
    g.appendChild(el('title', {}, says));
    g.appendChild(el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, rx: 2, transform: 'rotate(45 ' + x + ' ' + y + ')' }));
    if (unwell.length) { g.appendChild(el('circle', { class: 'alertdot', cx: x + 6, cy: y - 6, r: 3 })); }
    g.addEventListener('click', function (e) { e.stopPropagation(); openNode(); });
    g.addEventListener('keydown', function (e) { if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); openNode(); } });
    svg.appendChild(g);
}
//  What isn't well with a node's accounts, in a few words each
var ServiceNames = { dropbox: 'Dropbox' };
function accountsUnwell(n) {
    return (Array.isArray(n.accounts) ? n.accounts : []).filter(function (a) {
        return 'failing' === a.state || 'withdrawn' === a.state;
    }).map(function (a) {
        var name = ServiceNames[a.service] || 'An account';
        return 'withdrawn' === a.state ? name + ' needs connecting again' : name + ' isn\u2019t answering';
    });
}
function sinceText(iso) {
    return 'string' === typeof iso ? iso.slice(0, 16).replace('T', ' ') + ' UTC' : '';
}
//  An account in the node's panel: how it is, and what to do
function accountItem(a) {
    var li = html('li');
    var name = ServiceNames[a.service] || a.service;
    li.appendChild(html('strong', name));
    li.appendChild(html('span', ' ' + ('full' === a.access ? 'all of it, read-only' : 'folder' === a.access ? 'its own folder' : ''), 'dim'));
    if ('ok' === a.state) {
        li.appendChild(html('div', a.files + ' file' + (1 === a.files ? '' : 's') + ' shown' +
            (a.syncedAt ? ', looked at ' + sinceText(a.syncedAt) : ''), 'dim'));
    } else if ('failing' === a.state) {
        li.appendChild(html('div', name + ' hasn\u2019t answered your node' + (a.since ? ' since ' + sinceText(a.since) : '') +
            '. Its files cached on your node and the hub still open; your node keeps trying every 5 minutes.', 'warn'));
    } else {
        li.appendChild(html('div', name + ' no longer lets your node in' + (a.since ? ' (since ' + sinceText(a.since) + ')' : '') +
            ': it was disconnected there, or its permission was taken back. Connect it again on your node\u2019s settings page.', 'warn'));
    }
    if (a.problem && 'ok' !== a.state) { li.appendChild(html('div', 'It said: ' + a.problem, 'dim')); }
    else if (a.problem) { li.appendChild(html('div', 'Lately: ' + a.problem, 'warn')); }
    return li;
}
function openNode() {
    if (!nodePanel) { return; }
    loadNodes();
    fillNodePanel();
    nodePanel.hidden = false;
    drawer.show('here');
    var h = nodePanel.querySelector('h3');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
}
function closeNode() {
    nodePanel.hidden = true;
    while (nodePanel.firstChild) { nodePanel.removeChild(nodePanel.firstChild); }
}
function fileItem(f) {
    var li = html('li');
    li.appendChild(html('span', f.path));
    li.appendChild(html('span', ' ' + sizeText(f.size), 'dim'));
    if (!f.url || !/^\/node\/files\/[0-9a-f]{64}$/.test(f.url)) {
        li.appendChild(html('span', ': ' + (f.problem || 'can\u2019t be opened'), 'dim'));
        return li;
    }
    //  where it opens from: the hub's copy, or the node, which must be on
    li.appendChild(html('span', f.cached ? ', cached on the hub' : ', on your node only', f.cached ? 'dim' : 'dim node-only'));
    if ('image' === f.form) {
        var img = html('img');
        img.src = f.url;
        img.alt = f.path;
        img.loading = 'lazy';
        li.appendChild(html('br'));
        li.appendChild(img);
    } else if ('model' === f.form) {
        var a = html('a', 'Open in 3D');
        a.href = '/node/model/' + f.url.slice('/node/files/'.length);
        a.target = '_blank';
        a.rel = 'noopener';
        li.appendChild(document.createTextNode(' '));
        li.appendChild(a);
    } else {
        var b = html('button', 'Show'), pre = html('pre');
        b.type = 'button';
        pre.hidden = true;
        b.addEventListener('click', function () {
            if (!pre.hidden) { pre.hidden = true; b.textContent = 'Show'; return; }
            fetch(f.url + ('ansi' === f.form ? '?as=text' : ''), { credentials: 'same-origin' })
                .then(function (r) { return r.ok ? r.text() : Promise.reject(new Error('not there')); })
                .then(function (t) { pre.textContent = t; })
                .catch(function () { pre.textContent = 'Not available just now: its node may be off.'; })
                .then(function () { pre.hidden = false; b.textContent = 'Hide'; });
        });
        li.appendChild(document.createTextNode(' '));
        li.appendChild(b);
        li.appendChild(pre);
    }
    return li;
}
function fillNodePanel() {
    while (nodePanel.firstChild) { nodePanel.removeChild(nodePanel.firstChild); }
    if (!myNodes.length) { closeNode(); return; }
    myNodes.forEach(function (n, i) {
        var h = html('h3', 'Your node: ' + n.name);
        if (0 === i) {
            var close = html('button', 'Close');
            close.type = 'button';
            close.addEventListener('click', closeNode);
            h.appendChild(close);
        }
        nodePanel.appendChild(h);
        nodePanel.appendChild(html('p', ('active' !== n.state ? 'Suspended by the hub’s admin: its files don’t open until it’s resumed' :
            n.connected ? 'Connected' : 'Not connected: what’s cached on the hub still opens') +
            (n.listedAt ? '. Its list was read ' + n.listedAt.slice(0, 16).replace('T', ' ') + ' UTC' : '') + '. Only you see this.', 'dim'));
        if (n.files.length) {
            var cached = n.files.filter(function (f) { return f.cached; });
            var bytes = cached.reduce(function (sum, f) { return sum + f.size; }, 0);
            nodePanel.appendChild(html('p', cached.length + ' of ' + n.files.length + ' cached on the hub (' + sizeText(bytes) + ').'));
        }
        if (n.problem) { nodePanel.appendChild(html('p', n.problem, 'warn')); }
        var ul = html('ul', undefined, 'node-files');
        n.files.forEach(function (f) { ul.appendChild(fileItem(f)); });
        if (!n.files.length) { ul.appendChild(html('li', n.listedAt ? 'It lists no files.' : 'No files yet: the hub reads your node\u2019s list once it\u2019s connected.', 'dim')); }
        nodePanel.appendChild(ul);
        //  your accounts on it (build_resource_nodes_2.md, 2b)
        if (Array.isArray(n.accounts) && n.accounts.length) {
            nodePanel.appendChild(html('h4', 'Accounts'));
            var au = html('ul', undefined, 'node-accounts');
            n.accounts.forEach(function (a) { au.appendChild(accountItem(a)); });
            nodePanel.appendChild(au);
        }
        //  the sites it fetches for you (build_resource_nodes_2.md, 2a)
        if (n.sites && n.sites.length) {
            nodePanel.appendChild(html('h4', 'Sites'));
            var su = html('ul', undefined, 'node-sites');
            n.sites.forEach(function (site) { su.appendChild(siteItem(site)); });
            nodePanel.appendChild(su);
        }
    });
}

//  A link out, to the site itself, in a new tab; only http(s)
function linkOut(href, text) {
    if ('string' !== typeof href || !/^https?:\/\//.test(href)) { return html('span', text); }
    var a = html('a', text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
}

//  A site in the node's panel: a feed's latest items, each opening the
//  site itself; a picture as itself; when it was fetched, and what went
//  wrong lately
function siteItem(site) {
    var li = html('li');
    li.appendChild(linkOut(site.url, site.name));
    li.appendChild(html('span', ' ' + ('feed' === site.kind ? 'feed' : 'picture') +
        (site.fetchedAt ? ', fetched ' + site.fetchedAt.slice(0, 16).replace('T', ' ') + ' UTC' : ', not fetched yet'), 'dim'));
    if ('string' === typeof site.description && site.description) { li.appendChild(html('div', site.description)); }
    if (site.problem) { li.appendChild(html('div', 'Lately: ' + site.problem, 'warn')); }
    if ('feed' === site.kind && site.items) {
        if (site.title) { li.appendChild(html('div', site.title, 'dim')); }
        var items = html('ul');
        site.items.forEach(function (item) {
            var it = html('li');
            it.appendChild(linkOut(item.link, item.title));
            if (item.date) { it.appendChild(html('span', ' ' + item.date.slice(0, 10), 'dim')); }
            items.appendChild(it);
        });
        if (!site.items.length) { items.appendChild(html('li', 'Nothing in it.', 'dim')); }
        li.appendChild(items);
    } else if ('picture' === site.kind && 'string' === typeof site.picture && /^\/node\/files\/[0-9a-f]{64}$/.test(site.picture)) {
        var img = html('img');
        img.src = site.picture;
        img.alt = site.name;
        li.appendChild(html('br'));
        li.appendChild(img);
    }
    return li;
}

//  The object opened beside the map (build_object_actions.md §4): its
//  values in words, a grid look's board to play on, and a form for each
//  of its actions. Built when opened and kept, its board and words
//  brought up to date as the object changes, so what someone is typing
//  or the square they picked stays
var panel = byId('space-object'), shown = null;
//  in full screen on a phone, the drawer pulled out to show it (not where
//  the interface window has it)
function panelSeen() { if (byId('world-side').contains(panel)) { drawer.show('here'); } }
//  (|settings|: its status and settings even where using it opens
//  something else, a node terminal's drives)
function openObject(id, settings) {
    var o = state && state.entities.get(id);
    if (!panel || !o) { return; }
    //  a node terminal's interface: its files, or its status (|settings|
    //  'configure': F, a right-click)
    if ('built' === o.type && o.terminal && true !== settings) { openTerminal(id, 'configure' === settings ? 'storage' : 'files'); return; }
    if ('built' === o.type && o.arcade && true !== settings && 'configure' !== settings) { openArcade(id); return; }
    //  a screen on the wall: the game of the terminal that casts to it
    var casting = 'built' === o.type && 'cast' === o.screen && !settings && castingTo(o);
    if (casting) { openArcade(casting.id); return; }
    while (panel.firstChild) { panel.removeChild(panel.firstChild); }
    if (shown && shown.stop) { shown.stop(); }
    shown = { id: id, picked: null, from: null, turned: null, promote: 'q', actions: '' };
    var h = html('h3', o.title);
    var close = html('button', 'Close');
    close.type = 'button';
    close.addEventListener('click', closeObject);
    h.appendChild(close);
    panel.appendChild(h);
    shown.words = html('p');
    panel.appendChild(shown.words);
    if (isGrid(o)) { buildBoard(); }
    shown.said = html('p', '', 'dim');
    shown.said.setAttribute('role', 'status');
    panel.appendChild(shown.said);
    shown.forms = html('div');
    panel.appendChild(shown.forms);
    //  a globe with satellites (H50 step 3): the Earth flat, the
    //  stations over it
    if ('built' === o.type && o.globe && o.orbits) { groundTrack(panel, o); }
    //  a game server: what's on it
    if ('built' === o.type && o.serves) {
        panel.insertBefore(html('p', 'A game server. It holds the games and the room\u2019s saved games, and the terminals here are served from it: ' + (o.serves.games.join(', ') || 'no games yet') + '.'), shown.forms);
    }
    //  the textures painted on it, credited as their licences ask
    var coats = ('built' === o.type && o.play && o.play.paint && o.play.paint.on) || {}, credited = [];
    Object.keys(coats).forEach(function (k) {
        var x = coats[k].texture, line = x && creditLine('Painted with', x);
        if (line && credited.indexOf(x.credit.text) < 0) { credited.push(x.credit.text); panel.insertBefore(line, shown.forms); }
    });
    //  one not connected: what it needs
    if ('built' === o.type && o.globe && !o.orbits) {
        panel.insertBefore(html('p', o.node ? 'Its data input is connected, but no satellites have come yet.' : 'Its data input isn\u2019t connected, so it shows no satellites. Its builders connect it to a source of orbits: in build mode, Wiring, Data input (or /connect ' + o.title + ' to hub).', 'dim'), shown.forms);
    }
    //  the files it's made of (a globe's), which go with it into a kit
    if ('built' === o.type && Array.isArray(o.files) && o.files.length) {
        var parts = html('details', undefined, 'parts');
        parts.appendChild(html('summary', 'Its files (' + o.files.length + ')'));
        var plist = html('ul');
        o.files.forEach(function (f) {
            var li = html('li'), a = html('a', String(f.path).split('/').pop());
            a.href = f.path;
            li.appendChild(a);
            li.appendChild(document.createTextNode(', ' + Math.round(f.bytes / 1024).toLocaleString('en') + ' KB: ' + f.credit));
            li.title = 'SHA-256 ' + f.sha256;
            plist.appendChild(li);
        });
        parts.appendChild(plist);
        panel.insertBefore(parts, shown.forms);
    }
    var page = pageOf(o);
    if (page) {
        var more = html('p'), a = html('a', 'Its page: what it is, who made it, its program');
        a.href = page;
        more.appendChild(a);
        panel.appendChild(more);
    }
    panel.hidden = false;
    panelSeen();
    updateObject();
    h.setAttribute('tabindex', '-1');
    h.focus();
}
//  A globe's world map (H50 step 3): the Earth laid flat, the night
//  side shaded where it is now, and the space stations where they are,
//  each with its track from half an orbit ago to one orbit ahead; kept
//  up to date while its panel is open. Worked out here from the orbits
//  the hub serves and its clock (web/sat_facts.js, web/sky_math.js), as
//  the 3D view does
var TrackStations = { 'ISS (ZARYA)': 'ISS', 'CSS (TIANHE)': 'Tiangong' };
var trackKit = { at: null, kit: null };
//  the satellite picked in a view (its elements, and its group's
//  colour), drawn with the stations; null for none
var trackPicked = null;
function showSatellite(sat, colour) {
    trackPicked = sat && sat.OBJECT_NAME ? { sat: sat, colour: /^#[0-9a-f]{6}$/i.test(String(colour)) ? colour : '#ffd400' } : null;
    if (shown && shown.redraw) { shown.redraw(); }
}
function groundTrack(box, o) {
    var NS = 'http://www.w3.org/2000/svg', id = o.id;
    var el = function (name, attrs) { var e = document.createElementNS(NS, name); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; };
    var svg = el('svg', { viewBox: '0 0 360 180', 'class': 'ground-track', role: 'img', 'aria-label': 'The Earth laid flat: where the space stations are, and night' });
    svg.appendChild(el('image', { href: '/web/globe/earth-day-2k.jpg', x: 0, y: 0, width: 360, height: 180, preserveAspectRatio: 'none' }));
    var night = el('path', { fill: 'rgba(0, 0, 25, 0.55)' });
    var tracks = el('g', {});
    svg.appendChild(night);
    svg.appendChild(tracks);
    var words = html('p', '', 'dim');
    box.insertBefore(words, shown.forms);
    box.insertBefore(svg, words);
    if (trackKit.at !== o.orbits.at) {
        trackKit = {
            at: o.orbits.at,
            kit: Promise.all([
                import('/web/sat_facts.js'), import('/web/sky_math.js'), fetch('/space/orbits.json').then(function (r) { return r.json(); }),
                //  what lies under each place, for the words (none if it can't be read)
                fetch('/web/globe/places.json').then(function (r) { return r.json(); }).catch(function () { return null; })
            ])
        };
    }
    var timer = null;
    var xy = function (lon, lat) { return [(lon + 180).toFixed(1), (90 - lat).toFixed(1)]; };
    trackKit.kit.then(function (got) {
        var facts = got[0], sky = got[1], groups = (got[2] && got[2].groups) || [], placeGrid = got[3];
        var shows = !Array.isArray(o.satellites) || o.satellites.indexOf('stations') >= 0;
        var sats = [];
        groups.forEach(function (g) {
            if ('stations' !== g.group || !shows || !Array.isArray(g.sats)) { return; }
            g.sats.forEach(function (s) { if (TrackStations[s.OBJECT_NAME]) { sats.push(s); } });
        });
        var draw = function () {
            if (!shown || shown.id !== id) { clearInterval(timer); return; }
            var drawn = sats.map(function (s) { return { sat: s, name: TrackStations[s.OBJECT_NAME], colour: '#ffffff' }; });
            if (trackPicked && !TrackStations[trackPicked.sat.OBJECT_NAME]) { drawn.push({ sat: trackPicked.sat, name: trackPicked.sat.OBJECT_NAME, colour: trackPicked.colour }); }
            var ms = hubNow();
            var t = sky.terminator(ms, 2), edge = t.darkPole < 0 ? 180 : 0;
            night.setAttribute('d', 'M0,' + edge + ' ' + t.line.map(function (p) { return 'L' + xy(p[0], p[1]).join(','); }).join(' ') + ' L360,' + edge + ' Z');
            while (tracks.firstChild) { tracks.removeChild(tracks.firstChild); }
            var said = [];
            drawn.forEach(function (d) {
                var s = d.sat, minutes = Math.min(facts.periodMinutes(s) || 92, 1440), step = Math.max(1, minutes / 150), runs = [], run = [], last = null;
                for (var k = -minutes / 2; k <= minutes; k += step) {
                    var w = facts.whereIs(s, ms + k * 60000);
                    if (!w) { continue; }
                    if (last && Math.abs(w.lon - last.lon) > 180) { runs.push(run); run = []; }
                    run.push(xy(w.lon, w.lat).join(','));
                    last = w;
                }
                runs.push(run);
                runs.forEach(function (r) { if (r.length > 1) { tracks.appendChild(el('polyline', { points: r.join(' '), fill: 'none', stroke: d.colour, 'stroke-opacity': 0.55, 'stroke-width': 0.8 })); } });
                var f = facts.satFacts(s, ms);
                if (!f) { return; }
                var at = xy(f.lon, f.lat);
                tracks.appendChild(el('circle', { cx: at[0], cy: at[1], r: 2.6, fill: d.colour, stroke: '#000', 'stroke-width': 0.6 }));
                var label = el('text', { x: Number(at[0]) + 4, y: Number(at[1]) - 3 });
                label.textContent = d.name;
                tracks.appendChild(label);
                said.push(d.name + ': ' + facts.whereWords(f, placeGrid) + '.');
            });
            words.textContent = said.length ? said.join(' ') : 'No space stations shown on this globe.';
        };
        draw();
        timer = setInterval(draw, 5000);
        if (shown && shown.id === id) { shown.stop = function () { clearInterval(timer); }; shown.redraw = draw; } else { clearInterval(timer); }
    }).catch(function () { words.textContent = 'The world map couldn’t be drawn just now.'; });
}
//  A room's node interface (resource_node.md §1.2): its plain panel,
//  the nodes merged into it and what each drives here, kept up to date
function openIface(zone) {
    if (!panel || !state) { return; }
    while (panel.firstChild) { panel.removeChild(panel.firstChild); }
    shown = { id: 'iface:' + zone, iface: zone, picked: null, from: null, turned: null, promote: 'q', actions: '' };
    var h = html('h3', 'Node interface');
    var close = html('button', 'Close');
    close.type = 'button';
    close.addEventListener('click', closeObject);
    h.appendChild(close);
    panel.appendChild(h);
    panel.appendChild(html('p', 'Every node with anything in this room, merged into one. Each thing a node drives is wired to it; how busy a wire has been lately is shown, never what passes.', 'dim'));
    shown.words = html('div');
    panel.appendChild(shown.words);
    //  its totals: what each node sent here and its programs' work, as the
    //  hub counts them (asked again every few seconds while it's open)
    shown.totals = html('div');
    panel.appendChild(shown.totals);
    shown.said = html('p', '', 'dim');
    shown.forms = html('div');
    panel.appendChild(shown.said);
    panel.hidden = false;
    panelSeen();
    updateIface();
    askTotals();
    h.setAttribute('tabindex', '-1');
    h.focus();
}
function askTotals() {
    if (!shown || !shown.iface) { return; }
    var mine = shown;
    edit({ op: 'interface' }, function (r) {
        if (shown !== mine) { return; }
        var lines = String(r.said || '').split('\n').filter(function (l) { return 0 === l.indexOf('Totals: '); });
        while (mine.totals.firstChild) { mine.totals.removeChild(mine.totals.firstChild); }
        if (lines.length) {
            mine.totals.appendChild(html('h4', 'Totals'));
            lines.forEach(function (l) { mine.totals.appendChild(html('p', l.slice(8), 'dim')); });
        }
        setTimeout(askTotals, 10000);
    });
}
//  A person's deck (resource_node.md §1.2): what their node offers in the
//  room they're in, kept up to date
function openDeck(personId) {
    if (!panel || !state) { return; }
    while (panel.firstChild) { panel.removeChild(panel.firstChild); }
    var p = state.entities.get(personId);
    shown = { id: 'deck:' + personId, deck: personId, iface: null, picked: null, from: null, turned: null, promote: 'q', actions: '' };
    var h = html('h3', (p ? nameOf(p) || p.label : 'Someone') + '\u2019s deck');
    var close = html('button', 'Close');
    close.type = 'button';
    close.addEventListener('click', closeObject);
    h.appendChild(close);
    panel.appendChild(h);
    panel.appendChild(html('p', 'The device they carry to work the electronics around them; with a node of their own, that node: what it offers in this room while they\u2019re here.', 'dim'));
    shown.words = html('div');
    panel.appendChild(shown.words);
    //  what their node shares with this person, to open (resource_node.md §4)
    shown.files = html('div');
    panel.appendChild(shown.files);
    shown.said = html('p', '', 'dim');
    shown.forms = html('div');
    panel.appendChild(shown.said);
    panel.hidden = false;
    panelSeen();
    updateDeck();
    var mine = shown;
    fetch('/node/shared.json?owner=' + encodeURIComponent(personId.replace(/^person:/, '')), { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : { files: [] }; })
        .then(function (j) {
            if (shown !== mine) { return; }
            mine.files.appendChild(html('h4', 'Shared with you'));
            if (!j.files || !j.files.length) { mine.files.appendChild(html('p', 'Nothing of theirs is shared with you.', 'dim')); return; }
            mine.files.appendChild(fileList(j.files, function (t) { if (shown === mine) { mine.said.textContent = t; } }, true));
        })
        .catch(function () { /* none to show */ });
    h.setAttribute('tabindex', '-1');
    h.focus();
}
//  A list of node files to open, each in a new tab; with |copy|, a button
//  copying each to one's own node's inbox, what the hub says passed to
//  |say|; with |inFolder|, not saying the folder each is in. What each is
//  and whose, where that's known, under its name
function fileList(files, say, copy, inFolder) {
    var ul = html('ul');
    files.forEach(function (f) {
        var li = html('li'), a = html('a', f.path.split('/').pop());
        a.href = f.url;
        a.target = '_blank';
        a.rel = 'noopener';
        li.appendChild(a);
        var folder = f.path.split('/').slice(0, -1).join('/');
        li.appendChild(document.createTextNode(' (' + f.form + ', ' + sizeWords(f.size) + (folder && !inFolder ? ', in ' + folder : '') + ') '));
        if (copy) {
            var cp = html('button', 'Copy to my node');
            cp.type = 'button';
            cp.title = 'Your own node fetches a copy into its inbox folder, with a note of where it came from';
            cp.addEventListener('click', function () {
                edit({ op: 'copy', file: f.sha256 || f.path }, function (r) { say(String(r.said || '')); });
            });
            li.appendChild(cp);
        }
        if (f.description) { li.appendChild(html('div', f.description)); }
        if (f.credit) { li.appendChild(html('div', f.credit, 'dim')); }
        //  (each work by its name, where it's made from several)
        var links = (f.sources || (f.source ? [{ title: 'Its source', url: f.source }] : [])).concat(f.licenceUrl ? [{ title: 'Its licence', url: f.licenceUrl }] : []);
        if (links.length) {
            var from = html('div', undefined, 'dim');
            links.forEach(function (w, i) {
                if (i) { from.appendChild(document.createTextNode(' \u00b7 ')); }
                from.appendChild(linkOut(w.url, w.title));
            });
            li.appendChild(from);
        }
        if (f.changes) { li.appendChild(html('div', 'This copy: ' + f.changes, 'dim')); }
        ul.appendChild(li);
    });
    return ul;
}
function sizeWords(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : Math.round(n / 104857.6) / 10 + ' MB'; }
//  |files| under |at| as folders to open, each with how many files it
//  holds, the files at |at| itself listed after them. |said|: what's said
//  of the folders, by path
function folderTree(files, at, say, copy, said) {
    var box = html('div'), here = [], folders = new Map(), words = said && said[at.slice(0, -1)];
    if ('string' === typeof words) { box.appendChild(html('p', words)); }
    files.forEach(function (f) {
        var rest = f.path.slice(at.length), cut = rest.indexOf('/');
        if (cut < 0) { here.push(f); return; }
        var name = rest.slice(0, cut);
        if (!folders.has(name)) { folders.set(name, []); }
        folders.get(name).push(f);
    });
    folders.forEach(function (list, name) {
        var d = html('details'), sum = html('summary', name + '/ (' + list.length + ' ' + (1 === list.length ? 'file' : 'files') + ')');
        d.appendChild(sum);
        //  drawn when first opened
        d.addEventListener('toggle', function () { if (d.open && 1 === d.children.length) { d.appendChild(folderTree(list, at + name + '/', say, copy, said)); } });
        box.appendChild(d);
    });
    if (here.length) { box.appendChild(fileList(here, say, copy, true)); }
    return box;
}
//  The interface window (the owner's, 2026-12-21): a large panel under
//  the view, over it in full screen, for what has an interface of its
//  own (node terminals now; decks, the node interface and terminals'
//  own programs later), in tabs. One at a time; Close or Escape closes
//  it. A tab may borrow the side panel (a thing's settings) while shown
var ifaceWin = (function () {
    var box = byId('iface-window'), cur = null, home = null;
    function giveBack() {
        if (!home) { return; }
        home.parent.insertBefore(panel, home.next);
        home = null;
        closeObject();
    }
    function close() {
        if (!cur) { return; }
        giveBack();
        cur = null;
        box.hidden = true;
        while (box.firstChild) { box.removeChild(box.firstChild); }
    }
    function show(key) {
        if (!cur) { return; }
        giveBack();
        cur.tab = key;
        cur.said.textContent = '';
        cur.tabs.forEach(function (t) {
            t.button.setAttribute('aria-selected', t.key === key ? 'true' : 'false');
            t.button.tabIndex = t.key === key ? 0 : -1;
        });
        while (cur.body.firstChild) { cur.body.removeChild(cur.body.firstChild); }
        cur.tabs.filter(function (t) { return t.key === key; })[0].draw(cur.body, cur);
    }
    //  |o|: { id, title, about, tabs: [{ key, label, draw(into, win) }], tab }
    function open(o) {
        close();
        var win = { id: o.id, tabs: o.tabs, data: {}, said: html('p', '', 'dim') };
        cur = win;
        win.say = function (t) { if (cur === win) { win.said.textContent = t; } };
        var h = html('h3', o.title), x = html('button', 'Close');
        x.type = 'button';
        x.title = 'Close it (Esc)';
        x.addEventListener('click', close);
        h.appendChild(x);
        box.appendChild(h);
        if (o.about) { box.appendChild(html('p', o.about, 'dim')); }
        var bar = html('div', undefined, 'iface-tabs');
        bar.setAttribute('role', 'tablist');
        o.tabs.forEach(function (t, i) {
            var b = html('button', t.label);
            b.type = 'button';
            b.setAttribute('role', 'tab');
            b.addEventListener('click', function () { show(t.key); });
            //  the arrows between tabs, as tab lists go
            b.addEventListener('keydown', function (e) {
                var step = 'ArrowRight' === e.key ? 1 : 'ArrowLeft' === e.key ? -1 : 0;
                if (!step) { return; }
                e.preventDefault();
                var next = o.tabs[(i + step + o.tabs.length) % o.tabs.length];
                show(next.key);
                next.button.focus();
            });
            t.button = b;
            bar.appendChild(b);
        });
        box.appendChild(bar);
        win.body = html('div', undefined, 'iface-body');
        win.body.setAttribute('role', 'tabpanel');
        box.appendChild(win.body);
        box.appendChild(win.said);
        box.hidden = false;
        drawer.close();
        show(o.tab || o.tabs[0].key);
        h.setAttribute('tabindex', '-1');
        h.focus({ preventScroll: isFull() });
        if (!isFull() && box.scrollIntoView) { box.scrollIntoView({ block: 'nearest' }); }
    }
    box.addEventListener('keydown', function (e) { if ('Escape' === e.key) { e.preventDefault(); e.stopPropagation(); close(); } });
    return {
        open: open,
        close: close,
        show: show,
        current: function () { return cur; },
        //  the side panel shown in |into| until another tab or Close
        lendPanel: function (into) {
            if (!home) { home = { parent: panel.parentNode, next: panel.nextSibling }; }
            into.appendChild(panel);
        }
    };
})();
//  A node terminal (resource_node.md §1.2): the hub's default interface,
//  in the interface window. Files (E, a click): each node it opens a
//  drive, listing what that node shares with the one using it. Its
//  status (F, a right-click): Storage, Computation, Permissions, and its
//  own Settings
function openTerminal(id, tab) {
    var o = state && state.entities.get(id);
    if (!o) { return; }
    //  its drives, read once while it's open
    var drives = function (win, then) {
        if (win.data.drives) { return then(win.data.drives); }
        fetch('/node/terminal.json?thing=' + encodeURIComponent(id), { credentials: 'same-origin' })
            .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
            .then(function (x) {
                if (ifaceWin.current() !== win) { return; }
                win.data.drives = x.ok ? x.j.drives : String(x.j.error || 'It can’t be read just now.');
                then(win.data.drives);
            })
            .catch(function () { win.say('It can’t be read just now; try again.'); });
    };
    var reading = function (into) { into.appendChild(html('p', 'Reading its drives…', 'dim')); };
    var redraw = function (into) { while (into.firstChild) { into.removeChild(into.firstChild); } };
    var nodeName = function (d) { return d.title + (d.own ? ' (yours)' : '') + (d.online ? '' : ' (away)'); };
    var table = function (heads) {
        var t = html('table', undefined, 'iface-table'), head = t.insertRow();
        heads.forEach(function (c) { var th = html('th', c); th.scope = 'col'; head.appendChild(th); });
        return t;
    };
    ifaceWin.open({
        id: id,
        title: o.title || 'Node terminal',
        about: 'A node terminal: each node it opens is a drive. Anyone here may use it; what you see is what each node shares with you.',
        tab: tab || 'files',
        tabs: [
            { key: 'files', label: 'Files', draw: function (into, win) {
                reading(into);
                drives(win, function (ds) {
                    if (win.tab !== 'files') { return; }
                    redraw(into);
                    if ('string' === typeof ds) { into.appendChild(html('p', ds)); return; }
                    if (!ds.length) { into.appendChild(html('p', 'It opens no drives yet.')); return; }
                    ds.forEach(function (d) {
                        into.appendChild(html('h4', nodeName(d)));
                        if (d.note) { into.appendChild(html('p', d.note, 'dim')); }
                        else if (!d.files.length) { into.appendChild(html('p', d.library ? 'Nothing in it yet.' : d.own ? 'Nothing on it the hub can open.' : 'Nothing on it is shared with you.', 'dim')); }
                        //  (the library's: nothing copied from it to a node yet)
                        else { into.appendChild(folderTree(d.files, '', win.say, !d.own && !d.library, d.folders)); }
                    });
                });
            } },
            { key: 'storage', label: 'Storage', draw: function (into, win) {
                reading(into);
                drives(win, function (ds) {
                    if (win.tab !== 'storage') { return; }
                    redraw(into);
                    if ('string' === typeof ds) { into.appendChild(html('p', ds)); return; }
                    var t = table(['Drive', 'Connected', 'Files you may open', 'Their size']);
                    ds.forEach(function (d) {
                        var r = t.insertRow(), size = 0;
                        d.files.forEach(function (f) { size += f.size; });
                        r.insertCell().textContent = nodeName(d);
                        r.insertCell().textContent = d.online ? (d.since ? 'since ' + new Date(d.since).toLocaleString() : 'yes') : 'away';
                        r.insertCell().textContent = d.note ? '—' : String(d.files.length);
                        r.insertCell().textContent = d.note ? '—' : sizeWords(size);
                    });
                    into.appendChild(t);
                    into.appendChild(html('p', 'Uploads, downloads, permissions and limits aren’t counted here yet.', 'dim'));
                });
            } },
            { key: 'computation', label: 'Computation', draw: function (into, win) {
                //  what's wired here through the nodes it opens, from the
                //  live model
                reading(into);
                drives(win, function (ds) {
                    if (win.tab !== 'computation') { return; }
                    redraw(into);
                    if ('string' === typeof ds) { into.appendChild(html('p', ds)); return; }
                    var ids = [];
                    ds.forEach(function (d) { ids = ids.concat(d.ids || [d.node]); });
                    var rows = [];
                    state.links.forEach(function (l) { if (l.zone === o.zone && 'terminal' !== l.kind && 'serve' !== l.kind && ids.indexOf(l.node) >= 0) { rows.push(l); } });
                    if (!rows.length) { into.appendChild(html('p', 'Nothing here is driven by its nodes.')); return; }
                    var t = table(['Thing', 'Node', 'Its wire', 'Its program']);
                    rows.forEach(function (l) {
                        var e = state.entities.get(l.from), r = t.insertRow();
                        r.insertCell().textContent = e ? (e.title || nameOf(e) || l.from) : l.from;
                        r.insertCell().textContent = nodeTitle(l.node);
                        r.insertCell().textContent = Busy[l.streaming ? 4 : (l.busy || 0)];
                        r.insertCell().textContent = l.compute ? 'working, ' + (l.rate || 0) + ' steps a minute' : '\u2014';
                    });
                    into.appendChild(t);
                    into.appendChild(html('p', 'Computation time, data moved, permissions and limits aren\u2019t counted here yet.', 'dim'));
                });
            } },
            { key: 'permissions', label: 'Permissions', draw: function (into) {
                into.appendChild(html('p', 'Coming: what each node may do and offer in this room, and what the people here may see and use through it.', 'dim'));
            } },
            { key: 'settings', label: 'Settings', draw: function (into) {
                //  its own panel, as for any thing
                ifaceWin.lendPanel(into);
                openObject(id, true);
            } }
        ]
    });
}
//  A game at an arcade's terminal (src/arcade.ts): its picture, what it is
//  and who made it, who plays now, and Play, which fills the screen with it
//  while its picture is cast to the terminal's screen on the wall
//  (web/arcade_play.js). The world isn't drawn behind it meanwhile
var gamePlaying = null, gameAt = null, gameWatched = null;
//  the terminal whose game shows on the screen |o|, if any's does
function castingTo(o) {
    var found = o.input && state.entities.get(o.input);
    return found && found.arcade ? found : null;
}
//  the thing one is using now: the game one plays at, else what's open in
//  the interface window, else in the side panel (building it isn't using it)
function usingNow() {
    var win = ifaceWin.current();
    return gamePlaying && !gamePlaying.away ? gameAt : win ? win.id : shown && !building.on ? shown.id : null;
}
function openArcade(id) {
    var o = state && state.entities.get(id);
    if (!o || !o.arcade) { return; }
    var game = o.arcade;
    ifaceWin.open({
        id: id,
        title: game.title,
        about: game.words || '',
        tabs: [{ key: 'play', label: 'Play', draw: function (into, win) {
            var now = state.entities.get(id), a = (now && now.arcade) || game;
            var by = a.player && state.entities.get(a.player), mine = a.player === you;
            var waits = !!(gamePlaying && gamePlaying.away && gameAt === id), taken = a.busy && !mine && !a.open;
            if (a.picture) {
                var pic = html('img', undefined, 'game-still');
                pic.src = a.picture;
                pic.alt = 'A picture of ' + a.title;
                into.appendChild(pic);
            }
            into.appendChild(html('p', !a.url ? 'The hub doesn’t have this game any more.' : waits ? 'Your game waits here. Someone else may play once you\u2019ve been away five minutes.' : a.busy && !mine ? (by ? by.label : 'Someone') + (a.away ? ' has stepped away from it' : ' is playing it now') + (a.casts ? ': watch it on its screen, or here, full screen.' : '.') + (a.open ? (a.shared ? ' The next turn can be yours.' : ' You can play now, and their game ends.') : a.shared ? ' The next turn can be yours once they\u2019ve typed nothing for a minute.' : '') : a.casts ? 'It fills your screen, and everyone here sees you play on the wall.' : 'It fills your screen.'));
            if (a.shared) { into.appendChild(html('p', 'This one is the room\u2019s own: it goes on from whoever played last.')); }
            if (gamePlaying && gamePlaying.away && gameAt !== id) { into.appendChild(html('p', gamePlaying.title + ' still waits for you; playing here ends it.')); }
            var row = html('div', undefined, 'row');
            var play = html('button', waits ? 'Go on' : a.shared && a.busy && !mine ? 'Take the next turn' : 'Play');
            play.type = 'button';
            play.disabled = !a.url || taken;
            play.addEventListener('click', function () { playArcade(id, win); });
            row.appendChild(play);
            if (waits) {
                var end = html('button', 'End the game');
                end.type = 'button';
                end.addEventListener('click', function () { gamePlaying.stop(); ifaceWin.show('play'); });
                row.appendChild(end);
            }
            if (a.busy && !mine && a.casts && a.player) {
                var watch = html('button', 'Watch full screen');
                watch.type = 'button';
                watch.addEventListener('click', function () { watchArcade(id, win); });
                row.appendChild(watch);
            }
            if (a.busy && !mine) {
                var stop = html('button', 'End their turn');
                stop.type = 'button';
                stop.title = 'For those with the say over this place';
                stop.addEventListener('click', function () {
                    fetch('/space/arcade/stop', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'thing=' + encodeURIComponent(id) })
                        .then(function (r) { return r.json(); }).then(function (j) { win.say(j.error || 'Their turn is over.'); }).catch(function () { win.say('The hub did not answer.'); });
                });
                row.appendChild(stop);
            }
            into.appendChild(row);
            if (a.credit) { into.appendChild(html('p', a.credit, 'dim')); }
        } }]
    });
}
//  who plays has changed: the window open on it drawn again
function updateArcade() {
    //  one watched full screen has stopped, or someone else plays there now
    if (gameWatched && gameWatched.stop && state) {
        var at = state.entities.get(gameWatched.at);
        if (!at || !at.arcade || at.arcade.player !== gameWatched.player) { gameWatched.stop(gameWatched.by + ' stopped playing.'); }
    }
    var win = ifaceWin.current(), o = win && state && state.entities.get(win.id);
    if (!o || !o.arcade) { return; }
    var key = (o.arcade.busy ? 'busy ' : '') + (o.arcade.away ? 'away ' : '') + (o.arcade.open ? 'open ' : '') + (o.arcade.player || '');
    if (undefined !== win.data.playing && win.data.playing !== key) { ifaceWin.show('play'); }
    win.data.playing = key;
}
function playArcade(id, win) {
    if (gameWatched) { return; }
    //  one stepped away from: back to it, or ended for this one
    var left = gamePlaying && gamePlaying.away ? gamePlaying : null;
    if (left && gameAt === id) {
        left.back().then(function () {
            if (gamePlaying !== left) { return; }
            if (view3d && view3d.rest) { view3d.rest(true); }
            if (ifaceWin.current() === win) { ifaceWin.close(); }
        }).catch(function (e) { win.say(e.message || 'It did not start; try again.'); });
        return;
    }
    if (left) { left.stop(); }
    if (gamePlaying) { return; }
    gamePlaying = true;
    gameAt = id;
    win.say('Starting…');
    import('/web/arcade_play.js').then(function (m) {
        return m.playAt(id, { over: function (why) {
            var hidden = gamePlaying && gamePlaying.away;
            gamePlaying = null;
            setStatus(why || 'You left the game.');
            if (hidden) { return; }
            if (view3d && view3d.rest) { view3d.rest(false); }
            focusView();
        }, away: function () {
            if (view3d && view3d.rest) { view3d.rest(false); }
            setStatus('Your game waits at the terminal.');
            focusView();
        } });
    }).then(function (g) {
        if (gamePlaying) { gamePlaying = g; if (view3d && view3d.rest) { view3d.rest(true); } }
        if (ifaceWin.current() === win) { ifaceWin.close(); }
    }).catch(function (e) {
        gamePlaying = null;
        win.say(e.message || 'It did not start; try again.');
    });
}
//  What someone else plays, watched over the whole page (web/arcade_watch.js)
function watchArcade(id, win) {
    var o = state.entities.get(id), a = o && o.arcade, by = a && a.player && state.entities.get(a.player);
    if ((gamePlaying && !gamePlaying.away) || gameWatched || !a || !a.player) { return; }
    var watched = gameWatched = { at: id, player: a.player, by: by ? by.label : 'Someone' };
    win.say('Starting…');
    function done(why) {
        gameWatched = null;
        if (view3d && view3d.rest) { view3d.rest(false); }
        if (why) { setStatus(why); }
        focusView();
    }
    import('/web/arcade_watch.js').then(function (m) {
        if (view3d && view3d.rest) { view3d.rest(true); }
        return m.watchAt({ title: a.title, by: watched.by, who: a.player.replace(/^person:/, 'cast:') }, { join: window.hubMap.joinScreens, over: done });
    }).then(function (w) {
        watched.stop = w.stop;
        if (ifaceWin.current() === win) { ifaceWin.close(); }
    }).catch(function (e) {
        gameWatched = null;
        win.say(e.message || 'It did not start; try again.');
    });
}
function updateDeck() {
    var into = shown.words, me = standing(), z = me && state.entities.get(me.place);
    while (into.firstChild) { into.removeChild(into.firstChild); }
    var offers = z ? (z.stations || []).concat(z.screens || []).filter(function (s) { return s.with === shown.deck; }) : [];
    if (!offers.length) { into.appendChild(html('p', 'Their deck offers nothing here just now.')); return; }
    var ul = html('ul');
    offers.forEach(function (s) {
        var line = s.style ? 'A screen, ' + s.name + (s.values && s.values.show ? ': \u201c' + s.values.show + '\u201d' : '') : 'A station, ' + s.name + (s.playing ? ': ' + s.playing : '') + (s.tracks ? ' (' + s.tracks.length + ' tracks of its own)' : '');
        ul.appendChild(html('li', line + ', from ' + s.node.replace(/^leaf:/, '') + '.'));
    });
    into.appendChild(ul);
}
var Busy = ['idle', 'a little busy', 'busy', 'very busy', 'streaming'];
function nodeTitle(n) {
    if ('hub' === n) { return 'The hub'; }
    var e = state && state.entities.get(n);
    return e ? (e.title || e.name || n) : n.replace(/^leaf:/, '');
}
function updateIface() {
    var into = shown.words, byNode = new Map();
    while (into.firstChild) { into.removeChild(into.firstChild); }
    state.links.forEach(function (l) {
        //  (a seat's link to its game is no node's)
        if (l.zone !== shown.iface || 'seat' === l.kind || 'cast' === l.kind || 'serve' === l.kind) { return; }
        var thing = state.entities.get(l.from);
        var name = thing ? (thing.title || nameOf(thing)) : l.from;
        var line = 'terminal' === l.kind ? name + ' (a node terminal)' : name + ': ' + Busy[l.busy || 0];
        (l.nodes || [l.node]).forEach(function (n) {
            if (!byNode.has(n)) { byNode.set(n, []); }
            byNode.get(n).push(line);
        });
    });
    if (!byNode.size) {
        into.appendChild(html('p', 'No node drives anything here yet.'));
        return;
    }
    byNode.forEach(function (lines, n) {
        into.appendChild(html('h4', nodeTitle(n)));
        var ul = html('ul');
        lines.sort().forEach(function (t) { ul.appendChild(html('li', t)); });
        into.appendChild(ul);
    });
}
//  a tool being aimed (10d): the next thing clicked, with its colour or
//  which way to grow
var useAim = null;
//  (|material|: which of its model's was clicked, in 3D)
function useOn(id, material) {
    var aim = aimed();
    //  (painting goes on till one stops)
    useAim = aim && aim.paint ? aim : null;
    //  the tracer: in one's own view alone, nothing sent
    if (aim && aim.trace) {
        var on = view3d && view3d.trace ? view3d.trace(id) : false;
        var e = state && state.entities.get(id);
        var name = 0 === id.indexOf('iface:') ? 'the node interface' : e ? (e.title || nameOf(e) || e.label || id) : id;
        var line = view3d ? (on ? 'Tracing ' + name + '\u2019s connections.' : 'No longer tracing ' + name + '.') : 'The tracer shows connections in 3D.';
        if (shown && shown.said) { shown.said.textContent = line; }
        setStatus(line);
        return;
    }
    var m = { op: 'use', thing: id.replace(/^built:/, '') };
    if (aim && aim.pick) {
        var from = state && state.entities.get(id);
        pickedColour(from && ((from.play && from.play.colour) || from.colour));
        return;
    }
    if (aim && aim.paint) { paintAs(m, aim, material); }
    if (aim && false === aim.grow) { m.grow = false; }
    edit(m, function (r) {
        if (r.ok && m.colour) { paintUsed(m.colour); }
        sitSaid(r);
    });
    if (state) { draw(); }
}
//  Sitting (H43 step c): on |id|'s seat |seat|, or its nearest free
//  one; walking over first if it's far. What the hub says, said
function sitOn(id, seat) {
    var m = { op: 'sit', thing: String(id).replace(/^built:/, '') };
    if ('number' === typeof seat) { m.seat = seat; }
    edit(m, sitSaid);
}
function standUp() { edit({ op: 'stand' }, sitSaid); }
function sitSaid(r) {
    var text = String(r.said || '');
    if (shown) { shown.said.textContent = text; }
    setStatus(text);
}
//  the seat one sits on, if one sits
function mySeat() { var me = standing(); return (me && me.seat) || null; }
//  a thing to sit on: the one stood by, or the nearest with seats here,
//  within a few steps
//  What's within reach to use where the hub says one stands by nothing: a
//  thing that takes one somewhere, else a terminal
function takerNear() {
    var me = standing(), zone = shownZone(), best = null, far = 2.5;
    if (!me || !zone || me.place !== zone.id) { return null; }
    var at = posAt(me, zone);
    state.entities.forEach(function (e) {
        if ('built' !== e.type || e.zone !== zone.id || !e.takes || !e.at || e.draft) { return; }
        var d = Math.hypot(e.at.x - at.x, e.at.z - at.z);
        if (d < far) { far = d; best = e; }
    });
    return best;
}
function useNear() {
    var by = takerNear();
    if (by) { send('go', { exit: by.id }); } else { useTerminalNear(); }
}
//  A node terminal within reach, the nearest (the hub's "by" counts no
//  built things but seats one went to), its drives opened
function useTerminalNear(tab) {
    var me = standing(), zone = shownZone();
    if (!me || !zone) { return false; }
    var at = posAt(me, zone), best = null, far = 2.5;
    state.entities.forEach(function (e) {
        if ('built' !== e.type || e.zone !== zone.id || !(e.terminal || e.arcade) || !e.at) { return; }
        var d = Math.hypot(e.at.x - at.x, e.at.z - at.z);
        if (d < far) { far = d; best = e; }
    });
    if (best && best.arcade) { openArcade(best.id); } else if (best) { openTerminal(best.id, tab); }
    return !!best;
}
function seatNear() {
    var me = standing(), zone = shownZone();
    if (!me || !zone) { return null; }
    var by = me.near && state.entities.get(me.near);
    if (by && 'built' === by.type && (by.seats || []).length && !by.heldBy) { return by; }
    var at = posAt(me, zone), best = null, far = 2.5;
    state.entities.forEach(function (e) {
        if ('built' !== e.type || e.zone !== zone.id || !(e.seats || []).length || e.heldBy || !e.at) { return; }
        var d = Math.hypot(e.at.x - at.x, e.at.z - at.z);
        if (d < far) { far = d; best = e; }
    });
    //  a board's room's furniture: by its nearest seat (sat on by name)
    (zone.furniture || []).forEach(function (f) {
        (f.seats || []).forEach(function (s) {
            var d = Math.hypot(s.x - at.x, s.z - at.z);
            if (d < far) { far = d; best = { id: 'furniture:' + f.name }; }
        });
    });
    return best;
}
//  a throw being aimed (10b): the next click on the floor throws there
//  (|aimPut|: not thrown, but put down there)
var throwAim = null, aimPut = false, throwCharge = 0;
function aimThrow(tid, put) {
    throwAim = tid;
    aimPut = !!put;
    var words = headset ? 'Point where to ' + (put ? 'put' : 'throw') + ' it, and press the trigger.' : put ? 'Now click (or tap) where to put it: the floor, a table… Put down again leaves it at your feet; Escape keeps it.' : 'Now click (or tap) where to throw it.';
    if (shown) { shown.said.textContent = words; }
    setStatus(words);
}
//  Put down pressed: then where; pressed again, at one's feet
function putDown(tid, heard) {
    if (throwAim === tid && aimPut) {
        throwAim = null;
        edit({ op: 'drop' }, heard);
    } else {
        aimThrow(tid, true);
    }
}
function stopAiming() {
    if (!throwAim && !useAim) { return false; }
    throwAim = useAim = null;
    if (shown) { shown.said.textContent = ''; }
    setStatus('');
    return true;
}
svg.addEventListener('keyup', function (e) {
    if (!throwCharge || !bound('throw', e.code)) { return; }
    var strength = Math.min(1, Math.max(0.15, (performance.now() - throwCharge) / 1200));
    throwCharge = 0;
    edit({ op: 'throw', pitch: 25, strength: Math.round(strength * 100) / 100 }, function (r) { setStatus(String(r.said || '')); });
});
svg.addEventListener('blur', function () { throwCharge = 0; });
function throwAt(at) {
    throwAim = null;
    edit(aimPut ? { op: 'drop', at: at } : { op: 'throw', at: { x: at.x, z: at.z } }, function (r) {
        if (shown) { shown.said.textContent = String(r.said || ''); }
        setStatus(String(r.said || ''));
    });
}
function closeObject() {
    if (shown && shown.stop) { shown.stop(); }
    shown = null;
    if (panel) { panel.hidden = true; while (panel.firstChild) { panel.removeChild(panel.firstChild); } }
}
//  (from its panel, or from a view with no panel open: the 3D set)
function useAction(o, a, args) {
    if (a.confirm && !window.confirm(a.confirm)) { return; }
    var panel = shown && shown.id === o.id ? shown.said : null;
    if (!ws || 1 !== ws.readyState) {
        if (panel) { panel.textContent = 'Not connected just now; try again.'; } else { setStatus('Not connected just now; try again.'); }
        return;
    }
    if (panel) { panel.textContent = ''; }
    //  for those standing near it: step up to it first
    var mine = standing();
    if ('near' === a.who && mine && mine.near !== o.id && o.zone === mine.place) { send('approach', { near: o.id }); }
    send('use', { object: o.id, action: a.name, args: args });
}
function actionOf(o, name) { return (o.actions || []).filter(function (a) { return a.name === name; })[0] || null; }
//  a form for an action: its arguments, then a button saying it
var WhoSaid = { here: 'for those in this place', near: 'for those standing near it', owner: 'for its owner',
    handlers: 'for those who look after it', listed: 'for those its owner names' };
function actionForm(o, a) {
    var f = html('form'), names = Object.keys(a.args || {});
    f.setAttribute('data-action', a.name);
    names.forEach(function (k) {
        var spec = a.args[k], label = html('label', k + ' '), input;
        if ('choice' === spec.kind) {
            input = html('select');
            [''].concat(spec.of || []).forEach(function (w) {
                var op = html('option', w || '(any)');
                op.value = w;
                input.appendChild(op);
            });
        } else {
            input = html('input');
            input.type = 'boolean' === spec.kind ? 'checkbox' : 'number' === spec.kind ? 'number' : 'text';
            if ('number' === spec.kind) { input.min = spec.min; input.max = spec.max; }
            if ('text' === spec.kind) { input.maxLength = spec.maxLength || 200; input.size = Math.min(20, spec.maxLength || 20); }
        }
        input.name = k;
        label.appendChild(input);
        f.appendChild(label);
    });
    var b = html('button', a.label || a.name);
    b.type = 'submit';
    f.appendChild(b);
    //  a chessboard's sides are chosen before the first move (H49)
    if ('chess' === o.kind && ('swap' === a.name || 'random' === a.name) && (o.values || {}).moves > 0) {
        Array.prototype.forEach.call(f.querySelectorAll('button, input, select'), function (x) { x.disabled = true; });
        f.title = 'Sides are chosen before the first move: reset the board to choose again.';
    }
    if (WhoSaid[a.who]) { f.appendChild(html('span', ' ' + WhoSaid[a.who], 'dim')); }
    f.addEventListener('submit', function (e) {
        e.preventDefault();
        var args = {};
        names.forEach(function (k) {
            var input = f.elements[k];
            args[k] = 'checkbox' === input.type ? input.checked : input.value;
        });
        useAction(o, a, args);
        names.forEach(function (k) { if ('text' === f.elements[k].type) { f.elements[k].value = ''; } });
    });
    return f;
}
//  The board to play on: a square is a button; pick a piece and then
//  where it goes (by click, tap or keyboard), or drag it there. Its
//  move is the action "move", said as e2e4
function buildBoard() {
    var table = html('table', undefined, 'chessboard'), cells = [];
    var caption = html('caption', '', 'sr');
    table.appendChild(caption);
    for (var r = 0; r < 8; r++) {
        var tr = html('tr'), th = html('th');
        th.scope = 'row';
        tr.appendChild(th);
        for (var f = 0; f < 8; f++) {
            var td = html('td'), b = html('button');
            b.type = 'button';
            td.appendChild(b);
            tr.appendChild(td);
            cells.push({ td: td, b: b, rank: th });
        }
        table.appendChild(tr);
    }
    var foot = html('tr');
    foot.appendChild(html('td'));
    var files = [];
    for (var k = 0; k < 8; k++) { var fh = html('th'); fh.scope = 'col'; foot.appendChild(fh); files.push(fh); }
    table.appendChild(foot);
    //  cells[n] shows square at(n): the board turned, black at the foot
    var at = function (n) { return shown.turned ? 63 - n : n; };
    var buttons = cells.map(function (c) { return c.b; });
    //  where a drag ends: the square under the pointer, if one
    var under = function (e) {
        var over = document.elementFromPoint(e.clientX, e.clientY);
        return buttons.indexOf(over && over.closest ? over.closest('button') : null);
    };
    cells.forEach(function (cell, n) {
        cell.b.addEventListener('pointerdown', function (e) {
            if (0 !== e.button) { return; }
            shown.from = at(n);
            //  a touch holds its first element; let the end land where it's let go
            if (cell.b.hasPointerCapture && cell.b.hasPointerCapture(e.pointerId)) { cell.b.releasePointerCapture(e.pointerId); }
        });
        cell.b.addEventListener('keydown', function (e) {
            if ('Enter' === e.key || ' ' === e.key) { e.preventDefault(); pick(at(n)); }
        });
    });
    table.addEventListener('pointerup', function (e) {
        var from = shown.from, n = under(e);
        shown.from = null;
        if (null === from || n < 0) { return; }
        if (at(n) === from) { pick(from); } else { shown.picked = null; play(from, at(n)); }
    });
    var tools = html('p', '', 'grid-tools'), turn = html('button', 'Turn the board');
    turn.type = 'button';
    turn.addEventListener('click', function () { shown.turned = !shown.turned; updateObject(); });
    tools.appendChild(turn);
    var promo = html('label', ' A pawn reaching the end becomes a ');
    var select = html('select');
    [['q', 'queen'], ['r', 'rook'], ['b', 'bishop'], ['n', 'knight']].forEach(function (x) {
        var op = html('option', x[1]);
        op.value = x[0];
        select.appendChild(op);
    });
    select.addEventListener('change', function () { shown.promote = select.value; });
    promo.appendChild(select);
    tools.appendChild(promo);
    //  in 3D, a held piece's squares lit blue and pink (kept on this
    //  device; off, as in a tournament, only the square it's over)
    var hints = html('label', ' '), hintBox = html('input');
    hintBox.type = 'checkbox';
    hintBox.checked = moveHints;
    hintBox.addEventListener('change', function () { window.hubMap.setMoveHints(hintBox.checked); });
    hints.appendChild(hintBox);
    hints.appendChild(document.createTextNode(' In 3D, show where a held piece may go'));
    tools.appendChild(hints);
    panel.appendChild(table);
    panel.appendChild(tools);
    //  its clocks, if it has them, counting down
    var clocks = html('p', '', 'grid-clocks');
    clocks.hidden = true;
    panel.appendChild(clocks);
    //  the game's moves so far, the latest in view
    var moves = html('p', '', 'grid-moves');
    moves.setAttribute('aria-label', 'The moves');
    panel.appendChild(moves);
    shown.board = { caption: caption, cells: cells, files: files, at: at, moves: moves, clocks: clocks };
}
//  a square chosen: a piece to move, or where the one picked goes
function pick(i) {
    var o = state.entities.get(shown.id), squares = o && gridSquares(o);
    if (!squares || !canAct()) { return; }
    var p = shown.picked;
    if (null === p) {
        if (squares[i]) { shown.picked = i; }
    } else if (p === i) {
        shown.picked = null;
    } else if (squares[i] && isWhite(squares[i]) === isWhite(squares[p])) {
        shown.picked = i;
    } else {
        shown.picked = null;
        play(p, i);
    }
    updateObject();
}
//  whether the viewer may act: in the world, where the hub has places
function canAct() { return !!standing() || !zones().length; }
function play(from, to) {
    if (playMove(shown.id, from, to)) { updateObject(); }
}
//  a move on chessboard |id|, from square to square (by index, rank 8
//  first), wherever it's played (its panel, the 3D view's set): the
//  action "move", said as e2e4; whether it was sent
function playMove(id, from, to) {
    if (!canAct()) { return false; }
    var o = state && state.entities.get(id), squares = o && gridSquares(o), a = o && actionOf(o, 'move');
    var text = squares && moveText(squares, from, to, shown && shown.id === id ? shown.promote : undefined);
    if (!text) { return false; }
    var names = Object.keys((a && a.args) || {});
    if (!a || !names.length) {
        if (shown && shown.id === id) { shown.said.textContent = o.title + " doesn't take moves."; } else { setStatus(o.title + " doesn't take moves."); }
        return false;
    }
    var args = {};
    args[names[0]] = text;
    useAction(o, a, args);
    return true;
}
//  a chessboard as a view draws it: its squares (and its FEN), its last
//  move's two, whose turn, its clocks now in words, its players' names; null for an object that isn't
//  one (or has no position yet)
function gridOf(id) {
    var o = state && state.entities.get(id);
    if (!o || !isGrid(o)) { return null; }
    var v = o.values || {};
    return { squares: gridSquares(o), fen: v.board, last: moveSquares(v.lastMove), turn: 'black' === v.turn ? 'black' : 'white', state: v.state || '', clocks: clocksText(v, Date.now()),
        white: 'string' === typeof v.white ? v.white : '', black: 'string' === typeof v.black ? v.black : '' };
}
//  The shown board's clocks, as they stand now
function showClocks() {
    var o = shown && shown.board && state && state.entities.get(shown.id);
    if (!o) { return; }
    var text = clocksText(o.values || {}, Date.now());
    shown.board.clocks.hidden = !text;
    if (shown.board.clocks.textContent !== text) { shown.board.clocks.textContent = text; }
}
setInterval(showClocks, 1000);
//  The panel brought up to date with its object; closed if it's gone
//  A seat's sitters, and the game it's a player's place at (2026-12-21)
function seatWords(o) {
    if (!(o.seats || []).length) { return ''; }
    var inst = o.id.replace(/^built:/, ''), who = [];
    state.presence.forEach(function (x) { if (x.seat && x.seat.thing === inst) { var p = state.entities.get(x.person); who.push(p ? (nameOf(p) || p.label) : 'someone'); } });
    var game = o.plays && state.entities.get(o.plays.game);
    return (who.length ? 'Sitting here: ' + who.join(', ') + '.' : 'No one is sitting here.') +
        (o.plays ? ' A player\u2019s seat at ' + (game ? game.title : 'a game') + ', as ' + o.plays.side + ': sitting here before the game starts takes that seat.' : '');
}
//  What using it by hand does, where it does anything: a light switched, a
//  globe's satellites raised, what it was made to do when used
function handUse(o) {
    if ('built' !== o.type) { return null; }
    if (o.globe && o.orbits) {
        return 'raised' === satHeightsOf(o)
            ? { label: 'True heights', tip: 'Put the satellites back at their true heights, for everyone here (you must be near it)' }
            : { label: 'Raise satellites', tip: 'Raise the satellites so low orbits show, for everyone here; geostationary stays where it is (you must be near it)' };
    }
    var made = (o.reacts || []).some(function (x) { return 'used' === x.on && !x.choice; });
    return 'light' === o.kind || made ? { label: 'light' === o.kind ? 'Switch' : 'Use', tip: 'Use it by hand (you must be near it)' } : null;
}
//  A thing's own choices, as its builder named them (a reaction's choice), and
//  those of a board's object (its actions): each {icon, words, label, does}.
//  An action that asks for something opens its panel, where its form is
function ownChoices(o) {
    if ('built' !== o.type) {
        return (o.actions || []).map(function (a) {
            var asks = Object.keys(a.args || {}).length, said = iconed(a.label || a.name);
            return { icon: said.icon, words: said.words, label: said.words + (WhoSaid[a.who] ? ', ' + WhoSaid[a.who] : ''), page: asks > 0, does: function () { if (asks) { openObject(o.id, true); } else { useAction(o, a, {}); } } };
        });
    }
    var names = [];
    (o.reacts || []).forEach(function (x) { if (x.choice && names.indexOf(x.choice) < 0) { names.push(x.choice); } });
    return names.map(function (n) {
        var said = iconed(n);
        return { icon: said.icon, words: said.words, label: said.words + ' (you must be near it)', does: function () { edit({ op: 'touch', thing: o.id.replace(/^built:/, ''), name: n }, sitSaid); } };
    });
}
//  |name|'s picture, the emoji it begins with, and the rest of it
function iconed(name) {
    var m = /^(\p{Extended_Pictographic}[\u200d\ufe0f\p{Extended_Pictographic}\p{Emoji_Modifier}]*)\s*(.+)$/u.exec(name);
    return m ? { icon: m[1], words: m[2] } : { icon: '◆', words: name };
}
function updateObject() {
    if (!shown) { return; }
    if (shown.iface) { if (state) { updateIface(); } return; }
    if (shown.deck) { if (state) { updateDeck(); } return; }
    var o = state && state.entities.get(shown.id);
    if (!o) { closeObject(); return; }
    //  a built thing: where it is (or who holds it), and what it is
    shown.words.textContent = 'built' === o.type ? [o.said, o.description || '', seatWords(o)].join(' ').trim() : describe(o);
    var squares = gridSquares(o), board = shown.board;
    if (board && squares) {
        var v = o.values || {};
        if (null === shown.turned) {
            //  black at the foot for someone seated at black alone
            var me = state.entities.get(you), name = me ? String(me.label || '').replace(/^@/, '') : '';
            var seat = function (x) { return 'string' === typeof x ? x.replace(/^@/, '') : ''; };
            shown.turned = !!name && seat(v.black) === name && seat(v.white) !== name;
        }
        //  sides are chosen before the first move: after it, greyed
        var started = 'number' === typeof v.moves && v.moves > 0;
        Array.prototype.forEach.call(shown.forms ? shown.forms.querySelectorAll('form[data-action="swap"], form[data-action="random"]') : [], function (f) {
            Array.prototype.forEach.call(f.querySelectorAll('button, input, select'), function (x) { x.disabled = started; });
            f.title = started ? 'Sides are chosen before the first move: reset the board to choose again.' : '';
        });
        var last = moveSquares(v.lastMove);
        board.caption.textContent = 'The board, ' + ('black' === v.turn ? 'black' : 'white') + ' to move' +
            (v.lastMove ? '; the last move ' + v.lastMove : '');
        board.cells.forEach(function (cell, n) {
            var i = board.at(n), c = squares[i], f = i % 8, r = Math.floor(i / 8);
            cell.td.className = ((f + r) % 2 ? 'd' : 'l') + (last.indexOf(i) >= 0 ? ' last' : '') + (shown.picked === i ? ' picked' : '');
            cell.b.textContent = '';
            if (c) {
                var span = html('span', PieceGlyphs[c.toLowerCase()] + '︎', isWhite(c) ? 'w' : 'b');
                span.setAttribute('aria-hidden', 'true');
                cell.b.appendChild(span);
            }
            cell.b.setAttribute('aria-label', squareSaid(squares, i) + (shown.picked === i ? ', picked' : ''));
            if (0 === n % 8) { cell.rank.textContent = String(8 - Math.floor(i / 8)); }
        });
        board.files.forEach(function (th, n) { th.textContent = squareName(board.at(n)).charAt(0); });
        showClocks();
        var said = movesText(v) + ('string' === typeof v.result ? ' ' + v.result : '');
        if (board.moves.textContent !== said) {
            board.moves.textContent = said;
            board.moves.scrollTop = board.moves.scrollHeight;
        }
    }
    //  what can be done with it is for those in the world (who have
    //  the chat open), as the hub's rules say; others only look
    var inWorld = canAct();
    var tuning = 'radio' === o.player ? stationOf(o) : null;
    var said = JSON.stringify([o.actions || [], inWorld, o.globe && o.orbits ? satHeightsOf(o) : 0, o.carry || null, o.heldBy || null, mayPickUp(o), !!o.away, o.reacts || null, o.tool || null, tuning && [o.on, o.tuned, o.playingSince, tuning.here, radio.on, Object.keys(radio.sites).join(','), o.on && tuning.station && !tuning.station.url && trackNow(o, tuning.station) ? trackNow(o, tuning.station).n : null]]);
    if (said !== shown.actions) {
        shown.actions = said;
        while (shown.forms.firstChild) { shown.forms.removeChild(shown.forms.firstChild); }
        //  a built thing that may be carried (10a): picked up, put down,
        //  or sent home by its keepers (the hub says who may)
        //  a globe with satellites (H50): their heights switched for
        //  everyone there, true or raised
        var usable = handUse(o);
        if (inWorld && usable) {
            var urow = html('div', undefined, 'row'), ub0 = html('button', usable.label);
            ub0.type = 'button';
            ub0.title = usable.tip;
            ub0.addEventListener('click', function () {
                edit({ op: 'touch', thing: o.id.replace(/^built:/, '') }, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
            });
            urow.appendChild(ub0);
            shown.forms.appendChild(urow);
        }
        if (inWorld && 'built' === o.type && ownChoices(o).length) {
            var crow = html('div', undefined, 'row');
            ownChoices(o).forEach(function (c) {
                var cb0 = html('button', c.words);
                cb0.type = 'button';
                cb0.title = c.label;
                cb0.addEventListener('click', c.does);
                crow.appendChild(cb0);
            });
            shown.forms.appendChild(crow);
        }
        if (inWorld && 'built' === o.type && (o.carry || o.pickedWith || o.away || (o.figure && o.figure.of === you))) {
            var row = html('div', undefined, 'row'), tid = o.id.replace(/^built:/, '');
            var act = function (label, tip, op) {
                var b = html('button', label);
                b.type = 'button';
                b.title = tip;
                b.addEventListener('click', function () {
                    edit({ op: op, thing: tid }, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
                });
                row.appendChild(b);
            };
            //  a tool held (10d): aimed at a thing, then clicked
            if (o.heldBy === you && o.tool) {
                var aimAt = function (label, tip, aim) {
                    var ub = html('button', label);
                    ub.type = 'button';
                    ub.title = tip;
                    ub.addEventListener('click', function () {
                        useAim = aim();
                        shown.said.textContent = 'Now click (or tap) the thing.';
                        setStatus('Click the thing.');
                        if (state) { draw(); }
                    });
                    row.appendChild(ub);
                };
                if ('paint' === o.tool) {
                    aimAt('Paint', 'With the colour in it: then click (or tap) each thing to paint', function () { return { paint: true, colour: paintNow(o) }; });
                    var pick = html('button', 'Colour…');
                    pick.type = 'button';
                    pick.title = 'Another colour, on its wheel';
                    pick.addEventListener('click', function (e) { e.stopPropagation(); wheelOn(o.id, pick); });
                    row.appendChild(pick);
                } else if ('inflate' === o.tool) {
                    aimAt('Grow…', 'Then click (or tap) the thing to make bigger', function () { return { grow: true }; });
                    aimAt('Shrink…', 'Then click (or tap) the thing to make smaller', function () { return { grow: false }; });
                } else if ('grab' === o.tool) {
                    aimAt('Grab…', 'Then click (or tap) the thing to hold out in front of you; Throw launches it', function () { return {}; });
                } else if ('trace' === o.tool) {
                    aimAt('Trace…', 'Then click (or tap) a thing, a person or the sphere in the wall: its connections shown, straight, in your view (again: hidden)', function () { return { trace: true }; });
                    var cb = html('button', 'Clear traces');
                    cb.type = 'button';
                    cb.title = 'Hide every connection you traced';
                    cb.addEventListener('click', function () { if (view3d && view3d.untrace) { view3d.untrace(); } shown.said.textContent = 'No longer tracing anything.'; });
                    row.appendChild(cb);
                }
            }
            if (o.figure && o.figure.of === you) {
                wearItems(o, sitSaid).slice(0, buildAvail && 'live' === buildAvail.mode ? 2 : 1).forEach(function (x) {
                    var wb = html('button', x.words);
                    wb.type = 'button';
                    wb.title = x.label;
                    wb.addEventListener('click', x.does);
                    row.appendChild(wb);
                });
            }
            if (o.heldBy === you) {
                var pb = html('button', 'Put down');
                pb.type = 'button';
                pb.title = 'Then click (or tap) where to put it; again: at your feet';
                pb.addEventListener('click', function () { putDown(tid, function (r) { shown.said.textContent = String(r.said || ''); }); });
                row.appendChild(pb);
                var tb = html('button', 'Throw');
                tb.type = 'button';
                tb.title = 'Then click (or tap) where to throw it; or hold T and let go, to throw it the way you face';
                tb.addEventListener('click', function () {
                    aimThrow(tid);
                });
                row.appendChild(tb);
            }
            else if (mayPickUp(o)) { act('Pick up', 'Pick it up (you walk over to it if it’s far); one thing at a time', 'take'); }
            if (o.away) { act('Send home', 'Back where it was built (for those who may pick it up, and its keepers: its place’s owners, whoever made it)', 'home'); }
            shown.forms.appendChild(row);
        }
        if ('built' === o.type && o.screen) {
            //  its screen (rain, or a node's): seen over the view, large
            var vrow = html('div', undefined, 'row'), vb = html('button', 'View screen');
            vb.type = 'button';
            vb.title = 'Its screen over the view, live; Esc or a click closes it';
            vb.addEventListener('click', function () { viewScreen(o.id); });
            vrow.appendChild(vb);
            shown.forms.appendChild(vrow);
        }
        if (tuning) {
            //  a radio (resource_node.md §1.2): what it plays, from whose
            //  node; its power and station, for anyone here; and
            //  listening, each one's own choice, saying where it connects
            var st = tuning.station, from = st ? ('hub' === st.of ? 'the hub' : nodeTitle(st.node) + (st.with ? '’s deck' : '’s node')) : '';
            var tn = o.on && st && !st.url ? trackNow(o, st) : null;
            var line = !o.on
                ? 'Off. ' + (tuning.here.length ? tuning.here.length + (1 === tuning.here.length ? ' station' : ' stations') + ' on offer here.' : 'No node offers a station here.')
                : st
                  ? 'Playing ' + st.name + ', from ' + from + (st.playing ? ': ' + st.playing : '') + (false === st.live ? ' (off the air just now)' : '') + '.'
                  : 'On, but no node offers a station here.';
            shown.forms.appendChild(html('p', line));
            if (tn) {
                //  the track now, credited as its licence asks; to keep, where its station lets
                var tp = html('p'), t = tn.track;
                tp.appendChild(document.createTextNode('Now: ' + t.title + ' by ' + t.artist + ' (' + (LicenceNames[t.licence] || t.licence) + ')' + (t.credit ? '. ' + t.credit : '') + ' '));
                if (t.url) { var src = html('a', 'Its page'); src.href = t.url; src.rel = 'noopener noreferrer'; src.target = '_blank'; tp.appendChild(src); tp.appendChild(document.createTextNode(' ')); }
                if (st.download) { var dl = html('a', 'Download'); dl.href = trackUrl(st, t) + '?download'; tp.appendChild(dl); }
                shown.forms.appendChild(tp);
            }
            if (st && st.credit) { shown.forms.appendChild(html('p', st.credit, 'dim')); }
            var rrow = html('div', undefined, 'row'), rid = o.id.replace(/^built:/, '');
            //  listening on this device: an outside station's site sees the
            //  listener (the hub's own tracks don't leave it), so asked first
            var startListening = function () {
                var hosts = sitesToAsk(tuning.here);
                if (hosts.length && !window.confirm('Some stations here play straight from ' + hosts.join(', ') + ', which then sees your address, as any web radio does. Listen?')) { return; }
                hosts.forEach(function (h) { radio.sites[h] = true; });
                keepSites();
                listen(true);
            };
            //  hearing it now: listening, and its station one the hub serves or a site one said yes to
            var hearing = radio.on && !(st && st.url && !radio.sites[hostOf(st.url)]);
            var tune = function (label, tip, m, then) {
                var b = html('button', label);
                b.type = 'button';
                b.title = tip;
                b.addEventListener('click', function () {
                    m.op = 'tune';
                    m.thing = rid;
                    edit(m, function (r) { if (shown) { shown.said.textContent = String(r.said || ''); } });
                    if (then) { then(); }
                });
                rrow.appendChild(b);
            };
            if (inWorld) {
                //  switching it on, one means to hear it too
                tune(o.on ? 'Switch off' : 'Switch on', 'For the whole room' + (o.on ? '' : '; and you hear it'), { on: !o.on }, o.on || hearing ? null : startListening);
                tune('Previous', 'The station before, for the whole room', { step: -1 });
                tune('Next', 'The next station on offer here, for the whole room', { step: 1 });
            }
            var lb = html('button', hearing ? 'Mute (personal)' : 'Listen');
            lb.type = 'button';
            lb.title = hearing ? 'Silence radios on this device only; the room still hears them' : 'Hear the nearest radio playing in the room you’re in, on this device';
            lb.addEventListener('click', function () {
                if (hearing) { listen(false); } else { startListening(); }
                updateObject();
            });
            rrow.appendChild(lb);
            shown.forms.appendChild(rrow);
            //  the yeses kept on this device, to take back
            var kept = Object.keys(radio.sites);
            if (kept.length) {
                var fp = html('p', '', 'dim'), fa = html('a', 'Forget approved stations');
                fa.href = '#';
                fa.title = 'Approved on this device: ' + kept.join(', ') + '. You’ll be asked again before they play.';
                fa.addEventListener('click', function (ev) {
                    ev.preventDefault();
                    radio.sites = {};
                    keepSites();
                    syncRadio();
                    shown.actions = '';
                    updateObject();
                });
                fp.appendChild(fa);
                shown.forms.appendChild(fp);
            }
        }
        if (inWorld && 'built' === o.type && o.takes && !o.draft) {
            var trow = html('div', undefined, 'row'), tb = html('button', 'Go to ' + o.takes.title);
            tb.type = 'button';
            tb.title = 'You walk up to it if you’re not there yet; your Use key by it does too';
            tb.addEventListener('click', function () { send('go', { exit: o.id }); });
            trow.appendChild(tb);
            shown.forms.appendChild(trow);
        }
        if (inWorld && 'built' === o.type && (o.seats || []).length && !o.heldBy) {
            //  a seat (H43 step c): sit on it, or up again
            var srow = html('div', undefined, 'row'), sid = o.id.replace(/^built:/, ''), sat = mySeat();
            var on = !!sat && sat.thing === sid;
            var sb = html('button', on ? 'Stand up' : 'Sit');
            sb.type = 'button';
            sb.title = on ? 'Get up (moving does too)' : 'Sit on its nearest free seat (you walk over to it if it’s far); X, or holding E by it, does too';
            sb.addEventListener('click', function () { if (on) { standUp(); } else { sitOn(sid); } });
            srow.appendChild(sb);
            shown.forms.appendChild(srow);
        }
        if (inWorld) {
            (o.actions || []).forEach(function (a) { shown.forms.appendChild(actionForm(o, a)); });
        } else if ((o.actions || []).length) {
            shown.forms.appendChild(html('p', 'Join the chat to use ' + o.title + ': only those in the world can.', 'dim'));
        }
    }
}

//  Whether someone is walking in the place on view (and so drawn there,
//  not again at a board they are also on)
function walkingHere(personId) {
    var zone = shownZone(), found = false;
    if (!zone || !zone.layout) { return false; }
    state.presence.forEach(function (x) {
        if (x.person === personId && 'world' === x.source && x.place === zone.id && x.at) { found = true; }
    });
    return found;
}
//  The boards in |zone| someone is also on: their names, and where the
//  map draws each
function boardsOf(personId, zone) {
    var out = [];
    state.presence.forEach(function (x) {
        if (x.person !== personId || 'world' === x.source || !/^leaf:/.test(x.place)) { return; }
        var s = zone.layout && zone.layout.spots && zone.layout.spots[x.place];
        if (s) { out.push({ name: x.place.slice(5), at: project(zone, s) }); }
    });
    return out;
}
//  What someone in the shown place stands near, if anything
function nearOf(personId) {
    var zone = shownZone(), found = null;
    state.presence.forEach(function (x) {
        if (x.person === personId && 'world' === x.source && zone && x.place === zone.id && x.near) { found = x.near; }
    });
    return found;
}
//  What |near| (an id in |zone|) is, in a few words
function nearName(zone, near) {
    if (/^exit:/.test(near)) {
        var en = near.slice(5), ex = (zone.exits || []).filter(function (e) { return e.name === en; })[0], et = ex && state.entities.get(ex.to);
        return 'the way ' + en + (et ? ' to ' + nameOf(et) : '');
    }
    if (/^gate:/.test(near)) {
        var g = (zone.gates || []).filter(function (e) { return 'gate:' + e.name === near; })[0], gt = g && state.entities.get(g.to);
        return g ? g.title + (gt && g.to !== zone.id ? ' to ' + nameOf(gt) : '') : 'a gate';
    }
    if (/^portal:/.test(near)) {
        var pt = (zone.portals || []).filter(function (e) { return 'portal:' + e.name === near; })[0];
        return pt ? pt.title : 'a portal';
    }
    var by = state.entities.get(near);
    return by ? (by.label || by.title || nameOf(by)) : 'something';
}
//  The gate whose front |at| is in, across its width and within a few
//  metres of its wall, but higher than its opening, if any
function aboveGate(zone, at) {
    if (!at || !zone.layout) { return null; }
    return (zone.gates || []).filter(function (gt) {
        //  in from its wall, and along it from its middle
        var c = wallSpot(zone, gt.wall, gt.at);
        if (!c) { return false; }
        var off = (c.x - at.x) * c.n.x + (c.z - at.z) * c.n.z;
        var along = (at.x - c.x) * c.t.x + (at.z - c.z) * c.t.z;
        return off >= 0 && off <= 3 && Math.abs(along) <= gt.width / 2 + 1 && (at.y || 0) > gt.height;
    })[0] || null;
}
//  Under the map: what one stands by, and, for a way through, how to
//  go (the use key as bound in Controls)
var byLine = byId('space-by');
function showBy() {
    if (!byLine) { return; }
    if ((aimed() || {}).paint) { byLine.textContent = paintSaid; byLine.hidden = false; return; }
    var mine = state && standing(), zone = shownZone(), near = mine && zone && mine.place === zone.id && mine.near;
    var over = !near && mine && zone && mine.place === zone.id && aboveGate(zone, mine.at);
    if (over) {
        var down = ((controls.keys.down || [])[0] || '').replace(/^Key|^Digit/, '');
        byLine.textContent = 'You’re above ' + over.title + ': its opening is from the floor to ' + over.height + ' m, and you’re at ' +
            (Math.round((mine.at.y || 0) * 10) / 10) + ' m. Go down' + (down ? ' (' + down + ')' : '') + ' to reach it.';
        byLine.hidden = false;
        return;
    }
    var key = ((controls.keys.use || [])[0] || '').replace(/^Key|^Digit/, '');
    //  a thing that takes one somewhere: stood by, or within reach
    var it = near && state.entities.get(near), taker = it && it.takes ? it : near ? null : takerNear();
    if (taker) {
        byLine.textContent = 'You’re by the ' + String(taker.title).replace(/^(the|a|an) /i, '') + '. Press ' + (key || 'your Use key') + ', or your controller’s use button, to go to ' + taker.takes.title + '.';
        byLine.hidden = false;
        return;
    }
    if (!near) { byLine.hidden = true; byLine.textContent = ''; return; }
    var how = /^(exit|gate|portal):/.test(near)
        ? '. Press ' + (key || 'your Use key') + ', or your controller’s use button, to go ' + (/^portal:/.test(near) ? 'in' : 'through') + '.'
        : '.';
    byLine.textContent = 'You’re by ' + nearName(zone, near) + how;
    byLine.hidden = false;
}
//  A spot in a place (metres from its middle, x east, z south) on the
//  map: the place fills it, the same scale both ways
//  Clicks (facing.md, after Minecraft's go and use): a quick click or
//  tap **goes**, turning one to face what it's on and walking there;
//  a **held** click or finger (HoldMs, acted on when it lifts, so a
//  board's window may open), a right-click, or Enter **uses** it: opens
//  its panel, its board, goes through it, or faces someone
var HoldMs = 450;
