import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error: a browser script, plain JavaScript without types
import { eciToRoom, Globe, raisedKm, siderealAngle, subsolar, sunDirection } from '../web/space_globe.js';
import { terminator } from '../web/sky_math.js';

const at = (iso: string) => Date.parse(iso);
const near = (a: number, b: number, within: number, what: string) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, not ${b} ± ${within}`);

test("a space room's sky and Earth, from the hub's clock (H50)", async t => {
    await t.test('puts the sun overhead where it is: equinox, solstices, noon at Greenwich', () => {
        //  the March equinox of 2024, 03:06 UTC: overhead on the equator
        near(subsolar(at('2024-03-20T03:06:00Z')).lat, 0, 0.05, 'equinox latitude');
        //  the June solstice of 2024, 20:51 UTC: the Tropic of Cancer
        near(subsolar(at('2024-06-20T20:51:00Z')).lat, 23.44, 0.05, 'June solstice');
        //  the December solstice of 2024, 09:20 UTC: the Tropic of Capricorn
        near(subsolar(at('2024-12-21T09:20:00Z')).lat, -23.44, 0.05, 'December solstice');
        //  noon at Greenwich on 2024-04-15, when the sun's time and the
        //  clock's agree to a minute (the equation of time near 0)
        near(subsolar(at('2024-04-15T12:00:00Z')).lon, 0, 0.5, 'longitude at noon');
        //  and six hours later, a quarter of the way round to the west
        near(subsolar(at('2024-04-15T18:00:00Z')).lon, -90, 0.5, 'longitude at six');
        const s = sunDirection(at('2024-06-20T20:51:00Z'));
        near(Math.hypot(s.x, s.y, s.z), 1, 1e-9, 'a unit vector');
    });

    await t.test('turns the Earth by sidereal time: a full turn in 23 h 56 min 4 s', () => {
        //  Greenwich sidereal time at 2000-01-01 12:00 UT: 280.46°
        near((siderealAngle(at('2000-01-01T12:00:00Z')) * 180) / Math.PI, 280.46, 0.01, 'at J2000');
        const a = siderealAngle(at('2024-06-01T00:00:00Z'));
        const b = siderealAngle(at('2024-06-01T00:00:00Z') + 86164091);
        near(Math.abs(b - a) % (2 * Math.PI), 0, 1e-4, 'a sidereal day');
    });

    await t.test("maps the Earth's frame to the room's: north up, right-handed", () => {
        const north = eciToRoom(0, 0, 1);
        assert.deepEqual([north.x, north.y, north.z], [0, 1, -0]);
        const east = eciToRoom(0, 1, 0);
        assert.deepEqual([east.x, east.y, east.z], [0, 0, -1]);
    });
});

test("satellites' raised heights (the owner's, 2026-12-22) lift low orbits most, high ones barely, and leave geostationary where it is", () => {
    assert.ok(Math.abs(raisedKm(420) - 3877) < 5, String(raisedKm(420)));
    assert.ok(Math.abs(raisedKm(35786) - 35786) < 1e-6);
    assert.ok(raisedKm(20200) < 35786 && raisedKm(20200) > 20200);
    assert.equal(raisedKm(0), 0);
});

test("the night side's edge on a world map: day where the sun is overhead, night opposite", async () => {
    const ms = Date.parse('2024-06-20T20:51:00Z');
    const s = subsolar(ms);
    const t = terminator(ms, 2);
    //  the June solstice: the sun over the north, so the south pole dark
    assert.equal(t.darkPole, -1);
    assert.equal(t.line.length, 181);
    //  under the sun the line is far to the south (the day side reaches
    //  past the equator), and opposite it far to the north
    const at = (lon: number) => t.line.reduce((a, p) => (Math.abs(p[0]! - lon) < Math.abs(a[0]! - lon) ? p : a))[1]!;
    assert.ok(at(s.lon) < -60, `under the sun: ${at(s.lon)}`);
    const opposite = s.lon > 0 ? s.lon - 180 : s.lon + 180;
    assert.ok(at(opposite) > 60, `opposite: ${at(opposite)}`);
});

test("the Earth's pictures leave the graphics card with the last globe that shows them, and serve the next", t => {
    //  what three.js asks of a page to fetch a picture
    const g = globalThis as { document?: unknown };
    const had = g.document;
    g.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
    t.after(() => (had === undefined ? delete g.document : (g.document = had)));
    const a = new Globe('earth', 2, 'high');
    const b = new Globe('earth', 4, 'high');
    const day = a.material.uniforms.day.value;
    assert.equal(b.material.uniforms.day.value, day, 'one picture for both');
    let freed = 0;
    day.addEventListener('dispose', () => freed++);
    a.dispose();
    a.dispose();
    assert.equal(freed, 0, 'the other still shows it, and a globe is only let go once');
    b.dispose();
    assert.equal(freed, 1);
    const c = new Globe('earth', 2, 'high');
    assert.equal(c.material.uniforms.day.value, day, 'the same picture again');
    c.dispose();
    assert.equal(freed, 2);
});
