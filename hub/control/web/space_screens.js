//  Live screens on built things (the laptop's): a model's part named as a
//  screen (its mesh or its material: screen, display, monitor) shows a
//  picture drawn here, as it changes. For now one kind, "rain": glyphs
//  falling in columns, a screensaver, drawn in code (nothing to fetch,
//  sharp at any size, never repeating), in the hub's palette: neon mint
//  trails, near-white heads. Drawn only while near enough to see.

import { CanvasTexture, Color, SRGBColorSpace } from '../vendor/three/build/three.module.js';

export const ScreenKinds = ['rain'];
const ScreenRe = /screen|display|monitor/i;
//  half-width katakana, digits and a few signs, from the system's own fonts
const Glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789:=+*<>|';
//  frames a second it's drawn at
const Fps = 24;
//  the trail's colours, dark to bright, ending near white at a drop's head:
//  the hub's mint (#00ff9f)
const Ramp = [
    [0, 0, 0],
    [0, 40, 25],
    [0, 110, 70],
    [0, 200, 125],
    [0, 255, 159],
    [170, 255, 215],
    [235, 255, 245],
];
const rampAt = b => {
    const x = Math.max(0, Math.min(1, b)) * (Ramp.length - 1);
    const i = Math.min(Ramp.length - 2, Math.floor(x));
    const t = x - i;
    const [a, c] = [Ramp[i], Ramp[i + 1]];
    return `rgb(${Math.round(a[0] + (c[0] - a[0]) * t)},${Math.round(a[1] + (c[1] - a[1]) * t)},${Math.round(a[2] + (c[2] - a[2]) * t)})`;
};
const glyph = () => Glyphs[Math.floor(Math.random() * Glyphs.length)];

