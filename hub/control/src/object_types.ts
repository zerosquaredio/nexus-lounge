//  Shared value types for live objects (compute spec §1.1; build spec of the
//  live object slice, §3 "the weather type"; build_value_types.md §2). Every
//  value a program sets is checked here against its type before anyone sees
//  it: a value outside its limits is dropped alone, and names the type
//  doesn't have are ignored.

export type ValueSpec =
    | { kind: 'number'; min: number; max: number; unit?: string }
    | { kind: 'boolean' }
    //  a time, ISO 8601, not in the future and not older than maxAgeMs
    | { kind: 'time'; maxAgeMs: number }
    //  a label shown to everyone: plain text, cut short
    | { kind: 'label'; maxLength: number }
    //  one of a few words
    | { kind: 'choice'; of: string[] };

const Big = 1e12;
const Year = 365 * 24 * 60 * 60 * 1000;

export const ValueTypes: Record<string, Record<string, ValueSpec>> = {
    weather: {
        temperature: { kind: 'number', min: -90, max: 60, unit: '°C' },
        precipitation: { kind: 'number', min: 0, max: 500, unit: 'mm' },
        code: { kind: 'number', min: 0, max: 99, unit: 'WMO code' },
        cloudCover: { kind: 'number', min: 0, max: 100, unit: '%' },
        windSpeed: { kind: 'number', min: 0, max: 500, unit: 'km/h' },
        windDirection: { kind: 'number', min: 0, max: 360, unit: '°' },
        isDay: { kind: 'boolean' },
        observedAt: { kind: 'time', maxAgeMs: 24 * 60 * 60 * 1000 },
        place: { kind: 'label', maxLength: 60 },
    },
    counter: {
        value: { kind: 'number', min: -Big, max: Big },
        unit: { kind: 'label', maxLength: 16 },
        label: { kind: 'label', maxLength: 40 },
    },
    status: {
        text: { kind: 'label', maxLength: 80 },
        state: { kind: 'choice', of: ['good', 'warning', 'bad', 'neutral'] },
        since: { kind: 'time', maxAgeMs: 10 * Year },
    },
    gauge: {
        value: { kind: 'number', min: -Big, max: Big },
        min: { kind: 'number', min: -Big, max: Big },
        max: { kind: 'number', min: -Big, max: Big },
        unit: { kind: 'label', maxLength: 16 },
        label: { kind: 'label', maxLength: 40 },
    },
    price: {
        amount: { kind: 'number', min: 0, max: 1e15 },
        currency: { kind: 'label', maxLength: 10 },
        change: { kind: 'number', min: -100, max: 100000, unit: '%' },
        period: { kind: 'label', maxLength: 16 },
        label: { kind: 'label', maxLength: 40 },
        observedAt: { kind: 'time', maxAgeMs: 7 * 24 * 60 * 60 * 1000 },
    },
    //  a game of chess (build_object_actions.md §7.1): the position as FEN,
    //  whose turn, how the game stands, the last move (e2e4, e7e8q), who
    //  plays, and the moves made (by either side)
    chess: {
        board: { kind: 'label', maxLength: 100 },
        turn: { kind: 'choice', of: ['white', 'black'] },
        state: {
            kind: 'choice',
            of: ['waiting', 'playing', 'check', 'checkmate', 'stalemate', 'draw', 'resigned', 'timeout'],
        },
        lastMove: { kind: 'label', maxLength: 5 },
        white: { kind: 'label', maxLength: 60 },
        black: { kind: 'label', maxLength: 60 },
        moves: { kind: 'number', min: 0, max: 10000 },
        //  the game's moves as players write them (SAN), from |from| if the
        //  record doesn't start at the start; how it ended; an offer standing
        history: { kind: 'label', maxLength: 1400 },
        from: { kind: 'label', maxLength: 100 },
        result: { kind: 'choice', of: ['1-0', '0-1', '1/2-1/2'] },
        offer: { kind: 'choice', of: ['draw', 'restart'] },
        offeredBy: { kind: 'choice', of: ['white', 'black'] },
        //  a clock (build_object_actions.md §6.6): the time control as PGN
        //  gives it (300+3: seconds a side, and added a move), what each
        //  side has left in milliseconds, and since when the side to move's
        //  has been running, if it is
        timeControl: { kind: 'label', maxLength: 16 },
        whiteClock: { kind: 'number', min: 0, max: 86_400_000 },
        blackClock: { kind: 'number', min: 0, max: 86_400_000 },
        clockSince: { kind: 'time', maxAgeMs: 7 * 24 * 60 * 60 * 1000 },
    },
};

//  the shared types the hub knows, the first the slice's
export const TypeNames = Object.keys(ValueTypes);
//  the categories a type may be in (build_value_types.md §5.1): an open
//  list that only grows; one this hub doesn't know yet counts as other
export const Categories = ['game', 'weather', 'money', 'service', 'sensor', 'social', 'place', 'other'];
//  the shared types' own: counter and gauge are general shapes, so other
export const TypeCategories: Record<string, string> = {
    weather: 'weather',
    counter: 'other',
    status: 'service',
    gauge: 'other',
    price: 'money',
    chess: 'game',
};
export function categoryOf(type: string): string {
    const c = TypeCategories[type];
    return c && Categories.includes(c) ? c : 'other';
}
//  the types a grid look draws, by the field holding the board
//  (build_object_actions.md §6.3): chess as FEN, later draughts, Go and
//  noughts and crosses
export const GridTypes: Record<string, string> = { chess: 'board' };
//  the most types an object may have: its first and three more
export const MaxMoreTypes = 3;

