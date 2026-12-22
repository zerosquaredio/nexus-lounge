//  Types for sat_facts.js, a browser script the hub shares

import type { OMMJsonObject } from '../vendor/satellite/common-types.js';

export interface Where {
    lat: number;
    lon: number;
    km: number;
    speed: number;
}

export interface SatFacts extends Where {
    name: string;
    said: string;
    number: number | null;
    launched: number | null;
    minutes: number | null;
    inclination: number | null;
}

export const SpokenNames: Record<string, string>;
export const GroupWords: Record<string, string>;
export function overWords(lat: number, lon: number): string;
export function whereIs(sat: OMMJsonObject, ms: number): Where | null;
export function launchYear(sat: OMMJsonObject): number | null;
export function periodMinutes(sat: OMMJsonObject): number | null;
export function satFacts(sat: OMMJsonObject, ms: number, rec?: unknown): SatFacts | null;
export interface Places {
    perDegree?: number;
    names: string[];
    rows: string[];
}
export function placeAt(places: Places | null, lat: number, lon: number): string | null;
export function overPlace(lat: number, lon: number, places?: Places | null): string;
export function whereWords(f: SatFacts, places?: Places | null): string;
export function orbitWords(f: SatFacts): string;
