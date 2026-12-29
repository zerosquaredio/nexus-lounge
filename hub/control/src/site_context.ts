//  What the site's parts (site_*.ts) share: the hub's services, made once by
//  createSite (site.ts), and the functions one part offers the others. A part
//  takes what is there when it is made by name, and reads the rest through
//  this as it needs it, since much of it is made after.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AbuseReports } from './abuse.ts';
import type { Access, BoardAsk } from './access.ts';
import type { AdminAct, AdminView, AdminWhat } from './admin_page.ts';
import type { BoardModelGroup, BoardPieces } from './art_page.ts';
import type { AssetLibrary } from './assets.ts';
import type { BoardArt } from './board_art.ts';
import type { BoardModels } from './board_models.ts';
import type { BoardPlaces } from './board_places.ts';
import type { BuildRights } from './build_rights.ts';
import type { Arcade } from './arcade.ts';
import type { Building } from './building.ts';
import type { Chat } from './chat.ts';
import type { HubConfig } from './config.ts';
import type { Groups } from './groups.ts';
import type { HouseRules } from './house_rules.ts';
import type { HubPowers } from './hub_powers.ts';
import type { Limiter } from './limiter.ts';
import type { Live } from './live.ts';
import type { LiveObjects } from './live_objects.ts';
import type { LookOffers } from './look_page.ts';
import type { Deck } from './looks.ts';
import type { Mobs } from './mobs.ts';
import type { ModelTrips } from './model_trips.ts';
import type { Act } from './moderate_command.ts';
import type { Moderation } from './moderation.ts';
import type { MudKeys } from './mud_keys.ts';
import type { NodeStats } from './node_stats.ts';
import type { TerminalView } from './node_terminals.ts';
import type { PageTheme } from './page_themes.ts';
import type { PlaceSound, Sound } from './place_sound.ts';
import type { Presence } from './presence.ts';
import type { Profile, Profiles } from './profiles.ts';
import type { ProtocolName } from './protocols.ts';
import type { Bbs, Registry } from './registry.ts';
import type { WebSession } from './signin.ts';
import type { SignOn } from './signon.ts';
import type { LivePicture, SignInLike, SiteDeps } from './site.ts';
import type { BuildBans, EntryBans, PlaceBans, SoundBan, SoundBans } from './sound_bans.ts';
import type { Standings } from './standings.ts';
import type { RoomStation } from './stations.ts';
import type { Strings } from './strings.ts';
import type { Themes } from './themes.ts';
import type { VoiceFileOffer, VoiceFiles } from './voice_files.ts';
import type { SpeechVoice, VoiceSettings } from './voice_words.ts';
import type { World } from './world.ts';
import type { WorldStore } from './world_store.ts';
import type { Elsewhere, YourData } from './your_data.ts';

