//  The page where someone chooses the deck they carry (resource_node.md
//  §1.2): /me/deck, a chooser (chooser_page.ts) of the library's decks,
//  none, or the default.

import { Chooser, creditOf, type Choice } from './chooser_page.ts';
import type { Deck } from './looks.ts';

export const DeckPath = '/me/deck';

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
