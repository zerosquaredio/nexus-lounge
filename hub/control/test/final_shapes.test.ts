//  Records under the final names, in the shapes a Lexicon can describe
//  (record_names.md §7): centimetres, lists of entries, basedOn

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { objectRecordOf } from '../src/board_objects.ts';
import { roomRecordOf } from '../src/board_places.ts';
import { objectFromFinal, placeFromFinal, typeFromFinal } from '../src/final_shapes.ts';

const Final = 'nexus.cyberspace';
const Limits = { rooms: 12, title: 80, description: 1000, exits: 10 };
const Program = 'a'.repeat(64);
const Author = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

describe('records in their final shapes', () => {
    it('a room: size and spots in centimetres, spots as a list', () => {
        const room = {
            title: 'The reading room',
            size: [2050, 1400],
            exits: [{ name: 'east', to: 'hall' }],
            spots: [
                { spot: 'exit:east', at: [950, 0] },
                { spot: 'exit:out', at: [0, 650] },
            ],
            createdAt: '2026-12-04T00:00:00Z',
        };
        const r = roomRecordOf('coolbbs', 'reading', room, Limits, '', Final)!;
        assert.deepEqual(r.size, { x: 20.5, z: 14 });
        assert.deepEqual(Object.keys(r.spots).sort(), ['exit:east', 'exit:out']);
        assert.equal(r.spots['exit:east']!.x, 9.5);

        //  the draft shape isn't taken under the final names, nor the reverse
        assert.equal(roomRecordOf('coolbbs', 'reading', { ...room, size: [20.5, 14] }, Limits, '', Final), null);
        assert.equal(roomRecordOf('coolbbs', 'reading', { ...room, spots: { 'exit:east': [950, 0] } }, Limits, '', Final), null);
        assert.equal(roomRecordOf('coolbbs', 'reading', room, Limits), null, 'centimetres read as metres are too large');
        assert.equal(
            placeFromFinal({ spots: [{ spot: 'exit:east', at: [1, 1] }, { spot: 'exit:east', at: [2, 2] }] }),
            null,
            'a spot named twice'
        );
    });

    it('a live object: who as a list, a mob speed in cm/s', () => {
        const value = {
            title: 'A robot dog',
            program: { sha256: Program, uri: `at://${Author}/${Final}.asset.item/${Program}` },
            input: {},
            look: { kind: 'badge' },
            who: [{ action: 'pet', sets: [Author] }],
            mob: { home: 'hall', short: 'A small robot dog is here.', speed: { walk: 140, run: 400 } },
            createdAt: '2026-12-04T00:00:00Z',
        };
        assert.deepEqual(objectFromFinal(value)!.who, { pet: [Author] });
        assert.deepEqual((objectFromFinal(value)!.mob as { speed: unknown }).speed, { walk: 1.4, run: 4 });
        assert.equal((objectFromFinal({ mob: { roams: ['*'] } })!.mob as { roams: unknown }).roams, 'any');
        assert.deepEqual((objectFromFinal({ mob: { roams: ['hall'] } })!.mob as { roams: unknown }).roams, ['hall']);
        assert.equal(objectFromFinal({ mob: { roams: 'any' } }), null, 'anywhere as a word');
        const o = objectRecordOf(value, Final, 600, Author);
        assert.ok(o, 'taken');
        assert.equal(objectRecordOf({ ...value, who: { pet: [Author] } }, Final, 600, Author), null, 'who as a map');
        assert.equal(
            objectRecordOf({ ...value, mob: { ...value.mob, speed: { walk: 1.4 } } }, Final, 600, Author),
            null,
            'a speed that isn\'t whole centimetres'
        );
    });

    it('a type: what it follows is basedOn, and source means nothing', () => {
        assert.deepEqual(typeFromFinal({ kind: 'type', basedOn: { uri: 'at://x' } }), { kind: 'type', source: { uri: 'at://x' } });
        assert.deepEqual(typeFromFinal({ kind: 'type', source: { uri: 'at://x' } }), { kind: 'type' });
    });
});
