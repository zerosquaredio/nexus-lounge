//  The rules of chess, for the chessboard program (chess.ts): a position,
//  read from and written as FEN; its legal moves, castling, en passant and
//  promotion among them; and what the position is: check, checkmate,
//  stalemate, or a draw by repetition, the fifty-move rule or material too
//  little to mate.
//
//  A program's memory is small and never freed, so moves are made into
//  arrays kept for the purpose, not new ones: a step looks at a few
//  hundred moves at most.

//  Pieces: a kind, with Black's bit for black's
export const White: i32 = 0;
export const Black: i32 = 8;
export const Pawn: i32 = 1;
export const Knight: i32 = 2;
export const Bishop: i32 = 3;
export const Rook: i32 = 4;
export const Queen: i32 = 5;
export const King: i32 = 6;

//  Squares: a1 is 0, b1 1, ..., h8 63
export const board = new StaticArray<i32>(64);
//  a copy, to try a move on
const trial = new StaticArray<i32>(64);
//  White or Black
export let toMove: i32 = White;
//  castling still allowed: 1 white short, 2 white long, 4 and 8 black's
export let rights: i32 = 0;
//  the square a pawn passed over on the last move, or -1
export let epSquare: i32 = -1;
//  moves since a pawn moved or a piece was taken, and the move's number
export let halfmoves: i32 = 0;
export let fullmoves: i32 = 1;

export const Start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

//  A move: its squares, a piece it promotes to, and what else it does
export const DoublePush: i32 = 1;
export const EnPassant: i32 = 2;
export const Castle: i32 = 4;
export function fromOf(m: i32): i32 {
    return m & 63;
}
export function toOf(m: i32): i32 {
    return (m >> 6) & 63;
}
export function promoOf(m: i32): i32 {
    return (m >> 12) & 15;
}
export function flagsOf(m: i32): i32 {
    return m >> 16;
}
function move(from: i32, to: i32, promo: i32, flags: i32): i32 {
    return from | (to << 6) | (promo << 12) | (flags << 16);
}

//  Moves as they're found, some of which may leave the king in check
export const Moves = new StaticArray<i32>(512);
export let moveCount: i32 = 0;
//  The legal ones, of the side to move
export const Legal = new StaticArray<i32>(256);
export let legalCount: i32 = 0;

const Letters = '.PNBRQK..pnbrqk';

//  A piece from its letter in FEN, or 0
function pieceOf(c: i32): i32 {
    const lower = c | 0x20;
    let kind = 0;
    if (lower == 0x70) kind = Pawn;
    else if (lower == 0x6e) kind = Knight;
    else if (lower == 0x62) kind = Bishop;
    else if (lower == 0x72) kind = Rook;
    else if (lower == 0x71) kind = Queen;
    else if (lower == 0x6b) kind = King;
    else return 0;
    return c >= 0x61 ? kind | Black : kind;
}

//  A whole number of up to 5 digits, or -1
function digits(s: string): i32 {
    if (s.length < 1 || s.length > 5) return -1;
    let n = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c < 0x30 || c > 0x39) return -1;
        n = n * 10 + (c - 0x30);
    }
    return n;
}

