import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { BoardFiles } from '../src/board_files.ts';
import { keepWhole, readKept } from '../src/kept_files.ts';
import { draftConfig } from './helpers.ts';

function inDir(fn: (dir: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), 'kept-'));
    try {
        fn(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

describe('files the hub keeps for itself', () => {
    it('writes them whole, leaving nothing beside them', () =>
        inDir(dir => {
            const path = join(dir, 'new', 'index.json');
            keepWhole(path, '[1]');
            keepWhole(path, '[2]');
            assert.equal(readFileSync(path, 'utf8'), '[2]');
            assert.deepEqual(readdirSync(join(dir, 'new')), ['index.json']);
        }));

    it("sets a damaged one aside, and says so", () =>
        inDir(dir => {
            const path = join(dir, 'index.json');
            const said: string[] = [];
            const read = () => readKept(path, v => (v as number[]).map(n => n + 1), () => [0], l => said.push(l));
            assert.deepEqual(read(), [0], 'none yet');
            assert.deepEqual(said, []);
            keepWhole(path, '[1]');
            assert.deepEqual(read(), [2]);
            //  cut short; and whole, but not what was wanted
            for (const bad of ['[1', '{"a":1}']) {
                writeFileSync(path, bad);
                assert.deepEqual(read(), [0]);
                assert.match(said.pop()!, /can't be read .*starting without it/);
                assert.equal(readFileSync(`${path}.damaged`, 'utf8'), bad);
                assert.equal(existsSync(path), false);
            }
        }));

    it("starts the boards' files without a damaged index", () =>
        inDir(dir => {
            const said: string[] = [];
            const made = () => new BoardFiles(dir, () => draftConfig({}).assets.boardFiles, Date.now, l => said.push(l));
            made();
            writeFileSync(join(dir, 'board-files.json'), '{"boards":');
            made();
            assert.equal(said.length, 1);
        }));
});
