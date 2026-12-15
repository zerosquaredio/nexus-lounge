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

//  The parts of a drawn model that are its screen
export function screenParts(root) {
    const out = [];
    root.traverse(o => {
        if (o.isMesh && (ScreenRe.test(o.name) || ScreenRe.test(o.material?.name || ''))) {
            out.push(o);
        }
    });
    return out;
}

//  |parts| showing |screen|, each on a material of its own (the model's are
//  shared with others wearing it), lit by itself
export function showOn(parts, screen) {
    return parts.map(m => {
        const mat = m.material.clone();
        mat.map = screen.texture;
        if ('emissive' in mat) {
            mat.emissive = new Color(0xffffff);
            mat.emissiveMap = screen.texture;
            mat.emissiveIntensity = 1;
        }
        mat.needsUpdate = true;
        m.material = mat;
        return mat;
    });
}
