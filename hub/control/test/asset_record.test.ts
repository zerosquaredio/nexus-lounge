import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditOf, licenceOf, namedFile } from '../src/asset_record.ts';
import { pieceOf } from '../src/board_art.ts';

const hash = 'a'.repeat(64);
const version = (over: Record<string, unknown> = {}) => ({
    form: 'ansi',
    file: { sha256: hash, size: 100, mediaType: 'text/x-ansi' },
    blob: { ref: { $link: 'bafkrei' } },
    ...over,
});

test('namedFile: a whole file within its size, of its type when asked', () => {
    assert.deepEqual(namedFile(version(), 100), { sha256: hash, size: 100, cid: 'bafkrei' });
    assert.equal(namedFile(version(), 99), null);
    assert.equal(namedFile(version({ blob: { ref: { $link: 'b'.repeat(201) } } }), 100), null);
    assert.equal(namedFile(version(), 100, 'application/wasm'), null);
    assert.ok(namedFile(version(), 100, 'text/x-ansi'));
});

test('namedFile: a blob is optional, but a broken one is refused', () => {
    const { blob: _b, ...bare } = version();
    assert.deepEqual(namedFile(bare, 100), { sha256: hash, size: 100, cid: null });
    assert.equal(namedFile(version({ blob: {} }), 100), null);
    assert.equal(namedFile(version({ blob: null }), 100), null);
});

test('licenceOf and creditOf: cleaned, an https address with nothing to end it early', () => {
    assert.deepEqual(licenceOf({ licence: { id: 'CC-BY-4.0', url: 'https://example.com/"x', text: 'Mine\u202e' } }), {
        id: 'CC-BY-4.0',
        text: 'Mine',
    });
    assert.deepEqual(licenceOf({}), { id: 'custom' });
    assert.deepEqual(licenceOf({ licence: { url: 'https://example.com/l', text: 't' } }, false), {
        id: 'custom',
        url: 'https://example.com/l',
    });
    assert.deepEqual(creditOf({ credit: { author: 'a', group: 'g', note: 'n' } }, false), { author: 'a' });
});

test('art: checked as the other kinds are', () => {
    const piece = pieceOf(hash, {
        name: 'Neon\u202e visor',
        licence: { url: 'https://example.com/ x' },
        credit: { author: 'zero\u0007' },
        versions: [version()],
    });
    assert.ok(piece);
    assert.equal(piece.name, 'Neon  visor');
    assert.equal(piece.licence.url, undefined);
    assert.equal(piece.credit.author, 'zero');
    assert.equal(pieceOf(hash, { versions: [version({ blob: { ref: { $link: 'b'.repeat(201) } } })] }), null);
    assert.equal(pieceOf('b'.repeat(64), { versions: [version()] }), null);
});
