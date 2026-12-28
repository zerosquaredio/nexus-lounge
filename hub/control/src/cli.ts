//  The hub admin's command line (H3's minimal form). Changes take effect at
//  once: the server reads the same registry.
//
//  node src/cli.ts [--config FILE] COMMAND ...

import { storeDoors, WorldStore } from './world_store.ts';
import { BuildRights, setsFromText } from './build_rights.ts';
import { banLogged, unbanLogged } from './bans.ts';
import { CeilingLimits, DefaultLimits, LimitForms, nodeLimits, setNodeLimits, sizeName, type NodeLimitForm } from './node_limits.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { basename, dirname, join } from 'node:path';
import { checkLook, HubLooks, libraryOf, limitFor, lookLimits, SlotNames, type LibraryCredit, type LibraryName } from './looks.ts';
import { galleryFromList, HubGalleries, importFigures, importGallery, importLibrary } from './library_import.ts';
import { galleryPath, readGallery } from './gallery.ts';
import { BoardFiles } from './board_files.ts';
import { chatScopes, HubAccount, HubAccountCallbackPath } from './hub_account.ts';
import { AdminNotices, hubChat } from './admin_notices.ts';
import { isPublicClient } from './oauth_client.ts';
import { ObservedStatus } from './observed.ts';
import { loadConfig, type HubConfig } from './config.ts';
import { HubError } from './errors.ts';
import { ComputeGrants, type TypesMode, type VettedKind } from './compute_grants.ts';
import { agentConfig, caddyfile, chatCommand, frpsConfig, heartbeatTimeout, mudAgentConfig, mudProxyConfig, nodeAgentConfig } from './generate.ts';
import { MudKeys } from './mud_keys.ts';
import { PortalRe } from './signon.ts';
import { isHeaded, KindLabels, Registry, type Bbs, type MudEntrance } from './registry.ts';
import { loadWebTerm } from './webterm.ts';
import { atClient, claimedHandle } from './atproto.ts';
import { Directory } from './directory.ts';
import { fetchPublicJson } from './net.ts';
import { isDid } from './rules.ts';
import { PlaceIdRe, World } from './world.ts';
import { addedGames, Arcade, loadHubGames } from './arcade.ts';
import { HubServer } from './game_server.ts';
import { applyEdits, Building, HubActor } from './building.ts';
import { ViewPackages } from './view_packages.ts';
import { LocalesDir, Strings } from './strings.ts';
import { describeSubject, Moderation, parseDuration, parseSubject, setActor, currentActor, type Block } from './moderation.ts';
import { userInfo } from 'node:os';
import { mobId } from './mobs.ts';
import type { KeptObject } from './board_objects.ts';
import { formatSet, Groups, resolveSets, type GroupPerson, type GroupSet } from './groups.ts';
import { Profiles } from './profiles.ts';
import { BuildBans, PlaceBans, SoundBans } from './sound_bans.ts';
import { SpaceNowFile, type SpaceNow } from './space_now.ts';
import { AbuseKinds, AbuseReports, type AbuseReport } from './abuse.ts';
import { sizeText, Usage as UsageTrends } from './usage.ts';
import { artDirs, artOnHub, AssetBlocks, resolveHash } from './asset_blocks.ts';
import { NodeHolds, sharedOnNodes } from './node_holds.ts';
import { memberAssetsSummary } from './member_assets.ts';
import { SourceChecks, type CheckedFiles, type SourceCheck } from './source_check.ts';
import { fetchProgramSource, findProgram } from './board_objects.ts';
import { Access, askName, askText, fileHas, roomSettingOf } from './access.ts';
import { VoiceFiles } from './voice_files.ts';
import { DefaultSpeechVoices, EngineFiles, SpeechVoiceNames, VoiceWords, WordModelNames, WordModels, voiceTitle, type WordModel } from './voice_words.ts';

export const Usage = `Usage: node src/cli.ts [--config FILE] COMMAND

BBSes
  add NAME --sysop DID [--did BBS_DID] [--out FILE]
                         register a BBS; prints its token once, and writes
                         its agent config to FILE (or prints it)
  add NAME --sysop DID --kind mud [--portal NAME] [--mud-port PORT]
      [--local-ip IP] [--out FILE]
                         register a MUD as a system of its own: its entrance
                         and portal (main by default) on the map, its agent
                         config with the one MUD route, to IP:PORT
                         (127.0.0.1:4000 by default; the port is kept)
  list                   all systems (BBSes and MUDs), with state and
                         whether connected
  show NAME
  suspend NAME [--reason TEXT]
                         on probation: its tunnel is cut within a minute and
                         new ones refused, until resumed; the reason is shown
                         to its sysop
  resume NAME
  rotate-token NAME [--out FILE] [--mud-port PORT] [--local-ip IP]
                         a new token (the old one stops working), and a new
                         agent config
  set-did NAME DID|clear the BBS's own AT account, for its handle
  remove NAME            everything of it is deleted; its name is held for
                         90 days, so nobody else takes it at once
  release NAME           free a removed BBS's name early

Applications (when registration.approval is on, sysops apply on the site)
  applications [--all]   those waiting, oldest first (--all: rejected ones too)
  approve NAME           register it; its sysop gets the agent config on the site
  reject NAME [--reason TEXT]
                         turn it down; the sysop sees the reason for 30 days
  ban DID [--reason TEXT]
                         for good: remove every BBS the DID runs (or is), and
                         refuse it registering another, as sysop or BBS
                         account; the DID stays on the ban list (also on
                         the admin page)
  unban DID              take it off the list (its BBSes stay removed)
  bans                   the DIDs banned

Generated configs
  agent-config NAME --token TOKEN [--web-port N] [--ws-port N]
  frps-config            the tunnel server's config
  caddyfile              the edge's config
  chat-command [--binary PATH]
                         how to start the chat server (freeq); it needs
                         HUB_CHAT_SECRET set, as the control plane does
  web-terminal-digest    the fingerprint of webTerminal.root, to pin it

The directory
  directory list         every listing the hub holds, and whose BBS it is
  directory hide DID [--reason TEXT]
                         keep an account's listing out of the directory
  directory unhide DID
  directory hidden       the accounts hidden
  directory sweep        fetch every listing now (the hub also does this daily)

The hub's own AT account (it publishes observed status)
  hub-account connect HANDLE
                         prints a link to approve in a browser, then waits
                         for the browser to come back (to the hub's site on
                         an https:// address, else to 127.0.0.1)
  hub-account show
  hub-account disconnect
                         gives the session back and forgets the account
  observed               each BBS: what the hub sees, and what it published
  observed drop-drafts [--dry-run]
                         at the switch to the final record names: delete
                         the records published under the draft names, so
                         each is published again under the final ones.
                         Only once directory.nsidPrefix is nexus.cyberspace,
                         before the hub account is connected again

A DM to the admin when something waits (hub.json's notices.dmTo)
  notices                whether DMs are on, to whom, the chat permission
                         asked for and granted, and how many items are untold
  notices test           send the admin a test DM now

Art (takes effect within half a minute)
  assets                 the art on the hub: the hub's library, and what it
                         took from BBSes, by whose it is; people's
                         pictures on the map; and what is blocked
  asset block SHA256 [--reason TEXT]
                         stop showing and serving a file, and the piece it
                         belongs to, anywhere on the hub, and refuse it if
                         offered again; SHA256 may be its first 12 or more
                         digits, as the gallery and reports show them
  asset unblock SHA256
  asset refuse DID [--reason TEXT]
                         take no art from that account at all, and let go
                         of what was taken (its BBS's splash, emblem and
                         art; or, for a person, their picture on the map)
  asset accept DID       take its art again
  files [NAME]           boards' files the hub keeps (from their manifests):
                         how many and how much each, and what it won't
                         keep and why

The hub's looks (build_board_manifest.md decision 12; takes effect within
seconds, for people as they next arrive somewhere)
  looks                  every slot and what fills it here, and the looks
                         offered to people
  look set SLOT FILE [--name TEXT] [--credit TEXT --licence ID [--url URL]
      [--licence-url URL]]
                         the hub's own look for a slot, in place of the
                         built-in shape: a .glb model, or for floor and wall
                         a PNG or JPEG, for sound an Ogg file; checked as
                         boards' files are (a model by the model checker);
                         whose it is, shown with it (a VRM's own terms
                         where none is given)
  look clear SLOT        back to the built-in shape
  look offer FILE --title TEXT --credit TEXT --licence ID [--url URL]
      [--licence-url URL]
                         a look (a .glb) people may choose for themselves,
                         with whose it is and its licence, shown with it
  look withdraw SHA256   take an offered look back (its first 12 digits do)
  look import FILE       people's figures from a list (looks/figures/
                         figures.json): each offered that isn't yet, its
                         credit and picture for the map set where it
                         gives them
  look icon SLOT [FILE] | look icon --offered SHA256 [FILE]
                         a look's picture for the 2D map (a PNG or JPEG),
                         drawn there in place of a shape; without FILE,
                         taken away

Spoken lines (build_voice.md §2b): the files browsers write down speech
with, served from the hub, offered as soon as installed
  voice                  which models are installed, and the files of each
  voice install [MODEL...] [--from DIR]
                         ONNX Runtime's WebAssembly and the models named
                         (tiny, base; tiny if none), each checked against
                         its recorded hash: copied from DIR (laid out as
                         the hub's voice folder) or fetched from where it's
                         recorded (jsDelivr, Hugging Face)
  voice install kokoro [VOICE...] [--from DIR]
                         typed lines spoken (build_voice.md §2e): the
                         engine, eSpeak NG's phonemizer, Kokoro (92 MB) and
                         the voices named (af_heart af_bella am_michael
                         am_fenrir bf_emma bm_george if none), checked as
                         above
  voice voices           Kokoro's English voices, and which are installed
  voice files            voice files people chose to speak in (from their
                         nodes and boards), and which are stopped
  voice stop|allow SHA256
                         stop a voice file being used (one that imitates a
                         real person, say: its speakers get a voice the hub
                         picks), or let it be used again

The hub's library of named looks (build_looks_content.md decisions 4 and
11): each name ("plaster", "armchair") with numbered variants, reviewed
before they're offered; places and things keep the name and number
  library                its names, what each suits, and their variants
  library add NAME FILE --words TEXT --credit TEXT --licence ID
      [--url URL] [--licence-url URL] [--suits KIND,...] [--about TEXT]
      [--colour #RRGGBB] [--tags TAG,...] [--metres M] [--height M]
      [--level 3d|3d-low|map] [--made hand|checked]
                         a variant added (the name made, the first time,
                         with what it suits: decoration, seat, sign, light,
                         tool, floor, wall, room), reviewed, as the admin
                         adds it; a .glb, or for floors and walls a picture
                         (--metres: how much of the floor or wall one copy
                         covers as it repeats, 1 where it doesn't say;
                         --height: how tall a model is drawn, in metres,
                         whatever its file says, 0.1 to 10)
  library height NAME N M|none
                         how tall a model is drawn; none, as its file is
  library import FILE    many at once, from a list (FILE's "names", each
                         with its variants' files beside FILE); those there
                         already kept, their file put right where it
                         changed (the hub's own, never a builder's), and
                         their credit, and their picture for the map and
                         lighter version where they're given, set as the
                         list says
  library icon NAME N [FILE]
                         a variant's picture for the 2D map; without FILE,
                         taken away
  library low NAME N [FILE]
                         a model's lighter version made by hand, drawn at
                         Low (in a list, "low" beside "file"); without FILE,
                         the hub's own copy again
  library review|default|withdraw|restore NAME N
                         a variant offered, made the default, withdrawn
                         (kept for what uses it), or offered again

Galleries (H47, docs/development/build_galleries.md): gallery.hjson files,
the template in docs/templates/gallery.hjson
  galleries              the galleries the hub keeps
  gallery check FILE     a gallery tree read and listed in order, with what
                         it left out and why; nothing changed
  gallery import FILE [--name NAME]
                         its models added to the library (looks to wear
                         offered to people; decks named by their place in
                         it), and the gallery kept under NAME (its title)
  gallery remove NAME    a kept gallery forgotten; its models stay
  gallery convert FILE [--title TEXT]
                         a library.json or figures.json written as a
                         gallery (printed: save it as gallery.hjson beside
                         FILE)

What boards may run (takes effect within half a minute; over hub.json's
compute settings, which stay the base)
  compute                each board's settings for live objects, and the
                         programs and types approved, saying which come
                         from hub.json
  compute board NAME [--objects on|off] [--types none|approve|free]
                     [--note TEXT]
                         whether the hub takes NAME's live objects, and
                         whether they may use value types of its own
                         (approve: each type approved below)
  compute board NAME --reset
                         back to what hub.json says
  compute waiting        programs and types boards' objects name that wait
                         for you, by board
  compute approve program|type SHA256 [--note TEXT]
                         SHA256 may be its first 12 or more digits; check a
                         program's source first (program check)
  compute unapprove program|type SHA256

Boards' requests (build_access_requests.md): a sysop asks on the hub's
site for what hub.json grants boards; what you approve is granted at once,
beside hub.json, and can be taken back
  requests [--all]       those waiting, oldest first (--all: every one)
  requests approve ID    grant it: the board has it within half a minute
  requests decline ID [--reason TEXT]
                         its sysop sees the reason, and may ask for that
                         again after 7 days
  requests invite ID     let a declined board ask again now
  grants [BOARD]         what boards were granted on request
  grants revoke ID       take a grant back: the board loses it

Resource nodes (build_resource_nodes.md): headless leaves serving their
owner's files to the hub; suspend, resume, rotate-token and remove take
them as they take BBSes
  node add NAME --owner DID [--out FILE] [--local-port N]
                         register a node for its owner (no approval, no
                         account age); prints its token once, and writes its
                         agent config to FILE (or prints it)
  node list              all nodes, with owner, state and whether connected
  node applications [--all]
                         those waiting (approve or reject them as a BBS's)
  node agent-config NAME --token TOKEN [--local-port N]
  node limits [image=KB] [text=KB] [ansi=KB] [model=KB] [audio=KB]
                         the most of each kind of file the hub opens from
                         nodes (also on the admin page); with none, shows
                         them. Nodes are told within a few minutes
  node shared [NAME]     what nodes share with others: each file's hash, and
                         whether it's shown, blocked or held back
  node hold NAME [PATH] [--reason TEXT]
                         keep a folder or a file of its from everyone but its
                         owner, who sees why; with no PATH, all of it
                         (probation). "asset block" refuses one file from
                         every node
  node release NAME [PATH]
                         let others have it again
  node holds [NAME]      what is held back

MUD clients (build_mud_clients.md): players' keys for the hub's MUD gate
  mud keys [BOARD]       the keys people made, each with who and when
  mud revoke ID          take a key back: anything connected with it is
                         closed within a minute
  mud proxy BOARD PORTAL PORT [--local-ip IP]
                         the lines a board adds to its agent to take MUD
                         clients through PORTAL, its MUD (or a relay to it)
                         at IP:PORT (127.0.0.1 by default)
  mud entrance NAME [--title TEXT] [--description TEXT]
                         a MUD's entrance on the map (build_headed_leaves.md):
                         its title and description; with neither, shows it

Live objects' programs (the hub runs those approved)
  programs               the programs BBSes' objects name: each by its
                         module's hash, whether it is vetted, and whether
                         its source has been checked
  program check SHA256 [--bbs NAME]
                         build the program's source as its manifest says,
                         and see whether it gives the same module; the
                         object's page then says so. SHA256 may be its
                         first 12 or more digits. A program not vetted yet
                         isn't on the hub: give the BBS whose object names
                         it (as the hub's log does), and its source is
                         fetched to be checked, not kept or run

Abuse reports (from the report form on the hub's site, by anyone)
  abuse reports [--all]  open reports (--all: closed ones too)
  abuse report ID        one report in full
  abuse close ID [--outcome TEXT]
                         done with it: what it said, and how to reply, are
                         deleted; what it was about and the outcome stay

Usage (counted while the control plane runs; totals only, no DIDs)
  usage [--days N] [--json]
                         each day: BBSes, people, the space's peaks, reports
                         and blocks; and each BBS's time connected and traffic

The common space: moderation (takes effect within seconds), in Resonite's
words (its headless server's); the older names still work
  space users            who is in the space now, and where
  space kick WHO         send them to the entryway (they're told)
  space ban WHO [--chat] [--for 30m|12h|7d] [--reason TEXT]
                         WHO is a DID, an @handle that signed in here,
                         user@bbs (a BBS member without an AT account) or
                         *@bbs (all of that BBS's); from the whole space, or
                         with --chat only its chat; for good unless --for.
                         They are told it was the hub's admin, and why
                         (also: space block; --room for --chat)
  space unban WHO|ID     lift their bans (or one, by its ID from space bans)
                         (also: space unblock)
  space bans [--all]     bans in force, and whose sound is off on the hub
                         (--all: lifted and ended ones too) (also: space blocks)
  space silence WHO [--soft] [--for 1h|1d|7d] [--reason TEXT]
                         their sound off on the whole hub: they still hear,
                         type and read. For good unless --for. --soft: they
                         start silenced in each place, where its owners or
                         moderators may let them be heard
  space unsilence WHO    their sound back on
  space respawn WHO      put them back where one comes in, in their place
  space role WHO spectator [--for 1h|1d|7d] [--reason TEXT]
                         they may look and play, not build or draft, on the
                         whole hub; space role WHO guest lifts it
  space move DID [PLACE] [--near WHAT]
                         move someone in the world (they're told): to PLACE
                         (a place's id), or by WHAT in theirs
  space reports [--all]  open reports (--all: closed ones too)
  space report ID        one report, with what was said in the room
  space close ID [--outcome TEXT]
                         done with it: what was said is let go
  space log [--limit N]  what was done, latest last
  space mobs             the mobs: where each is, its keeper and host
  space send-home MOB    send a mob home (MOB as BOARD/RKEY, from space mobs)

Boards' rooms (build_board_places.md; space.boardPlaces says which boards
may add them). A room waiting or suspended is open to the admins alone,
so you can go in and look round first
  world rooms            every board's rooms, each with its say-so
  world approve ROOM     open a waiting room to everyone (ROOM as BOARD.ID)
  world refuse ROOM      not shown, until the board changes it
  world suspend ROOM     shut a room that breaks the hub's rules
  world restore ROOM     open a suspended room again
  world door BOARD PLACE put a board's door in another of the hub's places
                         (entry: back to the entryway)

The hub's own places and what's placed in them (the world store,
build_building.md step 1; hub.json's space.places were imported into it
the first time). Changes to places are used when the hub restarts
  world places           the hub's places, in order (the first is the entryway)
  world export [FILE]    the places as JSON, as space.places had them
  world import FILE      make FILE's places the hub's, checked; each change kept
  world apply FILE       build as the hub from FILE's list of edits (the edit
                         API's, each "in" a place; things by their titles),
                         as examples/workshop.json; stops at one refused
  world things [PLACE]   what's placed: each instance, its id, type and place
  world history PLACE    a place's versions, newest first
  world revert PLACE VERSION
                         put a place back as it was at VERSION
  world owners PLACE [SET...]
                         who owns a place (none: the admins alone), or set it
  world builders PLACE [SET...]
                         whom its owners let build there, or set it; only
                         those space.building.builders allows build
  world moderators PLACE [SET...]
                         who moderates a place, or set it (as builders):
                         they kick, silence and respawn there (H48)
  world offers PLACE [any | none | NODE...]
                         the nodes that may offer things there (a radio's
                         stations), or set them

Groups: sets of people the admin keeps, for permissions that name people
(group:NAME; build_groups.md has the other forms)
  group list             the groups, with how many each
  group show NAME        its members
  group add NAME WHO... [--note TEXT]
                         WHO: @handles or DIDs; makes the group if it's new
                         (up to 50 groups, 500 people each)
  group remove NAME WHO...
  group delete NAME
  group check SET WHO    whether someone is in a set, as the hub sees it now
The hub's admins are its root (hub.json's admins.root) and the members of
the group admins: group add admins @handle makes someone an admin
(the root admin's to do), and group add mods @handle a moderator

The full reference: docs/admin/hubctl.md
`;

