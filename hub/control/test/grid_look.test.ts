//  The grid look (build_object_actions.md §6.3): an object record asking
//  for it (src/board_objects.ts), the live model carrying it for a type
//  with a board (src/live_objects.ts), and the map drawing the board and
//  turning a drag into a move (src/map_page.ts)

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { objectRecordOf, type KeptObject } from '../src/board_objects.ts';
import { LiveObjects } from '../src/live_objects.ts';
import { MapScript } from '../src/map_page.ts';

const Prefix = 'nexus.cyberspace.dev';
const Program = 'a'.repeat(64);
const Author = 'did:plc:author';
const Start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const record = (look: unknown) => ({
    title: 'Chessboard',
    program: { sha256: Program, uri: `at://${Author}/${Prefix}.asset.item/${Program}` },
    input: {},
    look,
});

describe('an object asking for the grid look', () => {
    it('is read from its record; anything else is a badge', () => {
        assert.equal(objectRecordOf(record({ kind: 'grid' }), Prefix, 600)!.look, 'grid');
        for (const look of [{ kind: 'badge' }, { kind: 'model' }, 'grid', undefined, { kind: 'GRID' }]) {
            assert.equal(objectRecordOf(record(look), Prefix, 600)!.look, 'badge', JSON.stringify(look));
        }
    });

    it('is drawn as a grid only when its first type has a board', () => {
        const dir = mkdtempSync(join(tmpdir(), 'grid-'));
        try {
            const kept = (rkey: string, program: string, look: 'grid' | 'badge'): KeptObject => ({
                bbs: 'coolbbs',
                did: 'did:plc:cool',
                rkey,
                cid: 'c',
                title: rkey,
                program,
                input: {},
                interval: 600,
                timed: false,
                look,
            });
            const program = (values: string) => ({ values, moreValues: [], actions: [], dataCredit: [] });
            const live = new LiveObjects(
                {
                    config: { directory: { nsidPrefix: Prefix } },
                    objects: {
                        objects: () => [
                            kept('chess', 'c'.repeat(64), 'grid'),
                            kept('plain', 'c'.repeat(64), 'badge'),
                            kept('counter', 'd'.repeat(64), 'grid'),
                        ],
                        programs: new Map([
                            ['c'.repeat(64), program('chess')],
                            ['d'.repeat(64), program('counter')],
                        ]),
                        typeOf: () => null,
                        typeAt: () => null,
                    },
                    fetch: () => Promise.reject(new Error('no')),
                } as never,
                dir
            );
            assert.deepEqual(
                live.entities().map(e => [e.title, e.look.kind]),
                [
                    ['chess', 'grid'],
                    ['plain', 'badge'],
                    ['counter', 'badge'],
                ]
            );
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe("the map's grid look", () => {
    //  the map script's functions for objects, run on their own
    const from = MapScript.indexOf('    function clip(');
    const to = MapScript.indexOf("    //  an object's page, only one on this hub");
    assert.ok(from > 0 && to > from);
    const map = runInNewContext(
        `${MapScript.slice(from, to)}; ({ gridSquares, isGrid, moveSquares, moveText, squareSaid, squareName, clocksText })`,
        { localStorage: { getItem: () => null }, Intl }
    ) as {
        gridSquares: (o: unknown) => string[] | null;
        isGrid: (o: unknown) => boolean;
        moveSquares: (t: unknown) => number[];
        moveText: (squares: string[], from: number, to: number, promote?: string) => string | null;
        squareSaid: (squares: string[], i: number) => string;
        squareName: (i: number) => string;
        clocksText: (v: unknown, now: number) => string;
    };
    const chess = (board: string, kind = 'grid') => ({ kind: 'chess', values: { board }, look: { kind, credit: [] } });

    it("shows a board's clocks as the page does, counting down", () => {
        const since = Date.parse('2026-11-29T12:00:00Z');
        const v = { turn: 'black', whiteClock: 61_000, blackClock: 3_600_000, clockSince: '2026-11-29T12:00:00.000Z' };
        assert.equal(map.clocksText(v, since + 1500), 'White 1:01 · Black 59:59 (running)');
        assert.equal(map.clocksText({ ...v, clockSince: undefined }, since), 'White 1:01 · Black 1:00:00');
        assert.equal(map.clocksText({ turn: 'white' }, since), '');
    });

    it('reads the squares from the position, rank 8 first', () => {
        const squares = map.gridSquares(chess(Start))!;
        assert.equal(squares.length, 64);
        assert.equal(squares.slice(0, 8).join(''), 'rnbqkbnr');
        assert.equal(squares[52], 'P', 'e2');
        assert.equal(squares[36], '', 'e4');
        assert.equal(map.squareName(52), 'e2');
        assert.equal(map.squareName(0), 'a8');
        assert.equal(map.squareSaid(squares, 60), 'e1, white king');
        assert.equal(map.squareSaid(squares, 3), 'd8, black queen');
        assert.equal(map.squareSaid(squares, 36), 'e4');
    });

    it('draws a grid only for a grid look with a position', () => {
        assert.equal(map.isGrid(chess(Start)), true);
        assert.equal(map.isGrid(chess(Start, 'badge')), false);
        assert.equal(map.isGrid(chess('not a position')), false);
        assert.equal(map.isGrid(chess('rnbqkbnr/ppppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')), false);
        assert.equal(map.isGrid({ kind: 'counter', values: { board: Start }, look: { kind: 'grid' } }), false);
    });

    it('marks the last move, and says a drag as a move, promoting as chosen', () => {
        assert.deepEqual([...map.moveSquares('e2e4')], [52, 36]);
        assert.deepEqual([...map.moveSquares('e7e8q')], [12, 4]);
        assert.deepEqual([...map.moveSquares('')], []);
        const squares = map.gridSquares(chess(Start))!;
        assert.equal(map.moveText(squares, 52, 36), 'e2e4');
        assert.equal(map.moveText(squares, 36, 28), null, 'no piece there');
        assert.equal(map.moveText(squares, 52, 52), null, 'not moved');
        const promoting = map.gridSquares(chess('8/4P3/8/8/8/8/3p4/k6K w - - 0 1'))!;
        assert.equal(map.moveText(promoting, 12, 4), 'e7e8q', 'a queen unless chosen');
        assert.equal(map.moveText(promoting, 12, 4, 'n'), 'e7e8n');
        assert.equal(map.moveText(promoting, 51, 59, 'r'), 'd2d1r', 'black too');
    });
});
