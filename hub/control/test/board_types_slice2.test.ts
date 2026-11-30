//  Board types, slice 2 (build_board_types.md §8): a type that also shows
//  as a shared type, a new version compared with the one it follows (and
//  found, when one is published), and board types as a program's other
//  types; run with the real fishing pond program.

import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { BoardObjects, programRecordOf } from '../src/board_objects.ts';
import { compareTypes, shownAs, typeFileOf, type TypeFile } from '../src/board_types.ts';
import { makeConfig } from '../src/config.ts';
import { LiveObjects } from '../src/live_objects.ts';
import { MapScript } from '../src/map_page.ts';
import { objectPageBody } from '../src/object_page.ts';
import type { Bbs } from '../src/registry.ts';

const Prefix = 'nexus.cyberspace.dev';
const Item = `${Prefix}.asset.item`;
const Fishing = join(import.meta.dirname, '..', '..', '..', 'programs', 'fishing');
const wasm = readFileSync(join(Fishing, 'fishing.wasm'));
const source = readFileSync(join(Fishing, 'fishing.ts'));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const Program = sha(wasm);
const Did = 'did:plc:cool';
const Now = Date.parse('2026-11-30T12:00:00Z');

const Pond = JSON.parse(readFileSync(join(Fishing, 'fishing.type.json'), 'utf8'));
const AsCounter = {
    type: 'counter',
    fields: { value: 'caught', unit: { is: 'fish' }, label: { is: 'Fish caught' } },
};
const file = (v: unknown) => Buffer.from(JSON.stringify(v));
const parsed = (v: unknown) => typeFileOf(file(v));
const addressOf = (b: Buffer) => `at://${Did}/${Item}/${sha(b)}`;

