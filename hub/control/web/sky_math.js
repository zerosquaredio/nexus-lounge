//  The sun and the Earth's turning (H50), worked out from the hub's clock:
//  shared by the 3D view's globe (space_globe.js) and the map page's world
//  map, so both put day and night in the same place. Plain sums, no
//  three.js, so the map page can read it without the 3D view.

const DayMs = 86400000;
const J2000 = 2451545.0;
export const rad = d => (d * Math.PI) / 180;
//  days since J2000.0, from milliseconds since the epoch
const days = ms => ms / DayMs + 2440587.5 - J2000;

//  Greenwich mean sidereal time, radians: how far the Earth has turned
//  from the equinox (the T² term, a tenth of a second a century, left out)
export function siderealAngle(ms) {
    const deg = 280.46061837 + 360.98564736629 * days(ms);
    return rad(((deg % 360) + 360) % 360);
}

//  Where the sun is, a unit vector in ECI (the Astronomical Almanac's low
//  precision sums, good to a hundredth of a degree for centuries)
export function sunDirection(ms) {
    const n = days(ms);
    const g = rad(357.528 + 0.9856003 * n);
    const lambda = rad(280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
    const e = rad(23.439 - 0.0000004 * n);
    return { x: Math.cos(lambda), y: Math.cos(e) * Math.sin(lambda), z: Math.sin(e) * Math.sin(lambda) };
}

//  Where on the Earth the sun is overhead: latitude and longitude, degrees
export function subsolar(ms) {
    const s = sunDirection(ms);
    const lon = Math.atan2(s.y, s.x) - siderealAngle(ms);
    return { lat: (Math.asin(s.z) * 180) / Math.PI, lon: ((((lon * 180) / Math.PI + 540) % 360) + 360) % 360 - 180 };
}

//  The night side on a world map (longitude -180 to 180 across, latitude
//  90 to -90 down) at |ms|: the line where the sun sets, as [lon, lat]
//  every |step| degrees, and which pole is in the dark (-1 south, 1 north)
export function terminator(ms, step = 2) {
    const s = subsolar(ms);
    //  (at an equinox the sun is over the equator: a hair off it, so the
    //  line stays a line)
    const lat0 = rad(Math.abs(s.lat) < 0.01 ? 0.01 : s.lat);
    const line = [];
    for (let lon = -180; lon <= 180; lon += step) {
        const h = rad(lon - s.lon);
        line.push([lon, (Math.atan(-Math.cos(h) / Math.tan(lat0)) * 180) / Math.PI]);
    }
    return { line, darkPole: s.lat > 0 ? -1 : 1 };
}
