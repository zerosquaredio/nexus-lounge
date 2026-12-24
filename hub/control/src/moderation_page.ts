//  Muting and reporting from the hub's pages (hub plan H18): a small panel
//  for one person, opened from the map or the chat. Muting hides them from
//  you alone; a report goes to the hub's admin with what was said in the
//  room in the last few minutes. Names only ever reach the page as text.
//
//  The people panel and a person's card (build_voice.md §2f, part 2): the
//  panel is a list of people as buttons (hubPeople.render), each opening
//  their card (hubWho.show): their picture, name and where they are, how
//  loud they are for you, muting them or their sound, reporting them, and
//  an owner's or admin's powers. Shared by the map, the chat and the
//  listening page, so they look and work alike (H44).

import { limitText, limitWord, type HubPowers } from './hub_powers.ts';
import { esc } from './html.ts';
import { pageScript } from './page_script.ts';

export const WhoScriptPath = '/space/who.js';

//  |owner|: the board whose rooms the viewer is the sysop of, if any: its
//  sysop may send someone out of them, and keep them out
//  (build_board_places.md §1.6)
//  |hub|: what the viewer may do on the whole hub (hub_powers.ts): the
//  admins everything; those hub.json names (by default its moderators)
//  sending out and respawning, banning from the common space, each as far
//  as it gives them
//  |voice|: the hub has voice, so their sound alone may be muted
//  (build_voice.md §2f): not heard, their words still shown
//  |keepOut|: the viewer may keep people out of |owner|'s rooms (its
//  sysops), not only send them out (those given room rights)
//  |place|: the viewer owns or moderates one of the hub's places (H48
//  steps 4 and 5): there, they kick and respawn; an owner also keeps
//  people out of all their places
export function whoPanel(
    reportMinutes: number,
    owner: string | null = null,
    hub: HubPowers | null = null,
    voice = false,
    keepOut = true,
    place: 'owner' | 'mod' | null = null
): string {
    const board = owner?.replace(/[^a-z0-9-]/g, '') ?? '';
    //  the times one may choose, up to |limit| (null: for good too)
    const lasting = (id: string, limit: number | null = null) => {
        const times: [string, string, number | null][] = [['1h', 'for an hour', 3_600_000], ['1d', 'for a day', 86_400_000], ['7d', 'for a week', 604_800_000], ['forever', 'for good', null]];
        const fit = times.filter(([, , ms]) => null === limit || (null !== ms && ms <= limit));
        const options = fit.length ? fit : [[limitWord(limit), `for ${limitText(limit)}`, limit] as [string, string, number | null]];
        const chosen = options.some(([w]) => '1d' === w) ? '1d' : options[0]![0];
        return `<label for="${id}" class="sr">For how long</label> <select id="${id}">
${options.map(([w, text]) => `<option value="${w}"${w === chosen ? ' selected' : ''}>${text}</option>`).join('')}</select>`;
    };
    const own = owner
        ? `<section id="who-owner" class="who-group"><h3>In ${board}'s rooms</h3>
<p><button type="button" id="who-out" class="danger small" data-sure="Send them out?">Send out</button>
${
              keepOut
                  ? `${lasting('who-for')}
<button type="button" id="who-block" class="danger small" data-sure="Keep them out?">Keep out</button>
<button type="button" id="who-unblock" class="small">Let back in</button></p>
<p><a href="/space/reports">Reports in your rooms</a>`
                  : ''
          }</p></section>`
        : '';
    //  in Resonite's words (H48): kick, respawn, ban, unban
    const hubAdmin =
        hub && (hub.kick || undefined !== hub.ban)
            ? `<section id="who-admin" class="who-group"><h3>As this hub's ${esc(hub.title)}</h3>
${
    hub.kick
        ? `<p><button type="button" id="who-a-out" class="danger small" data-sure="Send them to the entryway?">Kick to the entryway</button>
<button type="button" id="who-a-respawn" class="small" data-sure="Put them back where one comes in?">Respawn</button></p>`
        : ''
}${
                  undefined !== hub.ban
                      ? `<p>${lasting('who-a-for', hub.ban)}
<button type="button" id="who-a-block" class="danger small" data-sure="Ban them from the space?">Ban from the space</button>
<button type="button" id="who-a-unblock" class="small">Unban</button></p>
<p><button type="button" id="who-a-spectator" class="small" data-sure="Let them look and play, but not build?">Spectator</button>
<button type="button" id="who-a-guest" class="small">Guest again</button></p>`
                      : ''
              }</section>`
            : '';
    //  where they stand, in a place one owns or moderates (H48): sent as the
    //  typed commands are, so the hub reads both alike
    const placeSay = place
        ? `<section id="who-place" class="who-group"><h3>In your places</h3>
<p><button type="button" id="who-p-kick" class="danger small" data-sure="Send them to the entryway?">Kick to the entryway</button>
<button type="button" id="who-p-respawn" class="small" data-sure="Put them back where one comes in?">Respawn</button></p>${
              'owner' === place
                  ? `
<p>${lasting('who-p-for')}
<button type="button" id="who-p-ban" class="danger small" data-sure="Keep them out of all your places?">Keep out of your places</button>
<button type="button" id="who-p-unban" class="small">Let back in</button></p>
<p><button type="button" id="who-p-spectator" class="small" data-sure="Let them look and play in your places, but not build?">Spectator in your places</button>
<button type="button" id="who-p-guest" class="small">Guest again</button></p>`
                  : ''
          }</section>`
        : '';
    return `<style>
.who-panel { position: fixed; z-index: 70; width: min(24rem, calc(100vw - 16px)); max-height: min(80vh, 40rem); overflow-y: auto;
  padding: var(--s3) var(--s4); background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius);
  box-shadow: 0 8px 28px rgb(0 0 0 / .4); }
.who-panel[hidden] { display: none; }
.who-panel p { margin: var(--s2) 0; }
.who-panel textarea { width: 100%; box-sizing: border-box; }
.who-panel label { display: inline; margin: 0; }
.who-head { display: flex; align-items: center; gap: var(--s3); }
.who-head .who-names { flex: 1; min-width: 0; }
.who-head .who-names h2 { display: block; margin: 0; font: inherit; font-weight: 700; color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.who-group { border-top: 1px solid var(--line); margin-top: var(--s3); padding-top: var(--s2); }
.who-group > h3, .who-group > summary { margin: 0 0 var(--s1); font-size: var(--t-sm); color: var(--dim); }
.who-group > summary { cursor: pointer; }
.who-group .hint { margin: var(--s1) 0 0; font-size: var(--t-xs); }
.who-vol { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
.who-vol input { flex: 1; min-width: 8rem; }
.who-acts { display: flex; flex-wrap: wrap; gap: var(--s2); }
.who-panel select, .who-panel input:not([type=range]) { padding: var(--s1) var(--s2); font-size: var(--t-sm); }
.who-panel button.armed { background: var(--danger); color: var(--bg); }
.who-said:empty { display: none; }
/* a phone: a sheet along the bottom */
@media (max-width: 40rem) {
  .who-panel { left: 0 !important; right: 0; top: auto !important; bottom: 0 !important; width: auto; max-height: 75vh; border-radius: var(--radius) var(--radius) 0 0; }
}
.av { width: 1.7rem; height: 1.7rem; border-radius: 50%; flex: none; object-fit: cover; display: inline-grid; place-items: center;
  background: var(--line); color: var(--fg); font-size: .85rem; font-weight: bold; text-transform: uppercase; }
.av.big { width: 3rem; height: 3rem; font-size: 1.3rem; }
button.who { background: none; border: 0; padding: 0; margin: 0; color: inherit; font: inherit; cursor: pointer;
  text-decoration: underline dotted; }
.people-list { list-style: none; margin: .3rem 0 .6rem; padding: 0; display: flex; flex-wrap: wrap; gap: .35rem; }
.person { display: inline-flex; align-items: center; gap: .45rem; margin: 0; padding: .15rem .65rem .15rem .2rem; border: 1px solid var(--line);
  border-radius: 999px; background: none; color: inherit; font: inherit; cursor: pointer; }
button.person:hover, button.person:focus-visible { border-color: var(--accent); }
.person.speaking { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.person.you { cursor: default; border-style: dashed; }
.person .mark { color: var(--dim); font-size: .8em; }
</style>
<div id="who-panel" class="who-panel" role="dialog" aria-labelledby="who-name" hidden>
<div class="who-head"><span id="who-av" class="av big" aria-hidden="true"></span>
<div class="who-names"><h2 id="who-name"></h2><span id="who-sub" class="dim"></span></div>
<button type="button" id="who-close" class="small subtle">Close</button></div>
<section class="who-group"><h3>For you</h3>
${voice ? '<p class="who-vol"><label for="who-volume">Their volume</label> <input id="who-volume" type="range" min="0" max="2" step="0.05" value="1"> <span id="who-volume-said" class="dim">100%</span></p>\n' : ''}<p class="who-acts">${voice ? '<button type="button" id="who-hush" class="small" aria-pressed="false" title="Not heard; what they type or say is still shown. Press again to hear them">Mute their sound</button> ' : ''}<button type="button" id="who-mute" class="small" aria-pressed="false" title="Hidden from you, here and in BBS doors. Press again to show them">Hide them</button></p>
<p class="hint">Only you: they aren't told.${voice ? ' Muting their sound stops you hearing them; hiding them hides them and what they say.' : ' Hiding them hides them and what they say.'} Press again to undo (or on your profile).</p>
</section>
${voice ? `<section id="who-sound" class="who-group" hidden><h3>For everyone</h3>
<p id="who-sound-bans"></p>
<div id="who-sound-set"><p>Turn their sound off for everyone (they still hear, and type):</p>
<p class="who-acts"><button type="button" class="who-s danger small" data-scope="here" data-sure="Off for everyone here?" hidden>Here</button>
<button type="button" class="who-s danger small" data-scope="mine" data-sure="Off in all your places?" hidden>In all your places</button>
<button type="button" class="who-s danger small" data-scope="hub" data-sure="Off on the whole hub?" hidden>On the whole hub</button></p>
<p><label for="who-s-for" class="sr">For how long</label><select id="who-s-for"><option value="1h">for an hour</option><option value="1d">for a day</option><option value="7d">for a week</option><option value="forever" selected>until lifted</option></select>
<label for="who-s-why" class="sr">Why (they're told)</label> <input id="who-s-why" maxlength="300" placeholder="Why (they're told)"></p></div>
</section>
` : ''}${own}
${placeSay}
${hubAdmin}
<details class="who-group" id="who-report-box"><summary>Report them to this hub's admin</summary>
<form id="who-report"><label for="who-note" class="sr">What happened</label>
<textarea id="who-note" maxlength="1000" rows="3" required placeholder="What happened"></textarea>
<button class="small">Send report</button>
<p class="hint">With what was said in the chat room in the last ${reportMinutes} minutes.</p></form></details>
<p id="who-said" class="who-said notice" role="status"></p>
</div>
<script src="${WhoScriptPath}" defer></script>`;
}

export const WhoScript = pageScript(['who.js']);
