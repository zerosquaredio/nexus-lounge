//  The hub's own site (hub plan H3, H13): people sign in with AT; sysops
//  register their BBSes, and with the common space on, anyone signed in
//  has a profile. Served behind the edge, at the hub's own domain.
//
//  GET  /                 the directory
//  GET  /signin           sign in
//  POST /signin           start AT sign-in
//  GET  /oauth/callback   the account host sends the browser back here
//  GET  /me               your profile (common space on)
//  POST /me/presence      show you in the common space, or not
//  POST /me/forget        remove your profile and sign out everywhere
//  POST /me/bbs           confirm or deny a BBS that says you are a member
//  POST /me/unmute        stop muting someone
//  GET  /space            who is around (common space on); the map, with the live model on
//  GET  /space/map.js     the map's script
//  GET  /space/chat       the chat page
//  GET  /space/chat.js    its script
//  GET  /space/chat/people  who is in the room, and names for DIDs
//  POST /space/chat/token a single-use chat login, for someone allowed in
//  GET  /chat/irc         the chat connection (WebSocket), see chat.ts
//  GET  /space/live       the live model (WebSocket), see live.ts
//  GET  /space/who.js     the people panel and a person's card: muting, volume, reporting
//  POST /space/mute       mute someone, for yourself (H18)
//  POST /space/volume     how loud someone is, for yourself (build_voice.md §2f)
//  GET  /space/mutes      whom you muted, and how (the card's toggles)
//  GET  /space/volumes    those you set
//  POST /space/report     report someone to the hub's admin, with what was just said
//  A board's calls, by their XRPC names only (BoardCalls in protocols.ts;
//  build_versioned_interfaces.md), each saying "Cyberspace-Protocol: board=1.0":
//  POST /xrpc/nexus.cyberspace.board.reportPresence  a BBS reports its members (bearer: its tunnel token)
//  POST /xrpc/nexus.cyberspace.board.signOn          who a sign-on ticket or session is for
//  POST /xrpc/nexus.cyberspace.board.getChatTicket   a chat login for one of a BBS's members
//  GET  /xrpc/nexus.cyberspace.board.listChatPeople  who is in the room, and names for DIDs
//  POST /xrpc/nexus.cyberspace.board.mute            a member mutes someone, for themselves (JSON body)
//  GET  /xrpc/nexus.cyberspace.board.listMutes       who they muted
//  POST /xrpc/nexus.cyberspace.board.report          a member reports someone (JSON body)
//    (the door's calls: bearer, ?bbs=name and ?did= or ?user= for the member)
//  GET  /api/bbs/live     the live model for one of a BBS's members (WebSocket; F19)
//  GET  /api/bbs/chat     their chat connection (WebSocket)
//  GET  /.well-known/cyberspace, /protocol  the manifest, for programs and people
//  GET  /art              the art the hub offers (assets.ts), and /art.json for the chat
//  GET  /art/<id>         a 3D model's page, by the first 12 digits of its id (board_models.ts)
//  GET  /assets/<sha256>  one of its files, named by its hash
//  GET  /web/..., /vendor/three/...  the model page's scripts (model_files.ts)
//  GET  /fonts/vga-8x16.woff  the IBM VGA font, for art drawn as characters
//  POST /view             choose a view: the hub's colours, fonts and how art is drawn
//  GET  /bbs              your BBSes, and registering a new one
//  POST /bbs              register a BBS: shows its token and agent config, once
//  POST /bbs/rotate       a new token and agent config
//  POST /bbs/remove
//  POST /signout

import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { BbsChatPath, ChatPath, type Chat } from './chat.ts';
import { SweepMs, type Voice } from './voice.ts';
import { checkVoiceFile, isFileVoice, shaOfVoice, VoiceFiles, type VoiceFileOffer } from './voice_files.ts';
import { speakingVoice, type SpeechVoice, type VoiceWords } from './voice_words.ts';
import { ChatScript, ChatScriptPath, VgaFontPath } from './chat_page.ts';
import { libraryFiles, NodeTerminals, type TerminalView } from './node_terminals.ts';
import { Live, LivePath, linksOf, MaxSpoken, type Entity, type PersonEntity } from './live.ts';
import { LocalesDir, Source, Strings, unitSystemOf } from './strings.ts';
import { WorldStore } from './world_store.ts';
import { BuildRights } from './build_rights.ts';
import { Standings } from './standings.ts';
import { boardActedThrough } from './through_board.ts';
import { Building, playsOf } from './building.ts';
import { Drafts } from './drafts.ts';
export type LivePicture = PersonEntity['picture'];
import { pageOf as liveObjectPage, type LiveObjects } from './live_objects.ts';
import { pgnOf } from './chess_game.ts';
import { controlsBody, ControlsPath, ControlsScript, ControlsScriptPath } from './controls_page.ts';
import { listenBody, ListenPath, ListenScript, ListenScriptPath, NearPath } from './listen_page.ts';
import { MapScript, MapScriptPath } from './map_page.ts';
import { describeSubject, isPersonId, Moderation, parseSubject, withActor } from './moderation.ts';
import {
    AdminActPath, AdminAgainPath, AdminViews, CarriedFields, confirmBody, needsConfirm, pathOf, staleBody,
    viewOf as adminViewOf, type AdminAct, type AdminWhat,
} from './admin_page.ts';
import { Access, askName, roomBoardOf, isBoardAsk, offeredAsks, takesMudClients } from './access.ts';
import { MudKeys, MudPagePath } from './mud_keys.ts';
import { WhoScript, WhoScriptPath } from './moderation_page.ts';
import { EveryonePath, everyoneBody, PlacesPath, placesBody as yourPlacesBody, PlacesScript, PlacesScriptPath } from './places_page.ts';
import { MapPagePath, SpaceScript, SpaceScriptPath } from './space_page.ts';
import { screensByZone, stationsByZone, type RoomScreen, type RoomStation } from './stations.ts';
import { NodeScreens } from './node_screens.ts';
import { bytesWords, NodeStats } from './node_stats.ts';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { AbuseReports } from './abuse.ts';
import { artJson, ArtJsonPath, artPageBody, ArtPath, modelPageBody } from './art_page.ts';
import type { BoardModels } from './board_models.ts';
import { DrawingModels, modelPagePolicy, viewerFile, ViewerStyle, VoiceWorkers } from './model_files.ts';
import { LookPreviews, PreviewFilePath, PreviewPath } from './look_preview.ts';
import { gridText, parseAnsi } from './ansi.ts';
import { AtkinsonPaths, ThemeChoicePath, OldThemeChoicePath, PageThemes } from './page_themes.ts';
import { MaxThemeName, Themes, themeFromForm, valuesOf } from './themes.ts';
import { BoardThemePath, ThemeDeletePath, themeEditor, ThemePath, ThemeScriptPath } from './theme_page.ts';
import type { AssetLibrary } from './assets.ts';
import type { Pictures } from './pictures.ts';
import type { Orbits } from './orbits.ts';
import type { Epic } from './epic.ts';
import { type MemberAssets } from './member_assets.ts';
import { type BoardFiles } from './board_files.ts';
import type { BoardManifests } from './board_manifests.ts';
import { modelBytes } from './levels.ts';
import type { HubLooks, LibraryCredit, WorldLooks } from './looks.ts';
import { DeckPath } from './deck_page.ts';
import { arrangeByGalleries, galleryNameOrder, keptFromGallery } from './gallery_pages.ts';
import { filesSource, readGallery } from './gallery.ts';
import type { HubGalleries, KeptGallery } from './library_import.ts';
import { ModelsChooser, ModelsPath, folderHeadings, modelChoices } from './models_page.ts';
import { LookPath } from './look_page.ts';
import { libraryOf } from './looks.ts';
import { plain } from './input.ts';
import { type ModelCheck } from './model_check.ts';
import type { BoardArt } from './board_art.ts';
import type { NodeFiles } from './node_files.ts';
import { esc, page } from './html.ts';
import { MudPort, type Bbs, type Registry } from './registry.ts';
import type { AtClient } from './atproto.ts';
import { Directory } from './directory.ts';
import { lookOptionsOf, MaxLookHeight, MinLookHeight, Profiles } from './profiles.ts';
import { PlaceSound } from './place_sound.ts';
import { BuildBans, EntryBans, entryBanText, PlaceBans, SoundBans } from './sound_bans.ts';
import { AdminPowers, defaultHubWide, powersOf, type HubPowers } from './hub_powers.ts';
import { HouseRules } from './house_rules.ts';
import { YourData } from './your_data.ts';
import { Presence, type DoorAccess } from './presence.ts';
import { isDid, labelForHost } from './rules.ts';
import { World, type Place } from './world.ts';
import type { Point } from './space.ts';
import { entrancePlace } from './mud_leaf.ts';
import { placeIdOf, placesOf as boardPlacesOf, type BoardPlaces, type RoomStatus } from './board_places.ts';
import { mobId, Mobs } from './mobs.ts';
import { Groups, parseSet, type GroupSet } from './groups.ts';
import { MobActionNames } from './object_actions.ts';
import { dirname as dirOf, join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DefaultViewLimits, ViewPackages, ViewPath, ViewProtocol, viewFileHeaders, type ViewPackage } from './view_packages.ts';
import { SpaceNowFile, SpaceNowWriter } from './space_now.ts';
import { HubAccountMetadataPath, HubAccountWebCallbackPath, type HubAccountInfo } from './hub_account.ts';
import {
    CallbackPath,
    ClientMetadataPath,
    JwksPath,
    SessionDays,
    type Identity,
    type WebSession,
} from './signin.ts';
import { newToken } from './tokens.ts';
import { PortalRe, SignOn, SignOnPath, SignOnScript, SignOnScriptPath } from './signon.ts';
import { MudPlayPath, mudClientConfig, mudPlayPath, mudPolicy, WebTermPath, type WebTerm } from './webterm.ts';
import { MaxPaste, MudBridge } from './mud_bridge.ts';
import { acceptWebSocket, isUpgrade } from './websocket.ts';
import { Limiter } from './limiter.ts';
import type { SiteContext } from './site_context.ts';
import {
    AtkinsonFonts, BeganCookie, BeganSeconds, clientAddress, Cookie, cookies, countedAddress, HandleRe,
    LeftLatelyMs, LibraryActPath, LibraryPath, LibraryUploadPath, MaxLeftLately, MaxSaidKept, readForm,
    readRaw, SaidKeptMs, ThemeScript, VgaFont,
} from './site_http.ts';
import {
    answer, BoardCalls, manifest, negotiate, offered, Protocols, ProtocolHeader, protocolPage, versionOf,
    versionRefusal, XrpcPath,
} from './protocols.ts';
import { makeReplies } from './site_replies.ts';
import { makeAdmin } from './site_admin.ts';
import { makePublicPages } from './site_public.ts';
import { makeAccountPages } from './site_account.ts';
import { makeProfilePages } from './site_profile.ts';
import { makeLibraryPages } from './site_library.ts';
import { makeBoardCalls } from './site_board_calls.ts';
import { makeSignOnPages } from './site_signon.ts';
import { makeCare } from './site_care.ts';
import { makePlaceSound } from './site_sound.ts';
import { makeVoice } from './site_voice.ts';

export interface SignInLike {
    //  |browser|: a secret this browser keeps till it is back (signin.ts)
    start(handle: string, browser: string): Promise<string>;
    //  "Sign in with Bluesky", from a sign-in server, with no handle
    startAt?(server: string, browser: string): Promise<string>;
    finish(params: URLSearchParams, browser: string | undefined): Promise<Identity>;
    createSession(identity: Identity): string;
    session(token: string | undefined): WebSession | null;
    endSession(token: string | undefined): void;
    //  a public client's metadata and keys, served by the site
    publicDocuments?(): Promise<{ metadata: unknown; jwks: unknown } | null>;
}

//  The hub's own AT account (H6), for a public client: the site serves its
//  metadata and takes the browser back after the admin approves
export interface HubAccountLike {
    publicMetadata(): Promise<unknown | null>;
    finish(params: URLSearchParams): Promise<HubAccountInfo>;
}

export interface SiteDeps {
    config: HubConfig;
    //  views' packages (H42, view_packages.ts): the hub's own (views/) loaded if not given
    views?: ViewPackages;
    //  the hub's words in each language (strings.ts); its own locales/ if not given
    strings?: Strings;
    registry: Registry;
    signin: SignInLike;
    hubAccount?: HubAccountLike | null;
    //  the hub's copy of enig-term, if it serves one
    webterm?: WebTerm | null;
    //  a connection to frps's tcpmux port, for the MUD bridge (tests)
    mudConnect?: () => Duplex;
    //  BBS listings from the AT network, and looking up accounts
    directory?: Directory | null;
    at?: AtClient | null;
    //  the common space's chat, if it's on
    chat?: Chat | null;
    //  voice in places (voice.ts), where it's on and has its key
    voice?: Voice | null;
    //  the files browsers write spoken lines with (voice_words.ts), where
    //  the admin installed them
    voiceWords?: VoiceWords | null;
    //  places (H23); made from the settings if not given
    world?: World | null;
    //  art the hub offers (assets.library), if any
    art?: AssetLibrary | null;
    //  BBSes' own splash screens (board_art.ts), if any are taken
    boardArt?: BoardArt | null;
    //  the 3D models BBSes publish (board_models.ts), if any are taken
    boardModels?: BoardModels | null;
    //  live objects BBSes publish, run by the hub (live_objects.ts), if on
    liveObjects?: LiveObjects | null;
    //  the world store (world_store.ts): the hub's places and what's placed; made here if not given
    worldStore?: WorldStore | null;
    //  sets of people (groups.ts), for mobs' handlers
    groups?: Groups | null;
    //  the rooms boards add (board_places.ts), if any board may
    boardPlaces?: BoardPlaces | null;
    //  boards' requests, and what they were granted (access.ts); made
    //  from the database if not given
    access?: Access | null;
    //  MUD clients' keys (mud_keys.ts); made from the database if not given
    mudKeys?: MudKeys | null;
    //  resource nodes' files (node_files.ts), when nodes are on
    nodeFiles?: NodeFiles | null;
    //  people's Bluesky pictures, for the map (pictures.ts)
    pictures?: Pictures | null;
    //  satellites' orbits (H50 step 2), where the admin turned them on
    orbits?: Orbits | null;
    //  the Earth's pictures from NASA's EPIC (H50), the same
    epic?: Epic | null;
    //  portraits boards offer for their members (member_assets.ts)
    memberAssets?: MemberAssets | null;
    //  the files boards serve for the hub to keep (board_files.ts)
    boardFiles?: BoardFiles | null;
    //  boards' manifests, read: their look files by level, and how each
    //  measures (asset levels, steps 1 and 2)
    boardManifests?: BoardManifests | null;
    //  the hub's own looks (looks.ts)
    hubLooks?: HubLooks | null;
    //  the galleries the hub keeps (H47, library_import.ts): its pages'
    //  order, headings and how each model is shown
    galleries?: HubGalleries | null;
    //  whether the admin blocked a file, by its hash (asset_blocks.ts)
    lookBlocked?: ((sha256: string) => boolean) | null;
    //  which look each slot gets in the world (looks.ts)
    worldLooks?: WorldLooks | null;
    //  the preview page's tried files (look_preview.ts)
    lookPreviews?: LookPreviews | null;
    //  the model checker (model_check.ts); on this thread, if none
    modelCheck?: ModelCheck;
    //  what the control plane last heard from the tunnel server, for
    //  /status.json: "ok", "down", "error", or "unchecked"
    tunnels?: () => string;
    log?: (line: string) => void;
    now?: () => number;
}

//  The site, with how many are watching the live model (usage trends)
//  and why someone may not reach a board's MUD from a MUD client (the gate
//  asks, mud_gate.ts)
export type Site = Server & {
    liveViewers(): number;
    mudShut(did: string, bbs: string, portal: string): string | null;
};

//  A BBS's member, found for its door
export interface DoorFound {
    bbs: Bbs;
    door: DoorAccess;
    //  whether it still holds
    allowed: () => boolean;
    //  how the BBS named them
    member: { did: string | null; user: string | null };
}

