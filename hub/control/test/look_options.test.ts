//  A look's options (web/look_options.js, H43): read from a file's extras,
//  held to their shape, and drawn as someone chose

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// @ts-expect-error: a viewer script, plain JavaScript
import { applyOptions, choicesFor, readOptions } from '../web/look_options.js';

const Options = [
    { name: 'Build', choices: [{ label: 'Standard' }, { label: 'Slim', shapes: ['Slimmer bodyshape'] }] },
    {
        name: 'Tail',
        choices: [
            { label: 'Feathered', show: ['TailEnd1'] },
            { label: 'Thin', show: ['TailEnd1'], shapes: ['Tail Thinner'] },
            { label: 'Fan', show: ['TailEnd2'] },
        ],
    },
    { name: 'Wings', choices: [{ label: 'Normal' }, { label: 'None', hide: ['C Wings'] }] },
];

//  a model as three.js reads one: named parts, some with shape keys
interface Part {
    name: string;
    visible: boolean;
    morphTargetDictionary?: Record<string, number>;
    morphTargetInfluences?: number[];
}
function model(): { root: { traverse(fn: (o: Part) => void): void }; parts: Record<'Body' | 'TailEnd1' | 'TailEnd2' | 'Wings', Part> } {
    const parts: Record<'Body' | 'TailEnd1' | 'TailEnd2' | 'Wings', Part> = {
        Body: { name: 'Body', visible: true, morphTargetDictionary: { blink: 0, 'Slimmer bodyshape': 1 }, morphTargetInfluences: [0.5, 0] },
        TailEnd1: { name: 'TailEnd1', visible: true, morphTargetDictionary: { 'Tail Thinner': 0 }, morphTargetInfluences: [0] },
        TailEnd2: { name: 'TailEnd2', visible: true },
        //  three.js names a node "C Wings" "C_Wings"
        Wings: { name: 'C_Wings', visible: true },
    };
    return { root: { traverse: fn => Object.values(parts).forEach(fn) }, parts };
}

describe('look options', () => {
    it("reads a file's options, and nothing that isn't as it should be", () => {
        const read = readOptions({ hubLookOptions: Options });
        assert.equal(read.length, 3);
        assert.deepEqual(read[1]!.choices[1], { label: 'Thin', shapes: ['Tail Thinner'], show: ['TailEnd1'], hide: [] });
        assert.deepEqual(readOptions({}), []);
        assert.deepEqual(readOptions(null), []);
        assert.deepEqual(readOptions({ hubLookOptions: 'no' }), []);
        //  an option with one choice, or a choice without a label: none at all
        assert.deepEqual(readOptions({ hubLookOptions: [{ name: 'Build', choices: [{ label: 'Only' }] }] }), []);
        assert.deepEqual(readOptions({ hubLookOptions: [{ name: 'Build', choices: [{ label: 'A' }, { shapes: ['x'] }] }] }), []);
        //  names too long, or with control characters, left out
        const long = readOptions({ hubLookOptions: [{ name: 'B', choices: [{ label: 'A' }, { label: 'B', shapes: ['x'.repeat(81), 'ok', 'a\u0007b'] }] }] });
        assert.deepEqual(long[0]!.choices[1]!.shapes, ['ok']);
        //  at most 16 options
        const many = Array.from({ length: 20 }, (_, i) => ({ name: `O${i}`, choices: [{ label: 'A' }, { label: 'B' }] }));
        assert.equal(readOptions({ hubLookOptions: many }).length, 16);
    });

    it("takes someone's choices where they're the option's, else its default", () => {
        const read = readOptions({ hubLookOptions: Options });
        assert.deepEqual(choicesFor(read, [1, 2, 1]), [1, 2, 1]);
        assert.deepEqual(choicesFor(read, [1, 9, -1]), [1, 0, 0]);
        assert.deepEqual(choicesFor(read, null), [0, 0, 0]);
        assert.deepEqual(choicesFor(read, [1]), [1, 0, 0]);
    });

    it('draws them: shape keys full or none, parts shown or hidden, the rest left', () => {
        const read = readOptions({ hubLookOptions: Options });
        const m = model();
        //  as made: the alternative tail hidden, as a choice shows it
        applyOptions(m.root, read, null);
        assert.equal(m.parts.TailEnd1.visible, true);
        assert.equal(m.parts.TailEnd2.visible, false);
        assert.equal(m.parts.Wings.visible, true);
        assert.deepEqual(m.parts.Body.morphTargetInfluences, [0.5, 0], 'an expression (blink) left as it was');
        applyOptions(m.root, read, [1, 2, 1]);
        assert.deepEqual(m.parts.Body.morphTargetInfluences, [0.5, 1]);
        assert.equal(m.parts.TailEnd1.visible, false);
        assert.equal(m.parts.TailEnd2.visible, true);
        assert.equal(m.parts.Wings.visible, false);
        //  and back
        applyOptions(m.root, read, [0, 1, 0]);
        assert.deepEqual(m.parts.Body.morphTargetInfluences, [0.5, 0]);
        assert.deepEqual(m.parts.TailEnd1.morphTargetInfluences, [1]);
        assert.equal(m.parts.TailEnd1.visible, true);
        assert.equal(m.parts.TailEnd2.visible, false);
        assert.equal(m.parts.Wings.visible, true);
    });
});
