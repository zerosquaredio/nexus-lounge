//  The arcade (build_hub_areas.md): games played at a terminal in a place,
//  each in a sandboxed frame in the player's own browser (view_packages.ts:
//  a package's own files, no network), its picture cast to a screen on the
//  wall for everyone there (web/space_casts.js, through the voice server).
//
//  A built thing holds a game (its arcade fact) and may cast to another
//  thing's screen (casts). One person plays at a terminal at a time, and
//  holds one terminal at a time: here is who, and nothing else is kept. A
//  terminal is held while they stand in its place and their page says it's
//  still playing.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ViewPackage } from './view_packages.ts';
import { GameBridge, ViewPackages, ViewPath } from './view_packages.ts';

const Root = join(dirname(fileURLToPath(import.meta.url)), '..');

//  The hub's own games, and those its admin put beside its database, read
//  into |views| (a folder that isn't there holds none)
export const addedGames = (database: string): string => join(dirname(database), 'games');
export function loadHubGames(views: ViewPackages, added?: string): ViewPackages {
    const bridge = readFileSync(join(Root, 'games', GameBridge));
    //  what plays a story file (Zork's): a game's folder needs only the file,
    //  named in its game.json as its story, and a picture
    const player = new Map(['index.html', 'screen.js', 'zmachine.js'].map(f => [f, readFileSync(join(Root, 'story', f))]));
    for (const dir of [join(Root, 'games'), ...(added ? [added] : [])]) {
        views.loadGames(dir, bridge, player);
    }
    return views;
}

//  how near one stands to a terminal to play at it, in metres (from its
//  middle; a step more than the page asks, as one may be moving)
export const PlayReach = 3.5;
//  how often the player's page says they're still playing, and how long
//  without it a terminal is held for
export const KeepMs = 15_000;
export const LapseMs = 45_000;

//  What a built thing's arcade fact is in the live model
export interface ArcadeView {
    game: string;
    title: string;
    //  the game's page, its still picture (shown while nobody plays), and
    //  who made it; none of them where the hub no longer has the game
    url?: string;
    picture?: string;
    words?: string;
    credit?: string;
    //  the thing whose screen it's cast to
    casts?: string;
    //  whether someone plays now, and who (left out for those who muted them)
    busy?: true;
    player?: string;
}

export interface Turn {
    thing: string;
    place: string;
    did: string;
    since: number;
    kept: number;
}

export class Arcade {
    //  by the terminal's id
    readonly turns = new Map<string, Turn>();
    private readonly packages: Pick<ViewPackages, 'games'>;
    private readonly now: () => number;

    constructor(packages: Pick<ViewPackages, 'games'>, now: () => number = Date.now) {
        this.packages = packages;
        this.now = now;
    }

    game(name: string): ViewPackage | null {
        return this.packages.games().get(name) ?? null;
    }

    //  The games a terminal may hold, by name
    names(): string[] {
        return [...this.packages.games().keys()].sort();
    }

    view(thing: string, game: string, casts: string | null): ArcadeView {
        const p = this.game(game);
        const turn = this.holding(thing);
        const at = p ? `${ViewPath}${p.hash}/` : '';
        return {
            game,
            title: p?.manifest.name ?? game,
            ...(p ? { url: `${at}${p.manifest.entry}`, words: p.manifest.words } : {}),
            ...(p?.manifest.picture ? { picture: `${at}${p.manifest.picture}` } : {}),
            ...(p?.manifest.credit ? { credit: p.manifest.credit } : {}),
            ...(casts ? { casts } : {}),
            ...(turn ? { busy: true as const, player: `person:${turn.did}` } : {}),
        };
    }

    //  Who holds |thing| now, if anyone does still
    holding(thing: string): Turn | null {
        const t = this.turns.get(thing);
        return t && this.now() - t.kept < LapseMs ? t : null;
    }

    //  The terminal |did| holds now
    of(did: string): Turn | null {
        return [...this.turns.values()].find(t => t.did === did && this.holding(t.thing)) ?? null;
    }

    //  |did| takes |thing|, letting go of any other: false, someone else has it
    take(did: string, thing: string, place: string): boolean {
        const held = this.holding(thing);
        if (held && held.did !== did) {
            return false;
        }
        this.leave(did);
        this.turns.set(thing, { thing, place, did, since: this.now(), kept: this.now() });
        return true;
    }

    //  Still playing: false, they no longer hold one
    keep(did: string): boolean {
        const t = this.of(did);
        if (t) {
            t.kept = this.now();
        }
        return !!t;
    }

    //  |did| lets go of theirs: whether they held one
    leave(did: string): boolean {
        let any = false;
        for (const t of [...this.turns.values()]) {
            if (t.did === did) {
                any = this.turns.delete(t.thing) || any;
            }
        }
        return any;
    }

    //  Turns over: their page gone quiet, or |mayPlay| says they no longer
    //  may (moved on, kept out). Returns those that went
    sweep(mayPlay: (t: Turn) => boolean): Turn[] {
        const gone = [...this.turns.values()].filter(t => !this.holding(t.thing) || !mayPlay(t));
        gone.forEach(t => this.turns.delete(t.thing));
        return gone;
    }
}
