//  Playing at a chessboard in the 3D view: the set on its table, looked at from
//  above, moved by hand, clock and all (its pieces are space_chess.js's).

import {
    BoxGeometry, Color, CylinderGeometry, Group, Mesh, Vector2, Vector3,
} from '../vendor/three/build/three.module.js';
import { movesFrom } from './chess_moves.js';
import { ChessSet, setParts, squareAt, squareMiddle, squareWords } from './space_chess.js';
import { lookUrl, SlotBoxes } from './space_common.js';
import { label, screenTexture } from './space_labels.js';

//  how high a chessboard's table stands (H49)
//  what E and F may be used on under the pointer, and how far (metres)
const AimKinds = new Set(['built', 'object', 'chess', 'person', 'board', 'door', 'gate', 'portal', 'furniture', 'deck']);

const AimReach = 2.5;

const TableHeight = 0.74;

//  looking at a chessboard as a player sitting at it does: eyes about
//  40 cm above the board and 50 cm back from its middle, so (in board
//  widths, the same for a giant board, the whole of it in view) about
//  1.4 widths away, 38 degrees down
const SeatedDist = 1.4;

const SeatedPitch = 0.67;

//  a point's x and z
const xzOf = p => [p.x, p.z];

//  A square's index from its name, e1 (rank 8 first, a to h)
const squareIndex = name => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

//  A chessboard's state in words, for its screen
function chessSaid(grid) {
    const side = 'black' === grid.turn ? 'Black' : 'White';
    return (
        { waiting: 'Waiting for players', playing: side + ' to move', check: side + ' to move, check', checkmate: 'Checkmate', stalemate: 'Stalemate', draw: 'Drawn', resigned: 'Resigned', timeout: 'Out of time' }[grid.state] ||
        side + ' to move'
    );
}

export class ChessPlay {
    //  |v|: the view it is a part of (space_3d.js)
    constructor(v) {
        this.v = v;
    }

    //  ── Chess in 3D (hub plan H49) ─────────────────────────────────

    //  A chessboard object drawn as a set: where the object's look is one
    //  (the hub's for object:chess, a board's own over it); a model that
    //  isn't is worn as any object's is
    isChess(o) {
        return !!(this.v.map.gridOf && this.v.map.gridOf(o.id) && lookUrl(o.model));
    }

    //  Whether a thing built in this room holds game |o| (its "Holds a game")
    heldHere(o) {
        const zone = this.v.map.zone();
        for (const e of this.v.map.state()?.entities?.values() || []) {
            if ('built' === e.type && e.game === o.id && zone && e.zone === zone.id) {
                return true;
            }
        }
        return false;
    }

    //  The set for chessboard |id|, made from its look, into |into| once
    //  read: |fit| places it (given the set, before it's shown), |key| the
    //  drawing it is (the object's post, or a thing that holds it), |tagAt|
    //  the height of a label saying whose move and the clocks. |otherwise|
    //  if the look isn't a set
    chessSet(key, id, into, fit, { tagAt = 0, otherwise = null } = {}) {
        const o = this.v.map.state().entities.get(id);
        if (!o || !lookUrl(o.model)) {
            return;
        }
        this.v.wearing.loadModel(lookUrl(o.model)).then(gltf => {
            if (into.userData.gone) {
                return;
            }
            const parts = gltf && setParts(gltf.scene);
            if (!parts) {
                if (otherwise) {
                    otherwise();
                }
                return;
            }
            const set = new ChessSet(parts, { kind: 'chess', id, key }, this.v.colours.accent);
            set.group.traverse(m => m.isMesh && (m.userData.shared = true));
            //  (so it isn't let go of while it's here)
            set.group.userData.wornUrl = lookUrl(o.model);
            fit(set);
            into.add(set.group);
            this.v.chess.set(key, { key, id, set, screen: null, tagAt, tag: null, holder: into, title: o.title, said: '' });
            this.chessTick(true);
        });
    }

