//  Chess in 3D (hub plan H49): a chessboard object drawn as a real set, its
//  pieces on their squares from its position, played by clicking a piece
//  and then a square. The set is a model with a part named "board" and one
//  of each piece, "piece_<kind>_<colour>" (Poly Haven's Chess Set,
//  prepared so), white on the near side (-z); each square is drawn with
//  copies of those. As a real board is set: a1 a dark square on white's
//  left, so files a to h run along -x (seen from white's side, -x is to
//  the right), and the board's own model is turned a quarter for its dark
//  corner to be there (as made, the set's king and queen stand mirrored). A model without them isn't a set,
//  and the object keeps its screen.

import { Box3, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from '../vendor/three/build/three.module.js';

const Kinds = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const PartRe = /^piece_(king|queen|rook|bishop|knight|pawn)_(white|black)/;
//  how a picked piece is lifted, in squares
const Lift = 0.25;
//  a move's time, in milliseconds, and how high a piece arcs, in squares
const MoveMs = 380;
const Arc = 0.9;
//  each side's men at the start, for those taken
const Full = { k: 1, q: 1, r: 2, b: 2, n: 2, p: 8 };
//  the order taken men stand in beside the board
const TakenOrder = 'qrbnp';
//  the held piece's colours (the owner's, 2026-12-21): the square it was
//  picked up from pink, the square under it blue where it may go, pink
//  where it may not
export const Pink = 0xff4fa3;
export const Blue = 0x3fa9ff;
//  the square under it, where the viewer asked not to be shown moves
export const Plain = 0xe8e8e8;
const Names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };

//  The set's parts in |scene| (a model as read), or null if it isn't one:
//  the board, and each piece by its letter (K white, k black)
export function setParts(scene) {
    const board = scene && scene.getObjectByName('board');
    if (!board) {
        return null;
    }
    const pieces = {};
    scene.traverse(o => {
        const m = PartRe.exec(o.name);
        if (!m) {
            return;
        }
        const letter = Object.keys(Kinds).find(k => Kinds[k] === m[1]);
        const key = 'white' === m[2] ? letter.toUpperCase() : letter;
        if (!pieces[key]) {
            pieces[key] = o;
        }
    });
    return 12 === Object.keys(pieces).length ? { board, pieces } : null;
}

//  The square under a point on the board, in the set's own space: its
//  index (rank 8 first, a to h), or -1 off the squares
export function squareAt(x, z, side) {
    const f = 7 - Math.floor(x / side + 4);
    const r = Math.floor(z / side + 4);
    return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : (7 - r) * 8 + f;
}

//  A square's middle, in the set's own space
export function squareMiddle(i, side) {
    const f = i % 8;
    const rank = 8 - Math.floor(i / 8);
    return { x: (3.5 - f) * side, z: (rank - 4.5) * side };
}

//  A square in words, as a screen reader says it: "e2, white pawn"
export function squareWords(squares, i) {
    const name = 'abcdefgh'.charAt(i % 8) + (8 - Math.floor(i / 8));
    const c = squares[i];
    return c ? `${name}, ${c === c.toLowerCase() ? 'black' : 'white'} ${Names[c.toLowerCase()]}` : name;
}

//  The men each side has lost, from the position: what's missing of a
//  full set (a pawn made a queen counts as the pawn lost, not the queen),
//  in the order they stand beside the board. Upper case white's, lower
//  black's
export function takenOf(squares) {
    const count = {};
    for (const c of squares) {
        if (c) {
            count[c] = (count[c] || 0) + 1;
        }
    }
    const out = { white: [], black: [] };
    for (const k of TakenOrder) {
        for (const [side, c] of [['white', k.toUpperCase()], ['black', k]]) {
            for (let n = count[c] || 0; n < Full[k]; n++) {
                out[side].push(c);
            }
        }
    }
    return out;
}

