//  Live objects BBSes publish (src/board_objects.ts): their records, and the
//  programs they name, read from a stand-in for the network, with the real
//  weather program and its source as the files published.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { artOnHub, resolveHash } from '../src/asset_blocks.ts';
import { BoardObjects, fetchProgramSource, findProgram, MaxInputBytes, objectRecordOf, programRecordOf } from '../src/board_objects.ts';
import type { Bbs } from '../src/registry.ts';
import { runStep } from '../src/program.ts';
import { draftConfig } from './helpers.ts';

const Prefix = 'nexus.cyberspace.dev';
const Weather = join(import.meta.dirname, '..', '..', '..', 'programs', 'weather');
const wasm = readFileSync(join(Weather, 'weather.wasm'));
const source = readFileSync(join(Weather, 'weather.ts'));
const json = readFileSync(join(Weather, 'json.ts'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const Program = sha(wasm);
const Did = 'did:plc:cool';
const Author = 'did:plc:framework';

const blob = (b: Buffer, type: string) => ({
    $type: 'blob',
    ref: { $link: `cid-${sha(b).slice(0, 16)}` },
    mimeType: type,
    size: b.length,
});

//  a program's record with its source as named files
const sourceVersion = (b: Buffer, name?: string) => ({
    form: 'source',
    ...(undefined === name ? {} : { name }),
    file: { sha256: sha(b), size: b.length, mediaType: 'text/plain' },
    blob: blob(b, 'text/plain'),
});
const withSources = (files: [Buffer, string?][]) => {
    const r = programRecord();
    return { ...r, versions: [r.versions[0], ...files.map(([b, name]) => sourceVersion(b, name))] };
};

function programRecord(module = wasm, src = source, extra: Record<string, unknown> = {}) {
    return {
        $type: `${Prefix}.asset.item`,
        name: 'Weather (Open-Meteo)',
        kind: 'program',
        licence: { id: 'BSD-2-Clause', url: 'https://opensource.org/license/bsd-2-clause' },
        credit: { author: 'Cyberspace Framework' },
        description: { short: 'The current weather for a place' },
        manifest: {
            fetch: ['api.open-meteo.com', 'geocoding-api.open-meteo.com'],
            values: 'weather',
            credit: [
                { text: 'Weather data by Open-Meteo.com', url: 'https://open-meteo.com/' },
                { text: 'Place names from GeoNames', url: 'https://www.geonames.org/' },
            ],
        },
        versions: [
            {
                form: 'program',
                file: { sha256: sha(module), size: module.length, mediaType: 'application/wasm' },
                blob: blob(module, 'application/wasm'),
            },
            {
                form: 'source',
                file: { sha256: sha(src), size: src.length, mediaType: 'text/plain' },
                blob: blob(src, 'text/plain'),
            },
        ],
        ...extra,
    };
}

function objectRecord(extra: Record<string, unknown> = {}, program = Program, did = Author) {
    return {
        $type: `${Prefix}.object`,
        title: 'Weather in Berlin',
        program: { sha256: program, uri: `at://${did}/${Prefix}.asset.item/${program}` },
        input: { name: 'Berlin' },
        interval: 600,
        look: 'badge',
        ...extra,
    };
}

describe('object and program records, as the hub reads them', () => {
    it('reads where an object may run: the places it knows, in order, once each', () => {
        const run = (v: unknown) => objectRecordOf(objectRecord({ run: v }), Prefix, 600)?.run;
        assert.equal(objectRecordOf(objectRecord(), Prefix, 600)!.run, undefined, 'none given: the hub');
        assert.deepEqual(run(['own', 'hub']), ['own', 'hub']);
        assert.deepEqual(run(['hub', 'moon', 'hub']), ['hub']);
        assert.deepEqual(run(['moon']), [], 'nowhere this hub knows');
        assert.equal(objectRecordOf(objectRecord({ run: 'hub' }), Prefix, 600), null);
        assert.equal(objectRecordOf(objectRecord({ run: ['a', 'b', 'c', 'd', 'e'] }), Prefix, 600), null);
    });

    it("reads an object's own model and its credit (a mob's look), and leaves out one that isn't a model", () => {
        const model = { sha256: 'a'.repeat(64), size: 1000, mediaType: 'model/gltf-binary' };
        const credit = { text: 'Botdog by Nikki Morin', url: 'https://poly.pizza/m/1l7swaPrFcx', licence: 'CC-BY-3.0', licenceUrl: 'https://creativecommons.org/licenses/by/3.0/' };
        assert.deepEqual(objectRecordOf(objectRecord({ model, modelCredit: credit }), Prefix, 600)!.own, { model: 'a'.repeat(64), credit });
        assert.deepEqual(objectRecordOf(objectRecord({ model }), Prefix, 600)!.own, { model: 'a'.repeat(64) });
        assert.equal(objectRecordOf(objectRecord(), Prefix, 600)!.own, undefined);
        const odd = objectRecordOf(objectRecord({ model: { ...model, mediaType: 'image/png' }, modelCredit: credit }), Prefix, 600);
        assert.ok(odd, 'the object is taken');
        assert.equal(odd.own, undefined, 'without the model');
        assert.deepEqual(objectRecordOf(objectRecord({ model, modelCredit: { text: 'x', url: 'http://plain' } }), Prefix, 600)!.own, { model: model.sha256, credit: { text: 'x' } }, 'a link not https left out');
        //  its maker's lighter model and its own credit; only with the model
        const modelLow = { sha256: 'b'.repeat(64), size: 100, mediaType: 'model/gltf-binary' };
        const lowCredit = { text: 'Low dog by Ben', licence: 'CC0-1.0' };
        assert.deepEqual(objectRecordOf(objectRecord({ model, modelLow, modelLowCredit: lowCredit }), Prefix, 600)!.own, {
            model: model.sha256,
            low: { model: modelLow.sha256, credit: lowCredit },
        });
        assert.deepEqual(objectRecordOf(objectRecord({ model, modelLow }), Prefix, 600)!.own, { model: model.sha256, low: { model: modelLow.sha256 } });
        assert.equal(objectRecordOf(objectRecord({ modelLow }), Prefix, 600)!.own, undefined, 'without the model');
        assert.deepEqual(objectRecordOf(objectRecord({ model, modelLow: { ...modelLow, size: 0 } }), Prefix, 600)!.own, { model: model.sha256 }, 'not a model: left out');
        //  how tall it's drawn (H46), where the record says and it's sensible
        assert.deepEqual(objectRecordOf(objectRecord({ model, heightCm: 80 }), Prefix, 600)!.own, { model: model.sha256, heightCm: 80 });
        assert.deepEqual(objectRecordOf(objectRecord({ model, heightCm: 5000 }), Prefix, 600)!.own, { model: model.sha256 }, 'too tall: as its file is');
        assert.deepEqual(objectRecordOf(objectRecord({ model, heightCm: 80.5 }), Prefix, 600)!.own, { model: model.sha256 }, 'whole centimetres');
    });

    it('reads an object: its program, input, interval and title', () => {
        const o = objectRecordOf(objectRecord(), Prefix, 600)!;
        assert.deepEqual(o.program, { sha256: Program, did: Author, rkey: Program });
        assert.deepEqual(o.input, { name: 'Berlin' });
        assert.equal(o.interval, 600);
        assert.equal(o.title, 'Weather in Berlin');
    });

    it('reads the look as the Lexicon has it, an object, or as boards wrote it before, and a program with its cid', () => {
        const cid = 'bafyreie5737gdxlw5i64vzichcalba3z2v5n6icifvx5xytvske7mr3hpm';
        const o = objectRecordOf(
            objectRecord({
                look: { kind: 'badge' },
                program: { sha256: Program, uri: `at://${Author}/${Prefix}.asset.item/${Program}`, cid },
            }),
            Prefix,
            600
        )!;
        assert.equal(o.look, 'badge');
        assert.deepEqual(o.program, { sha256: Program, did: Author, rkey: Program });
        assert.equal(objectRecordOf(objectRecord(), Prefix, 600)!.look, 'badge');
    });

    it("keeps intervals within the hub's limits, and text plain and short", () => {
        assert.equal(objectRecordOf(objectRecord({ interval: 5 }), Prefix, 600)!.interval, 600);
        assert.equal(objectRecordOf(objectRecord({ interval: 999999 }), Prefix, 600)!.interval, 86400);
        assert.equal(objectRecordOf(objectRecord({ interval: 'soon' }), Prefix, 900)!.interval, 900);
        const t = objectRecordOf(objectRecord({ title: 'A‮B\u0000' + 'x'.repeat(100) }), Prefix, 600)!.title;
        assert.ok(!/[‮\u0000]/.test(t));
        assert.equal(t.length, 60);
    });

    it('takes no object without a program named by its hash and record, or with a bad input', () => {
        const none = (extra: Record<string, unknown>) =>
            assert.equal(
                objectRecordOf(objectRecord(extra), Prefix, 600),
                null,
                JSON.stringify(extra).slice(0, 80)
            );
        none({ program: { sha256: Program, uri: `at://${Author}/${Prefix}.other/${Program}` } });
        none({ program: { sha256: Program, uri: `at://${Author}/${Prefix}.asset.item/${'0'.repeat(64)}` } });
        none({ program: { sha256: 'ZZ', uri: `at://${Author}/${Prefix}.asset.item/ZZ` } });
        none({ program: { sha256: Program, uri: `https://example.com/${Program}` } });
        none({ input: [1, 2] });
        none({ input: 'Berlin' });
        none({ input: { name: 'x'.repeat(MaxInputBytes) } });
        assert.equal(objectRecordOf(null, Prefix, 600), null);
    });

    it('reads a source of several files, each by its name, in order', () => {
        const p = programRecordOf(Program, withSources([[source, 'weather.ts'], [json, 'json.ts']]))!;
        assert.deepEqual(
            p.sources.map(f => [f.name, f.sha256]),
            [
                ['weather.ts', sha(source)],
                ['json.ts', sha(json)],
            ]
        );
    });

    it('refuses a source whose files are unnamed, misnamed, named twice, too many or too large', () => {
        const none = (files: [Buffer, string?][], why: string) =>
            assert.equal(programRecordOf(Program, withSources(files)), null, why);
        none([[source, 'weather.ts'], [json]], 'one of several unnamed');
        none([[source, 'a.ts'], [json, 'a.ts']], 'a name twice');
        none([[source, '../weather.ts']], 'a path, not a file name');
        none([[source, 'dir/weather.ts']], 'a directory');
        none([[source, '.hidden']], 'starting with a dot');
        none(
            Array.from({ length: 8 }, (_, i) => [Buffer.from(`// ${i}`), `f${i}.ts`] as [Buffer, string]),
            'more than seven files'
        );
        const half = Buffer.alloc(129 * 1024, 'a');
        none([[half, 'a.ts'], [Buffer.concat([half, Buffer.from('b')]), 'b.ts']], 'over 256 KB together');
    });

    it("reads how a program is built, when its manifest says, and leaves out a build that isn't one", () => {
        const build = { compiler: 'assemblyscript@0.28.20', entry: 'weather.ts', options: ['-O3'] };
        const withBuild = (b: unknown) => {
            const r = withSources([[source, 'weather.ts'], [json, 'json.ts']]);
            return { ...r, manifest: { ...r.manifest, build: b } };
        };
        assert.deepEqual(programRecordOf(Program, withBuild(build))!.build, build);
        assert.equal(programRecordOf(Program, withBuild({ ...build, entry: 'main.ts' }))!.build, undefined);
        assert.equal(programRecordOf(Program, withBuild('asc weather.ts'))!.build, undefined);
        assert.equal(programRecordOf(Program, programRecord())!.build, undefined, 'none said');
    });

    it('reads a program: its module, source and manifest', () => {
        const p = programRecordOf(Program, programRecord())!;
        assert.equal(p.module.sha256, Program);
        assert.deepEqual(
            p.sources.map(f => [f.name, f.sha256]),
            [['source', sha(source)]],
            'one unnamed file, as published before files were named'
        );
        assert.deepEqual(p.fetch, ['api.open-meteo.com', 'geocoding-api.open-meteo.com']);
        assert.equal(p.values, 'weather');
        assert.deepEqual(p.dataCredit[0], { text: 'Weather data by Open-Meteo.com', url: 'https://open-meteo.com/' });
        //  a credit with no link, or a link that isn't https, is refused
        const r = programRecord();
        assert.equal(programRecordOf(Program, { ...r, manifest: { ...r.manifest, credit: [{ text: 'X' }] } }), null);
        assert.equal(programRecordOf(Program, { ...r, manifest: { ...r.manifest, credit: [{ text: 'X', url: 'javascript:x' }] } }), null);
    });

    it("takes no program without its source, keyed by another hash, or with a manifest it can't hold to", () => {
        const r = programRecord();
        assert.equal(programRecordOf('0'.repeat(64), r), null);
        assert.equal(programRecordOf(Program, { ...r, versions: [r.versions[0]] }), null, 'no source');
        const typed = structuredClone(r);
        typed.versions[0]!.file.mediaType = 'application/octet-stream';
        assert.equal(programRecordOf(Program, typed), null);
        for (const manifest of [
            { fetch: ['api.open-meteo.com/path'], values: 'weather' },
            { fetch: ['http://api.open-meteo.com'], values: 'weather' },
            { fetch: Array(9).fill('a.example.com'), values: 'weather' },
            { fetch: [], values: 'stocks' },
        ]) {
            assert.equal(programRecordOf(Program, { ...r, manifest }), null, JSON.stringify(manifest));
        }
    });
});

describe('the objects BBSes publish', () => {
    let dir: string;
    let objects: { rkey: string; cid: string; value: unknown }[];
    let programs: Map<string, unknown>;
    let blobs: Map<string, Buffer>;
    let fetched: string[];
    let logs: string[];
    let blocked: Set<string>;
    let refused: Set<string>;
    let linked: boolean;
    let list: Bbs[];
    let programCid: string;
    let clock: number;

    const at = {
        async listRecords(_did: string, _collection: string, max: number) {
            return objects.slice(0, max);
        },
        async getRecord(did: string, _collection: string, rkey: string) {
            const value = programs.get(`${did}/${rkey}`);
            return value ? { cid: programCid, value } : null;
        },
        async getBlob(_did: string, cid: string, maxBytes: number) {
            fetched.push(cid);
            const body = blobs.get(cid);
            if (!body) throw new Error('HTTP 404');
            if (body.length > maxBytes) throw new Error('too large');
            return body;
        },
    };
    const board = (name = 'coolbbs', did = Did) =>
        ({ name, state: 'active', connected: true, bbsDid: did }) as Bbs;
    const publishProgram = (module = wasm, src = source, did = Author) => {
        programs.set(`${did}/${sha(module)}`, programRecord(module, src));
        blobs.set(`cid-${sha(module).slice(0, 16)}`, module);
        blobs.set(`cid-${sha(src).slice(0, 16)}`, src);
    };
    const make = (compute: Record<string, unknown> = {}) =>
        new BoardObjects(
            {
                config: draftConfig({
                    site: { publicUrl: 'https://hub.example', signingKey: 'k' },
                    compute: {
                        enabled: true,
                        owners: ['coolbbs', 'other'],
                        programs: [Program],
                        fetch: ['api.open-meteo.com'],
                        ...compute,
                    },
                }),
                list: () => list,
                at: at as never,
                linked: () => linked,
                blocked: s => blocked.has(s),
                refused: d => refused.has(d),
                log: line => logs.push(line),
                now: () => clock,
            },
            dir
        );

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'objects-'));
        objects = [{ rkey: 'berlin', cid: 'bafy1', value: objectRecord() }];
        programs = new Map();
        blobs = new Map();
        fetched = [];
        logs = [];
        blocked = new Set();
        refused = new Set();
        linked = true;
        list = [board()];
        programCid = 'bafyprogram';
        clock = Date.parse('2026-11-29T12:00:00Z');
        publishProgram();
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("takes an object and its vetted program, from the program's own account, ready to run", async () => {
        const o = make();
        await o.refresh();
        assert.deepEqual(
            o.objects().map(x => [x.bbs, x.rkey, x.title, x.program]),
            [['coolbbs', 'berlin', 'Weather in Berlin', Program]]
        );
        assert.equal(o.programs.get(Program)!.did, Author);
        assert.deepEqual(o.sourcesOf(Program), [{ name: 'source', text: source.toString('utf8') }]);
        assert.ok(existsSync(join(dir, 'files', Program)));
        //  and the program it keeps runs
        const checked = o.checkedProgram(Program)!;
        const r = await runStep(
            checked,
            { input: { name: 'Berlin' }, state: null, replies: [], time: 'x' },
            { allowedHosts: ['geocoding-api.open-meteo.com'] }
        );
        assert.equal(r.ok && r.fetches.length, 1);
        //  read again with nothing changed: nothing fetched again
        const before = fetched.length;
        await o.refresh();
        assert.equal(fetched.length, before);
        //  and what it kept is there after a restart
        const again = make();
        assert.equal(again.objects().length, 1);
        assert.ok(again.checkedProgram(Program));
    });

    it("takes the hub's own mobs from hub.json, kept by the hub, and lets go of one taken out", async () => {
        const mascot = {
            name: 'mascot',
            title: 'The hub cat',
            program: { sha256: Program, did: Author },
            input: { name: 'Berlin' },
            mob: { home: 'entry', short: 'A cat naps on the windowsill.' },
        };
        let mobs = [mascot];
        const config = () =>
            draftConfig({
                domain: 'hub.example',
                site: { publicUrl: 'https://hub.example', signingKey: 'k' },
                compute: { enabled: true, owners: ['coolbbs'], programs: [Program], fetch: ['api.open-meteo.com'] },
                space: { enabled: true, mobs },
            });
        const hubOnly = (c = config()) =>
            new BoardObjects({ config: c, list: () => [], at: at as never, linked: () => false, now: () => clock }, dir);
        const o = hubOnly();
        await o.refresh();
        assert.deepEqual(
            o.objects().map(x => [x.bbs, x.did, x.rkey, x.title, x.mob?.home]),
            [['hub', 'did:web:hub.example', 'mascot', 'The hub cat', 'entry']]
        );
        assert.equal(o.objects()[0]!.own, undefined, 'no model named: the slot look');
        //  its model from the hub's library: kept as its own
        mobs = [{ ...mascot, model: { library: 'robot dog', variant: 2 } } as typeof mascot];
        const named = hubOnly();
        await named.refresh();
        assert.deepEqual(named.objects()[0]!.own, { library: 'robot dog', variant: 2 });
        assert.throws(() => draftConfig({ space: { enabled: true, mobs: [{ ...mascot, model: { library: '' } }] } }), /space.mobs/);
        assert.throws(() => draftConfig({ space: { enabled: true, mobs: [{ ...mascot, model: { library: 'x', variant: 0 } }] } }), /space.mobs/);
        //  taken out of hub.json: let go
        mobs = [];
        const without = hubOnly();
        await without.refresh();
        assert.deepEqual(without.objects(), []);
        //  one hub.json gives that the hub can't take: left out, and said
        assert.throws(() => draftConfig({ space: { enabled: true, mobs: [{ name: 'x' }] } }), /space.mobs/);
    });

    it('lists programs among what the admin can block, by a short hash too', async () => {
        await make().refresh();
        const art = artOnHub({ library: '', boardArt: join(dir, 'none'), boardObjects: dir });
        assert.deepEqual(
            art.map(a => [a.owner, a.name, a.files]),
            [[`${Author}'s program`, 'Weather (Open-Meteo)', [Program, sha(source)]]]
        );
        assert.equal(resolveHash(Program.slice(0, 12), art), Program);
    });

    it("fetches no program the admin hasn't vetted, and says so", async () => {
        const o = make({ programs: [] });
        await o.refresh();
        assert.deepEqual(o.objects(), []);
        assert.deepEqual(fetched, []);
        assert.ok(logs.some(l => /hasn't vetted/.test(l)));
    });

    it('keeps an object whose program it may not run, shown static with why, and runs it once approved', async () => {
        const o = make({ programs: [] });
        await o.refresh();
        assert.deepEqual(o.objects(), []);
        const [rest, ...more] = o.resting();
        assert.equal(more.length, 0);
        assert.equal(rest!.object.rkey, 'berlin');
        assert.deepEqual(rest!.running, { runs: 'static', note: "its program isn't approved here" });
        //  approved: taken and run
        const approved = make();
        await approved.refresh();
        assert.equal(approved.objects().length, 1);
        assert.deepEqual(approved.resting(), []);
        assert.deepEqual(approved.running(approved.objects()[0]!), { runs: 'hub' });
    });

    it("runs an object that asks for its board's own compute nowhere yet, and one that falls back on the hub here", async () => {
        objects = [
            { rkey: 'own', cid: 'b1', value: objectRecord({ run: ['own'] }) },
            { rkey: 'either', cid: 'b2', value: objectRecord({ run: ['own', 'hub'] }) },
            { rkey: 'nowhere', cid: 'b3', value: objectRecord({ run: ['moon'] }) },
        ];
        const o = make();
        await o.refresh();
        assert.deepEqual(o.objects().map(x => x.rkey), ['either']);
        assert.deepEqual(
            o.resting().map(x => [x.object.rkey, x.running]),
            [
                ['own', { runs: 'waiting', note: "waiting for its board's compute" }],
                ['nowhere', { runs: 'static', note: 'it runs nowhere this hub knows of' }],
            ]
        );
        //  a program asked for by no object that runs here isn't fetched
        fetched.length = 0;
        rmSync(dir, { recursive: true, force: true });
        dir = mkdtempSync(join(tmpdir(), 'objects-'));
        const own = make();
        objects = [objects[0]!];
        await own.refresh();
        assert.deepEqual(fetched, []);
        assert.equal(own.programs.size, 0);
    });

    it("stops running a program blocked by its hash, or its source's, or its publisher refused", async () => {
        const o = make();
        await o.refresh();
        blocked.add(Program);
        assert.deepEqual(o.objects(), []);
        assert.equal(o.checkedProgram(Program), null);
        blocked.clear();
        blocked.add(sha(source));
        assert.deepEqual(o.objects(), []);
        blocked.clear();
        refused.add(Author);
        assert.deepEqual(o.objects(), []);
        refused.clear();
        assert.equal(o.objects().length, 1);
    });

    it('takes nothing from a refused BBS or with compute off, and shows one not in compute.owners static, its program not fetched', async () => {
        refused.add(Did);
        const o = make();
        await o.refresh();
        assert.deepEqual(o.objects(), []);
        assert.deepEqual(o.resting(), []);
        refused.clear();
        const notOwner = make({ owners: ['other'] });
        await notOwner.refresh();
        assert.deepEqual(notOwner.objects(), []);
        assert.deepEqual(
            notOwner.resting().map(x => [x.object.rkey, x.running]),
            [['berlin', { runs: 'static', note: "its board doesn't run objects on this hub" }]]
        );
        assert.deepEqual(fetched, []);
        assert.equal(notOwner.programs.size, 0);
        assert.ok(!logs.some(l => /hasn't vetted/.test(l)), 'not noted for the admin either');
        const off = make({ enabled: false });
        await off.refresh();
        assert.deepEqual(off.objects(), []);
        const everyone = make({ owners: 'registered' });
        await everyone.refresh();
        assert.equal(everyone.objects().length, 1);
    });

    it("hides a BBS's objects while it isn't linked, and keeps them", async () => {
        const o = make();
        await o.refresh();
        linked = false;
        assert.deepEqual(o.objects(), []);
        await o.refresh();
        linked = true;
        assert.equal(o.objects().length, 1);
    });

    it('lets go of a withdrawn object, and of its program and files when nothing uses them', async () => {
        const o = make();
        await o.refresh();
        objects = [];
        await o.refresh();
        assert.deepEqual(o.objects(), []);
        assert.equal(o.programs.size, 0);
        assert.ok(!existsSync(join(dir, 'files', Program)));
        assert.ok(!existsSync(join(dir, 'files', sha(source))));
    });

    it("reads a kept program's record again, taking it again when its publisher changed it", async () => {
        const o = make();
        await o.refresh();
        const newer = Buffer.from('//  the weather, newer\n');
        const record = programRecord(wasm, source) as { versions: unknown[] };
        record.versions.push({
            form: 'source',
            name: 'json.ts',
            file: { sha256: sha(newer), size: newer.length, mediaType: 'text/plain' },
            blob: blob(newer, 'text/plain'),
        });
        (record.versions[1] as Record<string, unknown>).name = 'weather.ts';
        programs.set(`${Author}/${Program}`, record);
        blobs.set(`cid-${sha(newer).slice(0, 16)}`, newer);
        programCid = 'bafyprogram2';
        //  within the hour, not read again
        clock += 10 * 60 * 1000;
        await o.refresh();
        assert.equal(o.programs.get(Program)!.sources.length, 1);
        //  at the next hourly read, taken again: the new file kept and shown
        clock += 50 * 60 * 1000;
        await o.refresh();
        assert.deepEqual(
            o.programs.get(Program)!.sources.map(s => s.name),
            ['weather.ts', 'json.ts']
        );
        assert.equal(o.programs.get(Program)!.cid, 'bafyprogram2');
        assert.ok(existsSync(join(dir, 'files', sha(newer))));
        assert.ok(o.checkedProgram(Program), 'and it still runs');
        //  read again unchanged: nothing fetched
        const before = fetched.length;
        clock += 60 * 60 * 1000;
        await o.refresh();
        assert.equal(fetched.length, before);
        //  its publisher's records changing: read again at once
        programCid = 'bafyprogram3';
        o.changed(Author);
        await o.refresh();
        assert.equal(o.programs.get(Program)!.cid, 'bafyprogram3');
    });

    it('reads a changed record again: its new input', async () => {
        const o = make();
        await o.refresh();
        objects = [{ rkey: 'berlin', cid: 'bafy2', value: objectRecord({ input: { name: 'Paris' } }) }];
        await o.refresh();
        assert.deepEqual(o.objects()[0]!.input, { name: 'Paris' });
    });

    it('holds each BBS to its count of objects, and the hub to its total', async () => {
        objects = ['a', 'b', 'c', 'd', 'e'].map(k => ({ rkey: k, cid: 'bafy', value: objectRecord() }));
        const o = make();
        await o.refresh();
        assert.equal(o.objects().length, 3);
        assert.ok(logs.some(l => /more than 3 objects/.test(l)));
        list = [board(), board('other', 'did:plc:other')];
        const capped = make({ maxObjects: 4 });
        await capped.refresh();
        assert.equal(capped.objects().length, 4);
    });

    it("refuses a program that isn't the file its record names, or isn't a program it can run", async () => {
        //  the record names one module; the blob is another
        const other = Buffer.from(wasm);
        other[other.length - 1] = other.at(-1)! ^ 1;
        blobs.set(`cid-${Program.slice(0, 16)}`, other);
        const o = make();
        await o.refresh();
        assert.deepEqual(o.objects(), []);
        assert.ok(logs.some(l => /isn't the module its record names/.test(l)));

        //  a vetted hash whose module the checker refuses
        const junk = Buffer.from('not a WebAssembly module at all');
        publishProgram(junk);
        objects = [{ rkey: 'junk', cid: 'bafy', value: objectRecord({}, sha(junk)) }];
        const j = make({ programs: [sha(junk)] });
        await j.refresh();
        assert.deepEqual(j.objects(), []);
        assert.ok(logs.some(l => /can't be run/.test(l)));

        //  a source that isn't text
        const binary = Buffer.from([0xff, 0xfe, 0x00, 0x80]);
        publishProgram(wasm, binary);
        objects = [{ rkey: 'berlin', cid: 'bafy1', value: objectRecord() }];
        const b = make();
        b.failed.clear();
        await b.refresh();
        assert.deepEqual(b.objects(), []);
        assert.ok(logs.some(l => /not UTF-8/.test(l)));
    });

    describe('a source of several files', () => {
        it('fetches and keeps each, shows them by name, and stops the program when any is blocked', async () => {
            programs.set(`${Author}/${Program}`, withSources([[source, 'weather.ts'], [json, 'json.ts']]));
            blobs.set(`cid-${sha(json).slice(0, 16)}`, json);
            const o = make();
            await o.refresh();
            assert.deepEqual(
                o.sourcesOf(Program)!.map(f => f.name),
                ['weather.ts', 'json.ts']
            );
            assert.equal(o.sourcesOf(Program)![1]!.text, json.toString('utf8'));
            assert.ok(existsSync(join(dir, 'files', sha(json))));
            blocked.add(sha(json));
            assert.equal(o.runnable(Program), false, 'its second file blocked');
        });

        it("finds a program a BBS's object names, and fetches its source to check, keeping nothing", async () => {
            programs.set(`${Author}/${Program}`, withSources([[source, 'weather.ts'], [json, 'json.ts']]));
            blobs.set(`cid-${sha(json).slice(0, 16)}`, json);
            const found = await findProgram(at as never, Prefix, Did, Program.slice(0, 12));
            assert.deepEqual(found, { did: Author, sha256: Program });
            assert.equal(await findProgram(at as never, Prefix, Did, 'ffffffffffff'), null);
            const { files } = await fetchProgramSource(at as never, Prefix, Author, Program);
            assert.deepEqual(files.map(f => f.name), ['weather.ts', 'json.ts']);
            assert.equal(files[1]!.text, json.toString('utf8'));
            assert.ok(!fetched.includes(`cid-${Program.slice(0, 16)}`), 'not the module');
            assert.ok(!existsSync(join(dir, 'programs.json')), 'nothing kept');
            blobs.set(`cid-${sha(json).slice(0, 16)}`, Buffer.from('not it'));
            await assert.rejects(fetchProgramSource(at as never, Prefix, Author, Program), /json\.ts isn't the file its record names/);
            //  the files kept from the board first, before any blob
            const kept = new Map([
                [sha(source), source],
                [sha(json), json],
            ]);
            const store = { read: (hash: string) => kept.get(hash) ?? null };
            fetched.length = 0;
            const fromStore = await fetchProgramSource(at as never, Prefix, Author, Program, store as never);
            assert.equal(fromStore.files[1]!.text, json.toString('utf8'));
            assert.deepEqual(fetched, [], 'no blob asked for');
        });

        it('reads programs kept before files were named', () => {
            writeFileSync(
                join(dir, 'programs.json'),
                JSON.stringify([
                    {
                        sha256: Program,
                        did: Author,
                        cid: 'bafyprogram',
                        name: 'Weather',
                        licence: { id: 'BSD-2-Clause' },
                        credit: {},
                        description: { short: 'Weather' },
                        fetch: [],
                        values: 'weather',
                        dataCredit: [],
                        source: sha(source),
                        bytes: 1,
                    },
                ])
            );
            const o = make();
            assert.deepEqual(o.programs.get(Program)!.sources, [{ name: 'source', sha256: sha(source) }]);
        });
    });
});