//  options that take no value
const Flags = new Set(['room', 'chat', 'soft', 'all', 'json', 'reset', 'dry-run']);

//  What others wrote, safe to print to a terminal
function plain(text: string): string {
    return text.replace(/[\p{C}]+/gu, ' ');
}

function describeBlock(b: Block): string {
    const state = b.liftedAt
        ? `lifted ${b.liftedAt}`
        : b.until && Date.parse(b.until) <= Date.now()
          ? `ended ${b.until}`
          : b.until
            ? `until ${b.until}`
            : 'for good';
    return `#${b.id}  ${describeSubject(b.subject)}  ${b.scope}, ${state}${b.reason ? `  "${plain(b.reason)}"` : ''}`;
}

//  Wait for the browser to come back from approving, on 127.0.0.1 only
function awaitCallback(port: number, path: string, timeoutMs: number): Promise<URLSearchParams> {
    return new Promise((resolve, reject) => {
        const server = createServer((req, res) => {
            const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
            if (url.pathname !== path) {
                res.writeHead(404).end();
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(
                'Done. You can close this window and go back to the terminal.\n'
            );
            clearTimeout(timer);
            server.close();
            resolve(url.searchParams);
        });
        const timer = setTimeout(() => {
            server.close();
            reject(new HubError('timeout', 'Nobody came back from approving in time; run it again'));
        }, timeoutMs);
        server.on('error', e => {
            clearTimeout(timer);
            reject(new HubError('listen', `Can't listen on 127.0.0.1:${port}: ${e.message}`));
        });
        server.listen(port, '127.0.0.1');
    });
}

//  A height in metres, as typed or listed, in centimetres (H46)
function metresToCm(m: string | number): number {
    const v = Number(m);
    if (!Number.isFinite(v)) {
        throw new HubError('usage', `"${m}" isn't a height in metres: 1.8`);
    }
    return Math.round(v * 100);
}

function parse(argv: string[]): { positional: string[]; options: Record<string, string> } {
    const positional: string[] = [];
    const options: Record<string, string> = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i] as string;
        if (arg.startsWith('--') && Flags.has(arg.slice(2))) {
            options[arg.slice(2)] = 'true';
        } else if (arg.startsWith('--')) {
            const value = argv[i + 1];
            if (undefined === value || value.startsWith('--')) {
                throw new HubError('usage', `${arg} needs a value`);
            }
            options[arg.slice(2)] = value;
            i++;
        } else {
            positional.push(arg);
        }
    }
    return { positional, options };
}

function describe(bbs: Bbs, config: HubConfig, entrance: MudEntrance | null = null): string {
    const link = bbs.connected
        ? 'connected'
        : bbs.lastDisconnectedAt
          ? `disconnected since ${bbs.lastDisconnectedAt}`
          : 'never connected';
    if ('mud' === bbs.kind) {
        return [
            `${bbs.name}.${config.domain}  MUD, ${bbs.state}, ${link}`,
            `  sysop     ${bbs.sysopDid}`,
            ...(entrance
                ? [
                      `  entrance  ${plain(entrance.title)}${entrance.description ? `: ${plain(entrance.description)}` : ''}`,
                      `  portal    ${entrance.portal}`,
                  ]
                : []),
            `  created   ${bbs.createdAt}`,
        ].join('\n');
    }
    return [
        `${bbs.name}.${config.domain}  ${bbs.state}, ${link}`,
        `  sysop     ${bbs.sysopDid}`,
        `  BBS DID   ${bbs.bbsDid ?? '(none)'}`,
        `  ports     web ${bbs.webPort}, WebSocket ${bbs.wsPort} (on its own machine)`,
        `  created   ${bbs.createdAt}`,
        ...(config.signOn.enabled ? [`  sign-on   ${signOnState(bbs, config)}`] : []),
    ].join('\n');
}

//  Sign-on from the hub (signon.ts): whether this hub allows the board,
//  and whether the board said it takes it in its last report
function signOnState(bbs: Bbs, config: HubConfig): string {
    const { boards } = config.signOn;
    let allowed = 'all' === boards || boards.includes(bbs.name);
    let granted = false;
    let takes = false;
    try {
        const db = new DatabaseSync(config.database, { readOnly: true });
        try {
            const row = db.prepare('SELECT sign_on FROM bbs_report WHERE bbs = ?').get(bbs.name) as
                | { sign_on: number }
                | undefined;
            takes = 1 === row?.sign_on;
            //  granted on request (access.ts)
            granted =
                !allowed &&
                !!db
                    .prepare("SELECT 1 FROM access_grant WHERE bbs = ? AND what = 'sign-on' AND revoked_at IS NULL")
                    .get(bbs.name);
            allowed ||= granted;
        } finally {
            db.close();
        }
    } catch {
        //  no report yet, or the database can't be read here
    }
    return `${allowed ? `allowed by this hub${granted ? ' (granted on request)' : ''}` : 'not allowed by this hub (signOn.boards)'}; ${
        takes ? 'the board takes it' : "the board doesn't take it"
    } (its last report)${allowed && takes ? ': on' : ''}`;
}

//  The boards' files the hub keeps (board_files.ts), to read from
function boardFilesOf(config: HubConfig): BoardFiles {
    return new BoardFiles(join(dirname(config.database), 'board-files'), () => config.assets.boardFiles);
}

//  The hub's own looks, as the hub keeps them (looks.ts)
function hubLooksOf(config: HubConfig): HubLooks {
    return new HubLooks(join(dirname(config.database), 'hub-looks'), () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets));
}

function giveNodeAgentConfig(config: HubConfig, name: string, token: string, options: Record<string, string>): void {
    const localPort = options['local-port'] ? Number(options['local-port']) : undefined;
    if (undefined !== localPort && (!Number.isInteger(localPort) || localPort < 1 || localPort > 65535)) {
        throw new HubError('usage', '--local-port is a port, 1 to 65535');
    }
    const text = nodeAgentConfig(config, { name, token, localPort });
    if (options.out) {
        writeFileSync(options.out, text, { mode: 0o600 });
        console.log(`Agent config written to ${options.out}`);
    } else {
        console.log(`
${text}`);
    }
}

function giveAgentConfig(
    config: HubConfig,
    bbs: { name: string; webPort?: number; wsPort?: number },
    token: string,
    options: Record<string, string>,
    //  a MUD's portal: its own agent, with the one MUD route
    portal: string | null = null
): void {
    //  a MUD's own port is kept as its web port (registry.ts, MudPort)
    const mudPort = options['mud-port'] ? Number(options['mud-port']) : bbs.webPort;
    if (undefined !== mudPort && (!Number.isInteger(mudPort) || mudPort < 1 || mudPort > 65535)) {
        throw new HubError('usage', '--mud-port is a port, 1 to 65535');
    }
    const text = portal
        ? mudAgentConfig(config, { name: bbs.name, token, portal, localPort: mudPort, localIp: options['local-ip'] })
        : agentConfig(config, { name: bbs.name, token, webPort: bbs.webPort, wsPort: bbs.wsPort });
    if (options.out) {
        writeFileSync(options.out, text, { mode: 0o600 });
        console.log(`Agent config written to ${options.out}`);
    } else {
        console.log(`\n${text}`);
    }
}

function need(positional: string[], index: number, what: string): string {
    const value = positional[index];
    if (!value) {
        throw new HubError('usage', `Missing ${what}\n\n${Usage}`);
    }
    return value;
}

//  The hub sends sysops no email: after approving or turning down an
//  application, the admin is reminded to tell them, by the handle their
//  account names (unchecked, and only shown here)
export async function tellSysop(
    sysopDid: string,
    outcome: 'approved' | 'turned down',
    lookup: (did: string) => Promise<string | null> = did => claimedHandle(fetchPublicJson, did),
    where = 'Your BBSes'
): Promise<string> {
    const handle = await lookup(sysopDid);
    const who = handle ? `@${handle} (${sysopDid})` : sysopDid;
    return `The hub doesn't tell them: let ${who} know it was ${outcome}. They'll also see it under "${where}" on the hub's site.`;
}

//  The programs board_objects.ts keeps, as a check needs them
function keptPrograms(dir: string): (CheckedFiles & { name: string; did: string })[] {
    const path = join(dir, 'programs.json');
    if (!existsSync(path)) {
        return [];
    }
    const all = JSON.parse(readFileSync(path, 'utf8')) as {
        sha256: string;
        name: string;
        did: string;
        source?: string;
        sources?: { name: string; sha256: string }[];
        build?: CheckedFiles['build'];
    }[];
    return all.map(p => ({
        sha256: p.sha256,
        name: p.name,
        did: p.did,
        sources: p.sources ?? (p.source ? [{ name: 'source', sha256: p.source }] : []),
        ...(p.build ? { build: p.build } : {}),
    }));
}

