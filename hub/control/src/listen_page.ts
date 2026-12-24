//  The listening page (build_voice.md step 3, decision 3): voice for
//  someone in the world without a view to hear it in, from a BBS's door or
//  the chat. A terminal plays no live sound, so they open this page in a
//  browser beside it, signed in as themselves. It plays the voices of the
//  place they stand in, evenly (no spot to hear them from), and follows
//  them as they move; a Talk switch lets them be heard too, their words
//  written down as on the map (voice/mic_words.js). It asks the hub where
//  they and those near them stand (GET /space/voice/near) every few seconds,
//  and, while listening, for the lines typed there since it last asked,
//  which it speaks (build_voice.md §2e, voice/speak_lines.js).

import { pageScript } from './page_script.ts';

export const ListenPath = '/listen';
export const ListenScriptPath = '/listen.js';
export const NearPath = '/space/voice/near';

//  |panel|: the mute and report panel (moderation_page.ts), opened from
//  the names of those here
export function listenBody(panel = ''): string {
    return `<p>For when you're in the world from a BBS's door or from the chat: keep this page open beside it, and
it plays the voices of the place you stand in, following you as you move. Press <strong>Listen</strong>
to start: browsers play nothing until asked.</p>
<noscript><p class="warn">Listening needs this page's script.</p></noscript>
<p id="listen-where" role="status" class="dim">Finding where you are…</p>
<p><button type="button" id="listen-on" aria-pressed="false">Listen</button>
<button type="button" id="listen-mic" aria-pressed="false" hidden>Talk</button>
<label for="listen-volume">Volume</label> <input id="listen-volume" type="range" min="0" max="1" step="0.05" value="1"></p>
<p id="listen-said" role="status" class="dim"></p>
<section aria-label="People here"><p id="listen-nobody" class="dim" hidden>Nobody else is here.</p><ul id="listen-here" class="people-list"></ul></section>
<p class="hint">Only the nearest few speakers in your place are played. Nothing is recorded. People you muted
aren't played. Whether spoken lines also show in your chat (sound and text, sound only, or text only) is on
<a href="/me#voice">your profile</a>, or <code>/voice</code> in the door or the chat. What people type here is spoken too,
where the hub offers it, unless you turned that off on your profile. Press a name to mute them, or only
their sound, or to report them.</p>
${panel}
<script src="${ListenScriptPath}" defer></script>`;
}

export const ListenScript = pageScript(['listen.js'], { nearPath: NearPath });
