//  Runs the control plane: node src/main.ts [config.json]

import { HubGalleries } from './library_import.ts';
import { AccountStatuses, checkAccounts } from './account_status.ts';
import { Groups } from './groups.ts';
import { dirname, join } from 'node:path';
import { Chat, ChatSecretEnv, MinChatSecret } from './chat.ts';
import { FrpsAdminPasswordEnv, loadConfig } from './config.ts';
import { HubAccount } from './hub_account.ts';
import { checkTunnels, ObservedStatus, type TunnelCheck } from './observed.ts';
import { Usage } from './usage.ts';
import { Registry } from './registry.ts';
import { createControlServer } from './server.ts';
import { SignIn } from './signin.ts';
import { isPublicClient } from './oauth_client.ts';
import { createSite } from './site.ts';
import { loadWebTerm } from './webterm.ts';
import { AssetBlocks } from './asset_blocks.ts';
import { Pictures } from './pictures.ts';
import { Orbits } from './orbits.ts';
import { Epic } from './epic.ts';
import { MemberAssets } from './member_assets.ts';
import { AssetLibrary } from './assets.ts';
import { BoardArt } from './board_art.ts';
import { BoardFiles } from './board_files.ts';
import { storeDoors, WorldStore } from './world_store.ts';
import { HubLooks, lookLimits, WorldLooks } from './looks.ts';
import { HubCuts } from './hub_cuts.ts';
import { ModelChecks } from './model_check.ts';
import { LookPreviews } from './look_preview.ts';
import { BoardManifests } from './board_manifests.ts';
import { BoardModels } from './board_models.ts';
import { BoardObjects } from './board_objects.ts';
import { BoardPlaces } from './board_places.ts';
import { ComputeGrants } from './compute_grants.ts';
import { AdminNotices, hubChat } from './admin_notices.ts';
import { Access, takesMudClients } from './access.ts';
import { LiveObjects } from './live_objects.ts';
import { atClient } from './atproto.ts';
import { Directory } from './directory.ts';
import { followStream, type RecordKind } from './jetstream.ts';
import { fetchPublicJson, type FetchReply } from './net.ts';
import { readFileSync, statSync } from 'node:fs';
import { MudGate } from './mud_gate.ts';
import { NodeFiles } from './node_files.ts';
import { NodeFileWatch } from './node_file_watch.ts';
import { MudKeys } from './mud_keys.ts';
import { MinVoiceSecret, Voice, VoiceKeyEnv, VoiceSecretEnv } from './voice.ts';
import { VoiceWords } from './voice_words.ts';

const config = loadConfig(process.argv[2] ?? process.env.HUB_CONFIG);
const registry = new Registry(config.database, { ...config.registration, maxNodesPerPerson: config.nodes.maxPerPerson });
//  the world store (H36 step 1): the hub's places and what's placed in them
const worldStore = new WorldStore(registry.db);
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

//  what boards were granted on request (access.ts), beside hub.json's:
//  read again every half minute, so hubctl's decisions reach the hub
const access = new Access(registry.db);
//  players' keys for the MUD gate (mud_keys.ts)
const mudKeys = new MudKeys(registry.db);
//  a MUD of its own takes them by being one (build_headed_leaves.md)
const mudClients = (bbs: string) =>
    (config.mudClients.enabled && 'mud' === registry.getLeaf(bbs)?.kind) ||
    takesMudClients(config, bbs, what => access.has(bbs, what));
const server = createControlServer({ config, registry, log, mudClients });
server.listen(config.control.port, config.control.host, () => {
    log(`hub control for ${config.domain} on ${config.control.host}:${config.control.port}`);
});

const webterm = config.webTerminal.root
    ? loadWebTerm(config.webTerminal.root, config.webTerminal.digest || undefined)
    : null;