//  Sets the position from FEN; false, and the position unknown, if it
//  isn't one a game could reach in its plain particulars (a king each, no
//  pawns on the end ranks, the side not to move not in check)
export function load(fen: string): bool {
    const parts = fen.split(' ');
    if (parts.length != 6) return false;
    for (let i = 0; i < 64; i++) board[i] = 0;
    const p = parts[0];
    let rank = 7;
    let file = 0;
    let whiteKings = 0;
    let blackKings = 0;
    for (let i = 0; i < p.length; i++) {
        const c = p.charCodeAt(i);
        if (c == 0x2f) {
            if (file != 8 || rank == 0) return false;
            rank--;
            file = 0;
            continue;
        }
        if (c >= 0x31 && c <= 0x38) {
            file += c - 0x30;
            if (file > 8) return false;
            continue;
        }
        const piece = pieceOf(c);
        if (piece == 0 || file >= 8) return false;
        if ((piece & 7) == Pawn && (rank == 0 || rank == 7)) return false;
        if (piece == King) whiteKings++;
        if (piece == (King | Black)) blackKings++;
        board[rank * 8 + file] = piece;
        file++;
    }
    if (rank != 0 || file != 8 || whiteKings != 1 || blackKings != 1) return false;
    if (parts[1] == 'w') toMove = White;
    else if (parts[1] == 'b') toMove = Black;
    else return false;
    rights = 0;
    const r = parts[2];
    if (r != '-') {
        if (r.length < 1 || r.length > 4) return false;
        for (let i = 0; i < r.length; i++) {
            const c = r.charCodeAt(i);
            const bit = c == 0x4b ? 1 : c == 0x51 ? 2 : c == 0x6b ? 4 : c == 0x71 ? 8 : 0;
            if (bit == 0 || (rights & bit) != 0) return false;
            rights |= bit;
        }
    }
    //  castling only where the king and its rook stand at home
    if (board[4] != King) rights &= ~3;
    if (board[7] != Rook) rights &= ~1;
    if (board[0] != Rook) rights &= ~2;
    if (board[60] != (King | Black)) rights &= ~12;
    if (board[63] != (Rook | Black)) rights &= ~4;
    if (board[56] != (Rook | Black)) rights &= ~8;
    epSquare = -1;
    const e = parts[3];
    if (e != '-') {
        if (e.length != 2) return false;
        const f = e.charCodeAt(0) - 0x61;
        const er = e.charCodeAt(1) - 0x31;
        if (f < 0 || f > 7 || er != (toMove == White ? 5 : 2)) return false;
        epSquare = er * 8 + f;
    }
    halfmoves = digits(parts[4]);
    fullmoves = digits(parts[5]);
    if (halfmoves < 0 || fullmoves < 1) return false;
    const other = kingOf(board, toMove ^ Black);
    return !attacked(board, other, toMove);
}

export function squareName(sq: i32): string {
    return String.fromCharCode(0x61 + (sq & 7)) + String.fromCharCode(0x31 + (sq >> 3));
}

//  Where the pieces stand, as FEN's first field
export function placement(): string {
    let s = '';
    for (let r = 7; r >= 0; r--) {
        let empty = 0;
        for (let f = 0; f < 8; f++) {
            const p = board[r * 8 + f];
            if (p == 0) {
                empty++;
                continue;
            }
            if (empty > 0) s += empty.toString();
            empty = 0;
            s += Letters.charAt(p);
        }
        if (empty > 0) s += empty.toString();
        if (r > 0) s += '/';
    }
    return s;
}

function rightsText(): string {
    if (rights == 0) return '-';
    let s = '';
    if (rights & 1) s += 'K';
    if (rights & 2) s += 'Q';
    if (rights & 4) s += 'k';
    if (rights & 8) s += 'q';
    return s;
}

export function fen(): string {
    return (
        placement() +
        (toMove == White ? ' w ' : ' b ') +
        rightsText() +
        ' ' +
        (epSquare >= 0 ? squareName(epSquare) : '-') +
        ' ' +
        halfmoves.toString() +
        ' ' +
        fullmoves.toString()
    );
}

//  The piece on a square by file and rank, or -1 off the board
function at(b: StaticArray<i32>, f: i32, r: i32): i32 {
    return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : b[r * 8 + f];
}

const KnightF: StaticArray<i32> = [1, 2, 2, 1, -1, -2, -2, -1];
const KnightR: StaticArray<i32> = [2, 1, -1, -2, -2, -1, 1, 2];
//  the eight directions, straight ones even, diagonal ones odd
const DirF: StaticArray<i32> = [1, 1, 0, -1, -1, -1, 0, 1];
const DirR: StaticArray<i32> = [0, 1, 1, 1, 0, -1, -1, -1];

