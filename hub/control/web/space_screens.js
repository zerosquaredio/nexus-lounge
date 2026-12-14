//  Live screens on built things (the laptop's): a model's part named as a
//  screen (its mesh or its material: screen, display, monitor) shows a
//  picture drawn here, as it changes. For now one kind, "rain": glyphs
//  falling in columns, a screensaver, drawn in code (nothing to fetch,
//  sharp at any size, never repeating), in the hub's palette: neon mint
//  trails, near-white heads. Drawn only while near enough to see.

import { CanvasTexture, Color, SRGBColorSpace } from '../vendor/three/build/three.module.js';

export const ScreenKinds = ['rain'];
const ScreenRe = /screen|display|monitor/i;
//  half-width katakana, digits and a few signs
const Glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789:=+*<>|';
const Mint = '#00ff9f';
const Head = '#e6fff5';
//  frames a second it's drawn at
const Fps = 20;

export class RainScreen {
    constructor(width = 384, height = 256, size = 14) {
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d');
        this.size = size;
        this.cols = Math.ceil(width / size);
        this.rows = Math.ceil(height / size);
        //  each column's head (in rows) and pace
        this.drops = Array.from({ length: this.cols }, () => -Math.random() * this.rows);
        this.pace = Array.from({ length: this.cols }, () => 0.35 + Math.random() * 0.65);
        this.prev = Array.from({ length: this.cols }, () => '');
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, width, height);
        this.texture = new CanvasTexture(this.canvas);
        this.texture.colorSpace = SRGBColorSpace;
        //  as a glTF model's pictures are
        this.texture.flipY = false;
        this.last = 0;
    }

    //  One frame, if one is due at |now| (ms)
    step(now) {
        if (now - this.last < 1000 / Fps) {
            return;
        }
        this.last = now;
        const { ctx, size } = this;
        //  everything fades a little each frame: the trails
        ctx.fillStyle = 'rgba(0, 0, 0, 0.11)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.font = `${size}px monospace`;
        ctx.textBaseline = 'top';
        for (let c = 0; c < this.cols; c++) {
            const y = Math.floor(this.drops[c]);
            const x = c * size;
            //  the glyph the head left behind turns mint; a new head below it
            if (this.prev[c] && y > 0) {
                ctx.fillStyle = Mint;
                ctx.fillText(this.prev[c], x, (y - 1) * size);
            }
            const g = Glyphs[Math.floor(Math.random() * Glyphs.length)];
            if (y >= 0) {
                ctx.fillStyle = Head;
                ctx.fillText(g, x, y * size);
            }
            this.prev[c] = g;
            this.drops[c] += this.pace[c];
            if (this.drops[c] > this.rows && Math.random() > 0.96) {
                this.drops[c] = -Math.random() * 8;
                this.pace[c] = 0.35 + Math.random() * 0.65;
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
