import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ClientFrames, clientFrame } from '../src/chat.ts';
import { makeConfig } from '../src/config.ts';
import { findExit, placesOf, World, type Move } from '../src/world.ts';

const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';
const Ben = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb';

const Places = [
    {
        id: 'entry',
        title: 'The Entryway',
        description: 'A wide hall.',
        exits: [{ name: 'north', to: 'garden', back: 'south' }],
    },
    { id: 'garden', title: 'The Garden', exits: [{ name: 'the gate', to: 'lane', back: 'the gate' }] },
    { id: 'lane', title: 'A Lane' },
];

const config = (space: Record<string, unknown> = {}) =>
    makeConfig({ space: { enabled: true, places: Places, channels: [{ room: '#trade', title: 'Trading' }], ...space } });

describe('places in the settings', () => {
    it('without any, has one: the lounge, with the room it always had', () => {
        const places = placesOf(makeConfig({ space: { enabled: true } }));
        assert.equal(places.length, 1);
        assert.deepEqual(
            { id: places[0]!.id, room: places[0]!.room, entry: places[0]!.entry, exits: places[0]!.exits },
            { id: 'lounge', room: '#space', entry: true, exits: [] }
        );
    });

    it('gives each place its room, and adds the ways back', () => {
        const places = placesOf(config());
        assert.deepEqual(
            places.map(p => [p.id, p.room, p.entry, p.exits.map(e => `${e.name}>${e.to}`)]),
            [
                ['entry', '#space', true, ['north>garden']],
                ['garden', '#p-garden', false, ['the gate>lane', 'south>entry']],
                ['lane', '#p-lane', false, ['the gate>garden']],
            ]
        );
    });

    it('refuses places it could not use', () => {
        const bad: [unknown, RegExp][] = [
            [[{ id: 'Bad Id', title: 'x' }], /id/],
            [[{ id: 'a' }], /title/],
            [[{ id: 'a', title: 'A', exits: [{ name: 'north', to: 'nowhere' }] }], /isn't a place/],
            [[{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], /can't be reached/],
            [[{ id: 'a', title: 'A' }, { id: 'a', title: 'Again' }], /id of its own/],
            [[{ id: 'a', title: 'A', exits: [{ name: 'up', to: 'a' }, { name: 'up', to: 'a' }] }], /two exits/],
            [[{ id: 'a', title: 'A', description: 'x'.repeat(1001) }], /description/],
        ];
        for (const [places, why] of bad) {
            assert.throws(() => makeConfig({ space: { enabled: true, places } }), why, JSON.stringify(places));
        }
        assert.throws(
            () => makeConfig({ space: { enabled: true, places: Places, channels: [{ room: '#p-garden', title: 'Clash' }] } }),
            /each chat room is used once/
        );
        assert.throws(() => makeConfig({ space: { enabled: true, channels: [{ room: 'trade', title: 'x' }] } }), /channels/);
    });

    it('finds an exit by its name, or the start of only one', () => {
        const garden = placesOf(config())[1]!;
        assert.equal(findExit(garden, 'South')?.to, 'entry');
        assert.equal(findExit(garden, 's')?.to, 'entry');
        assert.equal(findExit(garden, 'the')?.to, 'lane');
        assert.equal(findExit(garden, 'west'), null);
        assert.equal(findExit(garden, ' '), null);
    });
});

describe('who stands where', () => {
    function world() {
        let clock = Date.UTC(2026, 10, 29, 12);
        const w = new World(config(), () => clock);
        w.later = (_ms, fn) => fn();
        const moves: Move[] = [];
        w.onMove(m => moves.push(m));
        return { w, moves, later: (ms: number) => (clock += ms) };
    }

    it('turns before walking off another way, then walks straight to the near side of whom they go to (facing.md)', () => {
        const { w, later } = world();
        w.enter(Ana);
        w.enter(Ben);
        later(1000);
        //  Ben well east of her, Ana facing north
        w.walk(Ben, 8, 0);
        later(10_000);
        w.walk(Ana, -8, 0);
        later(10_000);
        w.face(Ana, 0);
        later(1000);
        const before = w.where.get(Ana)!;
        assert.equal(before.facing, 0);
        assert.equal(w.approach(Ana, `person:${Ben}`, new Set([`person:${Ben}`])), null);
        const s = w.where.get(Ana)!;
        //  a quarter turn, at 540 degrees a second: the walk starts 167 ms on
        assert.equal(Date.parse(s.since) - w.now(), 167);
        assert.deepEqual(w.whereNow(s), before.at, 'still where she was while she turns');
        assert.equal(s.facing, 90, 'facing him: east');
        //  the near side of him, on the straight way
        const him = w.where.get(Ben)!.at;
        assert.ok(s.at.x < him.x && Math.abs(s.at.z - him.z) < 0.01, JSON.stringify(s.at));
        later(167 + 100);
        assert.ok(w.whereNow(s).x > before.at.x, 'walking once turned');
        //  facing the way already: off at once
        later(10_000);
        w.walk(Ana, s.at.x - 3, s.at.z);
        later(10_000);
        w.face(Ana, 90);
        later(1000);
        w.approach(Ana, `person:${Ben}`, new Set([`person:${Ben}`]));
        assert.equal(Date.parse(w.where.get(Ana)!.since), w.now());
    });

    it('brings people in at the entryway, and moves them by exits to stand by the way back', () => {
        const { w, moves } = world();
        const t = '2026-11-29T12:00:00.000Z';
        //  just south of the middle, the way in
        assert.deepEqual(w.enter(Ana), { place: 'entry', near: null, since: t, at: { x: 0, y: 0, z: 2.2 }, from: null, speed: 4 });
        assert.deepEqual(w.roomsFor(Ana), ['#space', '#trade']);
        assert.equal(w.go(Ana, 'n'), null);
        //  a step in from the south door; from another place, so no walk
        assert.deepEqual(w.where.get(Ana), { place: 'garden', near: 'exit:south', since: t, at: { x: 0, y: 0, z: 7.8 }, from: null, speed: 4, facing: 0 });
        assert.equal(w.roomOf(Ana), '#p-garden');
        assert.deepEqual(
            moves.map(m => [m.from?.place ?? null, m.to?.place ?? null, m.exit]),
            [
                [null, 'entry', null],
                //  up to the door first, then through it
                ['entry', 'entry', null],
                ['entry', 'garden', 'north'],
            ]
        );
        assert.match(w.go(Ana, 'west')!, /no exit called west\. The ways out: the gate, south/);
        assert.match(w.go(Ben, 'north')!, /not in the world/);
    });

    it('lets people step up to what is in their place, and nothing else', () => {
        const { w } = world();
        w.enter(Ana);
        w.enter(Ben);
        const here = new Set([`person:${Ben}`, 'leaf:coolbbs']);
        assert.equal(w.approach(Ana, `person:${Ben}`, here), null);
        assert.equal(w.where.get(Ana)?.near, `person:${Ben}`);
        assert.equal(w.approach(Ana, 'exit:north', here), null);
        assert.equal(w.approach(Ana, 'exit:west', here), "That isn't here.");
        assert.equal(w.approach(Ana, 'leaf:elsewhere', here), "That isn't here.");
        assert.equal(w.approach(Ana, `person:${Ana}`, here), "You're already there.");
        assert.equal(w.approach(Ana, null, here), null);
        assert.equal(w.where.get(Ana)?.near, null);
    });

    it('lets go of whoever stood near someone who walked off or left, and they stay put', () => {
        const { w, moves } = world();
        w.enter(Ana);
        w.enter(Ben);
        w.approach(Ana, `person:${Ben}`, new Set([`person:${Ben}`]));
        const at = w.where.get(Ana)!.at;
        w.go(Ben, 'north');
        assert.equal(w.where.get(Ana)?.near, null);
        assert.deepEqual(w.where.get(Ana)?.at, at);
        assert.ok(moves.some(m => m.did === Ana && null === m.to?.near));
    });

    it('puts someone back on the spot they stood on if they come back within half an hour, at the entryway if not', () => {
        const { w, later } = world();
        w.enter(Ana);
        w.go(Ana, 'north');
        later(60_000);
        const stood = w.whereNow(w.where.get(Ana)!);
        w.leave(Ana);
        assert.equal(w.where.has(Ana), false);
        assert.equal(w.recentlyIn(Ana), true);
        assert.deepEqual(w.roomsFor(Ana), ['#trade'], 'only the channels, until back');
        later(25 * 60_000);
        const back = w.enter(Ana);
        assert.equal(back.place, 'garden');
        assert.deepEqual(back.at, stood);
        w.leave(Ana);
        later(31 * 60_000);
        assert.equal(w.recentlyIn(Ana), false);
        assert.equal(w.enter(Ana).place, 'entry');
    });

    it('keeps where people are and were, to take back after a restart', () => {
        const { w, later } = world();
        w.enter(Ana);
        w.go(Ana, 'north');
        w.enter(Ben);
        w.leave(Ben);
        const kept = w.remembered();
        assert.deepEqual(kept.map(k => [k.did, k.standing.place, null === k.at]).sort(), [
            [Ana, 'garden', true],
            [Ben, 'entry', false],
        ].sort());
        //  a new world, as after a restart: those in it count as having left now
        const { w: next } = world();
        const now = Date.UTC(2026, 10, 29, 12);
        for (const k of kept) {
            next.recall(k.did, k.standing, k.at ?? now);
        }
        assert.equal(next.recentlyIn(Ana), true);
        assert.equal(next.enter(Ana).place, 'garden');
        void later;
    });

    it('lets a moderator move someone, saying who did', () => {
        const { w, moves } = world();
        w.enter(Ana);
        assert.equal(w.move(Ana, 'lane', null, 'admin'), null);
        assert.equal(w.where.get(Ana)?.place, 'lane');
        assert.equal(moves.at(-1)?.by, 'admin');
        assert.match(w.move(Ana, 'nowhere', null, 'admin')!, /no place called nowhere/);
        assert.match(w.move(Ben, 'lane', null, 'admin')!, /aren't in the world/);
    });
});

describe('talk by place', () => {
    const lines = (...l: string[]) => {
        const f = clientFrame(l.join('\r\n') + '\r\n');
        return f;
    };

    it('lets a connection into its place and the channels only, following where it stands', () => {
        let rooms = ['#space', '#trade'];
        const f = new ClientFrames(Ana, () => rooms);
        assert.ok(f.push(lines('NICK ana', 'JOIN #space', 'JOIN #trade', 'PRIVMSG #trade :selling a lamp')));
        assert.deepEqual([...f.joined], ['#space', '#trade']);
        rooms = ['#p-garden', '#trade'];
        //  the hub moved them: what it sent for them, read as theirs
        assert.ok(f.push(clientFrame('PART #space\r\nJOIN #p-garden\r\n')));
        assert.deepEqual([...f.joined].sort(), ['#p-garden', '#trade']);
        assert.ok(f.push(lines('PRIVMSG #p-garden :hello')));
        assert.equal(new ClientFrames(Ana, () => rooms).push(lines('JOIN #space')), null, 'not the old place');
        assert.equal(new ClientFrames(Ana, () => rooms).push(lines('PRIVMSG #space :hi')), null);
    });
});

describe("a place's start", () => {
    const at = (start: unknown) => makeConfig({ space: { enabled: true, places: [{ ...Places[0], size: [20, 20], shape: 'sphere', start }, ...Places.slice(1)] } });

    it('people come in there, facing its way, each on a spot of their own; back by a door, at the door', () => {
        const world = new World(at({ at: [0, 6], facing: 0 }));
        world.later = (_ms, fn) => fn();
        const standing = (did: string) => world.remembered().find(r => did === r.did)!.standing;
        const ana = world.enter(Ana);
        assert.deepEqual([ana.at.x, ana.at.z, ana.facing, ana.near], [0, 6, 0, null]);
        const ben = world.enter(Ben);
        assert.equal(ben.facing, 0);
        assert.ok(Math.hypot(ben.at.x - ana.at.x, ben.at.z - ana.at.z) >= 0.9, 'not on top of her');
        assert.ok(ben.at.z >= 6, 'nor in her view');
        world.go(Ana, 'north');
        world.go(Ana, 'south');
        assert.equal(standing(Ana).near, 'exit:north');
        world.respawn(Ana, 'test');
        assert.equal(standing(Ana).at.z, 6);
    });

    it('is refused where it says no spot or way', () => {
        for (const start of [{ at: [0, 6] }, { facing: 0 }, { at: [0, 6], facing: 360 }, { at: 'here', facing: 0 }]) {
            assert.throws(() => at(start), /start is/, JSON.stringify(start));
        }
        //  how far up one looks there at first
        for (const up of [0, 60, 'high']) {
            assert.throws(() => at({ at: [0, 6], facing: 0, up }), /up is/, String(up));
        }
        assert.doesNotThrow(() => at({ at: [0, 6], facing: 0, up: 22 }));
    });
});

describe('dynamic places', () => {
    const Boards = ['alpha', 'beta', 'gamma', 'delta'];
    const made = (garden: Record<string, unknown> = {}, entry: Record<string, unknown> = {}) => {
        const world = new World(
            makeConfig({
                space: {
                    enabled: true,
                    places: [{ ...Places[0], ...entry }, { ...Places[1], size: [30, 24], ...garden }, Places[2]],
                },
            })
        );
        world.boards = () => Boards;
        world.boardsIn = place => Boards.filter(b => place === world.standsIn(b));
        return world;
    };

    it('boards stand in the entryway where there is none, and in a dynamic one where there is, scattered clear of what is there', () => {
        assert.deepEqual(made().boardsIn('entry'), Boards);
        const world = made({ dynamic: true, start: { at: [0, 0], facing: 0 } });
        world.madeIn = () => [{ at: { x: 8, y: 0, z: 6 }, r: 2 }];
        assert.deepEqual(world.boardsIn('garden'), Boards);
        assert.deepEqual(world.boardsIn('entry'), []);
        const { spots } = world.layout('garden')!;
        const at = Boards.map(b => spots[`leaf:${b}`]!);
        const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
        at.forEach((a, i) => {
            assert.ok(Math.abs(a.x) < 15 && Math.abs(a.z) < 12, 'inside');
            assert.ok(apart(a, { x: 8, z: 6 }) >= 4, 'clear of the furniture');
            assert.ok(apart(a, { x: 0, z: 0 }) >= 3.5, 'and of where people come in');
            at.slice(i + 1).forEach(b => assert.ok(apart(a, b) >= 4, 'and of each other'));
        });
        assert.deepEqual(world.layout('garden')!.spots, spots, 'the same each time');
    });

    it('one with a spot of its own stands there, dynamic place or not', () => {
        const world = made({ dynamic: true }, { spots: { 'leaf:beta': [-4, 0] } });
        assert.equal(world.standsIn('beta'), 'entry');
        assert.deepEqual([world.layout('entry')!.spots['leaf:beta']!.x, world.layout('entry')!.spots['leaf:beta']!.z], [-4, 0]);
        assert.equal(world.standsIn('alpha'), 'garden');
        assert.throws(() => made({ dynamic: 'yes' }), /dynamic is true/);
    });
});
