//  The theme page (hub plan H44, design pass step 5): one's own themes,
//  those others shared, and the editor, its preview drawn with the theme's
//  values as they're changed (web/theme_edit.js). Without scripts the form
//  still saves, and the preview shows what was last saved. Only values go
//  in: colours from the colour pickers, a font from the hub's list, how art
//  is drawn, the 16 ANSI colours; the hub checks each (themes.ts).

import { VgaFontPath } from './art_html.ts';
import { esc } from './html.ts';
import { type Theme, type ThemeValues, MaxThemeName, MaxThemes, asPageTheme } from './themes.ts';
import { type PageTheme, AtkinsonPaths, ColourRoles, Fonts, ThemeChoicePath, ansiFrom, contrast, MinContrast, MinLineContrast } from './page_themes.ts';

export const ThemePath = '/me/theme';
export const ThemeDeletePath = '/me/theme/delete';
export const ThemeScriptPath = '/me/theme.js';
export const BoardThemePath = '/bbs/theme';

//  The colours of a theme as a row of small squares, for a list
function swatches(v: PageTheme): string {
    const c = v.colours;
    if (!c) {
        return '';
    }
    return `<span class="swatches" aria-hidden="true">${[c.bg, c.fg, c.accent, c.ok, c.caution, c.danger, c.board, c.person]
        .filter(Boolean)
        .map(x => `<span style="background:${esc(x!)}"></span>`)
        .join('')}</span>`;
}

const Style = `<style>
@font-face { font-family: "Hub VGA"; src: url("${VgaFontPath}") format("woff"); font-display: swap; }
@font-face { font-family: "Atkinson Hyperlegible"; src: url("${AtkinsonPaths.regular}") format("truetype"); font-weight: normal; font-display: swap; }
@font-face { font-family: "Atkinson Hyperlegible"; src: url("${AtkinsonPaths.bold}") format("truetype"); font-weight: bold; font-display: swap; }
.swatches { display: inline-flex; border: 1px solid var(--line); margin-right: var(--s2); vertical-align: middle; }
.swatches span { width: 1rem; height: 1rem; display: inline-block; }
.theme-list { list-style: none; padding: 0; }
.theme-list li { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); padding: var(--s2) 0; border-bottom: 1px solid var(--line); }
.theme-list form { display: inline; margin: 0; }
.theme-edit { display: grid; gap: var(--s4); grid-template-columns: minmax(16rem, 1fr) minmax(16rem, 1fr); align-items: start; }
@media (max-width: 760px) { .theme-edit { grid-template-columns: 1fr; } }
.theme-edit fieldset { margin: 0 0 var(--s3); }
.roles label, .ansi-own label { display: flex; align-items: center; justify-content: space-between; gap: var(--s2); padding: 2px 0; }
.roles input[type=color], .ansi-own input[type=color] { width: 3rem; height: 1.8rem; padding: 0; }
.ansi-own { display: grid; grid-template-columns: repeat(2, 1fr); column-gap: var(--s3); }
#theme-preview { border: 1px solid var(--line); padding: var(--s3); background: var(--bg); color: var(--fg); position: sticky; top: var(--s2);
  --surface: color-mix(in srgb, var(--fg) 6%, var(--bg)); --surface-2: color-mix(in srgb, var(--fg) 12%, var(--bg)); }
#theme-preview .dim { color: var(--dim); }
#theme-preview .row { display: flex; flex-wrap: wrap; gap: var(--s2); margin: var(--s2) 0; }
#theme-preview svg { width: 100%; max-width: 20rem; height: auto; border: 1px solid var(--line); }
#theme-preview .ansi-row { display: flex; flex-wrap: wrap; }
#theme-preview .ansi-row span { width: 1rem; height: 1rem; display: inline-block; }
.theme-edit fieldset label { margin: var(--s1) 0; }
#theme-checks:empty { display: none; }
</style>`;

export interface ThemesPageArgs {
    mine: Theme[];
    shared: Theme[];
    current: PageTheme;
    //  what a new theme may start from: the hub's, one's own, those shared
    starts: PageTheme[];
    notice?: { ok: boolean; text: string };
}

