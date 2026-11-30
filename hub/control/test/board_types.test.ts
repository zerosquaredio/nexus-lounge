//  Value types boards define themselves (src/board_types.ts;
//  build_board_types.md): the type's file and record, the hub taking a
//  program of one with its type, who may use them, the copy kept when its
//  author withdraws it, values checked by it, and its plain view on the
//  object's page and the map.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { artOnHub } from '../src/asset_blocks.ts';
import { BoardObjects, programRecordOf, typeRecordOf } from '../src/board_objects.ts';
import { boardTypeOf, specsOf, typeFileOf, type TypeFile } from '../src/board_types.ts';
import { makeConfig } from '../src/config.ts';
import { LiveObjects, type ObjectEntity } from '../src/live_objects.ts';
import { MapScript } from '../src/map_page.ts';
import { objectPageBody } from '../src/object_page.ts';
import { checkObjectValues, ValueTypes } from '../src/object_types.ts';
import type { Bbs } from '../src/registry.ts';

const Prefix = 'nexus.cyberspace.dev';
const Weather = join(import.meta.dirname, '..', '..', '..', 'programs', 'weather');
const wasm = readFileSync(join(Weather, 'weather.wasm'));
const source = readFileSync(join(Weather, 'weather.ts'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const Program = sha(wasm);
const Did = 'did:plc:cool';
const Now = Date.parse('2026-11-29T12:00:00Z');

const Pond = {
    version: 1,
    category: 'game',
    fields: [
        { name: 'caught', label: 'Fish caught', kind: 'number', min: 0, max: 1000000, unit: 'fish' },
        { name: 'last', label: 'Last catch', kind: 'choice', of: ['trout', 'perch', 'pike', 'boot'] },
        { name: 'lastBy', label: 'Caught by', kind: 'text', maxLength: 60 },
        { name: 'biting', label: 'Biting', kind: 'boolean' },
        { name: 'lastAt', label: 'When', kind: 'time', maxAge: 604800 },
    ],
};
const typeFile = (v: unknown = Pond) => Buffer.from(JSON.stringify(v));
const TypeSha = sha(typeFile());
const Address = `at://${Did}/${Prefix}.asset.item/${TypeSha}`;

const blob = (b: Buffer, type: string) => ({
    $type: 'blob',
    ref: { $link: `cid-${sha(b).slice(0, 16)}` },
    mimeType: type,
    size: b.length,
});
const typeRecord = (file = typeFile(), extra: Record<string, unknown> = {}) => ({
    $type: `${Prefix}.asset.item`,
    name: 'Fishing pond',
    kind: 'type',
    description: { short: 'What the pond has given up today' },
    themes: ['Fishing', 'high-score', 'not a tag!'],
    rating: 'general',
    licence: { id: 'CC0-1.0' },
    credit: { author: 'Cool BBS' },
    versions: [
        {
            form: 'type',
            file: { sha256: sha(file), size: file.length, mediaType: 'application/json' },
            blob: blob(file, 'application/json'),
        },
    ],
    ...extra,
});
const programRecord = (values: string = Address) => ({
    $type: `${Prefix}.asset.item`,
    name: 'Fishing pond',
    kind: 'program',
    licence: { id: 'BSD-2-Clause' },
    description: { short: 'Cast a line' },
    manifest: { fetch: [], values },
    versions: [
        {
            form: 'program',
            file: { sha256: Program, size: wasm.length, mediaType: 'application/wasm' },
            blob: blob(wasm, 'application/wasm'),
        },
        {
            form: 'source',
            file: { sha256: sha(source), size: source.length, mediaType: 'text/plain' },
            blob: blob(source, 'text/plain'),
        },
    ],
});
const objectRecord = (title = 'The pond') => ({
    $type: `${Prefix}.object`,
    title,
    program: { sha256: Program, uri: `at://${Did}/${Prefix}.asset.item/${Program}` },
    input: {},
});

describe("a board type's file", () => {
    it('gives its version, category and fields, each as a spec the hub checks by', () => {
        const t = typeFileOf(typeFile()) as TypeFile;
        assert.equal(t.version, 1);
        assert.equal(t.category, 'game');
        assert.deepEqual(specsOf(t), {
            caught: { kind: 'number', min: 0, max: 1000000, unit: 'fish' },
            last: { kind: 'choice', of: ['trout', 'perch', 'pike', 'boot'] },
            lastBy: { kind: 'label', maxLength: 60 },
            biting: { kind: 'boolean' },
            lastAt: { kind: 'time', maxAgeMs: 604800000 },
        });
        assert.equal(t.fields[0]!.label, 'Fish caught');
        const unlabelled = typeFileOf(
            typeFile({ ...Pond, fields: [{ name: 'n', kind: 'boolean' }] })
        ) as TypeFile;
        assert.equal(unlabelled.fields[0]!.label, 'n', 'the name, with no label');
    });

    it('is refused whole when it breaks a rule, saying which', () => {
        const refused = (v: unknown, why: RegExp) => {
            const r = typeFileOf(typeFile(v));
            assert.equal('string', typeof r, JSON.stringify(v).slice(0, 80));
            assert.match(r as string, why);
        };
        const field = (f: Record<string, unknown>) => ({ ...Pond, fields: [f] });
        refused({ ...Pond, version: 0 }, /version/);
        refused({ ...Pond, version: 1.5 }, /version/);
        refused({ ...Pond, category: 'Games!' }, /category/);
        refused({ ...Pond, fields: [] }, /1 to 16/);
        refused(
            { ...Pond, fields: Array.from({ length: 17 }, (_, i) => ({ name: `f${i}`, kind: 'boolean' })) },
            /1 to 16/
        );
        refused(field({ name: 'Caught', kind: 'boolean' }), /name/);
        refused(field({ name: 'x'.repeat(33), kind: 'boolean' }), /name/);
        refused({ ...Pond, fields: [Pond.fields[3], Pond.fields[3]] }, /two fields are named biting/);
        refused(field({ name: 'n', kind: 'number', min: 5, max: 5 }), /min.*below/);
        refused(field({ name: 'n', kind: 'number', min: 0, max: 1e16 }), /10\^15/);
        refused(field({ name: 't', kind: 'text', maxLength: 201 }), /maxLength/);
        refused(field({ name: 'c', kind: 'choice', of: ['a', 'a'] }), /each once/);
        refused(field({ name: 'c', kind: 'choice', of: ['Big Fish'] }), /lowercase/);
        refused(field({ name: 'w', kind: 'time', maxAge: 10 }), /maxAge/);
        refused(field({ name: 'x', kind: 'colour' }), /number, text, choice, boolean or time/);
        assert.match(typeFileOf(Buffer.from('not json')) as string, /not JSON/);
        assert.match(typeFileOf(Buffer.from('[1]')) as string, /not a JSON object/);
        assert.match(typeFileOf(Buffer.alloc(17 * 1024, 32)) as string, /over 16 KB/);
    });

    it('an unknown category is kept as given, and shown as other', () => {
        assert.equal((typeFileOf(typeFile({ ...Pond, category: 'music' })) as TypeFile).category, 'music');
    });
});

describe("a board type's record, and a program of one", () => {
    it('reads the record: its file by hash, its name, tags, rating and where it came from', () => {
        const r = typeRecordOf(
            TypeSha,
            typeRecord(typeFile(), {
                source: { uri: `at://${Did}/${Prefix}.asset.item/${'b'.repeat(64)}`, cid: 'x' },
            })
        )!;
        assert.equal(r.file.sha256, TypeSha);
        assert.equal(r.name, 'Fishing pond');
        assert.deepEqual(r.tags, ['fishing', 'high-score']);
        assert.equal(r.rating, 'general');
        assert.equal(r.basedOn, `at://${Did}/${Prefix}.asset.item/${'b'.repeat(64)}`);
        assert.equal(
            typeRecordOf(TypeSha, typeRecord(typeFile(), { labels: { values: [{ val: 'porn' }] } }))!.rating,
            'adult'
        );
        assert.equal(typeRecordOf('0'.repeat(64), typeRecord()), null, 'keyed by another hash');
        assert.equal(typeRecordOf(TypeSha, typeRecord(typeFile(), { kind: 'art' })), null, 'not a type');
    });

    it('names a board type by its address, or a shared type by its name', () => {
        assert.equal(programRecordOf(Program, programRecord())!.values, Address);
        assert.equal(programRecordOf(Program, programRecord('counter'))!.values, 'counter');
        assert.equal(programRecordOf(Program, programRecord(`at://${Did}/${Prefix}.asset.item/xyz`)), null);
        assert.equal(programRecordOf(Program, programRecord(`https://example.com/${TypeSha}`)), null);
        assert.deepEqual(boardTypeOf(Address), {
            did: Did,
            collection: `${Prefix}.asset.item`,
            sha256: TypeSha,
        });
        assert.equal(boardTypeOf('weather'), null);
    });
});

describe('the hub taking board types', () => {
    let dir: string;
    let records: Map<string, unknown>;
    let blobs: Map<string, Buffer>;
    let logs: string[];
    let blocked: Set<string>;
    let typeCid: string;
    let list: Bbs[];

    const at = {
        async listRecords(did: string) {
            return did === Did ? [{ rkey: 'pond', cid: 'bafy1', value: objectRecord() }] : [];
        },
        async getRecord(did: string, _collection: string, rkey: string) {
            const value = records.get(`${did}/${rkey}`);
            return value ? { cid: rkey === TypeSha ? typeCid : 'bafyprogram', value } : null;
        },
        async getBlob(_did: string, cid: string, maxBytes: number) {
            const body = blobs.get(cid);
            if (!body) throw new Error('HTTP 404');
            if (body.length > maxBytes) throw new Error('too large');
            return body;
        },
    };
    const publish = (file = typeFile(), record: unknown = typeRecord(file)) => {
        records.set(`${Did}/${sha(file)}`, record);
        blobs.set(`cid-${sha(file).slice(0, 16)}`, file);
    };
    const make = (compute: Record<string, unknown> = {}, directory: Record<string, unknown> = {}) =>
        new BoardObjects(
            {
                config: makeConfig({
                    site: { publicUrl: 'https://hub.example', signingKey: 'k' },
                    compute: {
                        enabled: true,
                        owners: 'registered',
                        programs: [Program],
                        boardTypes: { coolbbs: 'free' },
                        ...compute,
                    },
                    directory,
                }),
                list: () => list,
                at: at as never,
                linked: () => true,
                blocked: s => blocked.has(s),
                log: line => logs.push(line),
                now: () => Now,
            },
            dir
        );

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'types-'));
        records = new Map([[`${Did}/${Program}`, programRecord()]]);
        blobs = new Map([
            [`cid-${Program.slice(0, 16)}`, wasm],
            [`cid-${sha(source).slice(0, 16)}`, source],
        ]);
        logs = [];
        blocked = new Set();
        typeCid = 'bafytype1';
        list = [{ name: 'coolbbs', state: 'active', connected: true, bbsDid: Did } as Bbs];
        publish();
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('takes the type with the program, checked by hash, and keeps it over a restart', async () => {
        const o = make();
        await o.refresh();
        assert.deepEqual(
            o.objects().map(x => x.rkey),
            ['pond']
        );
        const t = o.typeOf(Program)!;
        assert.equal(t.name, 'Fishing pond');
        assert.equal(t.did, Did);
        assert.equal(t.fields.length, 5);
        assert.ok(
            logs.some(l => /took the type Fishing pond \(.{12}, version 1, 5 fields\)/.test(l)),
            logs.join('\n')
        );
        assert.equal(make().typeOf(Program)!.sha256, TypeSha, 'after a restart');
        //  and the admin can block it, as any asset
        const listed = artOnHub({ library: '', boardArt: join(dir, 'none'), boardObjects: dir });
        assert.ok(listed.some(a => a.id === TypeSha && a.owner === `${Did}'s type`));
    });

    it('takes no type for a board not allowed them, or not yet approved where it must be', async () => {
        const none = make({ boardTypes: {} });
        await none.refresh();
        assert.deepEqual(none.objects(), []);
        assert.ok(
            logs.some(l => /may not use those here \(hubctl compute board coolbbs --types\)/.test(l)),
            logs.join('\n')
        );
        logs = [];
        const waiting = make({ boardTypes: { coolbbs: 'approve' } });
        await waiting.refresh();
        assert.deepEqual(waiting.objects(), []);
        assert.ok(
            logs.some(l => l.includes(`its type (${TypeSha}) waits for the admin's approval`)),
            logs.join('\n')
        );
        const approved = make({ boardTypes: { coolbbs: 'approve' }, types: [TypeSha] });
        await approved.refresh();
        assert.equal(approved.objects().length, 1);
        //  and once kept, an object of a board that may not use it isn't shown
        assert.equal(make({ boardTypes: {} }).objects().length, 0);
        assert.equal(make({ boardTypes: { coolbbs: 'approve' } }).objects().length, 0);
    });

    it("refuses a type that isn't the file its record names, breaks a rule, or is rated above the hub", async () => {
        //  the file served isn't the one hashed
        blobs.set(`cid-${TypeSha.slice(0, 16)}`, typeFile({ ...Pond, version: 2 }));
        await make().refresh();
        assert.ok(
            logs.some(l => /isn't the file its record names/.test(l)),
            logs.join('\n')
        );
        //  a file breaking a rule
        rmSync(dir, { recursive: true, force: true });
        dir = mkdtempSync(join(tmpdir(), 'types-'));
        const bad = typeFile({ ...Pond, fields: [{ name: 'x', kind: 'colour' }] });
        records.set(`${Did}/${Program}`, programRecord(`at://${Did}/${Prefix}.asset.item/${sha(bad)}`));
        publish(bad);
        logs = [];
        await make().refresh();
        assert.ok(
            logs.some(l => /its type: x: its "kind" is number/.test(l)),
            logs.join('\n')
        );
        //  rated adult, on a general hub
        rmSync(dir, { recursive: true, force: true });
        dir = mkdtempSync(join(tmpdir(), 'types-'));
        records.set(`${Did}/${Program}`, programRecord());
        publish(typeFile(), typeRecord(typeFile(), { rating: 'adult' }));
        logs = [];
        await make().refresh();
        assert.ok(
            logs.some(l => /rated adult, which this hub doesn't show/.test(l)),
            logs.join('\n')
        );
    });

    it('takes a blocked type off the hub, with its objects', async () => {
        const o = make();
        await o.refresh();
        assert.equal(o.objects().length, 1);
        blocked.add(TypeSha);
        assert.deepEqual(o.objects(), []);
    });

    it('keeps a type its author withdraws, its objects working, and says so', async () => {
        let clock = Now;
        const o = new BoardObjects({ ...make().deps, now: () => clock }, dir);
        await o.refresh();
        records.delete(`${Did}/${TypeSha}`);
        clock += 51 * 60 * 1000;
        await o.refresh();
        assert.equal(o.typeOf(Program)!.withdrawn, true);
        assert.equal(o.objects().length, 1, 'still shown');
        assert.ok(
            logs.some(l => /withdrawn by its author; kept/.test(l)),
            logs.join('\n')
        );
        //  and its record back, renamed
        publish(typeFile(), typeRecord(typeFile(), { name: 'Fish pond' }));
        typeCid = 'bafytype2';
        clock += 51 * 60 * 1000;
        await o.refresh();
        assert.equal(o.typeOf(Program)!.withdrawn, undefined);
        assert.equal(o.typeOf(Program)!.name, 'Fish pond');
    });

    it('lets one board use at most perOwner.types board types', async () => {
        const o = make({ perOwner: { types: 0 } });
        await o.refresh();
        assert.ok(o.typeOf(Program), 'taken');
        assert.deepEqual(o.objects(), [], 'but none shown');
    });

    it('checks values by the type, and the live model says how to show them', async () => {
        const o = make();
        await o.refresh();
        const t = o.typeOf(Program)!;
        const checked = checkObjectValues(
            [Address],
            {
                caught: 12,
                last: 'kraken',
                lastBy: 'Ana\u0000 ',
                biting: 'yes',
                lastAt: '2026-11-29T11:00:00Z',
                extra: 1,
            },
            Now,
            name => (name === Address ? specsOf(t) : ValueTypes[name])
        );
        assert.deepEqual(checked.values, { caught: 12, lastBy: 'Ana', lastAt: '2026-11-29T11:00:00.000Z' });
        const live = new LiveObjects(
            {
                config: o.deps.config,
                objects: o,
                fetch: async () => ({ status: 200, body: Buffer.alloc(0) }) as never,
            },
            dir
        );
        const [e] = live.entities();
        assert.equal(e!.kind, Address);
        assert.deepEqual(e!.boardType, {
            name: 'Fishing pond',
            version: 1,
            category: 'game',
            fields: [
                { name: 'caught', label: 'Fish caught', unit: 'fish' },
                { name: 'last', label: 'Last catch' },
                { name: 'lastBy', label: 'Caught by' },
                { name: 'biting', label: 'Biting' },
                { name: 'lastAt', label: 'When' },
            ],
            withdrawn: false,
        });
    });

    it("shows its values by their labels on the object's page, and the type itself", async () => {
        const o = make();
        await o.refresh();
        const object = o.objects()[0]!;
        const live = new LiveObjects(
            {
                config: o.deps.config,
                objects: o,
                fetch: async () => ({ status: 200, body: Buffer.alloc(0) }) as never,
            },
            dir
        );
        const entity: ObjectEntity = {
            ...live.entities()[0]!,
            values: { lastBy: 'Ana', caught: 12, biting: true },
        };
        const page = objectPageBody({
            object,
            entity,
            program: o.programs.get(Program)!,
            sources: null,
            check: null,
            status: null,
            from: 'Cool BBS',
            hubSites: [],
            type: o.typeOf(Program),
        });
        assert.match(
            page,
            /of its board's own type <strong>Fishing pond<\/strong>, version 1 \(category: game\)/
        );
        //  in the type's order, by label, with units
        assert.match(
            page,
            /<tr><th scope="row">Fish caught<\/th><td>12 fish<\/td><\/tr><tr><th scope="row">Caught by<\/th><td>Ana<\/td><\/tr><tr><th scope="row">Biting<\/th><td>yes<\/td>/
        );
        assert.match(page, /<h2>Fishing pond, its type<\/h2>/);
        assert.match(
            page,
            /<td><code>last<\/code><\/td><td>Last catch<\/td><td>one of trout, perch, pike, boot<\/td>/
        );
        assert.match(
            page,
            /<td><code>lastAt<\/code><\/td><td>When<\/td><td>a time, at most 7 days old<\/td>/
        );
        assert.match(page, /Tags<\/th><td>fishing, high-score/);
        assert.ok(page.includes(TypeSha));
        assert.ok(!page.includes('withdrawn'));
    });
});

describe("the map's plain view of a board type", () => {
    const from = MapScript.indexOf('    function clip(');
    const to = MapScript.indexOf("    //  an object's page, only one on this hub");
    const map = runInNewContext(
        `${MapScript.slice(from, to)}; ({ badgeParts: badgeParts, describe: describe })`,
        {
            localStorage: { getItem: () => null },
            Intl,
        }
    ) as { badgeParts: (o: unknown) => Record<string, unknown>; describe: (o: unknown) => string };
    const object = (values: Record<string, unknown>) => ({
        title: 'The pond',
        kind: Address,
        kinds: [Address],
        values,
        more: {},
        look: { credit: [] },
        boardType: {
            name: 'Fishing pond',
            fields: [
                { name: 'caught', label: 'Fish caught', unit: 'fish' },
                { name: 'lastBy', label: 'Caught by' },
                { name: 'biting', label: 'Biting' },
            ],
        },
    });

    it('writes each field set, by its label, in the type order; the badge shows the first', () => {
        assert.equal(
            map.describe(object({ biting: false, caught: 1234, lastBy: 'Ana' })),
            'The pond: Fish caught 1,234 fish, Caught by Ana, Biting no'
        );
        assert.equal(map.badgeParts(object({ caught: 1234 })).text, '1.2K fish');
        assert.equal(map.badgeParts(object({ lastBy: 'Ana' })).text, 'Ana');
        assert.equal(map.badgeParts(object({})).text, '…');
    });
});
