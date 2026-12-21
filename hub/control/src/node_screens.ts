//  Screens whose program runs on a node (resource_node.md §1.2), as the hub
//  follows them: for each connected node with such a screen, the hub asks
//  it /_node/screens.json?since=N, which the node answers as soon as
//  something is newer (or after a wait), and asks again; so a screen's
//  values reach the room within a moment, through the tunnel the hub
//  already reaches the node by. How hard each program works comes with
//  them, for its wire's pulses. Nothing is kept: a node gone, its screens'
//  values go with it.
//
//  Each ask names the node's screens someone is in a room with, which
//  alone run there (2026-12-20); someone coming or going, the hub asks at
//  once with the new list, not waiting for the ask in hand to end.

import { clean } from './input.ts';
import type { NodeFiles } from './node_files.ts';
import type { Registry } from './registry.ts';

export interface ScreenRun {
    //  what it shows: the word everyone sees, and its status line
    values: { show?: string; line?: string } | null;
    problem: string | null;
    //  its steps in the last minute, and the share of its fuel each used;
    //  its steps and fuel since its node started
    compute: { steps: number; share: number; totalSteps?: number; totalFuel?: number };
}

//  How hard a program works, 0 (not running) to 4, from the share of its
//  fuel a step uses: never what it computes
export const computeLevel = (c: ScreenRun['compute'] | undefined): number =>
    !c || !c.steps ? 0 : c.share <= 0.01 ? 1 : c.share <= 0.05 ? 2 : c.share <= 0.2 ? 3 : 4;

const plain = (v: unknown, max: number) => ('string' === typeof v ? (clean(v, max, { spaces: true }) ?? '') : '');

//  What a node said of its screens, checked
export function screenRunsOf(raw: unknown): { seq: number; runs: Map<string, ScreenRun> } | null {
    const r = (raw ?? {}) as { seq?: unknown; screens?: unknown };
    if (!Number.isSafeInteger(r.seq) || !Array.isArray(r.screens)) {
        return null;
    }
    const runs = new Map<string, ScreenRun>();
    for (const s of r.screens.slice(0, 20)) {
        const x = (s ?? {}) as Record<string, unknown>;
        const name = plain(x.name, 40);
        if (!name) {
            continue;
        }
        const v = x.values && 'object' === typeof x.values ? (x.values as Record<string, unknown>) : null;
        const c = (x.compute ?? {}) as Record<string, unknown>;
        runs.set(name, {
            values: v ? { ...(plain(v.show, 200) ? { show: plain(v.show, 200) } : {}), ...(plain(v.line, 200) ? { line: plain(v.line, 200) } : {}) } : null,
            problem: plain(x.problem, 200) || null,
            compute: {
                steps: Number.isSafeInteger(c.steps) && (c.steps as number) >= 0 ? Math.min(10_000, c.steps as number) : 0,
                share: 'number' === typeof c.share && Number.isFinite(c.share) ? Math.min(1, Math.max(0, c.share)) : 0,
                ...(Number.isSafeInteger(c.totalSteps) && (c.totalSteps as number) >= 0 ? { totalSteps: c.totalSteps as number } : {}),
                ...('number' === typeof c.totalFuel && Number.isFinite(c.totalFuel) && c.totalFuel >= 0 ? { totalFuel: Math.round(c.totalFuel) } : {}),
            },
        });
    }
    return { seq: r.seq as number, runs };
}

export interface NodeScreensDeps {
    files: NodeFiles;
    registry: Registry;
    //  something a room shows changed
    changed: () => void;
    log?: (line: string) => void;
    //  how long to wait before asking a node again after it failed
    retryMs?: number;
    //  the names of |node|'s screens someone is in a room with (none
    //  given: all run)
    watched?: (node: string) => string[];
}

export class NodeScreens {
    private runs = new Map<string, Map<string, ScreenRun>>();
    private following = new Set<string>();
    //  each followed node's last seq, and the screens last named to it
    private seqs = new Map<string, number>();
    private named = new Map<string, string>();
    private stopped = false;
    deps: NodeScreensDeps;

    constructor(deps: NodeScreensDeps) {
        this.deps = deps;
    }

    //  A node's screen's run, as it last said
    run(node: string, screen: string): ScreenRun | undefined {
        return this.runs.get(node)?.get(screen);
    }

    //  Follow each connected node that has a screen with a program
    tick(): void {
        for (const node of this.deps.registry.leaves('node')) {
            if (!this.following.has(node.name) && this.wanted(node.name)) {
                void this.follow(node.name);
            }
        }
    }

    stop(): void {
        this.stopped = true;
    }

    //  Someone came or went: each followed node told at once, where which
    //  of its screens are watched changed
    roomsChanged(): void {
        for (const node of this.following) {
            const watched = this.watchedOf(node);
            if (watched && watched.join(',') !== this.named.get(node)) {
                void this.ask(node, 0).catch(e => this.deps.log?.(`node screens: ${node}: ${(e as Error).message}`));
            }
        }
    }

    private watchedOf(node: string): string[] | null {
        return this.deps.watched ? [...new Set(this.deps.watched(node))].sort() : null;
    }

    //  One ask of |node|, waiting up to |wait| ms for something newer
    private async ask(node: string, wait: number): Promise<void> {
        const watched = this.watchedOf(node);
        if (watched) {
            this.named.set(node, watched.join(','));
        }
        const since = this.seqs.get(node) ?? -1;
        const got = screenRunsOf(await this.deps.files.watchScreens(node, since, watched, wait));
        if (!got) {
            throw new Error('not a list of screens');
        }
        if (got.seq !== this.seqs.get(node) && this.following.has(node)) {
            this.seqs.set(node, got.seq);
            this.runs.set(node, got.runs);
            this.deps.changed();
        }
    }

    private wanted(name: string): boolean {
        const n = this.deps.registry.leaves('node').find(x => x.name === name);
        return !this.stopped && !!n && 'active' === n.state && n.connected && this.deps.files.sites(name).some(s => 'screen' === s.kind && s.program);
    }

    private async follow(node: string): Promise<void> {
        this.following.add(node);
        this.seqs.delete(node);
        this.named.delete(node);
        try {
            while (this.wanted(node)) {
                try {
                    await this.ask(node, 10_000);
                } catch (e) {
                    this.deps.log?.(`node screens: ${node}: ${(e as Error).message}`);
                    await new Promise(r => setTimeout(r, this.deps.retryMs ?? 10_000).unref?.());
                }
            }
        } finally {
            this.following.delete(node);
            this.seqs.delete(node);
            this.named.delete(node);
            if (this.runs.delete(node)) {
                this.deps.changed();
            }
        }
    }
}
