//  Types for partition.js, a browser script the hub shares

export interface Opening {
    at: number;
    width: number;
    height: number;
    sill: number;
}

export interface PartitionLike {
    at?: { x: number; z: number };
    facing?: number;
    size?: { x?: number; y?: number; z?: number };
    openings?: Partial<Opening>[];
}

export interface Piece {
    from: number;
    to: number;
    low: number;
    high: number;
}

export interface Block {
    c: { x: number; z: number };
    along: { x: number; z: number };
    front: { x: number; z: number };
    half: number;
    thick: number;
}

export const PassHeight: number;
export const StepOver: number;
export const Margin: number;
export const MaxOpenings: number;
export function sizeOf(t: PartitionLike): { x: number; y: number; z: number };
export function openingsOf(t: PartitionLike): Opening[];
export function passable(o: Opening): boolean;
export function piecesOf(t: PartitionLike): Piece[];
export function axesOf(t: PartitionLike): { along: { x: number; z: number }; front: { x: number; z: number } };
export function blocksOf(t: PartitionLike, margin?: number): Block[];
export function within(b: Block, p: { x: number; z: number }): boolean;
export function blockHit(blocks: Block[], p: { x: number; z: number }, v: { x: number; z: number }): number;
export function openingWords(t: PartitionLike): string;