    //  A chessboard object beside its board: at its real size, on a table
    //  before its post, white toward the room, a label above saying whose
    //  move and the clocks (|sign|: its post and screen, shown again if its
    //  look isn't a set, the screen saying so)
    chessTable(post, o, sign) {
        const c = this.v.colours;
        const table = new Group();
        table.position.set(0, 0, 0.45);
        const leg = new Mesh(new CylinderGeometry(0.05, 0.12, TableHeight, 12), this.v.stuff({ color: new Color(c.dim).multiplyScalar(0.6) }));
        leg.position.y = TableHeight / 2;
        table.add(leg);
        //  wide enough for the men taken, beside the board
        const top = new Mesh(new BoxGeometry(0.84, 0.03, 0.7), this.v.stuff({ color: new Color(c.dim).multiplyScalar(0.45) }));
        top.position.y = TableHeight - 0.015;
        table.add(top);
        post.add(table);
        this.chessSet(
            'post:' + o.id,
            o.id,
            table,
            set => {
                set.group.position.y = TableHeight + set.top;
                set.group.rotation.y = Math.PI;
            },
            {
                tagAt: TableHeight + 0.45,
                otherwise: () => {
                    table.visible = false;
                    sign.forEach(s => (s.visible = true));
                    this.v.wearing.wear(post, o.model, SlotBoxes.object, [sign[0]], { kind: 'object', id: o.id }, !!o.note);
                    this.v.chess.set('post:' + o.id, { key: 'post:' + o.id, id: o.id, set: null, screen: sign[1], tag: null, holder: post, title: o.title, said: '' });
                    this.chessTick(true);
                },
            }
        );
    }

    //  A thing a builder made that holds a game (its "Holds a game"): the
    //  set on its top, as big as its top takes (the men taken beside the
    //  board too, where there's room): real on a table, giant on a floor
    //  pad; white toward the thing's front. A label above it says whose
    //  move and the clocks
    chessOnThing(into, t, box) {
        this.chessSet(
            't:' + t.id,
            t.game,
            into,
            set => {
                const s = set.side;
                const board = Math.min(box.x, box.z) / (9.6 * s);
                const all = Math.min(box.x / (13.6 * s), box.z / (9.6 * s));
                const scale = all >= board * 0.7 ? all : board;
                set.group.scale.setScalar(scale);
                set.group.position.y = box.y + set.top * scale;
                //  white toward its front (+z here), as one stands before it
                set.group.rotation.y = Math.PI;
            },
            { tagAt: box.y + Math.max(0.5, Math.min(box.x, box.z) * 0.35) }
        );
    }

    //  Each set's position, last move and clocks, as they now stand
    chessTick(now = false) {
        const t = performance.now();
        if (!now && t - (this.v.chessAt || 0) < 500) {
            return;
        }
        this.v.chessAt = t;
        if (this.v.boardButton) {
            this.v.boardButton.hidden = !this.v.overBoard && !this.chessNear();
            this.v.boardButton.setAttribute('aria-pressed', this.v.overBoard ? 'true' : 'false');
        }
        for (const [key, c] of this.v.chess) {
            const grid = this.v.map.gridOf ? this.v.map.gridOf(c.id) : null;
            if (!grid || c.holder.userData.gone || !c.holder.parent) {
                this.v.chess.delete(key);
                if (this.v.overBoard && this.v.overBoard.key === key) {
                    this.v.overBoard = null;
                }
                continue;
            }
            if (c.set) {
                c.set.show(grid.squares, grid.last, this.v.still);
            }
            const lines = [c.title, chessSaid(grid)].concat(grid.clocks ? grid.clocks.split(' · ') : []);
            const said = lines.join('\n');
            if (said === c.said) {
                continue;
            }
            c.said = said;
            if (c.screen) {
                const old = c.screen.material.map;
                c.screen.material.map = screenTexture(lines, this.v.colours);
                c.screen.material.needsUpdate = true;
                old && old.dispose();
            } else if (c.tagAt) {
                if (c.tag) {
                    c.holder.remove(c.tag);
                    c.tag.material.map && c.tag.material.map.dispose();
                    c.tag.material.dispose();
                }
                c.tag = label(lines.slice(1).join(' · '), this.v.colours.fg, 0.22);
                c.tag.position.y = c.tagAt;
                c.holder.add(c.tag);
            }
        }
    }

