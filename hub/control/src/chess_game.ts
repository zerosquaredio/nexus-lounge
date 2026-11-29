//  A chessboard's game as a record (build_object_actions.md §6.5): its
//  moves numbered, for the object's page and the map, and as a PGN file,
//  the form chess programs read, built from the chess type's values: the
//  moves as players write them (history), the position the record starts
//  from if not the start (from), the players and the result; and its
//  clocks (§6.6), as they stand at a given time.

import { isFen } from './object_types.ts';

type Values = Record<string, number | boolean | string>;

//  A move's number and its two halves, white's then black's ('' where the
//  record starts with black, or ends after white)
export interface NumberedMove {
    n: number;
    white: string;
    black: string;
}

//  The game's moves, numbered from where its record starts
export function numberedMoves(v: Values): NumberedMove[] {
    const history = 'string' === typeof v.history ? v.history.split(' ').filter(Boolean) : [];
    const from = 'string' === typeof v.from && isFen(v.from) ? v.from.split(' ') : null;
    let n = from ? Math.max(1, Number(from[5]) || 1) : 1;
    let blackFirst = from?.[1] === 'b';
    const out: NumberedMove[] = [];
    for (let i = 0; i < history.length; ) {
        if (blackFirst) {
            out.push({ n, white: '', black: history[i]! });
            i++;
            blackFirst = false;
        } else {
            out.push({ n, white: history[i]!, black: history[i + 1] ?? '' });
            i += 2;
        }
        n++;
    }
    return out;
}

//  The moves as one line: "1. e4 e5 2. Nf3", "12... Nf6 13. Bb5"
export function movesText(v: Values): string {
    return numberedMoves(v)
        .map(m => (m.white ? `${m.n}. ${m.white}${m.black ? ` ${m.black}` : ''}` : `${m.n}... ${m.black}`))
        .join(' ');
}

//  Each side's time left at |now|, in milliseconds, and whose is running,
//  or null for a board without a clock
export interface Clocks {
    white: number;
    black: number;
    running: 'white' | 'black' | null;
}
export function clocksAt(v: Values, now: number): Clocks | null {
    if ('number' !== typeof v.whiteClock || 'number' !== typeof v.blackClock) {
        return null;
    }
    const since = 'string' === typeof v.clockSince ? Date.parse(v.clockSince) : NaN;
    const running = Number.isFinite(since) ? ('black' === v.turn ? 'black' : 'white') : null;
    const gone = running ? Math.max(0, now - since) : 0;
    return {
        white: Math.max(0, v.whiteClock - ('white' === running ? gone : 0)),
        black: Math.max(0, v.blackClock - ('black' === running ? gone : 0)),
        running,
    };
}

//  A time left as a clock shows it: 4:05, 1:02:03; a part second counts
//  as a second, so 0:00 is only time up
export function clockText(ms: number): string {
    const s = Math.ceil(Math.max(0, ms) / 1000);
    const two = (n: number) => String(n).padStart(2, '0');
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

//  Both clocks in words: "White 4:05 (running) · Black 5:00"
export function clocksText(v: Values, now: number): string {
    const c = clocksAt(v, now);
    if (!c) {
        return '';
    }
    const side = (name: 'white' | 'black') =>
        `${'white' === name ? 'White' : 'Black'} ${clockText(c[name])}${c.running === name ? ' (running)' : ''}`;
    return `${side('white')} · ${side('black')}`;
}

//  the clocks the chessboard offers by name (programs/chess)
const Speeds: Record<string, string> = { '120+1': 'bullet', '300+3': 'blitz', '900+10': 'rapid', '1800+20': 'classical' };

//  A time control (300+3) in words: "blitz: 5 minutes a side, 3 seconds
//  added a move"
export function timeControlWords(tc: unknown): string {
    const m = 'string' === typeof tc ? /^(\d+)\+(\d+)$/.exec(tc) : null;
    if (!m) {
        return '';
    }
    const minutes = Number(m[1]) / 60;
    const plus = Number(m[2]);
    const base = `${minutes} minute${1 === minutes ? '' : 's'} a side`;
    const words = plus ? `${base}, ${plus} second${1 === plus ? '' : 's'} added a move` : base;
    const name = Speeds[tc as string];
    return name ? `${name}: ${words}` : words;
}

const tag = (name: string, value: string) => `[${name} "${value.replace(/[\\"]/g, c => `\\${c}`)}"]`;

//  The game as a PGN file: its seven tags (and its start, if not the
//  start), then its moves, wrapped at 79 columns, and its result
export function pgnOf(v: Values, site: string, date: Date | null): string {
    const result = 'string' === typeof v.result ? v.result : '*';
    const name = (s: unknown) => ('string' === typeof s && s ? s : '?');
    const day = date
        ? `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, '0')}.${String(date.getUTCDate()).padStart(2, '0')}`
        : '????.??.??';
    const tags = [
        tag('Event', 'Casual game'),
        tag('Site', site),
        tag('Date', day),
        tag('Round', '-'),
        tag('White', name(v.white)),
        tag('Black', name(v.black)),
        tag('Result', result),
    ];
    if ('string' === typeof v.timeControl && /^\d+\+\d+$/.test(v.timeControl)) {
        tags.push(tag('TimeControl', v.timeControl));
    }
    if ('string' === typeof v.from && isFen(v.from)) {
        tags.push(tag('SetUp', '1'), tag('FEN', v.from));
    }
    const words = `${movesText(v)} ${result}`.trim().split(' ');
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
        if (line && line.length + 1 + w.length > 79) {
            lines.push(line);
            line = w;
        } else {
            line = line ? `${line} ${w}` : w;
        }
    }
    if (line) {
        lines.push(line);
    }
    return `${tags.join('\n')}\n\n${lines.join('\n')}\n`;
}
