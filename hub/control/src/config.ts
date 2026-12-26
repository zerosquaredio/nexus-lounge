//  The hub's configuration: a JSON file, merged over these defaults

import { readFileSync } from 'node:fs';
import { bandwidthBytes, DefaultReservedNames } from './rules.ts';
import { buildSets, checkWorld } from './world.ts';
import { checkHubWide, type HubWideEntry } from './hub_powers.ts';
import { HubError } from './errors.ts';
import { BuiltIn } from './groups.ts';
import { DefaultBudgets, DefaultRules, isLevel, Levels, type HubLevelRules, type LevelBudgets, type LevelRules } from './levels.ts';
import { DefaultOrbitGroups, MinEveryHours, OrbitGroups } from './orbits.ts';
import { MinEveryHours as EpicMinHours } from './epic.ts';

//  The kinds of file a board serves for the hub to keep, each with its own
//  largest size (build_board_manifest.md §2)
export const FileKinds = ['model', 'sound', 'picture', 'ansi', 'program', 'source', 'type', 'gallery', 'voice'] as const;
export type FileKind = (typeof FileKinds)[number];

//  One of the hub's own mobs, as hub.json gives it
export interface HubMob {
    name: string;
    title: string;
    program: { sha256: string; did: string };
    input?: Record<string, unknown>;
    interval?: number;
    mob: Record<string, unknown>;
    //  its model, from the hub's library (hubctl library): by name, and
    //  variant (its default without one); drawn as made
    model?: { library: string; variant?: number };
}

