//  The record names (record_names.md): drafts under any prefix but the
//  final one, final names under it

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/config.ts';
import { collections } from '../src/directory.ts';
import { hubAccountScope } from '../src/hub_account.ts';
import { recordNames } from '../src/nsids.ts';

describe('record names', () => {
    it('are the drafts as before under the draft prefix', () => {
        assert.deepEqual(recordNames('nexus.cyberspace.dev'), {
            listing: 'nexus.cyberspace.dev.leaf.listing',
            status: 'nexus.cyberspace.dev.leaf.status',
            observedStatus: 'nexus.cyberspace.dev.hub.observedStatus',
            asset: 'nexus.cyberspace.dev.asset.item',
            catalogue: 'nexus.cyberspace.dev.asset.catalogue',
            object: 'nexus.cyberspace.dev.object',
            place: 'nexus.cyberspace.dev.world.place',
            manifest: 'nexus.cyberspace.dev.leaf.manifest',
            space: 'nexus.cyberspace.dev.space',
        });
        assert.equal(recordNames('x.test').object, 'x.test.object');
    });

    it('are final under nexus.cyberspace, live objects in the world group', () => {
        const names = recordNames('nexus.cyberspace');
        assert.equal(names.listing, 'nexus.cyberspace.leaf.listing');
        assert.equal(names.observedStatus, 'nexus.cyberspace.hub.observedStatus');
        assert.equal(names.object, 'nexus.cyberspace.world.object');
        assert.equal(names.place, 'nexus.cyberspace.world.place');
        assert.equal(names.manifest, 'nexus.cyberspace.leaf.manifest');
        assert.equal(names.space, 'nexus.cyberspace.space');
        const config = makeConfig({ domain: 'hub.test', database: ':memory:', directory: { nsidPrefix: 'nexus.cyberspace' } });
        assert.equal(collections(config).object, 'nexus.cyberspace.world.object');
    });

    it("has the hub's account ask for its permission set on the final names, the default; the one type on the drafts", () => {
        const draft = makeConfig({ domain: 'hub.test', database: ':memory:', directory: { nsidPrefix: 'nexus.cyberspace.dev' } });
        assert.equal(hubAccountScope(draft), 'atproto repo:nexus.cyberspace.dev.hub.observedStatus');
        const final = makeConfig({ domain: 'hub.test', database: ':memory:' });
        assert.equal(final.directory.nsidPrefix, 'nexus.cyberspace');
        assert.equal(hubAccountScope(final), 'atproto include:nexus.cyberspace.authHub');
    });
});
