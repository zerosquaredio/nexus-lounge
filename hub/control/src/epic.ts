//  The Earth's sunlit side as NASA's EPIC camera saw it (hub_development_plan.md
//  H50, EPIC's pictures): EPIC, on NOAA's DSCOVR at the L1 point between
//  the Earth and the sun, photographs the whole sunlit disc about every
//  two hours; NASA lists each picture (its moment, and where DSCOVR was) at
//  epic.gsfc.nasa.gov, public domain, a day or two after it's taken. The
//  hub keeps a few pictures spread over the newest day listed, beside the
//  database, and serves them with their positions at /space/epic.json and
//  /space/epic/<name>.jpg; a globe connected to the hub lays them over its
//  day side (web/space_globe.js), so the clouds are real, if a day or two
//  old. Views never ask NASA.
//
//  An outside service, so off unless the hub's admin turns it on
//  (space.epic.enabled); its list read no more than every few hours, and
//  only the pictures kept fetched, each once.

import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fetchCapped, keepFile, Poller, served } from './feed.ts';

const Source = 'https://epic.gsfc.nasa.gov';
const Client = 'cyberspace-hub earth pictures';
const TimeoutMs = 60_000;
//  the list (a day's, about 11 entries, 13 KB) and a picture (a JPEG,
//  1080 px, about 260 KB)
const MaxListBytes = 1024 * 1024;
const MaxPictureBytes = 3 * 1024 * 1024;
//  how many pictures are kept, spread over the day, so the whole globe
//  turns under one or another (four, a quarter of a day apart)
export const KeepPictures = 4;
//  how often the feed looks whether it's due
const LookMs = 15 * 60_000;
export const MinEveryHours = 1;

//  One picture as listed: its name, when it was taken (ISO, UTC), where
//  DSCOVR was (km, J2000, from the Earth's centre), and the disc's middle
export interface EpicPicture {
    image: string;
    at: string;
    dscovr: { x: number; y: number; z: number };
    centre: { lat: number; lon: number };
}

//  A picture's entry as listed, checked; null if it isn't one
export function pictureOf(raw: unknown): EpicPicture | null {
    if (!raw || 'object' !== typeof raw) {
        return null;
    }
    const r = raw as Record<string, unknown>;
    const image = String(r.image ?? '');
    const date = String(r.date ?? '');
    if (!/^epic_1b_\d{14}$/.test(image) || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date)) {
        return null;
    }
    const d = r.dscovr_j2000_position as Record<string, unknown> | undefined;
    const c = r.centroid_coordinates as Record<string, unknown> | undefined;
    const n = (v: unknown) => ('number' === typeof v && Number.isFinite(v) ? v : null);
    const [x, y, z, lat, lon] = [n(d?.x), n(d?.y), n(d?.z), n(c?.lat), n(c?.lon)];
    if (null === x || null === y || null === z || null === lat || null === lon) {
        return null;
    }
    //  near L1: a million and a half kilometres out, give or take
    const far = Math.hypot(x, y, z);
    if (far < 1e6 || far > 2e6) {
        return null;
    }
    return { image, at: `${date.replace(' ', 'T')}.000Z`, dscovr: { x, y, z }, centre: { lat, lon } };
}

//  |count| of |list| (in the order taken), spread evenly from first to last
export function spread<T>(list: T[], count: number): T[] {
    if (list.length <= count) {
        return list.slice();
    }
    const out: T[] = [];
    for (let i = 0; i < count; i++) {
        const p = list[Math.round((i * (list.length - 1)) / (count - 1))]!;
        if (!out.includes(p)) {
            out.push(p);
        }
    }
    return out;
}

//  The newest day's list, from NASA
async function fetchList(): Promise<unknown> {
    const body = await fetchCapped(`${Source}/api/natural`, 'application/json', MaxListBytes, TimeoutMs, Client);
    return JSON.parse(body.toString('utf8'));
}

//  A picture, as NASA's archive keeps it: by the day it was taken
async function fetchPicture(image: string): Promise<Buffer> {
    const d = /^epic_1b_(\d{4})(\d\d)(\d\d)/.exec(image)!;
    return fetchCapped(`${Source}/archive/natural/${d[1]}/${d[2]}/${d[3]}/jpg/${image}.jpg`, 'image/jpeg', MaxPictureBytes, TimeoutMs, Client);
}