export interface HubConfig {
    //  BBSes get <name>.<domain>; the hub's own pages are at <domain>
    domain: string;
    //  the registry (SQLite)
    database: string;
    //  where people write about abuse (shown on the report page); "" for
    //  the form only
    contact: { abuse: string };
    //  the hub's terms: who runs it, the age people confirm at sign-in (0
    //  for none), and its terms of service and privacy notice, as HTML
    //  files the hub serves at /terms and /privacy ("" for the standard ones,
    //  stock_policy.ts, which name |law|, a state or country, if it's given)
    policy: { operator: string; minimumAge: number; termsFile: string; privacyFile: string; law: string };
    //  art the hub offers (assets spec, a first slice): a directory made by
    //  the baker ("npm run bake"), served at /assets and shown at /art and in
    //  the chat; "" for none. splashes: each BBS's splash screen, by its
    //  name, as a piece of that art (its name or short id), shown on the
    //  directory and the BBS's page until BBSes publish their own (F21).
    //  boardArt: the BBSes whose own splash screens the hub takes
    //  and emblems (board_art.ts), by name, until its terms cover assets.
    //  emblems: like splashes, each BBS's emblem for the map, from the hub's
    //  art. font: the PSF font art is drawn with; "" for the web terminal's
    //  own. boardPieces: how many pieces of the art each BBS publishes the
    //  hub takes (assets spec §6.3). models: the 3D models BBSes publish
    //  (board_models.ts, build_3d_slice.md), from BBSes in boardArt only and
    //  only when enabled: the largest file taken, how many from each BBS,
    //  and how many bytes of them all together. members: portraits BBSes
    //  offer for their members (member_assets.ts), from the same BBSes,
    //  only when enabled: how many files, and bytes, each BBS may have kept
    assets: {
        library: string;
        splashes: Record<string, string>;
        emblems: Record<string, string>;
        boardArt: string[];
        font: string;
        boardPieces: number;
        models: { enabled: boolean; maxBytes: number; perBoard: number; totalBytes: number };
        members: { enabled: boolean; maxFiles: number; maxBytes: number };
        //  the files boards serve for the hub to keep (board_files.ts,
        //  build_board_manifest.md decisions 5 and 6): the bytes one board's
        //  files may take in all (a file two boards name counts against
        //  each), how many files one board's manifest may list, the largest
        //  file of each kind, and the days a board gone is kept for
        boardFiles: { totalBytes: number; maxFiles: number; keepDays: number; maxBytes: Record<FileKind, number> };
        //  looks at every level (build_asset_levels.md, H35): each level's
        //  budget (decision 8), measured against and reported (step 2); and
        //  the hub filling (decision 10, hub_cuts.ts): whether it makes its
        //  own `3d-low` copies of models made for `3d`, and the longest one
        //  may take
        //  and each hub's rules for boards' looks (decision 7, step 4)
        levels: { budgets: LevelBudgets; fill: { enabled: boolean; seconds: number }; rules: HubLevelRules };
    };
    //  the control plane's own HTTP listener: frp's hooks, Caddy's
    //  certificate check, and handle verification (through the edge).
    //  Never public.
    control: { host: string; port: number };
    tunnel: {
        //  where agents connect: the address given to sysops
        publicAddr: string;
        //  frps: the address and port agents connect to
        bindAddr: string;
        bindPort: number;
        //  frps: where the edge reaches it (never public)
        vhostHttpPort: number;
        //  frps's admin API, on 127.0.0.1 only: the control plane asks it
        //  which tunnels are really up. Its password comes from the
        //  HUB_FRPS_ADMIN_PASSWORD environment variable, for both programs
        adminPort: number;
        //  agents send a heartbeat this often, which the control plane
        //  refuses for a suspended BBS or an old token; frps closes a tunnel
        //  with none accepted for three times this, open sessions and all
        heartbeatSeconds: number;
        //  each BBS proxy's bandwidth (its web, and its WebSocket), in and
        //  out together, enforced by frps: "1MB" or "500KB" a second; "" for
        //  none
        bandwidthLimit: string;
        //  frps's certificate and key, for the name in publicAddr, from a
        //  public authority (the edge's own, copied over as it renews). With
        //  them, agents check the hub is who it says before sending their
        //  token; without them (development), frps makes its own and agents
        //  can't check it
        tlsCertFile: string;
        tlsKeyFile: string;
    };
    //  the hub's own AT account, which publishes observed status
    hubAccount: {
        //  connecting it ("hub-account connect") listens here, on
        //  127.0.0.1, for the browser to come back after approving
        callbackPort: number;
    };
    //  who runs the hub: its root admin (a handle or DID), and the hub
    //  group whose members the root makes admins too (hubctl group add
    //  admins @handle). Admins are the hub's moderators: they may always
    //  join the common space, and see boards' rooms not yet open. Without a
    //  root, those notices.dmTo names are the admins, as before. page: the
    //  admin page (/admin, build_admin_page.md), for admins signed in within
    //  the last freshHours
    //  moderators: the hub group the root names moderators in (hubctl
    //  group add mods @handle, or the admin page's People): below admins,
    //  for sound, sending out and keeping out for a time. (The built-in
    //  group:moderators is the admins, as before.)
    admins: { root: string | null; group: string; moderators: string; page: boolean; freshHours: number };
    //  a direct message to the admin when something waits for their say
    //  (build_admin_notices.md), from the hub's account over Bluesky chat
    notices: {
        //  the admins' handles or DIDs (one may be given as a string); none:
        //  the hub asks for no chat permission
        dmTo: string[];
        //  "granular": only the two chat methods used; "transition": all
        //  of the account's chats, should Bluesky refuse the narrow one
        chatScope: 'granular' | 'transition';
    };
    //  what the hub sees of each BBS's tunnel, published from its account
    //  (publishing spec §3.3)
    observedStatus: {
        enabled: boolean;
        //  a change is published once it has held this long, so a tunnel
        //  that drops and comes straight back writes nothing
        settleSeconds: number;
        //  how often the tunnels are checked and changes published
        intervalSeconds: number;
    };
    //  the hub's own web pages (sign-in, registering a BBS), behind the edge
    site: {
        host: string;
        port: number;
        //  the address people use. http://127.0.0.1:<port> (development, on
        //  this machine or through an SSH tunnel) signs in with AT's
        //  loopback client; an https:// address, with a public client
        //  identified by metadata the site serves
        publicUrl: string;
        //  the public client's signing key: made on first start and kept
        //  private (readable by the hub's user only). Unused on 127.0.0.1
        signingKey: string;
        //  where "Sign in with Bluesky" starts, for someone who gives no
        //  handle: an AT sign-in server's https:// address; "" for no button
        signInServer: string;
    };
    //  signed in at the hub, signed in at its boards (build_hub_sign_on.md):
    //  the hub's own switch for ticket sign-on, and the boards whose sysops
    //  may use it ("all", or their names). A board takes it only when it
    //  turns it on too (atProto.hub.signOn)
    signOn: { enabled: boolean; boards: 'all' | string[] };
    //  the protocols boards, nodes and programs speak to the hub
    //  (build_versioned_interfaces.md decision 6): retiring an old version
    //  is the admin's call; these say how much notice it takes. Days: the
    //  least notice before a version still in use may be retired, when its
    //  sysops are reminded, when calls with it carry a warning; and how many
    //  majors behind the current one the dashboard warns of
    protocols: { noticeDays: number; reminderDays: number; warningDays: number; behindMajors: number };
    //  MUD clients over TLS (build_mud_clients.md): a gate on the hub, at
    //  bindAddr:port, where a MUD client connects with a key made at the
    //  hub. It ends TLS with the tunnel's certificate (tunnel.tlsCertFile),
    //  so players use that name, and reaches a board's MUD through frps's
    //  tcpmux port (connectPort, on 127.0.0.1 only). boards: those the hub
    //  lets take MUD clients ("all", or names); others may ask (access.ts).
    //  maxConnections: all at once, through the gate; perKey: at once, on
    //  one person's key
    mudClients: {
        enabled: boolean;
        bindAddr: string;
        port: number;
        connectPort: number;
        boards: 'all' | string[];
        maxConnections: number;
        perKey: number;
    };
    //  resource nodes (build_resource_nodes.md): headless leaves that serve
    //  their owner's files to the hub. enabled: whether people may
    //  register one (off by default); approval: each waits for an admin;
    //  maxPerPerson: nodes one person may have, apart from their boards;
    //  cacheBytes: the hub's cache of nodes' files, all nodes together;
    //  maxListed: files one node may list. A sysop's minimum account age
    //  (registration.minAccountAgeDays) applies to nodes too.
    nodes: {
        enabled: boolean;
        approval: boolean;
        maxPerPerson: number;
        cacheBytes: number;
        maxListed: number;
        //  files people put on their own nodes from the hub's page
        //  (node_upload.ts): the largest, in MB (0: none are taken), and the
        //  most one person may send in a day
        uploadMB: number;
        uploadDayMB: number;
        //  whether nodes may connect by themselves, over the site's own
        //  https, with no tunnel agent (node_lines.ts): on trial
        direct: boolean;
        //  the hub's own node, by its name (resource_node.md §1.2): a node
        //  on the hub's server, registered to an admin, that offers what
        //  the hub's places need from outside (the Workshop radio's
        //  stations); its wires the hub's colours. Empty for none
        hubNode: string;
        //  who may share audio from their node, a station of its own tracks
        //  the hub then serves to listeners (resource_node.md §1.2): no
        //  one, the hub's own node and those trusted (by name), or any node
        audio: 'off' | 'trusted' | 'open';
        audioTrusted: string[];
        //  who may share files from their node with others (resource_node.md
        //  §4: a rule letting anyone, or named people, read a folder), the hub
        //  then serving them: no one, the hub's own node and those trusted,
        //  or any node
        share: 'off' | 'trusted' | 'open';
        shareTrusted: string[];
    };
    //  the web terminal the hub serves for every BBS: a copy of enig-term's
    //  release (its dist/ directory); empty for none. digest pins the
    //  release: print it with "node src/cli.ts web-terminal-digest"
    webTerminal: { root: string; digest: string };
    //  the directory of BBSes, from listings published on the AT network
    directory: {
        enabled: boolean;
        //  "network": every BBS with a listing (this hub's own first);
        //  "hub": only this hub's own BBSes, fetching nothing else
        scope: 'network' | 'hub';
        //  record type names: the final ones (record_names.md); nexus.cyberspace.dev
        //  for the draft names and shapes, in development
        nsidPrefix: string;
        //  asked which accounts hold listings, for the first sweep
        relay: string;
        //  followed for changes
        jetstream: string;
        //  accounts fetched at once during a sweep
        concurrency: number;
        //  listings shown (hub spec §5.4); mature and adult need age checks
        ratings: string[];
    };
    //  the common space (hub plan H13 to H18): off by default. On, people
    //  who sign in get a profile and can choose to be shown in it
    space: {
        enabled: boolean;
        //  who may join (vision §8.7): "members" of a BBS on this hub, as
        //  the BBS reports them (the default), or "anyone" with an AT account
        join: 'members' | 'anyone';
        //  a waiting period: a member of their BBS for at least this long
        memberDays: number;
        //  BBSes whose listing admits anyone ("open") don't make their
        //  members members here
        excludeOpenBbses: boolean;
        //  BBSes whose members without an AT account are shown, as
        //  alice@coolbbs (vision §6.4); none by default
        vouchedFrom: string[];
        //  BBSes whose mobs count as the hub's own, for places that take
        //  their own mobs (build_mobs.md §5); none by default
        ownMobsFrom: string[];
        //  the stream sites a viewer's browser may play from (resource_node.md
        //  §6.2, compute.md §10.6): host names, https only, each an outside
        //  service the admin chose; none by default, so no station plays.
        //  A node's stations are offered only from these
        streamHosts: string[];
        //  building (build_building.md decisions 1 and 9): whom a place's
        //  owners may name as its builders (sets of people; a place's
        //  owners themselves always may), and the limits on building,
        //  which an owner may narrow but never widen
        building: {
            builders: string[];
            limits: { thingsPerPlace: number; placesPerBuilder: number; thingsPerBuilder: number; editsPerMinute: number; drafts: number; draftsOnHub: number };
            //  builders' own looks (build_looks_content.md decision 5): none,
            //  each waiting for a curator before others may choose it, or
            //  everyone's at once (reportable, blockable by hash)
            uploads: 'off' | 'approve' | 'open';
            //  how much each builder may upload, and all builders together,
            //  in bytes (the same file twice counted once)
            uploadQuota: number;
            uploadTotal: number;
            //  who reviews uploads for the library besides the admins
            //  (decision 11): sets of people, as builders are
            curators: string[];
        };
        //  boards that may add rooms (build_board_places.md), by name: each
        //  room open at once ("free") or waiting for an admin ("approve");
        //  kept open while the board is offline or not; at most |max|
        //  rooms, else limits.rooms. None by default
        boardPlaces: Record<string, { rooms: 'free' | 'approve'; whileOffline: boolean; max?: number }>;
        //  what a board's room may be: how many a board, the length of a
        //  title and a description, and how many exits a room
        boardPlaceLimits: { rooms: number; title: number; description: number; exits: number };
        //  the hub's own mobs (build_mobs.md stage 2): kept by the hub, run
        //  under its own say, each naming a program the admin approved (by
        //  its module's hash and the account that publishes it), as a
        //  board's object record does
        mobs: HubMob[];
        //  who may act on the whole hub, and how far (hub_powers.ts, H48
        //  step 3): sets of people each with kick, the longest ban and the
        //  longest silence. Null: the moderators' group (admins.moderators),
        //  kicking, banning for a week at most, silencing for good
        moderation: { hubWide: HubWideEntry[] | null };
        //  how fast people walk in the places, and the fastest a mob may
        //  go, in metres a second (build_places.md §6): 30 by default, a
        //  cheetah's sprint, a hummingbird's dive
        walkSpeed: number;
        maxSpeed: number;
        //  someone is by something within |nearBy| metres of it, and stays
        //  by it until it is more than |nearUntil| away (§6.1, 3)
        nearBy: number;
        nearUntil: number;
        //  a BBS that has sent no report for this long counts as having
        //  nobody on (it reports every minute)
        reportTimeoutSeconds: number;
        //  people's pictures on the map, from their Bluesky profiles
        //  (pictures.ts); off for a network without Bluesky's app records
        pictures: boolean;
        //  chat (H15), on a freeq server only the hub can reach: see chat.ts.
        //  Needs HUB_CHAT_SECRET, shared with freeq
        chat: {
            enabled: boolean;
            //  freeq's ports, on 127.0.0.1
            ircPort: number;
            webPort: number;
            room: string;
            //  freeq's keys; messages are never written anywhere
            dataDir: string;
            //  connections one person may have at once
            maxConnections: number;
            //  how often access is checked for everyone connected
            checkSeconds: number;
            //  how much of what was said a report carries (H18); kept only
            //  in memory, by the hub's own connection to the room
            reportMinutes: number;
        };
        //  places joined by exits, each with its own chat room (H23,
        //  world.ts); the first is the entryway. None: one, today's room
        places?: unknown[];
        //  global chat channels, heard from any place
        channels?: unknown[];
        //  the live model (H16), a stream of who is where, at /space/live
        live: {
            enabled: boolean;
            //  streams one person may have open at once
            maxConnections: number;
        };
        //  satellites in their real orbits (H50 step 2, orbits.ts): their
        //  elements fetched from CelesTrak, an outside service, so off
        //  unless the admin turns it on; the groups followed, and how many
        //  hours apart each is fetched again (2 at least, CelesTrak's ask)
        orbits: {
            enabled: boolean;
            groups: string[];
            everyHours: number;
        };
        //  the Earth's sunlit side as NASA's EPIC camera saw it (H50,
        //  epic.ts), laid on globes connected to the hub: an outside
        //  service, so off unless the admin turns it on; how many hours
        //  apart its list is read
        epic: {
            enabled: boolean;
            everyHours: number;
        };
        //  voice in places (build_voice.md §2a): the hub's LiveKit server,
        //  where browsers reach it (wss://), one room a place; needs
        //  HUB_VOICE_KEY and HUB_VOICE_SECRET, the server's own
        voice: {
            enabled: boolean;
            url: string;
            //  where the server listens on 127.0.0.1 (its port: setting),
            //  for Caddy to pass its name's requests to
            port: number;
        };
    };
    edge: {
        //  "internal": Caddy's own test CA (development); "onDemand": public
        //  certificates, one per registered name, on first use
        tls: 'internal' | 'onDemand';
        bindAddr: string;
        httpPort: number;
        httpsPort: number;
    };
    registration: {
        //  anyone with an AT account may register a BBS on the hub's site;
        //  false: only the admin, from the command line
        open: boolean;
        //  registering on the site sends an application, which the admin
        //  approves or rejects (hub plan H9)
        approval: boolean;
        //  how old a sysop's AT account must be to register on the site
        //  (from when the PLC directory first recorded it); 0 for any age
        minAccountAgeDays: number;
        reservedNames: string[];
        maxBbsPerSysop: number;
    };
    //  live objects' programs, run by the hub (compute spec; build spec of
    //  the live object slice): off by default. owners: whose objects it
    //  runs, "registered" for every BBS registered here, or a list of BBS
    //  names. programs: the programs it runs, by the SHA-256 of their
    //  modules, as vetted by the admin. fetch: the sites programs may reach
    //  from the hub (each program names its own too, and must be on both).
    //  boardTypes: the BBSes whose objects may use value types of their own
    //  (build_board_types.md), each "approve" (the type's hash must be in
    //  types, as programs are vetted) or "free"; a BBS not named may not.
    //  The rest are limits, each a default the admin may change.
    compute: {
        enabled: boolean;
        owners: 'registered' | string[];
        programs: string[];
        boardTypes: Record<string, 'approve' | 'free'>;
        types: string[];
        fetch: string[];
        minInterval: number; //  seconds between an object's updates, at least
        //  seconds before a program that asks to be run again is, at least
        minWake: number;
        maxObjects: number; //   objects in all
        //  objects one BBS may have, and actions on its objects a minute, in
        //  all; actions one person may use a minute (build_object_actions.md §5)
        //  runs a minute that the programs of one board's objects asked for;
        //  board types one board's objects use
        perOwner: { objects: number; actions: number; wakes: number; types: number };
        perPerson: { actions: number };
        perStep: { fuel: number; memoryPages: number; ms: number; fetchBytes: number; fetches: number };
        //  the compilers the hub may build programs' sources with, when the
        //  admin checks one (hubctl program check; source_check.ts)
        compilers: string[];
    };
}

