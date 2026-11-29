import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Chat } from '../src/chat.ts';
import { makeConfig } from '../src/config.ts';
import { buildState, Live, type LiveState } from '../src/live.ts';
import { Presence } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { World } from '../src/world.ts';
import { Moderation } from '../src/moderation.ts';
import { createSite } from '../src/site.ts';
import { OtherSysopDid, SysopDid } from './helpers.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;
const Since = '2026-01-01T00:00:00.000Z';

function setup() {
    const config = makeConfig({
        domain: 'hub.test',
        database: ':memory:',
        site: { publicUrl: 'https://hub.test' },
        space: {
            enabled: true,
            join: 'anyone',
            chat: { enabled: true },
            live: { enabled: true },
            places: [
                { id: 'entry', title: 'The Entryway', description: 'A wide hall.', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                { id: 'garden', title: 'The Garden' },
            ],
            channels: [{ room: '#trade', title: 'Trading' }],
        },
    });
    const registry = new Registry(':memory:', config.registration);
    registry.add('coolbbs', SysopDid, null, { web: 8080, ws: 8810 });
    registry.proxyOpened('coolbbs', 'web', null);
    const profiles = new Profiles(registry.db);
    const presence = new Presence(registry, config, profiles);
    for (const [did, handle] of [
        [Ana, 'ana.example'],
        [Ben, 'ben.example'],
    ] as const) {
        profiles.signedIn({ did, handle });
        profiles.setPresence(did, true);
    }
    const world = new World(config);
    const chat = { present: () => [] } as unknown as Chat;
    const sources = { config, registry, presence, profiles, chat, world };
    return { config, registry, profiles, presence, world, sources };
}

//  a stand-in for a viewer's socket
function peer() {
    const sent: Record<string, unknown>[] = [];
    return {
        sent,
        open: true,
        send(text: string) {
            sent.push(JSON.parse(text) as Record<string, unknown>);
            return true;
        },
        close() {},
        onClose() {},
        onText() {},
        backlog: () => 0,
    };
}

describe('places in the live model', () => {
    it('sends the places, the channels, and who stands where, together by place', () => {
        const { world, sources } = setup();
        world.enter(Ana);
        world.enter(Ben);
        world.go(Ben, 'north');
        const state = buildState(sources);
        const zones = state.entities.filter(e => 'zone' === e.type);
        assert.deepEqual(
            zones.map(z => ['zone' === z.type && [z.id, z.title, z.room, z.entry, z.exits]]),
            [
                [['zone:entry', 'The Entryway', '#space', true, [{ name: 'north', to: 'zone:garden' }]]],
                [['zone:garden', 'The Garden', '#p-garden', false, [{ name: 'south', to: 'zone:entry' }]]],
            ]
        );
        assert.deepEqual(
            state.entities.filter(e => 'room' === e.type),
            [{ id: 'room:#trade', type: 'room', name: '#trade', title: 'Trading' }],
            'the channels; no presence in them'
        );
        assert.equal((state.entities.find(e => 'leaf:coolbbs' === e.id) as { zone?: string }).zone, 'zone:entry');
        assert.deepEqual(
            state.presence.map(p => [p.person, p.place, p.source, p.near]),
            [
                [`person:${Ana}`, 'zone:entry', 'world', null],
                [`person:${Ben}`, 'zone:garden', 'world', 'exit:south'],
            ]
        );
        assert.deepEqual(state.groups, [
            { id: 'group:zone:entry', place: 'zone:entry', members: [`person:${Ana}`] },
            { id: 'group:zone:garden', place: 'zone:garden', members: [`person:${Ben}`] },
        ]);
    });

    it('leaves out where someone stands who keeps their presence off', () => {
        const { world, sources, profiles } = setup();
        profiles.setPresence(Ben, false);
        world.enter(Ben);
        assert.equal(JSON.stringify(buildState(sources)).includes(Ben), false);
    });

    it('moves a viewer by their word, answers what it cannot do, and tells everyone who moved', () => {
        const { world, sources } = setup();
        const live = new Live(sources, { sessionValid: () => true });
        const ana = peer();
        const ben = peer();
        const viewer = (did: string, p: ReturnType<typeof peer>) => ({
            you: `person:${did}`,
            did,
            bbs: null,
            actor: did,
            allowed: () => true,
            why: () => '',
            muter: did,
            view: { entities: [], presence: [], groups: [], links: [] } as LiveState,
            peer: p,
            at: null,
            atSince: '',
            acted: 0,
            said: [],
        });
        const va = viewer(Ana, ana);
        live.viewers.add(va as never);
        live.viewers.add(viewer(Ben, ben) as never);
        world.enter(Ana);
        world.enter(Ben);
        const say = (text: unknown) => live.hear(va as never, JSON.stringify(text));

        say({ $type: 'nexus.cyberspace.dev.space.go', exit: 'west' });
        assert.match(String(ana.sent.at(-1)?.text), /no exit called west/);
        assert.equal(ana.sent.at(-1)?.$type, 'nexus.cyberspace.dev.space.notice');
        assert.equal(ben.sent.some(m => String(m.$type).endsWith('.notice')), false, 'to her alone');

        say({ $type: 'nexus.cyberspace.dev.space.approach', near: `person:${Ben}` });
        assert.equal(world.where.get(Ana)?.near, `person:${Ben}`);
        say({ $type: 'nexus.cyberspace.dev.space.approach', near: 'leaf:coolbbs' });
        assert.equal(world.where.get(Ana)?.near, 'leaf:coolbbs', 'the board, in the entryway');

        say({ $type: 'nexus.cyberspace.dev.space.go', exit: 'north' });
        const moved = ben.sent.filter(m => String(m.$type).endsWith('.moved')).at(-1);
        assert.deepEqual(
            { person: moved?.person, from: moved?.from, to: moved?.to, exit: moved?.exit },
            {
                person: `person:${Ana}`,
                from: { zone: 'zone:entry', near: 'leaf:coolbbs' },
                to: { zone: 'zone:garden', near: 'exit:south' },
                exit: 'north',
            }
        );
        say({ $type: 'nexus.cyberspace.dev.space.approach', near: 'leaf:coolbbs' });
        assert.match(String(ana.sent.at(-1)?.text), /isn't here/, 'the board is in the entryway, not the garden');

        world.move(Ana, 'entry', null, 'admin');
        assert.match(String(ana.sent.find(m => /moderator moved you to The Entryway/.test(String(m.text)))?.text), /moved you/);
    });
});

describe("the admin's moves", () => {
    it('are left in the log by the command line, and carried out by the running hub', async () => {
        const { config, registry, world } = setup();
        const chat = {
            rooms: [] as string[], bind() {}, present: () => [], connected: () => [], sweep() {}, recent: () => [],
            roomsOf: () => [], relocate() {}, activeAt: () => null, connections: () => 0,
        };
        const signin = {
            async start() { return ''; }, async finish() { throw new Error('unused'); }, createSession() { return ''; },
            session: () => null, endSession() {},
        };
        const logs: string[] = [];
        const site = createSite({ config, registry, signin: signin as never, chat: chat as never, world, log: l => logs.push(l) });
        await new Promise<void>(r => site.listen(0, '127.0.0.1', () => r()));
        try {
            world.enter(Ana);
            const moderation = new Moderation(registry.db);
            moderation.requestMove(Ana, 'garden', null);
            moderation.requestMove(Ben, 'garden', null);
            for (let i = 0; i < 40 && world.where.get(Ana)?.place !== 'garden'; i++) {
                await new Promise(r => setTimeout(r, 100));
            }
            assert.equal(world.where.get(Ana)?.place, 'garden');
            assert.ok(logs.some(l => l.includes(`the admin moved ${Ana} to garden`)));
            assert.ok(logs.some(l => l.includes(`the admin moved ${Ben}: not done`)), 'not in the world');
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });
});
