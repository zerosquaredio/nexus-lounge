//  The Earth's pictures from NASA's EPIC (epic.ts, H50): the list checked,
//  four pictures kept spread over the day, each fetched once, the rest
//  deleted, and the whole kept across a restart. Nothing asked of NASA:
//  the list and the pictures are made up here.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Epic, pictureOf, spread } from '../src/epic.ts';
import { makeConfig } from '../src/config.ts';

const entry = (hhmm: string, day = '20') => ({
    image: `epic_1b_202612${day}${hhmm}00`,
    date: `2026-12-${day} ${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00`,
    centroid_coordinates: { lat: -28.9, lon: 167.1 },
    dscovr_j2000_position: { x: 29993, y: -1208544, z: -667464 },
});
const Day = ['0059', '0309', '0519', '0729', '0939', '1149', '1400', '1610', '1820', '2030', '2240'].map(t => entry(t));
const Jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

describe("EPIC's pictures", () => {
    it('reads an entry only as NASA lists one, near L1', () => {
        const p = pictureOf(Day[0])!;
        assert.equal(p.image, 'epic_1b_20261220005900');
        assert.equal(p.at, '2026-12-20T00:59:00.000Z');
        assert.deepEqual(p.centre, { lat: -28.9, lon: 167.1 });
        assert.equal(pictureOf({ ...Day[0], image: '../../etc/passwd' }), null);
        assert.equal(pictureOf({ ...Day[0], dscovr_j2000_position: { x: 1, y: 2, z: 3 } }), null, 'not where DSCOVR is');
        assert.equal(pictureOf({ ...Day[0], date: 'yesterday' }), null);
    });

    it('spreads its choice over the day', () => {
        assert.deepEqual(spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 4), [1, 4, 8, 11]);
        assert.deepEqual(spread([1, 2], 4), [1, 2]);
    });

    it('keeps four pictures of the newest day, fetching each once and letting the old go', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'epic-'));
        let list: unknown = Day;
        const asked: string[] = [];
        let now = Date.parse('2026-12-22T12:00:00Z');
        const lines: string[] = [];
        const e = new Epic(dir, 3, l => lines.push(l), () => now, async () => list, async image => {
            asked.push(image);
            return 'epic_1b_20261220072900' === image && asked.filter(a => a === image).length === 1 ? Buffer.from('<html>') : Jpeg;
        });
        await e.tick();
        //  one wasn't a JPEG: three kept
        assert.equal(e.summary()!.count, 3);
        assert.match(lines.join('\n'), /epic_1b_20261220072900 not fetched \(not a JPEG\)/);
        const served = JSON.parse(e.file().body.toString()) as { pictures: { image: string; url: string }[] };
        assert.deepEqual(served.pictures.map(p => p.url), ['/space/epic/epic_1b_20261220005900.jpg', '/space/epic/epic_1b_20261220161000.jpg', '/space/epic/epic_1b_20261220224000.jpg']);
        assert.deepEqual(e.picture('epic_1b_20261220005900'), Jpeg);
        assert.equal(e.picture('epic_1b_20261220031000'), null, 'only those kept');
        //  not due again for three hours
        await e.tick();
        assert.equal(asked.length, 4);
        //  a new day: its four fetched, the old day's deleted
        now += 3 * 3600_000;
        list = Day.map(d => ({ ...entry(d.date.slice(11, 13) + d.date.slice(14, 16), '21') }));
        await e.tick();
        assert.equal(e.summary()!.count, 4);
        assert.equal(e.summary()!.at, '2026-12-21T22:40:00.000Z');
        assert.equal(existsSync(join(dir, 'epic_1b_20261220005900.jpg')), false);
        //  kept across a restart, without asking again
        const again = new Epic(dir, 3, () => {}, () => now, async () => {
            throw new Error('not asked');
        });
        assert.equal(again.summary()!.count, 4);
        await again.tick();
        assert.equal(again.summary()!.count, 4);
        rmSync(dir, { recursive: true, force: true });
    });

    it('keeps what it had when the list fails', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'epic-'));
        let fail = false;
        let now = 0;
        const e = new Epic(dir, 3, () => {}, () => now, async () => {
            if (fail) {
                throw new Error('HTTP 503');
            }
            return Day;
        }, async () => Jpeg);
        await e.tick();
        fail = true;
        now += 4 * 3600_000;
        await e.tick();
        assert.equal(e.summary()!.count, 4);
        rmSync(dir, { recursive: true, force: true });
    });

    it('is off unless the admin turns it on', () => {
        assert.equal(makeConfig().space.epic.enabled, false);
        assert.equal(makeConfig().space.epic.everyHours, 3);
        assert.throws(() => makeConfig({ space: { epic: { everyHours: 0.5 } } }), /space.epic.everyHours is 1 to 24/);
    });
});
