//  A place's own sound (place_sound.ts, build_voice.md §2f part 3)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PlaceSound, soundSaid } from '../src/place_sound.ts';
import { Registry } from '../src/registry.ts';
import { draftConfig } from './helpers.ts';

describe("a place's own sound", () => {
    const made = () => {
        let t = Date.parse('2026-12-16T12:00:00Z');
        const registry = new Registry(':memory:', draftConfig({ domain: 'hub.test' }).registration);
        return { sound: new PlaceSound(registry.db, () => t), later: (ms: number) => (t += ms) };
    };
    const ana = { did: 'did:plc:ana', label: '@ana.test' };

    it('keeps a lowered or silent place, by whom and until when, and lifts it', () => {
        const { sound } = made();
        assert.equal(sound.of('entry'), null);
        const low = sound.set('entry', { volume: 30.4, off: false }, ana, null)!;
        assert.deepEqual({ volume: low.volume, off: low.off, by: low.by, until: low.until }, { volume: 30, off: false, by: '@ana.test', until: null });
        assert.equal(sound.set('entry', { volume: 100, off: true }, ana, null)!.off, true);
        assert.deepEqual([...sound.all().keys()], ['entry']);
        //  full volume with voices on is as it is: nothing kept
        assert.equal(sound.set('entry', { volume: 100, off: false }, ana, null), null);
        assert.equal(sound.of('entry'), null);
        assert.equal(sound.set('entry', { volume: 250, off: false }, ana, null), null, 'held to 100');
    });

    it('lifts by itself when its time is up, once', () => {
        const { sound, later } = made();
        sound.set('entry', { volume: 0, off: true }, ana, 3_600_000);
        sound.set('garden', { volume: 50, off: false }, ana, null);
        assert.equal(sound.of('entry')!.until, '2026-12-16T13:00:00.000Z');
        later(3_600_000);
        assert.equal(sound.of('entry'), null);
        assert.deepEqual(sound.expired(), ['entry']);
        assert.deepEqual(sound.expired(), []);
        assert.equal(sound.of('garden')!.volume, 50);
    });

    it('says it in words, to those there', () => {
        const { sound } = made();
        const off = sound.set('entry', { volume: 100, off: true }, ana, 7_200_000);
        assert.equal(soundSaid(off, '@ana.test'), '@ana.test turned voices off here: text only for now until 14:00 UTC.');
        assert.equal(soundSaid(off), 'Voices are off here: text only for now until 14:00 UTC (set by @ana.test).');
        assert.equal(soundSaid(sound.set('entry', { volume: 30, off: false }, ana, null)), 'Voices are lowered here to 30% (set by @ana.test).');
        assert.equal(soundSaid(null, '@ana.test'), '@ana.test turned voices back on here.');
        assert.equal(soundSaid(null), 'Voices are back on here.');
    });
});
