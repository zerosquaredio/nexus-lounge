//  The art gallery, objects' pages, and every file the hub hands on: looks,
//  pictures, voices, boards' models and what a node shares.
import { creditLinks, onlySaid } from './node_about.ts';
import { sharedOnNodes } from './node_holds.ts';
import { createReadStream, statSync } from 'node:fs';
import { gridText, parseAnsi } from './ansi.ts';
import { artJson, ArtJsonPath, artPageBody, ArtPath, modelPageBody } from './art_page.ts';
import { VgaFontPath } from './chat_page.ts';
import { pgnOf } from './chess_game.ts';
import { esc, page } from './html.ts';
import { pageOf as liveObjectPage } from './live_objects.ts';
import type { LibraryCredit } from './looks.ts';
import { DrawingModels, modelPagePolicy, viewerFile, ViewerStyle, VoiceWorkers } from './model_files.ts';
import { ModelsPath } from './models_page.ts';
import { AtkinsonPaths } from './page_themes.ts';
import { isDid } from './rules.ts';
import { AtkinsonFonts, LibraryPath, VgaFont } from './site_http.ts';
import { type Answered, NotMine, type Visit } from './site_visit.ts';
import { checkVoiceFile } from './voice_files.ts';
import type { SiteContext } from './site_context.ts';

