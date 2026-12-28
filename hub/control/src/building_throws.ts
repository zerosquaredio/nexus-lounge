//  Throwing among what is built (throwing.ts): what stands in the way in a
//  place, and what's thrown, each as large as the views draw it and of its
//  model's own shape once that has been read (shapes.ts)

import { type Opening, piecesOf, type SolidPart } from '../web/partition.js';
import type { Building } from './building.ts';
import { isBuilt, KindSizes } from './building_ops.ts';
import { legAt, type Loose } from './carrying.ts';
import type { Vec } from './physics.ts';
import type { ModelShape, ModelShapes } from './shapes.ts';
import { about, type Body, type Lies, type Solid, type Throwing, times, type Turn, turned, turnFacing } from './throwing.ts';
import type { Instance } from './world_store.ts';

export interface Throws {
    engine: Throwing;
    shapes: Pick<ModelShapes, 'get' | 'want'>;
    //  the file of the model a thing of these facts is drawn as, by its hash
    model: (data: Record<string, unknown>) => string | null;
}

//  Something large whose shape isn't known, and that isn't said to be solid, is
//  passed through (a house, a canopy): a box round it would fill its rooms
const PlainMost = 2.5;
const TurnCorners = 20;
const rad = (d: unknown) => ((Number(d) || 0) * Math.PI) / 180;

export class BuildingThrows {
    private readonly b: Building;

    constructor(b: Building) {
        this.b = b;
    }

    //  Something was picked up in |placeId|: the engine and the shapes there
    //  made ready, for when it's thrown
    prepare(placeId: string): void {
        const t = this.b.deps.throws;
        if (!t) {
            return;
        }
        const files = new Set<string>();
        for (const { i } of this.things(placeId, true)) {
            const sha = t.model(i.data);
            if (sha) {
                files.add(sha);
            }
        }
        void Promise.all([t.engine.ready(), t.shapes.want(files)]).then(() => t.engine.warm(placeId, () => this.solids(placeId)));
    }

    //  What's in |placeId| now, as it lies; |held| those in hands too
    private things(placeId: string, held = false): { i: Instance; l: Loose | undefined }[] {
        const loose = new Map(this.b.loose.all().map(l => [l.id, l]));
        const out: { i: Instance; l: Loose | undefined }[] = [];
        for (const raw of this.b.store.instances()) {
            const l = loose.get(raw.id);
            if ((l?.place ?? raw.place) !== placeId || !isBuilt(raw) || (!held && l && (l.held || legAt(l, this.b.now())))) {
                continue;
            }
            const i = this.b.kits.resolve(raw);
            out.push({ i: l ? { ...i, data: { ...i.data, at: l.at, facing: l.facing } } : i, l });
        }
        return out;
    }

    //  |i| as drawn: its size box, and its model's shape in it, scaled and
    //  turned (its front its own), if that's known
    private drawn(i: Instance, scale: number): { box: Vec; worn: { shape: ModelShape; sha256: string; scale: number; turn: Turn; size: Vec } | null } {
        const own = (i.data.size as Vec | undefined) ?? KindSizes[String(i.data.kind)] ?? KindSizes.decoration!;
        const box = { x: own.x * scale, y: own.y * scale, z: own.z * scale };
        const t = this.b.deps.throws!;
        const sha256 = 'partition' === i.data.kind || i.data.globe ? null : t.model(i.data);
        const shape = sha256 && t.shapes.get(sha256);
        if (!shape) {
            return { box, worn: null };
        }
        const front = rad(i.data.front);
        const c = Math.abs(Math.cos(front));
        const s = Math.abs(Math.sin(front));
        const k = Math.min((c * box.x + s * box.z) / (shape.size.x || 1), box.y / (shape.size.y || 1), (s * box.x + c * box.z) / (shape.size.z || 1));
        const [x, y, z] = [shape.size.x * k, shape.size.y * k, shape.size.z * k];
        return { box, worn: { shape, sha256: sha256!, scale: k, turn: about('y', -front), size: { x: c * x + s * z, y, z: s * x + c * z } } };
    }