export class ChessSet {
    //  |parts|: setParts' answer; |clickAs|: what a click on it is (its
    //  object's id); |colour|: the hub's accent, for the marks
    constructor(parts, clickAs, colour) {
        this.group = new Group();
        this.group.userData = { ...clickAs };
        this.clickAs = clickAs;
        parts.board.updateWorldMatrix(true, false);
        const root = new Box3().setFromObject(parts.board);
        //  the set's own space: the board's middle, its top at 0
        this.middle = new Vector3((root.min.x + root.max.x) / 2, root.max.y, (root.min.z + root.max.z) / 2);
        this.top = root.max.y - root.min.y;
        const board = this.placed(parts.board);
        board.applyMatrix4(new Matrix4().makeRotationY(Math.PI / 2));
        this.group.add(board);
        //  each piece: its copy's place made the square's middle; and how far
        //  apart the kings stand gives a square's side
        this.pieces = {};
        for (const [key, node] of Object.entries(parts.pieces)) {
            node.updateWorldMatrix(true, false);
            const b = new Box3().setFromObject(node);
            this.pieces[key] = { node, middle: new Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2) };
        }
        this.side = Math.abs(this.pieces.K.middle.z - this.pieces.k.middle.z) / 7 || (root.max.x - root.min.x) / 9.5;
        this.men = new Group();
        this.group.add(this.men);
        //  marks: the last move's squares, the one a piece was picked up
        //  from, and the one it hovers over
        const mark = (opacity, c = colour) => new Mesh(new PlaneGeometry(this.side, this.side), new MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false }));
        this.marks = [mark(0.28), mark(0.28), mark(0.6, Pink)];
        this.aimMark = mark(0.6, Blue);
        this.marks.push(this.aimMark);
        //  the keys' square (a white mark of its own)
        this.cursorMark = new Mesh(new PlaneGeometry(this.side * 0.9, this.side * 0.9), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }));
        this.marks.push(this.cursorMark);
        for (const m of this.marks) {
            m.rotation.x = -Math.PI / 2;
            m.visible = false;
            m.renderOrder = 1;
            this.group.add(m);
        }
        //  what a click lands on between the pieces: the squares, unseen
        const face = new Mesh(new PlaneGeometry(this.side * 8, this.side * 8), new MeshBasicMaterial({ visible: false }));
        face.rotation.x = -Math.PI / 2;
        face.position.y = 0.001;
        face.userData = { ...clickAs, part: 'squares' };
        this.group.add(face);
        this.face = face;
        //  the men taken, beside the board
        this.taken = new Group();
        this.group.add(this.taken);
        this.key = '';
        this.picked = -1;
        this.cursor = -1;
        this.moving = [];
        //  where the piece held may go (squares), as the view worked it out
        this.may = [];
    }

    //  moves the model's own space to the set's: its middle at 0
    offset() {
        const m = new Group();
        m.position.set(-this.middle.x, -this.middle.y, -this.middle.z);
        m.updateMatrix();
        return m.matrix;
    }

    //  a copy of the model's part |node| (with its own meshes, not the
    //  pieces), where it stands in the model, in the set's space
    placed(node) {
        const copy = node.clone();
        const nested = [];
        copy.traverse(o => o !== copy && PartRe.test(o.name) && nested.push(o));
        nested.forEach(o => o.removeFromParent());
        copy.position.set(0, 0, 0);
        copy.quaternion.identity();
        copy.scale.set(1, 1, 1);
        copy.applyMatrix4(node.matrixWorld.clone().premultiply(this.offset()));
        return copy;
    }

    //  How wide it is, in metres, as made
    get width() {
        return this.side * 8;
    }

    //  The position shown: |squares| (from gridOf), |last| its last move's
    //  two squares; the men drawn again only when it changed, those that
    //  moved going there from where they were (|still|: at once, for those
    //  who asked for less motion)
    show(squares, last, still = false) {
        const key = squares.join(',');
        if (key !== this.key) {
            const before = this.key ? this.key.split(',') : null;
            this.key = key;
            //  (a piece held is put down: the position changed under it)
            this.picked = -1;
            this.may = [];
            this.rest = null;
            this.men.clear();
            this.moving = [];
            this.byIndex = [];
            squares.forEach((c, i) => {
                if (!c || !this.pieces[c]) {
                    return;
                }
                const man = this.man(c, i);
                man.userData = { ...this.clickAs, part: 'piece', square: i };
                this.men.add(man);
                this.byIndex[i] = man;
            });
            if (before && !still) {
                this.animate(before, squares, last);
            }
            this.showTaken(squares);
            this.mark(this.marks[2], -1);
            this.mark(this.aimMark, -1);
        }
        [0, 1].forEach(k => this.mark(this.marks[k], undefined !== last[k] ? last[k] : -1));
        this.mark(this.cursorMark, this.cursor);
    }

    //  a copy of piece |c| standing on square |i| (or at |at|, the set's
    //  x and z), |scale| its size
    man(c, i, at = null, scale = 1) {
        const p = this.pieces[c];
        const man = this.placed(p.node);
        const to = at || squareMiddle(i, this.side);
        const from = p.middle.clone().sub(this.middle);
        if (1 !== scale) {
            man.scale.multiplyScalar(scale);
            man.position.multiplyScalar(scale);
            from.multiplyScalar(scale);
        }
        man.position.x += to.x - from.x;
        man.position.z += to.z - from.z;
        return man;
    }

    //  Those that moved since |before|: each man now on a square he wasn't,
    //  from a square his kind left (the last move's first); a castling's
    //  rook too. A man made something else (a pawn made a queen) comes
    //  from the move's first square
    animate(before, squares, last) {
        const left = [];
        before.forEach((c, j) => c && squares[j] !== c && left.push(j));
        squares.forEach((c, i) => {
            if (!c || before[i] === c || !this.byIndex[i]) {
                return;
            }
            let j = left.find(k => before[k] === c && k === last[0]);
            if (undefined === j) {
                j = left.find(k => before[k] === c);
            }
            if (undefined === j && i === last[1] && undefined !== last[0]) {
                j = last[0];
            }
            if (undefined === j) {
                return;
            }
            left.splice(left.indexOf(j), 1);
            const man = this.byIndex[i];
            const a = squareMiddle(j, this.side);
            const b = squareMiddle(i, this.side);
            const to = man.position.clone();
            const from = to.clone();
            from.x += a.x - b.x;
            from.z += a.z - b.z;
            man.position.copy(from);
            this.moving.push({ man, from, to, at: -1 });
        });
    }

    //  The men moving, |now| (milliseconds): along an arc, eased
    update(now) {
        if (!this.moving.length) {
            return;
        }
        this.moving = this.moving.filter(m => {
            if (m.at < 0) {
                m.at = now;
            }
            const t = Math.min(1, (now - m.at) / MoveMs);
            const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            m.man.position.lerpVectors(m.from, m.to, e);
            m.man.position.y += Math.sin(Math.PI * t) * Arc * this.side;
            return t < 1;
        });
    }

    //  The men taken, standing beside the board, a little smaller: those
    //  white took (black's) on white's right, from white's end; those
    //  black took on black's right, from black's end; in two rows each
    showTaken(squares) {
        this.taken.clear();
        const t = takenOf(squares);
        const s = this.side;
        const place = (list, sx, sz) =>
            list.forEach((c, n) => {
                const row = n % 8;
                const col = Math.floor(n / 8);
                const man = this.man(c, -1, { x: sx * (5.3 + col * 0.85) * s, z: sz * (3.5 - row * 0.85) * s }, 0.8);
                man.userData = { ...this.clickAs, part: 'taken' };
                this.taken.add(man);
            });
        //  white sits at -z, its right at -x; black at +z, its right at +x
        place(t.black, -1, -1);
        place(t.white, 1, 1);
    }

    mark(m, i) {
        m.visible = i >= 0;
        if (i >= 0) {
            const at = squareMiddle(i, this.side);
            m.position.set(at.x, 0.002, at.z);
        }
    }

    //  The piece picked up (-1, none): lifted, its square lit pink; |may|
    //  the squares it may go to (null: not shown). Put down, back on its
    //  square
    pick(i, may = []) {
        const was = this.byIndex && this.byIndex[this.picked];
        if (was && this.picked !== i && this.rest) {
            was.position.copy(this.rest);
        }
        const now = this.byIndex && this.byIndex[i];
        if (now && this.picked !== i) {
            this.rest = now.position.clone();
            now.position.y += Lift * this.side;
        }
        this.picked = now ? i : -1;
        this.may = now ? may : [];
        this.mark(this.marks[2], this.picked);
        this.mark(this.aimMark, -1);
    }

    //  The piece held, hovering over |at| (the set's x and z; null, over
    //  its own square), above square |i| (-1, off the squares): that square
    //  lit blue where it may go, pink where not
    hold(at, i) {
        const man = this.byIndex && this.byIndex[this.picked];
        if (!man || !this.rest) {
            return;
        }
        const home = squareMiddle(this.picked, this.side);
        const to = at || home;
        man.position.set(this.rest.x + to.x - home.x, this.rest.y + 2 * Lift * this.side, this.rest.z + to.z - home.z);
        const shown = i >= 0 && i !== this.picked ? i : -1;
        this.mark(this.aimMark, shown);
        if (shown >= 0) {
            //  (no hints wanted: the square alone, in a plain light)
            this.aimMark.material.color.setHex(!this.may ? Plain : this.may.includes(shown) ? Blue : Pink);
        }
    }

    //  The keys' square (-1, none)
    point(i) {
        this.cursor = i;
        this.mark(this.cursorMark, i);
    }

    //  The square a click at |point| (the world's) is on: the piece's own,
    //  for a piece clicked
    squareOf(hitObject, point) {
        for (let o = hitObject; o && o !== this.group; o = o.parent) {
            if ('piece' === o.userData.part) {
                return o.userData.square;
            }
        }
        const p = this.group.worldToLocal(point.clone());
        return squareAt(p.x, p.z, this.side);
    }
}
