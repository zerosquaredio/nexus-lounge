//  Types for sky_math.js, a browser script the hub shares

export function rad(d: number): number;
export function siderealAngle(ms: number): number;
export function sunDirection(ms: number): { x: number; y: number; z: number };
export function subsolar(ms: number): { lat: number; lon: number };
export function terminator(ms: number, step?: number): { line: [number, number][]; darkPole: number };
