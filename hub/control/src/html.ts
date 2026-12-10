//  The hub site's HTML: small, plain, and escaped everywhere

export function esc(value: unknown): string {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const Style = `
:root { color-scheme: light dark; --bg: #f6f6f2; --fg: #1b1b1b; --dim: #666; --line: #ccc; --accent: #0a6b5a; --warn: #8a3b00; }
@media (prefers-color-scheme: dark) { :root { --bg: #0f1214; --fg: #e4e4dc; --dim: #9a9a92; --line: #333; --accent: #4fd1b0; --warn: #ffb070; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 44rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
h1, h2 { font-family: ui-monospace, Consolas, monospace; letter-spacing: .02em; }
h1 { font-size: 1.4rem; color: var(--accent); }
h2 { font-size: 1.1rem; margin-top: 2rem; }
a { color: var(--accent); }
label { display: block; margin: .8rem 0 .2rem; }
input[type=text], textarea { width: 100%; padding: .5rem; font: inherit; background: transparent; color: inherit; border: 1px solid var(--line); border-radius: 4px; }
textarea { font: 13px/1.4 ui-monospace, Consolas, monospace; }
button { margin-top: 1rem; padding: .5rem 1rem; font: inherit; border: 1px solid var(--accent); border-radius: 4px; background: transparent; color: var(--accent); cursor: pointer; }
.hint, .dim { color: var(--dim); font-size: .9rem; }
.error { color: var(--warn); }
.warn { border-left: 3px solid var(--warn); padding: .2rem .8rem; }
table { width: 100%; border-collapse: collapse; }
td, th { text-align: left; padding: .4rem .3rem; border-bottom: 1px solid var(--line); vertical-align: top; }
form.inline { display: inline; }
form.inline button { margin: 0 .3rem 0 0; padding: .2rem .6rem; font-size: .9rem; }
article { border-top: 1px solid var(--line); padding: .4rem 0 .2rem; }
article h3 { margin: .4rem 0; font-size: 1.05rem; }
article p { margin: .3rem 0; }
.tags span { display: inline-block; border: 1px solid var(--line); border-radius: 3px; padding: 0 .4rem; font-size: .85rem; }
.pre { white-space: pre-wrap; }
header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
form.view-pick label { display: inline; margin: 0; }
form.view-pick select { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 4px; }
form.view-pick button { margin: 0; padding: .1rem .5rem; font-size: .9rem; }
header .who { display: flex; gap: .8rem; align-items: baseline; flex-wrap: wrap; }
header .top { display: flex; flex-direction: column; align-items: flex-end; gap: .3rem; margin-top: .9rem; }
nav.hub-nav { font-size: .95rem; text-align: right; }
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
<body><main>
<header><h1>${esc(title)}</h1><div class="top"><div class="who">${who}</div><!--hub:nav--></div></header>
${body}
</main></body>
</html>
`;
}
