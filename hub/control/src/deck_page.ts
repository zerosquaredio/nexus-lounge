//  The page where someone chooses the deck they carry (resource_node.md
//  §1.2): /me/deck. Its decks on a strip of pictures, each a button that
//  chooses it; with scripts, one picked is shown on a stage first, in 3D
//  (web/deck_choose.js), and chosen with "Carry this one". The same list
//  is meant for a stage in the world later.

import type { Deck } from './looks.ts';

export const DeckPath = '/me/deck';

//  A deck's name for people: its model's own, from its credit ("Sci-fi
//  Tablet by …"), else its name in the library
export function deckTitle(d: Deck): string {
    const text = d.look.credit?.text ?? '';
    const by = text.indexOf(' by ');
    return by > 0 ? text.slice(0, by) : d.name;
}

export const DeckStyle = `#model-viewer canvas { display: block; width: 100%; aspect-ratio: 4 / 3; border: 1px solid var(--line); touch-action: none; background: radial-gradient(circle, #1d1830, #07060c); }
#model-viewer[data-backdrop="light"] canvas { background: radial-gradient(circle, #ffffff, #dcdce4); }
.model-viewer-buttons { display: flex; flex-wrap: wrap; gap: .4rem; margin: .4rem 0; }
.deck-strip { list-style: none; padding: 0; margin: 1rem 0; display: flex; gap: .6rem; overflow-x: auto; scroll-snap-type: x mandatory; padding-bottom: .4rem; }
.deck-strip li { flex: 0 0 9rem; scroll-snap-align: start; }
.deck-strip form { margin: 0; }
.deck-strip button { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: stretch; gap: .3rem; text-align: left; padding: .4rem; }
.deck-strip li.carrying button { outline: 2px solid currentColor; }
.deck-strip button[aria-pressed="true"] { outline: 3px solid var(--link, currentColor); }
.deck-pic { display: block; width: 100%; aspect-ratio: 1; object-fit: contain; background: #111; }
.deck-blank { display: flex; align-items: center; justify-content: center; color: #ccc; font-family: monospace; }
.deck-name { font-weight: bold; }
.deck-words { font-size: .85em; }`;