export function makeFileRoutes(site: SiteContext) {
    const {
        deps, config, registry, art, boardArt, boardModels, liveObjects, voiceFiles, world, send, notFound,
        pageThemeOf, boardPieces, boardModelGroups, bbsTitle, objectPageFor, json, sendTtf, sendFont,
    } = site;

    //  the art gallery, objects' pages, and every file the hub hands on
    async function fileRoutes({ req, res, url, path, token, who }: Visit): Promise<Answered> {
        const fromBoards = ArtPath === path || ArtJsonPath === path ? boardPieces() : [];
        const models = ArtPath === path ? boardModelGroups() : [];
        if ((art || fromBoards.length || models.length) && ArtPath === path) {
            return send(res, 200, page(art?.name ?? 'Art', artPageBody(art, fromBoards, models), who ?? undefined));
        }

        //  a chessboard's game, as a PGN file (build_object_actions.md §6.5)
        const objectGame = /^\/objects\/([a-z0-9-]{1,63})\/([A-Za-z0-9._:~%-]{1,600})\/game\.pgn$/.exec(path);
        if (liveObjects && objectGame) {
            let rkey = '';
            try {
                rkey = decodeURIComponent(objectGame[2]!);
            } catch {
                //  not found, below
            }
            const object = liveObjects.deps.objects.objects().find(o => o.bbs === objectGame[1] && o.rkey === rkey);
            const entity = object && liveObjects.entities().find(e => e.page === liveObjectPage(object));
            const values = entity
                ? 'chess' === entity.kind
                    ? entity.values
                    : entity.kinds.includes('chess')
                      ? (entity.more.chess ?? {})
                      : null
                : null;
            if (!object || !values || 'string' !== typeof values.history) {
                return send(res, 404, page('Not found', '<p>No game here.</p>'));
            }
            const pgn = pgnOf(
                values,
                `${config.site.publicUrl}${liveObjectPage(object)}`,
                entity!.updatedAt ? new Date(entity!.updatedAt) : null
            );
            res.writeHead(200, {
                'Content-Type': 'application/x-chess-pgn; charset=utf-8',
                'Content-Disposition': `attachment; filename="${object.rkey.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60) || 'game'}.pgn"`,
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
            });
            res.end(pgn);
            return;
        }

        //  a live object's page: what it shows, and its program and source
        const objectPage = /^\/objects\/([a-z0-9-]{1,63})\/([A-Za-z0-9._:~%-]{1,600})$/.exec(path);
        if (liveObjects && objectPage) {
            let rkey = '';
            try {
                rkey = decodeURIComponent(objectPage[2]!);
            } catch {
                //  not found, below
            }
            return objectPageFor(res, 200, objectPage[1]!, rkey, who);
        }

        //  a model's page: its picture, and the viewer when asked for
        const modelPage = /^\/art\/([0-9a-f]{12})$/.exec(path);
        if (boardModels && modelPage) {
            const item = boardModels.byShortId(modelPage[1]!);
            if (!item) {
                return send(res, 404, page('Not found', '<p>No model here.</p>'));
            }
            return send(
                res,
                200,
                page(item.name, modelPageBody(item, bbsTitle(item.bbs), 'text' === pageThemeOf(req).art), who ?? undefined),
                { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) }
            );
        }

        //  a voice file someone speaks in (voice_files.ts), for those who
        //  hear them: by its hash, while chosen and not stopped
        const voiceFile = deps.voice && deps.voiceWords ? /^\/voice\/file\/([0-9a-f]{64})$/.exec(path) : null;
        if (voiceFile) {
            const row = voiceFiles.get(voiceFile[1]!);
            const body = !row || row.stopped
                ? null
                : 'node' === row.source
                  ? await deps.nodeFiles?.openVoice(row.origin, row.sha256).catch(() => null)
                  : (deps.boardManifests?.voiceBytes(row.sha256) ?? null);
            if (!body || checkVoiceFile(body)) {
                return send(res, 404, notFound(req));
            }
            res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(body.length),
                'Cache-Control': 'private, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
                'Cross-Origin-Resource-Policy': 'same-origin',
            });
            return void res.end('HEAD' === req.method ? undefined : body);
        }

        //  the files spoken lines are written down with (voice_words.ts),
        //  where the admin installed them: big, so from disk; each fixed by
        //  its recorded hash, so kept a week
        const wordsFile = deps.voice && deps.voiceWords ? /^\/voice\/((?:engine|models)\/[\w./-]+)$/.exec(path) : null;
        if (wordsFile) {
            const f = deps.voiceWords!.file(wordsFile[1]!);
            if (!f) {
                return send(res, 404, notFound(req));
            }
            const headers = {
                'Cache-Control': 'public, max-age=604800',
                ETag: f.etag,
                'X-Content-Type-Options': 'nosniff',
                'Cross-Origin-Resource-Policy': 'same-origin',
            };
            if (req.headers['if-none-match'] === f.etag) {
                res.writeHead(304, headers);
                return void res.end();
            }
            res.writeHead(200, { ...headers, 'Content-Type': f.type, 'Content-Length': String(f.size) });
            if ('HEAD' === req.method) {
                return void res.end();
            }
            const stream = createReadStream(f.path);
            stream.on('error', () => res.destroy());
            return void stream.pipe(res);
        }

        //  satellites' orbits (H50 step 2, orbits.ts), where the admin turned
        //  them on: the elements the hub fetched, for each view to work out
        //  where each satellite is
        if (deps.orbits && site.live && '/space/orbits.json' === path && ('GET' === req.method || 'HEAD' === req.method)) {
            const f = deps.orbits.file();
            const headers = { 'Cache-Control': 'no-cache', ETag: f.etag, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' };
            if (req.headers['if-none-match'] === f.etag) {
                res.writeHead(304, headers);
                return void res.end();
            }
            res.writeHead(200, { ...headers, 'Content-Type': 'application/json', 'Content-Length': String(f.body.length) });
            return void res.end('HEAD' === req.method ? undefined : f.body);
        }

        //  the Earth's pictures from NASA's EPIC (H50, epic.ts), where the
        //  admin turned them on: the list, with where each was taken from,
        //  and each picture kept, by name
        if (deps.epic && site.live && '/space/epic.json' === path && ('GET' === req.method || 'HEAD' === req.method)) {
            const f = deps.epic.file();
            const headers = { 'Cache-Control': 'no-cache', ETag: f.etag, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' };
            if (req.headers['if-none-match'] === f.etag) {
                res.writeHead(304, headers);
                return void res.end();
            }
            res.writeHead(200, { ...headers, 'Content-Type': 'application/json', 'Content-Length': String(f.body.length) });
            return void res.end('HEAD' === req.method ? undefined : f.body);
        }
        const epicPicture = deps.epic && site.live && ('GET' === req.method || 'HEAD' === req.method) ? /^\/space\/epic\/(epic_1b_\d{14})\.jpg$/.exec(path) : null;
        if (epicPicture) {
            const body = deps.epic!.picture(epicPicture[1]!);
            if (!body) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                return void res.end('Not found');
            }
            //  a picture never changes once taken
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(body.length), 'Cache-Control': 'public, max-age=604800, immutable', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
            return void res.end('HEAD' === req.method ? undefined : body);
        }

        //  the model page's scripts, and the 3D view's (build_3d_view.md):
        //  the hub's own and its copies of three.js and satellite.js
        if (
            ((boardModels || deps.nodeFiles || site.live || deps.lookPreviews) && (path.startsWith('/web/') || path.startsWith('/vendor/three/') || path.startsWith('/vendor/satellite/'))) ||
            //  voice's, where it's on (voice.ts)
            (deps.voice && (path.startsWith('/voice/') || path.startsWith('/vendor/livekit/')))
        ) {
            const script = viewerFile(path);
            if (!script) {
                return send(res, 404, notFound(req));
            }
            const headers = {
                'Cache-Control': 'no-cache',
                ETag: script.etag,
                'X-Content-Type-Options': 'nosniff',
                'Cross-Origin-Resource-Policy': 'same-origin',
            };
            if (req.headers['if-none-match'] === script.etag) {
                res.writeHead(304, headers);
                return void res.end();
            }
            res.writeHead(200, {
                ...headers,
                'Content-Type': script.type,
                'Content-Length': String(script.body.length),
                //  the worker that writes down speech: its own policy, as a
                //  page's (a worker takes the policy its script comes with):
                //  the hub's scripts, WebAssembly, and the hub's address alone
                ...(VoiceWorkers.includes(path) ? { 'Content-Security-Policy': `default-src 'none'; script-src 'self' ${DrawingModels}; connect-src 'self'` } : {}),
            });
            return void res.end('HEAD' === req.method ? undefined : script.body);
        }

        if ((art || fromBoards.length) && ArtJsonPath === path) {
            return json(res, 200, artJson(art, fromBoards));
        }

        if (VgaFontPath === path && VgaFont) {
            return sendFont(req, res);
        }
        //  Atkinson Hyperlegible, a theme's font (design pass step 5)
        if ((AtkinsonPaths.regular === path || AtkinsonPaths.bold === path) && AtkinsonFonts) {
            return sendTtf(req, res, AtkinsonPaths.regular === path ? AtkinsonFonts.regular : AtkinsonFonts.bold);
        }

        //  a file is named by its hash, so it never changes: kept for a year,
        //  and never run as a page
        const asset = /^\/assets\/([0-9a-f]{64})$/.exec(path);
        //  a model and its picture: from disk, never held in memory
        const onDisk = asset && !art?.file(asset[1]!) && !boardArt?.file(asset[1]!) ? (boardModels?.file(asset[1]!) ?? deps.hubLooks?.file(asset[1]!) ?? deps.worldLooks?.file(asset[1]!) ?? null) : null;
        if (onDisk) {
            //  the hub's own copies are kept packed too, and heavy models (hub_cuts.ts)
            const zipped = 'packed' in onDisk && 'string' === typeof onDisk.packed ? onDisk.packed : 'model/gltf-binary' === onDisk.type ? (deps.worldLooks?.packedModel(asset![1]!, onDisk.path) ?? null) : null;
            const packed = zipped && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) ? zipped : null;
            const from = packed ?? onDisk.path;
            let size: number;
            try {
                size = statSync(from).size;
            } catch {
                return send(res, 404, notFound(req));
            }
            res.writeHead(200, {
                'Content-Type': onDisk.type,
                'Content-Length': String(size),
                ...(packed ? { 'Content-Encoding': 'gzip' } : {}),
                ...(zipped ? { Vary: 'Accept-Encoding' } : {}),
                //  a day, not art's year: a model taken down should not
                //  linger long in caches between the hub and people
                'Cache-Control': 'public, max-age=86400',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Cross-Origin-Resource-Policy': 'same-site',
            });
            if ('HEAD' === req.method) {
                return void res.end();
            }
            const stream = createReadStream(from);
            stream.on('error', () => res.destroy());
            return void stream.pipe(res);
        }
        if ((art || boardArt) && asset) {
            const file = art?.file(asset[1]!) ?? boardArt?.file(asset[1]!) ?? null;
            if (!file) {
                return send(res, 404, notFound(req));
            }
            res.writeHead(200, {
                'Content-Type': file.type,
                'Content-Length': String(file.body.length),
                'Cache-Control': 'public, max-age=31536000, immutable',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                //  the hub's pages, and its BBSes' pages at their addresses (name.domain,
                //  the same site), may show it; other sites may not
                'Cross-Origin-Resource-Policy': 'same-site',
            });
            return void res.end('HEAD' === req.method ? undefined : file.body);
        }

        //  a station's track (resource_node.md §1.2): /node/tracks/<node>/<sha256>,
        //  for someone standing in a room where that node's station with it is
        //  on offer now (anyone else gets the same 404 as for nothing there);
        //  a part of it as asked (a listener joining partway through); with
        //  ?download, to keep, where its station lets listeners download
        const track = /^\/node\/tracks\/([a-z0-9][a-z0-9-]{0,39})\/([0-9a-f]{64})$/.exec(path);
        if (deps.nodeFiles && world && track) {
            const [, node, sha] = track as unknown as [string, string, string];
            const here = who ? world.where.get(who.did)?.place : undefined;
            const station = here
                ? (site.stationsNow().get(`zone:${here}`) ?? []).find(s => s.node === `leaf:${node}` && s.tracks?.some(t => t.sha256 === sha))
                : undefined;
            const t = station?.tracks?.find(x => x.sha256 === sha);
            const download = new URL(req.url ?? '/', 'http://x').searchParams.has('download');
            const body = t && (!download || station!.download) ? await deps.nodeFiles.openTrack(node, sha) : null;
            if (!body || !t) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            const headers: Record<string, string> = {
                'Content-Type': 'audio/ogg',
                'Accept-Ranges': 'bytes',
                //  by its hash, so a browser keeps it: each listener fetches a track once
                'Cache-Control': 'private, max-age=31536000, immutable',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Cross-Origin-Resource-Policy': 'same-origin',
            };
            if (download) {
                const name = `${t.artist} - ${t.title}`.replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 120) || 'track';
                headers['Content-Disposition'] = `attachment; filename="track.opus"; filename*=UTF-8''${encodeURIComponent(name)}.opus`;
            }
            const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
            if (range && (range[1] || range[2])) {
                const size = body.length;
                const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
                const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
                if (start >= size || start > end) {
                    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
                    return void res.end();
                }
                site.nodeStats.record(`leaf:${node}`, `zone:${here}`, 'HEAD' === req.method ? 0 : end - start + 1);
                res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) });
                return void res.end('HEAD' === req.method ? undefined : body.subarray(start, end + 1));
            }
            site.nodeStats.record(`leaf:${node}`, `zone:${here}`, 'HEAD' === req.method ? 0 : body.length);
            res.writeHead(200, { ...headers, 'Content-Length': String(body.length) });
            return void res.end('HEAD' === req.method ? undefined : body);
        }

        //  a copy fetched by the node it was sent to, by the link made for it:
        //  once, while it lasts; no sign-in, the link itself the key
        const delivered = /^\/node\/deliver\/([A-Za-z0-9_-]{20,100})$/.exec(path);
        if (deps.nodeFiles && delivered) {
            const body = await deps.nodeFiles.delivered(delivered[1]!, url.searchParams.get('node'));
            if (!body) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(body.length),
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
            });
            return void res.end('HEAD' === req.method ? undefined : body);
        }

        //  what others' nodes share with someone signed in (resource_node.md §4):
        //  /node/shared.json, or ?owner=<DID> for one person's nodes (their deck)
        if (deps.nodeFiles && '/node/shared.json' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            const owner = new URL(req.url ?? '/', 'http://x').searchParams.get('owner') ?? undefined;
            const files = deps.nodeFiles.sharedWith(who.did, owner && isDid(owner) ? owner : undefined).filter(f => !f.path.startsWith('@'));
            return json(res, 200, {
                files: files.map(f => ({
                    node: f.node,
                    owner: f.owner,
                    path: f.path,
                    sha256: f.sha256,
                    size: f.size,
                    form: f.form,
                    ...onlySaid(f),
                    url: 'model' === f.form ? `/node/model/${f.sha256}` : `/node/files/${f.sha256}`,
                })),
            });
        }

        //  a node terminal's drives for the one using it (resource_node.md
        //  §1.2, step 1): /node/terminal.json?thing=<built id>
        if (deps.nodeFiles && '/node/terminal.json' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            const v = site.terminalView(who.did, new URL(req.url ?? '/', 'http://x').searchParams.get('thing') ?? '');
            return 'string' === typeof v ? json(res, 404, { error: v }) : json(res, 200, v);
        }

        //  a person's own resource node's files (build_resource_nodes.md): the
        //  list, and each file, for those it's for alone (anyone else, signed
        //  in or not, gets the same 404 as for a file that isn't there)
        if (deps.nodeFiles && ('/node/files.json' === path || path.startsWith('/node/files/'))) {
            const nodeFiles = deps.nodeFiles;
            if ('/node/files.json' === path) {
                if (!who) {
                    return json(res, 401, { error: 'Sign in first.' });
                }
                const nodes = registry
                    .leavesOf(who.did)
                    .filter(l => 'node' === l.kind && l.sysopDid === who.did)
                    .map(n => ({
                        name: n.name,
                        state: n.state,
                        connected: n.connected,
                        ...nodeFiles.listState(n.name),
                        //  a site's picture is shown with its site, not as a file
                        files: nodeFiles
                            .files(n.name)
                            .filter(f => !f.path.startsWith('@sites/'))
                            .map(f => ({
                                path: f.path,
                                size: f.size,
                                form: f.form,
                                cached: f.cached,
                                problem: f.problem,
                                url: f.form && !f.problem ? `/node/files/${f.sha256}` : null,
                            })),
                        sites: nodeFiles.sites(n.name).map(s => ({
                            name: s.name,
                            kind: s.kind,
                            url: s.url,
                            ...(s.description ? { description: s.description } : {}),
                            fetchedAt: s.fetchedAt,
                            problem: s.problem,
                            ...(s.items ? { title: s.title ?? '', items: s.items } : {}),
                            ...(s.picture ? { picture: s.pictureUrl ?? null } : {}),
                        })),
                        //  its owner's accounts, and how they are (step 2b)
                        accounts: nodeFiles.accounts(n.name),
                    }));
                return json(res, 200, { nodes });
            }
            const file = /^\/node\/files\/([0-9a-f]{64})$/.exec(path);
            const opened = who && file ? await nodeFiles.open(who.did, file[1]!) : null;
            if (!opened) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            //  ANSI art as plain text, for the map's panel: its characters
            //  read as CP437, its colours left out
            if ('ansi' === opened.form && 'text' === new URL(req.url ?? '/', 'http://x').searchParams.get('as')) {
                opened.body = Buffer.from(gridText(parseAnsi(opened.body)), 'utf8');
                opened.type = 'text/plain; charset=utf-8';
            }
            res.writeHead(200, {
                'Content-Type': opened.type,
                'Content-Length': String(opened.body.length),
                'Cache-Control': 'private, no-store',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Cross-Origin-Resource-Policy': 'same-origin',
            });
            return void res.end('HEAD' === req.method ? undefined : opened.body);
        }

        //  a model in the hub's viewer: |about| (HTML) over it, |back| (HTML)
        //  under it (|now|: shown at once, not when its button is pressed)
        const viewerPage = (name: string, about: string, url: string, size: number, back: string, cache: string, now = false) =>
            send(
                res,
                200,
                page(
                    name,
                    `${about}
<style>${ViewerStyle}</style>
<p id="model-ask"><button type="button" id="model-load" hidden>Load 3D</button> <span class="dim">(${Math.ceil(size / 1024)} KB)</span></p>
<div id="model-viewer" data-model="${esc(url)}" data-label="${esc(name)}"${now ? ' data-now="true"' : ''}></div>
<p id="model-stats" class="dim"></p>
<p>${back}</p>
<script type="module" src="/web/model_page.js"></script>`,
                    who ?? undefined
                ),
                { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl), 'Cache-Control': cache }
            );
        //  a model from a person's own node, in the hub's viewer, for them
        //  alone (build_resource_nodes.md, decision 9)
        const nodeModel = /^\/node\/model\/([0-9a-f]{64})$/.exec(path);
        if (deps.nodeFiles && nodeModel) {
            const row = who ? deps.nodeFiles.mayOpen(who.did, nodeModel[1]!) : null;
            if (!row || 'model/gltf-binary' !== row.type) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            const name = row.path.split('/').pop() ?? row.path;
            const own = registry.getLeaf(row.node)?.sysopDid === who!.did;
            //  what it is and whose, as its node says
            const links = creditLinks(row);
            const said = `${row.description ? `<p>${esc(row.description)}</p>` : ''}${row.credit || links ? `<p>${[esc(row.credit ?? ''), links && `(${links})`].filter(Boolean).join(' ')}</p>` : ''}${row.changes ? `<p class="dim">This copy: ${esc(row.changes)}</p>` : ''}`;
            return viewerPage(
                name,
                said +
                (own
                    ? `<p class="dim">From your node ${esc(row.node)}: ${esc(row.path)}. ${sharedOnNodes(registry.db, { node: row.node, sha256: nodeModel[1]! }).some(f => 'shown' === f.state) ? 'Those you share it with see it too.' : 'Only you see it.'}</p>`
                    : `<p class="dim">Shared from the node ${esc(row.node)}: ${esc(row.path)}. <a href="/report?kind=copied&amp;asset=${nodeModel[1]!}">Report it</a></p>`),
                `/node/files/${nodeModel[1]!}`,
                row.size,
                `<a href="${ModelsPath}">All the models on nodes</a> · <a href="/space">Back to the space</a>`,
                'private, no-store',
                true
            );
        }
        //  a model in the hub's library, in its viewer (a node terminal's
        //  library drive opens these): what it offers everyone, not blocked
        const libModel = /^\/space\/library\/model\/([0-9a-f]{64})$/.exec(path);
        if (deps.hubLooks && libModel) {
            const sha = libModel[1]!;
            const lib = deps.hubLooks.library().flatMap(l => l.variants.filter(v => 'model' === v.kind && 'reviewed' === v.status && v.sha256 === sha).map(v => ({ name: l.variants.length > 1 ? `${l.name} ${v.n}` : l.name, words: v.words, size: v.size, credit: v.credit as LibraryCredit | undefined })));
            const off = deps.hubLooks.offered().filter(o => o.sha256 === sha).map(o => ({ name: o.title, words: 'a look people may wear', size: o.size, credit: o.credit }));
            const found = [...lib, ...off][0];
            if (!found || deps.lookBlocked?.(sha)) {
                return send(res, 404, notFound(req, who ?? undefined));
            }
            const credit = found.credit ? ` ${esc(found.credit.text)}${found.credit.licence ? `, ${esc(found.credit.licence)}` : ''}${found.credit.url ? ` (<a href="${esc(found.credit.url)}" rel="noopener">source</a>)` : ''}.` : '';
            return viewerPage(found.name, `<p class="dim">From the hub's library: ${esc(found.words)}.${credit}</p>`, `/assets/${sha}`, found.size, `<a href="${LibraryPath}">The whole library</a> · <a href="/space">Back to the space</a>`, 'public, max-age=300');
        }

        //  people's Bluesky pictures, as the hub keeps them (pictures.ts); not
        //  kept as long as art, since their owners may turn them off
        //  and portraits boards offer for their members (member_assets.ts)
        const picture = /^\/pictures\/([0-9a-f]{64})$/.exec(path);
        if ((deps.pictures || deps.memberAssets) && picture) {
            const file = deps.pictures?.file(picture[1]!) ?? deps.memberAssets?.file(picture[1]!) ?? null;
            if (!file) {
                return send(res, 404, notFound(req));
            }
            res.writeHead(200, {
                'Content-Type': file.type,
                'Content-Length': String(file.body.length),
                'Cache-Control': 'public, max-age=86400',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Cross-Origin-Resource-Policy': 'same-site',
            });
            return void res.end('HEAD' === req.method ? undefined : file.body);
        }
        return NotMine;
    }
    return { fileRoutes };
}
