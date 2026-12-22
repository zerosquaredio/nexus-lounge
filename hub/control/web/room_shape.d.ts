//  Types for room_shape.js, a browser script the hub shares

export type Shape = 'rectangle' | 'octagon' | 'round' | 'round8';
export type CompassWall = 'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest';

export interface Flat {
    x: number;
    z: number;
}

export interface Edge {
    wall: CompassWall;
    a: Flat;
    b: Flat;
    len: number;
    n: Flat;
    d: number;
}

export interface WallSpot extends Flat {
    n: Flat;
    t: Flat;
    turn: number;
    edge: Edge;
}

export const Shapes: readonly Shape[];
export const CompassWalls: readonly CompassWall[];
export function wallsOf(shape: Shape | undefined): readonly CompassWall[];
export function isRound(shape: Shape | undefined): boolean;

export class Outline {
    constructor(shape: Shape, x: number, z: number);
    shape: Shape;
    x: number;
    z: number;
    hx: number;
    hz: number;
    walls: readonly CompassWall[];
    points: Flat[];
    edges: Edge[];
    has(wall: string): boolean;
    lengthOf(wall: string): number;
    halfOf(wall: string): number;
    spot(wall: string, at?: number): WallSpot;
    nearest(p: Flat, only?: string | null): { wall: CompassWall; at: number; d: number };
    contains(p: Flat, margin?: number): boolean;
    inside(p: Flat, margin?: number): Flat;
    inset(margin: number): Flat[];
    hit(p: Flat, v: Flat, margin?: number): { t: number; n: Flat | null; met: Edge[] };
    corners(): ({ name: string } & Flat)[];
    chord(a: Flat, b: Flat, margin?: number): [Flat, Flat] | null;
    joins(): Flat[];
}

export function turnOf(n: Flat): number;

export function outlineOf(size: { x: number; z: number; shape?: Shape }): Outline;
