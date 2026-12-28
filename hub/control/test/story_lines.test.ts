import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastLines, type Line, linesOf, namedLines, signLines, WallLines, WallText } from '../src/story_lines.ts';
// @ts-expect-error: a viewer script, plain JavaScript
import { wrapLines } from '../web/space_screens.js';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const page = (...lines: Line[]) => lines;

describe("the room's own story", () => {
    const first = signLines([], page(['', 'West of House'], ['typed', '>north'], ['', 'North of House']), Ana);

    it('says who typed each line, by the hub and not the page', () => {
        assert.deepEqual(first, [['', 'West of House'], ['typed', '>north', Ana], ['', 'North of House']]);
        //  Ben goes on, his page saying that Ana typed what he did
        const next = signLines(first, page(['', 'West of House'], ['typed', '>north', Ben], ['', 'North of House'], ['typed', '>dig', Ana], ['', 'No.']), Ben);
        assert.deepEqual(next.filter(l => 'typed' === l[0]), [['typed', '>north', Ana], ['typed', '>dig', Ben]]);
    });

    it('keeps them as the oldest lines go, and begins again with a new story', () => {
        const cut = signLines(first, page(['typed', '>north'], ['', 'North of House'], ['typed', '>north'], ['', 'A path']), Ben);
        assert.deepEqual(cut.filter(l => 'typed' === l[0]).map(l => l[2]), [Ana, Ben]);
        const anew = signLines(first, page(['', 'West of House'], ['typed', '>north'], ['', 'North of House!']), Ben);
        assert.deepEqual(anew[1], ['typed', '>north', Ben]);
    });

    it('gives people the names there are', () => {
        assert.deepEqual(namedLines(first, did => (did === Ana ? '@ana.test' : null))[1], ['typed', '>north', '@ana.test']);
        assert.deepEqual(namedLines(first, () => null)[1], ['typed', '>north']);
    });

    it('takes only lines, and never who a page says typed one', () => {
        assert.deepEqual(linesOf(JSON.stringify([['typed', '>dig', Ana]])), [['typed', '>dig']]);
        for (const bad of ['', 'null', '{}', '[1]', '[["a"]]', '[["a",1]]', JSON.stringify([['x'.repeat(17), 'a']]), JSON.stringify(Array(61).fill(['', 'a']))]) {
            assert.equal(linesOf(bad), null, bad.slice(0, 20));
        }
    });

    it('gives a wall the last of them, as much as it holds', () => {
        const many: Line[] = Array.from({ length: 40 }, (_, i) => ['', `line ${i}\n`]);
        const last = lastLines(many);
        assert.equal(last.length, WallLines);
        assert.deepEqual(last.at(-1), ['', 'line 39']);
        const long = lastLines([['typed', '>look', Ana], ['', `${'x'.repeat(2 * WallText)}end`]]);
        assert.equal(long.length, 1);
        assert.equal(long[0]![1].length, WallText);
        assert.ok(long[0]![1].endsWith('end'));
    });

    it('is wrapped to the wall, a typed line set apart with who typed it', () => {
        const rows = wrapLines([['', '\nWest of House\nYou are standing in an open field.\n\n'], ['typed', '>open mailbox', '@ana.test'], ['', 'abcdefghijklmnopqrstuvwxyz']], 20);
        assert.deepEqual(rows.map((r: { text: string }) => r.text), ['West of House', 'You are standing in', 'an open field.', '', '>open mailbox', 'abcdefghijklmnopqrst', 'uvwxyz']);
        assert.equal(rows[4].by, '@ana.test');
    });
});