export class Epic extends Poller {
    onChange: (() => void) | null = null;
    private readonly dir: string;
    private readonly everyMs: number;
    private readonly log: (line: string) => void;
    private readonly now: () => number;
    private readonly getList: () => Promise<unknown>;
    private readonly getPicture: (image: string) => Promise<Buffer>;
    private kept: EpicPicture[] = [];
    private checked = -Infinity;
    private served: { body: Buffer; etag: string } | null = null;

    constructor(
        dir: string,
        everyHours: number,
        log: (line: string) => void = () => {},
        now: () => number = Date.now,
        getList: () => Promise<unknown> = fetchList,
        getPicture: (image: string) => Promise<Buffer> = fetchPicture
    ) {
        super(LookMs);
        this.dir = dir;
        this.everyMs = Math.max(MinEveryHours, everyHours) * 3600_000;
        this.log = log;
        this.now = now;
        this.getList = getList;
        this.getPicture = getPicture;
        //  what was kept before a restart, where its pictures are still here
        try {
            const raw = JSON.parse(readFileSync(join(dir, 'epic.json'), 'utf8')) as { pictures?: unknown[]; checked?: unknown };
            this.kept = (raw.pictures ?? []).map(pictureOf).filter((p): p is EpicPicture => !!p && existsSync(this.path(p.image)));
            this.checked = 'number' === typeof raw.checked ? raw.checked : -Infinity;
        } catch {
            this.kept = [];
        }
    }

    private path(image: string): string {
        return join(this.dir, `${image}.jpg`);
    }

    //  The newest day's list, when it's due: the pictures to keep, spread
    //  over it, each fetched once; those no longer kept deleted
    protected async poll(): Promise<void> {
        if (this.now() - this.checked < this.everyMs) {
            return;
        }
        this.checked = this.now();
        try {
            const raw = await this.getList();
            if (!Array.isArray(raw)) {
                throw new Error('not a list');
            }
            const listed = raw.map(pictureOf).filter((p): p is EpicPicture => !!p).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
            if (!listed.length) {
                throw new Error('no pictures in it');
            }
            const wanted = spread(listed, KeepPictures);
            const have = new Set(this.kept.map(p => p.image));
            const got: EpicPicture[] = [];
            for (const p of wanted) {
                if (have.has(p.image) && existsSync(this.path(p.image))) {
                    got.push(p);
                    continue;
                }
                try {
                    const body = await this.getPicture(p.image);
                    //  a JPEG, or nothing
                    if (body.length < 4 || 0xff !== body[0] || 0xd8 !== body[1] || 0xff !== body[2]) {
                        throw new Error('not a JPEG');
                    }
                    keepFile(this.dir, `${p.image}.jpg`, body);
                    got.push(p);
                } catch (e) {
                    this.log(`epic: ${p.image} not fetched (${(e as Error).message})`);
                }
            }
            if (!got.length) {
                throw new Error('none of its pictures fetched');
            }
            const changed = got.map(p => p.image).join() !== this.kept.map(p => p.image).join();
            for (const p of this.kept) {
                if (!got.some(g => g.image === p.image)) {
                    rmSync(this.path(p.image), { force: true });
                }
            }
            this.kept = got;
            keepFile(this.dir, 'epic.json', JSON.stringify({ checked: this.checked, pictures: got.map(p => ({ image: p.image, date: p.at.slice(0, 19).replace('T', ' '), dscovr_j2000_position: p.dscovr, centroid_coordinates: p.centre })) }));
            if (changed) {
                this.served = null;
                this.log(`epic: ${got.length} pictures, the newest taken ${got.at(-1)!.at.slice(0, 16).replace('T', ' ')} UTC`);
                this.onChange?.();
            }
        } catch (e) {
            this.log(`epic: the list not read (${(e as Error).message}); kept what was had`);
        }
    }

    //  What the hub has: when the newest picture was taken, and how many
    summary(): { at: string; count: number } | null {
        return this.kept.length ? { at: this.kept.at(-1)!.at, count: this.kept.length } : null;
    }

    //  The pictures as served to views, with where each was taken from
    file(): { body: Buffer; etag: string } {
        if (!this.served) {
            const pictures = this.kept.map(p => ({ ...p, url: `/space/epic/${p.image}.jpg` }));
            this.served = served(Buffer.from(JSON.stringify({ source: 'NASA EPIC (DSCOVR), public domain', pictures })));
        }
        return this.served;
    }

    //  A kept picture's JPEG, by its name; null for any other
    picture(image: string): Buffer | null {
        if (!this.kept.some(p => p.image === image)) {
            return null;
        }
        try {
            return readFileSync(this.path(image));
        } catch {
            return null;
        }
    }
}
