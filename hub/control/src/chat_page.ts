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
import { pageScript } from './page_script.ts';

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

export const ChatScript = pageScript(['chat.js'], { simplifiedNote: SimplifiedNote, cp437: Cp437.join('') });
