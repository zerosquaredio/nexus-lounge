//  Types for look_options.js, a browser script the hub shares

export interface LookOption {
    name: string;
    choices: { label: string; shapes: string[]; show: string[]; hide: string[] }[];
}
export function readOptions(extras: unknown): LookOption[];
export function choicesFor(options: LookOption[], chosen: number[] | null | undefined): number[];
