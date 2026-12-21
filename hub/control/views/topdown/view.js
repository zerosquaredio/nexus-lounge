//  Top down: the example view (build_view_host.md step 2). The room seen
//  from above: its walls, exits, the things built in it and the people in
//  it, each named. Click the floor to walk there, an exit to go through
//  it. It uses only what the view protocol gives (view_client.js), so it
//  runs in a sandboxed frame on any hub that speaks view 1.0.

import { connect } from './view_client.js';

const canvas = document.getElementById('room');
const line = document.getElementById('line');
const g = canvas.getContext('2d');

let state = null;
let zoneId = null;
let you = null;
let at = {};
let exits = [];

const hub = await connect();
you = hub.welcome.you;
line.textContent = 'Click the floor to walk there, an exit to go through it.';

hub.on('state', m => {
    state = m.state;
    zoneId = m.zone;
    draw();
});
hub.on('positions', m => {
    at = m.at;
    draw();
});
hub.on('refused', m => {
    line.textContent = `The page said no: ${m.why}.`;
});

//  the room's floor, in metres, and how it maps to the canvas
function frame() {
    const zone = state && zoneId ? state.entities.get(zoneId) : null;
    const size = (zone && zone.layout && zone.layout.size) || { x: 10, z: 10 };
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const scale = Math.min((w - 40) / size.x, (h - 40) / size.z);
    return { zone, size, scale, ox: w / 2, oz: h / 2 };
}
const toCanvas = (f, p) => [f.ox + p.x * f.scale, f.oz + p.z * f.scale];
const toFloor = (f, x, y) => ({ x: (x - f.ox) / f.scale, z: (y - f.oz) / f.scale });

function draw() {
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== canvas.clientWidth * dpr) {
        canvas.width = canvas.clientWidth * dpr;
        canvas.height = canvas.clientHeight * dpr;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (!state) {
        return;
    }
    const f = frame();
    if (!f.zone) {
        line.textContent = 'Not in a place with a room.';
        return;
    }
    //  the floor and walls
    const [x0, z0] = toCanvas(f, { x: -f.size.x / 2, z: -f.size.z / 2 });
    g.fillStyle = '#1d1d2a';
    g.fillRect(x0, z0, f.size.x * f.scale, f.size.z * f.scale);
    g.strokeStyle = '#7fd4c0';
    g.lineWidth = 2;
    g.strokeRect(x0, z0, f.size.x * f.scale, f.size.z * f.scale);
    g.font = '12px system-ui, sans-serif';
    g.textAlign = 'center';
    //  exits, where the layout puts them
    exits = [];
    const spots = (f.zone.layout && f.zone.layout.spots) || {};
    for (const e of f.zone.exits || []) {
        const s = spots['exit:' + e.name];
        if (!s) {
            continue;
        }
        const [x, y] = toCanvas(f, s);
        exits.push({ name: e.name, x, y });
        g.fillStyle = '#2b7a66';
        g.fillRect(x - 14, y - 6, 28, 12);
        g.fillStyle = '#d8fff4';
        g.fillText(e.name, x, y - 10);
    }
    //  things built here
    for (const t of state.entities.values()) {
        if ('built' !== t.type || t.zone !== zoneId || !t.at) {
            continue;
        }
        const [x, y] = toCanvas(f, t.at);
        g.fillStyle = '#c9a227';
        g.fillRect(x - 4, y - 4, 8, 8);
        g.fillStyle = '#b8b8c8';
        g.fillText(t.title || t.kind || '', x, y + 16);
    }
    //  people, where they are now
    for (const p of state.presence.values()) {
        if (p.place !== zoneId) {
            continue;
        }
        const pos = at[p.id] || p.at;
        if (!pos) {
            continue;
        }
        const [x, y] = toCanvas(f, pos);
        const person = state.entities.get(p.person);
        g.fillStyle = p.person === you ? '#ff4fd8' : '#4fb3ff';
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.fillText((person && person.label) || '', x, y - 12);
    }
}

canvas.addEventListener('click', e => {
    if (!state) {
        return;
    }
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const exit = exits.find(ex => Math.abs(ex.x - x) < 18 && Math.abs(ex.y - y) < 12);
    if (exit) {
        hub.act('go', { exit: exit.name });
        return;
    }
    const f = frame();
    const p = toFloor(f, x, y);
    if (Math.abs(p.x) <= f.size.x / 2 && Math.abs(p.z) <= f.size.z / 2) {
        hub.act('walk', { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
    }
});
window.addEventListener('resize', draw);

//  how it's doing, now and then
let frames = 0;
let since = performance.now();
(function count(now) {
    frames++;
    if (now - since > 5000) {
        hub.coping(Math.round((frames * 1000) / (now - since)), false);
        frames = 0;
        since = now;
    }
    requestAnimationFrame(count);
})(performance.now());
