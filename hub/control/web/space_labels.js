//  What is written and drawn flat in the 3D view: name labels, faces, the bubbles
//  over people and the words on screens.

import {
    CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader, Vector3,
} from '../vendor/three/build/three.module.js';

//  Labels drawn, each kept between its size's least and most height on the
//  screen (a name tag up close otherwise fills the view, on a phone above
//  all; far off it shrinks past reading): Small, Medium or Large, the
//  person's choice (the map page keeps it)
export const Tags = new Set();

//  A label drawn flat to the screen tilts and swings as one's head does in a
//  headset: there it stands upright instead, turned to where one is
//  (|InHeadset|: 1 while one is worn)
export const InHeadset = { value: 0 };

const standUp = shader => {
    shader.uniforms.inHeadset = InHeadset;
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float inHeadset;\nvoid main() {').replace(
        'mvPosition.xy += rotatedPosition;',
        `if ( inHeadset > 0.5 ) {
		vec2 off = cameraPosition.xz - modelMatrix[ 3 ].xz;
		vec2 to = length( off ) > 0.001 ? normalize( off ) : vec2( 0.0, 1.0 );
		mvPosition.xyz += ( viewMatrix * vec4( to.y * rotatedPosition.x, rotatedPosition.y, - to.x * rotatedPosition.x, 0.0 ) ).xyz;
	} else {
		mvPosition.xy += rotatedPosition;
	}`,
    );
};

export function labelMaterial(more) {
    const m = new SpriteMaterial(more);
    m.onBeforeCompile = standUp;
    return m;
}

export const LabelSizes = { s: { min: 13, max: 22 }, m: { min: 17, max: 30 }, l: { min: 22, max: 42 } };

//  how near a label must be to show in the Nearby mode, in metres
export const NearLabelMetres = 10;

//  people's names a little smaller than other labels (the owner's,
//  2026-12-22): their least and most height on the screen scaled by this
export const PersonLabelScale = 0.8;

//  the plate every label sits on, and its text kept readable on it
//  whatever the page's theme and whatever is behind: measured against the
//  plate at its lightest (over white, as it's a little see-through), at
//  least 7 to 1; white, at worst
const LabelPlate = '#0b0e14';

const LabelPlateAlpha = 0.88;

const LabelPlateLightest = '#2a2c31';

//  labels on a layer of their own: drawn over the frame after High's
//  effects, not through them (their tone mapping and corner shadows would
//  grey the plate and the text)
//  (1 and 2 are the left eye's and the right's, in a headset)
export const LabelLayer = 4;

