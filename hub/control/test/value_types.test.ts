//  The shared value types beyond the weather (build_value_types.md §2): each
//  type's checks (src/object_types.ts), objects of several types, programs
//  naming them (src/board_objects.ts), and how the object's page and the
//  map's badges show them (src/object_page.ts, src/map_page.ts).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { programRecordOf } from '../src/board_objects.ts';
import { MapScript } from '../src/map_page.ts';
import { objectPageBody } from '../src/object_page.ts';
import { categoryOf, checkObjectValues, checkValues, TypeNames } from '../src/object_types.ts';

const Now = Date.parse('2026-11-28T12:00:00Z');
const Module = 'a'.repeat(64);

describe('the shared types', () => {
    it('knows the weather, the four general types, and chess', () => {
        assert.deepEqual(TypeNames, ['weather', 'counter', 'status', 'gauge', 'price', 'chess']);
    });

    it('checks a counter', () => {
        assert.deepEqual(
            checkValues('counter', { value: 42, unit: 'players', label: 'Online now', extra: 1 }, Now),
            {
                value: 42,
                unit: 'players',
                label: 'Online now',
            }
        );
        assert.deepEqual(checkValues('counter', { value: 1e13, unit: 'x'.repeat(30) }, Now), {
            unit: 'x'.repeat(16),
        });
        assert.deepEqual(checkValues('counter', { value: Number.NaN }, Now), {});
    });

    it('checks a status, its state one of four words', () => {
        assert.deepEqual(
            checkValues('status', { text: 'Server up', state: 'good', since: '2026-11-01T00:00:00Z' }, Now),
            {
                text: 'Server up',
                state: 'good',
                since: '2026-11-01T00:00:00.000Z',
            }
        );
        assert.deepEqual(checkValues('status', { text: 'Hmm', state: 'purple' }, Now), { text: 'Hmm' });
        assert.deepEqual(checkValues('status', { state: 'Good' }, Now), {});
        //  no control or direction characters
        assert.equal(checkValues('status', { text: 'up‮down\u0007' }, Now).text, 'up down');
    });

    it('keeps a gauge only with its value in its range', () => {
        assert.deepEqual(checkValues('gauge', { value: 73, unit: '%' }, Now), { value: 73, unit: '%' });
        assert.deepEqual(checkValues('gauge', { value: 5, min: 0, max: 10, label: 'Load' }, Now), {
            value: 5,
            min: 0,
            max: 10,
            label: 'Load',
        });
        assert.deepEqual(
            checkValues('gauge', { value: 150, unit: '%' }, Now),
            { unit: '%' },
            'over the default 100'
        );
        assert.deepEqual(checkValues('gauge', { value: 5, min: 10, max: 0 }, Now), {}, 'min above max');
        assert.deepEqual(checkValues('gauge', { value: -5, min: -10, max: -1 }, Now), {
            value: -5,
            min: -10,
            max: -1,
        });
    });

    it('checks a price', () => {
        assert.deepEqual(
            checkValues(
                'price',
                {
                    amount: 61200,
                    currency: 'USD',
                    change: -2.5,
                    period: '24h',
                    label: 'Bitcoin',
                    observedAt: '2026-11-28T11:00:00Z',
                },
                Now
            ),
            {
                amount: 61200,
                currency: 'USD',
                change: -2.5,
                period: '24h',
                label: 'Bitcoin',
                observedAt: '2026-11-28T11:00:00.000Z',
            }
        );
        assert.deepEqual(
            checkValues('price', { amount: -1, change: -101, observedAt: '2026-11-01T00:00:00Z' }, Now),
            {}
        );
    });

    it('checks an object of several types, its first at the top and the others by name', () => {
        const v = checkObjectValues(
            ['weather', 'counter', 'status'],
            {
                temperature: 4.2,
                counter: { value: 12, unit: 'readings', bogus: true },
                status: { state: 'nope' },
                gauge: { value: 1 },
            },
            Now
        );
        assert.deepEqual(v.values, { temperature: 4.2 });
        assert.deepEqual(
            v.more,
            { counter: { value: 12, unit: 'readings' } },
            'nothing kept of a status, no gauge'
        );
        assert.deepEqual(checkObjectValues(['counter'], { value: 3, counter: { value: 4 } }, Now), {
            values: { value: 3 },
            more: {},
        });
    });
});

