//  The arcade (build_hub_areas.md): games played at a terminal in a place,
//  each in a sandboxed frame in the player's own browser (view_packages.ts:
//  a package's own files, no network), its picture cast to a screen on the
//  wall for everyone there (web/space_casts.js, through the voice server).
//
//  A built thing holds a game (its arcade fact) and may cast to another
//  thing's screen (casts). One person plays at a terminal at a time, and
//  holds one terminal at a time: here is who, and nothing else is kept. A
//  terminal is held while they stand in its place and their page says it's
//  still playing. One who steps away keeps it a while, and then whoever
//  comes may have it; what's played by turns (a manifest's |turns|) at a
//  terminal that casts is the room's own: its saves are kept here, with the
//  terminal, and the next player goes on from them.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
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
//  (long enough for a page in the background, whose clock its browser lets
//  tick once a minute; one closed says so itself)
export const LapseMs = 150_000;
//  how long one who stepped away, or sits there doing nothing, still keeps
//  it from others; and one who plays the room's own game by turns, since
//  they last did something
export const AwayMs = 5 * 60_000;
export const TurnMs = 60_000;
//  the most a game's saves may come to, as text
export const MostStory = 24 * 1024;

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
    //  whether they've stepped away, and whether another may have it now
    away?: true;
    open?: true;
    //  played by turns, saving as it goes; and, where it casts, the room's own
    turns?: true;
    shared?: true;
}

export interface Turn {
    thing: string;
    place: string;
    did: string;
    since: number;
    kept: number;
    //  the game, and whether it's the room's own, played by turns
    game: string;
    shared: boolean;
    //  when they last did something in the room's own; when they stepped
    //  away from another (0: they're there)
    lastActed: number;
    away: number;
}

//  The rooms' own games' saves, each with its terminal (schema 56)
export class Stories {
    private readonly db: Pick<DatabaseSync, 'prepare'>;

    constructor(db: Pick<DatabaseSync, 'prepare'>) {
        this.db = db;
    }

    //  what |game| kept at |thing|, by the names it gave
    get(thing: string, game: string): Record<string, string> {
        const row = this.db.prepare('SELECT kept FROM arcade_story WHERE thing = ? AND game = ?').get(thing, game) as { kept: string } | undefined;
        return row ? (JSON.parse(row.kept) as Record<string, string>) : {};
    }

    set(thing: string, game: string, kept: Record<string, string>, at: number): void {
        this.db
            .prepare('INSERT INTO arcade_story (thing, game, kept, at) VALUES (?, ?, ?, ?) ON CONFLICT (thing) DO UPDATE SET game = excluded.game, kept = excluded.kept, at = excluded.at')
            .run(thing, game, JSON.stringify(kept), new Date(at).toISOString());
    }
}

//  A game's saves as sent: names and texts, no more than MostStory
export function savesOf(text: string): Record<string, string> | null {
    if (text.length > MostStory) {
        return null;
    }
    try {
        const kept = JSON.parse(text) as unknown;
        const fine = 'object' === typeof kept && null !== kept && !Array.isArray(kept) && Object.values(kept).every(v => 'string' === typeof v);
        return fine ? (kept as Record<string, string>) : null;
    } catch {
        return null;
    }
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
            ...(p?.manifest.turns ? { turns: true as const } : {}),
            ...(this.shared(game, casts) ? { shared: true as const } : {}),
            ...(turn ? { busy: true as const, player: `person:${turn.did}` } : {}),
            ...(turn?.away ? { away: true as const } : {}),
            ...(turn && this.yields(turn) ? { open: true as const } : {}),
        };
    }

    //  Who holds |thing| now, if anyone does still
    holding(thing: string): Turn | null {
        const t = this.turns.get(thing);
        return t && this.now() - t.kept < LapseMs ? t : null;
    }

    //  Whether someone else may have it from who holds it
    yields(t: Turn): boolean {
        return t.shared ? this.now() - t.lastActed >= TurnMs : !!t.away && this.now() - t.away >= AwayMs;
    }

    //  What others see of a turn changes with time alone: each one's state,
    //  to tell when it has
    states(): string {
        return [...this.turns.values()].map(t => `${t.thing} ${t.did} ${t.away ? 'away' : ''} ${this.yields(t)}`).join();
    }

    //  Whether |game|, at a terminal that casts, is the room's own
    shared(game: string, casts: unknown): boolean {
        return !!casts && !!this.game(game)?.manifest.turns;
    }

    //  The terminal |did| holds now
    of(did: string): Turn | null {
        return [...this.turns.values()].find(t => t.did === did && this.holding(t.thing)) ?? null;
    }

    //  |did| takes |thing|, letting go of any other: false, someone else has it
    take(did: string, thing: string, place: string, game = '', shared = false): boolean {
        const held = this.holding(thing);
        if (held && held.did !== did && !this.yields(held)) {
            return false;
        }
        this.leave(did);
        this.turns.set(thing, { thing, place, did, since: this.now(), kept: this.now(), game, shared, lastActed: this.now(), away: 0 });
        return true;
    }

    //  Still playing, or |away| from it: false, they no longer hold one
    keep(did: string, away = false): boolean {
        const t = this.of(did);
        if (t) {
            t.kept = this.now();
            t.away = away ? t.away || this.now() : 0;
        }
        return !!t;
    }

    //  |did| did something in the room's own game
    acted(did: string): void {
        const t = this.of(did);
        if (t) {
            t.lastActed = this.now();
        }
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
