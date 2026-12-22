//  Satellites in their real orbits (orbits.ts, H50 step 2): elements
//  checked as fetched, fetched on the admin's schedule and never more
//  often than CelesTrak asks, kept beside the database, served to views,
//  worked out for text; off unless turned on; a globe wired to the hub's
//  node when it shows them

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { elementsOf, Orbits, overWords, places, whereIs } from '../src/orbits.ts';
import { launchYear, overPlace, periodMinutes, placeAt } from '../web/sat_facts.js';
import { makeConfig } from '../src/config.ts';
import { linksOf } from '../src/live.ts';

const Iss = {
    OBJECT_NAME: 'ISS (ZARYA)',
    OBJECT_ID: '1998-067A',
    EPOCH: '2026-12-20T12:00:00.000000',
    MEAN_MOTION: 15.5,
    ECCENTRICITY: 0.0005,
    INCLINATION: 51.64,
    RA_OF_ASC_NODE: 120,
    ARG_OF_PERICENTER: 90,
    MEAN_ANOMALY: 270,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: 'U',
    NORAD_CAT_ID: 25544,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 50000,
    BSTAR: 0.0002,
    MEAN_MOTION_DOT: 0.0001,
    MEAN_MOTION_DDOT: 0,
};
const Gps = { ...Iss, OBJECT_NAME: 'GPS BIIR-2 (PRN 13)', OBJECT_ID: '1997-035A', NORAD_CAT_ID: 24876, MEAN_MOTION: 2.0056, INCLINATION: 55, ECCENTRICITY: 0.005 };
const Hour = 3600_000;

describe("a satellite's elements", () => {
    it('are kept as SGP4 needs them, checked, numbers given as text read as numbers', () => {
        assert.deepEqual(elementsOf(Iss), Iss);
        assert.equal(elementsOf({ ...Iss, MEAN_MOTION: '15.5' })!.MEAN_MOTION, 15.5);
        assert.equal((elementsOf({ ...Iss, EXTRA: 'x' }) as Record<string, unknown>).EXTRA, undefined);
        assert.equal(elementsOf({ ...Iss, OBJECT_NAME: undefined }), null);
        assert.equal(elementsOf({ ...Iss, INCLINATION: 'lots' }), null);
        assert.equal(elementsOf({ ...Iss, EPOCH: 'yesterday' }), null);
        assert.equal(elementsOf([Iss]), null);
    });

    it('put the ISS a little over 400 km up, at 7.6 km/s, within its 51.6 degrees', () => {
        const w = whereIs(elementsOf(Iss)!, Date.parse('2026-12-21T00:00:00Z'))!;
        assert.ok(w.km > 380 && w.km < 460, `${w.km} km`);
        assert.ok(w.speed > 7.5 && w.speed < 7.8);
        assert.ok(Math.abs(w.lat) <= 52);
        assert.equal(overWords(-12.3, -160.4), '12°S 160°W');
        assert.equal(overWords(5, 190), '5°N 170°W');
        assert.equal(overWords(-0.3, 0.2), '0° 0°');
        //  what lies under a place (looks/globe/places.json, Natural Earth)
        const p = places()!;
        assert.equal(placeAt(p, 51.5, -0.1), 'the United Kingdom');
        assert.equal(placeAt(p, 35.7, 139.7), 'Japan');
        assert.equal(placeAt(p, -12, -160), 'the South Pacific');
        assert.equal(placeAt(p, 30, -150), 'the North Pacific');
        assert.equal(placeAt(p, 25, -90), 'the Gulf of Mexico');
        assert.equal(placeAt(p, -80, 0), 'Antarctica');
        assert.equal(placeAt(p, 15, 88), 'the Bay of Bengal');
        assert.equal(placeAt(p, 89.9, 179.9) !== null && placeAt(p, -89.9, -180) !== null, true, 'the edges');
        assert.equal(overPlace(-12.3, -160.4, p), 'the South Pacific (12°S 160°W)');
        assert.equal(overPlace(-12.3, -160.4, null), '12°S 160°W');
        assert.equal(launchYear(elementsOf(Iss)!), 1998);
        assert.equal(launchYear({ ...elementsOf(Iss)!, OBJECT_ID: 'UNKNOWN' }), null);
        assert.equal(Math.round(periodMinutes(elementsOf(Iss)!)!), 93);
    });
});

