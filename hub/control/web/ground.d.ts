//  Types for ground.js, a browser script

export interface Ground {
    //  square metres
    area: number;
    //  the furthest of it from the model's middle
    reach: number;
    at(x: number, z: number): number | null;
}

export const Cell: number;
export const MaxRise: number;
export function groundOf(triangles: ArrayLike<number> & { slice(a: number, b: number): Iterable<number> }): Ground | null;
