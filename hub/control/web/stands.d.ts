//  Types for stands.js, a browser script the hub shares

export interface Lean {
    forward: number;
    side: number;
}

//  How a thing stands: in its place, or from another
export interface Stand {
    at: { x: number; y: number; z: number };
    facing: number;
    tilt?: Lean;
}

export function leans(tilt: Lean | undefined): tilt is Lean;
export function tilted(tilt: Lean | undefined): { tilt?: Lean };
export function standsFrom(top: Stand, thing: Stand): Stand;
export function standsAt(top: Stand, from: Stand): Stand;