//  The tunnel server's admin password, for frps and the control plane both:
//  kept out of config files
export const FrpsAdminPasswordEnv = 'HUB_FRPS_ADMIN_PASSWORD';

export const Defaults: HubConfig = {
    domain: 'hub.test',
    database: './data/hub.sqlite',
    control: { host: '127.0.0.1', port: 7200 },
    tunnel: {
        publicAddr: '127.0.0.1',
        bindAddr: '127.0.0.1',
        bindPort: 7000,
        vhostHttpPort: 7080,
        adminPort: 7400,
        heartbeatSeconds: 20,
        bandwidthLimit: '1MB',
        tlsCertFile: '',
        tlsKeyFile: '',
    },
    hubAccount: { callbackPort: 7220 },
    admins: { root: null, group: 'admins', moderators: 'mods', page: false, freshHours: 12 },
    notices: { dmTo: [], chatScope: 'granular' },
    observedStatus: { enabled: true, settleSeconds: 20, intervalSeconds: 15 },
    site: {
        host: '127.0.0.1',
        port: 7210,
        publicUrl: 'http://127.0.0.1:7210',
        signingKey: './data/oauth_signing_key.json',
        signInServer: 'https://bsky.social',
    },
    signOn: { enabled: false, boards: [] },
    protocols: { noticeDays: 30, reminderDays: 30, warningDays: 30, behindMajors: 2 },
    mudClients: {
        enabled: false,
        bindAddr: '127.0.0.1',
        port: 4443,
        connectPort: 7480,
        boards: [],
        maxConnections: 200,
        perKey: 3,
    },
    nodes: { enabled: false, approval: true, maxPerPerson: 1, cacheBytes: 2 * 1024 ** 3, maxListed: 10_000, uploadMB: 64, uploadDayMB: 4096, direct: false, hubNode: '', audio: 'trusted', audioTrusted: [], share: 'trusted', shareTrusted: [] },
    webTerminal: { root: '', digest: '' },
    directory: {
        enabled: true,
        scope: 'network',
        nsidPrefix: 'nexus.cyberspace',
        relay: 'https://relay1.us-west.bsky.network',
        jetstream: 'wss://jetstream.us-west.bsky.network/xrpc/network.bsky.jetstream.subscribeEvents',
        concurrency: 4,
        ratings: ['general'],
    },
    space: {
        enabled: false,
        join: 'members',
        memberDays: 0,
        excludeOpenBbses: false,
        vouchedFrom: [],
        ownMobsFrom: [],
        streamHosts: [],
        building: {
            builders: ['group:signed-in'],
            limits: { thingsPerPlace: 200, placesPerBuilder: 10, thingsPerBuilder: 500, editsPerMinute: 60, drafts: 20, draftsOnHub: 500 },
            uploads: 'approve',
            uploadQuota: 20 * 1024 * 1024,
            uploadTotal: 500 * 1024 * 1024,
            curators: [],
        },
        boardPlaces: {},
        boardPlaceLimits: { rooms: 12, title: 80, description: 1000, exits: 10 },
        mobs: [],
        moderation: { hubWide: null },
        walkSpeed: 4,
        maxSpeed: 30,
        nearBy: 2,
        nearUntil: 3,
        reportTimeoutSeconds: 180,
        pictures: true,
        chat: {
            enabled: false,
            ircPort: 16667,
            webPort: 18080,
            room: '#space',
            dataDir: './data/chat',
            maxConnections: 5,
            checkSeconds: 30,
            reportMinutes: 5,
        },
        live: { enabled: false, maxConnections: 5 },
        orbits: { enabled: false, groups: [...DefaultOrbitGroups], everyHours: 6 },
        epic: { enabled: false, everyHours: 3 },
        voice: { enabled: false, url: '', port: 7880 },
    },
    edge: { tls: 'internal', bindAddr: '127.0.0.1', httpPort: 7081, httpsPort: 7443 },
    contact: { abuse: '' },
    policy: { operator: '', minimumAge: 16, termsFile: '', privacyFile: '', law: '' },
    assets: {
        library: '',
        splashes: {},
        emblems: {},
        boardArt: [],
        font: '',
        boardPieces: 50,
        //  provisional numbers (trials.md §2)
        //  a model's own limit is also its level's (levels.ts): `3d`'s
        models: { enabled: false, maxBytes: 32 * 1024 * 1024, perBoard: 5, totalBytes: 200 * 1024 * 1024 },
        members: { enabled: false, maxFiles: 500, maxBytes: 20 * 1024 * 1024 },
        //  set to rise with higher-resolution models (the owner, 2026-12-07)
        boardFiles: {
            totalBytes: 100 * 1024 * 1024,
            maxFiles: 500,
            keepDays: 30,
            maxBytes: {
                //  the most fetched for any model; each 3D level's own
                //  limit is its budget's fileBytes (levels.ts)
                model: 32 * 1024 * 1024,
                sound: 4 * 1024 * 1024,
                picture: 2 * 1024 * 1024,
                ansi: 64 * 1024,
                program: 1024 * 1024,
                source: 256 * 1024,
                type: 16 * 1024,
                //  a gallery file (H47, build_galleries.md): HJSON text
                gallery: 256 * 1024,
                //  a Kokoro voice (voice_files.ts): always 522,240 bytes
                voice: 1024 * 1024,
            },
        },
        levels: { budgets: DefaultBudgets, fill: { enabled: true, seconds: 120 }, rules: DefaultRules },
    },
    registration: {
        open: true,
        approval: true,
        minAccountAgeDays: 30,
        reservedNames: DefaultReservedNames,
        maxBbsPerSysop: 3,
    },
    //  provisional numbers (trials.md §2a)
    compute: {
        enabled: false,
        owners: [],
        programs: [],
        boardTypes: {},
        types: [],
        fetch: [],
        minInterval: 600,
        minWake: 5,
        maxObjects: 50,
        perOwner: { objects: 3, actions: 120, wakes: 60, types: 20 },
        perPerson: { actions: 20 },
        perStep: { fuel: 50_000_000, memoryPages: 16, ms: 2000, fetchBytes: 16 * 1024, fetches: 2 },
        compilers: ['assemblyscript@0.28.20'],
    },
};

