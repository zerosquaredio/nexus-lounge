//  Who may build where (hub plan H36, build_building.md decision 1, step
//  2). Each place has owners, and its owners say who builds there:
//
//  - **The hub's own places:** the hub's admins always; the owners the
//    admins name (`owners`, sets of people); and the builders the owners
//    name (`build`), but only those the hub lets be builders at all
//    (`space.building.builders`), so an owner can narrow the hub's rule,
//    never widen it. Kept with the place in the world store, each change
//    a version, and used at once.
//  - **A board's rooms:** its sysop (and, at step 7, the builders its own
//    config names), as its rooms are its records.
//
//  A Bluesky list never gives power over the hub's places (build_groups.md
//  decision 3), so neither field takes one. Building in a place one may
//  not build in is still allowed as a draft only oneself sees (decision
//  6), which needs no rights at all.

import type { HubConfig } from './config.ts';
import { boardActedThrough } from './through_board.ts';
import { parseSet, type GroupPerson, type GroupSet } from './groups.ts';
import { HubError } from './errors.ts';
import { buildSets, resetRuleOf, TextRules, type TextRule } from './world.ts';
import type { WorldStore } from './world_store.ts';

export interface BuildRightsDeps {
    store: WorldStore;
    config: HubConfig;
    inAny: (person: GroupPerson, sets: readonly GroupSet[]) => boolean;
    isAdmin: (did: string) => boolean;
}

export interface PlaceRights {
    id: string;
    title: string;
    owners: string[];
    build: string[];
    //  its moderators (H48 step 4): kick, silence and respawn there
    mods: string[];
    //  what typing may do there (step 5c): all, kits or exact
    rules: TextRule;
    //  when it's reset (step 10c): every so many hours, when empty so many
    //  minutes
    reset: { every?: number; empty?: number };
}

export class BuildRights {
    deps: BuildRightsDeps;

    constructor(deps: BuildRightsDeps) {
        this.deps = deps;
    }

    //  The hub's places, each with its owners and builders, in order
    places(): PlaceRights[] {
        return (this.deps.store.rawPlaces() as Record<string, unknown>[]).map(p => ({
            id: String(p.id),
            title: String(p.title ?? ''),
            owners: Array.isArray(p.owners) ? (p.owners as string[]) : [],
            build: Array.isArray(p.build) ? (p.build as string[]) : [],
            mods: Array.isArray(p.mods) ? (p.mods as string[]) : [],
            rules: TextRules.includes((p.rules as { text?: TextRule } | undefined)?.text as TextRule) ? (p.rules as { text: TextRule }).text : 'all',
            reset: (resetRuleOf(p.reset) ?? {}) as { every?: number; empty?: number },
        }));
    }

    //  |placeId| as one of the hub's places, or null (a board's room, or none)
    hubPlace(placeId: string): PlaceRights | null {
        return this.places().find(p => p.id === placeId) ?? null;
    }

    //  Whether |person| is in one of a place's |sets|. Acting through a
    //  board (through_board.ts), only as what the place gives everyone, or
    //  gives that board: not by their own name or groups
    private named(person: GroupPerson, sets: string[]): boolean {
        const through = boardActedThrough(person.did);
        const given = sets.map(parseSet);
        return this.deps.inAny(
            person,
            through ? given.filter(s => ('board' === s.kind ? s.board === through : 'builtin' === s.kind && ('everyone' === s.group || 'signed-in' === s.group))) : given
        );
    }

    //  Whether |person| owns |placeId|: an admin owns each of the hub's
    //  places; a board's rooms are its sysop's, not the hub's admins'
    owns(person: GroupPerson, placeId: string): boolean {
        const place = this.hubPlace(placeId);
        if (place) {
            return (!!person.did && this.deps.isAdmin(person.did)) || this.named(person, place.owners);
        }
        //  a board's room, BOARD.ROOM: its sysop's
        const dot = placeId.indexOf('.');
        return dot > 0 && this.deps.inAny(person, [parseSet(`board:${placeId.slice(0, dot)}/sysop`)]);
    }

