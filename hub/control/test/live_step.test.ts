//  A step changes only its walker (hub plan H53 step 2): what each viewer
//  is sent, step by step, comes to the same as the whole world worked out
//  afresh, whoever they muted and whatever is shut to them; and the whole
//  world isn't worked out for it

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Chat } from '../src/chat.ts';
import { buildState, hideMuted, Live, type LiveState } from '../src/live.ts';
import { Presence } from '../src/presence.ts';
import { Profiles } from '../src/profiles.ts';
import { Registry } from '../src/registry.ts';
import { World } from '../src/world.ts';
import { OtherSysopDid, SysopDid, draftConfig } from './helpers.ts';
import { checkSpace } from './lexicon_check.ts';

const People = [SysopDid, OtherSysopDid, 'did:plc:carlcarlcarlcarlcarlcarl', 'did:plc:deedeedeedeedeedeedeedee'];
const [Ana, Ben, Carl] = People as [string, string, string, string];
const Kinds = ['entities', 'presence', 'groups', 'links'] as const;

function setup() {
    const config = draftConfig({
        domain: 'hub.test',
        database: ':memory:',
        site: { publicUrl: 'https://hub.test' },
        space: {
            enabled: true, join: 'anyone', chat: { enabled: true }, live: { enabled: true },
            places: [
                { id: 'entry', title: 'The Entryway', exits: [{ name: 'north', to: 'garden', back: 'south' }] },
                { id: 'garden', title: 'The Garden' },
            ],
        },
    });
    const registry = new Registry(':memory:', config.registration);
    registry.add('coolbbs', SysopDid, null, { web: 8080, ws: 8810 });
    const profiles = new Profiles(registry.db);
    const presence = new Presence(registry, config, profiles);
    People.forEach((did, i) => {
        profiles.signedIn({ did, handle: `p${i}.example` });
        profiles.setPresence(did, true);
    });
    let clock = Date.UTC(2026, 11, 24);
    const world = new World(config, () => clock);
    world.later = () => {};
    world.setBoard('coolbbs', [{ id: 'coolbbs.den', title: 'The Den', description: '', room: '#b-den', exits: [{ name: 'out', to: 'entry' }], entry: false, mobs: { visitors: 'own', max: 5 }, size: { x: 20, z: 20 }, spots: {}, owner: 'coolbbs' }], 'entry', 'the den');
    let open = true;
    world.isOpen = () => open;
    let rounds = 0;
    const sources = { config, registry, presence, profiles, chat: { present: () => [] } as unknown as Chat, world, soundOf: (id: string) => (rounds += 'entry' === id ? 1 : 0, null) };
    const live = new Live(sources, { sessionValid: () => true }, () => {}, () => clock);
    return { world, live, sources, presence, shut: (is: boolean) => (open = !is), rounds: () => rounds, wait: (ms: number) => (clock += ms) };
}

//  a viewer, and the world as its messages build it up
function watch(live: Live, did: string) {
    const state = Object.fromEntries(Kinds.map(k => [k, new Map()])) as Record<(typeof Kinds)[number], Map<string, unknown>>;
    let seq = -1;
    const seen = { state, changes: 0 };
    const peer = {
        open: true,
        send(text: string) {
            checkSpace(text);
            const m = JSON.parse(text) as { $type: string; seq: number } & Record<string, any>;
            assert.ok(m.seq >= seq, 'the order holds');
            if (m.$type.endsWith('.change')) {
                assert.ok(m.seq > seq, 'each change its own number');
                seen.changes++;
                for (const k of Kinds) {
                    (m.put[k] ?? []).forEach((x: { id: string }) => state[k].set(x.id, x));
                    (m.remove[k] ?? []).forEach((id: string) => state[k].delete(id));
                }
            }
            seq = m.seq;
            return true;
        },
        close() {}, onClose() {}, onText() {}, backlog: () => 0,
    };
    const view = live.state;
    for (const k of Kinds) {
        (view[k] as { id: string }[]).forEach(x => state[k].set(x.id, JSON.parse(JSON.stringify(x))));
    }
    live.viewers.add({ you: `person:${did}`, did, bbs: null, actor: did, allowed: () => true, why: () => '', muter: did, view, peer, at: null, atSince: '', acted: 0, said: [] } as never);
    return { did, ...seen, changes: () => seen.changes };
}

const plain = (s: LiveState) => Object.fromEntries(Kinds.map(k => [k, (JSON.parse(JSON.stringify(s[k])) as { id: string }[]).sort((a, b) => (a.id < b.id ? -1 : 1))]));

