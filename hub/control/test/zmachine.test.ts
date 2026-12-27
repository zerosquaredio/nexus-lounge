//  The machine that plays story files (story/zmachine.js), with Zork's.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error: a game's script, plain JavaScript
import { Machine } from '../story/zmachine.js';

const story = (n: number) => readFileSync(new URL(`../games/zork-${n}/zork${n}.z3`, import.meta.url));
//  the same dice each time
const dice = () => {
    let s = 5;
    return () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x80000000;
};
const play = (m: any, lines: string[]) =>
    lines.map(l => {
        assert.equal(m.run(), 'read');
        m.type(l);
        m.said = '';
        m.run();
        return m.said as string;
    });

test('Zork I is played: its mailbox, its lamp and its troll', () => {
    const m = new Machine(story(1), { random: dice() });
    m.run();
    assert.match(m.said, /West of House\nYou are standing in an open field west of a white house/);
    const [box, , , , , , , , lit, down] = play(m, ['open mailbox', 'n', 'e', 'open window', 'w', 'w', 'take lamp, sword', 'move rug. open trap door', 'turn on lamp', 'down']);
    assert.match(box!, /reveals a leaflet/);
    assert.match(lit!, /The brass lantern is now on/);
    assert.match(down!, /You have moved into a dark place|Cellar/);
    const s = m.status();
    assert.equal(s.place, 'Cellar');
    assert.equal(s.score, 35);
    assert.match(play(m, ['xyzzy'])[0]!, /Hollow Voice|hollow voice/i);
});

test('each of the three begins, understands and scores', () => {
    for (const [n, name] of [[1, 'Great Underground Empire'], [2, 'Wizard of Frobozz'], [3, 'Dungeon Master']] as const) {
        const m = new Machine(story(n), { random: dice() });
        m.run();
        assert.match(m.said, new RegExp(name));
        assert.match(play(m, ['score'])[0]!, /Your (score|potential) (is|would be)/);
        assert.match(play(m, ['take the blorple'])[0]!, /don't know the word "blorple"/);
    }
});

test('kept, by the page or by SAVE, and taken up again in another as if never left', () => {
    let slot: unknown = null;
    const keep = { save: (s: unknown) => !!(slot = JSON.parse(JSON.stringify(s))), restore: () => slot };
    const m = new Machine(story(1), { keep, random: dice() });
    play(m, ['open mailbox', 'take leaflet']);
    assert.match(play(m, ['save'])[0]!, /Ok/);
    play(m, ['n']);
    const page = JSON.stringify(m.state());
    assert.ok(page.length < 2000, `${page.length} characters`);
    const again = new Machine(story(1), { keep });
    assert.ok(again.take(JSON.parse(page)));
    assert.equal(again.run(), 'read');
    assert.equal(again.said, '');
    assert.match(play(again, ['look'])[0]!, /North of House/);
    //  back to where SAVE was
    assert.match(play(again, ['restore'])[0]!, /Ok/);
    assert.match(play(again, ['look'])[0]!, /West of House/);
    assert.match(play(again, ['inventory'])[0]!, /leaflet/);
    //  not another story's
    assert.equal(new Machine(story(2)).take(JSON.parse(page)), false);
});

test('nothing kept, SAVE and RESTORE say so; QUIT ends it', () => {
    const m = new Machine(story(1));
    assert.match(play(m, ['save'])[0]!, /Failed/);
    assert.match(play(m, ['restore'])[0]!, /Failed/);
    play(m, ['quit', 'y']);
    assert.equal(m.over, true);
    assert.throws(() => new Machine(new Uint8Array([5, 0, 0])), /version 3/);
});
