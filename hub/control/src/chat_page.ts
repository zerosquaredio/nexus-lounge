//  The chat page (hub plan H15): a small IRC client for the one room.
//
//  Places (H23, build_places.md): the room is the one of the place you
//  stand in, and you may join the hub's global channels too. The page
//  follows the live model (its own stream, /space/live) to know the places
//  and who stands where, and takes the world's commands: /look, /go (or an
//  exit's name, as /north), /approach, /who, /use (live objects), /channels, /join, /leave,
//  /me, and #channel to talk on one. Plain text is said in your place.
//
//  People are shown by the DID freeq attaches to each message, turned into a
//  name by the hub, never by the nick, which a client picks for itself. Text
//  from others only ever reaches the page as text.

import { Cp437 } from './ansi.ts';
import { AnsiColours, VgaFontPath } from './art_html.ts';
import { esc } from './html.ts';
import { SimplifiedNote } from './levels.ts';

export { VgaFontPath };

export const ChatScriptPath = '/space/chat.js';
export const MaxLabelLookups = 50;
//  an IRC line has room for about this much text
export const MaxChatMessage = 400;

//  The chat itself, for its own page or beside the map (space_page.ts).
//  wait: join only when asked, not as soon as the page opens
export function chatPane(room: string, wait = false): string {
    return `<style>
.chat { display: grid; grid-template-columns: 1fr 11rem; gap: 1rem; }
.chat-log { height: 26rem; overflow-y: auto; border: 1px solid var(--line); border-radius: 4px; padding: .5rem; overflow-wrap: anywhere; }
.chat-log p { margin: 0 0 .25rem; }
.chat-log time { color: var(--dim); font-size: .8rem; margin-right: .4rem; }
.chat-log strong { color: var(--accent); margin-right: .4rem; }
.chat-log .system { color: var(--dim); font-style: italic; }
.chat-log.quiet .said { display: none; }
.chat-filter label { display: inline; margin: 0; }
.chat-log strong[data-did] { cursor: pointer; }
.chat-people { margin: 0; padding: 0; list-style: none; overflow-wrap: anywhere; font-size: .9rem; }
.chat-say { display: flex; gap: .5rem; margin-top: .5rem; }
.chat-say button { margin-top: 0; }
@media (max-width: 40rem) { .chat { grid-template-columns: 1fr; } .chat-log { height: 20rem; } }
.chat-join button { margin-top: 0; }
.chat-log figure { margin: .2rem 0 .5rem; }
.chat-log figure img { display: block; max-width: 100%; max-height: 14rem; width: auto; height: auto; image-rendering: pixelated; border: 1px solid var(--line); background: #000; }
.chat-log figcaption { color: var(--dim); font-size: .8rem; }
.art-pick { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .5rem; max-height: 16rem; overflow-y: auto; }
.art-pick[hidden] { display: none; }
.art-pick button { margin: 0; padding: .2rem; border-color: var(--line); }
.art-pick img { display: block; width: 8rem; height: auto; image-rendering: pixelated; }
.chat-view label { display: inline; margin: 0; }
.chat-view select { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 4px; }
.chat-log pre { margin: 0; overflow-x: auto; max-width: 100%; }
@font-face { font-family: "Hub VGA"; src: url("${VgaFontPath}") format("woff"); font-display: swap; }
.chat-log pre.ansi { display: inline-block; padding: 2px; background: #000; color: #aaa; border: 1px solid var(--line);
  font: 8px/1 "Hub VGA", ui-monospace, Consolas, monospace; }
.chat-log pre.text { font: 8px/1.15 ui-monospace, Consolas, monospace; }
.chat-log details summary { cursor: pointer; color: var(--accent); font-size: .85rem; }
${AnsiColours}
</style>
<p class="dim"><span id="chat-room">${esc(room)}</span> · <span id="chat-status" role="status">${
        wait ? 'Not in the room' : 'Connecting…'
    }</span><span id="chat-view-wrap" class="chat-view" hidden> · <label>Art as <select id="chat-view">
<option value="pictures">pictures</option><option value="ansi">ANSI</option><option value="text">text</option>
</select></label></span><span class="chat-filter"> · <label title="Hide what people say and type; arrivals, things used and notices stay"><input type="checkbox" id="chat-quiet"> Events only</label></span></p>
<noscript><p class="error">Chat needs JavaScript.</p></noscript>
<p id="chat-join" class="chat-join"${wait ? '' : ' hidden'}><button type="button" id="chat-join-button">Join the chat</button>
<span class="hint">Everyone in the room sees who is there.</span></p>
<p id="chat-leave" class="chat-join" hidden><button type="button" id="chat-leave-button">Leave the chat</button>
<span class="hint">You step out of the world; boards you're on still show you there.</span></p>
<div class="chat" id="chat-pane"${wait ? ' data-wait="1"' : ''}>
<div>
<div id="chat-log" class="chat-log" role="log" aria-label="Messages" tabindex="0"></div>
<form id="chat-say" class="chat-say">
<input type="text" id="chat-text" aria-label="Message" maxlength="${MaxChatMessage}" autocomplete="off" disabled>
<button id="chat-send" disabled>Send</button>
<button type="button" id="chat-art" aria-expanded="false" aria-controls="chat-art-pick" hidden>Art</button>
</form>
<div id="chat-art-pick" class="art-pick" role="group" aria-label="Share a piece of art" hidden></div>
<p id="chat-art-credit" class="hint" hidden>Art as ANSI is drawn in the IBM VGA font from VileR's
<a href="https://int10h.org/oldschool-pc-fonts/" rel="noopener">Ultimate Oldschool PC Font Pack</a> (CC BY-SA 4.0).
<a href="/art">All the art</a></p>
</div>
<aside aria-label="Here"><h2>Here now</h2><ul id="chat-people" class="chat-people"></ul></aside>
</div>`;
}

export const ChatHint = `<p class="hint">Messages aren't kept: the hub holds only the last few, in memory. What you say is heard
in the place you stand in; <code>/help</code> lists the commands for looking around and moving. Everyone in the chat can see
that you are in it, whether or not you are shown as around.</p>`;

//  The chat on its own page. panel: muting and reporting someone
//  (moderation_page.ts)
export function chatPageBody(room: string, panel = ''): string {
    return `${chatPane(room)}
${panel}
${ChatHint}
<p><a href="/space">The whole space</a></p>
<script src="${ChatScriptPath}" defer></script>`;
}

