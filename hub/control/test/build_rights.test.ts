import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BuildRights, setsFromText } from '../src/build_rights.ts';
import { makeConfig } from '../src/config.ts';
import type { GroupPerson, GroupSet } from '../src/groups.ts';
import { Registry } from '../src/registry.ts';
import { boardActedThrough, notThroughBoard, throughBoard } from '../src/through_board.ts';
import { placesOf } from '../src/world.ts';
import { WorldStore } from '../src/world_store.ts';

const Admin = 'did:plc:adminadminadminadminadmi';
const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';
const Cal = 'did:plc:cccccccccccccccccccccccc';

const Places = [
    { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
    { id: 'garden', title: 'The Garden', owners: [Ana] },
];
const config = (building: Record<string, unknown> = {}) =>
    makeConfig({ space: { enabled: true, places: Places, building } });

//  sets as the hub's groups would match them, for these tests: people by
//  DID, the signed-in, a hub group of Cal's, and coolbbs's sysop, Ben
function inAny(p: GroupPerson, sets: readonly GroupSet[]): boolean {
    return sets.some(s => {
        switch (s.kind) {
            case 'person':
                return s.did === p.did;
            case 'builtin':
                return 'signed-in' === s.group && !!p.did;
            case 'group':
                return 'trusted' === s.name && Cal === p.did;
            case 'board':
                return 'coolbbs' === s.board && s.sysop && Ben === p.did;
            default:
                return false;
        }
    });
}

function made(building: Record<string, unknown> = {}) {
    const c = config(building);
    const registry = new Registry(':memory:', c.registration);
    const store = new WorldStore(registry.db, () => Date.UTC(2026, 11, 10));
    store.configFor(c);
    return { store, rights: new BuildRights({ store, config: c, inAny, isAdmin: did => Admin === did }) };
}

describe('owners and builders in the settings', () => {
    it("takes them on the hub's places, but never a Bluesky list", () => {
        const places = placesOf(config());
        assert.deepEqual(places[1]!.owners, [Ana]);
        assert.equal(places[0]!.owners, undefined);
        assert.throws(
            () => placesOf(makeConfig({ space: { enabled: true, places: [{ id: 'a', title: 'A', build: ['list:at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.bsky.graph.list/3kabc'] }] } })),
            /Bluesky list can't give power/
        );
        assert.throws(() => placesOf(makeConfig({ space: { enabled: true, places: [{ id: 'a', title: 'A', owners: ['@ana.example'] }] } })), /DID/);
    });

    it('lets the hub say who may be a builder at all, and its limits, each checked', () => {
        assert.deepEqual(config().space.building.builders, ['group:signed-in']);
        assert.equal(config({ limits: { drafts: 5 } }).space.building.limits.thingsPerPlace, 200, 'the other limits kept');
        assert.throws(() => config({ builders: ['list:at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.bsky.graph.list/3kabc'] }), /Bluesky list/);
        assert.throws(() => config({ limits: { editsPerMinute: 0 } }), /editsPerMinute is a whole number, 1 to 1000/);
        //  builders' own looks (looks step d): waiting for a curator, 20 MB each, by default
        const b = config().space.building;
        assert.deepEqual([b.uploads, b.uploadQuota, b.curators], ['approve', 20 * 1024 * 1024, []]);
        assert.throws(() => config({ uploads: 'sometimes' }), /uploads is "off", "approve"/);
        assert.throws(() => config({ uploadQuota: -1 }), /uploadQuota is a whole number of bytes/);
    });
});

describe('who may build where', () => {
    it("the admins own every place; a place's owners own it; a board's sysop owns its rooms", () => {
        const { rights } = made();
        assert.equal(rights.owns({ did: Admin }, 'entry'), true);
        assert.equal(rights.owns({ did: Ana }, 'garden'), true);
        assert.equal(rights.owns({ did: Ana }, 'entry'), false);
        assert.equal(rights.owns({ did: Ben }, 'coolbbs.reading'), true);
        assert.equal(rights.owns({ did: Ana }, 'coolbbs.reading'), false);
        assert.equal(rights.owns({ did: null, bbs: 'coolbbs', user: 'guest' }, 'garden'), false);
        assert.deepEqual(rights.ownedBy({ did: Ana }).map(p => p.id), ['garden']);
        assert.deepEqual(rights.ownedBy({ did: Admin }).map(p => p.id), ['entry', 'garden']);
    });

    it("a hub admin isn't a board's owner; and through a board, one is only what that board is given", () => {
        const { rights } = made();
        assert.equal(rights.owns({ did: Admin }, 'coolbbs.reading'), false, "a board's rooms are its sysop's");
        //  owners by their own name have it on the hub's pages, not through a board
        throughBoard(Ana, 'coolbbs', () => {
            assert.equal(rights.owns({ did: Ana }, 'garden'), false);
            assert.equal(rights.mayBuild({ did: Ana }, 'garden'), false);
            assert.equal(rights.owns({ did: Admin }, 'entry'), true, 'about someone else: as they are');
            assert.equal(notThroughBoard(() => rights.owns({ did: Ana }, 'garden')), true, "the hub's own work");
        });
        //  what a place gives a board holds through that board, not another
        rights.setOwners('garden', ['board:coolbbs/sysop'], Admin);
        assert.equal(throughBoard(Ben, 'coolbbs', () => rights.owns({ did: Ben }, 'garden')), true);
        assert.equal(throughBoard(Ben, 'otherbbs', () => rights.owns({ did: Ben }, 'garden')), false);
        //  and what it gives everyone
        rights.setBuilders('garden', ['group:signed-in'], Admin);
        assert.equal(throughBoard(Cal, 'otherbbs', () => rights.mayBuild({ did: Cal }, 'garden')), true);
    });

    it('is remembered through what an act awaits, and ends with it', async () => {
        const seen = throughBoard(Ana, 'coolbbs', async () => {
            await new Promise(r => setTimeout(r, 5));
            return boardActedThrough(Ana);
        });
        assert.equal(boardActedThrough(Ana), null);
        assert.equal(await seen, 'coolbbs');
        assert.equal(boardActedThrough(Ana), null);
    });

    it("builders are those a place's owners name, and only those the hub lets build", () => {
        const { rights, store } = made({ builders: ['group:trusted'] });
        assert.equal(rights.mayBuild({ did: Cal }, 'garden'), false, 'not named yet');
        assert.equal(rights.setBuilders('garden', ['group:trusted', Ben], Ana), true);
        assert.equal(rights.mayBuild({ did: Cal }, 'garden'), true);
        //  named by the owner, but not one the hub lets build: the owner can't widen the hub's rule
        assert.equal(rights.mayBuild({ did: Ben }, 'garden'), false);
        assert.equal(rights.mayBuild({ did: Ana }, 'garden'), true, 'its owner');
        assert.equal(rights.mayBuild({ did: Cal }, 'entry'), false, 'only where named');
        //  each change a version, and the place otherwise as it was
        assert.equal(store.history('garden')[0]!.note, `builders: group:trusted, ${Ben}`);
        assert.equal(store.history('garden')[0]!.by, Ana);
        assert.deepEqual((store.rawPlaces()[1] as { title: string }).title, 'The Garden');
        assert.equal(rights.setBuilders('garden', ['group:trusted', Ben], Ana), false, 'the same again changes nothing');
        //  none: taken out of the place
        rights.setBuilders('garden', [], Admin);
        assert.equal('build' in (store.rawPlaces()[1] as object), false);
    });

    it("refuses sets it can't use, and places that aren't the hub's", () => {
        const { rights } = made();
        assert.throws(() => rights.setOwners('garden', ['list:at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.bsky.graph.list/3kabc'], Admin), /Bluesky list/);
        assert.throws(() => rights.setOwners('garden', ['nonsense'], Admin), /not a set of people/);
        assert.throws(() => rights.setOwners('coolbbs.reading', [Ana], Admin), /isn't one of the hub's places/);
        assert.equal(rights.setOwners('entry', [Ana, Cal], Admin), true);
        assert.equal(rights.owns({ did: Cal }, 'entry'), true);
    });

    it('reads sets as people write them', () => {
        assert.deepEqual(setsFromText(` ${Ana}, group:trusted\nboard:coolbbs/sysop `), [Ana, 'group:trusted', 'board:coolbbs/sysop']);
        assert.deepEqual(setsFromText('none'), []);
        assert.deepEqual(setsFromText(''), []);
    });
});
