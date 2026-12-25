//  A node set up from the hub's two files (setup.ts)

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ConfigFile } from '../src/config_file.ts';
import { setUp, SetupError } from '../src/setup.ts';

const Token = `hub_${'a1B2'.repeat(10)}`;
const Given = { name: 'anasnode', domain: 'hub.example', owner: 'did:plc:anaanaanaanaanaanaanaana', folders: [{ name: 'art', path: 'D:/Art' }], direct: { tokenFile: 'node-token.txt' } };

describe('setting a node up from the files the hub gave', () => {
    let dir = '';
    const asked = (more = {}) => ({ data: join(dir, 'data'), config: join(dir, 'node.json'), token: join(dir, 'node-token.txt'), folder: join(dir, 'My Files'), home: join(dir, 'home'), portFree: async () => true, ...more });
    const give = (config: unknown, token = Token) => {
        writeFileSync(join(dir, 'node.json'), JSON.stringify(config));
        writeFileSync(join(dir, 'node-token.txt'), `${token}\r\n`);
    };
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'node-setup-'));
        give(Given);
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('writes a config the node starts with, for the folder chosen', async () => {
        const done = await setUp(asked({ drive: 'n' }));
        assert.deepEqual([done.name, done.domain], ['anasnode', 'hub.example']);
        const c = new ConfigFile(join(dir, 'data', 'node.json')).read();
        assert.deepEqual(c.folders.map(f => f.name), ['My Files']);
        assert.ok(existsSync(join(dir, 'My Files')), 'a new folder is made');
        assert.equal(readFileSync(c.direct!.tokenFile, 'utf8').trim(), Token);
        assert.equal(c.direct!.hub, 'https://hub.example');
        assert.equal(c.settingsPort, 8831);
        assert.deepEqual(readFileSync(join(dir, 'data', 'drive.txt'), 'utf8').split('\n').slice(0, 2), ['N', join(dir, 'My Files')]);
    });

    it('takes nothing else from the file: no sharing, sites, programs or folders', async () => {
        give({ ...Given, rules: [{ who: 'anyone', resource: 'folder:My Files', do: ['read'] }], inbox: 'My Files', sites: [{ name: 'x', kind: 'feed', url: 'https://x.example/' }], dataDir: 'C:/elsewhere' });
        await setUp(asked());
        const raw = new ConfigFile(join(dir, 'data', 'node.json')).raw();
        assert.deepEqual(Object.keys(raw).sort(), ['direct', 'domain', 'folders', 'name', 'owner']);
    });

    it('uses another port for the settings page where one node runs already', async () => {
        assert.equal((await setUp(asked({ portFree: async (p: number) => p > 8832 }))).settingsPort, 8833);
    });

    it('changes nothing when only checking', async () => {
        await setUp(asked({ check: true }));
        assert.ok(!existsSync(join(dir, 'data')) && !existsSync(join(dir, 'My Files')));
    });

    it('says what is wrong, and leaves a node that is set up alone', async () => {
        const wrong = (more: object, why: RegExp) => assert.rejects(setUp(asked(more)), (e: Error) => e instanceof SetupError && why.test(e.message));
        await wrong({ token: join(dir, 'none.txt') }, /There’s no node-token\.txt/);
        await wrong({ config: join(dir, 'node-token.txt') }, /isn’t the node\.json/);
        await wrong({ token: join(dir, 'node.json') }, /isn’t the token/);
        await wrong({ drive: 'C' }, /drive letter/);
        mkdirSync(join(dir, 'home'));
        await wrong({ folder: join(dir, 'home') }, /whole home folder/);
        await wrong({ folder: dir }, /home folder|own files/);
        give({ ...Given, owner: 'ana' });
        await wrong({}, /owner is your DID/);
        give(Given);
        await setUp(asked());
        await wrong({}, /set up here already/);
    });
});
