//  The theme editor (src/theme_page.ts, design pass step 5): the preview
//  drawn with the values as they're changed, and what the hub will say of
//  them before they're saved. The hub checks again on saving (views.ts
//  themeProblems); the sums here are the same as its (views.ts contrast and
//  ansiFrom, held to them by test/themes.test.ts).

export const MinContrast = 4.5;
export const MinLineContrast = 1.25;
const MinApart = 45;

const VgaColours = [
    '#000000', '#aa0000', '#00aa00', '#aa5500', '#0000aa', '#aa00aa', '#00aaaa', '#aaaaaa',
    '#555555', '#ff5555', '#55ff55', '#ffff55', '#5555ff', '#ff55ff', '#55ffff', '#ffffff',
];

function rgb(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function hex(r, g, b) {
    return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function luminance(h) {
    const channel = at => {
        const v = parseInt(h.slice(at, at + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a, b) {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

function toHsl(r, g, b) {
    const [x, y, z] = [r / 255, g / 255, b / 255];
    const max = Math.max(x, y, z), min = Math.min(x, y, z), l = (max + min) / 2;
    if (max === min) {
        return [0, 0, l];
    }
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === x ? (y - z) / d + (y < z ? 6 : 0) : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
    return [h / 6, s, l];
}

function fromHsl(h, s, l) {
    if (0 === s) {
        return [l * 255, l * 255, l * 255];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => {
        const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
        return u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
    };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

//  The 16 ANSI colours from a theme's own, as views.ts ansiFrom works them out
export function ansiFrom(c) {
    const light = luminance(c.bg) >= 0.2;
    return VgaColours.map((v, i) => {
        if (0 === i) {
            return c.bg;
        }
        if (7 === i) {
            return c.dim;
        }
        if (15 === i) {
            return c.fg;
        }
        let [r, g, b] = rgb(v);
        if (light) {
            const [h, s, l] = toHsl(r, g, b);
            [r, g, b] = fromHsl(h, s, 1 - l);
        }
        const [fr, fg, fb] = rgb(c.fg);
        let out = hex(r, g, b);
        for (let k = 1; k <= 10 && contrast(out, c.bg) < 3; k++) {
            out = hex(r + ((fr - r) * k) / 10, g + ((fg - g) * k) / 10, b + ((fb - b) * k) / 10);
        }
        return out;
    });
}

const Names = {
    fg: 'Text', dim: 'Quieter text', accent: 'Accent', ok: 'Went well', caution: 'Take care', danger: 'Went wrong',
    board: 'Boards on the map', person: 'People on the map', person2: 'Building and speaking',
};

//  What the hub would refuse, said plainly
export function checks(c) {
    const out = [];
    for (const slot of Object.keys(Names)) {
        const r = contrast(c[slot], c.bg);
        if (r < MinContrast) {
            out.push(`${Names[slot]} on the background: ${r.toFixed(1)} to 1, under ${MinContrast}.`);
        }
    }
    if (contrast(c.line, c.bg) < MinLineContrast) {
        out.push('Lines and borders can hardly be seen on the background.');
    }
    const apart = (a, b) => {
        const [x, y] = [rgb(c[a]), rgb(c[b])];
        return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) >= MinApart;
    };
    for (const [a, b] of [['ok', 'caution'], ['ok', 'danger'], ['caution', 'danger']]) {
        if (!apart(a, b)) {
            out.push(`“${Names[a]}” and “${Names[b]}” are too alike to tell apart.`);
        }
    }
    return out;
}

function start() {
    const form = document.getElementById('theme-form');
    const preview = document.getElementById('theme-preview');
    const said = document.getElementById('theme-checks');
    if (!form || !preview) {
        return;
    }
    const fonts = {};
    form.querySelectorAll('select[data-font] option').forEach(o => { fonts[o.value] = o.dataset.stack || ''; });
    const update = () => {
        const c = {};
        form.querySelectorAll('input[data-role]').forEach(i => { c[i.dataset.role] = i.value.toLowerCase(); });
        const set = (name, value) => preview.style.setProperty(name, value);
        set('--bg', c.bg); set('--fg', c.fg); set('--dim', c.dim); set('--line', c.line); set('--accent', c.accent);
        set('--warn', c.caution); set('--ok', c.ok); set('--caution', c.caution); set('--danger', c.danger);
        set('--board', c.board); set('--person', c.person); set('--person-2', c.person2);
        set('--on-accent', contrast(c.accent, '#000000') >= contrast(c.accent, '#ffffff') ? '#000000' : '#ffffff');
        const body = form.querySelector('select[data-font="body"]');
        preview.style.fontFamily = body && body.selectedOptions[0] ? body.selectedOptions[0].dataset.stack || '' : '';
        const heading = form.querySelector('select[data-font="heading"]');
        const h = preview.querySelector('h2');
        if (h) { h.style.fontFamily = heading && heading.selectedOptions[0] ? heading.selectedOptions[0].dataset.stack || '' : ''; }
        //  the ANSI colours: worked out, or one's own
        const own = form.querySelector('input[name="ansi"][value="own"]');
        const ansi = own && own.checked
            ? Array.from({ length: 16 }, (_, i) => form.querySelector(`input[data-ansi="${i}"]`).value)
            : ansiFrom(c);
        if (!(own && own.checked)) {
            ansi.forEach((x, i) => { const inp = form.querySelector(`input[data-ansi="${i}"]`); if (inp) { inp.value = x; } });
        }
        ansi.forEach((x, i) => { const s = preview.querySelector(`[data-ansi-show="${i}"]`); if (s) { s.style.background = x; } });
        const found = checks(c);
        //  said only when it changes, so a screen reader isn't told twice
        const text = found.length ? 'Before it can be saved: ' + found.join(' ') : '';
        if (said && said.textContent !== text) { said.textContent = text; }
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    //  changing one of the 16 colours means one's own
    form.querySelectorAll('input[data-ansi]').forEach(i => i.addEventListener('input', () => {
        const own = form.querySelector('input[name="ansi"][value="own"]');
        if (own) { own.checked = true; }
    }));
    update();
}

if ('undefined' !== typeof document) {
    if ('loading' === document.readyState) {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
}
