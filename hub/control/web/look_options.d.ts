//  Types for look_options.js, a browser script the hub shares

export interface LookOption {
    name: string;
    choices: { label: string; shapes: string[]; show: string[]; hide: string[] }[];
}
export const MaxParts: number;
export function isPart(v: unknown): v is string;
export function readParts(materials: unknown): string[];
export function readOptions(extras: unknown): LookOption[];
export function choicesFor(options: LookOption[], chosen: number[] | null | undefined): number[];
