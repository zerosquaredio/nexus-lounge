//  Nodes' lists read again as they change (watchFiles, node 1.6): the hub
//  holding a question open with each connected node, reading its list
//  again when its seq moves on, and leaving an older node to the regular
//  reading

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NodeFileWatch, seqOf } from '../src/node_file_watch.ts';
import type { NodeFiles } from '../src/node_files.ts';
import type { Bbs, Registry } from '../src/registry.ts';

describe("a node's list followed as it changes", () => {
    it('reads what a node says, checked', () => {
        assert.equal(seqOf({ seq: 4 }), 4);
        assert.equal(seqOf({ seq: '4' }), null);
        assert.equal(seqOf(null), null);
    });

    it('reads the list again each time its seq moves on, not for the first answer nor one that only waited', async () => {
        const node = { name: 'anasnode', kind: 'node', state: 'active', connected: true } as Bbs;
        const answers = [5, 5, 6, 9];
        const asked: number[] = [];
        let changed = 0;
        const files = {
            watchFiles: async (_n: string, since: number) => {
                asked.push(since);
                const seq = answers.shift();
                if (!answers.length) {
                    node.connected = false;
                }
                return { node: 'anasnode', seq };
            },
            listChanged: () => changed++,
        } as unknown as NodeFiles;
        const watch = new NodeFileWatch({ files, registry: { leaves: () => [node] } as unknown as Registry, leastAskMs: 0 });
        watch.tick();
        await new Promise(r => setTimeout(r, 30));
        //  -1 first; 5 where it stood; waited, no change; then two changes
        assert.deepEqual(asked, [-1, 5, 5, 6]);
        assert.equal(changed, 2);
    });

    it("isn't made to ask over and over by a node answering \"no change\" at once", async () => {
        const node = { name: 'anasnode', kind: 'node', state: 'active', connected: true } as Bbs;
        let asks = 0;
        const files = {
            watchFiles: async () => {
                asks++;
                return { seq: 1 };
            },
            listChanged: () => {},
        } as unknown as NodeFiles;
        const watch = new NodeFileWatch({ files, registry: { leaves: () => [node] } as unknown as Registry, leastAskMs: 100 });
        watch.tick();
        await new Promise(r => setTimeout(r, 250));
        node.connected = false;
        //  the first answer at once, then one at most every 100 ms
        assert.ok(asks >= 2 && asks <= 4, `${asks} asks`);
        await new Promise(r => setTimeout(r, 120));
    });

    it('leaves a node older than 1.6 to the regular reading, said once, and asks it again much later', async () => {
        const node = { name: 'oldnode', kind: 'node', state: 'active', connected: true } as Bbs;
        let asks = 0;
        const logs: string[] = [];
        const files = {
            watchFiles: async () => {
                asks++;
                if (asks >= 3) {
                    node.connected = false;
                }
                throw new Error('the node answered 501');
            },
            listChanged: () => assert.fail('not for an older node'),
        } as unknown as NodeFiles;
        const watch = new NodeFileWatch({ files, registry: { leaves: () => [node] } as unknown as Registry, log: l => logs.push(l), olderMs: 1, retryMs: 10_000 });
        watch.tick();
        await new Promise(r => setTimeout(r, 50));
        assert.equal(asks, 3, 'asked again after olderMs, not retryMs');
        assert.deepEqual(logs, ['node files: oldnode is older than node 1.6; its list is read every few minutes']);
    });

    it('waits after another failure before asking again, and says it', async () => {
        const node = { name: 'anasnode', kind: 'node', state: 'active', connected: true } as Bbs;
        let asks = 0;
        const logs: string[] = [];
        const files = {
            watchFiles: async () => {
                asks++;
                node.connected = false;
                throw new Error('connect ECONNREFUSED');
            },
        } as unknown as NodeFiles;
        const watch = new NodeFileWatch({ files, registry: { leaves: () => [node] } as unknown as Registry, log: l => logs.push(l), retryMs: 1 });
        watch.tick();
        await new Promise(r => setTimeout(r, 20));
        assert.equal(asks, 1);
        assert.match(logs[0]!, /couldn't ask whether its list changed: connect ECONNREFUSED/);
    });
});
