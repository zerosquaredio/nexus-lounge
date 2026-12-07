import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoardFollower, MinReadGapMs, RetryMs } from '../src/follower.ts';
import type { Bbs } from '../src/registry.ts';

const board = { name: 'cool', bbsDid: 'did:plc:cool' } as Bbs;
const make = (clock: { now: number }) =>
    new BoardFollower({ name: 'test', list: () => [board], now: () => clock.now, log: () => {} });
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('readings one at a time, in order', async () => {
    const f = make({ now: 0 });
    const order: string[] = [];
    const slow = f.run(async () => {
        await wait(20);
        order.push('first');
    });
    const fast = f.run(async () => {
        order.push('second');
    });
    await Promise.all([slow, fast]);
    assert.deepEqual(order, ['first', 'second']);
});

test('a board read again once for many changes, not for one it does not want', async () => {
    const f = make({ now: 0 });
    f.settleMs = 5;
    const read: string[][] = [];
    const refresh = async (names: string[]) => void read.push(names);
    f.later('did:plc:cool', refresh);
    f.later('did:plc:cool', refresh);
    f.later('did:plc:nobody', refresh);
    await wait(30);
    assert.deepEqual(read, [['cool']]);
    f.later('did:plc:cool', refresh, () => false);
    await wait(30);
    assert.equal(read.length, 1);
});

test('no sooner than a minute after its last reading', async () => {
    const clock = { now: 1_000_000 };
    const f = make(clock);
    f.settleMs = 5;
    f.reading(board);
    let read = 0;
    f.later('did:plc:cool', async () => void read++);
    await wait(30);
    assert.equal(read, 0, 'waits out the minute');
    assert.ok(MinReadGapMs >= 60_000);
});

test('failures wait an hour, and an hourly allowance of bytes', () => {
    const clock = { now: 0 };
    const f = make(clock);
    f.fail('x');
    assert.equal(f.failedLately('x'), true);
    clock.now += RetryMs;
    assert.equal(f.failedLately('x'), false);
    f.forgetOldFailures();
    assert.equal(f.failed.size, 0);
    f.spend(board, 60, 100);
    assert.throws(() => f.spend(board, 50, 100), /its limit/);
    clock.now += 60 * 60 * 1000;
    f.spend(board, 50, 100);
});
