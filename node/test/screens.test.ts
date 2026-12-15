//  Screens whose program runs on the node (resource_node.md §1.2): the
//  screen program (programs/screen) run as the hub runs programs, its
//  values passed on as they change, and how hard it works

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeConfig } from '../src/config.ts';
import { ScreenPrograms } from '../src/screens.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Program = new URL('../../programs/screen/screen.wasm', import.meta.url);

describe("a screen's program on the node", () => {
    it('runs it, metered, its values passed on as they change; keeps its state; says how hard it works', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'screens-'));
        try {
            copyFileSync(Program, join(dir, 'screen.wasm'));
            const config = makeConfig({
                name: 'anasnode',
                domain: 'hub.test',
                owner: Owner,
                folders: [{ name: 'programs', path: dir }],
                dataDir: dir,
                sites: [{ name: 'wall', kind: 'screen', rooms: ['workshop'], words: ['One', 'Two'], program: 'programs/screen.wasm' }],
            });
            const screens = new ScreenPrograms(config.sites, config.folders, config.dataDir);
            const first = screens.after(0, 5000);
            await screens.start();
            const a = await first;
            const wall = a.screens[0] as { values: { show: string; line: string }; compute: { steps: number; share: number }; problem: string | null };
            assert.equal(wall.problem, null);
            assert.equal(wall.values.show, 'One');
            assert.match(wall.values.line, /^PRIMES FOUND: 551 TO 4001$/);
            assert.equal(wall.compute.steps, 1);
            assert.equal((wall.compute as { totalSteps?: number }).totalSteps, 1);
            assert.ok(((wall.compute as { totalFuel?: number }).totalFuel ?? 0) > 0);
            assert.ok(wall.compute.share > 0 && wall.compute.share < 1, 'some of its fuel');
            //  nothing newer: answered after the wait, as it was
            const t0 = Date.now();
            const same = await screens.after(a.seq, 150);
            assert.ok(Date.now() - t0 >= 100);
            assert.equal(same.seq, a.seq);
            screens.stop();
            //  started again, it goes on from where it was
            const again = new ScreenPrograms(config.sites, config.folders, config.dataDir);
            const next = again.after(0, 5000);
            await again.start();
            const b = (await next).screens[0] as { values: { show: string; line: string } };
            assert.equal(b.values.show, 'Two');
            assert.match(b.values.line, /TO 8001$/);
            again.stop();
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('is a .wasm file in one of its folders', () => {
        const base = { name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'programs', path: tmpdir() }] };
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'w', kind: 'screen', program: 'elsewhere/x.wasm' }] }), /\.wasm file in one of the node's folders/);
        assert.throws(() => makeConfig({ ...base, sites: [{ name: 'w', kind: 'screen', program: 'programs/x.js' }] }), /\.wasm file/);
    });
});
