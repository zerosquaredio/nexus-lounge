//  The space page's own script (src/space_page.ts)
(function () {
    'use strict';
    var panes = window.hubPanes || {};
    //  the windows popped out: name -> window
    var away = {};
    var sizes = { map: 'width=900,height=760', chat: 'width=760,height=640' };

    function section(name) { return document.getElementById('pane-' + name); }
    function show(name, here) {
        var s = section(name);
        s.querySelector('.pane-body').hidden = !here;
        s.querySelector('.pane-away').hidden = here;
        var pop = document.querySelector('a[data-pop="' + name + '"]');
        if (pop) { pop.hidden = !here; }
    }
    function popOut(name, href) {
        var win = window.open(href, 'hub-' + name, 'popup,' + sizes[name]);
        if (!win) { return false; }
        away[name] = win;
        if (panes[name]) { panes[name].stop(); }
        show(name, false);
        return true;
    }
    function bringBack(name) {
        var win = away[name];
        delete away[name];
        if (win && !win.closed) { win.close(); }
        show(name, true);
        if (panes[name]) { panes[name].start(); }
    }
    document.querySelectorAll('a[data-pop]').forEach(function (a) {
        a.addEventListener('click', function (e) {
            //  if the browser won't open a window, the link opens a tab
            if (popOut(a.dataset.pop, a.href)) { e.preventDefault(); }
            var menu = a.closest('details');
            if (menu) { menu.open = false; }
        });
    });
    document.querySelectorAll('button[data-back]').forEach(function (b) {
        b.addEventListener('click', function () { bringBack(b.dataset.back); });
    });
    //  closing the window brings it back
    setInterval(function () {
        Object.keys(away).forEach(function (name) {
            if (away[name].closed) { bringBack(name); }
        });
    }, 1000);
    //  "Join" by the room on the map: the chat beside it, or its window
    window.hubSpace = {
        joinChat: function () {
            if (away.chat && !away.chat.closed) { away.chat.focus(); return true; }
            if (!panes.chat) { return false; }
            panes.chat.start();
            section('chat').scrollIntoView({ block: 'nearest' });
            panes.chat.focus();
            return true;
        },
    };
})();
