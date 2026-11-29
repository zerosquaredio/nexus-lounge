//  A chessboard people play on: a live object program for the Cyberspace
//  Framework hub, of the shared `chess` type, with a `status` too
//  (build_object_actions.md §7). Its actions:
//
//    sit    take a seat, white or black (the one free if not said)
//    stand  leave your seat
//    move   play a move, as e2e4 or as players write it (Nf3, O-O)
//    reset  set the pieces up again: for the players, or anyone when no
//           one is seated and no game is going on
//
//  Every rule of chess is kept (board.ts): a game ends in checkmate,
//  stalemate, or a draw by threefold repetition, the fifty-move rule or
//  too little to mate with. A seat whose player hasn't acted for ten
//  minutes may be taken by someone else.
//
//  It runs only when someone acts (and once when the hub takes it), and
//  keeps the position, the seats and the positions since the last capture
//  or pawn move as its working state. Its input is not used.

import { parse, quote, Value, Kind } from './json';
import {
    Ambiguous,
    IntoCheck,
    NotAMove,
    NotPossible,
    Start,
    White,
    cannotMate,
    fen,
    find,
    generateLegal,
    halfmoves,
    hash,
    inCheck,
    legalCount,
    load,
    moveText,
    play,
    positionKey,
    toMove,
} from './board';

@external('cyberspace', 'input_len')
declare function input_len(): i32;
@external('cyberspace', 'input_read')
declare function input_read(ptr: usize): void;
@external('cyberspace', 'values')
declare function host_values(ptr: usize, len: i32): void;
@external('cyberspace', 'keep')
declare function host_keep(ptr: usize, len: i32): void;
@external('cyberspace', 'refuse')
declare function host_refuse(ptr: usize, len: i32): void;
@external('cyberspace', 'log')
declare function host_log(ptr: usize, len: i32): void;

function setValues(json: string): void {
    const b = String.UTF8.encode(json);
    host_values(changetype<usize>(b), b.byteLength);
}
function keep(json: string): void {
    const b = String.UTF8.encode(json);
    host_keep(changetype<usize>(b), b.byteLength);
}
function refuse(why: string): void {
    const b = String.UTF8.encode(why);
    host_refuse(changetype<usize>(b), b.byteLength);
}
function log(line: string): void {
    const b = String.UTF8.encode(line);
    host_log(changetype<usize>(b), b.byteLength);
}

function str(v: Value | null): string {
    return v != null && v.isStr() ? v.str : '';
}

//  Text cut to |max| UTF-16 units, not between a surrogate pair's halves
function clip(s: string, max: i32): string {
    if (s.length <= max) return s;
    let end = max;
    const c = s.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end--;
    return s.substring(0, end);
}

