//  A page to choose one thing from several by looking at them: a stage over
//  a strip (resource_node.md §1.2). Each choice's picture on the strip, the
//  one picked turning in 3D on the stage above, with its words and credit,
//  and a button to choose it (web/chooser.js). Without scripts each picture
//  on the strip is a button that chooses it. Only the one picked loads in
//  3D, so a phone isn't asked for them all. The deck someone carries
//  (/me/deck) and the look they wear (/me/look) are chosen on one; a stage
//  in the world is to read the same choices later. Without a path it only
//  shows them (a node's models, /me/models): no button to choose, and each
//  picture, without scripts, a link to its own page.

import { esc } from './html.ts';
import { ViewerStyle } from './model_files.ts';
import type { LookRef } from './looks.ts';
import type { GalleryShow } from './gallery.ts';

//  One thing to choose: the value its form sends, its name and words, its
//  picture (else a word in its place), its model for the stage, whose it
//  is, and whether it's the one chosen now
export interface Choice {
    value: string;
    title: string;
    words: string;
    picture?: string;
    blank?: string;
    model?: string;
    credit?: string;
    source?: string;
    //  its own page, where only shown (no path)
    open?: string;
    current: boolean;
    //  from a gallery (build_galleries.md): the heading it starts on the
    //  strip, how the stage shows it, and the choices of its options it
    //  starts with (by option name and choice label)
    heading?: { title: string; about?: string };
    show?: GalleryShow;
    preset?: Record<string, string>;
}

//  What a page says: where its form goes and the field it sends; its
//  button ("Carry this one"), what that says of the one chosen now ("You
//  carry this one"), and the word beside it on the strip ("carrying");
//  path null for a page that only shows them
export interface ChooserWords {
    path: string | null;
    field: string;
    choose: string;
    chosen: string;
    current: string;
}

//  A look's credit in a line ("Sci-fi Tablet by hirairmak, CC-BY-4.0"),
//  its source, and a note added (a simplified copy, say)
export function creditOf(look: LookRef, note = ''): { credit?: string; source?: string } {
    const c = look.credit;
    const text = c ? `${c.text}${c.licence ? `, ${c.licence}` : ''}${note ? `; ${note}` : ''}` : note;
    return { ...(text ? { credit: text } : {}), ...(c?.url ? { source: c.url } : {}) };
}

export class Chooser {
    readonly words: ChooserWords;

    constructor(words: ChooserWords) {
        this.words = words;
    }

    //  The page's body: |intro| (HTML) over the stage and the strip;
    //  |options|, what was chosen of the current one's options (a look's:
    //  web/look_options.js), its choices offered under the stage
    page(intro: string, choices: Choice[], back = '<p><a href="/me">Back to your profile</a></p>', options: number[] | null = null): string {
        const w = this.words;
        return `<style>${ChooserStyle}</style>
${intro}
<div id="chooser-stage" data-choose="${esc(w.choose)}" data-chosen="${esc(w.chosen)}"${options ? ` data-options="${options.join(',')}"` : ''} hidden>
<div id="model-viewer"></div>
<p><span id="chooser-about"></span>${choices.map(c => (c.source ? `<span class="chooser-source" data-for="${esc(c.value)}" hidden> (<a href="${esc(c.source)}" rel="nofollow noopener">its source</a>)</span>` : '')).join('')}</p>
<fieldset id="chooser-options" class="chooser-options" hidden><legend>Options</legend><div id="chooser-option-list"></div></fieldset>
${null === w.path ? '' : `<form method="post" action="${esc(w.path)}"><input type="hidden" name="${esc(w.field)}" id="chooser-choice"><input type="hidden" name="options" id="chooser-picks"><button id="chooser-choose">${esc(w.choose)}</button></form>`}
</div>
<h2 class="sr">The choices</h2>
<ul class="chooser-strip">
${choices.map(c => (c.heading ? `<li class="chooser-heading"><h3>${esc(c.heading.title)}</h3>${c.heading.about ? `<p class="dim">${esc(c.heading.about)}</p>` : ''}</li>\n` : '') + this.tile(c)).join('\n')}
</ul>
${back}
<script type="module" src="/web/chooser.js"></script>`;
    }

