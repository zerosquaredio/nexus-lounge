//  Who typed each line of the room's own story (arcade.ts Stories,
//  story/screen.js). The hub's word, never the page's: lines that were there
//  keep who typed them, and new ones are whoever plays now. Kept as DIDs, and
//  shown as the handle they have when someone next plays: none, once their
//  account is gone.

//  the story's page as it was, among a game's saves (story/screen.js Now)
const Now = 'story-now';
type Line = [kind: string, text: string, by?: string];

interface Page {
    shown: Line[];
}

function pageOf(kept: Record<string, string>): Page | null {
    try {
        const page = JSON.parse(kept[Now] ?? 'null') as Page | null;
        return page && Array.isArray(page.shown) && page.shown.every(l => Array.isArray(l) && 'string' === typeof l[0] && 'string' === typeof l[1]) ? page : null;
    } catch {
        return null;
    }
}
const withPage = (kept: Record<string, string>, page: Page) => ({ ...kept, [Now]: JSON.stringify(page) });

//  |now|'s typed lines, each given who typed it: as in |was| for those that
//  were there (all but the oldest may be), |did| for the rest
export function signLines(was: Record<string, string>, now: Record<string, string>, did: string): Record<string, string> {
    const page = pageOf(now);
    if (!page) {
        return now;
    }
    const old = pageOf(was)?.shown ?? [];
    const same = (n: number) => old.slice(old.length - n).every((l, i) => l[0] === page.shown[i]![0] && l[1] === page.shown[i]![1]);
    let there = Math.min(old.length, page.shown.length);
    while (there && !same(there)) {
        there--;
    }
    const shown = page.shown.map(([kind, text], i): Line => {
        const by = i < there ? old[old.length - there + i]![2] : did;
        return 'typed' === kind && by ? [kind, text, by] : [kind, text];
    });
    return withPage(now, { ...page, shown });
}

//  The same for a player's page: each one's name, by |nameOf|, where it
//  gives one
export function namedLines(kept: Record<string, string>, nameOf: (did: string) => string | null): Record<string, string> {
    const page = pageOf(kept);
    if (!page) {
        return kept;
    }
    const shown = page.shown.map(([kind, text, by]): Line => {
        const name = by ? nameOf(by) : null;
        return name ? [kind, text, name] : [kind, text];
    });
    return withPage(kept, { ...page, shown });
}
