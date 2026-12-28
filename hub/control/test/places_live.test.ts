import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Chat } from '../src/chat.ts';
import { buildState, furnished, Live, type LiveState } from '../src/live.ts';
import { Presence } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { facingOf, World } from '../src/world.ts';
import { Mobs } from '../src/mobs.ts';
import { MobActions } from '../src/object_actions.ts';
import { Moderation } from '../src/moderation.ts';
import { createSite } from '../src/site.ts';
import { OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';
import { checkDef, checkSpace } from './lexicon_check.ts';

const Ana = SysopDid;
const Ben = OtherSysopDid;

function setup() {
    const config = draftConfig({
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
    world.later = (_ms, fn) => fn();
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
            //  as the space protocol's lexicons say
            checkSpace(text);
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
    it("gives a place its own sound where its owners changed it (build_voice.md §2f), as the lexicon says", () => {
        const { world, sources } = setup();
        world.enter(Ana);
        const sound = { volume: 30, off: false, by: '@ana.example', until: '2026-12-16T14:00:00.000Z' };
        const state = buildState({ ...sources, soundOf: (place: string) => ('entry' === place ? sound : null) });
        const [entry, garden] = state.entities.filter(e => 'zone' === e.type) as { sound?: unknown }[];
        assert.deepEqual(entry!.sound, sound);
        assert.equal(garden!.sound, undefined, 'as it is: nothing said');
        checkDef('nexus.cyberspace.space.defs#zone', entry);
        checkDef('nexus.cyberspace.space.defs#zone', { ...entry, sound: { volume: 0, off: true, by: '@ana.example', until: null } });
        assert.throws(() => checkDef('nexus.cyberspace.space.defs#zone', { ...entry, sound: { volume: 140, off: false, by: 'x' } }));
    });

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
        //  where exactly, and each place's layout to draw it by (space.ts)
        assert.deepEqual(
            state.presence.map(p => [p.at, p.from, p.speed]),
            [
                [{ x: 0, y: 0, z: 2.2 }, null, 4],
                [{ x: 0, y: 0, z: 7.8 }, null, 4],
            ]
        );
        const layout = (zones[0] as { layout?: { size: unknown; spots: Record<string, unknown> } }).layout;
        assert.deepEqual(layout?.size, { x: 30, z: 20 });
        assert.deepEqual(layout?.spots['exit:north'], { x: 0, y: 0, z: -9 });
        assert.deepEqual(state.groups, [
            { id: 'group:zone:entry', place: 'zone:entry', members: [`person:${Ana}`] },
            { id: 'group:zone:garden', place: 'zone:garden', members: [`person:${Ben}`] },
        ]);
    });

    it("sends a place's portals, with its board's terminal while the board is online", () => {
        const { world, sources, registry } = setup();
        world.setBoard(
            'coolbbs',
            [
                {
                    id: 'coolbbs.arcade', title: 'The Arcade', description: '', room: '#b-arcade', exits: [{ name: 'out', to: 'entry' }],
                    entry: false, mobs: { visitors: 'own', max: 5 }, size: { x: 30, z: 20 }, spots: {}, owner: 'coolbbs',
                    portals: [{ name: 'mud', title: 'The Old MUD', description: '', board: 'coolbbs' }],
                },
            ],
            'entry',
            'the arcade'
        );
        const zone = () =>
            buildState({ ...sources, webterm: true }).entities.find(e => 'zone:coolbbs.arcade' === e.id) as {
                portals?: { name: string; terminal: string | null }[];
                layout?: { spots: Record<string, unknown> };
            };
        //  always by way of the hub, which checks its room lets them in
        assert.match(zone().portals![0]!.terminal!, /\/signon\/coolbbs\?portal=mud$/);
        assert.ok(zone().layout!.spots['portal:mud'], 'on its wall');
        //  where the board takes sign-on, by way of it, naming the portal
        const signed = buildState({ ...sources, webterm: true, signOn: () => true }).entities.find(
            e => 'zone:coolbbs.arcade' === e.id
        ) as { portals?: { terminal: string | null }[] };
        assert.match(signed.portals![0]!.terminal!, /\/signon\/coolbbs\?portal=mud$/);
        registry.proxyClosed('coolbbs', 'web');
        assert.equal(zone().portals![0]!.terminal, null, 'closed while its board is offline');
    });

    it('leaves out where someone stands who keeps their presence off', () => {
        const { world, sources, profiles } = setup();
        profiles.setPresence(Ben, false);
        world.enter(Ben);
        assert.equal(JSON.stringify(buildState(sources)).includes(Ben), false);
    });

    it('hands a structured edit to the building and answers its sender alone, with the ref it sent (space.edit)', async () => {
        const { sources } = setup();
        const got: unknown[] = [];
        const live = new Live(
            {
                ...sources,
                edit: async (did: string, op: unknown) => {
                    got.push([did, op]);
                    return { ok: true, code: 'build.made', said: 'A stool (i1) now stands in the middle.', ids: ['i1'], build: { mode: 'full' as const, why: 'No room.' } };
                },
                editing: () => ({ space: '1.2', ops: ['make'], kinds: ['seat'] }),
            },
            { sessionValid: () => true }
        );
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
        live.hear(va as never, JSON.stringify({ $type: 'nexus.cyberspace.dev.space.edit', version: 1, ref: 'e1', op: 'make', kind: 'seat', at: { x: 1, z: 2 } }));
        await new Promise(r => setImmediate(r));
        assert.deepEqual(got, [[Ana, { version: 1, op: 'make', kind: 'seat', at: { x: 1, z: 2 } }]], 'the edit as sent, without its type or ref');
        const answer = ana.sent.at(-1)!;
        assert.equal(answer.$type, 'nexus.cyberspace.dev.space.edited');
        assert.deepEqual([answer.ref, answer.ok, answer.code, answer.ids], ['e1', true, 'build.made', ['i1']]);
        assert.equal(ben.sent.length, 0, 'to her alone');
        //  what the edit API takes, as sent on connecting
        checkSpace(JSON.stringify({ $type: 'nexus.cyberspace.dev.space.editing', version: 1, seq: 0, space: '1.2', ops: ['make', 'move'], kinds: ['seat'] }));
        //  someone's build mode, sent to all their streams
        live.building(Ana, () => ({ on: true, mode: 'draft', place: 'zone:garden', drafting: false, said: 'Build mode.' }));
        assert.deepEqual([ana.sent.at(-1)?.$type, ana.sent.at(-1)?.mode], ['nexus.cyberspace.dev.space.building', 'draft']);
        assert.equal(ben.sent.length, 0);
    });

    it('sends a line typed in a place to the browsers of those there, to speak in its voice (space.said, build_voice.md §2e)', () => {
        const { world, sources, profiles, registry } = setup();
        const Cara = 'did:plc:caracaracaracaracaracara';
        profiles.signedIn({ did: Cara, handle: 'cara.example' });
        const live = new Live(sources, { sessionValid: () => true });
        const viewer = (did: string, p: ReturnType<typeof peer>, door = false) => ({
            you: `person:${did}`, did: door ? null : did, bbs: door ? 'coolbbs' : null, actor: did, allowed: () => true, why: () => '', muter: did,
            view: { entities: [], presence: [], groups: [], links: [] } as LiveState, peer: p, at: null, atSince: '', acted: 0, said: [],
        });
        const [ana, ben, cara, door] = [peer(), peer(), peer(), peer()];
        live.viewers.add(viewer(Ana, ana) as never);
        live.viewers.add(viewer(Ben, ben) as never);
        live.viewers.add(viewer(Cara, cara) as never);
        live.viewers.add(viewer(Ben, door, true) as never);
        world.enter(Ana);
        world.enter(Ben);
        world.enter(Cara);
        const voice = { a: 'af_heart', b: 'af_bella', k: 0.6 };
        //  to those standing there by a browser, not the speaker nor a door
        assert.equal(live.said(Ana, 'entry', 'Hello there!', voice), 2);
        const got = ben.sent.at(-1)!;
        assert.deepEqual([got.$type, got.person, got.text, got.voice], ['nexus.cyberspace.dev.space.said', `person:${Ana}`, 'Hello there!', { a: 'af_heart', b: 'af_bella', share: 60 }]);
        const saids = (p: ReturnType<typeof peer>) => p.sent.filter(m => /\.said$/.test(String(m.$type))).length;
        assert.equal(saids(ana), 0);
        assert.equal(saids(door), 0, 'a door plays no sound');
        //  not to those elsewhere, nor to those who'd rather not hear it
        world.go(Cara, 'north');
        assert.equal(live.said(Ana, 'entry', 'Again.', voice), 1);
        profiles.setVoice(Ben, { speak: false });
        assert.equal(live.said(Ana, 'entry', 'And again.', voice), 0);
        profiles.setVoice(Ben, { speak: true, hear: 'text' });
        assert.equal(live.said(Ana, 'entry', 'Once more.', voice), 0, 'voices as text: nothing spoken');
        profiles.setVoice(Ben, { hear: null });
        //  nor to those who muted the speaker's sound
        new Moderation(registry.db).mute(Ben, `person:${Ana}`, '@ana.example', true);
        assert.equal(live.said(Ana, 'entry', 'Hm.', voice), 0);
        //  cut at 300 characters
        new Moderation(registry.db).unmute(Ben, `person:${Ana}`);
        live.said(Ana, 'entry', 'x'.repeat(400), voice);
        assert.equal((ben.sent.at(-1)!.text as string).length, 300);
    });

    it('says who uses which thing in their place, where a cable shows for it, and where they plug in (space.using, 1.47)', () => {
        const { world, sources, profiles } = setup();
        const thing = (id: string, zone: string, cable?: string) => ({ id, type: 'built', zone, kind: 'decoration', title: id, at: { x: 0, y: 0, z: 0 }, facing: 0, said: id, ...(cable ? { cable } : {}) });
        const live = new Live(
            { ...sources, built: () => [thing('built:t', 'zone:entry', 'on'), thing('built:plain', 'zone:entry'), thing('built:far', 'zone:garden', 'on')] as never, plugOf: did => profiles.get(did)?.plug ?? null },
            { sessionValid: () => true }
        );
        const va = {
            you: `person:${Ana}`, did: Ana as string | null, bbs: null, actor: Ana, allowed: () => true, why: () => '', muter: Ana,
            view: { entities: [], presence: [], groups: [], links: [] } as LiveState, peer: peer(), at: null, atSince: '', acted: 0, said: [],
        };
        live.viewers.add(va as never);
        world.enter(Ana);
        const using = (id: unknown) => {
            va.said = [];
            live.hear(va as never, JSON.stringify({ $type: 'nexus.cyberspace.dev.space.using', thing: id }));
            const e = buildState(live.sources, [], live.uses()).entities.find(x => x.id === `person:${Ana}`) as { using?: string; plug?: string };
            return [e.using, e.plug];
        };
        assert.deepEqual(using('built:t'), ['built:t', undefined]);
        assert.deepEqual(using('built:plain'), [undefined, undefined], 'no cable shows for it');
        assert.deepEqual(using('built:far'), [undefined, undefined], 'not where she is');
        profiles.setPlug(Ana, 'neck');
        assert.deepEqual(using('built:t'), ['built:t', 'neck']);
        assert.deepEqual(using({ odd: 1 }), ['built:t', 'neck'], 'not a thing: as it was');
        assert.deepEqual(using(null), [undefined, 'neck']);
        using('built:t');
        live.viewers.clear();
        assert.deepEqual(live.uses(), [], 'gone with her page');
    });

    it('passes on where someone carries what they hold out, to the others there (space.hold, 1.64)', () => {
        const { world, sources, profiles, registry } = setup();
        const Cara = 'did:plc:caracaracaracaracaracara';
        profiles.signedIn({ did: Cara, handle: 'cara.example' });
        let t = 1_000_000;
        //  (what they hold is the building's to say: building.test.ts)
        const carriedAt = (did: string, thing: string, at: { x: number; y: number; z: number } | null) => (Ana === did && 'built:i2' === thing ? (at ? { ...at, x: Math.min(12, at.x) } : (true as const)) : null);
        const live = new Live({ ...sources, carriedAt }, { sessionValid: () => true }, () => {}, () => t);
        const [ana, ben, cara] = [peer(), peer(), peer()];
        const join = (did: string, p: ReturnType<typeof peer>) => {
            const v = {
                you: `person:${did}`, did, bbs: null, actor: did, allowed: () => true, why: () => '', muter: did,
                view: { entities: [], presence: [], groups: [], links: [] } as LiveState, peer: p, at: null, atSince: '', acted: 0, said: [],
            };
            live.viewers.add(v as never);
            world.enter(did);
            return v;
        };
        const [va, vb] = [join(Ana, ana), join(Ben, ben)];
        join(Cara, cara);
        world.go(Cara, 'north');
        const hold = (m: object, v = va) => live.hear(v as never, JSON.stringify({ $type: 'nexus.cyberspace.dev.space.hold', ...m }));
        const got = (p: ReturnType<typeof peer>) => p.sent.filter(m => String(m.$type).endsWith('.holding'));
        hold({ thing: 'built:i2', at: { x: 40, y: 1.5, z: 2 }, facing: 90 });
        assert.deepEqual(got(ben).map(m => [m.person, m.thing, m.at, m.facing]), [[`person:${Ana}`, 'built:i2', { x: 12, y: 1.5, z: 2 }, 90]]);
        checkSpace(JSON.stringify(got(ben)[0]));
        assert.equal(got(ana).length, 0, 'her own view has it');
        assert.equal(got(cara).length, 0, 'not in another place');
        //  in front of her again
        hold({ thing: 'built:i2', facing: 'up' });
        assert.deepEqual([got(ben)[1]!.at, got(ben)[1]!.facing], [undefined, undefined]);
        //  nothing she doesn't hold, nor by others, nor nonsense
        hold({ thing: 'built:i3', at: { x: 0, y: 0, z: 0 } });
        hold({ thing: 'built:i2', at: { x: 0, y: 0, z: 0 } }, vb);
        hold({ thing: 'built:i2', at: { x: '1', y: 0, z: 0 } });
        hold({ thing: 'built:i2', at: 7 });
        hold({});
        assert.equal(got(ben).length, 2);
        //  so many a second
        t += 2000;
        for (let i = 0; i < 40; i++) {
            hold({ thing: 'built:i2', at: { x: 0, y: 0, z: 0 } });
        }
        assert.equal(got(ben).length, 2 + 15);
        t += 2000;
        new Moderation(registry.db).mute(Ben, `person:${Ana}`, '@ana.example');
        hold({ thing: 'built:i2', at: { x: 0, y: 0, z: 0 } });
        assert.equal(got(ben).length, 2 + 15, 'not to someone who muted her');
    });

    it('shows a face or an emoji to those in the place, the person too, but not to those who muted them (space.express, 1.29)', () => {
        const { world, sources, profiles, registry } = setup();
        const Cara = 'did:plc:caracaracaracaracaracara';
        profiles.signedIn({ did: Cara, handle: 'cara.example' });
        let t = 1_000_000;
        const live = new Live(sources, { sessionValid: () => true }, () => {}, () => t);
        const viewer = (did: string, p: ReturnType<typeof peer>) => ({
            you: `person:${did}`, did, bbs: null, actor: did, allowed: () => true, why: () => '', muter: did,
            view: { entities: [], presence: [], groups: [], links: [] } as LiveState, peer: p, at: null, atSince: '', acted: 0, said: [],
        });
        const [ana, ben, cara] = [peer(), peer(), peer()];
        const va = viewer(Ana, ana);
        live.viewers.add(va as never);
        live.viewers.add(viewer(Ben, ben) as never);
        live.viewers.add(viewer(Cara, cara) as never);
        world.enter(Ana);
        world.enter(Ben);
        world.enter(Cara);
        world.go(Cara, 'north');
        const say = (m: object) => live.hear(va as never, JSON.stringify({ $type: 'nexus.cyberspace.dev.space.express', ...m }));
        const got = (p: ReturnType<typeof peer>) => p.sent.filter(m => String(m.$type).endsWith('.expressed'));
        say({ face: 'happy' });
        assert.deepEqual(got(ben).map(m => [m.person, m.face]), [[`person:${Ana}`, 'happy']]);
        assert.equal(got(ana).length, 1, 'her own figure too');
        assert.equal(got(cara).length, 0, 'not in another place');
        checkSpace(JSON.stringify(got(ben)[0]));
        say({ emoji: '👍' });
        assert.equal(got(ben).at(-1)!.emoji, '👍');
        //  only the hub's faces and emoji, one at a time
        for (const bad of [{ face: 'smug' }, { emoji: '💩' }, { emoji: 'hello' }, { face: 'happy', emoji: '👍' }, {}]) {
            say(bad);
        }
        assert.equal(got(ben).length, 2);
        //  not too often: three a second (what was refused counted too)
        t += 2000;
        for (const face of ['sad', 'angry', 'relaxed', 'surprised']) {
            say({ face });
        }
        assert.deepEqual(got(ben).slice(2).map(m => m.face), ['sad', 'angry', 'relaxed']);
        t += 2000;
        say({ face: 'neutral' });
        assert.equal(got(ben).at(-1)!.face, 'neutral');
        //  not to someone who muted her
        new Moderation(registry.db).mute(Ben, `person:${Ana}`, '@ana.example');
        t += 2000;
        say({ face: 'surprised' });
        assert.equal(got(ben).length, 6);
        assert.equal(got(ana).length, 7);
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

        say({ $type: 'nexus.cyberspace.dev.space.walk', x: 6, z: -3 });
        assert.deepEqual(world.where.get(Ana)?.at, { x: 6, y: 0, z: -3 }, 'a spot on the floor');
        say({ $type: 'nexus.cyberspace.dev.space.walk', x: 'here', z: 0 });
        assert.deepEqual(world.where.get(Ana)?.at, { x: 6, y: 0, z: -3 }, 'not a spot: ignored');
        //  a jump (build_places_physics.md): a flight, sent with her
        say({ $type: 'nexus.cyberspace.dev.space.jump' });
        assert.ok(world.where.get(Ana)?.flight?.length);
        say({ $type: 'nexus.cyberspace.dev.space.jump', x: 1, z: 0 });
        assert.match(String(ana.sent.at(-1)?.text), /in the air already/);
        say({ $type: 'nexus.cyberspace.dev.space.jump', x: 'up' });
        assert.match(String(ana.sent.at(-1)?.text), /in the air already/, 'not a direction: ignored');
        const flying = buildState(sources).presence.find(p => p.person === `person:${Ana}` && 'world' === p.source);
        assert.equal(flying?.flight?.[0]?.kind, 'arc');
        //  keys and controllers (decision 11): a heading, then a stop
        world.where.set(Ana, { ...world.where.get(Ana)!, flight: null });
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 1, z: 0, facing: 90 });
        assert.equal(world.where.get(Ana)?.facing, 90);
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 'east' });
        assert.equal(world.where.get(Ana)?.facing, 90, 'not a way: ignored');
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
                //  walked up to the door first
                from: { zone: 'zone:entry', near: 'exit:north' },
                to: { zone: 'zone:garden', near: 'exit:south' },
                exit: 'north',
            }
        );
        say({ $type: 'nexus.cyberspace.dev.space.approach', near: 'leaf:coolbbs' });
        assert.match(String(ana.sent.at(-1)?.text), /isn't here/, 'the board is in the entryway, not the garden');

        world.move(Ana, 'entry', null, 'admin');
        assert.match(String(ana.sent.find(m => /moderator moved you to The Entryway/.test(String(m.text)))?.text), /moved you/);
    });

    it('turns people (facing.md): on the spot, toward someone, and keeping their facing while they strafe', () => {
        const { world, sources } = setup();
        world.later = (_ms, fn) => fn();
        let t = 1_000_000;
        const live = new Live(sources, { sessionValid: () => true }, () => {}, () => t);
        const ana = peer();
        const va = {
            you: `person:${Ana}`, did: Ana, bbs: null, actor: Ana, allowed: () => true, why: () => '', muter: Ana,
            view: { entities: [], presence: [], groups: [], links: [] } as LiveState,
            peer: ana, at: null as string | null, atSince: '', acted: 0, said: [] as number[],
        };
        live.viewers.add(va as never);
        world.enter(Ana);
        world.enter(Ben);
        const say = (text: unknown) => {
            t += 200;
            live.hear(va as never, JSON.stringify(text));
        };
        const facing = () => world.where.get(Ana)?.facing;
        //  on the spot, rounded to one of 32 ways, in whole degrees
        say({ $type: 'nexus.cyberspace.dev.space.face', facing: 100 });
        assert.equal(facing(), 101);
        say({ $type: 'nexus.cyberspace.dev.space.face', facing: -90 });
        assert.equal(facing(), 270);
        say({ $type: 'nexus.cyberspace.dev.space.face', facing: 'north' });
        assert.match(String(ana.sent.at(-1)?.text), /isn't here/);
        assert.equal(facing(), 270, 'not a way: unchanged');
        //  toward someone here: the way from her to him
        const a = world.where.get(Ana)!.at;
        const b = world.where.get(Ben)!.at;
        say({ $type: 'nexus.cyberspace.dev.space.face', toward: `person:${Ben}` });
        assert.equal(facing(), facingOf(b.x - a.x, b.z - a.z));
        say({ $type: 'nexus.cyberspace.dev.space.face', toward: 'person:did:plc:nobody' });
        assert.match(String(ana.sent.at(-1)?.text), /isn't here/);
        //  turning keeps her where she is, and on the live stream
        assert.deepEqual(world.where.get(Ana)!.at, a);
        const shown = buildState(sources).presence.find(p => p.person === `person:${Ana}` && 'world' === p.source);
        assert.equal(shown?.facing, facing());
        //  going east, facing north (strafing): she faces north; keys alone
        //  (no facing) never turn her
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 1, z: 0, facing: 0 });
        assert.equal(facing(), 0);
        assert.ok(world.where.get(Ana)!.at.x > a.x, 'going east');
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 0, z: 1, facing: 0 });
        assert.equal(facing(), 0, 'backing up');
        say({ $type: 'nexus.cyberspace.dev.space.stop' });
        assert.equal(facing(), 0, 'stopped, as she faced');
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 1, z: 0 });
        assert.equal(facing(), 0, 'keys alone: still north');
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 1, z: 0, facing: 90 });
        assert.equal(facing(), 90);
        say({ $type: 'nexus.cyberspace.dev.space.head', x: 1, z: 0, facing: 'up' });
        assert.equal(facing(), 90, 'a facing not a number: ignored');
        //  walking up to him: facing him once there
        say({ $type: 'nexus.cyberspace.dev.space.approach', near: `person:${Ben}` });
        const s = world.where.get(Ana)!;
        const him = world.anchor(s.place, `person:${Ben}`)!;
        assert.equal(facing(), facingOf(him.x - s.at.x, him.z - s.at.z));
    });

    it('takes steering by keys for as long as it goes on, apart from what else a viewer says', () => {
        const { world, sources } = setup();
        world.later = (_ms, fn) => fn();
        let t = 1_000_000;
        const live = new Live(sources, { sessionValid: () => true }, () => {}, () => t);
        const ana = peer();
        const va = {
            you: `person:${Ana}`, did: Ana, bbs: null, actor: Ana, allowed: () => true, why: () => '', muter: Ana,
            view: { entities: [], presence: [], groups: [], links: [] } as LiveState,
            peer: ana, at: null as string | null, atSince: '', acted: 0, said: [] as number[],
        };
        live.viewers.add(va as never);
        world.enter(Ana);
        const say = (text: unknown) => live.hear(va as never, JSON.stringify(text));
        const head = (x: number) => say({ $type: 'nexus.cyberspace.dev.space.head', x, z: 0, facing: x > 0 ? 90 : 270 });

        //  41 changes of way over 4 seconds, twice the old minute's worth:
        //  every one taken, the last included (under the old 20 a minute,
        //  the 20th, west, was the last taken)
        for (let i = 0; i < 41; i++) {
            head(i % 2 ? -1 : 1);
            t += 100;
        }
        assert.equal(world.where.get(Ana)?.facing, 90, 'the 41st, east');
        //  and what isn't a move still has its own 20 a minute
        say({ $type: 'nexus.cyberspace.dev.space.at', place: 'leaf:coolbbs' });
        assert.equal(va.at, 'coolbbs');

        //  a flood within one second: the first MaxMovesPerSecond taken
        t += 2000;
        for (let i = 0; i < 25; i++) {
            head(i < 20 ? (i % 2 ? -1 : 1) : 1);
        }
        assert.equal(world.where.get(Ana)?.facing, 270, 'the 20th (west) taken, the rest (east) ignored');
        say({ $type: 'nexus.cyberspace.dev.space.stop', step: 'a:9' });
        assert.equal(world.where.get(Ana)?.from, null, 'but a stop let through: nobody runs on to the wall');
        assert.equal(world.where.get(Ana)?.step, 'a:9');
        t += 1000;
        head(1);
        assert.equal(world.where.get(Ana)?.facing, 90, 'taken again a second later');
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
            //  kick and respawn (H48), asked the same way
            moderation.log('kick-asked', Ana);
            for (let i = 0; i < 40 && world.where.get(Ana)?.place !== 'entry'; i++) {
                await new Promise(r => setTimeout(r, 100));
            }
            assert.equal(world.where.get(Ana)?.place, 'entry');
            moderation.log('respawn-asked', Ben);
            for (let i = 0; i < 40 && !logs.some(l => l.includes(`respawned ${Ben}`)); i++) {
                await new Promise(r => setTimeout(r, 100));
            }
            assert.ok(logs.some(l => l.includes(`the admin respawned ${Ben}: not done`)), 'not in the world');
        } finally {
            site.closeAllConnections();
            await new Promise(r => site.close(r));
        }
    });

    it('shows a mob in its own place, says its moves and emotes there, and lets only its handlers send it', async () => {
        const { world, sources } = setup();
        const dog = {
            bbs: 'coolbbs',
            did: 'did:plc:board',
            rkey: 'dog',
            cid: 'c1',
            title: 'The robot dog',
            program: 'a'.repeat(64),
            input: {},
            interval: 60,
            look: 'badge' as const,
            mob: { home: 'garden', roams: ['garden', 'entry'], short: 'A robot dog is here.', long: 'Felt ears.', handlers: [] },
        };
        //  coolbbs's mobs count as the hub's own, so its places take them
        sources.config.space.ownMobsFrom = ['coolbbs'];
        const mobs = new Mobs({
            config: sources.config,
            world,
            objects: () => [dog],
            labelOf: () => '@someone',
            things: () => [],
            keeperOf: () => Ana,
        });
        const entity = (zone: string, mob: boolean) => ({
            id: 'object:did:plc:board/dog',
            type: 'object' as const,
            owner: 'leaf:coolbbs',
            title: 'The robot dog',
            kind: 'pet',
            kinds: ['pet'],
            more: {},
            zone,
            look: { kind: 'badge' as const, credit: [] },
            actions: mob ? [...MobActions] : [],
            values: {},
            updatedAt: null,
            stale: false,
            runs: 'hub' as const,
            page: '/objects/coolbbs/dog',
            record: 'at://did:plc:board/x/dog',
            ...(mob ? { mob: { short: 'A robot dog is here.', long: 'Felt ears.', home: 'garden' } } : {}),
        });
        let handler = false;
        const acted: string[] = [];
        const live = new Live(
            {
                ...sources,
                objects: () => [entity('zone:garden', true), { ...entity('', false), id: 'object:did:plc:board/clock' }],
                mobs,
                mayHandle: () => handler,
                act: async (id, action, _args, by) => {
                    acted.push(`${id} ${action} ${by.place ?? '-'}`);
                    return null;
                },
            },
            { sessionValid: () => true }
        );
        const state = buildState(live.sources);
        const zones = Object.fromEntries(
            state.entities.filter(e => 'object' === e.type).map(e => [e.id, (e as { zone: string }).zone])
        );
        assert.deepEqual(zones, { 'object:did:plc:board/dog': 'zone:garden', 'object:did:plc:board/clock': 'zone:entry' });
        //  the hub's own mob is shown too, though no board's
        const hubs = buildState({
            ...live.sources,
            objects: () => [{ ...entity('zone:entry', true), id: 'object:did:web:hub.test/greeter', owner: 'hub' }],
        });
        assert.ok(hubs.entities.some(e => 'object:did:web:hub.test/greeter' === e.id));
        //  its model from the hub's library: drawn as made, its credit the
        //  library's
        const credit = { text: 'Botdog by Nikki Morin', licence: 'CC-BY-3.0' };
        const asked: unknown[] = [];
        const dressed = buildState({
            ...live.sources,
            objects: () => [{ ...entity('zone:entry', true), id: 'object:did:web:hub.test/greeter', owner: 'hub', ownModel: { library: 'robot dog', variant: 2 } }],
            looks: {
                libraryLook: (...a: unknown[]) => (asked.push(a), { url: '/assets/' + 'c'.repeat(64), sha256: 'c'.repeat(64), credit }),
                pick: () => null,
                place: () => null,
                boardLook: () => null,
                ownLook: () => null,
            } as never,
        });
        const greeter = dressed.entities.find(e => 'object:did:web:hub.test/greeter' === e.id) as { model?: unknown; ownModel?: unknown };
        assert.deepEqual(greeter.model, { url: '/assets/' + 'c'.repeat(64), sha256: 'c'.repeat(64), credit, asMade: true });
        assert.equal(greeter.ownModel, undefined, 'not sent on');
        assert.deepEqual(asked, [['robot dog', 2, 'model', 'mob']]);
        //  a board's record's own model, at the height its record gives (H46)
        const board = buildState({
            ...live.sources,
            objects: () => [{ ...entity('zone:garden', true), ownModel: { model: 'd'.repeat(64), heightCm: 80 } }],
            looks: {
                libraryLook: () => null,
                pick: () => null,
                place: () => null,
                boardLook: () => null,
                ownLook: () => ({ url: '/assets/' + 'd'.repeat(64), sha256: 'd'.repeat(64) }),
            } as never,
        });
        const pet = board.entities.find(e => 'object' === e.type) as { model?: unknown };
        assert.deepEqual(pet.model, { url: '/assets/' + 'd'.repeat(64), sha256: 'd'.repeat(64), asMade: true, heightCm: 80 });
        checkDef('nexus.cyberspace.space.defs#look', pet.model);

        const ana = peer();
        const ben = peer();
        for (const [did, p] of [[Ana, ana], [Ben, ben]] as const) {
            live.viewers.add({
                you: `person:${did}`, did, bbs: null, actor: did, allowed: () => true, why: () => '', muter: did,
                view: { entities: [], presence: [], groups: [], links: [] }, peer: p, at: null, atSince: '', acted: 0, said: [],
            } as never);
        }
        world.enter(Ana);
        world.enter(Ben);
        world.move(Ben, 'garden', null, 'test');
        //  it arrives at home; then wanders south, said with "object"
        mobs.standing(dog);
        assert.equal(mobs.ask(dog, { go: 'south' }, null), null);
        const moved = ben.sent.filter(m => String(m.$type).endsWith('.moved') && m.object).at(-1);
        assert.deepEqual(
            { object: moved?.object, title: moved?.title, from: moved?.from, to: moved?.to, exit: moved?.exit },
            {
                object: 'object:did:plc:board/dog',
                title: 'The robot dog',
                from: { zone: 'zone:garden', near: 'exit:south' },
                to: { zone: 'zone:entry', near: 'exit:north' },
                exit: 'south',
            }
        );
        //  its emote: to those in its place alone
        assert.equal(mobs.emote(dog, 'wags its tail.'), null);
        assert.equal(ana.sent.filter(m => String(m.$type).endsWith('.acted')).at(-1)?.text, 'The robot dog wags its tail.');
        assert.equal(ben.sent.some(m => String(m.$type).endsWith('.acted')), false);

        mobs.goTo(dog, 'garden', null, 'test');
        //  home, go and reset: for its keeper (the board's sysop) and its handlers alone
        const by = (did: string) => ({ id: `person:${did}`, label: did });
        assert.equal(await live.use(Ana, by(Ana), 'object:did:plc:board/dog', 'home', {}), null);
        assert.match(String(await live.use(Ben, by(Ben), 'object:did:plc:board/dog', 'home', {})), /Only those who look after The robot dog/);
        handler = true;
        assert.equal(await live.use(Ben, by(Ben), 'object:did:plc:board/dog', 'go', { place: 'entry' }), null);
        //  a mob's program is told where whoever acted is
        assert.deepEqual(acted, ['object:did:plc:board/dog home entry', 'object:did:plc:board/dog go garden']);
        //  an action's line is a line of its place's activity, for its mobs
        assert.ok(mobs.view(dog)!.lately.some(l => /sends The robot dog/.test(l)));
    });
});

