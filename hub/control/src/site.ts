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

import { banLogged, unbanLogged } from './bans.ts';
import { limitsQuery, nodeLimits, setNodeLimits } from './node_limits.ts';
import { SourceChecks } from './source_check.ts';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { BbsChatPath, ChatPath, type Chat } from './chat.ts';
import { SweepMs, type Voice } from './voice.ts';
import { checkVoiceFile, fileVoiceId, isFileVoice, shaOfVoice, VoiceFiles, type VoiceFileOffer } from './voice_files.ts';
import { HearChoices, speakingVoice, speechVoiceOf, voiceSettingsOf, voiceTitle, WordModelNames, type SpeechVoice, type VoiceSettings, type VoiceWords } from './voice_words.ts';
import {
    chatPageBody,
    chatPane,
    ChatScript,
    ChatScriptPath,
    MaxLabelLookups,
    VgaFontPath,
} from './chat_page.ts';
import { libraryFiles, NodeTerminals, type TerminalView } from './node_terminals.ts';
import { hearsSaid, Live, LivePath, linksOf, MaxSpoken, personId, type Entity, type PersonEntity } from './live.ts';
import { LocalesDir, Source, Strings, unitSystemOf, type Args, type UnitSystem } from './strings.ts';
import { WorldStore } from './world_store.ts';
import { BuildRights, setsFromText } from './build_rights.ts';
import { served } from './feed.ts';
import { Standings } from './standings.ts';
import { boardActedThrough, throughBoard } from './through_board.ts';
import { Building, playsOf } from './building.ts';
import { LooseThings, resetIn, ResetTimes } from './carrying.ts';
import { Drafts } from './drafts.ts';
type LivePicture = PersonEntity['picture'];
import { pageOf as liveObjectPage, type LiveObjects } from './live_objects.ts';
import { pgnOf } from './chess_game.ts';
import { objectPageBody } from './object_page.ts';
import { controlsBody, ControlsPath, ControlsScript, ControlsScriptPath } from './controls_page.ts';
import { listenBody, ListenPath, ListenScript, ListenScriptPath, NearPath } from './listen_page.ts';
import { mapPageBody, MapScript, MapScriptPath } from './map_page.ts';
import {
    blockText,
    describeSubject,
    isPersonId,
    MaxNote,
    Moderation,
    parseDuration,
    parseSubject,
    withActor,
} from './moderation.ts';
import {
    adminBody,
    AdminActPath,
    AdminAgainPath,
    AdminLogPage,
    AdminPath,
    AdminViews,
    versionsBody,
    placesBody,
    themesBody,
    boardsBody,
    logBody,
    CarriedFields,
    confirmBody,
    needsConfirm,
    pathOf,
    peopleBody,
    staleBody,
    viewOf as adminViewOf,
    type AdminAct,
    type AdminBoard,
    type AdminItems,
    type AdminPeople,
    type AdminView,
    type AdminWhat,
} from './admin_page.ts';
import { artDirs, artOnHub, AssetBlocks, resolveHash } from './asset_blocks.ts';
import { Usage as UsageTrends } from './usage.ts';
import { ComputeGrants } from './compute_grants.ts';
import {
    Access,
    askName,
    AskNames,
    forAdmins,
    inBoardRoom,
    roomBoardOf,
    type AccessGrant,
    type AccessRequest,
    DeclineWaitDays,
    fileHas,
    LapseDays,
    isBoardAsk,
    MaxAskNote,
    offeredAsks,
    roomSettingOf,
    takesMudClients,
    type BoardAsk,
} from './access.ts';
import { MudKeys, MudPagePath, type MudKey } from './mud_keys.ts';
import { whoPanel, WhoScript, WhoScriptPath } from './moderation_page.ts';
import { EveryonePath, everyoneBody, PlacesPath, placesBody as yourPlacesBody, PlacesScript, PlacesScriptPath } from './places_page.ts';
import { MapPagePath, spacePageBody, SpaceScript, SpaceScriptPath } from './space_page.ts';
import { screensByZone, stationsByZone, type RoomScreen, type RoomStation } from './stations.ts';
import { NodeScreens } from './node_screens.ts';
import { bytesWords, NodeStats } from './node_stats.ts';
import type { HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { AbuseKinds, AbuseReports, MaxContact, MaxDetails } from './abuse.ts';
import {
    artJson,
    ArtJsonPath,
    artPageBody,
    ArtPath,
    type BoardModelGroup,
    type BoardPieces,
    creditLine,
    modelPageBody,
} from './art_page.ts';
import type { BoardModels, ModelItem } from './board_models.ts';
import { DrawingModels, DrawingWorkers, modelPagePolicy, viewerFile, ViewerStyle, VoiceWorkers } from './model_files.ts';
import { boardReport, LookPreviews, PreviewFilePath, PreviewPath, previewPageBody, PreviewStyle } from './look_preview.ts';
import { gridText, parseAnsi } from './ansi.ts';
import { artHtml, ArtStyle } from './art_html.ts';
import { AtkinsonPaths, type PageTheme, pageThemeCss, ThemeCookie, ThemeChoicePath, OldThemeChoicePath, pageThemePicker, PageThemes } from './page_themes.ts';
import { MaxThemeName, Themes, themeFromForm, asPageTheme, pageThemeIdOf, valuesOf } from './themes.ts';
import { BoardThemePath, boardThemeSection, ThemeDeletePath, themeEditor, ThemePath, themesPage, ThemeScriptPath } from './theme_page.ts';
import type { AssetLibrary, PublicItem } from './assets.ts';
import type { Pictures } from './pictures.ts';
import type { Orbits } from './orbits.ts';
import type { Epic } from './epic.ts';
import { claimsOf, type MemberAssets } from './member_assets.ts';
import { sizeText, type BoardFiles } from './board_files.ts';
import type { BoardManifests } from './board_manifests.ts';
import { classOfSlot, LevelNames, modelBytes } from './levels.ts';
import type { Deck, FileCredit, HubLooks, LibraryCredit, LibraryName, LibraryVariant, LookRef, WorldLooks } from './looks.ts';
import { DeckChooser, DeckPath, deckChoices, deckTitle } from './deck_page.ts';
import { arrangeByGalleries, arrangeItems, galleryNameOrder, keptFromGallery, LibraryBrowser, libraryChoices, libraryKeyOf, libraryNameOf } from './gallery_pages.ts';
import { filesSource, readGallery } from './gallery.ts';
import type { HubGalleries, KeptGallery } from './library_import.ts';
import { ModelsChooser, ModelsPath, folderHeadings, modelChoices } from './models_page.ts';
import { LookChooser, LookPath, lookChoices, type LookOffers } from './look_page.ts';
import { LibrarySuits, libraryOf, limitFor, lookLimits } from './looks.ts';
import { budgetForLevel } from './gltf.ts';
import { plain } from './input.ts';
import { checkHere, type ModelCheck } from './model_check.ts';
import type { UploadRoom } from './building.ts';
import type { ArtKind, BoardArt } from './board_art.ts';
import { agentConfig, mudAgentConfig, nodeAgentConfig, tunnelName } from './generate.ts';
import type { NodeFiles } from './node_files.ts';
import { esc, page } from './html.ts';
import {
    MaxApplicationNote,
    MaxEntranceDescription,
    MaxEntranceTitle,
    MudPort,
    type Application,
    type Bbs,
    type Registry,
} from './registry.ts';
import type { AtClient } from './atproto.ts';
import { Directory, type DirectoryEntry } from './directory.ts';
import type { Listing } from './listing.ts';
import { lookOptionsOf, MaxLookHeight, MinLookHeight, Profiles, type Profile } from './profiles.ts';
import { PlaceSound, soundSaid, type Sound } from './place_sound.ts';
import { BuildBans, buildBanText, EntryBans, entryBanText, PlaceBans, SoundBans, soundBanText, type SoundBan, type SoundBanScope } from './sound_bans.ts';
import { AdminPowers, defaultHubWide, limitText, limitWord, powersOf, within, type HubPowers } from './hub_powers.ts';
import { HouseRules } from './house_rules.ts';
import { YourData, type Elsewhere } from './your_data.ts';
import { done, isModerateVerb, parseModerate, refused, usage as moderateUsage, type Act, type Named } from './moderate_command.ts';
import { parseReport, Presence, type DoorAccess, type ReportedMember } from './presence.ts';
import { isDid, labelForHost } from './rules.ts';
import { World, type Place, type Standing } from './world.ts';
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
import { hashToken, newToken } from './tokens.ts';
import { ipv6Groups } from './net.ts';
import { HandOffPath, portalOf, PortalRe, SessionCookie, SessionSeconds, SignOn, SignOnPath, SignOnScript, SignOnScriptPath, TicketCookie, TicketSeconds } from './signon.ts';
import {
    clientConfig,
    fileFor,
    MudPlayPath,
    mudClientConfig,
    mudPlayPath,
    mudPolicy,
    policy,
    WebTermPath,
    type WebTerm,
} from './webterm.ts';
import { MaxPaste, MudBridge } from './mud_bridge.ts';
import { acceptWebSocket, isUpgrade } from './websocket.ts';
import { answer, BoardCalls, manifest, negotiate, offered, Protocols, ProtocolHeader, protocolPage, rulesText, versionOf, versionRefusal, versionText, XrpcErrors, XrpcPath, type ProtocolName } from './protocols.ts';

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
interface DoorFound {
    bbs: Bbs;
    door: DoorAccess;
    //  whether it still holds
    allowed: () => boolean;
    //  how the BBS named them
    member: { did: string | null; user: string | null };
}

//  The session's cookie. Over https its name says __Host-, which browsers
//  let only this very site set, for all of it: a board's page, at a name
//  under the hub's, could plant a plain one (2026-12-24). cookies() gives
//  it as Cookie either way, and a plain one isn't believed there
const Cookie = 'hub_session';
//  what a browser keeps from starting to sign in until it is back
const BeganCookie = 'hub_signin';
const BeganSeconds = 60 * 60;
const HostPrefix = '__Host-';
//  the IBM VGA font (VileR's, CC BY-SA 4.0), served beside the art
const VgaFont = (() => {
    try {
        return readFileSync(new URL('../fonts/WebPlus_IBM_VGA_8x16.woff', import.meta.url));
    } catch {
        return null;
    }
})();
//  Atkinson Hyperlegible (the Braille Institute's, SIL OFL 1.1), served for
//  the themes that use it
const AtkinsonFonts = (() => {
    try {
        return {
            regular: readFileSync(new URL('../fonts/AtkinsonHyperlegible-Regular.ttf', import.meta.url)),
            bold: readFileSync(new URL('../fonts/AtkinsonHyperlegible-Bold.ttf', import.meta.url)),
        };
    } catch {
        return null;
    }
})();
//  the theme editor's script (web/theme_edit.js)
const ThemeScript = (() => {
    try {
        return readFileSync(new URL('../web/theme_edit.js', import.meta.url));
    } catch {
        return null;
    }
})();
const MaxForm = 8 * 1024;
//  a line said aloud, in characters: about 15 seconds of speech, and under
//  chat's own 400 bytes for most languages
const MaxSpokenLine = 300;
//  typed lines kept for the listening page (build_voice.md §2e): how many,
//  how long, how old a line it still speaks, and how many at an ask
const MaxSaidKept = 200;
const SaidKeptMs = 60_000;
const SaidFreshMs = 20_000;
const MaxSaidSent = 4;
//  who left lately, for the Everyone page: for how long, and how many
const LeftLatelyMs = 60 * 60 * 1000;
const MaxLeftLately = 300;
//  the most places Your places shows
const MaxPlacesShown = 300;
const MaxSpokenBytes = 400;
//  how many people near one the listening page is told of (it plays the
//  nearest eight)
const MaxNear = 50;
//  a presence report of the most members allowed fits easily
const MaxReport = 512 * 1024;
const HandleRe = /^@?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i;

//  A few attempts per address or account in a window, in memory
class Limiter {
    hits = new Map<string, number[]>();
    private swept = -Infinity;
    max: number;
    windowMs: number;
    now: () => number;
    constructor(max: number, windowMs: number, now: () => number) {
        this.max = max;
        this.windowMs = windowMs;
        this.now = now;
    }
    allow(key: string): boolean {
        const since = this.now() - this.windowMs;
        //  keys not heard from lately let go, or anyone could fill this
        if (this.hits.size > 5000 && this.now() - this.swept > Math.min(this.windowMs, 60_000)) {
            this.swept = this.now();
            for (const [k, times] of this.hits) {
                if (!times.some(t => t > since)) {
                    this.hits.delete(k);
                }
            }
        }
        const recent = (this.hits.get(key) ?? []).filter(t => t > since);
        if (recent.length >= this.max) {
            this.hits.set(key, recent);
            return false;
        }
        recent.push(this.now());
        this.hits.set(key, recent);
        return true;
    }
}

function cookies(req: IncomingMessage): Record<string, string> {
    const out: Record<string, string> = {};
    //  over https (the edge says so), only the names no other site can set
    const hostOnly = 'https' === String(req.headers['x-forwarded-proto'] ?? '').split(',').pop()?.trim();
    for (const part of (req.headers.cookie ?? '').split(';')) {
        const at = part.indexOf('=');
        if (at > 0) {
            const name = part.slice(0, at).trim();
            const value = part.slice(at + 1).trim();
            if (Cookie === name || BeganCookie === name) {
                if (!hostOnly) {
                    out[name] = value;
                }
            } else if (HostPrefix + Cookie === name || HostPrefix + BeganCookie === name) {
                out[name.slice(HostPrefix.length)] = value;
            } else {
                out[name] = value;
            }
        }
    }
    return out;
}

//  The visitor's address: behind the edge (on this machine), the one it
//  sets; the edge replaces anything the visitor sent
function clientAddress(req: IncomingMessage): string {
    const peer = req.socket.remoteAddress ?? '';
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
        .split(',')
        .pop()
        ?.trim();
    return ('127.0.0.1' === peer || '::1' === peer || '::ffff:127.0.0.1' === peer) && forwarded
        ? forwarded
        : peer;
}

//  An address as limits count it: an IPv6 one by its /64, which one home or
//  server has all of
function countedAddress(req: IncomingMessage): string {
    const address = clientAddress(req);
    //  (an IPv4 one written as IPv6 is by itself, as it is)
    const groups = /^::ffff:/i.test(address) ? null : ipv6Groups(address);
    return groups ? groups.slice(0, 4).map(g => g.toString(16)).join(':') + '::/64' : address;
}

//  A request's body as bytes, refused past |max|
function readRaw(req: IncomingMessage, max: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > max) {
                reject(new HubError('too-large', `That file is larger than ${Math.round(max / 1024 / 1024)} MB, the most the hub takes.`));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
}

//  Builders' own looks (build_looks_content.md decision 5): where they're
//  sent, the page for them, and the licences an uploader may say
const LibraryUploadPath = '/space/library/upload';
const LibraryPath = '/space/library';
const LibraryActPath = '/space/library/act';
export const UploadLicences: [string, string][] = [
    ['CC0-1.0', 'CC0: no rights kept'],
    ['CC-BY-4.0', 'CC BY 4.0: credit kept'],
    ['CC-BY-SA-4.0', 'CC BY-SA 4.0: credit kept, shared alike'],
    ['hub-only', 'all rights kept; shown on this hub only'],
];

function readBody(req: IncomingMessage, max: number): Promise<string> {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > max) {
                reject(new HubError('too-large', 'That form was too large.'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
    return new URLSearchParams(await readBody(req, MaxForm));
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

    //  ── The admin page (build_admin_page.md) ──────────────────────────
    //  For the hub's admins, with admins.page on; anyone else is told
    //  there's nothing here. Looking and acting both want a sign-in from
    //  the last admins.freshHours
    function adminGate(who: WebSession | null): 'hidden' | 'stale' | 'ok' {
        if (!config.admins.page || !who || !isAdmin(who.did)) {
            return 'hidden';
        }
        const at = who.createdAt ? Date.parse(who.createdAt) : NaN;
        return Number.isFinite(at) && now() - at <= config.admins.freshHours * 60 * 60 * 1000 ? 'ok' : 'stale';
    }
    const adminLog = () => moderation ?? new Moderation(registry.db, now);
    const adminGrants = () => new ComputeGrants(registry.db, config.compute, now, access);
    //  What |bbs| has now, from hub.json, hubctl or a grant
    function boardHas(bbs: string, what: BoardAsk): boolean {
        const rooms = () => roomSettingOf(config, bbs, w => access.has(bbs, w));
        switch (what) {
            case 'rooms':
                return !!rooms();
            case 'rooms-free':
                return 'free' === rooms()?.rooms;
            case 'rooms-offline':
                return !!rooms()?.whileOffline;
            case 'objects':
                return adminGrants().objectsFor(bbs);
            case 'types':
                return 'none' !== adminGrants().typesFor(bbs);
            case 'sign-on':
                return signOn.allows(bbs);
            case 'art':
                return fileHas(config, bbs, 'art') || access.has(bbs, 'art');
            case 'mud-clients':
                return takesMudClients(config, bbs, w => access.has(bbs, w));
        }
    }
    const adminProfiles = () => profiles ?? new Profiles(registry.db);
    function adminNameOf(did: string): string {
        const handle = adminProfiles().get(did)?.handle;
        return handle ? `@${handle} (${did})` : did;
    }
    function adminItems(): AdminItems {
        const places = boardPlaces;
        const directory = deps.directory ?? null;
        return {
            applications: [
                ...registry.applications(false),
                ...registry.applications(false, 'mud'),
                ...registry.applications(false, 'node'),
            ].filter(
                a => 'pending' === a.status
            ),
            requests: access
                .open()
                .filter(forAdmins)
                .map(request => {
                    const bbs = registry.get(request.bbs);
                    const listing = bbs ? (directory?.forBbs(bbs)?.listing ?? null) : null;
                    return {
                        request,
                        bbs,
                        listing: listing ? { name: listing.name, rating: listing.rating } : null,
                        mob:
                            'mob' === request.kind
                                ? {
                                      title:
                                          mobs?.mobs().find(o => o.bbs === request.bbs && o.rkey === request.subject)?.title ??
                                          request.subject ??
                                          '',
                                      place: world?.place(request.area)?.title ?? request.area,
                                  }
                                : null,
                    };
                }),
            rooms: places
                ? places
                      .boards()
                      .flatMap(b =>
                          places.roomsOf(b).map(room => {
                              const placeId = placeIdOf(b, room.id);
                              return { placeId, room, status: places.statusOf(placeId), changes: places.changesOf(placeId) };
                          })
                      )
                      .filter(r => 'waiting' === r.status)
                : [],
            waiting: adminGrants().waiting(),
            abuse: abuse.list(false),
            space: moderation?.reports(false) ?? [],
            looks: deps.hubLooks?.uploads({ status: 'proposed' }).length ?? 0,
        };
    }
    const adminDirectory = () => deps.directory ?? new Directory(registry, config, () => new Date(now()));
    const adminArt = () => new AssetBlocks(registry.db, now);
    //  Stage 2: each board, and what this hub lets it do
    function adminBoards(): AdminBoard[] {
        const grants = adminGrants();
        const art = adminArt();
        const directory = adminDirectory();
        return registry.list().map(bbs => ({
            bbs,
            rooms: roomSettingOf(config, bbs.name, w => access.has(bbs.name, w))?.rooms ?? null,
            objects: grants.objectsFor(bbs.name),
            types: grants.typesFor(bbs.name),
            signOn: !config.signOn.enabled
                ? 'off'
                : !signOn.allows(bbs.name)
                  ? 'not allowed'
                  : signOn.offers(bbs.name)
                    ? 'on'
                    : 'allowed',
            artRefused: !!bbs.bbsDid && art.refuses(bbs.bbsDid),
            hidden: !!bbs.bbsDid && directory.isHidden(bbs.bbsDid),
            art: boardHas(bbs.name, 'art'),
            grants: [...access.grants(bbs.name), ...access.mobGrants().filter(g => g.bbs === bbs.name && !inBoardRoom(g))],
            declined: access
                .requests({ bbs: bbs.name, status: 'declined' })
                .filter(r => !r.invitedAt && null !== access.askAgainAt(r)),
        }));
    }
    //  ...and the blocks in force
    function adminPeople(who: WebSession): AdminPeople {
        const art = adminArt();
        return {
            moderators: groups.list().some(g => g.name === config.admins.moderators) ? groups.members(config.admins.moderators) : [],
            mayName: groups.isRoot(who.did),
            blocks: adminLog().blocks(false),
            hidden: adminDirectory().hidden(),
            art: art.list(),
            refused: art.refusedPublishers(),
            bans: registry.bans(),
        };
    }
    //  What a done act says, by a fixed key, so a link can't put words on
    //  the admin page
    const AdminDone: Record<string, string> = {
        approved: 'Approved',
        rejected: 'Rejected',
        opened: 'Opened',
        refused: 'Refused',
        closed: 'Closed',
        suspended: 'Suspended',
        resumed: 'Resumed',
        blocked: 'Blocked',
        lifted: 'Lifted',
        hidden: 'Hidden',
        unhidden: 'Shown again',
        unblocked: 'Unblocked',
        accepted: 'Taking its art again',
        declined: 'Declined',
        invited: 'It may ask again',
        revoked: 'Taken back',
        set: 'Saved',
        banned: 'Banned',
        unbanned: 'Ban lifted',
        added: 'Made a moderator',
        removed: 'No longer a moderator',
    };
    function adminPage(
        res: ServerResponse,
        who: WebSession,
        status: number,
        notice?: { ok: boolean; text: string },
        view: AdminView = 'waiting',
        before: number | null = null
    ): void {
        const body =
            'boards' === view
                ? boardsBody(adminBoards(), adminNameOf, notice, registry.leaves('node'), nodeLimits(registry))
                : 'people' === view
                  ? peopleBody(adminPeople(who), adminNameOf, notice)
                  : 'log' === view
                    ? adminLogBody(before, notice)
                    : 'versions' === view
                      ? adminVersionsBody(notice)
                      : 'places' === view
                        ? placesBody(buildRights?.places() ?? [], config.space.building.builders, notice)
                        : 'themes' === view
                          ? themesBody(
                                themes.shared(true).map(t => ({
                                    id: t.id,
                                    name: t.name,
                                    by: t.values.by,
                                    colours: [t.values.colours.bg, t.values.colours.fg, t.values.colours.accent],
                                    stopped: t.stopped,
                                })),
                                notice
                            )
                          : adminBody(adminItems(), adminNameOf, notice);
        const Titles: Record<AdminView, string> = { waiting: 'What waits', boards: 'Systems', people: 'People', places: 'Places', themes: 'Themes', log: 'The log', versions: 'Versions' };
        send(res, status, page(`Admin: ${Titles[view] ?? view}`, body, who));
    }
    //  What each system last spoke (protocols.ts), for the Versions page
    function adminVersionsBody(notice?: { ok: boolean; text: string }): string {
        const kinds = new Map(registry.leaves().map(b => [b.name, b.kind as string]));
        const rows = registry.protocolsSpoken().map(r => ({ ...r, kind: kinds.get(r.name) ?? '' }));
        const current = Object.fromEntries(Object.entries(Protocols).map(([name, p]) => [name, p.version]));
        return versionsBody(rows, current, config.protocols.behindMajors, notice);
    }
    //  Stage 3: the log a page at a time, from |before| back, and the usage
    //  totals of the last two weeks, as hubctl space log and usage read them
    function adminLogBody(before: number | null, notice?: { ok: boolean; text: string }): string {
        const entries = adminLog().latest(AdminLogPage + 1, before);
        const older = entries.length > AdminLogPage ? entries[AdminLogPage - 1]!.id : null;
        return logBody(entries.slice(0, AdminLogPage), older, new UsageTrends(registry).days(14), adminNameOf, notice);
    }
    //  Does what an admin's button says, as its hubctl command does, logged
    //  as theirs. Returns the done key and what it was done to
    function adminDo(who: WebSession, what: AdminWhat, id: string, act: AdminAct, form: URLSearchParams): [string, string] {
        return withActor(`web:${who.did}`, (): [string, string] => {
            const text = (name: string) => (form.get(name) ?? '').slice(0, 300);
            //  the hub's moderators, named by its root admin alone
            if ('moderator' === what && ('add' === act || 'remove' === act)) {
                if (!groups.isRoot(who.did)) {
                    throw new HubError('usage', "Only the hub's root admin names its moderators.");
                }
                const handle = id.replace(/^@/, '').toLowerCase();
                const did = isDid(id)
                    ? id
                    : ((registry.db.prepare('SELECT did FROM profile WHERE lower(handle) = ?').get(handle) as { did: string } | undefined)?.did ?? null);
                if (!did) {
                    throw new HubError('usage', `Nobody has signed in here as @${handle}: give their DID, or ask them to sign in first.`);
                }
                if ('add' === act) {
                    if (isAdmin(did)) {
                        throw new HubError('usage', "They're one of this hub's admins already.");
                    }
                    groups.add(config.admins.moderators, [did], "The hub's moderators (admins.moderators)");
                    adminLog().log('moderator-add', did, text('reason'));
                    return ['added', did];
                }
                groups.remove(config.admins.moderators, [did]);
                adminLog().log('moderator-remove', did);
                return ['removed', did];
            }
            if ('application' === what && 'approve' === act) {
                const bbs = registry.approve(id);
                adminLog().log('approve', bbs.name, `for ${bbs.sysopDid}`);
                return ['approved', bbs.name];
            }
            if ('request' === what || 'grant' === what || 'declined' === what) {
                const n = Number(id);
                if (!Number.isInteger(n) || n < 1) {
                    throw new HubError('usage', 'Not a request or grant number.');
                }
                if ('request' === what && 'approve' === act) {
                    const { request } = access.approve(n);
                    return ['approved', `${request.bbs}: ${askName(request)}`];
                }
                if ('request' === what && 'decline' === act) {
                    const request = access.decline(n, text('reason'));
                    return ['declined', `${request.bbs}: ${askName(request)}`];
                }
                if ('declined' === what && 'invite' === act) {
                    const request = access.invite(n);
                    return ['invited', `${request.bbs}: ${askName(request)}`];
                }
                if ('grant' === what && 'revoke' === act) {
                    const grant = access.revoke(n);
                    return ['revoked', `${grant.bbs}: ${askName(grant)}`];
                }
            }
            if ('ban' === what && 'ban' === act) {
                const { removed } = banLogged(registry, id, text('reason'));
                log(`admin page: banned ${id}${removed.length ? `, removing ${removed.join(', ')}` : ''}`);
                return ['banned', id];
            }
            if ('ban' === what && 'unban' === act) {
                unbanLogged(registry, id);
                return ['unbanned', id];
            }
            //  a place's owners or builders (build_building.md step 2), as
            //  hubctl world owners and builders do (handles there only)
            if ('place' === what && 'set' === act) {
                if (!buildRights) {
                    throw new HubError('not-found', "This hub's common space is off.");
                }
                //  when it's reset (build_building.md step 10c)
                if (form.has('reset-every') || form.has('reset-empty')) {
                    const every = Number(text('reset-every') || 0);
                    const empty = Number(text('reset-empty') || 0);
                    buildRights.setReset(id, every, empty, `web:${who.did}`);
                    building?.reload();
                    adminLog().log('place-reset', id, `every ${every || 'never'} hours, empty ${empty || 'never'} minutes`);
                    return ['set', id];
                }
                //  what typing may do there (build_building.md step 5c)
                if (form.has('rules')) {
                    const rule = text('rules');
                    const changed = buildRights.setRules(id, rule, `web:${who.did}`);
                    adminLog().log('place-rules', id, rule);
                    log(`admin page: ${id}'s typing ${changed ? 'now' : 'already'} ${rule}`);
                    return ['set', id];
                }
                const field = form.has('owners') ? 'owners' : form.has('mods') ? 'mods' : 'build';
                const sets = setsFromText(text(field));
                const by = `web:${who.did}`;
                const changed =
                    'owners' === field
                        ? buildRights.setOwners(id, sets, by)
                        : 'mods' === field
                          ? buildRights.setModerators(id, sets, by)
                          : buildRights.setBuilders(id, sets, by);
                const named = { owners: 'owners', mods: 'moderators', build: 'builders' }[field];
                adminLog().log(`place-${named}`, id, sets.join(', ') || 'none');
                log(`admin page: ${id}'s ${named} ${changed ? 'now' : 'already'} ${sets.join(', ') || 'none'}`);
                return ['set', id];
            }
            //  a place put back as built now (build_building.md step 10c)
            if ('place' === what && 'reset' === act) {
                if (!worldStore) {
                    throw new HubError('not-found', "This hub's common space is off.");
                }
                //  (no one walking the world here: straight in the store)
                const n = building
                    ? building.resetPlace(id, `web:${who.did}`)
                    : resetIn(new LooseThings(worldStore.db), new ResetTimes(worldStore.db), new Map(worldStore.instances().map(i => [i.id, i.place])), id, now()).length;
                adminLog().log('place-reset-now', id, `${n} home`);
                log(`admin page: ${id} reset: ${n} things home`);
                return ['reset', id];
            }
            //  a shared theme stopped, or let be shared again (step 5)
            if ('theme' === what && ('hide' === act || 'unhide' === act)) {
                const t = themes.get(Number(id));
                if (!t || !themes.stop(t.id, 'hide' === act)) {
                    throw new HubError('usage', 'There is no such theme.');
                }
                adminLog().log('hide' === act ? 'theme-stop' : 'theme-allow', `theme:${t.id}`, `${t.name} by ${t.values.by}`);
                log(`admin page: theme ${t.id} ${'hide' === act ? 'stopped' : 'shared again'}`);
                return ['hide' === act ? 'stopped' : 'allowed', t.name];
            }
            if ('nodes' === what && 'set' === act && 'limits' === id) {
                const set = setNodeLimits(
                    registry,
                    { image: form.get('image'), text: form.get('text'), ansi: form.get('ansi'), model: form.get('model'), audio: form.get('audio') },
                    `web:${who.did}`
                );
                log(`admin page: node file limits now ${limitsQuery(set)}`);
                return ['set', 'node file limits'];
            }
            if ('application' === what && 'reject' === act) {
                const app = registry.reject(id, text('reason'));
                adminLog().log('reject', app.name, app.reason ?? '');
                return ['rejected', app.name];
            }
            if ('room' === what && ('approve' === act || 'refuse' === act)) {
                if (!boardPlaces) {
                    throw new HubError('not-found', "This hub doesn't take boards' rooms.");
                }
                const why = boardPlaces.setStatus(id, 'approve' === act ? 'open' : 'refused');
                if (why) {
                    throw new HubError('not-found', why);
                }
                adminLog().log('room', id, act);
                return ['approve' === act ? 'opened' : 'refused', id];
            }
            if (('program' === what || 'type' === what) && 'approve' === act) {
                adminGrants().approve(what, id, text('note'));
                return ['approved', `${what} ${id.slice(0, 12)}`];
            }
            if (('abuse' === what || 'space' === what) && 'close' === act) {
                const n = Number(id);
                if (!Number.isInteger(n) || n < 1) {
                    throw new HubError('usage', 'Not a report number.');
                }
                if ('abuse' === what) {
                    abuse.close(n, text('outcome'));
                } else if (moderation) {
                    moderation.closeReport(n, text('outcome'));
                } else {
                    throw new HubError('not-found', 'This hub has no common space.');
                }
                return ['closed', `report ${n}`];
            }
            if ('board' === what && ('suspend' === act || 'resume' === act)) {
                const bbs = registry.setState(id, 'suspend' === act ? 'suspended' : 'active', text('reason'));
                if ('suspend' === act) {
                    adminLog().log('suspend', bbs.name, bbs.stateReason ?? '');
                } else {
                    adminLog().log('resume', bbs.name);
                }
                return ['suspend' === act ? 'suspended' : 'resumed', bbs.name];
            }
            if ('block' === what && 'block' === act) {
                const subject = parseSubject(id);
                if (subject.startsWith('did:') && isAdmin(subject)) {
                    throw new HubError('usage', "They're one of this hub's admins.");
                }
                const scope = 'room' === form.get('scope') ? 'room' : 'space';
                if (adminLog().blockOf([subject], scope)) {
                    throw new HubError('usage', `${describeSubject(subject)} is blocked there already.`);
                }
                adminLog().block(subject, scope, {
                    forMs: parseDuration(form.get('for') ?? '1d'),
                    reason: text('reason'),
                });
                chat?.sweep();
                live?.tick();
                return ['blocked', subject];
            }
            if ('block' === what && 'lift' === act) {
                const n = Number(id);
                if (!Number.isInteger(n) || n < 1) {
                    throw new HubError('usage', 'Not a block number.');
                }
                const block = adminLog().unblock(n);
                return ['lifted', block.subject];
            }
            if ('listing' === what && ('hide' === act || 'unhide' === act)) {
                if (!isDid(id)) {
                    throw new HubError('usage', `"${id}" is not a did:plc or did:web.`);
                }
                if ('hide' === act) {
                    adminDirectory().hide(id, text('reason'));
                } else {
                    adminDirectory().unhide(id);
                }
                return ['hide' === act ? 'hidden' : 'unhidden', id];
            }
            if ('art' === what && ('block' === act || 'unblock' === act)) {
                const hash = resolveHash(id, artOnHub(artDirs(config)));
                if ('block' === act) {
                    adminArt().block(hash, text('reason'));
                    return ['blocked', hash.slice(0, 12)];
                }
                if (!adminArt().unblock(hash)) {
                    throw new HubError('not-found', `${hash.slice(0, 12)} wasn't blocked.`);
                }
                return ['unblocked', hash.slice(0, 12)];
            }
            if ('publisher' === what && ('refuse' === act || 'accept' === act)) {
                if ('refuse' === act) {
                    if (isAdmin(id)) {
                        throw new HubError('usage', "That's one of this hub's admins.");
                    }
                    adminArt().refuse(id, text('reason'));
                    return ['refused', id];
                }
                if (!adminArt().accept(id)) {
                    throw new HubError('not-found', `${id}'s art wasn't refused.`);
                }
                return ['accepted', id];
            }
            throw new HubError('usage', 'That button was not understood.');
        });
    }
    const abuseLimit = new Limiter(5, 60 * 60 * 1000, now);
    const abuseDayLimit = new Limiter(200, 24 * 60 * 60 * 1000, now);
    const muteLimit = new Limiter(60, 60 * 60 * 1000, now);
    //  live objects used from their pages, by one person in a minute
    const useLimit = new Limiter(30, 60 * 1000, now);
    //  sign-on tickets a BBS redeems in a minute
    const redeemLimit = new Limiter(120, 60 * 1000, now);
    //  where signing in leads
    const home = profiles ? '/me' : '/bbs';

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
                ...(who && config.admins.page && isAdmin(who.did) ? [['nav.admin', AdminPath]] : []),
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
                        signedIn: !!who && !!live,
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

    //  What someone agrees to by signing in: the hub's age, and its terms
    function agreementText(): string {
        const age = config.policy.minimumAge;
        const docs = [
            config.policy.termsFile ? '<a href="/terms">terms of service</a>' : '',
            config.policy.privacyFile ? '<a href="/privacy">privacy notice</a>' : '',
        ].filter(Boolean);
        const parts = [
            age ? `I'm ${age} or older` : '',
            docs.length ? `I agree to this hub's ${docs.join(' and ')}` : '',
        ].filter(Boolean);
        return parts.join(', and ');
    }

    function agreement(): string {
        const text = agreementText();
        return text
            ? `<p><label><input type="checkbox" name="agree" value="yes" required> ${text}.</label></p>`
            : '';
    }

    function landing(error?: string): string {
        const intro = profiles
            ? `<p>Sign in to take part in this hub's common space, or to register your system: a registered system
gets an address under <code>${esc(config.domain)}</code>, reachable from anywhere without opening any ports.</p>`
            : `<p>Run a system of your own? Register it here, and it gets an address under
<code>${esc(config.domain)}</code>, reachable from anywhere without opening any ports.</p>`;
        return page(
            profiles ? 'Sign in' : 'Register your system',
            `${intro}
${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/signin">
${agreement()}
${
    config.site.signInServer && signin.startAt
        ? `<p><button name="via" value="server">Sign in with Bluesky</button></p>
<p class="hint">Bluesky's own sign-in page asks for your password the first time; after that it remembers
you in this browser, and you only approve. On another AT server? Give your handle instead:</p>`
        : ''
}
<label for="handle">Sign in with your Bluesky (AT Protocol) handle</label>
<input type="text" id="handle" name="handle" placeholder="you.bsky.social" autocomplete="username">
<button name="via" value="handle" class="primary">Sign in</button>
</form>
<p class="hint">Signing in only tells the hub who you are. It can't post or read anything in your account,
and it keeps no access to it afterwards.</p>
<p><a href="/">Back to the directory</a></p>`
        );
    }

    function bbsRow(bbs: Bbs): string {
        const status =
            'suspended' === bbs.state
                ? `suspended by the hub${bbs.stateReason ? `: ${esc(bbs.stateReason)}` : ''}${
                      config.contact.abuse
                          ? ` (write to <a href="mailto:${esc(config.contact.abuse)}">${esc(config.contact.abuse)}</a>)`
                          : ''
                  }`
                : bbs.connected
                  ? 'connected'
                  : 'not connected';
        const actions =
            'active' === bbs.state
                ? `<form class="inline" method="post" action="/bbs/rotate"><input type="hidden" name="name" value="${esc(
                      bbs.name
                  )}"><button>New token</button></form>`
                : '';
        const directory = deps.directory;
        const listed = !directory
            ? ''
            : directory.forBbs(bbs)
              ? '<br><span class="dim">listed in the directory</span>'
              : bbs.bbsDid
                ? `<br><span class="dim">not listed yet: its listing must name https://${esc(bbs.name)}.${esc(
                      config.domain
                  )}</span>`
                : '<br><span class="dim">not listed: no Bluesky account given for it</span>';
        const kind = 'mud' === bbs.kind ? ' <span class="dim">(MUD)</span>' : '';
        return `<tr><td><strong>${esc(bbs.name)}</strong>.${esc(config.domain)}${kind}${listed}</td><td>${status}</td><td>${actions}</td></tr>`;
    }

    //  Why a sysop's account is too new to register here, if it is (H9)
    async function accountTooNew(did: string, what = 'systems'): Promise<string | null> {
        const days = config.registration.minAccountAgeDays;
        if (!days) {
            return null;
        }
        let made: string | null;
        try {
            if (!deps.at) {
                throw new Error('no AT client');
            }
            made = await deps.at.accountCreated(did);
        } catch (e) {
            log(`site: couldn't check how old ${did} is: ${(e as Error).message}`);
            return "This hub couldn't check how old your account is just now. Try again in a while.";
        }
        if (null === made) {
            //  a did:web says nothing of its age: the admin judges, if there is one
            return config.registration.approval
                ? null
                : `This hub can't tell how old a did:web account is, so it can't register ${what} for it.`;
        }
        const ready = Date.parse(made) + days * 24 * 60 * 60 * 1000;
        if (ready > now()) {
            return `This hub registers ${what} for accounts at least ${days} days old. Yours will be on ${new Date(
                ready
            )
                .toISOString()
                .slice(0, 10)}.`;
        }
        return null;
    }

    //  A sysop's applications, waiting or turned down (H9)
    function applicationList(who: WebSession): string {
        const apps = [...registry.applicationsFor(who.did), ...registry.applicationsFor(who.did, 'mud')];
        if (!apps.length) {
            return '';
        }
        const row = (a: Application) =>
            'pending' === a.status
                ? `<tr><td><strong>${esc(a.name)}</strong>.${esc(config.domain)}</td><td>waiting for the hub's admin, since ${esc(
                      a.createdAt.slice(0, 10)
                  )}</td><td><form class="inline" method="post" action="/bbs/withdraw"><input type="hidden" name="name" value="${esc(
                      a.name
                  )}"><button class="danger">Withdraw</button></form></td></tr>`
                : `<tr><td><strong>${esc(a.name)}</strong>.${esc(config.domain)}</td><td>not approved${
                      a.reason ? `: ${esc(a.reason)}` : ''
                  }</td><td></td></tr>`;
        const waiting = apps.some(a => 'pending' === a.status)
            ? `<p class="hint">The answer appears here: the hub sends no email. Once a system is approved it moves to the
list above, with a <strong>New token</strong> button for its agent config.</p>`
            : '';
        return `<h2>Your applications</h2>
<table><tr><th>System</th><th>Status</th><th></th></tr>${apps.map(row).join('')}</table>${waiting}`;
    }

    //  What each of a sysop's active BBSes may do on this hub, where that
    //  comes from, its requests, and asking for more
    //  (build_access_requests.md)
    function accessSection(who: WebSession, notice?: { ok: boolean; text: string }): string {
        const mine = registry.listForSysop(who.did).filter(b => 'active' === b.state);
        const offered = offeredAsks(config);
        if (!mine.length || !offered.length) {
            return '';
        }
        const day = (iso: string) => esc(iso.slice(0, 10));
        const boards = mine.map(bbs => {
            const latest = access.latestFor(bbs.name);
            const granted = new Map(access.grants(bbs.name).map(g => [g.what, g]));
            const askable: BoardAsk[] = [];
            const items = offered.map(what => {
                const name = esc(AskNames[what]);
                if (boardHas(bbs.name, what)) {
                    const g = granted.get(what);
                    const from = fileHas(config, bbs.name, what)
                        ? "set by the hub's admin"
                        : g
                          ? `approved ${day(g.grantedAt)}`
                          : "set by the hub's admin";
                    return `<li><strong>Yes:</strong> ${name} <span class="dim">(${from})</span></li>`;
                }
                const r = latest.get(what);
                if (r && 'open' === r.status) {
                    return `<li><strong>Asked:</strong> ${name} <span class="dim">(${day(r.askedAt)}, waiting for the hub's admins)</span>
<form class="inline" method="post" action="/bbs/ask/withdraw"><input type="hidden" name="id" value="${r.id}"><button class="danger">Withdraw</button></form></li>`;
                }
                const wait = r ? access.askAgainAt(r) : null;
                if (r && 'declined' === r.status) {
                    if (!wait) askable.push(what);
                    return `<li><strong>Declined:</strong> ${name} <span class="dim">(${day(r.decidedAt ?? r.askedAt)}${
                        r.reason ? `: ${esc(r.reason)}` : ''
                    }${wait ? `; you may ask again from ${day(wait)}` : r.invitedAt ? '; the admins invite you to ask again' : ''})</span></li>`;
                }
                const needs =
                    'rooms-offline' === what && !boardHas(bbs.name, 'rooms')
                        ? 'rooms'
                        : 'types' === what && !boardHas(bbs.name, 'objects')
                          ? 'objects'
                          : null;
                if (needs) {
                    return `<li><span class="dim">No: ${name} (ask for ${esc(AskNames[needs])} first)</span></li>`;
                }
                askable.push(what);
                return `<li><span class="dim">No:</span> ${name}${
                    r && 'lapsed' === r.status ? ' <span class="dim">(your last request lapsed unanswered)</span>' : ''
                }</li>`;
            });
            const form = askable.length
                ? `<form method="post" action="/bbs/ask">
<input type="hidden" name="name" value="${esc(bbs.name)}">
<label for="ask-${esc(bbs.name)}">Ask for</label>
<select id="ask-${esc(bbs.name)}" name="what">${askable
                      .map(a => `<option value="${a}">${esc(AskNames[a])}</option>`)
                      .join('')}</select>
${
                      askable.includes('art')
                          ? `<p><label><input type="checkbox" name="rights" value="yes"> If asking for its art: it has the right to publish the art and models it publishes, as their licences and credits say, and lets this hub show them (<a href="/terms">terms</a>, section 5a)</label></p>
`
                          : ''
                  }<label for="note-${esc(bbs.name)}">A note for the admins (optional): what you'll do with it</label>
<textarea id="note-${esc(bbs.name)}" name="note" rows="3" maxlength="${MaxAskNote}"></textarea>
<button>Ask</button>
</form>`
                : '';
            return `<h3>${esc(bbs.name)}</h3>
<ul>${items.join('')}</ul>
${form}`;
        });
        return `<h2 id="access">What your systems may do here</h2>
${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
<p class="hint">The hub's admins decide each request, and their answer shows on this page. After a decline,
you may ask for that again after ${DeclineWaitDays} days. A request nobody answers lapses after ${LapseDays} days.</p>
${boards.join('')}`;
    }

    //  A sysop's mobs, and the places whose rule keeps each out: where it
    //  was kept out lately, and its record's other places; asking each to
    //  let it visit, and what came of asking (build_access_requests.md §3)
    function mobsSection(who: WebSession, notice?: { ok: boolean; text: string }): string {
        if (!mobs) {
            return '';
        }
        const mine = new Set(registry.listForSysop(who.did).filter(b => 'active' === b.state).map(b => b.name));
        const own = mobs.mobs().filter(o => mine.has(o.bbs));
        if (!own.length) {
            return '';
        }
        const day = (iso: string) => esc(iso.slice(0, 10));
        const whose = (placeId: string) => {
            const board = roomBoardOf({ area: placeId });
            return board ? `${esc(board)}'s room` : "the hub's place";
        };
        const titleOf = (placeId: string) => world?.place(placeId)?.title ?? placeId;
        const items = own.map(o => {
            const places = mobs.askable(o);
            const granted = access.mobGrants().filter(g => g.bbs === o.bbs && g.subject === o.rkey);
            const rows = places.map(({ place, tried }) => {
                const r = access.latestMob(o.bbs, o.rkey, place.id);
                const name = `${esc(place.title)} <span class="dim">(${whose(place.id)}${
                    tried ? `; kept it out ${day(new Date(tried).toISOString())}` : ''
                })</span>`;
                if (r && 'open' === r.status) {
                    return `<li><strong>Asked:</strong> ${name} <span class="dim">(${day(r.askedAt)}, waiting)</span>
<form class="inline" method="post" action="/bbs/ask/withdraw"><input type="hidden" name="id" value="${r.id}"><button class="danger">Withdraw</button></form></li>`;
                }
                const wait = r ? access.askAgainAt(r) : null;
                const declined =
                    r && 'declined' === r.status
                        ? ` <span class="dim">(declined ${day(r.decidedAt ?? r.askedAt)}${r.reason ? `: ${esc(r.reason)}` : ''}${
                              wait ? `; you may ask again from ${day(wait)}` : ''
                          })</span>`
                        : r && 'lapsed' === r.status
                          ? ' <span class="dim">(your last request lapsed unanswered)</span>'
                          : '';
                const ask = wait
                    ? ''
                    : `<form method="post" action="/bbs/ask-mob">
<input type="hidden" name="bbs" value="${esc(o.bbs)}"><input type="hidden" name="mob" value="${esc(o.rkey)}"><input type="hidden" name="place" value="${esc(place.id)}">
<label for="mobnote-${esc(o.rkey)}-${esc(place.id)}">A note (optional)</label>
<input id="mobnote-${esc(o.rkey)}-${esc(place.id)}" name="note" maxlength="${MaxAskNote}">
<button>Ask to visit</button></form>`;
                return `<li>${name}${declined}${ask}</li>`;
            });
            const yes = granted.map(
                g => `<li><strong>May visit:</strong> ${esc(titleOf(g.area))} <span class="dim">(${whose(g.area)}, approved ${day(g.grantedAt)})</span></li>`
            );
            const none =
                rows.length || yes.length
                    ? ''
                    : `<li class="dim">No place keeps it out${'any' === o.mob!.roams ? ' lately' : ''}.</li>`;
            return `<h3>${esc(o.title)} <span class="dim">${esc(o.bbs)}</span></h3>
<ul>${yes.join('')}${rows.join('')}${none}</ul>`;
        });
        return `<h2 id="mobs">Where your mobs may go</h2>
${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
<p class="hint">A place may keep other systems' mobs out. You can ask one to let your mob visit: the hub's
admins decide for the hub's places, a system's sysop for its rooms. After a decline, you may ask that place
again after ${DeclineWaitDays} days; a request nobody answers lapses after ${LapseDays} days.</p>
${items.join('')}`;
    }

    //  The mobs asking into |bbs|'s rooms, for its sysop, and those let in
    function roomRequestsPage(who: WebSession, bbs: string, notice?: { ok: boolean; text: string }): string {
        const rooms = world?.places.filter(p => p.owner === bbs).map(p => p.id) ?? [];
        const titleOf = (placeId: string) => world?.place(placeId)?.title ?? 'a room since gone';
        const mobTitle = (r: { bbs: string; subject: string | null }) =>
            mobs?.mobs().find(o => o.bbs === r.bbs && o.rkey === r.subject)?.title ?? r.subject ?? '';
        const when = (iso: string) => esc(iso.slice(0, 16).replace('T', ' '));
        const button = (action: string, id: number, label: string, reason = false) =>
            `<form class="inline" method="post" action="/space/requests"><input type="hidden" name="id" value="${id}"><input type="hidden" name="act" value="${action}">${
                reason ? '<input name="reason" maxlength="300" placeholder="a reason, shown to its keeper"> ' : ''
            }<button>${label}</button></form>`;
        const open = access.open().filter(r => 'mob' === r.kind && rooms.includes(r.area));
        const asking = open.map(
            r => `<article><h3>${esc(mobTitle(r))} <span class="dim">${esc(r.bbs)}'s mob</span> asks to visit ${esc(titleOf(r.area))}</h3>
<p class="dim">#${r.id}, asked ${when(r.askedAt)} UTC by ${esc(adminNameOf(r.owner))}</p>
${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : ''}
<p>${button('approve', r.id, 'Let it visit')} ${button('decline', r.id, 'Decline', true)}</p></article>`
        );
        const granted = access.mobGrants(rooms).map(
            g => `<li>${esc(mobTitle(g))} <span class="dim">(${esc(g.bbs)}'s)</span> may visit ${esc(titleOf(g.area))} <span class="dim">(since ${when(g.grantedAt)} UTC)</span> ${button('revoke', g.id, 'Take back')}</li>`
        );
        const declined = access
            .requests({ kind: 'mob', status: 'declined' })
            .filter(r => rooms.includes(r.area) && !r.invitedAt && null !== access.askAgainAt(r))
            .map(
                r => `<li>Declined: ${esc(mobTitle(r))} <span class="dim">(${esc(r.bbs)}'s)</span> into ${esc(titleOf(r.area))} <span class="dim">(${when(r.decidedAt ?? r.askedAt)} UTC)</span> ${button('invite', r.id, 'Let it ask again')}</li>`
            );
        return page(
            `Mobs asking into ${bbs}'s rooms`,
            `${notice ? `<p class="notice ${notice.ok ? 'ok' : 'bad'}" role="${notice.ok ? 'status' : 'alert'}">${esc(notice.text)}</p>` : ''}
<p>Other systems' mobs your rooms keep out may ask to visit. You decide for ${esc(bbs)}'s rooms; a mob you let
in may visit until you take it back. A decline's reason is shown to its keeper, who may ask again after ${DeclineWaitDays} days.</p>
<h2>Asking</h2>
${asking.join('\n') || '<p class="dim">None.</p>'}
<h2>Let in</h2>
${granted.length ? `<ul>${granted.join('')}</ul>` : '<p class="dim">None.</p>'}
${declined.length ? `<h2>Declined lately</h2><ul>${declined.join('')}</ul>` : ''}
<p><a href="/space">Cyberspace</a> · <a href="/space/reports">Reports in your rooms</a></p>`,
            who
        );
    }

    //  What a sysop confirms of their BBS's content, from the ratings this
    //  hub lists
    function ratingText(): string {
        const ratings = config.directory.ratings;
        const highest = ratings.includes('adult')
            ? 'adult'
            : ratings.includes('mature')
              ? 'mature'
              : 'general';
        return 'general' === highest
            ? 'My system is suitable for everyone: nothing adult, explicit or mature (a "general" rating).'
            : `Nothing on my system goes beyond a "${highest}" rating, and its listing says so.`;
    }

    function dashboard(
        who: WebSession,
        error?: string,
        values: Record<string, string> = {},
        accessNotice?: { ok: boolean; text: string },
        mobsNotice?: { ok: boolean; text: string }
    ): string {
        const mine = registry.systems(who.did);
        const max = config.registration.maxBbsPerSysop;
        const canAdd = config.registration.open && mine.length < max;
        const firstToken = mine.some(b => 'active' === b.state && !b.lastConnectedAt && !b.connected)
            ? '<p class="hint">To connect a system for the first time, press <strong>New token</strong> to get its agent config.</p>'
            : '';
        const list = mine.length
            ? `<table><tr><th>System</th><th>Status</th><th></th></tr>${mine.map(bbsRow).join('')}</table>${firstToken}`
            : '<p class="dim">You have no systems registered here yet.</p>';
        const remove = mine.length
            ? `<h2>Remove a system</h2>
<form method="post" action="/bbs/remove">
<label for="rname">Type the name of the system to remove</label>
<input type="text" id="rname" name="name" autocomplete="off">
<button class="danger">Remove it</button>
</form>
<p class="hint">Its tunnel stops working, and the hub stops showing it and answering for its handle. What the
hub holds about it is deleted, its art among it, except: its name, held for 90 days so nobody else takes it
straight away; its daily usage totals; and any abuse reports or moderation records about it. See the
<a href="/privacy">privacy notice</a>.</p>`
            : '';
        const add = canAdd ? '<p><a href="/register">Register another system</a></p>' : '';
        return page(
            'Your systems',
            `${error ? `<p class="error">${esc(error)}</p>` : ''}${list}${entranceSection(mine)}${boardThemeSection(
                mine.filter(b => 'bbs' === b.kind && 'active' === b.state).map(b => ({ name: b.name, theme: themes.boardTheme(b.name) })),
                [...themes.mine(who.did), ...themes.shared().filter(t => t.owner !== who.did)]
            )}${filesSection(mine)}${accessSection(who, accessNotice)}${mobsSection(who, mobsNotice)}${applicationList(who)}${add}${account(mine)}${remove}`,
            who
        );
    }

    //  What the hub keeps of each of a sysop's boards' files, from its
    //  manifest (build_board_manifest.md), and what it refused and why
    function filesSection(mine: Bbs[]): string {
        const files = deps.boardFiles;
        if (!files) {
            return '';
        }
        const limits = config.assets.boardFiles;
        const parts = mine
            .filter(b => 'bbs' === b.kind && 'active' === b.state)
            .map(b => {
                const u = files.usage(b.name);
                const refused = files.refused(b.name);
                if (!u.files && !refused.length) {
                    return '';
                }
                const list = refused.length
                    ? `<p>Not kept:</p><ul>${refused
                          .slice(0, 50)
                          .map(f => `<li><code>${esc(f.sha256.slice(0, 12))}</code> (${esc(String(f.kind))}): it ${esc(f.reason)}</li>`)
                          .join('')}</ul>${refused.length > 50 ? `<p class="dim">And ${refused.length - 50} more.</p>` : ''}`
                    : '';
                //  its looks at each level, and how each measures against this
                //  hub's budget for it (asset levels, steps 1 and 2)
                const measures = deps.boardManifests?.measures(b.name) ?? [];
                const unmeasured = (deps.boardManifests?.lookFiles(b.name) ?? []).filter(f => !measures.some(m => m.file.sha256 === f.sha256 && m.file.level === f.level));
                const looks =
                    measures.length || unmeasured.length
                        ? `<p>Its looks, each at its level:</p><ul>${[
                              ...measures.map(
                                  m =>
                                      `<li><code>${esc(m.file.sha256.slice(0, 12))}</code> ${esc(m.file.slot ? `slot ${m.file.slot}` : 'a record')}, ${esc(m.file.level ? LevelNames[m.file.level] : 'a level this hub does not know')}${m.file.said ? '' : ' (said by none: its kind’s)'}, ${'checked' === m.file.made ? 'drafted by a tool and checked' : 'made by hand'}: ${esc(m.measured)}${
                                          m.over.length ? `. <strong>Over this hub's budget:</strong> ${esc(m.over.join('; '))}` : ', within its budget'
                                      }${m.refused ? `. <strong>Refused here:</strong> ${esc(m.refused)}; the hub's own look shows instead` : ''}${deps.lookPreviews && m.file.slot && 'model' === m.file.kind ? ` (<a href="${PreviewPath}?board=${encodeURIComponent(b.name)}&amp;slot=${encodeURIComponent(m.file.slot)}">see it</a>)` : ''}</li>`
                              ),
                              ...unmeasured.map(
                                  f =>
                                      `<li><code>${esc(f.sha256.slice(0, 12))}</code> ${esc(f.slot ? `slot ${f.slot}` : 'a record')}, ${esc(f.level ? LevelNames[f.level] : 'a level this hub does not know')}: ${f.level ? 'not fetched yet' : 'kept, not drawn'}</li>`
                              ),
                          ]
                              .slice(0, 50)
                              .join('')}</ul>${rulesText(config.assets.levels.rules).replace('<p>', '<p class="dim">')}`
                        : '';
                return `<h3>${esc(b.name)}</h3>
<p>${u.files} file(s) taken from its manifest, ${esc(sizeText(u.bytes))} of the ${esc(sizeText(limits.totalBytes))} this hub keeps for a board;
${u.kept} fetched from the board so far.${u.kept < u.files ? ' The rest come while it is connected.' : ''}</p>
${list}${looks}`;
            })
            .filter(Boolean);
        return parts.length
            ? `<h2>Files the hub keeps</h2>
<p class="hint">Your board serves its own files (models, art, programs); the hub keeps copies, within the limits on <a href="/protocol">its protocol page</a>.</p>
${parts.join('\n')}`
            : '';
    }

    //  Each of a sysop's active MUDs' entrances (build_headed_leaves.md): its
    //  title and description on the map
    function entranceSection(mine: Bbs[]): string {
        return mine
            .filter(b => 'mud' === b.kind && 'active' === b.state)
            .map(b => {
                const e = registry.entrance(b.name);
                return e
                    ? `<h2>${esc(b.name)}'s entrance</h2>
<p class="hint">The place on the map where players go in, through the portal <code>${esc(e.portal)}</code>.</p>
<form method="post" action="/bbs/entrance"><input type="hidden" name="name" value="${esc(b.name)}">
<label for="etitle-${esc(b.name)}">Title</label>
<input type="text" id="etitle-${esc(b.name)}" name="title" value="${esc(e.title)}" maxlength="${MaxEntranceTitle}" required>
<label for="edesc-${esc(b.name)}">Description</label>
<textarea id="edesc-${esc(b.name)}" name="description" rows="2" maxlength="${MaxEntranceDescription}">${esc(e.description)}</textarea>
<button>Save</button>
</form>`
                    : '';
            })
            .join('');
    }

    //  The form to register a system, or to apply for one (on /register)
    function bbsRegisterForm(who: WebSession, error?: string, values: Record<string, string> = {}): string {
        const mine = registry.systems(who.did);
        const max = config.registration.maxBbsPerSysop;
        const canAdd = config.registration.open && mine.length < max;
        const approval = config.registration.approval;
        const age = config.registration.minAccountAgeDays;
        return canAdd
            ? `<h2>${approval ? 'Apply to register a system' : 'Register a system'}</h2>
${error ? `<p class="error">${esc(error)}</p>` : ''}
${
    approval
        ? `<p class="hint">This hub's admin approves each new system. Once yours is approved, it appears above and you can
get its agent config under <a href="/bbs">Your systems</a>.${age ? ` Your account must be at least ${age} days old.` : ''}</p>`
        : age
          ? `<p class="hint">Your account must be at least ${age} days old.</p>`
          : ''
}
<form method="post" action="/bbs">
<label for="name">Name</label>
<input type="text" id="name" name="name" value="${esc(values.name)}" placeholder="coolbbs" autocomplete="off" required>
<p class="hint">2 to 32 lower-case letters, digits and hyphens. Your system will be at <code>name.${esc(config.domain)}</code>.</p>
<fieldset><legend>What it is</legend>
<label><input type="radio" name="kind" value="bbs"${'mud' === values.kind ? '' : ' checked'}> A BBS (ENiGMA½)</label>
<label><input type="radio" name="kind" value="mud"${'mud' === values.kind ? ' checked' : ''}> A MUD, on its own</label>
</fieldset>
<h3>For a MUD</h3>
<label for="mudPort">The port your MUD listens on, on its own machine</label>
<input type="text" id="mudPort" name="mudPort" value="${esc(values.mudPort ?? '4000')}" inputmode="numeric">
<label for="portal">Its portal's name</label>
<input type="text" id="portal" name="portal" value="${esc(values.portal ?? 'main')}" autocomplete="off" maxlength="24">
<p class="hint">Players go in through a portal in your MUD's entrance on the map: 1 to 24 lower-case letters, digits,
spaces or dashes. A MUD needs no web server: players reach it from MUD clients and the hub's web terminal.</p>
<h3>For a BBS</h3>
<label for="webPort">Your system's web server port</label>
<input type="text" id="webPort" name="webPort" value="${esc(values.webPort ?? '8080')}" inputmode="numeric">
<label for="wsPort">Its WebSocket (web terminal) port</label>
<input type="text" id="wsPort" name="wsPort" value="${esc(values.wsPort ?? '8810')}" inputmode="numeric">
<label for="bbsAccount">Your BBS's own Bluesky account (optional)</label>
<input type="text" id="bbsAccount" name="bbsAccount" value="${esc(values.bbsAccount)}" placeholder="coolbbs.bsky.social" autocomplete="off">
<p class="hint">The account your BBS publishes its listing from. The directory shows that listing here once it
names your BBS's address on this hub (<code>https://name.${esc(config.domain)}</code>).</p>
${
    approval
        ? `<label for="note">Tell the admin about your system: what it is, and who it's for</label>
<textarea id="note" name="note" rows="4" maxlength="${MaxApplicationNote}">${esc(values.note)}</textarea>`
        : ''
}
<p><label><input type="checkbox" name="rating" value="yes" required> ${esc(ratingText())}</label></p>
<button>${approval ? 'Apply' : 'Register'}</button>
</form>`
            : config.registration.open
              ? `<h2>A system</h2><p class="dim">You have ${mine.length} systems, the most this hub allows per sysop.</p>`
              : '<h2>A system</h2><p class="dim">This hub registers new systems by arrangement with its admin.</p>';
    }

    //  Register: a BBS, and a resource node, each asked for here
    function registerPage(
        who: WebSession,
        error?: string,
        values: Record<string, string> = {},
        nodeError = ''
    ): string {
        return page(
            'Register',
            `<p>Run something of your own on this hub: a system, which people visit, or a resource node, which
serves files from your own machine to you here.</p>
${bbsRegisterForm(who, error, values)}
${nodeAskForm(nodeError)}`,
            who
        );
    }

    //  Its own Bluesky account, for a sysop's active BBSes
    function account(mine: Bbs[]): string {
        return mine.some(b => 'active' === b.state)
            ? `<h2>Your BBS's Bluesky account</h2>
<form method="post" action="/bbs/account">
<label for="aname">BBS</label>
<input type="text" id="aname" name="name" autocomplete="off" placeholder="coolbbs">
<label for="aaccount">Its Bluesky account (handle or DID; empty to clear)</label>
<input type="text" id="aaccount" name="bbsAccount" autocomplete="off" placeholder="coolbbs.bsky.social">
<button>Save</button>
</form>`
            : '';
    }

    //  Someone's picture on the map, as they chose it: a board's portrait
    //  (while they still confirm that board, and it still offers one), or
    //  their Bluesky picture, or none
    function pictureOf(did: string): LivePicture {
        const profile = profiles?.get(did);
        if (!profile) {
            return null;
        }
        if (profile.portraitFrom) {
            const bbs = registry.get(profile.portraitFrom);
            if (!bbs || !presence || 'confirmed' !== presence.answerOf(did, bbs.name)) {
                return null;
            }
            const member = `did:${did}`;
            return deps.memberAssets?.portrait(bbs.name, member, presence.isOn(bbs, member)) ?? null;
        }
        return deps.pictures && profile.picture ? deps.pictures.pictureOf(did) : null;
    }

    //  The look someone wears in 3D, as they chose it (looks.ts)
    function lookOf(did: string): LookRef | null {
        const looks = deps.worldLooks;
        if (!looks) {
            return null;
        }
        const profile = profiles?.get(did);
        const look = looks.person(profile?.lookFrom ?? null, presence?.confirmedBoards(did) ?? []);
        //  drawn as tall as they set it, where they did, with what they
        //  chose of its options
        return look && (profile?.lookHeight || profile?.lookOptions)
            ? { ...look, ...(profile.lookHeight ? { heightCm: profile.lookHeight } : {}), ...(profile.lookOptions ? { options: profile.lookOptions } : {}) }
            : look;
    }

    //  The looks offered someone, and what they wear now in words; null
    //  where there's nothing to choose (looks.ts person)
    function lookOffers(profile: Profile): { offers: LookOffers; now: string } | null {
        const looks = deps.worldLooks;
        if (!looks || !live) {
            return null;
        }
        const confirmed = presence?.confirmedBoards(profile.did) ?? [];
        const boards = confirmed.filter(b => looks.boardLook(b, 'person'));
        const offered = (deps.hubLooks?.offered() ?? []).flatMap(o => {
            const look = looks.offeredLook(o.sha256);
            return look ? [{ sha256: o.sha256, title: o.title, look }] : [];
        });
        const hub = looks.pick(null, ['person']);
        if (!boards.length && !offered.length && !hub) {
            return null;
        }
        const from = profile.lookFrom;
        const auto = looks.person(null, confirmed);
        const autoFrom = auto && boards.length ? `the look of ${boards[0]!}, the first of your boards that offers one` : "the hub's look";
        const offer = from?.startsWith('offer:') ? offered.find(o => `offer:${o.sha256}` === from) : null;
        const now = from?.startsWith('board:')
            ? boards.includes(from.slice(6))
                ? `<p><strong>${esc(from.slice(6))}'s look,</strong> the one it offers its members.</p>`
                : `<p><strong>${esc(from.slice(6))}'s look,</strong> which it doesn't offer you now: you wear the hub's until it does.</p>`
            : offer
              ? `<p><strong>${esc(offer.title)},</strong> a look this hub offers.</p>`
              : 'hub' === from || from
                ? `<p><strong>The hub's look${hub ? '' : ' (a plain figure)'}.</strong></p>`
                : `<p><strong>Chosen for you:</strong> ${esc(autoFrom)}.</p>`;
        return {
            offers: { auto, autoFrom, hub, boards: boards.map(b => ({ name: b, look: looks.boardLook(b, 'person')! })), offered },
            now,
        };
    }

    //  /me: the look they wear in 3D, and where to choose
    function lookSection(profile: Profile): string {
        const o = lookOffers(profile);
        return o
            ? `<h2>Your look in 3D</h2>
${o.now}
<p>What others see you as in the 3D view. Your boards may offer a look for their members (you can wear one of a board you've confirmed), and the hub offers its own. <a href="${LookPath}">Choose your look</a>.</p>
${heightForm(profile)}`
            : '';
    }

    //  /me: how tall their look is drawn, whatever its file says (null:
    //  as made). A door is 2.3 m, a chair's seat 0.45 m
    function heightForm(profile: Profile): string {
        const now = profile.lookHeight;
        return `<h3>Your height</h3>
<p>${now ? `Drawn <strong>${(now / 100).toFixed(2)} m</strong> tall, whatever look you wear.` : 'As your look is made: some are made tiny or huge, so set a height if yours looks wrong beside the furniture.'} For scale, a door is 2.3 m tall.</p>
<form class="inline" method="post" action="/me/height"><label for="look-height" class="sr">Height in metres</label>
<input id="look-height" name="metres" type="number" min="${MinLookHeight / 100}" max="${MaxLookHeight / 100}" step="0.05" value="${now ? (now / 100).toFixed(2) : ''}" placeholder="1.75" style="width:6em"> m
<button>Set my height</button></form>${now ? ` <form class="inline" method="post" action="/me/height"><input type="hidden" name="metres" value="as-made"><button>As my look is made</button></form>` : ''}`;
    }

    //  /me/look: the looks to choose from, on a stage over a strip
    //  (chooser_page.ts)
    function lookPage(profile: Profile, o: { offers: LookOffers; now: string }): string {
        return LookChooser.page(
            `${o.now}
<p>What others see you as in the 3D view. Pick one below to see it; your choice is what everyone sees you as. Your boards may offer a look for their members (you can wear one of a board you've confirmed), and the hub offers its own.</p>`,
            arrangeByGalleries(deps.galleries?.list() ?? [], 'look', lookChoices(o.offers, profile.lookFrom), look => ('offered' in look ? `offer:${look.offered}` : null), 2 + o.offers.boards.length),
            undefined,
            profile.lookOptions ?? []
        );
    }

    //  /me: the deck they carry (resource_node.md §1.2), and where to choose
    function deckSection(profile: Profile): string {
        const looks = deps.worldLooks;
        const decks = looks && live ? looks.decks() : [];
        if (!decks.length) {
            return '';
        }
        return `<h2>Your deck</h2>
${deckNow(profile, decks)}
<p>The device you carry to work the electronics around you; with a node of your own, it's that node. <a href="${DeckPath}">Choose your deck</a>.</p>`;
    }

    //  A link to the models on nodes they may open, where there are any
    function modelsSection(did: string): string {
        const n = deps.nodeFiles?.models(did).length ?? 0;
        return n
            ? `<h2>Models on nodes</h2>\n<p>${n} ${1 === n ? 'model' : 'models'} on your nodes or shared with you. <a href="${ModelsPath}">See them turn</a>.</p>`
            : '';
    }

    //  The deck they carry now, in words
    function deckNow(profile: Profile, decks: Deck[]): string {
        const from = profile.deckFrom;
        const chosen = from ? decks.find(d => d.name === from) : null;
        return 'none' === from
            ? '<p><strong>None:</strong> you carry no deck.</p>'
            : chosen
              ? `<p><strong>${esc(deckTitle(chosen))}:</strong> ${esc(chosen.words)}${chosen.hip ? ', worn at your hip (hovering by you, where your look has no hips)' : ', hovering by you'}.</p>`
              : `<p><strong>Chosen for you:</strong> the first deck of its kind${from ? ` (the one you chose, ${esc(from)}, has gone)` : ''}: worn at your hip where your look has hips, else hovering by you.</p>`;
    }

    //  /me/deck: the decks to choose from, on a stage over a strip
    //  (chooser_page.ts)
    function deckPage(profile: Profile, decks: Deck[]): string {
        return DeckChooser.page(
            `${deckNow(profile, decks)}
<p>The device you carry to work the electronics around you. Pick one below to see it; your choice is what everyone sees you carry. Hip decks hang at your right hip where your look has hips, and hover by you where it doesn't.</p>`,
            arrangeByGalleries(deps.galleries?.list() ?? [], 'deck', deckChoices(decks, profile.deckFrom), libraryNameOf, 2)
        );
    }

    //  /me: the picture the map draws them with, and the choices
    function pictureSection(profile: Profile): string {
        const offers = (deps.memberAssets?.forDid(profile.did) ?? []).map(c => ({
            ...c,
            confirmed: 'confirmed' === presence?.answerOf(profile.did, c.bbs),
        }));
        const from = profile.portraitFrom;
        const chosen = from ? offers.find(c => c.bbs === from) : null;
        const now = from
            ? chosen?.portrait
                ? `<p><strong>${esc(from)}'s portrait:</strong> while you are shown, the map draws you with the
portrait ${esc(from)} offers for you${'on-leaf' === chosen.available ? `, while you're on ${esc(from)}` : ''}.</p>`
                : `<p><strong>${esc(from)}'s portrait,</strong> which ${chosen ? "the hub doesn't have yet" : `${esc(from)} doesn't offer now`}:
the map draws you as a dot until it does.</p>`
            : profile.picture && deps.pictures
              ? `<p><strong>Your Bluesky picture:</strong> while you are shown, the map draws you with your Bluesky
profile picture, a copy the hub keeps.</p>`
              : `<p><strong>A dot:</strong> the map draws you as a dot.</p>`;
        const choose = (value: string, label: string) =>
            `<form class="inline" method="post" action="/me/picture"><input type="hidden" name="picture" value="${esc(
                value
            )}"><button>${esc(label)}</button></form>`;
        const buttons = [
            deps.pictures && (from || !profile.picture) ? choose('on', 'Use my Bluesky picture') : '',
            from || profile.picture ? choose('off', 'Use a dot') : '',
        ].filter(Boolean);
        const list = offers.length
            ? `<h3>Portraits your systems offer</h3>
<ul>
${offers
    .map(c => {
        const img = c.portrait
            ? `<img src="${esc(c.portrait.url)}" alt="${esc(c.description || `portrait from ${c.bbs}`)}" width="48" height="48" style="object-fit:cover;vertical-align:middle"> `
            : '';
        const what = `${esc(c.portrait?.credit ?? `portrait from ${c.bbs}`)}${c.description ? `: ${esc(c.description)}` : ''}${
            'on-leaf' === c.available ? ` (only while you're on ${esc(c.bbs)})` : ''
        }`;
        const action = !c.confirmed
            ? ` <span class="hint">Confirm ${esc(c.bbs)} below to use it.</span>`
            : !c.portrait
              ? ` <span class="hint">The hub hasn't got it yet.</span>`
              : c.bbs === from
                ? ' <strong>(in use)</strong>'
                : ` ${choose(`board:${c.bbs}`, 'Use this portrait')}`;
        return `<li>${img}${what}${action}</li>`;
    })
    .join('\n')}