describe('a type that also shows as a shared type', () => {
    it('names which of its fields fill which of the shared type, or fixes them', () => {
        const t = parsed({ ...Pond, showsAs: AsCounter }) as TypeFile;
        assert.deepEqual(t.showsAs, {
            type: 'counter',
            fields: { value: { from: 'caught' }, unit: { is: 'fish' }, label: { is: 'Fish caught' } },
        });
        assert.deepEqual(shownAs(t, { caught: 12, lastBy: 'Ana' }, Now), {
            value: 12,
            unit: 'fish',
            label: 'Fish caught',
        });
        //  a choice may fill text, or a choice of the shared one's words
        const status = parsed({
            ...Pond,
            fields: [...Pond.fields, { name: 'mood', kind: 'choice', of: ['good', 'bad'] }],
            showsAs: { type: 'status', fields: { text: 'last', state: 'mood', since: 'lastAt' } },
        }) as TypeFile;
        assert.equal(status.showsAs!.type, 'status');
    });

    it("is refused whole when it doesn't fit, saying why", () => {
        const refused = (showsAs: unknown, why: RegExp) => {
            const r = parsed({ ...Pond, showsAs });
            assert.equal('string', typeof r, JSON.stringify(showsAs));
            assert.match(r as string, why);
        };
        refused({ type: 'stocks', fields: { value: 'caught' } }, /names a shared type/);
        refused({ type: 'counter', fields: {} }, /at least one/);
        refused({ type: 'counter', fields: { total: 'caught' } }, /counter has no field total/);
        refused({ type: 'counter', fields: { value: 'bait' } }, /no field named/);
        refused({ type: 'counter', fields: { value: 'lastBy' } }, /doesn't fit/);
        refused({ type: 'status', fields: { state: 'last' } }, /doesn't fit/);
        refused({ type: 'counter', fields: { unit: { is: 'x'.repeat(17) } } }, /outside its limits/);
        refused({ type: 'counter', fields: { value: { is: 1e13 } } }, /outside its limits/);
        refused({ type: 'status', fields: { since: { is: '2026-11-30T00:00:00Z' } } }, /a fixed value/);
    });
});

describe('a new version of a type, compared with the one it follows', () => {
    const v1 = parsed(Pond) as TypeFile;
    const next = (change: (t: typeof Pond) => void) => {
        const t = structuredClone(Pond);
        t.version = 2;
        change(t);
        return compareTypes(v1, parsed(t) as TypeFile);
    };

    it('is compatible when it adds fields, widens limits or relabels', () => {
        const c = next(t => {
            t.fields.push({ name: 'bait', kind: 'text', maxLength: 20 });
            t.fields[0].max = 2_000_000_000;
            t.fields[1].of.push('salmon');
            t.fields[3].maxLength = 80;
            t.fields[4].maxAge = 5_000_000;
            t.fields[0].label = 'Fish landed';
        });
        assert.equal(c.compatible, true);
        assert.deepEqual(
            c.changes.map(x => x.text),
            [
                'relabels caught "Fish landed"',
                'widens caught to 0 to 2000000000',
                'widens last to trout, perch, pike, carp, eel, boot, nothing, salmon',
                'widens lastBy to 80 long',
                'widens lastAt to 5000000 seconds old',
                'adds bait',
            ]
        );
        assert.equal(next(t => t.fields).changes.length, 0, 'nothing changed');
    });

    it('breaks when it removes a field, changes its kind or unit, or narrows a limit', () => {
        const breaks = (change: (t: typeof Pond) => void, what: RegExp) => {
            const c = next(change);
            assert.equal(c.compatible, false, what.source);
            assert.ok(
                c.changes.some(x => x.breaks && what.test(x.text)),
                JSON.stringify(c.changes)
            );
        };
        breaks(t => t.fields.splice(3, 1), /removes lastBy/);
        breaks(
            t => (t.fields[7] = { name: 'biting', kind: 'text', maxLength: 5 }),
            /changes biting from boolean to label/
        );
        breaks(t => (t.fields[2].unit = 'lb'), /changes lastWeight's unit from kg to lb/);
        breaks(t => (t.fields[0].max = 10), /narrows caught/);
        breaks(t => t.fields[1].of.pop(), /narrows last/);
        //  showing as a shared type: adding it is compatible, dropping it breaks
        const shows = parsed({ ...Pond, version: 2, showsAs: AsCounter }) as TypeFile;
        assert.equal(compareTypes(v1, shows).compatible, true);
        assert.equal(compareTypes(shows, v1).compatible, false);
    });
});

describe('the hub, with slice 2', () => {
    let dir: string;
    let records: Map<string, { cid: string; value: unknown }>;
    let blobs: Map<string, Buffer>;
    let logs: string[];
    let clock: number;
    let manifest: Record<string, unknown>;
    const list = [{ name: 'coolbbs', state: 'active', connected: true, bbsDid: Did } as Bbs];

    const at = {
        async listRecords(did: string, collection: string) {
            if (collection === `${Prefix}.object`) {
                return did === Did
                    ? [
                          {
                              rkey: 'pond',
                              cid: 'bafy1',
                              value: {
                                  title: 'The pond',
                                  program: { sha256: Program, uri: `at://${Did}/${Item}/${Program}` },
                                  input: {},
                              },
                          },
                      ]
                    : [];
            }
            return [...records.entries()]
                .filter(([k]) => k.startsWith(`${did}/`))
                .map(([k, r]) => ({ rkey: k.split('/')[1]!, cid: r.cid, value: r.value }));
        },
        async getRecord(did: string, _collection: string, rkey: string) {
            return records.get(`${did}/${rkey}`) ?? null;
        },
        async getBlob(_did: string, cid: string, maxBytes: number) {
            const body = blobs.get(cid);
            if (!body) throw new Error('HTTP 404');
            if (body.length > maxBytes) throw new Error('too large');
            return body;
        },
    };
    const blob = (b: Buffer, type: string) => ({
        $type: 'blob',
        ref: { $link: `cid-${sha(b).slice(0, 16)}` },
        mimeType: type,
        size: b.length,
    });
    //  a type published, following |after| if given
    const publishType = (body: Buffer, after?: Buffer) => {
        records.set(`${Did}/${sha(body)}`, {
            cid: `bafy-${sha(body).slice(0, 8)}`,
            value: {
                name: 'Fishing pond',
                kind: 'type',
                description: { short: 'The pond' },
                licence: { id: 'CC0-1.0' },
                versions: [
                    {
                        form: 'type',
                        file: { sha256: sha(body), size: body.length, mediaType: 'application/json' },
                        blob: blob(body, 'application/json'),
                    },
                ],
                ...(after ? { source: { uri: addressOf(after), cid: 'x' } } : {}),
            },
        });
        blobs.set(`cid-${sha(body).slice(0, 16)}`, body);
    };
    const publishProgram = () => {
        blobs.set(`cid-${Program.slice(0, 16)}`, wasm);
        blobs.set(`cid-${sha(source).slice(0, 16)}`, source);
        records.set(`${Did}/${Program}`, {
            cid: `bafy-p-${JSON.stringify(manifest).length}`,
            value: {
                name: 'Fishing pond',
                kind: 'program',
                licence: { id: 'BSD-2-Clause' },
                description: { short: 'Cast a line' },
                manifest,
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
            },
        });
    };
    const make = () =>
        new BoardObjects(
            {
                config: makeConfig({
                    site: { publicUrl: 'https://hub.example', signingKey: 'k' },
                    compute: {
                        enabled: true,
                        owners: 'registered',
                        programs: [Program],
                        boardTypes: { coolbbs: 'free' },
                    },
                }),
                list: () => list,
                at: at as never,
                linked: () => true,
                log: line => logs.push(line),
                now: () => clock,
            },
            dir
        );
    const live = (o: BoardObjects) =>
        new LiveObjects(
            {
                config: o.deps.config,
                objects: o,
                fetch: async () => ({ status: 200, body: Buffer.alloc(0) }) as never,
                now: () => clock,
            },
            join(dir, 'running')
        );

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'types2-'));
        records = new Map();
        blobs = new Map();
        logs = [];
        clock = Now;
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('works out the shared type a board type shows as: in the live model, with its badge', async () => {
        const counted = file({ ...Pond, showsAs: AsCounter });
        publishType(counted);
        manifest = { fetch: [], values: addressOf(counted) };
        publishProgram();
        const o = make();
        await o.refresh();
        const l = live(o);
        await l.update(o.objects()[0]!);
        const [e] = l.entities();
        assert.deepEqual(e!.kinds, [addressOf(counted), 'counter']);
        assert.deepEqual(e!.more.counter, { value: 0, unit: 'fish', label: 'Fish caught' });
        assert.equal(e!.boardType!.showsAs, 'counter');
        //  the map: the counter's badge, the board type's own words
        const from = MapScript.indexOf('    function clip(');
        const to = MapScript.indexOf("    //  an object's page, only one on this hub");
        const map = runInNewContext(
            `${MapScript.slice(from, to)}; ({ badgeParts: badgeParts, describe: describe })`,
            {
                localStorage: { getItem: () => null },
                Intl,
            }
        ) as { badgeParts: (o: unknown) => Record<string, unknown>; describe: (o: unknown) => string };
        assert.equal(map.badgeParts(e).text, '0 fish');
        assert.equal(map.describe(e), 'The pond: Fish caught 0 fish, Biting no');
        //  the page: also shown as a counter, said once
        const page = objectPageBody({
            object: o.objects()[0]!,
            entity: e!,
            program: o.programs.get(Program)!,
            sources: null,
            check: null,
            status: null,
            from: 'Cool BBS',
            hubSites: [],
            type: o.typeOf(Program),
        });
        assert.match(page, /version 1 \(category: game\), also shown as <code>counter<\/code>\./);
        assert.match(
            page,
            /Also shows as<\/th><td><code>counter<\/code>: value from caught, unit "fish", label "Fish caught"/
        );
        assert.ok(!page.includes('<h3>'), 'one table: the counter is not shown again');
    });

    it('works out the shared type from the values kept, before the object runs again', async () => {
        const counted = file({ ...Pond, showsAs: AsCounter });
        publishType(counted);
        manifest = { fetch: [], values: addressOf(counted) };
        publishProgram();
        const o = make();
        await o.refresh();
        const l = live(o);
        //  values kept from before its type showed as a counter
        l.states.set('coolbbs/pond', {
            values: { caught: 7, biting: true },
            updatedAt: Now,
            keep: null,
            nextAt: Now,
            cid: 'bafy1',
            lastError: null,
            log: [],
            fuel: 0,
        });
        const [e] = l.entities();
        assert.deepEqual(e!.more.counter, { value: 7, unit: 'fish', label: 'Fish caught' });
    });

    it('takes a new version only if its version rises, and says how it differs from the one it follows', async () => {
        const v1 = file(Pond);
        const v2 = file({
            ...Pond,
            version: 2,
            fields: [...Pond.fields, { name: 'bait', kind: 'text', maxLength: 20 }],
        });
        const same = file({ ...Pond, fields: Pond.fields.slice(0, 7) });
        publishType(v1);
        publishType(v2, v1);
        publishType(same, v1);
        manifest = { fetch: [], values: addressOf(v2) };
        publishProgram();
        const o = make();
        await o.refresh();
        const t = o.typeOf(Program)!;
        assert.deepEqual(t.follows, {
            sha256: sha(v1),
            version: 1,
            compatible: true,
            changes: [{ text: 'adds bait', breaks: false }],
        });
        //  a version that doesn't rise is refused
        rmSync(dir, { recursive: true, force: true });
        dir = mkdtempSync(join(tmpdir(), 'types2-'));
        manifest = { fetch: [], values: addressOf(same) };
        publishProgram();
        await make().refresh();
        assert.ok(
            logs.some(l => /version \(1\) doesn't rise above version 1, which it follows/.test(l)),
            logs.join('\n')
        );
    });

    it('finds a newer version its author publishes, and says so on the page', async () => {
        const v1 = file(Pond);
        publishType(v1);
        manifest = { fetch: [], values: addressOf(v1) };
        publishProgram();
        const o = make();
        await o.refresh();
        assert.equal(o.typeOf(Program)!.newer, undefined);
        const v2 = file({ ...Pond, version: 2, fields: Pond.fields.slice(1) });
        publishType(v2, v1);
        clock += 51 * 60 * 1000;
        await o.refresh();
        const t = o.typeOf(Program)!;
        assert.equal(t.newer!.version, 2);
        assert.equal(t.newer!.compatible, false);
        assert.deepEqual(t.newer!.changes, [{ text: 'removes caught', breaks: true }]);
        assert.ok(
            logs.some(l => /has a newer version, 2 \(.{12}, breaking\)/.test(l)),
            logs.join('\n')
        );
        const l = live(o);
        const page = objectPageBody({
            object: o.objects()[0]!,
            entity: l.entities()[0]!,
            program: o.programs.get(Program)!,
            sources: null,
            check: null,
            status: null,
            from: 'Cool BBS',
            hubSites: [],
            type: t,
        });
        assert.match(page, /A newer version of this type exists: version 2, breaking: removes caught\./);
        //  kept over a restart
        assert.equal(make().typeOf(Program)!.newer!.version, 2);
    });

    it("takes board types as a program's other types: each checked by its own, and shown by its labels", async () => {
        const pond = file(Pond);
        const log = file({
            version: 1,
            category: 'game',
            fields: [{ name: 'note', label: 'Note', kind: 'text', maxLength: 40 }],
        });
        publishType(pond);
        publishType(log);
        manifest = { fetch: [], values: addressOf(log), moreValues: [addressOf(pond), 'status'] };
        publishProgram();
        assert.deepEqual(programRecordOf(Program, records.get(`${Did}/${Program}`)!.value)!.moreValues, [
            addressOf(pond),
            'status',
        ]);
        const o = make();
        await o.refresh();
        assert.equal(o.types.size, 2, 'both taken');
        const [e] = live(o).entities();
        assert.deepEqual(e!.kinds, [addressOf(log), addressOf(pond), 'status']);
        assert.equal(e!.boardTypes![addressOf(pond)]!.name, 'Fishing pond');
        //  a board that may not use them shows none of it
        const none = new BoardObjects(
            {
                ...o.deps,
                config: makeConfig({
                    compute: { enabled: true, owners: 'registered', programs: [Program], boardTypes: {} },
                }),
            },
            dir
        );
        assert.deepEqual(none.objects(), []);
    });
});
