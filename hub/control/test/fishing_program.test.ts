//  The fishing pond (programs/fishing): the first program of a type its
//  board defines (build_board_types.md §6), run by the hub's own runner,
//  its values checked by its own type's file as the hub takes it.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { specsOf, typeFileOf, type TypeFile } from '../src/board_types.ts';
import { checkValues } from '../src/object_types.ts';
import { runStep, type StepResult } from '../src/program.ts';
import { buildSource } from '../src/source_check.ts';
import { checkProgram } from '../src/wasm_meter.ts';

const Dir = new URL('../../../programs/fishing/', import.meta.url);
const wasm = readFileSync(new URL('fishing.wasm', Dir));
const program = checkProgram(wasm);
const type = typeFileOf(readFileSync(new URL('fishing.type.json', Dir))) as TypeFile;
const Noon = '2026-11-29T12:00:00.000Z';
const Dusk = '2026-11-29T18:00:00.000Z';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

async function step(state: unknown, action: unknown = null, time = Noon) {
    const r = await runStep(
        program,
        { input: {}, state, replies: [], time, ...(action ? { action } : {}) } as never,
        { allowedHosts: [] }
    );
    assert.equal(r.ok, true, JSON.stringify(r));
    return r as Extract<StepResult, { ok: true }>;
}
const cast = (label: string, id = `person:${label}`) => ({ name: 'cast', args: {}, by: { id, label } });
//  as the hub shows them: checked by the type
const shown = (r: Extract<StepResult, { ok: true }>, time: string) =>
    checkValues('fishing', r.values ?? {}, Date.parse(time), specsOf(type));

describe('the fishing pond', () => {
    it('is the module its source builds, and its type is one the hub takes', async () => {
        assert.equal(sha(wasm), 'af329129b8fa66ecf762eb289db6d0f1c41392792746cb4210e84e39aff738f3');
        assert.equal(typeof type, 'object', String(type));
        assert.deepEqual(
            type.fields.map(f => f.name),
            ['caught', 'last', 'lastWeight', 'lastBy', 'lastAt', 'biggest', 'biggestBy', 'biting']
        );
        const answer = await buildSource(
            {
                compiler: 'assemblyscript@0.28.20',
                entry: 'fishing.ts',
                options: [
                    '-O3',
                    '--runtime',
                    'stub',
                    '--use',
                    'abort=',
                    '--maximumMemory',
                    '16',
                    '--exportStart',
                    '_initialize',
                ],
            },
            ['fishing.ts', 'json.ts'].map(name => ({ name, text: readFileSync(new URL(name, Dir), 'utf8') }))
        );
        assert.ok('module' in answer, 'error' in answer ? answer.error : '');
        assert.equal(sha(answer.module), sha(wasm));
    });

    it('starts empty, and says whether they are biting (at dawn and dusk)', async () => {
        assert.deepEqual((await step(null)).values, { caught: 0, biting: false });
        assert.deepEqual((await step(null, null, Dusk)).values, { caught: 0, biting: true });
    });

    it('casts: catches something or nothing, counts fish, keeps the biggest, every value within its type', async () => {
        let state: unknown = null;
        let fish = 0;
        let boots = 0;
        let empty = 0;
        let biggest = 0;
        for (let i = 0; i < 40; i++) {
            const time = `2026-11-29T18:${String(i).padStart(2, '0')}:00.000Z`;
            const r = await step(state, cast(i % 2 ? 'Ana' : 'Bo'), time);
            const v = r.values!;
            //  nothing the program says is dropped by its type
            assert.deepEqual(shown(r, time), v, JSON.stringify(v));
            assert.equal(v.lastBy, i % 2 ? 'Ana' : 'Bo');
            assert.equal(v.lastAt, time);
            if ('nothing' === v.last) {
                empty++;
                assert.equal(v.lastWeight, undefined);
            } else if ('boot' === v.last) {
                boots++;
            } else {
                fish++;
                biggest = Math.max(biggest, v.lastWeight as number);
            }
            assert.equal(v.caught, fish, 'boots are not fish');
            if (fish) {
                assert.equal(v.biggest, biggest);
            }
            state = r.keep;
        }
        //  at dusk, most casts catch something
        assert.ok(fish > 20 && empty < 15, `${fish} fish, ${boots} boots, ${empty} empty`);
        //  and the same cast at the same time catches the same
        const again = await step(null, cast('Ana'), Dusk);
        assert.deepEqual((await step(null, cast('Ana'), Dusk)).values, again.values);
    });

    it('refuses what it does not know', async () => {
        const r = await step(null, { name: 'drain', args: {}, by: { id: 'x', label: 'Cy' } });
        assert.equal(r.refused, "The pond doesn't know how to do that.");
    });
});