</ul>`
            : '';
        return `<h2>Your picture on the map</h2>
${now}
<p>${buttons.join(' ')}</p>
${list}`;
    }

    //  /me: voice (build_voice.md §2b), where the hub has it: what they hear
    //  of others, whether what they say is written down, and with which model
    function voiceSection(did: string): string {
        if (!deps.voice || !profiles) {
            return '';
        }
        const s = profiles.voice(did);
        const models = deps.voiceWords?.models() ?? [];
        const button = (name: string, value: string, label: string) =>
            `<form class="inline" method="post" action="/me/voice"><input type="hidden" name="${name}" value="${value}"><button>${esc(label)}</button></form>`;
        const Hear: Record<string, string> = {
            both: '<strong>Sound and text:</strong> you hear people in the place you stand in, and the chat shows what they say aloud.',
            audio: "<strong>Sound only:</strong> you hear people; what they say aloud isn't shown in your chat.",
            text: '<strong>Text only:</strong> the map fetches nobody\'s voice; what people say aloud is shown in your chat.',
        };
        const hear = s.hear ?? 'both';
        const others = (['both', 'audio', 'text'] as const).filter(h => h !== hear);
        const write = !s.write
            ? `<p><strong>Off:</strong> what you say isn't written down. Those reading the place are told you're speaking, "(not written down)".</p>
