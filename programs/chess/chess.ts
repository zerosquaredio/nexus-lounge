//  A chessboard people play on: a live object program for the Cyberspace
//  Framework hub, of the shared `chess` type, with a `status` too
//  (build_object_actions.md §7). Its actions:
//
//    sit    take a seat, white or black (the one free if not said)
//    stand  leave your seat
//    move   play a move, as e2e4 or as players write it (Nf3, O-O)
//    resign give up the game
//    draw   offer a draw, or agree to the one the other player offers
//    reset  set the pieces up again: for the players (in the middle of a
//           game, both agreeing), or anyone when no one is seated and no
//           game is going on
//    clock  choose the clock: none, bullet (2 minutes a side, a second
//           added a move), blitz (5+3), rapid (15+10) or classical
//           (30+20); for the players, or anyone when no one is seated,
//           and not in the middle of a game
//
//  Its input may give the clock it has until someone chooses one: by name,
//  { "clock": "blitz" }, or { "minutes": 5, "increment": 3 }, minutes a
//  side (1 to 180) and seconds added for each move (0 to 180), from the
//  next game on. A side's clock runs from the second move, and a side
//  whose time is up loses, or draws if the other side can't checkmate.
//  It asks the hub to run it again when a clock would run out, and when a
//  seat comes free.
//
//  Every rule of chess is kept (board.ts): a game ends in checkmate,
//  stalemate, a resignation, or a draw agreed or by threefold
//  repetition, the fifty-move rule or too little to mate with. An offer
//  stands until the other player moves. A seat whose player hasn't acted
//  for ten minutes may be taken by someone else, and a player whose
//  opponent's seat is empty decides alone.
//
//  It runs when someone acts, once when the hub takes it, and when it asked
//  to, and keeps the position, the seats, the game's moves as players write
//  them (its first played onto where the record starts, past 1300
//  characters), the clocks, and the positions since the last capture or
//  pawn move as its working state.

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
    san,
    sideCannotMate,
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
@external('cyberspace', 'wake')
declare function host_wake(seconds: i32): void;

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

//  Milliseconds since 1970 from the hub's time, or 0
function millis(iso: string): i64 {
    const s = seconds(iso);
    if (s == 0) return 0;
    let ms: i64 = 0;
    if (iso.length >= 23 && iso.charCodeAt(19) == 0x2e) {
        const f = digitsAt(iso, 20, 3);
        if (f >= 0) ms = <i64>f;
    }
    return s * 1000 + ms;
}

function two(n: i64): string {
    return n < 10 ? '0' + n.toString() : n.toString();
}
//  A time in milliseconds since 1970, as ISO 8601 (H. Hinnant's civil
//  from days)
function isoOf(ms: i64): string {
    const secs = ms / 1000;
    const days = secs / 86400;
    const rest = secs - days * 86400;
    const z = days + 719468;
    const era = z / 146097;
    const doe = z - era * 146097;
    const yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    const doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    const mp = (5 * doy + 2) / 153;
    const d = doy - (153 * mp + 2) / 5 + 1;
    const m = mp < 10 ? mp + 3 : mp - 9;
    const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    const f = ms - secs * 1000;
    return (
        y.toString() + '-' + two(m) + '-' + two(d) + 'T' + two(rest / 3600) + ':' + two((rest / 60) % 60) + ':' +
        two(rest % 60) + '.' + (f < 100 ? (f < 10 ? '00' : '0') : '') + f.toString() + 'Z'
    );
}

//  A whole number from |v| within limits, or -1
function num(v: Value | null, min: f64, max: f64): f64 {
    return v != null && v.isNum() && v.num >= min && v.num <= max ? Math.floor(v.num) : -1;
}