export const ChatScript = String.raw`(function () {
    'use strict';
    var SimplifiedNote = ${JSON.stringify(SimplifiedNote)};
    var byId = function (id) { return document.getElementById(id); };
    var log = byId('chat-log'), status = byId('chat-status'), people = byId('chat-people');
    var form = byId('chat-say'), input = byId('chat-text'), send = byId('chat-send'), roomName = byId('chat-room');
    var labels = {}, waiting = {}, seen = {}, muted = {}, ticket = null, ws = null, retries = 0, stopped = false;
    //  the room of the place you stand in, and the channels you joined (H23)
    var here = null, joined = {};
    var lookupTimer = null, peopleTimer = null, retryTimer = null, MaxLines = 500;
    var pane = byId('chat-pane'), join = byId('chat-join'), joinButton = byId('chat-join-button');
    //  the way out again, where there is a way in (a page that waits to join)
    var leaveP = byId('chat-leave'), leaveButton = byId('chat-leave-button');
    //  each time the chat is started; what an older start is still doing is dropped
    var run = 0, running = false, ended = false;

    //  the text panel's filter: chat and spoken lines hidden, the place's
    //  events and notices kept, remembered in this browser
    var quiet = byId('chat-quiet'), QuietKey = 'hub-chat-quiet';
    if (quiet) {
        try { quiet.checked = '1' === localStorage.getItem(QuietKey); } catch (e) {}
        log.classList.toggle('quiet', quiet.checked);
        quiet.addEventListener('change', function () {
            log.classList.toggle('quiet', quiet.checked);
            try { localStorage.setItem(QuietKey, quiet.checked ? '1' : '0'); } catch (e) {}
            if (!quiet.checked) { log.scrollTop = log.scrollHeight; }
        });
    }

    function setStatus(text) { status.textContent = text; }
    function setOpen(open) {
        input.disabled = !open;
        send.disabled = !open;
        if (open) { input.focus(); }
    }
    function clean(text) {
        return text
            .replace(/\x03\d{0,2}(,\d{1,2})?/g, '')
            .replace(/[\x00-\x1f\x7f-\x9f​-‏‪-‮⁦-⁩]/g, '');
    }
    function shortDid(did) { return did.length > 22 ? did.slice(0, 20) + '…' : did; }
    function nameOf(did) { return labels[did] || shortDid(did); }

    function addLine(node) {
        var atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
        log.appendChild(node);
        while (log.childNodes.length > MaxLines) { log.removeChild(log.firstChild); }
        if (atEnd) { log.scrollTop = log.scrollHeight; }
    }
    function system(text) {
        var p = document.createElement('p');
        p.className = 'system';
        p.textContent = text;
        addLine(p);
    }
    function message(tags, nick, text, channel) {
        if (tags.msgid) {
            if (seen[tags.msgid]) { return; }
            seen[tags.msgid] = true;
        }
        var action = /^\x01ACTION (.*?)\x01?$/.exec(text);
        if (!action && 1 === text.charCodeAt(0)) { return; }
        //  said aloud, written down in the speaker's browser (build_voice.md
        //  §2b): marked, and left out for those who hear voices as sound alone
        var spoken = !!action && /^says aloud, "/.test(action[1]);
        if (spoken && ticket && 'audio' === ticket.hear) { return; }
        var did = tags.account || '';
        //  someone you muted: not shown
        if (did && muted[did]) { return; }
        var p = document.createElement('p');
        p.className = 'said';
        var when = tags.time ? new Date(tags.time) : new Date();
        var time = document.createElement('time');
        if (!isNaN(when)) {
            time.dateTime = when.toISOString();
            time.textContent = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
        var who = document.createElement('strong');
        if (did) {
            who.dataset.did = did;
            who.textContent = nameOf(did);
            lookUp(did);
        } else {
            who.textContent = clean(nick) + ' (unverified)';
        }
        p.appendChild(time);
        if (channel) {
            var ch = document.createElement('span');
            ch.className = 'dim';
            ch.textContent = '[' + channel + '] ';
            p.appendChild(ch);
        }
        p.appendChild(who);
        //  a piece from the hub's art, named by its id: drawn, never fetched
        //  from anywhere else; anything else stays text
        var shared = /^\[art:([0-9a-f]{12})\]/.exec(text), piece = shared && artById[shared[1]];
        if (piece) {
            p.appendChild(document.createTextNode('shares ' + piece.name));
            addLine(p);
            var fig = artFigure(piece);
            fig.classList.add('said');
            addLine(fig);
            return;
        }
        if (spoken) {
            p.className = 'said spoken';
            var mark = document.createElement('span');
            mark.className = 'dim';
            mark.title = 'said aloud';
            mark.textContent = ' \u{1F5E3}';
            p.appendChild(mark);
        }
        p.appendChild(document.createTextNode(clean(action ? '* ' + action[1] : text)));
        addLine(p);
    }

    //  The hub's art (/art.json), if it offers any
    var artById = {}, artItems = [], artButton = byId('chat-art'), artPick = byId('chat-art-pick');

    //  How each person sees it, their own choice, remembered in this browser:
    //  pictures, ANSI drawn as characters, or text. Each is made from one of
    //  the versions the baker makes; nobody else is affected.
    //  the page's theme (page_themes.ts) says how art is drawn unless they chose
    //  otherwise, which is remembered for each view
    var page = document.documentElement.dataset;
    var CP437 = __CP437__, ViewKey = 'hub.chat.artView.' + (page.view || 'hub');
    var view = /^(pictures|ansi|text)$/.test(page.art || '') ? page.art : 'pictures';
    var viewSelect = byId('chat-view'), viewWrap = byId('chat-view-wrap'), fetched = {};
    try {
        var saved = localStorage.getItem(ViewKey);
        if (/^(pictures|ansi|text)$/.test(saved || '')) { view = saved; }
    } catch (e) {}
    viewSelect.value = view;
    viewSelect.addEventListener('change', function () {
        view = viewSelect.value;
        try { localStorage.setItem(ViewKey, view); } catch (e) {}
        log.querySelectorAll('figure[data-art]').forEach(function (fig) {
            if (artById[fig.dataset.art]) { fillArt(fig, artById[fig.dataset.art]); }
        });
    });
    function fetchOnce(url, as) {
        if (!fetched[url]) {
            fetched[url] = fetch(url, { credentials: 'same-origin' }).then(function (r) {
                if (!r.ok) { throw new Error(String(r.status)); }
                return 'text' === as ? r.text() : r.arrayBuffer();
            });
        }
        return fetched[url];
    }
    //  The hub's cleaned ANSI holds nothing but characters, colours (SGR) and
    //  line ends (ansi.ts), so this is all it takes to draw it
    //  The art's width from its SAUCE record, if it has one (character art
    //  keeps it in TInfo1), else 80
    function sauceWidth(bytes) {
        var at = bytes.length - 128;
        if (at < 0 || 'SAUCE00' !== String.fromCharCode.apply(null, bytes.subarray(at, at + 7))) {
            return 80;
        }
        var width = bytes[at + 96] + 256 * bytes[at + 97];
        return 1 === bytes[at + 94] && width > 0 && width <= 160 ? width : 80;
    }
    function drawAnsi(bytes, label) {
        var pre = document.createElement('pre');
        pre.className = 'ansi';
        pre.setAttribute('role', 'img');
        pre.setAttribute('aria-label', label);
        var fg = 7, bg = 0, bold = false, blink = false, run = '';
        //  rows as wide as the art wrap, as on a terminal: when the next
        //  character comes, so a line break straight after one still makes
        //  a single line
        var width = sauceWidth(bytes), column = 0;
        function flush() {
            if (!run) { return; }
            var span = document.createElement('span');
            span.className = 'f' + (fg + (bold ? 8 : 0)) + ' b' + (bg + (blink ? 8 : 0));
            span.textContent = run;
            pre.appendChild(span);
            run = '';
        }
        for (var i = 0; i < bytes.length; i++) {
            var c = bytes[i];
            if (0x1a === c) { break; }
            if (0x1b === c && 0x5b === bytes[i + 1]) {
                var j = i + 2;
                while (j < bytes.length && bytes[j] < 0x40) { j++; }
                if (0x6d === bytes[j]) {
                    flush();
                    String.fromCharCode.apply(null, bytes.subarray(i + 2, j)).split(';').forEach(function (v) {
                        var p = Number(v || 0);
                        if (0 === p) { fg = 7; bg = 0; bold = blink = false; }
                        else if (1 === p) { bold = true; }
                        else if (5 === p) { blink = true; }
                        else if (p >= 30 && p <= 37) { fg = p - 30; }
                        else if (p >= 40 && p <= 47) { bg = p - 40; }
                    });
                }
                i = j;
            } else if (0x0a === c) {
                flush();
                pre.appendChild(document.createTextNode('\n'));
                column = 0;
            } else if (0x0d === c) {
                column = 0;
            } else {
                if (column >= width) {
                    flush();
                    pre.appendChild(document.createTextNode('\n'));
                    column = 0;
                }
                run += c ? CP437[c] : ' ';
                column++;
            }
        }
        flush();
        return pre;
    }
    function fillArt(fig, piece) {
        fig.textContent = '';
        if ('ansi' === view) {
            var wait = document.createElement('p');
            wait.className = 'system';
            wait.textContent = 'Drawing ' + piece.name + '…';
            fig.appendChild(wait);
            fetchOnce(piece.ansi, 'bytes').then(function (buf) {
                if ('ansi' === view && wait.parentNode === fig) {
                    fig.replaceChild(drawAnsi(new Uint8Array(buf), piece.short), wait);
                }
            }, function () { wait.textContent = "Couldn't load " + piece.name + '.'; });
        } else if ('text' === view) {
            var more = document.createElement('details');
            var summary = document.createElement('summary');
            summary.textContent = 'Show it as text';
            more.appendChild(summary);
            more.addEventListener('toggle', function () {
                if (!more.open || more.querySelector('pre') || !piece.text) { return; }
                fetchOnce(piece.text, 'text').then(function (t) {
                    var pre = document.createElement('pre');
                    pre.className = 'text';
                    pre.textContent = t;
                    more.appendChild(pre);
                }, function () {});
            });
            fig.appendChild(more);
        } else {
            var link = document.createElement('a');
            link.href = piece.image.url;
            link.target = '_blank';
            link.rel = 'noopener';
            var img = document.createElement('img');
            img.src = piece.thumb.url;
            img.width = piece.thumb.width;
            img.height = piece.thumb.height;
            img.alt = piece.short;
            link.appendChild(img);
            fig.appendChild(link);
        }
        var cap = document.createElement('figcaption');
        cap.textContent = 'text' === view ? piece.short : piece.name + ' · by ' + piece.credit;
        fig.appendChild(cap);
    }
    function artFigure(piece) {
        var fig = document.createElement('figure');
        fig.dataset.art = piece.id.slice(0, 12);
        fillArt(fig, piece);
        return fig;
    }
    function shareArt(piece) {
        if (!ws || input.disabled) { return; }
        raw('PRIVMSG ' + (here || ticket.room) + ' :[art:' + piece.id.slice(0, 12) + '] ' + piece.name);
        artPick.hidden = true;
        artButton.setAttribute('aria-expanded', 'false');
        input.focus();
    }
    function findArt(name) {
        name = name.toLowerCase();
        return artItems.filter(function (a) { return a.name.toLowerCase() === name; })[0]
            || artItems.filter(function (a) { return 0 === a.name.toLowerCase().indexOf(name); })[0];
    }
    fetch('/art.json', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (lib) {
            if (!lib || !lib.items || !lib.items.length) { return; }
            artItems = lib.items;
            artItems.forEach(function (a) {
                artById[a.id.slice(0, 12)] = a;
                var b = document.createElement('button');
                b.type = 'button';
                b.title = a.name + ', by ' + a.credit;
                var img = document.createElement('img');
                img.src = a.thumb.url;
                img.alt = a.short;
                b.appendChild(img);
                b.addEventListener('click', function () { shareArt(a); });
                artPick.appendChild(b);
            });
            artButton.hidden = false;
            viewWrap.hidden = false;
            byId('chat-art-credit').hidden = false;
        })
        .catch(function () {});
    artButton.addEventListener('click', function () {
        artPick.hidden = !artPick.hidden;
        artButton.setAttribute('aria-expanded', String(!artPick.hidden));
    });

    function lookUp(did) {
        if (labels[did] || waiting[did]) { return; }
        waiting[did] = true;
        if (!lookupTimer) { lookupTimer = setTimeout(refreshPeople, 150); }
    }
    function refreshPeople() {
        lookupTimer = null;
        var query = Object.keys(waiting).slice(0, 50).map(function (d) {
            return 'did=' + encodeURIComponent(d);
        }).join('&');
        fetch('/space/chat/people' + (query ? '?' + query : ''), { credentials: 'same-origin' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
                if (!data) { return; }
                Object.keys(waiting).forEach(function (d) { if (d in data.labels) { delete waiting[d]; } });
                Object.keys(data.labels).forEach(function (d) { labels[d] = data.labels[d]; });
                data.here.forEach(function (p) { labels[p.did] = p.label; });
                (data.muted || []).forEach(hide);
                log.querySelectorAll('strong[data-did]').forEach(function (n) {
                    n.textContent = nameOf(n.dataset.did);
                });
                people.textContent = '';
                //  with places, those in yours
                var mine = placePeople();
                data.here.filter(function (p) { return !mine || mine[p.did]; }).forEach(function (p) {
                    var li = document.createElement('li');
                    if (ticket && p.did !== ticket.did && window.hubWho) {
                        var b = document.createElement('button');
                        b.type = 'button';
                        b.className = 'who';
                        b.title = 'Mute or report';
                        b.textContent = p.label;
                        b.addEventListener('click', function () { window.hubWho.show('person:' + p.did, p.label); });
                        li.appendChild(b);
                    } else {
                        li.textContent = p.label;
                    }
                    people.appendChild(li);
                });
            })
            .catch(function () {});
    }
    //  someone muted: their lines go, and so do any later ones
    function hide(did) {
        muted[did] = true;
        log.querySelectorAll('strong[data-did]').forEach(function (n) {
            if (n.dataset.did === did && n.parentNode) { n.parentNode.remove(); }
        });
    }
    log.addEventListener('click', function (e) {
        var n = e.target.closest ? e.target.closest('strong[data-did]') : null;
        if (n && ticket && n.dataset.did !== ticket.did && window.hubWho) {
            window.hubWho.show('person:' + n.dataset.did, nameOf(n.dataset.did));
        }
    });
    if (window.hubWho) {
        window.hubWho.onMute(function (person, how) {
            //  (their sound alone: still read)
            if (0 !== person.indexOf('person:did:')) { return refreshPeople(); }
            if ('off' === how) { delete muted[person.slice(7)]; }
            else if ('sound' !== how) { hide(person.slice(7)); }
            refreshPeople();
        });
    }
    function soon() {
        clearTimeout(peopleTimer);
        peopleTimer = setTimeout(refreshPeople, 400);
    }

    function parse(line) {
        var out = { tags: {}, nick: '', command: '', params: [] }, rest = line, at;
        if ('@' === rest[0]) {
            at = rest.indexOf(' ');
            rest.slice(1, at).split(';').forEach(function (pair) {
                var eq = pair.indexOf('=');
                if (eq > 0) {
                    out.tags[pair.slice(0, eq)] = pair.slice(eq + 1).replace(/\\(.)/g, function (_, c) {
                        return { ':': ';', s: ' ', r: '\r', n: '\n', '\\': '\\' }[c] || c;
                    });
                }
            });
            rest = rest.slice(at + 1);
        }
        if (':' === rest[0]) {
            at = rest.indexOf(' ');
            out.nick = rest.slice(1, at).split('!')[0];
            rest = rest.slice(at + 1);
        }
        at = ':' === rest[0] ? 0 : rest.indexOf(' :');
        var words = (at < 0 ? rest : rest.slice(0, at)).split(' ').filter(Boolean);
        if (at >= 0) { words.push(rest.slice(at + (0 === at ? 1 : 2))); }
        out.command = (words.shift() || '').toUpperCase();
        out.params = words;
        return out;
    }
    function raw(line) { if (ws && 1 === ws.readyState) { ws.send(line + '\r\n'); } }
    function sameRoom(name) { return (name || '').toLowerCase() === (here || ticket.room).toLowerCase(); }
    function isChannel(name) {
        return (ticket.channels || []).some(function (c) { return c === (name || '').toLowerCase(); });
    }
    function isMe(nick) { return (nick || '').toLowerCase() === ticket.nick.toLowerCase(); }

    function onLine(line) {
        var m = parse(line), p = m.params, last = p[p.length - 1] || '';
        switch (m.command) {
            case 'PING': return raw('PONG :' + last);
            case 'CAP':
                if ('ACK' === (p[1] || '').toUpperCase()) { raw('AUTHENTICATE ATPROTO-CHALLENGE'); }
                return;
            case 'AUTHENTICATE':
                return raw('AUTHENTICATE ' + btoa(JSON.stringify({
                    did: ticket.did, method: 'web-token', signature: ticket.token
                })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
            case '903': return raw('CAP END');
            case '904': case '905': case '906': return setStatus('Could not sign in to chat.');
            case '001': ticket.nick = p[0] || ticket.nick; return raw('JOIN ' + ticket.room);
            case '433': return raw('NICK ' + ticket.nick + '_');
            case 'JOIN':
                if (isMe(m.nick)) {
                    var r = (p[0] || '').toLowerCase();
                    if (isChannel(r)) {
                        joined[r] = true;
                        system('You joined ' + r + '.');
                    } else {
                        //  your place's room: the hub moves you between them
                        var first = !here;
                        here = r;
                        if (first) {
                            retries = 0;
                            setStatus('Connected');
                            setOpen(true);
                            liveStart();
                        }
                    }
                }
                return soon();
            case 'PART':
                if (isMe(m.nick) && joined[(p[0] || '').toLowerCase()]) {
                    delete joined[(p[0] || '').toLowerCase()];
                    system('You left ' + p[0] + '.');
                }
                return soon();
            case 'QUIT': case 'KICK': case 'NICK': return soon();
            case 'PRIVMSG':
                if (sameRoom(p[0])) { message(m.tags, m.nick, last); }
                else if (joined[(p[0] || '').toLowerCase()]) { message(m.tags, m.nick, last, p[0]); }
                return;
            case 'NOTICE':
                if (isMe(p[0]) && !m.nick.includes('.')) { system(clean(last)); }
                return;
        }
        //  not "not registered yet", nor "no message of the day"
        if (/^4\d\d$/.test(m.command) && '451' !== m.command && '422' !== m.command) { system(clean(last)); }
    }

    function retry() {
        if (stopped) { return; }
        var delay = Math.min(30, Math.pow(2, retries++));
        setStatus('Reconnecting…');
        retryTimer = setTimeout(connect, delay * 1000);
    }
    function stop(text) {
        stopped = true;
        ended = true;
        if (leaveP) { leaveP.hidden = true; }
        setOpen(false);
        setStatus(text);
    }
    function connect() {
        retryTimer = null;
        var mine = run;
        fetch('/space/chat/token', { method: 'POST', credentials: 'same-origin' })
            .then(function (r) {
                if (mine !== run) { return; }
                if (401 === r.status) { return stop('Sign in to chat.'); }
                if (403 === r.status) {
                    return r.json().catch(function () { return {}; }).then(function (body) {
                        stop(body.error || 'You are not able to join this room right now.');
                    });
                }
                if (!r.ok) { return retry(); }
                return r.json().then(function (t) { if (mine === run) { open(t); } });
            })
            .catch(function () { if (mine === run) { retry(); } });
    }
    function open(t) {
        ticket = t;
        roomName.textContent = t.room;
        labels[t.did] = t.label;
        ws = new WebSocket(location.origin.replace(/^http/, 'ws') + t.path);
        ws.onopen = function () {
            raw('CAP LS 302');
            raw('NICK ' + t.nick);
            raw('USER chat 0 * :chat');
            raw('CAP REQ :sasl message-tags server-time echo-message account-tag');
        };
        ws.onmessage = function (e) { String(e.data).split(/\r?\n/).filter(Boolean).forEach(onLine); };
        ws.onclose = function () {
            ws = null;
            here = null;
            joined = {};
            setOpen(false);
            people.textContent = '';
            retry();
        };
    }

    //  The live model (live.ts), for the places: kept here so the chat
    //  works on its own page too
    var live = null, liveWs = null, liveBase = null, liveYou = null;
    function liveStart() {
        if (liveWs) { return; }
        liveWs = new WebSocket(location.origin.replace(/^http/, 'ws') + '/space/live');
        var mine = liveWs;
        liveWs.onmessage = function (e) {
            var m;
            try { m = JSON.parse(e.data); } catch (err) { return; }
            if (!m || 1 !== m.version || mine !== liveWs) { return; }
            var kinds = ['entities', 'presence', 'groups', 'links'];
            if (/\.snapshot$/.test(m.$type)) {
                liveBase = m.$type.replace(/\.snapshot$/, '');
                liveYou = m.you;
                live = {};
                kinds.forEach(function (k) { live[k] = new Map(); (m[k] || []).forEach(function (x) { live[k].set(x.id, x); }); });
                showPlace();
            } else if (live && /\.change$/.test(m.$type)) {
                kinds.forEach(function (k) {
                    ((m.put || {})[k] || []).forEach(function (x) { live[k].set(x.id, x); });
                    ((m.remove || {})[k] || []).forEach(function (id) { live[k].delete(id); });
                });
                showPlace();
            } else if (/\.notice$/.test(m.$type) && 'string' === typeof m.text) {
                //  a reply of several lines (a building command's /history), each its own
                m.text.split('\n').slice(0, 20).forEach(function (line) { system(clean(line)); });
            } else if (/\.commands$/.test(m.$type) && Array.isArray(m.commands)) {
                //  the commands the hub reads as typed (build_building.md step 3c): forwarded, and in /help
                hubCommands = m.commands.filter(function (c) { return c && /^[a-z][a-z0-9-]{0,31}$/.test(String(c.name)); }).slice(0, 100);
            } else if (/\.acted$/.test(m.$type) && 'string' === typeof m.text) {
                //  something done to an object here, as it says it (build_object_actions.md §4)
                if (!muted[String(m.by || '').replace(/^person:/, '')]) { system(clean(m.text)); }
            } else if (live && /\.moved$/.test(m.$type)) {
                moved(m);
            }
        };
        liveWs.onclose = function () { if (mine === liveWs) { liveWs = null; } };
    }
    function liveStop() {
        if (liveWs) { var old = liveWs; liveWs = null; old.close(); }
        live = null;
    }
    function liveSend(kind, fields) {
        if (!liveWs || 1 !== liveWs.readyState || !liveBase) { return system('Moving needs the live map; try again in a moment.'); }
        var m = { $type: liveBase + '.' + kind };
        for (var k in fields) { m[k] = fields[k]; }
        liveWs.send(JSON.stringify(m));
    }
    //  where you stand, and what
    function myStanding() {
        var found = null;
        if (live) { live.presence.forEach(function (p) { if (p.person === liveYou && 'world' === p.source) { found = p; } }); }
        return found;
    }
    function zoneOf(id) { var z = live && live.entities.get(id); return z && 'zone' === z.type ? z : null; }
    function myZone() { var s = myStanding(); return s ? zoneOf(s.place) : null; }
    function personLabel(id) { var e = live && live.entities.get(id); return e ? e.label || e.title || e.name : id; }
    function thingName(id) {
        if (!id) { return 'the entrance'; }
        if (/^exit:/.test(id)) { return 'the way ' + id.slice(5); }
        var e = live && live.entities.get(id);
        return e ? (e.label || e.title || e.name) : 'something';
    }
    function inZone(zoneId) {
        var out = [];
        if (live) { live.presence.forEach(function (p) { if (p.place === zoneId && 'world' === p.source) { out.push(p); } }); }
        return out;
    }
    //  the people in your place, by DID, or null without places
    function placePeople() {
        var z = myZone();
        if (!z) { return null; }
        var out = {};
        inZone(z.id).forEach(function (p) { var e = live.entities.get(p.person); if (e && e.did) { out[e.did] = true; } });
        return out;
    }
    var shownZone = null;
    function showPlace() {
        var z = myZone();
        if (z && z.id !== shownZone) {
            shownZone = z.id;
            roomName.textContent = z.title;
            look();
            soon();
        }
    }
    function look(name) {
        var z = myZone();
        if (!z) { return system(live ? "You aren't standing anywhere yet." : 'The places are still loading.'); }
        if (name) {
            var found = findHere(name);
            //  a way out, by the start of its name: where it leads, and its
            //  door's credit
            var want = name.toLowerCase();
            //  a piece of the room's furniture, by the start of its name
            var piece = found ? null : (z.furniture || []).filter(function (x) { return 0 === String(x.name).toLowerCase().indexOf(want); })[0];
            if (piece) {
                system('The ' + piece.name + '.');
                modelCredit('Its model', piece.model);
                return;
            }
            var exit = found ? null : (z.exits || []).filter(function (x) { return 0 === String(x.name).toLowerCase().indexOf(want); })[0];
            if (exit) {
                var to = exit.to && live.entities.get(exit.to);
                system('The way ' + exit.name + (to ? ', to ' + (to.title || to.name || '') : '') + '.');
                modelCredit('Its door', exit.model);
                return;
            }
            if (!found) { return system('Nobody here called ' + name + '.'); }
            var thing = live.entities.get(found);
            if (thing && 'object' === thing.type) { return lookAt(thing); }
            //  something a builder made (building.ts): where it is, in the hub's words, and what it says
            if (thing && 'built' === thing.type) {
                system((thing.draft ? '(draft) ' : '') + thing.said);
                if (thing.description) { system(thing.description); }
                //  a globe with satellites (H50 step 3): day and night now,
                //  and where the space stations are, in the hub's words
                if (thing.globe && thing.orbits) { liveSend('build', { text: '/orbits' }); }
                //  a seat: who sits in it
                if ((thing.seats || []).length) {
                    var sitting = inZone(z.id).filter(function (p) { return p.seat && 'built:' + p.seat.thing === found; }).map(function (p) { return personLabel(p.person); });
                    system(sitting.length ? 'Sitting here: ' + sitting.join(', ') + '.' : 'Nobody is sitting here.');
                }
                return;
            }
            var s = inZone(z.id).filter(function (p) { return p.person === found; })[0];
            system(personLabel(found) + (s && s.seat ? ', sitting on ' + thingName('built:' + s.seat.thing) : s && s.near ? ', by ' + thingName(s.near) : ', at the entrance') + '.');
            //  a portrait a board offers for them (build_members_assets.md): what it shows, and whose it is
            var pic = thing && thing.picture;
            if (pic && pic.credit) {
                system(clean(String((pic.description ? pic.description + ' (' : '(') + pic.credit + ')')).slice(0, 300));
            }
            return;
        }
        system(z.title + (z.description ? ': ' + z.description : ''));
        if (z.sound) { system(soundText(z.sound)); }
        system(z.exits.length ? 'Ways out: ' + z.exits.map(function (x) {
            var to = zoneOf(x.to);
            return x.name + (to ? ' (' + to.title + ')' : '');
        }).join(', ') + '.' : 'No ways out but leaving.');
        var others = inZone(z.id).filter(function (p) { return p.person !== liveYou; });
        system(others.length ? 'Here: ' + others.map(function (p) {
            var pe = live.entities.get(p.person);
            return personLabel(p.person) + (pe && pe.drafting ? ' (building)' : '') + (p.seat ? ' (sitting on ' + thingName('built:' + p.seat.thing) + ')' : p.near ? ' (by ' + (p.near === liveYou ? 'you' : thingName(p.near)) + ')' : '');
        }).join(', ') + '.' : 'Nobody else is here.');
        //  mobs here, by their own line (build_mobs.md §4)
        mobsIn(z.id).forEach(function (e) { system(e.mob.short); });
        //  what builders made here (building.ts), each where it is in the hub's words
        live.entities.forEach(function (e) { if ('built' === e.type && e.zone === z.id) { system((e.draft ? '(draft) ' : '') + e.said); } });
        var boards = [];
        live.entities.forEach(function (e) { if ('leaf' === e.type && e.zone === z.id) { boards.push((e.title || e.name) + (e.online ? '' : ' (offline)')); } });
        if (boards.length) { system('Systems: ' + boards.join(', ') + '. /enter SYSTEM to go in.'); }
        //  gates (build_places_physics.md): "A shimmering ring on the west wall, through to the Garden"
        //  one seen through (an archway, an open door, a window: the
        //  owner's, 2026-12-22) says who and what is there too
        (z.gates || []).forEach(function (g) {
            var to = zoneOf(g.to), window = false === g.pass;
            var line = g.title.charAt(0).toUpperCase() + g.title.slice(1) + ' on the ' + g.wall + ' wall' + (window ? ', a window' : '') + '; through it you can see ' + (to ? to.title : 'somewhere else');
            if (g.see && to) {
                var there = inZone(to.id).map(function (p) { return personLabel(p.person); });
                live.entities.forEach(function (e) { if ('built' === e.type && e.zone === to.id && !e.draft) { there.push(e.title); } });
                line += there.length ? ': ' + there.slice(0, 8).join(', ') + (there.length > 8 ? ' and ' + (there.length - 8) + ' more' : '') : ', nobody there';
            }
            system(line + '.' + (window ? '' : ' /go ' + g.name + ' to go through.'));
        });
        //  how high people are, where it matters
        var me = inZone(z.id).filter(function (p) { return p.person === liveYou; })[0], mine = me && me.at ? me.at.y || 0 : 0;
        inZone(z.id).forEach(function (p) {
            if (p.person === liveYou || !p.at) { return; }
            var d = Math.round(((p.at.y || 0) - mine) * 10) / 10;
            if (Math.abs(d) >= 1) { system(personLabel(p.person) + ' is ' + Math.abs(d) + ' m ' + (d > 0 ? 'above' : 'below') + ' you.'); }
        });
        var portals = (z.portals || []).map(function (x) { return x.title + (x.terminal ? '' : ' (closed)'); });
        if (portals.length) { system('Into other worlds: ' + portals.join(', ') + '. /enter NAME to go in.'); }
    }
    //  Into a text world (build_places.md §5, stage 3): a portal here, or a
    //  board here, by the start of its name; its terminal opens in a new
    //  window, and they walk up to it, to stand by it while away
    function enterWorld(name) {
        var z = myZone(), want = (name || '').toLowerCase(), found = null;
        if (!z) { return system("You aren't standing anywhere yet."); }
        if (!want) { return system('Enter what? /look lists the ways into other worlds here.'); }
        (z.portals || []).forEach(function (x) {
            if (!found && (0 === x.name.indexOf(want) || 0 === x.title.toLowerCase().indexOf(want))) {
                found = { near: 'portal:' + x.name, title: x.title, board: x.board, terminal: x.terminal };
            }
        });
        live.entities.forEach(function (e) {
            if (!found && 'leaf' === e.type && e.zone === z.id &&
                (0 === e.name.indexOf(want) || 0 === String(e.title || '').toLowerCase().indexOf(want))) {
                found = { near: e.id, title: e.title || e.name, board: e.name, terminal: e.online ? e.terminal : null };
            }
        });
        if (!found) { return system('No way into another world called ' + name + ' here.'); }
        if (!found.terminal) { return system(found.title + ' is closed: ' + found.board + ' is offline.'); }
        var win = window.open(found.terminal, 'bbs-' + found.board);
        if (!win) { return system('Your browser stopped ' + found.title + ' opening in a new window.'); }
        liveSend('approach', { near: found.near });
        system('You step into ' + found.title + ', in a new window.');
    }
    function mobsIn(zoneId) {
        var out = [];
        if (live) { live.entities.forEach(function (e) { if ('object' === e.type && e.mob && e.zone === zoneId) { out.push(e); } }); }
        return out;
    }
    //  A model's credit, as its licence asks (https links only), as a line:
    //  "LABEL: TEXT, LICENCE", the hub's simplified copy said (a change to
    //  the work), or its maker's lighter version's own credit
    function modelCredit(label, model) {
        var c = model && model.credit;
        if (!c || 'string' !== typeof c.text) { return; }
        var p = document.createElement('p'), link = function (text, url) {
            if ('string' !== typeof url || !/^https:\/\//.test(url)) { return document.createTextNode(text); }
            var a = document.createElement('a');
            a.textContent = text;
            a.href = url;
            a.rel = 'noopener nofollow ugc';
            a.target = '_blank';
            return a;
        };
        var credit = function (c) {
            p.appendChild(link(c.text, c.url));
            if ('string' === typeof c.licence) {
                p.appendChild(document.createTextNode(', '));
                p.appendChild(link(c.licence, c.licenceUrl));
            }
        };
        p.className = 'system';
        p.appendChild(document.createTextNode(label + ': '));
        credit(c);
        var low = model.low;
        if (low && low.hub) {
            p.appendChild(document.createTextNode('; ' + SimplifiedNote));
        } else if (low && low.credit && 'string' === typeof low.credit.text) {
            p.appendChild(document.createTextNode('; at Low: '));
            credit(low.credit);
        }
        p.appendChild(document.createTextNode('.'));
        addLine(p);
    }
    //  an object looked at: a mob's description, and its values in words
    function lookAt(e) {
        system(e.title + (e.mob ? ': ' + e.mob.long : '.'));
        if (e.mob && e.near) { system('It is by ' + (e.near === liveYou ? 'you' : thingName(e.near)) + '.'); }
        modelCredit('Its model', e.model);
        var fields = e.boardType ? e.boardType.fields : Object.keys(e.values || {}).map(function (k) { return { name: k, label: k }; });
        var words = fields.filter(function (f) { return undefined !== (e.values || {})[f.name]; }).map(function (f) {
            var v = e.values[f.name];
            if (/^\d{4}-\d\d-\d\dT/.test(String(v))) { v = new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
            return f.label + ': ' + String(v) + (f.unit ? ' ' + f.unit : '');
        });
        if (words.length) { system(words.join('; ') + '.'); }
        if ((e.actions || []).length) { system('/use ' + e.title + ' lists what you can do with it.'); }
    }
    //  someone in your place, by the start of their name
    function findHere(name) {
        var z = myZone(), want = name.replace(/^@/, '').toLowerCase(), found = null;
        if (!z) { return null; }
        inZone(z.id).forEach(function (p) {
            var label = personLabel(p.person).replace(/^@/, '').toLowerCase();
            if (p.person !== liveYou && !found && 0 === label.indexOf(want)) { found = p.person; }
        });
        if (!found) {
            live.entities.forEach(function (e) {
                if (!found && ('leaf' === e.type || 'object' === e.type || 'built' === e.type) && e.zone === z.id &&
                    0 === String(e.title || e.name || '').toLowerCase().indexOf(want)) { found = e.id; }
            });
        }
        return found;
    }
    function moved(m) {
        var z = myZone();
        if (!z || m.person === liveYou) { return; }
        if (m.object) { return mobMoved(m, z); }
        var who = personLabel(m.person);
        var fromHere = m.from && m.from.zone === z.id, toHere = m.to && m.to.zone === z.id;
        if (toHere && !fromHere) {
            system(who + (m.from ? ' arrives' + (m.to.near && /^exit:/.test(m.to.near) ? ' from the ' + m.to.near.slice(5) : '') : ' steps in') + '.');
        } else if (fromHere && !toHere) {
            system(who + (m.to ? ' leaves' + (m.exit ? ' by the ' + m.exit : '') : ' steps out') + '.');
        } else if (fromHere && toHere && m.to.near === liveYou) {
            system(who + ' walks up to you.');
        }
    }
    //  a mob coming and going (build_mobs.md §4)
    function mobMoved(m, z) {
        var name = clean(String(m.title || 'Something')).slice(0, 60);
        var fromHere = m.from && m.from.zone === z.id, toHere = m.to && m.to.zone === z.id;
        if (toHere && !fromHere) {
            system(name + (m.from ? ' comes in' + (m.to.near && /^exit:/.test(m.to.near) ? ' from the ' + m.to.near.slice(5) : '') : ' is here') + (m.moderated ? ', sent here' : '') + '.');
        } else if (fromHere && !toHere) {
            system(name + (m.to ? ' goes off' + (m.exit ? ' by the ' + m.exit : '') : ' is gone') + (m.moderated ? ', sent away' : '') + '.');
        } else if (fromHere && toHere && m.to.near === liveYou) {
            system(name + ' comes up to you.');
        } else if (fromHere && toHere && m.to.near && m.to.near !== (m.from && m.from.near)) {
            system(name + ' goes over to ' + thingName(m.to.near) + '.');
        }
    }
    function who() {
        if (!live) { return system('The places are still loading.'); }
        live.entities.forEach(function (z) {
            if ('zone' !== z.type) { return; }
            var people = inZone(z.id).map(function (p) { return personLabel(p.person); });
            system(z.title + ': ' + (people.length ? people.join(', ') : 'nobody'));
        });
    }
    //  Using a live object (build_object_actions.md §4): /use lists those
    //  here, /use NAME its actions, /use NAME ACTION [arg=value ...] does
    //  one; an action that asks first is done by saying it again. The hub
    //  checks who may, and the object's program decides
    var Who = { anyone: 'anyone', here: 'anyone here', near: 'anyone near it', owner: 'its owner', handlers: 'those who look after it' };
    var asked = null;
    function objects() {
        var out = [];
        if (live) { live.entities.forEach(function (e) { if ('object' === e.type && (e.actions || []).length) { out.push(e); } }); }
        return out;
    }
    function useCommand(arg) {
        if (!live) { return system('The places are still loading.'); }
        var words = (arg || '').split(/\s+/).filter(Boolean), all = objects(), z = myZone();
        if (!words.length) {
            var nearby = all.filter(function (e) { return !z || e.zone === z.id; });
            return system(nearby.length ? 'To use: ' + nearby.map(function (e) { return e.title; }).join(', ') + '. /use NAME lists what each does.' : 'Nothing here to use.');
        }
        //  the longest run of words that names an object, by its title's start
        var found = null, rest = [];
        for (var n = words.length; n > 0 && !found; n--) {
            var want = words.slice(0, n).join(' ').toLowerCase();
            all.forEach(function (e) { if (!found && 0 === String(e.title).toLowerCase().indexOf(want)) { found = e; } });
            if (found) { rest = words.slice(n); }
        }
        if (!found) { return system('Nothing to use called ' + words.join(' ') + '.'); }
        if (!rest.length) {
            return system(found.title + ': ' + found.actions.map(function (a) {
                var args = Object.keys(a.args || {});
                return a.name + (args.length ? ' [' + args.map(function (k) { return k + '=…'; }).join(' ') + ']' : '') + ' (' + a.label + ', for ' + (Who[a.who] || a.who) + ')';
            }).join('; ') + '.');
        }
        var action = null, name = rest[0].toLowerCase();
        found.actions.forEach(function (a) { if (a.name === name) { action = a; } });
        if (!action) { return system(found.title + " can't do " + rest[0] + '. /use ' + found.title + ' lists what it does.'); }
        var args = {}, names = Object.keys(action.args || {});
        for (var i = 1; i < rest.length; i++) {
            var eq = rest[i].indexOf('=');
            if (eq > 0) { args[rest[i].slice(0, eq)] = rest[i].slice(eq + 1); }
            else if (1 === names.length) { args[names[0]] = rest.slice(i).join(' '); break; }
            else { return system('Say which: ' + names.map(function (k) { return k + '=…'; }).join(' ') + '.'); }
        }
        var said = found.id + ' ' + JSON.stringify([action.name, args]);
        if (action.confirm && (!asked || asked.said !== said || Date.now() - asked.at > 30000)) {
            asked = { said: said, at: Date.now() };
            return system(action.confirm + ' Say it again to do it.');
        }
        asked = null;
        //  for those standing near it: step up to it first
        var mine = myStanding();
        if ('near' === action.who && mine && mine.near !== found.id && found.zone === mine.place) { liveSend('approach', { near: found.id }); }
        liveSend('use', { object: found.id, action: action.name, args: args });
    }
    //  What one hears of others' voices (build_voice.md §2b): text (their
    //  spoken lines here, no sound), audio (sound, without those lines), or
    //  both; kept on one's profile
    var Hearing = { text: 'as text only', audio: 'as sound only', both: 'as sound and text' };
    //  (and, where the hub speaks typed lines, /voice spoken on|off: whether
    //  others' typed lines are spoken to one, build_voice.md §2e)
    function spokenText(on) {
        return on ? "Others' typed lines are spoken to you while your voice is on. /voice spoken off stops it." : "Others' typed lines aren't spoken to you. /voice spoken on starts it.";
    }
    function voiceCommand(choice) {
        if (!ticket || !('hear' in ticket)) { return system('This hub has no voice.'); }
        var spoken = 'speak' in ticket;
        if (!choice) { return system('You hear voices ' + Hearing[ticket.hear || 'both'] + '. /voice text, /voice audio or /voice both changes it.' + (spoken ? ' ' + spokenText(ticket.speak) : '')); }
        var m = /^spoken(?:\s+(on|off))?$/.exec(choice);
        if (m && spoken) {
            if (!m[1]) { return system(spokenText(ticket.speak)); }
            return fetch('/space/voice/settings', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'speak=' + m[1] })
                .then(function (r) {
                    return r.json().then(function (j) {
                        if (!r.ok) { return system(j.error || 'That did not work; try again.'); }
                        ticket.speak = !!j.speak;
                        system(spokenText(ticket.speak));
                    });
                })
                .catch(function () { system('That did not work; try again.'); });
        }
        if (!Hearing[choice]) { return system('/voice text, /voice audio or /voice both' + (spoken ? '; /voice spoken on or off' : '') + '.'); }
        fetch('/space/voice/settings', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'hear=' + choice })
            .then(function (r) {
                return r.json().then(function (j) {
                    if (!r.ok) { return system(j.error || 'That did not work; try again.'); }
                    ticket.hear = j.hear;
                    system('You hear voices ' + Hearing[j.hear || 'both'] + '.' + ('text' === choice ? ' The map fetches no voices from when you next turn Voice on.' : ''));
                });
            })
            .catch(function () { system('That did not work; try again.'); });
    }
    //  The listening page (build_voice.md step 3): the voices of one's
    //  place, in a tab of their own beside this one
    function listenCommand() {
        if (!ticket || !('hear' in ticket)) { return system('This hub has no voice.'); }
        var opened = window.open('/listen', '_blank');
        system((opened ? 'The listening page opened in a new tab' : 'Open the listening page, ' + location.origin + '/listen,') + ': it plays the voices of the place you stand in, and lets you talk.');
    }
    //  A place's own sound (build_voice.md §2f), for those with the say over
    //  it: /roomsound off, /roomsound on, /roomsound 30 (%), each with an
    //  optional time (1h, 2h, 1d); alone, what it is now
    function roomSoundCommand(arg) {
        if (!ticket || !('hear' in ticket)) { return system('This hub has no voice.'); }
        var words = String(arg || '').toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) {
            var z = myZone();
            return system(z && z.sound ? soundText(z.sound) : 'Voices here are as they are. /roomsound off, /roomsound 30 or /roomsound on changes it, where you have the say.');
        }
        var what = words[0].replace(/%$/, ''), lasting = words[1] || 'forever';
        var fields = { 'for': lasting };
        if ('off' === what) { fields.off = 'yes'; } else if ('on' === what) { fields.volume = '100'; } else if (/^\d{1,3}$/.test(what) && Number(what) <= 100) { fields.volume = what; }
        else { return system('/roomsound off, /roomsound on, or /roomsound 30 (a percentage), then a time if you like: 1h, 2h, 1d.'); }
        fetch('/space/place/sound', { method: 'POST', credentials: 'same-origin', body: new URLSearchParams(fields) })
            .then(function (r) { return r.json().then(function (j) { system(r.ok ? j.said : (j.error || 'That did not work; try again.')); }); })
            .catch(function () { system('That did not work; try again.'); });
    }
    //  Moderation in Resonite's words (hub plan H48): /kick, /ban, /unban,
    //  /silence, /unsilence, /respawn NAME [TIME] [WHY]; the hub reads it
    //  and acts where one has the say, saying what it did
    function moderateCommand(verb, arg) {
        fetch('/space/moderate', { method: 'POST', credentials: 'same-origin', body: new URLSearchParams({ command: verb, text: arg || '' }) })
            .then(function (r) { return r.json().then(function (j) { system(r.ok ? j.said : (j.error || 'That did not work; try again.')); }); })
            .catch(function () { system('That did not work; try again.'); });
    }
    function soundText(s) {
        var until = s.until ? ' until ' + String(s.until).slice(11, 16) + ' UTC' : '';
        return s.off ? 'Voices are off here: text only for now' + until + ' (set by ' + s.by + ').'
            : 'Voices are lowered here to ' + s.volume + '%' + until + ' (set by ' + s.by + ').';
    }
    var Help = 'Say something to be heard here. /look, /look NAME, /go EXIT (or /north), /approach NAME, /face NAME (or /face north...), /mood happy (sad, angry, surprised, relaxed, none), /emoji 👍, /jump (or /jump north, up...), /enter SYSTEM, /who, ' +
        '/use NAME, /channels, /join #CHANNEL, /leave #CHANNEL, #CHANNEL text, /me waves, /art NAME, /voice text|audio|both, /voice spoken on|off, /listen, /roomsound. ' +
        'Where you have the say: /kick NAME, /ban NAME [7d] [why], /unban NAME, /silence NAME [soft] [1h] [why], /unsilence NAME, /respawn NAME, /role NAME spectator|guest|builder|moderator.';
    //  the commands the hub reads as typed, as it last sent them (space.commands)
    var hubCommands = [];
    //  The world's commands; true if it was one
    function command(text) {
        var m = /^\/(\w+)(?:\s+(.*))?$/.exec(text), arg = m && (m[2] || '').trim();
        if (/^#[a-z0-9_-]+\s/i.test(text)) {
            var room = text.split(/\s/)[0].toLowerCase(), said = text.slice(room.length).trim();
            if (!joined[room]) { system(isChannel(room) ? 'Join ' + room + ' first: /join ' + room : 'There is no channel ' + room + '.'); return true; }
            raw('PRIVMSG ' + room + ' :' + said);
            return true;
        }
        if (!m) { return false; }
        var name = m[1].toLowerCase();
        //  the hub's own commands (building): sent as typed, the hub saying what it did; /turn
        //  is the page's own for turning oneself, and goes to the hub only for something else
        if ('turn' !== name && hubCommands.some(function (c) { return c.name === name; })) {
            liveSend('build', { text: text });
            return true;
        }
        switch (name) {
            case 'help':
                system(Help);
                //  the hub's own commands, as it explains them
                if (hubCommands.length) {
                    system('The hub also reads (the building ones where you may build): ' + hubCommands.map(function (c) {
                        return clean(String(c.usage)) + ' (' + clean(String(c.about)) + ('string' === typeof c.map ? '; on the map: ' + clean(c.map) : '') + ')';
                    }).join('; ') + '.');
                }
                return true;
            case 'me': if (arg) { raw('PRIVMSG ' + here + ' :\x01ACTION ' + arg + '\x01'); } return true;
            case 'look': case 'l': look(arg); return true;
            case 'who': case 'users': who(); return true;
            case 'kick': case 'ban': case 'unban': case 'silence': case 'unsilence': case 'respawn': case 'role':
                moderateCommand(name, arg); return true;
            case 'go': if (arg) { liveSend('go', { exit: arg }); } else { system('Go which way?'); } return true;
            case 'use': useCommand(arg); return true;
            case 'enter': enterWorld(arg); return true;
            case 'jump': {
                //  build_places_physics.md: on the spot, or a way (x east, y up, z south)
                var ways = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
                var way = arg ? ways[arg.toLowerCase()] : null;
                if (arg && !way) { system('Jump which way? north, south, east, west, up or down.'); return true; }
                liveSend('jump', way ? { x: way[0], y: way[1], z: way[2] } : {});
                return true;
            }
            case 'approach': case 'near': {
                if (!arg) { liveSend('approach', { near: null }); return true; }
                var found = findHere(arg);
                if (found) { liveSend('approach', { near: found }); } else { system('Nothing here called ' + arg + '.'); }
                return true;
            }
            case 'face': case 'turn': {
                //  facing.md: toward someone or something here, or a way
                var compass = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
                if (!arg) { system('Face whom or which way? /face NAME, or /face north, east...'); return true; }
                var deg = compass[arg.toLowerCase().replace(/[\s-]/g, '')];
                if ('number' === typeof deg) { liveSend('face', { facing: deg }); return true; }
                var toward = findHere(arg);
                if (toward) { liveSend('face', { toward: toward }); return true; }
                //  /turn THING north: turning something a builder made (building.ts)
                if ('turn' === name) { liveSend('build', { text: text }); return true; }
                system('Nothing here called ' + arg + '.');
                return true;
            }

            //  a face or an emoji for a few seconds (build_avatars.md, faces
            //  and the wheel): /mood happy, /mood (none), /emoji 👍
            case 'mood': {
                var moods = ['happy', 'sad', 'angry', 'surprised', 'relaxed'];
                var mood = (arg || 'neutral').toLowerCase();
                if ('none' === mood || 'off' === mood) { mood = 'neutral'; }
                if ('neutral' !== mood && moods.indexOf(mood) < 0) { system('Moods: ' + moods.join(', ') + ', or none.'); return true; }
                liveSend('express', { face: mood });
                return true;
            }
            case 'emoji': {
                var Emoji = ['👍', '👋', '❤️', '😂', '😮', '😢', '😠', '🎉', '❓', '❗', '💤', '🤔'];
                if (Emoji.indexOf(arg) < 0) { system('Emoji: ' + Emoji.join(' ')); return true; }
                liveSend('express', { emoji: arg });
                return true;
            }

            case 'channels':
                system((ticket.channels || []).length ? 'Channels: ' + ticket.channels.map(function (c) { return c + (joined[c] ? ' (joined)' : ''); }).join(', ') : 'This hub has no channels.');
                return true;
            case 'join': case 'leave': {
                var c = (arg || '').toLowerCase();
                if (!isChannel(c)) { system('There is no channel ' + (arg || '') + '. /channels lists them.'); return true; }
                raw(('join' === name ? 'JOIN ' : 'PART ') + c);
                return true;
            }
            case 'art': return false;
            case 'voice': voiceCommand((arg || '').toLowerCase()); return true;
            case 'listen': listenCommand(); return true;
            case 'roomsound': roomSoundCommand(arg); return true;
        }
        //  an exit's name, as /north
        var z = myZone();
        if (z && z.exits.some(function (x) { return 0 === x.name.indexOf(name); })) { liveSend('go', { exit: name }); return true; }
        system('No command /' + name + '. ' + Help);
        return true;
    }
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        var text = clean(input.value).trim();
        if (!text || !ws) { return; }
        //  /art NAME shares a piece; /art alone lists them
        var art = /^\/art(?:\s+(.+))?$/i.exec(text);
        if (art) {
            input.value = '';
            if (!artItems.length) { return system('This hub offers no art.'); }
            if (!art[1]) {
                return system('Art: ' + artItems.map(function (a) { return a.name; }).join(', '));
            }
            var piece = findArt(art[1].trim());
            return piece ? shareArt(piece) : system('No art called ' + art[1].trim() + '.');
        }
        if (new TextEncoder().encode(text).length > 400) { return system('That message is too long.'); }
        if (command(text)) { input.value = ''; return; }
        raw('PRIVMSG ' + (here || ticket.room) + ' :' + text);
        input.value = '';
    });
    //  the room isn't always told at once when someone is cut off
    setInterval(function () { if (ws) { refreshPeople(); } }, 10000);

    //  Joining and leaving, for the page beside the map, which can also pop
    //  the chat out into its own window and back (space_page.ts)
    function start() {
        if (running || ended) { return; }
        running = true;
        stopped = false;
        retries = 0;
        run++;
        if (join) { join.hidden = true; }
        if (leaveP) { leaveP.hidden = false; }
        setStatus('Connecting…');
        connect();
    }
    function leave() {
        if (!running) { return; }
        running = false;
        if (leaveP) { leaveP.hidden = true; }
        stopped = true;
        run++;
        clearTimeout(retryTimer);
        retryTimer = null;
        if (ws) {
            var old = ws;
            ws = null;
            old.onclose = null;
            old.close();
        }
        here = null;
        joined = {};
        liveStop();
        shownZone = null;
        setOpen(false);
        people.textContent = '';
        if (!ended) { setStatus('Not in the room'); }
    }
    if (joinButton) { joinButton.addEventListener('click', start); }
    if (leaveButton) {
        leaveButton.addEventListener('click', function () {
            leave();
            if (join && !ended) { join.hidden = false; }
        });
    }
    window.hubPanes = window.hubPanes || {};
    window.hubPanes.chat = {
        start: start,
        stop: function () {
            leave();
            if (join && !ended) { join.hidden = false; }
        },
        focus: function () { if (!input.disabled) { input.focus(); } },
    };
    if (!pane || !pane.dataset.wait) { start(); }
})();
`.replace('__CP437__', JSON.stringify(Cp437.join('')));