//  One's themes, the shared ones, and starting a new one
export function themesPage(a: ThemesPageArgs): string {
    const use = (v: PageTheme) =>
        `<form method="post" action="${ThemeChoicePath}"><input type="hidden" name="back" value="${ThemePath}"><input type="hidden" name="view" value="${esc(v.id)}"><button class="small"${
            v.id === a.current.id ? ' disabled' : ''
        }>${v.id === a.current.id ? 'In use' : 'Use'}</button></form>`;
    const mine = a.mine.length
        ? `<ul class="theme-list">${a.mine
              .map(t => {
                  const v = asPageTheme(t);
                  return `<li>${swatches(v)}<strong>${esc(t.name)}</strong> <span class="dim">${t.shared ? (t.stopped ? 'shared, but stopped by the hub’s admins' : 'shared') : 'just yours'}</span>
${use(v)} <a href="${ThemePath}?edit=${t.id}">Change</a>
<form method="post" action="${ThemeDeletePath}"><input type="hidden" name="id" value="${t.id}"><button class="small danger" aria-label="Delete ${esc(t.name)}">Delete</button></form></li>`;
              })
              .join('\n')}</ul>`
        : '<p class="dim">You haven’t made one yet.</p>';
    const shared = a.shared.length
        ? `<ul class="theme-list">${a.shared
              .map(t => {
                  const v = asPageTheme(t);
                  return `<li>${swatches(v)}<strong>${esc(t.name)}</strong> <span class="dim">by ${esc(t.values.by)}</span> ${use(v)}</li>`;
              })
              .join('\n')}</ul>`
        : '<p class="dim">Nobody has shared one yet.</p>';
    const starts = a.starts
        .map(v => `<option value="${esc(v.id)}"${v.id === a.current.id ? ' selected' : ''}>${esc(v.name)}${v.credit !== 'the hub' ? ` (by ${esc(v.credit)})` : ''}</option>`)
        .join('');
    return `${Style}
${a.notice ? `<p class="notice ${a.notice.ok ? 'ok' : 'bad'}" role="status">${esc(a.notice.text)}</p>` : ''}
<p>A theme is how the hub’s pages look to you: colours, fonts and how art is drawn. Only you see your
choice; others see theirs. In use now: <strong>${esc(a.current.name)}</strong>.</p>
<h2>Your themes</h2>
${mine}
${
    a.mine.length < MaxThemes
        ? `<form method="get" action="${ThemePath}"><input type="hidden" name="new" value="1">
<label for="theme-from">Make a new one, starting from</label> <select id="theme-from" name="from">${starts}</select> <button>Start</button></form>`
        : `<p class="dim">You have ${MaxThemes}, the most each person may keep: change or delete one to make another.</p>`
}
<h2>Shared by others</h2>
${shared}
<p class="hint">Shared themes are kept on this hub. Its admins may stop one from being shared (for its name,
say); whoever made it still has it.</p>
<p><a href="/me">Back to your profile</a></p>`;
}

export interface ThemeEditorArgs {
    id: number | null;
    name: string;
    values: ThemeValues;
    shared: boolean;
    problems: string[];
}