//  Digital rain, after the techniques of Rezmason's "matrix" (MIT,
//  github.com/Rezmason/matrix), with glyphs and colours of our own: the
//  glyphs stay in a fixed grid, changing now and then in place; what falls
//  are waves of light down each column, bright at the head and fading
//  smoothly behind, each column's drops of their own speed and length
export class RainScreen {
    constructor(width = 384, height = 256, size = 14) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d');
        this.size = size;
        this.cols = Math.ceil(width / size);
        this.rows = Math.ceil(height / size) + 1;
        this.cells = Array.from({ length: this.cols * this.rows }, glyph);
        //  two drops a column, apart
        this.drops = [];
        for (let c = 0; c < this.cols; c++) {
            for (let k = 0; k < 2; k++) {
                this.drops.push(this.newDrop(c, -Math.random() * this.rows * 2));
            }
        }
        this.texture = new CanvasTexture(this.canvas);
        this.texture.colorSpace = SRGBColorSpace;
        //  as a glTF model's pictures are
        this.texture.flipY = false;
        this.last = 0;
        //  words a node gave it, shown one at a time across the rain
        this.words = [];
        this.next = 0;
        this.message = null;
        //  a program on its node choosing: the word everyone sees now, and a
        //  status line along the bottom
        this.driven = false;
        this.shown = null;
        this.line = '';
    }

    //  What a program on the node says to show (null: none runs)
    setValues(v) {
        this.driven = !!v;
        this.line = (v && 'string' === typeof v.line ? v.line : '').toUpperCase();
        const show = v && 'string' === typeof v.show ? v.show : '';
        if (show && show !== this.shown) {
            this.shown = show;
            this.pending = show;
        }
    }

    //  The words to show, from the node whose screen it shows (none: rain alone)
    setWords(words) {
        const list = (words || []).filter(w => 'string' === typeof w && w.trim());
        if (list.join('\n') !== this.words.join('\n')) {
            this.words = list;
            this.next = 0;
        }
    }

    //  A word's lines, broken to fit the screen's width, upper case
    linesOf(text) {
        const width = this.cols - 2;
        const lines = [];
        let line = '';
        for (const w of text.toUpperCase().split(/\s+/)) {
            const word = w.slice(0, width);
            if (line && line.length + 1 + word.length > width) {
                lines.push(line);
                line = word;
            } else {
                line = line ? `${line} ${word}` : word;
            }
        }
        if (line) {
            lines.push(line);
        }
        return lines.slice(0, this.rows - 2);
    }

    newDrop(col, head) {
        return { col, head, speed: 6 + Math.random() * 10, length: 6 + Math.random() * 18 };
    }

    //  One frame, if one is due at |now| (ms)
    step(now) {
        const dt = this.last ? Math.min(0.2, (now - this.last) / 1000) : 0;
        if (this.last && now - this.last < 1000 / Fps) {
            return;
        }
        this.last = now;
        const { ctx, size, cols, rows } = this;
        //  each cell's light: the brightest drop over it
        const light = new Float32Array(cols * rows);
        for (const d of this.drops) {
            d.head += d.speed * dt;
            if (d.head - d.length > rows) {
                Object.assign(d, this.newDrop(d.col, -Math.random() * rows));
            }
            const top = Math.max(0, Math.floor(d.head - d.length));
            const bottom = Math.min(rows - 1, Math.floor(d.head));
            for (let r = top; r <= bottom; r++) {
                const behind = d.head - r;
                const b = behind < 1 ? 1 : Math.pow(1 - behind / d.length, 1.6) * 0.82;
                const i = r * cols + d.col;
                if (b > light[i]) {
                    light[i] = b;
                }
            }
        }
        //  a node's word now and then: lit across the middle, fading away
        //  into the rain over a few seconds
        const chosen = this.pending;
        if (chosen || (!this.driven && this.words.length && !this.message && now >= this.next)) {
            this.pending = null;
            const lines = this.linesOf(chosen || this.words[Math.floor(Math.random() * this.words.length)]);
            const top = Math.max(1, Math.floor((rows - lines.length) / 2) - 1 + Math.floor(Math.random() * 3) - 1);
            this.message = { lines, top, at: now };
        }
        if (this.message) {
            const age = (now - this.message.at) / 1000;
            const b = age < 0.4 ? Math.max(0.1, age / 0.4) : age < 3 ? 1 : Math.max(0, 1 - (age - 3) / 2.5);
            if (age >= 5.5) {
                this.message = null;
                this.next = now + 4000 + Math.random() * 4000;
            } else {
                this.message.lines.forEach((text, k) => {
                    const r = this.message.top + k;
                    const left = Math.floor((cols - text.length) / 2);
                    for (let j = 0; j < text.length; j++) {
                        const i = r * cols + left + j;
                        if (r >= rows) {
                            continue;
                        }
                        //  the gaps between words dark, so it reads
                        if (' ' === text[j]) {
                            light[i] = light[i] * (1 - b);
                        } else {
                            this.cells[i] = text[j];
                            light[i] = Math.max(light[i], b * 0.95);
                        }
                    }
                });
            }
        }
        //  the program's status line, steady along the bottom
        if (this.line) {
            const text = this.line.slice(0, cols - 2);
            const r = this.lineRow();
            for (let j = 0; j < cols; j++) {
                const i = r * cols + j;
                const ch = j >= 1 && j - 1 < text.length ? text[j - 1] : ' ';
                if (' ' === ch) {
                    light[i] = 0;
                } else {
                    this.cells[i] = ch;
                    light[i] = 0.55;
                }
            }
        }
        //  glyphs change now and then, more often where the light is
        for (let n = 0; n < cols; n++) {
            const i = Math.floor(Math.random() * this.cells.length);
            if (!this.inMessage(Math.floor(i / cols), i % cols)) {
                this.cells[i] = glyph();
            }
        }
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.font = `${size}px monospace`;
        ctx.textBaseline = 'top';
        ctx.textAlign = 'center';
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const b = light[r * cols + c];
                if (b < 0.04) {
                    continue;
                }
                if (b > 0.9 && Math.random() < 0.3 && !this.inMessage(r, c)) {
                    this.cells[r * cols + c] = glyph();
                }
                ctx.fillStyle = rampAt(b);
                ctx.fillText(this.cells[r * cols + c], c * size + size / 2, r * size);
            }
        }
        this.texture.needsUpdate = true;
    }

    //  the status line's row: the last that shows whole
    lineRow() {
        return Math.floor(this.canvas.height / this.size) - 1;
    }

    //  Whether a cell holds a word being shown (or the status line)
    inMessage(r, c) {
        if (this.line && r === this.lineRow()) {
            return true;
        }
        const m = this.message;
        if (!m || r < m.top || r >= m.top + m.lines.length) {
            return false;
        }
        const text = m.lines[r - m.top];
        const left = Math.floor((this.cols - text.length) / 2);
        return c >= left && c < left + text.length;
    }

    dispose() {
        this.texture.dispose();
    }
}

