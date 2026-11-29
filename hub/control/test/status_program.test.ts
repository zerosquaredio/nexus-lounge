//  The framework's status program (programs/status), run by the hub's own
//  runner with no network: each update is two steps, the first asking for
//  the page, the next turning the reply's status into the object's
//  `status` values, checked by the hub's own type.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkValues } from '../src/object_types.ts';
import { buildSource } from '../src/source_check.ts';
import { checkProgram } from '../src/wasm_meter.ts';
import { runStep } from '../src/program.ts';
import type { Reply, StepResult } from '../src/program.ts';

const wasm = readFileSync(new URL('../../../programs/status/status.wasm', import.meta.url));
const program = checkProgram(wasm);
const Page = 'https://example.org/';
const Sites = ['example.org'];
const Time = '2026-11-28T12:00:00.000Z';
const Later = '2026-11-28T12:10:00.000Z';

async function step(
    input: unknown,
    state: unknown = null,
    replies: Reply[] = [],
    time = Time,
    sites = Sites
) {
    const r = await runStep(program, { input, state, replies, time }, { allowedHosts: sites });
    assert.equal(r.ok, true, JSON.stringify(r));
    return r as Extract<StepResult, { ok: true }>;
}

//  one whole update: ask, then the reply
async function update(state: unknown, reply: Reply, time = Time) {
    const ask = await step({ url: Page }, state, [], time);
    assert.deepEqual(ask.fetches, [Page]);
    assert.equal(ask.values, null);
    return step({ url: Page }, ask.keep, [reply], time);
}

describe('the status program', () => {
    it('is the module its source builds (programs/status, npm run build)', () => {
        assert.equal(
            createHash('sha256').update(wasm).digest('hex'),
            'cc419e31359c4d2de40cf52e713ea3159728ec3ca773b09e6f120c977bfdbbb8'
        );
        assert.deepEqual([...program.imports].sort(), [
            'fetch',
            'input_len',
            'input_read',
            'keep',
            'log',
            'values',
        ]);
        assert.equal(program.initialize, true);
    });

    it("is built by the hub's own source check into exactly that module", async () => {
        const dir = new URL('../../../programs/status/', import.meta.url);
        const answer = await buildSource(
            {
                compiler: 'assemblyscript@0.28.20',
                entry: 'status.ts',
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
            ['status.ts', 'json.ts'].map(name => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }))
        );
        assert.ok('module' in answer, 'error' in answer ? answer.error : '');
        assert.equal(
            createHash('sha256').update(answer.module).digest('hex'),
            createHash('sha256').update(wasm).digest('hex')
        );
    });

    it('says a page that answers is up, and since when', async () => {
        const r = await update(null, { status: 200, body: '<html>' });
        assert.deepEqual(r.fetches, []);
        assert.deepEqual(r.values, { text: 'Up', state: 'good', since: Time });
        assert.deepEqual(checkValues('status', r.values!, Date.parse(Time)), r.values, 'within the type');
        //  a redirect is an answer too; a page cut for its size still answered
        assert.equal((await update(null, { status: 301, body: '' })).values?.text, 'Up');
        assert.equal((await update(null, { status: 200, body: '', cut: true })).values?.text, 'Up');
    });

    it('says an error or no answer is down', async () => {
        assert.deepEqual((await update(null, { status: 503, body: 'busy' })).values, {
            text: 'Down: HTTP 503',
            state: 'bad',
            since: Time,
        });
        assert.deepEqual((await update(null, { status: 0, body: '' })).values, {
            text: 'No answer',
            state: 'bad',
            since: Time,
        });
    });

    it('moves since only when how it stands changes', async () => {
        const up = await update(null, { status: 200, body: '' });
        const still = await update(up.keep, { status: 204, body: '' }, Later);
        assert.equal(still.values?.since, Time, 'still up: since the first time');
        const down = await update(still.keep, { status: 500, body: '' }, Later);
        assert.deepEqual(down.values, { text: 'Down: HTTP 500', state: 'bad', since: Later });
        //  another page starts afresh
        const ask = await step({ url: 'https://example.org/other' }, down.keep, [], Later);
        assert.deepEqual(ask.keep, { url: 'https://example.org/other', state: '', since: '', pending: true });
    });

    it("says so when it isn't allowed to check the site, and checks no other address", async () => {
        const r = await step({ url: Page }, null, [], Time, []);
        assert.deepEqual(r.fetches, []);
        assert.deepEqual(r.values, { text: 'Not allowed to check this site', state: 'neutral', since: Time });
        assert.ok(r.log.some(l => /refused/.test(l)));
        for (const input of [{}, { url: 'http://example.org/' }, { url: 'https://' + 'a'.repeat(500) }]) {
            const bad = await step(input);
            assert.deepEqual(bad.fetches, [], JSON.stringify(input));
            assert.equal(bad.values, null);
        }
    });
});
