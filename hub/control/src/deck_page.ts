//  The page where someone chooses the deck they carry (resource_node.md
//  §1.2): /me/deck, a chooser (chooser_page.ts) of the library's decks,
//  none, or the default.

import { Chooser, creditOf, type Choice } from './chooser_page.ts';
import type { Deck } from './looks.ts';
import { type Plug, Plugs } from './profiles.ts';

export const DeckPath = '/me/deck';

//  Where the cable goes in on them, chosen beside the deck on /me
export const PlugPath = '/me/plug';
export const PlugWords: Record<Plug, string> = {
    deck: 'your deck',
    hand: 'your hand',
    ear: 'a port on the side of your neck, behind the ear',
    neck: 'a port at the back of your neck',
    none: 'no cable',
};
export function plugForm(chosen: Plug | null): string {
    const option = (value: string, words: string) => `<option value="${value}"${value === (chosen ?? 'auto') ? ' selected' : ''}>${words}</option>`;
    return `<h3 id="plug">Where you plug in</h3>
<p>While you use a terminal, or another thing its builder gave one, a cable runs to it from you. Everyone in the room sees that you're using it, never what for.</p>
<form method="post" action="${PlugPath}"><label>The cable goes to <select name="plug">${option('auto', 'your deck, or your hand if you carry none')}${Plugs.map(p => option(p, PlugWords[p])).join('')}</select></label> <button>Save</button></form>`;
}

export const DeckChooser = new Chooser({ path: DeckPath, field: 'deck', choose: 'Carry this one', chosen: 'You carry this one', current: 'carrying' });

//  A deck's name for people: its model's own, from its credit ("Sci-fi
//  Tablet by …"), else its name in the library
export function deckTitle(d: Deck): string {
    const text = d.look.credit?.text ?? '';
    const by = text.indexOf(' by ');
    return by > 0 ? text.slice(0, by) : d.name;
}

//  The choices: the default, none, then each deck (hovering ones first);
//  |from| what they chose (Profile.deckFrom)
export function deckChoices(decks: Deck[], from: string | null): Choice[] {
    return [
        { value: 'auto', title: 'Chosen for you', words: 'the first deck of its kind: at your hip where your look has hips, else hovering', blank: 'auto', current: null === from },
        { value: 'none', title: 'None', words: 'carry no deck', blank: 'none', current: 'none' === from },
        ...decks.map(d => ({
            value: d.name,
            title: deckTitle(d),
            words: `${d.words}${d.hip ? ' (hip)' : ' (hovering)'}`,
            ...(d.look.icon ? { picture: d.look.icon.url } : {}),
            model: d.look.url,
            ...creditOf(d.look),
            current: d.name === from,
        })),
    ];
}