//  A deck's screen (resource_node.md §1.2): what its owner is doing, live,
//  in the hub's colours on black, never what passes: their name, the place
//  they're in, how busy their wires are (with a trace of the last half
//  minute), how hard a program works for them on their node, and the
//  station they carry. Portrait, as a hand-held deck's is. For those who'd
//  rather nothing moved (|still|), drawn again only when it changes
const Mint = '#00ff9f';
const Blue = '#00b8ff';
const Dim = '#0b3d2c';
//  the trace's length, in samples, and how often one is taken (ms)
const TraceLength = 60;
const TraceEvery = 500;
export class DeckScreen {
    constructor(width = 240, height = 440, still = false) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d');
        this.still = still;
        this.texture = new CanvasTexture(this.canvas);
        this.texture.colorSpace = SRGBColorSpace;
        this.texture.flipY = false;
        this.trace = new Array(TraceLength).fill(0);
        this.sampled = 0;
        this.last = 0;
        this.drawn = '';
        //  lines of the log scrolling under it, as the wires carry things
        this.log = [];
        this.scrolled = 0;
    }

    //  One frame, if one is due at |now| (ms), of |facts|: { name, place,
    //  busy, compute, rate, wires, station }
    step(now, facts) {
        if (now - this.sampled >= TraceEvery) {
            this.sampled = now;
            this.trace.push(facts.busy || 0);
            this.trace.shift();
            if (!this.still && (facts.busy || facts.compute) && Math.random() < 0.25 + (facts.busy || 0) * 0.18) {
                this.log.push(this.logLine(facts));
                this.log = this.log.slice(-12);
            }
        }
        const key = JSON.stringify(facts);
        if (this.still ? key === this.drawn : now - this.last < 1000 / 8) {
            return;
        }
        this.last = now;
        this.drawn = key;
        this.draw(now, facts);
        this.texture.needsUpdate = true;
    }

    //  a line for the log: what kind of thing moved, never what it was
    logLine(f) {
        const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
        const kinds = f.compute ? ['STEP', 'SYNC', 'LINK', 'RECV'] : ['SYNC', 'LINK', 'RECV', 'SEND'];
        return `${kinds[Math.floor(Math.random() * kinds.length)]} ${hex()}:${hex()}`;
    }

    draw(now, f) {
        const { ctx } = this;
        const w = this.canvas.width;
        const h = this.canvas.height;
        const pad = 14;
        ctx.fillStyle = '#020806';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#0d7a52';
        ctx.lineWidth = 3;
        ctx.strokeRect(4, 4, w - 8, h - 8);
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        const fit = (text, max) => {
            let t = String(text || '').toUpperCase();
            while (t.length > 1 && ctx.measureText(t).width > max) {
                t = t.slice(0, -2) + '…';
            }
            return t;
        };
        //  their name on a mint band
        ctx.fillStyle = '#007048';
        ctx.fillRect(pad, pad, w - pad * 2, 34);
        ctx.fillStyle = '#d8fff0';
        ctx.font = 'bold 20px monospace';
        ctx.fillText(fit(f.name || 'DECK', w - pad * 2 - 12), pad + 6, pad + 7);
        let y = pad + 46;
        ctx.font = '16px monospace';
        ctx.fillStyle = Blue;
        ctx.fillText(fit(`@ ${f.place || '—'}`, w - pad * 2), pad, y);
        y += 30;
        //  a meter: a label, four cells, lit to |n|
        const meter = (label, n, colour, note) => {
            ctx.fillStyle = Mint;
            ctx.font = '15px monospace';
            ctx.fillText(label, pad, y + 2);
            for (let k = 0; k < 4; k++) {
                ctx.fillStyle = k < n ? colour : Dim;
                ctx.fillRect(pad + 52 + k * 24, y, 20, 16);
            }
            if (note) {
                ctx.fillStyle = colour;
                ctx.fillText(note, pad + 52 + 4 * 24 + 6, y + 2);
            }
            y += 28;
        };
        meter('NET', f.busy || 0, Mint, f.wires ? `${f.wires}` : '');
        meter('CPU', f.compute || 0, Blue, f.compute && f.rate ? `${Math.round(f.rate)}/m` : '');
        //  the trace: the last half minute of how busy the wires were
        const top = y + 4;
        const th = 70;
        ctx.strokeStyle = Dim;
        ctx.lineWidth = 1;
        for (let k = 0; k <= 4; k++) {
            const ly = top + th - (k / 4) * th + 0.5;
            ctx.beginPath();
            ctx.moveTo(pad, ly);
            ctx.lineTo(w - pad, ly);
            ctx.stroke();
        }
        ctx.strokeStyle = Mint;
        ctx.lineWidth = 2;
        ctx.beginPath();
        this.trace.forEach((b, k) => {
            const x = pad + (k / (TraceLength - 1)) * (w - pad * 2);
            const ty = top + th - (b / 4) * th;
            if (k) {
                ctx.lineTo(x, ty);
            } else {
                ctx.moveTo(x, ty);
            }
        });
        ctx.stroke();
        y = top + th + 16;
        //  the station they carry
        if (f.station) {
            ctx.fillStyle = Blue;
            ctx.font = '15px monospace';
            ctx.fillText(fit(`♪ ${f.station}`, w - pad * 2), pad, y);
            y += 26;
        }
        //  the log, newest last, dimmer as it ages
        ctx.font = '14px monospace';
        const room = Math.max(0, Math.floor((h - pad - 22 - y) / 18));
        const lines = this.log.slice(-room);
        lines.forEach((line, k) => {
            ctx.globalAlpha = 0.35 + (0.65 * (k + 1)) / lines.length;
            ctx.fillStyle = k === lines.length - 1 ? Mint : '#3fbf8f';
            ctx.fillText(line, pad, y + k * 18);
        });
        ctx.globalAlpha = 1;
        //  ready, with a cursor (steady when still)
        ctx.fillStyle = Mint;
        ctx.font = '15px monospace';
        const ready = f.busy || f.compute ? 'BUSY' : 'READY';
        ctx.fillText(`${ready}>`, pad, h - pad - 20);
        if (this.still || Math.floor(now / 530) % 2 === 0) {
            ctx.fillRect(pad + ctx.measureText(`${ready}>`).width + 4, h - pad - 20, 9, 16);
        }
        //  the glass over it: a faint sheen across its top corner, still, as
        //  a light in the room would leave (whatever a model's own picture
        //  painted there is drawn over by the live screen)
        const sheen = ctx.createLinearGradient(0, 0, w * 0.75, h * 0.45);
        sheen.addColorStop(0, 'rgba(255,255,255,0.13)');
        sheen.addColorStop(0.45, 'rgba(255,255,255,0.04)');
        sheen.addColorStop(0.46, 'rgba(255,255,255,0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, w, h);
    }

    dispose() {
        this.texture.dispose();
    }
}

