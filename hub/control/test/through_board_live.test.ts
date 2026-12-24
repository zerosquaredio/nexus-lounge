//  What someone does over a board's live stream is done as through that
//  board (through_board.ts); the rounds it leads to are the hub's own

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Live } from '../src/live.ts';
import { boardActedThrough, throughBoard } from '../src/through_board.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

describe('through a board, live', () => {
    const asViewer = (Live.prototype as unknown as { asViewer: (v: object, fn: () => unknown) => unknown }).asViewer;

    it("marks what a door's viewer does, not what one on the hub's own page does", () => {
        const now = () => boardActedThrough(Ana);
        assert.equal(asViewer({ actor: Ana, bbs: 'coolbbs' }, now), 'coolbbs');
        assert.equal(asViewer({ actor: Ana, bbs: null }, now), null);
    });

    it("works a round out as the hub's own, whoever's act led to it", () => {
        let seen: string | null = 'not run';
        const live = { round: () => (seen = boardActedThrough(Ana)) };
        throughBoard(Ana, 'coolbbs', () => Live.prototype.tick.call(live as never));
        assert.equal(seen, null);
    });

    it("lets a board's sysop use its own things through it, not another board's; nor the hub's as its admin", () => {
        const live = {
            sources: {
                registry: { get: (name: string) => ({ name, sysopDid: Ana }) },
                admin: (did: string) => !boardActedThrough(did),
            },
        };
        const may = (owner: string) => (Live.prototype.mayUse as (...a: unknown[]) => string | null).call(live, Ana, { owner, title: 'the pond', id: 'object:x' }, 'owner');
        assert.equal(may('leaf:coolbbs'), null);
        assert.equal(may('hub'), null);
        throughBoard(Ana, 'coolbbs', () => {
            assert.equal(may('leaf:coolbbs'), null);
            assert.match(may('leaf:otherbbs')!, /Only the owner/);
            assert.match(may('hub')!, /Only the owner/);
        });
    });
});