    //  The men moving, each frame
    chessMoves(now) {
        for (const c of this.v.chess.values()) {
            if (c.set) {
                c.set.update(now);
            }
        }
    }

    //  Come over the board |key|: the camera above it, from the side one
    //  stands on, until one clicks off it or walks away
    comeOver(key) {
        const c = this.v.chess.get(key);
        if (!c || !c.set || !this.v.me || !this.v.map.here()) {
            return false;
        }
        if (this.v.overBoard && this.v.overBoard.key === key) {
            return true;
        }
        this.v.overBoard = { key, id: c.id, set: c.set, yaw: Math.PI * (this.playerSide(c) < 0 ? 1 : 0), pitch: SeatedPitch, dist: SeatedDist, from: { x: this.v.me.x, z: this.v.me.z } };
        return true;
    }

    //  The side one looks from (white's -z here, -1; black's +1): one's own
    //  colour where one plays at it, else the side one stands on
    playerSide(c) {
        const grid = this.v.map.gridOf(c.id);
        const me = this.v.map.state().entities.get(this.v.map.you());
        const name = me && me.label;
        if (name && grid && name === grid.white) {
            return -1;
        }
        if (name && grid && name === grid.black) {
            return 1;
        }
        return c.set.group.worldToLocal(new Vector3(this.v.me.x, 0, this.v.me.z)).z < 0 ? -1 : 1;
    }

    //  The Board button (or B): over the board one stands by, or back
    toggleBoard() {
        if (this.v.overBoard) {
            this.leaveBoard();
            return;
        }
        const key = this.chessNear();
        if (key) {
            this.comeOver(key);
        }
    }

    //  A click on a set: comes over the board, and plays its square
    chessClick(key, hit) {
        const c = this.v.chess.get(key);
        if (!c || !c.set) {
            return;
        }
        this.comeOver(key);
        //  a piece held: the square under him (the click lands on him)
        const under = c.set.picked >= 0 ? this.v.raycaster.intersectObject(c.set.face, false)[0] : null;
        const i = under ? squareAt(...xzOf(c.set.group.worldToLocal(under.point.clone())), c.set.side) : c.set.squareOf(hit.object, hit.point);
        this.chessSquare(key, i);
    }

    //  Square |i| chosen (by click or keys): a man to pick up (lifted, his
    //  square pink, where he may go worked out for the blue), where the
    //  one held goes (sent as the board's panel sends a move; the hub and
    //  the game check it), or the one held put down again
    chessSquare(key, i) {
        const c = this.v.chess.get(key);
        const grid = c && c.set && this.v.map.gridOf ? this.v.map.gridOf(c.id) : null;
        if (!grid || i < 0) {
            return;
        }
        const white = ch => !!ch && ch !== ch.toLowerCase();
        const p = c.set.picked;
        //  where it may go, unless the viewer asked not to be shown
        const hints = !this.v.map.moveHints || this.v.map.moveHints();
        const take = j => c.set.pick(j, hints ? movesFrom(grid.fen, j) : null);
        if (p < 0) {
            if (grid.squares[i]) {
                take(i);
                this.v.say(`Holding ${squareWords(grid.squares, i)}.`);
            }
        } else if (p === i) {
            c.set.pick(-1);
            this.v.say('Put down.');
        } else if (grid.squares[i] && white(grid.squares[i]) === white(grid.squares[p])) {
            take(i);
            this.v.say(`Holding ${squareWords(grid.squares, i)}.`);
        } else {
            c.set.pick(-1);
            this.v.map.playMove(c.id, p, i);
        }
        if (c.set.picked >= 0 && c.set.cursor >= 0) {
            c.set.hold(squareMiddle(c.set.cursor, c.set.side), c.set.cursor);
        }
    }

