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
        //  marks: the last move's squares, and the one picked
        const mark = opacity => new Mesh(new PlaneGeometry(this.side, this.side), new MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false }));
        this.marks = [mark(0.28), mark(0.28), mark(0.55)];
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
        this.key = '';
        this.picked = -1;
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
    //  two squares; the men drawn again only when it changed
    show(squares, last) {
        const key = squares.join(',');
        if (key !== this.key) {
            this.key = key;
            this.men.clear();
            this.byIndex = [];
            squares.forEach((c, i) => {
                const p = c && this.pieces[c];
                if (!p) {
                    return;
                }
                const man = this.placed(p.node);
                const at = squareMiddle(i, this.side);
                const from = p.middle.clone().sub(this.middle);
                man.position.x += at.x - from.x;
                man.position.z += at.z - from.z;
                man.userData = { ...this.clickAs, part: 'piece', square: i };
                this.men.add(man);
                this.byIndex[i] = man;
            });
            if (this.picked >= 0 && !squares[this.picked]) {
                this.picked = -1;
            }
        }
        [0, 1].forEach(k => this.mark(this.marks[k], undefined !== last[k] ? last[k] : -1));
        this.pick(this.picked);
    }

    mark(m, i) {
        m.visible = i >= 0;
        if (i >= 0) {
            const at = squareMiddle(i, this.side);
            m.position.set(at.x, 0.002, at.z);
        }
    }

    //  The piece picked to move (-1, none): lifted, its square lit
    pick(i) {
        const was = this.byIndex && this.byIndex[this.picked];
        if (was && this.picked !== i) {
            was.position.y -= Lift * this.side;
        }
        const now = this.byIndex && this.byIndex[i];
        if (now && this.picked !== i) {
            now.position.y += Lift * this.side;
        }
        this.picked = now ? i : -1;
        this.mark(this.marks[2], this.picked);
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
