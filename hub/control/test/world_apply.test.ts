//  hubctl world apply (build_building.md step 10f): building as the hub
//  from a file of edits, as the Workshop is made

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../src/cli.ts';
import { Registry } from '../src/registry.ts';
import { makeConfig } from '../src/config.ts';
import { WorldStore } from '../src/world_store.ts';

describe('hubctl world apply', () => {
    let dir: string;
    let configFile: string;
    let out: string[];
    const log = console.log;
    const cli = (...args: string[]) => run(['--config', configFile, ...args]);
    const places = [
        { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
        { id: 'garden', title: 'The Garden', size: [12, 8] },
    ];

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'hub-apply-'));
        configFile = join(dir, 'hub.json');
        writeFileSync(configFile, JSON.stringify({ domain: 'hub.test', database: join(dir, 'hub.db'), space: { enabled: true, places } }));
        out = [];
        console.log = (...args: unknown[]) => void out.push(args.join(' '));
    });
    afterEach(() => {
        console.log = log;
        rmSync(dir, { recursive: true, force: true });
    });

    it('makes the Workshop, saying each edit, and that a restart takes the new place up', async () => {
        await cli('world', 'apply', fileURLToPath(new URL('../examples/workshop.json', import.meta.url)));
        assert.match(out.at(-1)!, /All 50 edits made\. Restart the hub/);
        assert.match(out[0]!, /^1\. You dig east: The Workshop/);
        const config = makeConfig({ domain: 'hub.test', database: join(dir, 'hub.db'), space: { enabled: true, places } });
        const registry = new Registry(join(dir, 'hub.db'), config.registration);
        try {
            const store = new WorldStore(registry.db);
            assert.equal(store.instances('workshop').length, 19);
            assert.ok(store.history('workshop').length > 0, 'kept as versions, by the hub');
        } finally {
            registry.close();
        }
    });

    it('stops at an edit refused, saying which and why', async () => {
        const bad = join(dir, 'bad.json');
        writeFileSync(bad, JSON.stringify({ edits: [{ in: 'garden', op: 'make', kind: 'seat', title: 'bench' }, { op: 'make', kind: 'throne' }, { op: 'make', kind: 'light' }] }));
        await assert.rejects(cli('world', 'apply', bad), /1 of 3 edits made; then edit 2 \(make\): There's no kind "throne"/);
        writeFileSync(bad, '{ "edit": [] }');
        await assert.rejects(cli('world', 'apply', bad), /must hold \{ "edits"/);
        await assert.rejects(cli('world', 'apply', join(dir, 'missing.json')), /Can't read/);
    });
});
