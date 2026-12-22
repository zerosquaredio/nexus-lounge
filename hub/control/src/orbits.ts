//  Satellites in their real orbits (hub_development_plan.md H50, step 2):
//  each satellite's published elements (OMM, as CelesTrak gives them),
//  fetched by the hub a few times a day by group, kept beside the
//  database so a restart doesn't ask again, and handed to the views at
//  /space/orbits.json; each view works out where each satellite is with
//  SGP4 (vendor/satellite/, satellite.js's) from the hub's clock, as the
//  globe turns by it, so nothing is streamed. The hub works the same out
//  for text (/orbits).
//
//  CelesTrak is an outside service, so this is off unless the hub's admin
//  turns it on (space.orbits.enabled); its terms are kept: a group asked
//  for at most once every two hours, as a plain client naming no one.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { json2satrec } from '../vendor/satellite/io.js';
import { gstime, propagate } from '../vendor/satellite/propagation.js';
import { eciToGeodetic } from '../vendor/satellite/transforms.js';
import type { OMMJsonObject } from '../vendor/satellite/common-types.js';

//  The groups a hub may follow, as CelesTrak names them, and in words
export const OrbitGroups: Record<string, string> = {
    stations: 'space stations',
    'gps-ops': 'GPS satellites',
    weather: 'weather satellites',
    geo: 'geostationary satellites',
    starlink: 'Starlink satellites',
};
export const DefaultOrbitGroups = ['stations', 'gps-ops', 'weather', 'geo'];
//  CelesTrak asks for a group at most every two hours
export const MinEveryHours = 2;
const Source = 'https://celestrak.org/NORAD/elements/gp.php';
const MaxBytes = 16 * 1024 * 1024;
const MaxSats = 12_000;
const TimeoutMs = 30_000;
//  how often the feed looks whether a group is due
const LookMs = 10 * 60_000;

//  What a satellite's elements keep: those SGP4 needs, its name and ids
const Numbers = ['MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'EPHEMERIS_TYPE', 'NORAD_CAT_ID', 'ELEMENT_SET_NO', 'REV_AT_EPOCH', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'] as const;
const Strings = ['OBJECT_NAME', 'OBJECT_ID', 'EPOCH', 'CLASSIFICATION_TYPE'] as const;

export type Elements = OMMJsonObject;

export interface OrbitGroup {
    group: string;
    //  when the hub fetched it (ISO)
    at: string;
    sats: Elements[];
}

//  A satellite's elements as fetched, checked and trimmed to what's kept;
//  null if it isn't one
export function elementsOf(raw: unknown): Elements | null {
    if (!raw || 'object' !== typeof raw || Array.isArray(raw)) {
        return null;
    }
    const r = raw as Record<string, unknown>;
    const out: Record<string, string | number> = {};
    for (const k of Strings) {
        const v = r[k];
        if ('string' === typeof v && v.length <= 64) {
            out[k] = v;
        } else if ('OBJECT_NAME' === k || 'EPOCH' === k) {
            return null;
        }
    }
    for (const k of Numbers) {
        const v = r[k];
        if ('number' === typeof v && Number.isFinite(v)) {
            out[k] = v;
        } else if ('string' === typeof v && /^-?[\d.eE+-]{1,32}$/.test(v) && Number.isFinite(Number(v))) {
            out[k] = Number(v);
        } else if (!['EPHEMERIS_TYPE', 'ELEMENT_SET_NO', 'REV_AT_EPOCH', 'MEAN_MOTION_DDOT'].includes(k)) {
            return null;
        }
    }
    if (!/^\d{4}-\d\d-\d\dT[\d:.]+$/.test(String(out.EPOCH))) {
        return null;
    }
    return out as unknown as Elements;
}

