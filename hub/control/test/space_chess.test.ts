//  Chess in 3D (hub plan H49): the set's squares (web/space_chess.js), set
//  as a real board is, and found again from a point on them

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: three.js as the viewer has it, plain JavaScript
import { Group, Mesh, BoxGeometry, MeshBasicMaterial, Vector3 } from '../vendor/three/build/three.module.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { ChessSet, setParts, squareAt, squareMiddle } from '../web/space_chess.js';

const Side = 0.0578;
const index = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!);

//  a stand-in set: a board 0.55 across, and each piece a small box where
//  the prepared set has it (white at -z)
function model() {
    const scene = new Group();
    const part = (name: string, x: number, z: number, h = 0.06) => {
        const m = new Mesh(new BoxGeometry(0.03, h, 0.03), new MeshBasicMaterial());
        m.name = name;
        m.position.set(x, 0.0173 + h / 2, z);
        scene.add(m);
        return m;
    };
    const board = new Mesh(new BoxGeometry(0.553, 0.0173, 0.553), new MeshBasicMaterial());
    board.name = 'board';
    board.position.y = 0.0173 / 2;
    scene.add(board);
    for (const [kind, x] of [['rook', 3.5], ['knight', 2.5], ['bishop', 1.5], ['queen', -0.5], ['king', 0.5], ['pawn', 3.5]] as const) {
        part(`piece_${kind}_white_01`, x * Side, (kind === 'pawn' ? -2.5 : -3.5) * Side);
        part(`piece_${kind}_black_01`, -x * Side, (kind === 'pawn' ? 2.5 : 3.5) * Side);
    }
    scene.updateMatrixWorld(true);
    return scene;
}

describe('a chess set in 3D', () => {
    it('has a1 on white\'s left: seen from white\'s side (-z), -x is to the right', () => {
        const a1 = squareMiddle(index('a1'), Side);
        const h1 = squareMiddle(index('h1'), Side);
        const a8 = squareMiddle(index('a8'), Side);
        assert.ok(a1.z < 0 && a8.z > 0, 'white nearest -z');
        assert.ok(a1.x > h1.x, 'a to the left of h for white, so at +x');
    });

    it('finds each square again from a point on it, and nothing off the squares', () => {
        for (let i = 0; i < 64; i++) {
            const m = squareMiddle(i, Side);
            assert.equal(squareAt(m.x + Side * 0.3, m.z - Side * 0.3, Side), i);
        }
        assert.equal(squareAt(4.2 * Side, 0, Side), -1);
        assert.equal(squareAt(0, -4.2 * Side, Side), -1);
    });

    it('is a set only with a board and all twelve pieces', () => {
        assert.ok(setParts(model()));
        const short = model();
        short.remove(short.getObjectByName('piece_pawn_black_01')!);
        assert.equal(setParts(short), null);
        assert.equal(setParts(new Group()), null);
    });

    it('stands each piece on its square, its side worked out from the kings', () => {
        const set = new ChessSet(setParts(model())!, { kind: 'chess', id: 'object:x' }, '#00ff9f');
        assert.ok(Math.abs(set.side - Side) < 1e-6);
        const start = 'rnbqkbnrpppppppp' + ''.padEnd(32, ' ') + 'PPPPPPPPRNBQKBNR';
        set.show(start.split('').map(c => (' ' === c ? '' : c)), []);
        assert.equal(set.men.children.length, 32);
        const e1 = set.byIndex[index('e1')]!;
        const box = new Vector3();
        e1.getWorldPosition(box);
        const at = squareMiddle(index('e1'), Side);
        assert.ok(Math.abs(box.x - at.x) < 1e-6 && Math.abs(box.z - at.z) < 1e-6);
        assert.equal(e1.name, 'piece_king_white_01');
        assert.equal(set.squareOf(e1, new Vector3()), index('e1'));
        //  picked: lifted, and put down again
        const y = e1.position.y;
        set.pick(index('e1'));
        assert.ok(e1.position.y > y);
        set.pick(-1);
        assert.equal(e1.position.y, y);
    });
});

// @ts-expect-error: a viewer script, plain JavaScript
import { movesFrom, readFen } from '../web/chess_moves.js';
// @ts-expect-error: a viewer script, plain JavaScript
import { takenOf, squareWords, Pink, Blue } from '../web/space_chess.js';

//  every move in a position, by the checker: (from, to) pairs
const allMoves = (fen: string) => {
    const out: [number, number][] = [];
    for (let i = 0; i < 64; i++) {
        for (const to of movesFrom(fen, i) as number[]) {
            out.push([i, to]);
        }
    }
    return out;
};

