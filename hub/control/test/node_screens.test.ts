//  Screens whose program runs on a node (resource_node.md §1.2), as the hub
//  follows them: the node's answers checked, how hard each works, and the
//  hub asking again as soon as it's answered

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeLevel, NodeScreens, screenRunsOf } from '../src/node_screens.ts';
import type { NodeFiles } from '../src/node_files.ts';
import type { Bbs, Registry } from '../src/registry.ts';

describe("a node's screens' programs", () => {
    it("are read as the node says them, checked", () => {
        const got = screenRunsOf({
            seq: 3,
            screens: [
                { name: 'wall', values: { show: 'Wake\u0007 up', line: 'x'.repeat(300), other: 1 }, problem: null, compute: { steps: 10, share: 0.04 } },
                { name: '', values: null, compute: {} },
                { name: 'bad', values: 'no', compute: { steps: -1, share: 7 } },
            ],
        })!;
        assert.equal(got.seq, 3);
        assert.deepEqual(got.runs.get('wall'), { values: { show: 'Wake up', line: 'x'.repeat(200) }, problem: null, compute: { steps: 10, share: 0.04 } });
        assert.deepEqual(got.runs.get('bad'), { values: null, problem: null, compute: { steps: 0, share: 1 } });
        assert.equal(got.runs.size, 2);
        assert.equal(screenRunsOf({ screens: [] }), null);
    });

    it('say how hard each works, never what it computes', () => {
        assert.deepEqual(
            [undefined, { steps: 0, share: 0.5 }, { steps: 9, share: 0.005 }, { steps: 9, share: 0.04 }, { steps: 9, share: 0.1 }, { steps: 9, share: 0.9 }].map(computeLevel),
            [0, 0, 1, 2, 3, 4]
        );
    });

    it("are followed while the node is connected and has one: asked again as each answer comes", async () => {
        const node = { name: 'hubnode', kind: 'node', state: 'active', connected: true } as Bbs;
        const asked: number[] = [];
        let changes = 0;
        let answers = 0;
        const files = {
            sites: () => [{ name: 'wall', kind: 'screen', program: true }],
            watchScreens: async (_n: string, since: number) => {
                asked.push(since);
                answers++;
                if (answers >= 3) {
                    node.connected = false;
                }
                return { seq: answers, screens: [{ name: 'wall', values: { show: `word ${answers}` }, compute: { steps: answers, share: 0.02 } }] };
            },
        } as unknown as NodeFiles;
        const registry = { leaves: () => [node] } as unknown as Registry;
        const screens = new NodeScreens({ files, registry, changed: () => changes++ });
        screens.tick();
        await new Promise(r => setTimeout(r, 50));
        assert.deepEqual(asked, [-1, 1, 2]);
        //  the node gone: its screens with it
        assert.equal(screens.run('hubnode', 'wall'), undefined);
        assert.equal(changes, 4);
    });
});
