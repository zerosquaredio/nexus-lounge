import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bytesWords, HourMs, NodeStats } from '../src/node_stats.ts';

//  what each node sends a room through the hub, by the hour and in all
describe("a node's totals", () => {
    it('count what the hub sent for each node to each room, the last hour and since it started', () => {
        let now = 1_000_000;
        const s = new NodeStats(() => now);
        s.record('leaf:hubnode', 'zone:workshop', 2_000_000);
        s.record('leaf:hubnode', 'zone:hall', 5);
        now += HourMs / 2;
        s.record('leaf:hubnode', 'zone:workshop', 1_000_000);
        assert.deepEqual(s.of('leaf:hubnode', 'zone:workshop'), { hour: 3_000_000, total: 3_000_000 });
        now += HourMs * 0.75;
        assert.deepEqual(s.of('leaf:hubnode', 'zone:workshop'), { hour: 1_000_000, total: 3_000_000 });
        assert.deepEqual(s.of('leaf:other', 'zone:workshop'), { hour: 0, total: 0 });
        assert.deepEqual([bytesWords(2048), bytesWords(3_000_000)], ['2 KB', '2.9 MB']);
    });
});
