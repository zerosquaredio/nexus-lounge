//  Places' physics at level 1 (physics.ts): the settings, and flights by
//  formula, against worked examples

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DefaultPhysics, flight, physicsOf, positionAt, type Box, type Physics } from '../src/physics.ts';

const box: Box = { hx: 15, hz: 10, height: 10 };
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const gravity = (over: Partial<Physics> = {}): Physics => ({ ...DefaultPhysics, ...over });

describe("a place's physics in the settings", () => {
    it('is gravity unless it says, and checks its numbers', () => {
        assert.deepEqual(physicsOf(undefined, 'garden'), DefaultPhysics);
        assert.deepEqual(physicsOf({ mode: 'weightless', damping: 1.5 }, 'void'), {
            ...DefaultPhysics,
            mode: 'weightless',
            damping: 1.5,
        });
        assert.equal(physicsOf({ fly: true }, 'garden').fly, true);
        assert.throws(() => physicsOf({ mode: 'surfaces' }, 'x'), /comes with the 3D view/);
        assert.throws(() => physicsOf({ mode: 'moon' }, 'x'), /mode is/);
        assert.throws(() => physicsOf({ g: 0 }, 'x'), /g is a number from 0.1 to 50/);
        assert.throws(() => physicsOf({ bounces: 1.5 }, 'x'), /whole number/);
        assert.throws(() => physicsOf({ fly: 'yes' }, 'x'), /fly is true or false/);
        assert.throws(() => physicsOf({ speed: 3 }, 'x'), /"speed" isn't one of/);
        assert.throws(() => physicsOf([], 'x'), /mode/);
    });
});

describe('a flight under gravity', () => {
    it('arcs to the floor where the formula says, with no bounces', () => {
        //  up at 9.8 m/s and across at 2: 2 s in the air, 4 m along
        const f = flight(gravity({ bounces: 0 }), box, { x: 0, y: 0, z: 0 }, { x: 2, y: 9.8, z: 0 });
        near(f.restMs, 2000, 1);
        near(f.rest.x, 4);
        assert.equal(f.rest.y, 0);
        //  at its top after 1 s, 4.9 m up
        const top = positionAt(DefaultPhysics, f, 1000);
        near(top.y, 4.9);
        near(top.x, 2);
        assert.deepEqual(positionAt(DefaultPhysics, f, 5000), f.rest);
    });

    it('bounces, losing its share of speed each time, then rests', () => {
        const f = flight(gravity({ bounce: 0.5, bounces: 1 }), box, { x: 0, y: 0, z: 0 }, { x: 1, y: 9.8, z: 0 });
        assert.deepEqual(f.pieces.map(p => p.kind), ['arc', 'arc', 'rest']);
        //  the second arc: half the speed, a quarter of the time... 1 s up and down
        const second = f.pieces[1]!;
        near(second.t, 2000, 1);
        near(second.v.y, 4.9);
        near(second.v.x, 0.5);
        near(f.restMs, 3000, 1);
        near(f.rest.x, 2.5);
    });

    it('stops its way across at a wall, and falls straight down there', () => {
        //  across at 10 m/s from x = 10: the wall at 15 after 0.5 s
        const f = flight(gravity({ bounces: 0 }), box, { x: 10, y: 2, z: 0 }, { x: 10, y: 5, z: 0 });
        near(f.rest.x, 15);
        assert.equal(f.rest.y, 0);
        assert.equal(f.pieces[1]!.kind, 'arc');
        near(f.pieces[1]!.t, 500, 1);
        assert.equal(f.pieces[1]!.v.x, 0);
    });

    it('stops rising at the ceiling', () => {
        const low: Box = { ...box, height: 3 };
        const f = flight(gravity({ bounces: 0 }), low, { x: 0, y: 0, z: 0 }, { x: 0, y: 20, z: 0 });
        const atCeiling = f.pieces[1]!;
        near(atCeiling.at.y, 3);
        assert.equal(atCeiling.v.y, 0);
        for (let ms = 0; ms <= f.restMs; ms += 50) {
            assert.ok(positionAt(DefaultPhysics, f, ms).y <= 3.001);
        }
    });

    it('starts inside the place, wherever it was asked from', () => {
        const f = flight(gravity(), box, { x: 99, y: -4, z: 0 }, { x: 0, y: 0, z: 0 });
        assert.deepEqual(f.rest, { x: 15, y: 0, z: 0 });
    });
});

describe('a weightless flight', () => {
    const weightless = gravity({ mode: 'weightless', damping: 1 });

    it('glides to a stop speed / damping away', () => {
        const f = flight(weightless, box, { x: 0, y: 1, z: 0 }, { x: 4, y: 0, z: 3 });
        //  5 m/s, damping 1: 5 m, nearly all of it
        near(Math.hypot(f.rest.x, f.rest.z), 5, 0.06);
        near(f.rest.y, 1);
        assert.equal(f.pieces[0]!.kind, 'glide');
        //  and floats there: the mid-point is between
        const mid = positionAt(weightless, f, f.restMs / 2);
        assert.ok(mid.x > 0 && mid.x < f.rest.x);
    });

    it('stops where it meets a wall, the floor or the ceiling, and stays', () => {
        const f = flight(weightless, box, { x: 12, y: 5, z: 0 }, { x: 10, y: 0, z: 0 });
        near(f.rest.x, 15);
        near(positionAt(weightless, f, f.restMs + 10_000).x, 15);
        const up = flight(weightless, box, { x: 0, y: 9, z: 0 }, { x: 0, y: 10, z: 0 });
        near(up.rest.y, 10);
    });

    it('does nothing much for a nudge', () => {
        const f = flight(weightless, box, { x: 1, y: 1, z: 1 }, { x: 0.01, y: 0, z: 0 });
        assert.equal(f.restMs, 0);
        assert.deepEqual(f.rest, { x: 1, y: 1, z: 1 });
    });
});

describe('physics in the places and the live model', () => {
    it("is read from a place's settings, and sent with its zone", async () => {
        const { makeConfig } = await import('../src/config.ts');
        const { placesOf } = await import('../src/world.ts');
        const { zonePhysics } = await import('../src/live.ts');
        const config = makeConfig({
            space: {
                enabled: true,
                places: [
                    { id: 'entry', title: 'The Entryway', exits: [{ name: 'up', to: 'void' }] },
                    { id: 'void', title: 'The Void', height: 40, physics: { mode: 'weightless', damping: 0.5 } },
                ],
            },
        });
        const [entry, voidPlace] = placesOf(config);
        assert.deepEqual(zonePhysics(entry!), { ...DefaultPhysics, level: 1, host: 'hub', height: 10 });
        assert.deepEqual(zonePhysics(voidPlace!), {
            ...DefaultPhysics,
            mode: 'weightless',
            damping: 0.5,
            level: 1,
            host: 'hub',
            height: 40,
        });
        //  a board's room or a MUD's entrance, which say nothing: gravity
        assert.equal(zonePhysics({}).mode, 'gravity');
        const bad = (place: Record<string, unknown>) =>
            makeConfig({ space: { enabled: true, places: [{ id: 'entry', title: 'E', ...place }] } });
        assert.throws(() => placesOf(bad({ height: 1 })), /height is in metres, 2 to 200/);
        assert.throws(() => placesOf(bad({ physics: { mode: 'surfaces' } })), /entry's physics: "surfaces"/);
    });
});

describe('jumping', () => {
    async function world(place: Record<string, unknown> = {}) {
        const { makeConfig } = await import('../src/config.ts');
        const { World } = await import('../src/world.ts');
        let clock = Date.UTC(2026, 11, 6, 12);
        const w = new World(makeConfig({ space: { enabled: true, places: [{ id: 'entry', title: 'E', ...place }] } }), () => clock);
        w.later = (_ms, fn) => fn();
        return { w, tick: (ms: number) => (clock += ms) };
    }
    const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

    it('under gravity: up a metre and back down where they stood, once at a time', async () => {
        const { w, tick } = await world();
        const start = w.enter(Ana).at;
        assert.equal(w.jump(Ana), null);
        const s = w.where.get(Ana)!;
        assert.deepEqual([s.at.x, s.at.z, s.at.y], [start.x, start.z, 0]);
        assert.ok(s.flight?.length);
        //  at the top, 1 m up, about 0.45 s in
        tick(452);
        near(w.whereNow(s).y, 1, 0.02);
        assert.equal(w.jump(Ana), "You're in the air already.");
        tick(1000);
        assert.equal(w.whereNow(s).y, 0);
        assert.equal(w.jump(Ana), null, 'down again: may jump again');
        assert.equal(w.jump(Ana, { x: 0, y: 0, z: 0 }), "You're in the air already.");
    });

    it('a jump toward somewhere goes a little way that way', async () => {
        const { w } = await world();
        const start = w.enter(Ana).at;
        w.jump(Ana, { x: 1, y: 0, z: 0 });
        assert.ok(w.where.get(Ana)!.at.x > start.x + 1);
    });

    it('weightless: a push that drifts to a stop, up if no way is given', async () => {
        const { w } = await world({ physics: { mode: 'weightless', damping: 1 } });
        w.enter(Ana);
        w.jump(Ana);
        const s = w.where.get(Ana)!;
        near(s.at.y, 4, 0.1);
        assert.equal(s.flight![0]!.kind, 'glide');
    });

});

describe('things thrown', () => {
    async function world(place: Record<string, unknown> = {}) {
        const { makeConfig } = await import('../src/config.ts');
        const { World } = await import('../src/world.ts');
        let clock = Date.UTC(2026, 11, 6, 12);
        const timers: { at: number; fn: () => void }[] = [];
        const w = new World(makeConfig({ space: { enabled: true, places: [{ id: 'entry', title: 'E', ...place }] } }), () => clock);
        w.later = (ms, fn) => timers.push({ at: clock + ms, fn });
        const tick = (ms: number) => {
            clock += ms;
            for (const t of timers.splice(0).filter(t => t.at <= clock || (timers.push(t), false))) {
                t.fn();
            }
        };
        return { w, tick };
    }

    it('come to rest where they were aimed, bounces and all, and go a minute after', async () => {
        const { w, tick } = await world();
        let changes = 0;
        w.onThings(() => changes++);
        const t = w.throwThing('entry', { x: 0, y: 1.2, z: 0 }, [8, -3], 'ball', 'person:ana');
        near(t.at.x, 8, 0.05);
        near(t.at.z, -3, 0.05);
        assert.equal(t.at.y, 0);
        assert.ok(t.flight.filter(p => 'arc' === p.kind).length >= 2, 'it bounced');
        assert.deepEqual(w.thingsIn('entry').map(x => x.id), [t.id]);
        assert.equal(changes, 1);
        tick(t.landsAt - Date.UTC(2026, 11, 6, 12) + 59_000);
        assert.equal(w.things.size, 1, 'still lying there');
        tick(2_000);
        assert.equal(w.things.size, 0, 'gone a minute after it landed');
        assert.equal(changes, 2);
    });

    it('stop at a wall when aimed past it, and can be picked up', async () => {
        const { w } = await world();
        const t = w.throwThing('entry', { x: 10, y: 1.2, z: 0 }, [40, 0], 'ball', 'person:ana');
        near(t.at.x, 15, 0.05);
        assert.equal(w.takeThing(t.id), true);
        assert.equal(w.takeThing(t.id), false);
    });

    it('glide to where they were aimed when weightless', async () => {
        const { w } = await world({ physics: { mode: 'weightless', damping: 1 } });
        const t = w.throwThing('entry', { x: 0, y: 2, z: 0 }, [0, 6], 'ball', 'person:ana');
        near(t.at.z, 6, 0.1);
        near(t.at.y, 2);
    });

    it("are a mob's to ask for", async () => {
        const { mobAskOf } = await import('../src/mobs.ts');
        assert.deepEqual(mobAskOf({ throw: { from: 'person:did:plc:a', to: [3, 4] }, fetch: true }), {
            throw: { from: 'person:did:plc:a', to: [3, 4] },
            fetch: true,
        });
        assert.deepEqual(mobAskOf({ throw: { to: [3, 4] } }), { throw: { from: null, to: [3, 4] }, fetch: false });
        assert.equal(mobAskOf({ throw: { to: 'there' } }), null);
    });
});

describe('headings: moving one way, with keys or a controller', () => {
    async function world(places: Record<string, unknown>[] = [{ id: 'entry', title: 'E' }]) {
        const { makeConfig } = await import('../src/config.ts');
        const { World } = await import('../src/world.ts');
        let clock = Date.UTC(2026, 11, 6, 12);
        const timers: { at: number; fn: () => void }[] = [];
        const w = new World(makeConfig({ space: { enabled: true, places } }), () => clock);
        w.later = (ms, fn) => timers.push({ at: clock + ms, fn });
        const tick = (ms: number) => {
            clock += ms;
            for (const t of timers.splice(0)) {
                if (t.at <= clock) {
                    t.fn();
                } else {
                    timers.push(t);
                }
            }
        };
        return { w, tick };
    }
    const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

    it('walks to the wall that way until stopped, keys not turning one (facing.md)', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.face(Ana, 90);
        tick(200);
        assert.equal(w.head(Ana, { x: 1, y: 0, z: 0 }), null);
        const s = w.where.get(Ana)!;
        assert.equal(s.at.x, 15, 'out to the east wall');
        assert.equal(s.facing, 90);
        assert.equal(s.speed, 4);
        tick(1000);
        near(w.whereNow(s).x, 4);
        w.stop(Ana);
        const stopped = w.where.get(Ana)!;
        near(stopped.at.x, 4);
        assert.equal(stopped.from, null);
        assert.equal(stopped.facing, 90, 'still facing as they did');
        //  going west, still facing east: backing; a view that looks
        //  (the 3D view) turns one with its heading's facing
        tick(200);
        w.head(Ana, { x: -1, y: 0, z: 0 });
        assert.equal(w.where.get(Ana)!.facing, 90, 'keys alone: not turned');
        tick(200);
        w.head(Ana, { x: -1, y: 0, z: 0 }, false, 270);
        assert.equal(w.where.get(Ana)!.facing, 270, 'looking west');
    });

    it('keeps a stop still waiting when a turn comes right after it', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.head(Ana, { x: 1, y: 0, z: 0 });
        tick(50);
        w.stop(Ana);
        w.face(Ana, 180);
        tick(200);
        const s = w.where.get(Ana)!;
        assert.equal(s.from, null, 'stopped, not running on');
        assert.equal(s.facing, 180, 'and turned');
    });

    it("gives a view's step back with the standing that answers it (H53)", async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.head(Ana, { x: 1, y: 0, z: 0 }, false, null, 'a:1');
        assert.equal(w.where.get(Ana)!.step, 'a:1');
        tick(200);
        w.stop(Ana, 'a:2');
        assert.equal(w.where.get(Ana)!.step, 'a:2');
        tick(200);
        w.head(Ana, { x: 1, y: 0, z: 0 });
        assert.equal(w.where.get(Ana)!.step, undefined);
    });

    it('takes the share of a stick pushed part way, and runs at twice the speed', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.head(Ana, { x: 0, y: 0, z: -0.4 });
        assert.equal(w.where.get(Ana)!.speed, 2, 'rounded up to half');
        assert.equal(w.where.get(Ana)!.at.z, -10, 'north, to the wall');
        tick(200);
        w.head(Ana, { x: 0, y: 0, z: -1 }, true);
        assert.equal(w.where.get(Ana)!.speed, 8);
    });

    it('keeps the latest of changes that come too fast, so a stop is never lost', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.head(Ana, { x: 1, y: 0, z: 0 });
        w.head(Ana, { x: -1, y: 0, z: 0 });
        w.stop(Ana);
        assert.equal(w.where.get(Ana)!.at.x, 15, 'the first, at once');
        tick(100);
        assert.equal(w.where.get(Ana)!.from, null, 'then the stop, the latest');
    });

    it('rises only where one may fly; when flying stops under gravity, falls', async () => {
        const { w, tick } = await world([
            { id: 'entry', title: 'E', exits: [{ name: 'up', to: 'loft' }], physics: { fly: false } },
            { id: 'loft', title: 'Loft', physics: { fly: true } },
        ]);
        w.enter(Ana);
        w.head(Ana, { x: 0, y: 1, z: 0 });
        assert.equal(w.where.get(Ana)!.at.y, 0, 'no flying here: up is nothing');
        w.move(Ana, 'loft', null, 'test');
        tick(200);
        w.head(Ana, { x: 0, y: 1, z: 0 });
        assert.equal(w.where.get(Ana)!.at.y, 10, 'up to the ceiling');
        tick(1000);
        w.stop(Ana);
        const falling = w.where.get(Ana)!;
        near(falling.from!.y, 4);
        assert.equal(falling.at.y, 0);
        assert.ok(falling.flight?.length, 'a fall');
    });

    it('takes them through a door they walk into', async () => {
        const { w, tick } = await world([
            { id: 'entry', title: 'E', exits: [{ name: 'north', to: 'garden' }] },
            { id: 'garden', title: 'G' },
        ]);
        w.enter(Ana);
        w.head(Ana, { x: 0, y: 0, z: -1 });
        assert.equal(w.where.get(Ana)!.place, 'entry');
        tick(10_000);
        assert.equal(w.where.get(Ana)!.place, 'garden');
    });
});

