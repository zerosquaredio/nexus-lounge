//  The arcade (build_hub_areas.md): games played at a terminal in a place,
//  each in a sandboxed frame in the player's own browser (view_packages.ts:
//  a package's own files, no network), its picture cast to a screen on the
//  wall for everyone there (web/space_casts.js, through the voice server).
//
//  This is the terminals' part (build_arcade_parts.md): a built thing that
//  lets someone use a game server (game_server.ts) by its rules. It names a
//  game (its arcade fact), the server it's on (server: another thing, which
//  serves; the hub's while it names none), the slot its saves are kept under
//  (slot; its own while it names none), whose they are (saves), and where
//  what's played goes (casts, a thing whose screen shows it).
//
//  One person plays at a terminal at a time, and holds one terminal at a
//  time: here is who, and nothing else is kept. A terminal is held while they
//  stand in its place and their page says it's still playing. One who steps
//  away keeps it a while, and then whoever comes may have it. Where the saves
//  are the room's, its server keeps them and the next player goes on from
//  them; else they're the player's, in their own browser.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameServer } from './game_server.ts';
import { lastLines, namedLines, type Line } from './story_lines.ts';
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
    //  the thing that is its server, where it names one
    server?: string;
    //  the slot its builder named for its saves, and whose they said they are;
    //  neither where they didn't
    slot?: string;
    saves?: (typeof Savers)[number];
    //  its own colour, for its words on a wall
    colour?: string;
    //  the last of what was said in the room's own, for a screen to show with
    //  nobody playing: each line's kind, its words, and who typed it (|by|
    //  their names, |whose| their ids, in step with the lines)
    lines?: Line[];
    whose?: (string | null)[];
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
    //  the terminal as it was when they took it, and whether its game is the
    //  room's own, played by turns
    terminal: Terminal;
    shared: boolean;
    //  when they last did something in the room's own; when they stepped
    //  away from another (0: they're there)
    lastActed: number;
    away: number;
}

//  whose a terminal's saves may be: the room's, or each player's own
export const Savers = ['room', 'own'] as const;
//  a slot's name, as a builder gives it
export const SlotNames = /^[a-z0-9][a-z0-9-]{0,39}$/;

//  A terminal as its builder set it
export interface Terminal {
    thing: string;
    game: string;
    //  the server's name; null, the thing it names serves nothing (now)
    server: string | null;
    serverThing?: string;
    slot: string;
    //  the slot as its builder named it, if they did
    named?: string;
    casts: string | null;
    saves?: (typeof Savers)[number];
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
    readonly servers: ReadonlyMap<string, GameServer>;
    private readonly now: () => number;
    private readonly nameOf: (did: string) => string | null;

    //  |nameOf|: a person's name to show, none where they have none
    constructor(servers: GameServer[], now: () => number = Date.now, nameOf: (did: string) => string | null = () => null) {
        this.servers = new Map(servers.map(s => [s.id, s]));
        this.now = now;
        this.nameOf = nameOf;
    }

    game(t: Pick<Terminal, 'server' | 'game'>): ViewPackage | null {
        return (t.server && this.servers.get(t.server)?.games().get(t.game)) || null;
    }

    //  The games a terminal may be given, by name: |server|'s, or any's
    names(server?: string | null): string[] {
        return [...new Set([...this.servers.values()].filter(s => !server || s.id === server).flatMap(s => [...s.games().keys()]))].sort();
    }

    //  what |server|'s games are called
    //  every game there is, by its name and what it's called
    list(): { name: string; title: string }[] {
        return this.names().map(name => {
            for (const s of this.servers.values()) {
                const p = s.games().get(name);
                if (p) {
                    return { name, title: p.manifest.name };
                }
            }
            return { name, title: name };
        });
    }

    titles(server: string): string[] {
        return [...(this.servers.get(server)?.games().values() ?? [])].map(p => p.manifest.name).sort();
    }

    view(t: Terminal): ArcadeView {
        const p = this.game(t);
        const turn = this.holding(t.thing);
        const at = p ? `${ViewPath}${p.hash}/` : '';
        const shared = this.shared(t);
        const lines = shared ? lastLines(this.servers.get(t.server!)!.lines(t.slot, t.game)) : [];
        return {
            game: t.game,
            title: p?.manifest.name ?? t.game,
            ...(p ? { url: `${at}${p.manifest.entry}`, words: p.manifest.words } : {}),
            ...(p?.manifest.picture ? { picture: `${at}${p.manifest.picture}` } : {}),
            ...(p?.manifest.credit ? { credit: p.manifest.credit } : {}),
            ...(p?.manifest.colour ? { colour: p.manifest.colour } : {}),
            ...(t.casts ? { casts: t.casts } : {}),
            ...(t.serverThing ? { server: t.serverThing } : {}),
            ...(t.named ? { slot: t.named } : {}),
            ...(t.saves ? { saves: t.saves } : {}),
            ...(p?.manifest.turns ? { turns: true as const } : {}),
            ...(shared ? { shared: true as const } : {}),
            ...(lines.length ? { lines: namedLines(lines, this.nameOf), whose: lines.map(l => (l[2] ? `person:${l[2]}` : null)) } : {}),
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

    //  Whether what's played at |t| is the room's own: as its builder says, of
    //  a game played by turns; where they haven't, one that a wall shows
    shared(t: Terminal): boolean {
        return !!this.game(t)?.manifest.turns && (t.saves ? 'room' === t.saves : !!t.casts);
    }

    //  What stands in |did|'s way at |t|: someone at it, or at another with
    //  the same save, who needn't give it up yet
    holder(did: string, t: Terminal): Turn | null {
        return this.rivals(did, t).find(x => !this.yields(x)) ?? null;
    }
    private rivals(did: string, t: Terminal): Turn[] {
        const shared = this.shared(t);
        const same = (x: Turn) => shared && x.shared && x.terminal.server === t.server && x.terminal.slot === t.slot && x.terminal.game === t.game;
        return [...this.turns.values()].filter(x => x.did !== did && this.holding(x.thing) && (x.thing === t.thing || same(x)));
    }

    //  The terminal |did| holds now
    of(did: string): Turn | null {
        return [...this.turns.values()].find(t => t.did === did && this.holding(t.thing)) ?? null;
    }

    //  |did| takes |t|, letting go of any other: false, someone else has it
    take(did: string, t: Terminal, place: string): boolean {
        if (this.holder(did, t)) {
            return false;
        }
        this.rivals(did, t).forEach(x => this.turns.delete(x.thing));
        this.leave(did);
        this.turns.set(t.thing, { thing: t.thing, place, did, since: this.now(), kept: this.now(), terminal: t, shared: this.shared(t), lastActed: this.now(), away: 0 });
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