//  Views (H42): the hub's own folder of them; where someone's list is, and
//  where one tries a view from their device
const ViewsDir = joinPath(dirOf(fileURLToPath(import.meta.url)), '..', 'views');
export const ViewsListPath = '/views.json';
export const ViewTryPath = '/view/try';

//  A view as a list shows it: what it is, what it needs, what it may do
export function viewListing(p: ViewPackage): Record<string, unknown> {
    const m = p.manifest;
    return {
        hash: p.hash,
        url: `${ViewPath}${p.hash}/`,
        name: m.name,
        words: m.words,
        version: m.version,
        ...(m.credit ? { credit: m.credit } : {}),
        ...(m.licence ? { licence: m.licence } : {}),
        view: m.view,
        runtime: m.runtime,
        acts: m.acts,
        ...(m.level ? { level: m.level } : {}),
        bytes: p.bytes,
        source: p.source,
        ...(p.themeCss ? { themeCss: p.themeCss } : {}),
        ...(p.themeProblem ? { themeProblem: p.themeProblem } : {}),
    };
}

export function createSite(deps: SiteDeps): Site {
    const { config, registry, signin } = deps;
    const art = deps.art ?? null;
    const boardArt = deps.boardArt ?? null;
    const boardModels = deps.boardModels ?? null;
    const liveObjects = deps.liveObjects ?? null;
    const log = deps.log ?? (() => {});
    const now = deps.now ?? Date.now;
    const strings = deps.strings ?? Strings.fromDir(LocalesDir);
    //  views anyone made (H42): the hub's own from its views/ folder
    const views =
        deps.views ??
        (() => {
            const v = new ViewPackages({ log });
            v.loadDir(ViewsDir);
            return v;
        })();
    for (const problem of strings.problems) {
        log(`languages: ${problem}`);
    }
    const secure = config.site.publicUrl.startsWith('https://');
    const signinLimit = new Limiter(10, 10 * 60 * 1000, now);
    const changeLimit = new Limiter(10, 60 * 60 * 1000, now);
    //  saving themes, apart: one tries colours a few times (step 5)
    const themeLimit = new Limiter(60, 60 * 60 * 1000, now);
    const profiles = config.space.enabled ? new Profiles(registry.db, () => new Date(now())) : null;
    //  people's own themes, their choices and boards' (design pass step 5)
    const themes = new Themes(registry.db, () => new Date(now()));
    //  voices of one's own (build_voice.md §2e, decision 4.4): Kokoro voice
    //  files from one's nodes and the boards one confirmed, those chosen kept
    const voiceFiles = new VoiceFiles(registry.db, () => new Date(now()));
    //  the voice files |did| may speak in now, none the admin stopped
    const voiceOffers = (did: string): VoiceFileOffer[] =>
        [
            ...(deps.nodeFiles?.voices(did) ?? []),
            ...(presence?.confirmedBoards(did) ?? []).flatMap(b => deps.boardManifests?.voices(b) ?? []),
        ].filter(v => !voiceFiles.stopped(v.sha256));
    //  whether |did| may still speak in |name| (a voice file's)
    const voiceUsable = (did: string) => (name: string) => isFileVoice(name) && voiceOffers(did).some(v => v.sha256 === shaOfVoice(name));
    //  each place's own sound, where the hub has voice (build_voice.md §2f)
    const placeSound = deps.voice && config.space.enabled ? new PlaceSound(registry.db, now) : null;
    //  people whose sound is off: in a place, an owner's places, the hub (§2f)
    const soundBans = deps.voice && config.space.enabled ? new SoundBans(registry.db, now) : null;
    //  people kept out of a place, or of all an owner's places, by its
    //  owners (H48 step 5, sound_bans.ts)
    const entryBans = config.space.enabled ? new EntryBans(registry.db, now) : null;
    //  spectators, who may not build (H48 step 6)
    const buildBans = config.space.enabled ? new BuildBans(registry.db, now) : null;
    //  starting silenced on the whole hub, and the places that let them be
    //  heard (H48 step 6, Resonite's mute ban)
    const softBans = soundBans ? new PlaceBans(registry.db, 'soft', now) : null;
    const heardHere = soundBans ? new PlaceBans(registry.db, 'heard', now) : null;
    //  who agreed to which place's house rules (H48 step 7), and the place
    //  each was last stopped at, for /agree
    const houseRules = config.space.enabled ? new HouseRules(registry.db, now) : null;
    const stoppedAt = new Map<string, string>();
    //  what the hub holds about someone, for them to download (H40)
    const yourData = new YourData(registry.db, now);
    const yourDataLimit = new Limiter(1, 60 * 60 * 1000, now);
    const presence = profiles ? new Presence(registry, config, profiles, deps.directory ?? null, now) : null;
    //  boards' requests and grants (build_access_requests.md)
    const access = deps.access ?? new Access(registry.db, now);
    //  MUD clients' keys (build_mud_clients.md)
    const mudKeys = deps.mudKeys ?? new MudKeys(registry.db, () => new Date(now()));
    //  signed in at the hub, signed in at its boards (build_hub_sign_on.md)
    const signOn = new SignOn(config, now, access, registry.db);
    const reportLimit = new Limiter(30, 60 * 1000, now);
    const chatLimit = new Limiter(30, 60 * 1000, now);
    //  passes into places' voice rooms: one each time someone moves on, so
    //  more than chat's, never a flood
    const voiceLimit = new Limiter(60, 60 * 1000, now);
    //  spoken lines (build_voice.md §2b): as many as chat's typed ones; and
    //  "is speaking (not written down)" once a minute at most
    const saidLimit = new Limiter(30, 60 * 1000, now);
    const unwrittenLimit = new Limiter(1, 60 * 1000, now);
    const chat = presence ? (deps.chat ?? null) : null;
    //  places, and who stands where (H23): someone is in the world while
    //  they are in its chat
    //  the hub's places come from the world store (H36 step 1), which takes
    //  hub.json's the first time
    const worldStore = deps.worldStore ?? (config.space.enabled ? new WorldStore(registry.db, now) : null);
    const worldConfig = worldStore ? worldStore.configFor(config, log) : config;
    const world = chat ? (deps.world ?? new World(worldConfig, now)) : null;
    const abuseLimit = new Limiter(5, 60 * 60 * 1000, now);
    const abuseDayLimit = new Limiter(200, 24 * 60 * 60 * 1000, now);
    const muteLimit = new Limiter(60, 60 * 60 * 1000, now);
    //  live objects used from their pages, by one person in a minute
    const useLimit = new Limiter(30, 60 * 1000, now);
    //  sign-on tickets a BBS redeems in a minute
    const redeemLimit = new Limiter(120, 60 * 1000, now);
    //  where signing in leads
    const home = profiles ? '/me' : '/bbs';
    //  what the site's parts share (site_context.ts): each reads what is
    //  made later through this, when it needs it
    const site: SiteContext = {
        get deps() { return deps; },
        get config() { return config; },
        get registry() { return registry; },
        get signin() { return signin; },
        get art() { return art; },
        get boardArt() { return boardArt; },
        get boardModels() { return boardModels; },
        get liveObjects() { return liveObjects; },
        get log() { return log; },
        get now() { return now; },
        get strings() { return strings; },
        get secure() { return secure; },
        get changeLimit() { return changeLimit; },
        get profiles() { return profiles; },
        get themes() { return themes; },
        get voiceFiles() { return voiceFiles; },
        get voiceOffers() { return voiceOffers; },
        get voiceUsable() { return voiceUsable; },
        get placeSound() { return placeSound; },
        get soundBans() { return soundBans; },
        get entryBans() { return entryBans; },
        get buildBans() { return buildBans; },
        get softBans() { return softBans; },
        get heardHere() { return heardHere; },
        get houseRules() { return houseRules; },
        get stoppedAt() { return stoppedAt; },
        get presence() { return presence; },
        get access() { return access; },
        get mudKeys() { return mudKeys; },
        get signOn() { return signOn; },
        get reportLimit() { return reportLimit; },
        get chatLimit() { return chatLimit; },
        get voiceLimit() { return voiceLimit; },
        get saidLimit() { return saidLimit; },
        get unwrittenLimit() { return unwrittenLimit; },
        get chat() { return chat; },
        get worldStore() { return worldStore; },
        get world() { return world; },
        get buildRights() { return buildRights; },
        get leftLately() { return leftLately; },
        get groups() { return groups; },
        get mobs() { return mobs; },
        get building() { return building; },
        get inSetsNamed() { return inSetsNamed; },
        get boardPlaces() { return boardPlaces; },
        get isAdmin() { return isAdmin; },
        get hubPowers() { return hubPowers; },
        get mayModerate() { return mayModerate; },
        get maySilenceHub() { return maySilenceHub; },
        get live() { return live; },
        get saidLines() { return saidLines; },
        get saidSeq() { return saidSeq; },
        get moderation() { return moderation; },
        get complaintLimit() { return complaintLimit; },
        get abuse() { return abuse; },
        get takesMud() { return takesMud; },
        get adminLog() { return adminLog; },
        get boardHas() { return boardHas; },
        get adminNameOf() { return adminNameOf; },
        get muteLimit() { return muteLimit; },
        get redeemLimit() { return redeemLimit; },
        get send() { return send; },
        get notFound() { return notFound; },
        get pageThemeOf() { return pageThemeOf; },
        get pickable() { return pickable; },
        get redirect() { return redirect; },
        get pictureOf() { return pictureOf; },
        get blockedFrom() { return blockedFrom; },
        get spacePage() { return spacePage; },
        get spoke() { return spoke; },
        get xrpcReplies() { return xrpcReplies; },
        get json() { return json; },
        get reply() { return reply; },
        get nodeAskForm() { return nodeAskForm; },
        get saveLink() { return saveLink; },
        get mudKeysSection() { return mudKeysSection; },
        get signOnHandOff() { return signOnHandOff; },
        get panelFor() { return panelFor; },
        get boardSysop() { return boardSysop; },
        get boardSay() { return boardSay; },
        get moderateCommand() { return moderateCommand; },
        get muteFor() { return muteFor; },
        get reportFrom() { return reportFrom; },
        get chatLabel() { return chatLabel; },
        get peopleInRoom() { return peopleInRoom; },
        get maySetSound() { return maySetSound; },
        get soundView() { return soundView; },
        get setPlaceSound() { return setPlaceSound; },
        get entryBanOf() { return entryBanOf; },
        get mayBeKeptOut() { return mayBeKeptOut; },
        get soundBanOf() { return soundBanOf; },
        get softBanOf() { return softBanOf; },
        get mayLiftBan() { return mayLiftBan; },
        get setSoundBan() { return setSoundBan; },
        get wordsFor() { return wordsFor; },
        get setVoice() { return setVoice; },
        get hubUrl() { return hubUrl; },
        get sendTtf() { return sendTtf; },
        get sendFont() { return sendFont; },
        get footer() { return footer; },
    };
    const {
        send, notFound, pageThemeOf, themesListFor, pickable, viewCookie, viewBack, fromBoardPage, redirect,
        sessionCookie, keptCookie, controlsHeaders, meHeaders, listenHeaders, spaceHeaders, json, reply,
        sendScript, port, hubUrl, sendTermFile, sendTtf, sendFont, footer,
    } = makeReplies(site);
    const { adminGate, adminLog, boardHas, adminNameOf, AdminDone, adminPage, adminDo } = makeAdmin(site);
    const {
        boardPieces, boardModelGroups, bbsTitle, objectPageFor, emblemOf, status, spoke, bbsSite, reportPage,
        directoryPage,
    } = makePublicPages(site);
    const {
        agreementText, landing, accountTooNew, roomRequestsPage, dashboard, registerPage, credentials,
        accountDid,
    } = makeAccountPages(site);
    const {
        pictureOf, lookOf, lookOffers, lookPage, deckPage, profilePage, blockedFrom, spacePage,
    } = makeProfilePages(site);
    const { mayPreview, previewPage, uploadRoom, uploadLook, libraryPage } = makeLibraryPages(site);
    const {
        presenceReport, signOnRedeem, doorFor, doorError, NotThemselves, doorChatToken, doorChatPeople,
        doorMutes, doorAct, doorVoice, doorRoomSound, doorModerate,
    } = makeBoardCalls(site);
    const {
        signOnStart, mudShut, mudUrl, mudPage, nodeSection, nodeAskForm, saveLink, nodeCredentials,
        mudKeysSection, signOnHandOff,
    } = makeSignOnPages(site);
    const {
        adminAct, roomReportsPage, panelFor, roomsOwned, boardSysop, boardSay, roomOwnerAct, moderateCommand,
        volumeFor, muteFor, moveFromLog, reportFrom, chatLabel, chatPeople, peopleInRoom, chatPage,
    } = makeCare(site);
    const {
        maySetSound, soundView, tellSound, setPlaceSound, entryBanOf, rulesFirst, agreeToRules, elsewhereOf,
        mayBeKeptOut, soundBanOf, softBanOf, spectatorIn, mayLiftBan, soundBanState, placesData, everyoneData,
        setSoundBan,
    } = makePlaceSound(site);
    const { voiceMayStay, voicePass, voiceNear, wordsFor, voiceSaid, setVoice, chatToken } = makeVoice(site);
    //  who may build where (build_rights.ts, H36 step 2)
    let buildRights: BuildRights | null = null;
    //  where people stood, kept across a restart (standings.ts)
    const standings = world ? new Standings(registry.db, world, now) : null;
    registry.closing.push(() => standings?.write());
    //  who left the common space lately, and from where, for the Everyone
    //  page (places_page.ts): the last hour's, the newest kept
    const leftLately = new Map<string, { at: number; place: string }>();
    world?.onMove(m => {
        if (m.to) {
            leftLately.delete(m.did);
            return;
        }
        if (m.from) {
            leftLately.delete(m.did);
            leftLately.set(m.did, { at: now(), place: m.from.place });
            for (const [did, l] of leftLately) {
                if (leftLately.size <= MaxLeftLately && now() - l.at < LeftLatelyMs) {
                    break;
                }
                leftLately.delete(did);
            }
        }
    });
    if (chat && world) {
        chat.rooms = [...world.places.map(p => p.room), ...world.channels.map(c => c.room)];
        world.onMove(m => {
            const from = m.from ? (world.place(m.from.place)?.room ?? null) : null;
            const to = m.to ? (world.place(m.to.place)?.room ?? null) : null;
            //  arriving and leaving are their own JOIN and closing
            if (m.from && m.to) {
                chat.relocate(m.did, from, to);
            }
        });
    }
    chat?.bind({
        mayJoin: did => !!presence?.mayChat(did),
        sessionValid: session => !!signin.session(session),
        roomsFor: did => world?.roomsFor(did) ?? [config.space.chat.room],
        arrivalRoom: did =>
            world ? (world.roomOf(did) ?? world.place(world.arrival(did).place)!.room) : config.space.chat.room,
        entered: did => {
            world?.enter(did);
            building?.arrived(did);
        },
        left: did => world?.leave(did),
    });
    //  mobs (build_mobs.md): live objects that move, in the places
    const groups = deps.groups ?? new Groups({ db: registry.db, config, now });
    if (worldStore) {
        buildRights = new BuildRights({ store: worldStore, config, inAny: (p, sets) => groups.inAny(p, sets), isAdmin: did => isAdmin(did) });
    }
    //  how someone in the world is shown, if they are
    const shownAs = (did: string): string | null => {
        const profile = profiles?.get(did);
        if (!profile?.presence || !presence?.mayChat(did)) {
            return null;
        }
        return profile.handle ? `@${profile.handle}` : did;
    };
    const mobs =
        world && liveObjects
            ? new Mobs({
                  config,
                  world,
                  objects: () => liveObjects.deps.objects.objects(),
                  still: () => liveObjects.deps.objects.resting().map(r => r.object),
                  labelOf: shownAs,
                  things: place => {
                      const leaves = registry
                          .list()
                          .filter(b => 'active' === b.state && place === world.standsIn(b.name))
                          .map(b => ({ id: `leaf:${b.name}`, kind: 'leaf' as const, name: b.name }));
                      const objects = liveObjects.deps.objects
                          .objects()
                          .filter(o => !o.mob && place === world.standsIn(o.bbs))
                          .map(o => ({ id: mobId(o), kind: 'object' as const, name: o.title }));
                      return [...leaves, ...objects];
                  },
                  keeperOf: bbs => registry.get(bbs)?.sysopDid ?? null,
                  inSets: (did, sets) => inSetsNamed(did, sets),
                  granted: (place, o) => access.mobMay(place, o.bbs, o.rkey),
                  file: joinPath(liveObjects.dir, 'mobs.json'),
                  now,
                  log,
              })
            : null;
    //  Each board object and mob an instance in the world store (H36 step 1):
    //  a mob at its home, anything else where its board stands,
    //  each with an id that lasts. One gone for an hour, once the hub has
    //  been up that long (so objects still loading after a start don't go),
    //  is taken away
    if (world && worldStore && liveObjects) {
        const started = now();
        const seen = new Map<string, number>();
        const placeThings = () => {
            try {
                for (const o of liveObjects.entities()) {
                    const home = o.mob?.home;
                    const place = home && world.place(home) ? home : o.owner.startsWith('leaf:') ? world.standsIn(o.owner.slice(5)) : world.entry.id;
                    worldStore.ensure(o.id, o.record, place, { kind: o.mob ? 'mob' : 'object' }, 'hub');
                    seen.set(o.id, now());
                }
                if (now() - started >= 60 * 60_000) {
                    for (const i of worldStore.instances().filter(i => i.key?.startsWith('object:'))) {
                        if (now() - (seen.get(i.key!) ?? started) >= 60 * 60_000) {
                            worldStore.remove(i.key!, 'hub', 'its board no longer has it');
                        }
                    }
                }
            } catch (e) {
                log(`world: placing things: ${(e as Error).message}`);
            }
        };
        setTimeout(placeThings, 60_000).unref();
        setInterval(placeThings, 5 * 60_000).unref();
    }
    //  building in text (building.ts, H36 step 3a): in the hub's own places,
    //  by their builders, published at once; built things can be walked up
    //  to and faced as anything else
    //  the stations each room has on offer (stations.ts): nodes' stations,
    //  from the sites the hub last read of each, where their rooms let them
    //  (read again at most every few seconds: the live model asks each tick)
    let stationsRead: { at: number; map: Map<string, RoomStation[]> } | null = null;
    const stationsNow = (): Map<string, RoomStation[]> => {
        const at = Date.now();
        if (!stationsRead || at - stationsRead.at > 3000) {
            stationsRead = { at, map: readStations() };
        }
        return stationsRead.map;
    };
    const readStations = (): Map<string, RoomStation[]> =>
        world && deps.nodeFiles
            ? stationsByZone({
                  config,
                  nodes: () => registry.leaves('node'),
                  sites: node => deps.nodeFiles!.sites(node),
                  place: id => world.place(id),
                  whereIs: did => world.where.get(did)?.place ?? null,
              })
            : new Map();
    //  screens whose programs run on nodes, followed as they change
    const nodeScreens = deps.nodeFiles
        ? new NodeScreens({
              files: deps.nodeFiles,
              registry,
              log,
              //  a node's screens in rooms someone is in, which alone run
              ...(world
                  ? {
                        watched: (node: string) =>
                            [...screensNow()]
                                .filter(([zone]) => world.anyoneIn(zone.replace(/^zone:/, '')))
                                .flatMap(([, list]) => list.filter(s => s.node === `leaf:${node}`).map(s => s.name)),
                    }
                  : {}),
              changed: () => {
                  screensRead = null;
                  live?.poke();
              },
          })
        : null;
    if (nodeScreens) {
        setInterval(() => nodeScreens.tick(), 5000).unref();
        world?.onMove(m => {
            if (m.to?.place !== m.from?.place) {
                nodeScreens.roomsChanged();
            }
        });
    }
    //  and the screens nodes offer, likewise
    let screensRead: { at: number; map: Map<string, RoomScreen[]> } | null = null;
    const screensNow = (): Map<string, RoomScreen[]> => {
        const at = Date.now();
        if (!screensRead || at - screensRead.at > 3000) {
            screensRead = {
                at,
                map:
                    world && deps.nodeFiles
                        ? screensByZone({
                              run: (node, screen) => nodeScreens?.run(node, screen),
                              config,
                              nodes: () => registry.leaves('node'),
                              sites: node => deps.nodeFiles!.sites(node),
                              place: id => world.place(id),
                              whereIs: did => world.where.get(did)?.place ?? null,
                          })
                        : new Map(),
            };
        }
        return screensRead.map;
    };
    //  A place's node interface in words (resource_node.md §1.2), for the
    //  text views: each node with anything there, what it drives and how
    //  busy, what it offers; worked out from the hub's own records, how
    //  busy each link is from the live model where it has it
    const nodeStats = new NodeStats();
    const BusyWords = ['idle', 'a little busy', 'busy', 'very busy', 'streaming'];
    const WorkWords = ['', 'lightly', 'steadily', 'hard', 'flat out'];
    const nodeInterfaceText = (place: string): string => {
        const zone = `zone:${place}`;
        const stations = stationsNow().get(zone) ?? [];
        const screens = screensNow().get(zone) ?? [];
        const things = [...(building?.entities() ?? []), ...((liveObjects?.entities() ?? []) as unknown as Entity[])].filter(e => (e as { zone?: string }).zone === zone);
        const links = linksOf([{ id: zone, type: 'zone', stations, screens } as unknown as Entity, ...(things as unknown as Entity[])]);
        if (!links.length && !stations.length && !screens.length) {
            return '';
        }
        const busy = new Map((live?.state.links ?? []).map(l => [l.id, l.busy ?? 0]));
        const title = (id: string) => (things.find(t => t.id === id) as { title?: string } | undefined)?.title ?? id;
        const nodeName = (n: string) =>
            'hub' === n ? 'The hub' : n === `leaf:${config.nodes.hubNode}` ? `${n.slice(5)}, the hub's own node` : n.replace(/^leaf:/, '');
        const byNode = new Map<string, string[]>();
        const add = (n: string, line: string) => byNode.set(n, [...(byNode.get(n) ?? []), line]);
        for (const l of links) {
            const thing = things.find(t => t.id === l.from) as { player?: string; on?: boolean; tuned?: string; screen?: string } | undefined;
            let line = title(l.from);
            if ('terminal' === l.kind) {
                line += ' (a node terminal)';
            } else if (thing?.player) {
                const st = stations.find(s => s.id === thing.tuned);
                line += thing.on && st && st.node === l.node ? ` (a radio, playing ${st.name}${st.playing ? `: ${st.playing}` : ''})` : ` (a radio${thing.on ? '' : ', off'}, which can play its stations)`;
            } else if ('node' === thing?.screen) {
                const sc = screens.find(s => s.node === l.node);
                const shows = sc?.values?.show ? `, showing "${sc.values.show}"` : '';
                const work = l.compute ? `, its program working ${WorkWords[l.compute]} (${l.rate ?? 0} steps a minute)` : '';
                line += ` (a screen${shows}${sc?.values?.line ? `; ${sc.values.line.toLowerCase()}` : ''}${work})`;
            } else {
                line += ` (${BusyWords[busy.get(l.id) ?? l.busy ?? 0]})`;
            }
            for (const n of l.nodes ?? (l.node ? [l.node] : [])) {
                add(n, line);
            }
        }
        for (const s of stations) {
            add(s.node, `offers the station ${s.name}${s.tracks ? ` (${s.tracks.length} tracks of its own)` : ''}`);
        }
        for (const s of screens) {
            add(s.node, `offers the screen ${s.name}`);
        }
        const nodes = [...byNode.keys()];
        return [
            `The node interface here joins ${nodes.length} ${1 === nodes.length ? 'node' : 'nodes'}.`,
            ...nodes.map(n => `${nodeName(n)}: ${[...new Set(byNode.get(n))].join('; ')}.`),
            ...nodeTotals(place).map(t => `Totals: ${t}`),
        ].join('\n');
    };
    //  A file shared with |did| sent to their own node's inbox
    const copyFile = async (did: string, file: string): Promise<{ ok: boolean; said: string }> =>
        deps.nodeFiles ? deps.nodeFiles.copy(did, file) : { ok: false, said: "Copying to your node isn't on here." };
    //  What the nodes of those in a place (and the hub's own node) share
    //  with |did|, in words, for the text views
    const sharedFilesText = (did: string, place: string): string => {
        if (!deps.nodeFiles || !world) {
            return '';
        }
        const owners = new Set<string>();
        for (const [d, s] of world.where) {
            if (s.place === place && d !== did) {
                owners.add(d);
            }
        }
        const hubNode = config.nodes.hubNode ? registry.leaves('node').find(n => n.name === config.nodes.hubNode) : undefined;
        if (hubNode) {
            owners.add(hubNode.sysopDid);
        }
        const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${Math.round(n / 104857.6) / 10} MB`);
        const lines: string[] = [];
        for (const owner of owners) {
            const files = deps.nodeFiles.sharedWith(did, owner).filter(f => !f.path.startsWith('@'));
            const byNode = new Map<string, typeof files>();
            files.forEach(f => byNode.set(f.node, [...(byNode.get(f.node) ?? []), f]));
            for (const [node, list] of byNode) {
                const who = node === config.nodes.hubNode ? "the hub's own node" : `${profiles?.get(owner)?.handle ? '@' + profiles.get(owner)!.handle : owner}'s node ${node}`;
                lines.push(`From ${who}: ${list.slice(0, 30).map(f => `${f.path} (${f.form}, ${size(f.size)})`).join('; ')}${list.length > 30 ? `; and ${list.length - 30} more` : ''}.`);
            }
        }
        return lines.join('\n');
    };
    //  A node terminal's drives for someone using it (resource_node.md §1.2,
    //  step 1), as data for its panel and in words for the text views
    const terminals = deps.nodeFiles
        ? new NodeTerminals({
              nodeFiles: deps.nodeFiles,
              leaves: () => registry.leaves(),
              hubNode: config.nodes.hubNode ?? null,
              placeOf: did => world?.where.get(did)?.place ?? null,
              thingsIn: zone => [...(building?.entities() ?? []), ...((liveObjects?.entities() ?? []) as unknown as Entity[])].filter(e => (e as { zone?: string }).zone === zone) as unknown as Entity[],
              zone: zone => ({ id: zone, type: 'zone', stations: stationsNow().get(zone) ?? [], screens: screensNow().get(zone) ?? [] }) as unknown as Entity,
              ...(deps.hubLooks
                  ? { library: () => libraryFiles(deps.galleries?.list() ?? [], deps.hubLooks!.library(), deps.hubLooks!.offered(), deps.lookBlocked ?? undefined) }
                  : {}),
          })
        : null;
    const terminalView = (did: string, thing: string): TerminalView | string => (terminals ? terminals.view(did, thing) : "Node terminals aren't on here.");
    const terminalText = (did: string, thing: string): string => (terminals ? terminals.text(did, thing) : "Node terminals aren't on here.");
    //  Each node's totals for a place: what it sent there through the hub,
    //  and its programs' work there (never what passed or what they computed)
    const nodeTotals = (place: string): string[] => {
        const zone = `zone:${place}`;
        const out: string[] = [];
        const nodes = new Set([...(stationsNow().get(zone) ?? []).map(s => s.node), ...(screensNow().get(zone) ?? []).map(s => s.node)]);
        for (const n of nodes) {
            const parts: string[] = [];
            const sent = nodeStats.of(n, zone);
            if (sent.total) {
                parts.push(`sent ${bytesWords(sent.hour)} to this room in the last hour, ${bytesWords(sent.total)} since the hub started`);
            }
            for (const s of (screensNow().get(zone) ?? []).filter(x => x.node === n)) {
                const run = nodeScreens?.run(n.replace(/^leaf:/, ''), s.name);
                if (run?.compute.totalSteps) {
                    const fuel = run.compute.totalFuel ?? 0;
                    parts.push(`its screen ${s.name}'s program has run ${run.compute.totalSteps} steps (${fuel >= 1e6 ? `${Math.round(fuel / 1e5) / 10} million` : fuel} fuel) since its node started, ${run.compute.steps} in the last minute`);
                }
            }
            if (parts.length) {
                out.push(`${n === `leaf:${config.nodes.hubNode}` ? `${n.slice(5)}, the hub's own node` : n.replace(/^leaf:/, '')}: ${parts.join('; ')}.`);
            }
        }
        return out;
    };
    let building: Building | null = null;
    if (world && worldStore && buildRights) {
        building = new Building({
            config,
            store: worldStore,
            rights: buildRights,
            //  spectators (H48 step 6)
            spectator: (did, placeId) => spectatorIn(did, placeId),
            //  house rules agreed to (step 7)
            agree: did => agreeToRules(did),
            world,
            strings,
            now,
            log,
            ...(deps.at ? { resolveHandle: (h: string) => deps.at!.resolveHandle(h) } : {}),
            changed: () => live?.poke(),
            drafts: new Drafts(registry.db, now),
            tell: (did, line) => live?.tellEach(did, line),
            building: (did, state) => live?.building(did, state),
            nameOf: did => (profiles?.get(did)?.handle ? `@${profiles.get(did)!.handle}` : did),
            //  the hub's library (looks step c): reviewed variants to choose
            //  from, and a builder's own uploads; one withdrawn is still worn
            //  where it was chosen, nothing blocked offered
            //  (in the galleries' order where they list them, H47)
            ...(deps.hubLooks ? libraryOf(deps.hubLooks, deps.lookBlocked ?? undefined, () => galleryNameOrder(deps.galleries?.list() ?? [])) : {}),
            uploads: did => uploadRoom(did),
            stations: place => (stationsNow().get(`zone:${place}`) ?? []).map(s => ({ id: s.id, name: s.name })),
            nodeInterface: place => nodeInterfaceText(place),
            sharedFiles: (did, place) => sharedFilesText(did, place),
            terminalFiles: (did, thing) => terminalText(did, thing),
            copyFile: (did, file) => copyFile(did, file),
        });
        //  things left away from home go home after a day; what someone
        //  held before a restart is put down (carrying, step 10a)
        const sweep = () => {
            try {
                building?.sweep();
            } catch (e) {
                log(`building: sweeping carried things: ${(e as Error).message}`);
            }
        };
        setTimeout(sweep, 60_000).unref();
        setInterval(sweep, 60_000).unref();
    }
    if (liveObjects) {
        liveObjects.mobs = mobs;
        //  an object runs while anyone is in its room: a board's, where
        //  its board stands (live.ts); a mob always runs
        if (world) {
            //  (or in a room with a thing that holds it: a chess table elsewhere)
            liveObjects.watched = o =>
                world.anyoneIn(world.standsIn(o.bbs)) || !!worldStore?.instances().some(i => i.data.game === mobId(o) && world.anyoneIn(i.place));
            world.onMove(m => {
                if (m.to?.place !== m.from?.place) {
                    liveObjects.roomsChanged();
                }
            });
        }
    }
    //  where things stand (space.ts): each board in its place, as the
    //  live model shows them; a mob where it is; an object by its board
    if (world) {
        world.boards = () =>
            registry
                .list()
                .filter(b => 'active' === b.state && !!presence?.ratingAllowed(b))
                .map(b => b.name);
        world.boardsIn = place => (world.place(place)?.owner ? [] : world.boards()).filter(b => place === world.standsIn(b));
        world.thingAt = (id, place) => {
            //  a thing builders made (building.ts)
            if (id.startsWith('built:')) {
                return building?.pointOf(id) ?? null;
            }
            const mob = mobs?.positionOf(id, place);
            if (mob) {
                return mob;
            }
            const o = liveObjects?.deps.objects.objects().find(x => !x.mob && mobId(x) === id);
            return o ? objectSpot(o, place) : null;
        };
        //  A board's object: where the 3D view draws it (space_3d.js
        //  syncBoards), the first three by id on posts beside the board's
        //  stand, 1.7 m to its right and a metre apart, facing the place's
        //  middle; a step before its post (a chessboard's table, H49). Others
        //  at the board itself
        const objectSpot = (o: { bbs: string; did: string; rkey: string; mob?: unknown }, place: string): Point | null => {
            const s = world.layout(place)?.spots[`leaf:${o.bbs}`];
            if (!s) {
                return null;
            }
            const ids = (liveObjects?.deps.objects.objects() ?? [])
                .filter(x => !x.mob && x.bbs === o.bbs)
                .map(x => mobId(x))
                .sort();
            const i = ids.indexOf(mobId(o));
            if (i < 0 || i > 2) {
                return s;
            }
            const a = Math.atan2(-s.x, -s.z);
            const [lx, lz] = [1.7 + i, 0.65];
            return { x: s.x + Math.cos(a) * lx + Math.sin(a) * lz, y: s.y, z: s.z - Math.sin(a) * lx + Math.cos(a) * lz };
        };
    }
    const moderators: GroupSet[] = [parseSet('group:moderators')];
    //  whether someone is in any of the sets a setting or record names
    //  (build_groups.md); one that no longer parses names no one
    function inSetsNamed(did: string, sets: readonly string[]): boolean {
        return groups.inAny(
            { did },
            sets.flatMap(text => {
                try {
                    return [parseSet(text)];
                } catch {
                    return [];
                }
            })
        );
    }
    //  whether someone looks after a mob: its record's handlers, or the
    //  hub's moderators (its keeper always may, as its owner)
    const mayHandle = (id: string, did: string): boolean => {
        const o = mobs?.byId(id);
        if (!o?.mob) {
            return false;
        }
        const sets = o.mob.handlers.flatMap(h => {
            try {
                return [parseSet(h)];
            } catch {
                return [];
            }
        });
        return groups.inAny({ did }, [...sets, ...moderators]);
    };
    //  Boards' rooms (build_board_places.md): hosted as the world's places,
    //  open to everyone once an admin's say-so, the board's being online
    //  (unless the hub keeps them open without it) and the hub holding its
    //  chat room allow; to the hub's admins first, to look round
    const boardPlaces = deps.boardPlaces ?? null;
    //  (nobody, through a board: groups.ts, through_board.ts)
    const isAdmin = (did: string) => groups.inAny({ did }, moderators);
    //  what someone may do on the whole hub (hub_powers.ts, H48 step 3):
    //  the admins everything; those hub.json's space.moderation.hubWide
    //  names (by default the moderators' group) what it gives them
    const hubPowers = (did: string): HubPowers | null =>
        boardActedThrough(did) ? null : isAdmin(did) ? AdminPowers : powersOf(config.space.moderation?.hubWide ?? defaultHubWide(config.admins.moderators), sets => inSetsNamed(did, sets));
    //  the hub's admins and those below them with any of it (build_voice.md
    //  §2f, part 5): the All places and Everyone pages
    const mayModerate = (did: string) => !!hubPowers(did);
    //  whose sound they may turn off on the whole hub, and any place's sound
    const maySilenceHub = (did: string) => undefined !== hubPowers(did)?.silence;
    //  the hub's admins may always join the common space
    if (presence) {
        presence.isAdmin = isAdmin;
    }
    let boardTimer: ReturnType<typeof setInterval> | null = null;
    //  makes MUDs' entrances again from the registry, once the world is up
    let mudEntrances = (): void => {};
    if (world && boardPlaces) {
        const held = (room: string) => !chat || chat.holds(room);
        const roomOpen = (placeId: string): boolean => {
            const p = world.place(placeId);
            if (!p?.owner) {
                return true;
            }
            //  a MUD's entrance (build_headed_leaves.md): open while the MUD
            //  is active, offline or not (its portal says so), rated as any
            //  system is
            const system = registry.system(p.owner);
            if ('mud' === system?.kind) {
                return 'active' === system.state && (!presence || presence.ratingAllowed(system)) && held(p.room);
            }
            const setting = boardPlaces.setting(p.owner);
            const bbs = registry.get(p.owner);
            return (
                !!setting &&
                !!bbs &&
                boardPlaces.isOpen(placeId) &&
                (setting.whileOffline || bbs.connected) &&
                //  rated as its listing is: shown only where it may be
                (!presence || presence.ratingAllowed(bbs)) &&
                held(p.room)
            );
        };
        world.isOpen = roomOpen;
        world.mayEnter = (did, placeId) => {
            const p = world.place(placeId);
            if (isAdmin(did) && (!p?.owner || held(p.room))) {
                return null;
            }
            //  kept out by its board's sysop
            if (p?.owner && boardPlaces.blocked(p.owner, did)) {
                return `You've been asked to keep out of ${p.owner}'s rooms.`;
            }
            //  a room open only to those its board names (but its sysop)
            const enter = p?.owner ? boardPlaces.shown(placeId)?.enter : undefined;
            if (p?.owner && enter?.length && !boardSysop(did, p.owner) && !inSetsNamed(did, enter)) {
                return `${p.title} is open only to those ${p.owner} names.`;
            }
            if (!p?.owner || roomOpen(placeId)) {
                return null;
            }
            if (!held(p.room)) {
                return 'That door is still opening: try again in a moment.';
            }
            if (boardPlaces.isOpen(placeId) && !registry.get(p.owner)?.connected) {
                return `That door is shut while ${p.owner} is offline.`;
            }
            return 'That door is shut.';
        };
        world.onPlaces(() => chat?.setRooms([...world.places.map(p => p.room), ...world.channels.map(c => c.room)]));
        //  whoever may not be in a room now goes out
        const enforce = () => {
            for (const p of world.places) {
                if (p.owner && !roomOpen(p.id)) {
                    world.clear(p.id, did => isAdmin(did) && held(p.room));
                }
            }
        };
        const sync = (bbs: string) => {
            //  a MUD's entrance is the hub's own (its door moved, say)
            if ('mud' === registry.system(bbs)?.kind) {
                return mudEntrances();
            }
            //  each as last let open while a change to it waits
            const rooms = boardPlaces.shownOf(bbs).filter(r => 'refused' !== boardPlaces.statusOf(placeIdOf(bbs, r.id)));
            const host = boardPlaces.doorOf(bbs) ?? world.standsIn(bbs);
            //  its door, an instance in the world store, where it opens from
            if (rooms.length) {
                worldStore?.ensure(`door:${bbs}`, `board:${bbs}`, host, { kind: 'door' }, 'hub');
            }
            world.setBoard(bbs, boardPlacesOf(rooms, host), host, rooms.find(r => r.door)?.door ?? null);
            enforce();
        };
        for (const b of boardPlaces.boards()) {
            sync(b);
        }
        boardPlaces.onChange(sync);
        //  MUDs' entrances (build_headed_leaves.md, decision 3): made by the
        //  hub from the registry, and made again when one changes there
        //  (hubctl changes it from another process, so it's looked at again
        //  with the rooms' enforcing)
        const entrances = new Map<string, string>();
        const syncMuds = () => {
            const now = new Map<string, { place: Place; host: string }>();
            for (const m of registry.systems().filter(b => 'mud' === b.kind && 'active' === b.state)) {
                const e = registry.entrance(m.name);
                if (e) {
                    const host = boardPlaces.doorOf(m.name) ?? world.standsIn(m.name);
                    now.set(m.name, { place: entrancePlace(e, host), host });
                }
            }
            for (const name of [...entrances.keys()].filter(n => !now.has(n))) {
                entrances.delete(name);
                worldStore?.remove(`door:${name}`, 'hub', `${name}'s entrance closed`);
                world.setBoard(name, [], null, null);
            }
            for (const [name, { place, host }] of now) {
                const said = JSON.stringify(place);
                if (entrances.get(name) !== said) {
                    entrances.set(name, said);
                    worldStore?.ensure(`door:${name}`, `board:${name}`, host, { kind: 'door' }, 'hub');
                    world.setBoard(name, [place], host, name);
                }
            }
        };
        syncMuds();
        mudEntrances = syncMuds;
        boardTimer = setInterval(() => {
            syncMuds();
            enforce();
        }, 30_000);
        boardTimer.unref();
    }
    //  places dug in drafts (building.ts, private copies): shut, as a
    //  board's closed room is, to all but their builder and those they
    //  share the draft with, who go in by ways out only they have
    if (world && building) {
        const b = building;
        const open = world.isOpen;
        const enter = world.mayEnter;
        world.isOpen = placeId => !world.place(placeId)?.draftOf && open(placeId);
        world.mayEnter = (did, placeId) =>
            world.place(placeId)?.draftOf
                ? b.maySee(did, placeId)
                    ? null
                    : "That place is in someone's draft: only they and those they share it with can go in."
                : enter(did, placeId);
        world.ownExits = (did, placeId) => b.ownExits(did, placeId);
        //  the drafts' places, kept across a restart
        if (b.deps.drafts?.all().some(d => Object.keys(d.places ?? {}).length)) {
            b.reload();
        }
    }
    //  kept out of a place by its owners (H48 step 5): never the entryway,
    //  never the hub's admins or moderators
    if (world && entryBans) {
        const enter = world.mayEnter;
        world.mayEnter = (did, placeId) => {
            const b = mayBeKeptOut(did) ? entryBanOf(did, placeId) : null;
            return b ? entryBanText(b, world.place(placeId)?.title ?? placeId) : (enter(did, placeId) ?? rulesFirst(did, placeId));
        };
    }
    //  An admin's say on a board's room, from hubctl world: approve,
    //  refuse, suspend, restore; logged, as moderators' acts are
    const roomSay = (placeId: string, say: string): void => {
        const status: Record<string, RoomStatus> = {
            approve: 'open',
            restore: 'open',
            refuse: 'refused',
            suspend: 'suspended',
        };
        const why = status[say] && boardPlaces ? boardPlaces.setStatus(placeId, status[say]!) : `no such say: ${say}`;
        log(`board places: the admin's ${say} of ${placeId}${why ? `: not done: ${why}` : ''}`);
    };
    //  What the hub does for a mob's handlers (build_mobs.md §9): home, go
    //  PLACE, reset. Returns why not, or null when done
    const handleMob = (id: string, action: string, args: Record<string, unknown>, by: string): string | null => {
        const o = mobs?.byId(id);
        if (!o?.mob || !mobs || !world) {
            return "There's nothing like that here.";
        }
        if ('home' === action || 'reset' === action) {
            const why = mobs.goTo(o, o.mob.home, null, by);
            if (why) {
                return `${o.title} can't go home: ${why}.`;
            }
            if ('reset' === action) {
                liveObjects?.reset(o);
            }
            log(`mobs: ${by} ${'home' === action ? 'sent home' : 'reset'} ${o.bbs}'s ${o.title}`);
            return null;
        }
        const said = String(args.place ?? '').trim().toLowerCase();
        const place =
            world.places.find(p => p.id === said || p.title.toLowerCase() === said) ??
            world.places.find(p => p.title.toLowerCase().replace(/^the /, '').startsWith(said.replace(/^the /, '')));
        if (!said || !place) {
            return `There's no place called ${said.slice(0, 40) || 'that'}.`;
        }
        const why = mobs.goTo(o, place.id, null, by);
        if (why) {
            return `${o.title} can't go there: ${why}.`;
        }
        log(`mobs: ${by} sent ${o.bbs}'s ${o.title} to ${place.id}`);
        return null;
    };
    const live =
        presence && profiles && config.space.live.enabled
            ? new Live(
                  {
                      config,
                      registry,
                      presence,
                      profiles,
                      directory: deps.directory ?? null,
                      chat,
                      webterm: !!deps.webterm,
                      signOn: bbs => signOn.offers(bbs),
                      mudClients: (bbs, portal) => takesMud(bbs) && registry.mudRoutes(bbs).includes(portal),
                      looks: deps.worldLooks ?? null,
                      personLookOf: did => lookOf(did),
                      personDeckOf: did => deps.worldLooks?.personDeck(profiles?.get(did)?.deckFrom ?? null),
                      soundOf: place => placeSound?.of(place) ?? null,
                      emblemOf: bbs => {
                          const emblem = emblemOf(bbs);
                          return emblem
                              ? {
                                    url: emblem.item.thumb.url,
                                    width: emblem.item.thumb.width,
                                    height: emblem.item.thumb.height,
                                    label: emblem.item.description.short || emblem.item.name,
                                }
                              : null;
                      },
                      pictureOf: did => pictureOf(did),
                      portraitOf: (bbs, member) => deps.memberAssets?.portrait(bbs, member, true) ?? null,
                      objects: () => liveObjects?.entities() ?? [],
                      stations: stationsNow,
                      screens: screensNow,
                      built: () => building?.entities() ?? [],
                      orbits: deps.orbits ? { summary: () => deps.orbits!.summary(), words: (name: string) => deps.orbits!.words(name) } : undefined,
                      epic: deps.epic ? { summary: () => deps.epic!.summary() } : undefined,
                      build: building
                          ? (did, text, accept) => {
                                const first = accept?.split(',')[0]?.split(';')[0]?.trim();
                                return building!.say(did, text, strings.choose([], accept), unitSystemOf(first || Source));
                            }
                          : undefined,
                      commands: building ? accept => building!.commands(strings.choose([], accept)) : undefined,
                      edit: building
                          ? (did, op, accept) => {
                                const first = accept?.split(',')[0]?.split(';')[0]?.trim();
                                return building!.edit(did, op, strings.choose([], accept), unitSystemOf(first || Source));
                            }
                          : undefined,
                      editing: building ? () => building!.capabilities() : undefined,
                      buildingOf: building ? (did, accept) => building!.buildingOf(did, strings.choose([], accept)) : undefined,
                      streamsGone: building ? did => building!.streamsGone(did) : undefined,
                      overlay: building ? (actor, state) => building!.overlay(actor, state) : undefined,
                      drafting: building ? did => building!.drafting(did) : undefined,
                      maySee: building ? (did, place) => building!.maySee(did, place) : undefined,
                      world,
                      mobs,
                      mayHandle,
                      admin: isAdmin,
                      //  those an object's record names for an action; its
                      //  board's sysop always may
                      mayListed: (id, action, did) => {
                          const o = liveObjects?.deps.objects.objects().find(x => mobId(x) === id);
                          const sets = o?.who?.[action];
                          return (
                              !!o &&
                              ((registry.get(o.bbs)?.sysopDid === did && (boardActedThrough(did) ?? o.bbs) === o.bbs) || (!!sets && inSetsNamed(did, sets)))
                          );
                      },
                      act: async (id, action, args, by) => {
                          if (MobActionNames.has(action) && mobs?.byId(id)) {
                              return handleMob(id, action, args, by.label);
                          }
                          const object = liveObjects?.byId(id);
                          return object && liveObjects
                              ? liveObjects.use(object, action, args, by)
                              : "There's nothing like that here.";
                      },
                  },
                  { sessionValid: session => !!signin.session(session) },
                  log,
                  now
              )
            : null;
    if (chat && live) {
        chat.onChange = () => live.poke();
    }
    //  Typed lines spoken (build_voice.md §2e): a line said in a place's room
    //  (not an emote, nor a line already said aloud), by someone who may be
    //  heard there, goes to the browsers of those standing there, in the
    //  speaker's voice, where the hub has Kokoro installed
    //  the last of them, for the listening page, which asks every few
    //  seconds rather than holding a stream: numbered, a minute at most
    const saidLines: { seq: number; at: number; place: string; did: string; text: string; voice: SpeechVoice }[] = [];
    let saidSeq = 0;
    if (chat && world && deps.voice && deps.voiceWords && profiles) {
        const words = deps.voiceWords;
        chat.onHeard?.(m => {
            if (!m.did || !m.room || m.text.startsWith('\x01') || !m.text.trim()) {
                return;
            }
            const place = world.places.find(p => p.room.toLowerCase() === m.room);
            if (!place || placeSound?.of(place.id)?.off || soundBanOf(m.did, place.id)) {
                return;
            }
            const installed = words.speech().voices;
            const voice = speakingVoice(m.did, profiles.voice(m.did).as, installed, voiceUsable(m.did));
            if (voice) {
                const text = Array.from(plain(m.text)).slice(0, MaxSpoken).join('');
                live?.said(m.did, place.id, text, voice);
                saidLines.push({ seq: ++saidSeq, at: now(), place: place.id, did: m.did, text, voice });
                while (saidLines.length && (saidLines.length > MaxSaidKept || now() - saidLines[0]!.at > SaidKeptMs)) {
                    saidLines.shift();
                }
            }
        });
    }
    if (deps.pictures && live) {
        deps.pictures.onChange = () => live.poke();
    }
    if (deps.orbits && live) {
        deps.orbits.onChange = () => live.poke();
    }
    if (deps.epic && live) {
        deps.epic.onChange = () => live.poke();
    }
    if (deps.memberAssets && live) {
        deps.memberAssets.onChange = () => live.poke();
    }
    if (liveObjects && live) {
        liveObjects.onChange = () => live.poke();
    }
    //  A player's seat at a game (the owner's, 2026-12-21): sitting in one
    //  takes its side's seat at the game (its program's sit, checked as if
    //  asked for: before the game starts, and while the seat is free),
    //  standing up gives it back (its stand: not once the game is going).
    //  What the game refuses on sitting is told to the one who sat
    if (live && world && worldStore) {
        const playsAt = (thing: string | undefined) => (thing && !thing.startsWith('furniture:') ? playsOf((worldStore.byId(thing)?.data ?? {}) as Record<string, unknown>) : null);
        world.onMove(m => {
            const was = m.from?.seat?.thing;
            const is = m.to?.seat?.thing;
            if (was === is) {
                return;
            }
            const left = playsAt(was);
            const took = playsAt(is);
            const did = m.did;
            if (left && left.game !== took?.game) {
                void live.use(did, live.actorOf(did), left.game, 'stand', {}).catch(() => null);
            }
            if (took) {
                void live
                    .use(did, live.actorOf(did), took.game, 'sit', { side: took.side })
                    .then(refused => {
                        if (refused) {
                            live.tellEach(did, () => refused);
                        }
                    })
                    .catch(() => null);
            }
        });
    }
    const moderation = presence?.moderation ?? null;
    //  reports, and mutes, one person may make in an hour
    const complaintLimit = new Limiter(5, 60 * 60 * 1000, now);
    //  abuse reports: anyone may send them, so a few an hour from one
    //  address, and a ceiling for the whole hub in a day
    const abuse = new AbuseReports(registry.db, now);
    //  Whether |name| takes MUD clients through the gate: a board hub.json
    //  or a grant lets, or a MUD of its own, by being one, while the gate
    //  is on (build_headed_leaves.md)
    const takesMud = (name: string): boolean =>
        ('mud' === registry.system(name)?.kind && config.mudClients.enabled) ||
        takesMudClients(config, name, w => access.has(name, w));
    //  MUDs' web terminals (mud_bridge.ts): the same checks as the MUD gate,
    //  asked again every minute of those through
    const mudBridge = new MudBridge({ config, shut: (d, n, p) => mudShut(d, n, p), connect: deps.mudConnect, log });
    const bridgeTimer = setInterval(() => mudBridge.recheck(), 60_000);
    bridgeTimer.unref();

    //  replies to calls by their XRPC names: errors in AT's shape,
    //  {"error": a name, "message": the hub's words}
    const xrpcReplies = new WeakSet<ServerResponse>();

    async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const label = labelForHost(req.headers.host, config.domain);
        if (label) {
            return bbsSite(req, res, label, (req.url ?? '/').split('?')[0] ?? '/');
        }
        const url = new URL(req.url ?? '/', config.site.publicUrl);
        const token = cookies(req)[Cookie];
        const who = signin.session(token);
        let path = url.pathname;

        //  the board's calls by their XRPC names (decision 3): the same
        //  handlers as the paths they had before, which stay for now
        if (path.startsWith(XrpcPath)) {
            xrpcReplies.add(res);
            const call = Object.hasOwn(BoardCalls, path.slice(XrpcPath.length)) ? BoardCalls[path.slice(XrpcPath.length)]! : null;
            if (!call) {
                return json(res, 501, { error: 'No such call on this hub.' });
            }
            if (call.method !== req.method) {
                return json(res, 405, { error: `This call is a ${call.method}.` });
            }
            path = call.path;
        } else if (path.startsWith('/api/bbs/')) {
            //  the board's calls by their old paths went in step 5 of
            //  build_versioned_interfaces.md: by their XRPC names only
            return json(res, 404, { error: 'Call this by its XRPC name: see /.well-known/cyberspace.' });
        }
        //  every board call answered with the version the hub uses, and a
        //  version it doesn't speak refused before anything else
        //  (build_versioned_interfaces.md decisions 4 and 7)
        if (path.startsWith('/api/bbs/')) {
            const versions = offered(req.headers[ProtocolHeader.toLowerCase()], 'board');
            const refusal = versionRefusal(config, 'board', versions);
            if (refusal) {
                res.setHeader(ProtocolHeader, answer('board', versionOf(Protocols.board.version)!));
                res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
                return void res.end(JSON.stringify(refusal));
            }
            res.setHeader(ProtocolHeader, answer('board', negotiate('board', versions)!));
        }
        if ('POST' === req.method && '/api/bbs/presence' === path) {
            return presenceReport(req, res);
        }
        //  the manifest (decision 5): for programs, and as a page for people
        if (('GET' === req.method || 'HEAD' === req.method) && '/.well-known/cyberspace' === path) {
            res.setHeader('Access-Control-Allow-Origin', '*');
            return json(res, 200, manifest(config, deps.hubLooks));
        }
        if (('GET' === req.method || 'HEAD' === req.method) && '/protocol' === path) {
            return send(res, 200, page('Protocols', protocolPage(config, deps.hubLooks), who ?? undefined));
        }
        if ('POST' === req.method && '/api/bbs/signon' === path) {
            return signOnRedeem(req, res);
        }
        if ('GET' === req.method && path.startsWith(SignOnPath) && /^[a-z0-9-]{1,63}$/i.test(path.slice(SignOnPath.length))) {
            const sure = 'same-origin' === req.headers['sec-fetch-site'];
            return signOnStart(res, sure, who, path.slice(SignOnPath.length), url.searchParams.get('portal'), token);
        }
        if ('GET' === req.method && SignOnScriptPath === path) {
            return sendScript(req, res, SignOnScript);
        }
        if ('POST' === req.method && '/api/bbs/chat/token' === path) {
            return doorChatToken(req, res, url);
        }
        if ('GET' === req.method && '/api/bbs/chat/people' === path) {
            return doorChatPeople(req, res, url);
        }
        if ('GET' === req.method && '/api/bbs/mutes' === path) {
            return doorMutes(req, res, url);
        }
        if ('POST' === req.method && ('/api/bbs/mute' === path || '/api/bbs/report' === path)) {
            return doorAct(req, res, url, '/api/bbs/mute' === path ? 'mute' : 'report');
        }
        if ('POST' === req.method && '/api/bbs/voice' === path) {
            return doorVoice(req, res, url);
        }
        if ('POST' === req.method && '/api/bbs/roomsound' === path) {
            return doorRoomSound(req, res, url);
        }
        if ('POST' === req.method && '/api/bbs/moderate' === path) {
            return doorModerate(req, res, url);
        }

        //  a file tried on the preview page (look_preview.ts): the file is
        //  the body, the class in the address
        if ('POST' === req.method && PreviewPath === path && deps.lookPreviews) {
            if (req.headers.origin !== config.site.publicUrl) {
                return json(res, 403, { error: 'That came from somewhere else.' });
            }
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            if (!mayPreview(who.did)) {
                return json(res, 403, { error: "The preview is for those who build in one of the hub's places or run a board here." });
            }
            const cls = url.searchParams.get('class');
            if ('person' !== cls && 'object' !== cls && 'room' !== cls) {
                return json(res, 400, { error: 'Say what it is: a person, an object or a room.' });
            }
            let body: Buffer;
            try {
                body = await readRaw(req, modelBytes(config.assets.levels.budgets, '3d'));
            } catch (e) {
                return json(res, 413, { error: (e as Error).message });
            }
            const report = await deps.lookPreviews.tryFile(who.did, body, cls);
            if (!report) {
                return json(res, 503, { error: 'The hub is busy with others’ previews: try again in a minute.' });
            }
            log(`preview: ${who.did} tried a ${body.length}-byte model (${'refused' in report.original ? 'refused' : Object.keys(report.low)[0]})`);
            return json(res, 200, report);
        }

        //  a builder's own look (decision 5): the file is the body
        if ('POST' === req.method && LibraryUploadPath === path) {
            if (req.headers.origin !== config.site.publicUrl) {
                return json(res, 403, { error: 'That came from somewhere else.' });
            }
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            const room = uploadRoom(who.did);
            if (!room) {
                return json(res, 403, {
                    error: 'off' === config.space.building.uploads ? "This hub doesn't take builders' own looks." : "Only those who build in one of the hub's places may upload looks.",
                });
            }
            return uploadLook(req, res, url, who.did, room);
        }

        //  a view's package's files (H42, build_view_host.md §2.1): to anyone
        //  with its hash, under its own policy (view_packages.ts)
        if (('GET' === req.method || 'HEAD' === req.method) && path.startsWith(ViewPath)) {
            const m = /^\/view\/([0-9a-f]{64})\/(.*)$/.exec(path);
            let file: ReturnType<ViewPackages['file']> = null;
            try {
                file = m ? views.file(m[1]!, decodeURIComponent(m[2]!)) : null;
            } catch {
                file = null;
            }
            if (!m || !file) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Access-Control-Allow-Origin': '*' });
                return void res.end('Nothing here.\n');
            }
            res.writeHead(200, { ...viewFileHeaders(config.site.publicUrl, m[1]!, file.type, file.document), 'Content-Length': String(file.body.length) });
            return void res.end('HEAD' === req.method ? undefined : file.body);
        }
        //  the views someone may choose: the hub's own, and those they're trying
        if ('GET' === req.method && ViewsListPath === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            return json(res, 200, { protocol: ViewProtocol, views: views.list(who.did).map(viewListing) });
        }
        //  a view from someone's own device, to try (decision 4: no review)
        if ('POST' === req.method && ViewTryPath === path) {
            if (req.headers.origin !== config.site.publicUrl) {
                return json(res, 403, { error: 'That came from somewhere else.' });
            }
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            let body: Buffer;
            try {
                body = await readRaw(req, DefaultViewLimits.bytes + 1024 * 1024);
            } catch (e) {
                return json(res, 413, { error: (e as Error).message });
            }
            const tried = views.tryZip(who.did, body);
            if ('problem' in tried) {
                return json(res, 400, { error: `This hub can't run that view: ${tried.problem}.` });
            }
            log(`views: ${who.did} is trying "${tried.manifest.name}" (${tried.hash.slice(0, 12)}…, ${tried.bytes} bytes)`);
            return json(res, 200, viewListing(tried));
        }

        if ('POST' === req.method) {
            //  forms are only accepted from the hub's own pages, but for the
            //  view menu, which BBSes' own pages on the hub show too
            if (
                req.headers.origin !== config.site.publicUrl &&
                !((ThemeChoicePath === path || OldThemeChoicePath === path) && fromBoardPage(req.headers.origin))
            ) {
                return send(res, 403, page('Not allowed', '<p>That form came from somewhere else.</p>'));
            }
            const form = await readForm(req);

            //  "Continue as", on the hub's own page
            if (path.startsWith(SignOnPath) && /^[a-z0-9-]{1,63}$/i.test(path.slice(SignOnPath.length))) {
                return signOnStart(res, true, who, path.slice(SignOnPath.length), form.get('portal'), token);
            }

            if (AdminActPath === path || AdminAgainPath === path) {
                const gate = adminGate(who);
                const site = req.headers['sec-fetch-site'];
                if ('hidden' === gate || (undefined !== site && 'same-origin' !== site)) {
                    return send(res, 404, notFound(req, who ?? undefined));
                }
                if (AdminAgainPath === path) {
                    signin.endSession(token);
                    return redirect(res, '/signin', { 'Set-Cookie': sessionCookie('', 0) });
                }
                if ('stale' === gate) {
                    return send(res, 403, page('Sign in again', staleBody(config.admins.freshHours), who!));
                }
                const what = form.get('what') as AdminWhat;
                const act = form.get('act') as AdminAct;
                const id = (form.get('id') ?? '').trim().slice(0, 200);
                const view = adminViewOf(what);
                if (needsConfirm(what, act, form) && 'yes' !== form.get('confirm')) {
                    const reason = (form.get('reason') ?? '').slice(0, 300);
                    const fields = Object.fromEntries(CarriedFields.map(f => [f, (form.get(f) ?? '').slice(0, 300)]));
                    let says: string;
                    if ('application' === what) {
                        says = `Reject the application for ${id}? Its sysop sees it was turned down${
                            reason ? `, with your reason: “${reason}”` : ''
                        }, and may apply again.`;
                    } else if ('grant' === what) {
                        const n = Number(id);
                        const g = Number.isInteger(n) ? access.grant(n) : null;
                        says = g
                            ? `Take back ${askName(g)} from ${g.bbs}? It loses it at once, and may ask for it again.`
                            : `Take back grant #${id}?`;
                    } else if ('room' === what) {
                        says = `Refuse the room ${id}? Nobody but admins sees it until its system changes it.`;
                    } else if ('ban' === what) {
                        const systems = isDid(id) ? registry.leavesOf(id).map(b => b.name) : [];
                        says = `Ban ${id} from the hub for good? ${
                            systems.length
                                ? `It removes ${systems.join(', ')} at once: their tunnels drop within a minute, and they can't be brought back. `
                                : 'It runs no system here now. '
                        }It can't register another${reason ? `. Your reason: “${reason}”` : ''}.`;
                    } else if ('board' === what) {
                        says = `Suspend ${id}? Its tunnel is cut within a minute and new ones are refused until you resume it. Its sysop sees that it's suspended${
                            reason ? `, with your reason: “${reason}”` : ''
                        }.`;
                    } else {
                        let whom = id;
                        try {
                            whom = describeSubject(parseSubject(id));
                        } catch {
                            //  said as typed; the act itself refuses it
                        }
                        says = `Block ${whom} from ${
                            'room' === form.get('scope') ? 'the chat room' : 'the common space'
                        } for good? They're told the hub's admin blocked them${
                            reason ? `, and why: “${reason}”` : ''
                        }. You can lift it here later.`;
                    }
                    return send(res, 200, page('Are you sure?', confirmBody(what, id, act, fields, says), who!));
                }
                try {
                    const [done, x] = adminDo(who!, what, id, act, form);
                    log(`admin page: ${who!.did} ${act} ${what} ${id}`);
                    return redirect(res, `${pathOf(view)}?done=${done}&x=${encodeURIComponent(x)}`);
                } catch (e) {
                    if (e instanceof HubError) {
                        return adminPage(res, who!, 400, { ok: false, text: e.message }, view);
                    }
                    throw e;
                }
            }

            if ('/space/chat/token' === path) {
                return chatToken(res, who);
            }

            //  a pass into the voice room of the place they stand in (voice.ts)
            if ('/space/voice/pass' === path) {
                return voicePass(res, who);
            }
            //  someone's sound off, or back on (§2f)
            if ('/space/soundban' === path) {
                return reply(res, setSoundBan(who, form));
            }
            //  a place's own sound, by those with the say over it (§2f)
            if ('/space/place/sound' === path) {
                return setPlaceSound(res, who, form);
            }
            //  a line said aloud, written down in the speaker's browser
            if ('/space/voice/said' === path) {
                return voiceSaid(res, who, form);
            }
            //  their choices about voice, from the chat's /voice
            if ('/space/voice/settings' === path) {
                if (!who) {
                    return json(res, 401, { error: 'Sign in first.' });
                }
                if (!changeLimit.allow(who.did)) {
                    return json(res, 429, { error: 'Too many changes. Try again later.' });
                }
                const set = deps.voice ? setVoice(who.did, form) : null;
                return set ? json(res, 200, set) : json(res, 400, { error: 'That was not understood.' });
            }

            //  a board's sysop decides the mobs asking into its rooms
            //  (build_access_requests.md §3)
            if ('/space/requests' === path) {
                if (!who) {
                    return redirect(res, '/signin');
                }
                const bbs = roomsOwned(who.did);
                if (!bbs) {
                    return send(res, 404, page('Not found', "<p>You don't have rooms here.</p>", who));
                }
                const done = (status: number, ok: boolean, text: string) => send(res, status, roomRequestsPage(who, bbs, { ok, text }));
                if (!changeLimit.allow(who.did)) {
                    return done(429, false, 'Too many changes. Try again later.');
                }
                const n = Number(form.get('id'));
                const act = form.get('act');
                const mine = (r: { area: string } | null) => !!r && roomBoardOf(r) === bbs;
                try {
                    return withActor(`web:${who.did}`, () => {
                        if ('revoke' === act) {
                            const g = Number.isInteger(n) ? access.grant(n) : null;
                            if (!g || null === g.subject || !mine(g)) {
                                return done(404, false, 'Not one of your rooms\' grants.');
                            }
                            access.revoke(n);
                            return done(200, true, `Taken back: ${g.subject} may no longer visit.`);
                        }
                        const r = Number.isInteger(n) ? access.request(n) : null;
                        if (!r || 'mob' !== r.kind || !mine(r)) {
                            return done(404, false, 'Not a request into your rooms.');
                        }
                        if ('approve' === act) {
                            access.approve(n);
                            return done(200, true, `Let in: ${r.subject} may visit.`);
                        }
                        if ('decline' === act) {
                            access.decline(n, form.get('reason') ?? '');
                            return done(200, true, `Declined; its keeper sees it.`);
                        }
                        if ('invite' === act) {
                            access.invite(n);
                            return done(200, true, 'Its keeper may ask again now.');
                        }
                        return done(400, false, 'Let it visit, decline, take back or invite.');
                    });
                } catch (e) {
                    if (e instanceof HubError) {
                        return done(400, false, e.message);
                    }
                    throw e;
                }
            }

            //  using a live object from its page (build_object_actions.md
            //  §4): the same checks as from any view, then its program
            const objectUse = /^\/objects\/([a-z0-9-]{1,63})\/([A-Za-z0-9._:~%-]{1,600})\/use$/.exec(path);
            if (liveObjects && objectUse) {
                let rkey = '';
                try {
                    rkey = decodeURIComponent(objectUse[2]!);
                } catch {
                    //  not found, below
                }
                const bbs = objectUse[1]!;
                const object = liveObjects.deps.objects.objects().find(o => o.bbs === bbs && o.rkey === rkey);
                if (!object) {
                    return send(res, 404, page('Not found', '<p>No live object here.</p>'));
                }
                const back = liveObjectPage(object);
                if (!who || !live) {
                    return objectPageFor(res, 401, bbs, rkey, who, { notice: 'Sign in first.' });
                }
                if (!useLimit.allow(who.did)) {
                    return objectPageFor(res, 429, bbs, rkey, who, { notice: 'Too many at once. Try again in a minute.' });
                }
                const action = (form.get('action') ?? '').slice(0, 24);
                const args: Record<string, string> = {};
                for (const [k, v] of form) {
                    if (k.startsWith('arg.') && k.length <= 28 && '' !== v) {
                        args[k.slice(4)] = v.slice(0, 400);
                    }
                }
                const id = `object:${object.did}/${object.rkey}`;
                const declared = liveObjects.entities().find(e => e.id === id)?.actions.find(a => a.name === action);
                if (declared?.confirm && 'yes' !== form.get('confirmed')) {
                    return objectPageFor(res, 200, bbs, rkey, who, { confirming: { action, args } });
                }
                const refused = await live.use(who.did, live.actorOf(who.did), id, action, args);
                if (refused) {
                    return objectPageFor(res, 409, bbs, rkey, who, { notice: refused });
                }
                log(`site: ${who.did} used ${object.bbs}'s ${object.title}: ${action}`);
                return redirect(res, back);
            }

            if (ThemeChoicePath === path || OldThemeChoicePath === path) {
                //  back to the page it came from, on this hub only
                const to = viewBack(form.get('back') ?? '/');
                let board: string | null = null;
                try {
                    board = labelForHost(new URL(to, config.site.publicUrl).host, config.domain);
                } catch {
                    board = null;
                }
                const view = themes.pageThemeFor(form.get('view'), who?.did ?? null, board);
                if (!view) {
                    return redirect(res, to);
                }
                //  kept with them too, when signed in, so it follows them
                if (who) {
                    themes.choose(who.did, view.id);
                }
                return redirect(res, to, { 'Set-Cookie': viewCookie(view.id) });
            }

            //  a typed moderation command from the chat page (H48)
            if (moderation && world && '/space/moderate' === path) {
                if (!who) {
                    return json(res, 401, { error: 'Sign in first.' });
                }
                if (!presence?.mayJoin(who.did)) {
                    return json(res, 403, { error: "You can't join this hub's common space." });
                }
                const text = form.get('text') ?? '';
                if (text.length > 500) {
                    return json(res, 400, { error: 'That is too long.' });
                }
                return reply(res, moderateCommand(who.did, form.get('command'), text));
            }

            if (moderation && world && '/space/admin' === path) {
                if (!who) {
                    return json(res, 401, { error: 'Sign in first.' });
                }
                if (!mayModerate(who.did)) {
                    return json(res, 403, { error: "Only this hub's admins and moderators can do that." });
                }
                return reply(res, adminAct(who.did, form.get('person'), form.get('do'), form.get('for')));
            }

            if (moderation && boardPlaces && world && '/space/room' === path) {
                if (!who) {
                    return json(res, 401, { error: 'Sign in first.' });
                }
                if (!presence?.mayJoin(who.did)) {
                    return json(res, 403, { error: "You can't join this hub's common space." });
                }
                return reply(res, roomOwnerAct(who.did, form.get('person'), form.get('do'), form.get('for')));
            }

            //  a curator's say on an upload, or its uploader withdrawing it
            if (LibraryActPath === path && deps.hubLooks && buildRights) {
                if (!who) {
                    return redirect(res, '/signin');
                }
                const name = form.get('name') ?? '';
                const n = Number(form.get('n'));
                const act = form.get('act');
                const found = deps.hubLooks.variant(name, n);
                const curates = buildRights.curates({ did: who.did });
                if (!found || !['review', 'withdraw'].includes(act ?? '') || ('review' === act ? !curates : !curates && found.variant.by !== who.did)) {
                    return send(res, 403, libraryPage(who, "That isn't yours to do."), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
                }
                deps.hubLooks.reviewVariant(name, n, act as 'review' | 'withdraw');
                log(`library: ${who.did} ${'review' === act ? 'reviewed' : 'withdrew'} "${name}" ${n}`);
                building?.refreshAll();
                return send(res, 200, libraryPage(who, `"${name}" ${n} ${'review' === act ? 'is in the library for everyone' : 'is withdrawn: kept where it was chosen, offered no more'}.`), { 'Content-Security-Policy': modelPagePolicy(config.site.publicUrl) });
            }

            if (moderation && ('/space/mute' === path || '/space/report' === path || '/space/volume' === path)) {
                if (!who) {
                    return json(res, 401, { error: 'Sign in first.' });
                }
                if (!presence?.mayJoin(who.did)) {
                    return json(res, 403, {
                        error: blockedFrom(who.did, 'space') ?? "You can't join this hub's common space.",
                    });
                }
                if ('/space/volume' === path) {
                    return volumeFor(res, who.did, form.get('person'), Number(form.get('volume')));
                }
                if ('/space/mute' === path) {
                    const how = form.get('mute');
                    return muteFor(res, who.did, form.get('person'), 'off' === how ? null : 'sound' === how ? 'sound' : 'all');
                }
                return reportFrom(res, who.did, form.get('person'), form.get('note'));
            }

            if ('/signin' === path) {
                const handle = (form.get('handle') ?? '').trim().replace(/^@/, '');
                //  "Sign in with Bluesky": no handle; they approve at the
                //  sign-in server, as whoever they are signed in to there. A
                //  handle typed wins (Enter in its box presses the first
                //  button, which is this one)
                if ('server' === form.get('via') && !handle && config.site.signInServer && signin.startAt) {
                    if (agreementText() && 'yes' !== form.get('agree')) {
                        return send(res, 400, landing('To sign in, tick the box to confirm.'));
                    }
                    if (!signinLimit.allow(countedAddress(req))) {
                        return send(res, 429, landing('Too many sign-in attempts. Try again in a few minutes.'));
                    }
                    try {
                        const browser = newToken();
                        return redirect(res, await signin.startAt(config.site.signInServer, browser), { 'Set-Cookie': keptCookie(BeganCookie, browser, BeganSeconds) });
                    } catch (e) {
                        log(`signin start failed at ${config.site.signInServer}: ${(e as Error).message}`);
                        return send(res, 400, landing("Couldn't start signing in. Please try again."));
                    }
                }
                if (!HandleRe.test(handle) || handle.length > 253) {
                    return send(
                        res,
                        400,
                        landing('That doesn\'t look like a handle, such as "you.bsky.social".')
                    );
                }
                if (agreementText() && 'yes' !== form.get('agree')) {
                    return send(res, 400, landing('To sign in, tick the box to confirm.'));
                }
                if (!signinLimit.allow(countedAddress(req))) {
                    return send(res, 429, landing('Too many sign-in attempts. Try again in a few minutes.'));
                }
                try {
                    const browser = newToken();
                    return redirect(res, await signin.start(handle, browser), { 'Set-Cookie': keptCookie(BeganCookie, browser, BeganSeconds) });
                } catch (e) {
                    log(`signin start failed for ${handle}: ${(e as Error).message}`);
                    return send(
                        res,
                        400,
                        landing(`Couldn't start signing in as ${handle}. Check the handle and try again.`)
                    );
                }
            }

            if ('/report' === path) {
                const values = {
                    bbs: (form.get('bbs') ?? '').trim().toLowerCase(),
                    kind: form.get('kind') ?? '',
                    details: form.get('details') ?? '',
                    contact: form.get('contact') ?? '',
                    asset: form.get('asset') ?? '',
                };
                const board = values.bbs ? registry.get(values.bbs) : null;
                if (values.bbs && (!board || 'active' !== board.state)) {
                    return send(res, 400, reportPage(who, values, 'Choose a system from the list.'));
                }
                //  someone signed in is counted by themselves, so that a flood
                //  of others' reports doesn't shut them out
                if (who ? !abuseLimit.allow(who.did) : !abuseLimit.allow(countedAddress(req)) || !abuseDayLimit.allow('hub')) {
                    return send(
                        res,
                        429,
                        reportPage(
                            who,
                            values,
                            'Too many reports have come in; try again later, or write instead.'
                        )
                    );
                }
                try {
                    const report = abuse.file({
                        ...values,
                        bbs: board?.name ?? null,
                        reporter: who?.did ?? null,
                    });
                    log(`abuse: report ${report.id} about ${report.bbs ?? 'the hub'}`);
                    return send(
                        res,
                        200,
                        page(
                            'Report sent',
                            `<p>Thank you. Report ${report.id} has gone to this hub's admin.</p><p><a href="/">Back to the hub</a></p>`,
                            who ?? undefined
                        )
                    );
                } catch (e) {
                    if (e instanceof HubError) {
                        return send(res, 400, reportPage(who, values, e.message));
                    }
                    throw e;
                }
            }

            if ('/signout' === path) {
                signin.endSession(token);
                chat?.sweep();
                live?.tick();
                return redirect(res, '/', { 'Set-Cookie': sessionCookie('', 0) });
            }

            if (!who) {
                return redirect(res, '/signin');
            }

            if (presence && '/me/bbs' === path) {
                const name = (form.get('bbs') ?? '').trim().toLowerCase();
                const answer = form.get('answer');
                if (
                    ('confirmed' !== answer && 'denied' !== answer) ||
                    !presence.memberships(who.did).some(m => m.bbs === name)
                ) {
                    return send(
                        res,
                        400,
                        page('Not understood', '<p>That form was not understood.</p>', who)
                    );
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles?.get(who.did) ?? profiles?.signedIn(who);
                presence.answer(who.did, name, answer);
                live?.poke();
                log(`site: ${who.did} ${answer} ${name}`);
                return redirect(res, '/me');
            }

            //  someone's key to a board's MUD (build_mud_clients.md)
            if (MudPagePath === path) {
                const name = (form.get('bbs') ?? '').trim().toLowerCase();
                const portal = form.get('portal') ?? '';
                const act = form.get('act');
                if (!/^[a-z0-9-]{1,63}$/.test(name) || !PortalRe.test(portal) || ('make' !== act && 'remove' !== act)) {
                    return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                if ('remove' === act) {
                    const mine = mudKeys.mine(who.did, name, portal);
                    if (mine) {
                        mudKeys.remove(mine.id);
                        log(`site: ${who.did} removed their MUD key for ${name}/${portal}`);
                    }
                    return redirect(res, 'me' === form.get('back') ? '/me' : mudUrl(name, portal));
                }
                if (mudShut(who.did, name, portal)) {
                    return send(res, 403, mudPage(who, name, portal));
                }
                const { key } = mudKeys.make(who.did, name, portal);
                log(`site: ${who.did} made a MUD key for ${name}/${portal}`);
                return send(res, 200, mudPage(who, name, portal, key), { 'Cache-Control': 'no-store' });
            }

            if (moderation && '/me/unmute' === path) {
                const person = form.get('person');
                if (isPersonId(person)) {
                    moderation.unmute(who.did, person);
                    live?.poke();
                }
                return redirect(res, '/me');
            }

            //  a theme of their own, saved or deleted (design pass step 5)
            if (ThemePath === path || ThemeDeletePath === path) {
                if (!themeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                if (ThemeDeletePath === path) {
                    const gone = themes.remove(who.did, Number(form.get('id')));
                    return send(res, gone ? 200 : 404, page('Themes', themesListFor(req, who, gone ? { ok: true, text: 'Deleted. Anyone who used it is back to the hub’s.' } : { ok: false, text: 'That isn’t one of your themes.' }), who));
                }
                const id = form.get('id') ? Number(form.get('id')) : null;
                const got = themeFromForm(form, who.handle ? `@${who.handle}` : who.did);
                const shared = '1' === form.get('shared');
                const again = (problems: string[]) =>
                    send(res, 400, page('Theme', themeEditor({ id, name: got.name, values: got.values, shared, problems }), who), controlsHeaders());
                if (got.problems.length) {
                    return again(got.problems);
                }
                const saved = themes.save(who.did, id, got.name, got.values, shared);
                if ('string' === typeof saved) {
                    return again([saved]);
                }
                return send(res, 200, page('Themes', themesListFor(req, who, { ok: true, text: `Saved “${got.name}”. Press Use to see the hub in it.` }), who));
            }

            //  the theme a board offers on its own pages, its owner's choice
            if (BoardThemePath === path) {
                const name = (form.get('name') ?? '').trim().toLowerCase();
                const bbs = registry.system(name);
                if (!bbs || bbs.sysopDid !== who.did) {
                    return send(res, 404, dashboard(who, `You have no system called "${name}".`));
                }
                const raw = form.get('theme') ?? '';
                const t = raw ? themes.get(Number(raw)) : null;
                if (raw && (!t || !themes.mayUse(t, who.did, null))) {
                    return send(res, 400, dashboard(who, 'That theme isn’t yours or shared.'));
                }
                themes.setBoardTheme(bbs.name, t ? t.id : null);
                return redirect(res, '/bbs');
            }

            //  their controls (controls.ts), checked whole, or the defaults again
            if (profiles && ControlsPath === path) {
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                try {
                    profiles.setControls(who.did, 'yes' === form.get('reset') ? null : (form.get('controls') ?? ''));
                } catch (e) {
                    if (e instanceof HubError) {
                        return send(res, 400, page('Controls', controlsBody(`<p class="error">${esc(e.message)}</p>`), who), controlsHeaders());
                    }
                    throw e;
                }
                return send(res, 200, page('Controls', controlsBody('<p class="ok">Saved. The map takes them when it next loads.</p>'), who), controlsHeaders());
            }

            if (profiles && deps.voice && '/me/voice' === path) {
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                if (!setVoice(who.did, form)) {
                    return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
                }
                return redirect(res, '/me#voice');
            }

            if (profiles && '/me/signon' === path) {
                const value = form.get('signon');
                if ('on' !== value && 'off' !== value) {
                    return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                profiles.setSignOn(who.did, 'on' === value);
                return redirect(res, '/me');
            }

            if (profiles && '/me/picture' === path) {
                const value = form.get('picture') ?? '';
                const board = value.startsWith('board:') ? value.slice(6) : null;
                if ('on' !== value && 'off' !== value && !board) {
                    return send(res, 400, page('Not understood', '<p>That form was not understood.</p>', who));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                if (board) {
                    //  a portrait a board they confirmed offers for them
                    const offered = deps.memberAssets?.forDid(who.did).some(c => c.bbs === board);
                    if (!offered || 'confirmed' !== presence?.answerOf(who.did, board)) {
                        return send(
                            res,
                            400,
                            page('Not offered', `<p>${esc(board)} doesn't offer you a portrait you can use here.</p>`, who)
                        );
                    }
                    profiles.setPortraitFrom(who.did, board);
                    deps.pictures?.forget(who.did);
                    live?.tick();
                    return redirect(res, '/me');
                }
                profiles.setPicture(who.did, 'on' === value);
                if ('off' === value) {
                    deps.pictures?.forget(who.did);
                }
                live?.tick();
                return redirect(res, '/me');
            }

            //  the deck they carry (resource_node.md §1.2)
            if (profiles && DeckPath === path) {
                const value = form.get('deck') ?? '';
                const ok = 'auto' === value || 'none' === value || !!deps.worldLooks?.decks().some(d => d.name === value);
                if (!ok) {
                    return send(res, 400, page('Not offered', "<p>That deck isn't offered here.</p>", who));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                profiles.setDeckFrom(who.did, 'auto' === value ? null : value);
                live?.tick();
                return redirect(res, DeckPath);
            }

            //  how tall their look is drawn (null: as made)
            if (profiles && '/me/height' === path) {
                const given = (form.get('metres') ?? '').trim();
                const metres = Number(given);
                if ('as-made' !== given && !(Number.isFinite(metres) && metres * 100 >= MinLookHeight && metres * 100 <= MaxLookHeight)) {
                    return send(res, 400, page('Not a height', `<p>A height here is from ${MinLookHeight / 100} to ${MaxLookHeight / 100} metres.</p><p><a href="/me">Back</a></p>`, who));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.setLookHeight(who.did, 'as-made' === given ? null : metres * 100);
                live?.poke();
                return redirect(res, '/me');
            }
            if (profiles && '/me/look' === path) {
                const value = form.get('look') ?? '';
                const ok =
                    'auto' === value ||
                    'hub' === value ||
                    (value.startsWith('board:') && !!deps.worldLooks?.boardLook(value.slice(6), 'person') &&
                        'confirmed' === presence?.answerOf(who.did, value.slice(6))) ||
                    (value.startsWith('offer:') && !!deps.worldLooks?.offeredLook(value.slice(6)));
                if (!ok) {
                    return send(res, 400, page('Not offered', "<p>That look isn't offered to you here.</p>", who));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                //  what they chose of its options, where its page sent any:
                //  "0,2,1", a choice for each option in order
                const given = form.get('options');
                const options = null === given || '' === given.trim() ? undefined : lookOptionsOf(given.split(',').map(n => Number(n.trim())));
                if (null === options) {
                    return send(res, 400, page('Not choices', "<p>Those aren't choices of a look's options.</p>", who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                profiles.setLookFrom(who.did, 'auto' === value ? null : value, options);
                live?.tick();
                return redirect(res, LookPath);
            }

            //  a resource node of one's own (build_resource_nodes.md)
            if (profiles && path.startsWith('/me/node')) {
                const own = registry.leavesOf(who.did).find(l => 'node' === l.kind && l.sysopDid === who.did) ?? null;
                const fail = (status: number, text: string) =>
                    send(
                        res,
                        status,
                        '/me/node' === path ? registerPage(who, undefined, {}, text) : page('Your node', nodeSection(who, text), who)
                    );
                if (!config.nodes.enabled) {
                    return fail(404, "This hub doesn't take resource nodes.");
                }
                if (!changeLimit.allow(who.did)) {
                    return fail(429, 'Too many changes. Try again later.');
                }
                const name = (form.get('name') ?? '').trim().toLowerCase();
                if ('/me/node' === path) {
                    const young = await accountTooNew(who.did, 'resource nodes');
                    if (young) {
                        return fail(403, young);
                    }
                    try {
                        if (config.nodes.approval) {
                            const app = registry.apply(name, who.did, null, {}, form.get('note') ?? '', 'node');
                            new Moderation(registry.db).log('apply', app.name, `node, from ${who.did}`);
                            log(`site: ${who.did} asked for the node ${app.name}`);
                            return redirect(res, '/node');
                        }
                        const { bbs: node, token } = registry.add(name, who.did, null, {}, 'node');
                        log(`site: ${who.did} registered the node ${node.name}`);
                        return send(res, 200, nodeCredentials(who, node.name, token, true));
                    } catch (e) {
                        if (e instanceof HubError) {
                            return fail(400, e.message);
                        }
                        throw e;
                    }
                }
                if ('/me/node/withdraw' === path) {
                    registry.withdraw(name, who.did);
                    return redirect(res, '/node');
                }
                //  the same answer for "not yours" and "no such node"
                if (!own || own.name !== name) {
                    return fail(404, `You have no node called "${name}".`);
                }
                if ('/me/node/token' === path) {
                    if ('active' !== own.state) {
                        return fail(403, `${name} is suspended; ask the hub's admin.`);
                    }
                    const token = registry.rotateToken(name);
                    log(`site: ${who.did} made a new token for the node ${name}`);
                    return send(res, 200, nodeCredentials(who, name, token, false));
                }
                if ('/me/node/remove' === path) {
                    registry.remove(name);
                    log(`site: ${who.did} removed the node ${name}`);
                    return redirect(res, '/node');
                }
                return fail(404, 'Nothing here.');
            }

            if (profiles && ('/me/presence' === path || '/me/forget' === path)) {
                if ('/me/forget' === path) {
                    profiles.remove(who.did);
                    //  and where they stood in the world
                    standings?.forget(who.did);
                    world?.left.delete(who.did);
                    //  their node goes with them (build_resource_nodes.md)
                    for (const l of registry.leavesOf(who.did)) {
                        if ('node' === l.kind && l.sysopDid === who.did) {
                            registry.remove(l.name);
                        }
                    }
                    for (const a of registry.applicationsFor(who.did, 'node')) {
                        registry.withdraw(a.name, who.did);
                    }
                    deps.pictures?.forget(who.did);
                    moderation?.forget(who.did);
                    houseRules?.forget(who.did);
                    //  the rest that is theirs to delete (H40); never bans,
                    //  silences, keep-outs or reports
                    yourData.forget(who.did);
                    themes.forget(who.did);
                    for (const k of mudKeys.list({ did: who.did })) {
                        mudKeys.remove(k.id);
                    }
                    chat?.sweep();
                    live?.tick();
                    log(`site: ${who.did} removed their profile`);
                    return redirect(res, '/', { 'Set-Cookie': sessionCookie('', 0) });
                }
                const value = form.get('presence');
                if ('on' !== value && 'off' !== value) {
                    return send(
                        res,
                        400,
                        page('Not understood', '<p>That form was not understood.</p>', who)
                    );
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, page('Too many changes', '<p>Try again later.</p>', who));
                }
                profiles.get(who.did) ?? profiles.signedIn(who);
                profiles.setPresence(who.did, 'on' === value);
                live?.poke();
                return redirect(res, '/me');
            }

            if ('/bbs' === path) {
                const values = {
                    name: (form.get('name') ?? '').trim().toLowerCase(),
                    webPort: form.get('webPort') ?? '',
                    wsPort: form.get('wsPort') ?? '',
                    bbsAccount: (form.get('bbsAccount') ?? '').trim(),
                    note: form.get('note') ?? '',
                    kind: 'mud' === form.get('kind') ? 'mud' : 'bbs',
                    mudPort: form.get('mudPort') ?? '',
                    portal: (form.get('portal') ?? '').trim().toLowerCase(),
                };
                if (!config.registration.open) {
                    return send(res, 403, registerPage(who));
                }
                if ('yes' !== form.get('rating')) {
                    return send(
                        res,
                        400,
                        registerPage(who, "Confirm your system's rating to register it.", values)
                    );
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, registerPage(who, 'Too many changes. Try again later.', values));
                }
                const tooNew = await accountTooNew(who.did);
                if (tooNew) {
                    return send(res, 403, registerPage(who, tooNew, values));
                }
                try {
                    const mud = 'mud' === values.kind;
                    const ports = mud
                        ? { web: port(values.mudPort, MudPort) }
                        : { web: port(values.webPort, 8080), ws: port(values.wsPort, 8810) };
                    const kind = mud ? ('mud' as const) : ('bbs' as const);
                    const portal = mud ? values.portal || null : null;
                    const bbsDid = await accountDid(values.bbsAccount);
                    if (config.registration.approval) {
                        const app = registry.apply(values.name, who.did, bbsDid, ports, form.get('note') ?? '', kind, portal);
                        new Moderation(registry.db).log('apply', app.name, `from ${who.did}${mud ? ', a MUD' : ''}`);
                        log(`site: ${who.did} applied for ${app.name}`);
                        return redirect(res, '/bbs');
                    }
                    const { bbs, token: bbsToken } = registry.add(values.name, who.did, bbsDid, ports, kind, portal);
                    log(`site: ${who.did} registered ${bbs.name}`);
                    return send(res, 200, credentials(who, bbs, bbsToken, true));
                } catch (e) {
                    if (e instanceof HubError) {
                        return send(res, 400, registerPage(who, e.message, values));
                    }
                    throw e;
                }
            }

            //  a sysop asks for something for their BBS, or withdraws that
            //  (build_access_requests.md)
            if ('/bbs/ask' === path || '/bbs/ask/withdraw' === path) {
                const fail = (status: number, text: string) =>
                    send(res, status, dashboard(who, undefined, {}, { ok: false, text }));
                if (!changeLimit.allow(who.did)) {
                    return fail(429, 'Too many changes. Try again later.');
                }
                try {
                    if ('/bbs/ask/withdraw' === path) {
                        const n = Number(form.get('id'));
                        if (!Number.isInteger(n) || n < 1) {
                            return fail(400, 'Not a request.');
                        }
                        const r = withActor(`web:${who.did}`, () => access.withdraw(n, who.did));
                        log(`site: ${who.did} withdrew request #${n} for ${r.bbs}`);
                        return redirect(res, '/bbs#access');
                    }
                    const name = (form.get('name') ?? '').trim().toLowerCase();
                    const bbs = registry.get(name);
                    //  the same answer for "not yours" and "no such BBS"
                    if (!bbs || bbs.sysopDid !== who.did) {
                        return fail(404, `You have no system called "${name}".`);
                    }
                    const what = form.get('what');
                    if (!isBoardAsk(what)) {
                        return fail(400, 'Ask for one of those listed.');
                    }
                    //  art is shown on the hub's terms (section 5a): its sysop says so
                    if ('art' === what && 'yes' !== form.get('rights')) {
                        return fail(400, 'To ask for its art, confirm it has the right to publish what it publishes, and lets the hub show it.');
                    }
                    const { request, already } = withActor(`web:${who.did}`, () =>
                        access.ask(bbs, who.did, what, form.get('note') ?? '', w => boardHas(bbs.name, w), offeredAsks(config))
                    );
                    if (!already) {
                        log(`site: ${who.did} asked for ${what} for ${bbs.name} (#${request.id})`);
                    }
                    return send(
                        res,
                        200,
                        dashboard(who, undefined, {}, {
                            ok: true,
                            text: already
                                ? `You asked for that already, on ${request.askedAt.slice(0, 10)}; it waits for the admins.`
                                : `Asked. ${bbs.name}'s request waits for the hub's admins.`,
                        })
                    );
                } catch (e) {
                    if (e instanceof HubError) {
                        return fail(400, e.message);
                    }
                    throw e;
                }
            }

            //  a sysop asks a place to let one of their mobs visit
            //  (build_access_requests.md §3)
            if ('/bbs/ask-mob' === path) {
                const answer = (status: number, ok: boolean, text: string) =>
                    send(res, status, dashboard(who, undefined, {}, undefined, { ok, text }));
                if (!changeLimit.allow(who.did)) {
                    return answer(429, false, 'Too many changes. Try again later.');
                }
                const bbs = registry.get((form.get('bbs') ?? '').trim().toLowerCase());
                const o = bbs && bbs.sysopDid === who.did ? mobs?.mobs().find(m => m.bbs === bbs.name && m.rkey === form.get('mob')) : null;
                const place = world?.place(form.get('place') ?? '');
                //  the same answer for "not yours" and "no such mob"
                if (!bbs || !o || !mobs) {
                    return answer(404, false, 'You have no such mob.');
                }
                if (!place) {
                    return answer(404, false, 'There is no such place.');
                }
                try {
                    const { request, already } = withActor(`web:${who.did}`, () =>
                        access.askMob(bbs, o.rkey, who.did, place, form.get('note') ?? '', mobs.keptOut(place, o))
                    );
                    if (!already) {
                        log(`site: ${who.did} asked for ${bbs.name}'s mob ${o.rkey} to visit ${place.id} (#${request.id})`);
                    }
                    const decides = place.owner ? `${place.owner}'s sysop` : "the hub's admins";
                    return answer(
                        200,
                        true,
                        already
                            ? `You asked that already, on ${request.askedAt.slice(0, 10)}; it waits for ${decides}.`
                            : `Asked. ${o.title}'s request waits for ${decides}.`
                    );
                } catch (e) {
                    if (e instanceof HubError) {
                        return answer(400, false, e.message);
                    }
                    throw e;
                }
            }

            if ('/bbs/withdraw' === path) {
                const name = (form.get('name') ?? '').trim().toLowerCase();
                if (registry.withdraw(name, who.did)) {
                    log(`site: ${who.did} withdrew the application for ${name}`);
                }
                return redirect(res, '/bbs');
            }

            if ('/bbs/rotate' === path || '/bbs/remove' === path || '/bbs/account' === path || '/bbs/entrance' === path) {
                const name = (form.get('name') ?? '').trim().toLowerCase();
                const bbs = registry.system(name);
                //  the same answer for "not yours" and "no such BBS"
                if (!bbs || bbs.sysopDid !== who.did) {
                    return send(res, 404, dashboard(who, `You have no system called "${name}".`));
                }
                if ('active' !== bbs.state) {
                    return send(res, 403, dashboard(who, `${name} is suspended; ask the hub's admin.`));
                }
                if (!changeLimit.allow(who.did)) {
                    return send(res, 429, dashboard(who, 'Too many changes. Try again later.'));
                }
                if ('/bbs/account' === path) {
                    try {
                        const did = await accountDid((form.get('bbsAccount') ?? '').trim());
                        registry.setBbsDid(name, did);
                        log(`site: ${who.did} set the account of ${name} to ${did ?? '(none)'}`);
                        return redirect(res, '/bbs');
                    } catch (e) {
                        if (e instanceof HubError) {
                            return send(res, 400, dashboard(who, e.message));
                        }
                        throw e;
                    }
                }
                if ('/bbs/entrance' === path) {
                    try {
                        const e = registry.setEntrance(name, form.get('title') ?? '', form.get('description') ?? '');
                        withActor(`web:${who.did}`, () => new Moderation(registry.db).log('mud-entrance', name, e.title));
                        log(`site: ${who.did} set the entrance of ${name}`);
                        mudEntrances();
                        return redirect(res, '/bbs');
                    } catch (e) {
                        if (e instanceof HubError) {
                            return send(res, 400, dashboard(who, e.message));
                        }
                        throw e;
                    }
                }
                if ('/bbs/rotate' === path) {
                    const fresh = registry.rotateToken(name);
                    log(`site: ${who.did} rotated the token of ${name}`);
                    return send(res, 200, credentials(who, bbs, fresh, false));
                }
                registry.remove(name);
                log(`site: ${who.did} removed ${name}`);
                return redirect(res, '/bbs');
            }

            return send(res, 404, notFound(req));
        }

        if ('GET' !== req.method && 'HEAD' !== req.method) {
            return send(res, 405, page('Not allowed', '<p>Not allowed.</p>'));
        }

        if ('/' === path) {
            return send(res, 200, directoryPage(who, pageThemeOf(req)));
        }

        //  for monitors outside the hub: 503 when the hub can't carry
        //  tunnels or chat, or with ?bbs=NAME, when that BBS is offline
        if ('/status.json' === path) {
            return status(res, url.searchParams.get('bbs'));
        }

        if ('/report' === path) {
            return send(
                res,
                200,
                reportPage(who, {
                    bbs: url.searchParams.get('bbs') ?? '',
                    kind: url.searchParams.get('kind') ?? '',
                    asset: url.searchParams.get('asset') ?? '',
                })
            );
        }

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
        if (deps.orbits && live && '/space/orbits.json' === path && ('GET' === req.method || 'HEAD' === req.method)) {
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
        if (deps.epic && live && '/space/epic.json' === path && ('GET' === req.method || 'HEAD' === req.method)) {
            const f = deps.epic.file();
            const headers = { 'Cache-Control': 'no-cache', ETag: f.etag, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' };
            if (req.headers['if-none-match'] === f.etag) {
                res.writeHead(304, headers);
                return void res.end();
            }
            res.writeHead(200, { ...headers, 'Content-Type': 'application/json', 'Content-Length': String(f.body.length) });
            return void res.end('HEAD' === req.method ? undefined : f.body);
        }
        const epicPicture = deps.epic && live && ('GET' === req.method || 'HEAD' === req.method) ? /^\/space\/epic\/(epic_1b_\d{14})\.jpg$/.exec(path) : null;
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
            ((boardModels || deps.nodeFiles || live || deps.lookPreviews) && (path.startsWith('/web/') || path.startsWith('/vendor/three/') || path.startsWith('/vendor/satellite/'))) ||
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
            //  the hub's own copies are kept packed too (hub_cuts.ts)
            const zipped = 'packed' in onDisk && 'string' === typeof onDisk.packed ? onDisk.packed : null;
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
                ? (stationsNow().get(`zone:${here}`) ?? []).find(s => s.node === `leaf:${node}` && s.tracks?.some(t => t.sha256 === sha))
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
                nodeStats.record(`leaf:${node}`, `zone:${here}`, 'HEAD' === req.method ? 0 : end - start + 1);
                res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) });
                return void res.end('HEAD' === req.method ? undefined : body.subarray(start, end + 1));
            }
            nodeStats.record(`leaf:${node}`, `zone:${here}`, 'HEAD' === req.method ? 0 : body.length);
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
            const v = terminalView(who.did, new URL(req.url ?? '/', 'http://x').searchParams.get('thing') ?? '');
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
        //  under it
        const viewerPage = (name: string, about: string, url: string, size: number, back: string, cache: string) =>
            send(
                res,
                200,
                page(
                    name,
                    `${about}
<style>${ViewerStyle}</style>
<p id="model-ask"><button type="button" id="model-load" hidden>Load 3D</button> <span class="dim">(${Math.ceil(size / 1024)} KB)</span></p>
<div id="model-viewer" data-model="${esc(url)}" data-label="${esc(name)}"></div>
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
            return viewerPage(
                name,
                `<p class="dim">From your node ${esc(row.node)}: ${esc(row.path)}. Only you see it.</p>`,
                `/node/files/${nodeModel[1]!}`,
                row.size,
                `<a href="${ModelsPath}">All the models on nodes</a> · <a href="/space">Back to the space</a>`,
                'private, no-store'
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

        if ('/terms' === path || '/privacy' === path) {
            const file = '/terms' === path ? config.policy.termsFile : config.policy.privacyFile;
            const title = '/terms' === path ? 'Terms of service' : 'Privacy notice';
            if (!file) {
                return send(res, 404, notFound(req, who ?? undefined));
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
            return who ? send(res, 200, page('Your node', nodeSection(who), who)) : redirect(res, '/signin');
        }

        if (chat && ChatScriptPath === path) {
            return sendScript(req, res, ChatScript);
        }

        if (moderation && (chat || live) && WhoScriptPath === path) {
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
            return who ? send(res, 200, page('Listen', listenBody(moderation ? panelFor(who) : ''), who), listenHeaders()) : redirect(res, '/signin');
        }
        if (deps.voice && world && ListenScriptPath === path) {
            return sendScript(req, res, ListenScript);
        }
        //  Your places and Everyone (places_page.ts)
        if (placeSound && world && moderation && PlacesPath === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const all = mayModerate(who.did);
            return send(res, 200, page(all ? 'All places' : 'Your places', yourPlacesBody(all, panelFor(who)), who), listenHeaders());
        }
        if (placeSound && world && moderation && EveryonePath === path) {
            if (!who) {
                return redirect(res, '/signin');
            }
            if (!mayModerate(who.did)) {
                return send(res, 403, page('Everyone', "<p>This page is for the hub's admins and moderators.</p>", who));
            }
            return send(res, 200, page('Everyone', everyoneBody(panelFor(who)), who), listenHeaders());
        }
        if (placeSound && world && moderation && PlacesScriptPath === path) {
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
        if (moderation && '/space/mutes' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            return json(res, 200, {
                mutes: Object.fromEntries(moderation.mutes(who.did).map(m => [m.person, m.sound ? 'sound' : 'all'])),
            });
        }
        if (moderation && deps.voice && '/space/volumes' === path) {
            if (!who) {
                return json(res, 401, { error: 'Sign in first.' });
            }
            return json(res, 200, { volumes: Object.fromEntries(moderation.volumes(who.did)) });
        }
        if (NearPath === path) {
            const after = url.searchParams.get('after');
            return voiceNear(res, who, null !== after && /^\d{1,12}$/.test(after) ? Number(after) : null);
        }
        if (ControlsScriptPath === path) {
            return sendScript(req, res, ControlsScript);
        }
        if (live && MapScriptPath === path) {
            return sendScript(req, res, MapScript);
        }

        if (live && chat && SpaceScriptPath === path) {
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

        if ('/space/reports' === path && moderation) {
            if (!who) {
                return redirect(res, '/signin');
            }
            const bbs = roomsOwned(who.did);
            return bbs
                ? send(res, 200, roomReportsPage(who, bbs))
                : send(res, 404, page('Not found', "<p>You don't have rooms here.</p>", who));
        }

        if (live && MapPagePath === path) {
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
                choices = arrangeByGalleries(
                    kept,
                    null,
                    choices,
                    look => ('ref' in look && look.ref.startsWith('hash:') ? look.ref.slice(5) : null),
                    0,
                    rest => folderHeadings(rest, models, who.did)
                );
            }
            const body = models.length ? ModelsChooser.page(intro, choices) : `${intro}\n<p><a href="/me">Back to your profile</a></p>`;
            return send(res, 200, page('Models on nodes', body, who), {
                'Content-Security-Policy': modelPagePolicy(config.site.publicUrl),
                'Cache-Control': 'private, no-store',
            });
        }

        //  the deck they carry, to choose (deck_page.ts)
        if (DeckPath === path && profiles && deps.worldLooks && live) {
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

        return send(res, 404, notFound(req));
    }

    const server = createServer((req, res) => {
        //  an address that can't be read: answered here, as the page that
        //  says something went wrong reads it too
        if (!URL.canParse(req.url ?? '/', 'http://hub')) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            return void res.end('Bad address');
        }
        handle(req, res).catch(e => {
            log(`site error: ${(e as Error).message}`);
            if (!res.headersSent) {
                send(
                    res,
                    e instanceof HubError ? 400 : 500,
                    page('Something went wrong', '<p>Please try again.</p>')
                );
            }
        });
    });
    //  voice rooms kept to who may be in them (voice.ts): every few seconds,
    //  anyone no longer standing in a room's place, let be there, or let in
    //  at all is sent out, whatever their browser does. A fault is logged
    //  once, until it changes
    let voiceFault = '';
    const voiceTimer =
        deps.voice && world
            ? setInterval(() => {
                  //  a place's sound set for a time, lifted by itself (§2f)
                  for (const place of placeSound?.expired() ?? []) {
                      tellSound(place, null, null);
                  }
                  deps.voice!.sweep(voiceMayStay, log, (did, place) => !soundBanOf(did, place)).then(
                      () => {
                          if (voiceFault) {
                              log('voice: the server answers again');
                              voiceFault = '';
                          }
                      },
                      e => {
                          const said = (e as Error).message;
                          if (said !== voiceFault) {
                              log(`voice: can't look in the rooms: ${said}`);
                              voiceFault = said;
                          }
                      }
                  );
              }, SweepMs)
            : null;
    voiceTimer?.unref();
    server.on('close', () => {
        if (boardTimer) {
            clearInterval(boardTimer);
        }
        clearInterval(bridgeTimer);
        if (voiceTimer) {
            clearInterval(voiceTimer);
        }
    });
    //  The chat connection and the live model: only from the hub's own pages,
    //  for someone signed in. chat.ts and live.ts check the join rule. And
    //  MUDs' web terminals (mud_bridge.ts), where the hub serves enig-term
    if (chat || live || deps.webterm) {
        live?.start();
        //  the admin acts from the command line: act on it within seconds
        let seen = moderation?.version() ?? 0;
        const watch = moderation
            ? setInterval(() => {
                  const version = moderation.version();
                  if (version !== seen) {
                      //  moves the admin asked for (H23)
                      for (const entry of moderation.since(seen)) {
                          if ('move' === entry.action && world) {
                              moveFromLog(entry.subject, entry.detail);
                          }
                          //  kick and respawn, asked from the command line (H48)
                          if (('kick-asked' === entry.action || 'respawn-asked' === entry.action) && world) {
                              const kick = 'kick-asked' === entry.action;
                              const why = kick ? world.move(entry.subject, world.entry.id, null, 'the admin') : world.respawn(entry.subject, 'the admin');
                              log(`world: the admin ${kick ? 'sent' : 'respawned'} ${entry.subject}${kick ? ` to ${world.entry.id}` : ''}${why ? `: not done: ${why}` : ''}`);
                          }
                          //  a mob the admin sent home (build_mobs.md §5)
                          if ('mob-home' === entry.action && mobs) {
                              const why = handleMob(entry.subject, 'home', {}, 'a moderator');
                              log(`mobs: the admin sent ${entry.subject} home${why ? `: not done: ${why}` : ''}`);
                          }
                          //  boards' rooms (build_board_places.md)
                          if ('room-say' === entry.action) {
                              roomSay(entry.subject, entry.detail);
                          }
                          if ('room-door' === entry.action && boardPlaces) {
                              boardPlaces.setDoor(entry.subject, entry.detail || null);
                              log(`board places: the admin moved ${entry.subject}'s door to ${entry.detail || 'the entryway'}`);
                          }
                      }
                      seen = version;
                      chat?.sweep();
                      live?.tick();
                  }
              }, 2_000)
            : null;
        watch?.unref();
        //  who is in the space, for hubctl space users (space_now.ts)
        const nowFile = world && ':memory:' !== config.database ? new SpaceNowWriter(joinPath(dirOf(config.database), SpaceNowFile)) : null;
        const nowTimer = nowFile
            ? setInterval(() => {
                  try {
                      nowFile.write(
                          [...world!.where].map(([did, s]) => ({ did, label: chatLabel(did) ?? did, place: world!.place(s.place)?.title ?? s.place })),
                          new Date(now())
                      );
                  } catch (e) {
                      log(`space users: not written: ${(e as Error).message}`);
                  }
              }, 5_000)
            : null;
        nowTimer?.unref();
        //  mobs whose objects the hub let go of leave the world
        const prune = mobs ? setInterval(() => mobs.prune(), 30_000) : null;
        prune?.unref();
        server.on('close', () => {
            if (prune) {
                clearInterval(prune);
            }
            live?.stop();
            if (watch) {
                clearInterval(watch);
            }
            if (nowTimer) {
                clearInterval(nowTimer);
            }
        });
        server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
            //  a door is told why
            const refuse = (status: number, error?: string | Record<string, string>) => {
                socket.on('error', () => {});
                const body = error ? JSON.stringify('string' === typeof error ? { error } : error) : '';
                socket.end(
                    `HTTP/1.1 ${status} Refused\r\nConnection: close\r\n` +
                        `${body ? 'Content-Type: application/json\r\n' : ''}Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`
                );
            };
            try {
                const url = new URL(req.url ?? '/', config.site.publicUrl);
                //  a BBS's door, for one of its members (F19)
                if (!labelForHost(req.headers.host, config.domain) && url.pathname.startsWith('/api/bbs/')) {
                    //  the door speaks board, and its live stream space
                    //  (decision 7): a version the hub doesn't speak, refused first
                    //  board named always, space where it's named too
                    for (const name of ['board', 'space'] as const) {
                        const versions = offered(req.headers[ProtocolHeader.toLowerCase()], name);
                        const refusal = 'space' === name && !versions.length ? null : versionRefusal(config, name, versions);
                        if (refusal) {
                            return refuse(400, refusal);
                        }
                    }
                    const forLive = live && '/api/bbs/live' === url.pathname;
                    const forChat = chat && BbsChatPath === url.pathname;
                    if (!forLive && !forChat) {
                        return refuse(404);
                    }
                    const found = doorFor(req, url);
                    if ('status' in found) {
                        return refuse(found.status, found.error);
                    }
                    const { bbs, door, allowed, member } = found;
                    let refused: number | null;
                    if (forLive) {
                        spoke(req, bbs, 'space');
                        refused = live.attachBbs(req, socket, head, door, allowed, member);
                    } else if (!chat || !door.chat || !door.did) {
                        return refuse(403, NotThemselves);
                    } else if (blockedFrom(door.did, 'room')) {
                        return refuse(403, blockedFrom(door.did, 'room') ?? undefined);
                    } else {
                        refused = chat.attach(req, socket, head, {
                            did: door.did,
                            session: `bbs:${bbs.name}`,
                            address: clientAddress(req),
                            //  still the same member, known as themselves
                            valid: allowed,
                        });
                    }
                    if (refused) {
                        refuse(refused, doorError(refused));
                    }
                    return;
                }
                //  a MUD's web terminal, through the bridge (mud_bridge.ts)
                const play = /^\/mud\/play\/([a-z0-9-]{1,63})\/ws$/.exec(url.pathname);
                if (play && !labelForHost(req.headers.host, config.domain)) {
                    if (!deps.webterm || !config.mudClients.enabled || !isUpgrade(req)) {
                        return refuse(404);
                    }
                    if (req.headers.origin !== config.site.publicUrl) {
                        return refuse(403);
                    }
                    const who = signin.session(cookies(req)[Cookie]);
                    if (!who) {
                        return refuse(401);
                    }
                    const entrance = 'mud' === registry.system(play[1]!)?.kind ? registry.entrance(play[1]!) : null;
                    if (!entrance) {
                        return refuse(404);
                    }
                    const peer = acceptWebSocket(req, socket, head, MaxPaste, 'telnet');
                    return mudBridge.attach(peer, who.did, entrance.name, entrance.portal, clientAddress(req));
                }
                const service =
                    chat && ChatPath === url.pathname ? chat : live && LivePath === url.pathname ? live : null;
                if (labelForHost(req.headers.host, config.domain) || !service) {
                    return refuse(404);
                }
                if (req.headers.origin !== config.site.publicUrl) {
                    return refuse(403);
                }
                //  a view says the space version it speaks (build_versioned_interfaces.md):
                //  the header, or, as a browser can't set one, ?protocol=space=1.1;
                //  a major the hub doesn't speak refused first. None said: the
                //  hub's own pages before they said it, taken as the current one
                if (live === service) {
                    const versions = offered(req.headers[ProtocolHeader.toLowerCase()] ?? url.searchParams.get('protocol') ?? undefined, 'space');
                    const refusal = versions.length ? versionRefusal(config, 'space', versions) : null;
                    if (refusal) {
                        return refuse(400, refusal);
                    }
                }
                const session = cookies(req)[Cookie];
                const who = signin.session(session);
                if (!who || !session) {
                    return refuse(401);
                }
                const refused = service.attach(req, socket, head, {
                    did: who.did,
                    session,
                    address: clientAddress(req),
                });
                if (refused) {
                    refuse(refused);
                }
            } catch (e) {
                log(`site: WebSocket failed: ${(e as Error).message}`);
                refuse(500);
            }
        });
    }
    server.keepAliveTimeout = 120_000;
    server.headersTimeout = 125_000;
    return Object.assign(server, { liveViewers: () => live?.viewers.size ?? 0, mudShut });
}