//  The editor: the form beside the preview
export function themeEditor(a: ThemeEditorArgs): string {
    const v = a.values;
    const c = v.colours;
    const ansi = 'auto' === v.ansi ? ansiFrom(c) : v.ansi;
    const roles = ColourRoles.map(
        r => `<label>${esc(r.name)} <input type="color" name="c_${r.slot}" value="${esc(c[r.slot] ?? '#000000')}" data-role="${r.slot}"></label>`
    ).join('\n');
    const fontSelect = (at: 'body' | 'heading', label: string) =>
        `<label for="font-${at}">${label}</label> <select id="font-${at}" name="font_${at}" data-font="${at}"><option value="">The hub’s</option>${Fonts.map(
            f => `<option value="${f.id}" data-stack="${esc(f.stack)}"${v.fonts[at] === f.id ? ' selected' : ''}>${esc(f.name)}</option>`
        ).join('')}</select>`;
    const arts: [string, string][] = [
        ['pictures', 'As pictures'],
        ['ansi', 'As ANSI, in characters, with the colours below'],
        ['text', 'As plain text'],
    ];
    const ansiOwn = ansi
        .map((x, i) => `<label>${i < 8 ? '' : 'Bright '}${AnsiNames[i % 8]} <input type="color" name="a${i}" value="${esc(x)}" data-ansi="${i}"></label>`)
        .join('\n');
    const style = previewStyle(v);
    return `${Style}
${a.problems.length ? `<div class="notice bad" role="alert"><p>Not saved yet:</p><ul>${a.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
<div class="theme-edit">
<form method="post" action="${ThemePath}" id="theme-form">
${null === a.id ? '' : `<input type="hidden" name="id" value="${a.id}">`}
<p><label for="theme-name">Its name</label> <input id="theme-name" name="name" maxlength="${MaxThemeName}" required value="${esc(a.name)}"></p>
<fieldset class="roles"><legend>Colours</legend>
${roles}
</fieldset>
<fieldset><legend>Fonts</legend>
<p>${fontSelect('body', 'Text')}</p>
<p>${fontSelect('heading', 'Headings')}</p>
</fieldset>
<fieldset><legend>Art from boards</legend>
${arts.map(([k, t]) => `<label><input type="radio" name="art" value="${k}"${v.art === k ? ' checked' : ''}> ${t}</label>`).join('\n')}
</fieldset>
<fieldset><legend>ANSI colours</legend>
<label><input type="radio" name="ansi" value="auto"${'auto' === v.ansi ? ' checked' : ''}> Worked out from your colours</label>
<label><input type="radio" name="ansi" value="own"${'auto' === v.ansi ? '' : ' checked'}> My own</label>
<details${'auto' === v.ansi ? '' : ' open'}><summary>The 16 colours</summary>
<div class="ansi-own">
${ansiOwn}
</div>
</details>
</fieldset>
<p><label><input type="checkbox" name="shared" value="1"${a.shared ? ' checked' : ''}> Share it: others here may use it, with your name on it</label></p>
<div id="theme-checks" class="notice caution" role="status" aria-live="polite"></div>
<p><button class="primary">Save</button> <a href="${ThemePath}">Back to your themes</a></p>
<p class="hint">Each colour is checked when you save: text must read on the background (a contrast of at
least ${MinContrast} to 1), lines must be seen (${MinLineContrast} to 1), and “went well”, “take care” and
“went wrong” must look different.</p>
</form>
<section id="theme-preview" aria-label="Preview" style="${esc(style)}">
<h2>A heading</h2>
<p>Text as it reads on a page, with <a href="#theme-preview">a link</a> in it.</p>
<p class="dim">Quieter text: when something happened, who made it.</p>
<div class="row"><button type="button" class="primary">Primary</button><button type="button">A button</button><button type="button" class="danger">Delete</button></div>
<p class="notice ok">That went well.</p>
<p class="notice caution">Take care with this.</p>
<p class="notice bad">That went wrong.</p>
<svg viewBox="0 0 200 90" role="img" aria-label="A small map: a board, a person and a door">
<rect x="4" y="4" width="192" height="82" fill="none" stroke="var(--line)"/>
<rect x="20" y="20" width="60" height="26" rx="3" fill="none" stroke="var(--board)" stroke-width="2"/><text x="26" y="38" fill="var(--board)" font-size="11">a board</text>
<circle cx="130" cy="34" r="7" fill="var(--person)"/><text x="142" y="38" fill="var(--fg)" font-size="11">someone</text>
<circle cx="110" cy="64" r="7" fill="var(--person-2)"/><text x="122" y="68" fill="var(--fg)" font-size="11">building</text>
<rect x="180" y="40" width="12" height="20" fill="none" stroke="var(--accent)" stroke-width="2"/>
</svg>
<p class="dim">ANSI art’s colours:</p>
<div class="ansi-row">${ansi.map((x, i) => `<span data-ansi-show="${i}" style="background:${esc(x)}"></span>`).join('')}</div>
</section>
</div>
<script type="module" src="${ThemeScriptPath}"></script>`;
}

const AnsiNames = ['black', 'red', 'green', 'brown', 'blue', 'magenta', 'cyan', 'grey'];

//  The preview's variables, as the theme would set them
export function previewStyle(v: ThemeValues): string {
    const c = v.colours;
    const onAccent = contrast(c.accent, '#000000') >= contrast(c.accent, '#ffffff') ? '#000000' : '#ffffff';
    const font = (id: string | undefined) => Fonts.find(f => f.id === id)?.stack;
    const body = font(v.fonts.body);
    return [
        `--bg: ${c.bg}`, `--fg: ${c.fg}`, `--dim: ${c.dim}`, `--line: ${c.line}`, `--accent: ${c.accent}`,
        `--warn: ${c.caution}`, `--ok: ${c.ok}`, `--caution: ${c.caution}`, `--danger: ${c.danger}`,
        `--board: ${c.board}`, `--person: ${c.person}`, `--person-2: ${c.person2}`, `--on-accent: ${onAccent}`,
        body ? `font-family: ${body}` : '',
    ].filter(Boolean).join('; ');
}

//  The section on Your systems: a page theme each board offers its visitors
export function boardThemeSection(boards: { name: string; theme: number | null }[], choices: Theme[]): string {
    if (!boards.length) {
        return '';
    }
    const options = (now: number | null) =>
        `<option value="">The hub’s, as each visitor chose</option>${choices
            .map(t => `<option value="${t.id}"${t.id === now ? ' selected' : ''}>${esc(t.name)}${t.values.by ? ` (by ${esc(t.values.by)})` : ''}</option>`)
            .join('')}`;
    return `<h2>Page theme for your systems</h2>
<p>A theme your system’s own pages here show its visitors, unless they chose one of their own. Pick from
your themes (<a href="${ThemePath}">make one</a>) or those others shared.</p>
${boards
    .map(
        b => `<form method="post" action="${BoardThemePath}" class="inline"><input type="hidden" name="name" value="${esc(b.name)}">
<label for="theme-${esc(b.name)}">${esc(b.name)}</label> <select id="theme-${esc(b.name)}" name="theme">${options(b.theme)}</select> <button>Save</button></form>`
    )
    .join('\n')}`;
}

