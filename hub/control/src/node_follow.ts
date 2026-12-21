//  Following a node: asking it a question it holds until it has something
//  newer (its screens' values, its list's changes), and asking again, for
//  as long as the node is wanted; after a failure, waiting before asking
//  again (how long, by the failure: a node too old for the question is
//  asked again much later). Through the tunnel the hub already reaches the
//  node by, so the node needs no way in to the hub of its own.

export interface Following {
    //  whether to go on asking
    wanted: () => boolean;
    //  one ask, held by the node until it has something or its wait is up
    ask: () => Promise<void>;
    //  how long to wait after |e| before asking again
    retryMs: (e: Error) => number;
    //  a failure, said
    failed?: (e: Error) => void;
}

export async function keepAsking(f: Following): Promise<void> {
    while (f.wanted()) {
        try {
            await f.ask();
        } catch (e) {
            f.failed?.(e as Error);
            await new Promise(r => setTimeout(r, f.retryMs(e as Error)).unref?.());
        }
    }
}