const DomainRe = /^(?=.{1,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

//  assets.levels over its defaults, each level's budget figure by figure
function levelsOf(given: { budgets?: object; fill?: object; rules?: object } | undefined): HubConfig['assets']['levels'] {
    const over = (given?.budgets ?? {}) as Partial<Record<keyof LevelBudgets, object>>;
    const budgets = Object.fromEntries(
        (Object.keys(DefaultBudgets) as (keyof LevelBudgets)[]).map(k => [k, { ...DefaultBudgets[k], ...(over[k] ?? {}) }])
    ) as unknown as LevelBudgets;
    return { budgets, fill: { ...Defaults.assets.levels.fill, ...(given?.fill ?? {}) }, rules: { ...DefaultRules, ...(given?.rules ?? {}) } as HubLevelRules };
}

//  assets.boardFiles over its defaults, its sizes kind by kind
function boardFilesOf(given: object | undefined): HubConfig['assets']['boardFiles'] {
    const base = Defaults.assets.boardFiles;
    const over = (given ?? {}) as Partial<HubConfig['assets']['boardFiles']>;
    return { ...base, ...over, maxBytes: { ...base.maxBytes, ...(over.maxBytes ?? {}) } };
}

export function makeConfig(overrides: Partial<Record<keyof HubConfig, unknown>> = {}): HubConfig {
    const config: HubConfig = {
        domain: (overrides.domain as string) ?? Defaults.domain,
        database: (overrides.database as string) ?? Defaults.database,
        control: { ...Defaults.control, ...(overrides.control as object) },
        tunnel: { ...Defaults.tunnel, ...(overrides.tunnel as object) },
        hubAccount: { ...Defaults.hubAccount, ...(overrides.hubAccount as object) },
        admins: { ...Defaults.admins, ...(overrides.admins as object) },
        notices: { ...Defaults.notices, ...(overrides.notices as object) },
        observedStatus: { ...Defaults.observedStatus, ...(overrides.observedStatus as object) },
        site: { ...Defaults.site, ...(overrides.site as object) },
        signOn: { ...Defaults.signOn, ...(overrides.signOn as object) },
        protocols: { ...Defaults.protocols, ...(overrides.protocols as object) },
        mudClients: { ...Defaults.mudClients, ...(overrides.mudClients as object) },
        nodes: { ...Defaults.nodes, ...(overrides.nodes as object) },
        webTerminal: { ...Defaults.webTerminal, ...(overrides.webTerminal as object) },
        directory: { ...Defaults.directory, ...(overrides.directory as object) },
        space: {
            ...Defaults.space,
            ...(overrides.space as object),
            chat: {
                ...Defaults.space.chat,
                ...((overrides.space as { chat?: object } | undefined)?.chat ?? {}),
            },
            live: {
                ...Defaults.space.live,
                ...((overrides.space as { live?: object } | undefined)?.live ?? {}),
            },
            voice: {
                ...Defaults.space.voice,
                ...((overrides.space as { voice?: object } | undefined)?.voice ?? {}),
            },
            orbits: {
                ...Defaults.space.orbits,
                ...((overrides.space as { orbits?: object } | undefined)?.orbits ?? {}),
            },
            epic: {
                ...Defaults.space.epic,
                ...((overrides.space as { epic?: object } | undefined)?.epic ?? {}),
            },
            boardPlaceLimits: {
                ...Defaults.space.boardPlaceLimits,
                ...((overrides.space as { boardPlaceLimits?: object } | undefined)?.boardPlaceLimits ?? {}),
            },
            building: {
                ...Defaults.space.building,
                ...((overrides.space as { building?: object } | undefined)?.building ?? {}),
                limits: {
                    ...Defaults.space.building.limits,
                    ...((overrides.space as { building?: { limits?: object } } | undefined)?.building?.limits ?? {}),
                },
            },
        },
        edge: { ...Defaults.edge, ...(overrides.edge as object) },
        contact: { ...Defaults.contact, ...(overrides.contact as object) },
        policy: { ...Defaults.policy, ...(overrides.policy as object) },
        assets: {
            ...Defaults.assets,
            ...(overrides.assets as object),
            models: {
                ...Defaults.assets.models,
                ...((overrides.assets as { models?: object } | undefined)?.models ?? {}),
            },
            members: {
                ...Defaults.assets.members,
                ...((overrides.assets as { members?: object } | undefined)?.members ?? {}),
            },
            boardFiles: boardFilesOf((overrides.assets as { boardFiles?: object } | undefined)?.boardFiles),
            levels: levelsOf((overrides.assets as { levels?: { budgets?: object; fill?: object; rules?: object } } | undefined)?.levels),
        },
        registration: { ...Defaults.registration, ...(overrides.registration as object) },
        compute: {
            ...Defaults.compute,
            ...(overrides.compute as object),
            perOwner: {
                ...Defaults.compute.perOwner,
                ...((overrides.compute as { perOwner?: object } | undefined)?.perOwner ?? {}),
            },
            perPerson: {
                ...Defaults.compute.perPerson,
                ...((overrides.compute as { perPerson?: object } | undefined)?.perPerson ?? {}),
            },
            perStep: {
                ...Defaults.compute.perStep,
                ...((overrides.compute as { perStep?: object } | undefined)?.perStep ?? {}),
            },
        },
    };
    if (!DomainRe.test(config.domain)) {
        throw new HubError('config', `"${config.domain}" is not a domain name`);
    }
    if (!['internal', 'onDemand'].includes(config.edge.tls)) {
        throw new HubError('config', 'edge.tls is "internal" or "onDemand"');
    }
    if ('boolean' !== typeof config.space.enabled || 'boolean' !== typeof config.space.excludeOpenBbses) {
        throw new HubError('config', 'space.enabled and space.excludeOpenBbses are true or false');
    }
    if ('boolean' !== typeof config.space.pictures) {
        throw new HubError('config', 'space.pictures is true or false');
    }
    if (!['members', 'anyone'].includes(config.space.join)) {
        throw new HubError('config', 'space.join is "members" or "anyone"');
    }
    if (!(config.space.memberDays >= 0) || !(config.space.reportTimeoutSeconds >= 30)) {
        throw new HubError('config', 'space.memberDays is 0 or more, and reportTimeoutSeconds 30 or more');
    }
    if (
        !Array.isArray(config.space.vouchedFrom) ||
        !config.space.vouchedFrom.every(n => 'string' === typeof n)
    ) {
        throw new HubError('config', 'space.vouchedFrom is a list of BBS names');
    }
    if (
        !Array.isArray(config.space.ownMobsFrom) ||
        !config.space.ownMobsFrom.every(n => 'string' === typeof n)
    ) {
        throw new HubError('config', 'space.ownMobsFrom is a list of BBS names');
    }
    if (!Array.isArray(config.space.streamHosts) || !config.space.streamHosts.every(h => 'string' === typeof h && /^[a-z0-9]([a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(h))) {
        throw new HubError('config', 'space.streamHosts is a list of host names (radio.example.org), lower case');
    }
    if (!['off', 'trusted', 'open'].includes(config.nodes.audio) || !Array.isArray(config.nodes.audioTrusted) || !config.nodes.audioTrusted.every(n => 'string' === typeof n)) {
        throw new HubError('config', 'nodes.audio is "off", "trusted" or "open", and nodes.audioTrusted a list of nodes\' names');
    }
    if (!['off', 'trusted', 'open'].includes(config.nodes.share) || !Array.isArray(config.nodes.shareTrusted) || !config.nodes.shareTrusted.every(n => 'string' === typeof n)) {
        throw new HubError('config', 'nodes.share is "off", "trusted" or "open", and nodes.shareTrusted a list of nodes\' names');
    }
    if ('string' !== typeof config.nodes.hubNode) {
        throw new HubError('config', 'nodes.hubNode is a node\'s name, or empty');
    }
    const building = config.space.building;
    if (!building || 'object' !== typeof building) {
        throw new HubError('config', 'space.building is { "builders": [ sets of people ], "limits": { ... } }');
    }
    building.builders = buildSets(building.builders, 'space.building.builders');
    const moderation = (config.space as { moderation?: unknown }).moderation;
    if (undefined !== moderation && (!moderation || 'object' !== typeof moderation || Array.isArray(moderation))) {
        throw new HubError('config', 'space.moderation is { "hubWide": [ ... ] }');
    }
    config.space.moderation = { hubWide: checkHubWide((moderation as { hubWide?: unknown } | undefined)?.hubWide, config.admins.moderators) };
    for (const [name, [min, max]] of Object.entries({
        thingsPerPlace: [0, 10_000],
        placesPerBuilder: [0, 1000],
        thingsPerBuilder: [0, 100_000],
        editsPerMinute: [1, 1000],
        drafts: [0, 1000],
        //  all the drafts the hub holds, everyone's (decision 2, §8.7)
        draftsOnHub: [0, 100_000],
    }) as [keyof typeof building.limits, [number, number]][]) {
        const v = building.limits?.[name];
        if (!Number.isInteger(v) || v < min || v > max) {
            throw new HubError('config', `space.building.limits.${name} is a whole number, ${min} to ${max}`);
        }
    }
    if (!['off', 'approve', 'open'].includes(building.uploads)) {
        throw new HubError('config', 'space.building.uploads is "off", "approve" (each waits for a curator) or "open"');
    }
    for (const k of ['uploadQuota', 'uploadTotal'] as const) {
        if (!Number.isInteger(building[k]) || building[k] < 0 || building[k] > 1024 ** 4) {
            throw new HubError('config', `space.building.${k} is a whole number of bytes, 0 to a terabyte`);
        }
    }
    building.curators = buildSets(building.curators, 'space.building.curators');
    const boardPlaces = config.space.boardPlaces;
    if (!boardPlaces || 'object' !== typeof boardPlaces || Array.isArray(boardPlaces)) {
        throw new HubError('config', 'space.boardPlaces is { "BOARD": { "rooms": "free" | "approve", "whileOffline": true | false } }');
    }
    for (const [name, b] of Object.entries(boardPlaces)) {
        if (
            !b ||
            'object' !== typeof b ||
            !['free', 'approve'].includes(b.rooms) ||
            'boolean' !== typeof b.whileOffline ||
            (undefined !== b.max && (!Number.isInteger(b.max) || b.max < 0 || b.max > 200))
        ) {
            throw new HubError(
                'config',
                `space.boardPlaces.${name} is { "rooms": "free" | "approve", "whileOffline": true | false, "max": 0 to 200 (optional) }`
            );
        }
    }
    const mobs = config.space.mobs;
    const hubMobBad =
        'space.mobs is a list of { "name", "title", "program": { "sha256", "did" }, "input": {}, "interval": seconds, "mob": { "home", "short", ... }, "model": { "library", "variant" } (optional) }';
    if (!Array.isArray(mobs) || mobs.length > 20) {
        throw new HubError('config', `${hubMobBad}, up to 20`);
    }
    for (const m of mobs) {
        if (
            !m ||
            'object' !== typeof m ||
            'string' !== typeof m.name ||
            !/^[a-z0-9][a-z0-9-]{0,62}$/.test(m.name) ||
            'string' !== typeof m.title ||
            !m.program ||
            !/^[0-9a-f]{64}$/.test(String(m.program.sha256)) ||
            !/^did:[a-z]+:[a-zA-Z0-9._:%-]{1,200}$/.test(String(m.program.did)) ||
            !m.mob ||
            'object' !== typeof m.mob ||
            (undefined !== m.model &&
                (!m.model ||
                    'object' !== typeof m.model ||
                    'string' !== typeof m.model.library ||
                    !m.model.library ||
                    (undefined !== m.model.variant && !(Number.isInteger(m.model.variant) && m.model.variant >= 1))))
        ) {
            throw new HubError('config', hubMobBad);
        }
    }
    if (new Set(mobs.map(m => m.name)).size !== mobs.length) {
        throw new HubError('config', 'space.mobs: each has a name of its own');
    }
    const limits = config.space.boardPlaceLimits;
    const within = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
    if (
        !limits ||
        !within(limits.rooms, 0, 200) ||
        !within(limits.title, 10, 200) ||
        !within(limits.description, 0, 4000) ||
        !within(limits.exits, 1, 24)
    ) {
        throw new HubError(
            'config',
            'space.boardPlaceLimits is { "rooms": 0 to 200, "title": 10 to 200, "description": 0 to 4000, "exits": 1 to 24 }'
        );
    }
    for (const k of ['walkSpeed', 'maxSpeed'] as const) {
        const v = config.space[k];
        if ('number' !== typeof v || !(v >= 0.1 && v <= 100)) {
            throw new HubError('config', `space.${k} is metres a second, 0.1 to 100`);
        }
    }
    for (const k of ['nearBy', 'nearUntil'] as const) {
        const v = config.space[k];
        if ('number' !== typeof v || !(v >= 0.5 && v <= 50)) {
            throw new HubError('config', `space.${k} is metres, 0.5 to 50`);
        }
    }
    if (config.space.nearUntil < config.space.nearBy) {
        throw new HubError('config', 'space.nearUntil is at least space.nearBy');
    }
    const chat = config.space.chat;
    if ('boolean' !== typeof chat.enabled) {
        throw new HubError('config', 'space.chat.enabled is true or false');
    }
    if (chat.enabled && !config.space.enabled) {
        throw new HubError('config', 'space.chat needs space.enabled');
    }
    if (!/^#[a-z0-9_-]{1,32}$/.test(chat.room)) {
        throw new HubError('config', 'space.chat.room is # and up to 32 lower-case letters, digits, - or _');
    }
    if (chat.ircPort === chat.webPort) {
        throw new HubError('config', 'space.chat.ircPort and webPort are different ports');
    }
    if ('string' !== typeof chat.dataDir || !/^[\w./-]+$/.test(chat.dataDir)) {
        throw new HubError('config', 'space.chat.dataDir is a plain path');
    }
    if (!Number.isInteger(chat.maxConnections) || chat.maxConnections < 1 || !(chat.checkSeconds >= 1)) {
        throw new HubError('config', 'space.chat.maxConnections and checkSeconds are 1 or more');
    }
    if (!Number.isInteger(chat.reportMinutes) || chat.reportMinutes < 1 || chat.reportMinutes > 60) {
        throw new HubError('config', 'space.chat.reportMinutes is 1 to 60');
    }
    checkWorld(config);
    const orbits = config.space.orbits;
    if ('boolean' !== typeof orbits.enabled) {
        throw new HubError('config', 'space.orbits.enabled is true or false');
    }
    if (!Array.isArray(orbits.groups) || !orbits.groups.length || orbits.groups.some(g => !(g in OrbitGroups))) {
        throw new HubError('config', `space.orbits.groups is a list of ${Object.keys(OrbitGroups).join(', ')}`);
    }
    if ('number' !== typeof orbits.everyHours || !(orbits.everyHours >= MinEveryHours && orbits.everyHours <= 72)) {
        throw new HubError('config', `space.orbits.everyHours is ${MinEveryHours} to 72`);
    }
    const epic = config.space.epic;
    if ('boolean' !== typeof epic.enabled) {
        throw new HubError('config', 'space.epic.enabled is true or false');
    }
    if ('number' !== typeof epic.everyHours || !(epic.everyHours >= EpicMinHours && epic.everyHours <= 24)) {
        throw new HubError('config', `space.epic.everyHours is ${EpicMinHours} to 24`);
    }
    const live = config.space.live;
    if ('boolean' !== typeof live.enabled) {
        throw new HubError('config', 'space.live.enabled is true or false');
    }
    if (live.enabled && !config.space.enabled) {
        throw new HubError('config', 'space.live needs space.enabled');
    }
    const voice = config.space.voice;
    if ('boolean' !== typeof voice.enabled || 'string' !== typeof voice.url || !Number.isInteger(voice.port) || voice.port < 1 || voice.port > 65535) {
        throw new HubError('config', 'space.voice is { enabled: true or false, url: "wss://…", port: 7880 }');
    }
    if (voice.enabled && (!live.enabled || !/^wss?:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(voice.url))) {
        throw new HubError('config', 'space.voice needs space.live, and its url the voice server\'s address (wss://voice.<domain>)');
    }
    if (!Number.isInteger(live.maxConnections) || live.maxConnections < 1) {
        throw new HubError('config', 'space.live.maxConnections is 1 or more');
    }
    if (config.directory.enabled && !/^wss?:\/\/[^/]+\/xrpc\/network\.bsky\.jetstream\.subscribeEvents$/.test(config.directory.jetstream)) {
        //  Jetstream v1's /subscribe speaks another wire
        throw new HubError(
            'config',
            'directory.jetstream is a Jetstream v2 address, wss://<host>/xrpc/network.bsky.jetstream.subscribeEvents'
        );
    }
    if (!['network', 'hub'].includes(config.directory.scope)) {
        throw new HubError('config', 'directory.scope is "network" or "hub"');
    }
    for (const [what, port] of [
        ['tunnel.adminPort', config.tunnel.adminPort],
        ['hubAccount.callbackPort', config.hubAccount.callbackPort],
        ['space.chat.ircPort', chat.ircPort],
        ['space.chat.webPort', chat.webPort],
    ] as const) {
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            throw new HubError('config', `${what} is a port, 1 to 65535`);
        }
    }
    const abuse = config.contact.abuse;
    if ('string' !== typeof abuse || ('' !== abuse && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(abuse))) {
        throw new HubError('config', 'contact.abuse is an email address, or "" for none');
    }
    const age = config.policy.minimumAge;
    if (!Number.isInteger(age) || (0 !== age && (age < 13 || age > 21))) {
        throw new HubError('config', 'policy.minimumAge is 13 to 21, or 0 for none');
    }
    const law = config.policy.law;
    if ('string' !== typeof law || law.length > 100 || /[\p{Cc}\p{Cf}]/u.test(law)) {
        throw new HubError('config', 'policy.law is a state or country, at most 100 characters, or "" to name none');
    }
    //  a hub that lists older ratings asks for an age to match
    for (const [rating, least] of [
        ['mature', 16],
        ['adult', 18],
    ] as const) {
        if (config.directory.ratings.includes(rating) && age < least) {
            throw new HubError(
                'config',
                `directory.ratings allows "${rating}", so policy.minimumAge must be ${least} or more`
            );
        }
    }
    const minAge = config.registration.minAccountAgeDays;
    if (!Number.isInteger(minAge) || minAge < 0 || minAge > 3650) {
        throw new HubError('config', 'registration.minAccountAgeDays is a whole number of days, 0 to 3650');
    }
    const heartbeat = config.tunnel.heartbeatSeconds;
    if (!Number.isInteger(heartbeat) || heartbeat < 1 || heartbeat > 600) {
        throw new HubError('config', 'tunnel.heartbeatSeconds is a whole number of seconds, 1 to 600');
    }
    if ('' !== config.tunnel.bandwidthLimit && null === bandwidthBytes(config.tunnel.bandwidthLimit)) {
        throw new HubError(
            'config',
            'tunnel.bandwidthLimit is like "1MB" or "500KB" (a second), or "" for none'
        );
    }
    for (const which of ['splashes', 'emblems'] as const) {
        const map = config.assets[which];
        if (
            null === map ||
            'object' !== typeof map ||
            Array.isArray(map) ||
            Object.values(map).some(v => 'string' !== typeof v)
        ) {
            throw new HubError('config', `assets.${which} maps BBS names to pieces of art: { "coolbbs": "WELCOME" }`);
        }
    }
    const from = config.assets.boardArt;
    if (!Array.isArray(from) || from.some(name => 'string' !== typeof name)) {
        throw new HubError('config', 'assets.boardArt is a list of BBS names: [ "coolbbs" ]');
    }
    const pieces = config.assets.boardPieces;
    if (!Number.isInteger(pieces) || pieces < 0 || pieces > 1000) {
        throw new HubError('config', 'assets.boardPieces is a whole number from 0 to 1000');
    }
    const models = config.assets.models;
    if ('boolean' !== typeof models.enabled) {
        throw new HubError('config', 'assets.models.enabled is true or false');
    }
    if (!Number.isInteger(models.maxBytes) || models.maxBytes < 1024 || models.maxBytes > 64 * 1024 * 1024) {
        throw new HubError('config', 'assets.models.maxBytes is a whole number of bytes, 1 KB to 64 MB');
    }
    if (!Number.isInteger(models.perBoard) || models.perBoard < 0 || models.perBoard > 100) {
        throw new HubError('config', 'assets.models.perBoard is a whole number from 0 to 100');
    }
    if (!Number.isInteger(models.totalBytes) || models.totalBytes < models.maxBytes || models.totalBytes > 10 * 1024 ** 3) {
        throw new HubError(
            'config',
            'assets.models.totalBytes is a whole number of bytes, at least maxBytes and at most 10 GB'
        );
    }
    const members = config.assets.members;
    if ('boolean' !== typeof members.enabled) {
        throw new HubError('config', 'assets.members.enabled is true or false');
    }
    if (!Number.isInteger(members.maxFiles) || members.maxFiles < 0 || members.maxFiles > 100_000) {
        throw new HubError('config', 'assets.members.maxFiles is a whole number from 0 to 100000');
    }
    if (!Number.isInteger(members.maxBytes) || members.maxBytes < 0 || members.maxBytes > 10 * 1024 ** 3) {
        throw new HubError('config', 'assets.members.maxBytes is a whole number of bytes, at most 10 GB');
    }
    for (const [level, figures] of Object.entries(config.assets.levels.budgets)) {
        for (const [k, v] of Object.entries(figures as Record<string, unknown>)) {
            if ('fileBytes' === k) {
                if (!Number.isInteger(v) || (v as number) < 1024 || (v as number) > 1024 ** 3) {
                    throw new HubError('config', `assets.levels.budgets.${level}.fileBytes is a whole number of bytes, 1 KB to 1 GB`);
                }
            } else if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 10_000_000) {
                throw new HubError('config', `assets.levels.budgets.${level}.${k} is a whole number, 1 to 10000000`);
            }
        }
    }
    const rules = config.assets.levels.rules;
    const ruleSets: [string, Partial<LevelRules>][] = [['assets.levels.rules', rules], ...(undefined !== rules.shared ? [['assets.levels.rules.shared', rules.shared] as [string, Partial<LevelRules>]] : [])];
    for (const [where, r] of ruleSets) {
        if ('object' !== typeof r || null === r) {
            throw new HubError('config', `${where} is an object`);
        }
        if (undefined !== r.required && (!Array.isArray(r.required) || r.required.some(l => !isLevel(l)))) {
            throw new HubError('config', `${where}.required is a list of levels: ${Levels.join(', ')}`);
        }
        if (undefined !== r.missing && 'fill' !== r.missing && 'refuse' !== r.missing) {
            throw new HubError('config', `${where}.missing is "fill" or "refuse"`);
        }
        if (undefined !== r.overBudget && 'report' !== r.overBudget && 'refuse' !== r.overBudget) {
            throw new HubError('config', `${where}.overBudget is "report" or "refuse"`);
        }
    }
    const fill = config.assets.levels.fill;
    if ('boolean' !== typeof fill.enabled) {
        throw new HubError('config', 'assets.levels.fill.enabled is true or false');
    }
    if (!Number.isInteger(fill.seconds) || fill.seconds < 5 || fill.seconds > 3600) {
        throw new HubError('config', 'assets.levels.fill.seconds is a whole number, 5 to 3600');
    }
    const files = config.assets.boardFiles;
    if (!Number.isInteger(files.totalBytes) || files.totalBytes < 0 || files.totalBytes > 100 * 1024 ** 3) {
        throw new HubError('config', 'assets.boardFiles.totalBytes is a whole number of bytes, at most 100 GB');
    }
    if (!Number.isInteger(files.maxFiles) || files.maxFiles < 0 || files.maxFiles > 10_000) {
        throw new HubError('config', 'assets.boardFiles.maxFiles is a whole number from 0 to 10000');
    }
    if (!Number.isInteger(files.keepDays) || files.keepDays < 0 || files.keepDays > 3650) {
        throw new HubError('config', 'assets.boardFiles.keepDays is a whole number of days from 0 to 3650');
    }
    for (const [kind, max] of Object.entries(files.maxBytes ?? {})) {
        if (!(FileKinds as readonly string[]).includes(kind)) {
            throw new HubError('config', `assets.boardFiles.maxBytes: "${kind}" isn't a kind of file (${FileKinds.join(', ')})`);
        }
        if (!Number.isInteger(max) || max < 0 || max > 4 * 1024 ** 3) {
            throw new HubError('config', `assets.boardFiles.maxBytes.${kind} is a whole number of bytes, at most 4 GB`);
        }
    }
    if (('' === config.tunnel.tlsCertFile) !== ('' === config.tunnel.tlsKeyFile)) {
        throw new HubError('config', 'tunnel.tlsCertFile and tunnel.tlsKeyFile go together: both or neither');
    }
    //  one admin may be given as a string
    const given = config.notices.dmTo as unknown;
    if ('string' === typeof given) {
        config.notices.dmTo = '' === given ? [] : [given];
    }
    const { dmTo, chatScope } = config.notices;
    const isAccount = (v: unknown) =>
        'string' === typeof v &&
        (/^did:(plc|web):[a-zA-Z0-9._:%-]{1,200}$/.test(v) || /^@?[a-zA-Z0-9.-]{3,253}$/.test(v));
    if (
        'string' !== typeof config.site.signInServer ||
        ('' !== config.site.signInServer && !/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(config.site.signInServer))
    ) {
        throw new HubError('config', 'site.signInServer is an https:// address, or "" for none: "https://bsky.social"');
    }
    {
        const { enabled, boards } = config.signOn;
        const names = Array.isArray(boards) && boards.every(n => 'string' === typeof n && /^[a-z0-9-]{1,63}$/.test(n));
        if ('boolean' !== typeof enabled || !('all' === boards || names)) {
            throw new HubError('config', 'signOn.enabled is true or false, and signOn.boards "all" or a list of BBS names: [ "coolbbs" ]');
        }
    }
    {
        const p = config.protocols;
        const days = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 3650;
        if (!days(p.noticeDays) || !days(p.reminderDays) || !days(p.warningDays) || !Number.isInteger(p.behindMajors) || p.behindMajors < 1 || p.behindMajors > 10) {
            throw new HubError('config', 'protocols: noticeDays, reminderDays and warningDays are whole days (0 to 3650), behindMajors 1 to 10');
        }
    }
    {
        const m = config.mudClients;
        const names = Array.isArray(m.boards) && m.boards.every(n => 'string' === typeof n && /^[a-z0-9-]{1,63}$/.test(n));
        if ('boolean' !== typeof m.enabled || !('all' === m.boards || names)) {
            throw new HubError('config', 'mudClients.enabled is true or false, and mudClients.boards "all" or a list of BBS names: [ "coolbbs" ]');
        }
        for (const [what, port] of [
            ['port', m.port],
            ['connectPort', m.connectPort],
        ] as const) {
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                throw new HubError('config', `mudClients.${what} is a port, 1 to 65535`);
            }
        }
        if ('string' !== typeof m.bindAddr || !m.bindAddr) {
            throw new HubError('config', 'mudClients.bindAddr is the address the gate listens on: "::" for all');
        }
        if (!Number.isInteger(m.maxConnections) || m.maxConnections < 1 || m.maxConnections > 10_000) {
            throw new HubError('config', 'mudClients.maxConnections is a whole number from 1 to 10000');
        }
        if (!Number.isInteger(m.perKey) || m.perKey < 1 || m.perKey > 20) {
            throw new HubError('config', 'mudClients.perKey is a whole number from 1 to 20');
        }
    }
    {
        const n = config.nodes;
        if ('boolean' !== typeof n.enabled || 'boolean' !== typeof n.approval || 'boolean' !== typeof n.direct) {
            throw new HubError('config', 'nodes.enabled, nodes.approval and nodes.direct are true or false');
        }
        if (!Number.isInteger(n.maxPerPerson) || n.maxPerPerson < 0 || n.maxPerPerson > 10) {
            throw new HubError('config', 'nodes.maxPerPerson is a whole number from 0 to 10');
        }
        if (!Number.isInteger(n.cacheBytes) || n.cacheBytes < 0) {
            throw new HubError('config', 'nodes.cacheBytes is a whole number of bytes: 2147483648 for 2 GB');
        }
        if (!Number.isInteger(n.maxListed) || n.maxListed < 1 || n.maxListed > 100_000) {
            throw new HubError('config', 'nodes.maxListed is a whole number from 1 to 100000');
        }
        if (!Number.isInteger(n.uploadMB) || n.uploadMB < 0 || n.uploadMB > 512 || !Number.isInteger(n.uploadDayMB) || n.uploadDayMB < 0) {
            throw new HubError('config', 'nodes.uploadMB is a whole number from 0 to 512, and nodes.uploadDayMB a whole number of MB');
        }
    }
    if (null !== config.admins.root && !isAccount(config.admins.root)) {
        throw new HubError('config', 'admins.root is the root admin\'s handle or DID: "admin.example.com"');
    }
    if ('string' !== typeof config.admins.group || !/^[a-z][a-z0-9-]{0,23}$/.test(config.admins.group)) {
        throw new HubError('config', 'admins.group is the name of the hub group of admins: "admins"');
    }
    if ('string' !== typeof config.admins.moderators || !/^[a-z][a-z0-9-]{0,23}$/.test(config.admins.moderators) || config.admins.moderators === config.admins.group || (BuiltIn as readonly string[]).includes(config.admins.moderators)) {
        throw new HubError('config', 'admins.moderators is the name of the hub group of moderators, not the admins\' group nor a built-in one: "mods"');
    }
    if (
        'boolean' !== typeof config.admins.page ||
        !Number.isFinite(config.admins.freshHours) ||
        config.admins.freshHours < 0.25 ||
        config.admins.freshHours > 168
    ) {
        throw new HubError('config', 'admins.page is true or false, and admins.freshHours from 0.25 to 168: 12');
    }
    if (!Array.isArray(dmTo) || dmTo.length > 10 || !dmTo.every(isAccount) || new Set(dmTo).size !== dmTo.length) {
        throw new HubError('config', 'notices.dmTo is a list of up to 10 admins\' handles or DIDs: [ "admin.example.com" ]');
    }
    if ('granular' !== chatScope && 'transition' !== chatScope) {
        throw new HubError('config', 'notices.chatScope is "granular" or "transition"');
    }
    const { settleSeconds, intervalSeconds } = config.observedStatus;
    if (!(settleSeconds >= 0) || !(intervalSeconds >= 1)) {
        throw new HubError(
            'config',
            'observedStatus.settleSeconds is 0 or more, and intervalSeconds 1 or more'
        );
    }
    let site: URL;
    try {
        site = new URL(config.site.publicUrl);
    } catch {
        throw new HubError('config', `site.publicUrl "${config.site.publicUrl}" is not a URL`);
    }
    if (!('https:' === site.protocol || ('http:' === site.protocol && '127.0.0.1' === site.hostname))) {
        throw new HubError('config', 'site.publicUrl is https://, or http://127.0.0.1 for development');
    }
    config.site.publicUrl = site.origin;
    checkCompute(config.compute);
    if ('string' !== typeof config.site.signingKey || !config.site.signingKey) {
        throw new HubError('config', 'site.signingKey is the path of a file');
    }
    return config;
}

function checkCompute(c: HubConfig['compute']): void {
    const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
    const bad = (what: string) => {
        throw new HubError('config', `compute.${what}`);
    };
    if ('boolean' !== typeof c.enabled) bad('enabled is true or false');
    if ('registered' !== c.owners && (!Array.isArray(c.owners) || c.owners.some(o => 'string' !== typeof o))) {
        bad('owners is "registered", or a list of BBS names: [ "coolbbs" ]');
    }
    if (!Array.isArray(c.programs) || c.programs.some(p => 'string' !== typeof p || !/^[0-9a-f]{64}$/.test(p))) {
        bad("programs is a list of the SHA-256 hashes of programs' modules");
    }
    if (
        !c.boardTypes ||
        'object' !== typeof c.boardTypes ||
        Array.isArray(c.boardTypes) ||
        Object.values(c.boardTypes).some(m => 'approve' !== m && 'free' !== m)
    ) {
        bad('boardTypes names BBSes, each "approve" or "free": { "coolbbs": "approve" }');
    }
    if (!Array.isArray(c.types) || c.types.some(p => 'string' !== typeof p || !/^[0-9a-f]{64}$/.test(p))) {
        bad("types is a list of the SHA-256 hashes of board types' files");
    }
    if (!Array.isArray(c.fetch) || c.fetch.some(h => 'string' !== typeof h || !DomainRe.test(h))) {
        bad('fetch is a list of host names: [ "api.open-meteo.com" ]');
    }
    if (!whole(c.minInterval, 60, 86400)) bad('minInterval is a whole number of seconds, 60 to 86400');
    if (!whole(c.maxObjects, 0, 10000)) bad('maxObjects is a whole number from 0 to 10000');
    if (!whole(c.perOwner.objects, 0, 1000)) bad('perOwner.objects is a whole number from 0 to 1000');
    if (!whole(c.perOwner.actions, 0, 100_000)) bad('perOwner.actions is a whole number a minute, 0 to 100000');
    if (!whole(c.perOwner.wakes, 0, 100_000)) bad('perOwner.wakes is a whole number a minute, 0 to 100000');
    if (!whole(c.perOwner.types, 0, 1000)) bad('perOwner.types is a whole number from 0 to 1000');
    if (!whole(c.minWake, 1, 3600)) bad('minWake is a whole number of seconds, 1 to 3600');
    if (!whole(c.perPerson.actions, 0, 10_000)) bad('perPerson.actions is a whole number a minute, 0 to 10000');
    const s = c.perStep;
    if (!whole(s.fuel, 1000, 10_000_000_000)) bad('perStep.fuel is a whole number from 1000 to 10 billion');
    if (!whole(s.memoryPages, 1, 1024)) bad('perStep.memoryPages is a whole number of 64 KB pages, 1 to 1024');
    if (!whole(s.ms, 50, 60_000)) bad('perStep.ms is a whole number of milliseconds, 50 to 60000');
    if (!whole(s.fetchBytes, 1024, 4 * 1024 * 1024)) bad('perStep.fetchBytes is a whole number of bytes, 1 KB to 4 MB');
    if (!whole(s.fetches, 0, 8)) bad('perStep.fetches is a whole number from 0 to 8');
    if (!Array.isArray(c.compilers) || c.compilers.some(x => 'string' !== typeof x)) {
        bad('compilers is a list of compilers by name and version: [ "assemblyscript@0.28.20" ]');
    }
}

export function loadConfig(path: string | undefined): HubConfig {
    if (!path) {
        return makeConfig();
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(readFileSync(path, 'utf8'));
    } catch (e) {
        throw new HubError('config', `Can't read ${path}: ${(e as Error).message}`);
    }
    if (!parsed || 'object' !== typeof parsed || Array.isArray(parsed)) {
        throw new HubError('config', `${path} must hold a JSON object`);
    }
    return makeConfig(parsed as Record<string, unknown>);
}