//  A seat's player, kept by a hash of who they are, and when they last
//  acted
class Seat {
    who: string = '';
    name: string = '';
    at: i64 = 0;
    //  its side has moved in a game still going: its player is the
    //  game's until it ends or is reset, however long they're away
    locked: bool = false;
}
//  a seat is free for someone else after this long without its player
const Idle: i64 = 10 * 60;
//  a game going on with no one acting for this long may be reset by
//  anyone near (left behind, it would hold the board for good)
const Abandoned: i64 = 30 * 60;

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
    return s.who.length > 0 && (s.locked || now - s.at <= Idle);
}
//  the seats locked by a game going on: a side that has moved (white from
//  the first move, black from the second)
function lockSeats(white: Seat, black: Seat, moves: i32, end: string): void {
    const on = end.length == 0 && moves > 0;
    white.locked = on && moves >= 1 && white.who.length > 0;
    black.locked = on && moves >= 2 && black.who.length > 0;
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


//  How the game stands, a resignation or a draw agreed (|end|: w or b, the
//  side that resigned, d a draw) first
//  (fw, fb: that side's time ran out; fd: it ran out against a side that
//  can't checkmate)
function standingOf(end: string, moves: i32, bothSeated: bool, history: string[], key: string): string {
    if (end == 'd') {
        drawnBy = 'Draw agreed';
        return 'draw';
    }
    if (end == 'fd') {
        drawnBy = capital(sideName(toMove)) + "'s time is up, but " + sideName(toMove ^ 8) + " can't checkmate: a draw";
        return 'draw';
    }
    if (end == 'w' || end == 'b') return 'resigned';
    if (end == 'fw' || end == 'fb') return 'timeout';
    return standing(moves, bothSeated, history, key);
}

function over(state: string): bool {
    return (
        state == 'checkmate' || state == 'stalemate' || state == 'draw' || state == 'resigned' || state == 'timeout'
    );
}
function going(state: string, moves: i32): bool {
    return moves > 0 && !over(state);
}

//  the game's moves kept, as players write them, at most this long: past
//  it the first are played onto |from|, the position the record starts at
const MaxGame = 1300;
//  the most a clock may show, in milliseconds: a day
const MaxClock: i64 = 86_400_000;

//  the clocks: the time control a game is played at (fixed when it starts),
//  what each side has left, and when the side to move's began running
let base: i64 = 0;
let inc: i64 = 0;
let cw: i64 = 0;
let cb: i64 = 0;
let ct: i64 = 0;
//  the clocks people may choose by name: minutes a side, seconds added a
//  move
const Speeds: string[] = ['none', 'bullet', 'blitz', 'rapid', 'classical'];
const SpeedMinutes: i32[] = [0, 2, 5, 15, 30];
const SpeedPlus: i32[] = [0, 1, 3, 10, 20];
function speedOf(name: string): i32 {
    for (let i = 0; i < Speeds.length; i++) {
        if (Speeds[i] == name) return i;
    }
    return -1;
}
//  the clock the next game starts with
let wantBase: i64 = 0;
let wantInc: i64 = 0;
//  from the one chosen, or else the input's
function wanted(chosen: string, given: Value | null): void {
    let i = speedOf(chosen);
    if (i < 0 && given != null) i = speedOf(str(given.get('clock')));
    if (i >= 0) {
        wantBase = <i64>SpeedMinutes[i] * 60_000;
        wantInc = <i64>SpeedPlus[i] * 1000;
        return;
    }
    const minutes = num(given != null ? given.get('minutes') : null, 1, 180);
    const plus = num(given != null ? given.get('increment') : null, 0, 180);
    wantBase = minutes > 0 ? <i64>minutes * 60_000 : 0;
    wantInc = minutes > 0 && plus > 0 ? <i64>plus * 1000 : 0;
}
//  whether the side to move's clock is running: from the second move on
function running(state: string, moves: i32): bool {
    return base > 0 && moves >= 2 && !over(state);
}
//  the side to move's time left, at |nowMs|
function leftOf(nowMs: i64): i64 {
    return (toMove == White ? cw : cb) - (nowMs - ct);
}
//  the side to move's clock stopped at |nowMs|
function charge(nowMs: i64): void {
    const left = max<i64>(0, leftOf(nowMs));
    if (toMove == White) cw = left;
    else cb = left;
    ct = nowMs;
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
    const nowMs = millis(str(all.get('time')));
    const now = nowMs / 1000;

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
    //  how it ended, if by a resignation or a draw agreed; what a player
    //  offers (d: a draw, r: to start again, then the side: dw, rb)
    let end = kept != null ? str(kept.get('end')) : '';
    if (end != 'w' && end != 'b' && end != 'd' && end != 'fw' && end != 'fb' && end != 'fd') end = '';
    let offer = kept != null ? str(kept.get('offer')) : '';
    if (offer != 'dw' && offer != 'db' && offer != 'rw' && offer != 'rb') offer = '';
    let game = kept != null ? clip(str(kept.get('game')), MaxGame + 20) : '';
    let from = kept != null ? clip(str(kept.get('from')), 100) : '';
    generateLegal();
    let key = positionKey();
    if (history.length == 0) history.push(key);
    lockSeats(white, black, moves, end);
    let state = standingOf(end, moves, held(white, now) && held(black, now), history, key);
    if (over(state)) {
        white.locked = false;
        black.locked = false;
    }

    //  the clock chosen, or the input's, from the next game; the game's own
    const given = all.get('input');
    let chosen = kept != null ? str(kept.get('speed')) : '';
    if (speedOf(chosen) < 0) chosen = '';
    wanted(chosen, given);
    base = kept != null ? <i64>num(kept.get('cbase'), 0, <f64>MaxClock) : -1;
    inc = kept != null ? <i64>num(kept.get('cinc'), 0, 180_000) : -1;
    cw = kept != null ? <i64>num(kept.get('cw'), 0, <f64>MaxClock) : -1;
    cb = kept != null ? <i64>num(kept.get('cb'), 0, <f64>MaxClock) : -1;
    ct = kept != null ? <i64>num(kept.get('ct'), 0, 1e14) : -1;
    if (moves == 0 || base < 0 || inc < 0 || cw < 0 || cb < 0 || ct < 0) {
        base = wantBase;
        inc = wantInc;
        cw = base;
        cb = base;
        ct = nowMs;
    }
    //  a clock run out, before anything else
    if (running(state, moves) && leftOf(nowMs) <= 0) {
        const side = sideName(toMove);
        if (toMove == White) cw = 0;
        else cb = 0;
        ct = nowMs;
        end = sideCannotMate(toMove ^ 8) ? 'fd' : 'f' + side.charAt(0);
        offer = '';
        log(capital(side) + "'s time is up");
        state = standingOf(end, moves, held(white, now) && held(black, now), history, key);
    }
    const wasRunning = running(state, moves);

    if (action != null) {
        const name = str(action.get('name'));
        const args = action.get('args');
        const by = action.get('by');
        const me = hash(by != null ? str(by.get('id')) : '');
        let label = clip(by != null ? str(by.get('label')) : '', 60);
        if (label.length == 0) label = 'someone';
        const atWhite = white.who == me;
        const atBlack = black.who == me;
        //  the side someone seated plays: the one to move, if they play both
        const mine = atWhite && atBlack ? sideName(toMove) : atWhite ? 'white' : 'black';
        const theirs = mine == 'white' ? 'black' : 'white';
        const theirSeat = mine == 'white' ? black : white;
        //  a player alone: the other seat is theirs too, or no one holds it
        const alone = (atWhite && atBlack) || !held(theirSeat, now);
        let restart = false;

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
            if ((atWhite && white.locked) || (atBlack && black.locked)) {
                refuse('The game is on: resign, or ask to start again, to leave it.');
                return;
            }
            if (atWhite) white.who = '';
            if (atBlack) black.who = '';
            //  what they offered goes with them
            if (offer.length > 0 && ((atWhite && offer.charAt(1) == 'w') || (atBlack && offer.charAt(1) == 'b'))) {
                offer = '';
            }
            log(label + ' stands up');
        } else if (name == 'move') {
            if (over(state)) {
                refuse('The game is over: reset the board to play again.');
                return;
            }
            const side = sideName(toMove);
            const seat = toMove == White ? white : black;
            //  a side no one holds is taken by moving its piece: a first
            //  move sits its mover at white; black's first, at black (the
            //  same person: a game alone, both sides theirs)
            if (seat.who != me && !held(seat, now)) {
                seat.who = me;
                seat.name = label;
                seat.at = now;
                log(label + ' sits at ' + side + ' by moving');
            }
            if (seat.who != me) {
                if (atWhite || atBlack) refuse("It's " + side + "'s move.");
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
            generateLegal();
            let said = san(found);
            //  the mover's clock, if it was running: what they took, and
            //  the increment
            if (wasRunning) {
                const left = min<i64>(MaxClock, leftOf(nowMs) + inc);
                if (toMove == White) cw = left;
                else cb = left;
            }
            ct = nowMs;
            play(found);
            moves++;
            last = moveText(found);
            generateLegal();
            if (inCheck()) said += legalCount == 0 ? '#' : '+';
            game += (game.length > 0 ? ' ' : '') + said;
            if (game.length > MaxGame) {
                //  the record's first moves, played onto where it starts
                const here = fen();
                load(from.length > 0 ? from : Start);
                while (game.length > MaxGame) {
                    const sp = game.indexOf(' ');
                    const first = sp < 0 ? game : game.substring(0, sp);
                    const f = find(first);
                    if (f < 0) {
                        game = '';
                        break;
                    }
                    play(f);
                    game = sp < 0 ? '' : game.substring(sp + 1);
                }
                from = fen();
                load(here);
                generateLegal();
            }
            key = positionKey();
            if (halfmoves == 0) history = [];
            history.push(key);
            if (history.length > 101) history.shift();
            //  moving answers the other side's offer: no
            if (offer.length > 0 && offer.charAt(1) != side.charAt(0)) offer = '';
            log(label + ' (' + side + ') ' + said);
        } else if (name == 'resign') {
            if (!atWhite && !atBlack) {
                refuse("You aren't seated.");
                return;
            }
            if (!going(state, moves)) {
                refuse(over(state) ? 'The game is over already.' : "The game hasn't started.");
                return;
            }
            end = mine.charAt(0);
            offer = '';
            log(label + ' (' + mine + ') resigns');
        } else if (name == 'draw') {
            if (!atWhite && !atBlack) {
                refuse("You aren't seated.");
                return;
            }
            if (!going(state, moves)) {
                refuse(over(state) ? 'The game is over already.' : "The game hasn't started.");
                return;
            }
            if (alone || offer == 'd' + theirs.charAt(0)) {
                end = 'd';
                offer = '';
                log(label + ' (' + mine + ') agrees to a draw');
            } else if (offer == 'd' + mine.charAt(0)) {
                refuse("You've offered a draw already: it's up to " + theirSeat.name + '.');
                return;
            } else {
                offer = 'd' + mine.charAt(0);
                log(label + ' (' + mine + ') offers a draw');
            }
        } else if (name == 'swap' || name == 'random') {
            //  before the first move: the players change sides (or a coin
            //  says who is white), the players or anyone when no one sits
            if (moves > 0) {
                refuse(over(state) ? 'Reset the board first: sides are chosen before a game.' : 'The game has started: sides are kept until it ends or is reset.');
                return;
            }
            if (!atWhite && !atBlack && (held(white, now) || held(black, now))) {
                refuse('Only the players can change sides.');
                return;
            }
            if (white.who.length == 0 && black.who.length == 0) {
                refuse('No one is seated yet.');
                return;
            }
            //  the coin: the time's millisecond, odd or even
            const flip = name == 'swap' || (nowMs & 1) == 1;
            if (flip) {
                const w = new Seat();
                w.who = white.who;
                w.name = white.name;
                w.at = white.at;
                white.who = black.who;
                white.name = black.name;
                white.at = black.at;
                black.who = w.who;
                black.name = w.name;
                black.at = w.at;
            }
            const wn = white.who.length > 0 ? white.name : 'no one';
            log(label + (name == 'swap' ? ' swaps sides' : ' draws sides') + ': white is ' + wn);
        } else if (name == 'clock') {
            const speed = args != null ? str(args.get('speed')) : '';
            if (speedOf(speed) < 0) {
                refuse('Choose a clock: none, bullet, blitz, rapid or classical.');
                return;
            }
            if (!atWhite && !atBlack && (held(white, now) || held(black, now))) {
                refuse('Only the players can choose the clock.');
                return;
            }
            if (going(state, moves)) {
                refuse('A game is going on: choose the clock before the next.');
                return;
            }
            chosen = speed;
            wanted(chosen, given);
            //  before the first move, for this game; after one, the next
            if (moves == 0) {
                base = wantBase;
                inc = wantInc;
                cw = base;
                cb = base;
                ct = nowMs;
            }
            log(label + ' chooses ' + (speed == 'none' ? 'no clock' : 'a ' + speed + ' clock'));
        } else if (name == 'reset') {
            const quiet = now - max<i64>(white.at, black.at) >= Abandoned;
            if (!atWhite && !atBlack && going(state, moves) && quiet) {
                //  a game left behind: anyone near may start again
                restart = true;
            } else if (!atWhite && !atBlack) {
                if (held(white, now) || held(black, now)) {
                    refuse('Only the players can reset the board.');
                    return;
                }
                if (going(state, moves)) {
                    refuse('A game is going on: sit down to reset it.');
                    return;
                }
                restart = true;
            } else if (!going(state, moves) || alone || offer == 'r' + theirs.charAt(0)) {
                //  in the middle of a game, both players agree
                restart = true;
            } else if (offer == 'r' + mine.charAt(0)) {
                refuse("You've asked to start again already: it's up to " + theirSeat.name + '.');
                return;
            } else {
                offer = 'r' + mine.charAt(0);
                log(label + ' (' + mine + ') asks to start again');
            }
            if (restart) {
                if (moves == 0 && fen() == Start) {
                    refuse('The board is set up already.');
                    return;
                }
                load(Start);
                moves = 0;
                last = '';
                end = '';
                offer = '';
                game = '';
                from = '';
                base = wantBase;
                inc = wantInc;
                cw = base;
                cb = base;
                ct = nowMs;
                generateLegal();
                key = positionKey();
                history = [key];
                log(label + ' resets the board');
            }
        } else {
            refuse("The chessboard can't do that.");
            return;
        }
        //  acting keeps a player's seat
        if (white.who == me) white.at = now;
        if (black.who == me) black.at = now;
        lockSeats(white, black, moves, end);
        state = standingOf(end, moves, held(white, now) && held(black, now), history, key);
        //  a game ended by a player stops the clock, charging the side to move
        if (wasRunning && !running(state, moves)) charge(nowMs);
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
    //  the players: before a game, only those still seated
    const waiting = state == 'waiting';
    if (white.who.length > 0 && (!waiting || held(white, now))) values += ',"white":' + quote(white.name);
    if (black.who.length > 0 && (!waiting || held(black, now))) values += ',"black":' + quote(black.name);
    if (game.length > 0) values += ',"history":' + quote(game);
    if (from.length > 0) values += ',"from":' + quote(from);
    let result = '';
    if (state == 'checkmate') result = toMove == White ? '0-1' : '1-0';
    else if (state == 'resigned') result = end == 'w' ? '0-1' : '1-0';
    else if (state == 'timeout') result = end == 'fw' ? '0-1' : '1-0';
    else if (state == 'stalemate' || state == 'draw') result = '1/2-1/2';
    if (result.length > 0) values += ',"result":"' + result + '"';
    const offerSide = offer.length > 0 ? (offer.charAt(1) == 'w' ? 'white' : 'black') : '';
    if (offer.length > 0) {
        values += ',"offer":"' + (offer.charAt(0) == 'd' ? 'draw' : 'restart') + '","offeredBy":"' + offerSide + '"';
    }
    const ticking = running(state, moves);
    if (base > 0) {
        values +=
            ',"timeControl":"' + (base / 1000).toString() + '+' + (inc / 1000).toString() + '","whiteClock":' +
            cw.toString() + ',"blackClock":' + cb.toString();
        if (ticking) values += ',"clockSince":' + quote(isoOf(ct));
    }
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
    } else if (state == 'resigned') {
        words = (end == 'w' ? 'White resigns: black' : 'Black resigns: white') + ' wins';
        mood = 'good';
    } else if (state == 'timeout') {
        words = (end == 'fw' ? "White's time is up: black" : "Black's time is up: white") + ' wins';
        mood = 'good';
    } else if (state == 'stalemate') {
        words = 'Stalemate: a draw';
    } else {
        words = drawnBy;
    }
    if (offer.length > 0) {
        words += '; ' + offerSide + (offer.charAt(0) == 'd' ? ' offers a draw' : ' asks to start again');
    }
    //  in a game, the player to move gone: their seat is free for others
    const toMoveSeat = toMove == White ? white : black;
    if (going(state, moves) && !held(toMoveSeat, now)) words += '; ' + turn + "'s seat is free";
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
            ',"end":' +
            quote(end) +
            ',"offer":' +
            quote(offer) +
            ',"game":' +
            quote(game) +
            ',"from":' +
            quote(from) +
            ',"speed":' +
            quote(chosen) +
            ',"cbase":' +
            base.toString() +
            ',"cinc":' +
            inc.toString() +
            ',"cw":' +
            cw.toString() +
            ',"cb":' +
            cb.toString() +
            ',"ct":' +
            ct.toString() +
            ',"hist":[' +
            hist +
            ']}'
    );

    //  when to run again: as the clock to move would run out, or a seat with
    //  someone in it comes free, unless the game is over
    let wakeMs: i64 = ticking ? leftOf(nowMs) : 0;
    if (!over(state)) {
        const seats: Seat[] = [white, black];
        for (let i = 0; i < 2; i++) {
            const seat = seats[i];
            //  (a seat locked by a game going on doesn't come free)
            if (!held(seat, now) || seat.locked) continue;
            const free = (seat.at + Idle + 1) * 1000 - nowMs;
            if (free > 0 && (wakeMs <= 0 || free < wakeMs)) wakeMs = free;
        }
    }
    if (wakeMs > 0) host_wake(<i32>min<i64>(7 * 86400, (wakeMs + 999) / 1000));
}
