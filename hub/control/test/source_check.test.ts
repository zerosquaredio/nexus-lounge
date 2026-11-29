//  Checking a program's source (src/source_check.ts): the options the hub
//  takes, and real builds of the weather program in the sandboxed worker.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProblem, buildSource, SourceChecks, type Build } from '../src/source_check.ts';
import { objectPageBody } from '../src/object_page.ts';

const Weather = join(import.meta.dirname, '..', '..', '..', 'programs', 'weather');
const weatherTs = readFileSync(join(Weather, 'weather.ts'), 'utf8');
const jsonTs = readFileSync(join(Weather, 'json.ts'), 'utf8');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const Module = sha(readFileSync(join(Weather, 'weather.wasm')));
const Compiler = 'assemblyscript@0.28.20';
const Allowed = [Compiler];
const build: Build = {
    compiler: Compiler,
    entry: 'weather.ts',
    options: ['-O3', '--runtime', 'stub', '--use', 'abort=', '--maximumMemory', '16', '--exportStart', '_initialize'],
};
const files = [
    { name: 'weather.ts', text: weatherTs },
    { name: 'json.ts', text: jsonTs },
];

describe('what the hub will build', () => {
    const names = ['weather.ts', 'json.ts'];
    it("takes the weather program's own build", () => {
        assert.equal(buildProblem(build, names, Allowed), null);
    });

    it('refuses options that read or write files, load code or take a config', () => {
        for (const option of ['--transform', '-o', '--outFile', '--lib', '--path', '--config', '--bindings', '--sourceMap', '--textFile', '--baseDir']) {
            assert.match(
                buildProblem({ ...build, options: [option, 'x'] }, names, Allowed)!,
                /isn't one this hub takes/,
                option
            );
        }
        assert.match(buildProblem({ ...build, options: ['--runtime=stub'] }, names, Allowed)!, /isn't one this hub takes/);
    });

    it('refuses values it does not know, and a missing one', () => {
        assert.match(buildProblem({ ...build, options: ['--runtime', 'full'] }, names, Allowed)!, /needs a value/);
        assert.match(buildProblem({ ...build, options: ['--maximumMemory'] }, names, Allowed)!, /not nothing/);
        assert.match(buildProblem({ ...build, options: ['--use', 'abort=../../x'] }, names, Allowed)!, /needs a value/);
    });

    it('refuses a compiler it lacks or the admin has not allowed, an entry not in the source, a file the compiler does not build', () => {
        assert.match(buildProblem({ ...build, compiler: 'assemblyscript@0.27.0' }, names, Allowed)!, /doesn't have \(it has assemblyscript@0\.28\.20\)/);
        assert.match(buildProblem(build, names, [])!, /doesn't have \(it has none\)/);
        assert.match(buildProblem({ ...build, entry: 'main.ts' }, names, Allowed)!, /isn't one of its source files/);
        assert.match(buildProblem(build, [...names, 'asconfig.json'], Allowed)!, /asconfig\.json isn't one assemblyscript@0\.28\.20 builds/);
    });
});

describe('building in the sandbox', () => {
    it('builds the weather program from its two files into exactly the published module', async () => {
        const answer = await buildSource(build, files);
        assert.ok('module' in answer, 'error' in answer ? answer.error : '');
        assert.equal(sha(answer.module), Module);
    });

    it('gives another module from a source changed by one character', async () => {
        const changed = [{ name: 'weather.ts', text: weatherTs.replace('api.open-meteo.com', 'api.open-meteo.co') }, files[1]!];
        assert.notEqual(weatherTs, changed[0]!.text);
        const answer = await buildSource(build, changed);
        assert.ok('module' in answer);
        assert.notEqual(sha(answer.module), Module);
    });

    it("says what the compiler said of a source that doesn't build, and reads nothing outside it", async () => {
        const answer = await buildSource({ ...build, entry: 'bad.ts' }, [
            { name: 'bad.ts', text: "import { x } from '../../../package';\nexport function f(): i32 { return x; }\n" },
        ]);
        assert.ok('error' in answer);
        assert.match(answer.error, /package/);
    });

    it('stops a build that runs too long', async () => {
        const answer = await buildSource(build, files, { ms: 50, memoryMb: 512 });
        assert.deepEqual(answer, { error: 'the build took longer than 0 seconds' });
    });
});

describe('checks kept', () => {
    let dir: string;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'checks-'));
        mkdirSync(join(dir, 'files'));
        for (const f of files) {
            writeFileSync(join(dir, 'files', sha(f.text)), f.text);
        }
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const program = (sources = files) => ({
        sha256: Module,
        sources: sources.map(f => ({ name: f.name, sha256: sha(f.text) })),
        build,
    });

    it('keeps a check, and holds it only while the module, source and compiler are the same', async () => {
        const checks = new SourceChecks(dir);
        const c = await checks.check(program(), Allowed, undefined, () => new Date('2026-11-28T12:00:00Z'));
        assert.equal(c.result, 'built');
        assert.deepEqual(new SourceChecks(dir).get(program()), c);
        const other = { name: 'json.ts', text: jsonTs + '\n' };
        assert.equal(checks.get(program([files[0]!, other])), null, 'a source file changed');
        assert.equal(checks.get({ ...program(), build: { ...build, compiler: 'assemblyscript@0.29.0' } }), null);
    });

    it("won't try a program that says no build, or one the hub won't run", async () => {
        const checks = new SourceChecks(dir);
        await assert.rejects(checks.check({ ...program(), build: undefined }, Allowed), /doesn't say how it's built/);
        await assert.rejects(checks.check(program(), []), /doesn't have/);
    });

    it("records a source that doesn't match, with what it built", async () => {
        const changed = { name: 'weather.ts', text: weatherTs.replace('api.open-meteo.com', 'api.open-meteo.co') };
        writeFileSync(join(dir, 'files', sha(changed.text)), changed.text);
        const c = await new SourceChecks(dir).check(program([changed, files[1]!]), Allowed);
        assert.equal(c.result, 'differs');
        assert.match(c.built!, /^[0-9a-f]{64}$/);
    });
});

describe("what the object's page says of its source", () => {
    const page = (check: Parameters<typeof objectPageBody>[0]['check']) =>
        objectPageBody({
            object: { bbs: 'coolbbs', did: 'did:plc:cool', rkey: 'berlin', cid: 'c', title: 'Weather', program: Module, input: {}, interval: 600, look: 'badge' },
            entity: { kind: 'weather', values: {}, updatedAt: null, stale: false, record: 'at://x', look: { credit: [] } } as never,
            program: { sha256: Module, did: 'did:plc:framework', cid: 'c', name: 'Weather', licence: { id: 'BSD-2-Clause' }, credit: {}, description: { short: 'Weather' }, fetch: [], values: 'weather', moreValues: [], dataCredit: [], actions: [], sources: [], bytes: 1 },
            sources: [{ name: 'weather.ts', text: 'x' }],
            check,
            status: null,
            from: 'Cool BBS',
            hubSites: [],
        });
    const base = { module: Module, sources: [], compiler: Compiler, at: '2026-11-28T12:00:00.000Z' };
    it('says built from its source, when it is', () => {
        assert.match(page({ ...base, result: 'built' }), /Built from its source:<\/strong> checked on 28 November 2026, with assemblyscript@0\.28\.20/);
    });
    it("says it doesn't match, or couldn't be built, or is its author's word", () => {
        assert.match(page({ ...base, result: 'differs', built: 'a'.repeat(64) }), /doesn't match its source/);
        assert.match(page({ ...base, result: 'failed', reason: 'x' }), /couldn't be built here/);
        assert.match(page(null), /This hub hasn't built it, so the source is its author's word/);
    });
});