describe('the orbit feed', () => {
    function feed(get: (g: string) => Promise<unknown>, at: number, dir = mkdtempSync(join(tmpdir(), 'orbits-'))) {
        const clock = { now: at };
        const asked: string[] = [];
        const o = new Orbits(dir, ['stations', 'gps-ops'], 6, () => {}, () => clock.now, async g => {
            asked.push(g);
            return get(g);
        });
        return { o, clock, asked, dir };
    }
    const Groups: Record<string, unknown[]> = { stations: [Iss], 'gps-ops': [Gps] };

    it('fetches each group when due, keeps it, and serves it to views', async () => {
        const { o, asked, dir } = feed(async g => Groups[g], Date.parse('2026-12-22T10:00:00Z'));
        let told = 0;
        o.onChange = () => told++;
        await o.tick();
        assert.deepEqual(asked, ['stations', 'gps-ops']);
        assert.equal(told, 2);
        assert.deepEqual(o.summary(), { at: '2026-12-22T10:00:00.000Z', count: 2 });
        const served = JSON.parse(o.file().body.toString()) as { source: string; groups: { group: string; title: string; sats: unknown[] }[] };
        assert.equal(served.source, 'CelesTrak');
        assert.deepEqual(served.groups.map(g => [g.group, g.title, g.sats.length]), [['stations', 'space stations', 1], ['gps-ops', 'GPS satellites', 1]]);
        assert.match(o.file().etag, /^"[0-9a-f]{32}"$/);
        //  a restart reads what was kept, asking for nothing
        const again = feed(async g => Groups[g], Date.parse('2026-12-22T11:00:00Z'), dir);
        await again.o.tick();
        assert.deepEqual(again.asked, []);
        assert.equal(again.o.summary()!.count, 2);
        rmSync(dir, { recursive: true, force: true });
    });

    it("asks again only after the admin's hours, never sooner than two, and keeps what it had when a fetch fails", async () => {
        let fail = false;
        const { o, clock, asked, dir } = feed(async g => {
            if (fail) {
                throw new Error('HTTP 503');
            }
            return Groups[g];
        }, Date.parse('2026-12-22T10:00:00Z'));
        await o.tick();
        clock.now += 5 * Hour;
        await o.tick();
        assert.equal(asked.length, 2, 'not yet: six hours apart');
        clock.now += 1 * Hour;
        fail = true;
        await o.tick();
        assert.equal(asked.length, 4, 'due, asked, and failed');
        assert.equal(o.summary()!.count, 2, 'what it had, kept');
        clock.now += 1 * Hour;
        fail = false;
        await o.tick();
        assert.equal(asked.length, 4, 'not again within two hours of asking');
        clock.now += 1 * Hour;
        await o.tick();
        assert.equal(asked.length, 6);
        assert.equal(o.summary()!.at, new Date(clock.now).toISOString());
        rmSync(dir, { recursive: true, force: true });
    });

    it('takes nothing that is not a list of elements', async () => {
        const { o, dir } = feed(async () => ({ error: 'No GP data found' }), Date.now());
        await o.tick();
        assert.equal(o.summary(), null);
        assert.match(o.words()[0]!, /No orbits yet/);
        rmSync(dir, { recursive: true, force: true });
    });

    it('says where the space stations are, or a satellite by name, for text', async () => {
        const { o, dir } = feed(async g => Groups[g], Date.parse('2026-12-21T00:00:00Z'));
        await o.tick();
        const lines = o.words();
        assert.match(lines.shift()!, /^The sun is overhead above [A-Z\w][^(]* \(\d+°[NS]? \d+°[EW]?\); the half of the Earth round it is in daylight\.$/);
        assert.match(lines[0]!, /^the ISS: over [^(]+ \(\d+°[NS]? \d+°[EW]?\), 4\d\d km up, at 7\.\d km\/s\.$/);
        assert.match(lines.at(-1)!, /From CelesTrak, 2 satellites, fetched 2026-12-21 00:00 UTC/);
        assert.match(o.words('gps')[0]!, /^GPS BIIR-2 \(PRN 13\): over .*, 20,\d{3} km up/);
        assert.match(o.words('nothing like it')[0]!, /No satellite here is called that/);
        //  one asked for by name: its orbit and ids too (as a click on it
        //  in 3D says: web/sat_facts.js)
        assert.match(o.words('zarya')[0]!, /^the ISS: over .*, 4\d\d km up, at 7\.\d km\/s; once round in 93 minutes, 51\.6° to the equator; no\. 25544, up since 1998\.$/);
        rmSync(dir, { recursive: true, force: true });
    });
});

describe('the orbit feed in the settings', () => {
    it("is off unless the admin turns it on, and checks what's given", () => {
        assert.equal(makeConfig().space.orbits.enabled, false);
        assert.deepEqual(makeConfig().space.orbits.groups, ['stations', 'gps-ops', 'weather', 'geo']);
        assert.equal(makeConfig({ space: { orbits: { enabled: true } } }).space.orbits.everyHours, 6);
        assert.throws(() => makeConfig({ space: { orbits: { groups: ['debris'] } } }), /space.orbits.groups is a list of stations/);
        assert.throws(() => makeConfig({ space: { orbits: { everyHours: 1 } } }), /space.orbits.everyHours is 2 to 72/);
    });
});

describe("a globe's wire", () => {
    it("runs to the room's node interface from the hub's node once its data input is connected, and not before", () => {
        const globe = { id: 'built:i1', type: 'built', zone: 'zone:orbit', globe: 'earth' };
        assert.deepEqual(linksOf([globe] as never), []);
        const links = linksOf([{ ...globe, node: 'hub', orbits: { at: '2026-12-22T10:00:00.000Z', count: 2 } }] as never);
        assert.equal(links.length, 1);
        assert.deepEqual([links[0]!.kind, links[0]!.node, links[0]!.of, links[0]!.to], ['data', 'hub', 'hub', 'iface:zone:orbit']);
        //  wired to a node of its builder's choosing, that node's
        const own = linksOf([{ ...globe, orbits: { at: 'x', count: 1 }, node: 'did:plc:someone' }] as never);
        assert.equal(own[0]!.node, 'did:plc:someone');
    });
});