//  Seconds since 1970 from the hub's time, ISO 8601, or 0
function digitsAt(s: string, from: i32, n: i32): i32 {
    let v = 0;
    for (let i = from; i < from + n; i++) {
        const c = s.charCodeAt(i);
        if (c < 0x30 || c > 0x39) return -1;
        v = v * 10 + (c - 0x30);
    }
    return v;
}
function seconds(iso: string): i64 {
    if (iso.length < 19) return 0;
    let y = digitsAt(iso, 0, 4);
    const m = digitsAt(iso, 5, 2);
    const d = digitsAt(iso, 8, 2);
    const h = digitsAt(iso, 11, 2);
    const mi = digitsAt(iso, 14, 2);
    const s = digitsAt(iso, 17, 2);
    if (y < 0 || m < 1 || m > 12 || d < 1 || h < 0 || mi < 0 || s < 0) return 0;
    //  days from the civil date (H. Hinnant's)
    if (m <= 2) y--;
    const era = y / 400;
    const yoe = y - era * 400;
    const doy = (153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1;
    const doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    const days = <i64>era * 146097 + <i64>doe - 719468;
    return days * 86400 + <i64>(h * 3600 + mi * 60 + s);
}

//  A seat's player, kept by a hash of who they are, and when they last
//  acted
class Seat {
    who: string = '';
    name: string = '';
    at: i64 = 0;
}
//  a seat is free for someone else after this long without its player
const Idle: i64 = 10 * 60;

function readSeat(v: Value | null): Seat {
    const s = new Seat();
    if (v == null) return s;
    s.who = clip(str(v.get('h')), 20);
    s.name = clip(str(v.get('n')), 60);
    const t = v.get('t');
    if (t != null && t.isNum()) s.at = <i64>t.num;
    if (s.name.length == 0) s.who = '';
    return s;
}
function seatJson(s: Seat): string {
    if (s.who.length == 0) return 'null';
    return '{"h":' + quote(s.who) + ',"n":' + quote(s.name) + ',"t":' + s.at.toString() + '}';
}
function held(s: Seat, now: i64): bool {
    return s.who.length > 0 && now - s.at <= Idle;
}

function sideName(color: i32): string {
    return color == White ? 'white' : 'black';
}
function capital(s: string): string {
    return s.charAt(0).toUpperCase() + s.substring(1);
}

//  How the game stands: waiting, playing, check, checkmate, stalemate,
//  draw. Call after generateLegal(); |key| is the position's
let drawnBy = '';
function standing(moves: i32, bothSeated: bool, history: string[], key: string): string {
    drawnBy = '';
    const check = inCheck();
    if (legalCount == 0) return check ? 'checkmate' : 'stalemate';
    let seen = 0;
    for (let i = 0; i < history.length; i++) {
        if (history[i] == key) seen++;
    }
    if (seen >= 3) {
        drawnBy = 'Draw by threefold repetition';
        return 'draw';
    }
    if (halfmoves >= 100) {
        drawnBy = 'Draw by the fifty-move rule';
        return 'draw';
    }
    if (cannotMate()) {
        drawnBy = 'Draw: neither side can checkmate';
        return 'draw';
    }
    if (moves == 0 && !bothSeated) return 'waiting';
    return check ? 'check' : 'playing';
}

function over(state: string): bool {
    return state == 'checkmate' || state == 'stalemate' || state == 'draw';
}

export function step(): void {
    const len = input_len();
    const buf = new ArrayBuffer(len);
    input_read(changetype<usize>(buf));
    const all = parse(String.UTF8.decode(buf));
    if (all == null) {
        log('the input is not JSON');
        return;
    }
    const kept = all.get('state');
    const action = all.get('action');
    const now = seconds(str(all.get('time')));

    //  what it kept: the position, the seats, the game so far
    let position = kept != null ? str(kept.get('fen')) : '';
    if (position.length == 0 || position.length > 100 || !load(position)) {
        if (position.length > 0) log('the kept position was not one; setting up again');
        position = Start;
        load(Start);
    }
    const white = readSeat(kept != null ? kept.get('w') : null);
    const black = readSeat(kept != null ? kept.get('b') : null);
    let last = kept != null ? clip(str(kept.get('last')), 5) : '';
    let moves = 0;
    const m = kept != null ? kept.get('moves') : null;
    if (m != null && m.isNum() && m.num >= 0 && m.num <= 10000) moves = <i32>m.num;
    let history: string[] = [];
    const h = kept != null ? kept.get('hist') : null;
    if (h != null && h.kind == Kind.Arr) {
        for (let i = 0; i < 101; i++) {
            const v = h.at(i);
            if (v == null) break;
            history.push(clip(str(v), 20));
        }
    }
    generateLegal();
    let key = positionKey();
    if (history.length == 0) history.push(key);
    let state = standing(moves, held(white, now) && held(black, now), history, key);

    if (action != null) {
        const name = str(action.get('name'));
        const args = action.get('args');
        const by = action.get('by');
        const me = hash(by != null ? str(by.get('id')) : '');
        let label = clip(by != null ? str(by.get('label')) : '', 60);
        if (label.length == 0) label = 'someone';
        const atWhite = white.who == me;
        const atBlack = black.who == me;

        if (name == 'sit') {
            const want = args != null ? str(args.get('side')) : '';
            let side = want;
            //  a side not said is the one free; one person may play both
            //  sides only by saying so
            if (side.length == 0) {
                if (atWhite || atBlack) {
                    refuse("You're seated already.");
                    return;
                }
                if (!held(white, now)) side = 'white';
                else if (!held(black, now)) side = 'black';
                else {
                    refuse('Both seats are taken.');
                    return;
                }
            }
            if (side != 'white' && side != 'black') {
                refuse('Sit at white or black.');
                return;
            }
            const seat = side == 'white' ? white : black;
            if (seat.who == me) {
                refuse("You're seated at " + side + ' already.');
                return;
            }
            if (held(seat, now)) {
                refuse(capital(side) + "'s seat is taken, by " + seat.name + '.');
                return;
            }
            seat.who = me;
            seat.name = label;
            log(label + ' sits at ' + side);
        } else if (name == 'stand') {
            if (!atWhite && !atBlack) {
                refuse("You aren't seated.");
                return;
            }
            if (atWhite) white.who = '';
            if (atBlack) black.who = '';
            log(label + ' stands up');
        } else if (name == 'move') {
            if (over(state)) {
                refuse('The game is over: reset the board to play again.');
                return;
            }
            const side = sideName(toMove);
            const seat = toMove == White ? white : black;
            if (seat.who != me) {
                if (atWhite || atBlack) refuse("It's " + side + "'s move.");
                else if (seat.who.length == 0) refuse('Sit at ' + side + ' to play its moves.');
                else refuse('Only the players move: ' + side + ' is ' + seat.name + '.');
                return;
            }
            const text = args != null ? str(args.get('move')) : '';
            const found = find(clip(text, 20));
            if (found == NotAMove) {
                refuse('Say a move as e2e4, or as Nf3.');
                return;
            }
            if (found == NotPossible) {
                refuse("That move isn't possible here.");
                return;
            }
            if (found == IntoCheck) {
                refuse('That would leave your king in check.');
                return;
            }
            if (found == Ambiguous) {
                refuse('More than one piece can go there: say which, as Nbd2 or b1d2.');
                return;
            }
            play(found);
            moves++;
            last = moveText(found);
            generateLegal();
            key = positionKey();
            if (halfmoves == 0) history = [];
            history.push(key);
            if (history.length > 101) history.shift();
            log(label + ' (' + side + ') ' + last);
        } else if (name == 'reset') {
            if (!atWhite && !atBlack) {
                if (held(white, now) || held(black, now)) {
                    refuse('Only the players can reset the board.');
                    return;
                }
                if (moves > 0 && !over(state)) {
                    refuse('A game is going on: sit down to reset it.');
                    return;
                }
            }
            if (moves == 0 && fen() == Start) {
                refuse('The board is set up already.');
                return;
            }
            load(Start);
            moves = 0;
            last = '';
            generateLegal();
            key = positionKey();
            history = [key];
            log(label + ' resets the board');
        } else {
            refuse("The chessboard can't do that.");
            return;
        }
        //  acting keeps a player's seat
        if (white.who == me) white.at = now;
        if (black.who == me) black.at = now;
        state = standing(moves, held(white, now) && held(black, now), history, key);
    }

    //  its values: the chess type's, and a status in words
    const turn = sideName(toMove);
    let values =
        '{"board":' +
        quote(fen()) +
        ',"turn":"' +
        turn +
        '","state":"' +
        state +
        '","moves":' +
        moves.toString();
    if (last.length > 0) values += ',"lastMove":' + quote(last);
    if (white.who.length > 0) values += ',"white":' + quote(white.name);
    if (black.who.length > 0) values += ',"black":' + quote(black.name);
    let words = '';
    let mood = 'neutral';
    if (state == 'waiting') {
        const free = held(white, now) ? 'black' : held(black, now) ? 'white' : '';
        words = free.length > 0 ? 'Waiting for someone to play ' + free : 'Waiting for players';
    } else if (state == 'playing') {
        words = capital(turn) + ' to move';
    } else if (state == 'check') {
        words = capital(turn) + ' to move, in check';
        mood = 'warning';
    } else if (state == 'checkmate') {
        words = 'Checkmate: ' + (toMove == White ? 'black' : 'white') + ' wins';
        mood = 'good';
    } else if (state == 'stalemate') {
        words = 'Stalemate: a draw';
    } else {
        words = drawnBy;
    }
    values += ',"status":{"text":' + quote(words) + ',"state":"' + mood + '"}}';
    setValues(values);

    let hist = '';
    for (let i = 0; i < history.length; i++) {
        hist += (i > 0 ? ',' : '') + quote(history[i]);
    }
    keep(
        '{"fen":' +
            quote(fen()) +
            ',"w":' +
            seatJson(white) +
            ',"b":' +
            seatJson(black) +
            ',"last":' +
            quote(last) +
            ',"moves":' +
            moves.toString() +
            ',"hist":[' +
            hist +
            ']}'
    );
}