if (webterm) {
    log(`web terminal from ${config.webTerminal.root}, fingerprint ${webterm.digest}`);
}
const at = atClient(fetchPublicJson, config.directory.relay);
const directory = config.directory.enabled ? new Directory(registry, config) : null;
//  sets of people, for permissions that name people (groups.ts): the
//  accounts' ages asked about are looked up in the background
const groups = new Groups({ db: registry.db, config });
setInterval(() => {
    void groups.learnAccounts(did => at.accountCreated(did)).catch(e => log(`groups: ${(e as Error).message}`));
    //  and the Bluesky lists asked about (stage 2)
    void groups.learnLists(at).catch(e => log(`groups: ${(e as Error).message}`));
}, 60_000).unref();
let stream: { stop(): void } | null = null;
//  The readers of boards' records, each with the kinds of record it reads:
//  a change the stream brings goes to that kind's readers only (an account
//  becoming active or not, to all of them)
const readers: { kinds: RecordKind[]; changed: (did: string) => void }[] = [];
const recordsChanged = (did: string, kind?: RecordKind) => {
    for (const r of readers) {
        if (!kind || r.kinds.includes(kind)) {
            r.changed(did);
        }
    }
};
//  accounts not active (account_status.ts): nothing of theirs is shown, and
//  what the hub took of them is let go
const statuses = new AccountStatuses(registry.db);
const accountChanged = (did: string, active: boolean, status: string | null) => {
    if (!statuses.concerns(did) || !statuses.set(did, active, status)) {
        return;
    }
    log(`accounts: ${did} is ${active ? 'active again' : `not active (${status ?? 'no reason given'})`}`);
    if ('deleted' === status) {
        directory?.deleteListing(did);
    }
    //  its art, models, objects and rooms are read again: let go, or taken back
    recordsChanged(did);
};
if (directory) {
    directory.statuses = statuses;
    //  sweep at first start, after a long time away (longer than the stream
    //  keeps), and daily; the stream brings changes in between
    const dayMs = 24 * 60 * 60 * 1000;
    const lastSweep = Date.parse(directory.getState('lastSweep') ?? '') || 0;
    //  when the last event it saw happened (a cursor from before Jetstream
    //  v2 was that time, in microseconds)
    const cursor = Number(directory.getState('cursor') ?? 0);
    const lastEvent = Date.parse(directory.getState('cursorAt') ?? '') || (cursor >= 1e15 ? cursor / 1000 : 0);
    const sweep = () =>
        directory.sweep(at, log).catch(e => log(`directory: sweep failed: ${(e as Error).message}`));
    if (Date.now() - lastSweep > dayMs || Date.now() - lastEvent > 12 * 60 * 60 * 1000) {
        log('directory: sweeping the network in the background');
        void sweep();
    }
    setInterval(sweep, dayMs).unref();
    stream = followStream(
        directory,
        log,
        (did, kind) => recordsChanged(did, kind),
        accountChanged,
        () => statuses.concerned(),
        () => void sweep()
    );
    //  ask the accounts' hosts hourly too, in case the stream missed a change:
    //  every account the hub holds anything of
    const askHosts = () => {
        void checkAccounts(at, statuses.concerned(), accountChanged).catch(e => log(`accounts: ${(e as Error).message}`));
    };
    setTimeout(askHosts, 60_000).unref();
    setInterval(askHosts, 60 * 60_000).unref();
}

//  observed status (H6): check the tunnels, then publish what changed
const account = new HubAccount(registry.db, config);
const observed = config.observedStatus.enabled
    ? new ObservedStatus(
          registry,
          account,
          {
              nsidPrefix: config.directory.nsidPrefix,
              settleMs: config.observedStatus.settleSeconds * 1000,
          },
          log
      )
    : null;
const adminPassword = process.env[FrpsAdminPasswordEnv] ?? '';
if (!adminPassword) {
    log(`tunnels: ${FrpsAdminPasswordEnv} isn't set, so the tunnel server's own view isn't checked`);
}
//  usage trends (H8), counted from the same check
const usage = new Usage(registry);
let tunnels: TunnelCheck | 'unchecked' = 'unchecked';
let checking = false;
const check = async () => {
    if (checking) {
        return;
    }
    checking = true;
    try {
        if (adminPassword) {
            tunnels = await checkTunnels(
                registry,
                {
                    port: config.tunnel.adminPort,
                    password: adminPassword,
                    onProxies: proxies => usage.traffic(proxies),
                    types: config.mudClients.enabled ? ['http', 'tcpmux'] : ['http'],
                },
                log
            );
        }
        try {
            usage.sample({ live: site.liveViewers(), chat: chat?.links.size ?? 0 });
        } catch (e) {
            log(`usage: ${(e as Error).message}`);
        }
        await observed?.publish();
    } catch (e) {
        log(`observed status: ${(e as Error).message}`);
    } finally {
        checking = false;
    }
};
const checkTimer = setInterval(check, config.observedStatus.intervalSeconds * 1000);

//  chat (H15), if it's on and has its secret
let chat: Chat | null = null;
if (config.space.chat.enabled) {
    const secret = process.env[ChatSecretEnv] ?? '';
    if (secret.length >= MinChatSecret) {
        chat = new Chat(config, secret, log);
    } else {
        log(`chat: off, because ${ChatSecretEnv} isn't set to ${MinChatSecret} characters or more`);
    }
}