    //  What a thrown thing meets in |placeId|
    solids(placeId: string): Solid[] {
        const out: Solid[] = (this.b.deps.world.place(placeId)?.solids ?? []).map(({ from, to, height }) => {
            const high = height ?? this.b.deps.world.physicsIn(placeId).box.height;
            return {
                at: { x: (from[0] + to[0]) / 2, y: high / 2, z: (from[1] + to[1]) / 2 },
                half: { x: Math.abs(to[0] - from[0]) / 2, y: high / 2, z: Math.abs(to[1] - from[1]) / 2 },
                turn: [0, 0, 0, 1],
                wall: true,
            };
        });
        for (const { i, l } of this.things(placeId)) {
            const at = i.data.at as Vec | undefined;
            if (!at || 'figure' === i.data.kind) {
                continue;
            }
            const foot = { x: at.x, y: at.y ?? 0, z: at.z };
            const facing = turnFacing(Number(i.data.facing ?? 0));
            if ('partition' === i.data.kind) {
                const size = (i.data.size as Vec | undefined) ?? KindSizes.partition!;
                for (const p of piecesOf({ size, openings: (i.data.openings as Opening[] | undefined) ?? [] })) {
                    const m = turned(facing, { x: -(p.from + p.to) / 2, y: (p.low + p.high) / 2, z: 0 });
                    out.push({ at: { x: foot.x + m.x, y: foot.y + m.y, z: foot.z + m.z }, half: { x: (p.to - p.from) / 2, y: (p.high - p.low) / 2, z: size.z / 2 }, turn: facing, wall: true });
                }
                continue;
            }
            const scale = Number(l?.play?.attrs?.scale ?? 1);
            const { box, worn } = this.drawn(i, scale);
            const lies = l && this.lies(l);
            const lean = i.data.tilt as { forward: number; side: number } | undefined;
            let turn = lies?.turn ?? facing;
            if (lies) {
                const m = turned(turn, { x: 0, y: lies.half, z: 0 });
                foot.x -= m.x;
                foot.y += lies.mid - m.y;
                foot.z -= m.z;
            }
            if (lean) {
                turn = times(turn, times(about('x', rad(lean.forward)), about('z', rad(lean.side))));
            }
            if (worn) {
                out.push({ at: foot, turn: times(turn, worn.turn), shape: worn.shape, sha256: worn.sha256, scale: worn.scale });
                continue;
            }
            //  a sign's shape is about its spot, not on it, and hangs
            if ('sign' === i.data.kind || (!i.data.solid && Math.max(box.x, box.z) > PlainMost)) {
                continue;
            }
            const parts = Array.isArray(i.data.solid) ? (i.data.solid as SolidPart[]) : [{ at: { x: 0, z: 0 }, size: { x: box.x, z: box.z } }];
            for (const p of parts) {
                const m = turned(turn, { x: -p.at.x, y: box.y / 2, z: p.at.z });
                out.push({ at: { x: foot.x + m.x, y: foot.y + m.y, z: foot.z + m.z }, half: { x: p.size.x / 2, y: box.y / 2, z: p.size.z / 2 }, turn });
            }
        }
        return out;
    }

    //  How |l| lies, as large as it is now; null where it stands
    lies(l: Loose): Lies | null {
        const kept = l.play?.lies;
        if (!kept || l.held) {
            return null;
        }
        const by = Number(l.play?.attrs?.scale ?? 1) / kept.scale;
        return { mid: kept.mid * by, half: kept.half * by, turn: kept.turn };
    }

    //  |i| as it's thrown, |scale| times its size
    body(i: Instance, scale: number): Body {
        const { box, worn } = this.drawn(i, scale);
        const corners: number[] = [];
        if (worn) {
            //  its farthest corner each way: its outline, without its hollows
            const v = worn.shape.verts;
            const taken = new Set<number>();
            const n = 90;
            for (let k = 0; k < n; k++) {
                const y = 1 - (2 * k + 1) / n;
                const r = Math.sqrt(1 - y * y);
                const [dx, dz] = [r * Math.cos(k * 2.399963), r * Math.sin(k * 2.399963)];
                let far = 0;
                let most = -Infinity;
                for (let j = 0; j < v.length; j += 3) {
                    const d = v[j]! * dx + v[j + 1]! * y + v[j + 2]! * dz;
                    if (d > most) {
                        [most, far] = [d, j];
                    }
                }
                taken.add(far);
            }
            for (const j of taken) {
                const p = turned(worn.turn, { x: v[j]! * worn.scale, y: v[j + 1]! * worn.scale - worn.size.y / 2, z: v[j + 2]! * worn.scale });
                corners.push(p.x, p.y, p.z);
            }
            return { size: worn.size, corners: new Float32Array(corners) };
        }
        const shape = i.data.shape;
        const put = (x: number, y: number, z: number) => corners.push(x * box.x, y * box.y, z * box.z);
        if (('ball' === shape || i.data.globe) && Math.max(box.x, box.y, box.z) < 1.1 * Math.min(box.x, box.y, box.z)) {
            return { size: box, round: true, corners: new Float32Array() };
        }
        for (let k = 0; k < TurnCorners; k++) {
            const a = (k * 2 * Math.PI) / TurnCorners;
            const [p, q] = [Math.cos(a) / 2, Math.sin(a) / 2];
            if ('ball' === shape) {
                for (const h of [-0.35, 0, 0.35]) {
                    const r = Math.sqrt(1 - 4 * h * h);
                    put(p * r, h, q * r);
                }
            } else if ('rod' === shape) {
                put(-0.5, p, q);
                put(0.5, p, q);
            } else if ('cylinder' === shape || 'cone' === shape) {
                put(p, -0.5, q);
                put('cone' === shape ? 0 : p, 0.5, 'cone' === shape ? 0 : q);
            }
        }
        if ('ball' === shape) {
            put(0, 0.5, 0);
            put(0, -0.5, 0);
        }
        if (!corners.length) {
            for (const x of [-0.5, 0.5]) {
                for (const y of [-0.5, 0.5]) {
                    for (const z of [-0.5, 0.5]) {
                        //  (a dart's point is ahead)
                        put('dart' === shape && z > 0 ? 0 : x, 'dart' === shape && z > 0 ? 0 : y, z);
                    }
                }
            }
        }
        return { size: box, corners: new Float32Array(corners) };
    }
}
