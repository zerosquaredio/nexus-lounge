//  The chessboard (build_object_actions.md §7, stage 2): the `chess` value
//  type and its checks (src/object_types.ts); the framework's chess program
//  (programs/chess), run as the hub runs it, with its seats, its moves by
//  every rule, and how a game ends; and the board on an object's page
//  (src/object_page.ts).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { actionsOf, checkArgs } from '../src/object_actions.ts';
import { chessBoard } from '../src/object_page.ts';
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
    { name: 'reset', label: 'Reset the board', who: 'near', confirm: 'Set the pieces up for a new game?' },
];

type Ok = Extract<StepResult, { ok: true }>;
const program = checkProgram(wasm);

//  One step, as the hub runs it on an action, |minutes| after T0
async function step(
    state: unknown,
    action?: { name: string; args?: Record<string, unknown>; by: typeof Ana },
    minutes = 0
): Promise<Ok> {
    const r = await runStep(
        program,
        {
            input: {},
            state,
            replies: [],
            time: new Date(T0 + minutes * 60_000).toISOString(),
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
        assert.equal(sha(wasm), '254c52020826bd0e4d2d0750b8b396f2834964ea29e6abd73370fa442d43dfbb');
        assert.deepEqual([...program.imports].sort(), [
            'input_len',
            'input_read',
            'keep',
            'log',
            'refuse',
            'values',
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
        assert.deepEqual(e4.log, ['@ana.example (white) e2e4']);
        //  a game nobody has sat down to has no players to move
        const empty = await step(null, { name: 'move', args: { move: 'e4' }, by: Ana });
        assert.equal(empty.refused, 'Sit at white to play its moves.');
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
        const again = await step(played.keep, { name: 'reset', by: Bo });
        assert.equal(again.values!.board, Start);
        assert.equal(again.values!.moves, 0);
        assert.equal(again.values!.state, 'playing', 'the seats are kept');
        //  a game left with no one seated is reset only by someone who sits
        const left = await step((await step(played.keep, { name: 'stand', by: Ana })).keep, {
            name: 'stand',
            by: Bo,
        });
        assert.equal(
            (await step(left.keep, { name: 'reset', by: Cy })).refused,
            'A game is going on: sit down to reset it.'
        );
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
