//  Which page an address is: signing in, the shared world's pages with their
//  scripts and what those ask for, and one's own.
import { readFileSync } from 'node:fs';
import { AdminViews, staleBody } from './admin_page.ts';
import { ChatScript, ChatScriptPath } from './chat_page.ts';
import { controlsBody, ControlsPath, ControlsScript, ControlsScriptPath } from './controls_page.ts';
import { DeckPath } from './deck_page.ts';
import { filesSource, readGallery } from './gallery.ts';
import { arrangeByGalleries, keptFromGallery } from './gallery_pages.ts';
import { esc, page } from './html.ts';
import { HubAccountMetadataPath, HubAccountWebCallbackPath } from './hub_account.ts';
import type { KeptGallery } from './library_import.ts';
import { NodeFilesScript, NodeFilesScriptPath } from './node_page.ts';
import { NodeUploadScript, NodeUploadScriptPath } from './node_upload.ts';
import { listenBody, ListenPath, ListenScript, ListenScriptPath, NearPath } from './listen_page.ts';
import { LookPath } from './look_page.ts';
import { PreviewFilePath, PreviewPath } from './look_preview.ts';
import { MapScript, MapScriptPath, PageVersion, PageVersionPath } from './map_page.ts';
import { modelPagePolicy } from './model_files.ts';
import { folderHeadings, modelChoices, ModelsChooser, ModelsPath } from './models_page.ts';
import { WhoScript, WhoScriptPath } from './moderation_page.ts';
import { MudPagePath } from './mud_keys.ts';
import { PageThemes } from './page_themes.ts';
import {
    everyoneBody, EveryonePath, PlacesPath, PlacesScript, PlacesScriptPath, placesBody as yourPlacesBody,
} from './places_page.ts';
import { CallbackPath, ClientMetadataPath, SessionDays } from './signin.ts';
import { JwksPath } from './oauth_client.ts';
import { PortalRe } from './signon.ts';
import { stockPrivacy, stockTerms } from './stock_policy.ts';
import { BeganCookie, cookies, LibraryPath, ThemeScript } from './site_http.ts';
import { type Answered, NotMine, type Visit } from './site_visit.ts';
import { MapPagePath, SpaceScript, SpaceScriptPath } from './space_page.ts';
import { themeEditor, ThemePath, ThemeScriptPath } from './theme_page.ts';
import { MaxThemeName, valuesOf } from './themes.ts';
import { mudClientConfig, mudPlayPath, MudPlayPath, mudPolicy, WebTermPath } from './webterm.ts';
import type { SiteContext } from './site_context.ts';

