//  Types for way_round.js, a browser script its tests use

import type { Block } from './partition.js';

interface Spot {
    x: number;
    z: number;
}
export function clearWay(blocks: Block[], a: Spot, b: Spot): boolean;
export function wayRound(from: Spot, to: Spot, blocks: Block[], size: Spot): Spot[];
