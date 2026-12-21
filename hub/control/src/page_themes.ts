//  Page themes (assets spec §3.6): how a person sees the hub's pages.
//  Called "views" in the code until 2026-12-21; "view" now means only a
//  way of drawing the world (the text, 2D and 3D views, and others' views:
//  build_view_host.md, decision 8). A page theme is data, not CSS: colours
//  for the slots the hub's pages are built on, which fonts to use, how art
//  is drawn (pictures, ANSI or text), and optionally colours for ANSI art.
//  The hub builds the CSS from those values, so a theme can restyle a page
//  but never hide, move or fake anything on it, and checks that its text
//  can be read (WCAG's contrast ratio).
//
//  The hub's own themes are here; people make their own (themes.ts, design
//  pass step 5), and a board may offer one on its pages.

import { VgaFontPath } from './art_html.ts';
import { esc } from './html.ts';

export type ArtForm = 'pictures' | 'ansi' | 'text';

export interface ThemeColours {
    bg: string;
    fg: string;
    dim: string;
    line: string;
    accent: string;
    warn: string;
    //  the design system's roles (hub plan H44), each the hub's own where
    //  a theme doesn't say: how things went (ok, caution, danger), and the
    //  house colours for boards and people (person2: the build mode,
    //  speaking)
    ok?: string;
    caution?: string;
    danger?: string;
    board?: string;
    person?: string;
    person2?: string;
}

//  The fonts a page theme may use (step 5, the owner's list): the VGA font and
//  Atkinson Hyperlegible served by the hub, the rest the device's own
export type FontId = 'vga' | 'sans' | 'serif' | 'mono' | 'atkinson';

export interface Font {
    id: FontId;
    name: string;
    //  the CSS font-family list
    stack: string;
}

export const AtkinsonPaths = { regular: '/fonts/atkinson-regular.ttf', bold: '/fonts/atkinson-bold.ttf' };

