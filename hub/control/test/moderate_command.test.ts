import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findNamed, parseModerate } from '../src/moderate_command.ts';

const people = [
    { id: 'person:did:plc:bob', label: '@bob.test' },
    { id: 'person:did:plc:bobvia', label: 'bob via coolbbs' },
];
const known = (h: string) => ('cara.test' === h ? 'did:plc:cara' : null);

describe('moderation typed in Resonite\'s words (H48)', () => {
    it('finds the longest name that starts what was typed, with or without the @', () => {
        assert.equal(findNamed(people, 'bob via coolbbs 1h')!.person.id, 'person:did:plc:bobvia');
        assert.deepEqual(findNamed(people, 'Bob.test spam'), { person: people[0], rest: 'spam' });
        assert.equal(findNamed(people, 'bobby'), null);
    });

    it('reads a name, then for a ban or a silence a time and why', () => {
        assert.deepEqual(parseModerate('ban', '@bob.test 7d spam in #trade', people, known), {
            verb: 'ban',
            person: 'person:did:plc:bob',
            forText: '7d',
            reason: 'spam in #trade',
        });
        assert.deepEqual(parseModerate('silence', 'bob.test noise', people, known), { verb: 'silence', person: 'person:did:plc:bob', forText: null, reason: 'noise' });
        assert.equal((parseModerate('ban', 'bob.test FOREVER', people, known) as { forText: string }).forText, 'forever');
        //  someone not here: by DID, or a handle the hub knows
        assert.equal((parseModerate('unban', 'did:plc:zed', people, known) as { person: string }).person, 'person:did:plc:zed');
        assert.equal((parseModerate('unban', '@cara.test', people, known) as { person: string }).person, 'person:did:plc:cara');
        assert.match((parseModerate('unban', '@dan.test', people, known) as { error: string }).error, /doesn't know that handle/);
    });

    it('refuses what it cannot read', () => {
        assert.match((parseModerate('kick', '', people, known) as { error: string }).error, /^\/kick NAME/);
        assert.match((parseModerate('kick', 'nobody', people, known) as { error: string }).error, /Nobody here is called nobody/);
        assert.ok('error' in parseModerate('kick', 'bob.test now', people, known), 'kick takes nothing after the name');
        assert.ok('error' in parseModerate('respawn', 'bob.test 1h', people, known));
    });
});
