//  The hub site's HTML: small, plain, and escaped everywhere

export function esc(value: unknown): string {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

//  The hub's design system (hub plan H44, ui_audit.md §6): named values a
//  page theme may set (page_themes.ts: colours, checked for contrast; fonts),
//  and the few shared parts every page is built from. Pages use the names,
//  never raw colours or sizes, so a theme restyles all of them at once.
//
//  Colours: --bg --fg --dim --line --accent --warn are a theme's six; the
//  rest are made from them where a theme doesn't say. --surface: panels and
//  anything over a view; --on-accent: text on an accent fill; --ok,
//  --caution, --danger: how things went; --board, --person, --person-2:
//  the house colours for boards, people, and the build mode and speaking.
//  Sizes: --t-xs to --t-2xl (type), --s1 to --s6 (space: 4 8 12 16 24 32px)
const Style = `
:root { color-scheme: light dark;
  --bg: #f6f6f2; --fg: #1b1b1b; --dim: #5f5f5a; --line: #c8c8c0; --accent: #00704a; --warn: #8a3b00;
  --on-accent: #ffffff; --ok: #1d7a3a; --caution: #8a5a00; --danger: #b3261e;
  --board: #0062a8; --person: #9a00b8; --person-2: #a35f00;
  --t-xs: .75rem; --t-sm: .875rem; --t-md: 1rem; --t-lg: 1.125rem; --t-xl: 1.375rem; --t-2xl: 1.75rem;
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s5: 24px; --s6: 32px;
  --radius: 8px; --radius-sm: 4px;
  --mono: ui-monospace, Consolas, monospace; --sans: system-ui, sans-serif; }
@media (prefers-color-scheme: dark) { :root {
  --bg: #0b0f10; --fg: #e4e4dc; --dim: #9a9a92; --line: #2e3436; --accent: #00ff9f; --warn: #ffb070;
  --on-accent: #001a10; --ok: #3ddc84; --caution: #ffb070; --danger: #ff6b6b;
  --board: #00b8ff; --person: #e05cff; --person-2: #ff9f00; } }
:root { --surface: color-mix(in srgb, var(--fg) 6%, var(--bg)); --surface-2: color-mix(in srgb, var(--fg) 12%, var(--bg)); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: var(--t-md)/1.5 var(--sans); }
main, header.page-head { max-width: 44rem; margin: 0 auto; padding: 0 var(--s4) var(--s6); }
header.page-head { padding: var(--s5) var(--s4) 0; }
h1, h2, h3 { font-family: var(--mono); letter-spacing: .02em; line-height: 1.25; }
h1 { font-size: var(--t-xl); color: var(--accent); }
h2 { font-size: var(--t-lg); margin: var(--s6) 0 var(--s3); }
h3 { font-size: var(--t-md); margin: var(--s5) 0 var(--s2); }
a { color: var(--accent); }
code, .did, td, th, .wrap { overflow-wrap: anywhere; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.skip { position: absolute; left: var(--s2); top: -3rem; padding: var(--s2) var(--s3); background: var(--accent); color: var(--on-accent); border-radius: var(--radius-sm); z-index: 10; }
.skip:focus { top: var(--s2); }
label { display: block; margin: var(--s3) 0 var(--s1); }
/* fields: one look for text, numbers, choices and the rest */
input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=hidden]), select, textarea {
  padding: var(--s2) var(--s3); font: inherit; background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: var(--radius-sm); max-width: 100%; }
input[type=text], input:not([type]), textarea { width: 100%; }
input[type=checkbox], input[type=radio], input[type=range] { accent-color: var(--accent); }
/* big enough to press on a touch screen (with their labels, larger still) */
input[type=checkbox], input[type=radio] { width: 1.25rem; height: 1.25rem; margin: 0 .3rem 0 0; vertical-align: -.25rem; }
input[type=file] { font: inherit; color: var(--dim); max-width: 100%; }
input[type=color] { width: 3rem; height: 2rem; padding: 2px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg); }
textarea { font: var(--t-sm)/1.4 var(--mono); }
/* buttons: plain (an outline), primary (filled), subtle, danger; small; a
   pressed switch filled. No outer margin of their own: forms space them */
button { margin: 0; padding: var(--s2) var(--s4); font: inherit; border: 1px solid var(--accent); border-radius: var(--radius-sm); background: transparent; color: var(--accent); cursor: pointer; line-height: 1.25; }
button:hover:not(:disabled) { background: var(--surface-2); }
button.primary, button[aria-pressed=true] { background: var(--accent); color: var(--on-accent); }
button.primary:hover:not(:disabled), button[aria-pressed=true]:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 85%, var(--fg)); }
button.subtle { border-color: var(--line); color: var(--fg); }
button.danger { border-color: var(--danger); color: var(--danger); }
button.small, form.inline button { padding: var(--s1) var(--s3); font-size: var(--t-sm); }
button:disabled { opacity: .5; cursor: not-allowed; }
form:not(.inline) > button, form:not(.inline) > p > button:first-child, form > p:last-child > button { margin-top: var(--s3); }
/* words about how things went */
.hint, .dim { color: var(--dim); font-size: var(--t-sm); }
.error { color: var(--danger); }
.warn { border-left: 3px solid var(--warn); padding: var(--s1) var(--s3); }
.notice { border-left: 4px solid var(--accent); background: var(--surface); padding: var(--s2) var(--s3); border-radius: 0 var(--radius-sm) var(--radius-sm) 0; }
.notice.ok { border-color: var(--ok); } .notice.bad { border-color: var(--danger); } .notice.caution { border-color: var(--caution); }
/* a panel: anything set apart, or over a view */
.panel { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: var(--s3) var(--s4); }
table { width: 100%; border-collapse: collapse; }
td, th { text-align: left; padding: var(--s2) var(--s1); border-bottom: 1px solid var(--line); vertical-align: top; }
form.inline { display: inline; }
form.inline button { margin: 0 var(--s1) 0 0; }
article { border-top: 1px solid var(--line); padding: var(--s2) 0 var(--s1); }
article h3 { margin: var(--s2) 0; }
article p { margin: var(--s1) 0; }
.tags span { display: inline-block; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 var(--s2); font-size: var(--t-sm); }
.pre { white-space: pre-wrap; }
header { display: flex; justify-content: space-between; align-items: baseline; gap: var(--s4); flex-wrap: wrap; }
header .who { display: flex; gap: var(--s3); align-items: baseline; flex-wrap: wrap; }
header .top { display: flex; flex-direction: column; align-items: flex-end; gap: var(--s1); margin-top: var(--s3); }
nav.hub-nav { font-size: var(--t-sm); text-align: right; }
nav.hub-nav a[aria-current] { color: var(--fg); font-weight: 600; text-decoration: none; }
@media (max-width: 34rem) { header .top { align-items: flex-start; margin-top: 0; } nav.hub-nav { text-align: left; } }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
table.chessboard { width: auto; margin: .5rem 0; }
.chessboard td, .chessboard th { border: 0; padding: 0; text-align: center; vertical-align: middle; }
.chessboard td { width: min(2.6rem, 10vw); height: min(2.6rem, 10vw); font-size: min(2rem, 7.5vw); line-height: 1; }
.chessboard th { font: .8rem ui-monospace, Consolas, monospace; color: var(--dim); min-width: 1.1rem; }
.chessboard .l { background: #e9dcc0; } .chessboard .d { background: #a8855e; }
.chessboard .l.last { background: #f2e27c; } .chessboard .d.last { background: #c9ae45; }
.chessboard .w { color: #fff; text-shadow: 0 0 2px #000, 0 0 1px #000; } .chessboard .b { color: #111; }
`;

export function page(title: string, body: string, signedIn?: { handle: string | null; did: string }): string {
    const who = signedIn
        ? `<form class="inline" method="post" action="/signout"><span class="dim">${esc(
              signedIn.handle ? `@${signedIn.handle}` : signedIn.did
          )}</span> <button><!--hub:t:page.signOut-->Sign out<!--/hub:t--></button></form>`
        : '';
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${Style}</style>
</head>
<body><a class="skip" href="#content">Skip to the page</a>
<header class="page-head"><h1>${esc(title)}</h1><div class="top"><div class="who">${who}</div><!--hub:nav--></div></header>
<main id="content">
${body}
</main></body>
</html>
`;
}