//  voice in places (build_voice.md §2a), if it's on and has the voice
//  server's key
let voice: Voice | null = null;
let voiceWords: VoiceWords | null = null;
if (config.space.voice.enabled) {
    const key = process.env[VoiceKeyEnv] ?? '';
    const secret = process.env[VoiceSecretEnv] ?? '';
    if (key && secret.length >= MinVoiceSecret) {
        voice = new Voice(config, key, secret);
        log(`voice: on, at ${config.space.voice.url}`);
        //  what browsers write spoken lines with (build_voice.md §2b)
        voiceWords = new VoiceWords(join(dirname(config.database), 'voice'));
        const models = voiceWords.models();
        log(models.length ? `voice: spoken lines written with ${models.join(', ')}` : 'voice: no models installed for spoken lines (hubctl voice install)');
    } else {
        log(`voice: off, because ${VoiceKeyEnv} and ${VoiceSecretEnv} (${MinVoiceSecret} characters or more) aren't both set`);
    }
}

const signin = new SignIn(registry.db, config);
//  people's handles asked again at each start and once a day (signin.ts)
const recheckHandles = () =>
    void signin.recheckHandles().then(
        n => n && log(`sign-in: ${n} handle(s) changed since they were kept`),
        e => log(`sign-in: handles not rechecked: ${(e as Error).message}`)
    );
