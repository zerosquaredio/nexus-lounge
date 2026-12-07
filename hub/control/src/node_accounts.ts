//  A node's owner's accounts, as the node says how they are
//  (build_resource_nodes_2.md, 2b): read from /_node/accounts.json with its
//  list, checked again here, kept with the list, and shown to the owner
//  alone in the node's panel, with a mark on the map when one isn't well.
//  Nothing of an account's sign-in ever leaves the node.

import { clean, iso } from './input.ts';

export const MaxAccountsBytes = 64 * 1024;
const MaxAccounts = 10;

export type AccountState = 'ok' | 'failing' | 'withdrawn';

export interface NodeAccount {
    service: 'dropbox';
    //  how much of it the node reads: its own folder, or all of it
    access: 'folder' | 'full' | null;
    state: AccountState;
    //  when it stopped answering, or was withdrawn
    since: string | null;
    problem: string | null;
    syncedAt: string | null;
    files: number;
}

function plain(v: unknown, max: number): string | null {
    return clean(v, max, { spaces: true }) ?? null;
}

//  What a node said of its accounts, checked: what can't be read is left out
export function accountsOf(raw: unknown): NodeAccount[] {
    const list = (raw as { accounts?: unknown } | null)?.accounts;
    if (!Array.isArray(list)) {
        return [];
    }
    const out: NodeAccount[] = [];
    for (const a of list.slice(0, MaxAccounts)) {
        const r = (a ?? {}) as Record<string, unknown>;
        if ('dropbox' !== r.service || !['ok', 'failing', 'withdrawn'].includes(r.state as string)) {
            continue;
        }
        if (out.some(x => x.service === r.service)) {
            continue;
        }
        out.push({
            service: 'dropbox',
            access: 'folder' === r.access || 'full' === r.access ? r.access : null,
            state: r.state as AccountState,
            since: iso(r.since),
            problem: plain(r.problem, 200),
            syncedAt: iso(r.syncedAt),
            files: Number.isSafeInteger(r.files) && (r.files as number) >= 0 ? (r.files as number) : 0,
        });
    }
    return out;
}
