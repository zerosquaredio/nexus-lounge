//  The chessboard (build_object_actions.md §7, stage 2): the `chess` value
//  type and its checks (src/object_types.ts); the framework's chess program
//  (programs/chess), run as the hub runs it, with its seats, its moves by
//  every rule, and how a game ends; and the board on an object's page
//  (src/object_page.ts).

import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { KeptObject } from '../src/board_objects.ts';
import { makeConfig } from '../src/config.ts';
import { LiveObjects } from '../src/live_objects.ts';
import { clocksText, clockText, movesText, pgnOf, timeControlWords } from '../src/chess_game.ts';
import { actionsOf, checkArgs } from '../src/object_actions.ts';
import { chessBoard, clocksLine, gameRecord } from '../src/object_page.ts';
import { checkObjectValues, checkValues, isFen } from '../src/object_types.ts';
import { DefaultStepLimits, runStep, type StepResult } from '../src/program.ts';
import { buildSource } from '../src/source_check.ts';
import { checkProgram } from '../src/wasm_meter.ts';

const Dir = join(import.meta.dirname, '..', '..', '..', 'programs', 'chess');
const wasm = readFileSync(join(Dir, 'chess.wasm'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const Start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const T0 = Date.parse('2026-11-29T12:00:00.000Z');
const Ana = { id: 'person:did:plc:ana', label: '@ana.example' };
const Bo = { id: 'person:did:plc:bo', label: '@bo.example' };
const Cy = { id: 'person:did:plc:cy', label: '@cy.example' };

//  the actions of its manifest (programs/chess/README.md)
const Actions = [
    {
        name: 'sit',
        label: 'Sit down',
        who: 'near',
        args: { side: { kind: 'choice', of: ['white', 'black'] } },
    },
    { name: 'move', label: 'Move', who: 'anyone', args: { move: { kind: 'text', maxLength: 10 } } },
    { name: 'stand', label: 'Stand up', who: 'anyone' },
    { name: 'resign', label: 'Resign', who: 'anyone', confirm: 'Resign this game?' },
    { name: 'draw', label: 'Offer or agree to a draw', who: 'anyone' },
    { name: 'reset', label: 'Reset the board', who: 'near', confirm: 'Set the pieces up for a new game?' },
    {
        name: 'clock',
        label: 'Choose the clock',
        who: 'near',
        args: { speed: { kind: 'choice', of: ['none', 'bullet', 'blitz', 'rapid', 'classical'] } },
        say: '{by} sets the clock: {speed}',
    },
];

type Ok = Extract<StepResult, { ok: true }>;
const program = checkProgram(wasm);
//  the board's input: its clock, if any
let input: unknown = {};

//  One step, as the hub runs it on an action (or none), |minutes| after T0
async function step(
    state: unknown,
    action?: { name: string; args?: Record<string, unknown>; by: typeof Ana },
    minutes = 0
): Promise<Ok> {
    const r = await runStep(
        program,
        {
            input,
            state,
            replies: [],
            time: new Date(T0 + Math.round(minutes * 60_000)).toISOString(),
            ...(action ? { action: { args: {}, ...action } } : {}),
        } as never,
        { allowedHosts: [] }
    );
    assert.equal(r.ok, true, JSON.stringify(r));
    return r as Ok;
}

//  A game from where |state| is: each move by whoever's seat is to move,
//  failing on any refusal
async function moves(state: unknown, list: string, white = Ana, black = Bo): Promise<Ok> {
    let r: Ok | null = null;
    let s = state;
    for (const [i, m] of list.split(' ').filter(Boolean).entries()) {
        r = await step(s, { name: 'move', args: { move: m }, by: 0 === i % 2 ? white : black });
        assert.equal(r.refused, null, `${m}: ${r.refused}`);
        s = r.keep;
    }
    return r!;
}

//  Both seated, from the start or a position
async function seated(fen?: string): Promise<unknown> {
    const one = await step(fen ? { fen } : null, { name: 'sit', args: { side: 'white' }, by: Ana });
    const two = await step(one.keep, { name: 'sit', args: { side: 'black' }, by: Bo });
    return two.keep;
}

describe('the chess value type', () => {
    it('takes a position as FEN, and a last move as two squares', () => {
        assert.ok(isFen(Start));
        assert.ok(isFen('8/8/8/8/8/8/8/K6k b - - 99 120'));
        for (const bad of [
            'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN w KQkq - 0 1',
            'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
            'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1',
            'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w  - 0 1',
            'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e4 0 1',
            '<b>',
        ]) {
            assert.equal(isFen(bad), false, bad);
        }
        const now = T0;
        assert.deepEqual(
            checkValues(
                'chess',
                { board: Start, turn: 'white', state: 'waiting', moves: 0, lastMove: 'e7e8q', white: '@ana' },
                now
            ),
            { board: Start, turn: 'white', state: 'waiting', moves: 0, lastMove: 'e7e8q', white: '@ana' }
        );
        assert.deepEqual(
            checkValues('chess', { board: 'nonsense', lastMove: 'e2-e4', moves: 1.5, state: 'won' }, now),
            {}
        );
    });
});

describe('the chess program', () => {
    it('is the module its source builds, from three files', async () => {
        assert.equal(sha(wasm), '653a2be38816c9b46c0df40b7eea983ab28ef4351017a30e70bacaf097527f6c');
        assert.deepEqual([...program.imports].sort(), [
            'input_len',
            'input_read',
            'keep',
            'log',
            'refuse',
            'values',
            'wake',
        ]);
        const answer = await buildSource(
            {
                compiler: 'assemblyscript@0.28.20',
                entry: 'chess.ts',
                options: [
                    '-O3',
                    '--runtime',
                    'stub',
                    '--use',
                    'abort=',
                    '--maximumMemory',
                    '16',
                    '--exportStart',
                    '_initialize',
                ],
            },
            ['chess.ts', 'board.ts', 'json.ts'].map(name => ({
                name,
                text: readFileSync(join(Dir, name), 'utf8'),
            }))
        );
        assert.ok('module' in answer, 'error' in answer ? answer.error : '');
        assert.equal(sha(Buffer.from(answer.module)), sha(wasm));
        assert.ok(actionsOf(Actions), 'its manifest is one the hub takes');
    });

    it('sets up the board, waiting for players, within its types', async () => {
        const first = await step(null);
        assert.deepEqual(first.values, {
            board: Start,
            turn: 'white',
            state: 'waiting',
            moves: 0,
            status: { text: 'Waiting for players', state: 'neutral' },
        });
        const { values, more } = checkObjectValues(['chess', 'status'], first.values!, T0);
        assert.deepEqual(values, { board: Start, turn: 'white', state: 'waiting', moves: 0 });
        assert.deepEqual(more, { status: { text: 'Waiting for players', state: 'neutral' } });
    });

    it('seats two players, one a side, and keeps the seats from others', async () => {
        const one = await step(null, { name: 'sit', by: Ana });
        assert.equal(one.values!.white, '@ana.example');
        assert.deepEqual(one.values!.status, { text: 'Waiting for someone to play black', state: 'neutral' });
        assert.deepEqual(one.log, ['@ana.example sits at white']);
        assert.equal((await step(one.keep, { name: 'sit', by: Ana })).refused, "You're seated already.");
        const both = await step(one.keep, { name: 'sit', args: { side: 'black' }, by: Ana });
        assert.equal(both.values!.black, '@ana.example', 'both sides, by saying so');
        assert.equal(
            (await step(one.keep, { name: 'sit', args: { side: 'white' }, by: Bo })).refused,
            "White's seat is taken, by @ana.example."
        );
        const two = await step(one.keep, { name: 'sit', by: Bo });
        assert.equal(two.values!.black, '@bo.example');
        assert.equal(two.values!.state, 'playing');
        assert.deepEqual(two.values!.status, { text: 'White to move', state: 'neutral' });
        assert.equal((await step(two.keep, { name: 'sit', by: Cy })).refused, 'Both seats are taken.');
        //  who they are is kept as a hash, not as given
        assert.ok(!JSON.stringify(two.keep).includes('did:plc:ana'));
        //  standing frees a seat
        const up = await step(two.keep, { name: 'stand', by: Bo });
        assert.equal(up.values!.black, undefined);
        assert.equal((await step(up.keep, { name: 'stand', by: Cy })).refused, "You aren't seated.");
    });

    it('lets only the player to move move, and only legally', async () => {
        const s = await seated();
        const refused = async (by: typeof Ana, move: string) =>
            (await step(s, { name: 'move', args: { move }, by })).refused;
        assert.equal(await refused(Bo, 'e5'), "It's white's move.");
        assert.equal(await refused(Cy, 'e4'), 'Only the players move: white is @ana.example.');
        assert.equal(await refused(Ana, 'e5'), "That move isn't possible here.");
        assert.equal(await refused(Ana, 'hello'), 'Say a move as e2e4, or as Nf3.');
        assert.equal(await refused(Ana, 'Ke2'), "That move isn't possible here.");
        const e4 = await step(s, { name: 'move', args: { move: 'e2-e4' }, by: Ana });
        assert.equal(e4.values!.board, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
        assert.equal(e4.values!.lastMove, 'e2e4');
        assert.equal(e4.values!.turn, 'black');
        assert.equal(e4.values!.moves, 1);
        assert.deepEqual(e4.log, ['@ana.example (white) e4']);
        //  a game nobody has sat down to: moving a side's piece takes its
        //  seat (white's first move, black's reply), and then they're the
        //  game's players
        const first = await step(null, { name: 'move', args: { move: 'e4' }, by: Ana });
        assert.equal(first.refused, null);
        assert.equal(first.values!.white, '@ana.example');
        assert.deepEqual(first.log, ['@ana.example sits at white by moving', '@ana.example (white) e4']);
        const reply = await step(first.keep, { name: 'move', args: { move: 'e5' }, by: Bo });
        assert.equal(reply.refused, null);
        assert.equal(reply.values!.black, '@bo.example');
        assert.equal((await step(reply.keep, { name: 'move', args: { move: 'Nf3' }, by: Cy })).refused, 'Only the players move: white is @ana.example.');
    });

    it('keeps the players of a game going, however long away, and lets one play alone by moving both sides', async () => {
        //  alone: white's move and black's, by the same person
        const solo = await moves(null, 'e4 e5', Ana, Ana);
        assert.equal(solo.values!.white, '@ana.example');
        assert.equal(solo.values!.black, '@ana.example');
        //  an hour later no one else may take a seat, or move for a side
        const later = await step(solo.keep, { name: 'move', args: { move: 'Nf3' }, by: Bo }, 60);
        assert.equal(later.refused, 'Only the players move: white is @ana.example.');
        assert.equal((await step(solo.keep, { name: 'sit', args: { side: 'black' }, by: Bo }, 60)).refused, "Black's seat is taken, by @ana.example.");
        //  nor may the players leave it but by resigning or starting again
        assert.equal((await step(solo.keep, { name: 'stand', by: Ana })).refused, 'The game is on: resign, or ask to start again, to leave it.');
        //  half an hour without anyone acting, anyone near may reset it
        assert.equal((await step(solo.keep, { name: 'reset', by: Cy }, 20)).refused, 'Only the players can reset the board.');
        const reset = await step(solo.keep, { name: 'reset', by: Cy }, 31);
        assert.equal(reset.refused, null);
        assert.equal(reset.values!.moves, 0);
        //  a game over frees the seats as before
        const mate = await moves(null, 'f3 e5 g4 Qh4#', Ana, Bo);
        assert.equal(mate.values!.state, 'checkmate');
        assert.equal((await step(mate.keep, { name: 'stand', by: Ana })).refused, null);
    });

    it('swaps sides, or draws them at random, before the first move only', async () => {
        const s = await seated();
        const swapped = await step(s, { name: 'swap', by: Bo });
        assert.equal(swapped.refused, null);
        assert.equal(swapped.values!.white, '@bo.example');
        assert.equal(swapped.values!.black, '@ana.example');
        assert.equal((await step(s, { name: 'swap', by: Cy })).refused, 'Only the players can change sides.');
        //  at random: by the time's millisecond, odd swaps
        const drawn = await step(s, { name: 'random', by: Ana });
        assert.equal(drawn.refused, null);
        assert.ok(['@ana.example', '@bo.example'].includes(String(drawn.values!.white)));
        const started = await moves(s, 'e4');
        assert.equal((await step(started.keep, { name: 'swap', by: Ana })).refused, 'The game has started: sides are kept until it ends or is reset.');
        assert.equal((await step(null, { name: 'swap', by: Ana })).refused, 'No one is seated yet.');
    });

    it('knows check and checkmate, and that the game is over then', async () => {
        const check = await moves(await seated(), 'e4 f5 Qh5');
        assert.equal(check.values!.state, 'check');
        assert.deepEqual(check.values!.status, { text: 'Black to move, in check', state: 'warning' });
        assert.equal(
            (await step(check.keep, { name: 'move', args: { move: 'Nf6' }, by: Bo })).refused,
            'That would leave your king in check.'
        );
        const mate = await moves(await seated(), 'f3 e5 g4 Qh4#');
        assert.equal(mate.values!.state, 'checkmate');
        assert.deepEqual(mate.values!.status, { text: 'Checkmate: black wins', state: 'good' });
        assert.equal(
            (await step(mate.keep, { name: 'move', args: { move: 'e3' }, by: Ana })).refused,
            'The game is over: reset the board to play again.'
        );
    });

    it('castles, takes en passant, and promotes, as said', async () => {
        const castled = await moves(await seated(), 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O');
        assert.equal(castled.values!.lastMove, 'e1g1');
        assert.match(
            String(castled.values!.board),
            /^r1bqk1nr\/pppp1ppp\/2n5\/2b1p3\/2B1P3\/5N2\/PPPP1PPP\/RNBQ1RK1 b kq /
        );
        const passant = await moves(await seated(), 'e4 a6 e5 d5 exd6');
        assert.equal(passant.values!.board, 'rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3');
        //  promoting: to a queen unless said, or as said
        const near = await seated('7k/1P6/8/8/8/8/8/K7 w - - 0 50');
        const queen = await moves(near, 'b8');
        assert.equal(queen.values!.lastMove, 'b7b8q');
        const knight = await moves(near, 'b8=N');
        assert.match(String(knight.values!.board), /^1N5k\//);
        assert.equal(knight.values!.lastMove, 'b7b8n');
        //  a piece two of the same can reach is said which
        const two = await seated('7k/8/8/8/8/8/8/KN3N2 w - - 0 1');
        assert.equal(
            (await step(two, { name: 'move', args: { move: 'Nd2' }, by: Ana })).refused,
            'More than one piece can go there: say which, as Nbd2 or b1d2.'
        );
        assert.equal((await moves(two, 'Nfd2')).values!.lastMove, 'f1d2');
    });

    it('draws by stalemate, repetition, the fifty-move rule, and too little to mate', async () => {
        const stale = await moves(await seated('k7/8/1Q6/8/8/8/8/K7 w - - 0 1'), 'Qc7');
        assert.equal(stale.values!.state, 'stalemate');
        assert.deepEqual(stale.values!.status, { text: 'Stalemate: a draw', state: 'neutral' });
        const repeated = await moves(await seated(), 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1');
        assert.equal(repeated.values!.state, 'playing');
        const third = await moves(repeated.keep, 'Ng8', Bo, Bo);
        assert.equal(third.values!.state, 'draw');
        assert.deepEqual(third.values!.status, { text: 'Draw by threefold repetition', state: 'neutral' });
        const fifty = await moves(await seated('k7/8/8/8/8/8/8/KR6 w - - 99 80'), 'Rb2');
        assert.deepEqual(fifty.values!.status, { text: 'Draw by the fifty-move rule', state: 'neutral' });
        const bare = await moves(await seated('k7/8/8/8/8/8/1r6/KN6 w - - 0 1'), 'Kxb2');
        assert.equal(
            bare.values!.status && (bare.values!.status as { text: string }).text,
            'Draw: neither side can checkmate'
        );
    });

    it('frees a seat after ten minutes without its player, and keeps it while they act', async () => {
        const s = await seated();
        const early = await step(s, { name: 'sit', args: { side: 'white' }, by: Cy }, 9);
        assert.equal(early.refused, "White's seat is taken, by @ana.example.");
        const late = await step(s, { name: 'sit', args: { side: 'white' }, by: Cy }, 11);
        assert.equal(late.refused, null);
        assert.equal(late.values!.white, '@cy.example');
        //  acting keeps a seat: Ana moves at 8 minutes, so it's hers at 15
        const moved = await step(s, { name: 'move', args: { move: 'e4' }, by: Ana }, 8);
        const still = await step(moved.keep, { name: 'sit', args: { side: 'white' }, by: Cy }, 15);
        assert.equal(still.refused, "White's seat is taken, by @ana.example.");
    });

    it('resets for the players, or for anyone when no one plays and no game is on', async () => {
        const fresh = await seated();
        assert.equal((await step(fresh, { name: 'reset', by: Ana })).refused, 'The board is set up already.');
        const played = await moves(fresh, 'e4 e5');
        assert.equal(
            (await step(played.keep, { name: 'reset', by: Cy })).refused,
            'Only the players can reset the board.'
        );
        //  in the middle of a game, both players agree
        const asked = await step(played.keep, { name: 'reset', by: Bo });
        assert.equal(asked.refused, null);
        assert.equal(asked.values!.moves, 2, 'not yet');
        assert.equal(asked.values!.offer, 'restart');
        assert.equal(asked.values!.offeredBy, 'black');
        assert.match(String((asked.values!.status as { text: string }).text), /; black asks to start again$/);
        assert.equal(
            (await step(asked.keep, { name: 'reset', by: Bo })).refused,
            "You've asked to start again already: it's up to @ana.example."
        );
        const again = await step(asked.keep, { name: 'reset', by: Ana });
        assert.equal(again.values!.board, Start);
        assert.equal(again.values!.offer, undefined);
        assert.equal(again.values!.moves, 0);
        assert.equal(again.values!.state, 'playing', 'the seats are kept');
        //  a game going on keeps its players: no one else resets it, until
        //  it's been left half an hour (the seats can't be stood up from)
        assert.equal((await step(played.keep, { name: 'stand', by: Ana })).refused, 'The game is on: resign, or ask to start again, to leave it.');
        assert.equal((await step(played.keep, { name: 'reset', by: Cy }, 29)).refused, 'Only the players can reset the board.');
        assert.equal((await step(played.keep, { name: 'reset', by: Cy }, 31)).values!.board, Start);
        //  once it's over, anyone near may
        const mate = await moves(await seated(), 'f3 e5 g4 Qh4');
        const gone = await step((await step(mate.keep, { name: 'stand', by: Ana })).keep, {
            name: 'stand',
            by: Bo,
        });
        assert.equal((await step(gone.keep, { name: 'reset', by: Cy })).values!.board, Start);
        assert.equal(
            (await step(fresh, { name: 'dance', by: Ana })).refused,
            "The chessboard can't do that."
        );
    });

    it('keeps its state within limits, with fuel to spare, and starts again from a bad one', async () => {
        const long = await moves(await seated(), 'Nf3 Nf6 Nc3 Nc6 Ng1 Ng8 Nb1 Nb8 Nc3 Nc6');
        assert.ok(Buffer.byteLength(JSON.stringify(long.keep)) < DefaultStepLimits.keepBytes);
        assert.ok(long.fuelUsed < DefaultStepLimits.fuel / 20, `fuel ${long.fuelUsed}`);
        const bad = await step({ fen: 'not a position', moves: 3 });
        assert.equal(bad.values!.board, Start);
        assert.deepEqual(bad.log, ['the kept position was not one; setting up again']);
        //  the hub's checks of a move's argument, before it runs
        const [, move] = actionsOf(Actions)!;
        assert.ok('refused' in checkArgs(move!, { move: 'x'.repeat(11) }));
    });
});

describe("a chessboard's game", () => {
    const history = (r: Ok) => r.values!.history;

    it('keeps the moves as players write them, marking check and mate', async () => {
        const mate = await moves(await seated(), 'f2f3 e7e5 g2g4 d8h4');
        assert.equal(history(mate), 'f3 e5 g4 Qh4#');
        assert.equal(mate.values!.result, '0-1');
        const check = await moves(await seated(), 'e4 f5 Qh5');
        assert.equal(history(check), 'e4 f5 Qh5+');
        assert.equal(check.values!.result, undefined, 'not over');
    });

    it('writes captures, castling, en passant, promotion, and which piece', async () => {
        const castles = await moves(await seated(), 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O d6 d4 exd4');
        assert.equal(history(castles), 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O d6 d4 exd4');
        const passant = await moves(await seated('4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1'), 'e4 dxe3');
        assert.equal(history(passant), 'e4 dxe3');
        const promote = await moves(await seated('8/4P3/8/8/8/8/8/k6K w - - 0 1'), 'e8n');
        assert.equal(history(promote), 'e8=N');
        //  two knights can reach d2: by file; two rooks on a file: by rank
        const which = await moves(await seated('4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1'), 'b1d2');
        assert.equal(history(which), 'Nbd2');
        const rooks = await moves(await seated('4k3/R7/8/8/8/8/8/R3K3 w - - 0 1'), 'a1a4');
        assert.equal(history(rooks), 'R1a4');
    });

    it('lets a player resign, for the game only', async () => {
        const fresh = await seated();
        assert.equal((await step(fresh, { name: 'resign', by: Ana })).refused, "The game hasn't started.");
        const played = await moves(fresh, 'e4 e5');
        assert.equal((await step(played.keep, { name: 'resign', by: Cy })).refused, "You aren't seated.");
        const gone = await step(played.keep, { name: 'resign', by: Bo });
        assert.equal(gone.values!.state, 'resigned');
        assert.equal(gone.values!.result, '1-0');
        assert.deepEqual(gone.values!.status, { text: 'Black resigns: white wins', state: 'good' });
        assert.equal(
            (await step(gone.keep, { name: 'move', args: { move: 'Nf3' }, by: Ana })).refused,
            'The game is over: reset the board to play again.'
        );
        assert.equal((await step(gone.keep, { name: 'resign', by: Ana })).refused, 'The game is over already.');
        //  and after it, either player resets alone
        assert.equal((await step(gone.keep, { name: 'reset', by: Bo })).values!.board, Start);
    });

    it('draws when both players agree; moving says no', async () => {
        const played = await moves(await seated(), 'e4 e5');
        const offered = await step(played.keep, { name: 'draw', by: Ana });
        assert.equal(offered.values!.offer, 'draw');
        assert.equal(offered.values!.offeredBy, 'white');
        assert.equal(offered.values!.state, 'playing');
        assert.equal(
            (await step(offered.keep, { name: 'draw', by: Ana })).refused,
            "You've offered a draw already: it's up to @bo.example."
        );
        //  white may still move; the offer stands
        const moved = await moves(offered.keep, 'Nf3');
        assert.equal(moved.values!.offer, 'draw');
        const agreed = await step(moved.keep, { name: 'draw', by: Bo });
        assert.equal(agreed.values!.state, 'draw');
        assert.equal(agreed.values!.result, '1/2-1/2');
        assert.equal((agreed.values!.status as { text: string }).text, 'Draw agreed');
        //  black moving instead says no
        const declined = await step(moved.keep, { name: 'move', args: { move: 'Nc6' }, by: Bo });
        assert.equal(declined.values!.offer, undefined);
        assert.equal(declined.values!.state, 'playing');
    });

    it('lets a player alone decide: both seats theirs, or the other left', async () => {
        const one = await step(null, { name: 'sit', args: { side: 'white' }, by: Ana });
        const both = await step(one.keep, { name: 'sit', args: { side: 'black' }, by: Ana });
        const played = await moves(both.keep, 'e4 e5', Ana, Ana);
        assert.equal((await step(played.keep, { name: 'draw', by: Ana })).values!.state, 'draw');
        assert.equal((await step(played.keep, { name: 'reset', by: Ana })).values!.board, Start);
        //  the other player gone ten minutes, in a game: still theirs, so
        //  resetting asks them; before a game, their seat is no one's
        const left = await moves(await seated(), 'e4 e5');
        const later = await step(left.keep, { name: 'reset', by: Ana }, 11);
        assert.equal(later.values!.offer, 'restart');
        const early = await moves(await seated(), 'e4');
        assert.equal((await step(early.keep, { name: 'move', args: { move: 'e5' }, by: Cy }, 11)).values!.black, '@cy.example', 'black had not moved: its seat comes free');
    });

    it('keeps the record within its working state, playing its first moves onto where it starts', async () => {
        //  a long game, as kept, the knights out and back
        const cycle = 'Nf3 Nf6 Ng1 Ng8';
        const long = Array(82).fill(cycle).join(' ');
        const base = (await seated()) as Record<string, unknown>;
        const kept = { ...base, moves: 328, game: long, hist: [] };
        const r = await moves(kept, 'Nc3');
        const record = String(r.values!.history);
        assert.ok(record.length <= 1300, `${record.length}`);
        assert.ok(record.endsWith('Ng8 Nc3'));
        //  the record starts from a later position, its move number kept
        const from = String(r.values!.from);
        assert.ok(isFen(from), from);
        const dropped = (long.length + 4 - record.length) / 4;
        assert.match(from, / [wb] .* \d+$/);
        assert.equal(Number(from.split(' ')[5]), 1 + Math.floor(dropped / 2));
        assert.ok(Buffer.byteLength(JSON.stringify(r.keep)) < DefaultStepLimits.keepBytes);
        assert.ok(Buffer.byteLength(JSON.stringify(r.values)) < DefaultStepLimits.valuesBytes);
        assert.ok(r.fuelUsed < DefaultStepLimits.fuel / 2, `fuel ${r.fuelUsed}`);
    });

    it('is a PGN file and numbered moves, from the start or a later position', () => {
        const values = {
            history: 'e4 e5 Nf3 Nc6 Bb5',
            white: '@ana.example',
            black: '@bo "the" \\bishop',
            result: '1-0',
        };
        assert.equal(movesText(values), '1. e4 e5 2. Nf3 Nc6 3. Bb5');
        const pgn = pgnOf(values, 'https://hub.example/objects/coolbbs/chess', new Date('2026-11-29T12:00:00Z'));
        assert.equal(
            pgn,
            [
                '[Event "Casual game"]',
                '[Site "https://hub.example/objects/coolbbs/chess"]',
                '[Date "2026.11.29"]',
                '[Round "-"]',
                '[White "@ana.example"]',
                '[Black "@bo \\"the\\" \\\\bishop"]',
                '[Result "1-0"]',
                '',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 1-0',
                '',
            ].join('\n')
        );
        const later = { history: 'Nf6 Bc4 Bc5', from: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2' };
        assert.equal(movesText(later), '2... Nf6 3. Bc4 Bc5');
        const open = pgnOf(later, 'x', null);
        assert.match(open, /\[Date "\?\?\?\?\.\?\?\.\?\?"\]\n/);
        assert.match(open, /\[White "\?"\]\n/);
        assert.match(open, /\[Result "\*"\]\n\[SetUp "1"\]\n\[FEN "rnbqkbnr/);
        assert.match(open, /\n\n2\.\.\. Nf6 3\. Bc4 Bc5 \*\n$/);
        //  long games wrap
        const wrapped = pgnOf({ history: Array(40).fill('Nf3 Nf6 Ng1 Ng8').join(' ') }, 'x', null);
        assert.ok(wrapped.split('\n').every(line => line.length <= 79));
    });

    it('takes the record as the chess type, dropping one that is not', () => {
        const good = checkValues('chess', { history: 'e4 e5 O-O-O exd8=Q+ Qh4#', result: '1-0', offer: 'draw', offeredBy: 'white' }, T0);
        assert.equal(good.history, 'e4 e5 O-O-O exd8=Q+ Qh4#');
        assert.equal(good.offer, 'draw');
        assert.deepEqual(checkValues('chess', { history: 'e4 <b>', from: 'nope', offer: 'draw' }, T0), {});
        assert.equal(checkValues('chess', { state: 'resigned' }, T0).state, 'resigned');
    });
});

describe("a chessboard's clock", () => {
    const sec = (n: number) => n / 60;
    afterEach(() => {
        input = {};
    });

    //  Moves from |state|, the nth at |at[n]| seconds
    async function timed(state: unknown, list: string, at: number[]): Promise<Ok> {
        let r: Ok | null = null;
        let s = state;
        for (const [i, m] of list.split(' ').entries()) {
            r = await step(s, { name: 'move', args: { move: m }, by: 0 === i % 2 ? Ana : Bo }, sec(at[i]!));
            assert.equal(r.refused, null, `${m}: ${r.refused}`);
            s = r.keep;
        }
        return r!;
    }

    it('has none unless its input asks, and asks to run again only as a seat comes free', async () => {
        const empty = await step(null);
        assert.equal(empty.wake, undefined);
        assert.equal(empty.values!.whiteClock, undefined);
        const s = await seated();
        const two = await step(s);
        assert.equal(two.wake, 601, 'as the seats come free');
        //  then, before a game, the seat is no one's: shown so
        const later = await step(s, undefined, 11);
        assert.equal(later.values!.white, undefined);
        assert.equal((later.values!.status as { text: string }).text, 'Waiting for players');
        assert.equal(later.wake, undefined);
        //  in a game, the player to move gone: their seat stays theirs, and
        //  isn't waited on
        const played = await moves(s, 'e4 e5');
        const gone = await step(played.keep, undefined, 11);
        assert.equal(gone.values!.white, '@ana.example');
        assert.equal((gone.values!.status as { text: string }).text, 'White to move');
        assert.equal(gone.wake, undefined);
    });

    it('runs from the second move, adding the increment, and asks to run as it would run out', async () => {
        input = { minutes: 5, increment: 3 };
        const s = await seated();
        const set = await step(s);
        assert.equal(set.values!.timeControl, '300+3');
        assert.equal(set.values!.whiteClock, 300_000);
        assert.equal(set.values!.clockSince, undefined);
        //  the first moves are free
        const opened = await timed(s, 'e4 e5', [10, 20]);
        assert.equal(opened.values!.whiteClock, 300_000);
        assert.equal(opened.values!.blackClock, 300_000);
        assert.equal(opened.values!.clockSince, new Date(T0 + 20_000).toISOString());
        assert.equal(opened.wake, 300);
        const third = await timed(opened.keep, 'Nf3', [50.5]);
        assert.equal(third.values!.whiteClock, 300_000 - 30_500 + 3000);
        assert.equal(third.values!.clockSince, new Date(T0 + 50_500).toISOString());
        assert.equal(third.wake, 300);
        assert.deepEqual(checkValues('chess', third.values!, T0 + 50_500).blackClock, 300_000);
        //  a resignation stops it, charging the side to move
        const gone = await step(third.keep, { name: 'resign', by: Bo }, sec(80.5));
        assert.equal(gone.values!.blackClock, 270_000);
        assert.equal(gone.values!.clockSince, undefined);
        assert.equal(gone.wake, undefined);
    });

    it("ends the game when a side's time is up: a loss, or a draw if the other can't checkmate", async () => {
        input = { minutes: 5 };
        const opened = await timed(await seated(), 'e4 e5', [10, 20]);
        const early = await step(opened.keep, undefined, sec(319));
        assert.equal(early.values!.state, 'playing');
        assert.equal(early.wake, 1);
        const up = await step(opened.keep, undefined, sec(320));
        assert.equal(up.values!.state, 'timeout');
        assert.equal(up.values!.result, '0-1');
        assert.equal(up.values!.whiteClock, 0);
        assert.deepEqual(up.values!.status, { text: "White's time is up: black wins", state: 'good' });
        assert.equal(up.wake, undefined);
        assert.equal(
            (await step(opened.keep, { name: 'move', args: { move: 'Nf3' }, by: Ana }, sec(321))).refused,
            'The game is over: reset the board to play again.'
        );
        //  black has only a king: white's flag falling is a draw
        const bare = await timed(await seated('4k3/8/8/8/8/8/8/4K2Q w - - 0 1'), 'Qh2 Kd7', [1, 2]);
        const drawn = await step(bare.keep, undefined, sec(302));
        assert.equal(drawn.values!.state, 'draw');
        assert.equal(drawn.values!.result, '1/2-1/2');
        assert.equal(
            (drawn.values!.status as { text: string }).text,
            "White's time is up, but black can't checkmate: a draw"
        );
    });

    it('keeps the time control a game started with, taking a new one from the next', async () => {
        const opened = await timed(await seated(), 'e4 e5', [1, 2]);
        input = { minutes: 3, increment: 2 };
        const going = await step(opened.keep, undefined, sec(3));
        assert.equal(going.values!.timeControl, undefined);
        const next = await step(going.keep, { name: 'reset', by: Ana }, sec(4));
        assert.equal(next.refused, null);
        const reset = await step(next.keep, { name: 'reset', by: Bo }, sec(5));
        assert.equal(reset.values!.timeControl, '180+2');
        assert.equal(reset.values!.whiteClock, 180_000);
        //  an input out of bounds is no clock
        input = { minutes: 500 };
        assert.equal((await step(null)).values!.timeControl, undefined);
    });

    it('is chosen by name, by the players before a game, or named by the input', async () => {
        const speeds: [string, string][] = [
            ['bullet', '120+1'],
            ['blitz', '300+3'],
            ['rapid', '900+10'],
            ['classical', '1800+20'],
        ];
        for (const [speed, tc] of speeds) {
            input = { clock: speed };
            assert.equal((await step(null)).values!.timeControl, tc, speed);
        }
        input = { clock: 'blitz' };
        const s = await seated();
        const rapid = await step(s, { name: 'clock', args: { speed: 'rapid' }, by: Bo });
        assert.equal(rapid.refused, null);
        assert.equal(rapid.values!.timeControl, '900+10');
        assert.equal(rapid.values!.whiteClock, 900_000);
        assert.equal(
            (await step(s, { name: 'clock', args: { speed: 'rapid' }, by: Cy })).refused,
            'Only the players can choose the clock.'
        );
        assert.equal(
            (await step(s, { name: 'clock', args: { speed: 'fast' }, by: Ana })).refused,
            'Choose a clock: none, bullet, blitz, rapid or classical.'
        );
        //  not in the middle of a game; after one, for the next
        const played = await moves(rapid.keep, 'e4 e5');
        assert.equal(
            (await step(played.keep, { name: 'clock', args: { speed: 'none' }, by: Ana })).refused,
            'A game is going on: choose the clock before the next.'
        );
        const gone = await step(played.keep, { name: 'resign', by: Ana });
        const none = await step(gone.keep, { name: 'clock', args: { speed: 'none' }, by: Ana });
        assert.equal(none.refused, null);
        assert.equal(none.values!.timeControl, '900+10', "the finished game's clock");
        const next = await step(none.keep, { name: 'reset', by: Ana });
        assert.equal(next.values!.timeControl, undefined, 'none, as chosen');
        //  anyone, with no one seated
        const empty = await step(null, { name: 'clock', args: { speed: 'bullet' }, by: Cy });
        assert.equal(empty.values!.timeControl, '120+1');
        //  the choice stands over the input's
        input = { minutes: 60 };
        assert.equal((await step(empty.keep)).values!.timeControl, '120+1');
    });

    it('is shown counting down from when it started running, and in the PGN file', () => {
        assert.equal(clockText(0), '0:00');
        assert.equal(clockText(1), '0:01', 'a part second is a second');
        assert.equal(clockText(65_000), '1:05');
        assert.equal(clockText(3_723_000), '1:02:03');
        const v = {
            turn: 'white',
            timeControl: '300+3',
            whiteClock: 300_000,
            blackClock: 120_500,
            clockSince: new Date(T0).toISOString(),
        };
        assert.equal(clocksText(v, T0 + 55_000), 'White 4:05 (running) · Black 2:01');
        assert.equal(clocksText({ ...v, turn: 'black' }, T0 + 200_000), 'White 5:00 · Black 0:00 (running)');
        assert.equal(clocksText({ ...v, clockSince: '' }, T0 + 55_000), 'White 5:00 · Black 2:01');
        assert.equal(clocksText({ turn: 'white' }, T0), '');
        assert.equal(timeControlWords('300+3'), 'blitz: 5 minutes a side, 3 seconds added a move');
        assert.equal(timeControlWords('60+0'), '1 minute a side');
        assert.equal(timeControlWords('1800+20'), 'classical: 30 minutes a side, 20 seconds added a move');
        assert.equal(
            clocksLine(v, T0 + 55_000),
            '<p class="clocks">White 4:05 (running) · Black 2:01 <span class="dim">(blitz: 5 minutes a side, 3 seconds added a move; as of loading this page)</span></p>\n'
        );
        assert.equal(clocksLine({}, T0), '');
        assert.match(pgnOf({ ...v, history: 'e4' }, 'x', null), /\[Result "\*"\]\n\[TimeControl "300\+3"\]\n\n1\. e4 \*/);
    });

    it('is taken as the chess type all together, or not at all', () => {
        const clock = { timeControl: '300+3', whiteClock: 1000, blackClock: 2000, clockSince: '2026-11-29T12:00:00.000Z' };
        assert.deepEqual(checkValues('chess', clock, T0), clock);
        assert.deepEqual(checkValues('chess', { ...clock, timeControl: '5 min' }, T0), {});
        assert.deepEqual(checkValues('chess', { ...clock, whiteClock: 1.5 }, T0), {});
        assert.deepEqual(checkValues('chess', { whiteClock: 1000, blackClock: 1000 }, T0), {});
        assert.equal(checkValues('chess', { state: 'timeout' }, T0).state, 'timeout');
    });
});

describe('a program asking to be run again', () => {
    let dir: string;
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    //  The hub running a chessboard, with a clock, on a clock of its own
    function hub(compute: Record<string, unknown> = {}) {
        dir = mkdtempSync(join(tmpdir(), 'wake-'));
        const config = makeConfig({
            site: { publicUrl: 'https://hub.test', signingKey: 'k' },
            database: ':memory:',
            compute: { enabled: true, owners: ['coolbbs'], programs: [sha(wasm)], fetch: [], ...compute },
        });
        const o: KeptObject = {
            bbs: 'coolbbs',
            did: 'did:plc:cool',
            rkey: 'chess',
            cid: 'bafy1',
            title: 'Chessboard',
            program: sha(wasm),
            input: { minutes: 1 },
            interval: 600,
            timed: false,
            look: 'grid',
        };
        const objects = {
            objects: () => [o],
            programs: new Map([
                [o.program, { values: 'chess', moreValues: [], fetch: [], actions: actionsOf(Actions)!, dataCredit: [] }],
            ]),
            checkedProgram: () => program,
            typeOf: () => null,
            typeAt: () => null,
        };
        const clock = { now: T0 };
        const live = new LiveObjects(
            { config, objects: objects as never, fetch: async () => ({ status: 0, body: Buffer.alloc(0) }), now: () => clock.now },
            join(dir, 'running')
        );
        const act = async (name: string, by: typeof Ana, args: Record<string, unknown> = {}) => {
            clock.now += 1000;
            assert.equal(await live.use(o, name, args as never, by), null);
        };
        const state = () => live.states.get('coolbbs/chess')!;
        return { live, o, clock, act, state };
    }

    it('runs it then, with no action, as the last run that completed asked', async () => {
        const { live, clock, act, state } = hub();
        await live.tick();
        assert.equal(state().wakeAt, null);
        await act('sit', Ana, { side: 'white' });
        await act('sit', Bo, { side: 'black' });
        //  as Ana's seat, taken a second before, comes free
        assert.equal(state().wakeAt, clock.now + 600_000);
        await act('move', Ana, { move: 'e4' });
        await act('move', Bo, { move: 'e5' });
        //  white's minute
        assert.equal(state().wakeAt, clock.now + 60_000);
        //  a refusal changes nothing
        clock.now += 1000;
        assert.equal(await live.use(live.deps.objects.objects()[0]!, 'move', { move: 'e4' }, Bo), "It's white's move.");
        assert.equal(state().wakeAt, clock.now + 59_000);
        clock.now += 58_000;
        await live.tick();
        assert.equal(state().values.state, 'playing');
        clock.now += 1000;
        await live.tick();
        assert.equal(state().values.state, 'timeout');
        assert.equal(state().wakeAt, null);
        //  an object that runs only on actions has no timer of its own
        assert.equal(live.dueAt(state()), Number.MAX_SAFE_INTEGER);
    });

    it('keeps it at least compute.minWake away, and each board to so many such runs a minute', async () => {
        const { live, clock, act, state } = hub({ minWake: 120, perOwner: { wakes: 0 } });
        await live.tick();
        await act('sit', Ana, { side: 'white' });
        await act('sit', Bo, { side: 'black' });
        await act('move', Ana, { move: 'e4' });
        await act('move', Bo, { move: 'e5' });
        assert.equal(state().wakeAt, clock.now + 120_000);
        clock.now += 130_000;
        await live.tick();
        assert.equal(state().values.state, 'playing', 'over the limit: it waits');
        live.deps.config.compute.perOwner.wakes = 1;
        await live.tick();
        assert.equal(state().values.state, 'timeout');
    });
});

describe("a chessboard's page", () => {
    it('shows the position as a table of squares, white at the foot, the last move marked', () => {
        const html = chessBoard({
            board: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
            lastMove: 'e2e4',
            turn: 'black',
        });
        const rows = html.match(/<tr>.*?<\/tr>/g)!;
        assert.equal(rows.length, 9);
        assert.match(rows[0]!, /^<tr><th scope="row">8<\/th><td class="l"><span class="b"/);
        assert.match(
            html,
            /<td class="l last"><span class="w"[^>]*>♟︎<\/span><span class="sr">e4, white pawn<\/span>/
        );
        assert.match(html, /<td class="l last"><span class="sr">e2<\/span><\/td>/);
        assert.match(html, /<caption class="sr">The board, Black to move; the last move e2e4<\/caption>/);
        assert.equal(chessBoard({ board: '<script>' }), '');
        assert.equal(chessBoard({}), '');
    });
});

describe("a chessboard's moves, on its page", () => {
    it('numbers them, with the result and a link to the game as PGN', () => {
        const html = gameRecord({ history: 'f3 e5 g4 Qh4#', result: '0-1' }, '/objects/coolbbs/chess');
        assert.match(html, /<p class="moves">1\. f3 e5 2\. g4 Qh4# 0-1<\/p>/);
        assert.match(html, /<a href="\/objects\/coolbbs\/chess\/game\.pgn" download>/);
        assert.equal(gameRecord({}, '/x'), '');
    });
});