describe("a step changes only its walker", () => {
    it('leaves every viewer with the world as it is, through steps, turns, stops, mutes, doors and shut rooms', () => {
        const { world, live, sources, presence, shut, wait } = setup();
        People.forEach(p => world.enter(p));
        live.state = buildState(sources);
        const viewers = [Ana, Ben, Carl].map(d => watch(live, d));
        //  the same run each time
        let n = 7;
        const pick = (of: number) => (n = (n * 1103515245 + 12345) % 2147483648) % of;
        for (let i = 0; i < 600; i++) {
            const who = People[pick(4)]!;
            const what = pick(20);
            wait(120);
            if (what < 9) {
                world.head(who, { x: pick(3) - 1, y: 0, z: pick(3) - 1 }, 1 === pick(2), pick(2) ? pick(360) : null, `s${i}`);
            } else if (what < 13) {
                world.stop(who, `s${i}`);
            } else if (what < 16) {
                world.face(who, pick(360));
            } else if (what < 17) {
                const s = world.where.get(who);
                s && world.go(who, world.place(s.place)!.exits[0]!.name);
            } else if (17 === what) {
                presence.moderation.mute(viewers[pick(3)]!.did, `person:${who}`, 'x');
            } else if (18 === what) {
                world.where.has(who) ? world.leave(who) : world.enter(who);
            } else {
                world.go(who, 'the den');
                shut(1 === pick(2));
            }
            if (0 === i % 25) {
                //  what the timer or a poke would bring up to date
                live.tick();
                const fresh = buildState(sources);
                for (const v of viewers) {
                    const should = plain(hideMuted(fresh, live.muted(v.did), live.seesZone({ did: v.did, actor: v.did, bbs: null })));
                    const has = Object.fromEntries(Kinds.map(k => [k, [...v.state[k].values()].sort((a, b) => ((a as { id: string }).id < (b as { id: string }).id ? -1 : 1))]));
                    assert.deepEqual(has, should, `${v.did} after ${i}`);
                }
            }
        }
        assert.ok(viewers.every(v => v.changes() > 50));
    });

    it("doesn't work the world out for a step, and doesn't send it to one who muted the walker", () => {
        const { world, live, sources, presence, rounds, wait } = setup();
        People.forEach(p => world.enter(p));
        presence.moderation.mute(Ben, `person:${Ana}`, 'x');
        live.state = buildState(sources);
        const [ana, ben] = [Ana, Ben].map(d => watch(live, d)) as [ReturnType<typeof watch>, ReturnType<typeof watch>];
        live.tick();
        wait(500);
        const before = rounds();
        const [a, b] = [ana.changes(), ben.changes()];
        world.head(Ana, { x: 1, y: 0, z: 0 }, false, 90, 'mine');
        assert.equal(rounds(), before, 'not worked out');
        assert.ok(ana.changes() > a);
        assert.equal(ben.changes(), b);
        const mine = [...ana.state.presence.values()].find(p => (p as { person: string }).person === `person:${Ana}`) as { step?: string; facing?: number };
        assert.deepEqual([mine.step, mine.facing], ['mine', 90]);
        //  the round after has nothing to add
        live.tick();
        assert.equal(ana.changes(), a + 1);
        //  through a door, the whole round
        world.go(Ana, 'north');
        assert.ok(rounds() > before);
    });
});

describe('an empty thing others are put together under', () => {
    it('is sent to those in build mode alone, and taken from them as they stop', () => {
        const { live, sources } = setup();
        const thing = (id: string, more: object) => ({ id: `built:${id}`, type: 'built', zone: 'zone:garden', kind: 'decoration', title: id, at: { x: 0, y: 0, z: 0 }, facing: 0, said: '', ...more });
        const building = new Set<string>();
        Object.assign(sources, { built: () => [thing('i1', { empty: true }), thing('i2', { under: 'built:i1' })], inBuildMode: (did: string) => building.has(did) });
        const [ana, ben] = [Ana, Ben].map(d => watch(live, d)) as [ReturnType<typeof watch>, ReturnType<typeof watch>];
        const has = (v: typeof ana) => [...v.state.entities.keys()].filter(id => id.startsWith('built:')).sort();
        live.tick();
        assert.deepEqual([has(ana), has(ben)], [['built:i2'], ['built:i2']]);
        building.add(Ana);
        live.tick();
        assert.deepEqual([has(ana), has(ben)], [['built:i1', 'built:i2'], ['built:i2']]);
        building.delete(Ana);
        live.tick();
        assert.deepEqual(has(ana), ['built:i2']);
        //  nothing sent for nothing
        const n = ben.changes();
        live.tick();
        assert.equal(ben.changes(), n);
    });
});