describe('gates', () => {
    const Garden = { id: 'garden', title: 'The Garden', gates: [{ name: 'ring', title: 'a shimmering ring', wall: 'west', at: 2, to: { place: 'void', gate: 'ring' } }] };
    const Void = {
        id: 'void',
        title: 'The Void',
        physics: { mode: 'weightless' },
        gates: [{ name: 'ring', title: 'a shimmering ring', wall: 'north', at: -4, width: 3, to: { place: 'garden', gate: 'ring' } }],
    };
    async function world(places: Record<string, unknown>[] = [Garden, Void]) {
        const { makeConfig } = await import('../src/config.ts');
        const { World } = await import('../src/world.ts');
        let clock = Date.UTC(2026, 11, 6, 12);
        const timers: { at: number; fn: () => void }[] = [];
        const w = new World(makeConfig({ space: { enabled: true, places } }), () => clock);
        w.later = (ms, fn) => timers.push({ at: clock + ms, fn });
        const tick = (ms: number) => {
            clock += ms;
            for (const t of timers.splice(0)) {
                if (t.at <= clock) {
                    t.fn();
                } else {
                    timers.push(t);
                }
            }
        };
        return { w, tick };
    }
    const Ana = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

    it('are read in pairs, each naming the other, and count as ways between places', async () => {
        const { makeConfig } = await import('../src/config.ts');
        const { placesOf } = await import('../src/world.ts');
        const places = placesOf(makeConfig({ space: { enabled: true, places: [Garden, Void] } }));
        assert.equal(places[1]!.gates![0]!.width, 3);
        const bad = (ps: unknown[], why: RegExp) => assert.throws(() => makeConfig({ space: { enabled: true, places: ps } }), why);
        bad([Garden, { ...Void, gates: [] }], /isn't there/);
        bad([Garden, { ...Void, gates: [{ ...Void.gates[0], name: 'hoop' }] }], /isn't there/);
        bad([{ ...Garden, gates: [{ ...Garden.gates[0], wall: 'up' }] }, Void], /north, east, south or west/);
        bad([{ ...Garden, gates: [{ ...Garden.gates[0], at: 99 }] }, Void], /on the wall/);
        bad([{ ...Garden, gates: [{ ...Garden.gates[0], width: 20 }] }, Void], /width 0.5 to 10/);
    });

    it('take someone through, by name, coming out a step in front of the other, facing in', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        assert.equal(w.go(Ana, 'ring'), null);
        assert.equal(w.where.get(Ana)!.near, 'gate:ring', 'walking up to it first');
        tick(10_000);
        const s = w.where.get(Ana)!;
        assert.equal(s.place, 'void');
        assert.ok(s.at.z < -7 && Math.abs(s.at.x + 4) < 1.5, `in front of the void's ring: ${s.at.x}, ${s.at.z}`);
        assert.equal(s.facing, 180, 'facing south, into the room');
        assert.equal(w.go(Ana, 'a shimmering ring'), null, 'by its title too');
    });

    it('may be seen through, or be windows one sees through but never goes through (the owner\'s, 2026-12-22)', async () => {
        const { makeConfig } = await import('../src/config.ts');
        const { placesOf } = await import('../src/world.ts');
        const seen = (g: Record<string, unknown>) => [{ ...Garden, exits: [{ name: 'north', to: 'void' }], gates: [{ ...Garden.gates[0], ...g }] }, { ...Void, gates: [{ ...Void.gates[0], ...g }] }];
        const places = placesOf(makeConfig({ space: { enabled: true, places: seen({ see: true }) } }));
        assert.equal(places[0]!.gates![0]!.see, true);
        assert.equal(places[0]!.gates![0]!.pass, undefined, 'gone through, unless it says');
        const bad = (ps: unknown[], why: RegExp) => assert.throws(() => makeConfig({ space: { enabled: true, places: ps } }), why);
        bad(seen({ see: 'yes' }), /"see" is true or false/);
        bad(seen({ pass: false }), /a window, seen through: "see": true/);
        bad([{ ...Garden, gates: [{ ...Garden.gates[0], see: true }] }, Void], /are one opening: both seen through or neither/);
        //  a window is no way between places: the void, reached only by one, can't be reached
        bad([Garden, { ...Void, gates: [{ ...Void.gates[0], see: true, pass: false }] }].map((p, i) => (0 === i ? { ...p, gates: [{ ...Garden.gates[0], see: true, pass: false }] } : p)), /void can't be reached/);
        //  one can't go through a window: not by name, not by walking into it
        const { w, tick } = await world(seen({ see: true, pass: false }));
        w.enter(Ana);
        assert.match(w.go(Ana, 'ring') ?? '', /A shimmering ring is a window: you can see through it, but not go through/);
        const a = w.anchor('garden', 'gate:ring')!;
        w.walk(Ana, a.x - 3, a.z);
        tick(10_000);
        assert.equal(w.where.get(Ana)!.place, 'garden', 'stopped by it, as by the wall');
    });

    it('are what one stands by on stopping in front of one, so the use button finds it', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        const a = w.anchor('garden', 'gate:ring')!;
        w.walk(Ana, a.x + 0.5, a.z + 0.5);
        tick(10_000);
        assert.equal(w.where.get(Ana)!.near, 'gate:ring');
        assert.equal(w.where.get(Ana)!.place, 'garden', 'by it, not through it');
    });

    it("are no way into a place one is kept out of", async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.mayEnter = (_did, place) => ('void' === place ? 'The Void is closed.' : null);
        assert.equal(w.go(Ana, 'ring'), 'The Void is closed.');
        tick(10_000);
        assert.equal(w.where.get(Ana)!.place, 'garden');
    });

    it('take one through when one walks into them', async () => {
        const { w, tick } = await world();
        w.enter(Ana);
        w.walk(Ana, -10, 2);
        tick(10_000);
        w.head(Ana, { x: -1, y: 0, z: 0 });
        tick(10_000);
        tick(10_000);
        assert.equal(w.where.get(Ana)!.place, 'void');
    });

    it('take a thrown thing through, to land in the far place, appearing there as it crosses', async () => {
        const { w, tick } = await world();
        let changes = 0;
        w.onThings(() => changes++);
        //  in the weightless void, thrown north at its ring
        const t = w.throwThing('void', { x: -4, y: 1.2, z: 0 } as never, [-4, -40], 'ball', 'person:ana');
        assert.equal(t.place, 'void');
        assert.equal(t.through, 'ring');
        near(t.at.z, -10, 0.05);
        assert.equal(t.final.place, 'garden');
        //  out of the garden's west ring going east, falling to its floor
        assert.ok(t.final.at.x > -15 && t.final.at.y === 0, `landed in the garden: ${JSON.stringify(t.final.at)}`);
        assert.deepEqual([...w.things.values()].map(x => x.place), ['void']);
        tick(t.landsAt - Date.UTC(2026, 11, 6, 12));
        assert.deepEqual([...w.things.values()].map(x => x.place), ['garden'], 'it crossed');
        assert.equal([...w.things.values()][0]!.id, t.final.id);
        assert.equal(changes, 2);
    });

    it("keep a thing out of a gate it may not pass (10b): off the opening as off the wall, by its own physics", async () => {
        const { w } = await world();
        const v = { x: 0, y: 0, z: -20 };
        const through = w.legsOf('void', { x: -4, y: 1.2, z: 0 } as never, v);
        assert.deepEqual(through.map(l => l.place), ['void', 'garden']);
        const kept = w.legsOf('void', { x: -4, y: 1.2, z: 0 } as never, v, {}, () => false);
        assert.deepEqual(kept.map(l => l.place), ['void']);
        //  (gliding, a thing stops at a wall: here, at the ring, not through it)
        assert.ok(kept[0]!.at.z >= -10, `kept in: ${JSON.stringify(kept[0]!.at)}`);
        //  its own drag over the place's: slows sooner
        const slow = w.legsOf('void', { x: -4, y: 1.2, z: 0 } as never, { x: 0, y: 0, z: 2 }, { damping: 4 });
        const plain = w.legsOf('void', { x: -4, y: 1.2, z: 0 } as never, { x: 0, y: 0, z: 2 });
        assert.ok(slow[0]!.at.z < plain[0]!.at.z, 'its own drag stops it sooner');
    });

    it('shape a drifting flight from a seed (10e): the same seed, the same path; kept in the room; at rest on the floor', async () => {
        const { drifting, DefaultPhysics } = await import('../src/physics.ts');
        const box = { hx: 5, hz: 5, height: 10 };
        const a = drifting(DefaultPhysics, box, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 1, z: -4 }, 0.8, 2, 42);
        const b = drifting(DefaultPhysics, box, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 1, z: -4 }, 0.8, 2, 42);
        const c = drifting(DefaultPhysics, box, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 1, z: -4 }, 0.8, 2, 43);
        assert.deepEqual(a, b);
        assert.notDeepEqual(a.pieces, c.pieces);
        assert.equal(a.rest.y, 0);
        assert.ok(a.pieces.every(p => Math.abs(p.at.x) <= 5 && Math.abs(p.at.z) <= 5));
        assert.equal(a.pieces[a.pieces.length - 1]!.kind, 'rest');
        //  lifted, it stays up longer than a plain arc would
        const plain = drifting(DefaultPhysics, box, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 1, z: -1 }, 0, 0, 1);
        const floaty = drifting(DefaultPhysics, box, { x: 0, y: 1.2, z: 0 }, { x: 0, y: 1, z: -1 }, 0.8, 0, 1);
        assert.ok(floaty.restMs > plain.restMs * 1.5);
    });

    it('map a crossing as a doorway does', async () => {
        const { throughGate } = await import('../src/world.ts');
        //  out of the garden's west wall going west and a little north; into
        //  the void by its north wall, going south (in) and still... west
        const r = throughGate({ x: 30, z: 20 }, { wall: 'west', at: 2 }, { x: 30, z: 20 }, { wall: 'north', at: -4 }, { x: -15, y: 1, z: 2.5 }, { x: -3, y: 1, z: -1 });
        near(r.v.z, 3, 0.001);
        near(r.v.x, -1, 0.001);
        assert.equal(r.v.y, 1);
        near(r.p.z, -9.95, 0.001);
        near(r.p.x, -3.5, 0.001);
    });
});
