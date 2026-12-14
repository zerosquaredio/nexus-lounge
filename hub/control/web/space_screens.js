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
        //  glyphs change now and then, more often where the light is
        for (let n = 0; n < cols; n++) {
            this.cells[Math.floor(Math.random() * this.cells.length)] = glyph();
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
                if (b > 0.9 && Math.random() < 0.3) {
                    this.cells[r * cols + c] = glyph();
                }
                ctx.fillStyle = rampAt(b);
                ctx.fillText(this.cells[r * cols + c], c * size + size / 2, r * size);
            }
        }
        this.texture.needsUpdate = true;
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
