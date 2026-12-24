//  Who is acting through a board (its door, or its calls to the hub), and
//  through which. A board speaks for its members by its own token, and the
//  hub can't tell whether the member asked: so what is done through a board
//  is done as an ordinary member, with a say only where it is that board's
//  to give (its own rooms, and what a place grants to that board by name).
//  The hub's admins and moderators use their powers on the hub's own pages.
//
//  It follows the act through whatever it awaits, so each check of a right
//  can ask without being told.

import { AsyncLocalStorage } from 'node:async_hooks';

interface Through {
    did: string;
    bbs: string;
}

const acting = new AsyncLocalStorage<Through | null>();

//  Runs |fn| as something |did| does through |bbs|
export function throughBoard<T>(did: string, bbs: string, fn: () => T): T {
    return acting.run({ did, bbs }, fn);
}

//  Runs |fn| as the hub's own work, whoever's act led to it
export function notThroughBoard<T>(fn: () => T): T {
    return acting.run(null, fn);
}

//  The board |did| is acting through now, or null: not at all, or it's
//  about someone else (the one acted on keeps their standing)
export function boardActedThrough(did: string | null | undefined): string | null {
    const now = acting.getStore();
    return now && now.did === did ? now.bbs : null;
}