//  A position as FEN: eight ranks of pieces and empty squares, eight
//  squares each, then whose move, castling, en passant and the counts
const FenRe =
    /^([pnbrqkPNBRQK1-8]{1,8}\/){7}[pnbrqkPNBRQK1-8]{1,8} [wb] (-|(?=[KQkq])K?Q?k?q?) (-|[a-h][36]) \d{1,3} \d{1,4}$/;
//  A move as players write it (SAN): O-O, Nbd2, exd5, e8=Q, Qh4#
const SanRe = /^(O-O(-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](x[a-h])?[1-8](=[QRBN])?)[+#]?$/;
export function isFen(s: string): boolean {
    return (
        FenRe.test(s) &&
        s
            .split(' ')[0]!
            .split('/')
            .every(rank => [...rank].reduce((n, c) => n + (/\d/.test(c) ? Number(c) : 1), 0) === 8)
    );
}

//  Checks across a type's values, after each value's own: a gauge needs
//  its value within its range (0 to 100 if not given), or keeps none of
//  the three; a chessboard's position is FEN and its last move two squares
const Across: Record<string, (v: Values) => void> = {
    chess: v => {
        if ('string' === typeof v.board && !isFen(v.board)) {
            delete v.board;
        }
        if ('string' === typeof v.lastMove && !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(v.lastMove)) {
            delete v.lastMove;
        }
        if ('number' === typeof v.moves && !Number.isInteger(v.moves)) {
            delete v.moves;
        }
        if ('string' === typeof v.history && !v.history.split(' ').every(m => SanRe.test(m))) {
            delete v.history;
        }
        if ('string' === typeof v.from && !isFen(v.from)) {
            delete v.from;
        }
        if (!v.offer !== !v.offeredBy) {
            delete v.offer;
            delete v.offeredBy;
        }
        //  a clock is all of a time control and both sides' times, or none
        if (
            'string' !== typeof v.timeControl ||
            !/^\d{1,5}\+\d{1,3}$/.test(v.timeControl) ||
            !Number.isInteger(v.whiteClock) ||
            !Number.isInteger(v.blackClock)
        ) {
            delete v.timeControl;
            delete v.whiteClock;
            delete v.blackClock;
            delete v.clockSince;
        }
    },
    gauge: v => {
        const min = 'number' === typeof v.min ? v.min : 0;
        const max = 'number' === typeof v.max ? v.max : 100;
        const value = v.value;
        if (!(min < max) || ('number' === typeof value && (value < min || value > max))) {
            delete v.value;
            delete v.min;
            delete v.max;
        }
    },
};

export type Values = Record<string, number | boolean | string>;

//  A clock a little ahead of the hub's is no reason to drop a reading
const FutureSlackMs = 5 * 60 * 1000;

//  The values of |type| that hold, from what a program set: by its specs,
//  a shared type's own unless given (a board type's, board_types.ts)
export function checkValues(
    type: string,
    given: Record<string, unknown>,
    now: number,
    specs: Record<string, ValueSpec> | undefined = ValueTypes[type]
): Values {
    const out: Values = {};
    if (!specs) {
        return out;
    }
    for (const [name, spec] of Object.entries(specs)) {
        if (!Object.hasOwn(given, name)) {
            continue;
        }
        const v = given[name];
        switch (spec.kind) {
            case 'number':
                if ('number' === typeof v && Number.isFinite(v) && v >= spec.min && v <= spec.max) {
                    out[name] = v;
                }
                break;
            case 'boolean':
                if ('boolean' === typeof v) {
                    out[name] = v;
                }
                break;
            case 'time': {
                const t =
                    'string' === typeof v && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(v)
                        ? Date.parse(v)
                        : NaN;
                if (Number.isFinite(t) && t <= now + FutureSlackMs && now - t <= spec.maxAgeMs) {
                    out[name] = new Date(t).toISOString();
                }
                break;
            }
            case 'choice':
                if ('string' === typeof v && spec.of.includes(v)) {
                    out[name] = v;
                }
                break;
            case 'label': {
                if ('string' === typeof v) {
                    //  as chat is: no control or direction characters
                    const plain = v
                        .replace(/(?!‍)[\p{Cc}\p{Cf}]/gu, ' ')
                        .replace(/\s+/g, ' ')
                        .trim();
                    const cut = Array.from(plain).slice(0, spec.maxLength).join('').trim();
                    if (cut) {
                        out[name] = cut;
                    }
                }
                break;
            }
        }
    }
    Across[type]?.(out);
    return out;
}

//  The values of an object of several types: its first type's at the top
//  level, as a program of one type sets them, and each other's under its
//  type's name (build_value_types.md §2.2), each checked by its type alone;
//  |specsOf| gives a type's specs where it isn't a shared one
export function checkObjectValues(
    types: string[],
    given: Record<string, unknown>,
    now: number,
    specsOf: (type: string) => Record<string, ValueSpec> | undefined = type => ValueTypes[type]
): { values: Values; more: Record<string, Values> } {
    const [first, ...rest] = types;
    const more: Record<string, Values> = {};
    for (const type of rest) {
        const v = given[type];
        if (v && 'object' === typeof v && !Array.isArray(v)) {
            const checked = checkValues(type, v as Record<string, unknown>, now, specsOf(type));
            if (Object.keys(checked).length) {
                more[type] = checked;
            }
        }
    }
    return { values: first ? checkValues(first, given, now, specsOf(first)) : {}, more };
}
