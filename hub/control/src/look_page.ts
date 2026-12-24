//  The page where someone chooses the look they wear in 3D (build_board_
//  manifest.md decision 13): /me/look, a chooser (chooser_page.ts) of the
//  looks offered them: chosen for them, the hub's, their confirmed boards'
//  and those the hub offers.

import { Chooser, creditOf, type Choice } from './chooser_page.ts';
import { SimplifiedNote } from './levels.ts';
import type { LookRef } from './looks.ts';

export const LookPath = '/me/look';

export const LookChooser = new Chooser({ path: LookPath, field: 'look', choose: 'Wear this one', chosen: 'You wear this one', current: 'wearing' });

//  What there is to wear: what "choose for me" gives them now, the hub's
//  look (null: the view's plain figure), their boards' and those offered
export interface LookOffers {
    auto: LookRef | null;
    autoFrom: string;
    hub: LookRef | null;
    boards: { name: string; look: LookRef }[];
    offered: { sha256: string; title: string; look: LookRef }[];
}

//  A look as a choice: its picture, its model for the stage, and whose it
//  is (with a note where the hub made a simplified copy)
function shown(look: LookRef | null): Partial<Choice> {
    if (!look) {
        return { blank: 'figure' };
    }
    return {
        ...(look.icon ? { picture: look.icon.url } : {}),
        model: look.url,
        ...creditOf(look, look.low?.hub || look.mid ? SimplifiedNote : ''),
    };
}

//  The choices, in that order; |from| what they chose (Profile.lookFrom)
export function lookChoices(o: LookOffers, from: string | null): Choice[] {
    return [
        { value: 'auto', title: 'Choose for me', words: o.autoFrom, blank: 'auto', ...shown(o.auto), current: null === from },
        { value: 'hub', title: "The hub's look", words: o.hub ? 'the look this hub gives everyone' : 'a plain figure', ...shown(o.hub), current: 'hub' === from },
        ...o.boards.map(b => ({ value: `board:${b.name}`, title: `${b.name}'s look`, words: `the look ${b.name} offers its members`, ...shown(b.look), current: from === `board:${b.name}` })),
        ...o.offered.map(x => ({ value: `offer:${x.sha256}`, title: x.title, words: 'a look this hub offers', ...shown(x.look), current: from === `offer:${x.sha256}` })),
    ];
}