setTimeout(recheckHandles, 20_000).unref();
setInterval(recheckHandles, 24 * 60 * 60_000).unref();
if (isPublicClient(config)) {
    //  load (or make) the signing key now, so a problem shows at start
    signin.getClient().then(
        () => log(`public sign-in client: ${config.site.publicUrl}`),
        e => log(`public sign-in client failed: ${(e as Error).message}`)
    );
}
//  files the admin blocked (hubctl asset block): read again every half a
//  minute, so a block takes effect that soon, everywhere art is shown
const assetBlocks = new AssetBlocks(registry.db);
const blocked = (sha256: string) => assetBlocks.has(sha256);
setInterval(() => {
    if (assetBlocks.refresh()) {
        log(`assets: ${assetBlocks.list().length} file(s) blocked`);
    }
}, 30_000).unref();
//  the files boards serve for the hub to keep (build_board_manifest.md):
//  named in each board's manifest, fetched through its tunnel while it's
//  connected, kept under assets.boardFiles' limits; the readers below take
//  files from here before any blob
//  the hub's own looks (looks.ts): its default for each slot, and the
//  looks it offers people; set by its admin with hubctl
//  models from outside, checked off this thread
const modelChecks = new ModelChecks();
const hubLooks = new HubLooks(join(dirname(config.database), 'hub-looks'), () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets));
const boardFiles = new BoardFiles(join(dirname(config.database), 'board-files'), () => config.assets.boardFiles);
const boardManifests = new BoardManifests(
    {
        config,
        list: () => registry.list(),
        at: atClient(fetchPublicJson, config.directory.relay),
        linked: bbs => !!directory?.shown(bbs),
        refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
        //  files newly kept: the board's art, models and objects read again
        onKept: bbs => {
            if (bbs.bbsDid) {
                recordsChanged(bbs.bbsDid, 'asset');
            }
        },
        log,
    },
    boardFiles
);
{
    const read = () => void boardManifests.refresh().catch(e => log(`board files: ${(e as Error).message}`));
    setTimeout(read, 10_000).unref();
    setInterval(read, 60 * 60_000).unref();
    const take = () => void boardManifests.take().catch(e => log(`board files: ${(e as Error).message}`));
    setInterval(take, 60_000).unref();
    readers.push({ kinds: ['manifest'], changed: did => boardManifests.changed(did) });
}
//  which look each slot gets in the world: boards' own (from their
//  manifests, checked when first wanted) over the hub's
//  the hub's own lighter copies of models (build_asset_levels decision 10)
const hubCuts = new HubCuts(
    { fill: () => config.assets.levels.fill, budgets: () => config.assets.levels.budgets, log },
    join(dirname(config.database), 'hub-cuts')
);
const worldLooks = new WorldLooks(
    {
        hub: hubLooks,
        files: boardFiles,
        slotsOf: board => boardManifests.slotFiles(board),
        blocked,
        maxBytes: () => lookLimits(config.assets.boardFiles.maxBytes, config.assets.levels.budgets),
        cuts: hubCuts,
        ruledOut: (board, slot) => boardManifests.ruledOut(board, slot),
        log,
    },
    join(dirname(config.database), 'board-looks')
);
setInterval(() => worldLooks.prune(), 60 * 60_000).unref();
//  art the hub offers (assets spec, a first slice): checked as it loads
let art: AssetLibrary | null = null;
if (config.assets.library) {
    try {
        art = AssetLibrary.load(config.assets.library, log, blocked);
    } catch (e) {
        log(`assets: can't load ${config.assets.library}: ${(e as Error).message}`);
    }
}
//  BBSes' own splash screens, from those the hub takes them from (F21):
//  assets.boardArt, and boards granted art on request
let boardArt: BoardArt | null = null;
{
    try {
        boardArt = new BoardArt(
            {
                config,
                list: () => registry.list(),
                artOf: (bbs, kind) => directory?.forBbs(bbs)?.listing[kind] ?? null,
                log,
                at: atClient(fetchPublicJson, config.directory.relay),
                linked: bbs => !!directory?.shown(bbs),
                blocked,
                refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
                access,
                files: boardFiles,
            },
            join(dirname(config.database), 'board-art')
        );
        const take = () => void boardArt?.refresh().catch(e => log(`board art: ${(e as Error).message}`));
        setTimeout(take, 5_000).unref();
        setInterval(take, 60_000).unref();
        //  the art they publish from their accounts: as the stream says it
        //  changes, and hourly in case the stream missed something
        const read = () =>
            void boardArt?.refreshPieces().catch(e => log(`board art: ${(e as Error).message}`));
        setTimeout(read, 20_000).unref();
        setInterval(read, 60 * 60_000).unref();
        readers.push({ kinds: ['asset'], changed: did => boardArt?.piecesChanged(did) });
    } catch (e) {
        log(`board art: off: ${(e as Error).message}`);
    }
}
//  the 3D models they publish (build_3d_slice.md): only when turned on, and
//  from the same BBSes as their art
let boardModels: BoardModels | null = null;
if (config.assets.models.enabled) {
    try {
        boardModels = new BoardModels(
            {
                config,
                check: modelChecks.check,
                list: () => registry.list(),
                at: atClient(fetchPublicJson, config.directory.relay),
                linked: bbs => !!directory?.shown(bbs),
                blocked,
                refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
                log,
                access,
                files: boardFiles,
            },
            join(dirname(config.database), 'board-models')
        );
        const read = () => void boardModels?.refresh().catch(e => log(`board models: ${(e as Error).message}`));
        setTimeout(read, 30_000).unref();
        setInterval(read, 60 * 60_000).unref();
        readers.push({ kinds: ['asset'], changed: did => boardModels?.changed(did) });
    } catch (e) {
        log(`board models: off: ${(e as Error).message}`);
    }
}
//  live objects BBSes publish, and the hub running their programs (build
//  spec of the live object slice): only when compute is on
let liveObjects: LiveObjects | null = null;
//  a board's objects to read again, when its grants change
let objectsChanged: () => void = () => {};
//  a DM to the admins about what newly waits: programs and types boards'
//  objects name (where compute is on), boards' requests, and boards' files
//  the hub won't keep
const notices = new AdminNotices({
    config,
    requests: access,
    files: boardFiles,
    measures: boardManifests,
    chat: hubChat(account),
    resolveHandle: h => at.resolveHandle(h),
    log,
});
if (config.compute.enabled) {
    try {
        //  what boards may run, as the admin sets it (hubctl compute), over
        //  hub.json's: read again every half minute
        const grants = new ComputeGrants(registry.db, config.compute, Date.now, access);
        notices.deps.grants = grants;
        const boardObjects = new BoardObjects(
            {
                config,
                list: () => registry.list(),
                at: atClient(fetchPublicJson, config.directory.relay),
                linked: bbs => !!directory?.shown(bbs),
                blocked,
                refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
                log,
                grants,
                hubDid: `did:web:${config.domain}`,
                files: boardFiles,
            },
            join(dirname(config.database), 'board-objects')
        );
        liveObjects = new LiveObjects(
            {
                config,
                objects: boardObjects,
                fetch: (url, maxBytes) => fetchPublicJson(url, { reply: true, maxBytes }) as Promise<FetchReply>,
                log,
            },
            join(dirname(config.database), 'board-objects', 'running')
        );
        const read = () => void boardObjects.refresh().catch(e => log(`board objects: ${(e as Error).message}`));
        setTimeout(read, 30_000).unref();
        setInterval(read, 60 * 60_000).unref();
        setInterval(() => {
            const r = grants.refresh();
            if (r.changed) {
                log('live objects: the admin changed what boards may run');
            }
            //  something more let in: taken now, not at the hourly read
            if (r.more) {
                void boardObjects.retry().catch(e => log(`board objects: ${(e as Error).message}`));
            }
        }, 30_000).unref();
        objectsChanged = () => void boardObjects.refresh().catch(e => log(`board objects: ${(e as Error).message}`));
        liveObjects.start();
        //  objects, and the programs and types they name (asset records)
        readers.push({ kinds: ['object', 'asset'], changed: did => boardObjects.changed(did) });
        log(`live objects: on, for ${'registered' === config.compute.owners ? 'every BBS' : config.compute.owners.join(', ') || 'no BBS'}`);
    } catch (e) {
        log(`live objects: off: ${(e as Error).message}`);
    }
}
//  rooms boards add (build_board_places.md): only for boards the admin
//  lets (space.boardPlaces, or granted on request), with the common space on
let boardPlaces: BoardPlaces | null = null;
if (config.space.enabled) {
    boardPlaces = new BoardPlaces({
        config,
        list: () => registry.list(),
        at: atClient(fetchPublicJson, config.directory.relay),
        linked: bbs => !!directory?.shown(bbs),
        refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
        file: join(dirname(config.database), 'board-places.json'),
        log,
        access,
        //  doors in the world store (H36 step 1), each move a version
        doors: storeDoors(worldStore),
    });
    const places = boardPlaces;
    const read = () => void places.refresh().catch(e => log(`board places: ${(e as Error).message}`));
    setTimeout(read, 30_000).unref();
    setInterval(read, 60 * 60_000).unref();
    readers.push({ kinds: ['place'], changed: did => places.changed(did) });
    log(`board places: on, for ${Object.keys(config.space.boardPlaces).join(', ') || 'boards granted rooms'}`);
}
//  a board granted something, or a grant taken back: what it concerns is
//  read again now, not at the hourly read
access.onChange(boards => {
    log(`access: grants changed for ${boards.join(', ')}`);
    void boardPlaces?.refresh(boards).catch(e => log(`board places: ${(e as Error).message}`));
    void boardArt?.refresh().catch(e => log(`board art: ${(e as Error).message}`));
    void boardArt?.refreshPieces().catch(e => log(`board art: ${(e as Error).message}`));
    void boardModels?.refresh().catch(e => log(`board models: ${(e as Error).message}`));
    objectsChanged();
});
setInterval(() => {
    access.refresh();
    void notices.tick().catch(e => log(`admin notices: ${(e as Error).message}`));
}, 30_000).unref();
for (const [bbs, piece] of Object.entries(config.assets.splashes)) {
    if (!art?.find(piece)) {
        log(`assets: no art named ${piece} for ${bbs}'s splash; its pages go without`);
    }
}
//  people's Bluesky pictures for the map, kept beside the database; with
//  the live model only, which is what shows them
const pictures =
    config.space.enabled && config.space.live.enabled && config.space.pictures
        ? new Pictures(join(dirname(config.database), 'pictures'), at, log, Date.now, {
              ratings: config.directory.ratings,
              blocked,
              refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
          })
        : null;
