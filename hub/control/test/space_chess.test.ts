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
