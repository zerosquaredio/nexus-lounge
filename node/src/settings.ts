//  The node's settings page (build_resource_nodes_2.md, 2b; spec §3), on a
//  loopback port of its own, apart from the one its tunnel reaches, so
//  nothing of it can be reached through the hub. Any web page the owner
//  visits, and any other user of the machine, can reach a loopback port, so
//  it's guarded like a site:
//
//  - a key for every request, as a cookie: a browser is given one when it
//    opens the link the node makes at each start (printed, and in
//    open-settings.html among the node's own files), and is remembered
//    after (browsers.ts); the link's token is dropped from the address;
//  - the Host must be localhost or 127.0.0.1 with this port (no other name,
//    which stops DNS rebinding);
//  - changes are POSTs whose Origin is the page's own;
//  - nothing changes on a GET, but for Dropbox's return from its sign-in,
//    which must be a GET and is taken only with the state the node gave it.
//
//  What it changes in the node's config file is settings_config.ts.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DefaultSettingsPort, TokenRe, type NodeConfig } from './config.ts';
import type { LineState } from './line.ts';
import { DropboxError, type Dropbox, type DropboxKind } from './dropbox.ts';
import type { SiteConfig } from './sites.ts';
import { RememberMs, type Browsers } from './browsers.ts';
import { esc } from './html.ts';
import { saysWhy, type ConfigPages } from './settings_config.ts';

const MaxBody = 64 * 1024;
const HowToOpen = 'Open the link the node shows when it starts, or the file open-settings.html in its data folder (node-data).';

//  A file its owner opens (double-clicked) to get to the page: the link, for
//  as long as the node runs. Kept with its sign-ins, for its own user only
export const openerPage = (link: string) =>
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${esc(link)}">` +
    `<title>My node's settings</title><p><a href="${esc(link)}">Open my node's settings</a></p></html>\n`;

export interface SettingsDeps {
    config: NodeConfig;
    dropbox: Dropbox | null;
    //  where it keeps tokens, for the page
    store: string;
    log?: (line: string) => void;
    //  its parts that change the config file, and the browsers remembered
    pages?: ConfigPages;
    browsers?: Browsers;
    //  its own line to the hub, where it has one: how that stands, and a new
    //  token for it (kept, and tried; how it stands then)
    hub?: { state: () => LineState; newToken: (token: string) => Promise<LineState> };
    //  given in tests; otherwise made fresh each start
    token?: string;
}

const Style = `
body { font: 15px/1.5 system-ui, sans-serif; max-width: 46rem; margin: 2rem auto; padding: 0 1rem; color: #1d2330; background: #f6f7fa; }
h1 { font-size: 1.4rem; } h2 { font-size: 1.1rem; margin-top: 2rem; }
.dim { color: #5b6475; } .warn { color: #9a3b00; } .ok { color: #1d6b3a; }
li { overflow-wrap: anywhere; }
section { background: #fff; border: 1px solid #dfe3ea; border-radius: 8px; padding: 0.5rem 1rem 1rem; margin: 1rem 0; }
button { font: inherit; padding: 0.35rem 0.9rem; border-radius: 6px; border: 1px solid #8892a6; background: #fff; cursor: pointer; }
button.go { background: #1f5fbf; color: #fff; border-color: #1f5fbf; }
code { overflow-wrap: anywhere; background: #eef0f4; padding: 0 0.25rem; border-radius: 4px; }
label { display: block; margin: 0.2rem 0; }
h3 { font-size: 1rem; margin: 1.2rem 0 0.2rem; }
.path, .did { overflow-wrap: anywhere; } .path { margin: 0; } .did { font-size: 0.8em; }
.folder { border-top: 1px solid #dfe3ea; padding-bottom: 0.6rem; } .folder p { margin: 0.3rem 0; }
.shared { color: #9a3b00; } .in { margin-left: 1.6rem; }
summary { cursor: pointer; padding: 0.25rem 0; } details > form { padding: 0.2rem 0 0.6rem 1rem; }
input, select, textarea { font: inherit; color: inherit; background: transparent; border: 1px solid #8892a6; border-radius: 6px; padding: 0.3rem 0.5rem; max-width: 100%; box-sizing: border-box; }
option { color: #1d2330; background: #fff; }
input[type=checkbox], input[type=radio] { padding: 0; } .wide, textarea { width: 100%; } .num { width: 6rem; }
a { color: #1f5fbf; } a.button { display: inline-block; padding: 0.35rem 0.9rem; border-radius: 6px; background: #1f5fbf; color: #fff; text-decoration: none; }
.pick { list-style: none; padding: 0; } .pick a { display: block; padding: 0.35rem 0.2rem; overflow-wrap: anywhere; }
.note { border-left: 4px solid; padding: 0.4rem 0.8rem; }
@media (prefers-color-scheme: dark) {
  body { background: #14171d; color: #e3e6ec; } section { background: #1c2028; border-color: #2c3240; }
  .folder { border-color: #2c3240; } .shared { color: #f0a35e; } a { color: #8db8ff; }
  .dim { color: #9aa3b5; } .warn { color: #f0a35e; } .ok { color: #6fd08f; }
  code { background: #262b36; } button { background: #262b36; color: #e3e6ec; border-color: #4a5368; }
}`;