export function kingOf(b: StaticArray<i32>, color: i32): i32 {
    for (let sq = 0; sq < 64; sq++) {
        if (b[sq] == (King | color)) return sq;
    }
    return -1;
}

//  Whether a piece of |by|'s attacks the square
export function attacked(b: StaticArray<i32>, sq: i32, by: i32): bool {
    if (sq < 0) return true;
    const f = sq & 7;
    const r = sq >> 3;
    const pr = by == White ? r - 1 : r + 1;
    if (at(b, f - 1, pr) == (Pawn | by) || at(b, f + 1, pr) == (Pawn | by)) return true;
    for (let i = 0; i < 8; i++) {
        if (at(b, f + KnightF[i], r + KnightR[i]) == (Knight | by)) return true;
        if (at(b, f + DirF[i], r + DirR[i]) == (King | by)) return true;
    }
    for (let d = 0; d < 8; d++) {
        const df = DirF[d];
        const dr = DirR[d];
        const slider = (d & 1) == 1 ? Bishop : Rook;
        let x = f + df;
        let y = r + dr;
        while (true) {
            const p = at(b, x, y);
            if (p < 0) break;
            if (p != 0) {
                if (p == (Queen | by) || p == (slider | by)) return true;
                break;
            }
            x += df;
            y += dr;
        }
    }
    return false;
}

export function inCheck(): bool {
    return attacked(board, kingOf(board, toMove), toMove ^ Black);
}

function add(m: i32): void {
    if (moveCount < 512) {
        Moves[moveCount] = m;
        moveCount++;
    }
}

function addPawn(from: i32, to: i32): void {
    const r = to >> 3;
    if (r == 7 || r == 0) {
        add(move(from, to, Queen, 0));
        add(move(from, to, Rook, 0));
        add(move(from, to, Bishop, 0));
        add(move(from, to, Knight, 0));
    } else {
        add(move(from, to, 0, 0));
    }
}

//  The moves of the side to move, into Moves, some perhaps leaving its
//  king in check
export function generate(): void {
    moveCount = 0;
    const color = toMove;
    const enemy = color ^ Black;
    for (let sq = 0; sq < 64; sq++) {
        const p = board[sq];
        if (p == 0 || (p & Black) != color) continue;
        const kind = p & 7;
        const f = sq & 7;
        const r = sq >> 3;
        if (kind == Pawn) {
            const dir = color == White ? 1 : -1;
            const one = sq + 8 * dir;
            if (board[one] == 0) {
                addPawn(sq, one);
                const home = color == White ? 1 : 6;
                if (r == home && board[one + 8 * dir] == 0) add(move(sq, one + 8 * dir, 0, DoublePush));
            }
            for (let df = -1; df <= 1; df += 2) {
                const x = f + df;
                if (x < 0 || x > 7) continue;
                const to = (r + dir) * 8 + x;
                const q = board[to];
                if (q != 0 && (q & Black) == enemy) addPawn(sq, to);
                else if (q == 0 && to == epSquare) add(move(sq, to, 0, EnPassant));
            }
        } else if (kind == Knight || kind == King) {
            for (let i = 0; i < 8; i++) {
                const x = f + (kind == Knight ? KnightF[i] : DirF[i]);
                const y = r + (kind == Knight ? KnightR[i] : DirR[i]);
                const q = at(board, x, y);
                if (q == 0 || (q > 0 && (q & Black) == enemy)) add(move(sq, y * 8 + x, 0, 0));
            }
        } else {
            for (let d = 0; d < 8; d++) {
                const diagonal = (d & 1) == 1;
                if ((kind == Bishop && !diagonal) || (kind == Rook && diagonal)) continue;
                const df = DirF[d];
                const dr = DirR[d];
                let x = f + df;
                let y = r + dr;
                while (true) {
                    const q = at(board, x, y);
                    if (q < 0) break;
                    if (q == 0) {
                        add(move(sq, y * 8 + x, 0, 0));
                    } else {
                        if ((q & Black) == enemy) add(move(sq, y * 8 + x, 0, 0));
                        break;
                    }
                    x += df;
                    y += dr;
                }
            }
        }
    }
    //  castling: not out of check, through an attacked square, or into one
    //  (that last as any move is, by legal())
    if (color == White) {
        if ((rights & 1) != 0 && board[5] == 0 && board[6] == 0 && !attacked(board, 4, Black) && !attacked(board, 5, Black))
            add(move(4, 6, 0, Castle));
        if (
            (rights & 2) != 0 &&
            board[1] == 0 &&
            board[2] == 0 &&
            board[3] == 0 &&
            !attacked(board, 4, Black) &&
            !attacked(board, 3, Black)
        )
            add(move(4, 2, 0, Castle));
    } else {
        if (
            (rights & 4) != 0 &&
            board[61] == 0 &&
            board[62] == 0 &&
            !attacked(board, 60, White) &&
            !attacked(board, 61, White)
        )
            add(move(60, 62, 0, Castle));
        if (
            (rights & 8) != 0 &&
            board[57] == 0 &&
            board[58] == 0 &&
            board[59] == 0 &&
            !attacked(board, 60, White) &&
            !attacked(board, 59, White)
        )
            add(move(60, 58, 0, Castle));
    }
}

