//  What a game says as text (game_server.ts), and who typed each line of it.
//  That is the hub's word, never the page's: lines that were there keep who
//  typed them, and new ones are whoever plays now. Kept as DIDs, and shown as
//  the handle they have when they're next seen: none, once their account is
//  gone.

//  its kind (typed: a player's), what it says, and who typed it
export type Line = [kind: string, text: string, by?: string];

//  the most lines a game may keep, and what a wall is given of them
const MostLines = 60;
export const WallLines = 16;
export const WallText = 1400;

//  Lines as a page sent them: null, they aren't
export function linesOf(text: string): Line[] | null {
    try {
        const lines = JSON.parse(text) as unknown;
        const fine =
            Array.isArray(lines) && lines.length <= MostLines && lines.every(l => Array.isArray(l) && 'string' === typeof l[0] && l[0].length <= 16 && 'string' === typeof l[1]);
        return fine ? (lines as Line[]).map(([kind, said]): Line => [kind, said]) : null;
    } catch {
        return null;
    }
}

//  |now|, each typed line given who typed it: as in |was| for those that were
//  there (all but the oldest may be), |did| for the rest
export function signLines(was: Line[], now: Line[], did: string): Line[] {
    const same = (n: number) => was.slice(was.length - n).every((l, i) => l[0] === now[i]![0] && l[1] === now[i]![1]);
    let there = Math.min(was.length, now.length);
    while (there && !same(there)) {
        there--;
    }
    return now.map(([kind, text], i): Line => {
        const by = i < there ? was[was.length - there + i]![2] : did;
        return 'typed' === kind && by ? [kind, text, by] : [kind, text];
    });
}

//  The same for people to see: each one's name, by |nameOf|, where it gives one
export function namedLines(lines: Line[], nameOf: (did: string) => string | null): Line[] {
    return lines.map(([kind, text, by]): Line => {
        const name = by ? nameOf(by) : null;
        return name ? [kind, text, name] : [kind, text];
    });
}

//  The last of |lines|, as many as a wall holds: the oldest cut to fit
export function lastLines(lines: Line[]): Line[] {
    const out: Line[] = [];
    let left = WallText;
    for (const [kind, text, by] of lines.slice(-WallLines).reverse()) {
        const said = text.replace(/\s+$/, '').slice(-left);
        if (said) {
            out.unshift(by ? [kind, said, by] : [kind, said]);
            left -= said.length;
        }
        if (left <= 0) {
            break;
        }
    }
    return out;
}
