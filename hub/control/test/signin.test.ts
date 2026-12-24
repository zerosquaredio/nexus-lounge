//  Who signed in (signin.ts): the account's own handle, never the typed one,
//  and only for the browser that began it

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/config.ts';
import { Groups } from '../src/groups.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { SignIn } from '../src/signin.ts';

const Owner = 'did:plc:owner';
const Other = 'did:plc:other';

function made(handles: Record<string, string>) {
    const config = makeConfig({ domain: 'hub.test', admins: { root: 'owner.example' } });
    const registry = new Registry(':memory:', config.registration);
    const signin = new SignIn(registry.db, config);
    const profiles = new Profiles(registry.db);
    const groups = new Groups({ db: registry.db, config });
    let state = '';
    let as = Other;
    signin.client = Promise.resolve({
        async authorize(_who: string, o: { state: string }) {
            state = o.state;
            return new URL('https://pds.example/approve');
        },
        async callback() {
            return { session: { did: as, async signOut() {} }, state };
        },
        identityResolver: {
            async resolve(did: string) {
                if (!(did in handles)) {
                    throw new Error('no answer');
                }
                return { did, handle: handles[did]! };
            },
        },
    } as never);
    return { signin, profiles, groups, registry, approveAs: (did: string) => (as = did) };
}

describe('signing in', () => {
    it("typing the admin's handle and approving as someone else makes no admin", async () => {
        const { signin, profiles, groups } = made({ [Other]: 'other.example' });
        await signin.start('owner.example', 'secret');
        const who = await signin.finish(new URLSearchParams(), 'secret');
        assert.deepEqual(who, { did: Other, handle: 'other.example' });
        profiles.signedIn(who);
        assert.equal(groups.isRoot(Other), false);
    });

    it('is only for the browser that began it', async () => {
        const { signin } = made({ [Other]: 'other.example' });
        await signin.start('other.example', 'secret');
        await assert.rejects(signin.finish(new URLSearchParams(), 'another'), /did not begin/);
        await assert.rejects(signin.finish(new URLSearchParams(), undefined), /did not begin/);
    });

    it("has no handle when it doesn't check out or can't be asked", async () => {
        const { signin, approveAs } = made({ [Other]: 'handle.invalid' });
        await signin.startAt('https://pds.example', 's');
        assert.equal((await signin.finish(new URLSearchParams(), 's')).handle, null);
        approveAs(Owner);
        assert.equal((await signin.finish(new URLSearchParams(), 's')).handle, null);
    });

    it('asks again for handles kept, forgetting false ones and leaving those not answered', async () => {
        const { signin, profiles, groups } = made({ [Other]: 'other.example' });
        profiles.signedIn({ did: Other, handle: 'owner.example' });
        assert.equal(groups.isRoot(Other), true, 'as before this was checked');
        profiles.signedIn({ did: Owner, handle: 'silent.example' });
        assert.equal(await signin.recheckHandles(), 1);
        assert.equal(groups.isRoot(Other), false);
        assert.equal(profiles.get(Other)?.handle, 'other.example');
        assert.equal(profiles.get(Owner)?.handle, 'silent.example');
    });

    it("gives a handle to one account: whoever had it before hasn't", () => {
        const { profiles } = made({});
        profiles.signedIn({ did: Other, handle: 'owner.example' });
        profiles.signedIn({ did: Owner, handle: 'Owner.example' });
        assert.equal(profiles.get(Other)?.handle, null);
    });
});
