//  Types for own_walk.js, a browser script the hub shares

import type { Block } from './partition.js';
import type { Shape } from './room_shape.js';

export interface P3 {
    x: number;
    y: number;
    z: number;
}
export interface Room {
    size: { x: number; z: number; shape?: Shape };
    mode: string;
    fly: boolean;
    height: number;
    blocks: Block[];
    walkSpeed: number;
    maxSpeed: number;
}
export interface HubWord {
    place: string;
    since: string;
    step?: string;
    seat?: unknown;
    flight?: { t: number }[] | null;
}
export const HeadSteps: number;
export function headingOf(from: P3, dir: P3, run: boolean, room: Room): { u: P3; speed: number; t: number } | null;
export function slideOf(from: P3, dir: P3, room: Room, run?: boolean): P3;
export class Slider {
    way(from: P3, dir: P3, room: Room, run: boolean, now: number): P3;
    forget(): void;
}
export class OwnWalk<S extends HubWord = HubWord> {
    constructor(posAt: (standing: S, when: number) => P3 & { moving: boolean });
    steps: { id: string; t: number }[];
    lead: number;
    sent(id: string, now: number, dir: P3 | null, run: boolean, room: Room): void;
    heard(s: S | null, now: number): void;
    at(now: number): (P3 & { moving: boolean }) | null;
}
export class HubClock {
    offset: number;
    hear(told: number, now: number): number;
}