export interface SiteContext {
    readonly deps: SiteDeps;
    readonly config: HubConfig;
    readonly registry: Registry;
    readonly signin: SignInLike;
    readonly art: AssetLibrary | null;
    readonly boardArt: BoardArt | null;
    readonly boardModels: BoardModels | null;
    readonly liveObjects: LiveObjects | null;
    readonly log: (line: string) => void;
    readonly now: () => number;
    readonly strings: Strings;
    readonly secure: boolean;
    readonly signinLimit: Limiter;
    readonly changeLimit: Limiter;
    readonly themeLimit: Limiter;
    readonly profiles: Profiles | null;
    readonly themes: Themes;
    readonly voiceFiles: VoiceFiles;
    readonly voiceOffers: (did: string) => VoiceFileOffer[];
    readonly voiceUsable: (did: string) => (name: string) => boolean;
    readonly placeSound: PlaceSound | null;
    readonly soundBans: SoundBans | null;
    readonly entryBans: EntryBans | null;
    readonly buildBans: BuildBans | null;
    readonly softBans: PlaceBans | null;
    readonly heardHere: PlaceBans | null;
    readonly houseRules: HouseRules | null;
    readonly stoppedAt: Map<string, string>;
    readonly yourData: YourData;
    readonly yourDataLimit: Limiter;
    readonly presence: Presence | null;
    readonly access: Access;
    readonly mudKeys: MudKeys;
    readonly signOn: SignOn;
    readonly reportLimit: Limiter;
    readonly chatLimit: Limiter;
    readonly voiceLimit: Limiter;
    readonly saidLimit: Limiter;
    readonly unwrittenLimit: Limiter;
    readonly chat: Chat | null;
    readonly worldStore: WorldStore | null;
    readonly world: World | null;
    readonly buildRights: BuildRights | null;
    readonly standings: Standings | null;
    readonly leftLately: Map<string, {
        at: number;
        place: string;
    }>;
    readonly groups: Groups;
    readonly mobs: Mobs | null;
    readonly stationsNow: () => Map<string, RoomStation[]>;
    readonly nodeStats: NodeStats;
    readonly terminalView: (did: string, thing: string) => TerminalView | string;
    readonly building: Building | null;
    readonly inSetsNamed: (did: string, sets: readonly string[]) => boolean;
    readonly boardPlaces: BoardPlaces | null;
    readonly isAdmin: (did: string) => boolean;
    readonly hubPowers: (did: string) => HubPowers | null;
    readonly mayModerate: (did: string) => boolean;
    readonly maySilenceHub: (did: string) => boolean;
    readonly mudEntrances: () => void;
    readonly live: Live | null;
    readonly saidLines: {
        seq: number;
        at: number;
        place: string;
        did: string;
        text: string;
        voice: SpeechVoice;
    }[];
    readonly saidSeq: number;
    readonly moderation: Moderation | null;
    readonly complaintLimit: Limiter;
    readonly abuse: AbuseReports;
    readonly takesMud: (name: string) => boolean;
    readonly adminGate: (who: WebSession | null) => 'hidden' | 'stale' | 'ok';
    readonly adminLog: () => Moderation;
    readonly boardHas: (bbs: string, what: BoardAsk) => boolean;
    readonly adminNameOf: (did: string) => string;
    readonly AdminDone: Record<string, string>;
    readonly adminPage: (res: ServerResponse, who: WebSession, status: number, notice?: {
        ok: boolean;
        text: string;
    }, view?: AdminView, before?: number | null) => void;
    readonly adminDo: (who: WebSession, what: AdminWhat, id: string, act: AdminAct, form: URLSearchParams) => [string, string];
    readonly abuseLimit: Limiter;
    readonly abuseDayLimit: Limiter;
    readonly muteLimit: Limiter;
    readonly useLimit: Limiter;
    readonly redeemLimit: Limiter;
    readonly home: string;
    readonly send: (res: ServerResponse, status: number, html: string, headers?: Record<string, string>) => void;
    readonly notFound: (req: IncomingMessage, signedIn?: {
        handle: string | null;
        did: string;
    }) => string;
    readonly pageThemeOf: (req: IncomingMessage | undefined) => PageTheme;
    readonly themesListFor: (req: IncomingMessage, who: WebSession, notice?: {
        ok: boolean;
        text: string;
    }) => string;
    readonly pickable: (did: string | null, current: PageTheme) => PageTheme[];
    readonly viewCookie: (id: string) => string;
    readonly viewBack: (back: string) => string;
    readonly boardPieces: () => BoardPieces[];
    readonly boardModelGroups: () => BoardModelGroup[];
    readonly bbsTitle: (name: string) => string;
    readonly objectPageFor: (res: ServerResponse, status: number, bbs: string, rkey: string, who: {
        handle: string | null;
        did: string;
    } | null, said?: {
        notice?: string;
        confirming?: {
            action: string;
            args: Record<string, string>;
        };
    }) => void;
    readonly redirect: (res: ServerResponse, location: string, headers?: Record<string, string | string[]>) => void;
    readonly sessionCookie: (token: string, maxAge: number) => string;
    readonly keptCookie: (name: string, value: string, maxAge: number) => string;
    readonly agreementText: () => string;
    readonly landing: (error?: string) => string;
    readonly accountTooNew: (did: string, what?: string) => Promise<string | null>;
    readonly roomRequestsPage: (who: WebSession, bbs: string, notice?: {
        ok: boolean;
        text: string;
    }) => string;
    readonly dashboard: (who: WebSession, error?: string, values?: Record<string, string>, accessNotice?: {
        ok: boolean;
        text: string;
    }, mobsNotice?: {
        ok: boolean;
        text: string;
    }) => string;
    readonly registerPage: (who: WebSession, error?: string, values?: Record<string, string>, nodeError?: string) => string;
    readonly pictureOf: (did: string) => LivePicture;
    readonly lookParts: (did: string, from: string | null) => string[];
    readonly lookOffers: (profile: Profile) => {
        offers: LookOffers;
        now: string;
    } | null;
    readonly lookPage: (profile: Profile, o: {
        offers: LookOffers;
        now: string;
    }) => string;
    readonly deckPage: (profile: Profile, decks: Deck[]) => string;
    readonly profilePage: (who: WebSession, profile: Profile, view?: PageTheme) => string;
    readonly blockedFrom: (did: string, scope: 'space' | 'room') => string | null;
    readonly spacePage: (who: WebSession, only?: 'map') => string;
    readonly controlsHeaders: () => Record<string, string>;
    readonly meHeaders: () => Record<string, string>;
    readonly listenHeaders: () => Record<string, string>;
    readonly spaceHeaders: (who: WebSession) => Record<string, string>;
    readonly spoke: (req: IncomingMessage, bbs: Bbs, name: ProtocolName) => void;
    readonly xrpcReplies: WeakSet<ServerResponse<IncomingMessage>>;
    readonly mayPreview: (did: string) => boolean;
    readonly previewPage: (who: {
        did: string;
        handle: string | null;
    }, url: URL) => string;
    readonly libraryPage: (who: {
        did: string;
        handle: string | null;
    }, notice?: string) => string;
    readonly json: (res: ServerResponse, status: number, body: unknown) => void;
    readonly reply: (res: ServerResponse, act: Act) => void;
    readonly signOnStart: (res: ServerResponse, sure: boolean, who: WebSession | null, name: string, portal: string | null, webToken: string | undefined) => void;
    readonly mudShut: (did: string, name: string, portal: string) => string | null;
    readonly mudUrl: (bbs: string, portal: string) => string;
    readonly mudPage: (who: WebSession, name: string, portal: string, made?: string) => string;
    readonly nodeSection: (who: WebSession, error?: string, query?: URLSearchParams) => string;
    readonly nodePage: (who: WebSession | null, query: URLSearchParams) => string;
    readonly nodeAskForm: (error?: string) => string;
    readonly saveLink: (name: string, text: string) => string;
    readonly nodeCredentials: (who: WebSession, name: string, token: string, fresh: boolean) => string;
    readonly mudKeysSection: (who: WebSession) => string;
    readonly signOnHandOff: (req: IncomingMessage, res: ServerResponse, bbs: Bbs) => Promise<void>;
    readonly sendScript: (req: IncomingMessage, res: ServerResponse, script: string | Buffer) => void;
    readonly adminAct: (did: string, person: unknown, act: unknown, forText: unknown, reason?: string) => Act;
    readonly roomReportsPage: (who: WebSession, bbs: string) => string;
    readonly panelFor: (who: WebSession | null) => string;
    readonly roomsOwned: (did: string) => string | null;
    readonly boardSysop: (did: string, bbs: string) => boolean;
    readonly boardSay: (did: string, placeId: string) => 'sysop' | 'rights' | null;
    readonly roomOwnerAct: (did: string, person: unknown, act: unknown, forText: unknown) => Act;
    readonly moderateCommand: (did: string, verb: unknown, text: unknown) => Act;
    readonly volumeFor: (res: ServerResponse, did: string, person: unknown, volume: number) => void;
    readonly muteFor: (res: ServerResponse, did: string, person: unknown, how: 'all' | 'sound' | null) => void;
    readonly reportFrom: (res: ServerResponse, reporter: string, person: unknown, note: unknown) => void;
    readonly chatLabel: (did: string) => string | null;
    readonly chatPeople: (res: ServerResponse, who: WebSession | null, url: URL) => void;
    readonly peopleInRoom: (dids: string[], muter: string | null) => {
        here: {
            did: string;
            label: string;
        }[];
        labels: Record<string, string>;
        muted: string[];
        hear?: string;
    };
    readonly chatPage: (res: ServerResponse, who: WebSession) => void;
    readonly maySetSound: (did: string, placeId: string) => boolean;
    readonly soundView: (s: Sound | null) => {
        volume: number;
        off: boolean;
        by: string;
        until: string | null;
    } | null;
    readonly setPlaceSound: (res: ServerResponse, who: {
        did: string;
    } | null, form: URLSearchParams) => void;
    readonly entryBanOf: (did: string, placeId: string) => SoundBan | null;
    readonly elsewhereOf: (did: string) => Elsewhere;
    readonly mayBeKeptOut: (did: string) => boolean;
    readonly soundBanOf: (did: string, placeId: string) => SoundBan | null;
    readonly softBanOf: (did: string, placeId: string) => SoundBan | null;
    readonly mayLiftBan: (viewer: string, b: SoundBan) => boolean;
    readonly soundBanState: (res: ServerResponse, who: WebSession | null, person: string | null, asked?: string | null) => void;
    readonly placesData: (res: ServerResponse, who: WebSession | null) => void;
    readonly everyoneData: (res: ServerResponse, who: WebSession | null) => void;
    readonly setSoundBan: (who: {
        did: string;
    } | null, form: URLSearchParams) => Act;
    readonly modelTrips: ModelTrips | null;
    readonly arcade: Arcade;
    //  the arcade's calls (site_arcade.ts), and whether someone stands in a
    //  place and may be there (site_voice.ts)
    readonly standsIn: (did: string, placeId: string) => boolean;
    readonly arcadePlay: (res: ServerResponse, who: WebSession | null, thing: string) => void;
    readonly arcadeKeep: (res: ServerResponse, who: WebSession | null, away: boolean) => void;
    readonly arcadeStory: (res: ServerResponse, who: WebSession | null, thing: string, kept: string, text: string | null) => void;
    readonly arcadeStop: (res: ServerResponse, who: WebSession | null, thing: string, mine?: string) => void;
    readonly screensPass: (res: ServerResponse, who: WebSession | null) => void;
    readonly voicePass: (res: ServerResponse, who: WebSession | null) => void;
    readonly voiceNear: (res: ServerResponse, who: WebSession | null, after?: number | null) => void;
    readonly wordsFor: (did: string) => {
        model: string | null;
        write: boolean;
        hear: string;
    };
    readonly voiceSaid: (res: ServerResponse, who: WebSession | null, form: URLSearchParams) => void;
    readonly setVoice: (did: string, form: URLSearchParams) => VoiceSettings | null;
    readonly chatToken: (res: ServerResponse, who: WebSession | null) => Promise<void>;
    readonly credentials: (who: WebSession, bbs: Bbs, token: string, fresh: boolean) => string;
    readonly port: (value: string | null, fallback: number) => number;
    readonly hubUrl: (host: string) => string;
    readonly sendTermFile: (req: IncomingMessage, res: ServerResponse, path: string, csp: string) => void;
    readonly sendTtf: (req: IncomingMessage, res: ServerResponse, body: Buffer) => void;
    readonly sendFont: (req: IncomingMessage, res: ServerResponse) => void;
    readonly footer: () => string;
    readonly reportPage: (who: WebSession | null, form?: {
        bbs?: string;
        kind?: string;
        details?: string;
        contact?: string;
        asset?: string;
    }, error?: string) => string;
    readonly accountDid: (value: string) => Promise<string | null>;
}
