import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { namedLines, signLines } from '../src/story_lines.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const page = (...shown: string[][]) => ({ 'story-now': JSON.stringify({ state: { pc: 1 }, shown }), 'story-kept': '{}' });
const lines = (kept: Record<string, string>) => JSON.parse(kept['story-now']!).shown as string[][];

describe("the room's own story", () => {
    const first = signLines({}, page(['', 'West of House'], ['typed', '>north'], ['', 'North of House']), Ana);

    it('says who typed each line, by the hub and not the page', () => {
        assert.deepEqual(lines(first), [['', 'West of House'], ['typed', '>north', Ana], ['', 'North of House']]);
        //  Ben goes on, his page saying that Ana typed what he did
        const next = signLines(first, page(['', 'West of House'], ['typed', '>north', Ben], ['', 'North of House'], ['typed', '>dig', Ana], ['', 'No.']), Ben);
        assert.deepEqual(lines(next).filter(l => 'typed' === l[0]), [['typed', '>north', Ana], ['typed', '>dig', Ben]]);
        assert.equal(JSON.parse(next['story-now']!).state.pc, 1);
        assert.equal(next['story-kept'], '{}');
    });

    it('keeps them as the oldest lines go, and begins again with a new story', () => {
        const cut = signLines(first, page(['typed', '>north'], ['', 'North of House'], ['typed', '>north'], ['', 'A path']), Ben);
        assert.deepEqual(lines(cut).filter(l => 'typed' === l[0]).map(l => l[2]), [Ana, Ben]);
        const anew = signLines(first, page(['', 'West of House'], ['typed', '>north'], ['', 'North of House!']), Ben);
        assert.deepEqual(lines(anew)[1], ['typed', '>north', Ben]);
    });

    it('gives a player the names there are, and lets a save it does not know be', () => {
        assert.deepEqual(lines(namedLines(first, did => (did === Ana ? '@ana.test' : null)))[1], ['typed', '>north', '@ana.test']);
        assert.deepEqual(lines(namedLines(first, () => null))[1], ['typed', '>north']);
        const odds: Record<string, string>[] = [{}, { a: 'b' }, { 'story-now': 'nonsense' }, { 'story-now': 'null' }, { 'story-now': '{"shown":[1]}' }];
        for (const odd of odds) {
            assert.deepEqual(signLines(first, odd, Ben), odd);
            assert.deepEqual(namedLines(odd, () => 'x'), odd);
        }
    });
});
