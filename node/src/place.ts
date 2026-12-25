//  Where a path the hub names is on this computer: a folder of the node's,
//  then names as they're listed, each looked for in the one before. A name
//  must be there just as given, so no other way of writing it (a short name,
//  another case, a dot after it) reaches what isn't listed, and no link is
//  gone through.

import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isListed, MaxDepth } from './files.ts';

const isName = (p: string): boolean => !!p && isListed(p) && !/[\\/:\0]/.test(p);

//  |name| in |dir|, unless it's a link or left out of the list
export async function entryAt(dir: string, name: string): Promise<Dirent | null> {
    if (!isName(name)) {
        return null;
    }
    const e = (await readdir(dir, { withFileTypes: true }).catch(() => [])).find(e => e.name === name);
    return e && !e.isSymbolicLink() ? e : null;
}

//  The folder |inside| the one at |root|, if it's there
export async function folderAt(root: string, inside: readonly string[]): Promise<string | null> {
    if (inside.length > MaxDepth || !(await lstat(root).then(s => s.isDirectory() && !s.isSymbolicLink(), () => false))) {
        return null;
    }
    let at = root;
    for (const part of inside) {
        if (!(await entryAt(at, part))?.isDirectory()) {
            return null;
        }
        at = join(at, part);
    }
    return at;
}