//  The pieces as they stand after the move, on |b|
function place(b: StaticArray<i32>, m: i32, color: i32): void {
    const from = fromOf(m);
    const to = toOf(m);
    const promo = promoOf(m);
    const flags = flagsOf(m);
    const p = b[from];
    b[from] = 0;
    if ((flags & EnPassant) != 0) b[to + (color == White ? -8 : 8)] = 0;
    if ((flags & Castle) != 0) {
        if (to == 6) {
            b[5] = b[7];
            b[7] = 0;
        } else if (to == 2) {
            b[3] = b[0];
            b[0] = 0;
        } else if (to == 62) {
            b[61] = b[63];
            b[63] = 0;
        } else if (to == 58) {
            b[59] = b[56];
            b[56] = 0;
        }
    }
    b[to] = promo != 0 ? promo | color : p;
}

//  Whether the move leaves its side's king out of check
export function legal(m: i32): bool {
    for (let i = 0; i < 64; i++) trial[i] = board[i];
    place(trial, m, toMove);
    return !attacked(trial, kingOf(trial, toMove), toMove ^ Black);
}

//  The legal moves of the side to move, into Legal
export function generateLegal(): void {
    generate();
    legalCount = 0;
    for (let i = 0; i < moveCount; i++) {
        const m = Moves[i];
        if (legal(m)) {
            Legal[legalCount] = m;
            legalCount++;
        }
    }
}

//  Plays a legal move
export function play(m: i32): void {
    const from = fromOf(m);
    const to = toOf(m);
    const flags = flagsOf(m);
    const pawn = (board[from] & 7) == Pawn;
    const takes = board[to] != 0 || (flags & EnPassant) != 0;
    place(board, m, toMove);
    if (from == 4) rights &= ~3;
    if (from == 60) rights &= ~12;
    if (from == 0 || to == 0) rights &= ~2;
    if (from == 7 || to == 7) rights &= ~1;
    if (from == 56 || to == 56) rights &= ~8;
    if (from == 63 || to == 63) rights &= ~4;
    epSquare = (flags & DoublePush) != 0 ? (from + to) >> 1 : -1;
    halfmoves = pawn || takes ? 0 : halfmoves + 1;
    if (toMove == Black) fullmoves++;
    toMove ^= Black;
}

//  A move as its squares, e2e4, and a piece promoted to: e7e8q
export function moveText(m: i32): string {
    const promo = promoOf(m);
    return squareName(fromOf(m)) + squareName(toOf(m)) + (promo != 0 ? Letters.charAt(promo | Black) : '');
}