function luminanceOf(hex) {
    const ch = at => {
        const v = parseInt(hex.slice(at, at + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
}

function contrastOf(a, b) {
    const [x, y] = [luminanceOf(a), luminanceOf(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

//  |colour| moved towards white until it reads on the plate
export function readableOnPlate(colour) {
    const hex = /^#[0-9a-f]{6}$/i.test(String(colour).trim()) ? String(colour).trim() : '#ffffff';
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    for (let k = 0; k <= 10; k++) {
        const mix = [r, g, b].map(v => Math.round(v + ((255 - v) * k) / 10).toString(16).padStart(2, '0'));
        const out = '#' + mix.join('');
        if (contrastOf(out, LabelPlateLightest) >= 7) {
            return out;
        }
    }
    return '#ffffff';
}

export const tagAt = new Vector3();

export const tagScale = new Vector3();

export const tagEye = new Vector3();

//  A label: text on a canvas, as a sprite |height| metres tall (kept to its
//  size on the screen: capTags). |kind|: 'person', 'place' (a door, gate,
//  portal or board), 'thing', or 'build' (build mode's own), for the
//  label modes (All, Nearby, People only, Off). Bold, outlined, on a plate
//  nearly opaque, in a colour that reads on it, so it reads over anything
export function label(text, colour, height = 0.35, kind = 'thing') {
    const pad = 10;
    const size = 48;
    const font = `bold ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    g.font = font;
    const w = Math.min(1024, Math.ceil(g.measureText(text).width) + pad * 2);
    c.width = w;
    c.height = size + pad * 2;
    g.font = font;
    g.fillStyle = `rgba(11, 14, 20, ${LabelPlateAlpha})`;
    g.beginPath();
    if (g.roundRect) { g.roundRect(0, 0, c.width, c.height, 12); } else { g.rect(0, 0, c.width, c.height); }
    g.fill();
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 6;
    g.strokeStyle = LabelPlate;
    g.strokeText(text, pad, c.height / 2);
    g.fillStyle = readableOnPlate(colour);
    g.fillText(text, pad, c.height / 2);
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    //  drawn over everything, so a name stays readable behind a board
    //  as drawn on the canvas: not toned or fogged as the scene is, so the
    //  plate stays dark and the text keeps its contrast
    const sprite = new Sprite(labelMaterial({ map: texture, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
    sprite.scale.set((height * c.width) / c.height, height, 1);
    sprite.renderOrder = 10;
    sprite.layers.set(LabelLayer);
    sprite.userData.tag = { w: (height * c.width) / c.height, h: height };
    sprite.userData.kind = kind;
    Tags.add(sprite);
    sprite.material.addEventListener('dispose', () => Tags.delete(sprite));
    return sprite;
}

//  The faces a look may show (VRM's emotions), and each one's emoji for
//  looks without it
export const FaceNames = ['happy', 'sad', 'angry', 'surprised', 'relaxed'];

export const FaceEmoji = { happy: '😊', sad: '😢', angry: '😠', surprised: '😮', relaxed: '😌' };

//  An emoji in a round bubble, drawn once each
const Bubbles = new Map();

export function bubbleTexture(emoji) {
    if (Bubbles.has(emoji)) {
        return Bubbles.get(emoji);
    }
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(255, 255, 255, 0.92)';
    g.beginPath();
    g.arc(64, 58, 52, 0, Math.PI * 2);
    g.moveTo(52, 104);
    g.lineTo(64, 124);
    g.lineTo(76, 104);
    g.fill();
    g.font = '64px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(emoji, 64, 62);
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    Bubbles.set(emoji, texture);
    return texture;
}

//  A screen: a few lines of text on a canvas, on a plane
export function screenTexture(lines, colours_) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 144;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0, 0, 0, 0.85)';
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = colours_.accent;
    g.lineWidth = 4;
    g.strokeRect(2, 2, c.width - 4, c.height - 4);
    g.fillStyle = colours_.fg;
    g.font = '22px sans-serif';
    g.textBaseline = 'top';
    lines.slice(0, 5).forEach((line, i) => g.fillText(String(line).slice(0, 22), 10, 10 + i * 26));
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

//  A round picture, or a dot, as a texture
export const faces = new Map();

export const pictures = new TextureLoader();

export function faceTexture(url, colour, onReady) {
    const key = url || `dot:${colour}`;
    if (faces.has(key)) {
        return faces.get(key);
    }
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    const ring = () => {
        g.lineWidth = 8;
        g.strokeStyle = colour;
        g.beginPath();
        g.arc(64, 64, 59, 0, Math.PI * 2);
        g.stroke();
    };
    const dot = () => {
        g.clearRect(0, 0, 128, 128);
        g.fillStyle = colour;
        g.beginPath();
        g.arc(64, 64, 40, 0, Math.PI * 2);
        g.fill();
        texture.needsUpdate = true;
    };
    dot();
    if (url) {
        //  through three.js's loader, as everything the view shows
        pictures.load(url, loaded => {
            const img = loaded.image;
            g.clearRect(0, 0, 128, 128);
            g.save();
            g.beginPath();
            g.arc(64, 64, 60, 0, Math.PI * 2);
            g.clip();
            const s = Math.max(128 / img.width, 128 / img.height);
            g.drawImage(img, 64 - (img.width * s) / 2, 64 - (img.height * s) / 2, img.width * s, img.height * s);
            g.restore();
            ring();
            texture.needsUpdate = true;
            loaded.dispose();
            onReady?.();
        });
    }
    faces.set(key, texture);
    return texture;
}
