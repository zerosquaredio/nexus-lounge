//  Someone's sound off (sound_bans.ts, build_voice.md §2f part 4)

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Registry } from '../src/registry.ts';
import { SoundBans, soundBanText } from '../src/sound_bans.ts';
import { draftConfig } from './helpers.ts';

describe("turning someone's sound off", () => {
    const made = () => {
        let t = Date.parse('2026-12-16T12:00:00Z');
        const registry = new Registry(':memory:', draftConfig({ domain: 'hub.test' }).registration);
        return { bans: new SoundBans(registry.db, () => t), later: (ms: number) => (t += ms) };
    };
    const ana = { did: 'did:plc:ana', label: '@ana.test' };
    const ben = 'did:plc:ben';
    //  Ana owns the workshop and the garden
    const owns = (owner: string, place: string) => 'did:plc:ana' === owner && ['workshop', 'garden'].includes(place);

    it('keeps it to one place, an owner\'s places, or the hub', () => {
        const { bans } = made();
        assert.equal(bans.of(ben, 'workshop', owns), null);
        bans.ban(ben, 'place', { place: 'workshop' }, ana, null, 'music');
        assert.equal(bans.of(ben, 'workshop', owns)!.reason, 'music');
        assert.equal(bans.of(ben, 'garden', owns), null);
        bans.ban(ben, 'owner', { owner: ana.did }, ana, null);
        assert.equal(bans.of(ben, 'garden', owns)!.scope, 'owner');
        assert.equal(bans.of(ben, 'entry', owns), null, 'not hers');
        bans.ban(ben, 'hub', {}, ana, null);
        assert.equal(bans.of(ben, 'entry', owns)!.scope, 'hub');
        assert.equal(bans.of(ben, 'workshop', owns)!.scope, 'hub', "the hub's first");
        assert.throws(() => bans.ban(ben, 'place', {}, ana, null), /needs its place/);
    });

    it('replaces one like it, lifts, and ends by itself', () => {
        const { bans, later } = made();
        const first = bans.ban(ben, 'place', { place: 'workshop' }, ana, null);
        const second = bans.ban(ben, 'place', { place: 'workshop' }, ana, 3_600_000);
        assert.deepEqual(bans.active(ben).map(b => b.id), [second.id]);
        assert.equal(bans.lift(first.id), false, 'already replaced');
        later(3_600_000);
        assert.equal(bans.of(ben, 'workshop', owns), null);
        const third = bans.ban(ben, 'place', { place: 'workshop' }, ana, null);
        assert.equal(bans.lift(third.id), true);
        assert.equal(bans.of(ben, 'workshop', owns), null);
    });

    it('tells them where, until when, by whom and why', () => {
        const { bans } = made();
        const b = bans.ban(ben, 'place', { place: 'workshop' }, ana, 3_600_000, 'loud\nmusic');
        assert.equal(soundBanText(b, 'The Workshop'), "You can't be heard in The Workshop until 2026-12-16 13:00 UTC: @ana.test turned your sound off there (loud music). You can still listen, and type.");
        assert.equal(soundBanText(bans.ban(ben, 'owner', { owner: ana.did }, ana, null), 'The Garden'), "You can't be heard in The Garden: @ana.test turned your sound off in their places. You can still listen, and type.");
        assert.equal(soundBanText(bans.ban(ben, 'hub', {}, ana, null), 'x'), "You can't be heard on this hub: its moderators turned your sound off. You can still listen, and type.");
    });
});