//  A legal move as players write it (SAN), before it is played, with the
//  legal moves generated: Nf3, exd5, Nbd2, R1e2, e8=Q, O-O. The caller
//  adds + or # once it is played
export function san(m: i32): string {
    const from = fromOf(m);
    const to = toOf(m);
    const flags = flagsOf(m);
    if ((flags & Castle) != 0) return (to & 7) == 6 ? 'O-O' : 'O-O-O';
    const kind = board[from] & 7;
    const takes = board[to] != 0 || (flags & EnPassant) != 0;
    if (kind == Pawn) {
        let s = takes ? String.fromCharCode(0x61 + (from & 7)) + 'x' : '';
        s += squareName(to);
        const promo = promoOf(m);
        if (promo != 0) s += '=' + Letters.charAt(promo);
        return s;
    }
    let s = Letters.charAt(kind);
    //  another piece of its kind that can go there: say which, by its file,
    //  else its rank, else its square
    let other = false;
    let sameFile = false;
    let sameRank = false;
    for (let i = 0; i < legalCount; i++) {
        const o = Legal[i];
        const f = fromOf(o);
        if (f == from || toOf(o) != to || (board[f] & 7) != kind) continue;
        other = true;
        if ((f & 7) == (from & 7)) sameFile = true;
        if (f >> 3 == from >> 3) sameRank = true;
    }
    if (other) {
        if (!sameFile) s += String.fromCharCode(0x61 + (from & 7));
        else if (!sameRank) s += String.fromCharCode(0x31 + (from >> 3));
        else s += squareName(from);
    }
    return s + (takes ? 'x' : '') + squareName(to);
}

//  Too little to mate with, by either side: kings alone, a king and a
//  knight or a bishop against a king, or bishops all on squares of one
//  colour
export function cannotMate(): bool {
    let knights = 0;
    let light = 0;
    let dark = 0;
    for (let sq = 0; sq < 64; sq++) {
        const kind = board[sq] & 7;
        if (kind == 0 || kind == King) continue;
        if (kind == Pawn || kind == Rook || kind == Queen) return false;
        if (kind == Knight) knights++;
        else if ((((sq & 7) + (sq >> 3)) & 1) == 1) light++;
        else dark++;
    }
    if (knights + light + dark <= 1) return true;
    return knights == 0 && (light == 0 || dark == 0);
}

//  Whether |color| alone can't checkmate whatever the other side does: a
//  lone king, or a king and one knight or bishop (for a game lost on time,
//  which is then a draw)
export function sideCannotMate(color: i32): bool {
    let minors = 0;
    for (let sq = 0; sq < 64; sq++) {
        const p = board[sq];
        if (p == 0 || (p & 8) != color) continue;
        const kind = p & 7;
        if (kind == King) continue;
        if (kind == Knight || kind == Bishop) minors++;
        else return false;
    }
    return minors <= 1;
}

//  The position, for telling repetitions apart: where the pieces stand,
//  who moves, castling, and an en passant square only if a pawn can take
//  there. Call after generateLegal(). FNV-1a, 64 bits, in hex
export function positionKey(): string {
    let ep = false;
    for (let i = 0; i < legalCount; i++) {
        if ((flagsOf(Legal[i]) & EnPassant) != 0) ep = true;
    }
    return hash(placement() + (toMove == White ? ' w ' : ' b ') + rightsText() + (ep ? ' ' + squareName(epSquare) : ' -'));
}

export function hash(s: string): string {
    let h: u64 = 0xcbf29ce484222325;
    for (let i = 0; i < s.length; i++) {
        h ^= <u64>s.charCodeAt(i);
        h *= 0x100000001b3;
    }
    return h.toString(16);
}

//  A move people say, among the legal moves of the side to move: by its
//  squares (e2e4, e2-e4, e7e8q), or as players write them (e4, Nf3, exd5,
//  Nbd2, e8=Q, O-O); or what's wrong with it, as one of these
export const NotAMove: i32 = -1;
export const NotPossible: i32 = -2;
export const IntoCheck: i32 = -3;
export const Ambiguous: i32 = -4;

