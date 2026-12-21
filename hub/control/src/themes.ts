//  People's own themes (hub plan H44, design pass step 5): a theme is only
//  values, a page theme (page_themes.ts): colours for each role, a font from the hub's
//  list, how art is drawn and the 16 ANSI colours, never CSS. Each is
//  checked before it is kept (themeProblems). A person may share theirs, to
//  be chosen by others from the hub (the owner's decision: served from the
//  hub only for now), until the hub's admins stop it; a board's owner may
//  offer one on the board's pages. Each person's choice is kept here too, so
//  it follows them from device to device.

import type { DatabaseSync } from 'node:sqlite';
import {
    type ArtForm,
    type FontId,
    type PageTheme,
    type ThemeColours,
    ansiFrom,
    ColourRoles,
    fontById,
    HexRe,
    themeProblems,
    PageThemes,
} from './page_themes.ts';

export const MaxThemes = 10;
export const MaxThemeName = 40;
const Arts: ArtForm[] = ['pictures', 'ansi', 'text'];

//  What a theme holds, as kept (JSON in theme.body)
export interface ThemeValues {
    colours: ThemeColours;
    fonts: { body?: FontId; heading?: FontId };
    art: ArtForm;
    //  'auto': worked out from the colours (ansiFrom); else the 16 given
    ansi: 'auto' | string[];
    //  who made it, as they were called when they saved it
    by: string;
}

export interface Theme {
    id: number;
    owner: string;
    name: string;
    values: ThemeValues;
    shared: boolean;
    stopped: boolean;
    updatedAt: string;
}

interface Row {
    id: number;
    owner: string;
    name: string;
    body: string;
    shared: number;
    stopped: number;
    updated_at: string;
}

//  A theme's id as a page theme's: "theme:12"
export function pageThemeIdOf(id: number): string {
    return `theme:${id}`;
}

export function themeIdOf(viewId: string | undefined | null): number | null {
    const m = /^theme:(\d{1,9})$/.exec(viewId ?? '');
    return m ? Number(m[1]) : null;
}

//  A theme as a page theme the pages are drawn with
export function asPageTheme(t: Theme): PageTheme {
    const v = t.values;
    return {
        id: pageThemeIdOf(t.id),
        name: t.name,
        credit: v.by,
        colours: v.colours,
        fonts: v.fonts,
        art: v.art,
        ansi: 'auto' === v.ansi ? ansiFrom(v.colours) : v.ansi,
    };
}

//  The values a page theme has, to start a new theme from (a theme of the hub's
//  own colours starts from the Calm one's, as the hub's change with the
//  device)
export function valuesOf(view: PageTheme, by: string): ThemeValues {
    const base = view.colours ? view : PageThemes.find(v => 'calm' === v.id)!;
    const colours = { ...base.colours! };
    for (const r of ColourRoles) {
        colours[r.slot] = colours[r.slot] ?? (r.slot === 'person2' ? colours.warn : colours.accent);
    }
    return { colours, fonts: { ...view.fonts }, art: view.art, ansi: view.ansi ? [...view.ansi] : 'auto', by };
}

//  A name as kept: plain text on one line, 1 to MaxThemeName characters
export function themeName(raw: string): string | null {
    const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (!name || [...name].length > MaxThemeName || /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u.test(name)) {
        return null;
    }
    return name;
}

//  A theme from the theme page's form, and what's wrong with it, if
//  anything (none: it may be kept). The values come back either way, a
//  colour that isn't one as black, to show the form again
export function themeFromForm(form: URLSearchParams, by: string): { name: string; values: ThemeValues; problems: string[] } {
    const problems: string[] = [];
    const name = themeName(form.get('name') ?? '');
    if (!name) {
        problems.push(`Give it a name of 1 to ${MaxThemeName} characters, on one line`);
    }
    const colours = {} as ThemeColours;
    for (const r of ColourRoles) {
        colours[r.slot] = (form.get(`c_${r.slot}`) ?? '').trim().toLowerCase();
    }
    //  (the hub's pages still read warn: the caution colour)
    colours.warn = colours.caution ?? '';
    const fonts: ThemeValues['fonts'] = {};
    for (const at of ['body', 'heading'] as const) {
        const f = form.get(`font_${at}`) ?? '';
        if (f) {
            if (!fontById(f)) {
                problems.push(`There is no font “${f}”`);
            } else {
                fonts[at] = f as FontId;
            }
        }
    }
    const art = (form.get('art') ?? 'pictures') as ArtForm;
    if (!Arts.includes(art)) {
        problems.push('Choose how art is drawn: pictures, ANSI or text');
    }
    let ansi: ThemeValues['ansi'] = 'auto';
    if ('own' === form.get('ansi')) {
        ansi = Array.from({ length: 16 }, (_, i) => (form.get(`a${i}`) ?? '').trim().toLowerCase());
        if (!ansi.every(c => HexRe.test(c))) {
            problems.push('Each of the 16 ANSI colours must be a colour like #1a2b3c');
        }
    }
    problems.push(...themeProblems({ id: 'new', name: name ?? '', credit: by, colours, fonts, art, ansi: 'auto' === ansi ? undefined : ansi }));
    const shown = (c: string) => (HexRe.test(c) ? c : '#000000');
    for (const r of ColourRoles) {
        colours[r.slot] = shown(colours[r.slot] ?? '');
    }
    colours.warn = colours.caution!;
    const values: ThemeValues = { colours, fonts, art: Arts.includes(art) ? art : 'pictures', ansi: 'auto' === ansi ? ansi : ansi.map(shown), by };
    return { name: name ?? (form.get('name') ?? '').slice(0, MaxThemeName), values, problems };
}

