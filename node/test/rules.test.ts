//  Who may read a node's folders (resource_node.md §4), for now: anyone
//  signed in to the hub, or people by DID; each file says whom it's for
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { forOf, makeConfig } from '../src/config.ts';

const Owner = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';

describe("a node's rules", () => {
    const base = { name: 'anasnode', domain: 'hub.test', owner: Owner, folders: [{ name: 'music', path: tmpdir() }, { name: 'private', path: tmpdir() }] };

    it("say whom each file is for: its owner, and whoever may read its folder", () => {
        const c = makeConfig({ ...base, rules: [{ who: 'anyone', resource: 'folder:music', do: ['read'] }, { who: [Ben, Ben], resource: 'folder:music', do: ['read'] }] });
        assert.deepEqual(forOf(c, 'music/a.opus'), [Owner, 'anyone', Ben]);
        assert.deepEqual(forOf(c, 'private/diary.txt'), [Owner]);
    });

    it('are checked: a folder of its own, reading only, anyone or DIDs', () => {
        assert.throws(() => makeConfig({ ...base, rules: [{ who: 'anyone', resource: 'folder:elsewhere', do: ['read'] }] }), /one of the node's folders/);
        assert.throws(() => makeConfig({ ...base, rules: [{ who: 'anyone', resource: 'folder:music', do: ['write'] }] }), /only allow \["read"\]/);
        assert.throws(() => makeConfig({ ...base, rules: [{ who: ['ben'], resource: 'folder:music', do: ['read'] }] }), /"anyone" or a list of people's DIDs/);
    });
});
