//  What a device can likely take (web/detail_guess.js, build_asset_levels.md
//  §7): where to start, how fast files come, and what's worth fetching better

import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: a browser script, plain JavaScript without types
import * as guess from '../web/detail_guess.js';

const { firstDetail, lightFirst, Meter, seenSize, tooSlow, LongestWait } = guess as {
    firstDetail: (said?: object) => { detail: string; light: boolean };
    lightFirst: (look: object | null, want: object | null) => boolean;
    Meter: new () => { begin(now: number): void; end(now: number, bytes: number): void; rate(): number | null };
    seenSize: (radius: number, distance: number) => number;
    tooSlow: (rate: number | null, bytes: number, was: boolean) => boolean;
    LongestWait: number;
};

test('a browser that says nothing starts at Medium; what it says only starts it lower', () => {
    assert.deepEqual(firstDetail(), { detail: 'medium', light: false });
    assert.deepEqual(firstDetail({ maxTexture: 16384, saveData: false, effectiveType: '4g', deviceMemory: 8, found: null }), { detail: 'medium', light: false });
    assert.equal(firstDetail({ maxTexture: 2048 }).detail, 'low');
    assert.equal(firstDetail({ deviceMemory: 2 }).detail, 'low');
    assert.equal(firstDetail({ deviceMemory: 4 }).detail, 'medium');
    assert.equal(firstDetail({ found: 'low' }).detail, 'low');
    //  a slow or dear connection: the light models, drawn as well as ever
    assert.deepEqual(firstDetail({ saveData: true }), { detail: 'medium', light: true });
    assert.deepEqual(firstDetail({ effectiveType: '3g' }), { detail: 'medium', light: true });
});

test('the speed: bytes over the time any file was on its way, once enough has come', () => {
    const m = new Meter();
    m.begin(0);
    m.begin(100);
    m.end(500, 400_000);
    assert.equal(m.rate(), null, 'too little to tell');
    m.end(1000, 1_600_000);
    assert.equal(m.rate(), 2_000_000, 'two at once: the time counted once');
    //  nothing on its way for a while: not counted
    m.begin(9000);
    m.end(10_000, 2_000_000);
    assert.equal(m.rate(), 2_000_000);
    //  a change of speed is seen
    let now = 10_000;
    for (let i = 0; i < 40; i++) {
        m.begin(now);
        m.end((now += 10_000), 1_000_000);
    }
    assert.ok(m.rate()! < 130_000, `${m.rate()}`);
});

test('staying light: past the longest wait, and not flitting back and forth', () => {
    assert.equal(tooSlow(null, 1e9, false), false, 'not known: tried');
    assert.equal(tooSlow(1_000_000, (LongestWait + 1) * 1_000_000, false), true);
    assert.equal(tooSlow(1_000_000, 30_000_000, false), false);
    assert.equal(tooSlow(1_000_000, 30_000_000, true), true);
    assert.equal(tooSlow(1_000_000, 10_000_000, true), false);
});

test('the light one first where it saves enough; how large a thing looks', () => {
    const low = { url: 'l', bytes: 100_000 };
    assert.equal(lightFirst({ low }, { bytes: 5_000_000 }), true);
    assert.equal(lightFirst({ low }, { bytes: 250_000 }), false, 'little saved');
    assert.equal(lightFirst({ low }, low), false, 'the light one is what is wanted');
    assert.equal(lightFirst({}, { bytes: 5_000_000 }), false);
    assert.equal(lightFirst({ low: { url: 'l' } }, { url: 'x' }), true, 'sizes not known');
    assert.ok(seenSize(1, 11) === 0.2 && seenSize(5, 1) > seenSize(5, 20));
});

