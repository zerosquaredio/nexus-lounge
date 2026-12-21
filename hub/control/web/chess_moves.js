//  Chess's moves, in the browser (hub plan H49): which squares a piece may
//  go to from a position, for lighting them as one plays (blue where it
//  may, pink where not). Only a guide: the game's own program, on the hub,
//  decides every move. Squares by index, rank 8 first and a to h (a8 0,
//  h1 63), as the map's board and the 3D set have them.
//
//  A plain module the browser runs as it is (no build step).

const Knight = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const King = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const Straight = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const Diagonal = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

const isWhite = c => !!c && c !== c.toLowerCase();
const at = (r, f) => (r >= 0 && r < 8 && f >= 0 && f < 8 ? r * 8 + f : -1);

//  A position from its FEN: the squares ('' empty), whose move, the
//  castling still allowed (KQkq), and the en passant square (-1, none);
//  null if it isn't one
export function readFen(fen) {
    const parts = String(fen || '').split(' ');
    const ranks = (parts[0] || '').split('/');
    if (8 !== ranks.length) {
        return null;
    }
    const squares = [];
    for (const rank of ranks) {
        for (const c of rank) {
            if (/[1-8]/.test(c)) {
                for (let n = 0; n < +c; n++) {
                    squares.push('');
                }
            } else if (/[pnbrqkPNBRQK]/.test(c)) {
                squares.push(c);
            } else {
                return null;
            }
        }
    }
    if (64 !== squares.length) {
        return null;
    }
    const ep = /^[a-h][36]$/.test(parts[3] || '') ? (8 - +parts[3][1]) * 8 + 'abcdefgh'.indexOf(parts[3][0]) : -1;
    return { squares, white: 'b' !== parts[1], castling: parts[2] || '-', ep };
}

//  Whether square |i| is attacked by white's men (|byWhite|) or black's
export function attacked(squares, i, byWhite) {
    const r = Math.floor(i / 8);
    const f = i % 8;
    const theirs = c => !!c && isWhite(c) === byWhite;
    const is = (j, kinds) => j >= 0 && theirs(squares[j]) && kinds.includes(squares[j].toLowerCase());
    //  a pawn attacks forward: white's from the rank below (toward 1)
    const back = byWhite ? 1 : -1;
    if (is(at(r + back, f - 1), 'p') || is(at(r + back, f + 1), 'p')) {
        return true;
    }
    if (Knight.some(([dr, df]) => is(at(r + dr, f + df), 'n')) || King.some(([dr, df]) => is(at(r + dr, f + df), 'k'))) {
        return true;
    }
    const slides = (dirs, kinds) =>
        dirs.some(([dr, df]) => {
            for (let n = 1; n < 8; n++) {
                const j = at(r + dr * n, f + df * n);
                if (j < 0) {
                    return false;
                }
                if (squares[j]) {
                    return is(j, kinds);
                }
            }
            return false;
        });
    return slides(Straight, 'rq') || slides(Diagonal, 'bq');
}

//  The squares the man on |from| might go to, by how he moves, before
//  asking whether his own king is left in check
function reach(p, from) {
    const { squares, ep, castling } = p;
    const c = squares[from];
    const white = isWhite(c);
    const r = Math.floor(from / 8);
    const f = from % 8;
    const out = [];
    const open = j => j >= 0 && !squares[j];
    const takes = j => j >= 0 && !!squares[j] && isWhite(squares[j]) !== white;
    const kind = c.toLowerCase();
    if ('p' === kind) {
        const step = white ? -1 : 1;
        const one = at(r + step, f);
        if (open(one)) {
            out.push(one);
            const two = at(r + 2 * step, f);
            if ((white ? 6 : 1) === r && open(two)) {
                out.push(two);
            }
        }
        for (const df of [-1, 1]) {
            const j = at(r + step, f + df);
            if (takes(j) || (j >= 0 && j === ep)) {
                out.push(j);
            }
        }
        return out;
    }
    const jumps = (dirs, far) =>
        dirs.forEach(([dr, df]) => {
            for (let n = 1; n <= far; n++) {
                const j = at(r + dr * n, f + df * n);
                if (j < 0) {
                    return;
                }
                if (open(j)) {
                    out.push(j);
                    continue;
                }
                if (takes(j)) {
                    out.push(j);
                }
                return;
            }
        });
    if ('n' === kind) {
        jumps(Knight, 1);
    } else if ('b' === kind) {
        jumps(Diagonal, 7);
    } else if ('r' === kind) {
        jumps(Straight, 7);
    } else if ('q' === kind) {
        jumps(Straight.concat(Diagonal), 7);
    } else if ('k' === kind) {
        jumps(King, 1);
        //  castling: the right kept, the squares between empty, and the
        //  king not in check, nor passing or landing on an attacked square
        const home = white ? 60 : 4;
        if (from === home && !attacked(squares, home, !white)) {
            const rook = white ? 'R' : 'r';
            const short = white ? 'K' : 'k';
            const long = white ? 'Q' : 'q';
            if (castling.includes(short) && squares[home + 3] === rook && open(home + 1) && open(home + 2) && !attacked(squares, home + 1, !white)) {
                out.push(home + 2);
            }
            if (castling.includes(long) && squares[home - 4] === rook && open(home - 1) && open(home - 2) && open(home - 3) && !attacked(squares, home - 1, !white)) {
                out.push(home - 2);
            }
        }
    }
    return out;
}

//  The position after the man on |from| goes to |to| (en passant's taken
//  pawn and castling's rook moved too), the squares alone
function after(p, from, to) {
    const s = p.squares.slice();
    const c = s[from];
    if ('p' === c.toLowerCase() && to === p.ep && !s[to]) {
        s[to + (isWhite(c) ? 8 : -8)] = '';
    }
    if ('k' === c.toLowerCase() && 2 === Math.abs(to - from)) {
        const [rf, rt] = to > from ? [from + 3, from + 1] : [from - 4, from - 1];
        s[rt] = s[rf];
        s[rf] = '';
    }
    s[to] = c;
    s[from] = '';
    return s;
}

//  The squares the man on |from| may go to in position |fen|: none but
//  for the side whose move it is, and none that leave his king in check
export function movesFrom(fen, from) {
    const p = readFen(fen);
    const c = p && p.squares[from];
    if (!c || isWhite(c) !== p.white) {
        return [];
    }
    return reach(p, from).filter(to => {
        const s = after(p, from, to);
        const king = s.indexOf(p.white ? 'K' : 'k');
        return king >= 0 && !attacked(s, king, !p.white);
    });
}