//  Whether a drawn model's part is a screen: its mesh or its material named so
export function isScreenPart(o) {
    return !!o.isMesh && (ScreenRe.test(o.name) || ScreenRe.test(o.material?.name || ''));
}

//  The parts of a drawn model that are its screen
export function screenParts(root) {
    const out = [];
    root.traverse(o => {
        if (isScreenPart(o)) {
            out.push(o);
        }
    });
    return out;
}

//  Words on a screen (the arcade's walls): a title and a note along the top,
//  and under it the last of |lines| ([kind, text, by]) that fit, wrapped, in
//  one colour, as an old terminal's; a typed line bright, with who typed it.
//  Drawn only when what it shows changes, sharp enough to read across a hall
const TextInk = '#00ff9f';
export class TextScreen {
    constructor(width = 1280, height = 720, size = 30) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d');
        this.size = size;
        this.texture = new CanvasTexture(this.canvas);
        this.texture.colorSpace = SRGBColorSpace;
        this.texture.flipY = false;
        this.shown = null;
    }

    show(what) {
        const key = JSON.stringify(what);
        if (key === this.shown) {
            return;
        }
        this.shown = key;
        const { canvas, ctx, size } = this;
        const { title, note, lines } = what;
        const ink = /^#[0-9a-f]{6}$/i.test(what.colour || '') ? what.colour : TextInk;
        const font = weight => `${weight} ${size}px ui-monospace, Consolas, Menlo, "DejaVu Sans Mono", monospace`;
        const step = Math.round(size * 1.35);
        const edge = size * 1.2;
        const bar = Math.round(size * 1.8);
        ctx.fillStyle = '#050a08';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        //  (a line under the title, no bright bar: its glow would drown it)
        ctx.fillStyle = ink;
        ctx.fillRect(edge, bar - 3, canvas.width - 2 * edge, 3);
        ctx.textBaseline = 'middle';
        ctx.font = font(700);
        ctx.fillText(title || '', edge, bar / 2);
        ctx.textAlign = 'right';
        ctx.fillText(note || '', canvas.width - edge, bar / 2);
        ctx.textAlign = 'left';
        ctx.font = font(400);
        const across = Math.floor((canvas.width - 2 * edge) / ctx.measureText('m').width);
        const rows = wrapLines(lines || [], across);
        const fit = Math.floor((canvas.height - bar - size) / step);
        rows.slice(-fit).forEach((r, i) => {
            const y = bar + size * 0.6 + (i + 0.5) * step;
            ctx.font = font(r.typed ? 700 : 400);
            ctx.fillText(r.text, edge, y);
            if (r.by) {
                const x = edge + ctx.measureText(`${r.text} `).width;
                ctx.font = font(400);
                ctx.globalAlpha = 0.6;
                ctx.fillText(r.by, x, y);
                ctx.globalAlpha = 1;
            }
        });
        this.texture.needsUpdate = true;
    }

    dispose() {
        this.texture.dispose();
    }
}