//  A group's elements from CelesTrak
async function fetchGroup(group: string): Promise<unknown> {
    const res = await fetch(`${Source}?GROUP=${encodeURIComponent(group)}&FORMAT=json`, {
        headers: { 'user-agent': 'cyberspace-hub orbit feed', accept: 'application/json' },
        signal: AbortSignal.timeout(TimeoutMs),
        redirect: 'error',
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    if (text.length > MaxBytes) {
        throw new Error('too big');
    }
    return JSON.parse(text);
}

//  Where a satellite is at |ms|: over which latitude and longitude
//  (degrees), how high (km) and how fast (km/s); null if SGP4 can't say
export function whereIs(sat: Elements, ms: number): { lat: number; lon: number; km: number; speed: number } | null {
    try {
        const rec = json2satrec(sat);
        const pv = propagate(rec, new Date(ms));
        if (!pv || 'object' !== typeof pv.position || !pv.position) {
            return null;
        }
        const g = eciToGeodetic(pv.position, gstime(new Date(ms)));
        const v = pv.velocity;
        return {
            lat: (g.latitude * 180) / Math.PI,
            lon: (g.longitude * 180) / Math.PI,
            km: g.height,
            speed: v ? Math.hypot(v.x, v.y, v.z) : 0,
        };
    } catch {
        return null;
    }
}

//  the stations by the names people know them by
const SpokenNames: Record<string, string> = { 'ISS (ZARYA)': 'the ISS', 'CSS (TIANHE)': 'Tiangong' };

//  "12°S 160°W"
export function overWords(lat: number, lon: number): string {
    const l = ((((lon + 180) % 360) + 360) % 360) - 180;
    return `${Math.round(Math.abs(lat))}°${lat < 0 ? 'S' : 'N'} ${Math.round(Math.abs(l))}°${l < 0 ? 'W' : 'E'}`;
}

export class Orbits {
    onChange: (() => void) | null = null;
    private readonly dir: string;
    private readonly wanted: string[];
    private readonly everyMs: number;
    private readonly log: (line: string) => void;
    private readonly now: () => number;
    private readonly get: (group: string) => Promise<unknown>;
    private readonly groups = new Map<string, OrbitGroup>();
    private readonly tried = new Map<string, number>();
    private served: { body: Buffer; etag: string } | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private busy = false;

    constructor(
        dir: string,
        wanted: string[],
        everyHours: number,
        log: (line: string) => void = () => {},
        now: () => number = Date.now,
        get: (group: string) => Promise<unknown> = fetchGroup
    ) {
        this.dir = dir;
        this.wanted = wanted.filter(g => g in OrbitGroups);
        this.everyMs = Math.max(MinEveryHours, everyHours) * 3600_000;
        this.log = log;
        this.now = now;
        this.get = get;
        for (const g of this.wanted) {
            const kept = this.read(g);
            if (kept) {
                this.groups.set(g, kept);
            }
        }
    }

    //  Fetching what's due now, and every so often after
    start(): void {
        void this.tick();
        this.timer = setInterval(() => void this.tick(), LookMs);
        this.timer.unref?.();
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
        }
    }

    //  Each group that's due, one at a time: older than the admin's hours,
    //  and not asked for in the last two
    async tick(): Promise<void> {
        if (this.busy) {
            return;
        }
        this.busy = true;
        try {
            for (const g of this.wanted) {
                const have = this.groups.get(g);
                const age = have ? this.now() - Date.parse(have.at) : Infinity;
                const last = this.tried.get(g) ?? -Infinity;
                if (age < this.everyMs || this.now() - last < MinEveryHours * 3600_000) {
                    continue;
                }
                this.tried.set(g, this.now());
                try {
                    const raw = await this.get(g);
                    if (!Array.isArray(raw)) {
                        throw new Error('not a list');
                    }
                    const sats = raw.slice(0, MaxSats).map(elementsOf).filter((x): x is Elements => !!x);
                    if (!sats.length) {
                        throw new Error('no satellites in it');
                    }
                    const got: OrbitGroup = { group: g, at: new Date(this.now()).toISOString(), sats };
                    this.groups.set(g, got);
                    this.write(got);
                    this.served = null;
                    this.log(`orbits: ${g}, ${sats.length} satellites`);
                    this.onChange?.();
                } catch (e) {
                    this.log(`orbits: ${g} not fetched (${(e as Error).message}); kept what was had`);
                }
            }
        } finally {
            this.busy = false;
        }
    }

    //  What the hub has: when it last fetched, and how many satellites
    summary(): { at: string; count: number } | null {
        const all = [...this.groups.values()];
        if (!all.length) {
            return null;
        }
        return { at: all.map(g => g.at).sort().at(-1)!, count: all.reduce((n, g) => n + g.sats.length, 0) };
    }

    //  The groups as served to views, and its tag
    file(): { body: Buffer; etag: string } {
        if (!this.served) {
            const groups = this.wanted
                .filter(g => this.groups.has(g))
                .map(g => ({ group: g, title: OrbitGroups[g], at: this.groups.get(g)!.at, sats: this.groups.get(g)!.sats }));
            const body = Buffer.from(JSON.stringify({ source: 'CelesTrak', groups }));
            this.served = { body, etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"` };
        }
        return this.served;
    }

    //  Lines for text (/orbits [name]): where the space stations are now,
    //  or the satellites whose names have |name| in them
    words(name = ''): string[] {
        const want = name.trim().toLowerCase();
        const sum = this.summary();
        if (!sum) {
            return ['No orbits yet: the hub fetches them a few times a day, and has none so far.'];
        }
        const all = [...this.groups.values()].flatMap(g => g.sats.map(s => ({ s, group: g.group })));
        const picked = want
            ? all.filter(x => String(x.s.OBJECT_NAME).toLowerCase().includes(want)).slice(0, 8)
            : all.filter(x => 'stations' === x.group && /ISS \(ZARYA\)|CSS \(TIANHE\)|TIANGONG/i.test(String(x.s.OBJECT_NAME)));
        if (!picked.length) {
            return [want ? `No satellite here is called that (${sum.count} in all).` : `${sum.count} satellites; /orbits NAME for one, as /orbits hubble.`];
        }
        const now = this.now();
        const lines = picked.map(({ s }) => {
            const w = whereIs(s, now);
            const label = SpokenNames[String(s.OBJECT_NAME)] ?? String(s.OBJECT_NAME);
            return w ? `${label}: over ${overWords(w.lat, w.lon)}, ${Math.round(w.km).toLocaleString('en')} km up, at ${w.speed.toFixed(1)} km/s.` : `${label}: its orbit can't be worked out now.`;
        });
        lines.push(`From CelesTrak, ${sum.count} satellites, fetched ${sum.at.slice(0, 16).replace('T', ' ')} UTC.`);
        return lines;
    }

    private path(group: string): string {
        return join(this.dir, `${group}.json`);
    }

    private read(group: string): OrbitGroup | null {
        try {
            if (!existsSync(this.path(group))) {
                return null;
            }
            const raw = JSON.parse(readFileSync(this.path(group), 'utf8')) as { at?: unknown; sats?: unknown };
            const sats = Array.isArray(raw.sats) ? raw.sats.map(elementsOf).filter((x): x is Elements => !!x) : [];
            return 'string' === typeof raw.at && !Number.isNaN(Date.parse(raw.at)) && sats.length ? { group, at: raw.at, sats } : null;
        } catch {
            return null;
        }
    }

    private write(g: OrbitGroup): void {
        try {
            mkdirSync(this.dir, { recursive: true });
            const tmp = `${this.path(g.group)}.tmp`;
            writeFileSync(tmp, JSON.stringify({ at: g.at, sats: g.sats }));
            renameSync(tmp, this.path(g.group));
        } catch (e) {
            this.log(`orbits: couldn't keep ${g.group} (${(e as Error).message})`);
        }
    }
}
