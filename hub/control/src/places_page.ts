//  Pages for those who look after places and people (build_voice.md §2f,
//  part 5), each a page of its own beside the map:
//
//  - Your places (/space/places): a panel for each place one has the say
//    over (its owners; a board's sysop its rooms), who is there now, its
//    own sound (room volume, voices off) and whose sound is off there. The
//    hub's admins and moderators have the say over every place, so theirs
//    is All places.
//  - Everyone (/space/everyone): for the hub's admins and moderators,
//    everyone in the common space now and lately, wherever they are, and
//    whose sound is off on the whole hub.
//
//  Both ask the hub every few seconds (their .json), and open the shared
//  person card (moderation_page.ts) from a name, with its powers.

import { pageScript } from './page_script.ts';
import { RoomSoundCss } from './room_sound.ts';

export const PlacesPath = '/space/places';
export const EveryonePath = '/space/everyone';
export const PlacesScriptPath = '/space/places.js';

//  |all|: the viewer has the say over every place (an admin or moderator)
//  |panel|: the person card (moderation_page.ts)
export function placesBody(all: boolean, panel: string): string {
    return `<p>${
        all
            ? "Every place on the hub, as this hub's admin or moderator: who is there now, its sound, and whose sound is off there."
            : 'The places you have the say over: who is there now, its sound, and whose sound is off there.'
    } Press a name for their card. This page follows as people come and go.${all ? ` <a href="${EveryonePath}">Everyone</a> lists everyone, wherever they are.` : ''}</p>
<noscript><p class="warn">This page needs its script.</p></noscript>
<p id="pl-said" role="status" class="dim">Asking the hub…</p>
<section id="pl-mine" aria-label="Your bans in all your places" hidden><h2>Sound off in all your places</h2><ul id="pl-mine-list" class="plain"></ul></section>
<div id="pl-places"></div>
${panel}
${PlacesStyle}
<script src="${PlacesScriptPath}" defer></script>`;
}

export function everyoneBody(panel: string): string {
    return `<p>Everyone in the hub's common space now, and those who left in the last hour, wherever they are. Press a
name for their card: their sound off on the whole hub, sent to the entryway, or kept out of the space for a time.
<a href="${PlacesPath}">All places</a> has each place's own sound.</p>
<noscript><p class="warn">This page needs its script.</p></noscript>
<p id="ev-said" role="status" class="dim">Asking the hub…</p>
<section aria-label="In the space now"><h2>In the space now <span id="ev-count" class="dim"></span></h2><ul id="ev-now" class="people-list"></ul></section>
<section aria-label="Left lately"><h2>Left in the last hour</h2><ul id="ev-lately" class="people-list"></ul></section>
<section aria-label="Sound off on the hub"><h2>Sound off on the whole hub</h2><ul id="ev-bans" class="plain"></ul></section>
<section aria-label="Kept out"><h2>Kept out of the space</h2><ul id="ev-blocks" class="plain"></ul></section>
${panel}
${PlacesStyle}
<script src="${PlacesScriptPath}" defer></script>`;
}

const PlacesStyle = `<style>
.place-card { border: 1px solid var(--line); border-radius: 6px; padding: .5rem .8rem; margin: .75rem 0; max-width: 48rem; }
.place-card h2 { margin: .2rem 0 .4rem; font-size: 1.1rem; }
ul.plain { list-style: none; padding: 0; margin: .3rem 0; }
ul.plain li { margin: .2rem 0; }
ul.plain button, .place-card button { margin-left: .4rem; }
${RoomSoundCss}
</style>`;

export const PlacesScript = pageScript(['room_sound.js', 'places.js']);