<p>${button('write', 'on', 'Write down what I say')}</p>`
            : models.length
              ? `<p><strong>On:</strong> while your mic is on, your browser writes down what you say, and it's said in the place's chat as yours ("says aloud"), for those reading. Nothing leaves your browser but the words; they're kept and reported as chat is.</p>
<p>${button('write', 'off', "Don't write down what I say")}</p>`
              : `<p><strong>On,</strong> but this hub doesn't offer it yet: those reading are told you're speaking.</p>
<p>${button('write', 'off', "Don't write down what I say")}</p>`;
        const Sizes: Record<string, string> = { tiny: 'quick, about 40 MB', base: 'better, about 80 MB' };
        const model =
            s.write && models.length > 1
                ? `<p>Your browser fetches the model once and keeps it: <strong>${esc(s.model)}</strong> (${esc(Sizes[s.model] ?? '')}).
${models
    .filter(m => m !== s.model)
    .map(m => button('model', m, `Use ${m} (${Sizes[m] ?? ''})`))
    .join(' ')}</p>`
                : '';
        return `<h2 id="voice">Voice</h2>
<h3>Hearing others</h3>
<p>${Hear[hear]}</p>
<p>${others.map(h => button('hear', h, { both: 'Sound and text', audio: 'Sound only', text: 'Text only' }[h])).join(' ')}</p>
<h3>Writing down what you say</h3>
${write}
${model}
<p class="hint">In the chat or a BBS's door, /voice text, /voice audio or /voice both does the same as the buttons above.</p>
${speechSection(did, s)}
<h3>Listening beside a door or the chat</h3>
<p>In the world from a BBS's door, or from the chat alone? <a href="${ListenPath}">The listening page</a> plays the voices of the place you stand in, beside it, and lets you talk.</p>
${devicesSection(s.write && models.includes(s.model) ? s.model : (models[0] ?? ''))}`;
    }

    //  /me: typed lines spoken (build_voice.md §2e), where the hub has
    //  Kokoro: hearing others' typed lines, and the voice one's own are in
    function speechSection(did: string, s: VoiceSettings): string {
        const installed = deps.voiceWords?.speech().voices ?? [];
        if (!installed.length) {
            return '';
        }
        const button = (name: string, value: string, label: string) =>
            `<form class="inline" method="post" action="/me/voice"><input type="hidden" name="${name}" value="${value}"><button>${esc(label)}</button></form>`;
        const offers = voiceOffers(did);
        const now = speakingVoice(did, s.as, installed, voiceUsable(did))!;
        //  a voice's name: Kokoro's, or a voice file's, and where it's from
        const from = (v: VoiceFileOffer) => ('node' === v.source ? `from ${v.origin}` : `${v.origin}'s`);
        const title = (name: string) => {
            if (!isFileVoice(name)) {
                return voiceTitle(name);
            }
            const v = offers.find(o => o.sha256 === shaOfVoice(name)) ?? voiceFiles.get(shaOfVoice(name));
            return v ? `${v.title} (${from(v)})` : 'a voice of your own';
        };
        const said = (v: { a: string; b: string | null; k: number }) =>
            v.b ? `a blend: ${Math.round(v.k * 100)}% ${title(v.a)}, ${Math.round((1 - v.k) * 100)}% ${title(v.b)}` : title(v.a);
        const option = (value: string, label: string, chosen: string | null) =>
            `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`;
        const options = (chosen: string | null, none: string) =>
            (none ? `<option value="">${esc(none)}</option>` : '') +
            (offers.length ? '<optgroup label="The hub\'s voices">' : '') +
            installed.map(v => option(v, voiceTitle(v), chosen)).join('') +
            (offers.length
                ? `</optgroup><optgroup label="Your own: from your nodes and boards">${offers.map(v => option(fileVoiceId(v.sha256), `${v.title} (${from(v)})`, chosen)).join('')}</optgroup>`
                : '');
        //  the credits of the voice files in use, as their licences ask
        const link = (text: string, url?: string) => (url && /^https:\/\//.test(url) ? `<a href="${esc(url)}" rel="noopener nofollow ugc">${esc(text)}</a>` : esc(text));
        const creditHtml = (c: FileCredit) => `${link(c.text, c.url)}${c.licence ? `, ${link(c.licence, c.licenceUrl)}` : ''}`;
        const credits = [now.a, now.b]
            .filter((n): n is string => !!n && isFileVoice(n))
            .map(n => offers.find(o => o.sha256 === shaOfVoice(n)) ?? voiceFiles.get(shaOfVoice(n)))
            .filter((v): v is VoiceFileOffer => !!v?.credit)
            .map(v => `${esc(v.title)}: ${creditHtml(v.credit!)}`);
        const shares = [9, 8, 7, 6, 5, 4, 3, 2, 1]
            .map(t => `<option value="${t * 10}"${Math.round(now.k * 10) === t ? ' selected' : ''}>${t * 10}% the first, ${100 - t * 10}% the second</option>`)
            .join('');
        return `<h3>Typed lines spoken</h3>
<p>${
            s.speak
                ? "<strong>On:</strong> what others type in the place you stand in is spoken to you, from where they stand, once you've turned voice on on the map."
                : "<strong>Off:</strong> others' typed lines are only shown, not spoken."
        } ${button('speak', s.speak ? 'off' : 'on', s.speak ? "Don't speak typed lines to me" : 'Speak typed lines to me')}</p>
<p>Your typed lines are spoken to others in <strong>${esc(said(now))}</strong>${s.as ? '' : ', picked for you until you choose'}.</p>
<form method="post" action="/me/voice" class="speech-voice">
<p><label for="speech-as">Your voice</label> <select id="speech-as" name="as">${options(now.a, '')}</select>
<label for="speech-blend">blended with</label> <select id="speech-blend" name="blend">${options(now.b, 'no other')}</select>
<label for="speech-share" class="sr">How much of each</label> <select id="speech-share" name="share">${shares}</select>
<button>Use this voice</button></p></form>
${s.as ? `<p>${button('as', 'default', 'Let the hub pick my voice')}</p>` : ''}
${credits.length ? `<p class="hint">${credits.join('<br>')}</p>` : ''}
<p class="hint">The hub's voices are Kokoro's (hexgrad, Apache 2.0); none imitates a real person, and a blend of two is a voice of your own.
A voice file of your own (a Kokoro voice, named <code>.kokoro</code> on your node, or one a board you confirmed offers) is heard by everyone who hears you:
use only one you may share, never one made to sound like a real person; this hub's admin may stop one.
Speech is made in each listener's browser (a download of about 95 MB the first time), and nothing you type leaves the hub's chat.</p>`;
    }

    //  /me: the mic and speakers, and a test (build_voice.md §2d), run by
    //  voice/mic_test.js; kept in this browser, so nothing here is posted.
    //  |model|, the one to write the test down with, if the hub has one
    function devicesSection(model: string): string {
        return `<h3>Your mic and speakers</h3>
<noscript><p class="hint">Choosing them and the test need this page's script.</p></noscript>
<div id="voice-devices"${model ? ` data-model="${esc(model)}"` : ''} hidden>
<p class="hint">Kept in this browser only: choose again in another. Voice on in other tabs changes to them at once.</p>
<p><label for="voice-mic">Mic</label> <select id="voice-mic"><option value="">The system's own</option></select></p>
<p id="voice-speakers-row"><label for="voice-speakers">Speakers</label> <select id="voice-speakers"><option value="">The system's own</option></select></p>
<p id="voice-speakers-note" class="hint" hidden>This browser can't send a page's sound to chosen speakers: your system's sound settings decide.</p>
<p id="voice-names-note" class="hint" hidden>Their names show once you've let this page use your mic: test it below.</p>
<p><button type="button" id="voice-test">Test my mic</button> <meter id="voice-level" min="0" max="1" value="0" aria-label="How loud the mic hears you"></meter>
<button type="button" id="voice-again" hidden>Play it again</button>${model ? ' <button type="button" id="voice-write" hidden>Write it down</button>' : ''}</p>
<p id="voice-test-said" role="status" class="dim"></p>
<p class="hint">The test listens for five seconds and plays you back through the speakers chosen${model ? '; <strong>Write it down</strong> shows how your words would read in the chat' : ''}. Nothing leaves your browser.</p>
</div>
<script type="module" src="/voice/mic_test.js"></script>`;
    }

    function profilePage(who: WebSession, profile: Profile, view: PageTheme = pageThemeOf(undefined)): string {
        const shown = profile.presence
            ? `<p><strong>On:</strong> others in the common space can see that you are around, and which
system you are on.</p>
<form method="post" action="/me/presence"><input type="hidden" name="presence" value="off"><button>Stop showing me</button></form>`
            : `<p><strong>Off:</strong> nobody in the common space sees you, whatever system you are on.</p>
<form method="post" action="/me/presence"><input type="hidden" name="presence" value="on"><button>Show me</button></form>`;
        const picture = (deps.pictures || deps.memberAssets ? pictureSection(profile) : '') + lookSection(profile) + deckSection(profile) + modelsSection(profile.did);
        const signOnSection = config.signOn.enabled
            ? `<h2>Signing in to boards</h2>
${
    profile.signOn
        ? `<p><strong>On:</strong> opening a board from this hub signs you in there, where the board takes it.
The board learns who you are (your account and handle), as it would if you signed in there yourself.</p>
<form method="post" action="/me/signon"><input type="hidden" name="signon" value="off"><button>Stop signing me in</button></form>`
        : `<p><strong>Off:</strong> boards you open from this hub ask you to log in as usual.</p>
<form method="post" action="/me/signon"><input type="hidden" name="signon" value="on"><button>Sign me in to boards</button></form>`
}`
            : '';
        return page(
            'Your profile',
            `<table>
<tr><th>Signed in as</th><td>${esc(profile.handle ? `@${profile.handle}` : '(no handle)')}</td></tr>
<tr><th>Account</th><td><code>${esc(profile.did)}</code></td></tr>
<tr><th>On this hub since</th><td>${esc(profile.createdAt.slice(0, 10))}</td></tr>
</table>
${blockNotice(who.did)}
<h2>Being shown in the common space</h2>
${shown}
<p class="hint">Off unless you turn it on. A system that reports who is on it has its own setting for you
too, and the stricter one wins.</p>
${picture}
${voiceSection(profile.did)}
${signOnSection}
${membershipsSection(who)}
${mutesSection(who)}
${mudKeysSection(who)}
<h2>Controls</h2>
<p>The keys and game controllers you move with in the world: <a href="${ControlsPath}">Controls</a>.</p>
<h2>Page theme</h2>
<p>How the hub's pages look to you: colours, fonts, and how art is drawn. Kept with you, so it follows
you to your other devices and to systems' own pages here.</p>
<p>${pageThemePicker(view, '/me', ThemeChoicePath, pickable(who.did, view))}</p>
<p><a href="${ThemePath}">Make your own theme, or use one someone shared</a></p>
<h2>What this hub holds about you</h2>
<p>A copy of everything the hub keeps about you, as a ZIP of files any program can read, with a note on
what each holds. No one else's data, and no secrets. Once an hour.</p>
<form method="get" action="/me/data"><button>Download what this hub holds about you</button></form>
<h2>Remove your profile</h2>
<form method="post" action="/me/forget"><button class="danger">Remove it and sign out</button></form>
<p class="hint">Removing it deletes at once your profile and choices, your sessions (signing you out
everywhere), the hub's groups you're in, whom you muted, your drafts, kits and themes, your node, and your
keys; signing in again starts a new profile, with presence off. Download your copy first if you want it.
What the hub keeps about what was done stays: bans, silences and keep-outs on you, reports you made, and
your edits in places' history. Its logs are kept three months, as its privacy notice says.</p>`,
            who
        );
    }

    //  The admin's block on someone, as they are told it
    function blockedFrom(did: string, scope: 'space' | 'room'): string | null {
        const block = presence?.blockOf(did, scope);
        return block ? blockText(block, config.domain) : null;
    }

    function blockNotice(did: string): string {
        const text = blockedFrom(did, 'space') ?? blockedFrom(did, 'room');
        return text ? `<p class="warn">${esc(text)}</p>` : '';
    }

    function mutesSection(who: WebSession): string {
        const list = moderation?.mutes(who.did) ?? [];
        if (!list.length) {
            return '';
        }
        const rows = list
            .map(
                m => `<tr><td>${esc(m.label)}${m.sound ? ' <span class="dim">(their sound only)</span>' : ''}</td><td class="dim">since ${esc(m.createdAt.slice(0, 10))}</td><td>
<form class="inline" method="post" action="/me/unmute"><input type="hidden" name="person" value="${esc(
                    m.person
                )}"><button>Unmute</button></form></td></tr>`
            )
            .join('');
        return `<h2>People you muted</h2>
<p class="hint">Hidden from you in the common space and its chat, here and in BBS doors; or, for "their sound only", not heard, their words still shown. They aren't told.</p>
<table>${rows}</table>`;
    }

    function membershipsSection(who: WebSession): string {
        const list = presence?.memberships(who.did) ?? [];
        if (!list.length) {
            return `<h2>Systems you belong to</h2>
<p class="dim">No system on this hub has said you are a member yet. A system tells the hub once you turn on
being shown in its own settings.</p>`;
        }
        const row = (m: (typeof list)[number]) => {
            const form = (answer: string, label: string) =>
                `<form class="inline" method="post" action="/me/bbs"><input type="hidden" name="bbs" value="${esc(
                    m.bbs
                )}"><input type="hidden" name="answer" value="${answer}"><button>${label}</button></form>`;
            const state =
                'confirmed' === m.answer
                    ? 'Confirmed: you are shown as yourself there'
                    : 'denied' === m.answer
                      ? 'Denied: what it says about you is ignored'
                      : `Not confirmed: you are shown as "${esc(m.name)} via ${esc(m.bbs)}"`;
            const actions = [
                'confirmed' !== m.answer ? form('confirmed', 'That is me') : '',
                'denied' !== m.answer ? form('denied', 'Not me') : '',
            ].join('');
            return `<tr><td><strong>${esc(m.bbs)}</strong><br><span class="dim">as ${esc(m.name)}, a member since ${esc(
                m.memberSince.slice(0, 10)
            )}</span></td><td>${state}</td><td>${actions}</td></tr>`;
        };
        return `<h2>Systems you belong to</h2>
<p class="hint">These systems say you are a member. Until you confirm one, the hub shows you there only by
the name the system gives, never as your own account.</p>
<table>${list.map(row).join('')}</table>`;
    }

    //  only: 'map' for the map on its own page, popped out of the space's
    function spacePage(who: WebSession, only?: 'map'): string {
        const blocked = blockedFrom(who.did, 'space');
        if (blocked) {
            return page(
                'Cyberspace',
                `<p class="warn">${esc(blocked)}</p>
<p><a href="/me">Your profile</a> · <a href="/">The directory</a></p>`,
                who
            );
        }
        if (!presence?.mayJoin(who.did)) {
            const hint = presence?.joinHint(who.did);
            return page(
                'Cyberspace',
                hint
                    ? `<p class="warn">${esc(hint)}</p>`
                    : `<p>This hub's common space is for members of its systems. Once a system here says you are a member
(turn on being shown in its own settings), you can join.</p>
<p><a href="/me">Your profile</a> · <a href="/">The directory</a></p>`,
                who
            );
        }
        const people = presence.around();
        const byBbs = new Map<string, typeof people>();
        for (const p of people) {
            byBbs.set(p.bbs, [...(byBbs.get(p.bbs) ?? []), p]);
        }
        const groups =
            [...byBbs.entries()]
                .map(
                    ([bbs, list]) => `<article>
<h3>${esc(bbs)} <span class="dim">${list.length} on</span></h3>
<p>${list.map(p => esc(p.label)).join(', ')}</p>
</article>`
                )
                .join('\n') || '<p class="dim">Nobody is around right now.</p>';
        if (live) {
            const panel = panelFor(who);
            //  the map beside the chat, unless only the map was asked for
            if (chat && 'map' !== only) {
                //  someone in the world lately rejoins at once, where they were
                const back = !!who && !!world?.recentlyIn(who.did);
                return page('Cyberspace', spacePageBody(groups, !!deps.voice, chatPane(config.space.chat.room, !back), panel), who);
            }
            return page('Cyberspace', mapPageBody(groups, !!chat, panel, !!deps.voice), who);
        }
        return page(
            'Cyberspace',
            `${groups}
<p class="hint">Only people who chose to be shown appear here.</p>
<p>${chat ? '<a href="/space/chat">Chat</a> · ' : ''}<a href="/me">Your profile</a> · <a href="/">The directory</a></p>`,
            who
        );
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
        if (!live || !presence?.mayJoin(who.did)) {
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

    //  replies to calls by their XRPC names: errors in AT's shape,
    //  {"error": a name, "message": the hub's words}
    const xrpcReplies = new WeakSet<ServerResponse>();

    //  Who may use the preview: those who build somewhere, and boards' sysops
    function mayPreview(did: string): boolean {
        return !!buildRights?.buildsSomewhere({ did }) || registry.systems(did).some(b => 'bbs' === b.kind && 'active' === b.state);
    }

    //  |who|'s boards' model looks, by slot, for the preview page's list
    function previewBoards(did: string): { name: string; looks: { slot: string; sha256: string }[] }[] {
        return registry
            .systems(did)
            .filter(b => 'bbs' === b.kind && 'active' === b.state)
            .map(b => ({
                name: b.name,
                looks: Object.entries(deps.boardManifests?.slotFiles(b.name) ?? {})
                    .filter(([, f]) => 'model' === f.kind)
                    .map(([slot, f]) => ({ slot, sha256: f.sha256 })),
            }))
            .filter(b => b.looks.length);
    }

    //  The preview page; with ?board=&slot=, that board's look as the hub
    //  keeps it (its sysop's only)
    function previewPage(who: { did: string; handle: string | null }, url: URL): string {
        const budgets = config.assets.levels.budgets;
        const boards = previewBoards(who.did);
        const board = url.searchParams.get('board') ?? '';
        const slot = url.searchParams.get('slot') ?? '';
        let report;
        let title;
        let notice = '';
        if (board || slot) {
            const look = boards.some(b => b.name === board && b.looks.some(l => l.slot === slot)) ? deps.worldLooks?.boardLook(board, slot, true) : null;
            const file = look ? deps.worldLooks?.file(look.sha256) : null;
            if (!look || !file) {
                notice = `No look of yours to show for ${board} ${slot}: it isn't one of your boards' model slots, or the hub hasn't kept and checked its file yet.`;
            } else {
                const lowFile = look.low ? deps.worldLooks?.file(look.low.sha256) : null;
                report = boardReport(
                    budgets,
                    classOfSlot(slot),
                    { url: look.url, body: readFileSync(file.path) },
                    look.low && lowFile ? { url: look.low.url, body: readFileSync(lowFile.path), by: look.low.hub ? 'hub' : 'maker' } : null,
                    deps.worldLooks!.cutState(look.sha256, slot)
                );
                title = `${board}: ${slot}`;
                const refused = deps.boardManifests?.ruledOut(board, slot);
                if (refused) {
                    notice = `This hub's rules refuse it, so the hub's own look shows instead: ${refused}.`;
                }
            }
        }
        return page(
            'The preview',
            `<style>${PreviewStyle}</style>${notice ? `<p class="notice">${esc(notice)}</p>` : ''}${rulesText(config.assets.levels.rules).replace('<p>', '<p class="dim">')}${previewPageBody({ ...(report ? { report } : {}), ...(title ? { title } : {}), budgets, maxBytes: modelBytes(budgets, '3d'), boards })}`,
            who
        );
    }

    //  What |did| may upload (decision 5): nothing where uploads are off or
    //  they build nowhere; a curator's own are reviewed as they come
    function uploadRoom(did: string): UploadRoom | null {
        const b = config.space.building;
        if (!deps.hubLooks || !buildRights || 'off' === b.uploads || !buildRights.buildsSomewhere({ did })) {
            return null;
        }
        return { review: 'approve' === b.uploads && !buildRights.curates({ did }), quota: b.uploadQuota, used: deps.hubLooks.uploadedBytes(did) };
    }

    //  A builder's upload: the file as the body, what it is in the address
    //  (name, words, for, credit, url, licence); a variant of the library,
    //  theirs to use at once, everyone's once reviewed
    async function uploadLook(req: IncomingMessage, res: ServerResponse, url: URL, did: string, room: UploadRoom): Promise<void> {
        const looks = deps.hubLooks!;
        const q = (k: string) => (url.searchParams.get(k) ?? '').trim();
        const suit = q('for');
        if (!(LibrarySuits as readonly string[]).includes(suit) || 'room' === suit) {
            return json(res, 400, { error: `Say what it's for: ${LibrarySuits.filter(s => 'room' !== s).join(', ')}.` });
        }
        const licence = q('licence');
        if (!UploadLicences.some(([id]) => id === licence)) {
            return json(res, 400, { error: 'Say its licence.' });
        }
        const link = q('url');
        if (link && !/^https:\/\/\S{3,300}$/.test(link)) {
            return json(res, 400, { error: 'A link to where it comes from is https://…' });
        }
        const picture = 'floor' === suit || 'wall' === suit;
        const limits = lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets);
        let body: Buffer;
        try {
            body = await readRaw(req, picture ? limits.picture : limits.model);
        } catch (e) {
            return json(res, 413, { error: (e as Error).message });
        }
        const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
        if (room.used + body.length > room.quota) {
            return json(res, 400, { error: `That would take you past your ${mb(room.quota)} (you have ${mb(room.used)} up). Withdraw one of yours on ${LibraryPath} first.` });
        }
        if (looks.uploadedBytes() + body.length > config.space.building.uploadTotal) {
            return json(res, 400, { error: "The hub has no room for more uploads just now: its admin's limit." });
        }
        const name = q('name').toLowerCase();
        const had = looks.variant(name)?.name;
        if (had && had.suits.every(s => 'floor' === s || 'wall' === s) !== picture) {
            return json(res, 400, { error: `"${name}" is a name for ${picture ? 'things' : 'floors and walls'}: choose another name.` });
        }
        try {
            const checked = picture ? undefined : await (deps.modelCheck ?? checkHere)(body, budgetForLevel('3d', limitFor(limits, 'model', '3d')));
            const v = looks.addVariant(name, body, {
                checked,
                words: q('words'),
                about: name,
                suits: [suit],
                credit: { text: q('credit'), licence, ...(link ? { url: link } : {}) },
                by: did,
                reviewed: !room.review,
            });
            log(`library: ${did} uploaded "${name}" ${v.n} (${v.sha256.slice(0, 12)}, ${v.size} bytes, ${v.status})`);
            building?.refresh(did);
            return json(res, 200, {
                ok: true,
                name,
                n: v.n,
                review: room.review,
                said: room.review
                    ? `"${name}" ${v.n} is up: yours to use now; others may once a curator reviews it.`
                    : `"${name}" ${v.n} is up, and in the library for everyone.`,
            });
        } catch (e) {
            if (e instanceof HubError) {
                return json(res, 400, { error: e.message });
            }
            throw e;
        }
    }

    //  The library page: uploads waiting, for the admins and curators; and
    //  one's own, to withdraw
    function libraryPage(who: { did: string; handle: string | null }, notice = ''): string {
        const looks = deps.hubLooks;
        if (!looks || !buildRights) {
            return page('The library', '<p>This hub has no library.</p>', who);
        }
        const curates = buildRights.curates({ did: who.did });
        const room = uploadRoom(who.did);
        const show = ({ name, variant: v }: { name: LibraryName; variant: LibraryVariant }, acts: [string, string][]) =>
            `<div class="item"><p><strong>${esc(name.name)} ${v.n}</strong>: ${esc(v.words)} <span class="dim">(${esc(name.suits.join(', '))}; ${(v.size / 1024).toFixed(0)} KB; ${esc(v.status)})</span></p>
${'picture' === v.kind ? `<p><img src="/assets/${v.sha256}" alt="${esc(v.words)}" width="128" height="128"></p>` : `<p><a href="/assets/${v.sha256}">The model</a> <span class="dim">(a .glb)</span></p>`}
<p>${esc(v.credit.text)}${v.credit.url ? ` (<a href="${esc(v.credit.url)}" rel="nofollow noopener">its source</a>)` : ''}, ${esc(v.credit.licence)}. Uploaded by ${esc(profiles?.get(v.by)?.handle ? `@${profiles.get(v.by)!.handle}` : v.by)} ${esc(v.addedAt.slice(0, 16).replace('T', ' '))} UTC.</p>
<form method="post" action="${LibraryActPath}"><input type="hidden" name="name" value="${esc(name.name)}"><input type="hidden" name="n" value="${v.n}">${acts
                .map(([act, label]) => `<button name="act" value="${act}">${esc(label)}</button>`)
                .join(' ')}</form></div>`;
        const waiting = curates ? looks.uploads({ status: 'proposed' }) : [];
        const mine = looks.uploads({ by: who.did }).filter(x => 'withdrawn' !== x.variant.status);
        const mode = config.space.building.uploads;
        //  everything in it, to look through: as the hub's galleries lay
        //  it out (H47), the rest after
        const all = libraryChoices(looks, deps.lookBlocked ?? undefined);
        const browse = all.length
            ? `<h2>Browse the library</h2>
${LibraryBrowser.page('<p>Every model in this hub\'s library, and the looks people may wear. Pick one to see it turn on the stage.</p>', arrangeByGalleries(deps.galleries?.list() ?? [], null, all, libraryKeyOf(looks)), '')}`
            : '';
        return page(
            'The library',
            `${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
<p><a href="/space">Cyberspace</a></p>
<p>Builders' own looks (models for things, pictures for floors and walls): ${
                'off' === mode ? 'this hub takes none.' : 'approve' === mode ? "each is its uploader's to use at once, and everyone's once a curator reviews it." : "everyone's as soon as it's up."
            } Upload from the map, in build mode.${room ? ` You have ${(room.used / 1024 / 1024).toFixed(1)} of ${(room.quota / 1024 / 1024).toFixed(0)} MB up.` : ''}</p>
${deps.lookPreviews && mayPreview(who.did) ? `<p>To see a model as this hub would draw it, and the lighter copy it would make for phones, before you upload it: <a href="${PreviewPath}">the preview</a>.</p>` : ''}
${browse}
${curates ? `<h2>Waiting for review (${waiting.length})</h2>${waiting.length ? waiting.map(x => show(x, [['review', 'Add it to the library'], ['withdraw', 'Withdraw it']])).join('') : '<p class="dim">Nothing waits.</p>'}` : ''}
<h2>Yours (${mine.length})</h2>${mine.length ? mine.map(x => show(x, [['withdraw', 'Withdraw it']])).join('') : '<p class="dim">You have no uploads here.</p>'}
<p class="dim">To report one: <a href="/report">the report form</a>, with its file's address.</p>`,
            who
        );
    }

    function json(res: ServerResponse, status: number, body: unknown): void {
        if (xrpcReplies.has(res) && status >= 400) {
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

    //  Which of a BBS's reported members are in the common space now, and
    //  when they last did something there (H19): so the BBS doesn't log them
    //  off while they are busy here. Only people allowed in, with their
    //  presence on, and only by the DID the BBS itself reported
    function activeMembers(members: ReportedMember[]): { did: string; activeAt: string }[] {
        const out: { did: string; activeAt: string }[] = [];
        for (const m of members) {
            if (!m.did || !presence?.mayJoin(m.did) || false === profiles?.get(m.did)?.presence) {
                continue;
            }
            const times = [live?.activeAt(m.did) ?? null, chat?.activeAt?.(m.did) ?? null].filter(
                (t): t is number => null !== t
            );
            if (times.length) {
                out.push({ did: m.did, activeAt: new Date(Math.max(...times)).toISOString() });
            }
        }
        return out;
    }

    //  A BBS reports its members (F18): authenticated by its tunnel token,
    //  and speaking only for itself
    async function presenceReport(req: IncomingMessage, res: ServerResponse): Promise<void> {
        if (!presence) {
            return json(res, 404, { error: 'This hub has no common space.' });
        }
        const auth = String(req.headers.authorization ?? '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        let body: unknown;
        try {
            body = JSON.parse(await readBody(req, MaxReport));
        } catch (e) {
            return json(res, e instanceof HubError ? 413 : 400, { error: 'A report is a JSON object.' });
        }
        const name = (body as { bbs?: unknown } | null)?.bbs;
        const bbs = registry.authenticateBoard(name, token);
        if (!bbs) {
            //  the same answer for no such BBS, a wrong token and a suspended one
            return json(res, 401, { error: 'Not a BBS on this hub, or the wrong token.' });
        }
        spoke(req, bbs, 'board');
        if (!reportLimit.allow(bbs.name)) {
            return json(res, 429, { error: 'Too many reports; one a minute is plenty.' });
        }
        const takes = true === (body as { signOn?: unknown }).signOn;
        if (takes !== signOn.takes.has(bbs.name)) {
            log(
                `sign-on: ${bbs.name} ${takes ? 'takes' : 'no longer takes'} it${
                    takes && !signOn.allows(bbs.name) ? ', but this hub doesn\'t allow it (signOn)' : ''
                }`
            );
        }
        signOn.reported(bbs.name, takes);
        try {
            //  a member that's wrong is refused alone, and said so
            const { members, refused: notTaken } = parseReport(body);
            presence.report(bbs, members, takes);
            //  what it offers for its members (member_assets.ts): a claim
            //  that's wrong is refused alone too
            let refused: { member: string; why: string }[] = [...notTaken];
            if (deps.memberAssets) {
                const claimed = claimsOf(body);
                refused = [...refused, ...deps.memberAssets.record(bbs, claimed.claims, claimed.refused)];
                void deps.memberAssets.refresh().catch(e => log(`member assets: ${(e as Error).message}`));
            }
            live?.poke();
            return json(res, 200, {
                ok: true,
                members: members.length,
                active: activeMembers(members),
                ...(refused.length ? { refused } : {}),
            });
        } catch (e) {
            if (e instanceof HubError) {
                return json(res, 400, { error: e.message });
            }
            throw e;
        }
    }

    //  A BBS learns whom a sign-on ticket is for (signon.ts): authenticated
    //  by its tunnel token, for tickets made for it alone. Or whom a sign-on
    //  session is for, when its terminal reconnects: { "bbs", "session" },
    //  while the person still lets the hub sign them in. Anything wrong is
    //  the same "no", so it learns nothing more
    async function signOnRedeem(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const auth = String(req.headers.authorization ?? '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        let body: { bbs?: unknown; ticket?: unknown; session?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, 1024)) as typeof body;
        } catch {
            return json(res, 400, { error: 'A JSON object: {"bbs", "ticket"}.' });
        }
        const bbs = registry.authenticateBoard(body?.bbs, token);
        if (!bbs) {
            return json(res, 401, { error: 'Not a BBS on this hub, or the wrong token.' });
        }
        spoke(req, bbs, 'board');
        if (!redeemLimit.allow(bbs.name)) {
            return json(res, 429, { error: 'Too many at once.' });
        }
        if (undefined !== body?.session) {
            const back = signOn.resume(body.session, bbs.name);
            if (!back || false === profiles?.get(back.did)?.signOn) {
                log(`sign-on: ${bbs.name} gave a session that isn't good`);
                return json(res, 404, { error: 'No such ticket.' });
            }
            log(`sign-on: ${back.did} signed in again at ${bbs.name}`);
            return json(res, 200, { did: back.did, handle: back.handle });
        }
        const who = signOn.redeem(body?.ticket, bbs.name);
        if (!who) {
            log(`sign-on: ${bbs.name} gave a ticket that isn't good`);
            return json(res, 404, { error: 'No such ticket.' });
        }
        log(`sign-on: ${who.did} signed in at ${bbs.name}${who.portal ? ` through ${who.portal}` : ''}`);
        return json(res, 200, { did: who.did, handle: who.handle, ...(who.portal ? { portal: who.portal } : {}) });
    }

    //  The way into a BBS's terminal from the hub's pages: signed in here,
    //  at a board that takes sign-on, with a ticket on the way; otherwise
    //  straight to the terminal, as before. From a portal on the map, the
    //  ticket carries its name, if the board's rooms have that portal.
    //  |sure|: begun on the hub's own pages. From anywhere else (a link, a
    //  board's own page) it asks first, as the board learns who they are
    function signOnStart(res: ServerResponse, sure: boolean, who: WebSession | null, name: string, portal: string | null, webToken: string | undefined): void {
        const bbs = registry.get(name.toLowerCase());
        if (!bbs || 'active' !== bbs.state) {
            return send(res, 404, page('Not found', `<p>No system is registered as ${esc(name)}.</p>`, who ?? undefined));
        }
        const address = hubUrl(`${bbs.name}.${config.domain}`);
        const terminal = `${address}${WebTermPath}?connect=1`;
        const through = portalOf(world?.places, bbs.name, portal);
        const shut = through ? portalShut(who?.did ?? null, bbs.name, through) : null;
        if (shut) {
            return send(res, 403, page(shut.title, shut.body, who ?? undefined));
        }
        if (!who || !bbs.connected || !signOn.offers(bbs.name) || false === profiles?.get(who.did)?.signOn) {
            return redirect(res, terminal);
        }
        const name1 = who.handle ? `@${who.handle}` : who.did;
        const title = `${bbs.name}.${config.domain}`;
        if (!sure) {
            return send(
                res,
                200,
                page(
                    title,
                    `<p>Open ${esc(bbs.name)} signed in as <strong>${esc(name1)}</strong>? It will know who you are.</p>
<form method="post" action="${esc(`${SignOnPath}${bbs.name}`)}">${through ? `<input type="hidden" name="portal" value="${esc(through)}">` : ''}
<button class="primary">Continue as ${esc(name1)}</button></form>
<p class="hint"><a href="${esc(terminal)}">Open it without signing in</a>.</p>`,
                    who
                )
            );
        }
        const ticket = signOn.make(who, bbs.name, through, webToken ? hashToken(webToken) : null);
        if (!ticket) {
            log(`sign-on: no ticket for ${who.did} at ${bbs.name} (too many)`);
            return redirect(res, terminal);
        }
        //  posted from this page, so that the board's address sees the hub
        //  sent it: other boards' pages can make a link there, not this
        return send(
            res,
            200,
            page(
                title,
                `<p>Opening ${esc(bbs.name)}…</p>
<form id="go" method="post" action="${esc(`${address}${HandOffPath}`)}"><input type="hidden" name="t" value="${esc(ticket)}">
<button class="primary">Open ${esc(bbs.name)}</button></form>
<script src="${SignOnScriptPath}"></script>`,
                who
            ),
            {
                //  (under the usual "same-origin", the board would see
                //  "Origin: null")
                'Referrer-Policy': 'strict-origin',
                'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' ${config.site.publicUrl}; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
            }
        );
    }

    //  Whether a portal's room keeps |did| out (or someone not signed in,
    //  where the room names who may go in): what they're told, and whether
    //  its portal offers outsiders the board's front door; null if they may
    //  go through
    function roomKeepsOut(
        did: string | null,
        bbs: string,
        portal: string
    ): { title: string; text: string; join: boolean } | null {
        const place = world?.places.find(p => p.portals?.some(x => x.board === bbs && x.name === portal));
        const room = place ? boardPlaces?.shown(place.id) : null;
        if (!place || !room) {
            return null;
        }
        const x = place.portals!.find(p => p.board === bbs && p.name === portal)!;
        const sysop = registry.get(bbs)?.sysopDid;
        if (did && boardPlaces!.blocked(bbs, did)) {
            return { title: place.title, text: `You've been asked to keep out of ${bbs}'s rooms.`, join: false };
        }
        const enter = room.enter ?? [];
        if (!enter.length || (did && (did === sysop || inSetsNamed(did, enter)))) {
            return null;
        }
        const who = 1 === enter.length && `board:${bbs}` === enter[0] ? `members of ${bbs}` : `those ${bbs} names`;
        return { title: place.title, text: `${place.title} is open only to ${who}.`, join: 'join' === x.outsiders };
    }

    //  The page someone the room keeps out gets in place of the board, with
    //  the board's front door if its portal says 'join'; null if they may
    //  go through
    function portalShut(did: string | null, bbs: string, portal: string): { title: string; body: string } | null {
        const shut = roomKeepsOut(did, bbs, portal);
        if (!shut) {
            return null;
        }
        const door = shut.join
            ? `<p><a href="${esc(`${SignOnPath}${bbs}`)}">Go to ${esc(bbs)}'s front door</a> to join it.</p>`
            : '';
        return { title: shut.title, body: `<p>${esc(shut.text)}</p>${door}` };
    }

    //  Why |did| may not reach |name|'s MUD through |portal| from a MUD
    //  client now, or null (build_mud_clients.md): the board is active and
    //  takes MUD clients, the portal is on the map, they aren't blocked from
    //  the common space, and the portal's room lets them in. The gate asks
    //  at every connection, and every minute for those through it
    //  A MUD of its own (build_headed_leaves.md) takes MUD clients by being
    //  one, while the hub has the gate on; its portal is its entrance's.
    function mudShut(did: string, name: string, portal: string): string | null {
        const bbs = registry.system(name);
        if (!bbs || 'active' !== bbs.state) {
            return `${name} isn't open on this hub.`;
        }
        if (!takesMud(bbs.name)) {
            return `${bbs.name} doesn't take MUD clients through this hub.`;
        }
        if (!portalOf(world?.places, bbs.name, portal)) {
            return `${bbs.name} has no portal called "${portal}" on the map.`;
        }
        const blocked = blockedFrom(did, 'space');
        if (blocked) {
            return blocked;
        }
        return roomKeepsOut(did, bbs.name, portal)?.text ?? null;
    }

    function mudUrl(bbs: string, portal: string): string {
        return `${MudPagePath}?bbs=${encodeURIComponent(bbs)}&portal=${encodeURIComponent(portal)}`;
    }

    function mudKeyForm(bbs: string, portal: string, act: 'make' | 'remove', label: string, back = ''): string {
        return `<form class="inline" method="post" action="${MudPagePath}"><input type="hidden" name="bbs" value="${esc(
            bbs
        )}"><input type="hidden" name="portal" value="${esc(portal)}"><input type="hidden" name="act" value="${act}">${
            back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''
        }<button>${esc(label)}</button></form>`;
    }

    //  Someone's key to a board's MUD (build_mud_clients.md): how to
    //  connect, and their key, shown once just after it's made (|made|)
    function mudPage(who: WebSession, name: string, portal: string, made?: string): string {
        const place = world?.places.find(p => p.portals?.some(x => x.board === name && x.name === portal));
        const title = place?.portals?.find(x => x.board === name && x.name === portal)?.title ?? portal;
        const mine = mudKeys.mine(who.did, name, portal);
        const shut = mudShut(who.did, name, portal);
        if (shut) {
            return page(
                title,
                `<p>${esc(shut)}</p>${
                    mine
                        ? `<p>You have a key for it, which works only while you may go in.</p>
<p>${mudKeyForm(name, portal, 'remove', 'Remove your key')}</p>`
                        : ''
                }<p><a href="/me">Your profile</a></p>`,
                who
            );
        }
        const host = tunnelName(config);
        const port = config.mudClients.port;
        const up = registry.mudRoutes(name).includes(portal);
        const used = (k: MudKey) => (k.usedAt ? `last used ${esc(k.usedAt.slice(0, 16).replace('T', ' '))} UTC` : 'not used yet');
        const keyPart = made
            ? `<h2>Your key</h2>
<p><code class="key">${esc(made)}</code></p>
<p><strong>Copy it now.</strong> The hub keeps only a fingerprint of it and can't show it again; if you
lose it, make another.</p>`
            : mine
              ? `<h2>Your key</h2>
<p>You have one, made ${esc(mine.madeAt.slice(0, 16).replace('T', ' '))} UTC, ${used(mine)}.</p>
<p>${mudKeyForm(name, portal, 'make', 'Replace it')} ${mudKeyForm(name, portal, 'remove', 'Remove it')}</p>
<p class="hint">Replacing it ends the old one, and anything connected with it.</p>`
              : `<h2>Your key</h2>
<p>The gate asks for a key of your own, for this MUD alone. ${mudKeyForm(name, portal, 'make', 'Make a key')}</p>`;
        return page(
            title,
            `<p>Play <strong>${esc(title)}</strong> (on ${esc(name)}) from a MUD client, such as Mudlet or
TinTin++, over a secure connection.</p>
<table>
<tr><th>Server</th><td><code>${esc(host)}</code></td></tr>
<tr><th>Port</th><td><code>${port}</code>, with TLS (secure connection) on</td></tr>
</table>
${up ? '' : `<p class="hint">${esc(name)}'s MUD isn't connected to the hub just now. Your key works once it is.</p>`}
${keyPart}
<h2>Connecting</h2>
<p>The gate asks for your MUD key: paste it and press Enter. Then you're at the MUD's own login, as in
the browser.</p>
<ul>
<li><strong>Mudlet:</strong> a new profile with server <code>${esc(host)}</code> and port <code>${port}</code>,
and "Secure" ticked. Leave its character name and password empty: the gate wants the key first.</li>
<li><strong>TinTin++:</strong> <code>#ssl ${esc(name)} ${esc(host)} ${port}</code></li>
</ul>
<p class="hint">Your key works while you may go through this portal on the map. Anyone with it gets in as
you, so keep it to yourself, and replace it if it gets out. The hub logs each connection through its gate
(who, which MUD, when, and from what address) for three months; see the privacy notice.</p>
<p><a href="/me">Your profile</a></p>`,
            who
        );
    }

    //  Someone's MUD keys, on their profile
    //  "Your node" (build_resource_nodes.md): a resource node of one's own,
    //  asked for here, approved by an admin, and its token made here
    function nodeSection(who: WebSession, error = ''): string {
        if (!config.nodes.enabled) {
            return '';
        }
        const problem = error ? `<p class="warn">${esc(error)}</p>` : '';
        const node = registry.leavesOf(who.did).find(l => 'node' === l.kind && l.sysopDid === who.did);
        if (node) {
            const state =
                'active' === node.state
                    ? node.connected
                        ? 'connected'
                        : node.lastConnectedAt
                          ? `not connected (last ${esc(node.lastConnectedAt.slice(0, 16).replace('T', ' '))} UTC)`
                          : 'not connected yet: press New token for its agent config'
                    : `suspended by the hub's admin${node.stateReason ? `: ${esc(node.stateReason)}` : ''}`;
            const act = (path: string, label: string) =>
                `<form class="inline" method="post" action="${path}"><input type="hidden" name="name" value="${esc(
                    node.name
                )}"><button>${label}</button></form>`;
            const nodeFiles = deps.nodeFiles;
            const listed = nodeFiles ? nodeFiles.files(node.name) : [];
            const list = nodeFiles?.listState(node.name);
            const held = nodeFiles
                ? `<p>${
                      list?.listedAt
                          ? `${listed.length} file${1 === listed.length ? '' : 's'} listed, ${listed.filter(f => f.cached).length} cached on the hub; its list was read ${esc(
                                list.listedAt.slice(0, 16).replace('T', ' ')
                            )} UTC.`
                          : 'No files yet: the hub reads your node’s list once it’s connected, then every few minutes.'
                  }${list?.problem ? ` <span class="warn">${esc(list.problem)}</span>` : ''}</p>`
                : '';
            return `${problem}
<p><strong>${esc(node.name)}</strong>: ${state}.</p>
${held}
<p>${'active' === node.state ? `${act('/me/node/token', 'New token')} ` : ''}${act('/me/node/remove', 'Remove it')}</p>
<p class="hint">A resource node serves files from your own machine to the hub, which shows them to you alone.
A new token stops the old one at once. Removing the node deletes what the hub keeps of it.</p>`;
        }
        const app = registry.applicationsFor(who.did, 'node')[0];
        if (app) {
            return `${problem}
${
    'pending' === app.status
        ? `<p>You asked for <strong>${esc(app.name)}</strong> on ${esc(app.createdAt.slice(0, 10))}; it waits for the hub's admin.</p>
<form method="post" action="/me/node/withdraw"><input type="hidden" name="name" value="${esc(app.name)}"><button class="danger">Withdraw it</button></form>`
        : `<p>Your request for <strong>${esc(app.name)}</strong> was turned down${app.reason ? `: ${esc(app.reason)}` : ''}.</p>
<form method="post" action="/me/node/withdraw"><input type="hidden" name="name" value="${esc(app.name)}"><button>Clear it</button></form>`
}`;
        }
        return `${problem}<p class="dim">You have no node here.${
            config.nodes.maxPerPerson > 0 ? ' <a href="/register">Ask for one</a> on the Register page.' : ''
        }</p>`;
    }

    //  The form to ask for a resource node (on /register)
    function nodeAskForm(error = ''): string {
        if (!config.nodes.enabled) {
            return '';
        }
        if (config.nodes.maxPerPerson < 1) {
            return '<h2>A resource node</h2><p class="dim">This hub takes no resource nodes just now.</p>';
        }
        return `<h2>A resource node</h2>${error ? `<p class="error">${esc(error)}</p>` : ''}
<p>A resource node is a program you run on your own machine. It connects to the hub through a tunnel and
serves files from folders you choose; the hub shows them to you alone, beside you on the map.</p>
<form method="post" action="/me/node">
<label for="nodeName">Its name</label>
<input id="nodeName" name="name" required pattern="[a-z0-9][a-z0-9-]{0,30}[a-z0-9]" maxlength="32">
<p class="hint">2 to 32 lower-case letters, digits and hyphens; systems and nodes share names.</p>
${
    config.nodes.approval
        ? `<label for="nodeNote">A note for the admin (optional)</label>
<textarea id="nodeNote" name="note" rows="2" maxlength="${MaxApplicationNote}"></textarea>`
        : ''
}
<button>${config.nodes.approval ? 'Ask for a node' : 'Register a node'}</button>
</form>`;
    }

    //  A link that saves |text| as the file |name|, with no script: the
    //  page's own copy, in a data: address with a download name
    function saveLink(name: string, text: string): string {
        return `<a download="${esc(name)}" href="data:text/plain;charset=utf-8,${encodeURIComponent(text)}">Save as ${esc(name)}</a>`;
    }

    function nodeCredentials(who: WebSession, name: string, token: string, fresh: boolean): string {
        const text = nodeAgentConfig(config, { name, token });
        const nodeJson = JSON.stringify(
            { name, domain: config.domain, owner: who.did, folders: [{ name: 'art', path: 'D:/Art' }] },
            null,
            4
        );
        return page(
            fresh ? 'Your node' : 'New token',
            `<p><strong>${esc(name)}</strong> is ${fresh ? 'registered' : 'given a new token; the old one has stopped working'}.</p>
<p class="warn">This is the only time the hub shows this token. Save the agent config below now:
it is your node's password on this hub. If you lose it, come back for a new token.</p>
<h2>Agent config</h2>
<p>Save this as <code>${esc(name)}-agent.toml</code> beside your node, and run the tunnel agent
(<a href="https://github.com/fatedier/frp/releases">frpc</a>) with it:
<code>frpc -c ${esc(name)}-agent.toml</code></p>
<textarea rows="${text.split('\n').length}" readonly>${esc(text)}</textarea>
<p>${saveLink(`${name}-agent.toml`, text)}</p>
<h2>node.json</h2>
<p>The node's own settings, beside it: put the folders it should serve in place of the example.
<code>owner</code> is you, the account this node belongs to: it shows its files to you alone.</p>
<textarea rows="8" readonly>${esc(nodeJson)}</textarea>
<p>${saveLink('node.json', nodeJson)}</p>
<p>How to run both, and frpc for Windows: the node's README (<code>node/README.md</code> in the repository).</p>
<p><a href="/node">Back to your node</a></p>`,
            who
        );
    }

    function mudKeysSection(who: WebSession): string {
        const keys = mudKeys.list({ did: who.did });
        if (!keys.length) {
            return '';
        }
        const rows = keys
            .map(
                k => `<tr><td><a href="${esc(mudUrl(k.bbs, k.portal))}">${esc(k.portal)} on ${esc(k.bbs)}</a></td>
<td class="dim">made ${esc(k.madeAt.slice(0, 10))}${k.usedAt ? `, last used ${esc(k.usedAt.slice(0, 10))}` : ', not used yet'}</td>
<td>${mudKeyForm(k.bbs, k.portal, 'remove', 'Remove', 'me')}</td></tr>`
            )
            .join('');
        return `<h2>Your MUD keys</h2>
<p class="hint">For playing MUDs on this hub from a MUD client, through the hub's gate.</p>
<table>${rows}</table>`;
    }

    //  At a BBS's address: the ticket goes into a cookie for that address
    //  alone, on the WebSocket's path, and on to the terminal. Taken only
    //  as posted from the hub's own page (signOnStart); brought by a link,
    //  from elsewhere or from another board's page, it may be someone
    //  else's sign-in planted here, so a page names whose it is first, and
    //  its button posts from this address
    async function signOnHandOff(req: IncomingMessage, res: ServerResponse, bbs: Bbs): Promise<void> {
        const address = hubUrl(`${bbs.name}.${config.domain}`);
        const terminal = `${address}${WebTermPath}?connect=1`;
        let ticket: string | null;
        let sure: boolean;
        if ('POST' === req.method) {
            if (req.headers.origin !== address && req.headers.origin !== config.site.publicUrl) {
                return send(res, 403, page('Not allowed', '<p>Not allowed.</p>'));
            }
            ticket = (await readForm(req)).get('t');
            sure = true;
        } else {
            ticket = new URL(req.url ?? '/', address).searchParams.get('t');
            sure = false;
        }
        const who = signOn.peek(ticket, bbs.name);
        if (!who) {
            return redirect(res, terminal);
        }
        if (!sure) {
            const name = who.handle ? `@${who.handle}` : who.did;
            return send(
                res,
                200,
                page(
                    `${bbs.name}.${config.domain}`,
                    `<p>Open ${esc(bbs.name)} signed in as <strong>${esc(name)}</strong>?</p>
<form method="post" action="${HandOffPath}"><input type="hidden" name="t" value="${esc(ticket ?? '')}">
<button class="primary">Continue as ${esc(name)}</button></form>
<p class="hint">Not you? <a href="${esc(terminal)}">Open it without signing in</a>.</p>`
                ),
                { 'Referrer-Policy': 'no-referrer' }
            );
        }
        //  and a sign-on session, so that reconnecting signs them in again
        const session = signOn.session(ticket, bbs.name);
        const cookie = (name: string, value: string, seconds: number) =>
            `${name}=${value}; Path=/ws; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
        return redirect(res, terminal, {
            'Set-Cookie': [
                cookie(TicketCookie, ticket ?? '', TicketSeconds),
                ...(session ? [cookie(SessionCookie, session, SessionSeconds)] : []),
            ],
            'Referrer-Policy': 'no-referrer',
        });
    }

    //  A BBS asking for one of its members, inside the BBS (F19): the BBS by
    //  its tunnel token, the member by what it reported. Never from a web
    //  page. A status if not; `allowed` checks again later
    function doorFor(req: IncomingMessage, url: URL): DoorFound | { status: number; error: string } {
        const refused = (status: number) => ({ status, error: doorError(status) });
        if (!presence) {
            return refused(404);
        }
        if (req.headers.origin) {
            return refused(403);
        }
        const auth = String(req.headers.authorization ?? '');
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const name = url.searchParams.get('bbs');
        const bbs = registry.authenticateBoard(name, token);
        if (!bbs) {
            return refused(401);
        }
        spoke(req, bbs, 'board');
        const did = url.searchParams.get('did');
        const user = url.searchParams.get('user');
        if (!!did === !!user || (did && !isDid(did)) || (user && user.length > 64)) {
            return refused(400);
        }
        const door = presence.doorAccess(bbs, did, user);
        if (!door) {
            //  told who, if it was the hub's admin
            const blocked = presence.memberBlock(bbs.name, did, user);
            return blocked ? { status: 403, error: blockText(blocked, config.domain) } : refused(403);
        }
        const allowed = () => {
            const now = registry.authenticateBoard(name, token);
            const still = now ? presence.doorAccess(now, did, user) : null;
            return !!still && still.kind === door.kind && still.did === door.did;
        };
        return { bbs, door, allowed, member: { did, user } };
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

    //  Why a door was refused, for the BBS to show its member
    function doorError(status: number): string {
        return (
            {
                400: 'Name the BBS, and its member by did or user.',
                401: 'Not a BBS on this hub, or the wrong token.',
                403: "This member can't join the hub's space from this BBS right now.",
                404: 'This hub has no common space.',
                429: 'Too many connections for this member.',
                503: 'Chat is not available right now.',
            }[status] ?? 'Refused.'
        );
    }

    const NotThemselves = 'Only members who confirmed this BBS at the hub can chat from it.';

    async function doorChatToken(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        if (!chat) {
            return json(res, 404, { error: 'This hub has no chat.' });
        }
        const { door } = found;
        if (!door.chat || !door.did) {
            return json(res, 403, { error: NotThemselves });
        }
        const blocked = blockedFrom(door.did, 'room');
        if (blocked) {
            return json(res, 403, { error: blocked });
        }
        if (!chatLimit.allow(door.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        try {
            return json(res, 200, await chat.issue({ did: door.did, handle: profiles?.get(door.did)?.handle ?? null }, BbsChatPath));
        } catch (e) {
            if (e instanceof HubError && 'chat-not-allowed' === e.code) {
                return json(res, 403, { error: e.message });
            }
            log(`chat: no login for ${door.did} from ${door.bbs}: ${(e as Error).message}`);
            return json(res, 503, { error: 'Chat is not available right now.' });
        }
    }

    function doorChatPeople(req: IncomingMessage, res: ServerResponse, url: URL): void {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        if (!chat) {
            return json(res, 404, { error: 'This hub has no chat.' });
        }
        const { door } = found;
        return json(res, 200, peopleInRoom(url.searchParams.getAll('label'), 'account' === door.kind ? door.did : null));
    }

    //  Who a member muted, to unmute them from inside their BBS
    function doorMutes(req: IncomingMessage, res: ServerResponse, url: URL): void {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if ('account' !== door.kind || !door.did || !moderation) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can mute people from it.' });
        }
        //  (those whose sound alone they muted still read in the door)
        return json(res, 200, { mutes: moderation.mutes(door.did).filter(m => !m.sound).map(m => ({ person: m.person, label: m.label })) });
    }

    //  A member muting or reporting someone from inside their BBS
    async function doorAct(req: IncomingMessage, res: ServerResponse, url: URL, what: 'mute' | 'report'): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        let body: { person?: unknown; mute?: unknown; note?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        if (!body || 'object' !== typeof body) {
            return json(res, 400, { error: 'Send a JSON object.' });
        }
        const { door } = found;
        if ('mute' === what) {
            //  mutes belong to an account: someone the hub knows as themselves
            if ('account' !== door.kind || !door.did) {
                return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can mute people from it.' });
            }
            //  (a door mutes all of someone: it plays no sound to mute alone)
            return muteFor(res, door.did, body.person, false !== body.mute ? 'all' : null);
        }
        return reportFrom(res, door.did ?? personId(door), body.person, body.note);
    }

    //  A member choosing, from inside their BBS, what they get of others'
    //  voices: text, audio or both (build_voice.md decision 3; /voice in
    //  the door). As /voice in the chat, for those the hub knows as themselves
    async function doorVoice(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if (!deps.voice) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if ('account' !== door.kind || !door.did) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can choose this from it.' });
        }
        let body: { hear?: unknown; speak?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        //  what they hear of voices, and (board 1.3) whether typed lines are
        //  spoken to them: either or both
        const hear = body && 'object' === typeof body ? body.hear : undefined;
        const speak = body && 'object' === typeof body ? body.speak : undefined;
        if (
            (undefined === hear && undefined === speak) ||
            (undefined !== hear && ('string' !== typeof hear || !(HearChoices as readonly string[]).includes(hear))) ||
            (undefined !== speak && 'boolean' !== typeof speak)
        ) {
            return json(res, 400, { error: 'Say text, audio or both, or spoken on or off.' });
        }
        if (!changeLimit.allow(door.did)) {
            return json(res, 429, { error: 'Too many changes. Try again later.' });
        }
        const set = setVoice(
            door.did,
            new URLSearchParams({ ...(undefined !== hear ? { hear: hear as string } : {}), ...(undefined !== speak ? { speak: speak ? 'on' : 'off' } : {}) })
        );
        return set ? json(res, 200, { hear: set.hear ?? 'both', speak: set.speak }) : json(res, 400, { error: 'That was not understood.' });
    }

    //  A room's sound from a board's door (board.setRoomSound, build_voice.md
    //  §2f part 6): the place the member stands in, as the map sets it
    async function doorRoomSound(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if ('account' !== door.kind || !door.did) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can change a room’s sound from it.' });
        }
        let body: { volume?: unknown; off?: unknown; for?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        if (
            !body ||
            'object' !== typeof body ||
            (undefined !== body.volume && !Number.isInteger(body.volume)) ||
            (undefined !== body.off && 'boolean' !== typeof body.off) ||
            (undefined !== body.for && 'string' !== typeof body.for)
        ) {
            return json(res, 400, { error: 'A volume (0 to 100), off (true or false), and for how long (1h, 2h, 1d or forever).' });
        }
        const form = new URLSearchParams({
            ...(undefined !== body.volume ? { volume: String(body.volume) } : {}),
            off: true === body.off ? 'yes' : 'no',
            ...(undefined !== body.for ? { for: body.for as string } : {}),
        });
        const did = door.did;
        return throughBoard(did, door.bbs, () => setPlaceSound(res, { did }, form));
    }

    //  A typed moderation command from a board's door (board.moderate, H48):
    //  /kick, /ban, /unban, /silence, /unsilence, /respawn, as on the chat
    //  page, for a member who confirmed the board at the hub, acting where
    //  they have the say in that board's own rooms (through_board.ts)
    async function doorModerate(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
        const found = doorFor(req, url);
        if ('status' in found) {
            return json(res, found.status, { error: found.error });
        }
        const { door } = found;
        if ('account' !== door.kind || !door.did) {
            return json(res, 403, { error: 'Only members who confirmed this BBS at the hub can moderate from it.' });
        }
        let body: { command?: unknown; text?: unknown } | null;
        try {
            body = JSON.parse(await readBody(req, MaxForm)) as typeof body;
        } catch {
            body = null;
        }
        if (!body || 'object' !== typeof body || 'string' !== typeof body.command || 'string' !== typeof body.text || body.text.length > 500) {
            return json(res, 400, { error: 'A command (kick, ban, unban, silence, unsilence or respawn) and what follows it.' });
        }
        const { did } = door;
        const { command, text } = body;
        return reply(res, throughBoard(did, door.bbs, () => moderateCommand(did, command, text)));
    }

    //  Someone in the space, by the live model's id: how they are shown, and
    //  what the admin would block. Null if the hub can't tell who now
    function personNow(person: string): { label: string; subject: string | null } | null {
        if (!presence || !isPersonId(person)) {
            return null;
        }
        if (person.startsWith('person:did:')) {
            const did = person.slice(7);
            return did === chat?.botDid ? null : { label: chatLabel(did) ?? did, subject: did };
        }
        const shown = presence.around().find(p => personId(p) === person);
        return shown ? { label: shown.label, subject: shown.subject } : null;
    }

    //  The hub's admin or a moderator, from the who panel: sends someone to
    //  the entryway (out), blocks them from the common space for a time
    //  (block), or lifts that (unblock). Not on another admin, and a
    //  moderator not on another moderator, nor for good (a week at most);
    //  logged with who did it, as hubctl's are
    function adminAct(did: string, person: unknown, act: unknown, forText: unknown, reason = ''): Act {
        if (!world || !moderation) {
            return refused(404, 'There is no common space here.');
        }
        if (!isPersonId(person) || !person.startsWith('person:did:')) {
            return refused(400, 'Name someone with an AT account.');
        }
        const them = person.slice(7);
        if (them === did) {
            return refused(400, "That's you.");
        }
        if (isAdmin(them)) {
            return refused(403, "They're one of this hub's admins.");
        }
        const powers = hubPowers(did);
        if (!powers) {
            return refused(403, "Only this hub's admins and moderators can do that.");
        }
        if (!isAdmin(did) && hubPowers(them)) {
            return refused(403, `They're one of this hub's ${hubPowers(them)!.title}s too: ask an admin.`);
        }
        if (('out' === act || 'respawn' === act) && !powers.kick) {
            return refused(403, `As this hub's ${powers.title}, you don't send people out.`);
        }
        if (('block' === act || 'unblock' === act) && undefined === powers.ban) {
            return refused(403, `As this hub's ${powers.title}, you don't ban people from the space.`);
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        const by = chatLabel(did) ?? did;
        if ('out' === act) {
            if (!world.where.has(them)) {
                return refused(400, "They aren't in the world.");
            }
            world.move(them, world.entry.id, null, by);
            moderation.log('move', them, `to ${world.entry.id}, from the map, by ${by}`);
            return done(`Sent to ${world.entry.title}.`);
        }
        if ('block' === act) {
            let forMs: number | null;
            try {
                forMs = parseDuration(String(forText ?? '1d'));
            } catch {
                return refused(400, 'For how long: 1h, 1d, 7d or forever.');
            }
            if (!within(powers.ban, forMs)) {
                return refused(403, `As this hub's ${powers.title}, you ban someone ${limitText(powers.ban!)} at most: for longer, ask an admin.`);
            }
            if (moderation.blockOf([them], 'space')) {
                return refused(400, 'They are blocked already.');
            }
            moderation.block(them, 'space', { forMs, reason: `by ${by}${reason ? `: ${reason}` : ''}` });
            chat?.sweep();
            live?.tick();
            return done('Blocked from the common space.');
        }
        if ('unblock' === act) {
            const block = moderation.blockOf([them], 'space');
            if (!block) {
                return refused(400, "They aren't blocked.");
            }
            moderation.unblock(block.id);
            return done('Unblocked.');
        }
        if ('respawn' === act) {
            const why = world.respawn(them, by);
            if (why) {
                return refused(400, why);
            }
            moderation.log('respawn', them, `in ${world.where.get(them)?.place}, by ${by}`);
            return done('Put back where one comes in.');
        }
        return refused(400, 'Out, block, unblock or respawn.');
    }

    //  The reports made in |bbs|'s rooms, for its sysop: who was reported,
    //  what for, and what was said in its rooms alone; not who reported
    function roomReportsPage(who: WebSession, bbs: string): string {
        const rooms = new Set(world?.places.filter(p => p.owner === bbs).map(p => p.room.toLowerCase()) ?? []);
        const titleOf = (place: string | null) => (place && world?.place(place)?.title) || 'a room since gone';
        //  never one about the sysop themselves: that stays with the admins
        const list = (moderation?.reportsIn(bbs) ?? [])
            .filter(r => r.person !== `person:${who.did}`)
            .map(r => {
                const said = r.messages.filter(m => m.room && rooms.has(m.room.toLowerCase()));
                return `<article><h3>${esc(r.label)} <span class="dim">in ${esc(titleOf(r.place))}, ${esc(r.createdAt.slice(0, 16).replace('T', ' '))} UTC</span></h3>
<p class="pre">${esc(r.note)}</p>
${said.length ? `<p class="dim">What was said there:</p><p class="pre">${said.map(m => esc(`${m.nick}: ${m.text}`)).join('\n')}</p>` : ''}
<p class="dim">${r.closedAt ? `Closed by the hub's admin${r.outcome ? `: ${esc(r.outcome)}` : ''}.` : "Open: the hub's admin has it."}</p></article>`;
            })
            .join('\n');
        return page(
            `Reports in ${bbs}'s rooms`,
            `<p>Reports people made about someone in ${esc(bbs)}'s rooms here, open or closed in the last 30 days.
The hub's admin has each; you may send someone out of your rooms, or keep them out, from the map or chat.
Who reported isn't shown.</p>
${list || '<p class="dim">None.</p>'}
<p><a href="/space">The common space</a> · <a href="/me">Your profile</a></p>`,
            who
        );
    }

    //  The who panel for |who|: with their powers as a board's sysop and as
    //  the hub's admin, and, for a sysop, a link to the reports in its rooms
    function panelFor(who: WebSession | null): string {
        const owned = who ? roomsOwned(who.did) : null;
        //  someone given room rights in a board's rooms: its row, without
        //  keeping out
        const granted = who && !owned ? rightsBoard(who.did) : null;
        const asking = owned
            ? access.open().filter(r => 'mob' === r.kind && roomBoardOf(r) === owned).length
            : 0;
        const link = owned
            ? `<p class="hint"><a href="/space/reports">Reports in ${esc(owned)}'s rooms</a>${
                  asking ? ` · <a href="/space/requests">${asking} mob${1 === asking ? '' : 's'} asking in</a>` : ''
              }</p>
`
            : '';
        return link + careLinks(who) + whoPanel(config.space.chat.reportMinutes, owned ?? granted, who ? hubPowers(who.did) : null, !!deps.voice, !granted, who ? placeSayOf(who.did) : null);
    }

    //  Whether |did| owns or moderates one of the hub's places (an admin's
    //  are on the hub's own card), for the card's In your places
    function placeSayOf(did: string): 'owner' | 'mod' | null {
        if (!buildRights || isAdmin(did)) {
            return null;
        }
        const places = buildRights.places();
        return places.some(p => buildRights!.owns({ did }, p.id)) ? 'owner' : places.some(p => buildRights!.moderates({ did }, p.id)) ? 'mod' : null;
    }

    //  Links to Your places (or All places) and Everyone, for those they're for
    function careLinks(who: WebSession | null): string {
        if (!who || !world || !placeSound) {
            return '';
        }
        const all = mayModerate(who.did);
        if (!all && !world.places.some(p => !p.draftOf && maySetSound(who.did, p.id))) {
            return '';
        }
        return `<p class="hint"><a href="${PlacesPath}" target="_blank">${all ? 'All places' : 'Your places'}</a>${all ? ` · <a href="${EveryonePath}" target="_blank">Everyone</a>` : ''}</p>
`;
    }

    //  The board whose rooms |did| is a sysop of, if it has any: its owner,
    //  or one of the sysops it reports (build_voice.md §2f part 6)
    function roomsOwned(did: string): string | null {
        return boardPlaces?.boards().find(b => boardSysop(did, b)) ?? null;
    }

    function boardSysop(did: string, bbs: string): boolean {
        //  through one board, not another's
        if ((boardActedThrough(did) ?? bbs) !== bbs) {
            return false;
        }
        return registry.get(bbs)?.sysopDid === did || !!presence?.reportedSysop(bbs, did);
    }

    //  |did|'s say over a board's room |placeId|: as one of its sysops, or
    //  as given room rights there by them; null if none (or not a board's)
    function boardSay(did: string, placeId: string): 'sysop' | 'rights' | null {
        const bbs = world?.place(placeId)?.owner;
        if (!bbs || (boardActedThrough(did) ?? bbs) !== bbs) {
            return null;
        }
        if (boardSysop(did, bbs)) {
            return 'sysop';
        }
        const rights = boardPlaces?.shown(placeId)?.rights;
        return rights?.length && inSetsNamed(did, rights) ? 'rights' : null;
    }

    //  A board in one of whose rooms |did| was given room rights
    function rightsBoard(did: string): string | null {
        return world?.places.find(p => p.owner && 'rights' === boardSay(did, p.id))?.owner ?? null;
    }

    //  A sysop, in their board's rooms (build_board_places.md §1.6): sends
    //  someone out of them (out), keeps them out for a time (block), or lets
    //  them back in (unblock). Never the hub's admins; logged
    function roomOwnerAct(did: string, person: unknown, act: unknown, forText: unknown): Act {
        //  the board of the room they stand in, where they have the say
        //  there; else the board they're a sysop of
        const here = world?.where.get(did)?.place ?? '';
        const say = here ? boardSay(did, here) : null;
        const bbs = say ? world!.place(here)!.owner! : roomsOwned(did);
        if (!bbs || !boardPlaces || !world || !moderation) {
            return refused(403, "You don't have rooms here.");
        }
        if ('rights' === say && 'out' !== act) {
            return refused(403, `Only ${bbs}'s sysops keep people out of its rooms.`);
        }
        if (!isPersonId(person) || !person.startsWith('person:did:')) {
            return refused(400, 'Name someone with an AT account.');
        }
        const them = person.slice(7);
        if (them === did) {
            return refused(400, "That's you.");
        }
        if (isAdmin(them)) {
            return refused(403, "They're one of this hub's admins.");
        }
        if ('rights' === say && boardSysop(them, bbs)) {
            return refused(403, `They're one of ${bbs}'s sysops.`);
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        const out = () => {
            for (const p of world.places.filter(x => x.owner === bbs)) {
                world.clear(p.id, d => d !== them, `owner:${bbs}`);
            }
        };
        if ('out' === act) {
            const inside = world.place(world.where.get(them)?.place ?? '')?.owner === bbs;
            if (!inside) {
                return refused(400, "They aren't in your rooms.");
            }
            out();
            moderation.log('room-out', them, `${bbs}, by ${did}`);
            return done('Sent out of your rooms.');
        }
        if ('block' === act) {
            let forMs: number | null;
            try {
                forMs = parseDuration(String(forText ?? '1d'));
            } catch {
                return refused(400, 'For how long: 1h, 1d, 7d or forever.');
            }
            boardPlaces.block(bbs, them, true, forMs, did);
            out();
            moderation.log('room-block', them, `${bbs}, ${null === forMs ? 'for good' : String(forText)}, by ${did}`);
            return done('Kept out of your rooms.');
        }
        if ('unblock' === act) {
            boardPlaces.block(bbs, them, false);
            moderation.log('room-unblock', them, `${bbs}, by ${did}`);
            return done('Let back into your rooms.');
        }
        return refused(400, 'Out, block or unblock.');
    }

    //  A typed moderation command (H48, moderate_command.ts): /kick, /ban,
    //  /unban, /silence, /unsilence, /respawn NAME [TIME] [WHY], from the
    //  chat page or a board's door. It acts where the one typing has the
    //  say, as the person card does: the hub's admins and moderators on the
    //  whole hub; a board's sysops (and those its rooms give room rights) in
    //  its rooms; a place's owners in that place. The same checks as the
    //  card's buttons, which it calls
    function moderateCommand(did: string, verb: unknown, text: unknown): Act {
        if (!world || !moderation) {
            return refused(404, 'There is no common space here.');
        }
        if (!isModerateVerb(verb)) {
            return refused(400, 'kick, ban, unban, silence, unsilence or respawn.');
        }
        const here = world.where.get(did)?.place ?? null;
        //  on the whole hub where they have that power; else where they stand
        const powers = hubPowers(did);
        const hubWide =
            !!powers &&
            ('kick' === verb || 'respawn' === verb
                ? powers.kick
                : 'ban' === verb || 'unban' === verb || 'role' === verb
                  ? undefined !== powers.ban
                  : undefined !== powers.silence);
        const board = !hubWide && here ? boardSay(did, here) : null;
        const owner = !hubWide && !board && !!here && !!buildRights?.owns({ did }, here);
        //  a place's moderators (H48 step 4): kick, silence, respawn
        const placeMod = !hubWide && !board && !owner && !!here && !!buildRights?.moderates({ did }, here);
        if (!hubWide && !board && !owner && !placeMod) {
            const through = boardActedThrough(did);
            if (through) {
                return refused(403, `From ${through}, only its sysops, and those they name, have a say, and only in its own rooms. Anything else you look after, look after on the hub's own pages.`);
            }
            return refused(403, "You don't have the say here: only the hub's moderators, a board's sysops in its rooms, and a place's owners do.");
        }
        //  who may be named: those in one's place (anyone in the world, for
        //  the hub's moderators); to lift a ban or a silence, also those it's on
        const seen = new Set<string>();
        const people: Named[] = [];
        const add = (d: string) => {
            if (!seen.has(d) && d !== chat?.botDid) {
                seen.add(d);
                people.push({ id: `person:${d}`, label: chatLabel(d) ?? d });
            }
        };
        for (const [d, s] of world.where) {
            if (powers || s.place === here) {
                add(d);
            }
        }
        if ('unban' === verb) {
            moderation.blocks().forEach(b => b.subject.startsWith('did:') && add(b.subject));
        }
        if ('unsilence' === verb) {
            soundBans?.active().forEach(b => add(b.subject));
        }
        if ('unban' === verb) {
            entryBans?.active().forEach(b => add(b.subject));
        }
        if ('role' === verb) {
            buildBans?.active().forEach(b => add(b.subject));
        }
        if ('unsilence' === verb) {
            softBans?.active().forEach(b => add(b.subject));
        }
        const asked = parseModerate(verb, String(text ?? ''), people, h => profiles?.didOfHandle(h) ?? null);
        if ('error' in asked) {
            return refused(400, asked.error);
        }
        const them = asked.person.slice(7);
        if (them === did) {
            return refused(400, "That's you.");
        }
        //  their sound: off on the hub for the hub's moderators, else here;
        //  back on, lifting those the one typing may lift
        const silence = (scope: 'hub' | 'here'): Act =>
            setSoundBan(
                { did },
                new URLSearchParams({
                    person: asked.person,
                    scope,
                    place: here ?? '',
                    for: asked.forText ?? ('hub' === scope ? limitWord(powers!.silence!) : 'forever'),
                    reason: asked.reason,
                })
            );
        const unsilence = (scope: 'hub' | 'place'): Act => {
            const bans = (soundBans?.active(them) ?? []).filter(b => b.scope === scope && ('hub' === scope || b.place === here) && mayLiftBan(did, b));
            //  starting silenced: lifted on the hub; let be heard in a place
            const softs = 'hub' === scope ? (softBans?.active(them) ?? []) : [];
            softs.forEach(b => softBans!.lift(b.id));
            if (softs.length) {
                withActor(`web:${did}`, () => adminLog().log('sound-unsoft', them, 'hub'));
            }
            if (!bans.length && 'place' === scope && here && softBanOf(them, here) && heardHere) {
                const soft = softBanOf(them, here)!;
                const by = chatLabel(did) ?? did;
                heardHere.ban(them, 'place', { place: here }, { did, label: by }, soft.until ? Date.parse(soft.until) - now() : null);
                withActor(`web:${did}`, () => adminLog().log('sound-heard', them, here));
                return done('They can be heard here.');
            }
            if (!bans.length) {
                return softs.length
                    ? done('They no longer start silenced.')
                    : refused(400, 'hub' === scope ? "Their sound isn't off on the hub." : "Their sound isn't off here.");
            }
            let last: Act = done('');
            for (const b of bans) {
                last = setSoundBan({ did }, new URLSearchParams({ lift: String(b.id) }));
            }
            return last;
        };
        if (hubWide) {
            switch (asked.verb) {
                case 'kick':
                    return adminAct(did, asked.person, 'out', null);
                case 'ban':
                    //  for good unless a time is given, or as long as they may
                    return adminAct(did, asked.person, 'block', asked.forText ?? limitWord(powers!.ban!), asked.reason);
                case 'unban':
                    return adminAct(did, asked.person, 'unblock', null);
                case 'silence':
                    return asked.soft ? softSilence(did, them, asked.forText, asked.reason) : silence('hub');
                case 'unsilence':
                    return unsilence('hub');
                case 'respawn':
                    return adminAct(did, asked.person, 'respawn', null);
            }
        }
        if (asked.soft) {
            return refused(403, "Starting silenced is on the whole hub: its moderators'.");
        }
        if ('role' === asked.verb) {
            return roleCommand(did, them, asked.role!, asked.forText, asked.reason, hubWide, owner);
        }
        //  a board's or an owner's: on someone in their place, never on the
        //  hub's admins or moderators
        if (hubPowers(them)) {
            return refused(403, "They're one of this hub's admins or moderators.");
        }
        if ('silence' === asked.verb) {
            return silence('here');
        }
        if ('unsilence' === asked.verb) {
            return unsilence('place');
        }
        //  a place's moderator never on its owners or other moderators; an
        //  owner never on another owner
        if ((owner || placeMod) && (buildRights?.owns({ did: them }, here!) || (placeMod && buildRights?.moderates({ did: them }, here!)))) {
            return refused(403, `They're one of this place's ${buildRights?.owns({ did: them }, here!) ? 'owners' : 'moderators'} too.`);
        }
        if ('respawn' === asked.verb || ('kick' === asked.verb && (owner || placeMod))) {
            if (world.where.get(them)?.place !== here) {
                return refused(400, "They aren't here.");
            }
            if (!muteLimit.allow(did)) {
                return refused(429, 'Too many changes; try again later.');
            }
            const by = chatLabel(did) ?? did;
            if ('respawn' === asked.verb) {
                world.respawn(them, by);
                moderation.log('respawn', them, `in ${here}, by ${by}`);
                return done('Put back where one comes in.');
            }
            world.move(them, world.entry.id, null, by);
            moderation.log('place-out', them, `out of ${here}, to ${world.entry.id}, by ${by}`);
            return done(`Sent to ${world.entry.title}.`);
        }
        if (board) {
            const act = { kick: 'out', ban: 'block', unban: 'unblock' }[asked.verb];
            return roomOwnerAct(did, asked.person, act, asked.forText ?? 'forever');
        }
        if (placeMod) {
            return refused(403, `Only this place's owners keep people out. ${moderateUsage('kick')}`);
        }
        return ownerKeepOut(did, them, asked.verb as 'ban' | 'unban', asked.forText, asked.reason);
    }

    //  Someone starts silenced in every place (H48 step 6), for as long as
    //  the one asking may silence on the hub
    function softSilence(did: string, them: string, forText: string | null, reason: string): Act {
        const limit = hubPowers(did)?.silence;
        if (!softBans || undefined === limit) {
            return refused(404, 'This hub has no voice.');
        }
        if (hubPowers(them) && !isAdmin(did)) {
            return refused(403, "You can't turn a hub admin's or moderator's sound off.");
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(forText ?? limitWord(limit));
        } catch {
            return refused(400, 'For how long: 1h, 1d, 7d or forever.');
        }
        if (!within(limit, forMs)) {
            return refused(403, `You turn someone's sound off on the hub ${limitText(limit)} at most: for longer, ask an admin.`);
        }
        const by = chatLabel(did) ?? did;
        const b = softBans.ban(them, 'hub', {}, { did, label: by }, forMs, reason);
        withActor(`web:${did}`, () => adminLog().log('sound-soft', them, `hub${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}`));
        return done(`They start silenced in every place${b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}; a place's moderators may let them be heard there.`);
    }

    //  /role NAME spectator|guest|builder|moderator (H48 step 6, Resonite's
    //  roles): a spectator may look and play, not build (on the hub, for its
    //  moderators; in an owner's places, for an owner); a guest lifts that,
    //  and (for an owner, here) their being a builder or moderator; builder
    //  and moderator add them to this place's, for its owners
    function roleCommand(did: string, them: string, role: string, forText: string | null, reason: string, hubWide: boolean, owner: boolean): Act {
        if (!world || !buildBans || !moderation) {
            return refused(404, 'There is no common space here.');
        }
        const here = world.where.get(did)?.place ?? null;
        const place = here ? buildRights?.hubPlace(here) : null;
        const owns = !!place && !!buildRights?.owns({ did }, place.id);
        const by = chatLabel(did) ?? did;
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        if (hubPowers(them) && !isAdmin(did)) {
            return refused(403, "They're one of this hub's admins or moderators.");
        }
        if ('builder' === role || 'moderator' === role) {
            if (!owns || !place) {
                return refused(403, "Only a place's owners make someone its builder or moderator, standing in it.");
            }
            const field = 'builder' === role ? place.build : place.mods;
            if (field.includes(them)) {
                return refused(400, `They're one of ${place.title}'s ${role}s already.`);
            }
            if ('builder' === role) {
                buildRights!.setBuilders(place.id, [...field, them], did);
            } else {
                buildRights!.setModerators(place.id, [...field, them], did);
            }
            building?.reload();
            moderation.log(`place-${role}`, them, `${place.id}, by ${by}`);
            return done(`They're one of ${place.title}'s ${role}s now.`);
        }
        if ('spectator' === role) {
            const powers = hubPowers(did);
            if (!hubWide && !owner) {
                return refused(403, "Only the hub's moderators, and a place's owners in their places, make someone a spectator.");
            }
            if (!hubWide && here && buildRights?.owns({ did: them }, here)) {
                return refused(403, "They're one of this place's owners too.");
            }
            let forMs: number | null;
            try {
                forMs = parseDuration(forText ?? (hubWide ? limitWord(powers!.ban!) : 'forever'));
            } catch {
                return refused(400, 'For how long: 30m, 12h, 7d or forever.');
            }
            if (hubWide && !within(powers!.ban, forMs)) {
                return refused(403, `As this hub's ${powers!.title}, you hold someone back ${limitText(powers!.ban!)} at most: for longer, ask an admin.`);
            }
            const b = hubWide ? buildBans.ban(them, 'hub', {}, { did, label: by }, forMs, reason) : buildBans.ban(them, 'owner', { owner: did }, { did, label: by }, forMs, reason);
            moderation.log('spectator', them, `${hubWide ? 'hub' : `${by}'s places`}${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}, by ${by}`);
            return done(`They may look and play${hubWide ? '' : ' in your places'}, not build${b.until ? `, until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}.`);
        }
        //  guest: as anyone
        const lifted: string[] = [];
        const mine = buildBans.active(them).filter(b => (hubWide && 'hub' === b.scope) || ('owner' === b.scope && b.owner === did));
        mine.forEach(b => buildBans.lift(b.id));
        if (mine.length) {
            lifted.push('may build again');
        }
        if (owns && place) {
            if (place.build.includes(them)) {
                buildRights!.setBuilders(place.id, place.build.filter(x => x !== them), did);
                lifted.push(`no longer builds in ${place.title}`);
            }
            if (place.mods.includes(them)) {
                buildRights!.setModerators(place.id, place.mods.filter(x => x !== them), did);
                lifted.push(`no longer moderates ${place.title}`);
            }
            building?.reload();
        }
        if (!lifted.length) {
            return refused(400, "They're a guest already, as far as you can say.");
        }
        moderation.log('guest', them, `${lifted.join('; ')}, by ${by}`);
        return done(`They ${lifted.join(', and ')}.`);
    }

    //  An owner keeps someone out of all the places they own (H48 step 5,
    //  Resonite's "ban from my hosted sessions"), or lets them back; those
    //  inside go to the entryway
    function ownerKeepOut(did: string, them: string, verb: 'ban' | 'unban', forText: string | null, reason: string): Act {
        if (!world || !entryBans || !moderation) {
            return refused(404, 'There is no common space here.');
        }
        if (!muteLimit.allow(did)) {
            return refused(429, 'Too many changes; try again later.');
        }
        const by = chatLabel(did) ?? did;
        if ('unban' === verb) {
            const mine = entryBans.active(them).filter(b => 'owner' === b.scope && b.owner === did);
            if (!mine.length) {
                return refused(400, "They aren't kept out of your places.");
            }
            mine.forEach(b => entryBans.lift(b.id));
            moderation.log('place-unban', them, `${by}'s places, by ${by}`);
            return done('Let back into your places.');
        }
        if (!mayBeKeptOut(them)) {
            return refused(403, "They're one of this hub's admins or moderators.");
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(forText ?? 'forever');
        } catch {
            return refused(400, 'For how long: 30m, 12h, 7d or forever.');
        }
        const b = entryBans.ban(them, 'owner', { owner: did }, { did, label: by }, forMs, reason);
        //  those inside one of the places go to the entryway
        const at = world.where.get(them)?.place;
        if (at && entryBanOf(them, at)) {
            world.move(them, world.entry.id, null, by);
        }
        moderation.log('place-ban', them, `${by}'s places${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}, by ${by}`);
        return done(`Kept out of your places${b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}.`);
    }

    //  How loud someone is for |did| alone (build_voice.md §2f): 0 to 2,
    //  1 as they are
    function volumeFor(res: ServerResponse, did: string, person: unknown, volume: number): void {
        if (!moderation || !isPersonId(person) || person === `person:${did}`) {
            return json(res, 400, { error: 'Name someone else.' });
        }
        if (!Number.isFinite(volume) || volume < 0 || volume > 2) {
            return json(res, 400, { error: 'A volume is from 0 to 2.' });
        }
        if (!muteLimit.allow(did)) {
            return json(res, 429, { error: 'Too many changes; try again later.' });
        }
        try {
            moderation.setVolume(did, person, volume);
        } catch (e) {
            if (e instanceof HubError) {
                return json(res, 400, { error: e.message });
            }
            throw e;
        }
        return json(res, 200, { ok: true });
    }

    //  |how|: all of them, their sound alone (build_voice.md §2f), or null
    //  to unmute
    function muteFor(res: ServerResponse, did: string, person: unknown, how: 'all' | 'sound' | null): void {
        if (!moderation || !isPersonId(person)) {
            return json(res, 400, { error: 'Name someone to mute.' });
        }
        if (person === `person:${did}`) {
            return json(res, 400, { error: "You can't mute yourself." });
        }
        if (!muteLimit.allow(did)) {
            return json(res, 429, { error: 'Too many changes; try again later.' });
        }
        if (how) {
            const found = personNow(person);
            if (!found) {
                return json(res, 404, { error: "That person isn't here now." });
            }
            try {
                moderation.mute(did, person, found.label, 'sound' === how);
            } catch (e) {
                if (e instanceof HubError) {
                    return json(res, 400, { error: e.message });
                }
                throw e;
            }
        } else {
            moderation.unmute(did, person);
        }
        live?.poke();
        return json(res, 200, { ok: true });
    }

    //  A move the admin asked for from the command line: to a place, or
    //  within theirs to stand near something there
    function moveFromLog(did: string, detail: string): void {
        let asked: { place?: unknown; near?: unknown } = {};
        try {
            asked = JSON.parse(detail) as typeof asked;
        } catch {
            return;
        }
        const place = 'string' === typeof asked.place ? asked.place : null;
        let near = 'string' === typeof asked.near ? asked.near : null;
        const at = world?.where.get(did);
        if (near && at && (place === null || place === at.place)) {
            const present = live?.presentWith(did, null) ?? new Set<string>();
            const zone = world?.place(at.place);
            if (!present.has(near) && !zone?.exits.some(e => `exit:${e.name}` === near)) {
                log(`world: the admin's move of ${did}: nothing called ${near} where they are`);
                near = null;
            }
        } else {
            near = null;
        }
        const refused = world?.move(did, place, near, 'the admin');
        log(`world: the admin moved ${did}${refused ? `: not done: ${refused}` : ` to ${place ?? at?.place}`}`);
    }

    function reportFrom(res: ServerResponse, reporter: string, person: unknown, note: unknown): void {
        if (!moderation || !isPersonId(person)) {
            return json(res, 400, { error: 'Name someone to report.' });
        }
        const text = 'string' === typeof note ? note.trim() : '';
        if (!text || text.length > MaxNote) {
            return json(res, 400, { error: `Say what happened, in up to ${MaxNote} characters.` });
        }
        const found = personNow(person);
        if (!found) {
            return json(res, 404, { error: "That person isn't here now." });
        }
        if (!complaintLimit.allow(reporter)) {
            return json(res, 429, { error: 'You have sent several reports lately; try again later.' });
        }
        //  where: the reported person's place, else the reporter's; and whose
        //  room that is, for its board's sysop (build_board_places.md)
        const place =
            (person.startsWith('person:did:') ? world?.where.get(person.slice(7))?.place : undefined) ??
            world?.where.get(reporter)?.place ??
            null;
        const report = moderation.report({
            reporter,
            person,
            subject: found.subject,
            label: found.label,
            note: text,
            place,
            board: (place && world?.place(place)?.owner) || null,
            //  what was said where the reporter is
            messages: chat ? (chat.roomsOf(reporter).length ? chat.recent(chat.roomsOf(reporter)) : chat.recent()) : [],
        });
        log(`moderation: report ${report.id} about ${person}`);
        return json(res, 200, { ok: true });
    }

    //  How someone appears in chat: from who they signed in as, never from
    //  anything their client says
    function chatLabel(did: string): string | null {
        if (did === chat?.botDid) {
            return config.domain;
        }
        const handle = profiles?.get(did)?.handle;
        return handle ? `@${handle}` : null;
    }

    function chatPeople(res: ServerResponse, who: WebSession | null, url: URL): void {
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        if (!chat || !presence?.mayJoin(who.did)) {
            return json(res, 403, { error: "You can't join this room." });
        }
        return json(res, 200, peopleInRoom(url.searchParams.getAll('did'), who.did));
    }

    //  Who is in the room, less anyone |muter| muted, whose messages their
    //  chat hides (muted)
    function peopleInRoom(
        dids: string[],
        muter: string | null
    ): { here: { did: string; label: string }[]; labels: Record<string, string>; muted: string[]; hear?: string } {
        const labels: Record<string, string> = {};
        for (const did of dids.slice(0, MaxLabelLookups)) {
            if (isDid(did)) {
                labels[did] = chatLabel(did) ?? did;
            }
        }
        const muted = muter
            ? [...(moderation?.muted(muter) ?? [])].filter(p => p.startsWith('person:did:')).map(p => p.slice(7))
            : [];
        const hidden = new Set(muted);
        const here = (chat?.connected() ?? [])
            .filter(did => !hidden.has(did))
            .map(did => ({ did, label: chatLabel(did) ?? did }));
        //  what they get of others' voices, where the hub has voice: their
        //  chat leaves out lines said aloud for those who chose sound alone
        //  and whether typed lines are spoken to them, where the hub speaks them
        return {
            here,
            labels,
            muted,
            ...(deps.voice && muter ? { hear: wordsFor(muter).hear } : {}),
            ...(deps.voice && muter && profiles && deps.voiceWords?.speech().ready ? { speak: profiles.voice(muter).speak } : {}),
        };
    }

    function chatPage(res: ServerResponse, who: WebSession): void {
        if (!presence?.mayJoin(who.did)) {
            return send(res, 200, spacePage(who));
        }
        const blocked = blockedFrom(who.did, 'room');
        if (blocked) {
            return send(
                res,
                200,
                page('Chat', `<p class="warn">${esc(blocked)}</p>`, who)
            );
        }
        const socket = config.site.publicUrl.replace(/^http/, 'ws');
        const panel = panelFor(who);
        return send(res, 200, page('Chat', chatPageBody(config.space.chat.room, panel), who), {
            'Content-Security-Policy': `default-src 'none'; script-src 'self'; connect-src 'self' ${socket}; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`,
        });
    }

    //  A single-use chat login for the person signed in
    //  Whether |did| may be in the voice room of |placeId|: let into the
    //  space and its rooms, standing in that place, and let be there (the
    //  pass's rule, and the rule each room is kept to)
    //  ── A place's own sound (build_voice.md §2f, place_sound.ts) ──

    //  Who has the say over a place's sound: its owners (the hub's admins
    //  own every place; a board's sysop its rooms)
    function maySetSound(did: string, placeId: string): boolean {
        return !!buildRights?.moderates({ did }, placeId) || !!boardSay(did, placeId) || maySilenceHub(did);
    }

    function soundView(s: Sound | null): { volume: number; off: boolean; by: string; until: string | null } | null {
        return s ? { volume: s.volume, off: s.off, by: s.by, until: s.until } : null;
    }

    //  Everyone in |placeId| told of its sound now, by the hub in its chat
    //  room (the chat page and boards' doors show it), and the live model
    //  told, so the map and 3D show it
    function tellSound(placeId: string, s: Sound | null, by: string | null): void {
        const room = world?.place(placeId)?.room;
        if (room) {
            chat?.announce(room, soundSaid(s, by));
        }
        live?.poke();
    }

    //  POST /space/place/sound: volume (0 to 100), off (yes or no), for
    //  (1h, 2h, 1d, forever), place (else where they stand)
    function setPlaceSound(res: ServerResponse, who: { did: string } | null, form: URLSearchParams): void {
        if (!placeSound || !world) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const placeId = form.get('place') || world.where.get(who.did)?.place || '';
        const place = world.place(placeId);
        if (!place) {
            return json(res, 404, { error: "There's no such place." });
        }
        if (!maySetSound(who.did, place.id)) {
            return json(res, 403, { error: `Only those with the say over ${place.title} can change its sound.` });
        }
        if (!changeLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many changes. Try again later.' });
        }
        const volume = form.has('volume') ? Number(form.get('volume')) : 100;
        const off = 'yes' === form.get('off');
        if (!Number.isFinite(volume) || volume < 0 || volume > 100) {
            return json(res, 400, { error: 'A room volume is from 0 to 100 (%).' });
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(form.get('for') || 'forever');
        } catch {
            return json(res, 400, { error: 'For how long: 1h, 2h, 1d or forever.' });
        }
        const label = profiles?.get(who.did)?.handle ? `@${profiles.get(who.did)!.handle}` : (chatLabel(who.did) ?? who.did);
        const s = placeSound.set(place.id, { volume, off }, { did: who.did, label }, forMs);
        withActor(`web:${who.did}`, () =>
            adminLog().log('place-sound', place.id, s ? `${s.off ? 'voices off' : `voices at ${s.volume}%`}${s.until ? ` until ${s.until}` : ''}` : 'as it is')
        );
        tellSound(place.id, s, label);
        return json(res, 200, { place: place.id, sound: soundView(s), said: soundSaid(s, 'You') });
    }

    //  ── Someone's sound off (build_voice.md §2f part 4, sound_bans.ts) ──

    //  The ban keeping |did| out of |placeId|, if any (H48 step 5): its
    //  own, or one by an owner of it on all their places
    function entryBanOf(did: string, placeId: string): SoundBan | null {
        if (!world || placeId === world.entry.id) {
            return null;
        }
        return entryBans?.of(did, placeId, (owner, place) => !!buildRights?.owns({ did: owner }, place)) ?? null;
    }

    //  A place's house rules, before one goes in (H48 step 7): those who
    //  haven't agreed to their wording are stopped at the door and shown
    //  them, once; never its owners (a board's sysops), the hub's admins, or
    //  anyone already inside
    function rulesFirst(did: string, placeId: string): string | null {
        const p = world?.place(placeId);
        //  never the entryway, where everyone arrives: the hub's terms are its rules
        if (!p?.houseRules || !houseRules || placeId === world?.entry.id || world?.where.get(did)?.place === placeId || isAdmin(did)) {
            return null;
        }
        if (p.owner ? boardSysop(did, p.owner) : buildRights?.owns({ did }, placeId)) {
            return null;
        }
        if (houseRules.agreed(did, placeId, p.houseRules)) {
            return null;
        }
        stoppedAt.set(did, placeId);
        return `${p.title}'s house rules: ${p.houseRules}\nTo agree and go in, type /agree.`;
    }

    //  /agree: to the rules of the place |did| was stopped at; then in, by
    //  the way from where they stand, if there is one
    function agreeToRules(did: string): string {
        const placeId = stoppedAt.get(did);
        const p = placeId ? world?.place(placeId) : null;
        if (!placeId || !p?.houseRules || !houseRules || !world) {
            return 'There are no house rules waiting for you to agree to.';
        }
        houseRules.agree(did, placeId, p.houseRules);
        stoppedAt.delete(did);
        const here = world.where.get(did)?.place;
        const way = here ? world.place(here)?.exits.find(e => e.to === placeId) : null;
        const why = way ? world.go(did, way.name) : null;
        return way && !why ? `You agreed to ${p.title}'s house rules.` : `You agreed to ${p.title}'s house rules: go in again.${why ? ` (${why})` : ''}`;
    }

    //  What the hub holds about |did| outside its database (H40): their
    //  lines of the last few minutes, the places that name them, their
    //  uploads, their picture
    function elsewhereOf(did: string): Elsewhere {
        const places = (buildRights?.places() ?? [])
            .map(p => ({
                id: p.id,
                title: p.title,
                as: [p.owners.includes(did) ? 'owner' : '', p.build.includes(did) ? 'builder' : '', p.mods.includes(did) ? 'moderator' : ''].filter(Boolean),
            }))
            .filter(p => p.as.length);
        return {
            chat: (chat?.recent() ?? []).filter(m => m.did === did).map(m => ({ time: m.time, room: m.room ?? null, text: m.text })),
            places,
            uploads: (deps.hubLooks?.uploads({ by: did }) ?? []).map(u => ({ name: u.name.name, n: u.variant.n, sha256: u.variant.sha256, status: u.variant.status, addedAt: u.variant.addedAt })),
            picture: deps.pictures?.held().find(p => p.did === did) ? { sha256: deps.pictures.held().find(p => p.did === did)!.sha256 } : null,
        };
    }

    //  Whether a place's owners may keep |did| out: not the hub's admins
    //  or anyone with powers on the whole hub
    function mayBeKeptOut(did: string): boolean {
        return !hubPowers(did);
    }

    //  The ban keeping |did| from being heard in |placeId|, if any
    function soundBanOf(did: string, placeId: string): SoundBan | null {
        return soundBans?.of(did, placeId, (owner, place) => maySetSound(owner, place)) ?? softBanOf(did, placeId);
    }

    //  Starting silenced (H48 step 6): on the whole hub, but where that
    //  place's moderators let them be heard since it began
    function softBanOf(did: string, placeId: string): SoundBan | null {
        const soft = softBans?.active(did)[0];
        if (!soft) {
            return null;
        }
        const heard = heardHere?.active(did).some(h => h.place === placeId && h.createdAt >= soft.createdAt);
        return heard ? null : soft;
    }

    //  Why |did| may not build in |placeId|, as a spectator; null if they may
    function spectatorIn(did: string, placeId: string): string | null {
        if (!buildBans || hubPowers(did)) {
            return null;
        }
        const b = buildBans.of(did, placeId, (owner, place) => !!buildRights?.owns({ did: owner }, place));
        return b ? buildBanText(b, world?.place(placeId)?.title ?? placeId) : null;
    }

    //  Whether |viewer| may lift |b|: the hub's, its admins and moderators;
    //  an owner's, that owner (or an admin); a place's, those with the say
    //  over it
    function mayLiftBan(viewer: string, b: SoundBan): boolean {
        if (isAdmin(viewer)) {
            return true;
        }
        return 'hub' === b.scope
            ? maySilenceHub(viewer)
            : 'owner' === b.scope ? b.owner === viewer : 'place' === b.scope ? !!b.place && maySetSound(viewer, b.place) : false;
    }

    function banView(viewer: string, b: SoundBan) {
        const where = 'soft' === b.kind ? 'starting silenced in each place' : 'hub' === b.scope ? 'on the hub' : 'owner' === b.scope ? `in ${b.by}'s places` : `in ${world?.place(b.place ?? '')?.title ?? b.place}`;
        return { id: b.id, scope: b.scope, where, by: b.by, until: b.until, reason: b.reason, mayLift: mayLiftBan(viewer, b) };
    }

    //  GET /space/soundban?person=…: what |who| may do about their sound
    //  where |who| stands, and the bans on them now
    //  The place a sound ban "here" is about: |asked| (from a page about a
    //  place, as Your places) where |did| has the say over it, else where
    //  they stand
    function banPlace(did: string, asked: string | null): string | null {
        if (asked && world?.place(asked) && maySetSound(did, asked)) {
            return asked;
        }
        return world?.where.get(did)?.place ?? null;
    }

    function soundBanState(res: ServerResponse, who: WebSession | null, person: string | null, asked: string | null = null): void {
        if (!soundBans || !world) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        if (!isPersonId(person) || !person.startsWith('person:did:')) {
            return json(res, 400, { error: 'Name someone with an account.' });
        }
        const subject = person.slice(7);
        const here = banPlace(who.did, asked);
        const ownsSomewhere = !!buildRights?.ownedBy({ did: who.did }).length;
        const silenced = here ? soundBanOf(subject, here) : null;
        return json(res, 200, {
            person,
            place: here,
            title: here ? (world.place(here)?.title ?? here) : null,
            may: { here: !!here && maySetSound(who.did, here), mine: ownsSomewhere || isAdmin(who.did), hub: maySilenceHub(who.did) },
            silencedHere: !!silenced,
            bans: [...soundBans.active(subject), ...(softBans?.active(subject) ?? [])].map(b => banView(who.did, b)).filter(b => b.mayLift),
        });
    }

    //  ── Your places and Everyone (build_voice.md §2f part 5, places_page.ts) ──

    //  Someone as the pages list them, for the person card
    function personEntry(did: string, sub: string, viewer: string) {
        return { id: `person:${did}`, label: chatLabel(did) ?? did, picture: pictureOf(did)?.url ?? null, sub, ...(did === viewer ? { you: true } : {}) };
    }

    function namedBan(viewer: string, b: SoundBan) {
        return { ...banView(viewer, b), label: chatLabel(b.subject) ?? b.subject };
    }

    //  GET /space/places.json: the places |who| has the say over (every
    //  place, for the admins and moderators), each with who is there, its
    //  sound, and the bans there they may lift; and their own bans in all
    //  their places
    function placesData(res: ServerResponse, who: WebSession | null): void {
        if (!world || !placeSound) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const here = new Map<string, string[]>();
        for (const [did, s] of world.where) {
            here.set(s.place, [...(here.get(s.place) ?? []), did]);
        }
        const bans = soundBans?.active() ?? [];
        const places = world.places
            .filter(p => !p.draftOf && maySetSound(who.did, p.id))
            .sort((a, b) => (here.get(b.id)?.length ?? 0) - (here.get(a.id)?.length ?? 0) || a.title.localeCompare(b.title))
            .slice(0, MaxPlacesShown)
            .map(p => ({
                id: p.id,
                title: p.title,
                sound: soundView(placeSound.of(p.id)),
                people: (here.get(p.id) ?? []).map(did => personEntry(did, `in ${p.title}`, who.did)),
                bans: bans.filter(b => 'place' === b.scope && b.place === p.id && mayLiftBan(who.did, b)).map(b => namedBan(who.did, b)),
            }));
        return json(res, 200, {
            all: mayModerate(who.did),
            places,
            mine: bans.filter(b => 'owner' === b.scope && b.owner === who.did).map(b => namedBan(who.did, b)),
        });
    }

    //  GET /space/everyone.json: for the admins and moderators, everyone in
    //  the space now and lately, the hub's sound bans, and who is kept out
    function everyoneData(res: ServerResponse, who: WebSession | null): void {
        if (!world || !moderation) {
            return json(res, 404, { error: 'There is no common space here.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        if (!mayModerate(who.did)) {
            return json(res, 403, { error: "Only this hub's admins and moderators see everyone." });
        }
        const title = (id: string) => world!.place(id)?.title ?? id;
        const nowList = [...world.where].map(([did, s]) => personEntry(did, `in ${title(s.place)}`, who.did)).sort((a, b) => a.label.localeCompare(b.label));
        const lately = [...leftLately]
            .filter(([did, l]) => !world!.where.has(did) && now() - l.at < LeftLatelyMs)
            .reverse()
            .map(([did, l]) => personEntry(did, `left ${title(l.place)} ${Math.max(1, Math.round((now() - l.at) / 60_000))} min ago`, who.did));
        return json(res, 200, {
            now: nowList,
            lately,
            bans: [...(soundBans?.active() ?? []), ...(softBans?.active() ?? [])].filter(b => 'hub' === b.scope).map(b => namedBan(who.did, b)),
            blocks: moderation
                .blocks()
                .filter(b => 'space' === b.scope)
                .map(b => ({
                    label: b.subject.startsWith('did:') ? (chatLabel(b.subject) ?? b.subject) : describeSubject(b.subject),
                    person: b.subject.startsWith('did:') ? `person:${b.subject}` : null,
                    until: b.until,
                    reason: b.reason,
                })),
        });
    }

    //  POST /space/soundban: person, scope (here, mine, hub), for, reason;
    //  or lift (a ban's id)
    function setSoundBan(who: { did: string } | null, form: URLSearchParams): Act {
        if (!soundBans || !world) {
            return refused(404, 'This hub has no voice.');
        }
        if (!who) {
            return refused(401, 'Sign in first.');
        }
        if (!changeLimit.allow(who.did)) {
            return refused(429, 'Too many changes. Try again later.');
        }
        const by = { did: who.did, label: profiles?.get(who.did)?.handle ? `@${profiles.get(who.did)!.handle}` : (chatLabel(who.did) ?? who.did) };
        const lift = form.get('lift');
        if (lift) {
            //  a sound ban, or starting silenced (H48 step 6)
            const b = soundBans.get(Number(lift)) ?? softBans?.get(Number(lift)) ?? null;
            if (!b || !mayLiftBan(who.did, b)) {
                return refused(404, "There's no such ban you can lift.");
            }
            ('soft' === b.kind ? softBans! : soundBans).lift(b.id);
            withActor(`web:${who.did}`, () => adminLog().log('sound-unban', b.subject, `${b.scope}${b.place ? ` ${b.place}` : ''}`));
            return { status: 200, body: { said: `They can be heard ${banView(who.did, b).where} again.` } };
        }
        const person = form.get('person');
        if (!isPersonId(person) || !person.startsWith('person:did:') || person === `person:${who.did}`) {
            return refused(400, 'Name someone else with an account.');
        }
        const subject = person.slice(7);
        const scopeOf: Record<string, SoundBanScope> = { here: 'place', mine: 'owner', hub: 'hub' };
        const scope = scopeOf[form.get('scope') ?? ''];
        const here = banPlace(who.did, form.get('place'));
        if (!scope) {
            return refused(400, 'Here, in your places, or on the hub.');
        }
        if ('place' === scope && (!here || !maySetSound(who.did, here))) {
            return refused(403, "Only those with the say over a place can turn someone's sound off there.");
        }
        if ('owner' === scope && !(buildRights?.ownedBy({ did: who.did }).length || isAdmin(who.did))) {
            return refused(403, "You don't own any places.");
        }
        if ('hub' === scope && !maySilenceHub(who.did)) {
            return refused(403, "Only this hub's admins and moderators can turn someone's sound off everywhere.");
        }
        if (hubPowers(subject) && !isAdmin(who.did)) {
            return refused(403, "You can't turn a hub admin's or moderator's sound off.");
        }
        let forMs: number | null;
        try {
            forMs = parseDuration(form.get('for') || 'forever');
        } catch {
            return refused(400, 'For how long: 1h, 1d, 7d or forever.');
        }
        const silences = hubPowers(who.did)?.silence;
        if ('hub' === scope && !within(silences, forMs)) {
            return refused(403, `You turn someone's sound off on the hub ${limitText(silences!)} at most: for longer, ask an admin.`);
        }
        const b = soundBans.ban(subject, scope, { place: here, owner: who.did }, by, forMs, form.get('reason') ?? '');
        withActor(`web:${who.did}`, () =>
            adminLog().log('sound-ban', subject, `${scope}${b.place ? ` ${b.place}` : ''}${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}`)
        );
        return { status: 200, body: { said: `Their sound is off ${banView(who.did, b).where}${b.until ? ` until ${b.until.slice(0, 16).replace('T', ' ')} UTC` : ''}.`, ban: banView(who.did, b) } };
    }

    function voiceMayStay(did: string, placeId: string): boolean {
        return (
            !!world &&
            !!presence?.mayJoin(did) &&
            !blockedFrom(did, 'space') &&
            !blockedFrom(did, 'room') &&
            world.where.get(did)?.place === placeId &&
            !world.mayEnter(did, placeId) &&
            //  voices off there (§2f): nobody in its voice room
            !placeSound?.of(placeId)?.off
        );
    }

    //  A pass to hear and be heard in the place someone stands in: signed in,
    //  in the world, not kept out of rooms, and still let be in that place
    function voicePass(res: ServerResponse, who: WebSession | null): void {
        const voice = deps.voice;
        if (!voice || !world || !presence) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const blocked = blockedFrom(who.did, 'space') ?? blockedFrom(who.did, 'room');
        if (blocked) {
            return json(res, 403, { error: blocked });
        }
        const here = world.where.get(who.did)?.place;
        if (!here) {
            return json(res, 409, { error: 'Step into the world first: voice is heard in the place you stand in.' });
        }
        const kept = world.mayEnter(who.did, here);
        if (kept) {
            return json(res, 403, { error: kept });
        }
        const sound = placeSound?.of(here) ?? null;
        if (sound?.off) {
            return json(res, 403, { error: soundSaid(sound) });
        }
        //  their sound off there (§2f): a pass to listen only, and why
        const ban = soundBanOf(who.did, here);
        if (!voiceMayStay(who.did, here)) {
            return json(res, 403, { error: "You can't join the space's voice right now." });
        }
        if (!voiceLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        const name = profiles?.get(who.did)?.handle ?? who.handle ?? who.did;
        //  those whose sound alone they muted: not fetched (§2f)
        const hushed = [...(moderation?.hushed(who.did) ?? [])].filter(p => p.startsWith('person:did:')).map(p => p.slice(7));
        //  and how loud they set each (by DID)
        const volumes: Record<string, number> = {};
        for (const [p, v] of moderation?.volumes(who.did) ?? []) {
            if (p.startsWith('person:did:')) {
                volumes[p.slice(7)] = v;
            }
        }
        //  the place's own volume, 0 to 1 (§2f)
        const placeVolume = (sound?.volume ?? 100) / 100;
        return json(res, 200, {
            ...voice.pass({ did: who.did, name: `@${name.replace(/^@/, '')}` }, here, !ban),
            place: here,
            words: wordsFor(who.did),
            hushed,
            volumes,
            placeVolume,
            ...(ban ? { silenced: soundBanText(ban, world.place(here)?.title ?? here) } : {}),
        });
    }

    //  Where someone stands, and those near them, for the listening page
    //  (listen_page.ts): their place, their spot, and everyone else
    //  standing in it whom they haven't muted, by DID, name and spot. What
    //  they hear of others too, so it can say when that's text alone
    //  |after|: the last typed line the page has (its seq), for the lines
    //  since, to speak (build_voice.md §2e); none on the first ask
    function voiceNear(res: ServerResponse, who: WebSession | null, after: number | null = null): void {
        if (!deps.voice || !world) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const hear = wordsFor(who.did).hear;
        const mine = world.where.get(who.did);
        const place = mine ? world.place(mine.place) : null;
        if (!mine || !place) {
            return json(res, 200, { did: who.did, place: null, title: null, me: null, people: [], hear });
        }
        const at = (s: Standing) => {
            const p = world!.whereNow(s);
            return { x: p.x, z: p.z };
        };
        const muted = moderation?.muted(who.did) ?? new Set<string>();
        const hushed = moderation?.hushed(who.did) ?? new Set<string>();
        const people: { did: string; label: string; x: number; z: number; hushed?: true }[] = [];
        for (const [did, s] of world.where) {
            if (did !== who.did && s.place === place.id && isDid(did) && !muted.has(`person:${did}`) && people.length < MaxNear) {
                people.push({ did, label: chatLabel(did) ?? did, ...at(s), ...(hushed.has(`person:${did}`) ? { hushed: true as const } : {}) });
            }
        }
        const lines =
            null === after || !moderation || !profiles
                ? []
                : saidLines
                      .filter(l => l.seq > after && l.place === place.id && now() - l.at <= SaidFreshMs && hearsSaid(profiles, moderation, who.did, l.did))
                      .slice(-MaxSaidSent)
                      .map(l => ({ did: l.did, text: l.text, voice: { a: l.voice.a, b: l.voice.b, share: Math.round(l.voice.k * 100) } }));
        return json(res, 200, {
            did: who.did,
            place: place.id,
            title: place.title,
            me: at(mine),
            people,
            hear,
            sound: soundView(placeSound?.of(place.id) ?? null),
            seq: saidSeq,
            ...(lines.length ? { lines } : {}),
        });
    }

    //  How someone's browser writes down what they say (build_voice.md
    //  §2b): the model it uses, if they want their words written and the
    //  hub has it, and what they hear of others
    function wordsFor(did: string): { model: string | null; write: boolean; hear: string } {
        const s = profiles?.voice(did) ?? voiceSettingsOf(null);
        const models = deps.voiceWords?.models() ?? [];
        //  the one they chose, else the first the hub has
        const model = models.includes(s.model) ? s.model : (models[0] ?? null);
        return { model: s.write ? model : null, write: s.write, hear: s.hear ?? 'both' };
    }

    //  A line someone said aloud, written down in their browser: said in
    //  their place's chat as theirs, says aloud, "…", as typed chat is,
    //  kept and reported as chat is. Or, where their words aren't written
    //  down, "is speaking (not written down)", so text readers know
    function voiceSaid(res: ServerResponse, who: WebSession | null, form: URLSearchParams): void {
        if (!deps.voice || !world || !chat) {
            return json(res, 404, { error: 'This hub has no voice.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const here = world.where.get(who.did)?.place;
        const room = world.roomOf(who.did);
        const off = here ? placeSound?.of(here) : null;
        if (off?.off) {
            return json(res, 409, { error: soundSaid(off) });
        }
        const banned = here ? soundBanOf(who.did, here) : null;
        if (banned) {
            return json(res, 409, { error: soundBanText(banned, world.place(here!)?.title ?? here!) });
        }
        if (!here || !room || !voiceMayStay(who.did, here)) {
            return json(res, 403, { error: "You're not heard here." });
        }
        let action: string;
        if ('yes' === form.get('unwritten')) {
            if (!unwrittenLimit.allow(who.did)) {
                return json(res, 200, { said: false });
            }
            action = 'is speaking (not written down)';
        } else {
            const text = (form.get('text') ?? '')
                .replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            if (!text || text.length > MaxSpokenLine || Buffer.byteLength(text) > MaxSpokenBytes) {
                return json(res, 400, { error: 'That line was empty or too long.' });
            }
            if (!saidLimit.allow(who.did)) {
                return json(res, 429, { error: 'Too many lines; wait a moment.' });
            }
            action = `says aloud, "${text}"`;
        }
        if (!chat.act(who.did, room, action)) {
            return json(res, 409, { error: 'Your words are written in the chat: open it to have them written down.' });
        }
        return json(res, 200, { said: true });
    }

    //  Someone's choices about voice, set by the chat's /voice or /me
    function setVoice(did: string, form: URLSearchParams): VoiceSettings | null {
        const given: Partial<VoiceSettings> = {};
        const hear = form.get('hear');
        if (null !== hear) {
            if (!(HearChoices as readonly string[]).includes(hear) && 'default' !== hear) {
                return null;
            }
            given.hear = 'default' === hear ? null : (hear as VoiceSettings['hear']);
        }
        const write = form.get('write');
        if (null !== write) {
            if ('on' !== write && 'off' !== write) {
                return null;
            }
            given.write = 'on' === write;
        }
        const model = form.get('model');
        if (null !== model) {
            if (!(WordModelNames as string[]).includes(model)) {
                return null;
            }
            given.model = model as VoiceSettings['model'];
        }
        //  typed lines spoken (§2e): hearing others', and one's own voice
        const speak = form.get('speak');
        if (null !== speak) {
            if ('on' !== speak && 'off' !== speak) {
                return null;
            }
            given.speak = 'on' === speak;
        }
        const as = form.get('as');
        if (null !== as) {
            if ('default' === as) {
                given.as = null;
            } else {
                const share = Number(form.get('share') ?? '50') / 100;
                const v = speechVoiceOf({ a: as, b: form.get('blend') || null, k: share });
                if (!v) {
                    return null;
                }
                //  a voice file: only one offered to them now, kept for
                //  those who hear them
                const offers = voiceOffers(did);
                for (const name of [v.a, v.b]) {
                    if (name && isFileVoice(name)) {
                        const offer = offers.find(o => o.sha256 === shaOfVoice(name));
                        if (!offer) {
                            return null;
                        }
                        voiceFiles.chosen(offer, did);
                    }
                }
                given.as = v;
            }
        }
        if (!Object.keys(given).length || !profiles) {
            return null;
        }
        return profiles.setVoice(did, given);
    }

    async function chatToken(res: ServerResponse, who: WebSession | null): Promise<void> {
        if (!chat) {
            return json(res, 404, { error: 'This hub has no chat.' });
        }
        if (!who) {
            return json(res, 401, { error: 'Sign in first.' });
        }
        const blocked = blockedFrom(who.did, 'room');
        if (blocked) {
            return json(res, 403, { error: blocked });
        }
        if (!chatLimit.allow(who.did)) {
            return json(res, 429, { error: 'Too many attempts; try again in a minute.' });
        }
        try {
            //  with what they hear of others' voices (build_voice.md §2b)
            return json(res, 200, {
                ...(await chat.issue(who)),
                ...(deps.voice ? { hear: profiles?.voice(who.did).hear ?? null } : {}),
                ...(deps.voice && profiles && deps.voiceWords?.speech().ready ? { speak: profiles.voice(who.did).speak } : {}),
            });
        } catch (e) {
            if (e instanceof HubError && 'chat-not-allowed' === e.code) {
                return json(res, 403, { error: e.message });
            }
            log(`chat: no login for ${who.did}: ${(e as Error).message}`);
            return json(res, 503, { error: 'Chat is not available right now.' });
        }
    }

    function credentials(who: WebSession, bbs: Bbs, token: string, fresh: boolean): string {
        //  a MUD's agent has its one MUD route (build_headed_leaves.md)
        const entrance = 'mud' === bbs.kind ? registry.entrance(bbs.name) : null;
        const text = entrance
            ? mudAgentConfig(config, { name: bbs.name, token, portal: entrance.portal, localPort: bbs.webPort })
            : agentConfig(config, { name: bbs.name, token, webPort: bbs.webPort, wsPort: bbs.wsPort });
        return page(
            fresh ? 'Registered' : 'New token',
            `<p><strong>${esc(bbs.name)}.${esc(config.domain)}</strong> is ${fresh ? 'registered' : 'given a new token; the old one has stopped working'}.</p>
<p class="warn">This is the only time the hub shows this token. Save the agent config below now:
it is your system's password on this hub. If you lose it, come back for a new token.</p>
<h2>Agent config</h2>
<p>Save this as <code>${esc(bbs.name)}-agent.toml</code> on your system's machine, and run the tunnel agent
(<a href="https://github.com/fatedier/frp/releases">frpc</a>) with it:
<code>frpc -c ${esc(bbs.name)}-agent.toml</code></p>
<textarea rows="${text.split('\n').length}" readonly>${esc(text)}</textarea>
<p>${saveLink(`${bbs.name}-agent.toml`, text)}</p>
<p><a href="/bbs">Back to your systems</a></p>`,
            who
        );
    }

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

    //  A BBS's own address (name.domain): its page, and the web terminal
    function bbsSite(req: IncomingMessage, res: ServerResponse, label: string, path: string): void {
        if (HandOffPath === path && ('GET' === req.method || 'POST' === req.method)) {
            const bbs = registry.get(label);
            if (!bbs || 'active' !== bbs.state) {
                return send(res, 404, notFound(req));
            }
            return void signOnHandOff(req, res, bbs).catch(e => {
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
permission, or a security problem.${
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

    //  A BBS account given as a handle or DID, as a DID; empty for none
    async function accountDid(value: string): Promise<string | null> {
        const v = value.replace(/^@/, '').trim();
        if (!v) {
            return null;
        }
        if (isDid(v)) {
            return v;
        }
        if (!HandleRe.test(v) || v.length > 253) {
            throw new HubError('bad-account', `"${value}" isn't a handle or DID.`);
        }
        if (!deps.at) {
            throw new HubError('bad-account', 'Give the account as a DID (did:plc:...).');
        }
        try {
            return await deps.at.resolveHandle(v);
        } catch (e) {
            throw new HubError('bad-account', `Couldn't confirm the account ${v}: ${(e as Error).message}`);
        }
    }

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
