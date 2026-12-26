//  The pages anyone may read: the directory, a board's own page and its address on
//  the hub, its art and objects, how it is doing, and the form to report one.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AbuseKinds, MaxContact, MaxDetails } from './abuse.ts';
import { artHtml, ArtStyle } from './art_html.ts';
import { type BoardModelGroup, type BoardPieces, creditLine } from './art_page.ts';
import type { AssetLibrary, PublicItem } from './assets.ts';
import type { ArtKind } from './board_art.ts';
import type { ModelItem } from './board_models.ts';
import { VgaFontPath } from './chat_page.ts';
import type { DirectoryEntry } from './directory.ts';
import { filesSource, readGallery } from './gallery.ts';
import { arrangeItems, keptFromGallery } from './gallery_pages.ts';
import { esc, page } from './html.ts';
import type { KeptGallery } from './library_import.ts';
import type { Listing } from './listing.ts';
import { pageOf as liveObjectPage } from './live_objects.ts';
import { MudPagePath } from './mud_keys.ts';
import { objectPageBody } from './object_page.ts';
import { AtkinsonPaths, type PageTheme } from './page_themes.ts';
import { offered, ProtocolHeader, type ProtocolName, versionText } from './protocols.ts';
import type { Bbs } from './registry.ts';
import type { WebSession } from './signin.ts';
import { HandOffPath, SignOnPath } from './signon.ts';
import { AtkinsonFonts, VgaFont } from './site_http.ts';
import { SourceChecks } from './source_check.ts';
import { clientConfig, fileFor, mudPlayPath, policy, WebTermPath } from './webterm.ts';
import type { SiteContext } from './site_context.ts';