    //  The pointer over the board played, a piece held: he hovers under it,
    //  the square below lit blue where he may go, pink where not
    chessHover(e) {
        const b = this.v.overBoard;
        const set = b && b.set;
        if (!set || set.picked < 0) {
            return false;
        }
        const r = this.v.canvas.getBoundingClientRect();
        this.v.raycaster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.v.camera);
        const hit = this.v.raycaster.intersectObject(set.face, false)[0];
        if (!hit) {
            set.hold(null, -1);
            return true;
        }
        const p = set.group.worldToLocal(hit.point.clone());
        set.hold({ x: p.x, z: p.z }, squareAt(p.x, p.z, set.side));
        return true;
    }

    //  Keys over the board: the arrows move a square about (up away from
    //  one's side), Enter or Space picks up and puts down as a click does,
    //  N turns the board (one's view from the other side), Escape leaves.
    //  Whether the key is the board's (so not the map's)
    chessKey(e, act) {
        const code = e.code;
        if (!this.v.overBoard) {
            return false;
        }
        const ways = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        if (!(code in ways) && 'Enter' !== code && 'NumpadEnter' !== code && 'Space' !== code && 'Escape' !== code && 'KeyN' !== code) {
            return false;
        }
        if (!act) {
            return true;
        }
        e.preventDefault();
        const b = this.v.overBoard;
        const set = b.set;
        const grid = this.v.map.gridOf(b.id);
        if (!grid) {
            return true;
        }
        if ('KeyN' === code) {
            //  the board turned: one's view from the other side
            b.yaw += Math.PI;
            this.v.say(`From ${Math.cos(b.yaw) < 0 ? "white's" : "black's"} side.`);
            return true;
        }
        if ('Escape' === code) {
            set.pick(-1);
            set.point(-1);
            this.leaveBoard();
            this.v.say('Back from the board.');
            return true;
        }
        if (set.cursor < 0) {
            set.point(squareIndex('e1'));
        }
        if (code in ways) {
            //  from white's side (-z here), up is toward rank 8 and right
            //  toward h; from black's, the other way (the camera's side, as
            //  turned round the board)
            const [up, right] = ways[code].map(n => (Math.cos(b.yaw) < 0 ? n : -n));
            const r = Math.min(7, Math.max(0, Math.floor(set.cursor / 8) - up));
            const f = Math.min(7, Math.max(0, (set.cursor % 8) + right));
            set.point(r * 8 + f);
            if (set.picked >= 0) {
                set.hold(squareMiddle(set.cursor, set.side), set.cursor);
                const ok = set.may && set.may.includes(set.cursor);
                const where = set.cursor === set.picked || !set.may ? '' : ok ? ', may go' : ', may not go';
                this.v.say(`${squareWords(grid.squares, set.cursor)}${where}.`);
            } else {
                this.v.say(`${squareWords(grid.squares, set.cursor)}.`);
            }
            return true;
        }
        this.chessSquare(b.key, set.cursor);
        return true;
    }

    //  E (use) by |id|: a chessboard's set looked at, or left; whether it
    //  was one
    //  E (|how| 'use') or F ('configure') on what's under the pointer, or the
    //  middle of the view in first person, if it's within reach: as a held
    //  click or a right-click on it. False where there's nothing there to
    //  use, or it's out of reach, so the keys go by what one stands by
    aimUse(how) {
        if (this.v.overBoard || this.v.build.on) {
            return false;
        }
        const r = this.v.canvas.getBoundingClientRect();
        const at = this.v.firstPerson ? { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 } : this.v.pointerAt;
        const mine = this.v.map.standing();
        const zone = this.v.map.zone();
        if (!at || !mine || !zone || !r.width) {
            return false;
        }
        this.v.raycaster.setFromCamera(new Vector2(((at.clientX - r.left) / r.width) * 2 - 1, -((at.clientY - r.top) / r.height) * 2 + 1), this.v.camera);
        const me = this.v.map.posAt(mine, zone);
        for (const hit of this.v.raycaster.intersectObjects(this.v.scene.children, true)) {
            let o = hit.object;
            while (o && !o.userData.kind) {
                o = o.parent;
            }
            const d = o && o.userData;
            if (!d || ('person' === d.kind && d.id === this.v.map.you())) {
                continue;
            }
            if (!AimKinds.has(d.kind) || Math.hypot(hit.point.x - me.x, hit.point.z - me.z) > AimReach) {
                return false;
            }
            //  a chessboard (or what holds one): E looks at the board, as by it
            const thing = 'built' === d.kind ? this.v.map.state().entities.get(d.id) : null;
            const board = 'chess' === d.kind ? d.key : thing && thing.game ? 't:' + d.id : null;
            if ('use' === how && board && this.v.chess.has(board)) {
                return this.useBoard(board);
            }
            this.v.click(at, 'configure' === how ? 'configure' : 'use');
            return true;
        }
        return false;
    }

    useNear(id) {
        if (this.v.overBoard) {
            this.leaveBoard();
            return true;
        }
        const key = this.chessNear();
        if (!key || this.v.build.on) {
            return false;
        }
        return this.useBoard(key);
    }

    //  Over the chessboard |key| (E, by it or pointing at it)
    useBoard(key) {
        if (this.comeOver(key)) {
            const c = this.v.chess.get(key);
            const grid = this.v.map.gridOf(c.id);
            const start = squareIndex(this.playerSide(c) > 0 ? 'e8' : 'e1');
            c.set.point(start);
            this.v.say(`Over ${c.title}. Click a piece, or the arrows and Enter; N turns the board; E or Escape leaves. ${squareWords(grid.squares, start)}.`);
        }
        return true;
    }

    //  The set one stands by: a chessboard beside a board, or a thing that
    //  holds one
    chessNear() {
        const mine = this.v.map.standing();
        const near = mine && mine.near;
        if (!near) {
            return null;
        }
        for (const [key, c] of this.v.chess) {
            if (c.set && ('post:' + near === key || 't:' + near === key)) {
                return key;
            }
        }
        return null;
    }

    leaveBoard() {
        this.v.overBoard = null;
        this.boardHides(null);
    }

    //  People standing on |set|'s squares hidden (null: all shown again)
    boardHides(set) {
        this.v.boardHidden ??= new Set();
        let middle = null;
        let reach = 0;
        if (set) {
            middle = set.group.getWorldPosition(new Vector3());
            reach = (set.width / 2) * set.group.getWorldScale(new Vector3()).x + 0.3;
        }
        for (const [id, m] of this.v.movers) {
            if (!m.group || 'person' !== m.group.userData.kind) {
                continue;
            }
            const p = m.group.position;
            const on = !!middle && Math.abs(p.x - middle.x) < reach && Math.abs(p.z - middle.z) < reach;
            if (on) {
                m.group.visible = false;
                this.v.boardHidden.add(id);
            } else if (this.v.boardHidden.has(id)) {
                m.group.visible = true;
                this.v.boardHidden.delete(id);
            }
        }
    }

    //  The camera over the board played: above it, from one's side.
    //  Whoever stands on the board (a giant one's players) is hidden from
    //  this view while one plays, so as not to stand in the way
    overBoardCamera(me) {
        const b = this.v.overBoard;
        if (!b || !b.set.group.parent || (me && Math.hypot(me.x - b.from.x, me.z - b.from.z) > 0.6)) {
            this.v.overBoard = null;
            this.boardHides(null);
            return false;
        }
        this.boardHides(b.set);
        const d = b.set.width * b.dist;
        const level = Math.cos(b.pitch) * d;
        this.v.camera.position.copy(b.set.group.localToWorld(new Vector3(Math.sin(b.yaw) * level, Math.sin(b.pitch) * d, Math.cos(b.yaw) * level)));
        this.v.camera.lookAt(b.set.group.localToWorld(new Vector3(0, 0, 0)));
        return true;
    }
}
