//  The world on a phone: the view has the whole page, and the bar, the
//  text panel and the site's own links are in a drawer, pulled out by its
//  tab: from the bottom upright, from the right sideways. One part of them
//  shows at a time: the chat, the map (beside the 3D view), who and what
//  is here, and the controls (the bar, its menu and the links). They're
//  the page's own, moved in, and put back on a wider screen. It slides
//  over the view; or, with Window ticked, it stays open, whichever part
//  is chosen, and the view has what's left (kept on this device)
var phoneScreen = window.matchMedia ? window.matchMedia('(pointer: coarse) and (max-width: 60rem)') : null;
var drawer = (function () {
    var world = byId('world'), box = byId('drawer'), tab = byId('drawer-tab'), body = byId('drawer-body'), count = byId('drawer-new');
    var bar = world.querySelector('.world-bar'), side = byId('world-side'), main = world.querySelector('.world-main'), menu = byId('world-menu');
    var pin = byId('drawer-pin'), site = document.querySelector('header.page-head .top'), siteHome = site && site.parentNode, pinned = false;
    try { pinned = '1' === localStorage.getItem('hub-drawer-window'); } catch (err) { /* as it starts */ }
    var log = byId('chat-log'), parts = {}, on = false, open = false, part = log ? 'chat' : 'here';
    //  what's said while the chat can't be seen, counted on the tab
    var unread = 0, readAt = 0;
    box.querySelectorAll('[data-part]').forEach(function (b) {
        parts[b.dataset.part] = b;
        b.addEventListener('click', function () { show(b.dataset.part); });
        b.addEventListener('keydown', function (e) {
            var step = 'ArrowRight' === e.key ? 1 : 'ArrowLeft' === e.key ? -1 : 0;
            if (!step) { return; }
            e.preventDefault();
            var all = Object.keys(parts).filter(function (k) { return !parts[k].hidden; });
            var next = all[(all.indexOf(part) + step + all.length) % all.length];
            show(next);
            parts[next].focus();
        });
    });
    function reading() { return !on || (open && 'chat' === part); }
    function draw() {
        if (reading()) { unread = 0; readAt = Date.now(); }
        count.hidden = !unread;
        count.textContent = unread > 99 ? '99+' : String(unread);
        box.hidden = !on;
        box.classList.toggle('open', open);
        world.classList.toggle('windowed', on && open && pinned);
        pin.checked = pinned;
        box.dataset.part = part;
        body.parentNode.hidden = !open;
        tab.setAttribute('aria-expanded', open ? 'true' : 'false');
        tab.setAttribute('aria-label', (open ? 'Close the panel' : 'Open the chat, map, people and controls') + (unread ? ', ' + unread + ' new in the chat' : ''));
        Object.keys(parts).forEach(function (k) {
            parts[k].setAttribute('aria-selected', k === part ? 'true' : 'false');
            parts[k].tabIndex = k === part ? 0 : -1;
        });
        if (on) { menu.open = open && 'controls' === part; }
        if (on && open && 'chat' === part && log) { log.scrollTop = log.scrollHeight; }
    }
    function show(which) {
        if (!on || !parts[which] || parts[which].hidden) { return; }
        part = which;
        open = true;
        draw();
    }
    function close() { if (on && open) { open = false; draw(); } }
    //  put away for the view's sake: not where it leaves the view room
    function putAway() { if (!pinned) { close(); } }
    pin.addEventListener('change', function () {
        pinned = pin.checked;
        try { localStorage.setItem('hub-drawer-window', pinned ? '1' : '0'); } catch (err) { /* this page only */ }
        draw();
    });
    //  |now|: whether the page is laid out so; |map|: whether the map is
    //  beside the view, not the view itself
    function set(now, map) {
        if (parts.map) { parts.map.hidden = !map; }
        if (parts.chat) { parts.chat.hidden = !log; }
        if ('map' === part && !map) { part = log ? 'chat' : 'here'; }
        if (now !== on) {
            on = now;
            //  open to begin with where it stays so, or the chat waits to be joined
            var join = byId('chat-join');
            open = on && (pinned || !!(join && !join.hidden));
            world.classList.toggle('drawn', on);
            if (on) {
                body.appendChild(bar);
                body.appendChild(side);
                if (site) { body.appendChild(site); }
            } else {
                world.insertBefore(bar, world.firstChild);
                main.appendChild(side);
                if (site) { siteHome.appendChild(site); }
                menu.open = false;
            }
        }
        draw();
    }
    if (log && window.MutationObserver) {
        new MutationObserver(function (changes) {
            if (reading()) { return; }
            changes.forEach(function (c) {
                c.addedNodes.forEach(function (n) {
                    //  (not the last few the hub gives again on coming back)
                    var t = n.querySelector && n.classList.contains('said') ? n.querySelector('time') : null;
                    if (t && Date.parse(t.dateTime) > readAt) { unread += 1; }
                });
            });
            draw();
        }).observe(log, { childList: true });
    }
    //  the tab: pressed, or pulled the way the drawer goes
    var pull = null, pulled = false;
    tab.addEventListener('pointerdown', function (e) {
        pulled = false;
        pull = { x: e.clientX, y: e.clientY };
        if (tab.setPointerCapture) { tab.setPointerCapture(e.pointerId); }
    });
    tab.addEventListener('pointermove', function (e) {
        if (!pull) { return; }
        var out = window.innerWidth > window.innerHeight ? pull.x - e.clientX : pull.y - e.clientY;
        if (Math.abs(out) < 24) { return; }
        pull = null;
        pulled = true;
        if (out > 0) { show(part); } else { close(); }
    });
    ['pointerup', 'pointercancel'].forEach(function (k) { tab.addEventListener(k, function () { pull = null; }); });
    tab.addEventListener('click', function () {
        if (pulled) { pulled = false; return; }
        if (open) { close(); } else { show(part); }
    });
    //  what takes one back to the view puts the drawer away
    body.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('button') : null;
        if (b && ('build-btn' === b.id || 'face-open' === b.id || b.closest('#space-places'))) { putAway(); }
    });
    box.addEventListener('keydown', function (e) {
        if ('Escape' === e.key && on && open && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close(); focusView(); }
    });
    //  the keyboard on the screen covers the page's foot: above it
    var seen = window.visualViewport;
    function fit() {
        var under = on && seen && seen.scale < 1.05 ? Math.max(0, window.innerHeight - seen.height - seen.offsetTop) : 0;
        box.style.setProperty('--under', Math.round(under) + 'px');
    }
    if (seen) { seen.addEventListener('resize', fit); seen.addEventListener('scroll', fit); }
    return { set: set, show: show, close: putAway, on: function () { return on; } };
})();