    //  One choice on the strip: a button that chooses it, or where only
    //  shown, a link to its own page
    private tile(c: Choice): string {
        const w = this.words;
        const picture = c.picture ? `<img class="chooser-pic" src="${esc(c.picture)}" alt="">` : `<span class="chooser-pic chooser-blank">${esc(c.blank ?? 'no picture')}</span>`;
        const data = [
            ` data-title="${esc(c.title)}"`,
            c.model ? ` data-model="${esc(c.model)}"` : '',
            c.credit ? ` data-credit="${esc(c.credit)}"` : '',
            c.current ? ' data-current="true"' : '',
            c.show && Object.keys(c.show).length ? ` data-show="${esc(JSON.stringify(c.show))}"` : '',
            c.preset && Object.keys(c.preset).length ? ` data-preset="${esc(JSON.stringify(c.preset))}"` : '',
        ].join('');
        if (null === w.path) {
            return `<li><a class="chooser-tile" href="${esc(c.open ?? '#')}" data-value="${esc(c.value)}"${data}>${picture}<span class="chooser-name">${esc(c.title)}</span><span class="dim chooser-words">${esc(c.words)}</span></a></li>`;
        }
        return `<li${c.current ? ' class="chosen"' : ''}><form method="post" action="${esc(w.path)}"><input type="hidden" name="${esc(w.field)}" value="${esc(c.value)}"><button${data}>${picture}<span class="chooser-name">${esc(c.title)}${c.current ? ` (${esc(w.current)})` : ''}</span><span class="dim chooser-words">${esc(c.words)}</span></button></form></li>`;
    }
}

export const ChooserStyle = `${ViewerStyle}
.chooser-strip { list-style: none; padding: 0; margin: 1rem 0; display: flex; gap: .6rem; overflow-x: auto; scroll-snap-type: x mandatory; padding-bottom: .4rem; }
.chooser-strip li { flex: 0 0 9rem; scroll-snap-align: start; }
.chooser-strip form { margin: 0; }
.chooser-strip a.chooser-tile { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: stretch; gap: .3rem; padding: .4rem; border: 1px solid var(--line); text-decoration: none; color: inherit; box-sizing: border-box; }
.chooser-strip a.chooser-tile[aria-pressed="true"] { outline: 3px solid var(--accent); }
.chooser-strip button { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: stretch; gap: .3rem; text-align: left; padding: .4rem; }
.chooser-strip li.chosen button { outline: 2px solid currentColor; }
/* the one picked outlined, not filled (the design system fills a pressed
   button, which hid its words) */
.chooser-strip button[aria-pressed="true"], .chooser-strip button[aria-pressed="true"]:hover:not(:disabled) { outline: 3px solid var(--accent); background: var(--surface-2); color: var(--accent); }
.chooser-pic { display: block; width: 100%; aspect-ratio: 1; object-fit: contain; background: #111; }
.chooser-blank { display: flex; align-items: center; justify-content: center; color: #ccc; font-family: monospace; }
.chooser-name { font-weight: bold; }
/* a gallery's heading on the strip, before its models */
.chooser-strip li.chooser-heading { flex: 0 0 7rem; display: flex; flex-direction: column; justify-content: center; padding: 0 var(--s2); border-left: 3px solid var(--accent); }
.chooser-heading h3 { margin: 0; font-size: var(--t-sm); }
.chooser-heading p { margin: var(--s1) 0 0; font-size: var(--t-xs); }
.chooser-options { margin: var(--s2) 0; padding: var(--s2) var(--s3); border: 1px solid var(--line); border-radius: var(--radius); }
.chooser-options[hidden] { display: none; }
.chooser-options legend { padding: 0 var(--s1); color: var(--dim); font-size: var(--t-sm); }
#chooser-option-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: var(--s2) var(--s3); }
#chooser-option-list label { margin: 0; font-size: var(--t-sm); }
#chooser-option-list select { width: 100%; }
.chooser-words { font-size: .85em; }`;