describe('chess moves in the browser (only a guide; the game decides)', () => {
    it('counts the moves of well-known positions as chess engines do', () => {
        //  (perft at depth 1; none of these has a pawn to promote)
        assert.equal(allMoves('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').length, 20);
        assert.equal(allMoves('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1').length, 20);
        assert.equal(allMoves('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1').length, 48);
        assert.equal(allMoves('8/2p5/3p4/KP5r/1R3p2/8/4P1P1/8 w - - 0 1').length, 14);
    });

    it('takes en passant, castles only where allowed, and never leaves the king in check', () => {
        //  white's pawn on e5 may take d6 en passant
        assert.ok(movesFrom('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', index('e5')).includes(index('d6')));
        //  both castlings open; with a black rook on f8, f1 is attacked: no
        //  short castling
        assert.deepEqual(
            movesFrom('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', index('e1')).filter((j: number) => [index('g1'), index('c1')].includes(j)).sort(),
            [index('g1'), index('c1')].sort()
        );
        assert.ok(!movesFrom('5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1', index('e1')).includes(index('g1')));
        //  in check: only moves that end it (the rook can't wander off)
        const pinned = movesFrom('4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1', index('e2'));
        assert.ok(pinned.every((j: number) => j % 8 === 4), 'a pinned rook stays on the e-file');
        //  not the side to move's piece: nowhere
        assert.deepEqual(movesFrom('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', index('e7')), []);
        assert.equal(readFen('not a position'), null);
    });
});

describe('a chess set\'s men taken and held', () => {
    const start = 'rnbqkbnrpppppppp' + ''.padEnd(32, ' ') + 'PPPPPPPPRNBQKBNR';
    const squares = (s: string) => s.split('').map(c => (' ' === c ? '' : c));

    it('says which men each side has lost, the most worth first', () => {
        const s = squares(start);
        s[index('d8')] = '';
        s[index('a2')] = '';
        s[index('b1')] = '';
        assert.deepEqual(takenOf(s), { white: ['N', 'P'], black: ['q'] });
        assert.equal(squareWords(s, index('e1')), 'e1, white king');
        assert.equal(squareWords(s, index('e4')), 'e4');
    });

    it('stands the men taken beside the board, and moves the man who moved', () => {
        const set = new ChessSet(setParts(model())!, { kind: 'chess', id: 'object:x' }, '#00ff9f');
        set.show(squares(start), []);
        assert.equal(set.taken.children.length, 0);
        //  e2 to e4: the pawn goes there from e2, over a few frames
        const after = squares(start);
        after[index('e2')] = '';
        after[index('e4')] = 'P';
        after[index('d7')] = '';
        set.show(after, [index('e2'), index('e4')]);
        assert.equal(set.taken.children.length, 1);
        assert.equal(set.moving.length, 1);
        const pawn = set.byIndex[index('e4')]!;
        const e2 = squareMiddle(index('e2'), Side);
        assert.ok(Math.abs(pawn.position.z - set.moving[0].from.z) < 1e-9);
        assert.ok(pawn.position.z < squareMiddle(index('e4'), Side).z, 'starts back at e2');
        const to = set.moving[0].to.clone();
        set.update(0);
        set.update(1000);
        assert.equal(set.moving.length, 0);
        assert.ok(pawn.position.distanceTo(to) < 1e-9 && pawn.position.z > e2.z, 'landed on e4');
        //  less motion: at once
        const again = after.slice();
        again[index('g1')] = '';
        again[index('f3')] = 'N';
        set.show(again, [index('g1'), index('f3')], true);
        assert.equal(set.moving.length, 0);
    });

    it('lights the square a held man hovers over: blue where he may go, pink where not', () => {
        const set = new ChessSet(setParts(model())!, { kind: 'chess', id: 'object:x' }, '#00ff9f');
        set.show(squares(start), []);
        set.pick(index('e2'), [index('e3'), index('e4')]);
        assert.equal(set.marks[2].material.color.getHex(), Pink);
        set.hold(squareMiddle(index('e4'), Side), index('e4'));
        assert.equal(set.aimMark.material.color.getHex(), Blue);
        assert.ok(set.aimMark.visible);
        set.hold(squareMiddle(index('e5'), Side), index('e5'));
        assert.equal(set.aimMark.material.color.getHex(), Pink);
        //  he hovers where he's held, above the board
        const man = set.byIndex[index('e2')]!;
        assert.ok(Math.abs(man.position.z - (set.rest.z + squareMiddle(index('e5'), Side).z - squareMiddle(index('e2'), Side).z)) < 1e-9);
        assert.ok(man.position.y > set.rest.y);
        //  put down: back on his square
        set.pick(-1);
        assert.ok(man.position.equals(set.rest));
        assert.ok(!set.aimMark.visible);
    });
});