export const Fonts: Font[] = [
    { id: 'vga', name: 'VGA (the BBS font)', stack: '"Hub VGA", ui-monospace, monospace' },
    { id: 'sans', name: 'Plain', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif' },
    { id: 'serif', name: 'Serif', stack: 'Georgia, Cambria, "Times New Roman", "Noto Serif", serif' },
    { id: 'mono', name: 'Monospace', stack: 'ui-monospace, "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace' },
    { id: 'atkinson', name: 'Atkinson Hyperlegible (easy to read)', stack: '"Atkinson Hyperlegible", system-ui, sans-serif' },
];

export function fontById(id: string | undefined): Font | null {
    return Fonts.find(f => f.id === id) ?? null;
}

export interface PageTheme {
    id: string;
    name: string;
    //  who made it
    credit: string;
    //  null: the hub's own colours, light or dark as the device prefers
    colours: ThemeColours | null;
    fonts: { body?: FontId; heading?: FontId };
    art: ArtForm;
    //  the 16 ANSI colours, in ANSI order, for art drawn as characters:
    //  recoloured as it's drawn, in the viewer's browser, never copied
    ansi?: string[];
}

//  The cookie keeps its old name ("view": page themes were called views
//  until 2026-12-21, when "view" came to mean a way of drawing the world,
//  build_view_host.md decision 8): browsers hold it, and the edge's config
//  (generate.ts) strips it from what boards are sent. So does the theme
//  choice's column (theme_choice.view)
export const ThemeCookie = 'hub_view';
//  Where a page theme is chosen; and its old address, still taken from
//  pages opened before the change (/view/<hash>/ is a view's package now)
export const ThemeChoicePath = '/theme';
export const OldThemeChoicePath = '/view';
//  the least contrast text may have against its background (WCAG AA)
export const MinContrast = 4.5;

export const PageThemes: PageTheme[] = [
    {
        id: 'hub',
        name: 'Hub',
        credit: 'the hub',
        colours: null,
        fonts: {},
        art: 'pictures',
    },
    {
        id: 'bbs',
        name: 'BBS',
        credit: 'the hub',
        colours: {
            bg: '#000000',
            fg: '#aaaaaa',
            dim: '#8a8a8a',
            line: '#555555',
            accent: '#55ffff',
            warn: '#ffff55',
            ok: '#55ff55',
            caution: '#ffff55',
            danger: '#ff5555',
            board: '#7b7bff',
            person: '#ff55ff',
            person2: '#ffff55',
        },
        fonts: { body: 'vga', heading: 'vga' },
        art: 'ansi',
    },
    {
        id: 'pink',
        name: 'Pink and white',
        credit: 'the hub',
        colours: {
            bg: '#fff5f9',
            fg: '#3d1030',
            dim: '#7a3d66',
            line: '#f0c2d8',
            accent: '#c2185b',
            warn: '#8a3b00',
            ok: '#1d6b3a',
            caution: '#8a3b00',
            danger: '#b00020',
            board: '#1f4fa8',
            person: '#7b1fa2',
            person2: '#8a4500',
        },
        fonts: { heading: 'vga' },
        art: 'ansi',
        //  dark on light: black becomes the page's white, white the deepest plum
        ansi: [
            '#fff5f9',
            '#c2185b',
            '#f06292',
            '#d81b60',
            '#f8bbd0',
            '#ad1457',
            '#f48fb1',
            '#880e4f',
            '#fce4ec',
            '#e91e63',
            '#ec407a',
            '#ff80ab',
            '#f8bbd0',
            '#d81b60',
            '#f06292',
            '#4a0e2e',
        ],
    },
    {
        //  soft and dim, for long evenings (step 5): slate and sea blue,
        //  readable still
        id: 'calm',
        name: 'Calm',
        credit: 'the hub',
        colours: {
            bg: '#1c2230',
            fg: '#d5dbe5',
            dim: '#a3adbd',
            line: '#3a4457',
            accent: '#8fb8e8',
            warn: '#e3c178',
            ok: '#8fcf9f',
            caution: '#e3c178',
            danger: '#f0a0a0',
            board: '#a9b4f0',
            person: '#d9a8e0',
            person2: '#e3c178',
        },
        fonts: { body: 'sans' },
        art: 'pictures',
    },
];

export function pageThemeById(id: string | undefined): PageTheme {
    return PageThemes.find(v => v.id === id) ?? PageThemes[0]!;
}

function luminance(hex: string): number {
    const channel = (at: number) => {
        const v = parseInt(hex.slice(at, at + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

//  WCAG's contrast ratio between two colours, 1 to 21
export function contrast(a: string, b: string): number {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
    return (x + 0.05) / (y + 0.05);
}

export const HexRe = /^#[0-9a-f]{6}$/;

//  The colour roles a theme sets, and what each is for, in the order the
//  theme page asks for them
export const ColourRoles: { slot: keyof ThemeColours; name: string }[] = [
    { slot: 'bg', name: 'Background' },
    { slot: 'fg', name: 'Text' },
    { slot: 'dim', name: 'Quieter text' },
    { slot: 'line', name: 'Lines and borders' },
    { slot: 'accent', name: 'Accent: links, buttons, focus' },
    { slot: 'ok', name: 'Went well' },
    { slot: 'caution', name: 'Take care' },
    { slot: 'danger', name: 'Went wrong, or can’t be undone' },
    { slot: 'board', name: 'Boards on the map' },
    { slot: 'person', name: 'People on the map' },
    { slot: 'person2', name: 'Building and speaking' },
];

//  What's wrong with a page theme, if anything: colours that aren't colours, or
//  text that can't be read against the background
export function pageThemeProblems(view: PageTheme): string[] {
    const problems: string[] = [];
    if (view.colours) {
        for (const [slot, value] of Object.entries(view.colours)) {
            if (!HexRe.test(value)) {
                problems.push(`${slot} isn't a colour like #1a2b3c`);
            }
        }
        for (const slot of ['fg', 'dim', 'accent', 'warn', 'ok', 'caution', 'danger', 'board', 'person', 'person2'] as const) {
            if (undefined === view.colours[slot]) {
                continue;
            }
            const ratio = contrast(view.colours[slot]!, view.colours.bg);
            if (ratio < MinContrast) {
                problems.push(
                    `${slot} on the background has a contrast of ${ratio.toFixed(1)}, under ${MinContrast}`
                );
            }
        }
    }
    if (view.ansi && (16 !== view.ansi.length || !view.ansi.every(c => HexRe.test(c)))) {
        problems.push('ANSI colours must be 16 colours like #1a2b3c');
    }
    return problems;
}

//  What's wrong with a theme someone made (step 5), beyond pageThemeProblems:
//  every role given, the lines seen, and how things went told apart
export function themeProblems(view: PageTheme): string[] {
    if (!view.colours) {
        return ['A theme needs its colours'];
    }
    const c = view.colours;
    const missing = ColourRoles.filter(r => !c[r.slot] || !HexRe.test(c[r.slot]!)).map(r => r.name);
    if (missing.length) {
        return [`Each colour must be a colour like #1a2b3c: ${missing.join(', ')}`];
    }
    const problems = pageThemeProblems(view).map(p => p.replace(/^(\w+)/, slot => roleName(slot)));
    if (contrast(c.line, c.bg) < MinLineContrast) {
        problems.push(`Lines and borders can hardly be seen on the background (${contrast(c.line, c.bg).toFixed(2)}; at least ${MinLineContrast})`);
    }
    const apart: [keyof ThemeColours, keyof ThemeColours][] = [['ok', 'caution'], ['ok', 'danger'], ['caution', 'danger']];
    for (const [a, b] of apart) {
        if (distance(c[a]!, c[b]!) < MinApart) {
            problems.push(`“${roleName(a)}” and “${roleName(b)}” are too alike to tell apart`);
        }
    }
    for (const f of [view.fonts.body, view.fonts.heading]) {
        if (undefined !== f && !fontById(f)) {
            problems.push(`There is no font “${f}”`);
        }
    }
    return problems;
}

//  lines only need to be seen (the Pink theme's are faint on purpose); and
//  how far apart ok, caution and danger must be (orange and red are)
export const MinLineContrast = 1.25;
const MinApart = 45;

function roleName(slot: string): string {
    return ColourRoles.find(r => r.slot === slot)?.name ?? slot;
}

//  how far apart two colours are, 0 to about 441
function distance(a: string, b: string): number {
    const [x, y] = [rgb(a), rgb(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

function rgb(hex: string): [number, number, number] {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function hex(r: number, g: number, b: number): string {
    return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

//  The VGA's 16 colours, in ANSI order
export const VgaColours = [
    '#000000', '#aa0000', '#00aa00', '#aa5500', '#0000aa', '#aa00aa', '#00aaaa', '#aaaaaa',
    '#555555', '#ff5555', '#55ff55', '#ffff55', '#5555ff', '#ff55ff', '#55ffff', '#ffffff',
];

//  The 16 ANSI colours worked out from a theme's own (step 5, the owner's
//  decision): black is its background, grey its quieter text and white its
//  text; the rest keep their hues, turned round on a light background (as
//  the Pink theme's are) and moved until each stands out from it
export function ansiFrom(c: ThemeColours): string[] {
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
            //  the same hue, its lightness turned round: light colours dark
            const [h, s, l] = toHsl(r, g, b);
            [r, g, b] = fromHsl(h, s, 1 - l);
        }
        //  then towards the text's colour until it reads on the background
        const [fr, fg, fb] = rgb(c.fg);
        let out = hex(r, g, b);
        for (let k = 1; k <= 10 && contrast(out, c.bg) < 3; k++) {
            out = hex(r + ((fr - r) * k) / 10, g + ((fg - g) * k) / 10, b + ((fb - b) * k) / 10);
        }
        return out;
    });
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
    const [x, y, z] = [r / 255, g / 255, b / 255];
    const max = Math.max(x, y, z), min = Math.min(x, y, z), l = (max + min) / 2;
    if (max === min) {
        return [0, 0, l];
    }
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === x ? (y - z) / d + (y < z ? 6 : 0) : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
    return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): [number, number, number] {
    if (0 === s) {
        return [l * 255, l * 255, l * 255];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t: number) => {
        const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
        return u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
    };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

//  The CSS a page theme makes. It comes after the hub's own, and sets only the
//  colour slots, fonts and ANSI colours: nothing that moves or hides
export function pageThemeCss(view: PageTheme): string {
    const parts: string[] = [];
    const used = [view.fonts.body, view.fonts.heading];
    if (used.includes('vga')) {
        parts.push(
            `@font-face { font-family: "Hub VGA"; src: url("${VgaFontPath}") format("woff"); font-display: swap; }`
        );
    }
    if (used.includes('atkinson')) {
        parts.push(
            `@font-face { font-family: "Atkinson Hyperlegible"; src: url("${AtkinsonPaths.regular}") format("truetype"); font-weight: normal; font-display: swap; }`,
            `@font-face { font-family: "Atkinson Hyperlegible"; src: url("${AtkinsonPaths.bold}") format("truetype"); font-weight: bold; font-display: swap; }`
        );
    }
    if (view.colours) {
        const c = view.colours;
        //  the design system's roles the theme gives, and text on its accent:
        //  black or white, whichever reads better
        const roles = (['ok', 'caution', 'danger', 'board', 'person'] as const)
            .filter(r => c[r])
            .map(r => ` --${r}: ${c[r]};`)
            .join('');
        const onAccent = contrast(c.accent, '#000000') >= contrast(c.accent, '#ffffff') ? '#000000' : '#ffffff';
        parts.push(
            `:root { color-scheme: ${luminance(c.bg) < 0.2 ? 'dark' : 'light'}; --bg: ${c.bg}; --fg: ${c.fg}; --dim: ${c.dim}; --line: ${c.line}; --accent: ${c.accent}; --warn: ${c.warn}; --on-accent: ${onAccent};${roles}${c.person2 ? ` --person-2: ${c.person2};` : ''} }`
        );
    }
    const body = fontById(view.fonts.body), heading = fontById(view.fonts.heading);
    if (body) {
        //  (the VGA font drawn at its own size, so its pixels stay sharp)
        parts.push(`body, input, textarea, button, select { font-family: ${body.stack};${'vga' === body.id ? ' font-size: 16px;' : ''} }`);
    }
    if (heading) {
        parts.push(`h1, h2, h3 { font-family: ${heading.stack};${'vga' === heading.id ? ' font-weight: normal;' : ''} }`);
        if ('vga' === heading.id) {
            parts.push('h1 { font-size: 32px; line-height: 1.2; } h2 { font-size: 24px; } h3 { font-size: 16px; }');
        }
    }
    const ansi = view.ansi;
    if (ansi) {
        parts.push(
            ansi
                .map(
                    (hex, i) =>
                        `html[data-view] .ansi .f${i} { color: ${hex}; } html[data-view] .ansi .b${i} { background: ${hex}; }`
                )
                .join('\n')
        );
        parts.push(`html[data-view] pre.ansi { background: ${ansi[0]}; }`);
    }
    return parts.join('\n');
}

//  The menu in each page's header. A form, so it works without scripts
//  |more|: themes people made the viewer may pick (their own, the one in
//  use), after the hub's, each with who made it
export function pageThemePicker(current: PageTheme, back: string, action = ThemeChoicePath, more: PageTheme[] = []): string {
    const option = (v: PageTheme, by: boolean) =>
        `<option value="${esc(v.id)}"${v.id === current.id ? ' selected' : ''}>${esc(v.name)}${by ? ` (by ${esc(v.credit)})` : ''}</option>`;
    const extra = more.filter(v => !PageThemes.some(h => h.id === v.id));
    const options =
        PageThemes.map(v => option(v, false)).join('') +
        (extra.length ? `<optgroup label="People’s themes">${extra.map(v => option(v, true)).join('')}</optgroup>` : '');
    return `<form class="inline view-pick" method="post" action="${esc(action)}"><input type="hidden" name="back" value="${esc(
        back
    )}"><label for="view-pick">Page theme</label> <select id="view-pick" name="view">${options}</select> <button>Use</button></form>`;
}
