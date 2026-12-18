import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkHubWide, limitText, limitWord, powersOf, within } from '../src/hub_powers.ts';

const Day = 86_400_000;

describe("who may act on the whole hub (H48 step 3)", () => {
    it('defaults to the moderators group, kicking, banning a week, silencing for good', () => {
        assert.deepEqual(checkHubWide(undefined, 'mods'), [{ title: 'moderator', who: ['group:mods'], kick: true, ban: '7d', silence: 'forever' }]);
        assert.deepEqual(checkHubWide(null, 'helpers')[0]!.who, ['group:helpers']);
    });

    it('checks what hub.json gives', () => {
        const ok = checkHubWide([{ title: 'sysop', who: ['board:coolbbs/sysop'], kick: true, ban: '1d' }], 'mods');
        assert.deepEqual(ok, [{ title: 'sysop', who: ['board:coolbbs/sysop'], kick: true, ban: '1d', silence: false }]);
        for (const [bad, said] of [
            [{}, /names at least one|sets of people/],
            [[{ who: [] }], /at least one/],
            [[{ who: ['group:x'], ban: 'soon' }], /longest it may last/],
            [[{ who: ['group:x'], kick: 'yes' }], /kick is true or false/],
            [[{ who: ['group:x'], mute: true }], /"mute" isn't a setting/],
            [[{ who: ['group:x'], title: '<b>' }], /title/],
            [[{ who: ['list:at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.bsky.graph.list/3kabc'] }], /Bluesky list/],
        ] as [unknown, RegExp][]) {
            assert.throws(() => checkHubWide(bad, 'mods'), said);
        }
    });

    it('gives someone in several sets all of them, the longest of each', () => {
        const entries = checkHubWide(
            [
                { title: 'staff', who: ['group:a'], kick: true, ban: '1d' },
                { title: 'keeper', who: ['group:b'], silence: '1h', ban: '7d' },
                { title: 'other', who: ['group:c'], ban: 'forever' },
            ],
            'mods'
        );
        const as = (groups: string[]) => powersOf(entries, sets => sets.some(s => groups.includes(s)));
        assert.deepEqual(as(['group:a', 'group:b']), { title: 'staff', kick: true, ban: 7 * Day, silence: 3_600_000 });
        assert.equal(as(['group:a', 'group:c'])!.ban, null, 'for good');
        assert.equal(as(['group:z']), null);
        assert.equal(powersOf(checkHubWide([{ who: ['group:a'] }], 'mods'), () => true), null, 'nothing given: no powers');
    });

    it('measures a time against a limit, and says limits', () => {
        assert.equal(within(Day, Day), true);
        assert.equal(within(Day, 2 * Day), false);
        assert.equal(within(Day, null), false, 'for good is past any time');
        assert.equal(within(null, null), true);
        assert.equal(within(undefined, 60_000), false);
        assert.deepEqual([limitText(7 * Day), limitText(Day), limitText(3_600_000), limitText(12 * 3_600_000), limitText(null)], ['a week', 'a day', 'an hour', '12 hours', 'for good']);
        assert.deepEqual([limitWord(7 * Day), limitWord(3_600_000), limitWord(30 * 60_000), limitWord(null)], ['7d', '1h', '30m', 'forever']);
    });
});
