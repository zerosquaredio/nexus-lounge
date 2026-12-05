//  A MUD as a system of its own (build_headed_leaves.md): the one place the
//  hub makes for it, its entrance, behind a door in one of the hub's
//  places, with the one portal into it. A board's rooms come from the
//  board's records; a MUD reports none, so the hub draws this one from
//  what its sysop set (registry.entrance).

import { placeIdOf, roomOf, WayOut } from './board_places.ts';
import type { MudEntrance } from './registry.ts';
import { DefaultSize } from './space.ts';
import type { Place } from './world.ts';

export const EntranceId = 'entrance';

//  The entrance as a place: owned by the MUD, its way out to |host|, no
//  visiting mobs (the MUD has none of its own here)
export function entrancePlace(e: MudEntrance, host: string): Place {
    const id = placeIdOf(e.name, EntranceId);
    return {
        id,
        title: e.title,
        description: e.description,
        room: roomOf(id),
        exits: [{ name: WayOut, to: host }],
        entry: false,
        mobs: { visitors: 'none', max: 0 },
        size: { ...DefaultSize },
        spots: {},
        owner: e.name,
        portals: [{ name: e.portal, title: e.title, description: e.description, board: e.name }],
    };
}
