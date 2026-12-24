//  How the hub answers a request: a page, a redirect, JSON, a script or a font,
//  in the reader's language, theme and view, with the headers each page needs.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AdminPath } from './admin_page.ts';
import { HubError } from './errors.ts';
import { served } from './feed.ts';
import { esc, page } from './html.ts';
import { DrawingModels, DrawingWorkers } from './model_files.ts';
import type { Act } from './moderate_command.ts';
import { type PageTheme, pageThemeCss, PageThemes, ThemeCookie } from './page_themes.ts';
import { XrpcErrors } from './protocols.ts';
import { labelForHost } from './rules.ts';
import type { WebSession } from './signin.ts';
import { Cookie, cookies, HostPrefix, VgaFont } from './site_http.ts';
import { type Args, Source, type UnitSystem, unitSystemOf } from './strings.ts';
import { themesPage } from './theme_page.ts';
import { asPageTheme, pageThemeIdOf } from './themes.ts';
import { ViewPath } from './view_packages.ts';
import { fileFor } from './webterm.ts';
import type { SiteContext } from './site_context.ts';

export function makeReplies(site: SiteContext) {
    const { deps, config, registry, signin, strings, secure, profiles, themes, presence } = site;

    function send(
        res: ServerResponse,
        status: number,
        html: string,
        headers: Record<string, string> = {}
    ): void {
        res.writeHead(status, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            //  a BBS's page at its own address posts its view menu to the
            //  hub's site, which must see where it came from; under
            //  "same-origin", browsers send that form "Origin: null"
            'Referrer-Policy': labelForHost(res.req?.headers.host, config.domain)
                ? 'strict-origin-when-cross-origin'
                : 'same-origin',
            //  forms post here, and sign-in then redirects to the account host
            'Content-Security-Policy':
                `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' ${config.site.publicUrl}; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
            ...headers,
        });
        res.end(withView(res, html));
    }

    //  The viewer's page theme (page_themes.ts), on every page the hub makes, its
    //  sign-in, token and report pages included, and on BBSes' own pages
    //  at their addresses, where the menu sends the choice to the hub's
    //  site and comes back. A view is only colours, fonts and how art is
    //  drawn (page_themes.ts), so it can't hide or fake anything on a page
    function withView(res: ServerResponse, html: string): string {
        if (!html.includes('<!--hub:nav-->')) {
            return html;
        }
        const req = res.req;
        const path = new URL(req?.url ?? '/', 'http://hub').pathname;
        const view = pageThemeOf(req);
        const label = labelForHost(req?.headers.host, config.domain);
        const lang = langOf(req);
        return html
            .replace('<html lang="en">', `<html lang="${esc(lang)}" data-view="${view.id}" data-art="${view.art}">`)
            //  strings the shared page frame marks (html.ts), its English inside
            .replace(/<!--hub:t:([a-zA-Z0-9.]+)-->[^<]*<!--\/hub:t-->/g, (_, key: string) => esc(strings.t(lang, key)))
            .replace('</head>', `<style>${pageThemeCss(view)}</style>\n</head>`)
            .replace('<!--hub:nav-->', hubNav(req, label ? null : path, label ? config.site.publicUrl : ''));
    }

    //  The hub's pages, in every page's header, the same everywhere: those
    //  that apply to the viewer (Your BBSes and Your node only when they
    //  have one, or have asked for one). |here| marks the page they're on;
    //  |base| is the hub's address, for pages at a BBS's own address
    function hubNav(req: IncomingMessage | undefined, here: string | null, base: string): string {
        const who = req ? signin.session(cookies(req)[Cookie]) : null;
        const hasBbs =
            !!who &&
            (registry.systems(who.did).length > 0 ||
                registry.applicationsFor(who.did).length > 0 ||
                registry.applicationsFor(who.did, 'mud').length > 0);
        const hasNode =
            !!who &&
            config.nodes.enabled &&
            (registry.leavesOf(who.did).some(l => 'node' === l.kind && l.sysopDid === who.did) ||
                registry.applicationsFor(who.did, 'node').length > 0);
        const items: [string, string][] = (
            [
                ...(profiles && config.space.enabled ? [['nav.cyberspace', '/space']] : []),
                ['nav.directory', '/'],
                ...(config.registration.open || config.nodes.enabled ? [['nav.register', '/register']] : []),
                ...(hasBbs ? [['nav.systems', '/bbs']] : []),
                ...(hasNode ? [['nav.node', '/node']] : []),
                ...(who && profiles ? [['nav.profile', '/me']] : []),
                ...(who && config.admins.page && site.isAdmin(who.did) ? [['nav.admin', AdminPath]] : []),
                ...(who ? [] : [['nav.signIn', '/signin']]),
            ] as [string, string][]
        ).map(([key, href]) => [t(req, key), href]);
        const current = (href: string) =>
            null !== here && (here === href || ('/' !== href && here.startsWith(`${href}/`)));
        return `<nav class="hub-nav" aria-label="${esc(t(req, 'nav.label'))}">${items
            .map(([text, href]) => `<a href="${esc(base + href)}"${current(href) ? ' aria-current="page"' : ''}>${esc(text)}</a>`)
            .join(' · ')}</nav>`;
    }

    //  The reader's language (build_languages.md decision 4): ?lang= for
    //  one page, else the browser's own (Accept-Language), else English
    function langOf(req: IncomingMessage | undefined): string {
        if (!req) {
            return Source;
        }
        const asked = new URL(req.url ?? '/', 'http://hub').searchParams.get('lang');
        const accept = req.headers['accept-language'];
        return strings.choose([asked], Array.isArray(accept) ? accept.join(',') : accept);
    }

    //  The reader's units (decision 7): from the browser's first language,
    //  region and all, not the hub's file for it, so someone in Britain
    //  reading the hub's English sees metres
    function unitsOf(req: IncomingMessage | undefined): UnitSystem {
        const accept = req?.headers['accept-language'];
        const first = (Array.isArray(accept) ? accept[0] : accept)?.split(',')[0]?.split(';')[0]?.trim();
        return unitSystemOf(first || langOf(req));
    }

    //  A string for |req|'s reader (strings.ts), as plain text
    function t(req: IncomingMessage | undefined, key: string, args?: Args): string {
        return strings.t(langOf(req), key, args, unitsOf(req));
    }

    //  The page for something that isn't there, in the reader's language
    function notFound(req: IncomingMessage, signedIn?: { handle: string | null; did: string }): string {
        return page(t(req, 'page.notFound'), `<p>${esc(t(req, 'page.nothingHere'))}</p>`, signedIn);
    }

    //  The theme a page is drawn with (design pass step 5): the one the
    //  viewer chose (kept with them when signed in, else in their browser),
    //  if they may still use it; else, on a board's own pages, the one the
    //  board offers; else the hub's
    function pageThemeOf(req: IncomingMessage | undefined): PageTheme {
        if (!req) {
            return PageThemes[0]!;
        }
        const jar = cookies(req);
        const viewer = signin.session(jar[Cookie])?.did ?? null;
        const board = labelForHost(req.headers.host, config.domain);
        const chosen = themes.pageThemeFor((viewer ? themes.choice(viewer) : null) ?? jar[ThemeCookie], viewer, board);
        if (chosen) {
            return chosen;
        }
        const offered = board ? themes.boardTheme(board) : null;
        return (null === offered ? null : themes.pageThemeFor(pageThemeIdOf(offered), viewer, board)) ?? PageThemes[0]!;
    }

    //  The theme page's list for |who|, with how the last change went
    function themesListFor(req: IncomingMessage, who: WebSession, notice?: { ok: boolean; text: string }): string {
        const mine = themes.mine(who.did);
        const shared = themes.shared().filter(t => t.owner !== who.did);
        return themesPage({
            mine,
            shared,
            current: pageThemeOf(req),
            starts: [...PageThemes, ...mine.map(asPageTheme), ...shared.map(asPageTheme)],
            notice,
        });
    }

    //  The themes a viewer may pick from, beyond the hub's: their own, and
    //  the one they have on now
    function pickable(did: string | null, current: PageTheme): PageTheme[] {
        const own = did ? themes.mine(did).map(asPageTheme) : [];
        return own.some(v => v.id === current.id) || PageThemes.some(v => v.id === current.id) ? own : [...own, current];
    }

    //  The view cookie: for the hub's whole domain when its site is at that
    //  domain, so BBSes' own pages (name.domain) follow it too. It holds a
    //  view's id and nothing else; BBSes see it, as they would any cookie
    //  for the domain, and it tells them only how someone likes the hub
    //  drawn
    function viewCookie(id: string): string {
        const host = new URL(config.site.publicUrl).hostname;
        const domain = host === config.domain ? `; Domain=${config.domain}` : '';
        return `${ThemeCookie}=${id}; Path=/${domain}; SameSite=Lax; Max-Age=${365 * 24 * 60 * 60}${
            secure ? '; Secure' : ''
        }`;
    }

    //  Where the view menu may send someone back to: a page of this hub's
    //  site, or a BBS's own page at its address on this hub
    function viewBack(back: string): string {
        if (/^\/(?![/\\])/.test(back)) {
            return back;
        }
        try {
            const label = labelForHost(new URL(back).host, config.domain);
            if (label && `${hubUrl(`${label}.${config.domain}`)}/` === back) {
                return back;
            }
        } catch {
            //  not a URL
        }
        return '/';
    }

    //  Whether a form came from a BBS's own page on this hub (name.domain).
    //  Only the view menu may be posted from there
    function fromBoardPage(origin: string | undefined): boolean {
        if (!origin) {
            return false;
        }
        try {
            const label = labelForHost(new URL(origin).host, config.domain);
            return !!label && hubUrl(`${label}.${config.domain}`) === origin;
        } catch {
            return false;
        }
    }

    function redirect(res: ServerResponse, location: string, headers: Record<string, string | string[]> = {}): void {
        res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', ...headers });
        res.end();
    }

    function sessionCookie(token: string, maxAge: number): string {
        return keptCookie(Cookie, token, maxAge);
    }
    function keptCookie(name: string, value: string, maxAge: number): string {
        return `${secure ? HostPrefix : ''}${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
    }

    //  The Controls page, however it is sent (a visit, a save, a reset), runs
    //  its own script, which reads and fills in the tables: the plain
    //  pages' policy allows no script, so the page stayed empty, "No
    //  controller seen yet" whatever was pressed
    function controlsHeaders(): Record<string, string> {
        return {
            'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self' ${config.site.publicUrl}; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
        };
    }

    //  The listening page: its script, the voice server, and the worker
    //  that writes down what's said (voice/words_worker.js)
    //  /me with voice: its mic test's script, and the worker that writes
    //  the test down (served with its own policy)
    function meHeaders(): Record<string, string> {
        return {
            'Content-Security-Policy': `default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self' ${config.site.publicUrl}; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
        };
    }

    function listenHeaders(): Record<string, string> {
        const voice = deps.voice ? ` ${deps.voice.url} ${deps.voice.url.replace(/^ws/, 'http')}` : '';
        return {
            'Content-Security-Policy': `default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'${voice}; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
        };
    }

    //  The map's page may open the live stream, and nothing else
    function spaceHeaders(who: WebSession): Record<string, string> {
        if (!site.live || !presence?.mayJoin(who.did)) {
            return {};
        }
        const socket = config.site.publicUrl.replace(/^http/, 'ws');
        //  the stream sites the admin allows (resource_node.md §1.2): a
        //  station plays from its source straight into the listener's browser
        const streams = config.space.streamHosts.map(h => ` https://${h}`).join('');
        //  the voice server, where voice is on (voice.ts): its socket, and
        //  its https address, which its client asks first
        const voice = deps.voice ? ` ${deps.voice.url} ${deps.voice.url.replace(/^ws/, 'http')}` : '';
        return {
            'Content-Security-Policy': `default-src 'none'; script-src 'self' ${DrawingModels}; ${DrawingWorkers}${deps.voice ? " 'self'" : ''}; connect-src 'self' ${socket}${voice}; style-src 'unsafe-inline'; img-src 'self' blob:; media-src 'self'${streams}; font-src 'self'; form-action 'self' https:; frame-src ${config.site.publicUrl.replace(/\/$/, '')}${ViewPath}; frame-ancestors 'none'; base-uri 'none'`,
        };
    }

    function json(res: ServerResponse, status: number, body: unknown): void {
        if (site.xrpcReplies.has(res) && status >= 400) {
            const b = (body ?? {}) as { error?: unknown; message?: unknown };
            if ('string' === typeof b.error && undefined === b.message) {
                body = { ...b, error: XrpcErrors[status] ?? 'InvalidRequest', message: b.error };
            }
        }
        res.writeHead(status, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify(body));
    }

    //  What a moderation act came to, sent as JSON by whichever way it was
    //  asked for (a card's button, a typed command, a door)
    function reply(res: ServerResponse, act: Act): void {
        json(res, act.status, act.body);
    }

    //  A page's own script, with a tag of what it holds: a browser that has
    //  it asks, and is told it's the same
    function sendScript(req: IncomingMessage, res: ServerResponse, script: string | Buffer): void {
        let f = scripts.get(script);
        if (!f) {
            f = served('string' === typeof script ? Buffer.from(script) : script);
            scripts.set(script, f);
        }
        const headers = { 'Cache-Control': 'no-cache', ETag: f.etag, 'X-Content-Type-Options': 'nosniff' };
        if (req.headers['if-none-match'] === f.etag) {
            res.writeHead(304, headers);
            return void res.end();
        }
        res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' });
        res.end('HEAD' === req.method ? undefined : f.body);
    }
    const scripts = new Map<string | Buffer, ReturnType<typeof served>>();

    function port(value: string | null, fallback: number): number {
        const n = Number(value || fallback);
        if (!Number.isInteger(n) || n < 1 || n > 65535) {
            throw new HubError('bad-port', 'Ports are whole numbers from 1 to 65535.');
        }
        return n;
    }

    //  The public address of a name under the hub, through the edge
    function hubUrl(host: string): string {
        return `https://${host}${443 === config.edge.httpsPort ? '' : `:${config.edge.httpsPort}`}`;
    }

    //  One of enig-term's files, at |path| under WebTermPath, with |csp| on
    //  its page
    function sendTermFile(req: IncomingMessage, res: ServerResponse, path: string, csp: string): void {
        const found = deps.webterm ? fileFor(deps.webterm, path) : null;
        if (!found) {
            return send(res, 404, notFound(req));
        }
        const headers: Record<string, string> = {
            'Content-Type': found.file.type,
            'Cache-Control': 'no-cache',
            ETag: found.file.etag,
            'X-Content-Type-Options': 'nosniff',
        };
        if (found.file.type.startsWith('text/html')) {
            headers['Content-Security-Policy'] = csp;
            headers['Referrer-Policy'] = 'same-origin';
        }
        if (req.headers['if-none-match'] === found.file.etag) {
            res.writeHead(304, headers);
            return void res.end();
        }
        res.writeHead(200, headers);
        res.end('HEAD' === req.method ? undefined : found.file.body);
    }

    function sendTtf(req: IncomingMessage, res: ServerResponse, body: Buffer): void {
        res.writeHead(200, {
            'Content-Type': 'font/ttf',
            'Content-Length': String(body.length),
            'Cache-Control': 'public, max-age=86400',
            'X-Content-Type-Options': 'nosniff',
        });
        res.end('HEAD' === req.method ? undefined : body);
    }

    function sendFont(req: IncomingMessage, res: ServerResponse): void {
        res.writeHead(200, {
            'Content-Type': 'font/woff',
            'Content-Length': String(VgaFont!.length),
            'Cache-Control': 'public, max-age=86400',
            'X-Content-Type-Options': 'nosniff',
        });
        res.end('HEAD' === req.method ? undefined : VgaFont);
    }

    //  The directory: this hub's BBSes first, then others on the network
    //  Who runs the hub, its terms, and where to report a problem
    function footer(): string {
        const p = config.policy;
        const links = [
            p.termsFile ? '<a href="/terms">Terms of service</a>' : '',
            p.privacyFile ? '<a href="/privacy">Privacy</a>' : '',
            '<a href="/report">Report a problem</a>',
        ].filter(Boolean);
        return `<p class="dim">${p.operator ? `This hub is run by ${esc(p.operator)}. ` : ''}${links.join(' · ')}</p>`;
    }
    return {
        send, notFound, pageThemeOf, themesListFor, pickable, viewCookie, viewBack, fromBoardPage, redirect,
        sessionCookie, keptCookie, controlsHeaders, meHeaders, listenHeaders, spaceHeaders, json, reply,
        sendScript, port, hubUrl, sendTermFile, sendTtf, sendFont, footer,
    };
}
