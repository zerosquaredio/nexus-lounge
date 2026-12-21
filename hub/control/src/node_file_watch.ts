//  Nodes' lists read again as they change (watchFiles, node 1.6): for each
//  connected node, the hub holds a question open, which the node answers
//  once its list differs (it gathers a burst of changes into one), and the
//  hub reads the list again: at once, but never sooner than ListGapMs
//  after its last reading (NodeFiles.listChanged). A node too old for the
//  question keeps the regular reading (ListEveryMs) and is asked again
//  much later, in case it's been updated.

import type { NodeFiles } from './node_files.ts';
import { keepAsking } from './node_follow.ts';
import type { Registry } from './registry.ts';

//  How long a node holds the question; how long to wait after a failure,
//  and after a node said it hasn't the question
export const WatchWaitMs = 25_000;
export const RetryMs = 10_000;
export const OlderMs = 15 * 60_000;
//  A node answering "no change" sooner than this is asked again only once
//  it's up: a node that doesn't hold the question can't make the hub ask
//  over and over
export const LeastAskMs = 1_000;

export interface NodeFileWatchDeps {
    files: NodeFiles;
    registry: Registry;
    log?: (line: string) => void;
    retryMs?: number;
    olderMs?: number;
    leastAskMs?: number;
}

//  what a node said, checked: its seq, or null
export function seqOf(raw: unknown): number | null {
    const seq = (raw as { seq?: unknown } | null)?.seq;
    return Number.isSafeInteger(seq) ? (seq as number) : null;
}

export class NodeFileWatch {
    private following = new Set<string>();
    private seqs = new Map<string, number>();
    //  nodes that said they haven't the question, said once each
    private older = new Set<string>();
    private stopped = false;
    deps: NodeFileWatchDeps;

    constructor(deps: NodeFileWatchDeps) {
        this.deps = deps;
    }

    //  Follow each connected node not followed yet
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

    private wanted(name: string): boolean {
        const n = this.deps.registry.leaves('node').find(x => x.name === name);
        return !this.stopped && !!n && 'active' === n.state && n.connected;
    }

    //  One ask: its list read again where its seq moved on from one already
    //  heard (the first answer only tells where it stands)
    private async ask(node: string): Promise<void> {
        const since = this.seqs.get(node) ?? -1;
        const started = Date.now();
        const seq = seqOf(await this.deps.files.watchFiles(node, since, WatchWaitMs));
        if (null === seq) {
            throw new Error('not a seq');
        }
        this.older.delete(node);
        if (seq !== since) {
            this.seqs.set(node, seq);
            if (-1 !== since) {
                this.deps.files.listChanged(node);
            }
            return;
        }
        const soon = (this.deps.leastAskMs ?? LeastAskMs) - (Date.now() - started);
        if (soon > 0) {
            await new Promise(r => setTimeout(r, soon).unref?.());
        }
    }

    private async follow(node: string): Promise<void> {
        this.following.add(node);
        this.seqs.delete(node);
        //  an older node answers that it hasn't the call (501)
        const tooOld = (e: Error) => / 501$/.test(e.message);
        try {
            await keepAsking({
                wanted: () => this.wanted(node),
                ask: () => this.ask(node),
                retryMs: e => (tooOld(e) ? (this.deps.olderMs ?? OlderMs) : (this.deps.retryMs ?? RetryMs)),
                failed: e => {
                    if (!tooOld(e)) {
                        this.deps.log?.(`node files: ${node}: couldn't ask whether its list changed: ${e.message}`);
                    } else if (!this.older.has(node)) {
                        this.older.add(node);
                        this.deps.log?.(`node files: ${node} is older than node 1.6; its list is read every few minutes`);
                    }
                },
            });
        } finally {
            this.following.delete(node);
            this.seqs.delete(node);
        }
    }
}
