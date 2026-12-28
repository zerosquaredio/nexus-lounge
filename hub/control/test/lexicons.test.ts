import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimsOf } from '../src/member_assets.ts';
import { parseReport } from '../src/presence.ts';
import { checkDef, checkInput, lexicons } from './lexicon_check.ts';

const Ana = 'did:plc:anaanaanaanaanaanaanaana';

test("a board's report as the fork makes it, with a portrait, is the protocol's and the hub's", () => {
    //  core/atproto/hub_presence.js memberEntry() and portraits.js claimOf()
    const report = {
        bbs: 'coolbbs',
        signOn: true,
        members: [
            {
                did: Ana,
                name: 'ana',
                memberSince: '2026-01-01T00:00:00.000Z',
                online: true,
                assets: [
                    {
                        slot: 'portrait',
                        available: 'on-leaf',
                        description: { short: 'Neon visor' },
                        credit: { author: 'zero' },
                        versions: [{ form: 'ansi', sha256: 'a'.repeat(64), size: 1200, mediaType: 'text/x-ansi' }],
                    },
                ],
            },
            { user: 'bob', name: 'bob', memberSince: '2026-02-01T00:00:00.000Z', online: false },
        ],
    };
    checkInput('nexus.cyberspace.board.reportPresence', report);
    assert.equal(parseReport(report).members.length, 2);
    assert.equal(claimsOf(report).claims.length, 1);
    assert.throws(() => checkInput('nexus.cyberspace.board.reportPresence', { bbs: 'coolbbs' }), /members/);
});

test('what the map page says, as the space protocol says it', () => {
    //  map_page.ts's send(): moving, using, and which board is open
    checkDef('nexus.cyberspace.space.go', { $type: 'nexus.cyberspace.space.go', exit: 'north' });
    checkDef('nexus.cyberspace.space.approach', { near: null });
    checkDef('nexus.cyberspace.space.walk', { x: 1.5, z: -2.25 });
    checkDef('nexus.cyberspace.space.head', { x: 0.71, y: 0, z: -0.71, run: true });
    checkDef('nexus.cyberspace.space.stop', {});
    checkDef('nexus.cyberspace.space.jump', {});
    checkDef('nexus.cyberspace.space.express', { face: 'happy' });
    checkDef('nexus.cyberspace.space.express', { emoji: '👍' });
    checkDef('nexus.cyberspace.space.hold', { thing: 'built:i15', at: { x: 1.25, y: 0.5, z: -2 } });
    checkDef('nexus.cyberspace.space.use', { object: 'object:coolbbs:berlin', action: 'reset', args: {} });
    checkDef('nexus.cyberspace.space.at', { place: 'leaf:coolbbs' });
    checkDef('nexus.cyberspace.space.using', { thing: 'built:i15' });
    checkDef('nexus.cyberspace.space.using', { thing: null });
    assert.throws(() => checkDef('nexus.cyberspace.space.use', { object: 'x' }), /action/);
});

test('every protocol lexicon loads, and the copy matches the vision repo where it is beside this one', () => {
    for (const id of [
        'nexus.cyberspace.leaf.getFile',
        'nexus.cyberspace.board.reportPresence',
        'nexus.cyberspace.node.listFiles',
        'nexus.cyberspace.space.snapshot',
    ]) {
        assert.ok(lexicons.getDef(id), id);
    }
    const here = join(import.meta.dirname, '..', 'lexicons', 'nexus', 'cyberspace');
    const vision = join(import.meta.dirname, '..', '..', '..', '..', 'cyberspace-framework', 'lexicons', 'nexus', 'cyberspace');
    if (!existsSync(vision)) {
        return;
    }
    for (const group of ['board', 'node', 'space']) {
        for (const file of readdirSync(join(here, group))) {
            //  line endings aside: a checkout may have made them CRLF
            const read = (dir: string) => readFileSync(join(dir, group, file), 'utf8').replace(/\r\n/g, '\n');
            assert.equal(
                read(here),
                read(vision),
                `${group}/${file}: run scripts/sync_lexicons.sh`
            );
        }
    }
});
