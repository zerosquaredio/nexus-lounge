import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a browser module, plain JavaScript
import { shapeAt, Shapes, visemesOf } from '../voice/mouths.js';
// @ts-expect-error: a browser module, plain JavaScript
import { applyMouth, mouthMeshes } from '../web/mouth_shapes.js';

type Viseme = [number, string | null, number];
type Weights = { aa: number; ih: number; ou: number; ee: number; oh: number };

describe('mouths moving (build_voice.md step 6)', () => {
    it("turns a typed line's sounds into mouth shapes, spread over its speech", () => {
        //  Kokoro's IPA for "hello, Bob"
        const v = visemesOf('həlˈoʊ, bˈɑb', 1.2) as Viseme[];
        assert.deepEqual(v[0], [0, null, 0], 'closed at the start');
        assert.deepEqual(v.at(-1)!.slice(1), [null, 0], 'and at the end');
        assert.ok(v.at(-1)![0] < 1.2);
        //  in order, never backwards
        for (let i = 1; i < v.length; i++) {
            assert.ok(v[i]![0] >= v[i - 1]![0]);
        }
        const shapes = v.map(x => x[1]);
        assert.ok(shapes.includes('oh') && shapes.includes('aa') && shapes.includes('ou'), shapes.join(' '));
        //  b closes the lips between "hello," and "ɑ"
        const a = shapes.lastIndexOf('aa');
        assert.equal(shapes[a - 1], null);
        //  a vowel held longer than a consonant
        const len = (i: number) => (v[i + 1]?.[0] ?? 1.2) - v[i]![0];
        const o = shapes.indexOf('oh');
        const l = shapes.indexOf('ih');
        assert.ok(len(o) > len(l), `${len(o)} > ${len(l)}`);
        assert.deepEqual(visemesOf('', 1), []);
        assert.deepEqual(visemesOf('ab', 0), []);
    });

    it('reads the shape at a moment, moving into the next', () => {
        const v: Viseme[] = [[0, null, 0], [0.1, 'aa', 1], [0.4, 'ee', 0.8], [0.7, null, 0]];
        const at = (t: number) => shapeAt(v, t) as Weights;
        assert.deepEqual(Object.keys(at(0)), Shapes);
        assert.equal(at(0.05).aa, 0);
        assert.equal(at(0.15).aa, 1);
        //  in the last third of aa, towards ee
        const between = at(0.37);
        assert.ok(between.aa > 0 && between.aa < 1 && between.ee > 0, JSON.stringify(between));
        assert.equal(at(0.5).ee, 0.8);
        assert.equal(at(2).ee, 0);
        assert.equal((shapeAt(null, 1) as Weights).aa, 0);
    });

    it("puts the shapes on a VRM's expressions, else a model's VRChat mouth keys, closing them after", () => {
        const set: Record<string, number> = {};
        const vrm = { expressionManager: { setValue: (k: string, w: number) => (set[k] = w) } };
        applyMouth(vrm, [], { aa: 0.7, oh: 2 });
        assert.deepEqual(set, { aa: 0.7, ih: 0, ou: 0, ee: 0, oh: 1 });
        applyMouth(vrm, [], null);
        assert.equal(set.aa, 0);
        //  a model with VRChat's keys on one of its meshes
        const face = { morphTargetDictionary: { 'vrc.v_aa': 2, 'vrc.v_e': 0, blink: 1 }, morphTargetInfluences: [0, 0, 0] };
        const root = { traverse: (fn: (o: object) => void) => [{}, face].forEach(fn) };
        const meshes = mouthMeshes(root);
        assert.deepEqual(meshes, [{ mesh: face, at: { aa: 2, ee: 0 } }]);
        applyMouth(null, meshes, { aa: 0.5, ee: 0.25 });
        assert.deepEqual(face.morphTargetInfluences, [0.25, 0, 0.5], 'blink left alone');
        applyMouth(null, meshes, null);
        assert.deepEqual(face.morphTargetInfluences, [0, 0, 0]);
    });
});