    //  Whether |person| moderates |placeId| (H48 step 4): its owners, and
    //  the moderators they name; on a board's room, its sysops (as owners)
    moderates(person: GroupPerson, placeId: string): boolean {
        if (this.owns(person, placeId)) {
            return true;
        }
        const place = this.hubPlace(placeId);
        return !!place && this.named(person, place.mods);
    }

    //  Whether |person| may build in |placeId| for everyone (not only as a
    //  draft of their own)
    mayBuild(person: GroupPerson, placeId: string): boolean {
        if (this.owns(person, placeId)) {
            return true;
        }
        const place = this.hubPlace(placeId);
        return (
            !!place &&
            this.named(person, place.build) &&
            this.deps.inAny(person, this.deps.config.space.building.builders.map(parseSet))
        );
    }

    //  Whether |person| may build in one of the hub's places, at least
    //  (who may upload their own looks: build_looks_content.md decision 5)
    buildsSomewhere(person: GroupPerson): boolean {
        return this.places().some(p => this.mayBuild(person, p.id));
    }

    //  Whether |person| reviews looks for the library: the admins, and
    //  the curators they name (decision 11)
    curates(person: GroupPerson): boolean {
        return (!!person.did && this.deps.isAdmin(person.did)) || this.deps.inAny(person, this.deps.config.space.building.curators.map(parseSet));
    }

    //  The hub's places |person| owns, an admin's being all of them
    ownedBy(person: GroupPerson): PlaceRights[] {
        return this.places().filter(p => this.owns(person, p.id));
    }

    //  The admins name a place's owners (none: only the admins own it).
    //  Throws saying why not; returns whether it changed
    setOwners(placeId: string, sets: string[], by: string): boolean {
        const checked = buildSets(sets, `${placeId}'s owners`);
        return this.deps.store.setPlaceSets(this.deps.config, placeId, 'owners', checked, by);
    }

    //  What typing may do there (build_building.md step 5c), set by its
    //  owners or the admins; returns whether it changed
    setRules(placeId: string, text: string, by: string): boolean {
        if (!TextRules.includes(text as TextRule)) {
            throw new HubError('usage', `What typing may do is all, kits or exact, not "${text}"`);
        }
        return this.deps.store.setPlaceRules(this.deps.config, placeId, text as TextRule, by);
    }

    //  When it's reset (build_building.md step 10c): every |every| hours
    //  and/or once empty |empty| minutes (0 or none: not), set by its
    //  owners or the admins; returns whether it changed
    setReset(placeId: string, every: number, empty: number, by: string): boolean {
        const rule = { ...(every ? { every } : {}), ...(empty ? { empty } : {}) };
        if (Object.keys(rule).length && !resetRuleOf(rule)) {
            throw new HubError('usage', 'A reset is every 1 to 720 hours, and/or when empty 1 to 1440 minutes');
        }
        return this.deps.store.setPlaceSetting(this.deps.config, placeId, 'reset', Object.keys(rule).length ? rule : undefined, by, 'reset schedule');
    }

    //  Its owners (or the admins) name its moderators (H48 step 4)
    setModerators(placeId: string, sets: string[], by: string): boolean {
        const checked = buildSets(sets, `${placeId}'s moderators`);
        return this.deps.store.setPlaceSets(this.deps.config, placeId, 'mods', checked, by);
    }

    //  Its owners (or the admins) name its builders
    setBuilders(placeId: string, sets: string[], by: string): boolean {
        const checked = buildSets(sets, `${placeId}'s builders`);
        return this.deps.store.setPlaceSets(this.deps.config, placeId, 'build', checked, by);
    }
}

//  Sets as people write them in a form or on the command line: separated
//  by commas, spaces or lines; "none" for none
export function setsFromText(text: string): string[] {
    const words = text
        .split(/[\s,]+/)
        .map(w => w.trim())
        .filter(Boolean);
    return 1 === words.length && 'none' === words[0]!.toLowerCase() ? [] : words;
}
