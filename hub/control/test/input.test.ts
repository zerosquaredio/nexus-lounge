import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, fits, iso, isSha256, link, obj, objOrNull, plain } from '../src/input.ts';

test('obj: an object, or none', () => {
    assert.deepEqual(obj({ a: 1 }), { a: 1 });
    assert.deepEqual(obj([1]), {});
    assert.deepEqual(obj(null), {});
    assert.equal(objOrNull('x'), null);
    assert.deepEqual(objOrNull({}), {});
});

test('clean: unsafe characters out, trimmed, cut by characters', () => {
    assert.equal(clean('  hi\u0007there ', 20), 'hi there');
    //  direction overrides and marks, invisible spaces, the byte order mark
    assert.equal(clean('a\u202eb\u200fc\u200bd\ufeffe\u00adf', 20), 'a b c d e f');
    //  the zero-width joiner stays: emoji are made with it
    assert.equal(clean('👩\u200d💻', 5), '👩\u200d💻');
    //  cut by characters, not UTF-16 units, and trimmed after
    assert.equal(clean('😀😀😀', 2), '😀😀');
    assert.equal(clean('ab cd', 3), 'ab');
    assert.equal(clean('   ', 5), undefined);
    assert.equal(clean(5, 5), undefined);
});

test('clean: spaces run together, or lines kept', () => {
    assert.equal(clean('a \n\t b', 10, { spaces: true }), 'a b');
    assert.equal(clean('a\nb\tc\u0001d', 10, { lines: true }), 'a\nb\tc d');
    assert.equal(clean('a\nb', 10), 'a b');
});

test('plain: unsafe characters out, never cut', () => {
    assert.equal(plain(' a\u0085b\u202ec\n'), 'a b c');
    assert.equal(plain('a\n\u009bb', { lines: true }), 'a\n b');
    assert.equal(plain('a \n b', { spaces: true }), 'a b');
});

test('fits: refused when too long, not cut', () => {
    assert.equal(fits('garden', 6), 'garden');
    assert.equal(fits('gardens', 6), null);
    assert.equal(fits('', 6), null);
    assert.equal(fits('', 6, true), '');
    assert.equal(fits(' a\u202eb ', 6), 'a b');
});

test('iso, link and hashes', () => {
    assert.equal(iso('2026-12-07T10:00:00Z'), '2026-12-07T10:00:00.000Z');
    assert.equal(iso('soon'), null);
    assert.equal(link('https://example.com/a b'), 'https://example.com/a%20b');
    assert.equal(link('http://example.com/'), null);
    assert.equal(link('http://example.com/', true), 'http://example.com/');
    assert.equal(link('https://me:pw@example.com/'), null);
    assert.equal(link('javascript:alert(1)', true), null);
    assert.equal(isSha256('a'.repeat(64)), true);
    assert.equal(isSha256('A'.repeat(64)), false);
});