//  |lines| as rows no more than |across| letters long, an empty one between
//  what's said and the next typed line: { text, typed, by }
export function wrapLines(lines, across) {
    const rows = [];
    for (const [kind, said, by] of lines) {
        const typed = 'typed' === kind;
        if (typed && rows.length && rows[rows.length - 1].text) {
            rows.push({ text: '' });
        }
        for (const line of said.replace(/^\n+|\s+$/g, '').split('\n')) {
            let row = '';
            for (const word of line.split(' ')) {
                let w = word;
                if (row && row.length + 1 + w.length > across) {
                    rows.push({ text: row, typed });
                    row = '';
                }
                for (; w.length > across; w = w.slice(across)) {
                    rows.push({ text: w.slice(0, across), typed });
                }
                row = row ? `${row} ${w}` : w;
            }
            rows.push({ text: row, typed });
        }
        if (typed && by) {
            rows[rows.length - 1].by = by;
        }
    }
    return rows;
}

//  |parts| showing |screen|, each on a material of its own (the model's are
//  shared with others wearing it), lit by itself. A |screen| with a |glow|
//  under 1 shows a picture rather than light: only its own colours, the
//  room's lamps not added, and glowing round it by that much (space_fx.js)
export function showOn(parts, screen) {
    return parts.map(m => {
        const mat = m.material.clone();
        mat.map = screen.texture;
        if ('emissive' in mat) {
            mat.emissive = new Color(0xffffff);
            mat.emissiveMap = screen.texture;
            mat.emissiveIntensity = 1;
            if (screen.glow < 1) {
                mat.map = null;
                mat.color = new Color(0x000000);
                mat.userData = { ...mat.userData, glow: screen.glow };
            }
        }
        mat.needsUpdate = true;
        m.material = mat;
        return mat;
    });
}