export function settingsHandler(deps: SettingsDeps): {
    handle: (req: IncomingMessage, res: ServerResponse) => void;
    link: string;
} {
    const { config, dropbox, pages, browsers } = deps;
    //  what the last post did, said once on the page it goes back to
    let done = '';
    const log = deps.log ?? (() => {});
    const port = config.settingsPort;
    const token = deps.token ?? randomBytes(24).toString('hex');
    const cookieName = `cnx_node_${port}`;
    const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
    //  Dropbox's apps are registered with this address; on another port the
    //  owner pastes the code Dropbox shows instead
    const redirect = DefaultSettingsPort === port ? `http://localhost:${port}/accounts/dropbox` : null;

    const cookieFor = (key: string) =>
        `${cookieName}=${key}; HttpOnly; SameSite=Lax; Path=/${browsers ? `; Max-Age=${RememberMs / 1000}` : ''}`;

    const sameToken = (given: string | null | undefined): boolean => {
        if ('string' !== typeof given || given.length !== token.length) {
            return false;
        }
        return timingSafeEqual(Buffer.from(given), Buffer.from(token));
    };

    const cookieOf = (req: IncomingMessage): string | null => {
        for (const part of (req.headers.cookie ?? '').split(';')) {
            const [k, ...v] = part.trim().split('=');
            if (k === cookieName) {
                return v.join('=');
            }
        }
        return null;
    };

    const headers = (extra: Record<string, string> = {}) => ({
        'Content-Security-Policy':
            "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'self' https://www.dropbox.com; frame-ancestors 'none'; base-uri 'none'",
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        //  not no-referrer: under it a browser posts the page's own forms with
        //  "Origin: null", which the check below refuses. same-origin tells
        //  other sites nothing, Dropbox among them.
        'Referrer-Policy': 'same-origin',
        'Cache-Control': 'no-store',
        ...extra,
    });

    const text = (res: ServerResponse, status: number, body: string) => {
        res.writeHead(status, headers({ 'Content-Type': 'text/plain; charset=utf-8' }));
        res.end(`${body}\n`);
    };

    const page = (res: ServerResponse, title: string, body: string, status = 200) => {
        res.writeHead(status, headers({ 'Content-Type': 'text/html; charset=utf-8' }));
        res.end(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
                `<title>${esc(title)}</title><style>${Style}</style></head><body>${body}</body></html>`
        );
    };

    const back = (res: ServerResponse, to = '/') => {
        res.writeHead(303, headers({ Location: to }));
        res.end();
    };

    const readForm = (req: IncomingMessage): Promise<URLSearchParams | null> =>
        new Promise(resolve => {
            const chunks: Buffer[] = [];
            let size = 0;
            req.on('data', (c: Buffer) => {
                size += c.length;
                if (size > MaxBody) {
                    resolve(null);
                    req.destroy();
                    return;
                }
                chunks.push(c);
            });
            req.on('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
            req.on('error', () => resolve(null));
        });

    const siteLine = (s: SiteConfig) =>
        `<li>${esc(s.name)} <span class="dim">(${s.kind}) ${esc(s.url)}</span>${s.description ? `<br><span class="dim">${esc(s.description)}</span>` : ''}</li>`;

    const Choices: Record<DropboxKind, { title: string; says: string }> = {
        folder: {
            title: 'Its own folder',
            says: 'The node reads only <code>Apps/&lt;the app&#39;s name&gt;/</code> in your Dropbox; put there what you want to show. Even if its sign-in were stolen, nothing else could be read.',
        },
        full: {
            title: 'All of Dropbox, read-only',
            says: 'The node can read everything in your Dropbox, and shows only the folders you then choose here. If its sign-in were stolen, all of it could be read.',
        },
    };

    const dropboxSection = async (): Promise<string> => {
        if (!dropbox) {
            return (
                '<p class="dim">Not set up. To connect Dropbox, add its app keys to <code>node.json</code> ' +
                '(<code>"dropbox": { "appFolderKey": "…", "fullKey": "…" }</code>) and start the node again.</p>'
            );
        }
        const problem =
            (dropbox.failingSince
                ? `<p class="warn">Dropbox hasn’t answered since ${esc(dropbox.failingSince.slice(0, 16).replace('T', ' '))} UTC. What’s cached is still shown; the node keeps trying every 5 minutes.</p>`
                : '') + (dropbox.problem ? `<p class="warn">Lately: ${esc(dropbox.problem)}</p>` : '');
        if (!dropbox.kind) {
            return (
                problem +
                '<p>Connect your Dropbox, and its files show beside your folders, to you alone. Choose how much the node may read:</p>' +
                dropbox
                    .available()
                    .map(
                        k =>
                            `<form method="post" action="/accounts/dropbox/connect"><input type="hidden" name="kind" value="${k}">` +
                            `<p><button class="go">Connect: ${Choices[k].title}</button><br><span class="dim">${Choices[k].says}</span></p></form>`
                    )
                    .join('')
            );
        }
        let folders = '';
        if ('full' === dropbox.kind) {
            let top: string[] = [];
            let failed = '';
            try {
                top = await dropbox.topFolders();
            } catch (e) {
                failed = `<p class="warn">Couldn't list your folders: ${esc((e as Error).message)}</p>`;
            }
            folders =
                `<h3>Folders shown</h3>${failed}` +
                (top.length
                    ? `<form method="post" action="/accounts/dropbox/folders">${top
                          .map(
                              f =>
                                  `<label><input type="checkbox" name="folder" value="${esc(f)}"${dropbox.folders.includes(f) ? ' checked' : ''}> ${esc(f)}</label>`
                          )
                          .join('')}<p><button>Save</button></p></form>`
                    : failed
                      ? ''
                      : '<p class="dim">Your Dropbox has no folders at its top.</p>');
        }
        return (
            `<p class="ok">Connected: ${Choices[dropbox.kind].title.toLowerCase()}.</p>` +
            `<p class="dim">${dropbox.count} file(s) shown, as <code>@dropbox/…</code>; ` +
            `${dropbox.syncedAt ? `looked at ${esc(dropbox.syncedAt.slice(0, 16).replace('T', ' '))} UTC` : 'not looked at yet'}. ` +
            'Only pictures, text, ANSI art and models the hub can open are shown.</p>' +
            problem +
            folders +
            '<form method="post" action="/accounts/dropbox/sync"><p><button>Look again now</button></p></form>' +
            '<form method="post" action="/accounts/dropbox/disconnect"><p><button>Disconnect</button> ' +
            '<span class="dim">Cancels the node’s sign-in at Dropbox and forgets its files.</span></p></form>'
        );
    };

    const browsersSection = () =>
        browsers
            ? `<section><h2>Browsers that may open this page</h2><p>${browsers.count} remembered, this one among them. <span class="dim">One not used for a month is forgotten.</span></p>` +
              '<form method="post" action="/browsers/forget"><p><button>Forget the others</button></p></form></section>'
            : '';

    const home = async (res: ServerResponse, note = '') => {
        if (done && !note) {
            note = `<p class="ok note" role="status">${esc(done)}</p>`;
        }
        done = '';
        const folders = config.folders.length
            ? `<ul>${config.folders.map(f => `<li>${esc(f.name)} <span class="dim">${esc(f.path)}</span></li>`).join('')}</ul>`
            : '<p class="dim">None.</p>';
        const sites = config.sites.length ? `<ul>${config.sites.map(siteLine).join('')}</ul>` : '<p class="dim">None.</p>';
        page(
            res,
            `${config.name}: settings`,
            `<h1>Node ${esc(config.name)}</h1>` +
                `<p class="dim">For ${esc(config.owner)}, on ${esc(config.domain)}. Its sign-ins are kept with ${esc(deps.store)}.</p>` +
                note +
                hubSection() +
                (pages?.sections() ?? `<section><h2>Folders</h2>${folders}<p class="dim">Listed in <code>node.json</code>.</p></section>`) +
                `<section><h2>Dropbox</h2>${await dropboxSection()}</section>` +
                `<section><h2>Sites</h2>${sites}<p class="dim">Listed in the config file.</p></section>` +
                (pages?.filePart() ?? '') +
                browsersSection()
        );
    };

    const hubSection = () => {
        const state = deps.hub?.state();
        if ('refused' !== state) {
            return state ? `<p>${'connected' === state ? '<span class="ok">Connected to the hub.</span>' : '<span class="warn">Not connected to the hub just now: it’s trying.</span>'}</p>` : '';
        }
        return (
            '<section><h2>It needs a new token</h2><p class="warn">The hub doesn’t accept your node’s token, so your node isn’t connected.</p>' +
            `<p>On the hub, open <a href="https://${esc(config.domain)}/node" target="_blank" rel="noopener noreferrer">Your node</a>, press <strong>New token</strong>, and paste it here. If it says there that your node is suspended, ask the hub’s admin instead.</p>` +
            '<form method="post" action="/hub/token"><p><label>The new token<br><input class="wide" name="token" required autocomplete="off" spellcheck="false" placeholder="hub_…"></label></p><p><button class="go">Save it and connect</button></p></form></section>'
        );
    };

    const pasteCode = (res: ServerResponse, url: string, state: string) =>
        page(
            res,
            'Connect Dropbox',
            '<h1>Connect Dropbox</h1>' +
                `<p>1. <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open Dropbox</a>, sign in and allow it.</p>` +
                '<p>2. Dropbox shows a code. Paste it here:</p>' +
                `<form method="post" action="/accounts/dropbox/code"><input type="hidden" name="state" value="${esc(state)}">` +
                '<p><input name="code" size="50" autocomplete="off" required> <button class="go">Connect</button></p></form>' +
                '<p><a href="/">Back</a></p>'
        );

    const failed = (res: ServerResponse, e: unknown) => {
        const why = e instanceof DropboxError ? e.message : saysWhy(e);
        if (null === why) {
            log(`settings: ${(e as Error).message}`);
        }
        return home(res, `<p class="warn note" role="alert">${esc(why ?? 'Something went wrong; the node’s log says what.')}</p>`);
    };

    const handle = (req: IncomingMessage, res: ServerResponse): void => {
        const host = (req.headers.host ?? '').toLowerCase();
        if (!hosts.has(host)) {
            return text(res, 421, 'Not this page.');
        }
        const url = new URL(req.url ?? '/', `http://${host}`);
        //  the link the node printed: its token becomes a cookie
        if ('GET' === req.method && '/' === url.pathname && url.searchParams.has('t')) {
            if (!sameToken(url.searchParams.get('t'))) {
                return text(res, 403, `That link is old. ${HowToOpen}`);
            }
            const known = cookieOf(req);
            const key = !browsers ? token : browsers.knows(known) ? known! : browsers.add();
            res.writeHead(303, headers({ Location: '/', 'Set-Cookie': cookieFor(key) }));
            return void res.end();
        }
        const key = cookieOf(req);
        if (!sameToken(key) && !browsers?.knows(key)) {
            return text(res, 403, `This browser isn’t remembered here yet. ${HowToOpen}`);
        }
        if (browsers?.touch(key)) {
            res.setHeader('Set-Cookie', cookieFor(key!));
        }
        const run = (work: () => Promise<void>) =>
            void work().catch(e => {
                log(`settings: ${(e as Error).message}`);
                if (!res.headersSent) {
                    text(res, 500, 'Something went wrong; the node’s log says what.');
                }
            });

        if ('GET' === req.method || 'HEAD' === req.method) {
            if ('/' === url.pathname) {
                return run(() => home(res));
            }
            //  (it looks at folders, so not where another site's link sent
            //  the browser here)
            if ('/folders/choose' === url.pathname && pages && 'cross-site' !== req.headers['sec-fetch-site']) {
                return run(async () => {
                    try {
                        page(res, 'Choose a folder', await pages.choose(url.searchParams.get('at') ?? ''));
                    } catch (e) {
                        await failed(res, e);
                    }
                });
            }
            //  Dropbox's return from its sign-in
            if ('/accounts/dropbox' === url.pathname && 'GET' === req.method && dropbox) {
                const error = url.searchParams.get('error');
                if (error) {
                    return run(() =>
                        home(res, `<p class="warn">Dropbox wasn't connected: ${esc(error.replace(/[^\w .-]/g, '').slice(0, 80))}.</p>`)
                    );
                }
                return run(async () => {
                    try {
                        await dropbox.finish(url.searchParams.get('state') ?? '', url.searchParams.get('code') ?? '');
                        void dropbox.sync();
                        back(res);
                    } catch (e) {
                        await failed(res, e);
                    }
                });
            }
            return text(res, 404, 'Nothing here.');
        }
        if ('POST' !== req.method) {
            return text(res, 405, 'Only GET and POST.');
        }
        const site = req.headers['sec-fetch-site'];
        if (req.headers.origin !== `http://${host}` || (undefined !== site && 'same-origin' !== site)) {
            return text(res, 403, 'Only this page may change its settings.');
        }
        return run(async () => {
            const form = await readForm(req);
            if (!form) {
                return text(res, 413, 'Too much.');
            }
            try {
                const did = await pages?.post(url.pathname, form);
                if (did) {
                    log(`settings: ${did}`);
                    done = did;
                    return back(res);
                }
                if ('/hub/token' === url.pathname && deps.hub) {
                    const fresh = (form.get('token') ?? '').trim();
                    if (!TokenRe.test(fresh)) {
                        return home(res, '<p class="warn note" role="alert">That isn’t a token from the hub: it’s one line, starting with hub_.</p>');
                    }
                    log('settings: a new token for the hub');
                    const now = await deps.hub.newToken(fresh);
                    done = 'connected' === now ? 'The new token works.' : 'refused' === now ? 'The new token is saved, but the hub refused it too.' : 'The new token is saved. Your node is connecting with it.';
                    return back(res);
                }
                if ('/browsers/forget' === url.pathname && browsers) {
                    browsers.forget(key);
                    done = 'The other browsers are forgotten.';
                    return back(res);
                }
                if (!dropbox) {
                    return text(res, 404, 'Nothing here.');
                }
                switch (url.pathname) {
                    case '/accounts/dropbox/connect': {
                        const kind = form.get('kind');
                        if ('folder' !== kind && 'full' !== kind) {
                            return text(res, 400, 'Which Dropbox app?');
                        }
                        const { url: to, state } = dropbox.begin(kind, redirect);
                        return redirect ? back(res, to) : pasteCode(res, to, state);
                    }
                    case '/accounts/dropbox/code':
                        await dropbox.finish(form.get('state') ?? '', (form.get('code') ?? '').trim());
                        void dropbox.sync();
                        return back(res);
                    case '/accounts/dropbox/folders':
                        await dropbox.chooseFolders(form.getAll('folder'));
                        void dropbox.sync();
                        return back(res);
                    case '/accounts/dropbox/sync':
                        await dropbox.sync();
                        return back(res);
                    case '/accounts/dropbox/disconnect':
                        await dropbox.disconnect();
                        return back(res);
                    default:
                        return text(res, 404, 'Nothing here.');
                }
            } catch (e) {
                await failed(res, e);
            }
        });
    };

    return { handle, link: `http://localhost:${port}/?t=${token}` };
}