function isDigit(c: i32): bool {
    return c >= 0x31 && c <= 0x38;
}
function isFile(c: i32): bool {
    return c >= 0x61 && c <= 0x68;
}

export function find(text: string): i32 {
    //  letters and digits only
    let s = '';
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if ((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) {
            s += String.fromCharCode(c);
        }
    }
    let piece = 0;
    let promo = 0;
    let to = -1;
    let ff = -1;
    let fr = -1;
    let castle = false;
    const upper = s.toUpperCase();
    if (upper == 'OO' || upper == '00' || upper == 'OOO' || upper == '000') {
        castle = true;
        const long = s.length == 3;
        to = toMove == White ? (long ? 2 : 6) : long ? 58 : 62;
        piece = King;
    } else {
        let start = 0;
        let end = s.length;
        if (end < 2) return NotAMove;
        //  a piece's letter: capital, or small where it isn't a file's
        const first = s.charCodeAt(0);
        if (first == 0x50 || first == 0x4e || first == 0x42 || first == 0x52 || first == 0x51 || first == 0x4b) {
            piece = pieceOf(first) & 7;
            start = 1;
        } else if (first == 0x6e || first == 0x72 || first == 0x71 || first == 0x6b) {
            piece = pieceOf(first) & 7;
            start = 1;
        }
        //  a promotion, after the square
        const last = s.charCodeAt(end - 1);
        const promoted = pieceOf(last) & 7;
        if (end - start >= 3 && promoted >= Knight && promoted <= Queen && isDigit(s.charCodeAt(end - 2))) {
            promo = promoted;
            end--;
        }
        //  the rest: a square, after a file, a rank or a square to say
        //  which piece; an x for a capture, said or not
        let core = '';
        for (let i = start; i < end; i++) {
            const c = s.charCodeAt(i);
            if (c != 0x78) core += String.fromCharCode(c);
        }
        const n = core.length;
        if (n < 2 || n > 4) return NotAMove;
        const tf = core.charCodeAt(n - 2);
        const tr = core.charCodeAt(n - 1);
        if (!isFile(tf) || !isDigit(tr)) return NotAMove;
        to = (tr - 0x31) * 8 + (tf - 0x61);
        if (n == 4) {
            const a = core.charCodeAt(0);
            const b = core.charCodeAt(1);
            if (!isFile(a) || !isDigit(b)) return NotAMove;
            ff = a - 0x61;
            fr = b - 0x31;
        } else if (n == 3) {
            const a = core.charCodeAt(0);
            if (isFile(a)) ff = a - 0x61;
            else if (isDigit(a)) fr = a - 0x31;
            else return NotAMove;
        }
        //  without a letter, a pawn's, unless both its squares are said
        if (piece == 0 && !(ff >= 0 && fr >= 0)) piece = Pawn;
    }
    generate();
    let found = 0;
    let fits = 0;
    let chosen = NotPossible;
    for (let i = 0; i < moveCount; i++) {
        const m = Moves[i];
        if (toOf(m) != to) continue;
        const from = fromOf(m);
        if (piece != 0 && (board[from] & 7) != piece) continue;
        if (ff >= 0 && (from & 7) != ff) continue;
        if (fr >= 0 && from >> 3 != fr) continue;
        if (castle && (flagsOf(m) & Castle) == 0) continue;
        const pm = promoOf(m);
        if (pm != 0 && pm != (promo != 0 ? promo : Queen)) continue;
        if (pm == 0 && promo != 0) continue;
        found++;
        if (legal(m)) {
            fits++;
            chosen = m;
        }
    }
    if (found == 0) return NotPossible;
    if (fits == 0) return IntoCheck;
    if (fits > 1) return Ambiguous;
    return chosen;
}