if (pictures) {
    setInterval(() => pictures.prune(), 60 * 60_000).unref();
}
//  satellites' orbits (H50 step 2, orbits.ts): only when the admin turns
//  them on, CelesTrak being an outside service; kept beside the database
const orbits =
    config.space.enabled && config.space.live.enabled && config.space.orbits.enabled
        ? new Orbits(join(dirname(config.database), 'orbits'), config.space.orbits.groups, config.space.orbits.everyHours, log)
        : null;
orbits?.start();
//  the Earth's pictures from NASA's EPIC (H50, epic.ts): the same, only
//  when the admin turns them on
const epic =
    config.space.enabled && config.space.live.enabled && config.space.epic.enabled
        ? new Epic(join(dirname(config.database), 'epic'), config.space.epic.everyHours, log)
        : null;
epic?.start();
//  portraits boards offer for their members (member_assets.ts): only when
//  turned on, from the boards the hub takes art from; kept beside the
//  database, fetched as reports name them and checked again each minute
const memberAssets =
    config.space.enabled && config.assets.members.enabled
        ? new MemberAssets(
              {
                  config,
                  db: registry.db,
                  list: () => registry.list(),
                  log,
                  blocked,
                  refused: did => assetBlocks.refuses(did) || statuses.inactive(did),
                  access,
              },
              join(dirname(config.database), 'member-assets')
          )
        : null;
