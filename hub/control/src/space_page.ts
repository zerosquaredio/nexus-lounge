//  The common space on one page: the world's frame (map_page.ts: the bar,
//  the view, and the text panel beside it or over it), with the chat
//  (chat_page.ts) in the text panel, under the place's text. The chat can
//  be popped out into a window of its own (/space/chat), from the menu, and
//  comes back when that window closes.
//
//  The chat waits for "Join": everyone in the room sees who is there, so
//  opening the map doesn't put anyone in it.

import { ChatHint, ChatScriptPath } from './chat_page.ts';
import { mapPane, MapScriptPath } from './map_page.ts';

export const SpaceScriptPath = '/space/space.js';
export const MapPagePath = '/space/map';

//  the chat in the text panel, with the line saying it's away when it is
function chatSection(chatHtml: string): string {
    return `<section class="pane" id="pane-chat" data-pane="chat" aria-labelledby="pane-chat-title">
<h2 id="pane-chat-title" class="sr">Chat</h2>
<div class="pane-body">
${chatHtml}
</div>
<p class="pane-away dim" hidden>The chat is in its own window.
<button type="button" class="small" data-back="chat">Bring it back</button></p>
</section>`;
}

//  listHtml: who is around, from the server; voice: whether the hub has
//  voice in places; chatHtml: the chat pane; panel: muting and reporting
export function spacePageBody(listHtml: string, voice: boolean, chatHtml: string, panel = ''): string {
    const menu = `<h3>Windows</h3><p><a class="pop" href="/space/chat" target="hub-chat" data-pop="chat">The chat in its own window</a></p>`;
    return `${mapPane(listHtml, voice, { side: chatSection(chatHtml), panel, menu, help: ChatHint })}
<p><a href="/me">Your profile</a> · <a href="/">The directory</a></p>
<script src="${MapScriptPath}" defer></script>
<script src="${ChatScriptPath}" defer></script>
<script src="${SpaceScriptPath}" defer></script>`;
}

export const SpaceScript = String.raw`(function () {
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
`;
