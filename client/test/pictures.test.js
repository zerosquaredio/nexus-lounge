//  Pictures kept by F12 (src/pictures.js)
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { keepPicture, pictureName, saying } from '../src/pictures.js';

const when = new Date(2026, 11, 7, 9, 5, 3);

test('named by when, to sort by time, with nothing Windows refuses', () => {
    assert.equal(pictureName(when), 'Cyberclient 2026-12-07 09.05.03.png');
    assert.doesNotMatch(pictureName(when, 2), /[<>:"/\\|?*]/);
});

test('two in a second are both kept', () => {
    const dir = mkdtempSync(join(tmpdir(), 'client-pictures-'));
    try {
        const folder = join(dir, 'Cyberclient');
        const names = ['a', 'b', 'c'].map(x => keepPicture(folder, Buffer.from(x), when));
        assert.equal(new Set(names).size, 3);
        assert.deepEqual(readdirSync(folder).sort(), [...names].sort());
        assert.equal(readFileSync(join(folder, names[0]), 'utf8'), 'a');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('what is said is said as words, never run', () => {
    assert.ok(saying('a "quoted" `${name}`').includes(JSON.stringify('a "quoted" `${name}`')));
});