if (memberAssets) {
    setInterval(() => void memberAssets.refresh().catch(e => log(`member assets: ${(e as Error).message}`)), 60_000).unref();
}
//  resource nodes' files (build_resource_nodes.md): lists read while their
//  nodes are connected, files fetched when opened, in a cache of their own
const nodeFiles = config.nodes.enabled
    ? new NodeFiles({ config, registry, dir: join(dirname(config.database), 'node-files'), log, check: modelChecks.check })
    : null;
if (nodeFiles) {
    let reading = false;
    const read = () => {
        if (reading) {
            return;
        }
        reading = true;
        nodeFiles
            .refresh()
            .catch(e => log(`node files: ${(e as Error).message}`))
            .finally(() => (reading = false));
    };
    //  soon after starting, then every half minute (each node's list is
    //  read again when it's due: node_files.ts, ListEveryMs)
    setTimeout(read, 5_000).unref();
    setInterval(read, 30_000).unref();
    //  and read again as soon as a node says its list changed (1.6)
    const fileWatch = new NodeFileWatch({ files: nodeFiles, registry, log });
    setInterval(() => fileWatch.tick(), 5_000).unref();
}
const site = createSite({
    config,
    registry,
    worldStore,
    signin,
    //  a public client finishes connecting the hub's account on the site
    hubAccount: isPublicClient(config) ? account : null,
    webterm,
    directory,
    at,
    chat,
    voice,
    voiceWords,
    art,
    boardArt,
    boardModels,
    liveObjects,
    boardPlaces,
    groups,
    access,
    mudKeys,
    nodeFiles,
    pictures,
    orbits,
    epic,
    memberAssets,
    boardFiles,
    boardManifests,
    hubLooks,
    //  the galleries kept by hubctl gallery import (H47), read as pages ask
    galleries: new HubGalleries(join(dirname(config.database), 'galleries')),
    lookBlocked: blocked,
    worldLooks,
    //  the preview page's tried files (build_asset_levels step 3)
    modelCheck: modelChecks.check,
    lookPreviews: new LookPreviews({ check: modelChecks.check, budgets: () => config.assets.levels.budgets, fill: () => config.assets.levels.fill }),
    tunnels: () => tunnels,
    log,
});
site.listen(config.site.port, config.site.host, () => {
    log(`hub site on ${config.site.host}:${config.site.port}, for ${config.site.publicUrl}`);
    chat?.start();
});

//  MUD clients over TLS (build_mud_clients.md): the gate, with the tunnel's
//  certificate (renewed daily by tunnel-cert.sh, so read again when it
//  changes)
let mudGate: ReturnType<MudGate['listen']> | null = null;
if (config.mudClients.enabled) {
    const { tlsCertFile, tlsKeyFile } = config.tunnel;
    if (!tlsCertFile) {
        log('mud gate: off, since tunnel.tlsCertFile names no certificate for it');
    } else {
        const gate = new MudGate({ config, keys: mudKeys, shut: (did, bbs, portal) => site.mudShut(did, bbs, portal), log });
        const read = () => ({ cert: readFileSync(tlsCertFile), key: readFileSync(tlsKeyFile) });
        const stamp = () => `${statSync(tlsCertFile).mtimeMs}/${statSync(tlsKeyFile).mtimeMs}`;
        let seen = stamp();
        mudGate = gate.listen(read());
        mudGate.server.on('listening', () =>
            log(`mud gate on ${config.mudClients.bindAddr}:${config.mudClients.port}, to boards through 127.0.0.1:${config.mudClients.connectPort}`)
        );
        mudGate.server.on('error', e => log(`mud gate: ${e.message}`));
        setInterval(() => {
            try {
                if (stamp() !== seen) {
                    mudGate?.setSecureContext(read());
                    seen = stamp();
                    log('mud gate: its certificate changed; new connections get the new one');
                }
            } catch (e) {
                log(`mud gate: couldn't read its certificate again: ${(e as Error).message}`);
            }
        }, 10 * 60_000).unref();
    }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        stream?.stop();
        chat?.stop();
        clearInterval(checkTimer);
        site.close();
        mudGate?.server.close();
        server.close(() => {
            registry.close();
            process.exit(0);
        });
    });
}