describe('programs naming several types', () => {
    const record = (manifest: Record<string, unknown>) => ({
        name: 'Counter',
        manifest: { fetch: [], ...manifest },
        versions: [
            {
                form: 'program',
                file: { sha256: Module, size: 10, mediaType: 'application/wasm' },
                blob: { ref: { $link: 'cid1' } },
            },
            {
                form: 'source',
                name: 'counter.ts',
                file: { sha256: 'b'.repeat(64), size: 10, mediaType: 'text/plain' },
                blob: { ref: { $link: 'cid2' } },
            },
        ],
    });

    it('takes a program setting a new type, or up to three more', () => {
        assert.deepEqual(programRecordOf(Module, record({ values: 'counter' }))?.moreValues, []);
        assert.deepEqual(
            programRecordOf(Module, record({ values: 'weather', moreValues: ['counter', 'status'] }))
                ?.moreValues,
            ['counter', 'status']
        );
    });

    it("refuses more types it doesn't know, twice over, the first again, or too many", () => {
        for (const moreValues of [
            ['stocks'],
            ['counter', 'counter'],
            ['weather'],
            ['counter', 'status', 'gauge', 'price'],
            'counter',
        ]) {
            assert.equal(
                programRecordOf(Module, record({ values: 'weather', moreValues })),
                null,
                JSON.stringify(moreValues)
            );
        }
    });
});

describe("an object's page, of several types", () => {
    it('shows each type under its name', () => {
        const page = objectPageBody({
            object: {
                bbs: 'coolbbs',
                did: 'did:plc:cool',
                rkey: 'r',
                cid: 'c',
                title: 'Station',
                program: Module,
                input: {},
                interval: 600,
                look: 'badge',
            },
            entity: {
                kind: 'weather',
                kinds: ['weather', 'counter'],
                values: { temperature: 4.2 },
                more: { counter: { value: 12, unit: 'readings' } },
                updatedAt: null,
                stale: false,
                record: 'at://x',
                look: { credit: [] },
            } as never,
            program: {
                sha256: Module,
                did: 'did:plc:x',
                cid: 'c',
                name: 'Station',
                licence: { id: 'MIT' },
                credit: {},
                description: { short: 'S' },
                fetch: [],
                values: 'weather',
                moreValues: ['counter'],
                actions: [],
                dataCredit: [],
                sources: [],
                bytes: 1,
            },
            sources: null,
            check: null,
            status: null,
            from: 'Cool BBS',
            hubSites: [],
        });
        //  with each type's category, but other unsaid
        assert.match(page, /of the shared types <code>weather<\/code> \(category: weather\), <code>counter<\/code>\./);
        assert.match(
            page,
            /<h3><code>counter<\/code><\/h3>\n<table><tr><th scope="row">value<\/th><td>12<\/td>/
        );
        assert.match(page, /4.2 °C/);
    });

    it('each have a category, from the open list; one not known counts as other', () => {
        assert.deepEqual(
            TypeNames.map(t => [t, categoryOf(t)]),
            [
                ['weather', 'weather'],
                ['counter', 'other'],
                ['status', 'service'],
                ['gauge', 'other'],
                ['price', 'money'],
                ['chess', 'game'],
            ]
        );
        assert.equal(categoryOf('nothing'), 'other');
    });
});

describe("the map's badges", () => {
    //  the map script's functions for objects, run on their own
    const from = MapScript.indexOf('    function clip(');
    const to = MapScript.indexOf("    //  an object's page, only one on this hub");
    assert.ok(from > 0 && to > from);
    const map = runInNewContext(
        `${MapScript.slice(from, to)}; ({ badgeParts: badgeParts, describe: describe })`,
        { localStorage: { getItem: () => null }, Intl }
    ) as { badgeParts: (o: unknown) => Record<string, unknown>; describe: (o: unknown) => string };
    const object = (kind: string, values: Record<string, unknown>, more = {}) => ({
        title: 'Thing',
        kind,
        kinds: [kind, ...Object.keys(more)],
        values,
        more,
        look: { credit: [] },
    });

    it('draws each type', () => {
        assert.equal(map.badgeParts(object('counter', { value: 1234, unit: 'players' })).text, '1.2K pla…');
        assert.deepEqual(
            { ...map.badgeParts(object('status', { text: 'Server up', state: 'bad' })) },
            { symbol: '●', cls: 'bad', text: 'Serve…' }
        );
        const gauge = map.badgeParts(object('gauge', { value: 30, min: 20, max: 40 }));
        assert.equal(gauge.bar, 0.5);
        const price = map.badgeParts(object('price', { amount: 61200, change: 2 }));
        assert.equal(price.symbol, '▲');
        assert.equal(price.text, '61.2K');
        assert.equal(map.badgeParts(object('counter', {})).text, '…', 'no reading yet');
    });

    it('says each of its types in words', () => {
        assert.equal(
            map.describe(
                object('price', {
                    amount: 61200,
                    currency: 'USD',
                    change: -2,
                    period: '24h',
                    label: 'Bitcoin',
                })
            ),
            'Thing: Bitcoin 61,200 USD, down 2% over 24h'
        );
        assert.equal(
            map.describe(
                object(
                    'gauge',
                    { value: 3, label: 'Load', unit: 'jobs', max: 8 },
                    { status: { text: 'Busy', state: 'warning' } }
                )
            ),
            'Thing: Load 3 jobs of 0 to 8, Busy (warning)'
        );
    });
});