describe("a board's room's furniture", () => {
it("each piece in its own model drawn as made, a piece not kept left out", () => {
    const credit = { text: 'Futuristic Room by denis_cliofas', licence: 'CC-BY-4.0' };
    const asked: unknown[] = [];
    const looks = {
        ownLook: (board: string, own: { model: string }, slot: string) => (asked.push([board, own, slot]), 'a'.repeat(64) === own.model ? { url: '/assets/' + 'c'.repeat(64), sha256: 'c'.repeat(64), credit } : null),
    } as never;
    const place = {
        id: 'coolbbs.reading',
        owner: 'coolbbs',
        furniture: [
            { name: 'sofa', model: 'a'.repeat(64), credit, at: { x: -4, z: 0.2 }, up: 0, turn: 90 },
            { name: 'lamp', model: 'b'.repeat(64), at: { x: 1, z: 1 }, up: 0, turn: 0 },
        ],
    } as never;
    assert.deepEqual(furnished({ looks }, place).furniture, [
        { name: 'sofa', at: { x: -4, z: 0.2 }, up: 0, turn: 90, model: { url: '/assets/' + 'c'.repeat(64), sha256: 'c'.repeat(64), credit, asMade: true } },
    ]);
    assert.deepEqual(asked[0], ['coolbbs', { model: 'a'.repeat(64), credit }, 'object']);
    assert.deepEqual(furnished({ looks }, { id: 'entry' } as never), {}, "a hub place's: none");
});
});
