//  A game server (build_arcade_parts.md): keeps games, and what's saved in
//  them, and hands both out. It knows nothing of who stands where, whose
//  turn it is or what's on a wall: a terminal's rules (arcade.ts) say who may
//  have what. The hub's own is the first, over its folders of games and its
//  database; one on someone's node would answer the same.
//
//  A save is kept under a slot, a name its terminal gives it: a terminal's
//  own, unless its builder names one, so two may be given the same story. What
//  a save says is the game's business alone. What a game has said, as lines of
//  text, is kept beside it, open: a wall shows those with nobody playing.

import type { DatabaseSync } from 'node:sqlite';
import type { Line } from './story_lines.ts';
import type { ViewPackage, ViewPackages } from './view_packages.ts';

export interface Save {
    //  what the game kept, by the names it gave
    kept: Record<string, string>;
    //  what it said, each typed line with who typed it (a DID)
    lines: Line[];
}

export interface GameServer {
    //  its name, as a thing's serves fact has it
    readonly id: string;
    games(): ReadonlyMap<string, ViewPackage>;
    read(slot: string, game: string): Save;
    lines(slot: string, game: string): Line[];
    write(slot: string, game: string, save: Save, at: number): void;
}

export const HubServerId = 'hub';
type Db = Pick<DatabaseSync, 'prepare'>;

export class HubServer implements GameServer {
    readonly id = HubServerId;
    private readonly packages: Pick<ViewPackages, 'games'>;
    //  (none where nothing is played: hubctl's edits)
    private readonly db: Db | null;

    constructor(packages: Pick<ViewPackages, 'games'>, db: Db | null = null) {
        this.packages = packages;
        this.db = db;
    }

    games(): ReadonlyMap<string, ViewPackage> {
        return this.packages.games();
    }

    read(slot: string, game: string): Save {
        const row = this.db?.prepare('SELECT kept, lines FROM game_save WHERE server = ? AND slot = ? AND game = ?').get(this.id, slot, game) as { kept: string; lines: string } | undefined;
        return row ? { kept: JSON.parse(row.kept) as Record<string, string>, lines: JSON.parse(row.lines) as Line[] } : { kept: {}, lines: [] };
    }

    lines(slot: string, game: string): Line[] {
        const row = this.db?.prepare('SELECT lines FROM game_save WHERE server = ? AND slot = ? AND game = ?').get(this.id, slot, game) as { lines: string } | undefined;
        return row ? (JSON.parse(row.lines) as Line[]) : [];
    }

    write(slot: string, game: string, save: Save, at: number): void {
        this.db
            ?.prepare(
                'INSERT INTO game_save (server, slot, game, kept, lines, at) VALUES (?, ?, ?, ?, ?, ?) ' +
                    'ON CONFLICT (server, slot, game) DO UPDATE SET kept = excluded.kept, lines = excluded.lines, at = excluded.at'
            )
            .run(this.id, slot, game, JSON.stringify(save.kept), JSON.stringify(save.lines), new Date(at).toISOString());
    }
}

//  Schema 57: the saves of schema 56 were kept by their terminal, with the
//  lines inside a story's own page. Each is its terminal's own slot on the
//  hub's server now, its lines beside it
export function savesFromStories(db: Db): void {
    const rows = db.prepare('SELECT thing, game, kept, at FROM arcade_story').all() as { thing: string; game: string; kept: string; at: string }[];
    for (const r of rows) {
        const kept = JSON.parse(r.kept) as Record<string, string>;
        let lines: Line[] = [];
        try {
            const { shown, ...page } = JSON.parse(kept['story-now'] ?? 'null') as { shown?: Line[] };
            if (Array.isArray(shown)) {
                lines = shown;
                kept['story-now'] = JSON.stringify(page);
            }
        } catch {
            //  no page of a story's: kept as it is
        }
        db.prepare('INSERT OR IGNORE INTO game_save (server, slot, game, kept, lines, at) VALUES (?, ?, ?, ?, ?, ?)').run(HubServerId, r.thing, r.game, JSON.stringify(kept), JSON.stringify(lines), r.at);
    }
}
