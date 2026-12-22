//  What's known of a satellite from its published elements (H50 step 3):
//  where it is, how high and fast, how long it takes round, how steep its
//  orbit is, its catalogue number and the year it went up. Shared by the
//  hub (orbits.ts, for /orbits in text) and the 3D view (space_globe.js, a
//  satellite clicked), so both say the same. Everything here is in the
//  orbit feed already: nothing more is fetched.

import { json2satrec } from '../vendor/satellite/io.js';
import { gstime, propagate } from '../vendor/satellite/propagation.js';
import { eciToGeodetic } from '../vendor/satellite/transforms.js';

//  the stations by the names people know them by
export const SpokenNames = { 'ISS (ZARYA)': 'the ISS', 'CSS (TIANHE)': 'Tiangong' };

//  the groups, in words (one satellite's)
export const GroupWords = {
    stations: 'a space station',
    'gps-ops': 'a GPS satellite',
    weather: 'a weather satellite',
    geo: 'a geostationary satellite',
    starlink: 'a Starlink satellite',
};

//  "12°S 160°W"
//  (on the equator or a meridian rounded to 0°: no N or S, E or W)
export function overWords(lat, lon) {
    const l = ((((lon + 180) % 360) + 360) % 360) - 180;
    const part = (v, minus, plus) => {
        const n = Math.round(Math.abs(v));
        return 0 === n || 180 === n ? `${n}°` : `${n}°${v < 0 ? minus : plus}`;
    };
    return `${part(lat, 'S', 'N')} ${part(l, 'W', 'E')}`;
}

//  Where a satellite is at |ms| (its SGP4 record |rec|, or its elements):
//  over which latitude and longitude (degrees), how high (km) and how fast
//  (km/s); null if SGP4 can't say
export function whereIs(sat, ms) {
    try {
        const rec = sat && sat.satnum ? sat : json2satrec(sat);
        const when = new Date(ms);
        const pv = propagate(rec, when);
        if (!pv || 'object' !== typeof pv.position || !pv.position) {
            return null;
        }
        const g = eciToGeodetic(pv.position, gstime(when));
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

//  The year it went up, from its international designator ("1998-067A")
export function launchYear(sat) {
    const m = /^(\d{4})-\d{3}/.exec(String((sat && sat.OBJECT_ID) || ''));
    return m ? Number(m[1]) : null;
}

//  Minutes to go round once, from its mean motion (turns a day)
export function periodMinutes(sat) {
    const n = Number(sat && sat.MEAN_MOTION);
    return n > 0 ? 1440 / n : null;
}

//  All of it at |ms|: null if SGP4 can't place it
export function satFacts(sat, ms, rec = null) {
    const w = whereIs(rec || sat, ms);
    if (!w) {
        return null;
    }
    const name = String(sat.OBJECT_NAME || '');
    return {
        name,
        said: SpokenNames[name] || name,
        number: Number.isFinite(Number(sat.NORAD_CAT_ID)) ? Number(sat.NORAD_CAT_ID) : null,
        launched: launchYear(sat),
        minutes: periodMinutes(sat),
        inclination: Number.isFinite(Number(sat.INCLINATION)) ? Number(sat.INCLINATION) : null,
        ...w,
    };
}

//  What lies under |lat|, |lon| ("the North Pacific", "Japan"), from the
//  place grid (looks/globe/places.json, from Natural Earth: |places| as
//  read); null without it
export function placeAt(places, lat, lon) {
    if (!places || !Array.isArray(places.rows) || !Array.isArray(places.names)) {
        return null;
    }
    const k = Number(places.perDegree) || 1;
    //  each row's runs read out once, as it's first asked for
    places.read ??= [];
    const r = Math.max(0, Math.min(places.rows.length - 1, Math.floor((90 - lat) * k)));
    let row = places.read[r];
    if (!row) {
        row = [];
        for (const run of String(places.rows[r]).split(' ')) {
            const [i, n] = run.split(':').map(Number);
            for (let j = 0; j < n; j++) {
                row.push(i);
            }
        }
        places.read[r] = row;
    }
    const c = Math.floor((((((lon + 180) % 360) + 360) % 360) * k)) % row.length;
    const name = places.names[row[c]];
    return 'string' === typeof name ? name : null;
}

//  "the North Pacific (12°S 160°W)", or the latitude and longitude alone
//  without the place grid
export function overPlace(lat, lon, places = null) {
    const name = placeAt(places, lat, lon);
    return name ? `${name} (${overWords(lat, lon)})` : overWords(lat, lon);
}

//  "over the South Pacific (12°S 160°W), 418 km up, at 7.7 km/s"
export function whereWords(f, places = null) {
    return `over ${overPlace(f.lat, f.lon, places)}, ${Math.round(f.km).toLocaleString('en')} km up, at ${f.speed.toFixed(1)} km/s`;
}

//  "once round in 93 minutes, 51.6° to the equator; no. 25544, up since 1998"
export function orbitWords(f) {
    const parts = [];
    if (f.minutes) {
        parts.push(f.minutes >= 600 ? `once round in ${(f.minutes / 60).toFixed(1)} hours` : `once round in ${Math.round(f.minutes)} minutes`);
    }
    if (null !== f.inclination) {
        parts.push(`${f.inclination.toFixed(1)}° to the equator`);
    }
    const ids = [];
    if (null !== f.number) {
        ids.push(`no. ${f.number}`);
    }
    if (f.launched) {
        ids.push(`up since ${f.launched}`);
    }
    return [parts.join(', '), ids.join(', ')].filter(Boolean).join('; ');
}