export function makePageRoutes(site: SiteContext) {
    const {
        deps, config, registry, signin, log, profiles, themes, placeSound, soundBans, yourData, yourDataLimit,
        presence, chat, world, adminGate, AdminDone, adminPage, home, send, notFound, pageThemeOf,
        themesListFor, redirect, sessionCookie, landing, roomRequestsPage, dashboard, registerPage, lookOffers,
        lookPage, deckPage, profilePage, spacePage, controlsHeaders, meHeaders, listenHeaders, spaceHeaders,
        mayPreview, previewPage, libraryPage, json, mudPage, nodePage, sendScript, roomReportsPage,
        panelFor, roomsOwned, chatPeople, chatPage, maySetSound, soundView, elsewhereOf, soundBanState,
        placesData, everyoneData, voiceNear, sendTermFile,
    } = site;

    //  terms, signing in, and one's boards
    async function signInRoutes({ req, res, url, path, token, who }: Visit): Promise<Answered> {
        if ('/terms' === path || '/privacy' === path) {
            const file = '/terms' === path ? config.policy.termsFile : config.policy.privacyFile;
            const title = '/terms' === path ? 'Terms of service' : 'Privacy notice';
            if (!file) {
                return send(res, 200, page(title, '/terms' === path ? stockTerms(config) : stockPrivacy(config), who ?? undefined));
            }
            try {
                //  read each time, so the admin can change it without a restart
                return send(res, 200, page(title, readFileSync(file, 'utf8'), who ?? undefined));
            } catch (e) {
                log(`site: can't read ${title.toLowerCase()} (${file}): ${(e as Error).message}`);
                return send(res, 503, page(title, '<p>Not available right now.</p>', who ?? undefined));
            }
        }

        //  fetched by account hosts, to learn who is asking them to sign
        //  someone in (an https:// address only)
        if (ClientMetadataPath === path || JwksPath === path) {
            let docs: { metadata: unknown; jwks: unknown } | null = null;
            try {
                docs = (await signin.publicDocuments?.()) ?? null;
            } catch (e) {
                log(`public client: ${(e as Error).message}`);
                return json(res, 503, { error: 'Signing in is not available right now.' });
            }
            if (!docs) {
                return json(res, 404, { error: 'This hub signs in as a loopback client.' });
            }
            return json(res, 200, ClientMetadataPath === path ? docs.metadata : docs.jwks);
        }

        //  the hub's own account (H6), a public client of its own
        if (HubAccountMetadataPath === path) {
            let metadata: unknown = null;
            try {
                metadata = (await deps.hubAccount?.publicMetadata()) ?? null;
            } catch (e) {
                log(`hub account client: ${(e as Error).message}`);
                return json(res, 503, { error: 'Not available right now.' });
            }
            return metadata ? json(res, 200, metadata) : json(res, 404, { error: 'Not found' });
        }

        //  the admin approved connecting it ("hub-account connect"). Only a
        //  request the command started (its state, kept in the database) can
        //  finish here.
        if (HubAccountWebCallbackPath === path && deps.hubAccount) {
            try {
                const info = await deps.hubAccount.finish(url.searchParams);
                log(`site: the hub's account is now ${info.did}`);
                return send(
                    res,
                    200,
                    page(
                        'Hub account connected',
                        `<p>The hub's own account is now <strong>${esc(info.handle ? '@' + info.handle : info.did)}</strong> (<code>${esc(info.did)}</code>). You can close this page.</p>`
                    )
                );
            } catch (e) {
                log(`hub account callback failed: ${(e as Error).message}`);
                return send(
                    res,
                    400,
                    page(
                        'Hub account not connected',
                        "<p>Connecting the hub's account didn't complete. Run <code>hub-account connect</code> again for a new link.</p>"
                    )
                );
            }
        }

        if ('/signin' === path) {
            return who ? redirect(res, home) : send(res, 200, landing());
        }

        if (CallbackPath === path) {
            try {
                const identity = await signin.finish(url.searchParams, cookies(req)[BeganCookie]);
                const session = signin.createSession(identity);
                profiles?.signedIn(identity);
                log(`site: signed in ${identity.did}`);
                return redirect(res, home, {
                    'Set-Cookie': sessionCookie(session, SessionDays * 24 * 60 * 60),
                });
            } catch (e) {
                log(`signin callback failed: ${(e as Error).message}`);
                return send(res, 400, landing("Signing in didn't complete. Please try again."));
            }
        }

        if ('/bbs' === path) {
            return who ? send(res, 200, dashboard(who)) : redirect(res, '/signin');
        }
        if ('/register' === path) {
            return who ? send(res, 200, registerPage(who)) : redirect(res, '/signin');
        }
        if ('/node' === path && config.nodes.enabled) {
            return send(res, 200, page('Your node', nodePage(who, new URL(req.url ?? '/', 'http://x').searchParams), who ?? undefined), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
        }
        if (NodeFilesScriptPath === path) {
            return sendScript(req, res, NodeFilesScript);
        }
        if (NodeUploadScriptPath === path) {
            return sendScript(req, res, NodeUploadScript);
        }
        return NotMine;
    }

    //  the shared world's pages, their scripts and what those ask for
    async function spaceRoutes({ req, res, url, path, token, who }: Visit): Promise<Answered> {
        if (chat && ChatScriptPath === path) {
            return sendScript(req, res, ChatScript);
        }

        if (site.moderation && (chat || site.live) && WhoScriptPath === path) {
            return sendScript(req, res, WhoScript);
        }

        if (chat && '/space/chat/people' === path) {
            return chatPeople(res, who, url);
        }

        if (chat && '/space/chat' === path) {
            return who ? chatPage(res, who) : redirect(res, '/signin');
        }

        //  the theme page (design pass step 5): one's themes and those shared,
        //  or the editor for a new one or one's own; and its script
        if (ThemeScriptPath === path && ThemeScript) {
            return sendScript(req, res, ThemeScript);
        }
        if (ThemePath === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const by = who.handle ? `@${who.handle}` : who.did;
            const edit = Number(url.searchParams.get('edit'));
            if (url.searchParams.has('edit')) {
                const t = themes.get(edit);
                if (!t || t.owner !== who.did) {
                    return send(res, 404, notFound(req, who));
                }
                return send(res, 200, page(`Change “${t.name}”`, themeEditor({ id: t.id, name: t.name, values: t.values, shared: t.shared, problems: [] }), who), controlsHeaders());
            }
            if (url.searchParams.has('new')) {
                const from = themes.pageThemeFor(url.searchParams.get('from'), who.did, null) ?? pageThemeOf(req);
                const name = PageThemes.some(v => v.id === from.id) ? `My ${from.name}` : `${from.name}, mine`;
                return send(res, 200, page('A new theme', themeEditor({ id: null, name: name.slice(0, MaxThemeName), values: valuesOf(from, by), shared: false, problems: [] }), who), controlsHeaders());
            }
            return send(res, 200, page('Themes', themesListFor(req, who), who));
        }

        //  the Controls page, its script, and the controls the map reads
        if (profiles && (ControlsPath === path || `${ControlsPath}.json` === path)) {
            if (!who) {
                return ControlsPath === path ? redirect(res, '/signin') : send(res, 401, '{}');
            }
            if (ControlsPath === path) {
                return send(res, 200, page('Controls', controlsBody(), who), controlsHeaders());
            }
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
            return void res.end(JSON.stringify(profiles.controls(who.did)));
        }
        //  the listening page (listen_page.ts), where the hub has voice
        if (deps.voice && world && ListenPath === path) {
            return who ? send(res, 200, page('Listen', listenBody(site.moderation ? panelFor(who) : ''), who), listenHeaders()) : redirect(res, '/signin');
        }
        if (deps.voice && world && ListenScriptPath === path) {
            return sendScript(req, res, ListenScript);
        }
        //  Your places and Everyone (places_page.ts)
        if (placeSound && world && site.moderation && PlacesPath === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const all = site.mayModerate(who.did);
            return send(res, 200, page(all ? 'All places' : 'Your places', yourPlacesBody(all, panelFor(who)), who), listenHeaders());
        }
        if (placeSound && world && site.moderation && EveryonePath === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            if (!site.mayModerate(who.did)) {
                return send(res, 403, page('Everyone', "<p>This page is for the hub's admins and moderators.</p>", who));
            }
            return send(res, 200, page('Everyone', everyoneBody(panelFor(who)), who), listenHeaders());
        }
        if (placeSound && world && site.moderation && PlacesScriptPath === path) {
            return sendScript(req, res, PlacesScript);
        }
        if (placeSound && world && '/space/places.json' === path) {
            return placesData(res, who);
        }
        if (placeSound && world && '/space/everyone.json' === path) {
            return everyoneData(res, who);
        }
        //  what one may do about someone's sound, and the bans on them (§2f)
        if (soundBans && '/space/soundban' === path) {
            return soundBanState(res, who, url.searchParams.get('person'), url.searchParams.get('place'));
        }
        //  a place's own sound, and whether one may change it (§2f)
        if (placeSound && world && '/space/place/sound' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            const place = url.searchParams.get('place') || world.where.get(who.did)?.place || '';
            const p = world.place(place);
            if (!p) {
                return json(res, 404, { error: "There's no such place." });
            }
            return json(res, 200, { place: p.id, title: p.title, sound: soundView(placeSound.of(p.id)), may: maySetSound(who.did, p.id) });
        }
        //  how loud one set each person (build_voice.md §2f), for the
        //  person card's slider
        //  whom one muted, and how ('sound': their sound alone; 'all'), for
        //  the person card's toggles
        if (site.moderation && '/space/mutes' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            return json(res, 200, {
                mutes: Object.fromEntries(site.moderation.mutes(who.did).map(m => [m.person, m.sound ? 'sound' : 'all'])),
            });
        }
        if (site.moderation && deps.voice && '/space/volumes' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            return json(res, 200, { volumes: Object.fromEntries(site.moderation.volumes(who.did)) });
        }
        if (NearPath === path) {
            const after = url.searchParams.get('after');
            return voiceNear(res, who, null !== after && /^\d{1,12}$/.test(after) ? Number(after) : null);
        }
        if (ControlsScriptPath === path) {
            return sendScript(req, res, ControlsScript);
        }
        if (site.live && MapScriptPath === path) {
            return sendScript(req, res, MapScript);
        }
        if (site.live && PageVersionPath === path) {
            return json(res, 200, { version: PageVersion });
        }

        if (site.live && chat && SpaceScriptPath === path) {
            return sendScript(req, res, SpaceScript);
        }

        if ('/space' === path && presence) {
            return who ? send(res, 200, spacePage(who), spaceHeaders(who)) : redirect(res, '/signin');
        }

        if (Object.hasOwn(AdminViews, path)) {
            const gate = adminGate(who);
            if ('hidden' === gate) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            if ('stale' === gate) {
                return send(res, 403, page('Sign in again', staleBody(config.admins.freshHours), who!));
            }
            const done = AdminDone[url.searchParams.get('done') ?? ''];
            const x = (url.searchParams.get('x') ?? '').slice(0, 80);
            return adminPage(
                res,
                who!,
                200,
                done && /^[A-Za-z0-9 ._:-]*$/.test(x) ? { ok: true, text: `${done}: ${x}.` } : undefined,
                AdminViews[path],
                /^[1-9][0-9]{0,15}$/.test(url.searchParams.get('before') ?? '') ? Number(url.searchParams.get('before')) : null
            );
        }

        if ('/space/requests' === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const bbs = roomsOwned(who.did);
            return bbs
                ? send(res, 200, roomRequestsPage(who, bbs))
                : send(res, 404, page('Not found', "<p>You don't have rooms here.</p>", who));
        }

        if (LibraryPath === path) {
            //  (its browse stage a model viewer's: the model pages' policy)
            return who ? send(res, 200, libraryPage(who), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl), 'Cache-Control': 'private, no-store' }) : redirect(res, '/signin');
        }

        //  the preview page (look_preview.ts), and a tried file's models
        if (PreviewPath === path && deps.lookPreviews) {
            if (!who) {
                return redirect(res, '/signin');
            }
            if (!mayPreview(who.did)) {
                return send(res, 403, page('The preview', "<p>The preview is for those who build in one of the hub's places or run a board here.</p>", who));
            }
            return send(res, 200, previewPage(who, url), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
        }
        if (path.startsWith(PreviewFilePath) && deps.lookPreviews) {
            const m = /^\/looks\/preview\/file\/([A-Za-z0-9_-]{12})\/(original|low)$/.exec(path);
            const body = m && who ? deps.lookPreviews.file(who.did, m[1]!, m[2]!) : null;
            if (!body) {
                return send(res, 404, notFound(req));
            }
            res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': String(body.length), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
            return void res.end('HEAD' === req.method ? undefined : body);
        }

        if ('/space/reports' === path && site.moderation) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const bbs = roomsOwned(who.did);
            return bbs
                ? send(res, 200, roomReportsPage(who, bbs))
                : send(res, 404, page('Not found', "<p>You don't have rooms here.</p>", who));
        }

        if (site.live && MapPagePath === path) {
            return who ? send(res, 200, spacePage(who, 'map'), spaceHeaders(who)) : redirect(res, '/signin');
        }

        //  a MUD's web terminal (build_headed_leaves.md, decision 4): enig-term
        //  at the hub's address, connecting to the bridge beside it
        if (path.startsWith(MudPlayPath) && deps.webterm) {
            const m = /^\/mud\/play\/([a-z0-9-]{1,63})(\/.*)?$/.exec(path);
            const mud = m ? registry.system(m[1]!) : null;
            const entrance = mud && 'mud' === mud.kind && 'active' === mud.state ? registry.entrance(mud.name) : null;
            if (!mud || !entrance) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            if (!who) {
                return redirect(res, '/signin');
            }
            const rest = m![2] ?? '';
            if ('' === rest) {
                return redirect(res, `${mudPlayPath(mud.name)}${url.search}`);
            }
            if ('/config.json' === rest) {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-cache',
                    'X-Content-Type-Options': 'nosniff',
                });
                return void res.end(mudClientConfig(config, mud.name, `${entrance.title} (${mud.name})`));
            }
            return sendTermFile(req, res, `${WebTermPath}${rest.slice(1)}`, mudPolicy(deps.webterm, config));
        }

        if (MudPagePath === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const name = (url.searchParams.get('bbs') ?? '').toLowerCase();
            const portal = url.searchParams.get('portal') ?? '';
            if (!/^[a-z0-9-]{1,63}$/.test(name) || !PortalRe.test(portal)) {
                return send(res, 404, page('Not found', '<p>Nothing here.</p>', who));
            }
            return send(res, 200, mudPage(who, name, portal));
        }
        return NotMine;
    }

    //  one's own page and its editors
    async function myRoutes({ req, res, url, path, token, who }: Visit): Promise<Answered> {
        //  the look they wear, to choose (look_page.ts)
        if (LookPath === path && profiles) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const o = lookOffers(profiles.get(who.did) ?? profiles.signedIn(who));
            if (!o) {
                return send(res, 404, notFound(req, who));
            }
            return send(res, 200, page('Your look', lookPage(profiles.get(who.did)!, o), who), {
                'Content-Security-Policy': modelPagePolicy(config.site.publicUrl),
                'Cache-Control': 'private, no-store',
            });
        }

        //  the models on nodes they may open, as a gallery (models_page.ts)
        if (ModelsPath === path && deps.nodeFiles) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const models = deps.nodeFiles.models(who.did);
            const intro = models.length
                ? `<p>The models on your own nodes, then those others' nodes share with you: pick one to see it turn here. Each stays on its node; the hub opens it for you alone, when you pick it.</p>`
                : `<p>No models on your nodes, or shared with you, yet. A node's models are the <code>.glb</code> files in the folders it shares; a picture beside one, of the same name, is shown for it here.</p>`;
            //  as the nodes' own galleries lay them out (H47), where they
            //  have them: what's in them that this person can't open isn't
            //  shown; the rest (all, without a gallery) under their folders
            let choices = modelChoices(models, who.did);
            if (models.length) {
                const kept: KeptGallery[] = [];
                for (const g of await deps.nodeFiles.galleries(who.did)) {
                    try {
                        const read = readGallery(g.top, filesSource(g.top, g.files));
                        const base = g.top.replace(/[^/]*$/, '');
                        const own = new Map(models.filter(m => m.node === g.node).map(m => [m.path, m.sha256] as [string, string]));
                        kept.push(keptFromGallery(read, g.node, path => own.get(`${base}${path}`) ?? null));
                    } catch {
                        //  a top gallery that can't be read at all: as if none
                    }
                }
                const nodeFiles = deps.nodeFiles;
                const said = new Map([...new Set(models.map(m => m.node))].map(n => [n, nodeFiles.folderWords(n, models.filter(m => m.node === n).map(m => m.path))] as const));
                choices = arrangeByGalleries(
                    kept,
                    null,
                    choices,
                    look => ('ref' in look && look.ref.startsWith('hash:') ? look.ref.slice(5) : null),
                    0,
                    rest => folderHeadings(rest, models, who.did, said)
                );
            }
            const body = models.length ? ModelsChooser.page(intro, choices) : `${intro}\n<p><a href="/me">Back to your profile</a></p>`;
            return send(res, 200, page('Models on nodes', body, who), {
                'Content-Security-Policy': modelPagePolicy(config.site.publicUrl),
                'Cache-Control': 'private, no-store',
            });
        }

        //  the deck they carry, to choose (deck_page.ts)
        if (DeckPath === path && profiles && deps.worldLooks && site.live) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const decks = deps.worldLooks.decks();
            if (!decks.length) {
                return send(res, 404, notFound(req, who));
            }
            return send(res, 200, page('Your deck', deckPage(profiles.get(who.did) ?? profiles.signedIn(who), decks), who), {
                'Content-Security-Policy': modelPagePolicy(config.site.publicUrl),
                'Cache-Control': 'private, no-store',
            });
        }

        //  what the hub holds about them, to download (H40): made on
        //  request, served once, not kept
        if ('/me/data' === path && profiles) {
            if (!who) {
                return redirect(res, '/signin');
            }
            if (!yourDataLimit.allow(who.did)) {
                return send(res, 429, page('Not yet', '<p>You can download what the hub holds about you once an hour. <a href="/me">Your profile</a></p>', who));
            }
            const body = yourData.zip(who.did, profiles.get(who.did)?.handle ?? who.handle ?? null, elsewhereOf(who.did));
            log(`site: ${who.did} downloaded what the hub holds about them`);
            res.writeHead(200, {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${config.domain.replace(/[^a-z0-9.-]/gi, '')}-your-data.zip"`,
                'Content-Length': body.length,
                'Cache-Control': 'private, no-store',
                'X-Content-Type-Options': 'nosniff',
            });
            return void res.end(body);
        }

        if ('/me' === path && profiles) {
            if (!who) {
                return redirect(res, '/signin');
            }
            return send(res, 200, profilePage(who, profiles.get(who.did) ?? profiles.signedIn(who), pageThemeOf(req)), deps.voice ? meHeaders() : {});
        }
        return NotMine;
    }
    return { signInRoutes, spaceRoutes, myRoutes };
}
