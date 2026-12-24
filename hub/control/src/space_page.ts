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
import { pageScript } from './page_script.ts';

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

export const SpaceScript = pageScript(['space.js']);