export class Themes {
    private readonly db: DatabaseSync;
    private readonly now: () => Date;

    constructor(db: DatabaseSync, now: () => Date = () => new Date()) {
        this.db = db;
        this.now = now;
    }

    private static of(row: Row): Theme | null {
        try {
            return {
                id: row.id,
                owner: row.owner,
                name: row.name,
                values: JSON.parse(row.body) as ThemeValues,
                shared: 1 === row.shared,
                stopped: 1 === row.stopped,
                updatedAt: row.updated_at,
            };
        } catch {
            return null;
        }
    }

    get(id: number): Theme | null {
        const row = this.db.prepare('SELECT * FROM theme WHERE id = ?').get(id) as Row | undefined;
        return row ? Themes.of(row) : null;
    }

    //  |did|'s own, by name
    mine(did: string): Theme[] {
        return (this.db.prepare('SELECT * FROM theme WHERE owner = ? ORDER BY name COLLATE NOCASE').all(did) as unknown as Row[])
            .map(Themes.of)
            .filter((t): t is Theme => !!t);
    }

    //  Those shared and not stopped, the latest changed first; with
    //  |stoppedToo|, the stopped ones as well (for the hub's admins)
    shared(stoppedToo = false): Theme[] {
        return (
            this.db
                .prepare(`SELECT * FROM theme WHERE shared = 1${stoppedToo ? '' : ' AND stopped = 0'} ORDER BY updated_at DESC LIMIT 500`)
                .all() as unknown as Row[]
        )
            .map(Themes.of)
            .filter((t): t is Theme => !!t);
    }

    //  Keep |did|'s theme: a new one (id null), or theirs changed. The id,
    //  or why not
    save(did: string, id: number | null, name: string, values: ThemeValues, shared: boolean): number | string {
        const at = this.now().toISOString();
        if (null === id) {
            if (this.mine(did).length >= MaxThemes) {
                return `You have ${MaxThemes} themes already: change or delete one first`;
            }
            const r = this.db
                .prepare('INSERT INTO theme (owner, name, body, shared, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
                .run(did, name, JSON.stringify(values), shared ? 1 : 0, at, at);
            return Number(r.lastInsertRowid);
        }
        const t = this.get(id);
        if (!t || t.owner !== did) {
            return 'That isn’t one of your themes';
        }
        this.db
            .prepare('UPDATE theme SET name = ?, body = ?, shared = ?, updated_at = ? WHERE id = ?')
            .run(name, JSON.stringify(values), shared ? 1 : 0, at, id);
        return id;
    }

    //  Delete one of |did|'s; those who chose it go back to the hub's
    remove(did: string, id: number): boolean {
        const r = this.db.prepare('DELETE FROM theme WHERE id = ? AND owner = ?').run(id, did);
        if (!r.changes) {
            return false;
        }
        this.db.prepare('DELETE FROM theme_choice WHERE view = ?').run(pageThemeIdOf(id));
        this.db.prepare('DELETE FROM theme_board WHERE theme = ?').run(id);
        return true;
    }

    //  Someone removing their profile: their themes and their choice go
    forget(did: string): void {
        for (const t of this.mine(did)) {
            this.remove(did, t.id);
        }
        this.db.prepare('DELETE FROM theme_choice WHERE did = ?').run(did);
    }

    //  The hub's admins stopping a shared theme (its name, say), or letting
    //  it be shared again
    stop(id: number, stopped: boolean): boolean {
        return !!this.db.prepare('UPDATE theme SET stopped = ? WHERE id = ?').run(stopped ? 1 : 0, id).changes;
    }

    //  The theme |did| chose, as a page theme's id (kept in theme_choice.view), if they chose one
    choice(did: string): string | null {
        const row = this.db.prepare('SELECT view FROM theme_choice WHERE did = ?').get(did) as { view: string } | undefined;
        return row?.view ?? null;
    }

    choose(did: string, viewId: string): void {
        this.db.prepare('INSERT INTO theme_choice (did, view) VALUES (?, ?) ON CONFLICT (did) DO UPDATE SET view = excluded.view').run(did, viewId);
    }

    //  The theme a board offers on its pages
    boardTheme(bbs: string): number | null {
        const row = this.db.prepare('SELECT theme FROM theme_board WHERE bbs = ?').get(bbs) as { theme: number } | undefined;
        return row?.theme ?? null;
    }

    setBoardTheme(bbs: string, id: number | null): void {
        if (null === id) {
            this.db.prepare('DELETE FROM theme_board WHERE bbs = ?').run(bbs);
            return;
        }
        this.db.prepare('INSERT INTO theme_board (bbs, theme) VALUES (?, ?) ON CONFLICT (bbs) DO UPDATE SET theme = excluded.theme').run(bbs, id);
    }

    //  Whether |viewer| (null: not signed in) may draw pages with theme |t|:
    //  their own, a shared one not stopped, or the one the board they're
    //  looking at offers
    mayUse(t: Theme, viewer: string | null, board: string | null): boolean {
        if (viewer && t.owner === viewer) {
            return true;
        }
        if (t.stopped) {
            return false;
        }
        return t.shared || (!!board && this.boardTheme(board) === t.id);
    }

    //  The page theme for |viewId| as |viewer| sees it on |board|'s pages, or null
    //  when it's no one's they may use (gone, unshared, stopped)
    pageThemeFor(viewId: string | null | undefined, viewer: string | null, board: string | null): PageTheme | null {
        const own = PageThemes.find(v => v.id === viewId);
        if (own) {
            return own;
        }
        const id = themeIdOf(viewId);
        const t = null === id ? null : this.get(id);
        return t && this.mayUse(t, viewer, board) ? asPageTheme(t) : null;
    }
}
