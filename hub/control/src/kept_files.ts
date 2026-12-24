//  Files the hub keeps for itself beside its database: indexes and states,
//  as JSON. Written whole or not at all; one that can't be read is set
//  aside and said, never the reason the hub doesn't start.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

//  |body| kept at |path|: written beside it, then moved over it, so a
//  reader finds the old file or the new, never half of one
export function keepWhole(path: string, body: Buffer | string, mode?: number): void {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, body, undefined === mode ? undefined : { mode });
    renameSync(tmp, path);
}

//  The JSON at |path|, made into what's wanted by |make|; |none| without
//  it. A damaged one (cut short, or not what |make| can read) is kept as
//  PATH.damaged, for someone to look at, and counts as none
export function readKept<T>(path: string, make: (value: any) => T, none: () => T, log: (line: string) => void): T {
    if (!existsSync(path)) {
        return none();
    }
    try {
        return make(JSON.parse(readFileSync(path, 'utf8')));
    } catch (e) {
        try {
            renameSync(path, `${path}.damaged`);
            log(`${path} can't be read (${(e as Error).message}): starting without it; it's kept as ${path}.damaged`);
        } catch {
            log(`${path} can't be read (${(e as Error).message}): starting without it`);
        }
        return none();
    }
}