//  A check's result, in words
//  The board types the hub keeps (board_objects.ts's types.json)
function keptTypes(dir: string): { sha256: string; name: string }[] {
    const path = join(dir, 'types.json');
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { sha256: string; name: string }[]) : [];
}

function checkText(c: SourceCheck | null, p: CheckedFiles): string {
    if (!c) {
        return p.build ? 'its source not checked' : "its source can't be checked (its manifest doesn't say how it's built)";
    }
    const when = `${c.at.slice(0, 10)}, with ${c.compiler}`;
    if ('built' === c.result) {
        return `built from its source (checked ${when})`;
    }
    if ('differs' === c.result) {
        return `DOESN'T MATCH its source: building it gives ${c.built} (checked ${when})`;
    }
    return `its source couldn't be built (checked ${when})`;
}

export async function run(argv: string[]): Promise<void> {
    const { positional, options } = parse(argv);
    const command = positional[0];
    if (!command || 'help' === command) {
        console.log(Usage);
        return;
    }
    const config = loadConfig(options.config ?? process.env.HUB_CONFIG);
    //  which admin did what, in the moderation log: the hubctl wrapper
    //  passes on the admin's own login (hubctl.sh), else whoever runs it
    setActor(`hubctl:${process.env.HUB_ADMIN || process.env.SUDO_USER || userInfo().username}`);

    switch (command) {
        case 'frps-config':
            process.stdout.write(frpsConfig(config));
            return;
        case 'caddyfile':
            process.stdout.write(caddyfile(config));
            return;
        case 'chat-command':
            console.log(chatCommand(config, options.binary));
            return;
        case 'web-terminal-digest': {
            if (!config.webTerminal.root) {
                throw new HubError('usage', 'Set webTerminal.root in the config first');
            }
            console.log(loadWebTerm(config.webTerminal.root).digest);
            return;
        }
        case 'agent-config': {
            const name = need(positional, 1, 'NAME');
            if (!options.token) {
                throw new HubError('usage', 'agent-config needs --token (from add or rotate-token)');
            }
            giveAgentConfig(
                config,
                {
                    name,
                    webPort: options['web-port'] ? Number(options['web-port']) : undefined,
                    wsPort: options['ws-port'] ? Number(options['ws-port']) : undefined,
                },
                options.token,
                options
            );
            return;
        }
    }

    const registry = new Registry(config.database, { ...config.registration, maxNodesPerPerson: config.nodes.maxPerPerson });
    try {
        switch (command) {
            case 'add': {
                const name = need(positional, 1, 'NAME');
                if (!options.sysop) {
                    throw new HubError('usage', 'add needs --sysop DID');
                }
                const kind = options.kind ?? 'bbs';
                if ('bbs' !== kind && 'mud' !== kind) {
                    throw new HubError('usage', '--kind is bbs or mud (a node registers on the site, or with hubctl node)');
                }
                const { bbs, token } = registry.add(
                    name,
                    options.sysop,
                    options.did ?? null,
                    {
                        web:
                            'mud' === kind
                                ? options['mud-port'] ? Number(options['mud-port']) : undefined
                                : options['web-port'] ? Number(options['web-port']) : undefined,
                        ws: options['ws-port'] ? Number(options['ws-port']) : undefined,
                    },
                    kind,
                    'mud' === kind ? options.portal ?? null : null
                );
                const entrance = registry.entrance(bbs.name);
                console.log(describe(bbs, config, entrance));
                console.log(`\nToken (shown once): ${token}`);
                giveAgentConfig(config, bbs, token, options, entrance?.portal ?? null);
                return;
            }
            case 'list': {
                const all = registry.systems();
                if (!all.length) {
                    console.log('No systems registered.');
                }
                for (const bbs of all) {
                    console.log(
                        `${bbs.name.padEnd(24)} ${KindLabels[bbs.kind].padEnd(5)} ${bbs.state.padEnd(10)} ${bbs.connected ? 'connected' : '-'}`
                    );
                }
                return;
            }
            case 'show': {
                const name = need(positional, 1, 'NAME');
                const system = registry.system(name);
                if (!system) {
                    throw new HubError('not-found', `No system is registered as "${name}"`);
                }
                console.log(describe(system, config, registry.entrance(name)));
                return;
            }
            case 'suspend': {
                const bbs = registry.setState(need(positional, 1, 'NAME'), 'suspended', options.reason ?? '');
                new Moderation(registry.db).log('suspend', bbs.name, bbs.stateReason ?? '');
                console.log(describe(bbs, config));
                console.log(
                    '\nIts agent can no longer log in or open proxies, and no new certificate is made.' +
                        `\nAn open tunnel is cut, sessions and all, within ${heartbeatTimeout(config)} seconds, ` +
                        'when its heartbeats are refused.'
                );
                return;
            }
            case 'resume': {
                const bbs = registry.setState(need(positional, 1, 'NAME'), 'active');
                new Moderation(registry.db).log('resume', bbs.name);
                console.log(describe(bbs, config));
                return;
            }
            case 'rotate-token': {
                const name = need(positional, 1, 'NAME');
                const token = registry.rotateToken(name);
                console.log(`New token for ${name} (shown once): ${token}`);
                //  a node's agent lines differ from a board's (build_resource_nodes.md),
                //  and a MUD's (build_headed_leaves.md)
                const leaf = registry.mustGetLeaf(name);
                if (isHeaded(leaf.kind)) {
                    giveAgentConfig(config, leaf, token, options, registry.entrance(name)?.portal ?? null);
                }
                return;
            }
            case 'set-did': {
                const name = need(positional, 1, 'NAME');
                const did = need(positional, 2, 'DID (or "clear")');
                console.log(describe(registry.setBbsDid(name, 'clear' === did ? null : did), config));
                return;
            }
            case 'remove': {
                const name = need(positional, 1, 'NAME');
                registry.remove(name);
                console.log(
                    `Removed ${name}. Its name is held until ${registry.heldUntil(name)?.slice(0, 10)}.`
                );
                return;
            }
            case 'applications': {
                const apps = [...registry.applications(!!options.all), ...registry.applications(!!options.all, 'mud')].sort(
                    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name)
                );
                if (!apps.length) {
                    console.log(options.all ? 'No applications.' : 'No applications are waiting.');
                }
                for (const a of apps) {
                    const kind = a.sysopDid.startsWith('did:web:') ? '  (did:web: its age is unknown)' : '';
                    console.log(
                        [
                            `${a.name.padEnd(24)} ${KindLabels[a.kind]}${a.portal ? `, portal ${a.portal}` : ''}  ${a.createdAt.slice(0, 16).replace('T', ' ')}  ${
                                'rejected' === a.status
                                    ? `rejected${a.reason ? `: ${plain(a.reason)}` : ''}`
                                    : 'waiting'
                            }`,
                            `  sysop    ${a.sysopDid}${kind}`,
                            `  account  ${a.bbsDid ?? '(none given)'}`,
                            a.note ? `  note     ${plain(a.note).replace(/\n/g, '\n           ')}` : '',
                        ]
                            .filter(Boolean)
                            .join('\n')
                    );
                }
                return;
            }
            case 'approve': {
                const bbs = registry.approve(need(positional, 1, 'NAME'));
                new Moderation(registry.db).log('approve', bbs.name, `for ${bbs.sysopDid}`);
                if ('node' === bbs.kind) {
                    console.log(`Node ${bbs.name}, for ${bbs.sysopDid}: approved.`);
                    console.log("\nIts owner gets its agent config on the hub's site, under \"Your node\" on their profile.");
                    console.log(await tellSysop(bbs.sysopDid, 'approved', undefined, 'Your node'));
                    return;
                }
                console.log(describe(bbs, config, registry.entrance(bbs.name)));
                console.log('\nApproved. Its sysop gets its agent config on the hub\'s site ("New token").');
                console.log(await tellSysop(bbs.sysopDid, 'approved'));
                return;
            }
            case 'reject': {
                const app = registry.reject(need(positional, 1, 'NAME'), options.reason ?? '');
                new Moderation(registry.db).log('reject', app.name, app.reason ?? '');
                console.log(
                    `Rejected the application for ${app.name}${app.reason ? ` (${app.reason})` : ''}.`
                );
                console.log(await tellSysop(app.sysopDid, 'turned down'));
                return;
            }
            case 'release': {
                const name = need(positional, 1, 'NAME');
                console.log(registry.release(name) ? `${name} is free again.` : `${name} isn't held.`);
                return;
            }
            case 'ban': {
                const did = need(positional, 1, 'DID');
                const { ban, removed } = banLogged(registry, did, options.reason ?? '');
                console.log(`Banned ${did}${ban.reason ? ` (${ban.reason})` : ''}.`);
                console.log(
                    removed.length
                        ? `Removed ${removed.join(', ')}; their tunnels drop within ${heartbeatTimeout(config)} seconds.`
                        : 'It runs no BBS here.'
                );
                return;
            }
            case 'unban': {
                const did = need(positional, 1, 'DID');
                unbanLogged(registry, did);
                console.log(`Unbanned ${did}. It may register BBSes again.`);
                return;
            }
            case 'bans': {
                const bans = registry.bans();
                if (!bans.length) {
                    console.log('No bans.');
                }
                for (const b of bans) {
                    console.log(`${b.did}  since ${b.bannedAt}${b.reason ? `  ${b.reason}` : ''}`);
                }
                return;
            }
            case 'directory': {
                const directory = new Directory(registry, config);
                const what = need(positional, 1, 'list, hide, unhide, hidden or sweep');
                if ('list' === what) {
                    const all = directory.entries();
                    if (!all.length) {
                        console.log('The directory is empty.');
                    }
                    for (const e of all) {
                        console.log(
                            `${e.did}  ${e.bbs ? `${e.bbs.name} (this hub)` : 'elsewhere'}  ${e.listing.name}`
                        );
                    }
                    return;
                }
                if ('hidden' === what) {
                    for (const h of directory.hidden()) {
                        console.log(`${h.did}  since ${h.hiddenAt}  ${h.reason}`);
                    }
                    return;
                }
                if ('hide' === what || 'unhide' === what) {
                    const did = need(positional, 2, 'DID');
                    if (!isDid(did)) {
                        throw new HubError('bad-did', `"${did}" is not a did:plc or did:web`);
                    }
                    if ('hide' === what) {
                        directory.hide(did, options.reason ?? '');
                        console.log(`${did} is hidden from the directory.`);
                    } else {
                        directory.unhide(did);
                        console.log(
                            `${did} may be listed again; its listing returns with the next change or sweep.`
                        );
                    }
                    return;
                }
                if ('sweep' === what) {
                    await directory.sweep(atClient(fetchPublicJson, config.directory.relay), line =>
                        console.log(line)
                    );
                    return;
                }
                throw new HubError('usage', `Unknown directory command "${what}"\n\n${Usage}`);
            }
            case 'notices': {
                const account = new HubAccount(registry.db, config);
                const grants = new ComputeGrants(registry.db, config.compute);
                const notices = new AdminNotices({
                    config,
                    grants,
                    chat: hubChat(account),
                    resolveHandle: h => atClient(fetchPublicJson, config.directory.relay).resolveHandle(h),
                });
                const what = positional[1];
                if (!what) {
                    if (!notices.on) {
                        console.log('DMs to the admin are off: set notices.dmTo in hub.json to your handle.');
                        return;
                    }
                    const wanted = chatScopes(config);
                    const granted = (await account.grantedScope())?.split(' ') ?? null;
                    const info = account.info();
                    console.log(`DMs to ${config.notices.dmTo.join(', ')}, from ${info ? (info.handle ?? info.did) : '(no hub account connected)'}`);
                    console.log(`Chat permission asked for (${config.notices.chatScope}): ${wanted.join(' ')}`);
                    console.log(
                        null === granted
                            ? 'Granted: unknown (the account is not connected, or its server could not be asked)'
                            : wanted.every(w => granted.includes(w))
                              ? 'Granted: yes'
                              : 'Granted: no. Connect the hub account again (hub-account connect) to approve it'
                    );
                    console.log(`Waiting items not yet told: ${grants.unnoticed().length}`);
                    return;
                }
                if ('test' === what) {
                    if (!notices.on) {
                        throw new HubError('usage', 'DMs to the admin are off: set notices.dmTo in hub.json first');
                    }
                    const failed = await notices.test();
                    for (const to of config.notices.dmTo) {
                        const f = failed.find(x => x.to === to);
                        console.log(f ? `${to}: couldn't send: ${f.why}` : `${to}: sent a test DM`);
                    }
                    if (failed.length) {
                        throw new HubError('notices', `${failed.length} of ${config.notices.dmTo.length} couldn't be sent`);
                    }
                    return;
                }
                throw new HubError('usage', `Unknown notices command "${what}"\n\n${Usage}`);
            }
            case 'hub-account': {
                const account = new HubAccount(registry.db, config);
                const what = need(positional, 1, 'connect, show or disconnect');
                if ('show' === what) {
                    const info = account.info();
                    console.log(
                        info
                            ? `${info.handle ?? '(no handle)'}  ${info.did}  connected ${info.connectedAt}`
                            : 'No hub account connected.'
                    );
                    return;
                }
                if ('connect' === what) {
                    const handle = need(positional, 2, 'HANDLE');
                    if (isPublicClient(config)) {
                        //  the browser comes back to the site, which finishes;
                        //  watch for the account to change
                        const before = account.info()?.connectedAt ?? null;
                        console.log(
                            `Open this link in a browser, signed in as ${handle}, and approve:\n\n` +
                                `${await account.start(handle)}\n\n` +
                                `The browser comes back to ${config.site.publicUrl}, which connects the account.\n` +
                                `The hub's control plane must be running. Waiting...`
                        );
                        const until = Date.now() + 10 * 60 * 1000;
                        while (Date.now() < until) {
                            await new Promise(r => setTimeout(r, 2000));
                            const info = account.info();
                            if (info && info.connectedAt !== before) {
                                console.log(`Connected: ${info.handle ?? '(no handle)'} ${info.did}`);
                                return;
                            }
                        }
                        throw new HubError(
                            'hub-account',
                            'Gave up after 10 minutes; run it again for a new link'
                        );
                    }
                    const port = config.hubAccount.callbackPort;
                    const back = awaitCallback(port, HubAccountCallbackPath, 10 * 60 * 1000);
                    console.log(
                        `Open this link in a browser, signed in as ${handle}, and approve:\n\n` +
                            `${await account.start(handle)}\n\n` +
                            `The browser comes back to 127.0.0.1:${port}. If this is another machine, forward\n` +
                            `that port first (ssh -L ${port}:127.0.0.1:${port} ...). Waiting...`
                    );
                    const info = await account.finish(await back);
                    console.log(`Connected: ${info.handle ?? '(no handle)'} ${info.did}`);
                    return;
                }
                if ('disconnect' === what) {
                    const info = await account.disconnect();
                    console.log(info ? `Disconnected ${info.did}.` : 'No hub account was connected.');
                    return;
                }
                throw new HubError('usage', `Unknown hub-account command "${what}"\n\n${Usage}`);
            }
            case 'assets': {
                const blocks = new AssetBlocks(registry.db);
                const art = artOnHub(artDirs(config));
                if (!art.length) {
                    console.log('No art on the hub.');
                }
                for (const a of art) {
                    const blockedBy = a.files.filter(hash => blocks.has(hash));
                    console.log(
                        `${a.id}  ${plain(a.name)}\n  ${plain(a.owner)}${
                            blockedBy.length ? `\n  BLOCKED (${blockedBy.map(h => h.slice(0, 12)).join(', ')})` : ''
                        }`
                    );
                }
                //  portraits boards offer for their members (member_assets.ts)
                const members = memberAssetsSummary(registry.db, join(dirname(config.database), 'member-assets'));
                if (members.length) {
                    console.log("\nMembers' portraits, by system (claims, files named, files the hub has, bytes named):");
                }
                for (const m of members) {
                    console.log(`${m.bbs}  ${m.claims} claim(s), ${m.files} file(s), ${m.kept} kept, ${m.bytes} bytes`);
                }
                const listed = new Set(art.flatMap(a => a.files));
                const others = blocks.list().filter(b => !listed.has(b.sha256));
                if (others.length) {
                    console.log('\nAlso blocked (not on the hub now; refused if offered):');
                }
                for (const b of others) {
                    console.log(`${b.sha256}  ${b.blockedAt.slice(0, 10)}${b.reason ? `  ${plain(b.reason)}` : ''}`);
                }
                const refused = blocks.refusedPublishers();
                if (refused.length) {
                    console.log('\nAccounts whose art is refused:');
                }
                for (const r of refused) {
                    console.log(`${r.did}  ${r.refusedAt.slice(0, 10)}${r.reason ? `  ${plain(r.reason)}` : ''}`);
                }
                return;
            }
            case 'asset': {
                const blocks = new AssetBlocks(registry.db);
                const what = need(positional, 1, 'block, unblock, refuse or accept');
                if ('refuse' === what) {
                    const r = blocks.refuse(need(positional, 2, 'DID'), options.reason ?? '');
                    console.log(
                        `Refusing all art from ${r.did}${r.reason ? ` (${r.reason})` : ''}. What the hub took from its BBS goes at its next reading (within an hour, or a minute for splash screens and emblems).`
                    );
                    return;
                }
                if ('accept' === what) {
                    const did = need(positional, 2, 'DID');
                    console.log(blocks.accept(did) ? `Taking art from ${did} again.` : `${did} wasn't refused.`);
                    return;
                }
                const hash = resolveHash(need(positional, 2, 'SHA256'), [...artOnHub(artDirs(config)), ...sharedOnNodes(registry.db)]);
                const onNodes = sharedOnNodes(registry.db, { sha256: hash });
                if ('block' === what) {
                    const b = blocks.block(hash, options.reason ?? '');
                    console.log(
                        `Blocked ${b.sha256}${b.reason ? ` (${b.reason})` : ''}. The hub stops showing and serving it, and the piece it belongs to, within half a minute, and refuses it if offered again.`
                    );
                    for (const f of onNodes) {
                        console.log(`  shared from the node ${f.node}: ${plain(f.path)}`);
                    }
                    return;
                }
                if ('unblock' === what) {
                    console.log(blocks.unblock(hash) ? `Unblocked ${hash}.` : `${hash} wasn't blocked.`);
                    return;
                }
                throw new HubError('usage', `Unknown asset command "${what}"\n\n${Usage}`);
            }
            case 'files': {
                const files = boardFilesOf(config);
                const limits = config.assets.boardFiles;
                const only = positional[1];
                const boards = files.boards().filter(b => !only || b === only);
                if (!boards.length) {
                    console.log(only ? `${only} names no files here.` : 'No board names files here.');
                }
                for (const b of boards) {
                    const u = files.usage(b);
                    console.log(`${b}  ${u.files} file(s), ${sizeText(u.bytes)} of ${sizeText(limits.totalBytes)}, ${u.kept} kept`);
                    for (const f of files.refused(b)) {
                        console.log(`  not kept: ${plain(String(f.kind))} ${f.sha256.slice(0, 12)}, which ${plain(f.reason)}`);
                    }
                }
                console.log(`\nAll boards: ${sizeText(files.totalKept())} kept on disk.`);
                return;
            }
            case 'looks': {
                const looks = hubLooksOf(config);
                const set = looks.slots();
                const extra = Object.keys(set).filter(s => !(SlotNames as string[]).includes(s));
                for (const slot of [...SlotNames, ...extra.sort()]) {
                    const f = set[slot];
                    console.log(
                        `${slot.padEnd(16)} ${f ? `${f.sha256.slice(0, 12)}  ${sizeText(f.size)}  ${plain(f.name)} (set ${f.setAt.slice(0, 10)})${f.credit ? `  ${plain(f.credit.text)}, ${plain(f.credit.licence)}` : ''}` : 'built in'}`
                    );
                }
                const offered = looks.offered();
                console.log(offered.length ? '\nOffered to people:' : '\nNo looks offered to people.');
                for (const o of offered) {
                    console.log(`${o.sha256.slice(0, 12)}  ${plain(o.title)}  ${sizeText(o.size)}  ${plain(o.name)}${o.credit ? `  ${plain(o.credit.text)}, ${plain(o.credit.licence)}` : '  (no credit given)'}`);
                }
                return;
            }
            case 'look': {
                const looks = hubLooksOf(config);
                const what = need(positional, 1, 'set, clear, offer or withdraw');
                if ('set' === what) {
                    const slot = need(positional, 2, 'SLOT');
                    const file = need(positional, 3, 'FILE');
                    const credit = options.credit || options.licence ? { text: options.credit ?? '', licence: options.licence ?? '', ...(options.url ? { url: options.url } : {}), ...(options['licence-url'] ? { licenceUrl: options['licence-url'] } : {}) } : undefined;
                    const f = looks.set(slot, readFileSync(file), options.name ?? basename(file), credit);
                    console.log(`The hub's ${slot} is now ${f.sha256.slice(0, 12)} (${sizeText(f.size)}).`);
                    return;
                }
                if ('clear' === what) {
                    const slot = need(positional, 2, 'SLOT');
                    console.log(looks.clear(slot) ? `The hub's ${slot} is the built-in shape again.` : `The hub had no look of its own for ${slot}.`);
                    return;
                }
                if ('offer' === what) {
                    const file = need(positional, 2, 'FILE');
                    const credit = options.credit || options.licence ? { text: options.credit ?? '', licence: options.licence ?? '', ...(options.url ? { url: options.url } : {}), ...(options['licence-url'] ? { licenceUrl: options['licence-url'] } : {}) } : undefined;
                    const o = looks.offer(readFileSync(file), options.title ?? '', options.name ?? basename(file), credit);
                    console.log(`Offering "${o.title}" (${o.sha256.slice(0, 12)}, ${sizeText(o.size)}) to people.`);
                    return;
                }
                if ('withdraw' === what) {
                    const o = looks.withdraw(need(positional, 2, 'SHA256'));
                    console.log(o ? `"${o.title}" isn't offered any more.` : 'No one offered look starts with that.');
                    return;
                }
                //  a look's picture for the 2D map (build_asset_levels step 5):
                //  look icon SLOT FILE, or look icon --offered SHA256 FILE;
                //  without FILE, taken away
                if ('icon' === what) {
                    const target = options.offered ? { offered: options.offered } : { slot: need(positional, 2, 'SLOT') };
                    const file = positional[options.offered ? 2 : 3] ?? null;
                    const icon = looks.setIcon(target, file ? readFileSync(file) : null);
                    console.log(icon ? `Its picture for the map is ${icon.sha256.slice(0, 12)}.` : 'It has no picture for the map now.');
                    return;
                }
                //  people's figures from a list (looks/figures/figures.json):
                //  each offered that isn't yet, and its icon set where given
                if ('import' === what) {
                    const path = need(positional, 2, 'FILE');
                    const given = JSON.parse(readFileSync(path, 'utf8')) as { figures?: { file: string; title: string; icon?: string; credit?: LibraryCredit }[] };
                    const { offered, icons, credits } = importFigures(
                        looks,
                        (given.figures ?? []).map(f => ({ ...f, file: join(dirname(path), f.file), ...(f.icon ? { icon: join(dirname(path), f.icon) } : {}) })),
                        body => checkLook('model', body, limitFor(lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets), 'model', '3d'), '3d').sha256
                    );
                    console.log(`${offered} figures offered, ${icons} icons set${credits ? `, ${credits} credits set` : ''}.`);
                    return;
                }
                throw new HubError('usage', `Unknown look command "${what}"\n\n${Usage}`);
            }
            case 'voice': {
                const words = new VoiceWords(join(dirname(config.database), 'voice'));
                const what = positional[1];
                if (!what) {
                    const have = words.models();
                    console.log(`In ${words.dir}:`);
                    for (const m of WordModelNames) {
                        const files = [...EngineFiles, ...WordModels[m]];
                        const missing = files.filter(f => !words.file(f.path)).length;
                        console.log(`  ${m}: ${have.includes(m) ? 'installed' : `${missing} of ${files.length} files missing`}`);
                    }
                    const speech = words.speech();
                    console.log(`  kokoro (typed lines spoken): ${speech.ready ? `installed, voices ${speech.voices.join(', ') || 'none'}` : 'not installed'}`);
                    return;
                }
                if ('install' === what && 'kokoro' === positional[2]) {
                    const voices = positional.slice(3);
                    const { kept, added } = await words.installSpeech(voices.length ? voices : DefaultSpeechVoices, options.from ?? null, undefined, line => console.log(line));
                    console.log(`${added} files installed, ${kept} there already; the hub speaks typed lines with ${words.speech().voices.map(voiceTitle).join(', ')}.`);
                    return;
                }
                if ('files' === what) {
                    const list = new VoiceFiles(registry.db).list();
                    if (!list.length) {
                        console.log('No voice files chosen yet.');
                    }
                    for (const v of list) {
                        console.log(`  ${v.sha256}  ${v.title} (${v.source} ${v.origin}), first by ${v.firstDid} ${v.createdAt.slice(0, 10)}${v.stopped ? '  STOPPED' : ''}`);
                    }
                    return;
                }
                if ('stop' === what || 'allow' === what) {
                    const sha = (positional[2] ?? '').toLowerCase();
                    if (!/^[0-9a-f]{64}$/.test(sha)) {
                        throw new HubError('usage', `voice ${what} SHA256 (from hubctl voice files)`);
                    }
                    if (!new VoiceFiles(registry.db).stop(sha, 'stop' === what)) {
                        throw new HubError('usage', `No voice file ${sha} has been chosen here.`);
                    }
                    console.log(`${'stop' === what ? 'Stopped' : 'Allowed again'}: ${sha}`);
                    return;
                }
                if ('voices' === what) {
                    const have = new Set(words.speech().voices);
                    for (const v of SpeechVoiceNames) {
                        console.log(`  ${v.padEnd(12)} ${voiceTitle(v)}${have.has(v) ? '  installed' : ''}`);
                    }
                    return;
                }
                if ('install' === what) {
                    const names = positional.slice(2);
                    for (const n of names) {
                        if (!(WordModelNames as string[]).includes(n)) {
                            throw new HubError('usage', `No model "${n}": ${WordModelNames.join(', ')}`);
                        }
                    }
                    const { kept, added } = await words.install(
                        (names.length ? names : ['tiny']) as WordModel[],
                        options.from ?? null,
                        undefined,
                        line => console.log(line)
                    );
                    console.log(`${added} files installed, ${kept} there already; the hub offers them now.`);
                    return;
                }
                throw new HubError('usage', `Unknown voice command "${what}"\n\n${Usage}`);
            }
            case 'galleries':
            case 'gallery': {
                const galleries = new HubGalleries(join(dirname(config.database), 'galleries'));
                const what = 'galleries' === positional[0] ? 'list' : positional[1];
                if ('list' === what) {
                    const all = galleries.list();
                    if (!all.length) {
                        console.log('No galleries kept.');
                    }
                    for (const k of all) {
                        console.log(`${k.name}  ${k.title}  ${k.items.filter(i => 'model' === i.kind).length} models, imported ${k.importedAt.slice(0, 16).replace('T', ' ')}`);
                    }
                    return;
                }
                if ('check' === what || 'import' === what) {
                    const path = need(positional, 2, 'FILE');
                    const g = readGallery(path);
                    if ('check' === what) {
                        console.log(`${g.title}: ${g.files.length} file${1 === g.files.length ? '' : 's'}`);
                        for (const i of g.items) {
                            console.log('heading' === i.kind ? `\n  ${i.heading}` : `    ${i.title}  (${i.for.join(', ')}${i.deck ? `, ${i.deck}` : ''})  ${galleryPath(g, i.model)}${i.options ? `  ${Object.entries(i.options).map(([k, v]) => `${k}: ${v}`).join(', ')}` : ''}`);
                        }
                    } else {
                        const name = HubGalleries.nameOf(options.name ?? g.title);
                        const looks = hubLooksOf(config);
                        const check = (body: Buffer) => checkLook('model', body, limitFor(lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets), 'model', '3d'), '3d').sha256;
                        const done = importGallery(looks, galleries, g, name, check);
                        const l = done.library;
                        const f = done.figures;
                        console.log(`Gallery "${name}" kept: ${done.kept.items.filter(i => 'model' === i.kind).length} models.`);
                        console.log(`Library: ${l.added} variants added${l.kept ? `, ${l.kept} there already` : ''}${l.updated ? `, ${l.updated} with their file put right` : ''}${l.icons ? `, ${l.icons} icons set` : ''}${l.heights ? `, ${l.heights} heights changed` : ''}${l.credits ? `, ${l.credits} credits put right` : ''}.`);
                        console.log(`Looks: ${f.offered} offered${f.icons ? `, ${f.icons} icons set` : ''}${f.credits ? `, ${f.credits} credits set` : ''}.`);
                    }
                    if (g.notes.length) {
                        console.log(`\nLeft out or looking wrong (${g.notes.length}):`);
                        for (const n of g.notes) {
                            console.log(`  ${n}`);
                        }
                    }
                    return;
                }
                if ('convert' === what) {
                    const path = need(positional, 2, 'FILE');
                    let list: unknown;
                    try {
                        list = JSON.parse(readFileSync(path, 'utf8'));
                    } catch (e) {
                        throw new HubError('usage', `Can't read ${path} as JSON: ${(e as Error).message}`);
                    }
                    console.log(galleryFromList(list, options.title ?? 'A gallery'));
                    return;
                }
                if ('remove' === what) {
                    const name = need(positional, 2, 'NAME');
                    console.log(galleries.remove(name) ? `Gallery "${name}" forgotten; its models stay in the library.` : `No gallery "${name}".`);
                    return;
                }
                throw new HubError('usage', `Unknown gallery command "${what ?? ''}"\n\n${Usage}`);
            }
            case 'library': {
                const looks = hubLooksOf(config);
                const what = positional[1];
                const list = (l: LibraryName) =>
                    `${l.name}  (${l.suits.join(', ')})  ${l.about}\n` +
                    l.variants.map(v => `    ${v.n}. ${plain(v.words)}${v.n === l.default ? ' (the default)' : ''}  ${v.status}  ${sizeText(v.size)}${v.heightCm ? `  ${v.heightCm / 100} m tall` : ''}  ${plain(v.credit.text)}, ${plain(v.credit.licence)}`).join('\n');
                if (!what) {
                    const all = looks.library();
                    console.log(all.length ? all.map(list).join('\n') : 'The library is empty: hubctl library add or import.');
                    return;
                }
                if ('add' === what) {
                    const name = need(positional, 2, 'NAME');
                    const file = need(positional, 3, 'FILE');
                    const v = looks.addVariant(name, readFileSync(file), {
                        words: options.words ?? '',
                        ...(options.about ? { about: options.about } : {}),
                        ...(options.suits ? { suits: options.suits.split(',') } : {}),
                        ...(options.tags ? { tags: options.tags.split(',').map(t => t.trim()).filter(Boolean) } : {}),
                        ...(options.colour ? { colour: options.colour.toLowerCase() } : {}),
                        ...(options.metres ? { metres: Number(options.metres) } : {}),
                        ...(options.height ? { heightCm: metresToCm(options.height) } : {}),
                        ...(options.level ? { level: options.level } : {}),
                        ...(options.made ? { made: options.made } : {}),
                        credit: { text: options.credit ?? '', licence: options.licence ?? '', ...(options.url ? { url: options.url } : {}), ...(options['licence-url'] ? { licenceUrl: options['licence-url'] } : {}) },
                        by: 'hubctl',
                        reviewed: true,
                    });
                    console.log(`"${name}" ${v.n}: ${v.words} (${v.sha256.slice(0, 12)}, ${sizeText(v.size)}), reviewed.`);
                    return;
                }
                if ('import' === what) {
                    const path = need(positional, 2, 'FILE');
                    let given: { names?: { name: string; about?: string; suits?: string[]; tags?: string[]; default?: number; variants?: { file: string; words: string; colour?: string; metres?: number; height?: number; level?: string; made?: string; icon?: string; low?: string; credit: LibraryCredit }[] }[] };
                    try {
                        given = JSON.parse(readFileSync(path, 'utf8'));
                    } catch (e) {
                        throw new HubError('usage', `Can't read ${path} as JSON: ${(e as Error).message}`);
                    }
                    const { added, kept, updated, icons, heights, lows, credits } = importLibrary(
                        looks,
                        (given.names ?? []).map(n => ({
                            ...n,
                            variants: (n.variants ?? []).map(v => ({ ...v, file: join(dirname(path), v.file), ...(v.icon ? { icon: join(dirname(path), v.icon) } : {}), ...(v.low ? { low: join(dirname(path), v.low) } : {}) })),
                        }))
                    );
                    console.log(`${added} variants added${kept ? `, ${kept} there already` : ''}${updated ? `, ${updated} of them with their file put right` : ''}${icons ? `, ${icons} icons set` : ''}${heights ? `, ${heights} heights changed` : ''}${lows ? `, ${lows} lighter versions set` : ''}${credits ? `, ${credits} credits put right` : ''}.`);
                    return;
                }
                //  how tall a model is drawn (H46): library height NAME N M|none
                if ('height' === what) {
                    const name = need(positional, 2, 'NAME');
                    const n = Number(need(positional, 3, 'N'));
                    const given = need(positional, 4, 'M|none');
                    const cm = 'none' === given ? null : metresToCm(given);
                    const changed = looks.setHeight(name, n, cm);
                    console.log(`"${name}" ${n} is drawn ${null === cm ? 'as its file is' : `${cm / 100} m tall`}${changed ? '' : ' already'}.`);
                    return;
                }
                //  a model's lighter version made by hand: library low NAME N
                //  FILE (without FILE, taken away)
                if ('low' === what) {
                    const name = need(positional, 2, 'NAME');
                    const n = Number(need(positional, 3, 'N'));
                    const low = looks.setLow(name, n, positional[4] ? readFileSync(positional[4]) : null);
                    console.log(low ? `"${name}" ${n}'s lighter version is ${low.sha256.slice(0, 12)}.` : `"${name}" ${n} has no lighter version of its own now: the hub makes its copy.`);
                    return;
                }
                //  a variant's picture for the 2D map: library icon NAME N FILE
                //  (without FILE, taken away)
                if ('icon' === what) {
                    const name = need(positional, 2, 'NAME');
                    const n = Number(need(positional, 3, 'N'));
                    const icon = looks.setIcon({ name, n }, positional[4] ? readFileSync(positional[4]) : null);
                    console.log(icon ? `"${name}" ${n}'s picture for the map is ${icon.sha256.slice(0, 12)}.` : `"${name}" ${n} has no picture for the map now.`);
                    return;
                }
                if (['review', 'default', 'withdraw', 'restore'].includes(what)) {
                    const name = need(positional, 2, 'NAME');
                    const n = Number(need(positional, 3, 'N'));
                    const l = looks.reviewVariant(name, n, what as 'review' | 'default' | 'withdraw' | 'restore');
                    console.log(list(l));
                    return;
                }
                throw new HubError('usage', `Unknown library command "${what}"\n\n${Usage}`);
            }
            case 'compute': {
                const access = new Access(registry.db);
                const grants = new ComputeGrants(registry.db, config.compute, Date.now, access);
                const dir = artDirs(config).boardObjects;
                const what = positional[1];
                const on = (v: string | undefined, flag: string): boolean | undefined => {
                    if (undefined === v) return undefined;
                    if ('on' !== v && 'off' !== v) throw new HubError('usage', `${flag} is on or off`);
                    return 'on' === v;
                };
                //  a hash, by enough of its start, among what waits and what is kept
                const resolve = (kind: VettedKind, given: string): string => {
                    if (/^[0-9a-f]{64}$/.test(given)) return given;
                    const known = new Set([
                        ...grants.waiting().filter(w => w.kind === kind).map(w => w.sha256),
                        ...('program' === kind ? keptPrograms(dir) : keptTypes(dir)).map(x => x.sha256),
                        ...grants.approvedHere().filter(v => v.kind === kind).map(v => v.sha256),
                    ]);
                    const matches = given.length >= 12 ? [...known].filter(h => h.startsWith(given)) : [];
                    if (1 !== matches.length) {
                        throw new HubError(
                            'usage',
                            matches.length
                                ? `${given} names more than one ${kind}; give more of it`
                                : `No ${kind} waiting or on the hub starts with ${given}: give 12 or more digits, or the whole hash`
                        );
                    }
                    return matches[0]!;
                };
                const kindOf = (v: string | undefined): VettedKind => {
                    if ('program' !== v && 'type' !== v) throw new HubError('usage', `Say program or type\n\n${Usage}`);
                    return v;
                };
                if (!what) {
                    const names = [
                        ...new Set([
                            ...registry.list().map(b => b.name),
                            ...grants.boardGrants().map(g => g.bbs),
                        ]),
                    ].sort();
                    const here = new Map(grants.boardGrants().map(g => [g.bbs, g]));
                    console.log('Boards:');
                    for (const name of names) {
                        const set = here.get(name);
                        const objects = grants.objectsFor(name);
                        const types = grants.typesFor(name);
                        const from = (mine: unknown, what: 'objects' | 'types') =>
                            null !== mine && undefined !== mine
                                ? 'hubctl'
                                : !fileHas(config, name, what) && access.has(name, what)
                                  ? 'granted on request'
                                  : 'hub.json';
                        console.log(
                            `  ${name}  objects ${objects ? 'on' : 'off'} (${from(set?.objects, 'objects')}), own types ${types} (${from(set?.types, 'types')})${
                                set?.note ? `; ${plain(set.note)}` : ''
                            }`
                        );
                    }
                    console.log('Approved programs:');
                    for (const sha of config.compute.programs) console.log(`  ${sha}  (hub.json)`);
                    for (const v of grants.approvedHere().filter(v => 'program' === v.kind)) {
                        console.log(`  ${v.sha256}  (hubctl, ${v.vettedAt.slice(0, 10)}${v.note ? `; ${plain(v.note)}` : ''})`);
                    }
                    console.log('Approved types:');
                    for (const sha of config.compute.types) console.log(`  ${sha}  (hub.json)`);
                    for (const v of grants.approvedHere().filter(v => 'type' === v.kind)) {
                        console.log(`  ${v.sha256}  (hubctl, ${v.vettedAt.slice(0, 10)}${v.note ? `; ${plain(v.note)}` : ''})`);
                    }
                    const waiting = grants.waiting().length;
                    if (waiting) console.log(`${waiting} waiting for you: hubctl compute waiting`);
                    return;
                }
                if ('board' === what) {
                    const name = need(positional, 2, 'NAME');
                    if (options.reset) {
                        console.log(
                            grants.resetBoard(name)
                                ? `${name}: back to what hub.json says`
                                : `${name} had no settings of its own: hub.json's hold`
                        );
                        return;
                    }
                    const objects = on(options.objects, '--objects');
                    const types = options.types as TypesMode | undefined;
                    if (undefined === objects && undefined === types && undefined === options.note) {
                        throw new HubError('usage', `Say what to set: --objects on|off, --types none|approve|free\n\n${Usage}`);
                    }
                    if (!registry.get(name)) {
                        console.log(`(No BBS named ${name} is registered here; its settings are kept for when one is.)`);
                    }
                    grants.setBoard(name, {
                        ...(undefined === objects ? {} : { objects }),
                        ...(undefined === types ? {} : { types }),
                        ...(undefined === options.note ? {} : { note: options.note }),
                    });
                    console.log(
                        `${name}: objects ${grants.objectsFor(name) ? 'on' : 'off'}, own types ${grants.typesFor(name)}. The hub takes it up within half a minute.`
                    );
                    return;
                }
                if ('waiting' === what) {
                    const all = grants.waiting();
                    if (!all.length) {
                        console.log('Nothing waits: every program and type boards name is approved.');
                        return;
                    }
                    for (const w of all) {
                        console.log(
                            `${w.kind}  ${w.sha256}  ${w.name ? plain(w.name) : ''}
  named by ${plain(w.bbs)}'s objects; published by ${plain(w.did)}; since ${w.firstSeen.slice(0, 16).replace('T', ' ')}, last ${w.lastSeen.slice(0, 16).replace('T', ' ')} UTC`
                        );
                    }
                    console.log('Approve one with: hubctl compute approve program|type SHA256 (check a program first: hubctl program check)');
                    return;
                }
                if ('approve' === what) {
                    const kind = kindOf(positional[2]);
                    const sha = resolve(kind, need(positional, 3, 'SHA256'));
                    grants.approve(kind, sha, options.note ?? '');
                    console.log(`Approved the ${kind} ${sha}. The hub takes it up within half a minute.`);
                    return;
                }
                if ('unapprove' === what) {
                    const kind = kindOf(positional[2]);
                    const sha = resolve(kind, need(positional, 3, 'SHA256'));
                    console.log(
                        grants.unapprove(kind, sha)
                            ? `No longer approved: the ${kind} ${sha}. Its objects leave the hub within half a minute.`
                            : `The ${kind} ${sha} wasn't approved with hubctl.`
                    );
                    return;
                }
                throw new HubError('usage', `Unknown compute command "${what}"\n\n${Usage}`);
            }
            case 'requests': {
                const access = new Access(registry.db);
                const what = positional[1];
                const id = (): number => {
                    const n = Number(need(positional, 2, 'ID'));
                    if (!Number.isInteger(n) || n < 1) {
                        throw new HubError('usage', 'A request is named by its number, as hubctl requests lists them');
                    }
                    return n;
                };
                if (!what) {
                    const list = 'true' === options.all ? access.requests() : access.open();
                    if (!list.length) {
                        console.log(options.all ? 'No board has asked for anything.' : 'No board is asking for anything.');
                    }
                    for (const r of list) {
                        const bbs = registry.get(r.bbs);
                        console.log(
                            `#${r.id}  ${askText(r)} (${r.what})  ${r.status}` +
                                `
    asked ${r.askedAt} by ${r.owner}${bbs ? `; on this hub since ${bbs.createdAt.slice(0, 10)}` : ''}` +
                                (r.note ? `
    note: ${plain(r.note)}` : '') +
                                (r.decidedAt && 'open' !== r.status
                                    ? `
    ${r.status} ${r.decidedAt}${r.decidedBy ? ` by ${r.decidedBy}` : ''}${r.reason ? `: ${plain(r.reason)}` : ''}${r.invitedAt ? `; invited to ask again ${r.invitedAt}` : ''}`
                                    : '')
                        );
                    }
                    return;
                }
                if ('approve' === what) {
                    const { request, grant } = access.approve(id());
                    console.log(`Approved: ${request.subject ? `${request.bbs}'s mob` : request.bbs} has ${askName(request)} (grant #${grant.id}); the running hub takes it within half a minute.`);
                    return;
                }
                if ('decline' === what) {
                    const request = access.decline(id(), options.reason ?? '');
                    console.log(`Declined #${request.id}; ${request.bbs}'s sysop sees it on the hub's site. They may ask again after 7 days.`);
                    return;
                }
                if ('invite' === what) {
                    const request = access.invite(id());
                    console.log(`${request.bbs} may ask for ${askName(request)} again now.`);
                    return;
                }
                throw new HubError('usage', `Unknown requests command "${what}"

${Usage}`);
            }
            case 'grants': {
                const access = new Access(registry.db);
                if ('revoke' === positional[1]) {
                    const n = Number(need(positional, 2, 'ID'));
                    if (!Number.isInteger(n) || n < 1) {
                        throw new HubError('usage', 'A grant is named by its number, as hubctl grants lists them');
                    }
                    const grant = access.revoke(n);
                    console.log(`Taken back: ${grant.bbs} no longer has ${askName(grant)}; the running hub lets it go within half a minute.`);
                    return;
                }
                const grants = [...access.grants(positional[1]), ...access.mobGrants().filter(g => !positional[1] || g.bbs === positional[1])];
                if (!grants.length) {
                    console.log(positional[1] ? `${positional[1]} was granted nothing on request.` : 'No board was granted anything on request.');
                }
                for (const g of grants) {
                    console.log(`#${g.id}  ${g.bbs}  ${askName(g)} (${g.what})  since ${g.grantedAt}${g.grantedBy ? ` by ${g.grantedBy}` : ''}${g.requestId ? `, request #${g.requestId}` : ''}`);
                }
                return;
            }
            case 'node': {
                const what = positional[1];
                if ('add' === what) {
                    const name = need(positional, 2, 'NAME');
                    if (!options.owner) {
                        throw new HubError('usage', 'node add needs --owner DID');
                    }
                    const { bbs: node, token } = registry.add(name, options.owner, null, {}, 'node');
                    console.log(`Node ${node.name}, for ${node.sysopDid}: ${node.state}`);
                    console.log(`
Token (shown once): ${token}`);
                    giveNodeAgentConfig(config, node.name, token, options);
                    return;
                }
                if ('list' === what) {
                    const nodes = registry.leaves('node');
                    if (!nodes.length) {
                        console.log('No nodes registered.');
                    }
                    for (const n of nodes) {
                        console.log(
                            `${n.name.padEnd(24)} ${n.state.padEnd(10)} ${(n.connected ? 'connected' : '-').padEnd(10)} ${n.sysopDid}`
                        );
                    }
                    return;
                }
                if ('applications' === what) {
                    const apps = registry.applications(!!options.all, 'node');
                    if (!apps.length) {
                        console.log(options.all ? 'No node applications.' : 'No node applications are waiting.');
                    }
                    for (const a of apps) {
                        console.log(
                            `${a.name.padEnd(24)} ${a.createdAt.slice(0, 16).replace('T', ' ')}  ${
                                'rejected' === a.status ? `rejected${a.reason ? `: ${plain(a.reason)}` : ''}` : 'waiting'
                            }  ${a.sysopDid}${a.note ? `
  note     ${plain(a.note)}` : ''}`
                        );
                    }
                    return;
                }
                if ('agent-config' === what) {
                    const name = need(positional, 2, 'NAME');
                    if ('node' !== registry.mustGetLeaf(name).kind) {
                        throw new HubError('usage', `${name} is not a node`);
                    }
                    if (!options.token) {
                        throw new HubError('usage', 'node agent-config needs --token TOKEN');
                    }
                    giveNodeAgentConfig(config, name, options.token, options);
                    return;
                }
                if ('limits' === what) {
                    const given = positional.slice(2);
                    if (given.length) {
                        const kb: Partial<Record<NodeLimitForm, string>> = {};
                        for (const g of given) {
                            const m = /^(image|text|ansi|model|audio)=(.*)$/.exec(g);
                            if (!m) {
                                throw new HubError('usage', 'node limits image=KB text=KB ansi=KB model=KB audio=KB (any of them)');
                            }
                            kb[m[1] as NodeLimitForm] = m[2]!;
                        }
                        setNodeLimits(registry, kb, currentActor());
                    }
                    const limits = nodeLimits(registry);
                    for (const form of LimitForms) {
                        console.log(
                            `${form.padEnd(6)} ${sizeName(limits[form]).padStart(8)}  (default ${sizeName(DefaultLimits[form])}, at most ${sizeName(CeilingLimits[form])})`
                        );
                    }
                    return;
                }
                if ('shared' === what) {
                    const files = sharedOnNodes(registry.db, positional[2] ? { node: positional[2] } : {});
                    if (!files.length) {
                        console.log('No node shares a file with others.');
                    }
                    for (const f of files) {
                        console.log(`${f.id.slice(0, 12)}  ${f.state.padEnd(8)} ${f.node}  ${plain(f.path)}`);
                    }
                    return;
                }
                if ('hold' === what || 'release' === what) {
                    const holds = new NodeHolds(registry.db);
                    const name = need(positional, 2, 'NAME');
                    const path = positional.slice(3).join(' ');
                    if ('hold' === what) {
                        const h = holds.hold(name, path, options.reason ?? '');
                        console.log(
                            h.path
                                ? `Held back on ${name}: ${h.path}. Its owner alone has it now, and sees why.`
                                : `${name} is on probation: it stays connected, but nothing on it reaches anyone but its owner, who sees why.`
                        );
                        return;
                    }
                    if (!holds.release(name, path)) {
                        throw new HubError('not-found', `${path || 'All of it'} wasn't held back on ${name}: see hubctl node holds`);
                    }
                    console.log(path ? `No longer held back on ${name}: ${path}` : `${name} is no longer on probation.`);
                    return;
                }
                if ('holds' === what) {
                    const held = new NodeHolds(registry.db).list(positional[2]);
                    if (!held.length) {
                        console.log('Nothing is held back.');
                    }
                    for (const h of held) {
                        console.log(`${h.node.padEnd(24)} ${h.heldAt.slice(0, 10)}  ${h.path ? plain(h.path) : '(all of it: on probation)'}${h.reason ? `  ${plain(h.reason)}` : ''}`);
                    }
                    return;
                }
                throw new HubError('usage', 'node add, list, applications, agent-config, limits, shared, hold, release or holds');
            }
            case 'mud': {
                const keys = new MudKeys(registry.db);
                const what = positional[1];
                if ('revoke' === what) {
                    const n = Number(need(positional, 2, 'ID'));
                    if (!Number.isInteger(n) || n < 1) {
                        throw new HubError('usage', 'A key is named by its number, as hubctl mud keys lists them');
                    }
                    const key = keys.remove(n, true);
                    if (!key) {
                        throw new HubError('not-found', `No MUD key #${n}`);
                    }
                    console.log(`Taken back: ${key.did}'s key for ${key.bbs}/${key.portal}. The gate closes anything connected with it within a minute.`);
                    return;
                }
                if ('keys' === what) {
                    const list = keys.list(positional[2] ? { bbs: positional[2] } : {});
                    if (!list.length) {
                        console.log(positional[2] ? `Nobody has a MUD key for ${positional[2]}.` : 'Nobody has a MUD key.');
                    }
                    for (const k of list) {
                        console.log(`#${k.id}  ${k.bbs}/${k.portal}  ${k.did}  made ${k.madeAt}${k.usedAt ? `, last used ${k.usedAt}` : ', not used yet'}`);
                    }
                    return;
                }
                if ('proxy' === what) {
                    const board = need(positional, 2, 'BOARD');
                    const portal = need(positional, 3, 'PORTAL');
                    const port = Number(need(positional, 4, 'PORT'));
                    if (!PortalRe.test(portal)) {
                        throw new HubError('usage', "PORTAL is the portal's name, as the board publishes it");
                    }
                    if (!Number.isInteger(port) || port < 1 || port > 65535) {
                        throw new HubError('usage', 'PORT is a port, 1 to 65535');
                    }
                    console.log(mudProxyConfig(board, portal, port, options['local-ip'] ?? '127.0.0.1').trimStart());
                    return;
                }
                if ('entrance' === what) {
                    const name = need(positional, 2, 'NAME');
                    const was = registry.entrance(name);
                    if (!was) {
                        throw new HubError('not-found', `No MUD is registered as "${name}"`);
                    }
                    const e =
                        undefined === options.title && undefined === options.description
                            ? was
                            : registry.setEntrance(name, options.title ?? was.title, options.description ?? was.description);
                    if (e !== was) {
                        new Moderation(registry.db).log('mud-entrance', name, e.title);
                    }
                    console.log(`${e.name}'s entrance: ${plain(e.title)}${e.description ? `: ${plain(e.description)}` : ''}`);
                    console.log(`  portal ${e.portal}${e !== was ? '\n\nThe map shows it within a minute.' : ''}`);
                    return;
                }
                throw new HubError('usage', `Unknown mud command "${what ?? ''}"

${Usage}`);
            }
            case 'programs': {
                const dir = artDirs(config).boardObjects;
                const checks = new SourceChecks(dir);
                const kept = keptPrograms(dir);
                if (!kept.length) {
                    console.log("No programs: no BBS's live object names one the hub has taken.");
                }
                for (const p of kept) {
                    const vetted = new ComputeGrants(registry.db, config.compute).programApproved(p.sha256);
                    console.log(
                        `${p.sha256}  ${plain(p.name)}
  ${plain(p.did)}'s; ${vetted ? 'vetted' : 'not vetted'}; ${checkText(checks.get(p), p)}`
                    );
                }
                return;
            }
            case 'program': {
                const what = need(positional, 1, 'check');
                if ('check' !== what) {
                    throw new HubError('usage', `Unknown program command "${what}"

${Usage}`);
                }
                const dir = artDirs(config).boardObjects;
                const given = need(positional, 2, 'SHA256').toLowerCase();
                if (!/^[0-9a-f]{12,64}$/.test(given)) {
                    throw new HubError('usage', "Give the first 12 or more digits of the program's hash");
                }
                const matches = keptPrograms(dir).filter(p => p.sha256.startsWith(given));
                if (matches.length > 1) {
                    throw new HubError('usage', `${given} is the start of more than one program's hash: give more of it`);
                }
                let p: CheckedFiles & { name: string };
                let files: { name: string; text: string }[] | undefined;
                if (matches.length) {
                    p = matches[0]!;
                } else {
                    const bbs = options.bbs ? registry.get(options.bbs) : null;
                    if (!bbs?.bbsDid) {
                        throw new HubError(
                            'usage',
                            `No program the hub has taken has a hash starting ${given}. If it isn't vetted yet, give --bbs NAME, the BBS whose object names it (the hub's log says)`
                        );
                    }
                    const at = atClient(fetchPublicJson, config.directory.relay);
                    const prefix = config.directory.nsidPrefix;
                    try {
                        const found = await findProgram(at, prefix, bbs.bbsDid, given);
                        if (!found) {
                            throw new Error(`none of ${bbs.name}'s objects names a program whose hash starts ${given}`);
                        }
                        const fetched = await fetchProgramSource(at, prefix, found.did, found.sha256, boardFilesOf(config));
                        files = fetched.files;
                        p = {
                            sha256: found.sha256,
                            name: fetched.record.name,
                            sources: fetched.record.sources.map(s => ({ name: s.name, sha256: s.sha256 })),
                            ...(fetched.record.build ? { build: fetched.record.build } : {}),
                        };
                    } catch (e) {
                        throw new HubError('usage', `Can't fetch it: ${(e as Error).message}`);
                    }
                }
                console.log(`Building ${plain(p.name)} (${p.sha256.slice(0, 12)}) from its ${p.sources.length} source file(s)...`);
                let check: SourceCheck;
                try {
                    check = await new SourceChecks(dir).check(p, config.compute.compilers, undefined, undefined, files);
                } catch (e) {
                    throw new HubError('usage', `Can't check it: ${(e as Error).message}`);
                }
                console.log(checkText(check, p));
                if ('failed' === check.result && check.reason) {
                    console.log(plain(check.reason));
                }
                return;
            }
            case 'abuse': {
                const reports = new AbuseReports(registry.db);
                const what = need(positional, 1, 'reports, report or close');
                const about = (r: AbuseReport) =>
                    [r.bbs ? `${r.bbs}.${config.domain}` : '', r.asset ? `art ${r.asset.slice(0, 12)}` : '']
                        .filter(Boolean)
                        .join(', ') || 'the hub';
                const line = (r: AbuseReport) =>
                    `${String(r.id).padEnd(5)} ${r.createdAt.slice(0, 16).replace('T', ' ')}  ${about(r).padEnd(30)} ` +
                    `${AbuseKinds[r.kind]}${r.closedAt ? `  (closed: ${plain(r.outcome ?? '')})` : ''}`;
                const id = () => {
                    const n = Number(need(positional, 2, 'ID'));
                    if (!Number.isInteger(n) || n < 1) {
                        throw new HubError('usage', 'ID is a report number');
                    }
                    return n;
                };
                if ('reports' === what) {
                    const all = reports.list(!!options.all);
                    if (!all.length) {
                        console.log(options.all ? 'No abuse reports.' : 'No open abuse reports.');
                    }
                    all.forEach(r => console.log(line(r)));
                    return;
                }
                if ('report' === what) {
                    const r = reports.mustGet(id());
                    console.log(
                        [
                            line(r),
                            ...(r.asset ? [`  art      ${r.asset} (hubctl asset block, to block it)`] : []),
                            `  from     ${r.reporter ?? (r.closedAt ? '(deleted)' : '(not signed in)')}`,
                            `  reply to ${r.contact ? plain(r.contact) : r.closedAt ? '(deleted)' : '(none given)'}`,
                            '',
                            r.details ? plain(r.details) : '(deleted when it was closed)',
                        ].join('\n')
                    );
                    return;
                }
                if ('close' === what) {
                    console.log(line(reports.close(id(), options.outcome ?? '')));
                    return;
                }
                throw new HubError('usage', `Unknown abuse command "${what}"\n\n${Usage}`);
            }
            case 'usage': {
                const days = Number(options.days ?? 14);
                const { hub, bbses } = new UsageTrends(registry).days(
                    Number.isInteger(days) && days > 0 ? days : 14
                );
                if (options.json) {
                    console.log(JSON.stringify({ hub, bbses }, null, 2));
                    return;
                }
                if (!hub.length && !bbses.length) {
                    console.log('Nothing counted yet: usage is counted while the control plane runs.');
                    return;
                }
                console.log(
                    'day         BBSes (active, most connected)  people (shown, signed in)  map  chat  reports  blocks'
                );
                for (const d of hub) {
                    console.log(
                        `${d.day}  ${`${d.bbsRegistered} (${d.bbsActive}, ${d.bbsConnectedPeak})`.padEnd(31)} ` +
                            `${`${d.people} (${d.presenceOn}, ${d.signedIn})`.padEnd(26)} ` +
                            `${String(d.livePeak).padEnd(4)} ${String(d.chatPeak).padEnd(5)} ` +
                            `${String(d.reports).padEnd(8)} ${d.blocks}`
                    );
                }
                console.log(
                    '\nday         BBS                      connected  in          out         most connections'
                );
                for (const b of bbses) {
                    const hours = (b.connectedSeconds / 3600).toFixed(1);
                    console.log(
                        `${b.day}  ${b.bbs.padEnd(24)} ${`${hours} h`.padEnd(10)} ${sizeText(b.bytesIn).padEnd(11)} ` +
                            `${sizeText(b.bytesOut).padEnd(11)} ${b.connsPeak}`
                    );
                }
                return;
            }
            case 'observed': {
                const observed = new ObservedStatus(
                    registry,
                    new HubAccount(registry.db, config),
                    { nsidPrefix: config.directory.nsidPrefix, settleMs: 0 },
                    () => undefined
                );
                if ('drop-drafts' === positional[1]) {
                    const dryRun = 'true' === options['dry-run'];
                    const subjects = await observed.dropDrafts(dryRun);
                    console.log(
                        0 === subjects.length
                            ? 'Nothing published under the draft names.'
                            : dryRun
                              ? `${subjects.length} records under the draft names (without --dry-run, they are deleted).`
                              : `Deleted ${subjects.length} records under the draft names. Restart the hub, then connect its account again (hub-account connect).`
                    );
                    return;
                }
                const rows = observed.report();
                if (!rows.length) {
                    console.log('No BBS has a DID set, so there is nothing to publish.');
                }
                for (const { observation: o, published: p } of rows) {
                    const now = `${o.connected ? 'connected' : 'disconnected'} since ${o.since}`;
                    const was = p
                        ? `published ${p.connected ? 'connected' : 'disconnected'} at ${p.published_at}`
                        : 'not published';
                    console.log(`${o.name.padEnd(24)} ${now}; ${was}`);
                }
                return;
            }
            case 'group': {
                const moderation = new Moderation(registry.db);
                const groups = new Groups({
                    db: registry.db,
                    config,
                    log: (action, subject, detail) => moderation.log(action, subject, detail),
                });
                const what = positional[1];
                const at = atClient(fetchPublicJson, config.directory.relay);
                const toDids = async (who: string[]) => {
                    if (!who.length) {
                        throw new HubError('usage', `Name someone: @handles or DIDs

${Usage}`);
                    }
                    const out: string[] = [];
                    for (const w of who) {
                        out.push(isDid(w) ? w : await at.resolveHandle(w.replace(/^@/, '')));
                    }
                    return out;
                };
                if (!what || 'list' === what) {
                    const all = groups.list();
                    if (!all.length) {
                        console.log('No groups yet: hubctl group add NAME @handle ...');
                    }
                    for (const g of all) {
                        console.log(`${g.name.padEnd(24)} ${String(g.members).padStart(3)} ${1 === g.members ? 'person' : 'people'}${g.note ? `  ${plain(g.note)}` : ''}`);
                    }
                    return;
                }
                if ('show' === what) {
                    const name = need(positional, 2, 'NAME');
                    const members = groups.members(name);
                    const info = groups.list().find(g => g.name === name);
                    console.log(`group:${name}${info?.note ? `  ${plain(info.note)}` : ''}`);
                    for (const m of members) {
                        console.log(`  ${m.did}${m.handle ? `  @${plain(m.handle)}` : ''}  (added ${m.addedAt.slice(0, 10)})`);
                    }
                    if (!members.length) {
                        console.log('  (no one)');
                    }
                    return;
                }
                if ('add' === what) {
                    const name = need(positional, 2, 'NAME');
                    const dids = await toDids(positional.slice(3));
                    const added = groups.add(name, dids, options.note);
                    console.log(`group:${name}: ${added} added (${groups.members(name).length} in all).`);
                    return;
                }
                if ('remove' === what) {
                    const name = need(positional, 2, 'NAME');
                    const dids = await toDids(positional.slice(3));
                    const removed = groups.remove(name, dids);
                    console.log(`group:${name}: ${removed} removed (${groups.members(name).length} left).`);
                    return;
                }
                if ('delete' === what) {
                    const name = need(positional, 2, 'NAME');
                    groups.delete(name);
                    console.log(`group:${name} deleted.`);
                    return;
                }
                if ('check' === what) {
                    const [set] = await resolveSets([need(positional, 2, 'SET')], h => at.resolveHandle(h));
                    const who = need(positional, 3, 'WHO');
                    let person: GroupPerson;
                    if (who.includes('@') && !who.startsWith('@')) {
                        const i = who.lastIndexOf('@');
                        person = { did: null, user: who.slice(0, i), bbs: who.slice(i + 1).toLowerCase() };
                    } else {
                        const [did] = await toDids([who]);
                        person = { did: did as string };
                        if (set?.when.accountDays && person.did && !groups.accountCreated(person.did)) {
                            await groups.learnAccounts(d => at.accountCreated(d));
                        }
                    }
                    const yes = groups.inSet(person, set as GroupSet);
                    console.log(`${who} is ${yes ? '' : 'not '}in ${formatSet(set as GroupSet)}`);
                    return;
                }
                throw new HubError('usage', `Unknown group command "${what}"

${Usage}`);
            }
            case 'world': {
                //  boards' rooms: as the running hub last saved them; what
                //  the admin says, the running hub does (its log says)
                const moderation = new Moderation(registry.db);
                const what = need(positional, 1, 'rooms, approve, refuse, suspend, restore, door, places, export, import, apply, things, history, revert, owners, builders, moderators or offers');
                const store = new WorldStore(registry.db);
                const restart = 'Restart the hub to use them: sudo systemctl restart hub-control';
                if ('owners' === what || 'builders' === what || 'moderators' === what) {
                    const place = need(positional, 2, 'PLACE');
                    const rights = new BuildRights({ store, config, inAny: () => false, isAdmin: () => false });
                    const now = rights.hubPlace(place);
                    if (!now) {
                        throw new HubError('usage', `${place} isn't one of the hub's places: hubctl world places lists them`);
                    }
                    const field = 'owners' === what ? 'owners' : 'moderators' === what ? 'mods' : 'build';
                    if (positional.length <= 3) {
                        const sets = now[field];
                        console.log(sets.length ? sets.join('\n') : `${place} has no ${what}${'owners' === what ? ': only the hub\'s admins own it' : ''}.`);
                        return;
                    }
                    const at = atClient(fetchPublicJson, config.directory.relay);
                    const given = setsFromText(positional.slice(3).join(' '));
                    const sets = (await resolveSets(given, h => at.resolveHandle(h))).map(formatSet);
                    const changed =
                        'owners' === what
                            ? rights.setOwners(place, sets, 'hubctl')
                            : 'moderators' === what
                              ? rights.setModerators(place, sets, 'hubctl')
                              : rights.setBuilders(place, sets, 'hubctl');
                    console.log(
                        changed
                            ? `${place}'s ${what}: ${sets.length ? sets.join(', ') : 'none'}. Used at once.`
                            : `${place}'s ${what} were that already.`
                    );
                    return;
                }
                //  the nodes that may offer things in a place (resource_node.md §1.2)
                if ('offers' === what) {
                    const place = need(positional, 2, 'PLACE');
                    const p = (store.rawPlaces() as { id?: string; offers?: unknown }[]).find(x => x.id === place);
                    if (!p) {
                        throw new HubError('usage', `${place} isn't one of the hub's places: hubctl world places lists them`);
                    }
                    if (positional.length <= 3) {
                        const o = p.offers;
                        console.log('any' === o ? 'Any node may offer things there.' : Array.isArray(o) && o.length ? (o as string[]).join('\n') : `No node may offer things in ${place}.`);
                        return;
                    }
                    const words = positional.slice(3).map(w => w.toLowerCase());
                    const value = 'any' === words[0] ? 'any' : 'none' === words[0] ? undefined : words;
                    const changed = store.setPlaceSetting(config, place, 'offers', value, 'hubctl', `offers: ${words.join(' ')}`);
                    console.log(changed ? `${place}: ${'any' === value ? 'any node' : value ? value.join(', ') : 'no node'} may offer things there. Used at once.` : `${place}'s offers were that already.`);
                    return;
                }
                if ('places' === what) {
                    const raw = store.rawPlaces() as { id?: string; title?: string }[];
                    if (!raw.length) {
                        console.log("The world store has no places yet: the hub takes hub.json's space.places into it when it next starts.");
                    }
                    raw.forEach((p, i) => console.log(`${p.id}  ${plain(p.title ?? '')}${0 === i ? '  (the entryway)' : ''}`));
                    return;
                }
                if ('export' === what) {
                    const text = JSON.stringify(store.rawPlaces(), null, 4) + '\n';
                    if (positional[2]) {
                        writeFileSync(positional[2], text);
                        console.log(`Wrote the hub's ${store.rawPlaces().length} places to ${positional[2]}.`);
                    } else {
                        process.stdout.write(text);
                    }
                    return;
                }
                if ('import' === what) {
                    const path = need(positional, 2, 'FILE');
                    let raw: unknown;
                    try {
                        raw = JSON.parse(readFileSync(path, 'utf8'));
                    } catch (e) {
                        throw new HubError('usage', `Can't read ${path} as JSON: ${(e as Error).message}`);
                    }
                    if (!Array.isArray(raw)) {
                        throw new HubError('usage', `${path} must hold a list of places, as space.places did`);
                    }
                    const done = store.importPlaces(config, raw, 'hubctl', `imported from ${path}`);
                    const said = [
                        done.added.length ? `added ${done.added.join(', ')}` : '',
                        done.changed.length ? `changed ${done.changed.join(', ')}` : '',
                        done.removed.length ? `removed ${done.removed.join(', ')}` : '',
                    ].filter(Boolean);
                    console.log(said.length ? `${said.join('; ')}. ${restart}` : 'Nothing changed.');
                    return;
                }
                if ('apply' === what) {
                    //  building as the hub, from a file of edits (step 10f)
                    const path = need(positional, 2, 'FILE');
                    let file: unknown;
                    try {
                        file = JSON.parse(readFileSync(path, 'utf8'));
                    } catch (e) {
                        throw new HubError('usage', `Can't read ${path} as JSON: ${(e as Error).message}`);
                    }
                    const edits = (file as { edits?: unknown })?.edits;
                    if (!Array.isArray(edits) || edits.some(x => !x || 'object' !== typeof x)) {
                        throw new HubError('usage', `${path} must hold { "edits": [ ... ] }, each an edit as the map sends`);
                    }
                    const world = new World(store.configFor(config));
                    world.later = (_ms, fn) => fn();
                    const rights = new BuildRights({ store, config, inAny: () => false, isAdmin: did => did === HubActor });
                    //  the hub's library, for edits that choose a look from it
                    const building = new Building({ config, store, rights, world, strings: Strings.fromDir(LocalesDir), later: (_ms, fn) => fn(), arcade: new Arcade([new HubServer(loadHubGames(new ViewPackages({}), addedGames(config.database)))]), ...libraryOf(hubLooksOf(config)) });
                    const done = await applyEdits(building, edits as Record<string, unknown>[]);
                    for (const line of done.said) {
                        console.log(plain(line));
                    }
                    if (done.refused) {
                        throw new HubError('usage', `${done.done} of ${edits.length} edits made; then ${done.refused}${done.places ? `. ${restart}` : ''}`);
                    }
                    console.log(`All ${edits.length} edits made.${done.places ? ` ${restart}` : ' The running hub shows them at once.'}`);
                    return;
                }
                if ('things' === what) {
                    const list = store.instances(positional[2]);
                    if (!list.length) {
                        console.log(positional[2] ? `Nothing is placed in ${positional[2]}.` : 'Nothing is placed yet.');
                    }
                    for (const i of list) {
                        console.log(`${i.id}  ${i.place}  ${String(i.data.kind ?? '')}  ${plain(i.type)}${i.key ? `  (${plain(i.key)})` : ''}`);
                    }
                    return;
                }
                if ('history' === what) {
                    const place = need(positional, 2, 'PLACE');
                    const versions = store.history(place);
                    if (!versions.length) {
                        console.log(`${place} has no versions.`);
                    }
                    for (const v of versions) {
                        console.log(`${v.version}  ${v.at}  ${plain(v.by)}  ${plain(v.note)}`);
                    }
                    return;
                }
                if ('revert' === what) {
                    const place = need(positional, 2, 'PLACE');
                    const version = Number(need(positional, 3, 'VERSION'));
                    if (!Number.isInteger(version) || version < 1) {
                        throw new HubError('usage', 'A version is a number, from hubctl world history');
                    }
                    const why = store.revert(config, place, version, 'hubctl');
                    if (why) {
                        throw new HubError('usage', why);
                    }
                    console.log(`${place} is back as it was at version ${version}. ${restart}`);
                    return;
                }
                const file = join(dirname(config.database), 'board-places.json');
                const saved = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) as {
                    rooms?: Record<string, { id: string; title: string; door: string | null; exits: { name: string; to: string }[] }[]>;
                    status?: Record<string, { status: string }>;
                    doors?: Record<string, string>;
                    approved?: Record<string, unknown>;
                };
                const rooms = Object.entries(saved.rooms ?? {}).flatMap(([bbs, list]) => list.map(r => ({ bbs, ...r, place: `${bbs}.${r.id}` })));
                const access = new Access(registry.db);
                if ('rooms' === what) {
                    if (!rooms.length) {
                        const allowed = [
                            ...new Set([
                                ...Object.keys(config.space.boardPlaces),
                                ...access.grants().filter(g => g.what.startsWith('rooms')).map(g => g.bbs),
                            ]),
                        ];
                        console.log(
                            allowed.length
                                ? `No rooms yet from ${allowed.join(', ')}.`
                                : 'No board may add rooms: space.boardPlaces names those that may, beside those granted rooms on request.'
                        );
                    }
                    for (const r of rooms) {
                        const status = saved.status?.[r.place]?.status ?? 'waiting';
                        const setting = roomSettingOf(config, r.bbs, w => access.has(r.bbs, w));
                        console.log(
                            `${r.place}  ${status}  ${plain(r.title)}` +
                                ('waiting' === status && saved.approved?.[r.place] ? '\n    a change to a room let open: its last version is shown meanwhile' : '') +
                                (r.door
                                    ? `\n    the way in: "${plain(r.door)}" in ${storeDoors(store).get(r.bbs) ?? saved.doors?.[r.bbs] ?? 'the entryway'}`
                                    : '') +
                                (r.exits.length ? `\n    exits: ${r.exits.map(e => `${plain(e.name)} to ${e.to}`).join(', ')}` : '') +
                                (setting ? '' : `\n    (${r.bbs} may no longer add rooms: not shown)`)
                        );
                    }
                    return;
                }
                if (['approve', 'refuse', 'suspend', 'restore'].includes(what)) {
                    const said = need(positional, 2, 'ROOM');
                    if (!rooms.some(r => r.place === said)) {
                        throw new HubError('usage', `No room ${said}: hubctl world rooms lists them, as BOARD.ID`);
                    }
                    moderation.log('room-say', said, what);
                    console.log(`Asked the running hub to ${what} ${said}; its log says whether it did.`);
                    return;
                }
                if ('door' === what) {
                    const bbs = need(positional, 2, 'BOARD');
                    const place = need(positional, 3, 'PLACE');
                    //  a board's rooms, or a MUD's entrance (build_headed_leaves.md)
                    if (!rooms.some(r => r.bbs === bbs) && !registry.entrance(bbs)) {
                        throw new HubError('usage', `${bbs} has no rooms: hubctl world rooms lists them`);
                    }
                    if (!PlaceIdRe.test(place)) {
                        throw new HubError('usage', 'A place is named by its id, as in space.places');
                    }
                    moderation.log('room-door', bbs, 'entry' === place ? '' : place);
                    console.log(`Asked the running hub to move ${bbs}'s door to ${place}; its log says whether it did.`);
                    return;
                }
                throw new HubError('usage', `Unknown world command "${what}"\n\n${Usage}`);
            }
            case 'space': {
                const moderation = new Moderation(registry.db);
                //  Resonite's words (H48) for the older ones
                const said = need(positional, 1, 'users, kick, ban, unban, bans, silence, unsilence, respawn, role, move, reports, report, close or log');
                const what = ({ ban: 'block', bans: 'blocks' } as Record<string, string>)[said] ?? said;
                //  someone with an account, by DID or by an @handle that signed in here
                const didOf = (text: string): string => {
                    if (isDid(text)) {
                        return text;
                    }
                    const did = /^@?[a-z0-9.-]+\.[a-z][a-z0-9-]*$/i.test(text) ? new Profiles(registry.db).didOfHandle(text) : null;
                    if (!did) {
                        throw new HubError('usage', `Name them by DID, or by an @handle that has signed in here: ${text} isn't one`);
                    }
                    return did;
                };
                if ('users' === what) {
                    //  as the running hub last wrote it (space_now.ts)
                    const file = join(dirname(config.database), SpaceNowFile);
                    const now = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as SpaceNow) : null;
                    if (!now) {
                        console.log("The running hub hasn't said who is in the space (is the common space on?).");
                        return;
                    }
                    console.log(`${now.people.length} in the space, as of ${now.at}`);
                    for (const p of now.people) {
                        console.log(`  ${plain(p.label).padEnd(32)} ${p.did}  in ${plain(p.place)}`);
                    }
                    return;
                }
                if ('kick' === what || 'respawn' === what) {
                    const did = didOf(need(positional, 2, 'WHO'));
                    moderation.log(`${what}-asked`, did);
                    console.log(`Asked the running hub to ${'kick' === what ? 'send' : 'respawn'} ${did}${'kick' === what ? ' to the entryway' : ''}; its log says whether it did.`);
                    return;
                }
                //  a spectator, who may look and play but not build, or a guest
                //  again (H48 step 6, Resonite's roles)
                if ('role' === what) {
                    const did = didOf(need(positional, 2, 'WHO'));
                    const role = need(positional, 3, 'spectator or guest');
                    const bans = new BuildBans(registry.db);
                    if ('guest' === role) {
                        const on = bans.active(did).filter(b => 'hub' === b.scope);
                        on.forEach(b => bans.lift(b.id));
                        moderation.log('guest', did, 'may build again, by the admin');
                        console.log(on.length ? `${did} may build again.` : `${did} wasn't a spectator on the hub.`);
                        return;
                    }
                    if ('spectator' !== role) {
                        throw new HubError('usage', 'A role on the whole hub is spectator or guest (builder and moderator are a place\'s: hubctl world builders, world moderators)');
                    }
                    const b = bans.ban(did, 'hub', {}, { did: config.admins.root ?? 'hubctl', label: "the hub's admin" }, parseDuration(options.for ?? 'forever'), options.reason ?? '');
                    moderation.log('spectator', did, `hub${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}`);
                    console.log(`#${b.id}  ${did} may look and play, not build${b.until ? `, until ${b.until}` : ', for good'}.`);
                    return;
                }
                if ('silence' === what || 'unsilence' === what) {
                    const did = didOf(need(positional, 2, 'WHO'));
                    const bans = new SoundBans(registry.db);
                    const soft = new PlaceBans(registry.db, 'soft');
                    if ('unsilence' === what) {
                        const on = bans.active(did).filter(b => 'hub' === b.scope);
                        const softly = soft.active(did);
                        softly.forEach(b => soft.lift(b.id));
                        if (!on.length && !softly.length) {
                            console.log("Their sound isn't off on the hub.");
                            return;
                        }
                        on.forEach(b => bans.lift(b.id));
                        moderation.log('sound-unban', did, 'hub');
                        console.log(`${did} can be heard on the hub again.`);
                        return;
                    }
                    //  --soft: starts silenced in each place, its moderators
                    //  letting them be heard there (H48 step 6)
                    const b = (options.soft ? soft : bans).ban(
                        did,
                        'hub',
                        {},
                        { did: config.admins.root ?? 'hubctl', label: "the hub's admin" },
                        parseDuration(options.for ?? 'forever'),
                        options.reason ?? ''
                    );
                    moderation.log('sound-ban', did, `hub${b.until ? ` until ${b.until}` : ''}${b.reason ? `: ${b.reason}` : ''}`);
                    console.log(`#${b.id}  ${did}${options.soft ? ' starts silenced in each place' : "'s sound is off on the hub"}${b.until ? ` until ${b.until}` : ', for good'}.`);
                    return;
                }
                const id = (): number => {
                    const n = Number(need(positional, 2, 'ID'));
                    if (!Number.isInteger(n) || n < 1) {
                        throw new HubError('usage', 'An ID is a whole number');
                    }
                    return n;
                };
                if ('mobs' === what || 'send-home' === what) {
                    //  mobs (build_mobs.md §5): as the running hub last
                    //  saved them
                    const dir = join(dirname(config.database), 'board-objects');
                    const readJson = <T>(path: string, empty: T): T =>
                        existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : empty;
                    const mobs = readJson<KeptObject[]>(join(dir, 'objects.json'), []).filter(o => !!o.mob);
                    const where = readJson<Record<string, { at: { place: string; near: string | null } | null; following?: boolean }>>(
                        join(dir, 'running', 'mobs.json'),
                        {}
                    );
                    if ('mobs' === what) {
                        if (!mobs.length) {
                            console.log('No mobs: no board publishes an object with a mob the hub takes.');
                        }
                        for (const o of mobs) {
                            const at = where[mobId(o)]?.at;
                            const keeper = registry.get(o.bbs)?.sysopDid ?? '(no sysop)';
                            console.log(
                                `${o.bbs}/${o.rkey}  ${plain(o.title)}: ${at ? `in ${at.place}${at.near ? `, by ${at.near}` : ''}` : 'not in the world'}` +
                                    `${where[mobId(o)]?.following ? ', following its keeper' : ''}\n` +
                                    `    home ${o.mob!.home}, roams ${'any' === o.mob!.roams ? 'anywhere' : o.mob!.roams.join(', ')}; ` +
                                    ('hub' === o.bbs
                                        ? "kept by the hub itself (hub.json's space.mobs), its admins answering for it"
                                        : `kept by ${o.bbs} (sysop ${keeper}), run by the hub under ${o.bbs}'s grant`)
                            );
                        }
                        return;
                    }
                    const said = need(positional, 2, 'MOB');
                    const o = mobs.find(m => `${m.bbs}/${m.rkey}` === said || mobId(m) === said);
                    if (!o) {
                        throw new HubError('usage', `No mob ${said}: hubctl space mobs lists them, as BOARD/RKEY`);
                    }
                    moderation.log('mob-home', mobId(o), `${o.bbs}'s ${o.title}`);
                    console.log(`Asked the running hub to send ${o.bbs}'s ${plain(o.title)} home; its log says whether it did.`);
                    return;
                }
                if ('move' === what) {
                    //  someone in the world (H23): to a place, or near
                    //  something in theirs; the running hub does it
                    const did = need(positional, 2, 'DID');
                    if (!isDid(did)) {
                        throw new HubError('usage', 'Name who to move by their DID');
                    }
                    const place = positional[3] ?? null;
                    if (place && !PlaceIdRe.test(place)) {
                        throw new HubError('usage', 'A place is named by its id, as in space.places');
                    }
                    moderation.requestMove(did, place, options.near ?? null);
                    console.log(`Asked the running hub to move ${did}${place ? ` to ${place}` : ''}; its log says whether it did.`);
                    return;
                }
                //  a DID, user@bbs or *@bbs, or an @handle that signed in here
                const subjectOf = (text: string): string => {
                    try {
                        return parseSubject(text);
                    } catch (e) {
                        //  not a handle either: what parseSubject said
                        if (!/^@?[^@\s]+\.[^@\s]+$/.test(text)) {
                            throw e;
                        }
                        return didOf(text);
                    }
                };
                if ('block' === what) {
                    const subject = subjectOf(need(positional, 2, 'WHO'));
                    const block = moderation.block(subject, options.room || options.chat ? 'room' : 'space', {
                        forMs: parseDuration(options.for ?? 'forever'),
                        reason: options.reason ?? '',
                    });
                    console.log(describeBlock(block));
                    return;
                }
                if ('unblock' === what || 'unban' === what) {
                    const given = need(positional, 2, 'WHO or ID');
                    if (/^\d+$/.test(given)) {
                        console.log(describeBlock(moderation.unblock(id())));
                        return;
                    }
                    const subject = subjectOf(given);
                    const scope = options.chat || options.room ? 'room' : null;
                    const on = moderation.blocks().filter(b => b.subject === subject && (!scope || b.scope === scope));
                    if (!on.length) {
                        console.log(`No ban in force on ${describeSubject(subject)}.`);
                        return;
                    }
                    on.forEach(b => console.log(describeBlock(moderation.unblock(b.id))));
                    return;
                }
                if ('blocks' === what) {
                    const all = moderation.blocks(!!options.all);
                    if (!all.length) {
                        console.log('No bans.');
                    }
                    all.forEach(b => console.log(describeBlock(b)));
                    const sound = new SoundBans(registry.db).active().filter(b => 'hub' === b.scope);
                    if (sound.length) {
                        console.log("Sound off on the hub (space unsilence WHO):");
                        sound.forEach(b =>
                            console.log(`  ${b.subject}  by ${plain(b.by)}${b.until ? ` until ${b.until}` : ', for good'}${b.reason ? `  "${plain(b.reason)}"` : ''}`)
                        );
                    }
                    return;
                }
                const profiles = new Profiles(registry.db);
                const who = (did: string | null, nick: string) =>
                    did ? (profiles.get(did)?.handle ? `@${profiles.get(did)?.handle}` : did) : `${plain(nick)} (unverified)`;
                if ('reports' === what) {
                    const all = moderation.reports(!!options.all);
                    if (!all.length) {
                        console.log('No reports.');
                    }
                    for (const r of all) {
                        console.log(
                            `#${r.id}  ${r.createdAt}  about ${plain(r.label)}  from ${who(r.reporter.startsWith('did:') ? r.reporter : null, r.reporter)}` +
                                `${r.place ? `  in ${r.place}` : ''}${r.closedAt ? '  (closed)' : ''}`
                        );
                    }
                    return;
                }
                if ('report' === what) {
                    const r = moderation.mustGetReport(id());
                    console.log(
                        [
                            `Report #${r.id}, ${r.createdAt}${r.closedAt ? `, closed ${r.closedAt}: ${plain(r.outcome ?? '')}` : ''}`,
                            `  about   ${plain(r.label)}`,
                            ...(r.place ? [`  where   ${r.place}${r.board ? ` (${r.board}'s room; ${r.person === `person:${registry.get(r.board)?.sysopDid}` ? 'about its sysop, so for the admins alone' : 'its sysop sees this report, not who made it'})` : ''}`] : []),
                            `  block   ${r.subject ? describeSubject(r.subject) : '(the hub could not tell)'}` +
                                `${r.person.startsWith('person:via:') ? '  (a BBS says this is them; they never confirmed it)' : ''}`,
                            `  from    ${r.reporter.startsWith('did:') ? who(r.reporter, '') : plain(r.reporter)}`,
                            `  note    ${plain(r.note)}`,
                            r.messages.length ? '  said in the room before it:' : '  nothing was said in the room before it',
                            ...r.messages.map(m => `    ${m.time.slice(11, 19)}  ${who(m.did, m.nick)}: ${plain(m.text)}`),
                        ].join('\n')
                    );
                    return;
                }
                if ('close' === what) {
                    const r = moderation.closeReport(id(), options.outcome ?? '');
                    console.log(`Closed report #${r.id}.`);
                    return;
                }
                if ('log' === what) {
                    const limit = Number(options.limit ?? 50);
                    for (const e of moderation.history(Number.isInteger(limit) && limit > 0 ? limit : 50)) {
                        console.log(
                            `${e.at}  ${e.action.padEnd(12)} ${describeSubject(e.subject)}  ${plain(e.detail)}${e.actor ? `  (by ${plain(e.actor)})` : ''}`
                        );
                    }
                    return;
                }
                throw new HubError('usage', `Unknown space command "${what}"\n\n${Usage}`);
            }
            default:
                throw new HubError('usage', `Unknown command "${command}"\n\n${Usage}`);
        }
    } finally {
        registry.close();
    }
}

if (import.meta.main) {
    run(process.argv.slice(2)).catch(e => {
        if (e instanceof HubError) {
            console.error(e.message);
            process.exit(1);
        }
        throw e;
    });
}