test('models of places left are let go of, those unused longest first, once they’re more than is kept', () => {
    const { toLetGo, SpareForMs, KeepSpare } = guess as { toLetGo: (idle: Map<string, { since: number; bytes: number }>, keep: number, now: number) => string[]; SpareForMs: number; KeepSpare: Record<string, number> };
    const idle = new Map([['b', { since: 200, bytes: 50 }], ['a', { since: 100, bytes: 60 }], ['c', { since: 300, bytes: 40 }]]);
    const later = 300 + SpareForMs;
    assert.deepEqual(toLetGo(idle, 150, later), [], 'all of it may stay');
    assert.deepEqual(toLetGo(idle, 90, later), ['a']);
    assert.deepEqual(toLetGo(idle, 89, later), ['a', 'b']);
    assert.deepEqual(toLetGo(idle, 0, later), ['a', 'b', 'c']);
    assert.deepEqual(toLetGo(idle, 0, 200 + SpareForMs), ['a', 'b'], 'not one only just left');
    assert.ok(KeepSpare.low! < KeepSpare.medium! && KeepSpare.medium! < KeepSpare.high!);
});

test('what a model holds: each picture and shape once, packed pictures as they are', () => {
    const { heldBytes } = guess as { heldBytes: (model: object) => number };
    const plain = { isTexture: true, source: {}, image: { width: 30, height: 10 } };
    const packed = { isTexture: true, isCompressedTexture: true, source: {}, image: { width: 1024, height: 1024 }, mipmaps: [{ data: new Uint8Array(100) }, { data: new Uint8Array(25) }] };
    const geometry = { attributes: { position: { array: new Float32Array(9) } }, index: { array: new Uint16Array(3) } };
    const parts = [{ geometry, material: { map: plain, alphaMap: plain } }, { geometry, material: [{ map: packed }, { uniforms: { x: { value: plain } } }] }, {}];
    assert.equal(heldBytes({ traverse: (fn: (o: object) => void) => parts.forEach(fn) }), 1600 + 125 + 36 + 6);
});

test('a room over its total has its heaviest looks lowered, as many as it takes', () => {
    const { overTotal } = guess as { overTotal: (worn: Map<string, { weight: number }>, drawn: object, limit: object) => string[] };
    const worn = new Map([['small', { weight: 10 }], ['big', { weight: 1000 }], ['middle', { weight: 200 }]]);
    const limit = { calls: 100, triangles: 1000 };
    assert.deepEqual(overTotal(worn, { calls: 50, triangles: 1500 }, limit), ['big']);
    assert.deepEqual(overTotal(worn, { calls: 50, triangles: 2000 }, limit), ['big', 'middle']);
    assert.deepEqual(overTotal(worn, { calls: 150, triangles: 500 }, limit), ['big'], 'too many draw calls alone: one at a time');
    assert.deepEqual(overTotal(worn, { calls: 50, triangles: 9000 }, limit), ['big', 'middle', 'small']);
    worn.set('tiny', { weight: 9 });
    assert.deepEqual(overTotal(worn, { calls: 50, triangles: 9000 }, limit), ['big', 'middle', 'small'], 'not one that would save nothing to speak of');
    assert.deepEqual(overTotal(new Map(), { calls: 150, triangles: 5000 }, limit), []);
});

test('Ultra: offered to a computer with the graphics for it, drawn at twice the screen each way within a limit', () => {
    const { offersUltra, dotsFor } = guess as unknown as { offersUltra: (d: object) => boolean; dotsFor: (detail: string, screen: number, w: number, h: number) => number };
    assert.equal(offersUltra({ maxTexture: 16384, coarse: false }), true);
    assert.equal(offersUltra({ maxTexture: 16384, coarse: true }), false, 'not a phone');
    assert.equal(offersUltra({ maxTexture: 8192, coarse: false }), false);
    //  the others: the screen's own, two at most
    assert.equal(dotsFor('high', 1, 2560, 1440), 1);
    assert.equal(dotsFor('high', 3, 400, 800), 2);
    //  a 1440p screen at 100%: four drawn for each shown
    assert.equal(dotsFor('ultra', 1, 2560, 1440), 2);
    //  a 4K one at 150%: as far as the limit, never under the screen's own
    const most = dotsFor('ultra', 1.5, 2560, 1440);
    assert.ok(most >= 1.5 && most * most * 2560 * 1440 <= 16_700_000, String(most));
    assert.equal(dotsFor('ultra', 1.5, 6000, 4000), 1.5);
});