export function makePublicPages(site: SiteContext) {
    const {
        deps, config, registry, art, boardArt, boardModels, liveObjects, log, now, profiles, signOn, chat,
        send, notFound, pageThemeOf, redirect, json, hubUrl, sendTtf, sendFont, footer,
    } = site;

    //  A BBS's splash screen: its own, when it offers one and the hub takes
    //  it (board_art.ts, F21), or else what the hub's admin chose from the
    //  hub's art (assets.splashes); and the library it is drawn from
    function splashOf(bbs: Bbs): { item: PublicItem; library: AssetLibrary } | null {
        return boardArtOf(bbs, 'splash', config.assets.splashes);
    }

    //  The art BBSes publish from their accounts, by BBS, for the gallery
    //  and the chat (board_art.ts)
    function boardPieces(): BoardPieces[] {
        if (!boardArt) {
            return [];
        }
        return registry
            .list()
            .filter(bbs => 'active' === bbs.state)
            .map(bbs => ({
                bbs: bbs.name,
                title: deps.directory?.forBbs(bbs)?.listing.name ?? bbs.name,
                items: boardArt.piecesFor(bbs),
            }))
            .filter(b => b.items.length);
    }

    //  The 3D models BBSes publish, by BBS, for the gallery
    function boardModelGroups(): BoardModelGroup[] {
        if (!boardModels) {
            return [];
        }
        //  (it shows only the models of BBSes it still takes from)
        const items = boardModels.items();
        return [...new Set(items.map(item => item.bbs))].map(name => ({
            bbs: name,
            title: bbsTitle(name),
            items: byBoardGallery(name, items.filter(item => item.bbs === name)),
        }));
    }

    //  A board's models as its own gallery lays them out, where it names
    //  one (H47, leaf 1.2): each by its path to the model it published; in
    //  its order, under its headings, with its titles and words; the rest
    //  after. A gallery that can't be read leaves them as they were
    function byBoardGallery(name: string, items: ModelItem[]): BoardModelGroup['items'] {
        const g = deps.boardManifests?.gallery(name);
        if (!g) {
            return items;
        }
        let kept: KeptGallery;
        try {
            kept = keptFromGallery(readGallery(g.top, filesSource(g.top, g.files)), name, path => g.models.get(path) ?? null);
        } catch {
            return items;
        }
        return arrangeItems<BoardModelGroup['items'][number]>(
            [kept],
            null,
            items,
            item => item.raw,
            look => ('ref' in look && look.ref.startsWith('hash:') ? look.ref.slice(5) : null),
            (item, entry, heading) => ({
                ...item,
                name: entry.title,
                ...(entry.words ? { description: { ...item.description, short: entry.words } } : {}),
                ...(heading ? { heading } : {}),
            }),
            item => ({ ...item, heading: { title: 'More' } })
        );
    }

    //  A BBS's name as its listing gives it, or as it's registered
    function bbsTitle(name: string): string {
        if ('hub' === name) {
            return `this hub (${config.domain})`;
        }
        const bbs = registry.list().find(b => b.name === name);
        return (bbs && deps.directory?.forBbs(bbs)?.listing.name) || name;
    }

    //  A live object's page: what it shows, what people may do with it, and
    //  its program and source; with what the hub said of what the viewer
    //  last asked of it, or a question to say yes to first
    function objectPageFor(
        res: ServerResponse,
        status: number,
        bbs: string,
        rkey: string,
        who: { handle: string | null; did: string } | null,
        said: { notice?: string; confirming?: { action: string; args: Record<string, string> } } = {}
    ): void {
        if (!liveObjects) {
            return send(res, 404, page('Not found', '<p>No live object here.</p>'));
        }
        const objects = liveObjects.deps.objects;
        const object = objects.objects().find(o => o.bbs === bbs && o.rkey === rkey);
        const entity = object && liveObjects.entities().find(e => e.page === liveObjectPage(object));
        const program = object && objects.programs.get(object.program);
        if (!object || !entity || !program) {
            return send(res, 404, page('Not found', '<p>No live object here.</p>'));
        }
        //  someone looking counts as someone there
        liveObjects.viewed(object);
        return send(
            res,
            status,
            page(
                object.title,
                objectPageBody({
                    object,
                    entity,
                    program,
                    sources: objects.sourcesOf(object.program),
                    check: new SourceChecks(objects.dir).get(program),
                    status: liveObjects.status(object),
                    from: bbsTitle(object.bbs),
                    hubSites: config.compute.fetch,
                    timed: liveObjects.timed(object),
                    type: objects.typeOf(object.program),
                    others: Object.fromEntries(
                        program.moreValues.flatMap(name => {
                            const t = objects.typeAt(name);
                            return t ? [[name, t]] : [];
                        })
                    ),
                    use: {
                        signedIn: !!who && !!site.live,
                        notice: said.notice ?? null,
                        confirming: said.confirming ?? null,
                    },
                }),
                who ?? undefined
            )
        );
    }

    //  Its emblem, for the map, likewise (assets.emblems)
    function emblemOf(bbs: Bbs): { item: PublicItem; library: AssetLibrary } | null {
        return boardArtOf(bbs, 'emblem', config.assets.emblems);
    }

    function boardArtOf(
        bbs: Bbs,
        kind: ArtKind,
        chosenBy: Record<string, string>
    ): { item: PublicItem; library: AssetLibrary } | null {
        const own = boardArt?.artFor(bbs, kind);
        if (own && boardArt?.library) {
            return { item: own, library: boardArt.library };
        }
        const name = chosenBy[bbs.name];
        const chosen = art && name ? art.find(name) : null;
        return chosen && art ? { item: chosen, library: art } : null;
    }

    function status(res: ServerResponse, only: string | null): void {
        const tunnels = deps.tunnels?.() ?? 'unchecked';
        const chatState = !config.space.chat.enabled || !chat ? 'off' : chat.ready ? 'ok' : 'down';
        const bbses: Record<string, string> = {};
        for (const b of registry.list().filter(b => 'active' === b.state)) {
            bbses[b.name] = b.connected ? 'connected' : 'disconnected';
        }
        const ok = 'down' !== tunnels && 'error' !== tunnels && 'down' !== chatState;
        const body = { ok, at: new Date(now()).toISOString(), tunnels, chat: chatState, bbses };
        if (null !== only) {
            if (!(only in bbses)) {
                return json(res, 404, { error: `No active system is registered as "${only}".` });
            }
            return json(res, ok && 'connected' === bbses[only] ? 200 : 503, { ...body, bbs: only });
        }
        return json(res, ok ? 200 : 503, body);
    }

    //  The version of |name| a board's call speaks (protocols.ts),
    //  remembered for the board: the highest it offers, "0.0" for a call
    //  that names none. Step 1 of build_versioned_interfaces.md: nothing
    //  is refused for it yet
    function spoke(req: IncomingMessage, bbs: Bbs, name: ProtocolName): void {
        const versions = offered(req.headers[ProtocolHeader.toLowerCase()], name);
        registry.spoke(bbs.name, name, versions.length ? versionText(versions[0]!) : '0.0');
    }

    //  A BBS's own address (name.domain): its page, and the web terminal
    function bbsSite(req: IncomingMessage, res: ServerResponse, label: string, path: string): void {
        if (HandOffPath === path && ('GET' === req.method || 'POST' === req.method)) {
            const bbs = registry.get(label);
            if (!bbs || 'active' !== bbs.state) {
                return send(res, 404, notFound(req));
            }
            return void site.signOnHandOff(req, res, bbs).catch(e => {
                log(`sign-on hand-off failed: ${(e as Error).message}`);
                if (!res.headersSent) {
                    send(res, 500, page('Something went wrong', '<p>Something went wrong.</p>'));
                }
            });
        }
        if ('GET' !== req.method && 'HEAD' !== req.method) {
            return send(res, 405, page('Not allowed', '<p>Not allowed.</p>'));
        }
        const bbs = registry.get(label);
        //  a MUD of its own (build_headed_leaves.md): no pages of its own,
        //  only the ways in, at the hub
        const mud = bbs ? null : registry.system(label);
        const entrance = mud && 'mud' === mud.kind && 'active' === mud.state && '/' === path ? registry.entrance(mud.name) : null;
        if (mud && entrance) {
            const hub = config.site.publicUrl;
            return send(
                res,
                200,
                page(
                    `${entrance.title} (${mud.name})`,
                    `<p><strong>${esc(entrance.title)}</strong> is a MUD on ${esc(config.domain)}.${
                        entrance.description ? ` ${esc(entrance.description)}` : ''
                    }</p>
<ul>
${deps.webterm ? `<li><a href="${esc(`${hub}${mudPlayPath(mud.name)}?connect=1`)}">Play in your browser</a></li>` : ''}
<li><a href="${esc(`${hub}${MudPagePath}?bbs=${encodeURIComponent(mud.name)}&portal=${encodeURIComponent(entrance.portal)}`)}">Play from a MUD client</a> (Mudlet, TinTin++ and others)</li>
</ul>
<p class="hint">Both ask you to sign in at the hub. Its entrance is on the hub's map, behind the door named ${esc(mud.name)}.</p>`
                )
            );
        }
        if (!bbs) {
            return send(res, 404, page('Not found', `<p>No system is registered as ${esc(label)}.</p>`));
        }
        if ('suspended' === bbs.state) {
            return send(
                res,
                410,
                page(`${bbs.name}.${config.domain}`, "<p>This system isn't available on this hub.</p>")
            );
        }
        if ('/' === path) {
            return send(res, 200, boardPage(bbs, pageThemeOf(req)));
        }
        //  the font views and art use, here as on the hub's site, so the
        //  BBS's page can use it as its own
        if (VgaFontPath === path && VgaFont) {
            return sendFont(req, res);
        }
        //  Atkinson Hyperlegible, a theme's font (design pass step 5)
        if ((AtkinsonPaths.regular === path || AtkinsonPaths.bold === path) && AtkinsonFonts) {
            return sendTtf(req, res, AtkinsonPaths.regular === path ? AtkinsonFonts.regular : AtkinsonFonts.bold);
        }
        const webterm = deps.webterm;
        if (webterm && `${WebTermPath}config.json` === path) {
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-cache',
                'X-Content-Type-Options': 'nosniff',
            });
            return void res.end(clientConfig(config, bbs.name));
        }
        if (webterm && WebTermPath.slice(0, -1) === path) {
            return redirect(res, WebTermPath);
        }
        const found = webterm ? fileFor(webterm, path) : null;
        if (!webterm || !found) {
            return send(res, 404, notFound(req));
        }
        const headers: Record<string, string> = {
            'Content-Type': found.file.type,
            //  revalidate each time: enig-term's files must match each other
            'Cache-Control': 'no-cache',
            ETag: found.file.etag,
            'X-Content-Type-Options': 'nosniff',
        };
        if (found.file.type.startsWith('text/html')) {
            headers['Content-Security-Policy'] = policy(webterm, config, bbs.name);
            headers['Referrer-Policy'] = 'same-origin';
        }
        if (req.headers['if-none-match'] === found.file.etag) {
            res.writeHead(304, headers);
            return void res.end();
        }
        res.writeHead(200, headers);
        res.end('HEAD' === req.method ? undefined : found.file.body);
    }

    function lastSeen(bbs: Bbs): string {
        if (bbs.connected) {
            return '<p><strong>Online</strong> now.</p>';
        }
        const when = bbs.lastDisconnectedAt ?? bbs.lastConnectedAt;
        return when
            ? `<p><strong>Offline.</strong> Last seen <time datetime="${esc(when)}">${esc(
                  when.replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
              )}</time>. Many systems are only up part of the time.</p>`
            : "<p><strong>Offline.</strong> It hasn't connected to the hub yet.</p>";
    }

    function boardPage(bbs: Bbs, view: PageTheme): string {
        const connect = deps.webterm
            ? `<p><a href="${
                  signOn.offers(bbs.name) ? esc(`${config.site.publicUrl}${SignOnPath}${bbs.name}`) : `${WebTermPath}?connect=1`
              }">Connect in your browser</a></p>`
            : '';
        const entry = deps.directory?.forBbs(bbs) ?? null;
        const title = entry ? entry.listing.name : `${bbs.name}.${config.domain}`;
        const splash = splashOf(bbs);
        return page(
            title,
            `${entry ? `<p class="dim">${esc(bbs.name)}.${esc(config.domain)}</p>` : ''}
${
    splash
        ? `<style>${ArtStyle}</style>
${artHtml(splash.library, splash.item, view.art, 'full', config.site.publicUrl)}
<p class="dim">${esc(splash.item.name)}, by ${esc(creditLine(splash.item))}.</p>`
        : ''
}
${lastSeen(bbs)}
${connect}
${entry ? listingDetails(entry, false) : ''}
<p class="dim">A system on the <a href="${esc(hubUrl(config.domain))}/">${esc(config.domain)}</a> hub.
<a href="${esc(hubUrl(config.domain))}/report?bbs=${encodeURIComponent(bbs.name)}">Report a problem with it</a>.</p>`
        );
    }

    //  What a listing says, for the directory and the BBS's page
    function listingDetails(entry: DirectoryEntry, brief: boolean): string {
        const l = entry.listing;
        const parts: string[] = [];
        if (l.description) {
            parts.push(`<p>${esc(l.description)}</p>`);
        }
        if (entry.status && 'up' !== entry.status.state) {
            parts.push(
                `<p><strong>${esc(entry.status.state)}</strong>${entry.status.message ? `: ${esc(entry.status.message)}` : ''}${
                    entry.status.until
                        ? ` (until ${esc(entry.status.until.replace('T', ' ').replace(/:\d\d\.\d+Z$/, ' UTC'))})`
                        : ''
                }</p>`
            );
        }
        if (l.tags.length) {
            parts.push(`<p class="tags">${l.tags.map(t => `<span>${esc(t)}</span>`).join(' ')}</p>`);
        }
        const hours = hoursText(l);
        if (hours) {
            parts.push(`<p class="dim">${esc(hours)}</p>`);
        }
        if (!brief) {
            if (l.admission.howToJoin) {
                parts.push(`<h2>How to join</h2><p>${esc(l.admission.howToJoin)}</p>`);
            }
            if (l.rules) {
                parts.push(`<h2>Rules</h2><p class="pre">${esc(l.rules)}</p>`);
            }
            const others = l.endpoints.filter(e => 'web' !== e.protocol);
            if (others.length) {
                parts.push(
                    `<h2>Other ways to connect</h2><ul>${others
                        .map(e => `<li>${esc(e.protocol)}: <code>${esc(e.uri)}</code></li>`)
                        .join('')}</ul>`
                );
            }
        }
        return parts.join('\n');
    }

    function hoursText(l: Listing): string {
        if (!l.hours) {
            return '';
        }
        const weekly = l.hours.weekly.map(w => `${w.days.join(', ')} ${w.from} to ${w.to}`).join('; ');
        const zone = l.hours.timezone ? ` (${l.hours.timezone})` : '';
        return [weekly ? `Usually up ${weekly}${zone}` : '', l.hours.note].filter(Boolean).join('. ');
    }

    //  The abuse report form, for anyone
    function reportPage(
        who: WebSession | null,
        form: { bbs?: string; kind?: string; details?: string; contact?: string; asset?: string } = {},
        error?: string
    ): string {
        //  a piece of art, from the gallery's report link
        const asset = /^[0-9a-f]{64}$/.test(form.asset ?? '') ? form.asset! : '';
        const piece = asset ? (art?.items ?? []).concat(boardPieces().flatMap(b => b.items)).find(i => i.id === asset) : null;
        const boards = registry
            .list()
            .filter(b => 'active' === b.state)
            .map(
                b =>
                    `<option value="${esc(b.name)}"${b.name === form.bbs ? ' selected' : ''}>${esc(b.name)}.${esc(
                        config.domain
                    )}</option>`
            )
            .join('');
        const kinds = Object.entries(AbuseKinds)
            .map(
                ([k, label]) =>
                    `<option value="${k}"${k === form.kind ? ' selected' : ''}>${esc(label)}</option>`
            )
            .join('');
        const email = config.contact.abuse;
        return page(
            'Report a problem',
            `${error ? `<p class="warn">${esc(error)}</p>` : ''}
<p>Tell this hub's admin about a system on it, or about the hub itself: illegal content, harassment, spam or
scams, someone's private information, a copyright claim, art that shouldn't be here or was copied without
permission, someone selling what isn't theirs, or a security problem.${
                email ? ` You can also write to <a href="mailto:${esc(email)}">${esc(email)}</a>.` : ''
            }</p>
<form method="post" action="/report">${
                asset
                    ? `<p>About the art <strong>${esc(piece?.name ?? asset.slice(0, 12))}</strong> (<code>${esc(
                          asset.slice(0, 12)
                      )}</code>)</p><input type="hidden" name="asset" value="${esc(asset)}">`
                    : ''
            }
<p><label for="r-bbs">About</label><br><select id="r-bbs" name="bbs">
<option value="">This hub itself</option>${boards}</select></p>
<p><label for="r-kind">What kind of problem</label><br><select id="r-kind" name="kind" required>
<option value="">Choose one</option>${kinds}</select></p>
<p><label for="r-details">What's wrong, and where (what to look for)</label><br>
<textarea id="r-details" name="details" rows="8" cols="60" maxlength="${MaxDetails}" required>${esc(
                form.details ?? ''
            )}</textarea></p>
<p><label for="r-contact">How to reach you, if you'd like an answer (optional)</label><br>
<input id="r-contact" name="contact" maxlength="${MaxContact}" size="40" value="${esc(form.contact ?? '')}"></p>
<p><button>Send to the admin</button></p>
</form>
<p class="dim">Only this hub's admin reads it.${
                who ? ' You are signed in, so it says it came from your account.' : ''
            } What it says and how to reach you are kept until the report is dealt with, then deleted.</p>`,
            who ?? undefined
        );
    }

    function directoryPage(who: WebSession | null, view: PageTheme): string {
        const directory = deps.directory;
        const ratings = config.directory.ratings;
        const ours = registry
            .list()
            .filter(b => 'active' === b.state)
            .map(bbs => ({ bbs, entry: directory?.forBbs(bbs) ?? null }))
            .filter(({ bbs, entry }) => {
                //  a BBS whose listing has a rating this hub doesn't show stays out
                const raw = bbs.bbsDid ? directory?.entry(bbs.bbsDid) : null;
                return !(raw?.bbs && !ratings.includes(raw.listing.rating)) && (entry || !raw?.bbs);
            })
            .sort(
                (a, b) =>
                    Number(b.bbs.connected) - Number(a.bbs.connected) || a.bbs.name.localeCompare(b.bbs.name)
            );
        const card = ({ bbs, entry }: { bbs: Bbs; entry: DirectoryEntry | null }) => {
            const splash = splashOf(bbs);
            const address = `${hubUrl(`${bbs.name}.${config.domain}`)}/`;
            return `<article>
<h3><a href="${esc(address)}">${esc(entry?.listing.name ?? bbs.name)}</a> <span class="dim">${
                bbs.connected ? 'online' : 'offline'
            }</span></h3>
${
    splash
        ? `<a class="splash" href="${esc(address)}" tabindex="-1">${artHtml(splash.library, splash.item, view.art, 'card')}</a>`
        : ''
}
${entry ? listingDetails(entry, true) : ''}
</article>`;
        };
        const anySplash = ours.some(({ bbs }) => splashOf(bbs));
        const others =
            directory && 'network' === config.directory.scope
                ? directory
                      .entries()
                      .filter(e => !e.bbs)
                      .sort((a, b) => a.listing.name.localeCompare(b.listing.name))
                : [];
        const otherCard = (e: DirectoryEntry) => {
            const web = e.listing.endpoints.find(x => 'web' === x.protocol);
            return `<article>
<h3>${web ? `<a href="${esc(web.uri)}" rel="nofollow noopener">${esc(e.listing.name)}</a>` : esc(e.listing.name)}</h3>
${listingDetails(e, true)}
${e.listing.endpoints
    .filter(x => 'web' !== x.protocol)
    .map(x => `<p class="dim">${esc(x.protocol)}: <code>${esc(x.uri)}</code></p>`)
    .join('')}
</article>`;
        };
        const join = who
            ? ''
            : profiles
              ? '<p><a href="/signin">Sign in</a> to take part in the common space, or to register your system.</p>'
              : '<p>Run a system of your own? <a href="/signin">Register it on this hub</a>.</p>';
        return page(
            `${config.domain}`,
            `${anySplash ? `<style>${ArtStyle}\na.splash { text-decoration: none; }</style>\n` : ''}${join}
<h2>Systems on this hub</h2>
${ours.length ? ours.map(card).join('\n') : '<p class="dim">None yet.</p>'}
${
    others.length
        ? `<h2>Elsewhere on the network</h2>
<p class="hint">Listed by their own accounts, and not checked by this hub.</p>
${others.map(otherCard).join('\n')}`
        : ''
}
${footer()}`,
            who ?? undefined
        );
    }
    return {
        boardPieces, boardModelGroups, bbsTitle, objectPageFor, emblemOf, status, spoke, bbsSite, reportPage,
        directoryPage,
    };
}
